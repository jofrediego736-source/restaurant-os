# Se ejecuta al iniciar sesión en Windows (tarea programada creada por instalar.ps1): abre Docker
# Desktop si hace falta, actualiza la dirección si cambió la IP del PC y levanta el sistema.
# Deja un registro en deploy\windows\inicio.log.
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"

$log = Join-Path $PSScriptRoot 'inicio.log'
function Write-Log([string]$texto) {
    Add-Content -Path $log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $texto" -Encoding UTF8
}

# El registro no crece sin límite: se conservan las últimas 500 líneas.
if ((Test-Path $log) -and (Get-Content $log).Count -gt 500) {
    (Get-Content $log | Select-Object -Last 500) | Set-Content -Path $log -Encoding UTF8
}

try {
    Write-Log 'Inicio de sesión: levantando el sistema.'
    if (-not (Wait-Docker 600)) { Write-Log 'ERROR: Docker Desktop no respondió en 10 minutos.'; exit 1 }

    # La red puede tardar unos segundos en conectarse después de iniciar sesión.
    $red = $null
    for ($intento = 0; $intento -lt 12 -and -not $red; $intento++) {
        $red = Get-LocalIp
        if (-not $red) { Start-Sleep -Seconds 5 }
    }
    if ($red -and (Test-Path $EnvFile)) {
        if (Update-EnvDirecciones $red.Ip) { Write-Log "La IP cambió: ahora es $($red.Ip)." }
        Write-ArchivoDirecciones $red.Ip
    } elseif (-not $red) {
        Write-Log 'AVISO: sin conexión de red; se levanta con la dirección anterior.'
    }

    Push-Location $DeployDir
    try {
        Invoke-Externo { & docker compose up -d 2>&1 | ForEach-Object { "$_" } | Add-Content -Path $log -Encoding UTF8 }
    } finally {
        Pop-Location
    }
    if ($LASTEXITCODE -eq 0) { Write-Log 'Sistema levantado.' } else { Write-Log "ERROR: docker compose terminó con código $LASTEXITCODE." }
} catch {
    Write-Log "ERROR: $($_.Exception.Message)"
    exit 1
}
