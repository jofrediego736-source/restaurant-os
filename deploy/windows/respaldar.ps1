# Copia de seguridad del sistema: base de datos + llave del segundo factor, verificada.
#   - Siempre en deploy\respaldos (se conservan las últimas 30).
#   - Si está activado (configurar-drive.cmd), además cifrada en Google Drive.
# La ejecuta a diario la tarea "Sistema del local - respaldo" (16:00, o al encender el PC si
# estaba apagado); a mano: respaldar-ahora.cmd. Escribe deploy\respaldos\estado.json, que el panel
# usa para avisar si lleva más de 2 días sin respaldos.
#Requires -Version 5.1
param([string]$Motivo = 'diario')

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"

$pendientes = Join-Path $RespaldosDir 'pendientes'
New-Item -ItemType Directory -Force -Path $RespaldosDir, $pendientes | Out-Null
$log = Join-Path $RespaldosDir 'respaldos.log'
$estadoFile = Join-Path $RespaldosDir 'estado.json'

function Write-Log([string]$texto) {
    $linea = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $texto"
    Add-Content -Path $log -Value $linea -Encoding UTF8
    Write-Host $linea
}

function Get-Ahora { return (Get-Date).ToUniversalTime().ToString('o') }

# Estado anterior (si existe), para conservar la fecha del último respaldo exitoso ante un error.
$estado = @{ lastBackupAt = $null; lastBackupFile = $null; driveEnabled = $false; lastDriveCopyAt = $null; lastError = $null; lastErrorAt = $null }
if (Test-Path $estadoFile) {
    try {
        $anterior = Get-Content -Path $estadoFile -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($clave in @($estado.Keys)) {
            if ($anterior.PSObject.Properties.Name -contains $clave) { $estado[$clave] = $anterior.$clave }
        }
    } catch { }
}

function Save-Estado {
    Write-Utf8Lf $estadoFile @(([pscustomobject]$estado | ConvertTo-Json))
}

$nombre = "respaldo-$(Get-Date -Format 'yyyy-MM-dd_HHmmss')-$Motivo"
$dumpEnContenedor = "/respaldos/pendientes/$nombre.dump"
$exito = $false
try {
    Write-Log "Respaldo ($Motivo): comenzando."
    if (-not (Wait-Docker 600)) { throw 'Docker Desktop no respondió.' }
    Invoke-Compose @('up', '-d') -SinSalida
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo levantar el sistema (docker compose up).' }

    # La base de datos puede estar recién arrancando.
    $lista = $false
    for ($intento = 0; $intento -lt 24 -and -not $lista; $intento++) {
        Invoke-Compose @('exec', '-T', 'postgres', 'pg_isready', '-U', 'restaurant_os', '-d', 'restaurant_os') -SinSalida
        $lista = ($LASTEXITCODE -eq 0)
        if (-not $lista) { Start-Sleep -Seconds 5 }
    }
    if (-not $lista) { throw 'La base de datos no respondió.' }

    Invoke-Compose @('exec', '-T', 'postgres', 'pg_dump', '-U', 'restaurant_os', '-d', 'restaurant_os', '-Fc', '-f', $dumpEnContenedor)
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump falló.' }
    # Verificación: el archivo debe poder leerse como respaldo de PostgreSQL.
    Invoke-Compose @('exec', '-T', 'postgres', 'pg_restore', '--list', $dumpEnContenedor) -SinSalida
    if ($LASTEXITCODE -ne 0) { throw 'El respaldo de la base de datos no pasó la verificación.' }
    Invoke-Compose @('exec', '-T', 'api', 'node', 'dist/cli/backup.js', 'pack', '--dump', $dumpEnContenedor, '--out', "/respaldos/$nombre.respaldo")
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo armar el archivo de respaldo.' }

    $estado.lastBackupAt = Get-Ahora
    $estado.lastBackupFile = "$nombre.respaldo"
    $estado.lastError = $null
    $estado.lastErrorAt = $null
    Remove-RespaldosAntiguos $RespaldosDir '*.respaldo'
    $tamano = [math]::Round((Get-Item (Join-Path $RespaldosDir "$nombre.respaldo")).Length / 1MB, 2)
    Write-Log "Respaldo guardado en el PC: $nombre.respaldo ($tamano MB)."
    $exito = $true

    # Copia cifrada en Google Drive (si está activada). Un error aquí no anula la copia del PC.
    $drive = Get-DriveConfig
    $estado.driveEnabled = [bool]$drive
    if ($drive) {
        try {
            if (-not (Test-Path $drive.carpeta)) {
                throw "no se encuentra la carpeta de Google Drive ($($drive.carpeta)). ¿Está abierta la app Google Drive?"
            }
            $cifrado = "$nombre.respaldo-cifrado"
            Invoke-ComposeConClave @('exec', '-T', 'api', 'node', 'dist/cli/backup.js', 'encrypt', '--in', "/respaldos/$nombre.respaldo", '--out', "/respaldos/pendientes/$cifrado") (Get-ClaveDrive $drive)
            if ($LASTEXITCODE -ne 0) { throw 'no se pudo cifrar el respaldo.' }
            Move-Item -Path (Join-Path $pendientes $cifrado) -Destination (Join-Path $drive.carpeta $cifrado) -Force
            Remove-RespaldosAntiguos $drive.carpeta '*.respaldo-cifrado'
            $estado.lastDriveCopyAt = Get-Ahora
            Write-Log 'Copia cifrada enviada a la carpeta de Google Drive.'
        } catch {
            $estado.lastError = "La copia a Google Drive falló: $($_.Exception.Message)"
            $estado.lastErrorAt = Get-Ahora
            Write-Log "ERROR: $($estado.lastError)"
        }
    }
} catch {
    $estado.lastError = "El respaldo falló: $($_.Exception.Message)"
    $estado.lastErrorAt = Get-Ahora
    Write-Log "ERROR: $($estado.lastError)"
} finally {
    Remove-Item -Path (Join-Path $pendientes '*') -Force -ErrorAction SilentlyContinue
    Save-Estado
}
if (-not $exito) { exit 1 }
