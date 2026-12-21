import { test, expect } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../bin/herdr-files-toolkit.mjs", import.meta.url).pathname;

async function runCli(home: string, args: string[] = []) {
  const proc = Bun.spawn(["node", cli, ...args], {
    env: { ...process.env, HERDR_APP_HOME: home, XDG_CONFIG_HOME: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code, stdout, stderr };
}

async function makeHome() {
  const home = await mkdtemp(join(process.platform === "linux" ? "/var/tmp" : tmpdir(), "herdr-toolkit-"));
  await mkdir(join(home, "layouts"), { recursive: true });
  await writeFile(join(home, "layouts", "main.json"), JSON.stringify({
    type: "column",
    children: [
      { id: "files", type: "block", content: { mod: "files", props: { bare: true } } },
      { id: "main", type: "block", content: { terminal: "active" } },
    ],
  }, null, 2));
  return home;
}

test("CLI installs the mod and creates a personal layout from main", async () => {
  const home = await makeHome();
  try {
    const result = await runCli(home);
    expect(result.code).toBe(0);
    expect(await readFile(join(home, "mods", "files-toolkit", "main.js"), "utf8")).toContain("files-toolkit");
    expect(existsSync(join(home, "mods", "files-toolkit", "mod.json"))).toBe(true);
    const toolkit = JSON.parse(await readFile(join(home, "layouts", "files-toolkit.json"), "utf8"));
    expect(toolkit.children[0].content.mod).toBe("files-toolkit");
    expect(toolkit.children[0].content.props.bare).toBe(true);
    expect(toolkit.children[1].content.terminal).toBe("active");
    const main = JSON.parse(await readFile(join(home, "layouts", "main.json"), "utf8"));
    expect(main.children[0].content.mod).toBe("files");
    expect(result.stdout).toContain(`herdr-app do layout.switch '{"name":"files-toolkit"}'`);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("CLI does not overwrite an existing files-toolkit layout", async () => {
  const home = await makeHome();
  try {
    const marker = JSON.stringify({ custom: true });
    await writeFile(join(home, "layouts", "files-toolkit.json"), marker);
    const result = await runCli(home);
    expect(result.code).toBe(0);
    expect(await readFile(join(home, "layouts", "files-toolkit.json"), "utf8")).toBe(marker);
    expect(result.stdout).toContain("Keeping existing layout");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("CLI can point an existing personal layout at files-toolkit", async () => {
  const home = await makeHome();
  try {
    const personal = join(home, "layouts", "work.json");
    await writeFile(personal, JSON.stringify({ id: "root", content: { mod: "files" } }));
    const result = await runCli(home, ["--layout", "work"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(await readFile(personal, "utf8")).content.mod).toBe("files-toolkit");
    expect(existsSync(join(home, "layouts", "files-toolkit.json"))).toBe(false);
    expect(result.stdout).toContain(`herdr-app do layout.switch '{"name":"work"}'`);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("CLI rejects unsafe layout names and shipped main", async () => {
  const home = await makeHome();
  try {
    const bad = await runCli(home, ["--layout", "../evil"]);
    expect(bad.code).not.toBe(0);
    const main = await runCli(home, ["--layout", "main"]);
    expect(main.code).not.toBe(0);
    expect(main.stderr).toContain("shipped layout");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("CLI --no-layout only installs the mod; --dry-run changes nothing", async () => {
  const home = await makeHome();
  try {
    const dry = await runCli(home, ["--dry-run"]);
    expect(dry.code).toBe(0);
    expect(existsSync(join(home, "mods", "files-toolkit"))).toBe(false);
    expect(existsSync(join(home, "layouts", "files-toolkit.json"))).toBe(false);

    const noLayout = await runCli(home, ["--no-layout"]);
    expect(noLayout.code).toBe(0);
    expect(existsSync(join(home, "mods", "files-toolkit", "main.js"))).toBe(true);
    expect(existsSync(join(home, "layouts", "files-toolkit.json"))).toBe(false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("CLI --uninstall removes only the mod folder", async () => {
  const home = await makeHome();
  try {
    expect((await runCli(home)).code).toBe(0);
    const result = await runCli(home, ["--uninstall"]);
    expect(result.code).toBe(0);
    expect(existsSync(join(home, "mods", "files-toolkit"))).toBe(false);
    expect(existsSync(join(home, "layouts", "files-toolkit.json"))).toBe(true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
