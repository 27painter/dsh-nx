// Tests for `dsh-nx mode` and lib/mode.mjs directory/global precedence.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DIR_MODE_FILE, resolveProfile } from "../lib/mode.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "bin", "dsh-nx.mjs");

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-mode-home-"));
const tmpWork = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-mode-work-"));
const cfgFile = path.join(tmpHome, ".dsh", "nx.json");

function runMode(args = [], cwd = tmpWork) {
  return spawnSync(process.execPath, [CLI, "mode", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, USERPROFILE: tmpHome, HOME: tmpHome },
  });
}

try {
  // 1. Default when ~/.dsh/nx.json does not exist -> normal (source: default)
  const def = runMode();
  assert.equal(def.status, 0);
  assert.equal(def.stdout.trim(), "normal (source: default)");

  // 2. `mode half` writes ~/.dsh/nx.json with profileSetAt and persists
  const setHalf = runMode(["half"]);
  assert.equal(setHalf.status, 0);
  assert.ok(fs.existsSync(cfgFile), "nx.json must be created");
  const savedCfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
  assert.equal(savedCfg.profile, "half");
  assert.match(savedCfg.profileSetAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.match(setHalf.stderr, /source: config, set /);

  const getHalf = runMode();
  assert.equal(getHalf.status, 0);
  assert.match(getHalf.stdout.trim(), /^half \(source: config, set \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\)$/);

  // 3. Corrupt JSON falls back to normal (source: default)
  fs.writeFileSync(cfgFile, "{not valid json", "utf8");
  const corrupt = runMode();
  assert.equal(corrupt.status, 0);
  assert.equal(corrupt.stdout.trim(), "normal (source: default)");

  // 4. Invalid argument exits 2 without clobbering existing config
  assert.equal(runMode(["half"]).status, 0);
  const bad = runMode(["bogus"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /normal.*half/);
  assert.equal(JSON.parse(fs.readFileSync(cfgFile, "utf8")).profile, "half");

  // 5. Directory .dsh-nx-mode=half overrides global normal and reverts when removed
  assert.equal(runMode(["normal"]).status, 0);
  const dirHalf = path.join(tmpWork, "dir-half");
  fs.mkdirSync(dirHalf);
  const dirModeFile = path.join(dirHalf, DIR_MODE_FILE);
  fs.writeFileSync(dirModeFile, "half\n", "utf8");
  const fromDir = runMode([], dirHalf);
  assert.equal(fromDir.status, 0);
  assert.equal(fromDir.stdout.trim(), `half (source: dir, ${dirModeFile})`);

  fs.unlinkSync(dirModeFile);
  const reverted = runMode([], dirHalf);
  assert.equal(reverted.status, 0);
  assert.match(reverted.stdout.trim(), /^normal \(source: config, set /);

  // 6. resolveProfile precedence: flag > dir > config > default
  fs.writeFileSync(dirModeFile, "half\n", "utf8");
  const cfgPathTmp = path.join(tmpWork, "nx.json");
  assert.deepEqual(
    resolveProfile(["--profile", "normal"], [dirHalf], { cfgFile: cfgPathTmp }).source,
    "flag",
  );
  assert.deepEqual(
    resolveProfile(["--profile=normal"], [dirHalf], { cfgFile: cfgPathTmp }).source,
    "flag",
  );
  const resDir = resolveProfile([], [dirHalf], { cfgFile: cfgPathTmp });
  assert.equal(resDir.profile, "half");
  assert.equal(resDir.source, "dir");

  fs.writeFileSync(cfgPathTmp, JSON.stringify({ profile: "half", profileSetAt: "2026-12-30T00:00:00Z" }), "utf8");
  const dirPlain = path.join(tmpWork, "dir-plain");
  fs.mkdirSync(dirPlain);
  const resCfg = resolveProfile([], [dirPlain], { cfgFile: cfgPathTmp });
  assert.equal(resCfg.profile, "half");
  assert.equal(resCfg.source, "config");
  assert.equal(resCfg.profileSetAt, "2026-12-30T00:00:00Z");

  const resDefault = resolveProfile([], [dirPlain], { cfgFile: path.join(tmpWork, "missing.json") });
  assert.equal(resDefault.profile, "normal");
  assert.equal(resDefault.source, "default");

  // 7. Invalid .dsh-nx-mode fails loudly instead of guessing
  const dirBad = path.join(tmpWork, "dir-bad");
  fs.mkdirSync(dirBad);
  fs.writeFileSync(path.join(dirBad, DIR_MODE_FILE), "full\n", "utf8");
  const badDirCli = runMode([], dirBad);
  assert.equal(badDirCli.status, 2);
  assert.match(badDirCli.stderr, /invalid delivery mode/i);
  assert.throws(() => resolveProfile([], [dirBad], { cfgFile: cfgPathTmp }), /invalid delivery mode/i);

  // 8. Conflicting .dsh-nx-mode values across targets throw
  const dirNormal = path.join(tmpWork, "dir-normal");
  fs.mkdirSync(dirNormal);
  fs.writeFileSync(path.join(dirNormal, DIR_MODE_FILE), "normal\n", "utf8");
  assert.throws(
    () => resolveProfile([], [dirHalf, dirNormal], { cfgFile: cfgPathTmp }),
    /conflicting \.dsh-nx-mode/i,
  );

  console.log("mode: 8 persistence and directory-mode cases behave as intended");
} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true });
  fs.rmSync(tmpWork, { recursive: true, force: true });
}
