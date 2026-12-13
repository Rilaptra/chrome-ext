import {
  normalizeConfig,
  resolveEndpointUrl
} from "./lib/mcp-protocol.js";

const LICENSE_SALT = "RILAPTRA_EXT_SALT_2026";
const OWNER_MASTER_KEY = "cihuyyy";
const LICENSE_TTL_MS = 86400000;

const MODULES = [
  { id: "aistudio-autoset", name: "AI Studio Autoset", desc: "Auto-configure AI Studio system instructions" },
  { id: "aistudio-bridge", name: "AI Studio MCP Bridge", desc: "Bridge AI Studio function calling to MCP" },
  { id: "zai-paste-splitter", name: "Z.ai Paste Splitter", desc: "Split large pastes on chat.z.ai" },
  { id: "gform-autofill", name: "GForm Autofill", desc: "Auto-fill Google Forms student fields" }
];

// --- License Gate ---
const lockScreenEl = document.getElementById("lockScreen");
const unlockedViewEl = document.getElementById("unlockedView");
const extCountEl = document.getElementById("extCount");
const hwidDisplayEl = document.getElementById("hwidDisplay");
const licenseInputEl = document.getElementById("licenseInput");
const activateBtn = document.getElementById("activateBtn");
const lockErrorEl = document.getElementById("lockError");
const lockBtn = document.getElementById("lockBtn");

function simpleCryptHash(input) {
  let h1 = 5381;
  let h2 = 1777;
  for (let i = 0; i < input.length; i++) {
    const cVal = input.charCodeAt(i);
    h1 = ((h1 * 33) ^ cVal) & 0x7fffffff;
    h2 = ((h2 * 37) ^ (cVal * 11)) & 0x7fffffff;
  }
  return (h1.toString(16) + h2.toString(16)).toUpperCase().slice(0, 8);
}

async function getOrCreateHwid() {
  const { hwid } = await chrome.storage.local.get("hwid");
  if (hwid && /^[A-F0-9]{6}$/.test(hwid)) return hwid;
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  const newHwid = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  await chrome.storage.local.set({ hwid: newHwid });
  return newHwid;
}

function isValidLicenseKey(rawKey, hwid) {
  const trimmed = (rawKey || "").trim();
  if (!trimmed) return false;
  if (trimmed === OWNER_MASTER_KEY) return true;
  const expected = `ERZ-${hwid}-${simpleCryptHash(hwid + LICENSE_SALT)}-PRO`;
  return trimmed.toUpperCase() === expected;
}

function showLockScreen(hwid) {
  unlockedViewEl.classList.add("hidden");
  lockScreenEl.classList.remove("hidden");
  extCountEl.textContent = "Locked";
  hwidDisplayEl.textContent = hwid;
  lockErrorEl.textContent = "";
}

// --- Tabs ---
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${target}`));
  });
});

// --- Tab 1: Suite (Modules + Updates) ---
const extListEl = document.getElementById("extList");
const checkUpdatesBtn = document.getElementById("checkUpdatesBtn");
const autoUpdateBtn = document.getElementById("autoUpdateBtn");
const releaseBoxEl = document.getElementById("releaseBox");
const releaseTagEl = document.getElementById("releaseTag");
const releaseLinkEl = document.getElementById("releaseLink");
const releaseNotesEl = document.getElementById("releaseNotes");
const statusErrorEl = document.getElementById("statusError");

async function renderModules() {
  const { enabledModules = {} } = await chrome.storage.local.get("enabledModules");
  extListEl.innerHTML = "";
  let activeCount = 0;

  for (const mod of MODULES) {
    const isEnabled = enabledModules[mod.id] !== false;
    if (isEnabled) activeCount++;

    const item = document.createElement("div");
    item.className = "ext-item";

    const info = document.createElement("div");
    const name = document.createElement("div");
    name.className = "ext-name";
    name.textContent = mod.name;
    const meta = document.createElement("div");
    meta.className = "ext-meta";
    meta.textContent = mod.desc;
    info.append(name, meta);

    const label = document.createElement("label");
    label.className = "switch";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = isEnabled;
    checkbox.addEventListener("change", async () => {
      const current = (await chrome.storage.local.get("enabledModules")).enabledModules || {};
      current[mod.id] = checkbox.checked;
      await chrome.storage.local.set({ enabledModules: current });
      const count = MODULES.filter((m) => current[m.id] !== false).length;
      extCountEl.textContent = `${count}/4 active`;
    });
    const slider = document.createElement("span");
    slider.className = "slider";
    label.append(checkbox, slider);

    item.append(info, label);
    extListEl.appendChild(item);
  }

  extCountEl.textContent = `${activeCount}/4 active`;
}

function renderRelease(release) {
  if (!release || !release.tag) {
    releaseBoxEl.classList.remove("visible");
    return;
  }
  const current = `v${chrome.runtime.getManifest().version}`;
  releaseTagEl.textContent = `${release.tag} (installed: ${current})`;
  releaseLinkEl.href = release.url;
  releaseNotesEl.textContent = release.notes?.trim() || "No release notes provided.";
  releaseBoxEl.classList.add("visible");
}

checkUpdatesBtn.addEventListener("click", async () => {
  statusErrorEl.textContent = "";
  checkUpdatesBtn.disabled = true;
  checkUpdatesBtn.textContent = "Checking...";
  try {
    const result = await chrome.runtime.sendMessage({ type: "CHECK_UPDATES" });
    if (result?.ok) {
      renderRelease(result.latestRelease);
      if (result.latestRelease?.tag) {
        await chrome.storage.local.set({ seenReleaseTag: result.latestRelease.tag });
        chrome.runtime.sendMessage({ type: "CLEAR_BADGE" });
      }
    } else {
      statusErrorEl.textContent = result?.error || "Failed to check updates.";
    }
  } catch (err) {
    statusErrorEl.textContent = err.message || "Failed to check updates.";
  } finally {
    checkUpdatesBtn.disabled = false;
    checkUpdatesBtn.textContent = "Check Updates";
  }
});

autoUpdateBtn.addEventListener("click", async () => {
  statusErrorEl.textContent = "";
  autoUpdateBtn.disabled = true;
  autoUpdateBtn.textContent = "Updating...";
  try {
    const result = await chrome.runtime.sendMessage({ type: "AUTO_UPDATE" });
    if (result?.ok) {
      autoUpdateBtn.textContent = `Updated ${result.tag || ""}!`;
      setTimeout(() => window.close(), 400);
      return;
    }
    if (result?.needsHostSetup) {
      const cmd = `irm "https://raw.githubusercontent.com/Rilaptra/chrome-ext/main/install.ps1?t=${Date.now()}" | iex`;
      await navigator.clipboard.writeText(cmd).catch(() => {});
      statusErrorEl.textContent = "Updater host not registered yet. Re-run install.ps1 once (command copied to clipboard).";
    } else {
      statusErrorEl.textContent = result?.error || "Auto update failed.";
    }
  } catch (err) {
    statusErrorEl.textContent = err.message || "Auto update failed.";
  } finally {
    autoUpdateBtn.disabled = false;
    autoUpdateBtn.textContent = "Auto Update";
  }
});

// --- Tab 2: AI Bridge ---
let bridgeConfig = null;
const statusPillEl = document.getElementById("status-pill");
const saveIndicatorEl = document.getElementById("save-indicator");
const presetBtns = document.querySelectorAll(".preset-btn");
const customUrlRowEl = document.getElementById("custom-url-row");
const customUrlInputEl = document.getElementById("custom-url-input");
const profileSelectEl = document.getElementById("profile-select");
const modeSelectEl = document.getElementById("mode-select");
const modeWarningEl = document.getElementById("mode-warning");
const modeInfoEl = document.getElementById("mode-info");
const tokenInputEl = document.getElementById("token-input");
const toggleTokenBtn = document.getElementById("toggle-token-btn");
const autoSubmitCheckbox = document.getElementById("auto-submit-checkbox");
const testBtn = document.getElementById("test-btn");
const copyDeclsBtn = document.getElementById("copy-decls-btn");
const copyPromptBtn = document.getElementById("copy-prompt-btn");
const resultBoxEl = document.getElementById("result-box");
const resultTitleEl = document.getElementById("result-title");
const resultMetaEl = document.getElementById("result-meta");
const resultBodyEl = document.getElementById("result-body");
const endpointPreviewEl = document.getElementById("endpoint-preview");
const toolsPreviewEl = document.getElementById("tools-preview");

function updateBridgeUI() {
  if (!bridgeConfig) return;
  presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === bridgeConfig.preset));
  customUrlRowEl.classList.toggle("hidden", bridgeConfig.preset !== "custom");
  customUrlInputEl.value = bridgeConfig.customUrl || "";
  profileSelectEl.value = bridgeConfig.profile || "safe";
  modeSelectEl.value = bridgeConfig.mode || "manual";
  tokenInputEl.value = bridgeConfig.token || "";
  autoSubmitCheckbox.checked = Boolean(bridgeConfig.autoSubmit);

  modeWarningEl.classList.toggle("hidden", bridgeConfig.mode !== "auto");
  if (bridgeConfig.mode === "auto") {
    modeWarningEl.textContent = "Full Auto executes all tool calls without confirmation.";
  }
  modeInfoEl.classList.toggle("hidden", bridgeConfig.mode !== "semi-auto");
  if (bridgeConfig.mode === "semi-auto") {
    modeInfoEl.textContent = "Semi-Auto runs safe read-only tools automatically.";
  }

  endpointPreviewEl.textContent = `Endpoint: ${resolveEndpointUrl(bridgeConfig)}`;
}

async function saveBridgeConfig() {
  bridgeConfig = normalizeConfig(bridgeConfig);
  const res = await chrome.runtime.sendMessage({ type: "SAVE_CONFIG", config: bridgeConfig });
  if (res?.ok) {
    bridgeConfig = res.config;
    saveIndicatorEl.textContent = "Saved";
    setTimeout(() => { saveIndicatorEl.textContent = ""; }, 1500);
  }
  updateBridgeUI();
}

async function initBridgeTab() {
  const res = await chrome.runtime.sendMessage({ type: "GET_CONFIG" });
  bridgeConfig = normalizeConfig(res?.config || {});
  updateBridgeUI();
}

presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    bridgeConfig.preset = btn.dataset.preset;
    saveBridgeConfig();
  });
});
customUrlInputEl.addEventListener("change", () => {
  bridgeConfig.customUrl = customUrlInputEl.value.trim();
  saveBridgeConfig();
});
profileSelectEl.addEventListener("change", () => {
  bridgeConfig.profile = profileSelectEl.value;
  saveBridgeConfig();
});
modeSelectEl.addEventListener("change", () => {
  bridgeConfig.mode = modeSelectEl.value;
  saveBridgeConfig();
});
tokenInputEl.addEventListener("change", () => {
  bridgeConfig.token = tokenInputEl.value;
  saveBridgeConfig();
});
autoSubmitCheckbox.addEventListener("change", () => {
  bridgeConfig.autoSubmit = autoSubmitCheckbox.checked;
  saveBridgeConfig();
});
toggleTokenBtn.addEventListener("click", () => {
  const isPwd = tokenInputEl.type === "password";
  tokenInputEl.type = isPwd ? "text" : "password";
  toggleTokenBtn.textContent = isPwd ? "Hide" : "Show";
});

testBtn.addEventListener("click", async () => {
  statusPillEl.textContent = "Testing...";
  resultBoxEl.classList.remove("hidden");
  resultTitleEl.textContent = "Testing MCP connection...";
  resultMetaEl.textContent = "";
  resultBodyEl.textContent = "";
  const res = await chrome.runtime.sendMessage({ type: "TEST_CONNECTION" });
  if (res?.ok) {
    statusPillEl.textContent = "Connected";
    resultTitleEl.textContent = "Connection OK";
    resultMetaEl.textContent = `${res.tools?.length || 0} tools available`;
    toolsPreviewEl.textContent = (res.tools || []).map((t) => t.name).join(", ");
  } else {
    statusPillEl.textContent = "Error";
    resultTitleEl.textContent = "Connection Failed";
    resultBodyEl.textContent = res?.error || "Unknown error";
  }
});

copyDeclsBtn.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "GET_GEMINI_DECLARATIONS" });
  if (res?.ok) {
    await navigator.clipboard.writeText(JSON.stringify(res.declarations, null, 2));
    saveIndicatorEl.textContent = "Declarations copied";
    setTimeout(() => { saveIndicatorEl.textContent = ""; }, 1500);
  }
});

copyPromptBtn.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "GET_SYSTEM_PROMPT" });
  if (res?.ok) {
    await navigator.clipboard.writeText(res.prompt || "");
    saveIndicatorEl.textContent = "Prompt copied";
    setTimeout(() => { saveIndicatorEl.textContent = ""; }, 1500);
  }
});

// --- Tab 3: GForm ---
const DEFAULT_GFORM = {
  npm: "2505030142",
  nama: "Rizqi Lasheva Purnama Putra",
  kelas: "TS 4",
  autoFillOnLoad: true
};
const profileFormEl = document.getElementById("profile-form");
const npmEl = document.getElementById("npm");
const namaEl = document.getElementById("nama");
const kelasEl = document.getElementById("kelas");
const autoFillOnLoadEl = document.getElementById("autoFillOnLoad");
const fillNowBtn = document.getElementById("fill-now");
const gformStatusEl = document.getElementById("status");

async function initGformTab() {
  const data = await chrome.storage.local.get(DEFAULT_GFORM);
  npmEl.value = data.npm;
  namaEl.value = data.nama;
  kelasEl.value = data.kelas;
  autoFillOnLoadEl.checked = data.autoFillOnLoad;
}

profileFormEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  await chrome.storage.local.set({
    npm: npmEl.value.trim(),
    nama: namaEl.value.trim(),
    kelas: kelasEl.value.trim(),
    autoFillOnLoad: autoFillOnLoadEl.checked
  });
  gformStatusEl.textContent = "Saved!";
  setTimeout(() => { gformStatusEl.textContent = ""; }, 1500);
});

fillNowBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, { action: "fillNow" }, () => {
      if (chrome.runtime.lastError) {
        gformStatusEl.textContent = "Open a Google Form tab first.";
      } else {
        gformStatusEl.textContent = "Triggered!";
      }
    });
  }
});

// --- Unlock / Init ---
async function showUnlockedView() {
  lockScreenEl.classList.add("hidden");
  unlockedViewEl.classList.remove("hidden");

  await renderModules();
  await initBridgeTab();
  await initGformTab();

  const { latestRelease } = await chrome.storage.local.get("latestRelease");
  if (latestRelease) {
    renderRelease(latestRelease);
    if (latestRelease.tag) {
      await chrome.storage.local.set({ seenReleaseTag: latestRelease.tag });
      chrome.runtime.sendMessage({ type: "CLEAR_BADGE" });
    }
  }
}

async function handleActivate() {
  lockErrorEl.textContent = "";
  const hwid = await getOrCreateHwid();
  const rawKey = licenseInputEl.value.trim();
  if (!isValidLicenseKey(rawKey, hwid)) {
    lockErrorEl.textContent = "Invalid license key.";
    return;
  }
  const key = rawKey === OWNER_MASTER_KEY ? OWNER_MASTER_KEY : rawKey.toUpperCase();
  await chrome.storage.local.set({
    licenseKey: key,
    licenseActivatedAt: Date.now()
  });
  licenseInputEl.value = "";
  await showUnlockedView();
}

activateBtn.addEventListener("click", handleActivate);
licenseInputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleActivate();
});

lockBtn.addEventListener("click", async () => {
  await chrome.storage.local.remove(["licenseKey", "licenseActivatedAt"]);
  const hwid = await getOrCreateHwid();
  showLockScreen(hwid);
});

async function init() {
  const hwid = await getOrCreateHwid();
  const { licenseKey, licenseActivatedAt } = await chrome.storage.local.get([
    "licenseKey",
    "licenseActivatedAt"
  ]);
  const isFresh =
    typeof licenseActivatedAt === "number" &&
    Date.now() - licenseActivatedAt < LICENSE_TTL_MS;

  if (isFresh && isValidLicenseKey(licenseKey, hwid)) {
    await showUnlockedView();
  } else {
    showLockScreen(hwid);
  }
}

init();
