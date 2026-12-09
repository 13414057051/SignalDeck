$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
$PidFile = Join-Path $ProjectRoot "deploy\.runtime\pids.json"

if (-not (Test-Path $PidFile)) {
    throw "未找到 PID 文件: $PidFile"
}

$Pids = Get-Content $PidFile -Raw | ConvertFrom-Json

function Stop-IfRunning([int]$ProcessId, [string]$Name) {
    $Process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($null -eq $Process) {
        Write-Host "[skip] $Name pid=$ProcessId 已退出"
        return
    }
    Stop-Process -Id $ProcessId
    Write-Host "[stop] $Name pid=$ProcessId"
}

if ($Pids.control) { Stop-IfRunning $Pids.control "control-service" }
if ($Pids.mediaMtx) { Stop-IfRunning $Pids.mediaMtx "MediaMTX" }
foreach ($Instance in $Pids.obs) {
    Stop-IfRunning $Instance.pid "OBS $($Instance.name)"
}

Remove-Item $PidFile -Force
Write-Host "停止完成。"
