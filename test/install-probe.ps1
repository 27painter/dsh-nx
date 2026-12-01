# Regression test for issue #1: Windows PowerShell 5.1 native-command stderr handling in install.ps1.
# Must run under powershell.exe (5.1) because pwsh 7 handles native stderr differently and masks this bug.

if ($PSVersionTable.PSVersion.Major -ne 5) {
    throw "test/install-probe.ps1 must run under Windows PowerShell 5.1 (powershell.exe), got $($PSVersionTable.PSVersion)"
}

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$InstallScript = Join-Path $RepoRoot "install.ps1"
$UpstreamJson = Join-Path $RepoRoot "lib\upstream.json"

function Invoke-SubPowerShell {
    param(
        [Parameter(Mandatory)][string[]]$Arguments
    )
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $global:LASTEXITCODE = 0
        $lines = & powershell.exe -NoProfile -ExecutionPolicy Bypass @Arguments 2>&1 | ForEach-Object { $_.ToString() }
        $code = $LASTEXITCODE
        return [pscustomobject]@{
            ExitCode = $code
            Text     = ($lines -join "`n")
        }
    } finally {
        $ErrorActionPreference = $prev
    }
}

function Find-HostPython {
    $candidates = @(
        "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe",
        "python"
    )
    foreach ($candidate in $candidates) {
        if ($candidate -ne "python" -and -not (Test-Path -LiteralPath $candidate)) { continue }
        $prev = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $global:LASTEXITCODE = 0
            $out = & $candidate -c "import sys; print(sys.executable); raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" 2>$null
            $code = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prev
        }
        if ($code -eq 0 -and $out) {
            return ($out | Select-Object -Last 1).Trim()
        }
    }
    throw "Python 3.11+ is required to run test/install-probe.ps1"
}

function Assert-Contains([string]$Haystack, [string]$Needle, [string]$Label) {
    if ($Haystack -notmatch [regex]::Escape($Needle)) {
        throw "Assertion failed ($Label): expected output to contain '$Needle'`n--- OUTPUT ---`n$Haystack`n--------------"
    }
}

function Assert-NotContains([string]$Haystack, [string]$Needle, [string]$Label) {
    if ($Haystack -match [regex]::Escape($Needle)) {
        throw "Assertion failed ($Label): expected output NOT to contain '$Needle'`n--- OUTPUT ---`n$Haystack`n--------------"
    }
}

$HostPy = Find-HostPython
$TmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("dsh-nx-install-probe-" + [guid]::NewGuid().ToString("N"))
$TmpPkg  = Join-Path $TmpRoot "pkg"
$TmpBase = Join-Path $TmpRoot "base"
$TmpHome = Join-Path $TmpRoot "home"
$PipMarker = Join-Path $TmpRoot "pip-called.txt"

$OrigUserProfile = $env:USERPROFILE

try {
    New-Item -ItemType Directory -Force -Path (Join-Path $TmpPkg "lib") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $TmpBase "dsh-skills\nxopen-journal") | Out-Null
    New-Item -ItemType Directory -Force -Path $TmpHome | Out-Null

    Copy-Item -LiteralPath $InstallScript -Destination (Join-Path $TmpPkg "install.ps1")
    Copy-Item -LiteralPath $UpstreamJson -Destination (Join-Path $TmpPkg "lib\upstream.json")
    Set-Content -LiteralPath (Join-Path $TmpBase "dsh-skills\nxopen-journal\SKILL.md") -Value "# stub" -Encoding UTF8

    # Build a disposable venv without pip, and provide a tiny stub pip package that records the invocation.
    $VenvDir = Join-Path $TmpBase "venv-nx"
    & $HostPy -m venv --without-pip $VenvDir
    if ($LASTEXITCODE -ne 0) { throw "creating disposable venv failed" }

    $StubPipDir = Join-Path $VenvDir "Lib\site-packages\pip"
    New-Item -ItemType Directory -Force -Path $StubPipDir | Out-Null
    $MarkerEscaped = $PipMarker.Replace("\", "\\")
    Set-Content -LiteralPath (Join-Path $StubPipDir "__main__.py") -Encoding UTF8 -Value @"
import sys
with open("$MarkerEscaped", "a", encoding="utf-8") as handle:
    handle.write(" ".join(sys.argv[1:]) + "\n")
"@

    $env:USERPROFILE = $TmpHome

    $JunctionsAllowed = $false
    $ProbeSrc = Join-Path $TmpRoot "_jprobe_src"
    $ProbeLnk = Join-Path $TmpRoot "_jprobe_lnk"
    New-Item -ItemType Directory -Force -Path $ProbeSrc | Out-Null
    try {
        New-Item -ItemType Junction -Path $ProbeLnk -Target $ProbeSrc -ErrorAction Stop | Out-Null
        $JunctionsAllowed = $true
        [System.IO.Directory]::Delete($ProbeLnk)
    } catch {
        if ($env:CI -or $env:GITHUB_ACTIONS) {
            throw "Junction creation failed in CI environment: $($_.Exception.Message)"
        }
        Write-Host "note: NTFS junctions denied by sandbox; pre-creating skill dirs for [5/5]"
        foreach ($j in @(
            (Join-Path $TmpHome ".dsh\skills\nxopen-journal"),
            (Join-Path $TmpHome ".codex\skills\nxopen-journal")
        )) {
            New-Item -ItemType Directory -Force -Path $j | Out-Null
        }
    } finally {
        if (Test-Path -LiteralPath $ProbeSrc) {
            Remove-Item -LiteralPath $ProbeSrc -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    # --- Case 1 (F1): fresh venv missing mcp + pydantic must NOT abort install.ps1 under PS 5.1 ---
    Set-Content -LiteralPath (Join-Path $TmpPkg "lib\probe.py") -Encoding UTF8 -Value @'
import json
print(json.dumps({"installed": False}))
'@

    $c1 = Invoke-SubPowerShell -Arguments @(
        "-File", (Join-Path $TmpPkg "install.ps1"),
        "-BaseDir", $TmpBase,
        "-Python", $HostPy
    )
    if ($c1.ExitCode -ne 0) {
        throw "Case 1 (F1 fresh venv) failed with exit $($c1.ExitCode)`n$($c1.Text)"
    }
    if (-not (Test-Path -LiteralPath $PipMarker)) {
        throw "Case 1 (F1): stub pip install was never invoked after missing mcp/pydantic probe"
    }
    $pipArgs = Get-Content -LiteralPath $PipMarker -Raw
    Assert-Contains $pipArgs "mcp>=2.2,<3" "Case 1 pip args (mcp)"
    Assert-Contains $pipArgs "pydantic>=2.12,<3" "Case 1 pip args (pydantic)"
    Assert-Contains $pipArgs "cad-deliver-mcp==1.0.1" "Case 1 pip args (cad-deliver-mcp)"
    Assert-Contains $c1.Text "[4/5] NX_HOME" "Case 1 reached step 4"
    Assert-Contains $c1.Text "[5/5] Skill junctions" "Case 1 reached step 5"
    Assert-Contains $c1.Text "dsh-nx install complete" "Case 1 completed"

    foreach ($j in @(
        (Join-Path $TmpHome ".dsh\skills\nxopen-journal"),
        (Join-Path $TmpHome ".codex\skills\nxopen-journal")
    )) {
        if (-not (Test-Path -LiteralPath $j)) {
            throw "Case 1: expected skill link dir at $j"
        }
        if ($JunctionsAllowed -and (((Get-Item -LiteralPath $j).Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0)) {
            throw "Case 1: expected $j to be an NTFS junction (ReparsePoint)"
        }
    }
    Write-Host "Case 1 (F1 fresh venv under PS 5.1)           -> PASS"

    # --- Case 2 (F2): probe.py writing to stderr still yields stdout JSON cleanly ---
    Set-Content -LiteralPath (Join-Path $TmpPkg "lib\probe.py") -Encoding UTF8 -Value @'
import json, sys
sys.stderr.write("probe stderr warning\n")
print(json.dumps({"installed": True, "root": "C:\\FakeNX"}))
'@

    # Verify Invoke-NativeQuiet extracted directly from install.ps1 via PowerShell AST.
    $tokens = $null
    $parseErrors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($InstallScript, [ref]$tokens, [ref]$parseErrors)
    if ($parseErrors.Count -gt 0) {
        throw "install.ps1 parse errors: $($parseErrors | Out-String)"
    }
    $fnAst = $ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq "Invoke-NativeQuiet" }, $true) | Select-Object -First 1
    if (-not $fnAst) {
        throw "Invoke-NativeQuiet function not found in install.ps1"
    }
    $probeResult = & {
        $ErrorActionPreference = "Stop"
        . ([scriptblock]::Create($fnAst.Extent.Text))
        Invoke-NativeQuiet -FilePath $HostPy -ArgumentList @((Join-Path $TmpPkg "lib\probe.py"))
    }
    if ($probeResult.ExitCode -ne 0) {
        throw "Case 2 AST check: expected ExitCode 0, got $($probeResult.ExitCode)"
    }
    $parsedProbe = ($probeResult.Stdout | Select-Object -Last 1) | ConvertFrom-Json
    if ($parsedProbe.root -ne "C:\FakeNX") {
        throw "Case 2 AST check: expected root C:\FakeNX, got $($parsedProbe.root)"
    }

    $c2 = Invoke-SubPowerShell -Arguments @(
        "-File", (Join-Path $TmpPkg "install.ps1"),
        "-BaseDir", $TmpBase,
        "-Python", $HostPy,
        "-Check"
    )
    Assert-Contains $c2.Text "[4/5] NX_HOME" "Case 2 reached step 4"
    Assert-Contains $c2.Text "[5/5] Skill junctions" "Case 2 reached step 5"
    Assert-NotContains $c2.Text "probe did not" "Case 2 probe did not error"
    Assert-NotContains $c2.Text "NX not found" "Case 2 NX root detected"
    if (-not [Environment]::GetEnvironmentVariable("NX_HOME", "User")) {
        Assert-Contains $c2.Text "MISSING (would set NX_HOME=C:\FakeNX)" "Case 2 parsed root from stdout"
    }
    Write-Host "Case 2 (F2 probe stderr + JSON stdout)        -> PASS"

    # --- Case 3 (F2): probe.py failing with non-zero exit logs a clear message and continues ---
    Set-Content -LiteralPath (Join-Path $TmpPkg "lib\probe.py") -Encoding UTF8 -Value @'
import sys
sys.stderr.write("probe boom\n")
sys.exit(1)
'@

    $c3 = Invoke-SubPowerShell -Arguments @(
        "-File", (Join-Path $TmpPkg "install.ps1"),
        "-BaseDir", $TmpBase,
        "-Python", $HostPy,
        "-Check"
    )
    Assert-Contains $c3.Text "probe did not succeed (exit 1)" "Case 3 logged probe failure"
    Assert-Contains $c3.Text "[5/5] Skill junctions" "Case 3 continued to step 5"
    Write-Host "Case 3 (F2 probe exit 1 logs and continues)   -> PASS"

    Write-Host "`ninstall-probe: 3 PS 5.1 regression cases behave as intended"
} finally {
    $env:USERPROFILE = $OrigUserProfile
    if ($JunctionsAllowed) {
        foreach ($j in @(
            (Join-Path $TmpHome ".dsh\skills\nxopen-journal"),
            (Join-Path $TmpHome ".codex\skills\nxopen-journal")
        )) {
            if (Test-Path -LiteralPath $j) {
                try { [System.IO.Directory]::Delete($j) } catch {}
            }
        }
    }
    if (Test-Path -LiteralPath $TmpRoot) {
        Remove-Item -LiteralPath $TmpRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
