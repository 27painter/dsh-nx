// Refuse to pass tests or publish if any tracked/workspace text file holds
// unresolved git merge conflict markers.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".nx-profile", ".nx-tmp"]);
const MARKER_RE = new RegExp("^(<{7}|={7}$|>{7})", "m");

function walk(dir, hits) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, hits);
    } else if (entry.isFile()) {
      const buf = fs.readFileSync(full);
      if (buf.includes(0)) continue;
      const text = buf.toString("utf8");
      const lines = text.split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx += 1) {
        if (MARKER_RE.test(lines[idx])) {
          hits.push(`${path.relative(ROOT, full)}:${idx + 1}: ${lines[idx].slice(0, 40)}`);
        }
      }
    }
  }
}

const hits = [];
walk(ROOT, hits);
assert.equal(hits.length, 0, `unresolved merge conflict markers found:\n${hits.join("\n")}`);
console.log("no-conflicts: 0 merge conflict markers in workspace");
