// Z.ai Paste Splitter — intercept paste panjang, pecah jadi beberapa pesan berurutan.

// ============================= KONFIG =============================
const CHUNK_SIZE = 48_236;        // karakter per bagian → 0–48235, 48236–96471, dst
const DELAY_ANTAR = 1_000;        // jeda (ms) setelah AI selesai menjawab
const MAX_WAIT = 600_000;         // maks nunggu AI kelar jawab (10 menit)
const STABLE_NO_SIGNAL = 8_000;   // fallback: halaman stabil selama ini → anggap AI udah kelar
const SPLIT_ON_NEWLINE = false;   // true = potong di newline terakhir biar gak motong kalimat
const ADD_HEADER = false;         // true = tambahin "[Bagian n/N]" biar AI paham ini potongan dokumen
// ===================================================================

let running = false;
let cancelled = false;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ---------- cari editor input chat ---------- */

function resolveEditor(target: EventTarget | null): HTMLElement | null {
  const el =
    target instanceof HTMLElement
      ? target
      : target instanceof Element
        ? target.parentElement
        : null;
  if (!el) return null;
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) return el;
  return el.closest<HTMLElement>("textarea, [contenteditable='true']");
}

function findEditorAnywhere(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>("form textarea") ??
    document.querySelector<HTMLElement>("[contenteditable='true']") ??
    document.querySelector<HTMLElement>("textarea")
  );
}

function editorText(el: HTMLElement): string {
  return el instanceof HTMLTextAreaElement ? el.value : el.innerText;
}

/* ---------- cari tombol kirim / stop ----------
   Kalau z.ai update UI & tombolnya gak ketemu: F12 → inspect tombol kirimnya,
   terus tambahin selector-nya di array bawah ini. */

const SEND_SELECTORS = [
  'button[aria-label*="send" i]',
  'button[aria-label*="kirim" i]',
  'button[title*="send" i]',
  'button[data-testid*="send" i]',
];
const STOP_SELECTORS = [
  'button[aria-label*="stop" i]',
  'button[aria-label*="hentikan" i]',
  'button[data-testid*="stop" i]',
];

function isVisible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function firstVisible(scope: ParentNode, sel: string): HTMLButtonElement | null {
  return Array.from(scope.querySelectorAll<HTMLButtonElement>(sel)).find(isVisible) ?? null;
}

function labelOf(b: HTMLButtonElement): string {
  return `${b.getAttribute("aria-label") ?? ""} ${b.getAttribute("title") ?? ""} ${b.textContent ?? ""}`.toLowerCase();
}

function findSendButton(near?: HTMLElement | null): HTMLButtonElement | null {
  const scope: ParentNode = near?.closest("form") ?? document;
  for (const root of [scope, document]) {
    for (const sel of SEND_SELECTORS) {
      const b = firstVisible(root, sel);
      if (b) return b;
    }
  }
  const btns = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter(isVisible);
  return (
    btns.find((b) => /send|kirim|发送/.test(labelOf(b))) ??
    btns.find((b) => b.type === "submit" && !b.disabled) ??
    null
  );
}

function findStopButton(): HTMLButtonElement | null {
  for (const sel of STOP_SELECTORS) {
    const b = firstVisible(document, sel);
    if (b) return b;
  }
  const btns = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter(isVisible);
  return btns.find((b) => /stop|hentikan|berhenti|停止/.test(labelOf(b))) ?? null;
}

/* ---------- nulis & kirim ---------- */

function focusAndWrite(editor: HTMLElement, text: string): void {
  editor.focus();

  // select semua isi biar ke-replace total
  if (editor instanceof HTMLTextAreaElement) {
    editor.select();
  } else {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  // execCommand nembak event 'input' beneran → kedeteksi React/ProseMirror/Svelte
  if (!document.execCommand("insertText", false, text)) {
    // fallback terakhir kalau execCommand diblok
    if (editor instanceof HTMLTextAreaElement) {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      set?.call(editor, text);
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      editor.textContent = text;
      editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
  }
}

function enterEvent(type: "keydown" | "keyup"): KeyboardEvent {
  const ev = new KeyboardEvent(type, { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
  Object.defineProperty(ev, "keyCode", { get: () => 13 });
  Object.defineProperty(ev, "which", { get: () => 13 });
  return ev;
}

async function sendMessage(editor: HTMLElement): Promise<boolean> {
  const btn = findSendButton(editor);
  if (btn) btn.click();

  // tanda pesan kekirim = input ke-clear
  for (let i = 0; i < 16; i++) {
    await sleep(250);
    if (editorText(editor) === "") return true;
  }

  // fallback: tekan Enter
  editor.dispatchEvent(enterEvent("keydown"));
  editor.dispatchEvent(enterEvent("keyup"));
  for (let i = 0; i < 16; i++) {
    await sleep(250);
    if (editorText(editor) === "") return true;
  }
  return false;
}

function isGenerating(): boolean {
  if (findStopButton()) return true;
  const send = findSendButton();
  return !!send && send.disabled;
}

async function waitForResponseDone(): Promise<void> {
  await sleep(1_500); // kasih waktu streaming mulai

  let lastLen = -1;
  let lastChange = Date.now();
  let seenGenerating = false;
  const deadline = Date.now() + MAX_WAIT;

  while (Date.now() < deadline && !cancelled) {
    const generating = isGenerating();
    if (generating) seenGenerating = true;

    // AI streaming = teks halaman terus berubah
    const len = document.body.innerText.length;
    if (len !== lastLen) {
      lastLen = len;
      lastChange = Date.now();
    }
    const stableMs = Date.now() - lastChange;

    // sinyal jelas: pernah generating → berhenti → teks stabil
    if (seenGenerating && !generating && stableMs > 1_500) return;
    // gak ada sinyal apapun → fallback: halaman stabil cukup lama
    if (!seenGenerating && stableMs > STABLE_NO_SIGNAL) return;

    await sleep(500);
  }
}

/* ---------- split teks ---------- */

function splitText(text: string, size: number): string[] {
  if (!SPLIT_ON_NEWLINE) {
    const out: string[] = [];
    for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
    return out;
  }
  const out: string[] = [];
  let pos = 0;
  while (pos < text.length) {
    if (text.length - pos <= size) {
      out.push(text.slice(pos));
      break;
    }
    let end = pos + size;
    const nl = text.lastIndexOf("\n", end);
    if (nl > pos + size * 0.5) end = nl + 1;
    out.push(text.slice(pos, end));
    pos = end;
  }
  return out;
}

/* ---------- overlay status (kanan bawah) ---------- */

function createOverlay(): HTMLDivElement {
  document.getElementById("zps-overlay")?.remove();
  const box = document.createElement("div");
  box.id = "zps-overlay";
  box.style.cssText =
    "position:fixed;bottom:20px;right:20px;z-index:2147483647;background:#111827;color:#f9fafb;" +
    "padding:12px 16px;border-radius:12px;font:13px/1.5 system-ui,sans-serif;" +
    "box-shadow:0 10px 30px rgba(0,0,0,.4);max-width:340px;display:flex;flex-direction:column;gap:8px;";
  const status = document.createElement("div");
  status.id = "zps-status";
  const stop = document.createElement("button");
  stop.textContent = "✕ Batalkan";
  stop.style.cssText =
    "background:#dc2626;color:#fff;border:0;padding:5px 12px;border-radius:8px;cursor:pointer;" +
    "font:12px system-ui;width:fit-content;";
  stop.onclick = () => { cancelled = true; };
  box.append(status, stop);
  document.documentElement.appendChild(box);
  return box;
}

function setStatus(overlay: HTMLDivElement, msg: string): void {
  overlay.querySelector<HTMLElement>("#zps-status")!.textContent = msg;
}

/* ---------- orkestrasi ---------- */

async function runSequence(editorEl: HTMLElement, fullText: string): Promise<void> {
  const chunks = splitText(fullText, CHUNK_SIZE);
  running = true;
  cancelled = false;
  const overlay = createOverlay();
  let sentChars = 0;

  try {
    for (let i = 0; i < chunks.length; i++) {
      if (cancelled) throw new Error("dibatalkan");

      // editor bisa ke-recreate sama React → re-check
      const editor = editorEl.isConnected ? editorEl : (findEditorAnywhere() ?? editorEl);
      const tag = `Bagian ${i + 1}/${chunks.length}`;

      setStatus(overlay, `⏳ ${tag}: nulis ke input (${chunks[i].length.toLocaleString("id-ID")} char)…`);
      const content = ADD_HEADER ? `[${tag}]\n\n${chunks[i]}` : chunks[i];
      focusAndWrite(editor, content);
      await sleep(400);

      // guard: kalau input kepotong, berarti limit karakter webnya lebih kecil
      const written = editorText(editor);
      if (content.length - written.length > 50) {
        throw new Error(`input cuma muat ${written.length}/${content.length} char — kecilin CHUNK_SIZE`);
      }

      setStatus(overlay, `📤 ${tag}: ngirim…`);
      if (!(await sendMessage(editor))) {
        throw new Error("gagal kirim — tombol kirim gak ketemu, update SEND_SELECTORS di content.ts");
      }
      sentChars += chunks[i].length;

      if (i < chunks.length - 1) {
        setStatus(overlay, `⏳ ${tag} terkirim ✅ — nunggu AI kelar jawab…`);
        await waitForResponseDone();
        await sleep(DELAY_ANTAR);
      }
    }
    setStatus(overlay, `🎉 Selesai! ${chunks.length} bagian terkirim semua.`);
    setTimeout(() => overlay.remove(), 5_000);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const remaining = fullText.slice(sentChars);
    setStatus(overlay, `❌ Berhenti: ${reason}. Sisa ${remaining.length.toLocaleString("id-ID")} char belum terkirim.`);
    if (remaining.length > 0) {
      const copyBtn = document.createElement("button");
      copyBtn.textContent = "📋 Salin sisa (paste ulang buat lanjut)";
      copyBtn.style.cssText =
        "background:#2563eb;color:#fff;border:0;padding:5px 12px;border-radius:8px;cursor:pointer;" +
        "font:12px system-ui;width:fit-content;";
      copyBtn.onclick = () => {
        navigator.clipboard.writeText(remaining).then(
          () => (copyBtn.textContent = "✅ Tersalin!"),
          () => (copyBtn.textContent = "❌ Gagal salin"),
        );
      };
      overlay.append(copyBtn);
    }
    setTimeout(() => overlay.remove(), 60_000);
  } finally {
    running = false;
  }
}

/* ---------- intercept paste ---------- */

function isTextLike(f: File): boolean {
  return (
    f.type.startsWith("text/") ||
    f.type === "application/json" ||
    /\.(txt|md|markdown|csv|log|json|xml|ya?ml|html?|css|js|jsx|ts|tsx|py|java|go|rs|sql|sh)$/i.test(f.name)
  );
}

document.addEventListener(
  "paste",
  (e: ClipboardEvent) => {
    if (running || !e.clipboardData || !e.isTrusted) return;

    const cd = e.clipboardData;
    const text = cd.getData("text/plain");
    const editor = resolveEditor(e.target);

    // 1) paste teks panjang
    if (text) {
      if (text.length <= CHUNK_SIZE) return; // pendek → paste normal, gak diutak-atik
      if (!editor) return;                   // bukan di input chat → biarin
      e.preventDefault();
      e.stopImmediatePropagation();
      void runSequence(editor, text);
      return;
    }

    // 2) paste file teks (misal copy file .txt dari explorer) → baca isinya
    const file = cd.files?.[0];
    if (file && isTextLike(file) && editor) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void file.text().then((content) => {
        if (content.length <= CHUNK_SIZE) focusAndWrite(editor, content);
        else void runSequence(editor, content);
      });
    }
  },
  true, // capture: jalan duluan sebelum handler bawaan z.ai
);