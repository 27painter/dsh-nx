# Security Policy

## What this project touches

`dsh-nx` starts local processes and drives Siemens NX in batch mode through `run_journal.exe`.
The parts that matter, stated plainly:

- **In-process Python inside NX (largest attack surface).** `dsh-nx run-journal` and the batch NX
  bridge execute Python journals inside `run_journal.exe` with the current user's OS privileges.
  Anything your account can read, write, or execute, an NXOpen journal can do as well.
- **Installer and write scope.** `dsh-nx` writes only to `<BaseDir>` (default `D:\cad-agents`,
  override with `NX_BASE_DIR`), `~/.dsh/nx.json`, `~/.dsh/skills/nxopen-journal`,
  `~/.codex/skills/nxopen-journal`, and user-level `NX_HOME` (when unset). It never writes to or
  modifies the Siemens NX installation directory (`%NX_HOME%`).
- **Loopback-only bridge.** When `dsh-nx bridge-start` or `serve --ensure-bridge` runs, the NX
  bridge listens only on `127.0.0.1` and records its port in `<BaseDir>\nx-state\bridge.json`.
  There is no remote listener, telemetry, or phone-home traffic; outbound requests happen only
  during install (`npm`, `pip`, and downloading the pinned `EVOL233awa/nxopen-journal` zip).
- **`deliver` is offline.** `dsh-nx deliver` delegates STEP/PDF/DXF/DWG/model/review checks to
  pinned `cad-deliver-mcp` and checks STL geometry in Node. It never launches NX and writes only
  `delivery.json` (or `--out`).

## Reporting a vulnerability

Open a private security advisory on this repository
(<https://github.com/27painter/dsh-nx/security/advisories/new>).

Please include: the command you ran, what happened, and the version (`dsh-nx version`). A minimal
reproducer helps; a crafted DXF/PDF/STEP/STL file that makes `deliver` crash, hang, or write
outside the target path is a valid report.

**Do not open a public issue for a vulnerability.**

Expect an initial response within seven days. This is a single-maintainer project — there is no
on-call rotation and no bug bounty.

## Supported versions

The latest published minor lines (`1.6.x` / `1.7.x`) receive security fixes. Older lines may be
asked to upgrade first because pinned upstream packages move as well.

## Specific things worth reporting

- A crafted DXF/PDF/STEP/STL file that makes `deliver` write outside the target directory, hang
  indefinitely, or execute code.
- A way to make `serve`, `install.ps1`, or `run-journal` spawn an unexpected executable via path
  resolution (`NX_BASE_DIR`, `NX_HOME`, `NX_DELIVER_PYTHON`, or `~/.dsh/nx.json`).
- Prompt-injection text inside a drawing, part attribute, or expression that steers an agent into
  running a destructive journal or modifying unintended files.
- Anything that causes `dsh-nx` to modify `%NX_HOME%` or delete files without explicit user intent.

## What is out of scope

- **Upstream components.** Bugs in `DreamEnding/NX_MCP`, `EVOL233awa/nxopen-journal`, and
  `cad-deliver-mcp` belong to their upstream repositories (see `THIRD-PARTY-NOTICES.md`).
- **Siemens NX itself.** Crashes, licensing dialogs (`failed to initialize UFUN 948792`), or data
  loss inside NX cannot be fixed by this package (see the troubleshooting section of the README).
- **Engineering-correctness claims beyond what `verify`/`deliver` check.** Neither `normal` nor
  `half` mode verifies standard-part GB identity, tolerance selection suitability, material
  appropriateness, 审签, dimension-chain closure, or manufacturability.
