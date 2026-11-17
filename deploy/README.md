# Instalación en el PC del local

Todo el sistema corre en un computador del local; los demás dispositivos (tablet de cocina,
celulares, otros computadores) lo abren por el Wi-Fi, sin internet.

| Servicio | Qué hace | Abierto al Wi-Fi |
|---|---|---|
| `postgres` | Base de datos | No |
| `api` | API (aplica las migraciones al arrancar) | No |
| `web` | Panel web | No |
| `caddy` | HTTPS del local y página `/certificado` | Sí (puertos 80 y 443) |

> **Etapa 1**: probado en un Mac. El instalador para Windows, el arranque automático, las
> copias de seguridad y las actualizaciones son las etapas 2 a 4.

## Requisitos

- Docker Desktop (gratis para negocios de menos de 250 empleados y menos de US$10 millones de
  ingresos anuales).
- Internet **solo para instalar** (descarga de imágenes y dependencias). Después funciona sin él.

## Primera instalación (desde esta carpeta, `deploy/`)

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
