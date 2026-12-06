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

Write-Host 'Civenth server on port 8080. The wallet uses REAL COINS. Press Ctrl+C to stop.'
Push-Location $Backend
try {
    & (Join-Path $Backend 'build/civenth_backend.exe')
} finally {
    Pop-Location
}
