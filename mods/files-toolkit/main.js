import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props, openOverlay, closeOverlay } from "herdr";

const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25);
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue;
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const slashOf = root => root.includes("\\") && !root.startsWith("/") ? "\\" : "/";
function absolutePath(root, path) {
  if (!root) return path;
  const slash = slashOf(root), tail = slash === "\\" ? path.replaceAll("/", "\\") : path;
  return root.endsWith("/") || root.endsWith("\\") ? root + tail : root + slash + tail;
}
const relativePath = (root, path) => slashOf(root ?? "") === "\\" ? path.replaceAll("/", "\\") : path;
const nameOf = path => path.split(/[\\/]/).pop();
const primaryModifier = e => window()?.platform === "macos" ? e.modifiers?.platform : e.modifiers?.control;
function menuItems(menu) {
  const rels = menu.rels?.length ? menu.rels : [menu.rel];
  const many = rels.length > 1, preview = many ? `${rels.length} paths` : rels[0];
  const labels = many ? ["Copy paths", "Copy relative paths", "Copy names"] : ["Copy path", "Copy relative path", "Copy name"];
  return [
    [labels[0], rels.map(rel => absolutePath(menu.root, rel)).join("\n"), preview],
    [labels[1], rels.map(rel => relativePath(menu.root, rel)).join("\n"), preview],
    [labels[2], rels.map(nameOf).join("\n"), preview],
  ];
}
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    if (props()?.menu) {
      this.menu = props().menu;
      this.menuAt = -1;
      this.menuToken = 0;
      this.copiedItem = -1;
      this.overlay = props().overlay;
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.selected = new Set();
    this.anchor = null;
    this.handle = cx.focus_handle();
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.selected = new Set(); this.anchor = null; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        this.pruneSelection();
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    this.pruneSelection();
    cx.notify();
  }

  visiblePaths(prefix, depth, out) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      out.push(path);
      if (entry.dir && this.folders.has(path)) this.visiblePaths(path, depth + 1, out);
    }
    return out;
  }

  knownPaths() {
    const out = new Set();
    const walk = (prefix, depth) => {
      if (depth > 40) return;
      for (const entry of this.entries.get(prefix) ?? []) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        out.add(path);
        if (entry.dir && this.folders.has(path)) walk(path, depth + 1);
      }
    };
    walk("", 0);
    return out;
  }

  pruneSelection() {
    const known = this.knownPaths();
    let changed = false;
    for (const path of [...this.selected]) if (!known.has(path)) { this.selected.delete(path); changed = true; }
    if (this.anchor && !known.has(this.anchor)) { this.anchor = null; changed = true; }
    return changed;
  }

  copyPaths(rels, cx, kind = "path") {
    if (!rels.length) return "";
    const text = rels.map(rel => kind === "relative" ? relativePath(this.root, rel) : kind === "name" ? nameOf(rel) : absolutePath(this.root, rel)).join("\n");
    cx.write_to_clipboard(text);
    const key = rels.join("\n"), token = {};
    this.copied = { key, token };
    cx.notify();
    cx.spawn(async cx => {
      await cx.sleep(1500);
      if (this.copied?.token === token) { this.copied = null; cx.notify(); }
    });
    return text;
  }

  copyPath(path, cx, kind = "path") {
    return this.copyPaths([path], cx, kind);
  }

  showCopyMenu(rels, cx) {
    if (!this.root || !rels.length) return;
    openOverlay({ mod: "files-toolkit", kind: "popup", width: 240, props: { menu: { root: this.root, rel: rels[0], name: nameOf(rels[0]), rels } } });
  }

  openMenu(path, cx) {
    cx.stop_propagation();
    if (!this.root) return;
    if (this.selected.size && !this.selected.has(path)) {
      this.selected = new Set([path]);
      this.anchor = path;
      cx.notify();
    }
    const rels = this.selected.has(path) && this.selected.size > 1 ? [...this.selected] : [path];
    this.showCopyMenu(rels, cx);
  }

  select(path, cx) {
    if (this.selected.has(path)) this.selected.delete(path);
    else this.selected.add(path);
    cx.notify();
  }

  clearSelection(cx) {
    if (!this.selected.size) return;
    this.selected.clear();
    this.anchor = null;
    cx.notify();
  }

  clickRow(path, entry, e, cx) {
    this.handle?.focus();
    const primary = primaryModifier(e);
    if (e.modifiers?.shift) {
      const list = this.visiblePaths("", 0, []), to = list.indexOf(path);
      let from = this.anchor ? list.indexOf(this.anchor) : -1;
      if (from === -1 && this.selected.size) {
        const first = list.find(p => this.selected.has(p));
        if (first !== undefined) from = list.indexOf(first);
      }
      if (to !== -1 && from !== -1) {
        if (!primary) this.selected = new Set();
        for (const p of list.slice(Math.min(from, to), Math.max(from, to) + 1)) this.selected.add(p);
      } else {
        if (!primary) this.selected = new Set();
        this.selected.add(path);
        if (from === -1) this.anchor = path;
      }
      cx.notify();
      return;
    }
    if (primary) {
      this.select(path, cx);
      this.anchor = path;
      return;
    }
    if (this.selected.size) { this.selected.clear(); cx.notify(); }
    this.anchor = null;
    return entry.dir ? this.toggle(path, cx) : this.show(path, cx);
  }

  onKey(e, cx) {
    if (this.file) return;
    const key = e.key?.toLowerCase();
    if (key === "escape") {
      if (!this.selected.size) return;
      this.clearSelection(cx);
      cx.stop_propagation();
      return;
    }
    if (!primaryModifier(e)) return;
    if (key === "a") {
      const all = this.visiblePaths("", 0, []);
      if (!all.length) return;
      this.selected = new Set(all);
      this.anchor = all[0];
      cx.notify();
      cx.stop_propagation();
    } else if (key === "c") {
      if (!this.selected.size) return;
      this.copyPaths([...this.selected], cx);
      cx.stop_propagation();
    }
  }

  chooseMenuItem(index, cx) {
    const item = menuItems(this.menu)[index];
    if (!item) return;
    cx.write_to_clipboard(item[1]);
    this.copiedItem = index;
    cx.notify();
    const token = ++this.menuToken;
    const overlay = this.overlay;
    cx.spawn(async cx => {
      await cx.sleep(650);
      if (this.menuToken === token) closeOverlay(overlay);
    });
  }

  renderMenu(cx) {
    const t = theme(), items = menuItems(this.menu);
    return v_flex().id("files-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.menuAt = this.menuAt < 0 ? 0 : (this.menuAt + 1) % items.length;
        else if (e.key === "up") this.menuAt = this.menuAt < 0 ? items.length - 1 : (this.menuAt + items.length - 1) % items.length;
        else if (e.key === "enter") this.chooseMenuItem(this.menuAt, cx);
        else if (e.key === "escape") closeOverlay(this.overlay);
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .children(items.map((it, i) => h_flex().id(`file-menu-${i}`).h(31).px(8).gap(9).rounded(7).items_center()
        .text_color(t.foreground).tooltip(it[1])
        .on_hover((hovered, cx) => { if (hovered && this.menuAt !== i) { this.menuAt = i; cx.notify(); } })
        .when(i === this.menuAt, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.chooseMenuItem(i, cx); })
        .child(div().flex_1().child(this.copiedItem === i ? "Copied" : it[0]))
        .child(div().flex_none().max_w(120).truncate().text_size(11).text_color(t.dim).child(it[2]))
        .when(this.copiedItem === i, el => el.child(div().text_size(11).text_color(t.dim).child("✓")))));
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(under(root, path), { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .when(this.selected.has(path), el => el.bg(t.selected))
        .on_click((e, cx) => this.clickRow(path, entry, e, cx))
        .on_mouse_down("right", (_e, cx) => this.openMenu(path, cx))
        .child(entry.dir ? svg(`mods/files-toolkit/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/files-toolkit/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (this.menu) return this.renderMenu(cx);
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const font = this.code ? settings() : null;
    const bare = props()?.bare === true;
    const targets = this.selected.size ? [...this.selected] : this.file ? [this.file] : [];
    const copyKey = targets.join("\n"), copied = Boolean(targets.length) && this.copied?.key === copyKey;
    const summary = this.selected.size ? `${this.selected.size} selected` : this.file ?? this.root?.split(/[\\/]/).pop() ?? "";
    return v_flex().id("files").track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx)).size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←")))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(summary))
        .when(targets.length > 0, el => el.child(div().id("files-copy-path").flex_none().px(7).py(3).rounded(5).text_size(11)
          .text_color(copied ? t.ansi2 : t.muted).cursor_pointer()
          .tooltip(targets.map(rel => absolutePath(this.root, rel)).join("\n")).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.copyPaths(targets, cx); })
          .child(copied ? "Copied" : targets.length > 1 ? "Copy paths" : "Copy path")))
        .when(targets.length > 0, el => el.child(div().id("files-copy-menu").flex_none().px(6).py(3).rounded(5).text_size(11).text_color(t.muted).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.showCopyMenu(targets, cx); })
          .child("▾"))))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).on_mouse_down("left", (_e, _cx) => this.handle?.focus()).on_mouse_down_out((_e, cx) => this.clearSelection(cx)).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code
        ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
