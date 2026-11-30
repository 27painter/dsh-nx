# Changelog

All notable changes to `dsh-nx` are documented in this file.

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
