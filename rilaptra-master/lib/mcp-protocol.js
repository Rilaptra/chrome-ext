// Pure ES module shared by the MV3 service worker, popup, content script, and Bun unit tests.
// Contains zero browser-only globals so it runs identically in Chrome and Bun.

export const MCP_PROTOCOL_VERSION = "2025-11-25";

export const EXTENSION_CLIENT_INFO = Object.freeze({
  name: "erzysh-aistudio-bridge",
  version: "1.0.0",
});

export const PRESETS = Object.freeze({
  local: Object.freeze({
    id: "local",
    label: "Local Ghost Agent (127.0.0.1:3333/mcp)",
    shortLabel: "Local Ghost",
    url: "http://127.0.0.1:3333/mcp",
    description: "Fastest local coding mode — direct localhost MCP (8 coding tools)",
  }),
  cloud: Object.freeze({
    id: "cloud",
    label: "Erzysh Cloud Hub (erzysh.vercel.app/api/mcp)",
    shortLabel: "Cloud Hub",
    url: "https://erzysh.vercel.app/api/mcp",
    description: "Full website CRUD, docs, PC & Android via Cloud Hub",
  }),
  custom: Object.freeze({
    id: "custom",
    label: "Custom URL",
    shortLabel: "Custom",
    url: "",
    description: "Any Streamable HTTP or SSE MCP server endpoint",
  }),
});

export const PROFILES = Object.freeze(["all", "coding", "website", "desktop", "mobile", "academic"]);

export const SAFETY_MODES = Object.freeze(["manual", "auto-safe", "auto-all"]);

export const DEFAULT_CONFIG = Object.freeze({
  preset: "local",
  profile: "all",
  mode: "manual",
  customUrl: "",
  bearerToken: "",
  autoSubmit: true,
  hudCollapsed: false,
});

export const UNSUPPORTED_GEMINI_SCHEMA_KEYS = new Set([
  "additionalProperties",
  "$schema",
  "$id",
  "$defs",
  "definitions",
  "default",
  "examples",
  "const",
  "title",
  "readOnly",
  "writeOnly",
  "deprecated",
  "propertyNames",
  "patternProperties",
  "dependentRequired",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minItems",
  "maxItems",
  "uniqueItems",
  "allOf",
  "oneOf",
  "not",
]);

const ALLOWED_GEMINI_TYPES = new Set(["object", "string", "integer", "number", "boolean", "array"]);

const NAMESPACE_PREFIX_RE = /^(erzysh|ghost|mcp|site|web|cloud|pc|desktop|mobile|android)_/;

const DESTRUCTIVE_TOOL_PATTERNS = [
  /^(delete|remove|drop|destroy|purge|reset|wipe|kill|run|exec)_/,
  /^ui_action$/,
  /_(delete|remove|destroy|purge|wipe|exec)$/,
];

const MUTATING_TOOL_PATTERNS = [
  /^(write|edit|patch|create|add|insert|update|set|put|post|upsert|modify|manage|rename|move|copy|launch|open|start|stop|restart|sync|send|notify|trigger|push|publish|deploy|commit|install|uninstall|toggle|clear|save|submit|upload)_/,
  /_(write|edit|create|update|manage|sync|send|trigger|push|launch|notify)$/,
];

const SAFE_READ_TOOL_PATTERNS = [
  /^(list|read|get|search|grep|find|inspect|describe|view|check|fetch|query|capture|show|count)_/,
  /^system_info$/,
  /^ping$/,
  /^health$/,
  /_(overview|docs|readme|changelog|info|sitemap|status|summary|schema|stats|tree|screen|list|data)$/,
];

const RESERVED_UI_IDENTIFIERS = new Set([
  "function",
  "functioncall",
  "function_call",
  "functionresponse",
  "function_response",
  "response",
  "submit",
  "send",
  "cancel",
  "copy",
  "edit",
  "run",
  "json",
  "arguments",
  "parameters",
  "params",
  "args",
  "model",
  "user",
  "tool",
  "tools",
  "output",
  "result",
  "error",
  "true",
  "false",
  "null",
  // Angular Material / Google Symbols icon ligatures that appear inside AI Studio cards
  "expand_less",
  "expand_more",
  "keyboard_arrow_up",
  "keyboard_arrow_down",
  "keyboard_arrow_left",
  "keyboard_arrow_right",
  "chevron_left",
  "chevron_right",
  "unfold_more",
  "unfold_less",
  "content_copy",
  "copy_all",
  "file_copy",
  "content_paste",
  "download",
  "upload",
  "more_vert",
  "more_horiz",
  "close",
  "check",
  "check_circle",
  "done",
  "done_all",
  "warning",
  "info",
  "code",
  "data_object",
  "terminal",
  "play_arrow",
  "stop",
  "refresh",
  "autorenew",
  "delete",
  "delete_outline",
  "add",
  "remove",
  "settings",
  "tune",
  "search",
  "visibility",
  "visibility_off",
  "open_in_new",
  "arrow_forward",
  "arrow_back",
  "arrow_upward",
  "arrow_downward",
  "thumb_up",
  "thumb_down",
  "menu",
  "help",
  "help_outline",
  "spark",
  "auto_awesome",
  "bolt",
  "link",
  "share",
  "save",
  "folder",
  "description",
  "fx",
  "functions",
  "fullscreen",
  "fullscreen_exit",
]);

/**
 * Normalize partial or persisted extension configuration safely.
 * @param {Record<string, unknown> | null | undefined} raw
 */
export function normalizeConfig(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const preset = typeof input.preset === "string" && input.preset in PRESETS ? input.preset : DEFAULT_CONFIG.preset;
  const profile =
    typeof input.profile === "string" && PROFILES.includes(input.profile) ? input.profile : DEFAULT_CONFIG.profile;
  const mode = typeof input.mode === "string" && SAFETY_MODES.includes(input.mode) ? input.mode : DEFAULT_CONFIG.mode;
  const customUrl = typeof input.customUrl === "string" ? input.customUrl.trim() : DEFAULT_CONFIG.customUrl;
  const bearerToken = typeof input.bearerToken === "string" ? input.bearerToken.trim() : DEFAULT_CONFIG.bearerToken;
  const autoSubmit = typeof input.autoSubmit === "boolean" ? input.autoSubmit : DEFAULT_CONFIG.autoSubmit;
  const hudCollapsed = typeof input.hudCollapsed === "boolean" ? input.hudCollapsed : DEFAULT_CONFIG.hudCollapsed;

  return {
    preset,
    profile,
    mode,
    customUrl,
    bearerToken,
    autoSubmit,
    hudCollapsed,
  };
}

/**
 * Resolve the full MCP HTTP endpoint URL for the given config.
 * Appends `?profile=...` on Cloud Hub (and Custom URLs without an explicit profile query when non-"all").
 * @param {Record<string, unknown>} rawConfig
 * @returns {string}
 */
export function resolveEndpointUrl(rawConfig) {
  const cfg = normalizeConfig(rawConfig);
  let baseUrl = PRESETS.local.url;
  if (cfg.preset === "cloud") {
    baseUrl = PRESETS.cloud.url;
  } else if (cfg.preset === "custom") {
    baseUrl = cfg.customUrl;
  }

  if (!baseUrl) {
    throw new Error("Custom MCP URL is empty. Enter a valid http:// or https:// endpoint.");
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid MCP endpoint URL: "${baseUrl}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported MCP URL protocol "${parsed.protocol}". Use http:// or https://.`);
  }

  if (cfg.preset === "cloud") {
    parsed.searchParams.set("profile", cfg.profile);
  } else if (cfg.preset === "custom" && cfg.profile !== "all" && !parsed.searchParams.has("profile")) {
    parsed.searchParams.set("profile", cfg.profile);
  }

  return parsed.toString();
}

/**
 * Derive the optional Cloud Hub `/api/mcp/gemini-tools?profile=...` helper URL if applicable.
 * Returns null for local Ghost Agent or endpoints that do not expose `/api/mcp`.
 * @param {Record<string, unknown>} rawConfig
 * @returns {string | null}
 */
export function resolveGeminiToolsUrl(rawConfig) {
  const cfg = normalizeConfig(rawConfig);
  if (cfg.preset === "local") return null;

  let endpoint;
  try {
    endpoint = new URL(resolveEndpointUrl(cfg));
  } catch {
    return null;
  }

  const normalizedPath = endpoint.pathname.replace(/\/+$/, "");
  if (cfg.preset === "cloud" || normalizedPath.endsWith("/api/mcp")) {
    const toolsUrl = new URL(endpoint.toString());
    toolsUrl.pathname = normalizedPath.endsWith("/api/mcp")
      ? `${normalizedPath}/gemini-tools`
      : "/api/mcp/gemini-tools";
    toolsUrl.searchParams.set("profile", cfg.profile);
    return toolsUrl.toString();
  }

  return null;
}

/**
 * Convert an HTTP(S) URL into a Chrome manifest origin pattern (`https://host/*`).
 * @param {string} urlString
 * @returns {string | null}
 */
export function getOriginPattern(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

/**
 * Build a JSON-RPC 2.0 request or notification object.
 * @param {string} method
 * @param {Record<string, unknown> | undefined} params
 * @param {string | number | null | undefined} id
 */
export function buildJsonRpcRequest(method, params, id) {
  /** @type {Record<string, unknown>} */
  const req = {
    jsonrpc: "2.0",
    method,
  };
  if (id !== undefined) {
    req.id = id;
  }
  if (params !== undefined) {
    req.params = params;
  }
  return req;
}

/**
 * Build an MCP `initialize` JSON-RPC 2.0 request.
 * @param {string | number} [id=1]
 * @param {{ name: string, version: string }} [clientInfo]
 */
export function buildInitializeRequest(id = 1, clientInfo = EXTENSION_CLIENT_INFO) {
  return buildJsonRpcRequest(
    "initialize",
    {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo,
    },
    id,
  );
}

/**
 * Build an MCP `tools/list` JSON-RPC 2.0 request.
 * @param {string | number} [id=2]
 * @param {string | undefined} [cursor]
 */
export function buildToolsListRequest(id = 2, cursor) {
  return buildJsonRpcRequest("tools/list", cursor ? { cursor } : {}, id);
}

/**
 * Build an MCP `tools/call` JSON-RPC 2.0 request.
 * @param {string} name
 * @param {Record<string, unknown>} [args={}]
 * @param {string | number} [id=3]
 */
export function buildToolsCallRequest(name, args = {}, id = 3) {
  return buildJsonRpcRequest(
    "tools/call",
    {
      name,
      arguments: args && typeof args === "object" && !Array.isArray(args) ? args : {},
    },
    id,
  );
}

/**
 * Parse a `text/event-stream` SSE response body into JSON-RPC message objects.
 * Supports CRLF/LF line endings, multi-line `data:` blocks, comment heartbeats (`: ping`), and `[DONE]`.
 * @param {string} rawText
 * @returns {Array<Record<string, unknown>>}
 */
export function parseSseJsonRpc(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return [];
  }

  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n\n+/);
  /** @type {Array<Record<string, unknown>>} */
  const messages = [];

  for (const block of blocks) {
    const lines = block.split("\n");
    /** @type {string[]} */
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /, ""));
      }
    }

    if (dataLines.length === 0) continue;
    const payload = dataLines.join("\n").trim();
    if (!payload || payload === "[DONE]") continue;

    try {
      const parsed = JSON.parse(payload);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            messages.push(item);
          }
        }
      } else if (parsed && typeof parsed === "object") {
        messages.push(parsed);
      }
    } catch {
      // Ignore non-JSON SSE control events (e.g. endpoint URL notices)
    }
  }

  return messages;
}

/**
 * Pick the best JSON-RPC response from an array of messages.
 * @param {Array<Record<string, unknown>>} messages
 * @param {string | number | undefined} expectedId
 * @returns {Record<string, unknown> | null}
 */
function selectRpcResponse(messages, expectedId) {
  if (messages.length === 0) return null;

  if (expectedId !== undefined) {
    const exact = messages.find(
      (m) => m && typeof m === "object" && m.id === expectedId && ("result" in m || "error" in m),
    );
    if (exact) return exact;
  }

  // Prefer the last message carrying result or error (SSE streams may emit notifications before the final response)
  for (let i = messages.length - 1; i >= 0; i--) {
    const item = messages[i];
    if (item && typeof item === "object" && ("result" in item || "error" in item)) {
      return item;
    }
  }

  return messages[messages.length - 1] ?? null;
}

/**
 * Parse an MCP HTTP response body supporting both `application/json` and `text/event-stream` SSE framing.
 * @param {string} bodyText
 * @param {string} [contentType=""]
 * @param {string | number | undefined} [expectedId]
 * @returns {Record<string, unknown>}
 */
export function parseMcpPayload(bodyText, contentType = "", expectedId) {
  const trimmed = typeof bodyText === "string" ? bodyText.trim() : "";
  if (!trimmed) {
    throw new Error("MCP server returned an empty response body.");
  }

  const lowerCt = String(contentType || "").toLowerCase();
  const looksLikeSse =
    lowerCt.includes("text/event-stream") ||
    trimmed.startsWith("event:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith(":");

  if (looksLikeSse) {
    const sseMessages = parseSseJsonRpc(trimmed);
    const chosen = selectRpcResponse(sseMessages, expectedId);
    if (!chosen) {
      throw new Error("MCP SSE stream did not contain a valid JSON-RPC response.");
    }
    return chosen;
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    // Fallback: some proxies strip the SSE content-type header
    const sseFallback = parseSseJsonRpc(trimmed);
    const chosen = selectRpcResponse(sseFallback, expectedId);
    if (chosen) return chosen;

    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON from MCP server: ${msg}`);
  }

  if (Array.isArray(parsed)) {
    const chosen = selectRpcResponse(parsed, expectedId);
    if (!chosen) {
      throw new Error("MCP JSON-RPC batch response was empty.");
    }
    return chosen;
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("MCP server returned a non-object JSON payload.");
  }

  return parsed;
}

/**
 * Send a single MCP JSON-RPC 2.0 request over Streamable HTTP (supporting JSON and SSE responses).
 * @param {{
 *   url: string,
 *   method: string,
 *   params?: Record<string, unknown>,
 *   id?: string | number,
 *   token?: string,
 *   sessionId?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   isNotification?: boolean,
 * }} options
 */
export async function sendMcpRequest(options) {
  const {
    url,
    method,
    params,
    id = Date.now(),
    token = "",
    sessionId = "",
    fetchImpl = fetch,
    timeoutMs = 30_000,
    isNotification = false,
  } = options;

  /** @type {Record<string, string>} */
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (sessionId) {
    headers["Mcp-Session-Id"] = sessionId;
  }

  const rpcBody = buildJsonRpcRequest(method, params, isNotification ? undefined : id);
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(rpcBody),
      signal: controller ? controller.signal : undefined,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`MCP request '${method}' timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Network error calling ${url}: ${msg}`);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }

  const nextSessionId = response.headers.get("mcp-session-id") || sessionId || "";
  const contentType = response.headers.get("content-type") || "";
  const bodyText = await response.text();

  if (!response.ok) {
    let detail = "";
    try {
      const errObj = JSON.parse(bodyText);
      detail =
        errObj?.error_description ||
        errObj?.error?.message ||
        (typeof errObj?.error === "string" ? errObj.error : "") ||
        errObj?.message ||
        "";
    } catch {
      detail = bodyText.slice(0, 220).trim();
    }
    const statusLine = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    throw new Error(detail ? `${statusLine}: ${detail}` : statusLine);
  }

  if (isNotification || response.status === 202 || response.status === 204 || !bodyText.trim()) {
    return {
      result: {},
      sessionId: nextSessionId,
      raw: null,
    };
  }

  const rpcResponse = parseMcpPayload(bodyText, contentType, id);
  if (rpcResponse.error && typeof rpcResponse.error === "object") {
    const rpcErr = /** @type {{ code?: number, message?: string }} */ (rpcResponse.error);
    const code = rpcErr.code !== undefined ? rpcErr.code : -32000;
    const message = rpcErr.message || "Unknown MCP JSON-RPC error";
    throw new Error(`MCP error ${code}: ${message}`);
  }

  return {
    result: rpcResponse.result ?? {},
    sessionId: nextSessionId,
    raw: rpcResponse,
  };
}

/**
 * Perform MCP `initialize` handshake (plus best-effort `notifications/initialized`).
 * @param {{
 *   url: string,
 *   token?: string,
 *   sessionId?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   clientInfo?: { name: string, version: string },
 * }} options
 */
export async function mcpInitialize(options) {
  const { url, token, sessionId, fetchImpl, timeoutMs, clientInfo = EXTENSION_CLIENT_INFO } = options;
  const initRes = await sendMcpRequest({
    url,
    method: "initialize",
    params: {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo,
    },
    id: 1,
    token,
    sessionId,
    fetchImpl,
    timeoutMs,
  });

  // Best-effort MCP lifecycle notification; do not fail handshake if a stateless server ignores it
  try {
    await sendMcpRequest({
      url,
      method: "notifications/initialized",
      params: {},
      token,
      sessionId: initRes.sessionId,
      fetchImpl,
      timeoutMs: Math.min(timeoutMs ?? 30_000, 5_000),
      isNotification: true,
    });
  } catch {
    // Non-fatal
  }

  const result = /** @type {Record<string, unknown>} */ (initRes.result || {});
  const serverInfo =
    result.serverInfo && typeof result.serverInfo === "object"
      ? /** @type {{ name?: string, version?: string }} */ (result.serverInfo)
      : { name: "mcp-server", version: "unknown" };

  return {
    protocolVersion: typeof result.protocolVersion === "string" ? result.protocolVersion : MCP_PROTOCOL_VERSION,
    serverInfo: {
      name: typeof serverInfo.name === "string" ? serverInfo.name : "mcp-server",
      version: typeof serverInfo.version === "string" ? serverInfo.version : "unknown",
    },
    capabilities: result.capabilities && typeof result.capabilities === "object" ? result.capabilities : {},
    instructions: typeof result.instructions === "string" ? result.instructions : "",
    sessionId: initRes.sessionId,
  };
}

/**
 * List all MCP tools (automatically following `nextCursor` pagination if present).
 * @param {{
 *   url: string,
 *   token?: string,
 *   sessionId?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 * }} options
 */
export async function mcpListTools(options) {
  const { url, token, fetchImpl, timeoutMs } = options;
  let currentSessionId = options.sessionId || "";
  /** @type {Array<Record<string, unknown>>} */
  const allTools = [];
  /** @type {string | undefined} */
  let cursor;
  let page = 0;

  while (page < 20) {
    page += 1;
    const res = await sendMcpRequest({
      url,
      method: "tools/list",
      params: cursor ? { cursor } : {},
      id: 100 + page,
      token,
      sessionId: currentSessionId,
      fetchImpl,
      timeoutMs,
    });
    currentSessionId = res.sessionId || currentSessionId;
    const result = /** @type {Record<string, unknown>} */ (res.result || {});
    if (Array.isArray(result.tools)) {
      allTools.push(...result.tools);
    }
    if (typeof result.nextCursor === "string" && result.nextCursor.trim()) {
      cursor = result.nextCursor;
    } else {
      break;
    }
  }

  return {
    tools: allTools,
    sessionId: currentSessionId,
  };
}

/**
 * Execute an MCP tool via `tools/call`.
 * @param {{
 *   url: string,
 *   name: string,
 *   arguments?: Record<string, unknown>,
 *   token?: string,
 *   sessionId?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 * }} options
 */
export async function mcpCallTool(options) {
  const { url, name, arguments: args = {}, token, sessionId, fetchImpl, timeoutMs = 65_000 } = options;
  if (!name || typeof name !== "string") {
    throw new Error("Tool name is required for tools/call.");
  }

  const res = await sendMcpRequest({
    url,
    method: "tools/call",
    params: {
      name,
      arguments: args && typeof args === "object" && !Array.isArray(args) ? args : {},
    },
    id: Date.now(),
    token,
    sessionId,
    fetchImpl,
    timeoutMs,
  });

  const formatted = formatMcpToolResultForAiStudio(res.result);
  return {
    result: res.result,
    sessionId: res.sessionId,
    ...formatted,
  };
}

/**
 * Format an MCP `tools/call` result into a guaranteed valid JSON object for AI Studio's Function response field.
 * Gemini's FunctionResponse requires a JSON object (Struct), never a bare array or primitive.
 * @param {unknown} mcpResult
 */
export function formatMcpToolResultForAiStudio(mcpResult) {
  const raw = mcpResult && typeof mcpResult === "object" ? /** @type {Record<string, unknown>} */ (mcpResult) : {};
  const isError = raw.isError === true;

  // Handle MCP structuredContent if provided directly
  if (raw.structuredContent && typeof raw.structuredContent === "object" && !Array.isArray(raw.structuredContent)) {
    const structured = /** @type {Record<string, unknown>} */ (raw.structuredContent);
    const responseObject = isError && !("error" in structured) ? { ok: false, error: structured } : structured;
    return {
      isError,
      text: JSON.stringify(responseObject, null, 2),
      responseObject,
      responseJson: JSON.stringify(responseObject, null, 2),
    };
  }

  const content = Array.isArray(raw.content) ? raw.content : [];
  /** @type {string[]} */
  const textParts = [];
  /** @type {Array<Record<string, unknown>>} */
  const nonTextParts = [];

  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const item = /** @type {Record<string, unknown>} */ (block);
    if (item.type === "text" && typeof item.text === "string") {
      textParts.push(item.text);
    } else {
      nonTextParts.push(item);
    }
  }

  const combinedText = textParts.join("\n").trim();

  /** @type {Record<string, unknown>} */
  let responseObject;

  if (nonTextParts.length === 0 && textParts.length === 1 && combinedText) {
    try {
      const parsed = JSON.parse(combinedText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        responseObject =
          isError && !("error" in parsed)
            ? { ok: false, error: parsed }
            : /** @type {Record<string, unknown>} */ (parsed);
      } else {
        responseObject = isError ? { ok: false, error: parsed } : { result: parsed };
      }
    } catch {
      responseObject = isError ? { ok: false, error: combinedText } : { ok: true, output: combinedText };
    }
  } else if (content.length === 0) {
    responseObject = isError
      ? { ok: false, error: "Tool returned an error with no content." }
      : { ok: true, result: raw };
  } else {
    responseObject = {
      ok: !isError,
      ...(combinedText ? { output: combinedText } : {}),
      ...(nonTextParts.length > 0 ? { attachments: nonTextParts } : {}),
    };
  }

  return {
    isError,
    text: combinedText || JSON.stringify(responseObject, null, 2),
    responseObject,
    responseJson: JSON.stringify(responseObject, null, 2),
  };
}

/**
 * Recursively sanitize an MCP JSON Schema node into a clean Gemini OpenAPI 3.0 subset schema
 * accepted by Google AI Studio's `Function calling -> Edit` JSON editor.
 * @param {unknown} schema
 * @returns {Record<string, unknown>}
 */
export function sanitizeGeminiSchema(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return { type: "string" };
  }

  const src = /** @type {Record<string, unknown>} */ (schema);
  /** @type {Record<string, unknown>} */
  const out = {};

  // Handle nullable `anyOf` unions such as [{ type: "string" }, { type: "null" }]
  if (Array.isArray(src.anyOf) && src.anyOf.length > 0) {
    const nonNullBranch = src.anyOf.find((b) => b && typeof b === "object" && b.type !== "null");
    const hasNullBranch = src.anyOf.some((b) => b && typeof b === "object" && b.type === "null");
    if (nonNullBranch) {
      const merged = sanitizeGeminiSchema({
        ...nonNullBranch,
        ...(typeof src.description === "string" && !nonNullBranch.description ? { description: src.description } : {}),
      });
      if (hasNullBranch) merged.nullable = true;
      return merged;
    }
  }

  // Handle JSON Schema type arrays like ["string", "null"]
  let rawType = src.type;
  let nullable = src.nullable === true;
  if (Array.isArray(rawType)) {
    if (rawType.includes("null")) nullable = true;
    rawType = rawType.find((t) => typeof t === "string" && t !== "null");
  }

  let normalizedType = typeof rawType === "string" ? rawType.toLowerCase() : "";
  if (!ALLOWED_GEMINI_TYPES.has(normalizedType)) {
    if (src.properties && typeof src.properties === "object") {
      normalizedType = "object";
    } else if (src.items && typeof src.items === "object") {
      normalizedType = "array";
    } else if (Array.isArray(src.enum)) {
      normalizedType = "string";
    } else {
      normalizedType = "string";
    }
  }

  out.type = normalizedType;

  if (typeof src.description === "string" && src.description.trim()) {
    out.description = src.description.trim();
  }

  if (nullable) {
    out.nullable = true;
  }

  if (
    typeof src.format === "string" &&
    (normalizedType === "string" || normalizedType === "integer" || normalizedType === "number")
  ) {
    out.format = src.format;
  }

  if (Array.isArray(src.enum) && src.enum.length > 0) {
    out.enum = src.enum.map((v) => String(v));
    if (out.type !== "string") {
      out.type = "string";
    }
  }

  if (normalizedType === "array") {
    out.items = src.items ? sanitizeGeminiSchema(src.items) : { type: "string" };
  }

  if (normalizedType === "object") {
    const rawProps =
      src.properties && typeof src.properties === "object" && !Array.isArray(src.properties)
        ? /** @type {Record<string, unknown>} */ (src.properties)
        : {};
    /** @type {Record<string, unknown>} */
    const cleanProps = {};
    for (const [key, propSchema] of Object.entries(rawProps)) {
      // Property keys are tool parameter names (e.g. `pattern`, `title`, `default`), NOT JSON Schema keywords.
      cleanProps[key] = sanitizeGeminiSchema(propSchema);
    }

    if (Object.keys(cleanProps).length > 0) {
      out.properties = cleanProps;
      if (Array.isArray(src.required)) {
        const cleanRequired = src.required.filter(
          (reqKey) => typeof reqKey === "string" && Object.prototype.hasOwnProperty.call(cleanProps, reqKey),
        );
        if (cleanRequired.length > 0) {
          out.required = cleanRequired;
        }
      }
    }
  }

  return out;
}

/**
 * Convert an array of MCP tool definitions into clean Gemini FunctionDeclarations
 * ready for AI Studio's `Function calling -> Edit` JSON editor.
 * @param {Array<Record<string, unknown>>} tools
 * @returns {Array<{ name: string, description: string, parameters?: Record<string, unknown> }>}
 */
export function mcpToolsToGeminiDeclarations(tools) {
  if (!Array.isArray(tools)) return [];

  /** @type {Array<{ name: string, description: string, parameters?: Record<string, unknown> }>} */
  const declarations = [];

  for (const tool of tools) {
    if (!tool || typeof tool !== "object") continue;
    const name = typeof tool.name === "string" ? tool.name.trim() : "";
    if (!name) continue;

    const description =
      typeof tool.description === "string" && tool.description.trim()
        ? tool.description.trim()
        : `Execute MCP tool ${name}`;

    const rawSchema = tool.inputSchema ?? tool.parameters;
    /** @type {{ name: string, description: string, parameters?: Record<string, unknown> }} */
    const declaration = { name, description };

    if (rawSchema && typeof rawSchema === "object") {
      const sanitized = sanitizeGeminiSchema(rawSchema);
      const props = sanitized.properties;
      // Gemini rejects OBJECT parameters with empty properties; omit parameters for zero-arg tools.
      if (sanitized.type === "object" && props && typeof props === "object" && Object.keys(props).length > 0) {
        declaration.parameters = sanitized;
      }
    }

    declarations.push(declaration);
  }

  return declarations;
}

/**
 * Normalize responses from `/api/mcp/gemini-tools` into a clean Gemini FunctionDeclaration[].
 * Supports raw array, `{ functionDeclarations }`, `{ declarations }`, and `{ tools: [{ functionDeclarations }] }`.
 * @param {unknown} payload
 * @returns {Array<{ name: string, description: string, parameters?: Record<string, unknown> }>}
 */
export function normalizeGeminiDeclarationsPayload(payload) {
  if (!payload) return [];

  let list = null;
  if (Array.isArray(payload)) {
    list = payload;
  } else if (typeof payload === "object") {
    const obj = /** @type {Record<string, unknown>} */ (payload);
    if (Array.isArray(obj.functionDeclarations)) {
      list = obj.functionDeclarations;
    } else if (Array.isArray(obj.declarations)) {
      list = obj.declarations;
    } else if (Array.isArray(obj.tools)) {
      const firstTool = obj.tools[0];
      if (firstTool && typeof firstTool === "object" && Array.isArray(firstTool.functionDeclarations)) {
        list = firstTool.functionDeclarations;
      } else {
        list = obj.tools;
      }
    } else if (typeof obj.aiStudioDeclarationsJson === "string") {
      try {
        const parsed = JSON.parse(obj.aiStudioDeclarationsJson);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = null;
      }
    }
  }

  if (!Array.isArray(list)) return [];
  return mcpToolsToGeminiDeclarations(list);
}

/**
 * Format declarations cleanly for pasting into AI Studio's `Function calling -> Edit` JSON editor.
 * @param {Array<Record<string, unknown>>} declarations
 * @returns {string}
 */
export function formatDeclarationsForAiStudio(declarations) {
  return JSON.stringify(declarations, null, 2);
}

/**
 * Classify an MCP tool's execution risk for `auto-safe` safety gating.
 * Distinguishes read-only/safe tools from write/exec/mutating/destructive tools.
 * Unknown tools fail-safe to requiring approval (`safe: false`).
 *
 * @param {string} toolName
 * @param {{ readOnlyHint?: boolean, destructiveHint?: boolean } | null | undefined} [annotations]
 * @returns {{
 *   level: "safe" | "write" | "destructive",
 *   safe: boolean,
 *   requiresApprovalInAutoSafe: boolean,
 *   reason: string,
 * }}
 */
export function classifyToolRisk(toolName, annotations) {
  const normalized = typeof toolName === "string" ? toolName.trim().toLowerCase() : "";
  if (!normalized) {
    return {
      level: "write",
      safe: false,
      requiresApprovalInAutoSafe: true,
      reason: "Empty tool name defaults to manual approval",
    };
  }

  const unprefixed = normalized.replace(NAMESPACE_PREFIX_RE, "");
  const candidates = unprefixed !== normalized ? [normalized, unprefixed] : [normalized];

  // Destructive & command execution tools ALWAYS require approval in auto-safe
  for (const candidate of candidates) {
    for (const pattern of DESTRUCTIVE_TOOL_PATTERNS) {
      if (pattern.test(candidate)) {
        return {
          level: "destructive",
          safe: false,
          requiresApprovalInAutoSafe: true,
          reason: `Matches destructive/exec pattern (${candidate})`,
        };
      }
    }
  }

  // Write / mutating tools ALWAYS require approval in auto-safe
  for (const candidate of candidates) {
    for (const pattern of MUTATING_TOOL_PATTERNS) {
      if (pattern.test(candidate)) {
        return {
          level: "write",
          safe: false,
          requiresApprovalInAutoSafe: true,
          reason: `Matches mutating/write pattern (${candidate})`,
        };
      }
    }
  }

  // Known read-only / inspection tools
  for (const candidate of candidates) {
    for (const pattern of SAFE_READ_TOOL_PATTERNS) {
      if (pattern.test(candidate)) {
        return {
          level: "safe",
          safe: true,
          requiresApprovalInAutoSafe: false,
          reason: `Matches read-only pattern (${candidate})`,
        };
      }
    }
  }

  // Optional MCP annotation fallback for custom read-only tools whose names don't match patterns above
  if (annotations && annotations.readOnlyHint === true && annotations.destructiveHint !== true) {
    return {
      level: "safe",
      safe: true,
      requiresApprovalInAutoSafe: false,
      reason: "Marked readOnlyHint=true by MCP server",
    };
  }

  return {
    level: "write",
    safe: false,
    requiresApprovalInAutoSafe: true,
    reason: "Unknown tool defaults to approval required (fail-safe)",
  };
}

/**
 * Validate whether a candidate string is a plausible MCP tool identifier.
 * @param {unknown} candidate
 * @returns {boolean}
 */
function isValidToolName(candidate) {
  if (typeof candidate !== "string") return false;
  const trimmed = candidate.trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_.:-]{1,127}$/.test(trimmed)) return false;
  if (RESERVED_UI_IDENTIFIERS.has(trimmed.toLowerCase())) return false;
  return true;
}

/**
 * Coerce a candidate arguments value (object or JSON string) into a plain object.
 * @param {unknown} rawArgs
 * @returns {Record<string, unknown>}
 */
function coerceArgsObject(rawArgs) {
  if (!rawArgs) return {};
  if (typeof rawArgs === "string") {
    const trimmed = rawArgs.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return /** @type {Record<string, unknown>} */ (parsed);
      }
    } catch {
      return {};
    }
    return {};
  }
  if (typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
    return /** @type {Record<string, unknown>} */ (rawArgs);
  }
  return {};
}

/**
 * Extract all balanced `{ ... }` JSON object substrings from text.
 * @param {string} text
 * @returns {Array<{ start: number, end: number, value: Record<string, unknown> }>}
 */
function extractBalancedJsonObjects(text) {
  /** @type {Array<{ start: number, end: number, value: Record<string, unknown> }>} */
  const results = [];
  let inString = false;
  let escapeNext = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === "\\") {
        escapeNext = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          const slice = text.slice(start, i + 1);
          try {
            const parsed = JSON.parse(slice);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              results.push({ start, end: i + 1, value: /** @type {Record<string, unknown>} */ (parsed) });
            }
          } catch {
            // Not valid JSON
          }
          start = -1;
        }
      }
    }
  }

  return results;
}

/**
 * Try extracting `{ name, args }` from a parsed JSON object.
 * @param {Record<string, unknown>} obj
 * @returns {{ name: string, args: Record<string, unknown> } | null}
 */
function extractCallFromJsonObject(obj) {
  if (!obj || typeof obj !== "object") return null;

  // Unwrap `{ functionCall: { name, args } }` or `{ function_call: ... }` or `{ call: ... }`
  const wrapped = obj.functionCall ?? obj.function_call ?? obj.tool_call ?? obj.toolCall;
  if (wrapped && typeof wrapped === "object" && !Array.isArray(wrapped)) {
    const inner = extractCallFromJsonObject(/** @type {Record<string, unknown>} */ (wrapped));
    if (inner) return inner;
  }

  const candidateName = obj.name ?? obj.tool ?? obj.function;
  if (isValidToolName(candidateName)) {
    const hasExplicitArgsKey = "args" in obj || "arguments" in obj || "parameters" in obj || "params" in obj;
    const keys = Object.keys(obj);
    if (hasExplicitArgsKey || keys.length === 1) {
      const rawArgs = obj.args ?? obj.arguments ?? obj.parameters ?? obj.params ?? {};
      return {
        name: String(candidateName).trim(),
        args: coerceArgsObject(rawArgs),
      };
    }
  }

  return null;
}

/**
 * Parse a single primitive/JSON literal from a call expression argument value.
 * @param {string} raw
 * @returns {unknown}
 */
function parseArgumentLiteral(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "True" || trimmed === "true") return true;
  if (trimmed === "False" || trimmed === "false") return false;
  if (trimmed === "None" || trimmed === "null") return null;

  // Single-quoted Python/JS string literal
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

/**
 * Parse `key=val, key2="val2"` or `key: "val"` argument list inside `tool_name(...)`.
 * @param {string} argText
 * @returns {Record<string, unknown> | null}
 */
function parseCallExpressionArgs(argText) {
  const trimmed = argText.trim();
  if (!trimmed) return {};

  // Direct JSON object inside parentheses: `tool_name({"a": 1})`
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return /** @type {Record<string, unknown>} */ (parsed);
      }
    } catch {
      return null;
    }
  }

  // Split top-level commas respecting quotes and nested brackets/braces
  /** @type {string[]} */
  const segments = [];
  let current = "";
  let quoteChar = "";
  let escapeNext = false;
  let depth = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quoteChar) {
      current += ch;
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === "\\") {
        escapeNext = true;
      } else if (ch === quoteChar) {
        quoteChar = "";
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quoteChar = ch;
      current += ch;
      continue;
    }

    if (ch === "{" || ch === "[" || ch === "(") {
      depth += 1;
      current += ch;
      continue;
    }
    if (ch === "}" || ch === "]" || ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
      continue;
    }

    if (ch === "," && depth === 0) {
      if (current.trim()) segments.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }
  if (current.trim()) segments.push(current.trim());

  /** @type {Record<string, unknown>} */
  const args = {};
  let parsedAny = false;

  for (const seg of segments) {
    const match = seg.match(/^([a-zA-Z_][a-zA-Z0-9_.-]*)\s*[:=]\s*([\s\S]+)$/);
    if (!match) return null;
    args[match[1]] = parseArgumentLiteral(match[2]);
    parsedAny = true;
  }

  return parsedAny ? args : null;
}

/**
 * Normalize an optional collection of known MCP tool names into a Set.
 * @param {Iterable<string> | null | undefined} knownToolNames
 * @returns {Set<string>}
 */
function toKnownToolSet(knownToolNames) {
  /** @type {Set<string>} */
  const set = new Set();
  if (!knownToolNames) return set;
  for (const name of knownToolNames) {
    if (typeof name === "string" && name.trim()) {
      set.add(name.trim());
    }
  }
  return set;
}

/**
 * Clean a single header line candidate from AI Studio's function call card.
 * @param {string} line
 * @returns {string}
 */
function cleanHeaderToolCandidate(line) {
  return line
    .replace(/^(?:function\s*call|tool\s*call|call|name|functions|fx)\s*[:\-]?\s*/i, "")
    .replace(/[`'"]/g, "")
    .trim();
}

/**
 * Check whether the text immediately preceding a JSON object contains a header tool name
 * (e.g. `Function call\nerzysh_create_project\n{ "name": "portfolio-v2" }`).
 * Prioritizes exact matches against `knownToolSet` so Material Icon ligatures or UI chrome
 * never shadow the real tool name.
 * @param {string} text
 * @param {number} jsonStart
 * @param {Set<string>} [knownToolSet]
 * @returns {string | null}
 */
function findPrecedingToolName(text, jsonStart, knownToolSet) {
  const prefix = text.slice(0, jsonStart).trim();
  if (!prefix) return null;
  const prefixLines = prefix
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const windowStart = Math.max(0, prefixLines.length - 12);

  // Pass 1: Exact match against known tools from `tools/list` (highest confidence)
  if (knownToolSet && knownToolSet.size > 0) {
    for (let i = prefixLines.length - 1; i >= windowStart; i--) {
      const cleaned = cleanHeaderToolCandidate(prefixLines[i]);
      if (knownToolSet.has(cleaned)) return cleaned;
      const tokens = prefixLines[i].match(/[a-zA-Z][a-zA-Z0-9_.:-]{1,127}/g) || [];
      for (let t = tokens.length - 1; t >= 0; t--) {
        if (knownToolSet.has(tokens[t])) return tokens[t];
      }
    }
  }

  // Pass 2: Heuristic valid tool identifier (skipping reserved UI words & Material Icon ligatures)
  for (let i = prefixLines.length - 1; i >= windowStart; i--) {
    const cleaned = cleanHeaderToolCandidate(prefixLines[i]);
    if (isValidToolName(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

/**
 * Extract `{ name, args }` from AI Studio DOM text, JSON payloads, code blocks, or call expressions.
 * @param {string} text
 * @param {Iterable<string> | null | undefined} [knownToolNames]
 * @returns {{ name: string, args: Record<string, unknown> } | null}
 */
export function parseFunctionCallPayload(text, knownToolNames) {
  if (typeof text !== "string") return null;
  const raw = text.trim();
  if (!raw) return null;

  const knownToolSet = toKnownToolSet(knownToolNames);

  // Gather candidate text chunks: fenced code blocks first, then full text
  /** @type {string[]} */
  const candidates = [];
  const fenceRegex = /```(?:json|js|javascript|ts|typescript|python|py|text)?\s*\n([\s\S]*?)```/gi;
  let fenceMatch;
  while ((fenceMatch = fenceRegex.exec(raw)) !== null) {
    const inner = fenceMatch[1]?.trim();
    if (inner) candidates.push(inner);
  }
  candidates.push(raw);

  // Strategy 1: Structured JSON payload (`{ name, args }`, `{ functionCall: { name, args } }`, etc.)
  for (const candidate of candidates) {
    const jsonObjects = extractBalancedJsonObjects(candidate);
    for (const item of jsonObjects) {
      const obj = item.value;
      const hasExplicitEnvelope =
        "functionCall" in obj ||
        "function_call" in obj ||
        "tool_call" in obj ||
        "toolCall" in obj ||
        "args" in obj ||
        "arguments" in obj ||
        "parameters" in obj ||
        "params" in obj;

      // Avoid misinterpreting `{ "name": "item" }` args as a zero-arg tool call when preceded by a real tool header
      if (!hasExplicitEnvelope && findPrecedingToolName(candidate, item.start, knownToolSet)) {
        continue;
      }

      const extracted = extractCallFromJsonObject(obj);
      if (extracted) return extracted;
    }
  }

  // Strategy 2: Call expression syntax (`tool_name(k="v")` or `tool_name({"k":"v"})` or `tool_name()`)
  for (const candidate of candidates) {
    const callRegex = /\b([a-zA-Z][a-zA-Z0-9_.:-]{1,127})\s*\(/g;
    let match;
    while ((match = callRegex.exec(candidate)) !== null) {
      const fnName = match[1];
      if (!isValidToolName(fnName)) continue;

      const openParenIdx = match.index + match[0].length - 1;
      let depth = 0;
      let quoteChar = "";
      let escapeNext = false;
      let closeParenIdx = -1;

      for (let i = openParenIdx; i < candidate.length; i++) {
        const ch = candidate[i];
        if (quoteChar) {
          if (escapeNext) {
            escapeNext = false;
          } else if (ch === "\\") {
            escapeNext = true;
          } else if (ch === quoteChar) {
            quoteChar = "";
          }
          continue;
        }
        if (ch === '"' || ch === "'") {
          quoteChar = ch;
        } else if (ch === "(") {
          depth += 1;
        } else if (ch === ")") {
          depth -= 1;
          if (depth === 0) {
            closeParenIdx = i;
            break;
          }
        }
      }

      if (closeParenIdx !== -1) {
        const innerArgsText = candidate.slice(openParenIdx + 1, closeParenIdx);
        const parsedArgs = parseCallExpressionArgs(innerArgsText);
        if (parsedArgs !== null) {
          return { name: fnName, args: parsedArgs };
        }
      }
    }
  }

  // Strategy 3: AI Studio card DOM layout — tool name line followed by JSON args object
  const jsonObjectsInRaw = extractBalancedJsonObjects(raw);
  for (const item of jsonObjectsInRaw) {
    const headerTool = findPrecedingToolName(raw, item.start, knownToolSet);
    if (headerTool) {
      return {
        name: headerTool,
        args: item.value,
      };
    }
  }

  return null;
}

/**
 * Generate a tight, high-signal AI Studio System Instruction prompt tailored to the connected MCP preset/profile.
 * @param {Record<string, unknown>} rawConfig
 * @param {Array<{ name?: string, description?: string }>} [tools=[]]
 * @returns {string}
 */
export function buildSystemInstructionPrompt(rawConfig, tools = []) {
  const cfg = normalizeConfig(rawConfig);
  const presetInfo = PRESETS[/** @type {keyof typeof PRESETS} */ (cfg.preset)] || PRESETS.local;
  const toolNames = Array.isArray(tools)
    ? tools
        .map((t) => (t && typeof t.name === "string" ? t.name : ""))
        .filter(Boolean)
        .slice(0, 40)
    : [];

  const lines = [
    "You are connected to the user's real Erzysh MCP tools via Google AI Studio native Function Calling.",
    `Active target: ${presetInfo.label}${cfg.preset === "cloud" ? ` (profile: ${cfg.profile})` : ""}.`,
    "",
    "Rules for using tools effectively:",
    "1. Always emit native Function Calling requests (never ask the user to manually copy-paste commands when a tool exists).",
    "2. Inspect before mutating: read files, list items, or check status before calling write/edit/update/delete/run tools.",
    "3. Prefer targeted edits (edit_file) over overwriting whole files (write_file), and pass line ranges to read_file for large files.",
    "4. When targeting a physical PC or Android device via Cloud Hub, call list_devices first if device_id is unknown or offline.",
    "5. For Android UI automation, follow perceive -> act -> verify (get_ui_tree / capture_screen -> ui_action -> verify).",
    "6. For Erzysh academic tasks/events, use Asia/Jakarta (WIB) dates in YYYY-MM-DD and HH:mm format.",
    "7. Summarize tool results concisely and state clearly what changed or failed.",
  ];

  if (toolNames.length > 0) {
    lines.push("", `Available tools (${toolNames.length}): ${toolNames.join(", ")}`);
  }

  return lines.join("\n");
}
