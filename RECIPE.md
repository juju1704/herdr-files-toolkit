# Files Toolkit

A Herdr Files panel replacement for people who copy paths and work with several files at once. It keeps the lazy file tree and previews, adds multi-select (Ctrl/Cmd-click, Shift-click ranges, Ctrl/Cmd+A), header copy buttons and a right-click menu that copies absolute paths, relative paths or names for every selected row, one per line.

![Files Toolkit](preview.png)

## What you see

- A rounded panel with a 42px header (32px when the layout passes `bare: true`): `Files` on the left, then on the right a copy button (`Copy path` or `Copy paths`; `Copied` for 1.5s), a `▾` copy menu, and either the selection summary (`N selected`), the open file path, or the root folder name.
- Below the header, a scrollable tree of folders and files, indented by depth. Folders have a chevron and folder icon; files have a file icon. Git status marks follow the shipped Files mod.
- Selected rows use the theme accent-tinted background. Hover uses the theme hover colour. The header and icons use theme foreground/muted/dim colours.
- With a file open, the tree is replaced by a read-only code editor (syntax highlighting when available) or a plain loading/error preview.
- The copy menu is a small floating overlay (240px wide) with three rows: `Copy path`/`Copy paths`, `Copy relative path`/`Copy relative paths`, `Copy name`/`Copy names`. Each row shows either the single path or `N paths` as its preview.

## How it behaves

- Right-clicking a row selects it if it is outside the current selection, then opens the copy menu. Right-clicking inside a multi-selection keeps the whole selection and copies all selected rows, one value per line. The menu follows the pointer; hover does not preselect the first item.
- Ctrl-click (Cmd-click on macOS) toggles a row without opening it and sets the range anchor. Shift-click selects the visible range from the anchor to the clicked row, adding to the selection. A plain click clears selection and opens the row as before.
- Ctrl/Cmd+A selects all known rows. Esc clears the selection. Ctrl/Cmd+C copies the selected absolute paths one per line. Clicking outside the file tree clears the selection.
- The header copy button copies the current selection (or the previewed file when no rows are selected). The `▾` button opens the same three-item copy menu for the selection or previewed file. When one path is present, labels stay singular; for multiple rows the header shows `N selected` and menu labels are plural.
- Copy results are written to the clipboard with newline joins. Path formatting is native: forward slashes on POSIX roots, backslashes on Windows roots, preserving `/` or `\\` roots and handling trailing separators.
- Clicking a folder expands or collapses it and loads its entries lazily. Directory symlinks are followed one level at a time. A folder is limited to 500 entries and the whole tree to 5,000 entries. File previews use bounded reads and show a loading message until resolved.
- Remote and WSL folders are listed through `sh`; remote Windows folders fall back to PowerShell with literal path arguments. File names with spaces, parentheses, apostrophes and Unicode are preserved.
- No network calls and no programs beyond `git status` and the host's directory-listing `sh`/`powershell` commands.

## Built from

- `mods/files-toolkit/main.js` — the `Files` view class and copy-menu overlay, dispatched by `props().menu`: the panel lists folders and previews files; the overlay renders the three copy rows and closes via `closeOverlay`.
- `mods/files-toolkit/mod.json` — `{ "place": "none" }`; the mod only appears where a layout puts it.
- `mods/files-toolkit/*.svg` — chevron-down, chevron-right, folder and file icons, referenced as `mods/files-toolkit/<name>.svg`.
- `tests/files.test.ts` — Bun tests for path formatting, directory listing, selection, ranges, keyboard shortcuts and click-outside clearing.
- herdr APIs: `spaces`, `panes`, `focused`, `exec`, `readTextFile`, `watchFolder`, `theme`, `settings`, `window`, `props`, `openOverlay`, `closeOverlay`.
- gpui-kit / gpui-base: `View`, `div`, `svg`, `v_flex`, `h_flex`, `Editor`, `EditorState`.
- Clipboard: `cx.write_to_clipboard`. Selection state is local to the panel; Git status is cached under `globalThis[Symbol.for("herdr.repoStatus.v2")]`.

## Watch out

- The overlay must be opened with `mod: "files-toolkit"`; opening `files` would render the shipped Files mod and the menu would not work.
- Mod folder name must be `files-toolkit`, not `files`, because `files` is a shipped Herdr mod and installed personal mods must not overwrite shipped names. Layout references must use `"mod": "files-toolkit"`.
- Selection is tracked as relative paths under the current root; it is pruned when folders collapse or refresh. A refresh that changes the file list resets the anchor if its row disappears.
- The file list is bounded (500 entries per folder, 5,000 total). Selection ranges only cover visible/known paths, and Ctrl/Cmd+A selects known rows, including expanded folders.
- The copy button feedback resets after 1.5 seconds using a token stored on the panel; switching folders clears the previewed file but not the clipboard.
- Paths on Windows need backslash normalization from `/` when building relatives; absolute paths preserve UNC `\\server\\share` roots.
- The mod is read-only; it does not create, rename or delete files yet. Future file-manager actions belong in new methods/sub-menus rather than changing the existing copy API.

## Done when

- `bun test` passes all 15 tests.
- `herdr-app check ~/.config/herdr-app/mods/files-toolkit` reports no errors.
- With a personal layout pointing its Files block at `files-toolkit`, Ctrl-click selects rows and the header shows `N selected`.
- Shift-click over a multi-row tree copies the range; Ctrl/Cmd+C copies absolute paths one per line.
- Right-clicking a selected row opens the 240px menu with `Copy paths`, `Copy relative paths`, `Copy names` and `N paths` previews.
- Clicking outside the tree clears the selection; Esc clears it; Ctrl/Cmd+A selects all known rows.
- Windows path roots produce native `C:\\…` paths and remote/WSL listing tests still pass.
