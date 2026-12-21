#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
const sourceMod = join(packageRoot, "mods", "files-toolkit");

function fail(message) {
  console.error(`herdr-files-toolkit: ${message}`);
  process.exit(1);
}

function usage() {
  console.log(`herdr-files-toolkit ${packageJson.version}

Install the Files Toolkit mod for Herdr on macOS, Windows and Linux.

Usage:
  npx herdr-files-toolkit [options]

Options:
  --layout <name>   Point an existing personal layout's Files panel at files-toolkit
  --no-layout       Only install the mod folder; do not create or edit a layout
  --uninstall       Remove the installed mod folder (layouts are left untouched)
  --dry-run         Print what would change without writing anything
  --version         Print the version
  --help            Show this help

App home: $HERDR_APP_HOME, else $XDG_CONFIG_HOME/herdr-app, else ~/.config/herdr-app
(Windows: %USERPROFILE%\\.config\\herdr-app).
`);
}

function appHome() {
  if (process.env.HERDR_APP_HOME) return resolve(process.env.HERDR_APP_HOME);
  const base = process.env.XDG_CONFIG_HOME ? resolve(process.env.XDG_CONFIG_HOME) : join(homedir(), ".config");
  return join(base, "herdr-app");
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}

function writeJson(file, data) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function patchFilesPanel(node) {
  let count = 0;
  const walk = value => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    if (value.content && typeof value.content === "object" && value.content.mod === "files") {
      value.content.mod = "files-toolkit";
      count++;
    }
    for (const child of Object.values(value)) walk(child);
  };
  walk(node);
  return count;
}

const args = process.argv.slice(2);
let layoutName = null;
let noLayout = false;
let uninstall = false;
let dryRun = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--help" || arg === "-h") {
    usage();
    process.exit(0);
  } else if (arg === "--version" || arg === "-v") {
    console.log(packageJson.version);
    process.exit(0);
  } else if (arg === "--no-layout") {
    noLayout = true;
  } else if (arg === "--uninstall") {
    uninstall = true;
  } else if (arg === "--dry-run") {
    dryRun = true;
  } else if (arg === "--layout") {
    const value = args[++i];
    if (!value || !/^[A-Za-z0-9._-]+$/.test(value) || value === "." || value === "..") {
      fail("give a layout name with letters, digits, dots, dashes or underscores: --layout <name>");
    }
    if (value === "main") fail("main is a shipped layout and is reset by Herdr; use a personal layout");
    layoutName = value;
  } else {
    fail(`unknown option: ${arg} (try --help)`);
  }
}

if (noLayout && layoutName) fail("--no-layout cannot be combined with --layout");
if (uninstall && (noLayout || layoutName)) fail("--uninstall cannot be combined with --no-layout or --layout");
if (!existsSync(sourceMod)) fail(`packaged mod folder is missing: ${sourceMod}`);

const home = appHome();
const modTarget = join(home, "mods", "files-toolkit");

if (uninstall) {
  if (existsSync(modTarget)) {
    if (dryRun) console.log(`Would remove ${modTarget}`);
    else rmSync(modTarget, { recursive: true, force: true });
    if (!dryRun) console.log(`Removed ${modTarget}`);
  } else {
    console.log(`Not installed: ${modTarget}`);
  }
  console.log("Layouts were left unchanged. Switch back to another layout in Herdr if needed.");
  process.exit(0);
}

if (dryRun) {
  console.log(`Would install the mod to ${modTarget}`);
} else {
  mkdirSync(join(home, "mods"), { recursive: true });
  rmSync(modTarget, { recursive: true, force: true });
  cpSync(sourceMod, modTarget, { recursive: true });
  console.log(`Installed Files Toolkit to ${modTarget}`);
}

let layoutToSwitch = null;

if (layoutName) {
  const layoutFile = join(home, "layouts", `${layoutName}.json`);
  if (!existsSync(layoutFile)) fail(`layout not found: ${layoutFile}`);
  let data;
  try {
    data = readJson(layoutFile);
  } catch (error) {
    fail(`cannot parse ${layoutFile}: ${error.message}`);
  }
  const changed = patchFilesPanel(data);
  if (!changed) fail(`no Files panel ("mod": "files") found in ${layoutFile}`);
  if (dryRun) {
    console.log(`Would point ${changed} Files panel(s) in ${layoutFile} at files-toolkit`);
  } else {
    writeJson(layoutFile, data);
    console.log(`Updated ${changed} Files panel(s) in ${layoutFile}`);
  }
  layoutToSwitch = layoutName;
} else if (!noLayout) {
  const mainFile = join(home, "layouts", "main.json");
  const toolkitFile = join(home, "layouts", "files-toolkit.json");
  if (existsSync(toolkitFile)) {
    console.log(`Keeping existing layout: ${toolkitFile}`);
    layoutToSwitch = "files-toolkit";
  } else if (!existsSync(mainFile)) {
    console.log("Herdr has not created layouts/main.json yet.");
    console.log("Open Herdr once, then run this command again to create the files-toolkit layout,");
    console.log("or run with --layout <name> to point one of your personal layouts at the mod.");
  } else {
    let data;
    try {
      data = readJson(mainFile);
    } catch (error) {
      fail(`cannot parse ${mainFile}: ${error.message}`);
    }
    const changed = patchFilesPanel(data);
    if (!changed) {
      console.log(`No Files panel found in ${mainFile}; no layout was created.`);
      console.log("Use --layout <name> to point an existing personal layout at files-toolkit.");
    } else if (dryRun) {
      console.log(`Would create ${toolkitFile} with ${changed} Files panel(s) switched to files-toolkit`);
      layoutToSwitch = "files-toolkit";
    } else {
      mkdirSync(join(home, "layouts"), { recursive: true });
      writeJson(toolkitFile, data);
      console.log(`Created layout: ${toolkitFile}`);
      layoutToSwitch = "files-toolkit";
    }
  }
}

if (layoutToSwitch) {
  console.log("");
  console.log("Switch to it in Herdr (or pick it with Ctrl+Shift+L):");
  console.log("");
  console.log(`  herdr-app do layout.switch '{"name":"${layoutToSwitch}"}'`);
}
