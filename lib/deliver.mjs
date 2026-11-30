// Check what a job left behind, without starting NX.
//
// `verify` opens the .prt inside NX, which is the only way to measure a native
// NX part. For exchange files and drawings (STEP, PDF, DXF, DWG, model presence,
// review reports), `deliver` delegates to the pinned `cad-deliver-mcp` CLI and
// merges NX's own STL geometry checks as an extension. Never silently falls back
// when `cad-deliver-mcp` is missing: returns verdict "unknown" (exit 2).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { readCadDeliverPin, resolveDeliverPython, runUpstreamDeliver } from "./deliver-upstream.mjs";
import { exists, resolveLayout } from "./paths.mjs";

const PROFILE_CHOICES = new Set(["normal", "half", "LEGACY_COMPAT", "GB_T_TIER1", "GEOMETRY_ONLY"]);
const MIN_STL_BYTES = 1024;
const HALF_NOT_CHECKED = ["审签（设计/校对/审核/批准）", "尺寸链闭合", "零件可加工性"];

function say(msg) {
  process.stderr.write(`[dsh-nx] ${msg}\n`);
}

function check(id, ok, detail, severity = "error") {
  return { id, ok: Boolean(ok), detail, severity };
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function checkStl(bytes) {
  const ascii = bytes.subarray(0, 5).toString("ascii").toLowerCase() === "solid";
  let triangles = 0;
  const xs = [];
  const ys = [];
  const zs = [];
  if (ascii) {
    const text = bytes.toString("utf8");
    triangles = (text.match(/facet\s+normal/gi) || []).length;
    for (const match of text.matchAll(/vertex\s+([-0-9.eE+]+)\s+([-0-9.eE+]+)\s+([-0-9.eE+]+)/g)) {
      xs.push(Number(match[1]));
      ys.push(Number(match[2]));
      zs.push(Number(match[3]));
    }
  } else if (bytes.length >= 84) {
    triangles = bytes.readUInt32LE(80);
    const stride = 50;
    for (let offset = 84, i = 0; i < triangles && offset + stride <= bytes.length; i++, offset += stride) {
      for (let v = 0; v < 3; v++) {
        xs.push(bytes.readFloatLE(offset + 12 + v * 12));
        ys.push(bytes.readFloatLE(offset + 16 + v * 12));
        zs.push(bytes.readFloatLE(offset + 20 + v * 12));
      }
    }
  }
  const checks = [
    check("stl.parsed", true, ascii ? "ASCII STL" : "binary STL"),
    check("stl.triangles", triangles > 0, `${triangles} triangle(s)`),
  ];
  if (xs.length) {
    const sizes = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)];
    const degenerate = Math.max(...sizes) <= 1e-6;
    checks.push(check("stl.bbox", !degenerate, degenerate ? "all vertices coincide" : `bounding box ${sizes.map((n) => n.toFixed(2)).join(" x ")}`));
  }
  return checks;
}

function walkStl(dir, out) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) walkStl(full, out);
    else if (item.isFile() && path.extname(item.name).toLowerCase() === ".stl") out.push(path.resolve(full));
  }
}

function collectStlFiles(targets) {
  const stls = [];
  for (const target of targets) {
    if (!exists(target)) throw new Error(`nothing at ${target}`);
    const stat = fs.statSync(target);
    if (stat.isDirectory()) walkStl(target, stls);
    else if (stat.isFile() && path.extname(target).toLowerCase() === ".stl") stls.push(path.resolve(target));
  }
  return [...new Set(stls)].sort();
}

function buildStlEntry(file) {
  const bytes = fs.readFileSync(file);
  const checks = [check("file.size", bytes.length >= MIN_STL_BYTES, `${bytes.length} bytes (minimum ${MIN_STL_BYTES})`)];
  try {
    checks.push(...checkStl(bytes));
  } catch (err) {
    checks.push(check("check.crashed", false, err.message));
  }
  return {
    path: path.resolve(file),
    kind: "stl",
    bytes: bytes.length,
    sha256: sha256(bytes),
    checks,
  };
}

function writeJson(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function formatRuleMark(rule) {
  if (rule.applicable === false) return "skip";
  if (rule.ok) return "ok  ";
  if (rule.severity === "blocked") return "BLOCK";
  if (rule.severity === "warning") return "warn";
  return "FAIL";
}

function formatCheckMark(item) {
  if (item.ok) return "ok  ";
  if (item.severity === "blocked") return "BLOCK";
  if (item.severity === "warning") return "warn";
  return "FAIL";
}

export function deliver(argv) {
  const targets = [];
  let out = null;
  let require = [];
  let json = false;
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
<<<<<<< HEAD
    if (arg === "--out") out = argv[++i];
    else if (arg === "--require") require = String(argv[++i]).split(",").map((s) => s.trim()).filter(Boolean);
    else if (arg === "--json") json = true;
=======
    const readValue = (flag) => {
      if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
      if (i + 1 >= argv.length) {
        say(`${flag} needs a value`);
        return null;
      }
      return argv[++i];
    };
    if (arg === "--out" || arg.startsWith("--out=")) {
      const value = readValue("--out");
      if (value === null) return 3;
      out = value;
    } else if (arg === "--require" || arg.startsWith("--require=")) {
      const value = readValue("--require");
      if (value === null) return 3;
      require = String(value).split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--profile" || arg.startsWith("--profile=")) {
      const value = readValue("--profile");
      if (value === null) return 3;
      if (!PROFILE_CHOICES.has(value)) {
        say(`unknown --profile ${JSON.stringify(value)}; choose from ${[...PROFILE_CHOICES].join(", ")}`);
        return 3;
      }
      profile = value;
    } else if (arg === "--json") json = true;
>>>>>>> a55c548 (Delegate deliver to cad-deliver-mcp with STL extension and unify half docs)
    else if (arg === "--quiet") quiet = true;
    else targets.push(arg);
  }
  if (!targets.length) {
    say("deliver needs a folder or file");
    return 2;
  }

  let stlFiles;
  try {
    stlFiles = collectStlFiles(targets);
  } catch (err) {
    say(err.message);
    return 2;
  }

<<<<<<< HEAD
  const entries = [];
  for (const file of files) {
    const kind = classify(file);
    if (!kind) continue;
    const bytes = fs.readFileSync(file);
    const checks = [check("file.size", bytes.length >= (MIN_BYTES[kind] || 1), `${bytes.length} bytes`)];
    try {
      if (kind === "step") checks.push(...checkStep(file, bytes));
      else if (kind === "stl") checks.push(...checkStl(file, bytes));
      else if (kind === "pdf") checks.push(...checkPdf(file, bytes));
      else if (kind === "part") checks.push(...checkPart(file, bytes));
      else checks.push(check("drawing.unchecked", false, "DXF needs ezdxf; not checked here", "warning"));
    } catch (err) {
      checks.push(check("check.crashed", false, err.message));
=======
  const resolvedTargets = targets.map((t) => path.resolve(t));
  const target = out ? path.resolve(out) : path.join(path.dirname(resolvedTargets[0]), "delivery.json");
  const pin = readCadDeliverPin();
  const resolved = resolveDeliverPython(resolveLayout());

  if (!resolved.ok) {
    const record = {
      generated: new Date().toISOString(),
      profile,
      targets: resolvedTargets,
      verdict: "unknown",
      required: require,
      missing: [],
      not_checked: profile === "half" ? HALF_NOT_CHECKED : [],
      counts: { files: 0, failures: 0, warnings: 0, blocked: 1 },
      blocked: [
        {
          path: "",
          id: "cad_deliver.imported",
          detail: `the delivery check could not run (${resolved.reason}); install with: ${pin.installCommand} (or set NX_DELIVER_PYTHON)`,
        },
      ],
      rules: [],
      upstream: {
        available: false,
        package: pin.packageName,
        pinned: pin.version,
        version: null,
        python: resolved.python,
        source: resolved.source,
        tried: resolved.tried,
        error: resolved.reason,
      },
      files: [],
    };
    writeJson(target, record);
    say(`cad-deliver-mcp is not installed, so the delivery was NOT judged. Install it with: ${pin.installCommand} (or set NX_DELIVER_PYTHON)`);
    console.log(`verdict: unknown  (0 failure(s), 0 warning(s), 1 not checked)  -> ${target}`);
    if (!quiet) {
      console.log("unknown is not a pass: cad-deliver-mcp is missing, so the delivery was NOT judged.");
>>>>>>> a55c548 (Delegate deliver to cad-deliver-mcp with STL extension and unify half docs)
    }
    if (json) console.log(JSON.stringify(record));
    return 2;
  }

  const upstreamRun = runUpstreamDeliver({ python: resolved.python, targets: resolvedTargets, profile });
  if (!upstreamRun.ok) {
    const record = {
      generated: new Date().toISOString(),
      profile,
      targets: resolvedTargets,
      verdict: "unknown",
      required: require,
      missing: [],
      not_checked: profile === "half" ? HALF_NOT_CHECKED : [],
      counts: { files: 0, failures: 0, warnings: 0, blocked: 1 },
      blocked: [
        {
          path: "",
          id: "cad_deliver.failed",
          detail: `cad_deliver.cli could not produce a report: ${upstreamRun.error}`,
        },
      ],
      rules: [],
      upstream: {
        available: true,
        package: pin.packageName,
        pinned: pin.version,
        version: resolved.version || null,
        python: resolved.python,
        source: resolved.source,
        exit_code: upstreamRun.exitCode,
        error: upstreamRun.error,
      },
      files: [],
    };
    writeJson(target, record);
    say(`cad_deliver.cli failed to produce a report (${upstreamRun.error}); the delivery was NOT judged`);
    console.log(`verdict: unknown  (0 failure(s), 0 warning(s), 1 not checked)  -> ${target}`);
    if (!quiet) {
      console.log("unknown is not a pass: cad_deliver.cli could not complete, so the delivery was NOT judged.");
    }
    if (json) console.log(JSON.stringify(record));
    return 2;
  }

  const upstreamReport = upstreamRun.report || {};
  const upstreamEntries = (upstreamReport.files || []).filter((entry) => entry && entry.kind !== "other");
  const upstreamRules = upstreamReport.rules || [];
  const stlEntries = stlFiles.map(buildStlEntry);

  const byPath = new Map();
  for (const entry of [...upstreamEntries, ...stlEntries]) {
    byPath.set(path.resolve(entry.path), { ...entry, path: path.resolve(entry.path) });
  }
  const entries = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));

  const present = new Set(entries.map((entry) => entry.kind));
  if (entries.some((entry) => entry.kind === "model" && entry.path.toLowerCase().endsWith(".prt"))) {
    present.add("part");
  }
  const missing = require.filter((kind) => !present.has(kind));

  const failures = [];
  const warnings = [];
<<<<<<< HEAD
=======
  const blocked = [];

  let upstreamFailuresCount = 0;
  for (const entry of upstreamEntries) {
    for (const item of entry.checks || []) {
      if (!item.ok && item.severity !== "warning" && item.severity !== "blocked") upstreamFailuresCount += 1;
    }
  }
  for (const rule of upstreamRules) {
    if (rule.applicable !== false && !rule.ok && rule.severity !== "warning" && rule.severity !== "blocked") {
      upstreamFailuresCount += 1;
    }
  }

>>>>>>> a55c548 (Delegate deliver to cad-deliver-mcp with STL extension and unify half docs)
  for (const entry of entries) {
    for (const item of entry.checks || []) {
      if (item.ok) continue;
      (item.severity === "warning" ? warnings : failures).push({ path: entry.path, ...item });
    }
  }
  for (const rule of upstreamRules) {
    if (rule.applicable === false || rule.ok) continue;
    const id = rule.code || rule.rule || "rule";
    const loc = rule.file || "(rule)";
    if (rule.severity === "blocked") blocked.push({ path: loc, id, detail: rule.detail });
    else (rule.severity === "warning" ? warnings : failures).push({ path: loc, id, detail: rule.detail, severity: "error" });
  }

  for (const kind of missing) failures.push({ path: "(delivery)", id: `required.${kind}`, detail: `no ${kind} in the delivery`, severity: "error" });
  if (!entries.length) failures.push({ path: "(delivery)", id: "delivery.empty", detail: "no drawing, PDF, STEP, STL, model or review report in the target", severity: "error" });

  if (upstreamEntries.length > 0 && upstreamReport.verdict === "fail" && upstreamFailuresCount === 0) {
    failures.push({
      path: "(upstream)",
      id: "upstream.crashed",
      detail: "cad-deliver-mcp reported a crash while checking a file",
      severity: "error",
    });
  }
  if (upstreamEntries.length > 0 && upstreamReport.verdict === "unknown" && blocked.length === 0) {
    blocked.push({
      path: "(upstream)",
      id: "rules.not_applicable",
      detail: "cad-deliver-mcp returned unknown (critical rules not applicable)",
    });
  }

  const verdict = failures.length ? "fail" : "pass";
  const record = {
    generated: new Date().toISOString(),
<<<<<<< HEAD
    targets: targets.map((t) => path.resolve(t)),
    verdict,
    required: require,
    missing,
    counts: { files: entries.length, failures: failures.length, warnings: warnings.length },
=======
    profile,
    targets: resolvedTargets,
    verdict,
    required: require,
    missing,
    not_checked: upstreamReport.not_checked || (profile === "half" ? HALF_NOT_CHECKED : []),
    counts: {
      files: entries.length,
      failures: failures.length,
      warnings: warnings.length,
      blocked: blocked.length,
    },
    blocked,
    rules: upstreamRules,
    upstream: {
      available: true,
      package: pin.packageName,
      pinned: pin.version,
      version: resolved.version || null,
      python: resolved.python,
      source: resolved.source,
      rule_profile: upstreamReport.rule_profile || null,
      delivery_mode: upstreamReport.delivery_mode || (profile === "half" ? "half" : "normal"),
      exit_code: upstreamRun.exitCode,
    },
>>>>>>> a55c548 (Delegate deliver to cad-deliver-mcp with STL extension and unify half docs)
    files: entries,
  };
  writeJson(target, record);

  if (!quiet) {
    const rulesByFile = new Map();
    for (const rule of upstreamRules) {
      const key = rule.file || "";
      if (!rulesByFile.has(key)) rulesByFile.set(key, []);
      rulesByFile.get(key).push(rule);
    }
    for (const entry of entries) {
      console.log(`${entry.kind.padEnd(7)} ${path.basename(entry.path)}  ${entry.bytes} B`);
<<<<<<< HEAD
      for (const item of entry.checks) {
        const mark = item.ok ? "ok  " : item.severity === "warning" ? "warn" : "FAIL";
        console.log(`  ${mark} ${item.id.padEnd(18)} ${item.detail}`);
=======
      for (const item of entry.checks || []) {
        console.log(`  ${formatCheckMark(item)} ${item.id.padEnd(22)} ${item.detail}`);
      }
      for (const rule of rulesByFile.get(path.basename(entry.path)) || []) {
        console.log(`  ${formatRuleMark(rule)} ${String(rule.code || rule.rule).padEnd(22)} ${rule.detail}`);
>>>>>>> a55c548 (Delegate deliver to cad-deliver-mcp with STL extension and unify half docs)
      }
    }
    if (missing.length) console.log(`\nmissing: ${missing.join(", ")}`);
  }
<<<<<<< HEAD
  console.log(`verdict: ${verdict}  (${failures.length} failure(s), ${warnings.length} warning(s))  -> ${target}`);
=======

  if (profile === "half") {
    console.log("profile: half  (drawing text checked via cad-deliver-mcp; .prt attributes/expressions require `dsh-nx verify --profile half`)");
  } else {
    console.log(`profile: ${profile}`);
  }
  console.log(`verdict: ${verdict}  (${failures.length} failure(s), ${warnings.length} warning(s), ${blocked.length} not checked)  -> ${target}`);
  if (verdict === "unknown" && !quiet) {
    console.log("unknown is not a pass: at least one file or check could not be judged, so the delivery was not fully examined.");
  }
>>>>>>> a55c548 (Delegate deliver to cad-deliver-mcp with STL extension and unify half docs)
  if (json) console.log(JSON.stringify(record));
  return failures.length ? 1 : 0;
}
