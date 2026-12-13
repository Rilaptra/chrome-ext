# AI Studio Auto-Settings (`aistudio-autoset`)

Lightweight Manifest V3 Chrome Extension that automatically configures Google AI Studio (`aistudio.google.com`) Run settings and System instructions on page load and SPA navigation.

## Applied Settings

- **Thinking level:** `Extra High`
- **Tools:**
  - `Structured outputs`: OFF
  - `Code execution`: OFF
  - `Function calling`: OFF
  - `Grounding with Google Search`: ON
  - `URL context`: ON
- **Advanced settings:**
  - `Media resolution`: `Default`
  - `Output length`: `262144`
- **System instructions:**
  - Selects `"About"` from the dropdown if available.
  - Falls back to filling the textarea with the custom `# SYSTEM INITIALIZATION & CONTEXT` prompt.

## Install

1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select this `aistudio-autoset` folder.
