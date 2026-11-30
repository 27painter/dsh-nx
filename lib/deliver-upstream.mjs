// Locate the pinned `cad-deliver-mcp` Python interpreter and run its CLI.
//
// `dsh-nx deliver` delegates STEP/PDF/DXF/DWG/model/review-report verification
// to `cad-deliver-mcp` so the two CAD bundles share one judgement engine, while
// adding STL geometry checks as an NX-specific extension.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runCapturedSync } from "./capture.mjs";
import { exists } from "./paths.mjs";

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

const PROBE_CODE =
  "import cad_deliver, sys; " +
  "print('CAD_DELIVER_OK=' + str(getattr(cad_deliver, '__version__', '')) + '|' + sys.executable)";

export function readCadDeliverPin() {
  let pkg = "cad-deliver-mcp";
  let version = "1.0.1";
  let extras = "";
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(LIB_DIR, "upstream.json"), "utf8"));
    const pin = raw && raw.cadDeliver;
    if (pin) {
      pkg = pin.package || pkg;
      version = pin.version || version;
      extras = pin.extras || "";
    }
  } catch {
    // fall back to pinned defaults
  }
  const spec = extras ? `${pkg}[${extras}]==${version}` : `${pkg}==${version}`;
  return {
    packageName: pkg,
    version,
    extras,
    spec,
    installCommand: `pip install ${spec}`,
  };
}

function probeInterpreter(pythonCmd) {
  const res = runCapturedSync(pythonCmd, ["-c", PROBE_CODE], { timeout: 10000 });
  if (res.error) {
    return { ok: false, error: res.error.code || res.error.message || "could not start python" };
  }
  if (res.status !== 0) {
    const firstLine = (res.stdout || "").trim().split(/\r?\n/).pop() || "";
    return {
      ok: false,
      error: firstLine ? `exit ${res.status}: ${firstLine}` : `exit ${res.status}`,
    };
  }
  const lines = (res.stdout || "").split(/\r?\n/).map((line) => line.trim());
  const hit = lines.find((line) => line.startsWith("CAD_DELIVER_OK="));
  if (!hit) {
    return { ok: false, error: "probe did not report CAD_DELIVER_OK" };
  }
  const payload = hit.slice("CAD_DELIVER_OK=".length);
  const sep = payload.indexOf("|");
  const version = sep >= 0 ? payload.slice(0, sep) : payload;
  const executable = sep >= 0 ? payload.slice(sep + 1) : pythonCmd;
  return { ok: true, version: version || null, executable };
}

// Search order: NX_DELIVER_PYTHON -> venv-solidworks -> venv-nx -> python.
// An explicit NX_DELIVER_PYTHON never falls through to other interpreters.
export function resolveDeliverPython(layout) {
  const explicit = process.env.NX_DELIVER_PYTHON;
  if (explicit) {
    const probe = probeInterpreter(explicit);
    if (probe.ok) {
      return {
        ok: true,
        python: explicit,
        source: "NX_DELIVER_PYTHON",
        version: probe.version,
        executable: probe.executable,
        tried: [explicit],
      };
    }
    return {
      ok: false,
      python: explicit,
      source: "NX_DELIVER_PYTHON",
      version: null,
      tried: [explicit],
      reason: `NX_DELIVER_PYTHON (${explicit}) could not import cad_deliver: ${probe.error}`,
    };
  }

  const baseDir = (layout && layout.baseDir) || "";
  const candidates = [];
  if (baseDir) {
    candidates.push({
      label: "venv-solidworks",
      cmd: path.join(baseDir, "venv-solidworks", "Scripts", "python.exe"),
      requireFile: true,
    });
    candidates.push({
      label: "venv-nx",
      cmd: path.join(baseDir, "venv-nx", "Scripts", "python.exe"),
      requireFile: true,
    });
  }
  candidates.push({
    label: "python",
    cmd: "python",
    requireFile: false,
  });

  const tried = [];
  for (const candidate of candidates) {
    if (candidate.requireFile && !exists(candidate.cmd)) continue;
    tried.push(candidate.cmd);
    const probe = probeInterpreter(candidate.cmd);
    if (probe.ok) {
      return {
        ok: true,
        python: candidate.cmd,
        source: candidate.label,
        version: probe.version,
        executable: probe.executable,
        tried,
      };
    }
  }

  return {
    ok: false,
    python: null,
    source: null,
    version: null,
    tried,
    reason: "cad-deliver-mcp is not installed in any candidate Python environment",
  };
}

export function runUpstreamDeliver({ python, targets, profile }) {
  const tmpOut = path.join(
    os.tmpdir(),
    `dsh-nx-upstream-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
  );
  const args = ["-m", "cad_deliver.cli", ...targets, "--profile", profile, "--out", tmpOut, "--quiet"];
  const res = runCapturedSync(python, args, { timeout: 120000 });
  try {
    if (res.error) {
      return {
        ok: false,
        exitCode: res.status,
        error: res.error.code || res.error.message || "failed to run cad_deliver.cli",
        output: res.stdout,
      };
    }
    if (!fs.existsSync(tmpOut)) {
      const detail = (res.stdout || "").trim() || `cad_deliver.cli exited ${res.status} without writing a report`;
      return {
        ok: false,
        exitCode: res.status,
        error: detail,
        output: res.stdout,
      };
    }
    const report = JSON.parse(fs.readFileSync(tmpOut, "utf8"));
    return {
      ok: true,
      exitCode: res.status,
      report,
      output: res.stdout,
    };
  } catch (err) {
    return {
      ok: false,
      exitCode: res.status,
      error: `could not read cad_deliver report: ${err.message}`,
      output: res.stdout,
    };
  } finally {
    try {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {
      // ignore temp cleanup error
    }
  }
}
