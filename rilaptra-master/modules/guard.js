(() => {
  if (window.__rilaptraGuard) return;

  const LICENSE_SALT = "RILAPTRA_EXT_SALT_2026";
  const OWNER_MASTER_KEY = "cihuyyy";
  const LICENSE_TTL_MS = 86400000; // 24 hours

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

  function isValidLicense(data) {
    const { hwid, licenseKey, licenseActivatedAt } = data;
    if (typeof licenseActivatedAt !== "number" || Date.now() - licenseActivatedAt >= LICENSE_TTL_MS) {
      return false;
    }
    const trimmed = (licenseKey || "").trim();
    if (!trimmed) return false;
    if (trimmed === OWNER_MASTER_KEY) return true;
    if (!hwid || !/^[A-F0-9]{6}$/.test(hwid)) return false;
    const expected = `ERZ-${hwid}-${simpleCryptHash(hwid + LICENSE_SALT)}-PRO`;
    return trimmed.toUpperCase() === expected;
  }

  async function isModuleActive(moduleId) {
    const data = await chrome.storage.local.get([
      "enabledModules",
      "hwid",
      "licenseKey",
      "licenseActivatedAt"
    ]);
    if (!isValidLicense(data)) return false;
    const enabledModules = data.enabledModules || {};
    return enabledModules[moduleId] !== false;
  }

  function watchModule(moduleId, cb) {
    let lastValue = null;
    const evaluate = async () => {
      const active = await isModuleActive(moduleId);
      if (active !== lastValue) {
        lastValue = active;
        cb(active);
      }
    };
    evaluate();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (
        changes.enabledModules ||
        changes.hwid ||
        changes.licenseKey ||
        changes.licenseActivatedAt
      ) {
        evaluate();
      }
    });
  }

  window.__rilaptraGuard = { isModuleActive, watchModule };
})();
