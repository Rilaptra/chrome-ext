# chrome-ext

Unified Chrome Extension Suite (Manifest V3) built by [Rilaptra](https://github.com/Rilaptra).

## Rilaptra Master Suite ([`rilaptra-master`](./rilaptra-master))

A single lightweight Manifest V3 extension combining all 4 modules behind a unified 3-tab dark popup (**Suite**, **AI Bridge**, **GForm**) and an offline **License Key Gate** (`cihuyyy` or `ERZ-<HWID>-<HASH>-PRO` via [`keygen.ts`](./keygen.ts)):

- **`aistudio-autoset`** — Automatically applies preferred Run settings and System instructions on Google AI Studio (`aistudio.google.com`).
- **`aistudio-bridge`** — Erzysh AI Studio MCP Bridge for connecting Google AI Studio to local MCP servers.
- **`zai-paste-splitter`** — Z.ai Paste Splitter for splitting large pastes into manageable chunks on `chat.z.ai`.
- **`gform-autofill`** — GForm Autofill for automatically filling NPM, Nama, and Kelas fields in Google Forms.

All 4 modules can be toggled ON/OFF individually from the **Suite** tab, which also includes a GitHub Release updater.

## Quick Install (Windows)

Run the single-file installer to download, extract to `%LOCALAPPDATA%\Rilaptra\chrome-ext`, and auto-load `rilaptra-master` into Chrome:

**PowerShell:**
```powershell
irm "https://raw.githubusercontent.com/Rilaptra/chrome-ext/main/install.ps1?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" | iex
```

**Command Prompt (CMD):**
```cmd
powershell -ExecutionPolicy Bypass -Command "irm \"https://raw.githubusercontent.com/Rilaptra/chrome-ext/main/install.ps1?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())\" | iex"
```

**Git Bash / WSL / other terminals:**
```bash
powershell.exe -ExecutionPolicy Bypass -Command "irm \"https://raw.githubusercontent.com/Rilaptra/chrome-ext/main/install.ps1?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())\" | iex"
```

Or run [`install.ps1`](./install.ps1) locally.

## Quick Install (Unpacked)

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select [`rilaptra-master`](./rilaptra-master).
