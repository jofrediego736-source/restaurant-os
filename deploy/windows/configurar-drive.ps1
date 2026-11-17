# Activa (o desactiva) la copia cifrada de los respaldos en Google Drive.
# Requiere la app gratuita "Google Drive para escritorio" instalada en este PC, con la cuenta del
# Dueño: el sistema solo copia archivos a una carpeta de Drive, y la app los sube a Google.
#   configurar-drive.cmd            activar o cambiar
#   configurar-drive.ps1 -Desactivar
#Requires -Version 5.1
param([switch]$Desactivar)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"

if ($Desactivar) {
    Remove-Item -Path $DriveConfigFile -Force -ErrorAction SilentlyContinue
    Write-Host 'Copia en Google Drive desactivada. Las copias del PC siguen funcionando.' -ForegroundColor Green
    Write-Host 'Las copias que ya estaban en Drive no se borran.'
    exit 0
}

Write-Host 'Copia de los respaldos en Google Drive' -ForegroundColor Green
Write-Host ''
Write-Host 'Necesitas la app "Google Drive para escritorio" instalada en este PC y con tu cuenta abierta'
Write-Host '(se descarga gratis desde google.com/drive/download).'

# Google Drive para escritorio aparece como una unidad (normalmente G:) con "Mi unidad" adentro.
$base = $null
foreach ($unidad in Get-PSDrive -PSProvider FileSystem) {
    foreach ($nombre in @('Mi unidad', 'My Drive')) {
        $candidata = Join-Path $unidad.Root $nombre
        if (Test-Path $candidata) { $base = $candidata; break }
    }
    if ($base) { break }
}
if ($base) {
    Write-Host ''
    $respuesta = Read-Host "Se encontró Google Drive en $base. ¿Usar esa ubicación? (s/n)"
    if ($respuesta -notmatch '^[sS]') { $base = $null }
}
if (-not $base) {
    Write-Host ''
    $base = Read-Host 'Escribe la ruta de tu carpeta de Google Drive (por ejemplo G:\Mi unidad)'
    if (-not $base -or -not (Test-Path $base)) {
        Write-Host 'No se encuentra esa carpeta. Abre Google Drive para escritorio y vuelve a intentarlo.' -ForegroundColor Red
        exit 1
    }
}
$carpeta = Join-Path $base 'Respaldos del sistema del local'
New-Item -ItemType Directory -Force -Path $carpeta | Out-Null

Write-Host ''
Write-Host 'Ahora elige la CONTRASEÑA DE RESPALDOS. Las copias de Google Drive se cifran con ella:' -ForegroundColor Yellow
Write-Host 'aunque alguien entre a la cuenta de Google, no podrá leerlas.' -ForegroundColor Yellow
Write-Host 'Si la olvidas, las copias de Drive NO se podrán recuperar. Anótala en un lugar seguro.' -ForegroundColor Yellow
Write-Host '(Las copias del PC no la necesitan.)'
$clave = $null
while (-not $clave) {
    Write-Host ''
    $primera = ConvertTo-TextoPlano (Read-Host 'Contraseña de respaldos (al menos 10 caracteres)' -AsSecureString)
    if ($primera.Length -lt 10) { Write-Host 'Debe tener al menos 10 caracteres.' -ForegroundColor Red; continue }
    $segunda = ConvertTo-TextoPlano (Read-Host 'Repítela' -AsSecureString)
    if ($primera -cne $segunda) { Write-Host 'No coinciden. Inténtalo de nuevo.' -ForegroundColor Red; continue }
    $clave = $primera
}

# Protegida por Windows (DPAPI): solo esta cuenta, en este PC, puede leerla.
$protegida = ConvertFrom-SecureString -SecureString (ConvertTo-SecureString -String $clave -AsPlainText -Force)
Write-Utf8Lf $DriveConfigFile @(([pscustomobject]@{ carpeta = $carpeta; clave = $protegida } | ConvertTo-Json))

Write-Host ''
Write-Host "Listo. Las copias cifradas se guardarán en: $carpeta" -ForegroundColor Green
Write-Host 'Haciendo una primera copia para comprobar que todo funciona...'
& "$PSScriptRoot\respaldar.ps1" -Motivo 'prueba-drive'
if ($LASTEXITCODE -eq 0 -and (Get-ChildItem -Path $carpeta -Filter '*.respaldo-cifrado' -File | Select-Object -First 1)) {
    Write-Host ''
    Write-Host 'Comprobado: la copia cifrada está en Google Drive.' -ForegroundColor Green
} else {
    Write-Host ''
    Write-Host 'La copia de prueba no llegó a Google Drive: revisa los mensajes de arriba.' -ForegroundColor Red
}
