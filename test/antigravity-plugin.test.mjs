// Static and preflight checks for the Antigravity plugin shell.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

const pkg = readJson("package.json");
const manifest = readJson(".antigravity-plugin/plugin.json");
const mcp = readJson("mcp_config.json");
const hooks = readJson("hooks.json");

const ALLOWED_MANIFEST_KEYS = new Set([
  "$schema",
  "name",
  "displayName",
  "description",
  "version",
  "disabled",
  "logo",
  "suggestedPrompts",
  "skills",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
]);

assert.equal(manifest.$schema, "https://antigravity.google/schemas/v1/plugin.json");
assert.equal(manifest.name, pkg.name, "manifest and npm package names must match");
assert.equal(manifest.version, pkg.version, "manifest and npm package versions must match");
for (const key of Object.keys(manifest)) {
  assert.ok(ALLOWED_MANIFEST_KEYS.has(key), `unexpected top-level manifest key: ${key}`);
}
assert.ok(!("interface" in manifest), "Antigravity closed schema must not carry Codex interface block");

assert.equal(manifest.logo, "assets/icon.png");
const logoPath = path.join(root, manifest.logo);
assert.ok(fs.existsSync(logoPath), `missing logo: ${manifest.logo}`);
const png = fs.readFileSync(logoPath);
assert.ok(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), "logo must be a valid PNG");
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
assert.equal(width, height, `logo must be square, got ${width}x${height}`);
assert.ok(width >= 128, `logo must be at least 128x128, got ${width}x${height}`);

assert.ok(Array.isArray(manifest.suggestedPrompts), "suggestedPrompts must be an array");
assert.ok(
  manifest.suggestedPrompts.length >= 1 && manifest.suggestedPrompts.length <= 3,
  `suggestedPrompts must contain 1-3 items, got ${manifest.suggestedPrompts.length}`,
);
for (const prompt of manifest.suggestedPrompts) {
  assert.equal(typeof prompt, "string");
  assert.ok(prompt.trim().length > 0, "suggestedPrompt must be non-empty");
}

assert.ok(mcp.mcpServers && typeof mcp.mcpServers === "object", "mcpServers map missing");
const nxServer = mcp.mcpServers.nx;
assert.ok(nxServer, "nx MCP server is missing in mcp_config.json");
assert.equal(nxServer.command, "node");
assert.deepEqual(nxServer.args, ["${PLUGIN_ROOT}/bin/dsh-nx.mjs", "serve", "--ensure-bridge"]);
assert.equal(nxServer.cwd, "${PLUGIN_ROOT}");
assert.equal(nxServer.env?.DSH_NX_HOST, "antigravity");
assert.equal(nxServer.timeoutSeconds, 600, "nx must set timeoutSeconds: 600");
for (const forbidden of ["type", "startup_timeout_sec", "tool_timeout_sec"]) {
  assert.ok(!(forbidden in nxServer), `nx must not include Codex-only key "${forbidden}"`);
}

const preflightGroup = hooks["nx-preflight"];
assert.ok(preflightGroup && typeof preflightGroup === "object", "nx-preflight hook group is missing");
assert.equal(preflightGroup.enabled, true, "nx-preflight must be enabled");
assert.ok(
  Array.isArray(preflightGroup.SessionStart) && preflightGroup.SessionStart.length > 0,
  "SessionStart must be a non-empty flat array",
);
for (const handler of preflightGroup.SessionStart) {
  assert.ok(!("matcher" in handler) && !("hooks" in handler), "SessionStart handlers must be flat, not grouped");
  assert.equal(handler.type, "command");
  assert.equal(handler.command, "node ./scripts/antigravity-preflight.mjs");
  assert.equal(handler.timeout, 60);
  assert.ok(!handler.command.includes("${PLUGIN_ROOT}"), "hook command must use relative path, not ${PLUGIN_ROOT}");
}

for (const requiredEntry of [".antigravity-plugin/", "mcp_config.json", "hooks.json", "scripts/", "assets/"]) {
  assert.ok(pkg.files.includes(requiredEntry), `package.json files must include "${requiredEntry}"`);
}
for (const relPath of [
  ".antigravity-plugin/plugin.json",
  "mcp_config.json",
  "hooks.json",
  "scripts/antigravity-preflight.mjs",
  "bin/dsh-nx.mjs",
  "assets/icon.png",
]) {
  assert.ok(fs.existsSync(path.join(root, relPath)), `missing Antigravity plugin file: ${relPath}`);
}

const preflight = await import(
  pathToFileURL(path.join(root, "scripts", "antigravity-preflight.mjs")).href
);

function assertSystemMessageStep(step) {
  assert.ok(step && typeof step === "object", "injected step must be an object");
  assert.ok(!("userMessage" in step), "SessionStart hook must never inject a userMessage");
  assert.ok(
    step.systemMessage && typeof step.systemMessage === "object",
    "systemMessage step must be a nested object",
  );
  assert.equal(typeof step.systemMessage.systemMessage, "string");
  assert.ok(
    step.systemMessage.systemMessage.trim().length > 0,
    "systemMessage text must be non-empty",
  );
}

const healthy = preflight.buildHookPayload({
  status: 0,
  stderr: [
    "[dsh-nx] package   C:\\plugin (v1.6.0)",
    "[dsh-nx] install   Antigravity plugin",
    "[dsh-nx] OK        nx         D:\\UG NX2406",
    "[dsh-nx] OK        venv-nx    D:\\cad-agents\\venv-nx\\Scripts\\python.exe",
    "[dsh-nx] OK        skill      D:\\cad-agents\\dsh-skills\\nxopen-journal  upstream 4b77d88  patches applied",
    "[dsh-nx] OK        deliver    v1.0.1 via venv-solidworks",
    "[dsh-nx] INFO      bridge     not running (started on demand with --ensure-bridge)",
  ].join("\n"),
  stdout: "",
});
assert.deepEqual(healthy, { injectSteps: [] }, "healthy preflight must emit empty injectSteps");

const missingPiece = preflight.buildHookPayload({
  status: 1,
  stderr: [
    "[dsh-nx] package   C:\\plugin (v1.6.0)",
    "[dsh-nx] install   Antigravity plugin",
    "[dsh-nx] MISSING   venv-nx    D:\\cad-agents\\venv-nx\\Scripts\\python.exe (run: dsh-nx setup)",
  ].join("\n"),
  stdout: "",
});
assert.equal(missingPiece.injectSteps.length, 1);
assertSystemMessageStep(missingPiece.injectSteps[0]);
assert.match(missingPiece.injectSteps[0].systemMessage.systemMessage, /MISSING\s+venv-nx/);
assert.match(missingPiece.injectSteps[0].systemMessage.systemMessage, /dsh-nx setup/);

const warned = preflight.buildHookPayload({
  status: 0,
  stderr: "[dsh-nx] WARN      deliver    missing cad-deliver-mcp==1.0.1",
  stdout: "",
});
assert.equal(warned.injectSteps.length, 1);
assertSystemMessageStep(warned.injectSteps[0]);
assert.match(warned.injectSteps[0].systemMessage.systemMessage, /WARN\s+deliver/);

const errored = preflight.buildHookPayload({
  error: new Error("ENOENT"),
});
assert.equal(errored.injectSteps.length, 1);
assertSystemMessageStep(errored.injectSteps[0]);
assert.match(errored.injectSteps[0].systemMessage.systemMessage, /ENOENT/);

function runPreflightSubprocess(extraEnv = {}) {
  const res = spawnSync(process.execPath, ["./scripts/antigravity-preflight.mjs"], {
    cwd: root,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    timeout: 55000,
  });
  assert.equal(res.status, 0, `antigravity-preflight.mjs must always exit 0, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.ok(Array.isArray(parsed.injectSteps), "injectSteps must be an array");
  for (const step of parsed.injectSteps) {
    assertSystemMessageStep(step);
  }
  return parsed;
}

runPreflightSubprocess();

const tmpEmptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-ag-preflight-"));
try {
  const missingEnvPayload = runPreflightSubprocess({
    USERPROFILE: tmpEmptyDir,
    HOME: tmpEmptyDir,
    NX_BASE_DIR: tmpEmptyDir,
    NX_HOME: "",
    UGII_BASE_DIR: "",
  });
  assert.equal(missingEnvPayload.injectSteps.length, 1);
  assertSystemMessageStep(missingEnvPayload.injectSteps[0]);
  assert.match(missingEnvPayload.injectSteps[0].systemMessage.systemMessage, /install\s+Antigravity plugin/);
  assert.doesNotMatch(missingEnvPayload.injectSteps[0].systemMessage.systemMessage, /install\s+Codex plugin/);
} finally {
  fs.rmSync(tmpEmptyDir, { recursive: true, force: true });
}

console.log("Antigravity plugin manifest, mcp_config, hooks, preflight, and package files look consistent");
