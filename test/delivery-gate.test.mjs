// Static assertions ensuring the delivery-gate skill patch, README notes,
// package.json scripts.test, and CI workflow stay aligned.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const patcher = read("patches/nxopen-journal/apply_patches.py");
const readmeZh = read("README.zh.md");
const readmeEn = read("README.md");
const pkg = JSON.parse(read("package.json"));
const checkYml = read(".github/workflows/check.yml");

// 1. Patch #6 enforces verify/deliver and exit-2 != pass discipline.
for (const token of [
  '"id": "nxopen-delivery-gate"',
  "dsh-nx verify",
  "dsh-nx deliver",
  "退出码 2",
  "不得当 pass",
]) {
  assert.ok(patcher.includes(token), `apply_patches.py missing delivery-gate token: ${token}`);
}

// 2. READMEs document that the patched skill enforces the gate.
assert.ok(readmeZh.includes("技能已内置该纪律"), "README.zh.md missing '技能已内置该纪律'");
assert.ok(
  readmeEn.includes("The patched skill enforces this gate"),
  "README.md missing English delivery-gate sentence",
);

// 3. Every test/*.test.mjs is wired into package.json scripts.test and CI.
const testFiles = fs
  .readdirSync(here)
  .filter((name) => name.endsWith(".test.mjs"))
  .sort();
for (const file of testFiles) {
  assert.ok(pkg.scripts.test.includes(`test/${file}`), `package.json scripts.test missing test/${file}`);
  assert.ok(checkYml.includes(`test/${file}`), `.github/workflows/check.yml missing test/${file}`);
}

console.log("delivery-gate: patcher, README, package.json, and CI stay aligned");
