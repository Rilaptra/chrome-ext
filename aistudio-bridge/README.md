# Erzysh AI Studio MCP Bridge (Manifest V3)

Connect Google AI Studio's native **Function calling** panel (`https://aistudio.google.com`) directly to your local **Ghost Agent** (`http://127.0.0.1:3333/mcp`), **Erzysh Cloud Hub** (`https://erzysh.vercel.app/api/mcp`), or any Streamable HTTP / SSE MCP server — with zero copy-paste and zero Mixed Content / CORS blocks.

## Why This Extension Exists

Google AI Studio's built-in **Function calling** UI emits native structured `functionCall` turns, but pauses on a manual `Function response` box because AI Studio cannot execute outbound MCP requests directly. This Manifest V3 extension bridges that loop cleanly:

- **Service Worker Proxy (`background.js`)**: Executes all MCP HTTP JSON-RPC 2.0 calls (JSON + `text/event-stream` SSE) from the extension background worker so `https://aistudio.google.com` can talk directly to `http://127.0.0.1:3333/mcp` without Mixed Content, Private Network Access (PNA), or CORS blocks.
- **Shadow DOM Floating HUD (`content.js`)**: Detects native AI Studio `Function calling` blocks using semantic ARIA/structural heuristics (no fragile hashed CSS classes), applies safety gates, and auto-fills/submits the `Function response` box.
- **Resilient Manual Fallback**: If Google changes AI Studio's DOM, you always have 1-click **Copy Result**, **Fill Focused Input**, a built-in **Manual Tool Runner**, and a **DOM Diagnostics** inspector.

---

## 1. Install (Load Unpacked in Chrome / Edge / Brave)

1. Open `chrome://extensions` in your Chromium browser.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder:
   ```
   extensions/aistudio-bridge
   ```
5. Confirm **Erzysh AI Studio MCP Bridge** appears with zero errors or warnings. Pin the extension icon to your toolbar for quick access.

---

## 2. Configure Your MCP Server

Click the **Erzysh AI Studio MCP Bridge** toolbar icon:

1. **Choose a Preset**:
   - **Local Ghost Agent (`http://127.0.0.1:3333/mcp`)** — fastest local coding mode (direct localhost roundtrip, requires `ghost-agent` running locally).
   - **Erzysh Cloud Hub (`https://erzysh.vercel.app/api/mcp`)** — full Erzysh website CRUD, docs, PC, and Android device bridge.
   - **Custom URL** — any Streamable HTTP or SSE MCP server (the browser will prompt for optional host access on first test).
2. **Select Profile** (`all`, `coding`, `website`, `academic`, `desktop`, `mobile`) — filters Cloud Hub tools via `?profile=...`.
3. **Bearer Token (Optional)**: Paste your `MCP_STATIC_BEARER_TOKEN` (or OAuth Bearer token) if your endpoint requires authentication (do not use `MCP_BRIDGE_SECRET`). Tokens are stored **only** in `chrome.storage.local` (never synced, never logged).
4. **Click `Test Connection`**: Verifies the MCP `initialize` + `tools/list` handshake and displays server version, latency, and color-coded tool count.

---

## 3. Connect Inside Google AI Studio

1. In the extension popup (or inside the bottom-right HUD on AI Studio), click **Copy AI Studio Function Declarations**.
   - On Cloud Hub, the extension first tries `GET /api/mcp/gemini-tools?profile=...` and falls back automatically to `tools/list` + schema sanitization (stripping `additionalProperties`, `$schema`, `default`, `examples`, `const`, `title`).
2. Open [https://aistudio.google.com](https://aistudio.google.com).
3. In the right sidebar (**Run settings** -> **Tools**):
   - Toggle **Function calling** ON.
   - Click **Edit**.
   - Paste the copied JSON array and click **Save**.
4. _(Optional, recommended)_ Click **Copy System Instruction Prompt** in the popup or HUD and paste it into AI Studio's **System Instructions** field.
5. Start chatting! Ask Gemini to inspect files, check Erzysh tasks, or query devices.

---

## 4. Safety Modes & Controls

Switch safety modes anytime from either the Popup or the bottom-right AI Studio HUD:

| Mode                   | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Manual** _(default)_ | Pauses on every detected `functionCall` and shows **Run & Fill** / **Skip** buttons.                                                                                                                                                                                                                                                                                                                                                                                     |
| **Auto-Safe**          | Auto-executes read-only tools (`list_*`, `read_*`, `get_*`, `search_*`, `grep_*`, `system_info`, `*_overview`, `*_docs`, `*_readme`, `*_changelog`, `*_info`, `*_sitemap`) and auto-fills/submits the response; pauses for 1-click **Approve & Run** on write/exec/mutating tools (`write_*`, `edit_*`, `run_*`, `create_*`, `update_*`, `delete_*`, `ui_action`, `launch_*`, `sync_*`, `send_*`, `trigger_*`, `push_*`). Unknown tools fail-safe to requiring approval. |
| **Auto-All**           | Auto-executes all detected tools without pausing. Displays a red warning badge and an instant **KILL / PAUSE** switch in both the collapsed pill and expanded HUD.                                                                                                                                                                                                                                                                                                       |

### Fallback & Recovery Tools (Inside HUD)

- **Copy Result / Fill Focused Input**: If AI Studio updates its `Function response` input markup, click directly inside AI Studio's response box and press **Fill Focused Input** (or **Copy Result** and paste).
- **Tool Runner tab**: Browse, filter, and invoke any MCP tool directly with JSON arguments.
- **Diagnostics tab**: Inspect matched DOM candidates, strategies, response boxes, and highlight elements on the page.

---

## 5. Development & Unit Tests

Protocol framing, SSE parsing, Gemini schema sanitization, risk classification, and function call payload extraction live in `lib/mcp-protocol.js` as a pure ES module.

Run unit tests with Bun from the repository root:

```bash
bun test extensions/aistudio-bridge/mcp-protocol.test.ts
```

### File Structure

```
extensions/aistudio-bridge/
├── manifest.json          # Manifest V3 config (minimal permissions)
├── background.js          # MV3 ES module service worker (all MCP fetch calls)
├── content.js             # Shadow DOM HUD + resilient AI Studio DOM bridge
├── popup.html             # Extension toolbar popup UI
├── popup.css              # Dark theme popup styles
├── popup.js               # Popup logic & optional host permission requests
├── lib/
│   └── mcp-protocol.js    # Shared JSON-RPC 2.0 + SSE + Gemini schema + risk + parser
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── mcp-protocol.test.ts   # Bun unit test suite
└── README.md
```
