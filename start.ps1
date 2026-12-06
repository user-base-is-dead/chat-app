$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Backend = Join-Path $Root 'backend'
$Libraries = if ($env:MSYS2_BIN) { $env:MSYS2_BIN } else { Join-Path $env:SystemDrive 'msys64/ucrt64/bin' }
$env:PATH = "$Libraries;$env:PATH"

$SecretFile = Join-Path $Backend 'config/secret.txt'
if (-not (Test-Path $SecretFile)) {
    $bytes = New-Object byte[] 48
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [IO.File]::WriteAllText($SecretFile, [Convert]::ToBase64String($bytes))
}

& (Join-Path $Root 'database/setup.ps1')

$env:CIVENTH_JWT_SECRET = [IO.File]::ReadAllText($SecretFile).Trim()
foreach ($name in 'CIVENTH_WALLET_NETWORK', 'CIVENTH_WALLET_RPC', 'CIVENTH_RELAYER_URL', 'CIVENTH_RELAYER_ACCESS') {
    Remove-Item "Env:$name" -ErrorAction SilentlyContinue
}

$Template = Join-Path $Backend 'config/config.json'
$RuntimeConfig = Join-Path $Backend 'config/config.runtime.json'
$Settings = Get-Content $Template -Raw | ConvertFrom-Json
$Settings.db_clients[0].passwd = ''
if ($env:CIVENTH_BIND) { $Settings.listeners[0].address = $env:CIVENTH_BIND }
[IO.File]::WriteAllText($RuntimeConfig, ($Settings | ConvertTo-Json -Depth 20))
$env:CIVENTH_CONFIG = 'config/config.runtime.json'

Write-Host "API on $($Settings.listeners[0].address):$($Settings.listeners[0].port) (set CIVENTH_BIND to change)"

$Relayer = $null
$Secure = $null
try {
    $Secure = Read-Host 'Fee wallet private key for USDT fees (press Enter to skip)' -AsSecureString
} catch {
    $Secure = $null
}
if ($Secure -and $Secure.Length -gt 0) {
    $Collector = if ($env:CIVENTH_FEE_COLLECTOR) { $env:CIVENTH_FEE_COLLECTOR } else { Read-Host 'Address that receives the USDT fees (press Enter to use the fee wallet)' }
    $Pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try {
        $env:CIVENTH_FEE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Pointer)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Pointer)
    }
    $env:CIVENTH_WALLET_NETWORK = $Settings.custom_config.wallet_network
    if ($Collector) { $env:CIVENTH_FEE_COLLECTOR = $Collector }
    $RelayerLog = Join-Path $Backend 'build/relayer.out.log'
    $RelayerErrors = Join-Path $Backend 'build/relayer.err.log'
    try {
        $Relayer = Start-Process node -ArgumentList 'src/server.js' -WorkingDirectory (Join-Path $Backend 'relayer') -RedirectStandardOutput $RelayerLog -RedirectStandardError $RelayerErrors -NoNewWindow -PassThru
    } finally {
        Remove-Item Env:CIVENTH_FEE_KEY, Env:CIVENTH_WALLET_NETWORK, Env:CIVENTH_FEE_COLLECTOR -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 3
    if ($Relayer.HasExited) {
        Write-Host 'The relayer stopped. USDT fees stay paused. Its errors:' -ForegroundColor Yellow
        Get-Content $RelayerErrors -Tail 5
        $Relayer = $null
    } else {
        Get-Content $RelayerLog -Tail 2
    }
} else {
    Write-Host 'Relayer skipped. USDT fees stay paused.'
}
$Secure = $null

Write-Host 'Civenth server on port 8080. The wallet uses REAL COINS. Press Ctrl+C to stop.'
Push-Location $Backend
try {
    & (Join-Path $Backend 'build/civenth_backend.exe')
} finally {
    Pop-Location
    if ($Relayer -and -not $Relayer.HasExited) { Stop-Process -Id $Relayer.Id -Force }
}
