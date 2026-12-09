param(
    [string]$ConfigPath = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Resolve-Path (Join-Path $ScriptDir "..\..")

if ([string]::IsNullOrWhiteSpace($ConfigPath)) {
    $ConfigPath = Join-Path $ProjectRoot "deploy\system.json"
}

if (-not (Test-Path $ConfigPath)) {
    throw "缺少部署配置: $ConfigPath。请从 deploy\system.example.json 复制并修改。"
}

$Config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$RuntimeDir = Join-Path $ProjectRoot "deploy\.runtime"
$LogDir = Join-Path $RuntimeDir "logs"
New-Item -ItemType Directory -Force -Path $RuntimeDir, $LogDir | Out-Null

$Pids = @{
    control = $null
    mediaMtx = $null
    obs = @()
}

function Resolve-ProjectPath([string]$Value) {
    if ([System.IO.Path]::IsPathRooted($Value)) { return $Value }
    return Join-Path $ProjectRoot $Value
}

$ControlEntry = Resolve-ProjectPath "server\dist\index.js"
if (-not (Test-Path $ControlEntry)) {
    throw "缺少 server\dist\index.js，请先执行 npm run build。"
}

$EnvFile = Resolve-ProjectPath "server\.env"
if (-not (Test-Path $EnvFile)) {
    Write-Warning "未找到 server\.env，将使用开发默认账号和令牌。上线前必须配置。"
}

$MediaMtxExe = Resolve-ProjectPath $Config.mediaMtxExe
$MediaMtxConfig = Resolve-ProjectPath $Config.mediaMtxConfig
if (-not (Test-Path $MediaMtxExe)) {
    throw "找不到 MediaMTX 可执行文件: $MediaMtxExe"
}
if (-not (Test-Path $MediaMtxConfig)) {
    throw "找不到 MediaMTX 配置: $MediaMtxConfig"
}

$MediaMtxProcess = Start-Process `
    -FilePath $MediaMtxExe `
    -ArgumentList "`"$MediaMtxConfig`"" `
    -WorkingDirectory (Split-Path -Parent $MediaMtxConfig) `
    -WindowStyle Hidden `
    -PassThru
$Pids.mediaMtx = $MediaMtxProcess.Id
Write-Host "[start] MediaMTX pid=$($MediaMtxProcess.Id)"

$ControlProcess = Start-Process `
    -FilePath $Config.controlCommand `
    -ArgumentList $Config.controlArgs `
    -WorkingDirectory $ProjectRoot `
    -WindowStyle Hidden `
    -PassThru
$Pids.control = $ControlProcess.Id
Write-Host "[start] control-service pid=$($ControlProcess.Id)"

foreach ($Instance in $Config.obsInstances) {
    $Exe = Resolve-ProjectPath $Instance.exe
    $WorkingDirectory = Resolve-ProjectPath $Instance.workingDirectory
    if (-not (Test-Path $Exe)) {
        Write-Warning "找不到 OBS: $Exe，跳过 $($Instance.name)"
        continue
    }
    $ObsProcess = Start-Process `
        -FilePath $Exe `
        -ArgumentList $Instance.args `
        -WorkingDirectory $WorkingDirectory `
        -PassThru
    $Pids.obs += @{
        name = $Instance.name
        pid = $ObsProcess.Id
    }
    Write-Host "[start] OBS $($Instance.name) pid=$($ObsProcess.Id)"
}

$Pids | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $RuntimeDir "pids.json") -Encoding UTF8
Write-Host "启动完成。PID 文件: $(Join-Path $RuntimeDir 'pids.json')"

Start-Sleep -Seconds 2
try {
    $Health = Invoke-RestMethod -Uri "http://127.0.0.1:8080/api/health" -TimeoutSec 5
    Write-Host "[health] control-service ok=$($Health.ok) uptime=$($Health.uptimeSec)s"
} catch {
    Write-Warning "控制服务健康检查失败，请查看日志或手动运行 node server/dist/index.js。"
}
