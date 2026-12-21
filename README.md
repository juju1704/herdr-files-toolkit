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

### GitHub Releases — macOS / Windows / Linux (recommended)

One universal ZIP, no account or login needed to download, and no native binary inside.

1. Download `herdr-files-toolkit-v0.1.0.zip` and `SHA256SUMS` from [Releases](https://github.com/juju1704/herdr-files-toolkit/releases/latest).
2. Verify the checksum — macOS:

```sh
shasum -a 256 -c SHA256SUMS
```

Windows PowerShell:

```powershell
$zip = Get-ChildItem .\herdr-files-toolkit-*.zip | Select-Object -First 1
$expected = (Select-String -Path .\SHA256SUMS -SimpleMatch $zip.Name).Line.Split()[0]
(Get-FileHash $zip.FullName -Algorithm SHA256).Hash.ToLower() -eq $expected
```

Optional stronger check with GitHub CLI (verifies the Sigstore build attestation from GitHub Actions):

```sh
gh attestation verify herdr-files-toolkit-v0.1.0.zip --repo juju1704/herdr-files-toolkit
```

3. Extract the ZIP and install from the extracted folder. Requires Node.js 18+ (the installer is offline and uses only Node built-ins):

```sh
node bin/herdr-files-toolkit.mjs
herdr-app do layout.switch '{"name":"files-toolkit"}'
```

This copies `mods/files-toolkit/` into the Herdr app home and creates a personal `files-toolkit` layout from `layouts/main.json` with the Files panel switched to this mod. The same commands work on Windows PowerShell (or run with forward slashes). Options: `--layout <name>` points an existing personal layout at `files-toolkit` instead of creating one, `--no-layout` only copies the mod, `--dry-run` prints changes, `--uninstall` removes the mod folder.

Without Node, extract the ZIP and copy `mods/files-toolkit/` manually using the platform steps below.

### Security

- **No npm account, token or registry needed.** Everything comes from this public GitHub repository's Releases, built by `.github/workflows/release.yml` from the pushed tag commit.
- **Integrity you can verify:** every release ships `SHA256SUMS` and a GitHub artifact attestation signed with a short-lived Sigstore certificate (`actions/attest`), verifiable with `gh attestation verify <zip> --repo juju1704/herdr-files-toolkit`.
- **Text-only archive:** the ZIP contains only `mods/files-toolkit/` (JS and SVG), `bin/herdr-files-toolkit.mjs` (plain Node.js), `README.md`, `RECIPE.md`, `preview.png`, `LICENSE` and `package.json` — no executables, DLLs, native modules, dependencies or lifecycle scripts. Extracting it runs nothing.
- **Offline installer, narrow writes:** the optional installer uses only Node built-ins, makes no network requests and starts no child processes. It only writes `mods/files-toolkit` and, unless `--no-layout` is given, `layouts/files-toolkit.json` (or the layout explicitly named with `--layout`). It never edits Herdr's shipped `main` layout or other personal layouts.
- **Hardened workflow:** actions are pinned to commit SHAs, checkout does not persist credentials, the release job has only `contents: write`, `id-token: write`, `attestations: write` and `artifact-metadata: write`. No repository secrets are used.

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
