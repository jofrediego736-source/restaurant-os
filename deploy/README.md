# Instalación en el PC del local

Todo el sistema corre en un computador del local; los demás dispositivos (tablet de cocina,
celulares, otros computadores) lo abren por el Wi-Fi, sin internet.

| Servicio | Qué hace | Abierto al Wi-Fi |
|---|---|---|
| `postgres` | Base de datos | No |
| `api` | API (aplica las migraciones al arrancar) | No |
| `web` | Panel web | No |
| `caddy` | HTTPS del local y página `/certificado` | Sí (puertos 80 y 443) |

> El instalador para Windows está en `windows/` (ver abajo). Las copias de seguridad y las
> actualizaciones son las etapas 3 y 4.

## Requisitos

- Docker Desktop (gratis para negocios de menos de 250 empleados y menos de US$10 millones de
  ingresos anuales).
- Internet **solo para instalar** (descarga de imágenes y dependencias). Después funciona sin él.

## Instalación en Windows (PC del local)

Requisitos: Windows 10 (versión 2004 o superior) u 11, 8 GB de RAM o más, internet durante la
instalación, y una cuenta de Windows **con permisos de administrador** que sea la que se use a
diario en ese PC.

1. **Docker Desktop**: instalarlo desde docker.com (activa WSL 2), reiniciar el PC y abrirlo una
   vez para aceptar sus condiciones (no hace falta crear una cuenta de Docker). Si pide activar
   la virtualización, se activa en la BIOS del PC.
2. **El sistema**: en GitHub, *Code → Download ZIP*; descomprimirlo, por ejemplo en
   `C:\SistemaLocal`.
3. **Instalar**: en `deploy\windows`, doble clic en **`instalar.cmd`**. Si Windows muestra
   "Windows protegió su PC", elegir *Más información → Ejecutar de todas formas*; luego aceptar
   el permiso de administrador.

El instalador (`instalar.ps1`):

- revisa los requisitos y espera a Docker Desktop;
- genera `deploy\.env` con las claves del local (legible solo por ese usuario y los
  administradores) y detecta la IP del PC;
- marca el Wi-Fi como red privada (pregunta antes) y abre los puertos 80 y 443 **solo para
  redes privadas**;
- evita que el PC se suspenda o hiberne enchufado;
- construye y levanta el sistema, e instala el certificado del local en ese PC (Chrome y Edge
  abren `https://localhost` sin advertencias);
- crea la tarea **"Sistema del local - inicio"**: al iniciar sesión en Windows abre Docker
  Desktop, actualiza la dirección si cambió la IP y levanta el sistema (registro en
  `deploy\windows\inicio.log`);
- deja en el escritorio **"Abrir el sistema"** y **"Direcciones del sistema.txt"**.

**Sin inicio de sesión automático**: después de un reinicio o un corte de luz, alguien debe
iniciar sesión en Windows; el sistema vuelve solo en uno o dos minutos.

**Recomendado**: reservar en el router la IP del PC (el instalador muestra la IP y la MAC) y
revisar que el Wi-Fi no tenga activado el aislamiento de clientes (*AP isolation*).

## Primera instalación en Mac o Linux (desde esta carpeta, `deploy/`)

```sh
./setup.sh
docker compose up -d --build
```

`setup.sh` genera `deploy/.env` con las claves de este local (contraseña de la base de datos y
llave del segundo factor). **Ese archivo no se comparte ni se sube a git, y sus claves no se
cambian después de instalar.** Si cambia la IP del equipo, vuelve a ejecutar `./setup.sh`
(solo actualiza las direcciones) y luego `docker compose up -d`.

## Conectar cada dispositivo (una vez)

1. Abrir `http://<IP del PC>/certificado` en el dispositivo.
2. Descargar e instalar el certificado del local (instrucciones para Android, iPhone, Windows y Mac).
3. Abrir `https://<IP del PC>` e **instalar la app** (Android: menú ⋮ → Instalar app; iPhone:
   Safari → Compartir → Agregar a inicio).

El primer ingreso permite registrar el local. Después, el registro queda cerrado
(`REGISTRATION_MODE=single`): el resto del personal entra por invitación.

## Comandos útiles (en `deploy/`)

| Comando | Para qué |
|---|---|
| `docker compose ps` | Ver si todo está corriendo |
| `docker compose logs -f api` | Ver los mensajes de la API |
| `docker compose down` | Detener (los datos se conservan) |
| `docker compose up -d --build` | Reconstruir y levantar tras cambios en el código |

**Nunca uses `docker compose down -v`**: borra la base de datos y la autoridad de certificados
del local (habría que reinstalar el certificado en todos los dispositivos).
