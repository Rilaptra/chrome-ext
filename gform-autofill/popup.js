const DEFAULT_DATA = {
  npm: "2505030142",
  nama: "Rizqi Lasheva Purnama Putra",
  kelas: "TS 4",
  autoFillOnLoad: true
};

const form = document.getElementById("profile-form");
const npmInput = document.getElementById("npm");
const namaInput = document.getElementById("nama");
const kelasInput = document.getElementById("kelas");
const autoFillCheckbox = document.getElementById("autoFillOnLoad");
const fillNowBtn = document.getElementById("fill-now");
const statusEl = document.getElementById("status");

function showStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.className = isError ? "status error" : "status";
}

async function loadData() {
  const data = await chrome.storage.local.get(DEFAULT_DATA);
  npmInput.value = data.npm;
  namaInput.value = data.nama;
  kelasInput.value = data.kelas;
  autoFillCheckbox.checked = Boolean(data.autoFillOnLoad);
}

async function saveData() {
  const payload = {
    npm: npmInput.value.trim(),
    nama: namaInput.value.trim(),
    kelas: kelasInput.value.trim(),
    autoFillOnLoad: autoFillCheckbox.checked
  };
  await chrome.storage.local.set(payload);
  return payload;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  await saveData();
  showStatus("Data tersimpan!");
});

fillNowBtn.addEventListener("click", async () => {
  await saveData();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab?.id || !tab.url?.includes("docs.google.com/forms")) {
    showStatus("Buka halaman Google Form terlebih dahulu.", true);
    return;
  }

  try {
    const res = await chrome.tabs.sendMessage(tab.id, { action: "fillNow" });
    if (res?.filledCount > 0) {
      showStatus(`Berhasil mengisi ${res.filledCount} kolom!`);
    } else {
      showStatus("Kolom NPM/Nama/Kelas tidak ditemukan.", true);
    }
  } catch {
    showStatus("Refresh halaman Google Form lalu coba lagi.", true);
  }
});

loadData();
