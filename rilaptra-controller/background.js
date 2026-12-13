const RELEASE_URL = "https://api.github.com/repos/Rilaptra/chrome-ext/releases/latest";
const ALARM_NAME = "check-rilaptra-updates";
const CHECK_INTERVAL_MINUTES = 360; // 6 hours

function normalizeTag(tag) {
  return (tag || "").replace(/^v/i, "").trim();
}

function isNewerTag(latestTag, seenTag) {
  const latest = normalizeTag(latestTag);
  if (!latest) return false;
  const seen = normalizeTag(seenTag);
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

    const { seenReleaseTag } = await chrome.storage.local.get("seenReleaseTag");
    await chrome.storage.local.set({ latestRelease });

    if (isNewerTag(latestRelease.tag, seenReleaseTag)) {
      await chrome.action.setBadgeText({ text: "NEW" });
      await chrome.action.setBadgeBackgroundColor({ color: "#3b82f6" });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }

    return { ok: true, latestRelease };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureAlarm();
  await checkLatestRelease();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    checkLatestRelease();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "CHECK_UPDATES") {
    checkLatestRelease().then(sendResponse);
    return true;
  }
  if (message?.type === "CLEAR_BADGE") {
    chrome.action.setBadgeText({ text: "" }).then(() => sendResponse({ ok: true }));
    return true;
  }
});
