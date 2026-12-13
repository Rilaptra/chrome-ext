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

  function findByText(selector, text) {
    const els = document.querySelectorAll(selector);
    for (const el of els) {
      if (el.textContent && el.textContent.trim().includes(text)) {
        return el;
      }
    }
    return null;
  }

  function setNativeValue(el, value) {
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
  }

  async function setToggle(labelText, desiredState) {
    const labelEl = findByText("span, div, label, p", labelText);
    if (!labelEl) return;

    const row = labelEl.closest("div[class*='row'], div[class*='item'], div[class*='setting'], ms-run-setting, div") || labelEl.parentElement;
    if (!row) return;

    const toggle =
      row.querySelector('button[role="switch"], input[type="checkbox"], mat-slide-toggle button') ||
      row.parentElement?.querySelector('button[role="switch"], input[type="checkbox"], mat-slide-toggle button');

    if (!toggle) return;

    const isChecked =
      toggle.getAttribute("aria-checked") === "true" ||
      toggle.checked === true ||
      toggle.closest("mat-slide-toggle")?.classList.contains("mat-mdc-slide-toggle-checked");

    if (Boolean(isChecked) !== desiredState) {
      toggle.click();
      await sleep(120);
    }
  }

  async function setDropdown(labelText, optionText) {
    const labelEl = findByText("span, div, label, p", labelText);
    if (!labelEl) return;

    const container = labelEl.closest("div[class*='setting'], div[class*='section'], div") || labelEl.parentElement;
    if (!container) return;

    const trigger =
      container.querySelector('mat-select, [role="combobox"], button[aria-haspopup="listbox"]') ||
      container.parentElement?.querySelector('mat-select, [role="combobox"], button[aria-haspopup="listbox"]');

    if (!trigger) return;
    if (trigger.textContent && trigger.textContent.trim().includes(optionText)) return;

    trigger.click();
    await sleep(200);

    const option = await waitForElement(
      () => findByText('mat-option, [role="option"]', optionText),
      2000
    );
    if (option) {
      option.click();
      await sleep(150);
    } else {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  }

  async function expandAdvancedSettingsIfNeeded() {
    const advBtn = findByText("button, div[role='button'], span", "Advanced settings");
    if (!advBtn) return;
    const outputInput = findOutputLengthInput();
    if (!outputInput) {
      advBtn.click();
      await sleep(200);
    }
  }

  function findOutputLengthInput() {
    const label = findByText("span, div, label", "Output length");
    if (!label) return null;
    const container = label.closest("div[class*='setting'], div") || label.parentElement;
    return (
      container?.querySelector('input[type="number"], input') ||
      container?.parentElement?.querySelector('input[type="number"], input') ||
      null
    );
  }

  async function setSystemInstructions() {
    const sysCard = findByText("button, div[role='button'], div[class*='card']", "System instructions");
    if (!sysCard) return;

    sysCard.click();
    await sleep(300);

    const dialog = await waitForElement(
      () => document.querySelector('mat-dialog-container, [role="dialog"], .cdk-overlay-pane'),
      3000
    );
    if (!dialog) return;

    const dropdown = dialog.querySelector('mat-select, [role="combobox"], button[aria-haspopup="listbox"]');
    if (dropdown) {
      const currentText = dropdown.textContent?.trim() || "";
      if (!currentText.includes("About")) {
        dropdown.click();
        await sleep(200);

        const aboutOption = await waitForElement(
          () => findByText('mat-option, [role="option"]', "About"),
          1500
        );

        if (aboutOption) {
          aboutOption.click();
          await sleep(200);
        } else {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await sleep(150);
          const textarea = dialog.querySelector("textarea");
          if (textarea) {
            setNativeValue(textarea, SYSTEM_INSTRUCTION_TEXT);
            await sleep(150);
          }
        }
      }
    } else {
      const textarea = dialog.querySelector("textarea");
      if (textarea && !textarea.value.includes("SYSTEM INITIALIZATION & CONTEXT")) {
        setNativeValue(textarea, SYSTEM_INSTRUCTION_TEXT);
        await sleep(150);
      }
    }

    const closeBtn =
      dialog.querySelector('button[aria-label*="Close" i], button mat-icon') ||
      findByText("button", "close");
    if (closeBtn) {
      (closeBtn.closest("button") || closeBtn).click();
    } else {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  }

  async function applyAllSettings() {
    if (isApplying) return;
    isApplying = true;

    try {
      const panelReady = await waitForElement(
        () => findByText("span, div, h2, h3", "Run settings"),
        10000
      );
      if (!panelReady) return;

      await sleep(400);

      await setDropdown("Thinking level", TARGET_SETTINGS.thinkingLevel);

      for (const [name, state] of Object.entries(TARGET_SETTINGS.toggles)) {
        await setToggle(name, state);
      }

      await expandAdvancedSettingsIfNeeded();
      await setDropdown("Media resolution", TARGET_SETTINGS.mediaResolution);

      const outputInput = findOutputLengthInput();
      if (outputInput && outputInput.value !== TARGET_SETTINGS.outputLength) {
        setNativeValue(outputInput, TARGET_SETTINGS.outputLength);
        await sleep(100);
      }

      await setSystemInstructions();
      lastAppliedUrl = location.href;
    } finally {
      isApplying = false;
    }
  }

  function init() {
    applyAllSettings();

    const origPushState = history.pushState;
    history.pushState = function (...args) {
      origPushState.apply(this, args);
      if (location.href !== lastAppliedUrl) {
        setTimeout(applyAllSettings, 600);
      }
    };

    window.addEventListener("popstate", () => {
      if (location.href !== lastAppliedUrl) {
        setTimeout(applyAllSettings, 600);
      }
    });
  }

  init();
})();
