const KNOWN_PREFIXES = [
  "aistudio-autoset",
  "aistudio-bridge",
  "zai-paste-splitter",
  "gform-autofill",
  "rilaptra"
];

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

async function init() {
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
