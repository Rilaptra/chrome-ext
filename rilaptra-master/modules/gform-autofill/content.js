window.__rilaptraGuard?.watchModule('gform-autofill', (active) => { if (!active || window.__rilaptraGformStarted) return; window.__rilaptraGformStarted = true;
const DEFAULT_DATA = {
  npm: "2505030142",
  nama: "Rizqi Lasheva Purnama Putra",
  kelas: "TS 4",
  autoFillOnLoad: true
};

function normalizeText(str) {
  return (str || "")
    .toLowerCase()
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCompact(str) {
  return normalizeText(str).replace(/\s+/g, "");
}

function setNativeInputValue(el, value) {
  if (!el) return false;
  const proto = el.tagName === "TEXTAREA"
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

  el.focus();
  if (nativeSetter) {
    nativeSetter.call(el, value);
  } else {
    el.value = value;
  }

  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
  return true;
}

function selectRadioOrCheckbox(container, targetValue) {
  const targetNorm = normalizeText(targetValue);
  const targetCompact = normalizeCompact(targetValue);
  if (!targetNorm) return false;

  const options = container.querySelectorAll('[role="radio"], [role="checkbox"]');
  for (const opt of options) {
    const labelText =
      opt.getAttribute("aria-label") ||
      opt.getAttribute("data-value") ||
      opt.textContent ||
      "";
    const optNorm = normalizeText(labelText);
    const optCompact = normalizeCompact(labelText);

    if (
      optNorm === targetNorm ||
      optCompact === targetCompact ||
      optNorm.includes(targetNorm)
    ) {
      if (opt.getAttribute("aria-checked") !== "true") {
        opt.click();
      }
      return true;
    }
  }
  return false;
}

function fillQuestionItem(item, data, forceOverwrite = false) {
  const headingEl = item.querySelector('[role="heading"]');
  if (!headingEl) return false;

  const title = normalizeText(headingEl.textContent);
  let fieldKey = null;

  if (/\bnpm\b/.test(title) || title.includes("nomor pokok")) {
    fieldKey = "npm";
  } else if (title.includes("nama") && !title.includes("file")) {
    fieldKey = "nama";
  } else if (title.includes("kelas")) {
    fieldKey = "kelas";
  }

  if (!fieldKey || !data[fieldKey]) return false;

  const value = data[fieldKey];

  // Cek apakah pertanyaan berbentuk pilihan (radio / checkbox)
  const hasChoices = item.querySelector('[role="radio"], [role="checkbox"]');
  if (hasChoices) {
    return selectRadioOrCheckbox(item, value);
  }

  // Cek input teks / textarea
  const input = item.querySelector(
    'input[type="text"], input[type="number"], input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea'
  );
  if (input) {
    if (!forceOverwrite && input.value && input.value.trim() !== "") {
      return false;
    }
    return setNativeInputValue(input, value);
  }

  return false;
}

async function runAutofill(forceOverwrite = false) {
  const stored = await chrome.storage.local.get(DEFAULT_DATA);
  const data = { ...DEFAULT_DATA, ...stored };

  if (!forceOverwrite && !data.autoFillOnLoad) {
    return { filledCount: 0, skipped: true };
  }

  const items = document.querySelectorAll('[role="listitem"]');
  let filledCount = 0;

  for (const item of items) {
    if (fillQuestionItem(item, data, forceOverwrite)) {
      filledCount++;
    }
  }

  return { filledCount, skipped: false };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === "fillNow") {
    (async () => {
      const result = await runAutofill(true);
      sendResponse(result);
    })();
    return true;
  }
});

// Jalankan otomatis saat halaman selesai dimuat
(async () => {
  // Tunggu sebentar agar komponen Google Form selesai terinisialisasi
  await new Promise((r) => setTimeout(r, 600));
  await runAutofill(false);
})();

});