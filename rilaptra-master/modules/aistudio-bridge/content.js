window.__rilaptraGuard?.watchModule('aistudio-bridge', (active) => { if (!active || window.__erzyshAiStudioBridgeInitialized) return;
// Content script injected on https://aistudio.google.com/*
// Renders an isolated Shadow DOM HUD and bridges AI Studio's native Function Calling UI
// to the MV3 service worker (which performs all MCP HTTP fetch calls).

(async () => {
  const GLOBAL_GUARD = "__erzyshAiStudioBridgeInitialized";
  if (window[GLOBAL_GUARD]) return;
  window[GLOBAL_GUARD] = true;

  /** @type {typeof import("./lib/mcp-protocol.js")} */
  let proto;
  try {
    proto = await import(chrome.runtime.getURL("lib/mcp-protocol.js"));
  } catch (err) {
    console.error("[Erzysh MCP Bridge] Failed to load protocol module:", err);
    return;
  }

  const HOST_ID = "erzysh-aistudio-bridge-host";
  const CONFIG_STORAGE_KEY = "erzyshBridgeConfig";
  const STABILITY_WINDOW_MS = 650;
  const MAX_LOG_ENTRIES = 30;

  const MAIN_PROMPT_EXCLUSIONS = [
    /type something/i,
    /ask gemini/i,
    /start typing/i,
    /system instruction/i,
    /enter a prompt/i,
    /search/i,
    /filter/i,
    /title/i,
  ];

  const RESPONSE_INPUT_HINTS = [
    /function\s*response/i,
    /tool\s*response/i,
    /enter\s*(?:a\s*)?(?:function|tool)?\s*response/i,
    /json\s*response/i,
    /response\s*(?:json|object|payload|value)/i,
    /return\s*value/i,
  ];

  const SUBMIT_BUTTON_ALLOW = /^(submit|send|apply|confirm|send response|submit response|run response)$/i;
  const SUBMIT_BUTTON_EXCLUDE = /(copy|cancel|delete|remove|edit|clear|stop|expand|collapse|close|settings|share)/i;

  const state = {
    config: proto.normalizeConfig(null),
    endpointUrl: "",
    paused: false,
    activeTab: "calls", // "calls" | "runner" | "diagnostics"
    statusText: "Ready",
    statusTone: "idle", // "idle" | "ok" | "busy" | "warn" | "error"
    toastText: "",
    /** @type {ReturnType<typeof setTimeout> | null} */
    toastTimer: null,
    /** @type {Array<{
     *   fingerprint: string,
     *   name: string,
     *   args: Record<string, unknown>,
     *   risk: ReturnType<typeof proto.classifyToolRisk>,
     *   strategy: string,
     *   container: HTMLElement | null,
     *   responseInput: HTMLElement | null,
     *   submitButton: HTMLElement | null,
     *   status: "pending" | "running" | "done" | "fallback" | "error",
     *   firstSeenAt: number,
     *   responseJson?: string,
     *   fillMessage?: string,
     *   error?: string,
     *   durationMs?: number,
     * }>} */
    detectedCalls: [],
    /** @type {Map<string, { firstSeenAt: number, signature: string }>} */
    stabilityTracker: new Map(),
    /** @type {Set<string>} */
    handledFingerprints: new Set(),
    /** @type {Set<string>} */
    inFlightFingerprints: new Set(),
    /** @type {Array<{
     *   id: string,
     *   time: string,
     *   name: string,
     *   riskLevel: string,
     *   ok: boolean,
     *   fillStatus: string,
     *   durationMs: number,
     *   responseJson: string,
     * }>} */
    logs: [],
    /** @type {Array<Record<string, unknown>>} */
    tools: [],
    toolsLoading: false,
    toolsError: "",
    runnerFilter: "",
    runnerSelectedTool: "",
    runnerArgsText: "{}",
    runnerRunning: false,
    runnerResultJson: "",
    runnerResultStatus: "",
    /** @type {HTMLElement | null} */
    lastFocusedEditable: null,
    lastDiagnostics: {
      scannedAt: "",
      totalCandidates: 0,
      responseInputsFound: 0,
      submitButtonsFound: 0,
      focusedElement: "none",
      candidates: [],
    },
  };

  /** @type {ShadowRoot | null} */
  let shadowRoot = null;
  /** @type {number | null} */
  let scanFrameId = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let scanDebounceTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let stabilityRecheckTimer = null;

  function isExtensionAlive() {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime && chrome.runtime.id);
  }

  async function sendRuntimeMessage(payload) {
    if (!isExtensionAlive()) {
      return { ok: false, error: "Extension was reloaded. Refresh AI Studio tab to reconnect." };
    }
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }

  function showToast(text, durationMs = 2800) {
    state.toastText = text;
    renderHud();
    if (state.toastTimer !== null) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      state.toastText = "";
      renderHud();
    }, durationMs);
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        const ok = document.execCommand("copy");
        helper.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  function isVisibleElement(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (!el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isInsideOwnHud(node) {
    if (!node) return false;
    const host = document.getElementById(HOST_ID);
    if (!host) return false;
    return node === host || host.contains(node);
  }

  function isEditableElement(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (isInsideOwnHud(el)) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "textarea") {
      return !el.hasAttribute("disabled") && !el.hasAttribute("readonly");
    }
    if (tag === "input") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (["hidden", "checkbox", "radio", "button", "submit", "file", "range", "color"].includes(type)) {
        return false;
      }
      return !el.hasAttribute("disabled") && !el.hasAttribute("readonly");
    }
    if (el.isContentEditable || el.getAttribute("role") === "textbox") {
      return el.getAttribute("aria-readonly") !== "true" && el.getAttribute("aria-disabled") !== "true";
    }
    return false;
  }

  function getEditableValue(el) {
    if (!el) return "";
    const tag = el.tagName.toLowerCase();
    if (tag === "textarea" || tag === "input") {
      return /** @type {HTMLInputElement | HTMLTextAreaElement} */ (el).value || "";
    }
    return (el.innerText || el.textContent || "").trim();
  }

  function describeElement(el) {
    if (!el || !(el instanceof HTMLElement)) return "none";
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute("role");
    const aria = el.getAttribute("aria-label");
    const placeholder = el.getAttribute("placeholder");
    const testId = el.getAttribute("data-testid");
    const parts = [tag];
    if (role) parts.push(`[role="${role}"]`);
    if (aria) parts.push(`aria="${aria.slice(0, 40)}"`);
    if (placeholder) parts.push(`placeholder="${placeholder.slice(0, 40)}"`);
    if (testId) parts.push(`testid="${testId.slice(0, 32)}"`);
    return parts.join(" ");
  }

  function getAssociatedLabelText(el) {
    const pieces = [];
    const ariaLabel = el.getAttribute("aria-label");
    const placeholder = el.getAttribute("placeholder");
    const nameAttr = el.getAttribute("name");
    const titleAttr = el.getAttribute("title");
    if (ariaLabel) pieces.push(ariaLabel);
    if (placeholder) pieces.push(placeholder);
    if (nameAttr) pieces.push(nameAttr);
    if (titleAttr) pieces.push(titleAttr);

    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = document.getElementById(id);
        if (ref?.textContent) pieces.push(ref.textContent);
      }
    }

    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label?.textContent) pieces.push(label.textContent);
    }

    return pieces.join(" ").trim();
  }

  function isLikelyMainChatPrompt(el) {
    const labelText = getAssociatedLabelText(el);
    if (MAIN_PROMPT_EXCLUSIONS.some((re) => re.test(labelText))) {
      // Allow if explicitly labeled as function response
      if (!RESPONSE_INPUT_HINTS.some((re) => re.test(labelText))) {
        return true;
      }
    }
    if (el.closest("footer, [role='complementary'], aside, header, nav")) {
      if (!RESPONSE_INPUT_HINTS.some((re) => re.test(labelText))) {
        return true;
      }
    }
    return false;
  }

  function looksLikeFunctionResponseInput(el) {
    if (!isEditableElement(el) || !isVisibleElement(el)) return false;
    if (isLikelyMainChatPrompt(el)) return false;

    const labelText = getAssociatedLabelText(el);
    if (RESPONSE_INPUT_HINTS.some((re) => re.test(labelText))) {
      return true;
    }

    // Check semantic ancestor tag names or nearby headings within 4 levels
    let ancestor = el.parentElement;
    for (let depth = 0; depth < 4 && ancestor; depth++) {
      const tag = ancestor.tagName.toLowerCase();
      const aria = ancestor.getAttribute("aria-label") || "";
      const testId = ancestor.getAttribute("data-testid") || "";
      if (/function|tool/.test(tag) && /response|call|result/.test(tag)) {
        return true;
      }
      if (RESPONSE_INPUT_HINTS.some((re) => re.test(aria) || re.test(testId))) {
        return true;
      }
      const shortText = (ancestor.textContent || "").slice(0, 320);
      if (RESPONSE_INPUT_HINTS.some((re) => re.test(shortText)) && shortText.length < 3000) {
        return true;
      }
      ancestor = ancestor.parentElement;
    }

    return false;
  }

  function isIconElement(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "mat-icon" || tag === "svg" || el.getAttribute("aria-hidden") === "true") {
      return true;
    }
    const cls = typeof el.className === "string" ? el.className : "";
    return /\b(material-icons|material-symbols|google-symbols|mat-icon)\b/i.test(cls);
  }

  function isInsideNoiseElement(el, stopAt) {
    let cur = el;
    while (cur && cur !== stopAt && cur !== document.body) {
      if (isIconElement(cur)) return true;
      // Do NOT skip `[role="button"]` (Angular `<mat-expansion-panel-header role="button">` wraps the tool name!)
      // Only skip native `<button>` elements that are icon-only or known action buttons (Send/Copy/etc.).
      if (cur.tagName.toLowerCase() === "button") {
        const cleanBtnText = getCleanButtonText(cur);
        if (!cleanBtnText || SUBMIT_BUTTON_ALLOW.test(cleanBtnText) || SUBMIT_BUTTON_EXCLUDE.test(cleanBtnText)) {
          return true;
        }
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function getCleanButtonText(btn) {
    if (!btn) return "";
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    const parts = [];
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent) continue;
      let cur = parent;
      let insideIcon = false;
      while (cur && cur !== btn) {
        if (isIconElement(cur)) {
          insideIcon = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (insideIcon) continue;
      const t = (node.nodeValue || "").trim();
      if (t) parts.push(t);
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  function isButtonDisabled(btn) {
    if (!btn || !(btn instanceof HTMLElement)) return true;
    if (btn.hasAttribute("disabled")) return true;
    if ("disabled" in btn && /** @type {HTMLButtonElement} */ (btn).disabled === true) return true;
    if (btn.getAttribute("aria-disabled") === "true") return true;
    if (btn.classList.contains("mat-mdc-button-disabled") || btn.classList.contains("mdc-button--disabled")) {
      return true;
    }
    return false;
  }

  function findSubmitButtonNear(scopeEl, excludeEl, boundaryEl = null) {
    if (!scopeEl) return null;
    let current = scopeEl;
    for (let depth = 0; depth < 8 && current && current !== document.body; depth++) {
      const buttons = Array.from(current.querySelectorAll('button, [role="button"]'));
      for (const btn of buttons) {
        if (!(btn instanceof HTMLElement)) continue;
        if (btn === excludeEl || isInsideOwnHud(btn) || !isVisibleElement(btn)) continue;
        if (isButtonDisabled(btn)) continue;

        const text = getCleanButtonText(btn);
        const rawText = (btn.innerText || btn.textContent || "").trim();
        const aria = (btn.getAttribute("aria-label") || "").trim();
        const combined = `${text} ${aria}`.trim();
        if (!combined && !rawText) continue;
        if (SUBMIT_BUTTON_EXCLUDE.test(text || aria)) continue;

        if (
          SUBMIT_BUTTON_ALLOW.test(text) ||
          SUBMIT_BUTTON_ALLOW.test(rawText) ||
          SUBMIT_BUTTON_ALLOW.test(aria) ||
          /submit\s*(?:function\s*)?response|send\s*(?:function\s*)?response/i.test(combined) ||
          btn.getAttribute("type") === "submit"
        ) {
          return btn;
        }
      }
      if (boundaryEl && current === boundaryEl) break;
      current = current.parentElement;
    }
    return null;
  }

  function findResponseInputInside(container) {
    if (!container) return null;
    const candidates = Array.from(
      container.querySelectorAll('textarea, input, [contenteditable="true"], [role="textbox"]'),
    );
    for (const el of candidates) {
      if (!(el instanceof HTMLElement)) continue;
      if (!isEditableElement(el) || !isVisibleElement(el) || isLikelyMainChatPrompt(el)) continue;
      if (looksLikeFunctionResponseInput(el)) return el;
    }
    // Secondary fallback: any visible empty editable inside a verified function-call card
    for (const el of candidates) {
      if (!(el instanceof HTMLElement)) continue;
      if (isEditableElement(el) && isVisibleElement(el) && !isLikelyMainChatPrompt(el)) {
        return el;
      }
    }
    return null;
  }

  function getKnownToolNames() {
    return state.tools.map((t) => (t && typeof t.name === "string" ? t.name : "")).filter(Boolean);
  }

  /**
   * Extract function call `{ name, args }` from a DOM container, prioritizing code/pre blocks
   * and excluding the text inside the response textarea, Material Icons, and action buttons.
   */
  function extractFunctionCallFromContainer(container, responseInput) {
    if (!container) return null;
    const knownNames = getKnownToolNames();

    // Try structured code blocks inside the container first
    const codeEls = Array.from(container.querySelectorAll("pre, code"));
    for (const codeEl of codeEls) {
      if (!(codeEl instanceof HTMLElement)) continue;
      if (responseInput && (codeEl === responseInput || responseInput.contains(codeEl))) continue;
      const codeText = (codeEl.innerText || codeEl.textContent || "").trim();
      if (!codeText) continue;
      const parsed = proto.parseFunctionCallPayload(codeText, knownNames);
      if (parsed) return parsed;
    }

    // Try combining a semantic heading/name element with the first JSON code block
    const rawText = collectContainerTextExcluding(container, responseInput);
    if (!rawText) return null;
    return proto.parseFunctionCallPayload(rawText, knownNames);
  }

  function collectContainerTextExcluding(container, excludeEl) {
    if (!container) return "";

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const parts = [];
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent) continue;
      if (excludeEl && (parent === excludeEl || excludeEl.contains(parent))) continue;
      if (isInsideOwnHud(parent)) continue;
      if (isInsideNoiseElement(parent, container)) continue;
      const text = node.nodeValue || "";
      if (text.trim()) parts.push(text.trim());
    }
    return parts.join("\n");
  }

  function computeCallFingerprint(name, args, orderIndex) {
    let canonical = "{}";
    try {
      const sortedKeys = Object.keys(args || {}).sort();
      /** @type {Record<string, unknown>} */
      const normalized = {};
      for (const k of sortedKeys) normalized[k] = args[k];
      canonical = JSON.stringify(normalized);
    } catch {
      canonical = String(args);
    }
    return `${orderIndex}::${name}::${canonical}`;
  }

  /**
   * Resilient multi-strategy scanner for AI Studio native Function Calling blocks.
   * Uses ARIA, semantic custom element tags, and structural heuristics — zero hashed class names.
   */
  function scanAiStudioDom() {
    /** @type {Array<{
     *   strategy: string,
     *   container: HTMLElement,
     *   responseInput: HTMLElement | null,
     *   submitButton: HTMLElement | null,
     *   parsed: { name: string, args: Record<string, unknown> },
     * }>} */
    const rawMatches = [];
    /** @type {Set<HTMLElement>} */
    const seenContainers = new Set();
    let totalResponseInputs = 0;
    let totalSubmitButtons = 0;

    // --- Strategy A: Anchor from visible `Function response` inputs ---
    const allEditables = Array.from(
      document.querySelectorAll('textarea, input, [contenteditable="true"], [role="textbox"]'),
    );
    const responseInputs = allEditables.filter((el) => el instanceof HTMLElement && looksLikeFunctionResponseInput(el));
    totalResponseInputs = responseInputs.length;

    for (const inputEl of responseInputs) {
      const editable = /** @type {HTMLElement} */ (inputEl);
      // Skip already-filled response inputs (historical / completed turns)
      if (getEditableValue(editable).trim().length > 0) continue;

      let ancestor = editable.parentElement;
      let matchedContainer = null;
      let parsed = null;

      for (let depth = 0; depth < 7 && ancestor && ancestor !== document.body && ancestor.tagName !== "MAIN"; depth++) {
        const textLen = (ancestor.textContent || "").length;
        if (textLen > 12_000) break;
        const candidateParsed = extractFunctionCallFromContainer(ancestor, editable);
        if (candidateParsed) {
          matchedContainer = ancestor;
          parsed = candidateParsed;
          break;
        }
        ancestor = ancestor.parentElement;
      }

      if (matchedContainer && parsed && !seenContainers.has(matchedContainer)) {
        seenContainers.add(matchedContainer);
        const submitBtn = findSubmitButtonNear(editable.parentElement || matchedContainer, editable);
        if (submitBtn) totalSubmitButtons += 1;
        rawMatches.push({
          strategy: "A:response-input-anchor",
          container: matchedContainer,
          responseInput: editable,
          submitButton: submitBtn,
          parsed,
        });
      }
    }

    // --- Strategy B: Semantic custom tags / ARIA / data-testid function-call blocks ---
    const semanticNodes = [];
    const allElements = document.querySelectorAll(
      '[aria-label*="function" i], [aria-label*="tool" i], [data-testid*="function" i], [data-testid*="tool" i], [role="region"]',
    );
    for (const el of allElements) {
      if (el instanceof HTMLElement && isVisibleElement(el) && !isInsideOwnHud(el)) {
        semanticNodes.push(el);
      }
    }
    // Check semantic custom element tags (Angular components like `ms-function-call-*`)
    const treeWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let currentEl;
    let inspectedCount = 0;
    while ((currentEl = treeWalker.nextNode()) && inspectedCount < 2500) {
      inspectedCount += 1;
      if (!(currentEl instanceof HTMLElement)) continue;
      if (isInsideOwnHud(currentEl)) continue;
      const tag = currentEl.tagName.toLowerCase();
      if (tag.includes("-") && /(function|tool).*(call|response|chunk)/.test(tag)) {
        if (isVisibleElement(currentEl)) semanticNodes.push(currentEl);
      }
    }

    for (const node of semanticNodes) {
      if (seenContainers.has(node)) continue;
      if (Array.from(seenContainers).some((c) => c.contains(node) || node.contains(c))) continue;
      if ((node.textContent || "").length > 12_000) continue;

      const responseInput = findResponseInputInside(node) || findResponseInputInside(node.parentElement);
      // Skip already-filled inputs
      if (responseInput && getEditableValue(responseInput).trim().length > 0) continue;

      const parsed = extractFunctionCallFromContainer(node, responseInput);
      if (!parsed) continue;

      // Without an empty editable response input, only include if text explicitly indicates pending function call
      const nodeText = node.textContent || "";
      if (!responseInput && !/function\s*call|function\s*response|tool\s*call/i.test(nodeText)) {
        continue;
      }

      seenContainers.add(node);
      const submitBtn = responseInput
        ? findSubmitButtonNear(responseInput.parentElement || node, responseInput)
        : findSubmitButtonNear(node, null);
      if (submitBtn) totalSubmitButtons += 1;
      rawMatches.push({
        strategy: "B:semantic-container",
        container: node,
        responseInput,
        submitButton: submitBtn,
        parsed,
      });
    }

    // --- Strategy C: Latest chat turn fallback (structural heading + code block) ---
    if (rawMatches.length === 0) {
      const turnCandidates = Array.from(
        document.querySelectorAll('[role="listitem"], article, [data-turn-role="model"], [data-turn-role]'),
      ).filter((el) => el instanceof HTMLElement && isVisibleElement(el) && !isInsideOwnHud(el));

      // Check only the last 3 turns so we never resurrect old completed turns
      const recentTurns = turnCandidates.slice(-3);
      for (const turn of recentTurns) {
        const turnEl = /** @type {HTMLElement} */ (turn);
        const turnText = turnEl.textContent || "";
        if (!/function\s*call|functionCall|function\s*response/i.test(turnText)) continue;
        if (turnText.length > 15_000) continue;

        const responseInput = findResponseInputInside(turnEl);
        if (responseInput && getEditableValue(responseInput).trim().length > 0) continue;

        const parsed = extractFunctionCallFromContainer(turnEl, responseInput);
        if (!parsed) continue;

        const submitBtn = responseInput
          ? findSubmitButtonNear(responseInput.parentElement || turnEl, responseInput)
          : findSubmitButtonNear(turnEl, null);
        if (submitBtn) totalSubmitButtons += 1;
        rawMatches.push({
          strategy: "C:recent-turn-heuristic",
          container: turnEl,
          responseInput,
          submitButton: submitBtn,
          parsed,
        });
      }
    }

    const now = Date.now();
    const activeByFingerprint = new Map(state.detectedCalls.map((c) => [c.fingerprint, c]));
    const nextDetected = [];

    rawMatches.forEach((match, idx) => {
      const fingerprint = computeCallFingerprint(match.parsed.name, match.parsed.args, idx);
      const signature = JSON.stringify(match.parsed);

      if (!state.stabilityTracker.has(fingerprint)) {
        state.stabilityTracker.set(fingerprint, { firstSeenAt: now, signature });
      } else {
        const tracked = state.stabilityTracker.get(fingerprint);
        if (tracked && tracked.signature !== signature) {
          state.stabilityTracker.set(fingerprint, { firstSeenAt: now, signature });
        }
      }

      if (state.handledFingerprints.has(fingerprint)) {
        return;
      }

      const existing = activeByFingerprint.get(fingerprint);
      if (existing) {
        existing.container = match.container;
        existing.responseInput = match.responseInput;
        existing.submitButton = match.submitButton;
        existing.strategy = match.strategy;
        nextDetected.push(existing);
        return;
      }

      const cachedTool = state.tools.find((t) => t && t.name === match.parsed.name);
      const risk = proto.classifyToolRisk(match.parsed.name, cachedTool?.annotations);
      const tracked = state.stabilityTracker.get(fingerprint);

      nextDetected.push({
        fingerprint,
        name: match.parsed.name,
        args: match.parsed.args,
        risk,
        strategy: match.strategy,
        container: match.container,
        responseInput: match.responseInput,
        submitButton: match.submitButton,
        status: "pending",
        firstSeenAt: tracked ? tracked.firstSeenAt : now,
      });
    });

    // Retain any calls currently running or showing fallback results so user can Copy/Fill
    for (const existing of state.detectedCalls) {
      if (
        (existing.status === "running" || existing.status === "fallback" || existing.status === "error") &&
        !nextDetected.some((c) => c.fingerprint === existing.fingerprint)
      ) {
        nextDetected.push(existing);
      }
    }

    state.detectedCalls = nextDetected;
    state.lastDiagnostics = {
      scannedAt: new Date().toLocaleTimeString(),
      totalCandidates: rawMatches.length,
      responseInputsFound: totalResponseInputs,
      submitButtonsFound: totalSubmitButtons,
      focusedElement: describeElement(state.lastFocusedEditable),
      candidates: rawMatches.map((m) => ({
        strategy: m.strategy,
        toolName: m.parsed.name,
        argsKeys: Object.keys(m.parsed.args || {}),
        hasResponseInput: Boolean(m.responseInput),
        responseInputDesc: describeElement(m.responseInput),
        hasSubmitButton: Boolean(m.submitButton),
        submitButtonDesc: describeElement(m.submitButton),
      })),
    };

    evaluateAutoExecution(now);
    renderHud();
  }

  function evaluateAutoExecution(now) {
    if (state.paused) return;
    if (state.config.mode === "manual") return;

    let needsRecheck = false;
    for (const call of state.detectedCalls) {
      if (call.status !== "pending") continue;
      if (state.inFlightFingerprints.has(call.fingerprint)) continue;

      const shouldAutoRun =
        state.config.mode === "auto-all" || (state.config.mode === "auto-safe" && call.risk.safe === true);
      if (!shouldAutoRun) continue;

      const ageMs = now - call.firstSeenAt;
      if (ageMs < STABILITY_WINDOW_MS) {
        needsRecheck = true;
        continue;
      }

      void executeDetectedCall(call);
    }

    if (needsRecheck && stabilityRecheckTimer === null) {
      stabilityRecheckTimer = setTimeout(() => {
        stabilityRecheckTimer = null;
        scanAiStudioDom();
      }, STABILITY_WINDOW_MS + 60);
    }
  }

  /**
   * Inject text into an Angular/React/CodeMirror/contenteditable input cleanly.
   */
  function fillEditableElement(el, value) {
    if (!el || !el.isConnected || !isEditableElement(el)) {
      return { ok: false, reason: "Target input is missing or not editable." };
    }

    try {
      el.focus();
      const tag = el.tagName.toLowerCase();

      if (tag === "textarea" || tag === "input") {
        // Single-line <input> fields strip newlines; compact valid JSON so Angular validators accept it cleanly
        let valueToWrite = value;
        if (tag === "input") {
          try {
            valueToWrite = JSON.stringify(JSON.parse(value));
          } catch {
            valueToWrite = value.replace(/\r?\n/g, " ");
          }
        }
        const protoObj = tag === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(protoObj, "value");
        if (descriptor && typeof descriptor.set === "function") {
          descriptor.set.call(el, valueToWrite);
        } else {
          /** @type {HTMLTextAreaElement | HTMLInputElement} */ (el).value = valueToWrite;
        }
        el.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            composed: true,
            inputType: "insertText",
            data: valueToWrite,
          }),
        );
        el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, composed: true, key: "}" }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        const verified = getEditableValue(el).trim().length > 0;
        return verified
          ? { ok: true, reason: `Filled ${tag} input.` }
          : { ok: false, reason: `${tag} value did not stick.` };
      }

      // contenteditable / CodeMirror / Monaco-style rich editor
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      const inserted = document.execCommand("insertText", false, value);
      if (!inserted || getEditableValue(el).trim().length === 0) {
        el.textContent = value;
        el.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            composed: true,
            inputType: "insertText",
            data: value,
          }),
        );
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const verified = getEditableValue(el).trim().length > 0;
      return verified
        ? { ok: true, reason: "Filled rich text editor." }
        : { ok: false, reason: "Could not verify filled text in editor." };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, reason: msg };
    }
  }

  async function tryAutoFillAndSubmit(call, responseJson) {
    // Re-check input & submit button right before filling in case Angular re-rendered DOM
    let targetInput = call.responseInput && call.responseInput.isConnected ? call.responseInput : null;
    if (!targetInput && call.container && call.container.isConnected) {
      targetInput = findResponseInputInside(call.container);
    }

    if (!targetInput) {
      return {
        filled: false,
        submitted: false,
        message: "Response box not found — use Copy Result or click the box and press Fill Focused Input.",
      };
    }

    const fillRes = fillEditableElement(targetInput, responseJson);
    if (!fillRes.ok) {
      return {
        filled: false,
        submitted: false,
        message: `Auto-fill failed (${fillRes.reason}) — use Copy Result or Fill Focused Input.`,
      };
    }

    if (!state.config.autoSubmit) {
      return {
        filled: true,
        submitted: false,
        message: "Filled Function response (auto-submit is off — click Submit in AI Studio).",
      };
    }

    // Poll up to ~1.2s for Angular Material validators to enable the `Send` / `Submit` button
    let submitBtn = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, attempt === 0 ? 120 : 100)));

      if (call.submitButton && call.submitButton.isConnected && !isButtonDisabled(call.submitButton)) {
        submitBtn = call.submitButton;
        break;
      }
      submitBtn =
        findSubmitButtonNear(targetInput.parentElement || call.container, targetInput, call.container) ||
        findSubmitButtonNear(call.container, targetInput, call.container);
      if (submitBtn && !isButtonDisabled(submitBtn)) {
        break;
      }
      submitBtn = null;
    }

    if (submitBtn && !isButtonDisabled(submitBtn)) {
      submitBtn.focus();
      submitBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
      submitBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
      submitBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, composed: true }));
      submitBtn.click();

      // Verify click triggered submission; if an <input> inside a form didn't submit, fallback to Enter/requestSubmit
      await new Promise((resolve) => setTimeout(resolve, 180));
      if (targetInput.isConnected && submitBtn.isConnected && !isButtonDisabled(submitBtn)) {
        const form = targetInput.closest("form");
        if (form && typeof form.requestSubmit === "function") {
          try {
            form.requestSubmit(submitBtn);
          } catch {
            // Ignore if button is not a form submitter
          }
        } else if (targetInput.tagName.toLowerCase() === "input") {
          targetInput.focus();
          targetInput.dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, composed: true, key: "Enter", code: "Enter", keyCode: 13 }),
          );
        }
      }

      return {
        filled: true,
        submitted: true,
        message: "Filled & submitted Function response automatically.",
      };
    }

    return {
      filled: true,
      submitted: false,
      message: "Filled Function response — click Send/Submit in AI Studio to continue.",
    };
  }

  async function executeDetectedCall(call) {
    if (state.inFlightFingerprints.has(call.fingerprint)) return;
    state.inFlightFingerprints.add(call.fingerprint);
    call.status = "running";
    call.error = "";
    state.statusText = `Running ${call.name}...`;
    state.statusTone = "busy";
    renderHud();

    const res = await sendRuntimeMessage({
      type: "CALL_TOOL",
      name: call.name,
      arguments: call.args,
    });

    state.inFlightFingerprints.delete(call.fingerprint);
    const responseJson =
      res?.responseJson || JSON.stringify({ ok: false, error: res?.error || "Unknown MCP error" }, null, 2);
    const durationMs = typeof res?.durationMs === "number" ? res.durationMs : 0;

    const fillOutcome = await tryAutoFillAndSubmit(call, responseJson);

    call.responseJson = responseJson;
    call.durationMs = durationMs;
    call.fillMessage = fillOutcome.message;

    if (!res?.ok) {
      call.status = "error";
      call.error = [res?.error || "Tool call failed", res?.hint || ""].filter(Boolean).join(" ");
      state.statusText = `Error: ${call.name}`;
      state.statusTone = "error";
    } else if (fillOutcome.submitted) {
      call.status = "done";
      state.handledFingerprints.add(call.fingerprint);
      state.detectedCalls = state.detectedCalls.filter((c) => c.fingerprint !== call.fingerprint);
      state.statusText = `Ran ${call.name} (${durationMs}ms)`;
      state.statusTone = "ok";
    } else {
      // Keep card visible with Copy Result & Fill Focused Input buttons for resilient fallback
      call.status = "fallback";
      state.handledFingerprints.add(call.fingerprint);
      state.statusText = fillOutcome.filled ? `Filled ${call.name}` : `Fallback ready: ${call.name}`;
      state.statusTone = fillOutcome.filled ? "ok" : "warn";
    }

    state.logs.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time: new Date().toLocaleTimeString(),
      name: call.name,
      riskLevel: call.risk.level,
      ok: Boolean(res?.ok) && !res?.isError,
      fillStatus: fillOutcome.submitted
        ? "Auto-submitted"
        : fillOutcome.filled
          ? "Filled (click Submit)"
          : "Manual fallback",
      durationMs,
      responseJson,
    });
    if (state.logs.length > MAX_LOG_ENTRIES) {
      state.logs.length = MAX_LOG_ENTRIES;
    }

    renderHud();
  }

  function skipDetectedCall(call) {
    state.handledFingerprints.add(call.fingerprint);
    state.detectedCalls = state.detectedCalls.filter((c) => c.fingerprint !== call.fingerprint);
    showToast(`Skipped ${call.name}`);
    renderHud();
  }

  function dismissCallCard(call) {
    state.handledFingerprints.add(call.fingerprint);
    state.detectedCalls = state.detectedCalls.filter((c) => c.fingerprint !== call.fingerprint);
    renderHud();
  }

  function fillFocusedWithJson(jsonText) {
    const active =
      document.activeElement instanceof HTMLElement && isEditableElement(document.activeElement)
        ? document.activeElement
        : state.lastFocusedEditable;

    if (!active || !active.isConnected) {
      showToast("Click inside AI Studio's Function response box first, then click Fill Focused Input.", 3500);
      return;
    }

    const res = fillEditableElement(active, jsonText);
    if (res.ok) {
      showToast(`Injected JSON into ${describeElement(active)}`);
    } else {
      showToast(`Fill failed: ${res.reason}`, 3500);
    }
  }

  async function highlightDiagnosticsCandidates() {
    const targets = [];
    for (const call of state.detectedCalls) {
      if (call.container?.isConnected) targets.push({ el: call.container, color: "#6366f1" });
      if (call.responseInput?.isConnected) targets.push({ el: call.responseInput, color: "#10b981" });
      if (call.submitButton?.isConnected) targets.push({ el: call.submitButton, color: "#f59e0b" });
    }
    if (targets.length === 0) {
      showToast("No active candidates to highlight.");
      return;
    }

    const previousOutlines = targets.map((t) => ({
      el: t.el,
      outline: t.el.style.outline,
      outlineOffset: t.el.style.outlineOffset,
    }));

    const BATCH = 15;
    for (let i = 0; i < targets.length; i += BATCH) {
      const slice = targets.slice(i, i + BATCH);
      await new Promise((resolve) =>
        requestAnimationFrame(() => {
          for (const item of slice) {
            item.el.style.outline = `2px solid ${item.color}`;
            item.el.style.outlineOffset = "2px";
          }
          resolve();
        }),
      );
    }

    showToast(`Highlighted ${targets.length} DOM element(s) for 2.5s.`);
    setTimeout(() => {
      requestAnimationFrame(() => {
        for (const prev of previousOutlines) {
          if (prev.el.isConnected) {
            prev.el.style.outline = prev.outline;
            prev.el.style.outlineOffset = prev.outlineOffset;
          }
        }
      });
    }, 2500);
  }

  async function loadToolsForRunner() {
    state.toolsLoading = true;
    state.toolsError = "";
    renderHud();
    const res = await sendRuntimeMessage({ type: "LIST_TOOLS" });
    state.toolsLoading = false;
    if (res?.ok && Array.isArray(res.tools)) {
      state.tools = res.tools;
      if (!state.runnerSelectedTool && state.tools.length > 0) {
        const firstName = String(state.tools[0].name || "");
        selectRunnerTool(firstName);
      }
    } else {
      state.toolsError = [res?.error || "Failed to load tools", res?.hint || ""].filter(Boolean).join(" ");
    }
    renderHud();
  }

  function buildSkeletonArgs(tool) {
    const schema = tool?.inputSchema || tool?.parameters;
    if (!schema || typeof schema !== "object" || !schema.properties || typeof schema.properties !== "object") {
      return "{}";
    }
    const required = Array.isArray(schema.required) ? schema.required : [];
    if (required.length === 0) return "{}";
    /** @type {Record<string, unknown>} */
    const template = {};
    for (const key of required) {
      const prop = schema.properties[key];
      const t = prop?.type || "string";
      if (t === "boolean") template[key] = false;
      else if (t === "integer" || t === "number") template[key] = 0;
      else if (t === "array") template[key] = [];
      else if (t === "object") template[key] = {};
      else template[key] = "";
    }
    return JSON.stringify(template, null, 2);
  }

  function selectRunnerTool(toolName) {
    state.runnerSelectedTool = toolName;
    const tool = state.tools.find((t) => t && t.name === toolName);
    state.runnerArgsText = buildSkeletonArgs(tool);
  }

  async function executeManualRunnerTool() {
    const name = state.runnerSelectedTool;
    if (!name) {
      showToast("Select a tool first.");
      return;
    }
    let parsedArgs = {};
    try {
      const trimmed = state.runnerArgsText.trim();
      parsedArgs = trimmed ? JSON.parse(trimmed) : {};
      if (!parsedArgs || typeof parsedArgs !== "object" || Array.isArray(parsedArgs)) {
        throw new Error("Arguments must be a JSON object.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      state.runnerResultStatus = `Invalid JSON args: ${msg}`;
      renderHud();
      return;
    }

    state.runnerRunning = true;
    state.runnerResultStatus = `Executing ${name}...`;
    renderHud();

    const res = await sendRuntimeMessage({
      type: "CALL_TOOL",
      name,
      arguments: parsedArgs,
    });

    state.runnerRunning = false;
    state.runnerResultJson =
      res?.responseJson || JSON.stringify({ ok: false, error: res?.error || "Tool error" }, null, 2);
    state.runnerResultStatus = res?.ok
      ? `${res.isError ? "Tool error" : "Success"} (${res.durationMs}ms)`
      : `Failed: ${res?.error || "Unknown error"}`;

    state.logs.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time: new Date().toLocaleTimeString(),
      name,
      riskLevel: proto.classifyToolRisk(name).level,
      ok: Boolean(res?.ok) && !res?.isError,
      fillStatus: "Manual Runner",
      durationMs: res?.durationMs || 0,
      responseJson: state.runnerResultJson,
    });
    if (state.logs.length > MAX_LOG_ENTRIES) state.logs.length = MAX_LOG_ENTRIES;
    renderHud();
  }

  async function onCopyDeclarationsFromHud() {
    state.statusText = "Fetching declarations...";
    state.statusTone = "busy";
    renderHud();

    const res = await sendRuntimeMessage({ type: "GET_GEMINI_DECLARATIONS" });
    if (!res?.ok || !res.json) {
      state.statusText = "Fetch failed";
      state.statusTone = "error";
      showToast([res?.error || "Could not fetch declarations.", res?.hint || ""].filter(Boolean).join(" "), 4000);
      renderHud();
      return;
    }

    const ok = await copyToClipboard(res.json);
    state.statusText = ok ? `Copied ${res.count} declarations` : "Clipboard blocked";
    state.statusTone = ok ? "ok" : "warn";
    showToast(
      ok
        ? `Copied ${res.count} AI Studio declarations (${res.source === "cloud-endpoint" ? "Cloud Hub" : "MCP"}). Paste in Function calling -> Edit.`
        : "Clipboard write blocked — use Popup Copy button.",
      3800,
    );
    renderHud();
  }

  async function onCopyPromptFromHud() {
    const res = await sendRuntimeMessage({ type: "GET_SYSTEM_PROMPT" });
    if (!res?.ok || !res.prompt) {
      showToast(res?.error || "Could not build system prompt.");
      return;
    }
    const ok = await copyToClipboard(res.prompt);
    showToast(ok ? "Copied System Instruction Prompt!" : "Clipboard write blocked.");
  }

  async function updateConfigFromHud(partial) {
    const res = await sendRuntimeMessage({
      type: "SAVE_CONFIG",
      config: partial,
    });
    if (res?.ok && res.config) {
      state.config = proto.normalizeConfig(res.config);
      state.endpointUrl = res.endpointUrl || "";
      renderHud();
      evaluateAutoExecution(Date.now());
    }
  }

  // ---------------- Shadow DOM HUD Construction ----------------

  function ensureShadowHud() {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = HOST_ID;
      document.documentElement.appendChild(host);
    }
    if (!shadowRoot) {
      shadowRoot = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = HUD_STYLES;
      const rootContainer = document.createElement("div");
      rootContainer.id = "hud-root";
      shadowRoot.append(style, rootContainer);
    }
    return shadowRoot.getElementById("hud-root");
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function getPresetShortLabel() {
    const p = proto.PRESETS[state.config.preset];
    if (!p) return "MCP";
    if (state.config.preset === "cloud") return `Cloud:${state.config.profile}`;
    return p.shortLabel;
  }

  function renderHud() {
    const root = ensureShadowHud();
    if (!root) return;

    const pendingCount = state.detectedCalls.filter((c) => c.status === "pending" || c.status === "fallback").length;
    const isAutoAll = state.config.mode === "auto-all";
    const isAutoSafe = state.config.mode === "auto-safe";

    // Preserve active scroll position and focused HUD input across re-renders
    const prevBody = root.querySelector(".hud-body");
    const prevScroll = prevBody ? prevBody.scrollTop : 0;
    const activeShadowEl = shadowRoot?.activeElement;
    const focusedHudInputId =
      activeShadowEl instanceof HTMLInputElement || activeShadowEl instanceof HTMLTextAreaElement
        ? activeShadowEl.id
        : "";
    const selectionStart =
      focusedHudInputId && activeShadowEl instanceof HTMLInputElement
        ? activeShadowEl.selectionStart
        : focusedHudInputId && activeShadowEl instanceof HTMLTextAreaElement
          ? activeShadowEl.selectionStart
          : null;
    const selectionEnd =
      focusedHudInputId && activeShadowEl instanceof HTMLInputElement
        ? activeShadowEl.selectionEnd
        : focusedHudInputId && activeShadowEl instanceof HTMLTextAreaElement
          ? activeShadowEl.selectionEnd
          : null;

    root.replaceChildren();

    // Collapsed Pill View
    if (state.config.hudCollapsed) {
      const pill = createEl("div", `hud-pill ${isAutoAll && !state.paused ? "pill-danger" : ""}`);

      const dot = createEl("span", `status-dot dot-${state.paused ? "warn" : state.statusTone}`);
      const titleBtn = createEl("button", "pill-main-btn");
      titleBtn.type = "button";
      titleBtn.title = "Open Erzysh MCP Bridge HUD";
      titleBtn.append(
        dot,
        createEl("span", "pill-brand", "Erzysh MCP"),
        createEl("span", "pill-chip", getPresetShortLabel()),
        createEl(
          "span",
          `pill-mode mode-${state.paused ? "paused" : state.config.mode}`,
          state.paused ? "PAUSED" : state.config.mode.toUpperCase(),
        ),
      );
      if (pendingCount > 0) {
        titleBtn.append(createEl("span", "pill-count", String(pendingCount)));
      }
      titleBtn.addEventListener("click", () => {
        void updateConfigFromHud({ hudCollapsed: false });
      });

      pill.append(titleBtn);

      if (isAutoAll || isAutoSafe) {
        const killBtn = createEl(
          "button",
          `pill-kill-btn ${state.paused ? "is-paused" : ""}`,
          state.paused ? "Resume" : "Pause",
        );
        killBtn.type = "button";
        killBtn.title = "Instant Pause / Kill switch for auto-execution";
        killBtn.addEventListener("click", () => {
          state.paused = !state.paused;
          showToast(state.paused ? "Auto-execution PAUSED." : "Auto-execution resumed.");
          if (!state.paused) evaluateAutoExecution(Date.now());
          renderHud();
        });
        pill.append(killBtn);
      }

      root.append(pill);
      return;
    }

    // Expanded Panel View
    const panel = createEl("section", "hud-panel");

    // Header
    const header = createEl("header", "hud-header");
    const headerLeft = createEl("div", "hud-header-left");
    headerLeft.append(
      createEl("span", `status-dot dot-${state.paused ? "warn" : state.statusTone}`),
      createEl("span", "hud-title", "Erzysh MCP Bridge"),
      createEl("span", "hud-preset-tag", getPresetShortLabel()),
    );

    const headerRight = createEl("div", "hud-header-right");
    const pauseBtn = createEl(
      "button",
      `mini-btn ${state.paused ? "btn-emerald" : isAutoAll ? "btn-danger" : "btn-ghost"}`,
      state.paused ? "Resume" : isAutoAll ? "KILL / PAUSE" : "Pause",
    );
    pauseBtn.type = "button";
    pauseBtn.title = "Immediately pause or resume automatic tool execution";
    pauseBtn.addEventListener("click", () => {
      state.paused = !state.paused;
      state.statusText = state.paused ? "Paused by user" : "Ready";
      state.statusTone = state.paused ? "warn" : "idle";
      if (!state.paused) evaluateAutoExecution(Date.now());
      renderHud();
    });

    const collapseBtn = createEl("button", "mini-btn btn-ghost", "—");
    collapseBtn.type = "button";
    collapseBtn.title = "Collapse HUD to pill";
    collapseBtn.addEventListener("click", () => {
      void updateConfigFromHud({ hudCollapsed: true });
    });

    headerRight.append(pauseBtn, collapseBtn);
    header.append(headerLeft, headerRight);
    panel.append(header);

    // Auto-All Warning Banner
    if (isAutoAll) {
      const warn = createEl(
        "div",
        `hud-banner ${state.paused ? "banner-warn" : "banner-danger"}`,
        state.paused
          ? "AUTO-ALL is currently PAUSED. Click Resume or switch back to Manual / Auto-Safe."
          : "WARNING: AUTO-ALL mode executes write, shell, and UI actions without asking. Click KILL / PAUSE anytime.",
      );
      panel.append(warn);
    }

    // Controls Strip (Mode + Quick Buttons)
    const controls = createEl("div", "hud-controls");
    const modeSelect = createEl("select", "hud-select");
    modeSelect.title = "Safety Mode";
    for (const opt of [
      { value: "manual", label: "Mode: Manual" },
      { value: "auto-safe", label: "Mode: Auto-Safe" },
      { value: "auto-all", label: "Mode: Auto-All" },
    ]) {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      o.selected = state.config.mode === opt.value;
      modeSelect.append(o);
    }
    modeSelect.addEventListener("change", () => {
      state.paused = false;
      void updateConfigFromHud({ mode: modeSelect.value });
    });

    const copyDeclBtn = createEl("button", "mini-btn btn-emerald", "Copy Declarations");
    copyDeclBtn.type = "button";
    copyDeclBtn.title = "Copy AI Studio Function Calling JSON declarations";
    copyDeclBtn.addEventListener("click", () => {
      void onCopyDeclarationsFromHud();
    });

    const scanBtn = createEl("button", "mini-btn btn-ghost", "Scan");
    scanBtn.type = "button";
    scanBtn.title = "Re-scan AI Studio DOM for function calls";
    scanBtn.addEventListener("click", () => {
      scanAiStudioDom();
      showToast(`Scan complete: ${state.lastDiagnostics.totalCandidates} candidate(s).`);
    });

    controls.append(modeSelect, copyDeclBtn, scanBtn);
    panel.append(controls);

    // Status & Toast line
    const statusBar = createEl("div", "hud-status-bar");
    const copyPromptBtn = createEl("button", "link-btn", "Copy Prompt");
    copyPromptBtn.type = "button";
    copyPromptBtn.addEventListener("click", () => {
      void onCopyPromptFromHud();
    });
    statusBar.append(createEl("span", "hud-status-text", state.toastText || state.statusText), copyPromptBtn);
    panel.append(statusBar);

    // Tabs
    const tabs = createEl("nav", "hud-tabs");
    const tabDefs = [
      { id: "calls", label: pendingCount > 0 ? `Calls (${pendingCount})` : "Calls & Log" },
      { id: "runner", label: "Tool Runner" },
      { id: "diagnostics", label: "Diagnostics" },
    ];
    for (const def of tabDefs) {
      const tabBtn = createEl("button", `tab-btn ${state.activeTab === def.id ? "active" : ""}`, def.label);
      tabBtn.type = "button";
      tabBtn.addEventListener("click", () => {
        state.activeTab = def.id;
        if (def.id === "runner" && state.tools.length === 0 && !state.toolsLoading) {
          void loadToolsForRunner();
        }
        renderHud();
      });
      tabs.append(tabBtn);
    }
    panel.append(tabs);

    // Tab Body
    const body = createEl("div", "hud-body");
    if (state.activeTab === "calls") {
      renderCallsTab(body);
    } else if (state.activeTab === "runner") {
      renderRunnerTab(body);
    } else {
      renderDiagnosticsTab(body);
    }
    panel.append(body);

    root.append(panel);
    if (prevScroll > 0) {
      body.scrollTop = prevScroll;
    }
    if (focusedHudInputId && shadowRoot) {
      const restored = shadowRoot.getElementById(focusedHudInputId);
      if (restored instanceof HTMLInputElement || restored instanceof HTMLTextAreaElement) {
        restored.focus();
        if (selectionStart !== null && selectionEnd !== null) {
          restored.setSelectionRange(selectionStart, selectionEnd);
        }
      }
    }
  }

  function renderCallsTab(body) {
    if (state.detectedCalls.length === 0) {
      const empty = createEl(
        "div",
        "empty-box",
        "Listening for native AI Studio Function Calling blocks. Ask Gemini to use a tool, or open Tool Runner to invoke one directly.",
      );
      body.append(empty);
    } else {
      for (const call of state.detectedCalls) {
        const card = createEl("div", `call-card call-${call.status}`);

        const top = createEl("div", "call-top");
        top.append(
          createEl("span", "call-name", call.name),
          createEl(
            "span",
            `risk-badge risk-${call.risk.level}`,
            call.risk.safe ? "READ-ONLY" : call.risk.level === "destructive" ? "DESTRUCTIVE" : "WRITE",
          ),
        );
        card.append(top);

        const meta = createEl(
          "div",
          "call-meta",
          `${call.responseInput ? "Response box: Found" : "Response box: Not found (fallback ready)"} · ${call.strategy}`,
        );
        card.append(meta);

        const argsPre = createEl("pre", "code-preview", JSON.stringify(call.args, null, 2));
        card.append(argsPre);

        if (call.error) {
          card.append(createEl("div", "call-error", call.error));
        }
        if (call.fillMessage) {
          card.append(createEl("div", "call-note", call.fillMessage));
        }

        const actions = createEl("div", "call-actions");

        if (call.status === "pending") {
          const runLabel = state.config.mode === "auto-safe" && !call.risk.safe ? "Approve & Run" : "Run & Fill";
          const runBtn = createEl("button", "mini-btn btn-primary", runLabel);
          runBtn.type = "button";
          runBtn.addEventListener("click", () => {
            void executeDetectedCall(call);
          });

          const skipBtn = createEl("button", "mini-btn btn-ghost", "Skip");
          skipBtn.type = "button";
          skipBtn.addEventListener("click", () => skipDetectedCall(call));

          actions.append(runBtn, skipBtn);
        } else if (call.status === "running") {
          actions.append(createEl("span", "running-label", "Executing via MCP service worker..."));
        } else {
          // fallback or error: provide 1-click Copy Result, Fill Focused Input, Retry Auto-Fill, Dismiss
          if (call.responseJson) {
            const resultPre = createEl(
              "pre",
              "code-preview code-result",
              call.responseJson.length > 900
                ? `${call.responseJson.slice(0, 900)}\n... (truncated)`
                : call.responseJson,
            );
            card.append(resultPre);

            const copyBtn = createEl("button", "mini-btn btn-emerald", "Copy Result");
            copyBtn.type = "button";
            copyBtn.addEventListener("click", async () => {
              const ok = await copyToClipboard(call.responseJson || "");
              showToast(ok ? `Copied ${call.name} JSON result.` : "Clipboard blocked.");
            });

            const fillFocusedBtn = createEl("button", "mini-btn btn-primary", "Fill Focused Input");
            fillFocusedBtn.type = "button";
            fillFocusedBtn.addEventListener("click", () => {
              fillFocusedWithJson(call.responseJson || "");
            });

            const retryFillBtn = createEl("button", "mini-btn btn-ghost", "Retry Auto-Fill");
            retryFillBtn.type = "button";
            retryFillBtn.addEventListener("click", async () => {
              const outcome = await tryAutoFillAndSubmit(call, call.responseJson || "");
              call.fillMessage = outcome.message;
              if (outcome.submitted) {
                dismissCallCard(call);
                showToast(`Auto-filled & submitted ${call.name}.`);
              } else {
                showToast(outcome.message, 3200);
                renderHud();
              }
            });

            actions.append(copyBtn, fillFocusedBtn, retryFillBtn);
          }

          if (call.status === "error") {
            const retryBtn = createEl("button", "mini-btn btn-ghost", "Retry");
            retryBtn.type = "button";
            retryBtn.addEventListener("click", () => {
              void executeDetectedCall(call);
            });
            actions.append(retryBtn);
          }

          const dismissBtn = createEl("button", "mini-btn btn-ghost", "Dismiss");
          dismissBtn.type = "button";
          dismissBtn.addEventListener("click", () => dismissCallCard(call));
          actions.append(dismissBtn);
        }

        card.append(actions);
        body.append(card);
      }
    }

    // Execution Log Section
    const logHeader = createEl("div", "section-header");
    logHeader.append(createEl("span", "section-title", `Execution Log (${state.logs.length})`));
    if (state.logs.length > 0) {
      const clearBtn = createEl("button", "link-btn", "Clear");
      clearBtn.type = "button";
      clearBtn.addEventListener("click", () => {
        state.logs = [];
        renderHud();
      });
      logHeader.append(clearBtn);
    }
    body.append(logHeader);

    if (state.logs.length === 0) {
      body.append(createEl("div", "muted-note", "No tool calls executed yet."));
      return;
    }

    for (const entry of state.logs) {
      const row = createEl("div", "log-item");
      const rowTop = createEl("div", "log-top");
      rowTop.append(
        createEl("span", `log-status ${entry.ok ? "ok" : "err"}`, entry.ok ? "OK" : "ERR"),
        createEl("span", "log-name", entry.name),
        createEl("span", "log-meta", `${entry.durationMs}ms · ${entry.time}`),
      );
      const rowSub = createEl("div", "log-sub");
      rowSub.append(createEl("span", "log-fill", entry.fillStatus));

      const btns = createEl("div", "log-btns");
      const copyBtn = createEl("button", "link-btn", "Copy");
      copyBtn.type = "button";
      copyBtn.addEventListener("click", async () => {
        const ok = await copyToClipboard(entry.responseJson);
        showToast(ok ? `Copied ${entry.name} result.` : "Clipboard blocked.");
      });
      const fillBtn = createEl("button", "link-btn", "Fill Focused");
      fillBtn.type = "button";
      fillBtn.addEventListener("click", () => fillFocusedWithJson(entry.responseJson));
      btns.append(copyBtn, fillBtn);
      rowSub.append(btns);

      row.append(rowTop, rowSub);
      body.append(row);
    }
  }

  function renderRunnerTab(body) {
    const topBar = createEl("div", "runner-bar");
    const filterInput = createEl("input", "hud-input");
    filterInput.id = "runner-filter-input";
    filterInput.type = "text";
    filterInput.placeholder = "Filter tools...";
    filterInput.value = state.runnerFilter;
    filterInput.addEventListener("input", () => {
      state.runnerFilter = filterInput.value;
      renderHud();
    });

    const reloadBtn = createEl("button", "mini-btn btn-ghost", state.toolsLoading ? "..." : "Refresh");
    reloadBtn.type = "button";
    reloadBtn.disabled = state.toolsLoading;
    reloadBtn.addEventListener("click", () => {
      void loadToolsForRunner();
    });

    topBar.append(filterInput, reloadBtn);
    body.append(topBar);

    if (state.toolsError) {
      body.append(createEl("div", "call-error", state.toolsError));
    }

    const q = state.runnerFilter.trim().toLowerCase();
    const filteredTools = state.tools.filter((t) => {
      const name = String(t?.name || "").toLowerCase();
      const desc = String(t?.description || "").toLowerCase();
      return !q || name.includes(q) || desc.includes(q);
    });

    const select = createEl("select", "hud-select runner-select");
    if (filteredTools.length === 0) {
      const o = document.createElement("option");
      o.value = "";
      o.textContent = state.toolsLoading ? "Loading MCP tools..." : "No tools loaded — click Refresh";
      select.append(o);
    } else {
      for (const tool of filteredTools) {
        const name = String(tool.name || "");
        const risk = proto.classifyToolRisk(name, tool.annotations);
        const o = document.createElement("option");
        o.value = name;
        o.textContent = `${name} [${risk.safe ? "safe" : risk.level}]`;
        o.selected = name === state.runnerSelectedTool;
        select.append(o);
      }
      if (!filteredTools.some((t) => t.name === state.runnerSelectedTool)) {
        state.runnerSelectedTool = String(filteredTools[0].name || "");
      }
    }
    select.addEventListener("change", () => {
      selectRunnerTool(select.value);
      renderHud();
    });
    body.append(select);

    const activeTool = state.tools.find((t) => t && t.name === state.runnerSelectedTool);
    if (activeTool) {
      const desc = typeof activeTool.description === "string" ? activeTool.description : "";
      if (desc) {
        body.append(createEl("div", "muted-note", desc));
      }
    }

    const argsLabel = createEl("label", "field-label", "Arguments (JSON object)");
    const argsArea = createEl("textarea", "hud-textarea");
    argsArea.id = "runner-args-textarea";
    argsArea.rows = 4;
    argsArea.spellcheck = false;
    argsArea.value = state.runnerArgsText;
    argsArea.addEventListener("input", () => {
      state.runnerArgsText = argsArea.value;
    });

    const runActions = createEl("div", "call-actions");
    const runBtn = createEl("button", "mini-btn btn-primary", state.runnerRunning ? "Running..." : "Execute Tool");
    runBtn.type = "button";
    runBtn.disabled = state.runnerRunning || !state.runnerSelectedTool;
    runBtn.addEventListener("click", () => {
      void executeManualRunnerTool();
    });
    runActions.append(runBtn);

    body.append(argsLabel, argsArea, runActions);

    if (state.runnerResultStatus) {
      body.append(createEl("div", "call-note", state.runnerResultStatus));
    }

    if (state.runnerResultJson) {
      const outPre = createEl(
        "pre",
        "code-preview code-result",
        state.runnerResultJson.length > 1400
          ? `${state.runnerResultJson.slice(0, 1400)}\n... (truncated)`
          : state.runnerResultJson,
      );
      const outBtns = createEl("div", "call-actions");
      const copyOutBtn = createEl("button", "mini-btn btn-emerald", "Copy Result");
      copyOutBtn.type = "button";
      copyOutBtn.addEventListener("click", async () => {
        const ok = await copyToClipboard(state.runnerResultJson);
        showToast(ok ? "Copied manual tool result." : "Clipboard blocked.");
      });
      const fillOutBtn = createEl("button", "mini-btn btn-primary", "Fill Focused Input");
      fillOutBtn.type = "button";
      fillOutBtn.addEventListener("click", () => fillFocusedWithJson(state.runnerResultJson));
      outBtns.append(copyOutBtn, fillOutBtn);
      body.append(outPre, outBtns);
    }
  }

  function renderDiagnosticsTab(body) {
    const diag = state.lastDiagnostics;
    const summary = createEl("div", "diag-grid");
    const items = [
      ["Last Scan", diag.scannedAt || "Not yet"],
      ["Candidates", String(diag.totalCandidates)],
      ["Response Boxes", String(diag.responseInputsFound)],
      ["Submit Buttons", String(diag.submitButtonsFound)],
    ];
    for (const [label, value] of items) {
      const cell = createEl("div", "diag-cell");
      cell.append(createEl("span", "diag-label", label), createEl("span", "diag-val", value));
      summary.append(cell);
    }
    body.append(summary);

    body.append(
      createEl("div", "call-note", `Last focused AI Studio input: ${describeElement(state.lastFocusedEditable)}`),
    );

    const diagActions = createEl("div", "call-actions");
    const rescanBtn = createEl("button", "mini-btn btn-primary", "Re-scan DOM");
    rescanBtn.type = "button";
    rescanBtn.addEventListener("click", () => {
      scanAiStudioDom();
      showToast("DOM diagnostics refreshed.");
    });

    const highlightBtn = createEl("button", "mini-btn btn-emerald", "Highlight Matches");
    highlightBtn.type = "button";
    highlightBtn.addEventListener("click", () => {
      void highlightDiagnosticsCandidates();
    });

    const copyDiagBtn = createEl("button", "mini-btn btn-ghost", "Copy Diagnostics");
    copyDiagBtn.type = "button";
    copyDiagBtn.addEventListener("click", async () => {
      const payload = JSON.stringify(
        {
          url: location.href,
          preset: state.config.preset,
          profile: state.config.profile,
          mode: state.config.mode,
          endpointUrl: state.endpointUrl,
          diagnostics: state.lastDiagnostics,
        },
        null,
        2,
      );
      const ok = await copyToClipboard(payload);
      showToast(ok ? "Copied DOM Diagnostics JSON." : "Clipboard blocked.");
    });

    diagActions.append(rescanBtn, highlightBtn, copyDiagBtn);
    body.append(diagActions);

    const preview = createEl("pre", "code-preview", JSON.stringify(diag.candidates, null, 2));
    body.append(preview);
  }

  function scheduleDomScan() {
    if (scanDebounceTimer !== null) clearTimeout(scanDebounceTimer);
    scanDebounceTimer = setTimeout(() => {
      scanDebounceTimer = null;
      if (scanFrameId !== null) cancelAnimationFrame(scanFrameId);
      scanFrameId = requestAnimationFrame(() => {
        scanFrameId = null;
        scanAiStudioDom();
      });
    }, 240);
  }

  function startObservers() {
    // Remember last editable element focused inside AI Studio (before user clicks our HUD buttons)
    document.addEventListener(
      "focusin",
      (event) => {
        const target = event.target;
        if (target instanceof HTMLElement && isEditableElement(target)) {
          state.lastFocusedEditable = target;
        }
      },
      true,
    );

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (isInsideOwnHud(m.target)) continue;
        scheduleDomScan();
        return;
      }
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    // Keep HUD synced with Popup config updates in real time
    if (chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local" || !changes[CONFIG_STORAGE_KEY]) return;
        const nextVal = changes[CONFIG_STORAGE_KEY].newValue;
        state.config = proto.normalizeConfig(nextVal);
        try {
          state.endpointUrl = proto.resolveEndpointUrl(state.config);
        } catch {
          state.endpointUrl = "";
        }
        renderHud();
        evaluateAutoExecution(Date.now());
      });
    }
  }

  async function bootstrap() {
    const res = await sendRuntimeMessage({ type: "GET_CONFIG" });
    if (res?.ok && res.config) {
      state.config = proto.normalizeConfig(res.config);
      state.endpointUrl = res.endpointUrl || "";
    }
    ensureShadowHud();
    renderHud();
    startObservers();
    scanAiStudioDom();
  }

  const HUD_STYLES = `
    :host {
      all: initial;
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 2147483640;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: #f1f5f9;
      font-size: 12.5px;
      line-height: 1.4;
    }
    * {
      box-sizing: border-box;
    }
    .hud-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px 6px 10px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.96);
      border: 1px solid #334155;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(8px);
    }
    .hud-pill.pill-danger {
      border-color: rgba(239, 68, 68, 0.75);
      box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.2), 0 10px 28px rgba(0, 0, 0, 0.45);
    }
    .pill-main-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      background: transparent;
      border: none;
      color: #f8fafc;
      cursor: pointer;
      font: inherit;
      padding: 0;
    }
    .pill-brand {
      font-weight: 700;
      font-size: 12px;
    }
    .pill-chip {
      font-size: 10.5px;
      color: #cbd5e1;
      background: #1e293b;
      border: 1px solid #334155;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .pill-mode {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .mode-manual { background: #1e293b; color: #94a3b8; }
    .mode-auto-safe { background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
    .mode-auto-all { background: rgba(239, 68, 68, 0.24); color: #fca5a5; }
    .mode-paused { background: rgba(245, 158, 11, 0.24); color: #fcd34d; }
    .pill-count {
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 999px;
      background: #6366f1;
      color: #ffffff;
      font-size: 10.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .pill-kill-btn {
      border: 1px solid rgba(239, 68, 68, 0.5);
      background: rgba(239, 68, 68, 0.2);
      color: #fecaca;
      border-radius: 999px;
      padding: 2px 8px;
      font-size: 10.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .pill-kill-btn.is-paused {
      border-color: rgba(16, 185, 129, 0.5);
      background: rgba(16, 185, 129, 0.18);
      color: #6ee7b7;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    .dot-idle { background: #64748b; }
    .dot-ok { background: #10b981; box-shadow: 0 0 8px rgba(16, 185, 129, 0.7); }
    .dot-busy { background: #6366f1; box-shadow: 0 0 8px rgba(99, 102, 241, 0.8); }
    .dot-warn { background: #f59e0b; box-shadow: 0 0 8px rgba(245, 158, 11, 0.7); }
    .dot-error { background: #ef4444; box-shadow: 0 0 8px rgba(239, 68, 68, 0.7); }

    .hud-panel {
      width: 392px;
      max-width: calc(100vw - 24px);
      max-height: 78vh;
      display: flex;
      flex-direction: column;
      background: rgba(11, 17, 32, 0.97);
      border: 1px solid #263248;
      border-radius: 12px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55);
      overflow: hidden;
      backdrop-filter: blur(10px);
    }
    .hud-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      background: #111827;
      border-bottom: 1px solid #263248;
    }
    .hud-header-left, .hud-header-right {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .hud-title {
      font-weight: 700;
      font-size: 12.5px;
      color: #f8fafc;
    }
    .hud-preset-tag {
      font-size: 10.5px;
      color: #a5b4fc;
      background: rgba(99, 102, 241, 0.16);
      border: 1px solid rgba(99, 102, 241, 0.35);
      padding: 1px 6px;
      border-radius: 999px;
    }
    .hud-banner {
      padding: 7px 12px;
      font-size: 11px;
      font-weight: 600;
    }
    .banner-danger {
      background: rgba(239, 68, 68, 0.18);
      border-bottom: 1px solid rgba(239, 68, 68, 0.4);
      color: #fecaca;
    }
    .banner-warn {
      background: rgba(245, 158, 11, 0.16);
      border-bottom: 1px solid rgba(245, 158, 11, 0.4);
      color: #fde68a;
    }
    .hud-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      background: #0f172a;
      border-bottom: 1px solid #1e293b;
    }
    .hud-select, .hud-input, .hud-textarea {
      background: #0b1120;
      border: 1px solid #334155;
      color: #f1f5f9;
      border-radius: 7px;
      font: inherit;
      font-size: 11.5px;
      padding: 5px 8px;
      outline: none;
    }
    .hud-select { flex: 1; min-width: 0; }
    .hud-input { flex: 1; min-width: 0; }
    .hud-textarea {
      width: 100%;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      resize: vertical;
    }
    .hud-select:focus, .hud-input:focus, .hud-textarea:focus {
      border-color: #6366f1;
    }
    .hud-status-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 12px;
      background: #0b1120;
      border-bottom: 1px solid #1e293b;
      font-size: 11px;
      color: #94a3b8;
    }
    .hud-status-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hud-tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      background: #0f172a;
      border-bottom: 1px solid #263248;
    }
    .tab-btn {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: #94a3b8;
      padding: 7px 6px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .tab-btn.active {
      color: #f8fafc;
      border-bottom-color: #6366f1;
      background: rgba(99, 102, 241, 0.08);
    }
    .hud-body {
      padding: 10px 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 9px;
      max-height: 52vh;
    }
    .mini-btn {
      border-radius: 7px;
      border: 1px solid #334155;
      padding: 5px 9px;
      font-size: 11px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      white-space: nowrap;
    }
    .mini-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .btn-primary { background: #6366f1; border-color: #6366f1; color: #ffffff; }
    .btn-primary:hover:not(:disabled) { background: #4f46e5; }
    .btn-emerald { background: rgba(16, 185, 129, 0.16); border-color: rgba(16, 185, 129, 0.45); color: #6ee7b7; }
    .btn-emerald:hover:not(:disabled) { background: rgba(16, 185, 129, 0.26); }
    .btn-danger { background: rgba(239, 68, 68, 0.22); border-color: rgba(239, 68, 68, 0.55); color: #fecaca; }
    .btn-ghost { background: #1e293b; border-color: #334155; color: #cbd5e1; }
    .btn-ghost:hover:not(:disabled) { background: #334155; color: #ffffff; }
    .link-btn {
      background: transparent;
      border: none;
      color: #818cf8;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
      white-space: nowrap;
    }
    .link-btn:hover { text-decoration: underline; }

    .empty-box {
      padding: 12px;
      border: 1px dashed #334155;
      border-radius: 9px;
      color: #94a3b8;
      font-size: 11.5px;
      text-align: center;
    }
    .call-card {
      background: #111827;
      border: 1px solid #334155;
      border-radius: 9px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .call-card.call-pending { border-color: rgba(99, 102, 241, 0.65); }
    .call-card.call-fallback { border-color: rgba(245, 158, 11, 0.65); }
    .call-card.call-error { border-color: rgba(239, 68, 68, 0.65); }
    .call-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .call-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 700;
      font-size: 12px;
      color: #f8fafc;
    }
    .risk-badge {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .risk-safe { background: rgba(16, 185, 129, 0.16); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.4); }
    .risk-write { background: rgba(245, 158, 11, 0.16); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.4); }
    .risk-destructive { background: rgba(239, 68, 68, 0.18); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45); }
    .call-meta { font-size: 10.5px; color: #94a3b8; }
    .call-note { font-size: 11px; color: #cbd5e1; background: #0f172a; padding: 6px 8px; border-radius: 6px; }
    .call-error { font-size: 11px; color: #fca5a5; background: rgba(239, 68, 68, 0.14); padding: 6px 8px; border-radius: 6px; }
    .code-preview {
      margin: 0;
      padding: 7px 8px;
      border-radius: 6px;
      background: #020617;
      border: 1px solid #1e293b;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10.5px;
      max-height: 120px;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .code-result { border-color: rgba(16, 185, 129, 0.35); color: #d1fae5; }
    .call-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .running-label { font-size: 11px; color: #a5b4fc; font-weight: 600; }

    .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 4px;
      border-top: 1px solid #1e293b;
    }
    .section-title, .field-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #94a3b8;
    }
    .muted-note { font-size: 11px; color: #94a3b8; }
    .log-item {
      background: #0f172a;
      border: 1px solid #1e293b;
      border-radius: 7px;
      padding: 7px 8px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .log-top, .log-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .log-status {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .log-status.ok { background: rgba(16, 185, 129, 0.16); color: #6ee7b7; }
    .log-status.err { background: rgba(239, 68, 68, 0.18); color: #fca5a5; }
    .log-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      font-weight: 600;
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .log-meta, .log-fill { font-size: 10.5px; color: #94a3b8; }
    .log-btns { display: flex; gap: 8px; }
    .runner-bar { display: flex; gap: 6px; }
    .runner-select { width: 100%; }
    .diag-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6px;
    }
    .diag-cell {
      background: #0f172a;
      border: 1px solid #1e293b;
      border-radius: 7px;
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .diag-label { font-size: 10px; color: #94a3b8; text-transform: uppercase; }
    .diag-val { font-size: 12px; font-weight: 700; color: #f8fafc; }
  `;

  void bootstrap();
})();

});