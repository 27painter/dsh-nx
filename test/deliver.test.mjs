// Delivery contract tests for `dsh-nx deliver` (upstream `cad-deliver-mcp`
// delegation + NX STL extension + missing-package unknown/2 contract).
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DIR_MODE_FILE } from "../lib/mode.mjs";
import { resolveDeliverPython } from "../lib/deliver-upstream.mjs";
import { resolveLayout } from "../lib/paths.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "bin", "dsh-nx.mjs");

const resolvedPy = resolveDeliverPython(resolveLayout());
assert.ok(
  resolvedPy.ok,
  `a Python interpreter with cad-deliver-mcp must be available (${resolvedPy.reason})`,
);
const PY = resolvedPy.executable || resolvedPy.python;

const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-deliver-"));

function childEnv(extraEnv = {}) {
  // Isolate ~/.dsh/nx.json so a host `dsh-nx mode half` setting never leaks into tests.
  return { ...process.env, USERPROFILE: root, HOME: root, ...extraEnv };
}

function deliver(dir, extra = [], extraEnv = {}) {
  const out = path.join(dir, "delivery.json");
  const res = spawnSync(process.execPath, [CLI, "deliver", dir, "--out", out, ...extra], {
    encoding: "utf8",
    env: childEnv(extraEnv),
  });
  let report = null;
  if (fs.existsSync(out)) report = JSON.parse(fs.readFileSync(out, "utf8"));
  return { code: res.status, stdout: res.stdout, stderr: res.stderr, report };
}

function deliverRaw(args, extraEnv = {}) {
  const res = spawnSync(process.execPath, [CLI, "deliver", ...args], {
    encoding: "utf8",
    env: childEnv(extraEnv),
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

function stepFile(target, schema, count, span) {
  const lines = [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION((''),'2;1');",
    "FILE_NAME('part.step','2026-11-18T00:00:00',(''),(''),'','','');",
    `FILE_SCHEMA(('${schema}'));`,
    "ENDSEC;",
    "DATA;",
  ];
  for (let i = 1; i <= count; i++) {
    const t = (i / count) * span;
    lines.push(`#${i}=CARTESIAN_POINT('',(${t.toFixed(3)},${(t / 2).toFixed(3)},0.0));`);
  }
  lines.push("ENDSEC;", "END-ISO-10303-21;", "");
  fs.writeFileSync(target, lines.join("\n"), "utf8");
}

// A binary STL spanning 10 x 4 x 0 mm. Thirty triangles by default.
function stlFile(target, triangles = 30) {
  const buffer = Buffer.alloc(Math.max(1024, 84 + triangles * 50));
  buffer.write("binary STL test", 0, "ascii");
  buffer.writeUInt32LE(triangles, 80);
  if (triangles > 0) {
    const vertices = [
      [0, 0, 0], [10, 0, 0], [10, 4, 0],
      [0, 0, 0], [10, 4, 0], [0, 4, 0],
    ];
    for (let t = 0; t < triangles; t++) {
      const pairOffset = (t % 2) * 3;
      for (let v = 0; v < 3; v++) {
        const vertex = vertices[pairOffset + v];
        const base = 84 + t * 50 + 12 + v * 12;
        buffer.writeFloatLE(vertex[0], base);
        buffer.writeFloatLE(vertex[1], base + 4);
        buffer.writeFloatLE(vertex[2], base + 8);
      }
    }
  }
  fs.writeFileSync(target, buffer);
}

// Valid minimal PDF with xref table and extractable text for PyMuPDF.
function pdfFile(target, widthPt, heightPt) {
  const stream = "BT /F1 12 Tf 20 20 Td (Part Drawing) Tj ET";
  const objs = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt.toFixed(2)} ${heightPt.toFixed(2)}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];
  const pad = "% " + "x".repeat(1100) + "\n";
  let body = "%PDF-1.4\n" + pad;
  const offsets = [];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    body += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  fs.writeFileSync(target, body, "latin1");
}

const BUILD_DXF = String.raw`
import os, sys, ezdxf
base, name, mode = sys.argv[1], sys.argv[2], sys.argv[3]
notes = (
    ["比例 1:2", "材料 45", "φ40H7/g6", "Ra 1.6"]
    if mode == "ok"
    else ["比例 1:2", "材料 40CrMnMoX", "φ40H7/z9", "Ra 2.0"]
)
doc = ezdxf.new("R2018", setup=True)
doc.header["$INSUNITS"] = 4
doc.layers.add("粗实线", lineweight=50)
doc.layers.add("细实线", lineweight=13)
doc.styles.add("GB", font="fangsong.ttf")
msp = doc.modelspace()
msp.add_lwpolyline([(0, 0), (100, 0), (100, 60), (0, 60)], close=True, dxfattribs={"layer": "粗实线"})
msp.add_linear_dim(base=(0, -12), p1=(0, 0), p2=(100, 0)).render()
blk = doc.blocks.new("TITLEBLOCK")
blk.add_lwpolyline([(0, 0), (180, 0), (180, 40), (0, 40)], close=True)
sheet = doc.layouts.get("Layout1")
sheet.dxf.paper_width, sheet.dxf.paper_height = 420, 297
sheet.add_blockref("TITLEBLOCK", (10, 10))
for i, text in enumerate(notes):
    sheet.add_text(text, dxfattribs={"height": 4, "style": "GB"}).set_placement((20, 34 - i * 8))
doc.saveas(os.path.join(base, name))
`;

function buildDxf(dir, filename, mode = "ok") {
  const res = spawnSync(PY, ["-c", BUILD_DXF, dir, filename, mode], { encoding: "utf8" });
  assert.equal(res.status, 0, `ezdxf must build ${filename}:\n${res.stdout}\n${res.stderr}`);
}

function buildCustomDxf(dir, filename, notes) {
  const script = [
    "import json, os, sys, ezdxf",
    "base, name, notes = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])",
    "doc = ezdxf.new('R2018', setup=True)",
    "doc.header['$INSUNITS'] = 4",
    "doc.layers.add('粗实线', lineweight=50)",
    "doc.layers.add('细实线', lineweight=13)",
    "doc.styles.add('GB', font='fangsong.ttf')",
    "msp = doc.modelspace()",
    "msp.add_lwpolyline([(0, 0), (100, 0), (100, 60), (0, 60)], close=True, dxfattribs={'layer': '粗实线'})",
    "msp.add_linear_dim(base=(0, -12), p1=(0, 0), p2=(100, 0)).render()",
    "blk = doc.blocks.new('TITLEBLOCK')",
    "blk.add_lwpolyline([(0, 0), (180, 0), (180, 40), (0, 40)], close=True)",
    "sheet = doc.layouts.get('Layout1')",
    "sheet.dxf.paper_width, sheet.dxf.paper_height = 420, 297",
    "sheet.add_blockref('TITLEBLOCK', (10, 10))",
    "for i, text in enumerate(notes):",
    "    sheet.add_text(text, dxfattribs={'height': 4, 'style': 'GB'}).set_placement((20, 60 - i * 7))",
    "doc.saveas(os.path.join(base, name))",
  ].join("\n");
  fs.mkdirSync(dir, { recursive: true });
  const res = spawnSync(PY, ["-c", script, dir, filename, JSON.stringify(notes)], { encoding: "utf8" });
  assert.equal(res.status, 0, `ezdxf must build ${filename}:\n${res.stdout}\n${res.stderr}`);
}

try {
  // 1. A complete NX delivery (STEP + STL + PDF) passes via upstream + STL extension.
  const good = path.join(root, "good");
  fs.mkdirSync(good);
  stepFile(path.join(good, "part.step"), "AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }", 300, 100);
  stlFile(path.join(good, "part.stl"));
  pdfFile(path.join(good, "part.pdf"), (420 / 25.4) * 72, (297 / 25.4) * 72);
  const goodRun = deliver(good, ["--require", "step,stl,pdf"]);
  assert.equal(goodRun.code, 0, `a complete delivery must pass:\n${goodRun.stdout}${goodRun.stderr}`);
  assert.equal(goodRun.report.verdict, "pass");
  assert.equal(goodRun.report.profile, "normal");
  assert.equal(goodRun.report.counts.failures, 0);
  assert.equal(goodRun.report.counts.blocked, 0);
  assert.equal(goodRun.report.upstream.available, true);
  assert.equal(goodRun.report.upstream.package, "cad-deliver-mcp");
  const goodIds = goodRun.report.files.flatMap((file) => file.checks.map((check) => check.id));
  for (const id of ["step.schema", "step.bbox", "stl.parsed", "stl.triangles", "stl.bbox", "pdf.sheet", "pdf.text"]) {
    assert.ok(goodIds.includes(id), `expected ${id} in ${goodIds}`);
  }
  assert.ok(
    goodRun.report.files.every((file) => file.sha256 && file.sha256.length === 64),
    "every checked file carries a sha256",
  );

  // 2. Wrong schema, no geometry, wrong sheet.
  const bad = path.join(root, "bad");
  fs.mkdirSync(bad);
  stepFile(path.join(bad, "flat.step"), "CONFIG_CONTROL_DESIGN", 40, 0);
  pdfFile(path.join(bad, "letter.pdf"), 8.5 * 72, 11 * 72);
  const badRun = deliver(bad);
  assert.equal(badRun.code, 1, "a delivery with no geometry must fail");
  assert.equal(badRun.report.verdict, "fail");
  const badIds = badRun.report.files.flatMap((file) => file.checks.filter((check) => !check.ok).map((check) => check.id));
  assert.ok(badIds.includes("step.entities"), `expected step.entities in ${badIds}`);
  assert.ok(badIds.includes("step.bbox"), `expected step.bbox in ${badIds}`);
  assert.ok(badIds.includes("pdf.sheet"), `expected pdf.sheet in ${badIds}`);

  // 3. An empty folder must never pass.
  const empty = path.join(root, "empty");
  fs.mkdirSync(empty);
  const emptyRun = deliver(empty);
  assert.equal(emptyRun.code, 1, "an empty folder must fail");
  assert.equal(emptyRun.report.verdict, "fail");

  // 4. --require names a kind that is not there.
  const partial = path.join(root, "partial");
  fs.mkdirSync(partial);
  stepFile(path.join(partial, "part.step"), "AUTOMOTIVE_DESIGN", 200, 50);
  const required = deliver(partial, ["--require", "pdf"]);
  assert.equal(required.code, 1, "--require pdf must fail when there is no PDF");
  assert.deepEqual(required.report.missing, ["pdf"]);

  // 5. Real DXF-only drawing runs full upstream DXF entity checks (no longer blocked).
  const dxfOnly = path.join(root, "dxf-only");
  fs.mkdirSync(dxfOnly);
  buildDxf(dxfOnly, "drawing.dxf", "ok");
  const dxfRun = deliver(dxfOnly, ["--require", "drawing"]);
  assert.equal(dxfRun.code, 0, `valid DXF must pass:\n${dxfRun.stdout}${dxfRun.stderr}`);
  assert.equal(dxfRun.report.verdict, "pass");
  assert.equal(dxfRun.report.counts.blocked, 0);
  const dxfIds = dxfRun.report.files.flatMap((file) => file.checks.map((c) => c.id));
  for (const id of [
    "drawing.dimensions",
    "drawing.entities",
    "drawing.layers",
    "drawing.units",
    "drawing.sheets",
    "drawing.titleblock",
    "drawing.sheet",
    "drawing.scale",
    "drawing.lineweights",
    "drawing.fonts",
    "drawing.dim_overlap",
    "drawing.dim_values",
  ]) {
    assert.ok(dxfIds.includes(id), `expected upstream DXF check ${id} in ${dxfIds}`);
  }

  // 6. STL-only deliveries: valid passes; 0-triangle STL fails stl.triangles.
  const stlOnlyOk = path.join(root, "stl-ok");
  fs.mkdirSync(stlOnlyOk);
  stlFile(path.join(stlOnlyOk, "part.stl"), 30);
  const stlOkRun = deliver(stlOnlyOk, ["--require", "stl"]);
  assert.equal(stlOkRun.code, 0, `STL-only valid delivery must pass:\n${stlOkRun.stdout}${stlOkRun.stderr}`);
  assert.equal(stlOkRun.report.verdict, "pass");
  assert.equal(stlOkRun.report.counts.files, 1);

  const stlOnlyBad = path.join(root, "stl-bad");
  fs.mkdirSync(stlOnlyBad);
  stlFile(path.join(stlOnlyBad, "empty.stl"), 0);
  const stlBadRun = deliver(stlOnlyBad);
  assert.equal(stlBadRun.code, 1, "0-triangle STL must fail");
  assert.equal(stlBadRun.report.verdict, "fail");
  const stlBadIds = stlBadRun.report.files.flatMap((f) => f.checks.filter((c) => !c.ok).map((c) => c.id));
  assert.ok(stlBadIds.includes("stl.triangles"), `expected stl.triangles in ${stlBadIds}`);

  // 7. --profile half runs drawing text standards via upstream AND reminds about verify --profile half.
  const halfOk = deliver(dxfOnly, ["--profile", "half"]);
  assert.equal(halfOk.code, 0, `valid half DXF must pass:\n${halfOk.stdout}${halfOk.stderr}`);
  assert.equal(halfOk.report.verdict, "pass");
  assert.equal(halfOk.report.profile, "half");
  assert.match(halfOk.stdout, /verify --profile half/i);
  const halfOkIds = halfOk.report.files.flatMap((f) => f.checks.map((c) => c.id));
  for (const id of ["standards.material", "standards.fit", "standards.roughness"]) {
    assert.ok(halfOkIds.includes(id), `expected ${id} in ${halfOkIds}`);
  }

  const dxfHalfBad = path.join(root, "dxf-half-bad");
  fs.mkdirSync(dxfHalfBad);
  buildDxf(dxfHalfBad, "bad.dxf", "bad");
  const halfBad = deliver(dxfHalfBad, ["--profile", "half"]);
  assert.equal(halfBad.code, 1, "out-of-table values must fail under --profile half");
  assert.equal(halfBad.report.verdict, "fail");
  const halfBadIds = halfBad.report.files.flatMap((f) => f.checks.filter((c) => !c.ok).map((c) => c.id));
  for (const id of ["standards.material_table", "standards.fit", "standards.roughness"]) {
    assert.ok(halfBadIds.includes(id), `expected ${id} in ${halfBadIds}`);
  }

  // 8. Missing cad-deliver-mcp must exit 2 (unknown) and never fall back silently.
  const noCadVenv = path.join(root, "no-cad-venv");
  const venvCreate = spawnSync(PY, ["-m", "venv", "--without-pip", noCadVenv], { encoding: "utf8" });
  assert.equal(venvCreate.status, 0, `creating disposable venv failed: ${venvCreate.stderr}`);
  const noCadPy = path.join(noCadVenv, "Scripts", "python.exe");
  for (const dir of [good, dxfOnly]) {
    const missingPkg = deliver(dir, [], { NX_DELIVER_PYTHON: noCadPy });
    assert.equal(missingPkg.code, 2, `missing cad-deliver-mcp must exit 2, got ${missingPkg.code}`);
    assert.equal(missingPkg.report.verdict, "unknown");
    assert.equal(missingPkg.report.counts.blocked, 1);
    assert.equal(missingPkg.report.blocked[0].id, "cad_deliver.imported");
    assert.equal(missingPkg.report.upstream.available, false);
    assert.match(`${missingPkg.stdout}\n${missingPkg.stderr}`, /unknown is not a pass|NOT judged/);
  }

  // 9. Unreadable DWG (no converter) returns unknown (exit 2) via upstream.
  const dwgDir = path.join(root, "dwg");
  fs.mkdirSync(dwgDir);
  fs.writeFileSync(
    path.join(dwgDir, "blank.dwg"),
    Buffer.concat([Buffer.from("AC1032", "ascii"), Buffer.alloc(4000, 0)]),
  );
  const dwgRun = deliver(dwgDir, ["--require", "drawing"]);
  assert.equal(dwgRun.code, 2, `unreadable DWG must exit 2 (unknown):\n${dwgRun.stdout}${dwgRun.stderr}`);
  assert.equal(dwgRun.report.verdict, "unknown");
  assert.ok(
    dwgRun.report.blocked.some((b) => b.id === "drawing.entities"),
    `expected drawing.entities in blocked: ${JSON.stringify(dwgRun.report.blocked)}`,
  );

  // 10. Usage and missing-path errors exit 3 (distinct from exit 2 = unknown).
  assert.equal(deliverRaw([]).code, 3, "deliver with no targets must exit 3");
  assert.equal(deliverRaw([path.join(root, "missing-dir")]).code, 3, "missing target must exit 3");
  assert.equal(deliverRaw([good, "--profile", "bogus"]).code, 3, "invalid --profile must exit 3");
  assert.equal(deliverRaw([good, "--profile"]).code, 3, "missing --profile value must exit 3");
  assert.equal(deliverRaw([good, "--bogus"]).code, 3, "unknown option must exit 3");

  // 11. profile_source provenance across default, config, dir (.dsh-nx-mode), and flag (--profile).
  assert.equal(goodRun.report.profile_source, "default");
  const cfgPath = path.join(root, ".dsh", "nx.json");
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify({ profile: "normal" }), "utf8");
  const cfgRun = deliver(good, ["--json"]);
  assert.equal(cfgRun.code, 0, cfgRun.stderr);
  assert.equal(cfgRun.report.profile_source, "config");
  const cfgStdoutJson = JSON.parse(cfgRun.stdout.trim().split(/\r?\n/).pop());
  assert.equal(cfgStdoutJson.profile_source, "config");

  const dirModeHalf = path.join(root, "dir-mode-half");
  buildCustomDxf(dirModeHalf, "half.dxf", ["比例 1:2", "材料：45", "φ40H7/g6", "Ra 1.6"]);
  fs.writeFileSync(path.join(dirModeHalf, DIR_MODE_FILE), "half\n", "utf8");
  const dirRun = deliver(dirModeHalf, ["--json"]);
  assert.equal(dirRun.code, 0, `dir .dsh-nx-mode=half must pass:\n${dirRun.stdout}${dirRun.stderr}`);
  assert.equal(dirRun.report.profile, "half");
  assert.equal(dirRun.report.profile_source, "dir");
  const dirStdoutJson = JSON.parse(dirRun.stdout.trim().split(/\r?\n/).pop());
  assert.equal(dirStdoutJson.profile_source, "dir");

  const flagRun = deliver(dirModeHalf, ["--profile", "normal", "--json"]);
  assert.equal(flagRun.code, 0, flagRun.stderr);
  assert.equal(flagRun.report.profile, "normal");
  assert.equal(flagRun.report.profile_source, "flag");
  const flagStdoutJson = JSON.parse(flagRun.stdout.trim().split(/\r?\n/).pop());
  assert.equal(flagStdoutJson.profile_source, "flag");

  const dirModeBad = path.join(root, "dir-mode-bad");
  fs.mkdirSync(dirModeBad);
  fs.writeFileSync(path.join(dirModeBad, DIR_MODE_FILE), "full\n", "utf8");
  stepFile(path.join(dirModeBad, "part.step"), "AUTOMOTIVE_DESIGN", 300, 100);
  const badDirRun = deliver(dirModeBad);
  assert.equal(badDirRun.code, 3, "invalid .dsh-nx-mode must exit 3");
  assert.equal(badDirRun.report, null, "invalid .dsh-nx-mode must not write delivery.json");
  assert.match(badDirRun.stderr, /invalid delivery mode/i);

  const dirModeNormal = path.join(root, "dir-mode-normal");
  fs.mkdirSync(dirModeNormal);
  fs.writeFileSync(path.join(dirModeNormal, DIR_MODE_FILE), "normal\n", "utf8");
  stepFile(path.join(dirModeNormal, "part.step"), "AUTOMOTIVE_DESIGN", 300, 100);
  const conflictRun = deliverRaw([dirModeHalf, dirModeNormal]);
  assert.equal(conflictRun.code, 3, "conflicting .dsh-nx-mode across targets must exit 3");
  assert.match(conflictRun.stderr, /conflicting \.dsh-nx-mode/i);

  assert.match(goodRun.stdout, /0 blocked\)/, "deliver summary must report blocked count, not 'not checked'");
  assert.match(goodRun.stdout, /^not checked:/m, "non-quiet deliver must list not_checked items");
  assert.match(dirRun.stdout, /0 blocked\)/, "half deliver summary must report blocked count, not 'not checked'");
  assert.match(dirRun.stdout, /^not checked:/m, "non-quiet half deliver must list not_checked items");
  fs.rmSync(cfgPath, { force: true });

  // 12. cad-deliver-mcp 1.7.1 pin alignment, field-based material extraction, optional declarations, and not_checked.
  assert.equal(goodRun.report.upstream.pinned, "1.7.1");
  assert.equal(goodRun.report.upstream.version, "1.7.1");
  assert.ok(
    Array.isArray(goodRun.report.not_checked) && goodRun.report.not_checked.length > 0,
    `normal mode must populate not_checked, got ${JSON.stringify(goodRun.report.not_checked)}`,
  );

  const q345Dir = path.join(root, "dxf-120-q345");
  buildCustomDxf(q345Dir, "q345.dxf", ["比例 1:2", "材料：Q345", "数量 20 件", "Ra 1.6"]);
  const q345Run = deliver(q345Dir, ["--profile", "half"]);
  assert.equal(q345Run.code, 1);
  const q345Fail = q345Run.report.files.flatMap((f) => f.checks.filter((c) => !c.ok).map((c) => c.id));
  assert.ok(q345Fail.includes("standards.material_table"), `expected material_table fail, got ${q345Fail}`);
  assert.ok(q345Fail.includes("standards.material"), `expected material fail, got ${q345Fail}`);

  const noMatDir = path.join(root, "dxf-120-nomat");
  buildCustomDxf(noMatDir, "nomat.dxf", ["比例 1:45", "总长45 宽20", "Ra 1.6"]);
  const noMatRun = deliver(noMatDir, ["--profile", "half"]);
  assert.equal(noMatRun.code, 1);
  const noMatFail = noMatRun.report.files.flatMap((f) => f.checks.filter((c) => !c.ok).map((c) => c.id));
  assert.ok(noMatFail.includes("standards.material"), `expected material fail, got ${noMatFail}`);

  const optOkDir = path.join(root, "dxf-120-opt-ok");
  buildCustomDxf(optOkDir, "ok.dxf", [
    "比例 1:2",
    "材料：45",
    "Ra 1.6",
    "φ40H7",
    "热处理：淬火+回火",
    "表面处理：发黑",
    "GB/T 1804-m",
  ]);
  const optOkRun = deliver(optOkDir, ["--profile", "half"]);
  assert.equal(optOkRun.code, 0, `valid 1.7.1 optional declarations must pass:\n${optOkRun.stdout}${optOkRun.stderr}`);

  console.log("deliver: 12 test groups behave as intended");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
