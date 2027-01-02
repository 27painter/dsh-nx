# Changelog

All notable changes to `dsh-nx` are documented in this file.

## [1.7.1] - 2027-01-02

### Changed
- **Pin `cad-deliver-mcp` `1.2.0` → `1.7.1`**: `1.7.1` is the next release published on PyPI after `1.2.0` (`1.3.0`–`1.7.0` never reached PyPI). Updated `lib/upstream.json` (`validated: "2027-01-02"`), the `lib/deliver-upstream.mjs` fallback version, `lib/standards.json` `_comment`/`_source` metadata (table entries untouched — upstream `src/cad_deliver/standards.json` is unchanged since `1.2.0`), `docs/delivery.md`, `docs/upstream-install.md`, `README.md`, `README.zh.md`, `test/deliver.test.mjs`, `test/antigravity-plugin.test.mjs`, and `test/install-probe.ps1`.
- **Delegation contract unchanged**: `dsh-nx deliver` still calls `cad_deliver.cli <targets> --profile <p> --out <file> --quiet` and reads `verdict` / `files[].checks` / `rules` / `not_checked` / `rule_profile` / `delivery_mode`; `test/deliver.test.mjs` passes against `cad-deliver-mcp==1.7.1`. New upstream capabilities (structured `fix_plan`, `--apply-fixes`, `confidence`, multi-format reports, waivers, baselines, external rules, attestations) are documented in `docs/delivery.md` but not yet surfaced by `dsh-nx`.
- **Package version** `1.7.0` → `1.7.1` in `package.json`, `package-lock.json`, `.codex-plugin/plugin.json`, and `.antigravity-plugin/plugin.json`.

## [1.7.0] - 2026-12-30

### Changed
- **Pin `cad-deliver-mcp` `1.0.1` → `1.2.0`**: updated `lib/upstream.json` (`validated: "2026-12-30"`), `lib/deliver-upstream.mjs` fallback, `lib/standards.json` (`_comment`/`_source` metadata only; table entries unchanged), `docs/delivery.md`, `docs/upstream-install.md`, `README.md`, `README.zh.md`, `test/install-probe.ps1`, and `test/antigravity-plugin.test.mjs`. Documented `1.2.0` field-based material extraction, optional `heat_treatment`/`surface_treatment`/`general_tolerance`, `φ40H7` single-tolerance fits, and `not_checked` in both modes.
- **`dsh-nx mode` output format (breaking for bare-value parsers)**: no-arg `dsh-nx mode` now prints `<value> (source: dir, <path>)`, `<value> (source: config, set <UTC ISO>)`, or `normal (source: default)` (checking `.dsh-nx-mode` in cwd only). `dsh-nx mode <normal|half>` also records `profileSetAt` in `~/.dsh/nx.json`.
- **Unified config/usage exit codes & `blocked` label**: invalid or conflicting `.dsh-nx-mode` exits `3` in `deliver` (no `delivery.json` written) and `2` in `verify`/`mode`; `verify` now rejects unknown `--profile` values with exit `2` instead of silently coercing to `normal`. `deliver` summary lines now report `<N> blocked` (distinct from `not checked: ...` items).

### Added
- **Repository hygiene**: added `SECURITY.md` (included in `package.json` `files`) and `.gitattributes` (`*.ps1` CRLF, source/docs LF, CAD/binary assets marked binary).
- **External library priority**: added skill patch #5 (`nxopen-external-library`) in `patches/nxopen-journal/apply_patches.py`, README section "和外部库怎么配合" / "Working with external standard-part libraries" (with NX 2406 `Reuse Examples` inventory and boundaries), external-part boundary notes in `docs/delivery.md`, and `test/external-library.test.mjs`.
- **Directory-level delivery mode & provenance**: added `lib/mode.mjs` supporting `.dsh-nx-mode` (`--profile` > `<dir>/.dsh-nx-mode` > `~/.dsh/nx.json` > `normal`; invalid or conflicting values fail loudly). Both `verify.json` and `delivery.json` (and `--json` stdout) now include `profile_source` (`flag` / `dir` / `config` / `default`).
- **Delivery gate discipline**: added skill patch #6 (`nxopen-delivery-gate`) enforcing `dsh-nx verify`/`deliver` and "exit `2` = `unknown` is not a pass", added per-run text caching in `apply_patches.py` so chained same-file patches work under `--check`, and added `test/delivery-gate.test.mjs`.

## [1.6.2] - 2026-12-28

### Changed
- **dsh 0.4.0-rc.1 compatibility (declaration and devDependency only)**: widened `engines.dsh` and
  `peerDependencies["@deepseek-ai/dsh-mcp-client"]` from `>=0.2.0-rc.1 <0.4.0-0` to
  `>=0.2.0-rc.1 <0.5.0-0`. dsh checks `engines.dsh` with prereleases included, so the old upper bound
  excluded `0.4.0-rc.1` even though the `McpClient` surface and `lib/mcp-client.mjs` resolution chain
  are unchanged.
- **devDependencies**: `@deepseek-ai/dsh-mcp-client` `^0.3.0-rc.1` -> `^0.4.0-rc.1` (so fallback resolution
  never hits a stale 0.3 copy).
- **Compatibility floor unchanged**: `lib/mcp-client.mjs` keeps `MIN_HOST = "0.3.0-rc.1"` so both 0.3 and
  0.4 hosts resolve their own bundled copy. No runtime code changes.

## [1.6.1] - 2026-12-13

### Changed
- **dsh 0.3 compatibility, declaration only**: `peerDependencies["@deepseek-ai/dsh-mcp-client"]` widened from
  `>=0.2.0-rc.1 <0.3.0-0` to `>=0.2.0-rc.1 <0.4.0-0`, with a matching `engines.dsh` range. dsh reads
  `engines.dsh` first and only then the dsh peers, and its check includes prereleases — the old upper bound
  excluded `0.3.0-rc.1`, so the bundle was skipped on a 0.3 host even though the `McpClient` surface this
  plugin uses (including the `reconnect` strategy) is unchanged.
- **MCP client resolution (`lib/mcp-client.mjs`)**: `lib/index.js` no longer imports
  `@deepseek-ai/dsh-mcp-client` bare. It resolves the running host's copy (`DSH_INSTALL_DIR`, including the one
  inside `app.asar` in a packaged desktop build), then the profile and global installs, and accepts a locally
  installed copy only at `>= 0.3.0-rc.1`. The README's `node_modules` junction workaround is no longer needed.
- **devDependencies**: `@deepseek-ai/dsh-mcp-client` `0.2.0-rc.2` -> `^0.3.0-rc.1`.

## [1.6.0] - 2026-12-05

### Added
- **On-demand bridge bootstrap (`bin/dsh-nx.mjs`)**: Added `dsh-nx serve --ensure-bridge` (with optional `--timeout <sec>`, default `240`) so MCP hosts can start the batch NX bridge automatically on first connection while keeping default `dsh-nx serve` strict for scripted callers.
- **Plugin preflight doctor modes (`bin/dsh-nx.mjs`)**: Added `doctor --plugin [--host codex|antigravity|dsh] [--soft]` emitting compact block-level status lines on `stderr`; `--soft` always exits `0` only when `--plugin` is active (interactive `doctor` still exits `1` on faults).
- **Codex plugin shell**: Added `.codex-plugin/plugin.json`, `.mcp.json` (`serve --ensure-bridge`, `startup_timeout_sec: 300`, `tool_timeout_sec: 600`), `hooks/hooks.json` (`doctor --plugin --soft`), `.agents/plugins/marketplace.json`, and `test/codex-plugin.test.mjs`.
- **Antigravity plugin shell**: Added closed-schema `.antigravity-plugin/plugin.json`, `mcp_config.json` (`${PLUGIN_ROOT}`, `timeoutSeconds: 600`), root `hooks.json`, `scripts/antigravity-preflight.mjs`, `test/antigravity-plugin.test.mjs`, and CI validation (`agy plugin validate ./` when available).
- **Package icons (`assets/`)**: Added `assets/make_icon.py`, `assets/icon.png` (512×512), and `assets/icon-180.png` (180×180), and wired all new plugin assets into `package.json` `files`.

## [1.5.0] - 2026-12-04

### Added
- **Installer skill patching & drift detection (`patches/nxopen-journal/apply_patches.py`, `install.ps1`, `bin/dsh-nx.mjs`)**: Shipped idempotent anchor-based patches for `SKILL.md`, `scripts/check_journal.py`, `agents/openai.yaml`, and `scripts/tests/verify_check_rules.py`. `install.ps1` now applies the patches immediately after extracting the pinned `4b77d88` archive (failing loudly on drift), records `dsh-nx-skill.json`, and checks patch state under `-Check`. `dsh-nx doctor` now reports the pinned upstream commit (`4b77d88`) and live patch status (`applied` / `pending` / `missing` / `drifted`).
- **One-command setup (`bin/dsh-nx.mjs`)**: Added `dsh-nx setup`, an idempotent wrapper that probes with `install.ps1 -Check`, installs any missing pieces, records `~/.dsh/nx.json`, and prints next steps.
- **Unit tests & CI gates (`test/verify.test.mjs`, `test/mode.test.mjs`, `test/patches.test.mjs`, `.github/workflows/check.yml`)**: Exported `near`, `parseExpectations`, `readVerifyJson`, and `compare` from `lib/verify.mjs` with 7 unit test groups; added 4 isolated `dsh-nx mode` persistence tests; added 5 patch/drift tests; added `dsh-nx version` and pinned upstream zip patch verification to CI.
- **Upstream reference (`docs/upstream-install.md`)**: Preserved verbatim manual installation steps for `DreamEnding/NX_MCP` and `EVOL233awa/nxopen-journal` for troubleshooting.

### Fixed
- **No silent no-op in dsh plugin (`lib/index.js`, `test/plugin.test.mjs`)**: When `NX_ENABLE_MCP != "1"`, `apply()` now checks read-only whether the skill or `venv-nx` is missing and logs an actionable `dsh-nx setup` command before returning without throwing.

## [1.4.2] - 2026-12-03

### Fixed
- **Installer documentation (`README.md`, `README.zh.md`)**: Removed the nonexistent `-Force` flag from `install.ps1` usage examples and documented `-Check` (read-only check; exits `1` when something is missing).
- **Upstream skill patch status (`README.md`, `README.zh.md`, `THIRD-PARTY-NOTICES.md`)**: Clarified that `install.ps1` currently extracts the unmodified `EVOL233awa/nxopen-journal` (`4b77d88`) archive and that release-aware patches for `SKILL.md` and `scripts/check_journal.py` are not yet applied by the installer (planned for `1.5.0`).

## [1.4.1] - 2026-12-01

Fixes the broken `1.4.0` merge release where unresolved conflict markers and silently dropped lines made the CLI and CI unrunnable.

### Fixed
- **Resolved all 19 merge conflict markers across 6 files**: `lib/deliver.mjs`, `bin/dsh-nx.mjs`, `test/deliver.test.mjs`, `README.md`, `README.zh.md`, and `.github/workflows/check.yml`.
- **Restored dropped declarations and profile handling**: restored `let profile = "normal";` in `lib/deliver.mjs` (preventing `ReferenceError`), restored `--profile=` detection in `bin/dsh-nx.mjs` (`verify` and `deliver`) and `lib/verify.mjs`, and kept PR #1's `NX 12, 2406, 2506 and 2512` / `--cwd` updates.
- **Restored `cadDeliver` pin & provenance**: restored `cadDeliver` (`cad-deliver-mcp==1.0.1`) in `lib/upstream.json`, `lib/standards.json` `_source`, `docs/` in `package.json` `files`, and SHA-pinned GitHub Actions in `.github/workflows/check.yml`.
- **Installer & regression test alignment (`install.ps1`, `test/install-probe.ps1`)**: unified the `cad-deliver-mcp` check in `install.ps1` to use `Invoke-NativeQuiet`, and updated `test/install-probe.ps1` stub `pip` recording to append so both `mcp`/`pydantic` and `cad-deliver-mcp==1.0.1` installs are asserted.

### Added
- **Anti-regression guards**: added `test/no-conflicts.test.mjs`, added a `No merge conflict markers` step at the start of `.github/workflows/check.yml`, wired `test/no-conflicts.test.mjs` into `npm test`, and added `preversion` / `prepublishOnly` hooks running `npm test` before tagging or publishing.

## [1.4.0] - 2026-11-30 (deprecated — broken build)

- **Do not use**: `v1.4.0` shipped with unresolved git merge conflict markers (`d09f8d2`). Upgrade to `1.4.1`.
- Intended changes included in `1.4.1`: tri-state `deliver` verdict (`pass` / `fail` / `unknown` exit `2`, usage/path exit `3`), delegation to pinned `cad-deliver-mcp==1.0.1` via `lib/deliver-upstream.mjs` with NX STL checks (`stl.*`), `docs/delivery.md`, and unified part-level vs drawing-level `half` qualifiers.

## [1.3.1] - 2026-11-30

Fixes [issue #1](https://github.com/27painter/dsh-nx/issues/1).

### Fixed
- **Windows PowerShell 5.1 fresh install failure (`install.ps1`)**: Under `$ErrorActionPreference = "Stop"`, native command stderr turns into a terminating `ErrorRecord` in PS 5.1 even when `2>$null` or `2>&1 | Out-Null` is used, causing `& $VenvPy -c "import mcp, pydantic"` to abort the installer on every fresh `venv-nx` before `pip install` could run. Wrapped native probe calls in `Invoke-NativeQuiet` (local `Continue` + explicit `$LASTEXITCODE` check).
- **Consistent `probe.py` error handling (`install.ps1`)**: Switched the `lib/probe.py` invocation in `[4/5] NX_HOME` to `Invoke-NativeQuiet` and replaced the silent `catch {}` with explicit messages so stderr output no longer drops stdout JSON and probe failures are visible.
- **`run-journal` unknown option handling (`lib/run-journal.mjs`)**: Added `--cwd` as an alias for `--workdir` / `-w`, and added edit-distance (`<= 2`) option suggestions (`did you mean --workdir?`) on unknown `--*` flags.

### Added
- **NX 2512 / CPython 3.12 verification (`lib/probe.py`, `.github/workflows/check.yml`)**: Added `"3.12": "NX 2512.1700"` to `VERIFIED_PYTHON` based on end-to-end verification reported in `#1`, synced the CI probe support-level assertion for `python312.dll` to `verified`, and updated release lists in `README.md`, `README.zh.md`, `lib/index.js`, and `package.json`.
- **Tests (`test/install-probe.ps1`, `test/run-journal.test.mjs`)**: Added a Windows PowerShell 5.1 regression suite for `install.ps1` and unit/CLI tests for `run-journal` option parsing; wired both into `.github/workflows/check.yml`.

## [1.3.0] - 2026-11-18

- Added `dsh-nx verify` (`lib/verify.mjs`, `lib/verify_journal.py`) to open `.prt` files inside batch NX and measure bodies, faces, edges, volume, mass, and bounding box.
- Added `dsh-nx deliver` (`lib/deliver.mjs`) and `dsh-nx mode normal|half` with `lib/standards.json`.
