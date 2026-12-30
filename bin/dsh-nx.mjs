#!/usr/bin/env node
// dsh-nx: install / doctor / where / serve for Siemens NX.
//
// NX 12, 2406, 2506 and 2512 all work: the bridge is written for the oldest
// interpreter (NX 12's CPython 3.6.1) and shims forward, so a newer build runs
// the same code with the shims inert. What differs per release is the
// interpreter NX embeds -- 3.6 / 3.10 / 3.12 -- which is what `doctor` reports.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PKG, PKG_ROOT, exists, resolveLayout, configPath } from "../lib/paths.mjs";
import { explainMissingNx, probeNxResult, resolveNxRoot } from "../lib/nx-root.mjs";
import { parseRunJournalArgs, runJournal } from "../lib/run-journal.mjs";
import { verifyPart } from "../lib/verify.mjs";
import { deliver } from "../lib/deliver.mjs";
import { readCadDeliverPin, resolveDeliverPython } from "../lib/deliver-upstream.mjs";
import { DIR_MODE_FILE, readDirModeFile, readGlobalMode } from "../lib/mode.mjs";

const LOG = "[dsh-nx]";
const say = (m) => console.error(`${LOG} ${m}`);

const NXSRC = path.join(PKG_ROOT, "nxsrc");
const JOURNAL = path.join(NXSRC, "bridge_journal.py");
const PATCH_SCRIPT = path.join(PKG_ROOT, "patches", "nxopen-journal", "apply_patches.py");

function die(msg) {
  say(msg);
  process.exit(1);
}

function realpathOr(target) {
  try {
    return fs.realpathSync(target);
  } catch {
    return target;
  }
}

// Every place a `dsh-nx` can be loaded from, other than the one running now —
// but only the ones whose version differs. A second copy at the same version is
// the source tree you are editing, not drift; naming it every run is noise.
function staleCopies() {
  const here = realpathOr(PKG_ROOT).toLowerCase();
  const profiles = path.join(os.homedir(), ".dsh", "profiles");
  const candidates = [path.join(profiles, "node_modules", "dsh-nx")];
  try {
    for (const entry of fs.readdirSync(profiles, { withFileTypes: true })) {
      if (entry.isDirectory()) candidates.push(path.join(profiles, entry.name, "node_modules", "dsh-nx"));
    }
  } catch {
    // no profiles folder: nothing to compare against
  }
  const found = [];
  for (const candidate of candidates) {
    if (!exists(candidate)) continue;
    const real = realpathOr(candidate);
    if (real.toLowerCase() === here) continue;
    let version = null;
    try {
      version = JSON.parse(fs.readFileSync(path.join(real, "package.json"), "utf8")).version;
    } catch {
      version = null;
    }
    if (version === PKG.version) continue;
    found.push(`${real} (v${version || "?"})`);
  }
  return found;
}

// A descriptor file survives the NX process that wrote it, so existence is not
// liveness — and Windows reuses pids, so process.kill(pid, 0) lies too. The only
// honest test is to knock on the port the descriptor advertises.
function bridgeAlive(layout) {
  const b = bridgePaths(layout);
  if (!exists(b.descriptor)) return false;
  let port = 0;
  try {
    port = Number(JSON.parse(fs.readFileSync(b.descriptor, "utf8")).port);
  } catch {
    return false;
  }
  if (!Number.isInteger(port) || port <= 0) return false;
  const probe = spawnSync(
    process.execPath,
    [
      "-e",
      `const net=require('net');const s=net.connect(${port},'127.0.0.1');` +
        `s.on('connect',()=>{s.destroy();process.exit(0)});` +
        `s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),1500);`,
    ],
    { stdio: "ignore" },
  );
  return probe.status === 0;
}

function venvPython(layout) {
  return path.join(layout.baseDir, "venv-nx", "Scripts", "python.exe");
}

function bridgePaths(layout) {
  const state = path.join(layout.baseDir, "nx-state");
  return {
    state,
    workspace: path.join(layout.baseDir, "NX"),
    descriptor: path.join(state, "bridge.json"),
    stopFile: path.join(state, "stop.flag"),
    log: path.join(state, "bridge.log"),
  };
}

function recordLayoutConfig(layout) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(
    configPath(),
    JSON.stringify({ baseDir: layout.baseDir, nxHome: layout.nxHome || undefined }, null, 2) + "\n",
    "utf8",
  );
  say(`recorded ${configPath()}`);
}

function readSkillMeta(layout) {
  const metaPath = path.join(layout.skillDir, "dsh-nx-skill.json");
  if (!exists(metaPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(metaPath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

function checkSkillPatches(layout) {
  if (!exists(layout.skillFile)) {
    return { state: "missing", detail: "skill not installed", checked: false };
  }
  if (!exists(PATCH_SCRIPT)) {
    return { state: "unavailable", detail: "patch script missing", checked: false };
  }
  const venv = venvPython(layout);
  const candidates = [];
  if (exists(venv)) candidates.push(venv);
  if (layout.python && layout.python !== venv) candidates.push(layout.python);
  if (!candidates.includes("python")) candidates.push("python");

  for (const py of candidates) {
    const res = spawnSync(py, [PATCH_SCRIPT, "--skill-dir", layout.skillDir, "--check", "--json"], {
      encoding: "utf8",
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" },
      timeout: 10000,
    });
    if (res.error && res.error.code === "ENOENT") continue;
    const raw = (res.stdout || "").trim().split(/\r?\n/).pop();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.status) {
          const broken = (parsed.patches || [])
            .filter((p) => p.state !== "present")
            .map((p) => `${p.target}: ${p.state}`)
            .join(", ");
          return {
            state: parsed.status,
            detail: broken || `all ${(parsed.patches || []).length} skill patches present`,
            checked: true,
          };
        }
      } catch {
        // fall through to unavailable
      }
    }
    return {
      state: "unavailable",
      detail: (res.stderr || res.error?.message || `exit ${res.status}`).trim(),
      checked: false,
    };
  }
  return { state: "unavailable", detail: "python interpreter not found", checked: false };
}

// ---------------------------------------------------------------- install
function cmdInstall() {
  const layout = resolveLayout();
  const ps = path.join(PKG_ROOT, "install.ps1");
  if (!exists(ps)) die(`install.ps1 missing from the package: ${ps}`);
  const res = spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps, "-BaseDir", layout.baseDir],
    { stdio: "inherit" },
  );
  if (res.status !== 0) die(`install.ps1 failed with exit code ${res.status}`);
  recordLayoutConfig(layout);
}

// ------------------------------------------------------------------ setup
function cmdSetup() {
  const layout = resolveLayout();
  const ps = path.join(PKG_ROOT, "install.ps1");
  if (!exists(ps)) die(`install.ps1 missing from the package: ${ps}`);

  say(`checking environment (base ${layout.baseDir})...`);
  const check = spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps, "-BaseDir", layout.baseDir, "-Check"],
    { stdio: "inherit" },
  );
  if (check.status !== 0) {
    say("missing pieces detected; running install.ps1...");
    cmdInstall();
  } else {
    if (!exists(configPath())) recordLayoutConfig(layout);
    say("environment already installed and verified");
  }
  say("next: run `dsh-nx doctor` to verify NX, venv, skill version, and patches");
  say("optional: set NX_ENABLE_MCP=1 before starting dsh to enable the 16 nx_* MCP tools");
}

// ----------------------------------------------------------------- doctor
function resolveHost(argv, env = process.env) {
  let rawHost = "";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--host" && i + 1 < argv.length) {
      rawHost = argv[++i];
    } else if (a.startsWith("--host=")) {
      rawHost = a.slice("--host=".length);
    }
  }
  const host = (rawHost || env.DSH_NX_HOST || "").trim().toLowerCase();
  if (host === "antigravity") {
    return { host: "antigravity", label: "Antigravity plugin", pluginMode: true };
  }
  if (host === "codex") {
    return { host: "codex", label: "Codex plugin", pluginMode: true };
  }
  if (host === "dsh") {
    return { host: "dsh", label: "manual / dsh", pluginMode: false };
  }
  if (argv.includes("--plugin") || env.DSH_NX_CODEX_PLUGIN === "1") {
    return { host: "codex", label: "Codex plugin", pluginMode: true };
  }
  return { host: "dsh", label: "manual / dsh", pluginMode: false };
}

function cmdDoctor(argv = []) {
  const layout = resolveLayout();
  const hostInfo = resolveHost(argv);
  const pluginMode = argv.includes("--plugin") || hostInfo.pluginMode;
  // --soft is only honoured under --plugin so interactive `dsh-nx doctor` still exits 1 on faults.
  const soft = pluginMode && argv.includes("--soft");
  // The install root comes from the filesystem, not from the probe: the probe
  // needs an interpreter, and under a sandbox starting one can be refused. A
  // refused probe is not a missing NX, and saying so sends people hunting for
  // the wrong thing.
  const probed = probeNxResult(layout);
  const nx = probed.nx;
  const resolved = resolveNxRoot(layout, nx);
  say(`package   ${PKG_ROOT} (v${PKG.version})`);
  const venv = venvPython(layout);
  const skillMeta = readSkillMeta(layout);
  const patchStatus = checkSkillPatches(layout);
  const upstreamTag = skillMeta && skillMeta.upstreamShort ? `upstream ${skillMeta.upstreamShort}` : "upstream unknown";
  const pin = readCadDeliverPin();
  const deliverPy = resolveDeliverPython(layout);
  const patchesBad = patchStatus.checked && patchStatus.state !== "applied";
  const ready = Boolean(nx && nx.installed && nx.supported && exists(venv) && exists(layout.skillFile) && !patchesBad);

  if (pluginMode) {
    say(`install   ${hostInfo.label}`);
    if (!resolved) {
      say(`MISSING   nx         ${explainMissingNx(layout, nx)}`);
    } else if (!nx) {
      say(`WARN      nx         ${resolved.root} (${probed.error})`);
    } else if (!nx.supported) {
      say(`MISSING   nx         ${resolved.root} (${nx.support_note})`);
    } else {
      say(`OK        nx         ${resolved.root} (v${nx.version || "unknown"}, Python ${nx.nxopen_python}, ${nx.support})`);
    }
    say(
      exists(venv)
        ? `OK        venv-nx    ${venv}`
        : `MISSING   venv-nx    ${venv} (run: dsh-nx setup)`,
    );
    if (!exists(layout.skillFile)) {
      say("MISSING   skill      missing (run: dsh-nx setup)");
    } else if (patchesBad) {
      say(`WARN      skill      ${layout.skillDir}  ${upstreamTag}  patches ${patchStatus.state}`);
    } else {
      say(`OK        skill      ${layout.skillDir}  ${upstreamTag}  patches ${patchStatus.state}`);
    }
    if (deliverPy.ok) {
      const verLabel = deliverPy.version ? `v${deliverPy.version}` : "version unknown";
      say(`OK        deliver    ${verLabel} via ${deliverPy.source}`);
    } else {
      say(`WARN      deliver    missing ${pin.spec} (${pin.installCommand})`);
    }
    say(`INFO      bridge     ${bridgeAlive(layout) ? "running" : "not running (started on demand with --ensure-bridge)"}`);
    if (!ready && soft) {
      say("WARN      preflight found missing pieces; run `dsh-nx setup` before using NX tools.");
    }
    process.exit(ready || soft ? 0 : 1);
  }

  // PKG_ROOT is this file's parent. When the bundle is loaded through a profile
  // junction that is a different folder from the one on disk, and "which copy
  // am I running" is the first question when a fix seems not to apply.
  const loaded = realpathOr(PKG_ROOT);
  if (loaded.toLowerCase() !== PKG_ROOT.toLowerCase()) {
    say(`loaded    ${loaded}  (via a link)`);
  }
  const stale = staleCopies();
  if (stale.length) {
    say(`loaded    older copy on disk: ${stale.join("; ")} — that one still runs old code`);
  }
  if (!resolved) {
    say(`nx        not found: ${explainMissingNx(layout, nx)}`);
  } else {
    const detail = nx
      ? `version ${nx.version || "unknown"}  NXOpen Python ${nx.nxopen_python}  [${nx.support}]`
      : "interpreter unknown";
    say(`nx        ${resolved.root}  (from ${resolved.source})  ${detail}`);
    if (!nx) {
      say(`nx        ${probed.error} — the install is there; only the version report is missing`);
    } else {
      say(`nx        ${nx.support_note}`);
    }
    if (!nx) {
      // nothing more to say about support levels without a probe
    } else if (!nx.supported) {
      say(`nx        this build cannot be driven: ${nx.support_note}`);
    } else if (nx.support === "expected") {
      say("nx        not a warning — run one real part through the skill, then add the release to VERIFIED_PYTHON");
    }
    const others = ((nx && nx.installations) || []).filter((item) => !item.chosen);
    // Several releases can sit side by side; silently driving a different one
    // than the user has on screen is how an afternoon goes missing.
    if (others.length) {
      const list = others
        .map((item) => `${item.root} (Python ${item.nxopen_python}, ${item.support})`)
        .join("; ");
      say(`nx        also installed: ${list}`);
      say("nx        set NX_HOME to drive a different one; the environment variable always wins");
    }
  }
  say(`venv-nx   ${exists(venv) ? venv : "missing (run: dsh-nx setup)"}`);
  if (exists(layout.skillFile)) {
    say(`skill     ${layout.skillDir}  ${upstreamTag}  patches ${patchStatus.state}`);
  } else {
    say("skill     missing (run: dsh-nx setup)");
  }
  say(`patches   ${patchStatus.state}${patchStatus.detail ? ` (${patchStatus.detail})` : ""}`);
  if (deliverPy.ok) {
    const verLabel = deliverPy.version ? `v${deliverPy.version}` : "version unknown";
    const mismatch = deliverPy.version && deliverPy.version !== pin.version ? ` (pinned v${pin.version})` : "";
    say(`deliver   ${verLabel}${mismatch} via ${deliverPy.source} (${deliverPy.python})`);
  } else {
    say(`deliver   missing ${pin.spec} (deliver returns unknown/exit 2; run: ${pin.installCommand})`);
  }
  // The row is opt-in, so "the nx_* tools are not in my tool list" is the normal
  // state, not a fault. Say which state this shell is in.
  say(
    `mcp row   ${
      process.env.NX_ENABLE_MCP === "1"
        ? "on (NX_ENABLE_MCP=1) — bridge must be running before the client connects"
        : "off (NX_ENABLE_MCP is not 1) — nx_* tools are not registered; the skill route still works"
    }`,
  );
  say(`bridge    ${bridgeAlive(layout) ? "running" : "not running"}`);
  process.exit(ready ? 0 : 1);
}

// ------------------------------------------------------------------ where
function cmdWhere() {
  const layout = resolveLayout();
  const b = bridgePaths(layout);
  const rows = {
    "base dir": layout.baseDir,
    "nx home": layout.nxHome || "(unset)",
    "run_journal": layout.runJournal || "(unset)",
    "venv-nx python": venvPython(layout),
    "ported source": NXSRC,
    "bridge journal": JOURNAL,
    "skill": layout.skillFile,
    "state dir": b.state,
    "workspace": b.workspace,
    "dsh skills": layout.dshSkills,
    "codex skills": layout.codexSkills,
  };
  for (const [k, v] of Object.entries(rows)) console.log(`${k.padEnd(16)} ${v}`);
}

// ----------------------------------------------------------------- bridge
function bridgeEnv(layout) {
  const b = bridgePaths(layout);
  return {
    ...process.env,
    UGII_BASE_DIR: layout.nxHome,
    NX_MCP_WORKSPACE: b.workspace,
    NX_MCP_STATE_DIR: b.state,
    NX_MCP_BRIDGE_STOP_FILE: b.stopFile,
    NX_MCP_ALLOW_UNVERIFIED_PYTHON_BRIDGE: "1",
    NX_MCP_SRC: NXSRC,
    NX_MCP_SMOKE_RESULT: b.log,
    // The bridge hides the cause of a failed call behind a generic message;
    // this opt-in surfaces the exception, which is how you tell an NX version
    // difference from a real bug.
    ...(process.env.NX_MCP_DEBUG_ERRORS ? { NX_MCP_DEBUG_ERRORS: process.env.NX_MCP_DEBUG_ERRORS } : {}),
  };
}

function startBridge(layout, timeoutMs = 240000) {
  const b = bridgePaths(layout);
  fs.mkdirSync(b.state, { recursive: true });
  fs.mkdirSync(b.workspace, { recursive: true });
  for (const f of [b.stopFile, b.descriptor]) {
    if (exists(f)) fs.rmSync(f, { force: true });
  }
  if (!exists(layout.runJournal)) die(`run_journal.exe not found: ${layout.runJournal}`);

  say("starting the NX bridge (a batch NX session; this takes a minute)...");
  const child = spawn(layout.runJournal, [JOURNAL], {
    env: bridgeEnv(layout),
    stdio: "ignore",
    // Detached so the bridge outlives this command: NX must stay up while the
    // MCP client talks to it.
    detached: true,
  });
  child.unref();
  child.on("error", (err) => say(`bridge failed to start: ${err.message}`));

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exists(b.descriptor)) {
      say(`bridge up (${b.descriptor})`);
      return { child, ...b };
    }
    spawnSync(process.execPath, ["-e", "setTimeout(()=>{},400)"]);
  }
  const log = exists(b.log) ? fs.readFileSync(b.log, "utf8").split("\n").slice(-6).join("\n") : "(no log)";
  try {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } catch {}
  die(`bridge did not come up within ${Math.round(timeoutMs / 1000)}s. Last lines:\n${log}`);
}

function stopBridge(layout) {
  const b = bridgePaths(layout);
  if (exists(b.stopFile)) return;
  fs.mkdirSync(b.state, { recursive: true });
  fs.writeFileSync(b.stopFile, "stop", "utf8");
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (!exists(b.descriptor)) break;
    spawnSync(process.execPath, ["-e", "setTimeout(()=>{},300)"]);
  }
}

// ------------------------------------------------------------------ serve
function cmdServe(argv = []) {
  let ensureBridge = false;
  let timeoutMs = 240000;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--ensure-bridge") {
      ensureBridge = true;
    } else if ((arg === "--timeout" || arg === "-t") && i + 1 < argv.length) {
      const sec = Number(argv[++i]);
      if (!Number.isFinite(sec) || sec <= 0) die(`invalid --timeout: ${argv[i]}`);
      timeoutMs = Math.round(sec * 1000);
    } else {
      die(`unknown serve option: ${arg}`);
    }
  }
  const layout = resolveLayout();
  const venv = venvPython(layout);
  if (!exists(venv)) die(`venv-nx missing: ${venv} (run: dsh-nx install)`);
  const b = bridgePaths(layout);
  if (!bridgeAlive(layout)) {
    if (!ensureBridge) {
      die(
        "the NX bridge is not running, so there is nothing for the tools to talk to.\n" +
          "A batch NX session takes about a minute to come up — longer than an MCP client\n" +
          "waits for tools/list — so start it first, then connect:\n" +
          "  dsh-nx bridge-start\n\n" +
          "An NX that is already open in the GUI cannot be driven: NXOpen runs in-process,\n" +
          "so an external agent has no way into that session. The bridge starts its own\n" +
          "batch NX instead.\n\n" +
          "(The skill route does not need the bridge: `dsh-nx run-journal` starts a batch\n" +
          "NX per journal and exits.)",
      );
    }
    startBridge(layout, timeoutMs);
  }
  say(`using the running bridge (${b.descriptor})`);
  const bridge = { child: { pid: null, kill() {} } };
  const env = {
    ...bridgeEnv(layout),
    PYTHONPATH: NXSRC,
    PYTHONIOENCODING: "utf-8",
  };
  const sidecar = spawn(venv, ["-m", "nx_mcp.server"], { env, stdio: "inherit" });
  const finish = (code) => {
    // The bridge was started by `bridge start`, not by us — leave it running so
    // the next session does not pay the cold start again.
    say("sidecar exited; the bridge keeps running (stop it with: dsh-nx bridge-stop)");
    process.exit(code ?? 0);
  };
  sidecar.on("error", (err) => die(`sidecar failed: ${err.message}`));
  sidecar.on("exit", (code) => finish(code));
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => finish(0));
}

// ------------------------------------------------------------------- mode
function cmdMode(argv) {
  const file = configPath();
  const wanted = argv[0];
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8")) || {};
  } catch {}
  if (!wanted) {
    const cwdModeFile = path.join(process.cwd(), DIR_MODE_FILE);
    if (exists(cwdModeFile)) {
      let dirMode;
      try {
        dirMode = readDirModeFile(cwdModeFile);
      } catch (err) {
        say(err.message);
        process.exit(2);
      }
      console.log(`${dirMode} (source: dir, ${cwdModeFile})`);
      return;
    }
    const globalMode = readGlobalMode(file);
    if (globalMode.profile) {
      const suffix = globalMode.profileSetAt ? `, set ${globalMode.profileSetAt}` : "";
      console.log(`${globalMode.profile} (source: config${suffix})`);
      return;
    }
    console.log("normal (source: default)");
    return;
  }
  if (wanted !== "normal" && wanted !== "half") {
    say(`mode takes "normal" or "half" (got ${wanted})`);
    process.exit(2);
  }
  const profileSetAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  cfg.profile = wanted;
  cfg.profileSetAt = profileSetAt;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  say(`delivery profile: ${wanted} (source: config, set ${profileSetAt})`);
  if (wanted === "half") {
    say("half profile: `dsh-nx verify` checks .prt part attributes/expressions against lib/standards.json; `dsh-nx deliver` checks DXF/DWG drawing text via cad-deliver-mcp (审签 and 尺寸链闭合 are still not checked)");
  }
}

// ------------------------------------------------------------------- main
const cmd = process.argv[2] || "doctor";
switch (cmd) {
  case "install":
    cmdInstall();
    break;
  case "setup":
    cmdSetup();
    break;
  case "doctor":
    cmdDoctor(process.argv.slice(3));
    break;
  case "where":
    cmdWhere();
    break;
  case "serve":
    cmdServe(process.argv.slice(3));
    break;
  case "bridge-start": {
    const layout = resolveLayout();
    const b = bridgePaths(layout);
    if (bridgeAlive(layout)) {
      say(`bridge already running (${b.descriptor})`);
      break;
    }
    startBridge(layout);
    say("bridge is up; NX stays busy until you run: dsh-nx bridge-stop");
    break;
  }
  case "bridge-stop":
    stopBridge(resolveLayout());
    say("stop file written");
    break;
  case "deliver": {
    process.exitCode = deliver(process.argv.slice(3));
    break;
  }
  case "mode": {
    cmdMode(process.argv.slice(3));
    break;
  }
  case "verify": {
    process.exitCode = await verifyPart(process.argv.slice(3));
    break;
  }
  case "run-journal": {
    let parsed;
    try {
      parsed = parseRunJournalArgs(process.argv.slice(3));
    } catch (err) {
      say(err.message);
      process.exit(2);
    }
    process.exitCode = await runJournal(parsed.journal, { ...parsed.options, layout: resolveLayout() });
    break;
  }
  case "version":
    console.log(PKG.version);
    break;
  default:
    console.error(
      "usage: dsh-nx <setup|install|doctor|where|serve|run-journal|verify|deliver|mode|bridge-start|bridge-stop|version>\n" +
        "       dsh-nx doctor [--plugin] [--host codex|antigravity|dsh] [--soft]\n" +
        "       dsh-nx serve [--ensure-bridge] [--timeout SEC]\n" +
        "       dsh-nx run-journal <journal.py> [--workdir|--cwd DIR] [--timeout SEC]\n" +
        "                         [--expect TOKEN]... [--fail-on REGEX]... [--log FILE]\n" +
        "                         [--allow-traceback] [--no-kill] [--kill-grace SEC]\n" +
        "                         [--json] [--quiet] [--print-command]\n" +
        "       dsh-nx deliver <dir|file>... [--profile normal|half|LEGACY_COMPAT|GB_T_TIER1|GEOMETRY_ONLY]\n" +
        "                      [--require KINDS] [--out FILE] [--json] [--quiet]\n" +
        "                      (exit: 0 pass, 1 fail, 2 unknown, 3 usage; override python via NX_DELIVER_PYTHON)",
    );
    process.exit(2);
}
