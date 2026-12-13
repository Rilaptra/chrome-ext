import { classifyToolRisk, getOriginPattern, normalizeConfig, resolveEndpointUrl } from "./lib/mcp-protocol.js";

const BUILTIN_HOSTS = new Set([
  "https://aistudio.google.com/*",
  "http://127.0.0.1/*",
  "http://localhost/*",
  "https://erzysh.vercel.app/*",
]);

const MODE_DESCRIPTIONS = {
  manual: "Manual mode pauses on every detected AI Studio function call so you can inspect and click Run & Fill.",
  "auto-safe":
    "Auto-Safe auto-runs read-only tools (list/read/get/search/info) and pauses for 1-click approval on write/exec tools.",
  "auto-all": "Auto-All executes every detected tool automatically without pausing. Keep the HUD Pause switch visible.",
};

const els = {
  statusPill: /** @type {HTMLElement} */ (document.getElementById("status-pill")),
  presetButtons: Array.from(document.querySelectorAll(".preset-btn")),
  customUrlRow: /** @type {HTMLElement} */ (document.getElementById("custom-url-row")),
  customUrlInput: /** @type {HTMLInputElement} */ (document.getElementById("custom-url-input")),
  profileSelect: /** @type {HTMLSelectElement} */ (document.getElementById("profile-select")),
  modeSelect: /** @type {HTMLSelectElement} */ (document.getElementById("mode-select")),
  modeWarning: /** @type {HTMLElement} */ (document.getElementById("mode-warning")),
  modeInfo: /** @type {HTMLElement} */ (document.getElementById("mode-info")),
  tokenInput: /** @type {HTMLInputElement} */ (document.getElementById("token-input")),
  toggleTokenBtn: /** @type {HTMLButtonElement} */ (document.getElementById("toggle-token-btn")),
  autoSubmitCheckbox: /** @type {HTMLInputElement} */ (document.getElementById("auto-submit-checkbox")),
  testBtn: /** @type {HTMLButtonElement} */ (document.getElementById("test-btn")),
  copyDeclsBtn: /** @type {HTMLButtonElement} */ (document.getElementById("copy-decls-btn")),
  copyPromptBtn: /** @type {HTMLButtonElement} */ (document.getElementById("copy-prompt-btn")),
  resultBox: /** @type {HTMLElement} */ (document.getElementById("result-box")),
  resultTitle: /** @type {HTMLElement} */ (document.getElementById("result-title")),
  resultMeta: /** @type {HTMLElement} */ (document.getElementById("result-meta")),
  resultBody: /** @type {HTMLElement} */ (document.getElementById("result-body")),
  toolsPreview: /** @type {HTMLElement} */ (document.getElementById("tools-preview")),
  endpointPreview: /** @type {HTMLElement} */ (document.getElementById("endpoint-preview")),
  saveIndicator: /** @type {HTMLElement} */ (document.getElementById("save-indicator")),
};

let currentConfig = normalizeConfig(null);
/** @type {ReturnType<typeof setTimeout> | null} */
let saveTimer = null;

function setStatusPill(text, tone = "idle") {
  els.statusPill.textContent = text;
  els.statusPill.className = `status-pill status-${tone}`;
}

function showResult({ ok, title, meta = "", body = "", tools = [] }) {
  els.resultBox.classList.remove("hidden", "result-ok", "result-err");
  els.resultBox.classList.add(ok ? "result-ok" : "result-err");
  els.resultTitle.textContent = title;
  els.resultMeta.textContent = meta;
  els.resultBody.textContent = body;

  els.toolsPreview.replaceChildren();
  if (Array.isArray(tools) && tools.length > 0) {
    els.toolsPreview.classList.remove("hidden");
    for (const tool of tools.slice(0, 60)) {
      const name = typeof tool?.name === "string" ? tool.name : "";
      if (!name) continue;
      const risk = classifyToolRisk(name, tool?.annotations);
      const chip = document.createElement("span");
      chip.className = `tool-chip ${risk.level}`;
      chip.textContent = name;
      chip.title = `${risk.level.toUpperCase()} — ${risk.reason}`;
      els.toolsPreview.appendChild(chip);
    }
  } else {
    els.toolsPreview.classList.add("hidden");
  }
}

function readFormConfig() {
  const activePresetBtn = els.presetButtons.find((btn) => btn.classList.contains("active"));
  const preset = activePresetBtn?.getAttribute("data-preset") || currentConfig.preset;
  return normalizeConfig({
    ...currentConfig,
    preset,
    customUrl: els.customUrlInput.value,
    profile: els.profileSelect.value,
    mode: els.modeSelect.value,
    bearerToken: els.tokenInput.value,
    autoSubmit: els.autoSubmitCheckbox.checked,
  });
}

function renderForm(config) {
  currentConfig = normalizeConfig(config);
  for (const btn of els.presetButtons) {
    const isSelected = btn.getAttribute("data-preset") === currentConfig.preset;
    btn.classList.toggle("active", isSelected);
    btn.setAttribute("aria-pressed", String(isSelected));
  }

  els.customUrlRow.classList.toggle("hidden", currentConfig.preset !== "custom");
  els.customUrlInput.value = currentConfig.customUrl;
  els.profileSelect.value = currentConfig.profile;
  els.modeSelect.value = currentConfig.mode;
  els.tokenInput.value = currentConfig.bearerToken;
  els.autoSubmitCheckbox.checked = currentConfig.autoSubmit;

  els.modeWarning.classList.toggle("hidden", currentConfig.mode !== "auto-all");
  els.modeInfo.textContent = MODE_DESCRIPTIONS[currentConfig.mode] || MODE_DESCRIPTIONS.manual;

  try {
    const url = resolveEndpointUrl(currentConfig);
    els.endpointPreview.textContent = url;
    els.endpointPreview.title = url;
  } catch (err) {
    els.endpointPreview.textContent = err instanceof Error ? err.message : "Enter a valid URL";
  }
}

async function persistConfig(nextConfig) {
  currentConfig = normalizeConfig(nextConfig);
  els.saveIndicator.textContent = "Saving...";
  const res = await chrome.runtime.sendMessage({
    type: "SAVE_CONFIG",
    config: currentConfig,
  });
  if (res?.ok && res.config) {
    currentConfig = normalizeConfig(res.config);
    els.saveIndicator.textContent = "Saved";
  } else {
    els.saveIndicator.textContent = "Save failed";
  }
}

function scheduleSave() {
  const next = readFormConfig();
  renderForm(next);
  els.saveIndicator.textContent = "Saving...";
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void persistConfig(readFormConfig());
  }, 180);
}

/**
 * Request optional host permission synchronously within a click gesture for custom external origins.
 * Must be called BEFORE any unrelated `await` inside a click listener.
 */
async function ensureCustomOriginPermission(config) {
  if (config.preset !== "custom") return true;
  let endpointUrl;
  try {
    endpointUrl = resolveEndpointUrl(config);
  } catch {
    return true;
  }
  const originPattern = getOriginPattern(endpointUrl);
  if (!originPattern || BUILTIN_HOSTS.has(originPattern)) return true;
  try {
    return await chrome.permissions.request({ origins: [originPattern] });
  } catch {
    return false;
  }
}

async function copyText(text) {
  await navigator.clipboard.writeText(text);
}

async function onTestConnection() {
  const cfg = readFormConfig();
  const granted = await ensureCustomOriginPermission(cfg);
  if (!granted) {
    setStatusPill("Denied", "error");
    showResult({
      ok: false,
      title: "Host Permission Required",
      body: "Browser permission was denied for the custom MCP URL origin.",
    });
    return;
  }

  els.testBtn.disabled = true;
  setStatusPill("Testing...", "busy");
  try {
    await persistConfig(cfg);
    const res = await chrome.runtime.sendMessage({
      type: "TEST_CONNECTION",
      config: cfg,
    });
    if (res?.ok) {
      const serverLabel = `${res.serverInfo?.name || "MCP Server"} v${res.serverInfo?.version || "?"}`;
      setStatusPill(`${res.toolCount} tools`, "ok");
      showResult({
        ok: true,
        title: `Connected — ${serverLabel}`,
        meta: `${res.toolCount} tools · ${res.latencyMs}ms · MCP ${res.protocolVersion}`,
        body: `Endpoint: ${res.endpointUrl}`,
        tools: res.tools || [],
      });
    } else {
      setStatusPill("Error", "error");
      showResult({
        ok: false,
        title: "Connection Failed",
        meta: res?.latencyMs ? `${res.latencyMs}ms` : "",
        body: [res?.error || "Unknown connection error.", res?.hint || ""].filter(Boolean).join(" "),
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatusPill("Error", "error");
    showResult({ ok: false, title: "Connection Error", body: msg });
  } finally {
    els.testBtn.disabled = false;
  }
}

async function onCopyDeclarations() {
  const cfg = readFormConfig();
  const granted = await ensureCustomOriginPermission(cfg);
  if (!granted) {
    showResult({
      ok: false,
      title: "Host Permission Required",
      body: "Grant access to your Custom URL origin first.",
    });
    return;
  }

  els.copyDeclsBtn.disabled = true;
  const originalLabel = els.copyDeclsBtn.textContent;
  els.copyDeclsBtn.textContent = "Fetching declarations...";
  try {
    await persistConfig(cfg);
    const res = await chrome.runtime.sendMessage({
      type: "GET_GEMINI_DECLARATIONS",
      config: cfg,
    });
    if (!res?.ok || !res.json) {
      setStatusPill("Error", "error");
      showResult({
        ok: false,
        title: "Could Not Fetch Declarations",
        body: [res?.error || "Unknown error.", res?.hint || ""].filter(Boolean).join(" "),
      });
      return;
    }

    await copyText(res.json);
    const sourceLabel = res.source === "cloud-endpoint" ? "Cloud /gemini-tools" : "MCP tools/list";
    setStatusPill(`${res.count} tools`, "ok");
    showResult({
      ok: true,
      title: `Copied ${res.count} AI Studio Declarations`,
      meta: sourceLabel,
      body: "In Google AI Studio -> Run settings -> Function calling -> Edit, paste this JSON array and click Save.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showResult({ ok: false, title: "Copy Failed", body: msg });
  } finally {
    els.copyDeclsBtn.textContent = originalLabel;
    els.copyDeclsBtn.disabled = false;
  }
}

async function onCopySystemPrompt() {
  const cfg = readFormConfig();
  els.copyPromptBtn.disabled = true;
  try {
    await persistConfig(cfg);
    const res = await chrome.runtime.sendMessage({
      type: "GET_SYSTEM_PROMPT",
      config: cfg,
    });
    if (!res?.ok || !res.prompt) {
      showResult({ ok: false, title: "Prompt Generation Failed", body: res?.error || "Unknown error." });
      return;
    }
    await copyText(res.prompt);
    showResult({
      ok: true,
      title: "Copied System Instruction Prompt",
      meta: res.toolCount ? `${res.toolCount} cached tools` : cfg.preset,
      body: "Paste into Google AI Studio's System Instructions box to guide Gemini's tool usage.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showResult({ ok: false, title: "Copy Failed", body: msg });
  } finally {
    els.copyPromptBtn.disabled = false;
  }
}

function wireEvents() {
  for (const btn of els.presetButtons) {
    btn.addEventListener("click", () => {
      const preset = btn.getAttribute("data-preset") || "local";
      const next = normalizeConfig({ ...readFormConfig(), preset });
      renderForm(next);
      void persistConfig(next);
    });
  }

  els.customUrlInput.addEventListener("input", scheduleSave);
  els.tokenInput.addEventListener("input", scheduleSave);
  els.profileSelect.addEventListener("change", () => {
    const next = readFormConfig();
    renderForm(next);
    void persistConfig(next);
  });
  els.modeSelect.addEventListener("change", () => {
    const next = readFormConfig();
    renderForm(next);
    void persistConfig(next);
  });
  els.autoSubmitCheckbox.addEventListener("change", () => {
    const next = readFormConfig();
    renderForm(next);
    void persistConfig(next);
  });

  els.toggleTokenBtn.addEventListener("click", () => {
    const showing = els.tokenInput.type === "text";
    els.tokenInput.type = showing ? "password" : "text";
    els.toggleTokenBtn.textContent = showing ? "Show" : "Hide";
  });

  els.testBtn.addEventListener("click", () => {
    void onTestConnection();
  });
  els.copyDeclsBtn.addEventListener("click", () => {
    void onCopyDeclarations();
  });
  els.copyPromptBtn.addEventListener("click", () => {
    void onCopySystemPrompt();
  });
}

async function initPopup() {
  wireEvents();
  try {
    const res = await chrome.runtime.sendMessage({ type: "GET_CONFIG" });
    if (res?.ok && res.config) {
      renderForm(res.config);
    } else {
      renderForm(currentConfig);
    }
  } catch {
    renderForm(currentConfig);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  void initPopup();
});
