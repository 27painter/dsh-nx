// Tests for `dsh-nx mode` profile persistence in isolated ~/.dsh/nx.json.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "bin", "dsh-nx.mjs");

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-mode-"));
const cfgFile = path.join(tmpHome, ".dsh", "nx.json");

function runMode(args = []) {
  return spawnSync(process.execPath, [CLI, "mode", ...args], {
    encoding: "utf8",
    env: { ...process.env, USERPROFILE: tmpHome, HOME: tmpHome },
  });
}

try {
  // 1. Default when ~/.dsh/nx.json does not exist -> normal
  const def = runMode();
  assert.equal(def.status, 0);
  assert.equal(def.stdout.trim(), "normal");

  // 2. `mode half` writes ~/.dsh/nx.json and persists
  const setHalf = runMode(["half"]);
  assert.equal(setHalf.status, 0);
  assert.ok(fs.existsSync(cfgFile), "nx.json must be created");
  assert.equal(JSON.parse(fs.readFileSync(cfgFile, "utf8")).profile, "half");

  const getHalf = runMode();
  assert.equal(getHalf.status, 0);
  assert.equal(getHalf.stdout.trim(), "half");

  // 3. Corrupt JSON falls back to normal
  fs.writeFileSync(cfgFile, "{not valid json", "utf8");
  const corrupt = runMode();
  assert.equal(corrupt.status, 0);
  assert.equal(corrupt.stdout.trim(), "normal");

  // Restore half and verify invalid value exits 2 without clobbering
  assert.equal(runMode(["half"]).status, 0);
  const bad = runMode(["bogus"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /normal.*half/);
  assert.equal(JSON.parse(fs.readFileSync(cfgFile, "utf8")).profile, "half");

  console.log("mode: 4 persistence cases behave as intended");
} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true });
}
