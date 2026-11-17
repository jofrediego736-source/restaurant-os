# Funciones compartidas por instalar.ps1 e iniciar.ps1 (Windows PowerShell 5.1 o superior).
# Se cargan con:  . "$PSScriptRoot\comun.ps1"

$DeployDir = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $DeployDir '.env'
$DockerDesktopExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
$RespaldosDir = Join-Path $DeployDir 'respaldos'
$DriveConfigFile = Join-Path $PSScriptRoot 'respaldo-drive.json'
# Copias que se conservan (en el PC y en Google Drive).
$RespaldosAConservar = 30

function Write-Paso([string]$texto) {
    Write-Host ''
    Write-Host "==> $texto" -ForegroundColor Cyan
}

function Write-Aviso([string]$texto) {
    Write-Host "    ! $texto" -ForegroundColor Yellow
}

# IP de este PC en la red del local: la de la interfaz con la ruta por defecto (no las redes
# virtuales de WSL o Hyper-V).
function Get-LocalIp {
    $ruta = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
        Sort-Object -Property RouteMetric, InterfaceMetric |
        Select-Object -First 1
    if (-not $ruta) { return $null }
    $ip = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $ruta.InterfaceIndex -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '169.254.*' } |
        Select-Object -First 1
    if (-not $ip) { return $null }
    return [pscustomobject]@{ Ip = $ip.IPAddress; InterfaceIndex = $ruta.InterfaceIndex }
}

# Escribe el archivo en UTF-8 sin BOM y con saltos de línea LF (como lo espera Docker Compose).
function Write-Utf8Lf([string]$ruta, [string[]]$lineas) {
    $texto = ($lineas -join "`n") + "`n"
    [IO.File]::WriteAllText($ruta, $texto, (New-Object Text.UTF8Encoding($false)))
}

function Get-DireccionesLines([string]$ip) {
    return @(
        "LOCAL_IP=$ip",
        "SITE_ADDRESSES=https://$ip, https://localhost",
        "WEB_ORIGINS=https://$ip,https://localhost"
    )
}

# Bytes aleatorios criptográficamente seguros.
function Get-RandomBytes([int]$cantidad) {
    $bytes = New-Object byte[] $cantidad
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ,$bytes
}

# Primera vez: genera las claves del local. Nunca se regeneran (dejaría la base de datos
# inaccesible o invalidaría el segundo factor de todas las cuentas).
function New-LocalEnv([string]$ip) {
    $password = -join ((Get-RandomBytes 24) | ForEach-Object { $_.ToString('x2') })
    $mfaKey = [Convert]::ToBase64String((Get-RandomBytes 48))
    $lineas = @(
        "# Generado por instalar.ps1 el $(Get-Date -Format 'yyyy-MM-dd HH:mm'). No lo compartas ni lo subas a git.",
        '# No cambies POSTGRES_PASSWORD ni MFA_ENCRYPTION_KEY: ver .env.example.',
        "POSTGRES_PASSWORD=$password",
        "MFA_ENCRYPTION_KEY=$mfaKey"
    ) + (Get-DireccionesLines $ip)
    Write-Utf8Lf $EnvFile $lineas
    # Solo este usuario, los administradores y el sistema pueden leer las claves.
    & icacls.exe $EnvFile /inheritance:r /grant:r "${env:USERNAME}:F" '*S-1-5-32-544:F' '*S-1-5-18:F' | Out-Null
}

# Actualiza solo las direcciones (si cambió la IP). Devuelve $true si hubo cambios.
function Update-EnvDirecciones([string]$ip) {
    # @(...) asegura listas: con una sola línea, PowerShell devolvería un texto y + lo concatenaría.
    $actuales = @(Get-Content -Path $EnvFile -Encoding UTF8)
    $resto = @($actuales | Where-Object { $_ -notmatch '^(LOCAL_IP|SITE_ADDRESSES|WEB_ORIGINS)=' })
    $nuevas = $resto + @(Get-DireccionesLines $ip)
    if (($actuales -join "`n") -eq ($nuevas -join "`n")) { return $false }
    Write-Utf8Lf $EnvFile $nuevas
    return $true
}

# Ejecuta un programa externo sin que su salida de errores detenga el script (en PowerShell 5.1,
# con ErrorActionPreference = Stop, esa salida redirigida se vuelve un error fatal).
function Invoke-Externo([scriptblock]$comando) {
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $comando } finally { $ErrorActionPreference = $anterior }
}

function Test-DockerListo {
    try {
        Invoke-Externo { & docker info *> $null }
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
}

# Abre Docker Desktop si no está corriendo y espera a que responda.
function Wait-Docker([int]$segundos = 300) {
    if (Test-DockerListo) { return $true }
    if (Test-Path $DockerDesktopExe) { Start-Process -FilePath $DockerDesktopExe | Out-Null }
    $limite = (Get-Date).AddSeconds($segundos)
    while ((Get-Date) -lt $limite) {
        Start-Sleep -Seconds 5
        if (Test-DockerListo) { return $true }
    }
    return $false
}

# Archivo en el escritorio con las direcciones para conectar celulares y tablets.
function Write-ArchivoDirecciones([string]$ip) {
    $escritorio = [Environment]::GetFolderPath('Desktop')
    $lineas = @(
        'SISTEMA DEL LOCAL',
        '',
        "En este PC:            https://localhost",
        '',
        'Celulares, tablets y otros computadores (conectados al Wi-Fi del local):',
        "  1. Una sola vez:     http://$ip/certificado   (instalar el certificado y la app)",
        "  2. Luego:            https://$ip",
        '',
        "Actualizado: $(Get-Date -Format 'yyyy-MM-dd HH:mm'). Si la IP cambia, este archivo se actualiza solo al iniciar sesión."
    )
    [IO.File]::WriteAllLines((Join-Path $escritorio 'Direcciones del sistema.txt'), $lineas, (New-Object Text.UTF8Encoding($true)))
}

# Ejecuta "docker compose <argumentos>" en la carpeta deploy. La salida se muestra en pantalla
# (o se descarta con -SinSalida); el resultado queda en $LASTEXITCODE.
function Invoke-Compose([string[]]$argumentos, [switch]$SinSalida) {
    Push-Location $DeployDir
    try {
        if ($SinSalida) {
            Invoke-Externo { & docker compose @argumentos *> $null }
        } else {
            Invoke-Externo { & docker compose @argumentos 2>&1 | ForEach-Object { "$_" } | Out-Host }
        }
    } finally {
        Pop-Location
    }
}

# Igual que Invoke-Compose, pero entrega la contraseña por la entrada estándar (nunca como
# argumento: quedaría visible en la lista de procesos) y en UTF-8 (PowerShell 5.1 usa ASCII).
function Invoke-ComposeConClave([string[]]$argumentos, [string]$clave) {
    $OutputEncoding = New-Object Text.UTF8Encoding($false)
    Push-Location $DeployDir
    try {
        Invoke-Externo { $clave | & docker compose @argumentos 2>&1 | ForEach-Object { "$_" } | Out-Host }
    } finally {
        Pop-Location
    }
}

function Get-EnvValue([string]$nombre) {
    $linea = @(Get-Content -Path $EnvFile -Encoding UTF8) | Where-Object { $_ -like "$nombre=*" } | Select-Object -First 1
    if (-not $linea) { return $null }
    return $linea.Substring($nombre.Length + 1)
}

function Set-EnvValue([string]$nombre, [string]$valor) {
    $lineas = @(Get-Content -Path $EnvFile -Encoding UTF8)
    $nuevas = @($lineas | Where-Object { $_ -notlike "$nombre=*" }) + @("$nombre=$valor")
    Write-Utf8Lf $EnvFile $nuevas
}

# Configuración de la copia en Google Drive (o $null si no está activada).
function Get-DriveConfig {
    if (-not (Test-Path $DriveConfigFile)) { return $null }
    return Get-Content -Path $DriveConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
}

# La contraseña de respaldos se guarda protegida por Windows (DPAPI): solo esta cuenta de usuario,
# en este PC, puede recuperarla. Así la copia diaria se cifra sin pedirla cada vez.
function Get-ClaveDrive($config) {
    return ConvertTo-TextoPlano (ConvertTo-SecureString -String $config.clave)
}

function ConvertTo-TextoPlano([Security.SecureString]$segura) {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# Borra las copias más antiguas de una carpeta, dejando las últimas $RespaldosAConservar.
function Remove-RespaldosAntiguos([string]$carpeta, [string]$filtro) {
    Get-ChildItem -Path $carpeta -Filter $filtro -File -ErrorAction SilentlyContinue |
        Sort-Object -Property LastWriteTime -Descending |
        Select-Object -Skip $RespaldosAConservar |
        Remove-Item -Force
}

