// Opt-in Windows integration test. Requires a licensed NX installation.
// Run with node test/nx-roundtrip.mjs after setting NX_HOME.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-roundtrip-"));
const part = path.join(dir, "quickcheck.prt");

function run(args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, ["bin/dsh-nx.mjs", ...args, "--json"], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedStatus, result.stdout);
  return JSON.parse(result.stdout.trim().split("\n").pop());
}

console.log("NX test workspace:", dir);
const build = run(["run-journal", "examples/quickcheck.py", "-w", dir, "--expect", "QUICKCHECK_OK", "--quiet"]);
assert.equal(build.verdict, "ok");
assert.ok(fs.statSync(part).size > 0);
console.log("Created cube with", build.nx_root);

// A fresh NX process must measure the saved part, not the in-memory body.
const check = run(["verify", part, "--profile", "normal", "--expect-bodies", "1", "--expect-volume", "125000",
  "--expect-bbox", "50x50x50", "--tol", "0.01"]);
assert.equal(check.verdict, "pass");
assert.equal(check.measured.bodies, 1);
assert.ok(Number.isFinite(check.measured.volume));
console.log("Reopened cube:", check.measured.volume, "mm^3", check.measured.bbox);

// A license or launch failure must not satisfy this negative control.
const journal = path.join(dir, "intentional_failure.py");
fs.writeFileSync(journal, 'import sys\nprint("NX_PYTHON=" + sys.version.split()[0])\nraise RuntimeError("NX_ROUNDTRIP_EXCEPTION")\n');
const failure = run(["run-journal", journal, "-w", dir, "--quiet"], 1);
assert.equal(failure.verdict, "fail");
assert.equal(failure.timed_out, false);
assert.match(failure.reasons.join(" "), /uncaught exception|traceback/i);
const log = fs.readFileSync(failure.log, "utf8");
assert.match(log, /RuntimeError: NX_ROUNDTRIP_EXCEPTION/);
console.log(log.match(/NX_PYTHON=\S+/)?.[0], failure.reasons);
fs.rmSync(dir, { recursive: true, force: true });
console.log("NX round trip passed");
