// Static assertions ensuring external-library priority rules stay aligned
// across README.md, README.zh.md, docs/delivery.md, and apply_patches.py.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const readmeZh = read("README.zh.md");
const readmeEn = read("README.md");
const deliveryDoc = read("docs/delivery.md");
const patcher = read("patches/nxopen-journal/apply_patches.py");

// 1. READMEs carry the external-library coexistence section.
assert.ok(
  readmeZh.includes("## 和外部库怎么配合"),
  "README.zh.md missing '## 和外部库怎么配合'",
);
assert.ok(
  readmeEn.includes("## Working with external standard-part libraries"),
  "README.md missing '## Working with external standard-part libraries'",
);

// 2. docs/delivery.md documents external-part boundaries.
for (const token of ["外部库件", "NX_Material=Steel", "国标身份"]) {
  assert.ok(
    deliveryDoc.includes(token),
    `docs/delivery.md missing external-part boundary token: ${token}`,
  );
}

// 3. apply_patches.py defines nxopen-external-library and avoids hardcoded NX paths.
assert.ok(
  patcher.includes('"id": "nxopen-external-library"'),
  "apply_patches.py missing nxopen-external-library patch",
);
assert.ok(patcher.includes("%NX_HOME%"), "apply_patches.py must use %NX_HOME%");
assert.ok(
  !patcher.includes("D:\\\\UG NX2406") && !patcher.includes("D:\\UG NX2406"),
  "apply_patches.py must not hardcode D:\\UG NX2406",
);

// 4. Cross-referenced keywords appear across all three surfaces.
for (const [label, text] of [
  ["README.zh.md", readmeZh],
  ["README.md", readmeEn],
  ["docs/delivery.md", deliveryDoc],
  ["apply_patches.py", patcher],
]) {
  for (const kw of ["Reuse Examples", "AddComponent", "verify"]) {
    assert.ok(text.includes(kw), `${label} missing cross-reference keyword: ${kw}`);
  }
}

// 5. Never mislabel the bundled sample library as a full GB library.
assert.ok(!readmeZh.includes("完整国标库"), "README.zh.md must not claim a full GB library");
assert.ok(!readmeEn.includes("完整国标库"), "README.md must not claim a full GB library");

console.log("external-library: README, docs/delivery.md, and patcher stay aligned");
