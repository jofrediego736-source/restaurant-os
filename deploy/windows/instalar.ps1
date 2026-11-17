# Instalación del sistema en el PC del local (Windows 10 u 11 con Docker Desktop).
# Se ejecuta una vez, como administrador: doble clic en instalar.cmd.
#   Opcional: -Ip 192.168.1.50 para no detectar la IP automáticamente.
#Requires -Version 5.1
param([string]$Ip)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"

function Stop-Instalacion([string]$texto) {
    Write-Host ''
    Write-Host "No se pudo completar la instalación: $texto" -ForegroundColor Red
    exit 1
}

Write-Host 'Instalación del sistema del local' -ForegroundColor Green

# ─── 1. Requisitos ───────────────────────────────────────────────────────────
Write-Paso 'Revisando los requisitos'
$esAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $esAdmin) { Stop-Instalacion 'ejecútalo como administrador (doble clic en instalar.cmd).' }

# Debe quedar en una carpeta fija y propia. Desde un ZIP, Windows lo ejecuta en una carpeta
# temporal (que borra solo, con las claves del local adentro); en OneDrive, las claves y los
# respaldos sin cifrar se subirían a la nube y la sincronización puede bloquear archivos.
$ubicacion = $DeployDir.ToLowerInvariant()
$temporal = [IO.Path]::GetTempPath().TrimEnd('\').ToLowerInvariant()
if ($ubicacion.StartsWith($temporal) -or $ubicacion -match '\.zip' -or $ubicacion -match '\\onedrive') {
    Stop-Instalacion ("se está ejecutando desde $DeployDir. Descomprime el ZIP en una carpeta fija fuera de OneDrive " +
        '(clic derecho en el ZIP > Extraer todo > C:\SistemaLocal) y ejecuta instalar.cmd desde ahí.')
}

$build = [Environment]::OSVersion.Version.Build
if ($build -lt 19041) { Stop-Instalacion 'se necesita Windows 10 versión 2004 o superior, o Windows 11.' }

$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
if ($ramGb -lt 7.5) { Write-Aviso "El PC tiene $ramGb GB de RAM; se recomiendan 8 GB o más." }

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-Instalacion 'falta Docker Desktop. Instálalo desde https://www.docker.com/products/docker-desktop/, reinicia el PC y vuelve a ejecutar el instalador.'
}
Write-Host '    Esperando a que Docker Desktop esté listo (puede tardar un par de minutos)...'
if (-not (Wait-Docker 300)) { Stop-Instalacion 'Docker Desktop no respondió. Ábrelo, espera a que diga que está corriendo y vuelve a intentarlo.' }
Write-Host '    Requisitos OK.'

# ─── 2. Dirección del PC y claves del local ──────────────────────────────────
Write-Paso 'Configurando la dirección del PC y las claves del local'
$red = Get-LocalIp
if ($Ip) {
    if ($Ip -notmatch '^(\d{1,3}\.){3}\d{1,3}$') { Stop-Instalacion "la IP '$Ip' no es válida." }
} elseif ($red) {
    $Ip = $red.Ip
} else {
    Stop-Instalacion 'no se pudo detectar la IP del PC. Conéctalo al Wi-Fi del local o indícala: instalar.ps1 -Ip 192.168.1.50'
}
if (Test-Path $EnvFile) {
    [void](Update-EnvDirecciones $Ip)
    Write-Host '    Ya existían claves del local: se conservan; solo se actualizó la dirección.'
} else {
    New-LocalEnv $Ip
    Write-Host '    Claves del local generadas (deploy\.env, solo legible por este usuario y los administradores).'
}
Write-Host "    Dirección del sistema: https://$Ip"

# ─── 3. Red privada y firewall ───────────────────────────────────────────────
Write-Paso 'Permitiendo que los dispositivos del Wi-Fi se conecten'
if ($red) {
    $perfil = Get-NetConnectionProfile -InterfaceIndex $red.InterfaceIndex -ErrorAction SilentlyContinue
    if ($perfil -and $perfil.NetworkCategory -ne 'Private') {
        Write-Aviso "La red '$($perfil.Name)' está marcada como pública: Windows bloquearía a los dispositivos."
        $respuesta = Read-Host '    ¿Es la red del local y quieres marcarla como privada? (s/n)'
        if ($respuesta -match '^[sS]') {
            Set-NetConnectionProfile -InterfaceIndex $red.InterfaceIndex -NetworkCategory Private
            Write-Host '    Red marcada como privada.'
        } else {
            Write-Aviso 'Sin red privada, los celulares y tablets no podrán conectarse.'
        }
    }
}
foreach ($regla in @(@{ Nombre = 'Sistema del local (HTTP)'; Puerto = 80 }, @{ Nombre = 'Sistema del local (HTTPS)'; Puerto = 443 })) {
    Get-NetFirewallRule -DisplayName $regla.Nombre -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $regla.Nombre -Direction Inbound -Protocol TCP -LocalPort $regla.Puerto `
        -Profile Private -Action Allow | Out-Null
}
Write-Host '    Puertos 80 y 443 abiertos solo para redes privadas.'

# ─── 4. Que el PC no se suspenda ─────────────────────────────────────────────
Write-Paso 'Evitando que el PC se suspenda mientras está enchufado'
& powercfg.exe /change standby-timeout-ac 0
& powercfg.exe /change hibernate-timeout-ac 0
Write-Host '    Listo (la pantalla sí puede apagarse; el sistema sigue funcionando).'

# ─── 5. Construir y levantar el sistema ──────────────────────────────────────
Write-Paso 'Construyendo y levantando el sistema (la primera vez tarda varios minutos y necesita internet)'
Push-Location $DeployDir
try {
    Invoke-Externo { & docker compose up -d --build }
    if ($LASTEXITCODE -ne 0) { Stop-Instalacion 'Docker no pudo levantar el sistema (revisa los mensajes de arriba).' }
} finally {
    Pop-Location
}
Write-Host '    Esperando a que el sistema responda...'
$listo = $false
$limite = (Get-Date).AddMinutes(5)
while ((Get-Date) -lt $limite -and -not $listo) {
    Start-Sleep -Seconds 5
    try {
        $respuesta = Invoke-WebRequest -Uri 'http://localhost/certificado/' -UseBasicParsing -TimeoutSec 5
        $listo = ($respuesta.StatusCode -eq 200)
    } catch { $listo = $false }
}
if (-not $listo) { Stop-Instalacion 'el sistema no respondió a tiempo. Revisa con: docker compose ps   y   docker compose logs api (en la carpeta deploy).' }
Write-Host '    El sistema está funcionando.'

# ─── 6. Este PC confía en el certificado del local ───────────────────────────
Write-Paso 'Instalando el certificado del local en este PC'
$certificado = Join-Path $env:TEMP 'certificado-del-local.crt'
$descargado = $false
for ($intento = 0; $intento -lt 12 -and -not $descargado; $intento++) {
    try {
        Invoke-WebRequest -Uri 'http://localhost/certificado/certificado-del-local.crt' -OutFile $certificado -UseBasicParsing -TimeoutSec 5
        $descargado = $true
    } catch { Start-Sleep -Seconds 5 }
}
if ($descargado) {
    Import-Certificate -FilePath $certificado -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
    Remove-Item $certificado -Force
    Write-Host '    Listo: Chrome y Edge abren https://localhost sin advertencias (reinícialos si estaban abiertos).'
} else {
    Write-Aviso 'No se pudo obtener el certificado. Instálalo a mano desde http://localhost/certificado'
}

# ─── 7. Arranque al iniciar sesión ───────────────────────────────────────────
Write-Paso 'Configurando el arranque automático al iniciar sesión en Windows'
$tarea = 'Sistema del local - inicio'
$accion = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\iniciar.ps1`""
$disparador = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$usuario = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName $tarea -Action $accion -Trigger $disparador -Principal $usuario -Settings $ajustes -Force | Out-Null
Write-Host "    Al iniciar sesión como '$env:USERNAME', el sistema se levanta solo (y actualiza la IP si cambió)."

# ─── 8. Copias de seguridad ──────────────────────────────────────────────────
Write-Paso 'Configurando las copias de seguridad (todos los días a las 16:00)'
New-Item -ItemType Directory -Force -Path $RespaldosDir | Out-Null
$accionRespaldo = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\respaldar.ps1`""
$disparadorRespaldo = New-ScheduledTaskTrigger -Daily -At '16:00'
# StartWhenAvailable: si a las 16:00 el PC estaba apagado, la copia se hace al encenderlo.
$ajustesRespaldo = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName 'Sistema del local - respaldo' -Action $accionRespaldo -Trigger $disparadorRespaldo `
    -Principal $usuario -Settings $ajustesRespaldo -Force | Out-Null
Write-Host "    Copia diaria en $RespaldosDir (se conservan las últimas $RespaldosAConservar)."
Write-Host ''
if (Get-DriveConfig) {
    Write-Host '    La copia en Google Drive ya está activada.'
    & "$PSScriptRoot\respaldar.ps1" -Motivo 'instalacion'
} else {
    $respuesta = Read-Host '    ¿Quieres guardar además una copia cifrada en Google Drive? Es opcional y se puede activar después (s/n)'
    if ($respuesta -match '^[sS]') {
        & "$PSScriptRoot\configurar-drive.ps1"
    } else {
        Write-Host '    Para activarla más adelante: doble clic en deploy\windows\configurar-drive.cmd'
        & "$PSScriptRoot\respaldar.ps1" -Motivo 'instalacion'
    }
}

# ─── 9. Accesos en el escritorio ─────────────────────────────────────────────
Write-Paso 'Creando los accesos en el escritorio'
$escritorio = [Environment]::GetFolderPath('Desktop')
[IO.File]::WriteAllLines((Join-Path $escritorio 'Abrir el sistema.url'), @('[InternetShortcut]', 'URL=https://localhost/'))
Write-ArchivoDirecciones $Ip
Write-Host "    'Abrir el sistema' y 'Direcciones del sistema.txt'."

# ─── Resumen ─────────────────────────────────────────────────────────────────
$mac = $null
if ($red) { $mac = (Get-NetAdapter -InterfaceIndex $red.InterfaceIndex -ErrorAction SilentlyContinue).MacAddress }
Write-Host ''
Write-Host '¡Instalación completa!' -ForegroundColor Green
Write-Host ''
Write-Host "  En este PC:                     https://localhost"
Write-Host "  Conectar celulares y tablets:   http://$Ip/certificado   (una vez por dispositivo)"
Write-Host "  Luego, en esos dispositivos:    https://$Ip"
Write-Host ''
Write-Host 'Recomendado: deja fija la IP de este PC en el router (reserva de DHCP), para que los' -ForegroundColor Yellow
Write-Host 'dispositivos siempre lo encuentren en la misma dirección:' -ForegroundColor Yellow
Write-Host "  IP a reservar: $Ip"
if ($mac) { Write-Host "  MAC de este PC: $mac" }
Write-Host '  Y revisa que el router no tenga activado el "aislamiento de clientes" (AP isolation) en el Wi-Fi.'
Write-Host ''
Write-Host 'Importante: después de un reinicio o un corte de luz, inicia sesión en Windows y el sistema'
Write-Host 'se levanta solo en uno o dos minutos.'
Write-Host ''
Write-Host 'Copias de seguridad: todos los días a las 16:00. Para restaurar: deploy\windows\restaurar.cmd.'
Write-Host 'Para hacer una copia en cualquier momento: deploy\windows\respaldar-ahora.cmd.'
