# Restaura el sistema desde una copia de seguridad (del PC o de Google Drive).
# Doble clic en restaurar.cmd. Antes de restaurar se hace una copia del estado actual.
# Sirve también para pasar el sistema a un PC nuevo: instalarlo ahí (instalar.cmd), copiar el
# respaldo a deploy\respaldos (o activar la misma carpeta de Drive) y restaurar.
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"

function Stop-Restauracion([string]$texto) {
    Write-Host ''
    Write-Host "No se restauró nada: $texto" -ForegroundColor Red
    exit 1
}

Write-Host 'Restaurar el sistema desde una copia de seguridad' -ForegroundColor Green
if (-not (Test-Path $EnvFile)) { Stop-Restauracion 'el sistema no está instalado en este PC (ejecuta primero instalar.cmd).' }
if (-not (Wait-Docker 300)) { Stop-Restauracion 'Docker Desktop no respondió.' }

# ─── Elegir la copia ─────────────────────────────────────────────────────────
$copias = @(Get-ChildItem -Path $RespaldosDir -Filter '*.respaldo' -File -ErrorAction SilentlyContinue |
    ForEach-Object { [pscustomobject]@{ Archivo = $_; Origen = 'PC'; Cifrada = $false } })
$drive = Get-DriveConfig
if ($drive -and (Test-Path $drive.carpeta)) {
    $copias += @(Get-ChildItem -Path $drive.carpeta -Filter '*.respaldo-cifrado' -File |
        ForEach-Object { [pscustomobject]@{ Archivo = $_; Origen = 'Google Drive'; Cifrada = $true } })
}
$copias = @($copias | Sort-Object -Property { $_.Archivo.LastWriteTime } -Descending | Select-Object -First 40)
if ($copias.Count -eq 0) { Stop-Restauracion "no hay copias en $RespaldosDir$(if ($drive) { ' ni en Google Drive' })." }

Write-Host ''
for ($i = 0; $i -lt $copias.Count; $i++) {
    $c = $copias[$i]
    $fecha = $c.Archivo.LastWriteTime.ToString('yyyy-MM-dd HH:mm')
    $mb = [math]::Round($c.Archivo.Length / 1MB, 2)
    Write-Host ("  {0,2}. {1}   {2,-13} {3} MB   {4}" -f ($i + 1), $fecha, $c.Origen, $mb, $c.Archivo.Name)
}
Write-Host ''
$eleccion = Read-Host 'Número de la copia a restaurar (Enter para cancelar)'
if (-not $eleccion) { Stop-Restauracion 'cancelado.' }
$numero = 0
if (-not [int]::TryParse($eleccion, [ref]$numero) -or $numero -lt 1 -or $numero -gt $copias.Count) { Stop-Restauracion 'número inválido.' }
$copia = $copias[$numero - 1]

Write-Host ''
Write-Host "Se restaurará la copia del $($copia.Archivo.LastWriteTime.ToString('yyyy-MM-dd HH:mm')) ($($copia.Origen))." -ForegroundColor Yellow
Write-Host 'Todo lo registrado después de esa fecha (ventas, pagos, cambios) se reemplaza por lo de la copia.' -ForegroundColor Yellow
$confirmacion = Read-Host 'Para continuar escribe RESTAURAR'
if ($confirmacion -cne 'RESTAURAR') { Stop-Restauracion 'cancelado.' }

# ─── Copia del estado actual, por si acaso ───────────────────────────────────
Write-Paso 'Guardando una copia del estado actual'
& "$PSScriptRoot\respaldar.ps1" -Motivo 'antes-de-restaurar'
if ($LASTEXITCODE -ne 0) {
    $seguir = Read-Host 'No se pudo copiar el estado actual. ¿Restaurar igual? (s/n)'
    if ($seguir -notmatch '^[sS]') { Stop-Restauracion 'cancelado.' }
}

$trabajo = Join-Path $RespaldosDir 'restaurar'
New-Item -ItemType Directory -Force -Path $trabajo | Out-Null
$sistemaDetenido = $false
$falla = $null
$cambiarClave = $null
try {
    # ─── Preparar el archivo (descifrar si viene de Drive) ───────────────────
    Write-Paso 'Abriendo la copia'
    if ($copia.Cifrada) {
        Copy-Item -Path $copia.Archivo.FullName -Destination (Join-Path $trabajo 'elegido.respaldo-cifrado') -Force
        $descifrado = $false
        for ($intento = 1; $intento -le 3 -and -not $descifrado; $intento++) {
            $clave = ConvertTo-TextoPlano (Read-Host 'Contraseña de respaldos' -AsSecureString)
            Invoke-ComposeConClave @('exec', '-T', 'api', 'node', 'dist/cli/backup.js', 'decrypt', '--in', '/respaldos/restaurar/elegido.respaldo-cifrado', '--out', '/respaldos/restaurar/elegido.respaldo') $clave
            $descifrado = ($LASTEXITCODE -eq 0)
        }
        if (-not $descifrado) { throw 'no se pudo descifrar la copia (contraseña incorrecta o archivo dañado).' }
    } else {
        Copy-Item -Path $copia.Archivo.FullName -Destination (Join-Path $trabajo 'elegido.respaldo') -Force
    }
    $salida = $null
    Push-Location $DeployDir
    try {
        $salida = Invoke-Externo { & docker compose exec -T api node dist/cli/backup.js unpack --in /respaldos/restaurar/elegido.respaldo --dump /respaldos/restaurar/elegido.dump 2>$null }
    } finally {
        Pop-Location
    }
    if ($LASTEXITCODE -ne 0 -or -not $salida) { throw 'la copia está dañada o no es un respaldo del sistema.' }
    $contenido = ($salida | Select-Object -Last 1) | ConvertFrom-Json
    Invoke-Compose @('exec', '-T', 'postgres', 'pg_restore', '--list', '/respaldos/restaurar/elegido.dump') -SinSalida
    if ($LASTEXITCODE -ne 0) { throw 'la base de datos de la copia no pasó la verificación.' }

    # La llave del segundo factor debe ser la de la copia (distinta si viene de otro PC). Se cambia
    # solo si la restauración termina bien: si fallara, la base de datos sigue con la llave actual.
    if ((Get-EnvValue 'MFA_ENCRYPTION_KEY') -ne $contenido.mfaKey) { $cambiarClave = $contenido.mfaKey }

    # ─── Restaurar ───────────────────────────────────────────────────────────
    Write-Paso 'Restaurando la base de datos'
    Invoke-Compose @('stop', 'web', 'api')
    $sistemaDetenido = $true
    # En una sola transacción: si algo falla, la base de datos queda como estaba.
    Invoke-Compose @('exec', '-T', 'postgres', 'pg_restore', '-U', 'restaurant_os', '-d', 'restaurant_os', '--clean', '--if-exists', '--no-owner', '--single-transaction', '/respaldos/restaurar/elegido.dump')
    if ($LASTEXITCODE -ne 0) { throw 'pg_restore falló; la base de datos quedó como estaba antes de intentarlo.' }
    if ($cambiarClave) {
        Set-EnvValue 'MFA_ENCRYPTION_KEY' $cambiarClave
        Write-Host '    La copia viene de otra instalación: se usa su llave del segundo factor.'
    }
} catch {
    $falla = $_.Exception.Message
} finally {
    # Los archivos de trabajo pueden estar descifrados: se borran siempre.
    Remove-Item -Path $trabajo -Recurse -Force -ErrorAction SilentlyContinue
}
if ($falla) {
    Write-Host ''
    Write-Host "Error: $falla" -ForegroundColor Red
    if ($sistemaDetenido) { Invoke-Compose @('up', '-d') -SinSalida }
    exit 1
}

Write-Paso 'Levantando el sistema'
Invoke-Compose @('up', '-d')
Write-Host ''
Write-Host "Listo: el sistema quedó como estaba el $($copia.Archivo.LastWriteTime.ToString('yyyy-MM-dd HH:mm'))." -ForegroundColor Green
Write-Host 'En uno o dos minutos vuelve a estar disponible.'
