// Unit tests for lib/verify.mjs pure comparison & expectation parsing (no NX required).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DIR_MODE_FILE, resolveProfile } from "../lib/mode.mjs";
import { buildVerifyRecord, compare, near, parseExpectations, readVerifyJson } from "../lib/verify.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "bin", "dsh-nx.mjs");

// 1. Volume within tolerance & exact boundary (changing <= to < in near() must fail).
assert.equal(near(100, 100, 0.01), true);
assert.equal(near(101, 100, 0.01), true, "exact upper boundary must pass (<=)");
assert.equal(near(99, 100, 0.01), true, "exact lower boundary must pass (<=)");
assert.equal(near(0.01, 0, 0.01), true, "zero target exact boundary must pass (<=)");

const boundOk = compare({ volume: 101 }, { volume: 100 }, 0.01);
assert.equal(boundOk.ok, true);
assert.equal(boundOk.problems.length, 0);

// 2. Volume outside tolerance.
const volFail = compare({ volume: 102 }, { volume: 100 }, 0.01);
assert.equal(volFail.ok, false);
assert.equal(volFail.problems.length, 1);
assert.match(volFail.problems[0], /volume:/);
assert.match(volFail.problems[0], /±1%/);

// 3. Bbox string parsing & comparison.
const parsed = parseExpectations(["part.prt", "--expect-bbox", "101x50x32", "--expect-bodies", "1", "--tol", "0.5"]);
assert.equal(parsed.part, "part.prt");
assert.deepEqual(parsed.expect.bbox, [101, 50, 32]);
assert.equal(parsed.expect.bodies, 1);
assert.equal(parsed.tol, 0.005);

const parsedUnicode = parseExpectations(["part.prt", "--expect-bbox", "101×50,32"]);
assert.deepEqual(parsedUnicode.expect.bbox, [101, 50, 32]);
assert.throws(() => parseExpectations(["part.prt", "--expect-bbox", "101x50"]), /invalid --expect-bbox/);

const bboxOk = compare({ bbox: [10, 20, 30, 111, 70, 62], bodies: 1 }, parsed.expect, parsed.tol);
assert.equal(bboxOk.ok, true);
const bboxBad = compare({ bbox: [0, 0, 0, 101, 40, 32], bodies: 1 }, parsed.expect, parsed.tol);
assert.equal(bboxBad.ok, false);
assert.match(bboxBad.problems[0], /bbox\[y\]/);

// 4. Bodies mismatch.
const bodiesBad = compare({ bodies: 2 }, { bodies: 1 }, 0.01);
assert.equal(bodiesBad.ok, false);
assert.match(bodiesBad.problems[0], /bodies: got 2, expected 1/);

// 5. Missing measured fields fail cleanly without throwing.
const missing = compare(
  { volume: null, mass: undefined, bbox: null, bodies: 1 },
  { volume: 100, mass: 0.5, bbox: [10, 10, 10] },
  0.01,
);
assert.equal(missing.ok, false);
assert.equal(missing.problems.length, 3);
assert.match(missing.problems[0], /volume: got null/);
assert.match(missing.problems[1], /mass: got undefined/);
assert.match(missing.problems[2], /bbox: NX did not report one/);

// 6. Units (mm vs inch).
const mmRes = compare({ volume: 10, bbox: [0, 0, 0, 10, 2, 1], units: "mm" }, { volume: 12, bbox: [10, 2, 1] }, 0.01);
assert.equal(mmRes.ok, false);
assert.match(mmRes.problems[0], /mm³/);
assert.equal(mmRes.rows[1].unit, " mm");

const inchRes = compare({ volume: 10, bbox: [0, 0, 0, 10, 2, 1], units: "inch" }, { volume: 12, bbox: [10, 2, 1] }, 0.01);
assert.equal(inchRes.ok, false);
assert.match(inchRes.problems[0], /in³/);
assert.equal(inchRes.rows[1].unit, " in");

// 7. Half profile checks + readVerifyJson.
const halfPass = compare(
  { attributes: { 材料: "45", 粗糙度: "Ra 1.6" }, expressions: { fit: "H7/g6" } },
  {},
  0.01,
  { profile: "half" },
);
assert.equal(halfPass.ok, true);

const halfFail = compare(
  { attributes: { NX_MaterialMissingAssignments: "TRUE" }, expressions: {} },
  {},
  0.01,
  { profile: "half" },
);
assert.equal(halfFail.ok, false);
assert.ok(halfFail.problems.some((p) => p.includes("NX_MaterialMissingAssignments=TRUE")));
assert.ok(halfFail.problems.some((p) => p.includes("no Ra value")));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-verify-"));
try {
  const logFile = path.join(tmp, "verify.log");
  fs.writeFileSync(logFile, 'noise\nVERIFY_JSON={"bodies":1,"volume":125000}\n', "utf8");
  assert.deepEqual(readVerifyJson(logFile), { bodies: 1, volume: 125000 });
  assert.equal(readVerifyJson(path.join(tmp, "missing.log")), null);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// 8. profile_source resolution & invalid .dsh-nx-mode rejection for verify.
const tmpVerify = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-verify-mode-"));
try {
  const partFile = path.join(tmpVerify, "sample.prt");
  fs.writeFileSync(partFile, "stub", "utf8");
  const fakeCfg = path.join(tmpVerify, "nx.json");

  assert.equal(resolveProfile([], [partFile], { cfgFile: fakeCfg }).source, "default");
  fs.writeFileSync(fakeCfg, JSON.stringify({ profile: "half" }), "utf8");
  assert.equal(resolveProfile([], [partFile], { cfgFile: fakeCfg }).source, "config");
  fs.writeFileSync(path.join(tmpVerify, DIR_MODE_FILE), "half\n", "utf8");
  const dirMode = resolveProfile([], [partFile], { cfgFile: fakeCfg });
  assert.equal(dirMode.profile, "half");
  assert.equal(dirMode.source, "dir");
  assert.equal(resolveProfile(["--profile", "normal"], [partFile], { cfgFile: fakeCfg }).source, "flag");

  const rec = buildVerifyRecord({
    partPath: partFile,
    options: { profile: "half", tol: 0.01, expect: {} },
    profileSource: "dir",
    report: { bodies: 1 },
    problems: [],
    payload: { seconds: 1.2, log: "log.txt", nx_root: "D:\\UG" },
  });
  assert.equal(rec.profile, "half");
  assert.equal(rec.profile_source, "dir");

  const parsedFlag = parseExpectations([partFile, "--profile", "half"]);
  assert.equal(parsedFlag.profileExplicit, true);
  assert.equal(parsedFlag.profile, "half");
  const parsedNoFlag = parseExpectations([partFile]);
  assert.equal(parsedNoFlag.profileExplicit, false);
  assert.throws(() => parseExpectations([partFile, "--profile", "bogus"]), /unknown --profile/);

  const badFlagVerify = spawnSync(process.execPath, [CLI, "verify", partFile, "--profile", "bogus"], {
    encoding: "utf8",
    env: { ...process.env, USERPROFILE: tmpVerify, HOME: tmpVerify },
  });
  assert.equal(badFlagVerify.status, 2, `invalid --profile must exit 2: ${badFlagVerify.stderr}`);
  assert.match(badFlagVerify.stderr, /unknown --profile/i);

  fs.writeFileSync(path.join(tmpVerify, DIR_MODE_FILE), "bogus\n", "utf8");
  const badVerify = spawnSync(process.execPath, [CLI, "verify", partFile], {
    encoding: "utf8",
    env: { ...process.env, USERPROFILE: tmpVerify, HOME: tmpVerify },
  });
  assert.equal(badVerify.status, 2, `invalid .dsh-nx-mode must exit 2 before NX runs: ${badVerify.stderr}`);
  assert.match(badVerify.stderr, /invalid delivery mode/i);
} finally {
  fs.rmSync(tmpVerify, { recursive: true, force: true });
}

console.log("verify: 8 unit test groups behave as intended");
