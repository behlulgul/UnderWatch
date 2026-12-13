# ============================================================
# Builds UnderWatch.exe - a single file that runs the whole app.
# Usage: double-click build_exe.bat, or
#        powershell -ExecutionPolicy Bypass -File build_exe.ps1
# Requires: Python 3.10+ and Node.js 20.19+ or 22.12+ on PATH (only for building).
# ============================================================
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`n[ERROR] $text" -ForegroundColor Red; exit 1 }
function Run($exe, [string[]]$arguments) {
    & $exe @arguments
    if ($LASTEXITCODE -ne 0) { Fail "'$exe $($arguments -join ' ')' failed (exit code $LASTEXITCODE)" }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Fail 'Node.js was not found. Install a supported LTS version from https://nodejs.org/'
}
& node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit((major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major >= 23 ? 0 : 1)"
if ($LASTEXITCODE -ne 0) { Fail 'Node.js 20.19+ or 22.12+ is required. Install a supported LTS version from https://nodejs.org/' }

$uv = Get-Command uv -ErrorAction SilentlyContinue
$venvPython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'

Step 'Preparing Python environment (.venv)'
if (-not (Test-Path $venvPython)) {
    if ($uv) { Run 'uv' @('venv', '.venv') }
    else {
        $py = Get-Command python -ErrorAction SilentlyContinue
        if (-not $py) { Fail 'Python was not found. Install it from https://www.python.org/downloads/ (tick "Add to PATH").' }
        Run 'python' @('-m', 'venv', '.venv')
    }
}
if ($uv) {
    Run 'uv' @('pip', 'install', '--python', $venvPython, '-r', 'requirements.txt', 'pyinstaller')
} else {
    Run $venvPython @('-m', 'ensurepip', '--upgrade')
    Run $venvPython @('-m', 'pip', 'install', '-r', 'requirements.txt', 'pyinstaller')
}

Step 'Building the web interface'
Push-Location frontend
try {
    if (-not (Test-Path node_modules)) { Run 'npm' @('ci') }
    Run 'npm' @('run', 'build')
} finally { Pop-Location }

Step 'Packaging UnderWatch.exe'
Run $venvPython @(
    '-m', 'PyInstaller', 'launcher.py',
    '--noconfirm', '--clean', '--onefile', '--console',
    '--name', 'UnderWatch',
    '--icon', "$PSScriptRoot\assets\logo.ico",
    '--distpath', 'release',
    '--workpath', 'build\pyinstaller',
    '--specpath', 'build\pyinstaller',
    '--add-data', "$PSScriptRoot\frontend\dist;frontend\dist",
    '--hidden-import', 'engineio.async_drivers.threading'
)

$exe = Join-Path $PSScriptRoot 'release\UnderWatch.exe'
Write-Host "`nDone! Your app is ready:" -ForegroundColor Green
Write-Host "  $exe" -ForegroundColor White
Write-Host "Double-click it to start. You can copy it anywhere (e.g. your Desktop)." -ForegroundColor Gray
