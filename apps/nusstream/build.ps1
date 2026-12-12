# Package + Manifesto Updater + Deploy opzionale NusStream su TV via telnet root.
# Uso:
#   .\build.ps1                             # package + version.json + deploy completo sulla TV
#   .\build.ps1 -NoInstall                  # solo package + version.json (nessun tocco alla TV)
#   .\build.ps1 -NoInstall -Notes "..."     # personalizza le note di rilascio in version.json
param(
    [switch]$NoInstall,
    [string]$Notes = "Proxy streaming a IP fisso, campo proxy nelle impostazioni, pulsante Root (cani.rootmy.tv) e handoff al browser TV"
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# 1) Versione + package IPK
$appinfo = Get-Content app\appinfo.json -Raw | ConvertFrom-Json
$version = $appinfo.version
$ipk = "org.nusstream.app_${version}_all.ipk"
if (Test-Path $ipk) { Remove-Item $ipk -Force }
Write-Host "== ares-package (v$version) =="
ares-package app -o .
if (-not (Test-Path $ipk)) { throw "ipk non generato: $ipk" }
$sha256 = (Get-FileHash $ipk -Algorithm SHA256).Hash.ToLower()
Write-Host "OK: $ipk (sha256: $sha256)"

# 2) Genera version.json per l'updater ibrido (GitHub / PC LAN :8081 / Brume NAS :8080)
$mainSrc = Get-Content app\main.js -Raw
$seeds = @()
$seedsMatch = [regex]::Match($mainSrc, "var SEEDS = \[([\s\S]*?)\];")
if ($seedsMatch.Success) {
    foreach ($m in [regex]::Matches($seedsMatch.Groups[1].Value, "'(https://[^']+)'")) {
        $seeds += $m.Groups[1].Value
    }
}
$cdnMatch = [regex]::Match($mainSrc, "var CDN0 = '([^']+)';")
$cdn = if ($cdnMatch.Success) { $cdnMatch.Groups[1].Value } else { "" }

$manifest = [ordered]@{
    appId     = $appinfo.id
    version   = $version
    ipk       = $ipk
    sha256    = $sha256
    updatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    seeds     = $seeds
    cdn       = $cdn
    notes     = $Notes
}
$manifestJson = $manifest | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText((Join-Path $PSScriptRoot "version.json"), $manifestJson + "`n", (New-Object System.Text.UTF8Encoding($false)))
Write-Host "OK: version.json aggiornato (v$version)"

if ($NoInstall) { exit 0 }

# 3) Server statico sul PC (porta 8081)
if (-not (Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue)) {
    $repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
    Write-Host "== avvio server http :8081 (root $repoRoot) =="
    Start-Process python -ArgumentList '-m','http.server','8081','--bind','0.0.0.0','--directory',"$repoRoot" -WindowStyle Hidden
    Start-Sleep -Seconds 2
}

# 4) Deploy sulla TV (telnet root)
Write-Host "== deploy su TV =="
python "$PSScriptRoot\deploy.py" $ipk
if ($LASTEXITCODE -ne 0) { throw "deploy fallito (exit $LASTEXITCODE)" }
Write-Host "Fatto."
