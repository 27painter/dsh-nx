// Static and preflight hook checks for the Codex plugin shell.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

const pkg = readJson("package.json");
const manifest = readJson(".codex-plugin/plugin.json");
const mcp = readJson(".mcp.json");
const hooks = readJson("hooks/hooks.json");
const marketplace = readJson(".agents/plugins/marketplace.json");

assert.equal(manifest.name, pkg.name, "manifest and npm package names must match");
assert.equal(manifest.version, pkg.version, "manifest and npm package versions must match");
assert.equal(manifest.mcpServers, "./.mcp.json", "MCP servers must come from .mcp.json");
assert.equal(manifest.hooks, "./hooks/hooks.json", "the SessionStart hook must be declared");
assert.equal(manifest.interface.composerIcon, "./assets/icon.png");
assert.equal(manifest.interface.logo, "./assets/icon.png");

const nxServer = mcp.mcpServers.nx;
assert.ok(nxServer, "nx MCP server is missing");
assert.equal(nxServer.type, "stdio");
assert.equal(nxServer.command, "node");
assert.deepEqual(nxServer.args, ["./bin/dsh-nx.mjs", "serve", "--ensure-bridge"]);
assert.equal(nxServer.cwd, "./", "relative cwd must resolve to the installed plugin root");
assert.equal(nxServer.env.DSH_NX_CODEX_PLUGIN, "1", "serve must know it runs inside Codex");
assert.equal(nxServer.startup_timeout_sec, 300, "bridge cold start takes ~60s");
assert.equal(nxServer.tool_timeout_sec, 600);

const sessionStart = hooks.hooks.SessionStart?.[0]?.hooks?.[0];
assert.ok(sessionStart, "SessionStart hook is missing");
assert.equal(sessionStart.type, "command");
assert.match(sessionStart.command, /dsh-nx\.mjs" doctor --plugin --soft$/, "hook must run the non-blocking plugin doctor");
assert.equal(sessionStart.timeoutSec, 60);

assert.equal(marketplace.plugins.length, 1);
assert.equal(marketplace.plugins[0].name, pkg.name);
assert.equal(marketplace.plugins[0].source.source, "local");
assert.equal(marketplace.plugins[0].source.path, ".");

for (const requiredEntry of [".agents/", ".codex-plugin/", ".mcp.json", "hooks/", "assets/"]) {
  assert.ok(pkg.files.includes(requiredEntry), `package.json files must include "${requiredEntry}"`);
}

for (const relativePath of [
  "assets/icon.png",
  "assets/icon-180.png",
  ".mcp.json",
  "hooks/hooks.json",
  ".codex-plugin/plugin.json",
  ".agents/plugins/marketplace.json",
]) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `missing plugin file: ${relativePath}`);
}

// Risk R-5: `doctor --plugin --soft` must always exit 0 even when NX/skill/venv are missing,
// while `doctor --soft` (without --plugin) must still exit 1 on missing environment pieces.
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-codex-doctor-"));
try {
  const missingEnv = {
    ...process.env,
    USERPROFILE: tmpBase,
    HOME: tmpBase,
    NX_BASE_DIR: tmpBase,
    NX_HOME: "",
    UGII_BASE_DIR: "",
  };

  const softPlugin = spawnSync(
    process.execPath,
    [path.join(root, "bin", "dsh-nx.mjs"), "doctor", "--plugin", "--soft"],
    { encoding: "utf8", env: missingEnv },
  );
  assert.equal(softPlugin.status, 0, `doctor --plugin --soft must exit 0; stderr=${softPlugin.stderr}`);
  assert.match(softPlugin.stderr, /Codex plugin/);

  const softInteractive = spawnSync(
    process.execPath,
    [path.join(root, "bin", "dsh-nx.mjs"), "doctor", "--soft"],
    { encoding: "utf8", env: missingEnv },
  );
  assert.equal(softInteractive.status, 1, "doctor --soft without --plugin must still exit 1");
} finally {
  fs.rmSync(tmpBase, { recursive: true, force: true });
}

console.log("Codex plugin manifest, MCP entry, hook, marketplace, and doctor --plugin --soft look consistent");
