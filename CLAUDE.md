# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Catppuccin Mocha theme installer for the Claude Desktop Electron app. The project consists of two main files: a CSS theme and a Node.js installer script. No build system, package manager, or test framework is used.

## Commands

```bash
# Install/update theme into Claude Desktop
node inject-theme.js

# Remove theme and restore original Claude Desktop
node inject-theme.js --restore

# Check current installation state
node inject-theme.js --status
```

## Architecture

### CSS Theme (`catppuccin-mocha-claude.css`)
Overrides Claude Desktop's HSL-based CSS variable system (`--bg-*`, `--text-*`, `--accent-*`, etc.) with Catppuccin Mocha palette colors. Uses `!important` on `:root`, `.darkTheme`, `.lightTheme`, and `[data-theme]` selectors. Also includes hljs syntax highlighting overrides and targeted styles for scrollbars, code blocks, tables, and links.

### Installer (`inject-theme.js`)
Node.js script that patches the Claude Desktop Electron app to inject the CSS theme. The installation pipeline:

1. **Locates Claude Desktop** — auto-detects installation path across Windows, macOS, Linux (including Squirrel-based enterprise installs)
2. **Backs up `app.asar`** — preserves the original app bundle for restoration
3. **Extracts, patches, repacks** — uses `@electron/asar` (auto-installed if missing) to unpack the app, inject a loader script as the new entry point, and repack
4. **Patches Electron fuses** — disables `EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar` fuses in the Electron binary using the sentinel `dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX`
5. **CSS injection mechanism** — the generated loader (`catppuccin-loader.js`) wraps the original entry point, registers a `web-contents-created` listener, and calls `insertCSS()` on all webContents via `dom-ready`, `did-finish-load`, `did-navigate`, and `did-navigate-in-page` events

### State Detection
The script tracks installation state (`clean`, `patched`, `legacy-patched`, `needs-cleanup`, `unknown`) by checking for the presence of `app.asar`, `app.asar.backup`, `app.asar.original`, and a patched `app/` directory.

## Key Technical Details

- No external dependencies beyond Node.js and `@electron/asar` (auto-installed at runtime)
- Windows file-locking is handled by copying files instead of renaming
- The Electron binary is backed up before fuse patching and restored on `--restore`

## Git Workflow

Two remotes are configured:

- **`gitea`** — internal Gitea server (default push target)
- **`github`** — public GitHub repository

All commits push to Gitea by default (`git push`). Push to GitHub only when explicitly requested by the user. GitHub pushes use squash: all new commits since the last GitHub push are squashed into one clean commit. The squash commit message should summarize all changes and reference the changelog.

## Changelog Maintenance

Update `CHANGELOG.md` with every meaningful change. Group changes under version headings. When squash-pushing to GitHub, the changelog serves as the detailed record of what changed.
