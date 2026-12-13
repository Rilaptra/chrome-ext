# Rilaptra Extension Controller

Lightweight Manifest V3 Chrome extension to toggle installed Rilaptra extensions and check for new GitHub releases.

## Installation
1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `C:\SHEVA\Project\chrome-ext\rilaptra-controller`.

## Features
- **Extension Toggles**: Lists installed Rilaptra extensions (`aistudio-autoset`, `aistudio-bridge`, `zai-paste-splitter`, `gform-autofill`, etc.) with ON/OFF switches powered by `chrome.management.setEnabled`.
- **Automatic Update Checks**: Runs a background alarm every 6 hours against `https://api.github.com/repos/Rilaptra/chrome-ext/releases/latest` and displays a `NEW` badge when a newer release tag is found.
- **Manual Check**: Click **Check Updates** in the popup to fetch the latest release tag, notes, and download link.
