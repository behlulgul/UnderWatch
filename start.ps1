# ============================================================
# Dota Underlords Helper - Clean Start Script
# Kills zombie processes, then launches backend + frontend
# Usage: powershell -ExecutionPolicy Bypass -File start.ps1
# ============================================================

Write-Host ""
Write-Host "=== Dota Underlords Helper - Clean Start ===" -ForegroundColor Cyan

# 1. Kill any existing backend (python on port 3000)
Write-Host ""
Write-Host "[1/4] Killing zombie processes on port 3000..." -ForegroundColor Yellow
$connections = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($connections) {
    $procIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $procIds) {
        Write-Host "  Killing PID $procId" -ForegroundColor Red
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
} else {
    Write-Host "  No zombie found." -ForegroundColor Green
}

# 2. Kill any existing frontend (node on port 5173)
Write-Host "[2/4] Killing zombie processes on port 5173..." -ForegroundColor Yellow
$connections = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
if ($connections) {
    $procIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $procIds) {
        Write-Host "  Killing PID $procId" -ForegroundColor Red
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
} else {
    Write-Host "  No zombie found." -ForegroundColor Green
}

# 3. Start backend
Write-Host ""
Write-Host "[3/4] Starting backend (port 3000)..." -ForegroundColor Yellow
$backendProcess = Start-Process -FilePath (Join-Path $PSScriptRoot ".venv\Scripts\python.exe") `
    -ArgumentList "-m", "backend.app" `
    -WorkingDirectory $PSScriptRoot `
    -PassThru -NoNewWindow
Write-Host "  Backend started (PID: $($backendProcess.Id))" -ForegroundColor Green
Start-Sleep -Seconds 2

# 4. Start frontend
Write-Host "[4/4] Starting frontend (port 5173)..." -ForegroundColor Yellow
$frontendDir = Join-Path $PSScriptRoot "frontend"
$npmCmd = "cd /d ""$frontendDir"" & npm run dev"
$frontendProcess = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", $npmCmd `
    -PassThru -NoNewWindow
Write-Host "  Frontend started (PID: $($frontendProcess.Id))" -ForegroundColor Green

Write-Host ""
Write-Host "=== All services started! ===" -ForegroundColor Cyan
Write-Host "  Backend:  http://127.0.0.1:3000" -ForegroundColor White
Write-Host "  Frontend: http://127.0.0.1:5173" -ForegroundColor White
Write-Host ""
Write-Host "Press Ctrl+C to stop all services." -ForegroundColor DarkGray
Write-Host ""

# Wait and cleanup on exit
try {
    Wait-Process -Id $backendProcess.Id
} finally {
    Write-Host ""
    Write-Host "Shutting down..." -ForegroundColor Yellow
    Stop-Process -Id $backendProcess.Id -Force -ErrorAction SilentlyContinue
    Stop-Process -Id $frontendProcess.Id -Force -ErrorAction SilentlyContinue
    Write-Host "All services stopped." -ForegroundColor Green
}
