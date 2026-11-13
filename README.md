# Restaurant OS

Plataforma SaaS para administrar establecimientos gastronómicos (restaurantes, sushi,
hamburgueserías, pizzerías, cafeterías): panel administrativo, tienda web, pedidos,
cocina (KDS), delivery, POS, inventario, finanzas, clientes, promociones y multi-sucursal.

> Estado: **Fase 1 – Núcleo SaaS**. Modelo multi-tenant inicial (organizaciones, usuarios, membresías).

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | Next.js · React · TypeScript · Tailwind CSS (`apps/web`) |
| Backend | NestJS · TypeScript · REST · WebSockets (`apps/api`) |
| Base de datos | PostgreSQL 17 (Docker) · Prisma ORM 7 (driver adapter `@prisma/adapter-pg`) |
| Monorepo | pnpm workspaces |

## Estructura

```
restaurant-os/
├── apps/
│   ├── api/              # Backend NestJS
│   └── web/              # Frontend Next.js
├── packages/             # Código compartido (se crea cuando haga falta)
├── docker-compose.yml    # PostgreSQL local
├── .env.example          # Plantilla de variables de entorno
└── pnpm-workspace.yaml
```

## Modelo de datos

```
Organization 1 ──── N Membership N ──── 1 User
                      (role)
```

- **Organization**: cliente del SaaS (restaurante o cadena). Estado `ACTIVE` / `SUSPENDED`.
- **User**: personal que accede al panel. Un usuario puede pertenecer a varias organizaciones.
- **Membership**: rol del usuario en una organización: `OWNER`, `ADMIN`, `MANAGER`, `CASHIER`,
  `WAITER`, `KITCHEN`, `DELIVERY`.
- IDs UUID v7, tablas en `snake_case`, fechas `timestamptz`, borrados restringidos (`onDelete: Restrict`).
- Esquema: `apps/api/prisma/schema.prisma` · Migraciones: `apps/api/prisma/migrations/`.

## Decisiones de arquitectura

- **Monorepo con pnpm workspaces**: frontend, backend y código compartido en un solo repositorio.
- **Multi-tenant con base de datos compartida**: cada tabla de negocio tendrá una columna
  `organizationId`; todas las consultas se filtrarán por organización.
- **PostgreSQL en Docker**, expuesto solo en `127.0.0.1`.
- **Un único `.env` en la raíz**, usado por Docker, la API y Prisma. La API valida sus
  variables al arrancar (`apps/api/src/config/env.validation.ts`) y no inicia si son inválidas.

## Requisitos

- Node.js 24 (ver `.nvmrc`)
- pnpm (vía Corepack)
- Docker Desktop

## Puesta en marcha (desarrollo)

Todos los comandos se ejecutan desde la raíz del proyecto (`restaurant-os/`).

```bash
# 1. Variables de entorno
cp .env.example .env        # luego edita .env y cambia POSTGRES_PASSWORD
                            # (genera una con: openssl rand -hex 24)

# 2. Dependencias (también genera el cliente de Prisma)
pnpm install

# 3. Base de datos
pnpm db:up                  # levanta PostgreSQL
docker compose ps           # debe mostrar "healthy"
pnpm db:migrate             # aplica las migraciones de la base de datos

# 4. Aplicaciones (en terminales separadas)
pnpm dev:api                # API  → http://localhost:3001
pnpm dev:web                # Web  → http://localhost:3000
```

Comprobar que la API se conecta a la base de datos:

```bash
curl http://localhost:3001/health   # {"status":"ok","database":"up"}
```

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | `200` si la API y la base de datos responden; `503` si la base de datos no responde |

## Scripts de la raíz

| Script | Acción |
|---|---|
| `pnpm dev:api` | API en modo desarrollo (recarga automática) |
| `pnpm dev:web` | Web en modo desarrollo |
| `pnpm build` | Compila todas las aplicaciones |
| `pnpm lint` | Ejecuta el linter en todas las aplicaciones |
| `pnpm test` | Ejecuta las pruebas disponibles |
| `pnpm test:e2e` | Pruebas end-to-end de la API (**requiere `pnpm db:up` y `pnpm db:migrate`**) |
| `pnpm --filter api prisma:generate` | Regenera el cliente de Prisma tras cambiar `schema.prisma` |
| `pnpm db:up` / `db:down` | Inicia / detiene PostgreSQL |
| `pnpm db:logs` | Muestra los logs de PostgreSQL |
| `pnpm db:migrate` | Crea/aplica migraciones en desarrollo (`prisma migrate dev`) |

## Seguridad

- Nunca subas `.env` ni credenciales al repositorio (`.gitignore` ya lo excluye).
- `.env.example` contiene solo valores de ejemplo para desarrollo.
- La API envía cabeceras de seguridad HTTP (`helmet`) y no expone `X-Powered-By`.
- Las contraseñas se almacenan solo como hash (`users.password_hash`).
