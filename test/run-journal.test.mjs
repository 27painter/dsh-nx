// Argument parsing and error hints for `dsh-nx run-journal`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseRunJournalArgs } from "../lib/run-journal.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "bin", "dsh-nx.mjs");

// 1. --cwd is accepted as an alias for --workdir / -w.
for (const flag of ["--cwd", "--workdir", "-w"]) {
  const parsed = parseRunJournalArgs(["x.py", flag, "D:\\out"]);
  assert.equal(parsed.journal, "x.py");
  assert.equal(parsed.options.workdir, "D:\\out");
}

// 2. Close typos (edit distance <= 2) suggest the canonical option.
assert.throws(
  () => parseRunJournalArgs(["x.py", "--cdw", "D:\\out"]),
  /unknown option: --cdw \(did you mean --workdir\?\)/,
);
assert.throws(
  () => parseRunJournalArgs(["x.py", "--wordir", "D:\\out"]),
  /unknown option: --wordir \(did you mean --workdir\?\)/,
);
assert.throws(
  () => parseRunJournalArgs(["x.py", "--timout", "30"]),
  /unknown option: --timout \(did you mean --timeout\?\)/,
);

// 3. Unrelated or short unknown options do not invent a suggestion.
assert.throws(
  () => parseRunJournalArgs(["x.py", "--docker"]),
  /^Error: unknown option: --docker$/,
);
assert.throws(
  () => parseRunJournalArgs(["x.py", "-x"]),
  /^Error: unknown option: -x$/,
);

// 4. End-to-end CLI invocation exits 2 with the hint on stderr.
const cliRes = spawnSync(
  process.execPath,
  [CLI, "run-journal", "x.py", "--cdw", "D:\\out"],
  { encoding: "utf8" },
);
assert.equal(cliRes.status, 2);
assert.match(cliRes.stderr, /unknown option: --cdw \(did you mean --workdir\?\)/);

console.log("run-journal: argument parsing and typo hints behave as intended");
