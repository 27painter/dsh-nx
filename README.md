# dsh-nx

[![cross-agent: dsh · Codex · Antigravity](https://img.shields.io/static/v1?label=cross-agent&message=dsh%20%C2%B7%20Codex%20%C2%B7%20Antigravity&color=e05a3a&labelColor=1f2937&style=flat-square)](#installing)
[![npm version](https://img.shields.io/npm/v/dsh-nx?style=flat-square&logo=npm&logoColor=white&label=npm&labelColor=1f2937&color=cb3837)](https://www.npmjs.com/package/dsh-nx)
[![npm downloads](https://img.shields.io/npm/dt/dsh-nx?style=flat-square&logo=npm&logoColor=white&label=downloads&labelColor=1f2937&color=2ea043)](https://www.npmjs.com/package/dsh-nx)
[![license](https://img.shields.io/static/v1?label=license&message=MIT&color=3b82f6&labelColor=1f2937&style=flat-square)](LICENSE)
[![awesome-dsh-plugin](https://img.shields.io/static/v1?label=awesome-dsh-plugin&message=listed&color=3b82f6&labelColor=1f2937&style=flat-square)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)

English | [中文](README.zh.md)

> Other NX MCP servers tell the agent what to do. **dsh-nx tells it whether it actually worked.**

Drive Siemens NX **2406, 2506 and 2512** from a DeepSeek Harness agent — and **NX 12** as well, the release
the upstream bridge cannot reach at all, because it needs Python 3.10+ and NX 12 embeds 3.6.1.

NXOpen runs inside NX, so automation means starting a batch NX and running a journal inside it. This
repository is that runtime: one codebase across the three releases, an executor that reports whether
the journal did what it was asked, a probe that keeps the releases apart — and, since 1.3.0, a way to
**read the part back**: open it in NX, measure it, and compare against what you expected.

## What was missing, and what this adds

| capability | before | here |
|---|---|---|
| know whether a run **worked** | `run_journal.exe` returns `0` for a journal that swallowed its own exception | `run-journal`: verdict from the log, process-tree kill on timeout, JSON with the reasons |
| one runtime across **2406, 2506, 2512 and 12** | the upstream bridge requires Python 3.10+, so NX 12 is out of reach and every release needs its own setup | 1,785 lines ported down to 3.6.1 and shimmed forward; one codebase, 16 tools on all three |
| know **which NX** is on the machine | read the registry, or guess | `probe.py`: every install, its interpreter, and a `verified` / `expected` label |
| **install** it | clone, venv, junctions, `NX_HOME`, licence dirs, by hand | `install.ps1` + `doctor`, which names the one thing that is wrong |
| NXOpen knowledge for an agent | a skill pinned to NX 12, with the release baked into the text | same skill, patched at install time with per-release Python guidance and version-gated checks (`--python-version`) |

The first two rows are the reason this exists. The other three are what makes it usable on a real
machine rather than in a demo.

## Installing

NX is neither installed nor modified. `install.ps1` builds a venv for the sidecar, fetches the pinned
skill, and junctions it in.

```powershell
npm install -g dsh-nx       # puts `dsh-nx` on PATH
dsh-nx install              # [1/5] python  [2/5] venv-nx  [3/5] skill  [4/5] NX_HOME  [5/5] junctions
dsh-nx doctor               # read-only; exit 1 when something is missing
```

From a checkout instead, when you want to read or change the code:

```powershell
git clone https://github.com/27painter/dsh-nx
cd dsh-nx
npm install -g .
dsh-nx install
```

`dsh-nx install` is a thin wrapper around `install.ps1`; run the script directly to see its output:

```powershell
.\install.ps1
.\install.ps1 -BaseDir "E:\cad"             # different location (reuses an existing venv)
.\install.ps1 -Check                        # read-only; exit 1 when something is missing
```

The npm package carries the CLI and the installer, not a prebuilt NX sidecar: the first `dsh-nx install`
still builds the venv and fetches the pinned skill.

### Before you start

- **You do not need to open NX, and opening it does not help.** Every route starts its own batch NX
  through `run_journal.exe`; an NX window you already have open cannot be driven, because NXOpen runs
  inside the process. The window is not reused and not seen.
  This is the opposite of [`dsh-sw-cad`](https://github.com/27painter/dsh-sw-cad), which drives
  AutoCAD and SolidWorks over COM and therefore *does* want the application already open.
- `NX_HOME` should point at the install you mean — `dsh-nx doctor` prints which one it picked and why.
- **A free licence seat.** A batch NX takes one for as long as it runs. Whether an open NX window also
  holds one depends on your licence; if runs stop at `failed to initialize UFUN 948792`, close it and
  retry before suspecting anything else.
- **A writable workdir** (`-w`), since the default is the journal's own folder — read-only when the
  bundle is loaded out of a profile junction.

### The check that matters

A cube, a volume, a verdict. If this prints `OK`, NXOpen did real geometry on this machine — which is
the claim everything else rests on:

```powershell
dsh-nx run-journal examples\quickcheck.py --expect QUICKCHECK_OK -w D:\nx-work
```

```
CUBE_EDGE=50.0
VOLUME=125000.000
QUICKCHECK_OK
[dsh-nx] OK  10.8s
```

It builds a 50 mm block, asks `MeasureManager` for the volume, and fails the run if the number is not
125000 mm³. About 20 s cold (NX has to start) and 11 s warm. `examples/smoke.py` is the same check
without the geometry, for when you only want to know whether NX starts at all.

At this point the **skill** works. The **MCP tools** also need the plugin row below.

### The plugin row

Add the plugin and run one command to install the venv, skill, patches, and junctions:

```powershell
dsh plugin --profile desktop add dsh-nx
dsh-nx setup
dsh-nx doctor
```

Manual steps (used when developing from a local checkout):
`dsh plugin --profile desktop add link:<path>`, then `"dsh-nx": "link:D:/path/to/dsh-nx"` in `dependencies`
and `"dsh-nx"` in `dsh.profile.bundles`. No `node_modules` shim is needed: `lib/mcp-client.mjs` resolves the
running host's `@deepseek-ai/dsh-mcp-client` from `DSH_INSTALL_DIR` (including the copy inside `app.asar` of a
packaged desktop build), and only accepts a locally installed copy at `>= 0.3.0-rc.1`.

Verbatim upstream manual install instructions (for troubleshooting only) are archived in
[`docs/upstream-install.md`](docs/upstream-install.md).

### Codex and Antigravity plugins

`dsh-nx` also ships native plugin manifests for **Codex** (`.codex-plugin/plugin.json`, `.mcp.json`,
`hooks/hooks.json`, `.agents/plugins/marketplace.json`) and **Antigravity** (`.antigravity-plugin/plugin.json`,
`mcp_config.json`, root `hooks.json`, `scripts/antigravity-preflight.mjs`). Both expose the 16 `nx_*`
tools via `dsh-nx serve --ensure-bridge`:

- **First connection cold-starts the batch NX bridge (~60 s)** (`startup_timeout_sec: 300` in Codex;
  `timeoutSeconds: 600` in Antigravity). Subsequent connections reuse the running bridge.
- **SessionStart preflight**: Codex runs `dsh-nx doctor --plugin --soft`; Antigravity runs
  `node ./scripts/antigravity-preflight.mjs` (exits `0` silently when healthy, or injects a setup hint
  when pieces are missing).
- **Antigravity notes**: Antigravity reads `mcp_config.json` and root `hooks.json` and ignores `.mcp.json`.
  Because this multi-host repository also ships Codex manifests, validate with non-strict `agy plugin validate ./`.
- **Do not open NX manually**: `serve --ensure-bridge` starts its own batch NX session.

## Status

Everything below is scoped by this table.

| | state |
|---|---|
| NX 2406 (2406.1700, CPython 3.10) | **the reference release.** 16 tools, the skill, `run-journal`, and all four worked examples end to end |
| NX 2506 / 2512 (CPython 3.12) | **verified on NX 2512.1700** (CPython 3.12.11): `examples/a_model.py` built end-to-end (`bodies=1`, `VOLUME=76223.097 mm³`, `MODEL_DONE`, [#1](https://github.com/27painter/dsh-nx/issues/1)); probe labels 3.12 `verified` |
| NX 12 (12.0.0.27, CPython 3.6.1) | 16 tools, the skill and `run-journal` on a real part; the worked examples were not re-run here |
| NX 2306 (2306.1700, CPython 3.10.9) | Batch only. With `NX_HOME` set, `node test/nx-roundtrip.mjs` built and reopened a 50 mm cube (1 body, 125000 mm³) and detected an uncaught journal exception. MCP tools untested. |
| the 16 MCP tools | modelling and export only — **no Drafting**: no view projection, dimension, title block, GB frame or PDF |
| driving an NX window you already have open | **not possible**, by design of NXOpen |
| the package on npm | published — `npm install -g dsh-nx` gives the CLI and the installer; the NX sidecar is still built locally on first run |

If you need a drawing out of NX, that is a journal job whichever route you take — the tools cannot do
it, and this README does not claim otherwise.

## Why it exists

Two constraints shape every decision here:

**NXOpen runs inside NX.** No COM server, no out-of-process handle, no way for an agent to attach to
the NX you have open. The options are "start our own batch NX" or "run the journal by hand"; every
route here takes the first one, which is also why NX is busy while the resident bridge is up.

**NX releases do not share a Python.** 2406 embeds CPython 3.10, 2506 and 2512 embed 3.12, and 12 — still in
service — embeds 3.6.1. Writing for the newest leaves the oldest with no automation path, which is the
state the upstream bridge is in. This port is written against 3.6.1 and shims forward, so 2406, 2506
and 2512 execute the same code with the shims inert, and NX 12 runs it too.

## What is in the box

| path | lines | what it is |
|---|---|---|
| `nxsrc/` | 3,030 (30 files) | the bridge that runs *inside* NX — ported, see [What it builds on](#what-it-builds-on) |
| `nxsrc/nx_mcp/nx_bridge.py` + `bridge.py` | 766 + 872 | the ported core: session, JSON-RPC over loopback, 16 tool implementations |
| `lib/run-journal.mjs` | 411 | the executor: resolve NX, run, judge, kill |
| `lib/probe.py` | 243 | finds every NX install and labels what each one can do |
| `bin/dsh-nx.mjs` | — | `setup` / `install` / `doctor` / `where` / `serve` / `run-journal` / `verify` / `deliver` / `mode` / `bridge-start` / `bridge-stop` / `version` |
| `lib/capture.mjs` | 74 | runs a child through a file descriptor instead of a pipe |
| `lib/nx-root.mjs` + `lib/paths.mjs` | 77 + 71 | one resolver for "which NX", and the layout defaults |
| `install.ps1` + `patches/nxopen-journal/` | — | venv, the pinned skill, idempotent release-awareness patches, the junctions, `NX_HOME` |
| `.codex-plugin/` + `.antigravity-plugin/` + `scripts/` | — | Codex & Antigravity plugin manifests, `mcp_config.json`/`.mcp.json`, SessionStart preflight hooks, `assets/` icons |
| `lib/verify_journal.py` + `lib/verify.mjs` | 205 + 227 | opens a `.prt` inside NX and reports bodies, faces, volume, mass and bounding box; `verify` compares them with `--expect-*` |
| `lib/deliver.mjs` + `lib/deliver-upstream.mjs` | — | thin shell delegating STEP/PDF/DXF/DWG/model/review checks to pinned `cad-deliver-mcp==1.7.1`, plus NX STL extension checks (`stl.*`) |
| `lib/standards.json` | — | the **part-attribute** half-delivery value table `verify --profile half` judges against (mirrors `cad-deliver-mcp==1.7.1` `src/cad_deliver/standards.json`, pinned in `lib/upstream.json`) |
| `lib/mode.mjs` | — | resolves directory-level `.dsh-nx-mode`, global `~/.dsh/nx.json`, and `--profile` precedence with `profile_source` provenance |
| `examples/` | 4 journals | a volume check, a smoke test, a part, and a GB A3 drawing of that part |

Original code in `bin/`, `lib/`, and `install.ps1`: 14 source files (excluding the `nxsrc/` port and `test/`).

## Three ways to drive NX

| route | mechanism | use it when |
|---|---|---|
| **skill** (default) | the agent writes NXOpen Python; `run-journal` executes it | anything the agent has to compose: modelling, drafting, FEA, motion |
| **`run-journal`** | one journal in, one verdict out | you already have a journal and want to know whether it worked |
| **16 MCP tools** (opt-in) | typed calls against a resident batch NX | many small calls on one part, where the ~60 s cold start would dominate |

The skill is on by default because it holds no NX. The tools are off because booting dsh should not
wait for a CAD application.

```
  agent ──writes──▶ journal.py ──run-journal──▶ run_journal.exe ──▶ batch NX ──▶ .prt / .pdf / .stp
                        │                             │
                        │                             └── verdict from the log, not the exit code
                        └── check_journal.py first (3.6 subset, runs on any release)

  agent ──nx_* tools──▶ dsh-nx plugin ──stdio──▶ sidecar (venv-nx) ──loopback──▶ batch NX
```

## Context cost

Tool schemas are paid for before the first request, so keeping the catalog compact matters. Measured on
the `tools/list` JSON-RPC response on the wire (`cl100k_base` tokenizer):

| configuration | tools | wire bytes | tokens |
|---|---:|---:|---:|
| default (`NX_ENABLE_MCP` unset) | 0 | 0 B | **0** |
| opt-in (`NX_ENABLE_MCP=1`, before `structured_output=False`) | 16 | 14,524 B | 3,364 |
| opt-in (`NX_ENABLE_MCP=1`, current) | 16 | 5,292 B | **1,216** (−64%) |

Two deliberate choices:

- **Default cost is 0.** The MCP row stays off unless `NX_ENABLE_MCP=1` is set, so users on the skill
  or `run-journal` routes pay no tool-schema tokens at all.
- **No discovery wrapper (`search_tools` / `call_tool`).** With 16 tools, hiding them behind discovery
  would add an extra tool round-trip and another failure layer to save only ~500–700 tokens. That
  trade-off will be revisited if the tool surface grows past 30 tools.

`node test/serve-handshake.mjs` (which runs in CI without NX) enforces the 16-tool surface, zero
`outputSchema` bloat, and the wire-size / token budget.

## Worked examples

| journal | what it proves | success token |
|---|---|---|
| `examples/quickcheck.py` | NXOpen did geometry: a 50 mm block whose measured volume is 125000 mm³ | `QUICKCHECK_OK` |
| `examples/smoke.py` | the machine can run a journal at all | `SMOKE_OK` |
| `examples/a_model.py` | a full part — boss, bore, keyway, pocket, holes — with body-count assertions per step | `MODEL_DONE` |
| `examples/b_drawing.py` | GB A3 drawing of that part: three views at 2:1, 12 dimensions, frame, title block, PDF | `DRAWING_PRODUCTS_OK` |

```powershell
dsh-nx run-journal examples\quickcheck.py --expect QUICKCHECK_OK -w D:\nx-work
dsh-nx run-journal examples\a_model.py --expect MODEL_DONE -w D:\nx-work
dsh-nx run-journal examples\b_drawing.py --expect DRAWING_PRODUCTS_OK -w D:\nx-work --allow-traceback
```

[`examples/README.md`](examples/README.md) lists what each one needs: a licence seat, a writable
workdir, and for the drawing one, the part from the previous step.

## `run-journal`

```powershell
dsh-nx run-journal .\part.py                       # workdir = the journal's folder
dsh-nx run-journal .\part.py -w .\build -t 900     # explicit workdir (--workdir / --cwd) and timeout (default 600 s)
dsh-nx run-journal .\part.py --expect DRAWING_OK   # require a token in the output
dsh-nx run-journal .\part.py --allow-traceback     # the journal catches and logs exceptions
dsh-nx run-journal .\part.py --log run1.log        # a different log file
dsh-nx run-journal .\part.py --json                # machine-readable verdict
dsh-nx run-journal .\part.py --no-kill             # on timeout, leave NX running
dsh-nx run-journal .\part.py --kill-grace 5        # seconds the tree gets to die (default 2)
dsh-nx run-journal .\part.py --print-command       # show the command and env, run nothing
```

**Why the verdict is not the exit code.** `run_journal.exe` returns `0` for a journal that caught its
own exception, and `0xC0000409` for a clean shutdown. Neither number means what a caller wants, so the
log decides:

| signal | verdict |
|---|---|
| `General Fault Exception`, `failed to initialize UFUN`, `FATAL ERROR`, `_FAIL`, `BRIDGE_FAIL` | fail |
| traceback **and** a non-clean exit | `uncaught exception (exit N)` — `--allow-traceback` does not forgive this |
| traceback **and** a clean exit | fail by default, **warning** with `--allow-traceback` |
| `--expect TOKEN` not found | fail |
| exit code outside `0` / `0xC0000409` | fail, unless a signal above already did |

The exit code is what separates a crash from a robust journal: a per-step `try/except` that logs and
carries on still ends cleanly, while a journal that stopped on the exception does not.

**On timeout** it runs `taskkill /T /F` on the child's tree — NX spawns helpers, and killing only the
shell leaves `ugraf.exe` holding a licence seat — waits `--kill-grace`, then re-checks the pid. The
JSON carries `killed` and `kill_ok`.

**The log is appended, and only this run's bytes are judged**, so a failed attempt stays on disk
without deciding the next run.

## Working with external standard-part libraries

`dsh-nx` does **not** drive closed-source third-party standard-part plugins (they typically require a GUI, sign-in, coupling to a specific NX release, and cannot be bundled in an MIT repository). Prefer external sources on disk for standard and common parts; the agent handles custom parts, assembly, and verification:

| Stage | Who handles it |
|---|---|
| Standard / common parts (bolts, nuts, washers, pins, profiles, etc.) | External sources providing `.prt` files on disk (NX Reuse Library, user-maintained `.prt` library, or third-party standard-part tools) |
| Custom parts | Agent models them with `dsh-nx` (journal or the 16 MCP tools) |
| Assembly | Agent inserts on-disk `.prt` files via journal `ComponentAssembly.AddComponent` (`references/assembly.md` §A.1) |
| Hand-off | `dsh-nx verify <part>.prt` for geometry + `dsh-nx deliver <dir>` for exported artifacts |

**Usage rule**: prefer external sources for standard parts. When only a specification is given (such as "M10×30 bolt") and no local `.prt` exists, **ask the user first whether a ready-made part or library folder exists instead of modelling from scratch**. This rule is patched into `SKILL.md` by `patches/nxopen-journal/apply_patches.py` (`nxopen-external-library`).

**Bundled NX Reuse Library inventory (measured on NX 2406)**: `%NX_HOME%\NXPARTS\Reuse Library\Reuse Examples\Standard Parts\` holds GB (8), DIN (9), JIS (15), ANSI Inch (8), ANSI Metric (4), and UNI (5). GB contains 8 `.prt` files across Bolt / Nut / Pin / Profile / Washer (each paired with `.krx` and `.bmp`). Note the folder name **`Reuse Examples`** — it is a sample library shipped with NX, not a comprehensive catalog (no bearings or keys). When a part is missing, say so plainly and fall back to a user library or external tool.

**Delivery boundary**: `dsh-nx verify <part>.prt` measures geometry (bodies, faces, edges, volume, mass, bounding box) directly in NX, but **must not claim GB/standard identity is verified**. Under `verify --profile half`, built-in attributes such as `NX_Material=Steel` are ignored for grade matching (`lib/verify.mjs`) and missing `Ra` fails — report that honestly as a convention difference rather than a plugin fault (add grade/`Ra` attributes on a copy and rerun, or accept the FAIL). See [`docs/delivery.md`](docs/delivery.md) for details.

## Delivery check

`run-journal` answers "did the journal finish". Two commands answer the next question.

**`verify` — read the part back.** A `.prt` is a binary only NX can read, so the reading happens inside
NX: a small journal opens the file, measures it, and prints one JSON line. `verify` compares that with
what you expected.

```powershell
dsh-nx verify part.prt --expect-volume 76223 --tol 0.5
dsh-nx verify part.prt --expect-bbox 101x50x32 --expect-bodies 1
```

```
sw测试  bodies 1, faces 19, edges 47
  volume 76223.097 mm³   mass 0.596876 kg
  bbox   101.00 x 50.00 x 32.00 mm
  ok   volume     76223.097 mm³
  ok   bodies     1
OK  11.4s  -> part.verify.json
```

That is a real part on NX 2406, 11.4 s including NX's own start. `verify` writes `<part>.verify.json`
with the measurements, the expectations and the problems.

**`deliver` — check what else landed.** No NX needed: delegates STEP, PDF (PyMuPDF), DXF (`ezdxf`),
DWG, model presence, review reports, and GB rule profiles (`LEGACY_COMPAT` / `GB_T_TIER1` / `GEOMETRY_ONLY`)
to pinned `cad-deliver-mcp==1.7.1` (searching `NX_DELIVER_PYTHON` → `venv-solidworks` → `venv-nx` → `python`),
and merges NX's own STL checks (`stl.parsed`, `stl.triangles`, `stl.bbox`). When `cad-deliver-mcp` is not
installed, `deliver` refuses to degrade silently — it writes `delivery.json` with `verdict: "unknown"`
(`cad_deliver.imported`) and exits `2`. See [`docs/delivery.md`](docs/delivery.md) for the full check list,
exit codes, and `dsh-sw-cad` comparison.

```powershell
dsh-nx deliver D:\nx-work --require pdf,step,stl
```

```
pdf     sw_test.pdf  48236 B
  ok   pdf.pages             1 page(s)
  ok   pdf.sheet             297 x 420 mm (A3)
  ok   pdf.text              412 characters of extractable text
stl     sw_test.stl  67284 B
  ok   stl.parsed            binary STL
  ok   stl.triangles         1344 triangle(s)
  ok   stl.bbox              bounding box 101.00 x 50.00 x 32.00
model   sw_test.prt  204099 B
  warn model.unchecked       geometry not verified: reading a native part needs the application
profile: normal
verdict: pass  (0 failure(s), 1 warning(s), 0 blocked)  -> D:\nx-work\delivery.json
```

Exit codes: `0` (`pass`), `1` (`fail`), `2` (`unknown` — missing `cad-deliver-mcp`, missing reader such as
`ezdxf`/`PyMuPDF`, or missing DWG converter; **never** reported as `pass`), `3` (usage/path error, including
invalid or conflicting `.dsh-nx-mode`; no `delivery.json` written). `verify` and `mode` exit `2` on invalid
`--profile` or `.dsh-nx-mode`.

**Two profiles (part `half` vs drawing `half`).** `normal` (default) checks file structure and geometry.
The **`half`** profile checks different artifacts depending on the command:
- **Part-level `half` (`dsh-nx verify --profile half`)**: reads **`.prt` part attributes and named
  expressions** inside NX and checks material (`NX_MaterialMissingAssignments=TRUE` fails), fits, and `Ra`
  finish against `lib/standards.json`.
- **Drawing-level `half` (`dsh-nx deliver --profile half` and `dsh-sw-cad deliver --profile half`)**:
  delegates to `cad-deliver-mcp --profile half`, which checks **DXF/DWG drawing text** against its bundled
  `standards.json` (and prints a reminder that `.prt` attributes/expressions require `dsh-nx verify --profile half`).

```powershell
# Recommended: bind delivery mode to the output directory (does not affect other jobs)
Set-Content -Path "<output-dir>\.dsh-nx-mode" -Value half

dsh-nx mode half      # set global default (~/.dsh/nx.json, records profileSetAt)
dsh-nx mode           # show active value, source, and timestamp
```

Precedence: `--profile` > `<dir>/.dsh-nx-mode` (single line `normal` or `half`; invalid values fail loudly) > `~/.dsh/nx.json` > `normal`. No-arg `dsh-nx mode` inspects `.dsh-nx-mode` in the current working directory only (run it inside the output directory to see a directory binding) and prints one of three formats: `half (source: dir, <path>)`, `half (source: config, set <UTC ISO>)`, or `normal (source: default)`.

The choice is made once per job, not per part. `verify.json` / `delivery.json` records `profile`, `profile_source` (`"flag"` / `"dir"` / `"config"` / `"default"`), and what is still unchecked: **neither a part-level nor a drawing-level half-delivery pass is full compliance**. The patched skill enforces this gate (`nxopen-delivery-gate`: exit `2` = `unknown`, never report as `pass`).

What it does not check: whether a tolerance is the *right* one (only that it comes from the table),
material suitability, 审签, and dimension-chain closure.

## When it fails

Symptoms seen on this machine, and what they actually mean:

| symptom | actual cause | what to do |
|---|---|---|
| `doctor` says `nx not found` but `NX_HOME` is right | the sandbox cannot read the install, so the interpreter probe never ran | read the line after it — it names the reason; whitelist the paths below |
| a run stops at `failed to initialize UFUN 948792` | NX cannot reach its licence or profile directory | whitelist `C:\ProgramData\Siemens` and `%LOCALAPPDATA%\Siemens\NX<release>`, or set `UGII_USER_PROFILE_DIR` |
| verdict fails with a traceback, but the journal finished | a per-step journal logs tracebacks by design | add `--allow-traceback`, or gate on `--expect` |
| `tools/list` returns nothing | the bridge was started during the MCP handshake, which times out first | `dsh-nx bridge-start` **before** starting dsh |
| the plugin fails to load with `ERR_MODULE_NOT_FOUND` | the resolver found no `@deepseek-ai/dsh-mcp-client` at `>= 0.3.0-rc.1` — the error lists every path it tried | run it inside dsh (it reads `DSH_INSTALL_DIR`), install the client at `>= 0.3.0-rc.1` in this package, or point `DSH_MCP_CLIENT_PATH` at a copy |
| `doctor` names a copy on disk | the working tree and the installed copy are separate | update the one it names |
| the log is 100 bytes though the journal did plenty | NX buffers stdout when it is not a console | judge on `--expect`, or on the journal's own file log |
| a timeout leaves `ugraf.exe` behind | earlier builds killed only the shell | current versions kill the tree; `--no-kill` is opt-in, not the default |

## What it builds on

Two upstreams, and the line between "used" and "rewritten" is worth being exact about.

**The bridge — [`DreamEnding/NX_MCP`](https://github.com/DreamEnding/NX_MCP) at `4a7c8811`, MIT.**
Upstream requires Python 3.10+ and ships a C# GUI bridge and a Python batch bridge. This keeps only
the Python one, because the C# bridge would need recompiling against NX 12's assemblies and loading an
unsigned DLL needs an NX Open .NET author licence. Five modules — `bridge_journal.py`,
`nx_bridge.py`, `bridge.py`, `runtime.py`, `workspace.py`, 1,785 lines — were ported to 3.6.1:

- `from __future__ import annotations` removed, then **256 annotations re-quoted** with an AST-offset
  rewriter so they are never evaluated (`str | None` and `dict[str, int]` are 3.10/3.9 syntax). A
  regex would have eaten comments and formatting; this does not.
- A `dataclasses` stand-in for 3.6 that is **a pass-through above 3.7**, because Pydantic inspects
  `__dataclass_fields__` and rejects anything that merely imitates a dataclass.
- `str.isascii()`, `Path.unlink(missing_ok=True)` and the walrus operator replaced at their call
  sites. All three were found by running the tools — none is visible by reading the code.
- The extrude section rebuilt: upstream's `CreateRuleCurveFeature([sketch], Null)` fails with NX error
  650004 on 12 and 2406 alike, so the section now tries four combinations in order and records which
  call failed. A failure names the step instead of returning "Bridge execution failed".

[`nxsrc/PORT-NOTES.md`](nxsrc/PORT-NOTES.md) records each change with the evidence that prompted it.

**The skill — [`EVOL233awa/nxopen-journal`](https://github.com/EVOL233awa/nxopen-journal) at
`4b77d88` (v1.3.0), MIT.** A different author, not this account. Fetched at install time as a zip and
junctioned in; not vendored, so you get their code and they keep the copyright. Because upstream
targets NX 12 only, `install.ps1` applies six idempotent patches from
[`patches/nxopen-journal/apply_patches.py`](patches/nxopen-journal/apply_patches.py) right after
extraction (`SKILL.md` lists 3.6.1 / 3.10 / 3.12 per release plus external-library and delivery-gate
rules, `scripts/check_journal.py` accepts `--python-version` and `--print-python`,
`agents/openai.yaml` covers 12 / 2406 / 2506, and `verify_check_rules.py` tests 3.10 gating). `dsh-nx doctor` verifies patch status and reports drift.

**Everything else** — the executor, the probe, the installer, the MCP row, the examples — is written
here. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has the same split with commit hashes and
licence paths.

## How this was tested

| | NX 2406.1700 | NX 12.0.0.27 |
|---|---|---|
| five in-NX modules import | 3.10 | 3.6.1 |
| bridge starts, `nx_status` answers | `connected: true`, `v2406` | `connected: true`, `v12` |
| 16 tools | pass | pass |
| `examples/quickcheck.py` | 125000 mm³ in 21.6 s cold, 10.8 s warm | — |
| `examples/a_model.py` | pass, `.prt` written | — |
| `examples/b_drawing.py` | 17.9 s; `.prt` 204 KB, `.pdf` 48 KB, `.stl` 67 KB | — |

The verdict logic was checked against four journals on 2406. Each must produce a different answer from
the same code path, or the logic is not doing anything:

| journal | expected | observed |
|---|---|---|
| `examples/smoke.py` | ok | ok, 10.1 s, exit `0xC0000409` treated as clean |
| one that raises | fail | `uncaught exception (exit 1)` |
| one that catches and finishes | fail, then ok | traceback is a reason by default, a warning under `--allow-traceback` |
| one that sleeps past `--timeout 5` | fail | `timeout … killed 4 process(es)`, back in 7.2 s |

`verify` and `deliver` were checked against a real part and its exports, not fixtures alone:

| what | expected | observed |
|---|---|---|
| `verify` on `sw测试.prt` (2406) | measure it | 1 body, 19 faces, 47 edges, 76223.097 mm³, 0.596876 kg, bbox 101 × 50 × 32, 11.4 s |
| `verify --expect-volume 76223 --expect-bbox 101x50x32 --expect-bodies 1 --tol 0.5` | pass | pass |
| `verify --expect-volume 125000 --expect-bodies 2` | fail | fail, both named |
| `deliver` on the same folder | read the exports | PDF 297 × 420 mm (A3) with font objects; STL 1,344 triangles, bbox 101 × 50 × 32 |
| `verify --profile half` (part-level) on that part | fail | fail: `NX_MaterialMissingAssignments=TRUE`, no Ra on the part |

The STL bounding box and the `verify` bounding box are computed by different code — 101 × 50 × 32 from
both — which is the cheapest cross-check available without a third tool.

To reproduce the first one:

```powershell
dsh-nx run-journal examples\smoke.py --expect SMOKE_OK --json
```

CI needs no NX: the ported sources parse under the 3.6, 3.10 and 3.12 grammars; the five in-NX modules
import and build their dataclasses; the probe reports the right support level for a fake install of
each interpreter.

## Versions

### 1.7.1

Bumps the pinned `cad-deliver-mcp` from `1.2.0` to `1.7.1` (the next release published on PyPI after `1.2.0`): updated `lib/upstream.json` (`validated: "2027-01-02"`), the `lib/deliver-upstream.mjs` fallback, `lib/standards.json` metadata, `docs/delivery.md`, `docs/upstream-install.md`, both READMEs, and the version assertions in `test/deliver.test.mjs`, `test/antigravity-plugin.test.mjs`, and `test/install-probe.ps1`. The delegation contract (`--profile` / `--out` / `--quiet` and the `verdict` / `checks` / `rules` / `not_checked` fields) is unchanged; `lib/standards.json` keys are untouched (upstream file unchanged since `1.2.0`).

### 1.7.0

Bumps pinned `cad-deliver-mcp` to `1.2.0` and adds `SECURITY.md` and `.gitattributes`; adds skill patches for external-library priority (`nxopen-external-library`) and the delivery gate (`nxopen-delivery-gate`) with static assertions; adds directory-level `.dsh-nx-mode`, `profile_source` provenance, and updated `dsh-nx mode` output format; unifies exit codes for invalid/conflicting mode config and usage errors (`3` in `deliver`, `2` in `verify`/`mode`).

<details>
<summary>Earlier releases</summary>

- **1.6.2** — Adds DeepSeek Harness 0.4.0-rc.1 compatibility: widens `engines.dsh` and `peerDependencies["@deepseek-ai/dsh-mcp-client"]` to `>=0.2.0-rc.1 <0.5.0-0`, updates `devDependencies["@deepseek-ai/dsh-mcp-client"]` to `^0.4.0-rc.1`, and keeps `MIN_HOST` at `0.3.0-rc.1` so both 0.3 and 0.4 hosts resolve their own bundled copy. No runtime code changes.

- **1.6.1** — Added DeepSeek Harness 0.3 compatibility: widened `peerDependencies["@deepseek-ai/dsh-mcp-client"]` to `>=0.2.0-rc.1 <0.4.0-0` with a matching `engines.dsh` range, and rewrote `lib/mcp-client.mjs` to resolve the running host's copy (`DSH_INSTALL_DIR`, including inside `app.asar` in packaged desktop builds) instead of a bare import, removing the need for the `node_modules` junction workaround.
- **1.6.0** — Added Codex and Antigravity plugin shells (`.codex-plugin/`, `.antigravity-plugin/`, `.mcp.json`, `mcp_config.json`, `SessionStart` preflight hooks, and package icons), `dsh-nx serve --ensure-bridge` for on-demand batch NX bridge startup, and `doctor --plugin [--host ...] [--soft]`.
- **1.5.0** — Added idempotent installer skill patching and drift detection for `EVOL233awa/nxopen-journal` (`patches/nxopen-journal/apply_patches.py`), one-command `dsh-nx setup`, read-only missing-piece hints in the dsh plugin when `NX_ENABLE_MCP != "1"`, `docs/upstream-install.md`, and unit/CI coverage for `verify`, `mode`, and patches.
- **1.4.2** — Dropped `outputSchema` bloat from MCP tools (cutting idle token cost by 64% to 1,216 tokens), added the `serve-handshake` CI gate, and aligned installer/skill documentation (`-Check` instead of nonexistent `-Force`).
- **1.4.1** — Fixed the broken `1.4.0` build (resolved 19 merge conflict markers across 6 files, restored `cadDeliver` pin and `--profile` handling, aligned PowerShell installer tests) and added `test/no-conflicts.test.mjs` plus `preversion` / `prepublishOnly` test gates.
- **1.4.0** — Deprecated (broken build with unresolved merge conflict markers); use `1.4.1` or later. Intended changes (tri-state `deliver` delegating to pinned `cad-deliver-mcp==1.0.1` + NX STL checks and unified part/drawing `half` profiles) shipped intact in `1.4.1`.
- **1.3.1** — Fixed Windows PowerShell 5.1 fresh-install crashes in `install.ps1` via `Invoke-NativeQuiet`, verified NX 2512 / CPython 3.12 (`probe.py` marks 3.12 `verified`), added `--cwd` alias and typo suggestions to `run-journal`, and added PS 5.1 regression tests.
- **1.3.0** — Added `dsh-nx verify` (measures `.prt` bodies, faces, edges, volume, mass, and bounding box inside batch NX), `dsh-nx deliver`, and `dsh-nx mode normal|half` with `lib/standards.json`.

</details>

## Licence

MIT, Copyright (c) 2026 27painter — see [LICENSE](LICENSE). Two upstreams, one vendored and one fetched
at install; [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) records what each is and what changed.
