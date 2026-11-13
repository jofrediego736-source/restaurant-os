# Restaurant OS

Plataforma SaaS para administrar establecimientos gastronómicos (restaurantes, sushi,
hamburgueserías, pizzerías, cafeterías): panel administrativo, tienda web, pedidos,
cocina (KDS), delivery, POS, inventario, finanzas, clientes, promociones y multi-sucursal.

> Estado: **Fase 0 – Fundaciones**. Estructura base y conexión API ↔ PostgreSQL.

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
| `pnpm test:e2e` | Pruebas end-to-end de la API (**requiere `pnpm db:up`**) |
| `pnpm --filter api prisma:generate` | Regenera el cliente de Prisma tras cambiar `schema.prisma` |
| `pnpm db:up` / `db:down` | Inicia / detiene PostgreSQL |
| `pnpm db:logs` | Muestra los logs de PostgreSQL |

## Seguridad

- Nunca subas `.env` ni credenciales al repositorio (`.gitignore` ya lo excluye).
- `.env.example` contiene solo valores de ejemplo para desarrollo.
