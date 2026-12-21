# Herdr Files Toolkit

A full-featured alternative to Herdr's built-in **Files** panel. It keeps the lazy folder browser and read-only previews, and adds multi-selection, Shift-click ranges, keyboard shortcuts and a copy menu for absolute paths, relative paths and file names.

![Files Toolkit](preview.png)

This repository is a standalone Herdr mod (`files-toolkit`). It runs on Linux, macOS and Windows because it uses only Herdr's mod API and `exec`.

## Features

- **Multi-select:** Ctrl-click (Cmd-click on macOS) toggles rows; Shift-click selects a visible range from the last anchor; Ctrl/Cmd+A selects all known rows; Esc clears the selection; clicking outside the tree clears it.
- **Copy paths:** header **Copy path(s)** button, **Copy relative path(s)**, **Copy name(s)** via the dropdown or right-click menu. Multiple rows copy one value per line and show a `N selected` chip in the header.
- **Selection-aware context menu:** right-click inside a multi-selection copies all selected rows; right-click another row selects that row first. The menu previews `N paths` rather than dumping every path.
- **Keyboard copy:** Ctrl/Cmd+C copies the current selection as absolute paths.
- **Browsing:** lazy folder expansion, hidden-file filtering, Git status marks, bounded file previews, directory links followed one level at a time, remote/WSL folders, and literal file-name handling (spaces, quotes, Unicode, Windows paths).
- **Read-only previews:** syntax-highlighted files and image/text previews supported by the shipped Files mod.

Planned additions toward a full file-manager panel: new file/folder, rename, duplicate, delete, reveal in file manager, open in default app/browser, and download.

## Install

### npm — macOS / Windows / Linux (recommended)

One command, no admin rights and no build step. Requires Node.js 18+:

```sh
npx herdr-files-toolkit
```

Pin the version if you want to review it first or keep an existing install unchanged:

```sh
npx herdr-files-toolkit@0.1.0
```

It copies `mods/files-toolkit/` into the Herdr app home and creates a personal `files-toolkit` layout from `layouts/main.json` with the Files panel switched to this mod. Then switch to it with:

```sh
herdr-app do layout.switch '{"name":"files-toolkit"}'
```

Options: `--layout <name>` points an existing personal layout at `files-toolkit` instead of creating one, `--no-layout` only copies the mod, `--dry-run` prints changes, `--uninstall` removes the mod folder.

### Security

- **Zero dependencies and no lifecycle scripts:** running `npx herdr-files-toolkit` executes only `bin/herdr-files-toolkit.mjs`, which uses Node built-ins to copy bundled text files. It makes no network requests and starts no child processes.
- **Small reviewed package:** the npm tarball contains only `bin/` (installer JS), `mods/files-toolkit/` (JS and SVG), `README.md`, `RECIPE.md`, `preview.png` and `LICENSE`.
- **Published from GitHub Actions with provenance:** releases are built and published by `.github/workflows/publish.yml` with npm provenance attestations tied to this repository and commit. Check `npm view herdr-files-toolkit dist.attestations`.
- **No writes outside Herdr's app home:** the installer only touches `mods/files-toolkit` and, unless `--no-layout` is given, `layouts/files-toolkit.json` (or the layout explicitly named with `--layout`). It never edits Herdr's shipped `main` layout or other personal layouts.
- **Account hardening:** the package is published using npm Two-Factor Authentication and, after the first publish, npm Trusted Publishing (short-lived OIDC tokens) with token-based publishing disabled.

### Install through Herdr's agent (alternative)

On any OS (Linux, macOS, Windows), ask an agent running Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: herdr.dev/mods/juju1704/herdr-files-toolkit
```

Before the gallery lists it, use the GitHub URL instead:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/juju1704/herdr-files-toolkit
```

The agent copies the mod into the app home and points your personal layout's Files block at `files-toolkit`; no rebuild or restart is needed.

### Manual install — macOS / Linux

1. Copy the mod into the app home:

```sh
mkdir -p ~/.config/herdr-app/mods
rm -rf ~/.config/herdr-app/mods/files-toolkit
cp -R mods/files-toolkit ~/.config/herdr-app/mods/
```

2. Create a personal layout if you use the read-only main layout:

```sh
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
```

3. In `~/.config/herdr-app/layouts/my-layout.json`, find the Files pane block whose `"mod"` is `"files"` and change it to `"files-toolkit"`.
4. Check the mod and switch layout:

```sh
herdr-app check ~/.config/herdr-app/mods/files-toolkit
herdr-app do layout.switch '{"name":"my-layout"}'
```

### Manual install — Windows (PowerShell)

1. Copy the mod into the app home:

```powershell
$dest = "$env:USERPROFILE\.config\herdr-app\mods\files-toolkit"
New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
Copy-Item -Recurse -Force ".\mods\files-toolkit" $dest
```

2. Create a personal layout if you use the read-only main layout:

```powershell
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
```

3. In `%USERPROFILE%\.config\herdr-app\layouts\my-layout.json`, find the Files pane block whose `"mod"` is `"files"` and change it to `"files-toolkit"`.
4. Check the mod and switch layout:

```powershell
herdr-app check "$env:USERPROFILE\.config\herdr-app\mods\files-toolkit"
herdr-app do layout.switch '{"name":"my-layout"}'
```

The app home is `~/.config/herdr-app` on every OS (on Windows: `%USERPROFILE%\.config\herdr-app`). `HERDR_APP_HOME` or `XDG_CONFIG_HOME` changes it. The mod uses only Herdr's mod API and `sh`/PowerShell/git, so the same folder runs on macOS, Windows and Linux; on macOS use Cmd-click/Cmd+A/Cmd+C, on Windows/Linux Ctrl-click/Ctrl+A/Ctrl+C.

## Shortcuts

| Action | Shortcut |
| --- | --- |
| Toggle row in selection | Ctrl-click (Cmd-click on macOS) |
| Select visible range | Shift-click |
| Select all known rows | Ctrl/Cmd+A |
| Clear selection | Esc |
| Copy selected absolute paths | Ctrl/Cmd+C |
| Copy absolute/relative/name | Right-click menu or header dropdown |

## Development

```sh
bun test
```

The test suite covers path formatting, Windows/remote directory listing, selection, ranges, shortcuts and click-outside handling.

## License

Apache-2.0. Derived from Herdr's shipped `files` mod.
