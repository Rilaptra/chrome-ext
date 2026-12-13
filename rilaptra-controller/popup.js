const KNOWN_PREFIXES = [
  "ai studio auto-settings",
  "erzysh",
  "aistudio-autoset",
  "aistudio-bridge",
  "z.ai paste splitter",
  "zai-paste-splitter",
  "gform autofill",
  "gform-autofill",
  "rilaptra"
];

const LICENSE_SALT = "RILAPTRA_EXT_SALT_2026";
const OWNER_MASTER_KEY = "cihuyyy";
const LICENSE_TTL_MS = 86400000; // 24 hours

const lockScreenEl = document.getElementById("lockScreen");
const unlockedViewEl = document.getElementById("unlockedView");
const hwidDisplayEl = document.getElementById("hwidDisplay");
const licenseInputEl = document.getElementById("licenseInput");
const activateBtn = document.getElementById("activateBtn");
const lockErrorEl = document.getElementById("lockError");
const lockBtn = document.getElementById("lockBtn");

const extListEl = document.getElementById("extList");
const extCountEl = document.getElementById("extCount");
const checkUpdatesBtn = document.getElementById("checkUpdatesBtn");
const releaseBoxEl = document.getElementById("releaseBox");
const releaseTagEl = document.getElementById("releaseTag");
const releaseLinkEl = document.getElementById("releaseLink");
const releaseNotesEl = document.getElementById("releaseNotes");
const statusErrorEl = document.getElementById("statusError");

function isRilaptraExtension(ext) {
  if (ext.id === chrome.runtime.id || ext.type !== "extension") {
    return false;
  }
  const haystack = `${ext.name} ${ext.shortName || ""} ${ext.description || ""}`.toLowerCase();
  return KNOWN_PREFIXES.some((prefix) => haystack.includes(prefix));
}

function renderExtensions(extensions) {
  extListEl.innerHTML = "";
  extCountEl.textContent = `${extensions.length} extension${extensions.length === 1 ? "" : "s"}`;

  if (extensions.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No matching Rilaptra extensions installed.";
    extListEl.appendChild(empty);
    return;
  }

  for (const ext of extensions) {
    const item = document.createElement("div");
    item.className = "ext-item";

    const info = document.createElement("div");
    info.className = "ext-info";

    const name = document.createElement("div");
    name.className = "ext-name";
    name.textContent = ext.name;
    name.title = ext.name;

    const meta = document.createElement("div");
    meta.className = "ext-meta";
    meta.textContent = `v${ext.version} • ${ext.enabled ? "Enabled" : "Disabled"}`;

    info.appendChild(name);
    info.appendChild(meta);

    const label = document.createElement("label");
    label.className = "switch";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = ext.enabled;
    checkbox.addEventListener("change", async () => {
      checkbox.disabled = true;
      try {
        await chrome.management.setEnabled(ext.id, checkbox.checked);
        meta.textContent = `v${ext.version} • ${checkbox.checked ? "Enabled" : "Disabled"}`;
      } catch (err) {
        checkbox.checked = !checkbox.checked;
        statusErrorEl.textContent = `Failed to toggle ${ext.name}: ${err.message}`;
      } finally {
        checkbox.disabled = false;
      }
    });

    const slider = document.createElement("span");
    slider.className = "slider";

    label.appendChild(checkbox);
    label.appendChild(slider);

    item.appendChild(info);
    item.appendChild(label);
    extListEl.appendChild(item);
  }
}

function renderRelease(release) {
  if (!release || !release.tag) {
    releaseBoxEl.classList.remove("visible");
    return;
  }
  releaseTagEl.textContent = release.tag;
  releaseLinkEl.href = release.url;
  releaseNotesEl.textContent = release.notes?.trim() || "No release notes provided.";
  releaseBoxEl.classList.add("visible");
}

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
  if (hwid && /^[A-F0-9]{6}$/.test(hwid)) {
    return hwid;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  const newHwid = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  await chrome.storage.local.set({ hwid: newHwid });
  return newHwid;
}

function isValidLicenseKey(rawKey, hwid) {
  const trimmed = (rawKey || "").trim();
  if (!trimmed) return false;
  if (trimmed === OWNER_MASTER_KEY) return true;
  const key = trimmed.toUpperCase();
  const expectedKey = `ERZ-${hwid}-${simpleCryptHash(hwid + LICENSE_SALT)}-PRO`;
  return key === expectedKey;
}

function showLockScreen(hwid) {
  unlockedViewEl.classList.add("hidden");
  lockScreenEl.classList.remove("hidden");
  extCountEl.textContent = "Locked";
  hwidDisplayEl.textContent = hwid;
  lockErrorEl.textContent = "";
}

async function showUnlockedView() {
  lockScreenEl.classList.add("hidden");
  unlockedViewEl.classList.remove("hidden");

  const all = await chrome.management.getAll();
  const matching = all
    .filter(isRilaptraExtension)
    .sort((a, b) => a.name.localeCompare(b.name));
  renderExtensions(matching);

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

init();
