# Upstream install steps, verbatim

These are the two upstream projects' own instructions, kept out of the README so it stays readable. This is
also what `dsh-nx setup` / `install.ps1` automates — read it only when troubleshooting a failed manual install;
normal setup should run `dsh-nx setup` (or `.\install.ps1`).

If you are not sure what is already on the machine, run `.\install.ps1 -Check` first: it is read-only and
reports what is missing without modifying anything.

---

## 1. NX MCP server & bridge — `DreamEnding/NX_MCP` (pinned at `4a7c8811`, MIT)

Source: <https://github.com/DreamEnding/NX_MCP#quick-start>

### 1.1 Install the sidecar (upstream Quick Start)

Prerequisites: **Windows**, a local native **Siemens NX** installation, **Python 3.10+**, **PowerShell 7**,
Git and an MCP client that supports stdio servers.

```powershell
git clone https://github.com/DreamEnding/NX_MCP.git
Set-Location NX_MCP
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e .
New-Item -ItemType Directory -Force 'C:\NX_MCP_WORKSPACE' | Out-Null
```

### 1.2 Start one NX bridge (upstream Option A & Option B)

**Option A — Interactive C# bridge:**

```powershell
.\nx_gui_bridge\build.ps1 -NxRoot 'C:\Program Files\Siemens\NX2206'
```

Create `nx_gui_bridge/build/gui-bridge.json` next to the generated DLL:

```json
{
  "workspace": "C:\\NX_MCP_WORKSPACE",
  "state_dir": "C:\\Users\\<you>\\.nx-mcp"
}
```

In NX, choose **File -> Execute -> NX Open** (`Ctrl+U`) and load `nx_gui_bridge/build/NxMcpGuiBridge.dll`.
Loading an unsigned DLL requires an NX Open .NET author license (`dotnet_author`).

**Option B — Python batch bridge:**

```powershell
$env:NX_MCP_WORKSPACE = 'C:\NX_MCP_WORKSPACE'
$env:NX_MCP_STATE_DIR = Join-Path $env:USERPROFILE '.nx-mcp'
$env:NX_MCP_ALLOW_UNVERIFIED_PYTHON_BRIDGE = '1'
$env:NX_MCP_BRIDGE_STOP_FILE = Join-Path $env:NX_MCP_WORKSPACE "bridge-$([guid]::NewGuid()).stop"
Write-Output "Stop the bridge by creating: $env:NX_MCP_BRIDGE_STOP_FILE"
& 'C:\Program Files\Siemens\NX2506\NXBIN\run_journal.exe' (Join-Path (Get-Location) 'examples/start_nx_bridge.py')
```

### 1.3 Configure your MCP client (upstream)

```json
{
  "mcpServers": {
    "nx-mcp": {
      "command": "C:\\src\\NX_MCP\\.venv\\Scripts\\python.exe",
      "args": ["-m", "nx_mcp.server"],
      "env": {
        "NX_MCP_WORKSPACE": "C:\\NX_MCP_WORKSPACE",
        "NX_MCP_STATE_DIR": "C:\\Users\\<you>\\.nx-mcp"
      }
    }
  }
}
```

**Why `dsh-nx` adapts this:** upstream requires Python 3.10+, leaving NX 12 (embedded Python 3.6.1) out of
reach. `dsh-nx` vendors the five Python batch-bridge modules into `nxsrc/`, ports them down to 3.6.1 with a
forward-compatible `dataclasses` shim (see [`nxsrc/PORT-NOTES.md`](../nxsrc/PORT-NOTES.md)), drops `outputSchema`
on the 16 certified tools to cut `tools/list` tokens by 64%, and wraps lifecycle in `dsh-nx bridge-start` /
`bridge-stop` / `serve`.

---

## 2. NXOpen Journal skill — `EVOL233awa/nxopen-journal` (pinned at `4b77d88` / `v1.3.0`, MIT)

Source: <https://github.com/EVOL233awa/nxopen-journal>

Upstream is authored for Siemens NX 12 (embedded Python 3.6.1) with host Python 3.11+ for checks.

### 2.1 Manual clone & placement (upstream instructions)

```powershell
git clone https://github.com/EVOL233awa/nxopen-journal
```

Place the `nxopen-journal` directory into your agent's skill directory:
- Codex CLI: `~/.codex/skills/nxopen-journal`
- ZCode: `~/.zcode/skills/nxopen-journal`
- Claude Code: `~/.claude/skills/nxopen-journal`
- Verify `SKILL.md`, `scripts/run_journal_batch.bat`, and `scripts/tests/RUN_TESTS.bat` exist.

### 2.2 Environment & verification (upstream instructions)

- OS: Windows 11; NX 12 (`12.0.0.27`), `%NX_HOME%\NXBIN\run_journal.exe` present (`NX_HOME` defaults to `D:\UG-NX12`).
- Host Python 3.11+ (used by `check_repo.py`, `check_journal.py`, PDF verification, and `nxopen-mcp`).
- Run static check and regression suite:

```powershell
python scripts\check_repo.py        # expect: CHECK_REPO_OK
scripts\tests\RUN_TESTS.bat         # expect: === ALL TESTS PASSED ===
```

- Optional `nxopen-mcp` API index & embeddings (upstream):

```powershell
pip install "nxopen-mcp[embed,reflect]"   # or: uvx nxopen-mcp
nxopen-mcp index --nx-path <NX_HOME>
```

Configure `NXOPEN_MCP_EMBEDDER` (`llama` or `ollama`), `NXOPEN_MCP_OLLAMA_URL`, and `NXOPEN_MCP_OLLAMA_MODEL` (`bge-m3`).

**What `dsh-nx` patches on install:** `install.ps1` downloads the pinned zip archive at `4b77d88`, extracts it
into `<BaseDir>\dsh-skills\nxopen-journal`, and immediately runs
[`patches/nxopen-journal/apply_patches.py`](../patches/nxopen-journal/apply_patches.py) (idempotent, with
`--check` drift detection) so `SKILL.md` lists embedded Python per release (12 = 3.6.1, 2406 = 3.10,
2506/2512 = 3.12), `scripts/check_journal.py` accepts `--python-version` and `--print-python`,
`agents/openai.yaml` reflects `12 / 2406 / 2506`, and `scripts/tests/verify_check_rules.py` covers 3.10 gating.

---

## 3. What `dsh-nx setup` / `install.ps1` automates

1. `[1/5]` Checks host Python >= 3.11.
2. `[2/5]` Creates `<BaseDir>\venv-nx` and installs `"mcp>=2.2,<3"`, `"pydantic>=2.12,<3"`, and pinned `cad-deliver-mcp==1.0.1` (when not already in `venv-solidworks`/`venv-nx`).
3. `[3/5]` Downloads `nxopen-journal` at `4b77d88`, applies `patches/nxopen-journal/apply_patches.py`, and writes `dsh-nx-skill.json`.
4. `[4/5]` Probes local NX installations via `lib/probe.py` and sets user-level `NX_HOME` if unset.
5. `[5/5]` Creates NTFS junctions into `~/.dsh/skills/nxopen-journal` and `~/.codex/skills/nxopen-journal`.
