import {
  buildSystemInstructionPrompt,
  classifyToolRisk,
  DEFAULT_CONFIG,
  formatDeclarationsForAiStudio,
  getOriginPattern,
  mcpCallTool,
  mcpInitialize,
  mcpListTools,
  mcpToolsToGeminiDeclarations,
  normalizeConfig,
  normalizeGeminiDeclarationsPayload,
  resolveEndpointUrl,
  resolveGeminiToolsUrl,
} from "./lib/mcp-protocol.js";

const CONFIG_STORAGE_KEY = "erzyshBridgeConfig";
const SESSION_MAP_KEY = "erzyshBridgeSessions";
const TOOL_CACHE_KEY = "erzyshBridgeToolCache";

function getSessionStorageArea() {
  return chrome.storage.session ?? chrome.storage.local;
}

async function loadConfig() {
  const stored = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
  return normalizeConfig(stored[CONFIG_STORAGE_KEY]);
}

async function saveConfig(partial) {
  const current = await loadConfig();
  const next = normalizeConfig({ ...current, ...partial });
  await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: next });
  await syncActionBadge(next);
  return next;
}

async function syncActionBadge(config) {
  try {
    if (config.mode === "auto-all") {
      await chrome.action.setBadgeText({ text: "AUTO" });
      await chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
    } else if (config.mode === "auto-safe") {
      await chrome.action.setBadgeText({ text: "SAFE" });
      await chrome.action.setBadgeBackgroundColor({ color: "#059669" });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }
  } catch {
    // Non-fatal if action badge API is temporarily unavailable
  }
}

async function getSavedSessionId(endpointUrl) {
  const area = getSessionStorageArea();
  const data = await area.get(SESSION_MAP_KEY);
  const map = data[SESSION_MAP_KEY];
  if (map && typeof map === "object" && typeof map[endpointUrl] === "string") {
    return map[endpointUrl];
  }
  return "";
}

async function saveSessionId(endpointUrl, sessionId) {
  if (!sessionId) return;
  const area = getSessionStorageArea();
  const data = await area.get(SESSION_MAP_KEY);
  const existing = data[SESSION_MAP_KEY] && typeof data[SESSION_MAP_KEY] === "object" ? data[SESSION_MAP_KEY] : {};
  await area.set({
    [SESSION_MAP_KEY]: {
      ...existing,
      [endpointUrl]: sessionId,
    },
  });
}

async function saveToolCache(endpointUrl, tools) {
  const area = getSessionStorageArea();
  await area.set({
    [TOOL_CACHE_KEY]: {
      endpointUrl,
      tools,
      updatedAt: Date.now(),
    },
  });
}

async function getToolCache(endpointUrl) {
  const area = getSessionStorageArea();
  const data = await area.get(TOOL_CACHE_KEY);
  const cache = data[TOOL_CACHE_KEY];
  if (cache && cache.endpointUrl === endpointUrl && Array.isArray(cache.tools)) {
    return cache.tools;
  }
  return [];
}

function buildErrorHint(errorMessage, config, endpointUrl) {
  const msg = String(errorMessage || "");
  if (/401|403|unauthorized/i.test(msg)) {
    return "Server requires authentication. Enter your Bearer Token in the extension popup and retry.";
  }
  if (/127\.0\.0\.1|localhost/i.test(endpointUrl) && /network error|failed to fetch|timed out/i.test(msg)) {
    return "Local Ghost Agent is unreachable. Ensure ghost-agent is running on http://127.0.0.1:3333/mcp.";
  }
  if (config.preset === "custom" && /network error|failed to fetch/i.test(msg)) {
    const origin = getOriginPattern(endpointUrl);
    return origin
      ? `Check that ${endpointUrl} is reachable and host access is granted for ${origin}.`
      : "Check that your Custom MCP URL is valid and reachable.";
  }
  return "";
}

async function ensureHostPermissionHint(endpointUrl) {
  const origin = getOriginPattern(endpointUrl);
  if (!origin) return "";
  try {
    const allowed = await chrome.permissions.contains({ origins: [origin] });
    if (!allowed) {
      return `Host permission for ${origin} is not granted yet. Click Test Connection or Save in the popup to grant access.`;
    }
  } catch {
    // Ignore permission check failures on restricted schemes
  }
  return "";
}

async function handleTestConnection(overrideConfig) {
  const base = await loadConfig();
  const config = overrideConfig ? normalizeConfig({ ...base, ...overrideConfig }) : base;
  const endpointUrl = resolveEndpointUrl(config);
  const startedAt = Date.now();

  const permHint = await ensureHostPermissionHint(endpointUrl);
  try {
    const init = await mcpInitialize({
      url: endpointUrl,
      token: config.bearerToken,
      timeoutMs: 15_000,
    });
    if (init.sessionId) {
      await saveSessionId(endpointUrl, init.sessionId);
    }

    const listed = await mcpListTools({
      url: endpointUrl,
      token: config.bearerToken,
      sessionId: init.sessionId,
      timeoutMs: 20_000,
    });
    if (listed.sessionId) {
      await saveSessionId(endpointUrl, listed.sessionId);
    }
    await saveToolCache(endpointUrl, listed.tools);

    return {
      ok: true,
      endpointUrl,
      preset: config.preset,
      profile: config.profile,
      serverInfo: init.serverInfo,
      protocolVersion: init.protocolVersion,
      instructions: init.instructions,
      toolCount: listed.tools.length,
      tools: listed.tools,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      endpointUrl,
      error: message,
      hint: permHint || buildErrorHint(message, config, endpointUrl),
      latencyMs: Date.now() - startedAt,
    };
  }
}

async function handleListTools(overrideConfig) {
  const base = await loadConfig();
  const config = overrideConfig ? normalizeConfig({ ...base, ...overrideConfig }) : base;
  const endpointUrl = resolveEndpointUrl(config);
  const existingSession = await getSavedSessionId(endpointUrl);

  try {
    const listed = await mcpListTools({
      url: endpointUrl,
      token: config.bearerToken,
      sessionId: existingSession,
      timeoutMs: 20_000,
    });
    if (listed.sessionId) {
      await saveSessionId(endpointUrl, listed.sessionId);
    }
    await saveToolCache(endpointUrl, listed.tools);
    return {
      ok: true,
      endpointUrl,
      tools: listed.tools,
      toolCount: listed.tools.length,
    };
  } catch (firstErr) {
    // Retry once after fresh MCP initialize handshake in case server requires session init
    try {
      const init = await mcpInitialize({
        url: endpointUrl,
        token: config.bearerToken,
        timeoutMs: 15_000,
      });
      if (init.sessionId) {
        await saveSessionId(endpointUrl, init.sessionId);
      }
      const listed = await mcpListTools({
        url: endpointUrl,
        token: config.bearerToken,
        sessionId: init.sessionId,
        timeoutMs: 20_000,
      });
      await saveToolCache(endpointUrl, listed.tools);
      return {
        ok: true,
        endpointUrl,
        tools: listed.tools,
        toolCount: listed.tools.length,
      };
    } catch {
      const message = firstErr instanceof Error ? firstErr.message : String(firstErr);
      return {
        ok: false,
        endpointUrl,
        error: message,
        hint: buildErrorHint(message, config, endpointUrl),
      };
    }
  }
}

async function handleCallTool(message) {
  const base = await loadConfig();
  const config = message.config ? normalizeConfig({ ...base, ...message.config }) : base;
  const endpointUrl = resolveEndpointUrl(config);
  const toolName = typeof message.name === "string" ? message.name.trim() : "";
  const args = message.arguments && typeof message.arguments === "object" ? message.arguments : {};

  if (!toolName) {
    return { ok: false, error: "Missing tool name for CALL_TOOL." };
  }

  const cachedTools = await getToolCache(endpointUrl);
  const matchedTool = cachedTools.find((t) => t && t.name === toolName);
  const risk = classifyToolRisk(toolName, matchedTool?.annotations);
  const startedAt = Date.now();

  let sessionId = await getSavedSessionId(endpointUrl);

  try {
    if (!sessionId) {
      try {
        const init = await mcpInitialize({
          url: endpointUrl,
          token: config.bearerToken,
          timeoutMs: 12_000,
        });
        sessionId = init.sessionId || "";
        if (sessionId) await saveSessionId(endpointUrl, sessionId);
      } catch {
        // Proceed directly to tools/call for stateless MCP servers
      }
    }

    const callRes = await mcpCallTool({
      url: endpointUrl,
      name: toolName,
      arguments: args,
      token: config.bearerToken,
      sessionId,
      timeoutMs: 65_000,
    });
    if (callRes.sessionId) {
      await saveSessionId(endpointUrl, callRes.sessionId);
    }

    return {
      ok: true,
      endpointUrl,
      toolName,
      risk,
      isError: callRes.isError,
      result: callRes.result,
      text: callRes.text,
      responseObject: callRes.responseObject,
      responseJson: callRes.responseJson,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const fallbackObj = { ok: false, error: errMsg };
    return {
      ok: false,
      endpointUrl,
      toolName,
      risk,
      error: errMsg,
      hint: buildErrorHint(errMsg, config, endpointUrl),
      responseObject: fallbackObj,
      responseJson: JSON.stringify(fallbackObj, null, 2),
      durationMs: Date.now() - startedAt,
    };
  }
}

async function handleGetGeminiDeclarations(overrideConfig) {
  const base = await loadConfig();
  const config = overrideConfig ? normalizeConfig({ ...base, ...overrideConfig }) : base;
  const endpointUrl = resolveEndpointUrl(config);
  const geminiToolsUrl = resolveGeminiToolsUrl(config);

  // Fast path: try Cloud Hub's dedicated GET /api/mcp/gemini-tools?profile=... endpoint first
  if (geminiToolsUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      /** @type {Record<string, string>} */
      const headers = { Accept: "application/json" };
      if (config.bearerToken) {
        headers.Authorization = `Bearer ${config.bearerToken}`;
      }
      const res = await fetch(geminiToolsUrl, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
      if (res.ok) {
        const payload = await res.json();
        const declarations = normalizeGeminiDeclarationsPayload(payload);
        if (declarations.length > 0) {
          return {
            ok: true,
            source: "cloud-endpoint",
            endpointUrl: geminiToolsUrl,
            count: declarations.length,
            declarations,
            json: formatDeclarationsForAiStudio(declarations),
          };
        }
      }
    } catch {
      // Fall back cleanly to MCP tools/list + local Gemini schema converter
    } finally {
      clearTimeout(timer);
    }
  }

  const listed = await handleListTools(config);
  if (!listed.ok) {
    return listed;
  }

  const declarations = mcpToolsToGeminiDeclarations(listed.tools);
  return {
    ok: true,
    source: "mcp-tools-list",
    endpointUrl,
    count: declarations.length,
    declarations,
    json: formatDeclarationsForAiStudio(declarations),
  };
}

async function handleGetSystemPrompt(overrideConfig) {
  const base = await loadConfig();
  const config = overrideConfig ? normalizeConfig({ ...base, ...overrideConfig }) : base;
  let endpointUrl = "";
  try {
    endpointUrl = resolveEndpointUrl(config);
  } catch {
    endpointUrl = "";
  }
  const cachedTools = endpointUrl ? await getToolCache(endpointUrl) : [];
  const prompt = buildSystemInstructionPrompt(config, cachedTools);
  return {
    ok: true,
    prompt,
    toolCount: cachedTools.length,
  };
}

// Synchronous top-level MV3 lifecycle listeners
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    const existing = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
    if (!existing[CONFIG_STORAGE_KEY]) {
      await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: DEFAULT_CONFIG });
    }
  }
  const config = await loadConfig();
  await syncActionBadge(config);
});

chrome.runtime.onStartup.addListener(async () => {
  const config = await loadConfig();
  await syncActionBadge(config);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object" || typeof message.type !== "string") {
    return false;
  }

  (async () => {
    try {
      switch (message.type) {
        case "GET_CONFIG": {
          const config = await loadConfig();
          let endpointUrl = "";
          try {
            endpointUrl = resolveEndpointUrl(config);
          } catch {
            endpointUrl = "";
          }
          sendResponse({ ok: true, config, endpointUrl });
          return;
        }
        case "SAVE_CONFIG": {
          const config = await saveConfig(message.config || {});
          let endpointUrl = "";
          try {
            endpointUrl = resolveEndpointUrl(config);
          } catch {
            endpointUrl = "";
          }
          sendResponse({ ok: true, config, endpointUrl });
          return;
        }
        case "TEST_CONNECTION": {
          const result = await handleTestConnection(message.config);
          sendResponse(result);
          return;
        }
        case "LIST_TOOLS": {
          const result = await handleListTools(message.config);
          sendResponse(result);
          return;
        }
        case "CALL_TOOL": {
          const result = await handleCallTool(message);
          sendResponse(result);
          return;
        }
        case "GET_GEMINI_DECLARATIONS": {
          const result = await handleGetGeminiDeclarations(message.config);
          sendResponse(result);
          return;
        }
        case "GET_SYSTEM_PROMPT": {
          const result = await handleGetSystemPrompt(message.config);
          sendResponse(result);
          return;
        }
        case "CHECK_UPDATES": {
          const result = await checkLatestRelease();
          sendResponse(result);
          return;
        }
        case "CLEAR_BADGE": {
          await chrome.action.setBadgeText({ text: "" });
          sendResponse({ ok: true });
          return;
        }
        case "AUTO_UPDATE": {
          const result = await handleAutoUpdate();
          sendResponse(result);
          return;
        }
        default: {
          sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
        }
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      sendResponse({ ok: false, error: errorMsg });
    }
  })();

  return true;
});


// --- Rilaptra Controller Update Checker ---
const RELEASE_URL = "https://api.github.com/repos/Rilaptra/chrome-ext/releases/latest";
const ALARM_NAME = "check-rilaptra-updates";
const CHECK_INTERVAL_MINUTES = 360;

function normalizeReleaseTag(tag) {
  return (tag || "").replace(/^v/i, "").trim();
}

function isNewerReleaseTag(latestTag, seenTag) {
  const latest = normalizeReleaseTag(latestTag);
  if (!latest) return false;
  const seen = normalizeReleaseTag(seenTag);
  if (!seen) return true;
  if (latest === seen) return false;

  const a = latest.split(".").map((n) => parseInt(n, 10) || 0);
  const b = seen.split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff > 0;
  }
  return latest !== seen;
}

async function checkLatestRelease() {
  try {
    const response = await fetch(RELEASE_URL, {
      headers: { Accept: "application/vnd.github+json" }
    });
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status}`);
    }
    const data = await response.json();
    const latestRelease = {
      tag: data.tag_name || "",
      name: data.name || data.tag_name || "Latest Release",
      notes: data.body || "",
      url: data.html_url || "https://github.com/Rilaptra/chrome-ext/releases/latest",
      checkedAt: new Date().toISOString()
    };

    const installedVersion = chrome.runtime.getManifest().version;
    await chrome.storage.local.set({ latestRelease });

    if (isNewerReleaseTag(latestRelease.tag, installedVersion)) {
      await chrome.action.setBadgeText({ text: "NEW" });
      await chrome.action.setBadgeBackgroundColor({ color: "#3b82f6" });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }

    return { ok: true, latestRelease, installedVersion };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function handleAutoUpdate() {
  try {
    const res = await chrome.runtime.sendNativeMessage("com.rilaptra.updater", {
      action: "update"
    });
    if (res?.ok) {
      await chrome.action.setBadgeText({ text: "" });
      if (res.tag) {
        await chrome.storage.local.set({ seenReleaseTag: res.tag });
      }
      setTimeout(() => chrome.runtime.reload(), 250);
      return { ok: true, reloading: true, tag: res.tag || "" };
    }
    return { ok: false, error: res?.error || "Updater failed." };
  } catch (error) {
    const msg = error?.message || String(error);
    const needsHostSetup = /not found|forbidden|specified native messaging host/i.test(msg);
    return { ok: false, needsHostSetup, error: msg };
  }
}

async function ensureUpdateAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureUpdateAlarm();
  await checkLatestRelease();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureUpdateAlarm();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    checkLatestRelease();
  }
});
