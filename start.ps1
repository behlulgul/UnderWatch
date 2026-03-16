# ============================================================
# Dota Underlords Helper — Clean Start Script
# Kills zombie processes, then launches backend + frontend
# Usage: Right-click > Run with PowerShell  (or: powershell -File start.ps1)
# ============================================================

Write-Host "`n=== Dota Underlords Helper — Clean Start ===" -ForegroundColor Cyan

# 1. Kill any existing backend (python on port 3000)
Write-Host "`n[1/4] Killing zombie processes on port 3000..." -ForegroundColor Yellow
$connections = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($connections) {
    $pids = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($pid in $pids) {
        Write-Host "  Killing PID $pid" -ForegroundColor Red
        Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
} else {
    Write-Host "  No zombie found." -ForegroundColor Green
}

# 2. Kill any existing frontend (node on port 5173)
Write-Host "[2/4] Killing zombie processes on port 5173..." -ForegroundColor Yellow
$connections = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
if ($connections) {
    $pids = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($pid in $pids) {
        Write-Host "  Killing PID $pid" -ForegroundColor Red
        Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
} else {
    Write-Host "  No zombie found." -ForegroundColor Green
}

# 3. Start backend
Write-Host "`n[3/4] Starting backend (port 3000)..." -ForegroundColor Yellow
$backendProcess = Start-Process -FilePath "$PSScriptRoot\.venv\Scripts\python.exe" `
    -ArgumentList "-m", "backend.app" `
    -WorkingDirectory $PSScriptRoot `
    -PassThru -NoNewWindow
Write-Host "  Backend started (PID: $($backendProcess.Id))" -ForegroundColor Green
Start-Sleep -Seconds 2

# 4. Start frontend
Write-Host "[4/4] Starting frontend (port 5173)..." -ForegroundColor Yellow
$frontendProcess = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "cd /d $PSScriptRoot\frontend && npm run dev" `
    -PassThru -NoNewWindow
Write-Host "  Frontend started (PID: $($frontendProcess.Id))" -ForegroundColor Green

Write-Host "`n=== All services started! ===" -ForegroundColor Cyan
Write-Host "  Backend:  http://127.0.0.1:3000" -ForegroundColor White
Write-Host "  Frontend: http://127.0.0.1:5173" -ForegroundColor White
Write-Host "`nPress Ctrl+C to stop all services.`n" -ForegroundColor DarkGray

# Wait and cleanup on exit
try {
    Wait-Process -Id $backendProcess.Id
} finally {
    Write-Host "`nShutting down..." -ForegroundColor Yellow
    Stop-Process -Id $backendProcess.Id -Force -ErrorAction SilentlyContinue
    Stop-Process -Id $frontendProcess.Id -Force -ErrorAction SilentlyContinue
    # Also kill child processes (node spawns children)
    Get-Process -Name "node" -ErrorAction SilentlyContinue | Where-Object {
        $_.MainWindowTitle -eq ""
    } | Stop-Process -Force -ErrorAction SilentlyContinue
    Write-Host "All services stopped." -ForegroundColor Green
}
