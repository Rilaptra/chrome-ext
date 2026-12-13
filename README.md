# chrome-ext

Collection of lightweight, zero-dependency Chrome Extensions (Manifest V3) built by [Rilaptra](https://github.com/Rilaptra).

## Extensions

- [`aistudio-autoset`](./aistudio-autoset) — Automatically applies preferred Run settings and System instructions on Google AI Studio (`aistudio.google.com`).
- [`aistudio-bridge`](./aistudio-bridge) — Erzysh AI Studio MCP Bridge for connecting Google AI Studio to local MCP servers.
- [`zai-paste-splitter`](./zai-paste-splitter) — Z.ai Paste Splitter for splitting large pastes into manageable chunks.
- [`gform-autofill`](./gform-autofill) — GForm Autofill for automatically filling NPM, Nama, and Kelas fields in Google Forms.
- [`rilaptra-controller`](./rilaptra-controller) — Rilaptra Extension Controller for toggling installed Rilaptra extensions and checking GitHub updates.

## Quick Install (Windows)

Run the single-file installer to download, extract to `%LOCALAPPDATA%\Rilaptra\chrome-ext`, and launch Chrome with all extensions loaded:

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
3. Click **Load unpacked** and select any extension folder inside this repo.
