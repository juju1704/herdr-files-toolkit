import { test, expect } from "bun:test";
import { readFile, mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const source = await readFile(new URL("../mods/files-toolkit/main.js", import.meta.url), "utf8");
const directorySource = source.slice(source.indexOf("async function directory("), source.indexOf("\nexport default class"));
const loadDirectory = (exec: Function, platform: string, settings = {}) => new Function("exec", "window", "settings", `${directorySource}; return directory;`)(exec, () => ({ platform }), () => settings);
const pathSource = source.slice(source.indexOf("const slashOf"), source.indexOf("\nconst LANG"));
const { absolutePath, relativePath, menuItems } = new Function(`${pathSource}; return { absolutePath, relativePath, menuItems };`)();
const directory = loadDirectory(
  async (command: string, args: string[]) => {
    const p = Bun.spawn([command, ...args], { stdout: "pipe", stderr: "pipe", windowsHide: true });
    const [code, stdout, stderr] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
    return { code, stdout, stderr };
  },
  process.platform === "win32" ? "windows" : process.platform,
);

test("Files copies native absolute, relative and display-only paths", () => {
  expect(absolutePath("/", "etc/hosts")).toBe("/etc/hosts");
  expect(absolutePath("/home/me/proj", "src/a.ts")).toBe("/home/me/proj/src/a.ts");
  expect(absolutePath("/home/me/proj/", "src/a.ts")).toBe("/home/me/proj/src/a.ts");
  expect(absolutePath("/tmp/a\\b", "x.txt")).toBe("/tmp/a\\b/x.txt");
  expect(absolutePath("C:\\Users\\me\\proj", "src/a.ts")).toBe("C:\\Users\\me\\proj\\src\\a.ts");
  expect(absolutePath("C:\\Users\\me\\proj\\", "src/a.ts")).toBe("C:\\Users\\me\\proj\\src\\a.ts");
  expect(absolutePath("\\\\server\\share\\proj", "src/a.ts")).toBe("\\\\server\\share\\proj\\src\\a.ts");
  expect(relativePath("C:\\Users\\me\\proj", "src/a.ts")).toBe("src\\a.ts");
  expect(relativePath("/home/me/proj", "src/a.ts")).toBe("src/a.ts");
  expect(menuItems({ root: "/home/me/proj", rel: "src/a.ts", name: "a.ts" }).map(item => item[1])).toEqual([
    "/home/me/proj/src/a.ts", "src/a.ts", "a.ts",
  ]);
});

test("Files copies the previewed path from its context root", async () => {
  const Files = new Function("View", "readTextFile", `${source.replace(/^import .*;$/gm, "").replace("export default class", "class")}; return Files;`)(
    class {}, async () => null,
  );
  const files = new Files();
  files.root = "C:\\Users\\me\\proj";
  files.file = "src/a.ts";
  const copied: string[] = [], pending: Promise<void>[] = [];
  const cx = {
    write_to_clipboard: (text: string) => { copied.push(text); },
    notify() {},
    spawn: (body: (cx: { notify(): void; sleep(): Promise<void> }) => Promise<void>) => {
      pending.push(body({ notify() {}, sleep: async () => {} }));
    },
  };
  files.copyPath(files.file, cx);
  files.copyPath(files.file, cx, "relative");
  files.copyPath(files.file, cx, "name");
  expect(copied).toEqual(["C:\\Users\\me\\proj\\src\\a.ts", "src\\a.ts", "a.ts"]);
  await Promise.all(pending);
  expect(files.copied).toBeNull();
});

test("Files previews guest files under / without constructing a UNC path", async () => {
  const reads: string[] = [];
  const Files = new Function("View", "readTextFile", `${source.replace(/^import .*;$/gm, "").replace("export default class", "class")}; return Files;`)(
    class {}, async (path: string) => { reads.push(path); return null; },
  );
  const files = new Files();
  files.root = "/";
  files.current = () => true;
  let pending: Promise<void> | undefined;
  files.show("etc/hosts", { spawn: (f: (cx: { notify(): void }) => Promise<void>) => { pending = f({ notify() {} }); } });
  await pending;
  expect(reads).toEqual(["/etc/hosts"]);
});

test("Files retries a remote Windows directory with PowerShell on that machine", async () => {
  const calls: { command: string; args: string[]; on: string }[] = [];
  const list = loadDirectory(async (command: string, args: string[], options: { on: string }) => {
    calls.push({ command, args, on: options.on });
    if (command === "sh") throw new Error("herdr.exec: cannot start sh: program not found");
    return { code: 0, stdout: '{"name":"中文.txt","dir":false}', stderr: "" };
  }, "linux");
  const path = "C:/O’Brien's $folder";
  expect(await list(path, "winvm")).toEqual([{ name: "中文.txt", dir: false }]);
  expect(calls.map(c => [c.command, c.on])).toEqual([["sh", "winvm"], ["powershell", "winvm"]]);
  expect(calls[0].args.at(-1)).toBe(path);
  expect(calls[1].args.at(-1)).toContain("'C:/O’’Brien''s $folder'");
  expect(calls[1].args.at(-1)).toContain("[Console]::OutputEncoding");
});

test("Files does not mask remote command failures with PowerShell", async () => {
  for (const failure of [new Error("connection lost"), new Error("cannot start sh: permission denied"), { code: 1, stdout: "", stderr: "folder denied" }]) {
    const calls: string[] = [];
    const list = loadDirectory(async (command: string) => {
      calls.push(command);
      if (failure instanceof Error) throw failure;
      return failure;
    }, "linux");
    await expect(list("/folder", "linuxvm")).rejects.toThrow(failure instanceof Error ? failure.message : failure.stderr);
    expect(calls).toEqual(["sh"]);
  }
});

test("Files keeps remote POSIX directory listings on sh", async () => {
  const calls: string[] = [];
  const list = loadDirectory(async (command: string) => {
    calls.push(command);
    return { code: 0, stdout: "d\0folder\0f\0file.txt\0", stderr: "" };
  }, "windows");
  expect(await list("/folder", "linuxvm")).toEqual([{ name: "folder", dir: true }, { name: "file.txt", dir: false }]);
  expect(calls).toEqual(["sh"]);
});

test("Files lists literal folder names, not shell expressions", async () => {
  const root = await mkdtemp(join(process.platform === "linux" ? "/var/tmp" : tmpdir(), "herdr-files-"));
  try {
    for (const name of ["Test Folder (ACME)", "O'Brien $folder; (ACME)", "O’Brien ‘quoted’ ‚low‛"]) {
      const folder = join(root, name);
      await mkdir(join(folder, "child"), { recursive: true });
      await writeFile(join(folder, "hello.txt"), "hello");
      const entries = await directory(folder, null);
      expect(entries.sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name))).toEqual([
        { name: "child", dir: true }, { name: "hello.txt", dir: false },
      ]);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Files preserves Unicode names when listing and expanding folders", async () => {
  const root = await mkdtemp(join(tmpdir(), "herdr-files-unicode-"));
  try {
    const folder = "中文目录 O'Brien (测试)", file = "项目说明.txt", child = "子文件.txt";
    await mkdir(join(root, folder));
    await writeFile(join(root, file), "hello");
    await writeFile(join(root, folder, child), "hello");
    const entries = await directory(root, null);
    expect(entries).toHaveLength(2);
    expect(entries).toContainEqual({ name: folder, dir: true });
    expect(entries).toContainEqual({ name: file, dir: false });
    expect(await directory(join(root, folder), null)).toEqual([{ name: child, dir: false }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Files follows directory links one level at a time", async () => {
  const root = await mkdtemp(join(tmpdir(), "herdr-files-links-"));
  try {
    const target = join(root, "versions");
    await mkdir(target);
    for (let minor = 1; minor <= 9; minor++) {
      await mkdir(join(target, `0.${minor}.0`));
    }
    await writeFile(join(target, "0.9.0", "STORY.md"), "story preview");
    await mkdir(join(root, ".hidden"));
    await writeFile(join(root, "ordinary.txt"), "ordinary");
    await symlink("versions", join(root, ".kb"), "dir");
    if (process.platform === "win32") await symlink(target, join(root, "junction"), "junction");
    await symlink(join(root, "ordinary.txt"), join(root, "file-link"), "file");
    await symlink(join(root, "missing"), join(root, "dangling"), "dir");
    await symlink(target, join(target, "loop"), "dir");

    const entries = await directory(root, null);
    expect(entries).toHaveLength(process.platform === "win32" ? 7 : 6);
    if (process.platform === "win32") expect(entries).toContainEqual({ name: "junction", dir: true });
    expect(entries).toContainEqual({ name: ".kb", dir: true });
    expect(entries).toContainEqual({ name: "versions", dir: true });
    expect(entries).toContainEqual({ name: ".hidden", dir: true });
    expect(entries).toContainEqual({ name: "ordinary.txt", dir: false });
    expect(entries).toContainEqual({ name: "file-link", dir: false });
    expect(entries).toContainEqual({ name: "dangling", dir: false });
    const versions = await directory(join(root, ".kb"), null);
    expect(versions).toHaveLength(10);
    for (let minor = 1; minor <= 9; minor++) {
      expect(versions).toContainEqual({ name: `0.${minor}.0`, dir: true });
    }
    expect(versions).toContainEqual({ name: "loop", dir: true });
    expect(await directory(join(root, ".kb", "0.9.0"), null)).toEqual([{ name: "STORY.md", dir: false }]);
    expect(await readFile(join(root, ".kb", "0.9.0", "STORY.md"), "utf8")).toBe("story preview");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Files uses guest shell only for WSL or remote folders on Windows", async () => {
  for (const [platform, wsl, on, command] of [
    ["windows", null, null, "powershell"],
    ["windows", "Ubuntu", null, "sh"],
    ["windows", null, "remote", "sh"],
    ["linux", null, null, "sh"],
    ["macos", null, null, "sh"],
  ]) {
    const calls: [string, string[], unknown][] = [];
    const list = loadDirectory(
      async (name: string, args: string[], options: unknown) => {
        calls.push([name, args, options]);
        return { code: 0, stdout: name === "sh" ? "f\0note.txt\0" : '[{"name":"note.txt","dir":false}]', stderr: "" };
      }, platform as string, { wsl },
    );
    const path = "/home/O'Brien [literal]/中文";
    expect(await list(path, on)).toEqual([{ name: "note.txt", dir: false }]);
    expect(calls[0][0]).toBe(command);
    if (command === "sh") {
      expect(calls[0][1].at(-1)).toBe(path);
      expect(calls[0][2]).toEqual({ on });
    }
  }
});

test("Files copy menu starts with nothing selected, so hovering does not light the first item", () => {
  const loadFiles = (menu: unknown) => new Function("View", "props", `${source.replace(/^import .*;$/gm, "").replace("export default class", "class")}; return Files;`)(
    class {}, () => menu,
  );
  const Files = loadFiles({ menu: { root: "/home/me/proj", rel: "src/a.ts", name: "a.ts" }, overlay: "overlay-1" });
  const files = new Files();
  files.init({}, { focus_handle: () => ({ focus() {} }) });
  expect(files.menuAt).toBe(-1);
  expect(menuItems(files.menu).map(item => item[0])).toEqual(["Copy path", "Copy relative path", "Copy name"]);
  expect(menuItems({ root: "/home/me/proj", rel: "README.md", name: "README.md" }).map(item => item[1])).toEqual([
    "/home/me/proj/README.md", "README.md", "README.md",
  ]);
});

test("Files copies every selected row, one path per line", () => {
  expect(menuItems({ root: "/home/me/proj", rels: ["src/a.ts", "docs/b.md"] }).map(item => item[0])).toEqual([
    "Copy paths", "Copy relative paths", "Copy names",
  ]);
  expect(menuItems({ root: "/home/me/proj", rels: ["src/a.ts", "docs/b.md"] }).map(item => item[2])).toEqual([
    "2 paths", "2 paths", "2 paths",
  ]);
  expect(menuItems({ root: "/home/me/proj", rels: ["src/a.ts", "docs/b.md"] }).map(item => item[1])).toEqual([
    "/home/me/proj/src/a.ts\n/home/me/proj/docs/b.md",
    "src/a.ts\ndocs/b.md",
    "a.ts\nb.md",
  ]);
  expect(menuItems({ root: "C:\\Users\\me\\proj", rels: ["src/a.ts", "docs/b.md"] }).map(item => item[1])).toEqual([
    "C:\\Users\\me\\proj\\src\\a.ts\nC:\\Users\\me\\proj\\docs\\b.md",
    "src\\a.ts\ndocs\\b.md",
    "a.ts\nb.md",
  ]);
  expect(menuItems({ root: "/home/me/proj", rel: "src/a.ts", name: "a.ts" }).map(item => item[0])).toEqual([
    "Copy path", "Copy relative path", "Copy name",
  ]);
});

test("Files selects rows with Ctrl-click, without opening them", () => {
  const clicks = new Map<string, (event: any, cx: any) => void>();
  const rightClicks = new Map<string, (event: any, cx: any) => void>();
  const el = (id?: string): any => new Proxy({}, {
    get(_target, prop) {
      if (prop === "id") return (value: string) => el(value);
      if (prop === "when") return (on: any, build: any) => { if (on) build(el(id)); return el(id); };
      if (prop === "on_click") return (handler: any) => { if (id) clicks.set(id, handler); return el(id); };
      if (prop === "on_mouse_down") return (_button: string, handler: any) => { if (id) rightClicks.set(id, handler); return el(id); };
      return () => el(id);
    },
  });
  const overlays: any[] = [];
  const Files = new Function("View", "h_flex", "div", "svg", "openOverlay", "window", `${source.replace(/^import .*;$/gm, "").replace("export default class", "class")}; return Files;`)(
    class {}, el, el, el, (value: any) => overlays.push(value), () => ({ platform: "linux" }),
  );
  const files = new Files();
  files.root = "/proj";
  files.folders = new Set();
  files.marks = {};
  files.selected = new Set();
  files.entries = new Map([["", [{ name: "a.ts", dir: false }, { name: "b.md", dir: false }, { name: "src", dir: true }]]]);
  const notes: number[] = [];
  const cx: any = { notify: () => notes.push(1), spawn: () => {}, write_to_clipboard: () => {}, stop_propagation: () => {} };
  files.rows("", 0, [], { hover: 0, selected: 0 });

  const ctrl = { modifiers: { control: true, platform: false } };
  clicks.get("file-a.ts")!(ctrl, cx);
  clicks.get("file-src")!(ctrl, cx);
  clicks.get("file-b.md")!(ctrl, cx);
  clicks.get("file-b.md")!(ctrl, cx);
  expect([...files.selected]).toEqual(["a.ts", "src"]);
  expect(files.file).toBeUndefined();
  expect(notes.length).toBe(4);

  rightClicks.get("file-a.ts")!({}, cx);
  rightClicks.get("file-b.md")!({}, cx);
  expect(overlays.map(overlay => overlay.props.menu.rels)).toEqual([["a.ts", "src"], ["b.md"]]);
  expect([...files.selected]).toEqual(["b.md"]);

  clicks.get("file-b.md")!({ modifiers: { control: false, platform: false } }, cx);
  expect(files.selected.size).toBe(0);
});

test("Files handles selection shortcuts, ranges and stale paths", () => {
  const load = (platform: string) => new Function("View", "window", `${source.replace(/^import .*;$/gm, "").replace("export default class", "class")}; return Files;`)(
    class {}, () => ({ platform }),
  );
  const Files = load("linux");
  const files = new Files();
  files.root = "/proj";
  files.entries = new Map([["", [{ name: "a.ts", dir: false }, { name: "b.md", dir: false }, { name: "src", dir: true }]], ["src", [{ name: "c.ts", dir: false }]]]);
  files.folders = new Set(["src"]);
  files.selected = new Set();
  files.anchor = null;
  const copied: string[] = [], notes: number[] = [];
  const cx: any = { notify: () => notes.push(1), write_to_clipboard: (text: string) => copied.push(text), stop_propagation: () => {}, spawn: () => {} };
  files.clickRow("a.ts", { name: "a.ts", dir: false }, { modifiers: { control: true } }, cx);
  files.clickRow("b.md", { name: "b.md", dir: false }, { modifiers: { shift: true } }, cx);
  expect([...files.selected]).toEqual(["a.ts", "b.md"]);
  files.onKey({ key: "c", modifiers: { control: true } }, cx);
  expect(copied).toEqual(["/proj/a.ts\n/proj/b.md"]);
  files.onKey({ key: "escape", modifiers: {} }, cx);
  expect(files.selected.size).toBe(0);
  files.onKey({ key: "a", modifiers: { control: true } }, cx);
  expect([...files.selected]).toEqual(["a.ts", "b.md", "src", "src/c.ts"]);
  files.anchor = null;
  files.clickRow("b.md", { name: "b.md", dir: false }, { modifiers: { shift: true } }, cx);
  expect([...files.selected]).toEqual(["a.ts", "b.md"]);
  files.entries.set("", [{ name: "a.ts", dir: false }]);
  files.folders = new Set();
  files.pruneSelection();
  expect([...files.selected]).toEqual(["a.ts"]);
  const MacFiles = load("macos");
  const macFiles = new MacFiles();
  Object.assign(macFiles, { root: "/proj", entries: files.entries, folders: new Set(), selected: new Set(), anchor: null });
  macFiles.clickRow("a.ts", { name: "a.ts", dir: false }, { modifiers: { control: true } }, cx);
  expect(macFiles.selected.size).toBe(0);
  macFiles.clickRow("a.ts", { name: "a.ts", dir: false }, { modifiers: { platform: true } }, cx);
  expect([...macFiles.selected]).toEqual(["a.ts"]);
});

test("Files clears the selection when clicking outside the file tree", () => {
  const out = new Map<string, (event: any, cx: any) => void>();
  const el = (id?: string): any => new Proxy({}, {
    get(_target, prop) {
      if (prop === "id") return (value: string) => el(value);
      if (prop === "when") return (on: any, build: any) => { if (on) build(el(id)); return el(id); };
      if (prop === "on_mouse_down_out") return (handler: any) => { if (id) out.set(id, handler); return el(id); };
      return () => el(id);
    },
  });
  const theme = new Proxy({}, { get: () => "#000" });
  const Files = new Function("View", "div", "svg", "v_flex", "h_flex", "Editor", "EditorState", "spaces", "panes", "focused", "theme", "settings", "window", "props", "openOverlay", "closeOverlay", `${source.replace(/^import .*;$/gm, "").replace("export default class", "class")}; return Files;`)(
    class {}, el, el, el, el, el, {}, () => [{ id: "s", active: true, folder: "/proj" }], () => [{ pane: "p", cwd: "/proj" }], () => ({ space: "s", tab: "t", pane: "p", terminal: null, cwd: "/proj" }), () => theme, () => ({}), () => ({ active: false }), () => ({}), () => "", () => {},
  );
  const files = new Files();
  files.context = { key: JSON.stringify({ cwd: "/proj", on: null, space: "s" }), cwd: "/proj", on: null, dirtyAt: 0 };
  files.root = "/proj";
  files.entries = new Map([["", []]]);
  files.folders = new Set();
  files.pending = new Set();
  files.marks = {};
  files.selected = new Set(["a.ts"]);
  const notes: number[] = [];
  const cx: any = { notify: () => notes.push(1) };
  files.render(cx);
  expect(out.has("files-tree")).toBe(true);
  out.get("files-tree")!({}, cx);
  expect(files.selected.size).toBe(0);
  expect(notes.length).toBe(1);
});
