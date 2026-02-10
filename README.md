<h3 align="center">
  <img src="https://raw.githubusercontent.com/catppuccin/catppuccin/main/assets/logos/exports/1544x1544_circle.png" width="100" alt="Logo"/><br/>
  <img src="https://raw.githubusercontent.com/catppuccin/catppuccin/main/assets/misc/transparent.png" height="30" width="0px"/>
  Catppuccin for <a href="https://claude.ai/download">Claude Desktop</a>
  <img src="https://raw.githubusercontent.com/catppuccin/catppuccin/main/assets/misc/transparent.png" height="30" width="0px"/>
</h3>

<p align="center">
  <a href="https://github.com/catppuccin/catppuccin">
    <img src="https://img.shields.io/badge/catppuccin-mocha-blue?style=for-the-badge&logo=catppuccin&logoColor=cdd6f4&labelColor=1e1e2e&color=89b4fa" alt="Catppuccin Mocha"/>
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-green?style=for-the-badge&labelColor=1e1e2e&color=a6e3a1" alt="MIT License"/>
  </a>
</p>

<p align="center">
  <img src="preview.png" alt="Catppuccin Mocha theme applied to Claude Desktop" width="700"/>
</p>

## About

A [Catppuccin Mocha](https://github.com/catppuccin/catppuccin) theme for the [Claude Desktop](https://claude.ai/download) Electron app. Replaces the default UI colors with the warm, soothing Catppuccin Mocha palette.

## Features

- Full Catppuccin Mocha palette applied across the entire UI
- Syntax highlighting with Catppuccin colors (via highlight.js overrides)
- Cross-platform support (Windows, macOS, Linux)
- Auto-installs `@electron/asar` dependency at runtime
- Backup and restore — cleanly revert to the original app at any time
- Installation state detection (`--status`)

## Requirements

- [Node.js](https://nodejs.org/) 18+
- [Claude Desktop](https://claude.ai/download) installed

## Installation

```bash
git clone https://github.com/maxthomas/catppuccin-claude-desktop.git
cd catppuccin-claude-desktop
node inject-theme.js
```

Restart Claude Desktop after running the installer.

## Uninstall

```bash
node inject-theme.js --restore
```

Restart Claude Desktop to return to the default theme.

## Status Check

```bash
node inject-theme.js --status
```

Reports the current installation state: `clean`, `patched`, `legacy-patched`, `needs-cleanup`, or `unknown`.

## How It Works

The installer extracts Claude Desktop's `app.asar` bundle, injects a loader script as the new entry point, and repacks the archive. The loader registers Electron `webContents` listeners that call `insertCSS()` to apply the theme on every page load. Electron fuses are patched to disable asar integrity validation, and the original binary and app bundle are backed up for clean restoration.

## License

[MIT](LICENSE)

---

<p align="center">
  <a href="https://github.com/catppuccin/catppuccin">
    <img src="https://raw.githubusercontent.com/catppuccin/catppuccin/main/assets/footers/gray0_ctp_on_line.svg?sanitize=true" alt="Catppuccin"/>
  </a>
</p>
