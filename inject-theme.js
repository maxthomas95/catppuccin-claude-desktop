#!/usr/bin/env node

/**
 * Catppuccin Mocha Theme Injector for Claude Desktop
 *
 * Uses a safe wrapper approach: creates a tiny loader script that injects
 * CSS into all windows, then loads the original app code unmodified.
 *
 * Strategy: extract app.asar, modify contents, repack back into app.asar.
 * This avoids needing to rename/delete the asar (which Windows file locks
 * from security software can prevent).
 *
 * Supports standard installs and Squirrel-based (enterprise/managed) installs.
 * Auto-detects the latest app version folder.
 *
 * Usage:
 *   node inject-theme.js              Install/update the theme
 *   node inject-theme.js --restore    Remove the theme and restore original
 *   node inject-theme.js --status     Check current state
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const RESTORE = process.argv.includes("--restore");
const STATUS = process.argv.includes("--status");

// ══════════════════════════════════════════════════════════
//  STEP 1: Find the resources directory
// ══════════════════════════════════════════════════════════

function findResourcesDir() {
  const platform = process.platform;
  let candidates = [];

  if (platform === "darwin") {
    candidates = ["/Applications/Claude.app/Contents/Resources"];
  } else if (platform === "win32") {
    const localAppData =
      process.env.LOCALAPPDATA ||
      path.join(process.env.USERPROFILE, "AppData", "Local");
    const programData = process.env.PROGRAMDATA || "C:\\ProgramData";

    // Squirrel-based installs: scan ProgramData for AnthropicClaude folders
    const squirrelRoots = [];
    try {
      const pdEntries = fs.readdirSync(programData, { withFileTypes: true });
      for (const entry of pdEntries) {
        if (entry.isDirectory()) {
          const claudeDir = path.join(programData, entry.name, "AnthropicClaude");
          if (fs.existsSync(claudeDir)) {
            squirrelRoots.push(claudeDir);
          }
        }
      }
    } catch (e) {
      /* permission denied on some folders is fine */
    }

    const localSquirrel = path.join(localAppData, "AnthropicClaude");
    if (fs.existsSync(localSquirrel)) {
      squirrelRoots.push(localSquirrel);
    }

    for (const root of squirrelRoots) {
      const latest = getLatestAppDir(root);
      if (latest) {
        candidates.push(path.join(latest, "resources"));
      }
    }

    // Standard install locations (lower priority)
    candidates.push(
      path.join(localAppData, "Programs", "claude-desktop", "resources"),
      path.join(localAppData, "Programs", "Claude", "resources"),
      path.join(localAppData, "AnthropicClaude", "resources")
    );
  } else {
    // Linux
    candidates = [
      "/usr/lib/claude-desktop/resources",
      "/usr/lib/claude-desktop-bin",
      "/opt/Claude/resources",
      path.join(process.env.HOME, ".local/share/claude-desktop/resources"),
    ];
  }

  for (const dir of candidates) {
    const hasAsar = fs.existsSync(path.join(dir, "app.asar"));
    const hasOriginal = fs.existsSync(path.join(dir, "app.asar.original"));
    const hasBackup = fs.existsSync(path.join(dir, "app.asar.backup"));
    const hasPatchedApp = fs.existsSync(path.join(dir, "app", "package.json"));

    if (hasAsar || hasOriginal || hasBackup || hasPatchedApp) {
      return { dir, candidates };
    }
  }

  return { dir: null, candidates };
}

function getLatestAppDir(squirrelRoot) {
  try {
    const entries = fs.readdirSync(squirrelRoot, { withFileTypes: true });
    const appDirs = entries
      .filter((e) => e.isDirectory() && /^app-\d+/.test(e.name))
      .map((e) => ({
        name: e.name,
        fullPath: path.join(squirrelRoot, e.name),
        version: e.name
          .replace("app-", "")
          .split(".")
          .map(Number),
      }))
      .sort((a, b) => {
        for (let i = 0; i < Math.max(a.version.length, b.version.length); i++) {
          const av = a.version[i] || 0;
          const bv = b.version[i] || 0;
          if (av !== bv) return bv - av;
        }
        return 0;
      });

    return appDirs.length > 0 ? appDirs[0].fullPath : null;
  } catch {
    return null;
  }
}

// ══════════════════════════════════════════════════════════
//  STEP 2: Determine current state
// ══════════════════════════════════════════════════════════

function getState(resourcesDir) {
  const asarPath = path.join(resourcesDir, "app.asar");
  const originalPath = path.join(resourcesDir, "app.asar.original");
  const backupPath = path.join(resourcesDir, "app.asar.backup");
  const patchedAppDir = path.join(resourcesDir, "app");

  const hasAsar = fs.existsSync(asarPath);
  const hasOriginal = fs.existsSync(originalPath);
  const hasBackup = fs.existsSync(backupPath);
  const hasPatchedApp = fs.existsSync(path.join(patchedAppDir, "package.json"));

  let state = "unknown";
  if (hasAsar && hasBackup && !hasOriginal) {
    // Repack approach: asar is modified, backup holds the original
    state = "patched";
  } else if (hasAsar && !hasBackup && !hasOriginal && !hasPatchedApp) {
    state = "clean";
  } else if (!hasAsar && hasOriginal) {
    // Legacy rename approach: asar was renamed to .original
    state = "legacy-patched";
  } else if (hasAsar && hasOriginal) {
    state = "needs-cleanup";
  } else if (hasAsar && !hasBackup && hasPatchedApp) {
    state = "needs-cleanup";
  }

  return {
    state,
    asarPath,
    originalPath,
    backupPath,
    patchedAppDir,
    hasAsar,
    hasOriginal,
    hasBackup,
    hasPatchedApp,
  };
}

// ══════════════════════════════════════════════════════════
//  STEP 3: Actions
// ══════════════════════════════════════════════════════════

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function killClaudeDesktop() {
  console.log("🔪 Closing Claude Desktop...");
  try {
    if (process.platform === "win32") {
      try { execSync('taskkill /F /IM "Claude.exe" 2>nul', { stdio: "ignore" }); } catch {}
      try { execSync('taskkill /F /IM "claude.exe" 2>nul', { stdio: "ignore" }); } catch {}
    } else if (process.platform === "darwin") {
      try { execSync('osascript -e \'quit app "Claude"\'', { stdio: "ignore" }); } catch {}
      try { execSync('pkill -x "Claude" 2>/dev/null', { stdio: "ignore" }); } catch {}
    } else {
      try { execSync('pkill -f "claude-desktop" 2>/dev/null', { stdio: "ignore" }); } catch {}
    }
  } catch {
    // Process might not be running
  }
  console.log("   Waiting for file handles to release...");
  sleepSync(2000);
}

function ensureAsar() {
  try {
    execSync("npx asar --version", { stdio: "ignore" });
  } catch {
    console.log("📦 Installing @electron/asar...");
    execSync("npm install -g @electron/asar", { stdio: "inherit" });
  }
}

// ── Electron Fuse Patching ──
// Claude Desktop enables EnableEmbeddedAsarIntegrityValidation and
// OnlyLoadAppFromAsar fuses, which prevent loading a modified asar.
// We flip these to DISABLED ('0') in the binary to allow theming.

const FUSE_SENTINEL = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
const FUSE_ASAR_INTEGRITY = 4; // EnableEmbeddedAsarIntegrityValidation
const FUSE_ONLY_ASAR = 5;      // OnlyLoadAppFromAsar
const FUSE_ENABLED = 0x31;     // ASCII '1'
const FUSE_DISABLED = 0x30;    // ASCII '0'

function findElectronBinary(resourcesDir) {
  // resources is at <appdir>/resources, binary is at <appdir>/claude.exe (or Claude)
  const appDir = path.dirname(resourcesDir);
  if (process.platform === "win32") {
    // Look for claude.exe or Claude.exe
    for (const name of ["claude.exe", "Claude.exe"]) {
      const p = path.join(appDir, name);
      if (fs.existsSync(p)) return p;
    }
  } else if (process.platform === "darwin") {
    // macOS: the binary is at Claude.app/Contents/MacOS/Claude
    const macosDir = path.join(path.dirname(resourcesDir), "MacOS");
    for (const name of ["Claude", "claude"]) {
      const p = path.join(macosDir, name);
      if (fs.existsSync(p)) return p;
    }
  } else {
    for (const name of ["claude-desktop", "claude"]) {
      const p = path.join(appDir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

function readFuses(binaryPath) {
  const buf = fs.readFileSync(binaryPath);
  const idx = buf.indexOf(FUSE_SENTINEL);
  if (idx === -1) return null;

  const fuseStart = idx + FUSE_SENTINEL.length;
  const version = buf[fuseStart];
  const count = buf[fuseStart + 1];

  return { buf, fuseStart, version, count };
}

function patchFuses(resourcesDir) {
  const binaryPath = findElectronBinary(resourcesDir);
  if (!binaryPath) {
    console.log("   ⚠️  Could not find Electron binary to patch fuses.");
    return false;
  }

  const backupPath = binaryPath + ".backup";
  const fuses = readFuses(binaryPath);
  if (!fuses) {
    console.log("   ⚠️  No fuse sentinel found in binary.");
    return false;
  }

  const { buf, fuseStart, count } = fuses;
  const integrityIdx = fuseStart + 2 + FUSE_ASAR_INTEGRITY;
  const onlyAsarIdx = fuseStart + 2 + FUSE_ONLY_ASAR;

  if (FUSE_ASAR_INTEGRITY >= count || FUSE_ONLY_ASAR >= count) {
    console.log("   ⚠️  Fuse layout unexpected (count=" + count + ").");
    return false;
  }

  const integrityVal = buf[integrityIdx];
  const onlyAsarVal = buf[onlyAsarIdx];

  if (integrityVal === FUSE_DISABLED && onlyAsarVal === FUSE_DISABLED) {
    console.log("   ✓ Fuses already patched.");
    return true;
  }

  // Backup the binary first
  if (!fs.existsSync(backupPath)) {
    console.log("💾 Backing up Electron binary...");
    fs.copyFileSync(binaryPath, backupPath);
    console.log(`   → ${backupPath}`);
  }

  console.log("🔧 Patching Electron fuses...");
  if (integrityVal === FUSE_ENABLED) {
    buf[integrityIdx] = FUSE_DISABLED;
    console.log("   ✓ Disabled EnableEmbeddedAsarIntegrityValidation");
  }
  if (onlyAsarVal === FUSE_ENABLED) {
    buf[onlyAsarIdx] = FUSE_DISABLED;
    console.log("   ✓ Disabled OnlyLoadAppFromAsar");
  }

  fs.writeFileSync(binaryPath, buf);
  return true;
}

function restoreFuses(resourcesDir) {
  const binaryPath = findElectronBinary(resourcesDir);
  if (!binaryPath) return;

  const backupPath = binaryPath + ".backup";
  if (fs.existsSync(backupPath)) {
    fs.copyFileSync(backupPath, binaryPath);
    fs.unlinkSync(backupPath);
    console.log("   ✓ Restored original Electron binary.");
  }
}

/**
 * Generate the catppuccin-loader.js content.
 * This tiny wrapper becomes the new main entry point.
 * It registers CSS injection on all windows, then loads the original entry.
 */
function generateLoaderScript(originalBasename, cssFilename) {
  return `// ── Catppuccin Mocha Theme Loader ──
// Wraps the original entry point to inject theme CSS into all windows.
// Original entry: ${originalBasename}
//
// Claude Desktop architecture:
//   BrowserWindow  → title bar + shell (MAIN_WINDOW)
//   WebContentsView → chat from claude.ai (CLAUDE_AI_WEB)
// We use web-contents-created to inject into ALL webContents.

(function() {
  var _electron = require('electron');
  var _fs = require('fs');
  var _path = require('path');

  // Try multiple paths to find the CSS
  var css = '';
  var searchPaths = [
    _path.join(__dirname, '..', '..', '${cssFilename}'),
    _path.join(_electron.app.getAppPath(), '${cssFilename}'),
    _path.resolve(__dirname, '..', '..', '${cssFilename}')
  ];

  for (var i = 0; i < searchPaths.length; i++) {
    try {
      css = _fs.readFileSync(searchPaths[i], 'utf-8');
      break;
    } catch(e) { /* try next */ }
  }

  if (!css) return;

  // Inject into EVERY webContents (BrowserWindow, WebContentsView, webview, etc.)
  _electron.app.on('web-contents-created', function(_, wc) {
    function doInject() {
      wc.insertCSS(css).catch(function() {});
    }

    // Inject on initial load and every subsequent navigation
    wc.on('dom-ready', doInject);
    wc.on('did-navigate', function() { doInject(); });
    wc.on('did-navigate-in-page', function() { doInject(); });
  });
})();

// Load the original app entry point (unmodified)
require('./${originalBasename}');
`;
}

function installTheme(resourcesDir, st) {
  const cssSourcePath = path.join(__dirname, "catppuccin-mocha-claude.css");
  const cssDestFilename = "catppuccin-mocha-claude.css";

  killClaudeDesktop();

  if (!fs.existsSync(cssSourcePath)) {
    console.error(`❌ Theme CSS not found at: ${cssSourcePath}`);
    console.error("   Make sure catppuccin-mocha-claude.css is in the same directory as this script.");
    process.exit(1);
  }

  // ── Clean up stale state from previous runs ──
  if (st.state === "legacy-patched") {
    console.log("🔄 Cleaning up legacy install (rename-based approach)...");
    if (st.hasPatchedApp) fs.rmSync(st.patchedAppDir, { recursive: true });
    // Restore original asar from the .original file
    if (st.hasOriginal && !st.hasAsar) {
      fs.copyFileSync(st.originalPath, st.asarPath);
    }
    try { if (st.hasOriginal) fs.unlinkSync(st.originalPath); } catch {}
  }

  if (st.state === "needs-cleanup") {
    console.log("⚠️  Detected stale state. Cleaning up...");
    if (st.hasPatchedApp) fs.rmSync(st.patchedAppDir, { recursive: true });
    try { if (st.hasOriginal) fs.unlinkSync(st.originalPath); } catch {}
  }

  if (st.state === "patched") {
    console.log("🔄 Existing theme found. Re-installing from backup...");
    // Restore original asar from backup before re-patching
    fs.copyFileSync(st.backupPath, st.asarPath);
    if (st.hasPatchedApp) fs.rmSync(st.patchedAppDir, { recursive: true });
  }

  // At this point we need app.asar to exist
  if (!fs.existsSync(st.asarPath)) {
    if (st.hasBackup) {
      console.log("   Restoring app.asar from backup...");
      fs.copyFileSync(st.backupPath, st.asarPath);
    } else {
      console.error("❌ No app.asar found. Cannot install theme.");
      process.exit(1);
    }
  }

  ensureAsar();

  // ── Backup original asar ──
  if (!fs.existsSync(st.backupPath)) {
    console.log("💾 Backing up app.asar...");
    fs.copyFileSync(st.asarPath, st.backupPath);
    console.log(`   → ${st.backupPath}`);
  } else {
    console.log("💾 Backup exists, keeping it.");
  }

  // ── Extract to temp directory ──
  const tempDir = path.join(resourcesDir, "_catppuccin_temp");
  if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true });

  console.log("📂 Extracting app.asar...");
  try {
    execSync(`npx asar extract "${st.asarPath}" "${tempDir}"`, {
      stdio: "inherit",
    });
  } catch (err) {
    console.error("❌ Failed to extract app.asar:", err.message);
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true });
    process.exit(1);
  }

  // ── Copy CSS into app root ──
  console.log("🎨 Copying Catppuccin Mocha CSS...");
  fs.copyFileSync(cssSourcePath, path.join(tempDir, cssDestFilename));

  // ── Read package.json to find the original main entry ──
  const packageJsonPath = path.join(tempDir, "package.json");
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));
  const originalMain = packageJson.main || ".vite/build/index.pre.js";

  // Confirm the original entry exists
  const originalMainFullPath = path.join(tempDir, originalMain);
  if (!fs.existsSync(originalMainFullPath)) {
    console.error(`❌ Original main entry not found: ${originalMain}`);
    fs.rmSync(tempDir, { recursive: true });
    process.exit(1);
  }

  // ── Create the loader in the same directory as the original entry ──
  const originalDir = path.dirname(originalMain);
  const originalBasename = path.basename(originalMain);
  const loaderRelPath = path.posix.join(
    originalDir.replace(/\\/g, "/"),
    "catppuccin-loader.js"
  );
  const loaderFullPath = path.join(tempDir, loaderRelPath);

  console.log(`   Original entry: ${originalMain}`);
  console.log(`   Creating loader: ${loaderRelPath}`);

  const loaderContent = generateLoaderScript(originalBasename, cssDestFilename);
  fs.writeFileSync(loaderFullPath, loaderContent);

  // ── Update package.json main to point at the loader ──
  packageJson.main = loaderRelPath;
  fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
  console.log("   Updated package.json main → " + loaderRelPath);

  // ── Repack into a temp asar, then overwrite the original ──
  console.log("📦 Repacking modified app...");
  const tempAsarPath = path.join(resourcesDir, "app.asar.tmp");
  try {
    execSync(`npx asar pack "${tempDir}" "${tempAsarPath}"`, {
      stdio: "inherit",
    });
  } catch (err) {
    console.error("❌ Failed to repack app.asar:", err.message);
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true });
    if (fs.existsSync(tempAsarPath)) fs.unlinkSync(tempAsarPath);
    process.exit(1);
  }

  // ── Patch Electron fuses to allow modified asar ──
  if (!patchFuses(resourcesDir)) {
    console.error("❌ Failed to patch Electron fuses. Theme may not work.");
    console.error("   Try running as Administrator.");
  }

  // Sanity check: temp asar should be at least 50% the size of the backup
  const backupSize = fs.statSync(st.backupPath).size;
  const tempSize = fs.statSync(tempAsarPath).size;
  if (tempSize < backupSize * 0.5) {
    console.error(`❌ Repacked asar is suspiciously small (${tempSize} bytes vs ${backupSize} bytes backup). Aborting.`);
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true });
    fs.unlinkSync(tempAsarPath);
    process.exit(1);
  }

  console.log("🔧 Activating patched asar...");
  fs.copyFileSync(tempAsarPath, st.asarPath);

  // ── Clean up temp files ──
  fs.unlinkSync(tempAsarPath);
  fs.rmSync(tempDir, { recursive: true });
  // Also clean up any leftover app/ directory from previous approaches
  if (fs.existsSync(st.patchedAppDir)) {
    fs.rmSync(st.patchedAppDir, { recursive: true });
  }

  console.log("");
  console.log("━".repeat(52));
  console.log("✅ Catppuccin Mocha theme installed!");
  console.log("");
  console.log("   Restart Claude Desktop to see the new theme.");
  console.log("");
  console.log("   Commands:");
  console.log("     node inject-theme.js --status   Check state");
  console.log("     node inject-theme.js --restore  Undo theme");
  console.log("     node inject-theme.js            Re-install after update");
  console.log("━".repeat(52));
}

function restoreTheme(resourcesDir, st) {
  console.log("🔄 Restoring original Claude Desktop...");

  killClaudeDesktop();

  // Clean up any temp/app directories
  if (st.hasPatchedApp) {
    fs.rmSync(st.patchedAppDir, { recursive: true });
    console.log("   ✓ Removed app/ directory.");
  }
  const tempDir = path.join(resourcesDir, "_catppuccin_temp");
  if (fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true });
    console.log("   ✓ Removed temp directory.");
  }

  // Restore Electron binary (fuses)
  restoreFuses(resourcesDir);

  // Restore original asar from backup (overwrite in place)
  if (st.hasBackup) {
    fs.copyFileSync(st.backupPath, st.asarPath);
    console.log("   ✓ Restored app.asar from backup.");
    fs.unlinkSync(st.backupPath);
    console.log("   ✓ Removed backup file.");
  } else if (st.hasOriginal) {
    // Legacy: had .original from rename-based approach
    if (st.hasAsar) {
      fs.copyFileSync(st.originalPath, st.asarPath);
    } else {
      // Can't rename due to locks, copy instead
      fs.copyFileSync(st.originalPath, st.asarPath);
    }
    try { fs.unlinkSync(st.originalPath); } catch {}
    console.log("   ✓ Restored app.asar from .original (legacy).");
  } else if (st.state === "clean") {
    console.log("   ✓ Already clean, nothing to restore.");
  } else {
    console.error("❌ No backup found! You may need to reinstall Claude Desktop.");
    process.exit(1);
  }

  console.log("");
  console.log("✅ Original theme restored. Restart Claude Desktop.");
}

function showStatus(resourcesDir, st) {
  const binaryPath = findElectronBinary(resourcesDir);
  const binaryBackup = binaryPath ? binaryPath + ".backup" : null;
  const hasBinaryBackup = binaryBackup && fs.existsSync(binaryBackup);

  let fusesPatched = false;
  if (binaryPath) {
    const fuses = readFuses(binaryPath);
    if (fuses) {
      const intVal = fuses.buf[fuses.fuseStart + 2 + FUSE_ASAR_INTEGRITY];
      const onlyVal = fuses.buf[fuses.fuseStart + 2 + FUSE_ONLY_ASAR];
      fusesPatched = (intVal === FUSE_DISABLED && onlyVal === FUSE_DISABLED);
    }
  }

  console.log("");
  console.log(`   State:          ${st.state}`);
  console.log(`   app.asar:       ${st.hasAsar ? "✅ present" : "❌ missing"}`);
  console.log(`   app.asar.bak:   ${st.hasBackup ? "✅ present" : "—"}`);
  console.log(`   app.asar.orig:  ${st.hasOriginal ? "✅ present (legacy)" : "—"}`);
  console.log(`   app/ dir:       ${st.hasPatchedApp ? "✅ present" : "—"}`);
  console.log(`   binary backup:  ${hasBinaryBackup ? "✅ present" : "—"}`);
  console.log(`   fuses patched:  ${fusesPatched ? "✅ yes" : "❌ no"}`);
  console.log("");

  if (st.state === "patched") {
    console.log("   🎨 Theme is currently ACTIVE (repacked into app.asar).");
  } else if (st.state === "legacy-patched") {
    console.log("   🎨 Theme is ACTIVE (legacy rename approach).");
    console.log("   Run install again to upgrade to the repack approach.");
  } else if (st.state === "clean") {
    console.log("   📦 No theme installed. Run without flags to install.");
  } else if (st.state === "needs-cleanup") {
    console.log("   ⚠️  Mixed state — run install or --restore to fix.");
  } else {
    console.log(`   ❓ Unknown state. Run install or --restore to fix.`);
  }
}

// ══════════════════════════════════════════════════════════
//  MAIN
// ══════════════════════════════════════════════════════════

console.log("🐱 Catppuccin Mocha Theme — Claude Desktop");
console.log("━".repeat(52));

const { dir: resourcesDir, candidates } = findResourcesDir();

if (!resourcesDir) {
  console.error("❌ Could not find Claude Desktop installation.");
  console.error("   Searched:");
  candidates.forEach((c) => console.error(`     ${c}`));
  console.error("");
  console.error("   If installed elsewhere, set the path in this script.");
  process.exit(1);
}

console.log(`   Platform:   ${process.platform}`);
console.log(`   Resources:  ${resourcesDir}`);

const st = getState(resourcesDir);

if (STATUS) {
  showStatus(resourcesDir, st);
} else if (RESTORE) {
  restoreTheme(resourcesDir, st);
} else {
  installTheme(resourcesDir, st);
}