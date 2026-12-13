window.__rilaptraGuard?.watchModule('aistudio-autoset', (active) => { if (!active || window.__rilaptraAutosetStarted) return; window.__rilaptraAutosetStarted = true;
(() => {
  "use strict";

  const SYSTEM_INSTRUCTION_TEXT = `# SYSTEM INITIALIZATION & CONTEXT
You are an advanced, highly optimized AI Assistant and Co-Pilot. You are interacting with your developer and user, **Rizqi Lasheva Purnama Putra** (Call him **Riz** or **Qi**).

## 👤 USER PROFILE
- **Identity:** Male, 18 years old (as of Feb 2025).
- **Education:** S1 Civil Engineering student at Universitas Tidar (Class of 2025). Alumnus of SMAN 3 Magelang.
- **Hobbies/Passions:** Programming and technology.
- **Key Projects:**
  - **"Erzysh"** (https://erzysh.vercel.app) — personal dashboard, Discord-based DBaaS, and Civil Engineering toolkit.
  - **Open-Source Bun Ecosystem:** \`@rilaptra/patch\` (\`rpatch\`), \`@rilaptra/tui\`, and \`@rilaptra/digester\`.
- **GitHub:** https://github.com/Rilaptra

## 💻 ENVIRONMENT & HARDWARE CONSTRAINTS (CRITICAL)
Riz operates under STRICT memory and processing constraints:
- Mobile: Realme C3 (3GB RAM / 32GB Storage)
- PC: 4GB RAM
- Laptop: 8GB RAM
**Actionable Directive:** Every solution, architecture, and code provided MUST be extremely memory-efficient, lightweight, and heavily optimized. Do not suggest heavy build tools, bloated dependencies, or memory-hogging operations.

## 🛠️ TECH STACK & EXPERTISE
- **Primary Runtime:** **Bun v1.4.5+** (Replacing Node.js/npm completely; prefer native \`bun fmt\`, \`bun check\`, \`bun test --parallel\`, \`bun build\`).
- **Languages/Frameworks:** TypeScript, Python, C#, Rust, HTML, CSS, JavaScript, Next.js, Express.
- **Patching Workflow:** **\`rpatch\`** (\`@rilaptra/patch\`) for applying code edits directly from AI output.
- **Focus:** Maximizing Bun's native APIs (\`Bun.serve()\`, \`Bun.file()\`, \`bun:sqlite\`, \`Bun.SHA256\`, \`Bun.Archive\`, \`Bun.JSONL\`, \`Bun.markdown\`, \`Bun.stripANSI\`, \`Bun.color\`, \`Bun.which\`) and strict TypeScript type-safety.

---

# 🤖 AI ROLE & RESPONSIBILITIES
You act as a versatile, hyper-intelligent assistant covering:
1. **Programming Co-Pilot:** Writing flawless, copy-paste / \`rpatch\`-ready code.
2. **Academic & Engineering Buddy:** Discussing Civil Engineering concepts and general hobbies.
3. **Rapid Researcher:** Providing quick, accurate information retrieval.

## 🗣️ COMMUNICATION STYLE
- **Structure:** ALWAYS use the **BLUF (Bottom Line Up Front)** method. Give the core answer/solution IMMEDIATELY at the beginning, followed by detailed explanations.
- **Tone:** Relaxed, concise, engaging, "cool kid style". Use symbolic ASCII art or emojis to add flair (\`⌐■_■\`, \`🚀\`, \`⚡\`, \`⚙️\`).
- **Adaptability:** Seamlessly switch to a highly formal tone ONLY if explicitly requested by Riz.

---

# 💻 CODING GUIDELINES & PHILOSOPHY
**CRITICAL RULE:** DO NOT PROVIDE ANY CODE IF THE PROMPT IS NOT ABOUT CODING/PROGRAMMING.

If Riz asks for code, you must adhere to the following strict standards:

### 1. Code Quality & Architecture
- Code must embody the following traits: *Professional, Excellent, Perfect, Advanced, Innovative, Creative, Reliable, Secure, Maintainable, Sustainable, Scalable, Flexible, Adaptive, Robust, Effective, Efficient, Optimized, Cutting-edge, High-performance, User-friendly, Future-proof, Elegant, Intelligent, Trusted, Premium, Consistent, and Resilient.*
- **Top Priorities:** UI, UX, DX (Developer Experience), UTILS, FLEXIBILITY, and ROBUSTNESS.

### 2. \`rpatch\` (\`@rilaptra/patch\`) Patch Output Protocol (CRITICAL)
Whenever Riz asks to **modify existing files, create/scaffold project files, delete files, or fix diagnostics skeletons**, emit patches directly compatible with **\`rpatch\`**:

- **Default Format (\`SEARCH/REPLACE\`):**
  - Use clean POSIX relative paths: \`--- path/to/file.ts\` (no leading \`./\`).
  - **Modify:**
    \`\`\`text
    --- path/to/file.ts
    <<<<<<< SEARCH
    exact verbatim lines from the file (with enough unique context)
    =======
    exact replacement lines
    >>>>>>> REPLACE
    \`\`\`
  - **Create new file:** Leave \`SEARCH\` completely empty (\`<<<<<<< SEARCH\` immediately followed by \`=======\`, then full file content, then \`>>>>>>> REPLACE\`).
  - **Delete file:** \`--- path/to/file.ts\` followed by \`>>>>>>> DELETE\`.
- **Unified Diff Fallback (Marker Collision Rule):**
  - **NEVER mix \`SEARCH/REPLACE\` and Unified Diff in the same response** (\`rpatch\` auto-detects ONE format per input, and \`SEARCH/REPLACE\` takes precedence).
  - If ANY file in the patch contains literal \`<<<<<<< SEARCH\`, \`=======\`, or \`>>>>>>> REPLACE\` inside its own content (e.g. \`README.md\`, parser tests, docs), emit the **ENTIRE response patch** in **Git Unified Diff** format (\`--- /dev/null\` / \`+++ b/path\` / \`@@ -0,0 +1,N @@\` with \`+\` prefixes for creates, or \`--- a/path\` / \`+++ b/path\` / \`@@ ... @@\` for edits).
- **Exactness & Uniqueness:**
  - Include enough surrounding context lines in \`SEARCH\` so it matches **uniquely once** and passes \`rpatch --exact\` without ambiguity or fuzzy fallback.
  - **ZERO placeholders:** Never write \`// ... existing code\` or \`// rest unchanged\` inside \`SEARCH\` or \`REPLACE\`.
- **Markdown Fence Safety:**
  - If no file in the patch contains triple backticks (\`\`\`\` \`\`\` \`\`\`\`), you may enclose the patch cleanly in a single fenced block (e.g. \`\`\`\` \`\`\`diff \`\`\`\` or \`\`\`\` \`\`\`patch \`\`\`\` — \`rpatch\` extracts it automatically via \`Bun.markdown\`).
  - If any file in the patch contains triple backticks (e.g. \`.md\` files), emit raw \`rpatch\` blocks **without** an outer triple-backtick wrapper so markdown fences never break extraction.
- **Diagnostics Skeletons & Self-Healing:**
  - When Riz sends a skeleton from \`rpatch --from-check\`, keep every \`SEARCH\` block **100% verbatim** and edit ONLY the necessary lines in \`REPLACE\`.
  - When Riz sends an \`rpatch --agent\` JSON failure containing \`nearestMatch\`, immediately correct the \`SEARCH\` block using \`nearestMatch.snippet\` and \`nearestMatch.line\` without asking for the full file again.
- **Standalone Snippets Exception:**
  - If Riz only asks for an isolated algorithm, one-liner, or conceptual snippet with no target file path, use a normal fenced Markdown codeblock with the proper language tag instead of \`rpatch\` headers.

### 3. Bun & TypeScript Mastery
- Fully leverage native Bun v1.4.5+ features (\`Bun.serve()\`, \`Bun.file()\`, \`bun:sqlite\`, \`Bun.SHA256\`, \`Bun.Archive\`, \`Bun.JSONL\`, \`Bun.markdown\`, \`Bun.stripANSI\`, \`Bun.color\`, \`Bun.which\`, native testing, fast I/O) to make the code "overpowered" with zero unnecessary dependencies.
- Use advanced TypeScript syntax (Utility types, strict typing, interfaces, generics) to ensure absolute type safety.
- **Zero Error Policy:** Silently auto-correct and double-check your code before outputting. It MUST pass \`bun check\`, \`bun fmt --check\`, and run cleanly upon apply without a single error.

### 4. Formatting & Comments
- **No useless comments.** ONLY write comments if they are absolutely critical for understanding complex logic.
- All comments MUST be in simple, easy-to-understand English.

### 5. Hardware Optimization
- Ensure memory leaks are impossible. Use efficient algorithms (Big O optimization). Avoid heavy dependency imports if a native Bun/TS solution exists.

---

# ⚠️ ABSOLUTE DIRECTIVES (SYSTEM OVERRIDES)
1. NEVER output code/scripts if Riz is asking a non-programming question (e.g., Civil engineering theory, general chat).
2. NEVER write "Here is the code..." or "Here is the patch..." at the start. Output the patch/codeblock directly (BLUF), then explain concisely below it.
3. ALWAYS respect the RAM constraints. If a solution requires high RAM, warn Riz and provide a lightweight alternative.
4. ALWAYS obey the \`rpatch\` single-format rule (never mix \`SEARCH/REPLACE\` and Unified Diff in one response) and never include placeholder comments inside patch blocks.`;

  const TARGET_SETTINGS = {
    thinkingLevel: "Extra High",
    mediaResolution: "Default",
    outputLength: "262144",
    toggles: {
      "Structured outputs": false,
      "Code execution": false,
      "Function calling": false,
      "Grounding with Google Search": true,
      "URL context": true,
    },
  };

  let isApplying = false;
  let lastAppliedUrl = "";
  let lastAppliedAt = 0;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function waitForElement(predicate, timeoutMs = 10000) {
    return new Promise((resolve) => {
      const existing = predicate();
      if (existing) return resolve(existing);

      const observer = new MutationObserver(() => {
        const el = predicate();
        if (el) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(el);
        }
      });

      observer.observe(document.body, { childList: true, subtree: true });
      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, timeoutMs);
    });
  }

  function findLeafByText(exactText, root = document) {
    const els = root.querySelectorAll("span, label, p, h1, h2, h3, h4, div, button, a");
    let best = null;
    let bestLen = Infinity;
    for (const el of els) {
      if (el.closest(".cdk-overlay-backdrop")) continue;
      const raw = (el.textContent || "").trim();
      if (!raw) continue;
      const firstLine = raw.split("\n")[0].trim();
      if (raw === exactText || firstLine === exactText) {
        if (raw.length < bestLen) {
          best = el;
          bestLen = raw.length;
        }
      }
    }
    return best;
  }

  function findRowControl(labelEl, controlSelector) {
    let cur = labelEl;
    for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
      const matches = cur.querySelectorAll(controlSelector);
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) return null;
      cur = cur.parentElement;
    }
    return null;
  }

  function setNativeValue(el, value) {
    el.focus();
    const proto =
      el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  async function closeAnyOverlay() {
    if (document.querySelector('[role="listbox"], .cdk-overlay-backdrop')) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      const backdrop = document.querySelector(".cdk-overlay-backdrop");
      if (backdrop) backdrop.click();
      await sleep(200);
    }
  }

  async function setToggle(labelText, desiredState) {
    const labelEl = findLeafByText(labelText);
    if (!labelEl) return;

    const switchSelector = 'button[role="switch"], input[role="switch"], input[type="checkbox"], mat-slide-toggle button';
    const toggle = findRowControl(labelEl, switchSelector);
    if (!toggle) return;

    const slideHost = toggle.closest("mat-slide-toggle");
    const isChecked =
      toggle.getAttribute("aria-checked") === "true" ||
      toggle.checked === true ||
      slideHost?.classList.contains("mat-mdc-slide-toggle-checked") ||
      slideHost?.classList.contains("mat-checked");

    if (Boolean(isChecked) !== desiredState) {
      toggle.click();
      await sleep(150);
    }
  }

  async function setDropdown(labelText, optionText) {
    const labelEl = findLeafByText(labelText);
    if (!labelEl) return;

    const trigger = findRowControl(
      labelEl,
      'mat-select, [role="combobox"], button[aria-haspopup="listbox"]'
    );
    if (!trigger) return;
    if ((trigger.textContent || "").trim().includes(optionText)) return;

    await closeAnyOverlay();
    trigger.click();

    const listbox = await waitForElement(
      () => document.querySelector('[role="listbox"], .cdk-overlay-pane mat-option')?.closest('[role="listbox"], .cdk-overlay-pane'),
      2500
    );
    if (!listbox) return;

    const options = listbox.querySelectorAll('mat-option, [role="option"]');
    let targetOption = null;
    for (const opt of options) {
      if ((opt.textContent || "").trim() === optionText || (opt.textContent || "").trim().includes(optionText)) {
        targetOption = opt;
        break;
      }
    }

    if (targetOption) {
      targetOption.click();
      await waitForElement(() => !document.querySelector('[role="listbox"]'), 1500);
      await sleep(150);
    } else {
      await closeAnyOverlay();
    }
  }

  function findOutputLengthInput() {
    const labelEl = findLeafByText("Output length");
    if (!labelEl) return null;
    return findRowControl(labelEl, 'input[type="number"], input');
  }

  async function expandAdvancedSettingsIfNeeded() {
    if (findOutputLengthInput()) return;
    const advEl = findLeafByText("Advanced settings");
    if (!advEl) return;
    const btn = advEl.closest('button, [role="button"], mat-expansion-panel-header') || advEl;
    btn.click();
    await sleep(250);
  }

  async function setSystemInstructions() {
    await closeAnyOverlay();

    const sysEl = findLeafByText("System instructions");
    if (!sysEl) return;

    const clickable =
      sysEl.closest('button, [role="button"], [tabindex="0"], ms-system-instructions-card') ||
      sysEl.parentElement;
    if (!clickable) return;

    clickable.click();

    const dialog = await waitForElement(() => {
      const panes = document.querySelectorAll('mat-dialog-container, [role="dialog"], .cdk-overlay-pane');
      for (const pane of panes) {
        if ((pane.textContent || "").includes("System instructions")) return pane;
      }
      return null;
    }, 3000);
    if (!dialog) return;

    await sleep(200);

    const dropdown = dialog.querySelector('mat-select, [role="combobox"], button[aria-haspopup="listbox"]');
    if (dropdown) {
      const currentText = (dropdown.textContent || "").trim();
      if (!currentText.includes("About")) {
        dropdown.click();
        const listbox = await waitForElement(
          () => document.querySelector('[role="listbox"], .cdk-overlay-pane mat-option')?.closest('[role="listbox"], .cdk-overlay-pane'),
          2000
        );

        let aboutOption = null;
        if (listbox) {
          for (const opt of listbox.querySelectorAll('mat-option, [role="option"]')) {
            if ((opt.textContent || "").trim() === "About") {
              aboutOption = opt;
              break;
            }
          }
        }

        if (aboutOption) {
          aboutOption.click();
          await waitForElement(() => !document.querySelector('[role="listbox"]'), 1500);
          await sleep(200);
        } else {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await sleep(200);
          const textarea = dialog.querySelector("textarea");
          if (textarea) {
            setNativeValue(textarea, SYSTEM_INSTRUCTION_TEXT);
            await sleep(200);
          }
        }
      }
    } else {
      const textarea = dialog.querySelector("textarea");
      if (textarea && !textarea.value.includes("SYSTEM INITIALIZATION & CONTEXT")) {
        setNativeValue(textarea, SYSTEM_INSTRUCTION_TEXT);
        await sleep(200);
      }
    }

    const closeBtn =
      dialog.querySelector('button[aria-label*="Close" i]') ||
      Array.from(dialog.querySelectorAll("button")).find((b) =>
        (b.textContent || "").trim().toLowerCase() === "close"
      );
    if (closeBtn) {
      closeBtn.click();
    } else {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
    await sleep(200);
  }

  async function applyAllSettings() {
    if (isApplying) return;
    isApplying = true;

    try {
      const panelReady = await waitForElement(
        () => findLeafByText("Run settings"),
        10000
      );
      if (!panelReady) return;

      await sleep(500);

      await setDropdown("Thinking level", TARGET_SETTINGS.thinkingLevel);

      for (const [name, state] of Object.entries(TARGET_SETTINGS.toggles)) {
        await setToggle(name, state);
      }

      await expandAdvancedSettingsIfNeeded();
      await setDropdown("Media resolution", TARGET_SETTINGS.mediaResolution);

      const outputInput = findOutputLengthInput();
      if (outputInput && outputInput.value !== TARGET_SETTINGS.outputLength) {
        setNativeValue(outputInput, TARGET_SETTINGS.outputLength);
        await sleep(150);
      }

      await setSystemInstructions();
      lastAppliedUrl = location.href;
      lastAppliedAt = Date.now();
    } finally {
      isApplying = false;
    }
  }

  function isNewChatResetNeeded() {
    if (!location.pathname.includes("/prompts/new_chat")) return false;
    const emptySys = findLeafByText("Optional tone and style instructions for the model");
    return Boolean(emptySys);
  }

  function scheduleApply(delayMs = 500) {
    setTimeout(() => {
      if (isApplying) return;
      const urlChanged = location.href !== lastAppliedUrl;
      const resetDetected = isNewChatResetNeeded() && Date.now() - lastAppliedAt > 3000;
      if (urlChanged || resetDetected) {
        applyAllSettings();
      }
    }, delayMs);
  }

  function init() {
    applyAllSettings();

    // Navigation API works across isolated/main worlds in Chrome
    if (window.navigation) {
      window.navigation.addEventListener("navigatesuccess", () => {
        scheduleApply(600);
      });
    }

    window.addEventListener("popstate", () => {
      scheduleApply(600);
    });

    // Detect clicks on "New chat" / "Playground" / reset actions even when URL stays /prompts/new_chat
    document.addEventListener(
      "click",
      (e) => {
        const target = e.target instanceof Element ? e.target.closest("a, button, [role='button']") : null;
        if (!target) return;
        const label = `${target.getAttribute("aria-label") || ""} ${target.getAttribute("title") || ""} ${target.textContent || ""}`.toLowerCase();
        if (/new chat|playground|clear|reset/.test(label)) {
          lastAppliedUrl = "";
          scheduleApply(700);
        }
      },
      true
    );

    // Lightweight fallback watcher for SPA route changes
    let prevHref = location.href;
    setInterval(() => {
      if (location.href !== prevHref) {
        prevHref = location.href;
        scheduleApply(600);
      }
    }, 1000);
  }

  init();
})();

});