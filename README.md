# Restaurant OS

Plataforma SaaS para administrar establecimientos gastronómicos (restaurantes, sushi,
hamburgueserías, pizzerías, cafeterías): panel administrativo, tienda web, pedidos,
cocina (KDS), delivery, POS, inventario, finanzas, clientes, promociones y multi-sucursal.

> Estado: **Fase 1 – Núcleo SaaS**. Modelo multi-tenant con roles y permisos editables por cada local.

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
Organization 1 ──── N Role
     1                 1
     │                 │
     N                 N
  Membership N ──── 1 User
```

- **Organization**: cliente del SaaS (restaurante o cadena). Estado `ACTIVE` / `SUSPENDED`.
- **User**: personal que accede al panel. Un usuario puede pertenecer a varias organizaciones.
- **Role**: roles **definidos y editables por cada local** (p. ej. "Sushiman", "Barista").
  Cada rol tiene una lista de permisos del catálogo del sistema.
- **Membership**: usuario + organización + rol. Una llave foránea compuesta
  `(organization_id, role_id)` impide, a nivel de base de datos, asignar un rol de otro local.
- IDs UUID v7, tablas en `snake_case`, fechas `timestamptz`, borrados restringidos (`onDelete: Restrict`).
- Esquema: `apps/api/prisma/schema.prisma` · Migraciones: `apps/api/prisma/migrations/`.

## Roles y permisos

**Principio: nada del negocio queda fijo en el código.** Cada local configura su operación y el
sistema controla quién puede editar cada cosa mediante permisos.

- **Permisos**: definidos en el código (`apps/api/src/access-control/permissions.ts`), porque cada
  uno corresponde a una funcionalidad que la API hace cumplir. El catálogo crece con cada funcionalidad.
- **Roles**: cada local los crea, edita y elimina, y decide qué permisos tiene cada uno.
- **Roles iniciales** (`role-templates.ts`): Dueño, Administrador, Encargado, Cajero, Mesero,
  Cocina, Repartidor y Contabilidad. Son solo un punto de partida: el local puede modificarlos.
  Permisos iniciales del catálogo, los pedidos, los pagos y la caja:

  | Rol | Permisos iniciales |
  |---|---|
  | Administrador | además de los administrativos: `reports.view`, `catalog.*`, `orders.*`, `payments.*`, `payment_methods.manage`, `cash.*` y `cash_registers.manage` (todos) |
  | Encargado | `catalog.*`, `orders.*`, `payments.*`, `cash.operate`, `cash.view`, `cash_registers.manage` |
  | Cajero | `catalog.availability`, `orders.create`, `orders.view`, `orders.update_status`, `payments.create`, `cash.operate` |
  | Mesero | `orders.create`, `orders.view` |
  | Cocina | `catalog.availability`, `orders.view`, `orders.update_status` |
  | Contabilidad | `cash.view`, `reports.view` | Las plantillas se aplican al crear un
  local; los locales ya existentes conservan sus roles y su Dueño asigna los permisos nuevos.
- **Dueño** es un rol de sistema: tiene todos los permisos (incluidos los futuros) y no se puede
  editar ni eliminar, para que un local nunca quede sin administrador.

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
                            # y MFA_ENCRYPTION_KEY (genera una con: openssl rand -base64 48)
                            # WEB_ORIGIN y TRUST_PROXY ya traen el valor para desarrollo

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

Documentación interactiva de la API (solo fuera de producción): http://localhost:3001/docs
(especificación OpenAPI en `/docs-json`).

Comprobar que la API se conecta a la base de datos:

```bash
curl http://localhost:3001/health   # {"status":"ok","database":"up"}
```

## Panel web (apps/web)

Next.js 16 (App Router, Cache Components) con Tailwind 4. Con la API y la web corriendo
(`pnpm dev:api` y `pnpm dev:web`), el panel está en http://localhost:3000.

| Ruta | Pantalla |
|---|---|
| `/ingresar` | Inicio de sesión, con el paso del código del segundo factor si la cuenta lo tiene |
| `/registro` | Registrar un local nuevo (con su Dueño) |
| `/panel` | Elegir el local, si la persona trabaja en varios |
| `/panel/[local]` | Panel del local: el menú muestra solo las secciones que la persona puede usar |
| `/panel/[local]/vender` | Punto de venta (`orders.create`): se adapta a celular, tablet (vertical u horizontal) y computador |
| `/panel/[local]/pedidos` | Pedidos (`orders.view`): filtros, detalle, avanzar estado, cobrar, anular pagos y cancelar |
| `/panel/[local]/cocina` | Cocina (`orders.view`; avanzar con `orders.update_status`): pedidos activos en columnas, tiempo de espera por colores, sonido al llegar uno nuevo |
| `/panel/[local]/reportes` | Reportes (`reports.view`): ventas, cobros, productos, horas, sucursales y caja de un período; cada sección se descarga en CSV para Excel |
| `/panel/[local]/caja` | Caja (`cash.operate` o `cash.view`): turnos, movimientos y cierre |
| `/panel/[local]/ajustes` | Ajustes → Sucursales (`branches.manage`): crear, editar, pausar pedidos, archivar |
| `/panel/[local]/ajustes/local` | Ajustes → Local (`organization.manage`): nombre y zona horaria; dirección web y moneda solo se muestran |
| `/panel/[local]/ajustes/medios-de-pago` | Ajustes → Medios de pago (`payment_methods.manage`): crear, editar, ordenar, archivar, eliminar si nunca se usó |
| `/panel/[local]/ajustes/personal` | Ajustes → Personal (`members.manage`): equipo, rol, sucursales, suspender; invitar y revocar invitaciones |
| `/panel/[local]/ajustes/roles` | Ajustes → Roles (`roles.manage`): crear, editar permisos y eliminar; el Dueño solo se ve |
| `/panel/[local]/ajustes/actividad` | Ajustes → Actividad (`audit.view`): quién hizo qué y cuándo, con lo que cambió; filtros por área, persona y día |
| `/panel/[local]/cuenta` | Mi cuenta: segundo factor de la propia cuenta (cualquier persona) |
| `/invitacion/[enlace]` | Pública: aceptar una invitación (cuenta nueva con nombre y contraseña, o ingresando con la cuenta existente) |
| `/panel/[local]/catalogo` | Catálogo (`catalog.manage`): categorías y productos, con sus grupos de opciones |
| `/panel/[local]/catalogo/opciones` | Grupos de opciones (Tamaño, Agregados…) y sus opciones |
| `/panel/[local]/catalogo/sucursal` | Por sucursal: precio propio (`catalog.manage`) y agotados (`catalog.availability`); quien solo marca agotados entra directo aquí |

- **El navegador solo habla con la web.** `src/app/api/[...path]/route.ts` reenvía `/api/*` a la
  API (`API_URL`, por defecto `http://localhost:3001`): la cookie de sesión sigue siendo HttpOnly
  y la API no necesita CORS. Se usa un Route Handler, y no `rewrites`, porque los rewrites de
  Next.js no envían la IP del navegador (`X-Forwarded-For`); sin ella, el límite de intentos y la
  auditoría verían a todo el personal con la IP del servidor web.
- Solo se reenvían las cabeceras necesarias (`src/lib/api/forwarding.ts`), nunca todas.
- La API acepta esas peticiones con `WEB_ORIGIN` (protección CSRF) y toma la IP del navegador
  con `TRUST_PROXY=1`. Ver `.env.example`.
- `src/proxy.ts` manda a `/ingresar` a quien entra al panel sin cookie de sesión; la verificación
  real la hace la API en cada petición.
- La cookie `__Host-sid` es `Secure`. Chrome y Firefox la aceptan en `http://localhost`; si otro
  navegador no mantiene la sesión en desarrollo, usa uno de esos.
- **Punto de venta**: el total lo calcula siempre la API (`/orders/quote`, con un pequeño retraso
  para no consultar en cada toque); la pantalla no tiene lógica de precios propia. Cada pedido
  lleva su `Idempotency-Key`: si se corta la conexión al confirmar, el reintento no lo duplica.
  La sucursal elegida se recuerda en ese navegador.
- **Cobro** (`payments.create`): total o en partes, con propina, vuelto en efectivo y número de
  operación si el medio lo exige. El efectivo va al turno de caja abierto de la persona (o se
  elige uno); quien no opera caja solo ve los medios que no van al cajón.
- **Caja** (`cash.operate` o `cash.view`): cajas de la sucursal con su estado, abrir turno con el
  fondo sugerido (lo que quedó en el cajón al cerrar el anterior), entradas y salidas de efectivo
  con motivo, y cierre con el efectivo contado. Cierre ciego: lo esperado y los totales solo los ve
  quien tiene `cash.view`; el cajero ve la diferencia al cerrar. Con `cash_registers.manage` se
  agregan, renombran, archivan y reactivan cajas. Historial de los últimos 20 cierres.
- **Pedidos** (`orders.view`): por defecto, los activos de hoy (recibidos, en preparación y listos).
  Filtros de estado, pago y día; "hoy" es la fecha del navegador, que en el local coincide con el
  día del negocio. En el detalle: avanzar al estado siguiente (`orders.update_status`), cobrar el
  saldo con la misma ventana del punto de venta (`payments.create`), anular un pago con motivo
  (`payments.void`) y cancelar con motivo (`orders.cancel`; con pagos vigentes, la API lo impide).
  La lista se actualiza con el botón "Actualizar".
- **Ajustes**: cada pestaña aparece solo con su permiso; quien entra a una que no puede usar va a
  la primera que sí. Medios de pago de cualquier POS: el tipo (efectivo, tarjeta, transferencia u
  otro) decide si exige turno de caja; el nombre es libre ("Tarjeta (Getnet)", "Junaeb"…).
- **Invitaciones**: el enlace (`/invitacion/…`) se muestra una sola vez al crearla, para copiarlo y
  enviarlo por WhatsApp o correo; Restaurant OS aún no envía correos. Quien ya tiene cuenta ingresa
  con `/ingresar?volver=/invitacion/…` y vuelve a la invitación; `volver` solo acepta rutas de esta
  misma web (nunca otro dominio).
- **Moneda del local**: los montos se guardan como enteros (pesos, sin decimales), así que la API
  rechaza cambiar la moneda (`409 CURRENCY_CHANGE_NOT_SUPPORTED`) hasta que el sistema soporte
  otras de verdad; enviar la misma moneda sigue siendo válido.
- **Reportes**: *Ventas* = pedidos no cancelados por día del negocio; *Cobrado* y *Propinas* =
  pagos vigentes registrados en el período (un pedido de ayer cobrado hoy suma a lo cobrado de
  hoy). Montos con IVA: es un reporte de gestión, no un documento tributario. Se calcula en la base
  de datos con consultas agregadas (índices en `orders(organization_id, business_date)` y
  `order_payments(organization_id, created_at)`). El CSV usa `;` y BOM para que el Excel en
  español lo abra con doble clic. `reports.view` viene en las plantillas de Administrador y
  Contabilidad para locales nuevos; en los existentes, el Dueño lo asigna en Ajustes → Roles.
- **Cocina**: pensada para una tablet o un televisor. Consulta los pedidos activos cada 5 segundos
  (sin filtro de día: un pedido de anoche aún abierto también se ve); si se corta la conexión,
  conserva los últimos y lo avisa. Columnas en pantallas anchas y pestañas en las angostas; el más
  antiguo primero. Amarillo y rojo según los minutos de espera (10 y 20 por defecto, ajustables y
  guardados en cada pantalla). El sonido de pedido nuevo se activa con un toque (los navegadores
  no permiten sonido sin interacción) y la pantalla se mantiene encendida donde el navegador lo
  permite (Wake Lock).
- **Segundo factor** (Mi cuenta): en el celular, el botón "Agregar a mi app autenticadora" abre la
  app con el enlace `otpauth://` (no se puede escanear la propia pantalla); en pantallas anchas va
  primero el código QR, que se dibuja en el navegador con `qrcode` (la clave no sale del equipo).
  La clave también se puede copiar e ingresar a mano. Los códigos de recuperación se muestran una
  vez, para copiarlos o descargarlos en `.txt`.
- **Roles**: los permisos se agrupan por área; los que la persona no tiene aparecen deshabilitados
  (la API rechaza otorgarlos con `PERMISSION_ESCALATION`).
- Pruebas: `pnpm --filter web test` (Vitest, lógica sin navegador).

## Instalación en el PC del local

El sistema se instala en un computador del local con Docker (`deploy/`): base de datos, API,
web y Caddy, que da HTTPS dentro del Wi-Fi con una autoridad de certificados propia del local.
Los dispositivos instalan ese certificado una vez (página `http://<IP del PC>/certificado`) y
luego la **app instalable** (PWA: manifiesto e íconos generados por Next.js). Ver
[deploy/README.md](deploy/README.md).

- `Dockerfile` (raíz): imágenes `api` (aplica `prisma migrate deploy` al arrancar) y `web`.
  Al arrancar no usan pnpm ni internet.
- `WEB_ORIGIN` acepta varios orígenes separados por coma (la IP del PC y `localhost`).
- `REGISTRATION_MODE=single`: el registro público se cierra cuando existe un local
  (`403 REGISTRATION_CLOSED`); `GET /auth/registration` informa `{ open }` y la web oculta el
  registro. En desarrollo sigue en `open`.
- El nombre del producto está en `apps/web/src/lib/brand.ts`: cambiarlo ahí actualiza la app
  instalable, los títulos y los textos.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Público. `200` si la API y la base de datos responden; `503` si no |
| GET | `/auth/registration` | Público. `{ open }`: si se puede registrar un local (con `REGISTRATION_MODE=single`, solo mientras no exista ninguno) |
| POST | `/auth/sign-up` | Público. Registra un local (con sus roles iniciales) y su Dueño, e inicia sesión. Con `REGISTRATION_MODE=single` y un local ya registrado: `403 REGISTRATION_CLOSED` |
| POST | `/auth/sign-in` | Público. Inicia sesión con email y contraseña. Con segundo factor activo responde solo `{ "mfaRequired": true }` |
| POST | `/auth/sign-out` | Cierra la sesión actual |
| POST | `/auth/sign-out-everywhere` | Cierra todas las sesiones del usuario |
| GET | `/auth/me` | Usuario actual, sus locales, su rol y permisos en cada uno |
| GET | `/auth/mfa` | Estado del segundo factor y códigos de recuperación restantes |
| POST | `/auth/mfa/enroll` | Inicia la activación: devuelve el enlace `otpauth://` para el QR (`409` si ya está activo) |
| POST | `/auth/mfa/confirm` | Activa con un primer código `{ code }`; devuelve 10 códigos de recuperación (se muestran una vez) |
| POST | `/auth/mfa/verify` | Público. Completa un inicio de sesión pendiente con `{ code }` o `{ recoveryCode }` |
| POST | `/auth/mfa/recovery-codes` | Reemplaza los códigos de recuperación. Exige sesión verificada con segundo factor **y** un código vigente `{ code }` o `{ recoveryCode }` (`400 INVALID_MFA_CODE` si no sirve) |
| DELETE | `/auth/mfa` | Desactiva el segundo factor. Exige sesión verificada **y** un código vigente `{ code }` o `{ recoveryCode }`: una sesión abierta en un equipo ajeno no basta |
| GET | `/orgs/:organizationId` | Datos del local (zona horaria, moneda), más el rol y los permisos del usuario |
| PATCH | `/orgs/:organizationId` | Cambia nombre, zona horaria o moneda (`organization.manage`) |
| GET | `/orgs/:organizationId/audit-logs` | Registro de actividad del local, paginado (`audit.view`). Filtros: `area` (`catalog`, `orders`, `payments`, `cash`, `team`, `branches`, `organization`), `actorUserId`, `date` (AAAA-MM-DD en la zona horaria del local, incluidos los días con cambio de hora) |
| GET | `/orgs/:organizationId/reports/sales` | Reporte de ventas (`reports.view`): `from` y `to` (AAAA-MM-DD, máximo 92 días) y `branchId` opcional (sin ella, las sucursales de la persona). Resumen, por día, por hora, por medio de pago, productos, sucursales y caja |
| GET | `/orgs/:organizationId/backup-status` | Estado de las copias de seguridad del PC del local (`organization.manage`): última copia, Google Drive, error, y `stale` si pasaron más de 2 días. `{ enabled: false }` sin `BACKUP_STATUS_FILE` (desarrollo) |
| GET | `/orgs/:organizationId/branches` | Sucursales a las que el usuario tiene acceso |
| POST | `/orgs/:organizationId/branches` | Crea una sucursal (`branches.manage`) |
| GET | `/orgs/:organizationId/branches/:branchId` | Detalle de una sucursal |
| PATCH | `/orgs/:organizationId/branches/:branchId` | Edita, pausa/reanuda pedidos o archiva (`branches.manage`) |
| GET | `/orgs/:organizationId/permissions` | Catálogo de permisos con su descripción |
| GET | `/orgs/:organizationId/roles` | Roles del local y cuántos miembros tiene cada uno |
| POST | `/orgs/:organizationId/roles` | Crea un rol (`roles.manage`) |
| PATCH | `/orgs/:organizationId/roles/:roleId` | Edita un rol, excepto el Dueño (`roles.manage`) |
| DELETE | `/orgs/:organizationId/roles/:roleId` | Elimina un rol sin miembros (`roles.manage`) |
| GET | `/orgs/:organizationId/members` | Personal del local (`members.manage`) |
| GET | `/orgs/:organizationId/members/:membershipId` | Detalle de un miembro (`members.manage`) |
| PATCH | `/orgs/:organizationId/members/:membershipId` | Cambia rol, sucursales o estado (`members.manage`) |
| POST | `/orgs/:organizationId/invitations` | Invita por email con un rol; devuelve el enlace una sola vez (`members.manage`) |
| GET | `/orgs/:organizationId/invitations` | Invitaciones pendientes (`members.manage`) |
| DELETE | `/orgs/:organizationId/invitations/:invitationId` | Revoca una invitación (`members.manage`) |
| GET | `/invitations/:token` | Público. Datos de la invitación para la persona invitada |
| POST | `/invitations/:token/accept` | Público. Acepta: cuenta nueva (nombre y contraseña) o cuenta existente con sesión |

**Todas las rutas requieren sesión, salvo las marcadas como públicas** (`@Public()`).

## Rutas de un local (multi-tenant)

Las rutas de negocio viven bajo `/orgs/:organizationId/...` y se protegen con `OrganizationGuard`:

```ts
@Controller('orgs/:organizationId/audit-logs')
@UseGuards(OrganizationGuard)
export class AuditController {
  @Get()
  @RequirePermission('audit.view')
  list(@CurrentTenant() tenant: Tenant) { … }
}
```

- No miembro o local inexistente: **404** (no revela qué locales existen).
- Local suspendido: **403** `ORGANIZATION_SUSPENDED`. Falta un permiso: **403** `PERMISSION_DENIED`.
- Los servicios usan `tenant.organizationId` (verificado), nunca un id enviado por el cliente.

## Catálogo

Cada local arma su propio catálogo; nada viene fijo. Todo su personal lo consulta y editarlo exige
el permiso `catalog.manage`. Rutas bajo `/orgs/:organizationId/catalog`:

| Método | Ruta | Descripción |
|---|---|---|
| GET, POST | `/categories` | Categorías en el orden del menú (incluidas las archivadas) / crear al final |
| PUT | `/categories/order` | `{ ids }`: nuevo orden, con la lista completa de categorías |
| GET, PATCH, DELETE | `/categories/:categoryId` | Ver / editar o archivar (`isActive: false`) / borrar si está vacía |
| PUT | `/categories/:categoryId/products/order` | `{ ids }`: orden de los productos de la categoría |
| GET, POST | `/products` | Productos (filtro `?categoryId=`) / crear al final de su categoría |
| GET, PATCH, DELETE | `/products/:productId` | Detalle con sus opciones / editar, mover de categoría o archivar / borrar |
| PUT | `/products/:productId/modifier-groups` | `{ groupIds }`: grupos de opciones del producto, en orden |
| GET, POST | `/modifier-groups` | Grupos con sus opciones / crear (`minSelect`, `maxSelect`) |
| GET, PATCH, DELETE | `/modifier-groups/:groupId` | Ver / editar / borrar (solo si ningún producto lo usa) |
| POST | `/modifier-groups/:groupId/options` | Agregar una opción (`priceDelta`: cuánto suma) |
| PUT | `/modifier-groups/:groupId/options/order` | `{ ids }`: orden de las opciones |
| PATCH, DELETE | `/modifier-groups/:groupId/options/:optionId` | Editar o archivar / borrar la opción |

- **Precios**: enteros en la unidad mínima de la moneda del local (CLP: `4990` = $4.990), con IVA
  incluido. El desglose del IVA para la boleta se calculará en la fase de ventas y debe validarse
  con un contador antes de vender.
- **Tamaños, agregados, salsas**: todos son grupos de opciones. Un tamaño es un grupo con
  `minSelect = maxSelect = 1`; "hasta 3 agregados" es `minSelect = 0, maxSelect = 3`.
- **Archivar antes que borrar**: categorías, productos y opciones se archivan con `isActive: false`.
  Borrar queda para lo que nunca se usó (cuando existan pedidos, la base de datos lo impedirá).
- Los nombres no se repiten (sin distinguir mayúsculas) dentro de su ámbito: categorías en el
  local, productos en su categoría y opciones en su grupo. El SKU es opcional y único en el local.
- Reordenar exige la lista completa de elementos actuales (`400 REORDER_MISMATCH` si no coincide),
  para que dos personas editando a la vez no mezclen posiciones sin saberlo.

### Por sucursal

Cada sucursal puede tener un **precio propio** para un producto y marcar productos u opciones
como **agotados**. Sin ajuste, usa el precio base y todo está disponible. Rutas bajo
`/orgs/:organizationId/branches/:branchId/catalog`, solo para quien tiene acceso a esa sucursal
(si no, `404`):

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/` | Productos (`basePrice`, `branchPrice`, `price` que se cobra, `isAvailable`) y opciones (`isAvailable`) |
| PATCH | `/products/:productId` | `{ price?, isAvailable? }`: precio propio (`null` = vuelve al base) y/o agotado |
| PATCH | `/options/:optionId` | `{ isAvailable }`: opción agotada o disponible |

- Cambiar el precio exige `catalog.manage`.
- Marcar agotado exige `catalog.availability` (o `catalog.manage`): así Cocina o Caja avisan que
  algo se acabó sin poder tocar precios, y solo en las sucursales que el Dueño les asignó.

## Pedidos

Pedidos que toma el personal (caja, mesa, teléfono). Rutas bajo
`/orgs/:organizationId/branches/:branchId/orders`, solo para quien tiene acceso a esa sucursal:

| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| POST | `/quote` | `orders.create` | `{ items }`: calcula el total sin crear el pedido |
| POST | `/` | `orders.create` | Crea el pedido. Exige la cabecera `Idempotency-Key` |
| GET | `/` | `orders.view` | Lista; filtros `status` (uno o varios separados por coma, p. ej. `RECEIVED,PREPARING,READY`), `payment` (`UNPAID`, `PARTIAL`, `PAID`), `date` (AAAA-MM-DD), `limit`, `before`; `include=items` agrega a cada pedido sus líneas (producto, cantidad, opciones y notas, sin precios) y la nota del pedido, para la pantalla de cocina |
| GET | `/:orderId` | `orders.view` | Detalle con líneas, opciones e historial de estados |
| POST | `/:orderId/status` | `orders.update_status` | `{ status }`: avanza al estado siguiente |
| POST | `/:orderId/cancel` | `orders.cancel` | `{ reason }`: cancela con motivo obligatorio |

Cuerpo de un pedido:

```json
{
  "type": "DINE_IN",
  "tableLabel": "Mesa 4",
  "items": [{ "productId": "…", "quantity": 2, "optionIds": ["…"], "notes": "Bien cocida" }]
}
```

- **Los precios los calcula el servidor**, con el precio de la sucursal (o el base) más lo que suman
  las opciones. El cliente nunca envía montos.
- Se valida que el producto esté a la venta y no agotado en la sucursal, que cada opción pertenezca
  a un grupo del producto y esté disponible, y el mínimo y máximo de cada grupo
  (`400 INVALID_PRODUCT`, `PRODUCT_UNAVAILABLE`, `PRODUCT_SOLD_OUT`, `INVALID_OPTION`,
  `OPTION_UNAVAILABLE`, `INVALID_SELECTION`). La sucursal debe estar activa y recibiendo pedidos
  (`409 BRANCH_NOT_ACCEPTING_ORDERS`).
- **Copia al vender**: cada pedido guarda el nombre y el precio de productos y opciones. Editar el
  catálogo después no cambia el historial. Un producto u opción ya vendido no se puede borrar
  (`409 CATALOG_ITEM_IN_USE`): se archiva.
- **Anti-duplicado**: la cabecera `Idempotency-Key` (un UUID generado por el cliente para cada
  pedido) hace seguro reintentar: la misma clave con el mismo contenido devuelve el mismo pedido,
  y con otro contenido responde `422 IDEMPOTENCY_KEY_REUSED`.
- **Numeración**: #1, #2… por sucursal, reiniciada cada día según la zona horaria del local
  (tabla `order_counters`, con un incremento atómico que nunca repite números).
- Total = suma de las líneas, con IVA incluido. Pagos, propinas y descuentos llegarán en sus tareas.
- **Estados**: `RECEIVED → PREPARING → READY → COMPLETED`, sin saltar pasos ni retroceder; se
  cancela (con motivo) mientras no se haya entregado. `COMPLETED` y `CANCELLED` son finales
  (`409 INVALID_STATUS_TRANSITION`). Cada cambio queda en `order_status_changes` (quién, de cuál a
  cuál, cuándo y por qué), y la primera fila es la creación.
- Si dos personas cambian el mismo pedido a la vez, solo una lo logra; la otra recibe
  `409 ORDER_STATUS_CHANGED` (escritura condicional sobre el estado leído).

## Pagos

Se registra lo que se cobró: en efectivo o en el POS (máquina de tarjetas) del local, sea cual
sea el proveedor. No hay integración con proveedores de pago todavía.

**Medios de pago** (`/orgs/:organizationId/payment-methods`): cada local define los suyos
(nombre, tipo `CASH`/`CARD`/`TRANSFER`/`OTHER`, si exige número de operación). Al registrarse
parte con Efectivo, Tarjeta de débito, Tarjeta de crédito y Transferencia, que puede editar.
Todo el personal los ve; editarlos exige `payment_methods.manage`. Uno ya usado no se borra ni
cambia de tipo (`409 PAYMENT_METHOD_IN_USE`): el tipo decide qué cuenta como efectivo del cajón,
así que cambiarlo descuadraría los turnos abiertos. Se archiva y se crea otro con el tipo correcto;
el nombre y si exige número de operación sí se pueden cambiar.

| Método | Ruta | Descripción |
|---|---|---|
| GET, POST | `/payment-methods` | Listar (en el orden de la caja) / crear |
| PUT | `/payment-methods/order` | `{ ids }`: orden en la caja, con la lista completa |
| PATCH, DELETE | `/payment-methods/:methodId` | Editar o archivar / borrar si nunca se usó |

**Pagos de un pedido** (`/orgs/:organizationId/branches/:branchId/orders/:orderId/payments`):

| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| GET | `/` | `orders.view` | Pagos del pedido, incluidos los anulados |
| POST | `/` | `payments.create` | `{ paymentMethodId, amount, tipAmount?, cashTendered?, reference?, cashSessionId? }`. Exige `Idempotency-Key` |
| POST | `/:paymentId/void` | `payments.void` | `{ reason }`: anula el pago |

- Un pedido se puede pagar en partes. La suma de los pagos vigentes nunca supera el total, aunque
  lleguen a la vez (`409 AMOUNT_EXCEEDS_BALANCE`). El pedido informa `paidAmount`, `balance`
  (lo que falta) y `paymentStatus` (`UNPAID`, `PARTIAL`, `PAID`).
- **Propina**: se registra la que marcó el comprobante del POS, aparte del total del pedido.
- **Efectivo**: con `cashTendered` (lo que entregó el cliente) se calcula el vuelto.
- Un pago nunca se borra: se **anula con motivo**; la devolución del dinero se hace en el POS.
  Un pedido con pagos no se puede cancelar hasta anularlos (`409 ORDER_HAS_PAYMENTS`).
- **No incluye boleta electrónica**: requiere un proveedor autorizado por el SII y validar el IVA
  con un contador; no se afirma cumplimiento tributario hasta verificarlo.
- **Efectivo y caja**: un pago en efectivo exige `cashSessionId`, un turno de caja abierto de la
  misma sucursal (`400 CASH_SESSION_REQUIRED`). Los demás medios pueden asociarse a un turno o no.

## Caja

Cada sucursal tiene **las cajas que quiera** ("Caja 1", "Barra"); parte con "Caja 1". Cada caja
tiene **un solo turno abierto a la vez** (la base de datos lo garantiza con la columna única
`open_register_id`), y varias cajas de una sucursal pueden estar abiertas al mismo tiempo.
Rutas bajo `/orgs/:organizationId/branches/:branchId`:

| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| GET | `/cash-registers` | — | Cajas, con su turno abierto si lo tienen |
| POST, PATCH | `/cash-registers`, `/cash-registers/:registerId` | `cash_registers.manage` | Crear / renombrar o archivar (no con un turno abierto) |
| POST | `/cash-sessions` | `cash.operate` | `{ registerId, openingFloat, notes? }`: abre un turno |
| GET | `/cash-sessions`, `/cash-sessions/:sessionId` | `cash.operate` o `cash.view` | Turnos / detalle con movimientos |
| POST | `/cash-sessions/:sessionId/movements` | `cash.operate` | `{ type: IN \| OUT, amount, reason }`: efectivo que entra o sale sin ser venta |
| POST | `/cash-sessions/:sessionId/close` | `cash.operate` | `{ countedCash, notes?, cashLeftInDrawer? }`: cierra y cuadra el turno |

- **Cierre ciego**: lo esperado y los totales del turno (`totals`) solo los ve quien tiene
  `cash.view`; quien solo opera la caja cuenta el efectivo sin saber cuánto debería haber.
- **Esperado** = fondo inicial + pagos en efectivo (monto + propina) + entradas − salidas. Los
  pagos anulados no suman; el vuelto no cuenta.
- Pagos y movimientos bloquean la fila del turno (`FOR UPDATE`), para que un cierre simultáneo
  no los deje fuera de la cuadratura.
- **Cierre**: se ingresa el efectivo contado; el sistema calcula lo esperado y la diferencia
  (contado − esperado: negativo = faltante). Si no es cero, el comentario es obligatorio
  (`400 CLOSING_NOTES_REQUIRED`). Se guarda un **resumen inmutable** (totales por medio de pago,
  propinas, pagos, anulados, movimientos) y el turno no se reabre: la caja se abre en un turno nuevo.
- Ya cerrado, quien cerró ve la diferencia y el resumen. En el historial (`GET /cash-sessions?status=CLOSED`)
  los montos solo los ve quien tiene `cash.view`.
- `cashLeftInDrawer`: efectivo que queda en el cajón; la lista de cajas lo sugiere como fondo
  (`suggestedOpeningFloat`) al abrir el turno siguiente.
- Un pago en efectivo de un turno cerrado **no se anula** (`409 CASH_SESSION_CLOSED`): la
  devolución se registra como salida de efectivo en un turno abierto. Un pago con tarjeta sí se
  anula (la devolución se hace en el POS) y el resumen guardado del turno no cambia.

## Plataforma (personal de Restaurant OS)

Rutas `/platform/...` para administrar a los clientes del SaaS. Exigen **sesión con segundo factor
verificado** y estar registrado en la tabla `platform_admins`; para cualquier otro usuario responden
`404`, sin revelar que existen. Solo exponen metadatos del local (nunca pedidos, clientes ni ventas).

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/platform/organizations` | Locales; `search` (nombre o identificador), `status`, `limit`, `before` |
| GET | `/platform/organizations/:id` | Detalle, con cantidad de miembros y sucursales y el contacto de los Dueños |
| PATCH | `/platform/organizations/:id/status` | `{ status: "SUSPENDED" \| "ACTIVE", reason }`: suspende o reactiva, con motivo obligatorio |

Suspender un local bloquea a todo su personal (`403 ORGANIZATION_SUSPENDED`). Cada cambio queda en
la auditoría **del propio local**, con el motivo, así que sus Dueños pueden verlo.

El acceso de plataforma **no se puede otorgar por la API**: solo con el comando, desde la raíz,
con acceso a la base de datos. La persona debe tener cuenta y activar su segundo factor.

```bash
pnpm --filter api platform:admin list
pnpm --filter api platform:admin grant persona@ejemplo.cl
pnpm --filter api platform:admin revoke persona@ejemplo.cl
```

## Invitaciones

Un empleado entra con un **enlace de un solo uso** que vence en 7 días: quien invita lo comparte (WhatsApp,
en persona; por email cuando exista ese servicio) y la persona elige **su propia** contraseña. En la base de
datos solo se guarda el hash SHA-256 del token. Un enlace vencido, revocado, usado o inexistente responde
siempre `410 INVITATION_INVALID`. Si el email ya tiene cuenta, hay que haber iniciado sesión con ella.

## Reglas anti-escalada de privilegios

1. Nadie puede otorgar permisos que no tiene (al crear o editar roles).
2. Nadie puede asignar un rol con más permisos que el propio; solo un Dueño asigna el rol Dueño.
3. Nadie puede modificar a un miembro o un rol con más permisos que los propios.
4. Nadie puede cambiar su propio rol, sucursales ni estado.
5. El local siempre conserva al menos un Dueño activo. Los cambios de personal de un local se
   serializan con un bloqueo de PostgreSQL (`pg_advisory_xact_lock`), y el rol de quien hace el
   cambio se relee dentro de la transacción.

Un miembro suspendido (`status: SUSPENDED`) pierde el acceso a ese local (403
`MEMBERSHIP_SUSPENDED`), pero conserva el de otros locales donde esté activo.

## Auditoría

Tabla `audit_logs` de solo inserción (`AuditService.record()`, también dentro de transacciones).
Eventos registrados: `organization.created`, `organization.updated`, `branch.created`,
`branch.updated`, `role.created`, `role.updated`, `role.deleted`, `member.updated`, `member.invited`,
`invitation.revoked`, `invitation.accepted`, `category.*`, `categories.reordered`, `product.*`,
`products.reordered`, `modifier_group.*`, `modifier_option.*`, `modifier_options.reordered`,
`branch_product.updated`, `branch_modifier_option.updated`, `order.created`, `order.status_changed`,
`order.cancelled`, `payment.recorded`, `payment.voided`, `payment_method.*`, `payment_methods.reordered`, `cash_register.*`, `cash_session.opened`,
`cash_movement.recorded`, `cash_session.closed`,
`organization.suspended`, `organization.reactivated`,
`platform.admin_granted`, `platform.admin_revoked`,
`auth.signed_in`, `auth.signed_out`, `auth.signed_out_everywhere`, `auth.mfa_enabled`, `auth.mfa_disabled`,
`auth.mfa_recovery_codes_regenerated`, `auth.mfa_recovery_code_used`. Nunca guarda contraseñas, hashes, tokens ni secretos.

## Autenticación

- Paquete oficial `@nestjs/authentication` (fijado en `0.1.5`: anterior a 1.0, su API puede cambiar).
- **Sesiones en el servidor** con cookie `__Host-sid` (`HttpOnly`, `Secure`, `SameSite=Lax`); en la
  base de datos solo se guarda el hash SHA-256 del token (tabla `sessions`).
- Duración: máximo **7 días**; se cierra tras **12 horas** sin uso.
- Contraseñas: mínimo 12 caracteres, hash **scrypt** con parámetros OWASP (~128 MB de memoria por cálculo:
  considerarlo al dimensionar el servidor).
- Protección CSRF: se rechazan las peticiones que modifican datos enviadas desde otros sitios.
- Límite de intentos (`@nestjs/throttler`): 100 peticiones/min por IP; inicio de sesión: 30 por IP y
  5 por cuenta cada 15 minutos (`429 Too Many Requests`). El contador vive en memoria: con varias
  instancias de la API habrá que usar un almacenamiento compartido.
- **Segundo factor TOTP** (opcional por usuario; app autenticadora como Google Authenticator):
  - Con el segundo factor activo, la contraseña deja la sesión *pendiente*: no sirve para nada salvo
    `POST /auth/mfa/verify`, y expira a los 10 minutos.
  - El secreto se guarda cifrado (AES-256-GCM) con `MFA_ENCRYPTION_KEY`. **Si esa llave se pierde o
    cambia, los segundos factores activos dejan de funcionar**: respáldala como cualquier secreto.
  - Cada código sirve una sola vez; tras 5 códigos erróneos en 15 minutos se rechaza todo código hasta
    que pasen. 10 códigos de recuperación de un solo uso (solo se guarda su hash).
  - Tablas `mfa_authenticators`, `mfa_recovery_codes`, `mfa_failures`; el almacenamiento pasa la
    batería oficial de pruebas de contrato del paquete.
- Pendiente (requiere servicio de email): verificación de email y recuperación de contraseña.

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

> `build`, `test` y `test:e2e` de la API regeneran el cliente de Prisma automáticamente.
> En Prisma 7, `prisma migrate dev` **no** lo regenera: si cambias el esquema y usas `pnpm dev:api`,
> ejecuta antes `pnpm --filter api prisma:generate`.
| `pnpm db:up` / `db:down` | Inicia / detiene PostgreSQL |
| `pnpm db:logs` | Muestra los logs de PostgreSQL |
| `pnpm db:migrate` | Crea/aplica migraciones en desarrollo (`prisma migrate dev`) |

## Integración continua

Cada push a `main` y cada pull request ejecuta en GitHub Actions (`.github/workflows/ci.yml`):
instalación, migraciones, build, lint, pruebas unitarias y pruebas e2e contra PostgreSQL 17.

## Planificación

El análisis de la Fase 1 (arquitectura, base de datos, roadmap y decisiones aprobadas) está en el
documento "Restaurant OS — Análisis profesional (Fase 1)".

## Notas técnicas conocidas

- **Advertencia `DeprecationWarning: Calling client.query() when the client is already executing a query`
  en las pruebas.** Proviene de Prisma 7.10.1, no de nuestro código: su intérprete de consultas resuelve las
  relaciones de una consulta (nodo `join`) con `Promise.all`, y dentro de una transacción todas usan la misma
  conexión de `pg`. Hoy `pg` las encola y el resultado es correcto. `pg@9` lo convertirá en error, así que antes
  de actualizar `pg` o Prisma hay que verificar que Prisma lo haya resuelto.

## Seguridad

- Nunca subas `.env` ni credenciales al repositorio (`.gitignore` ya lo excluye).
- `.env.example` contiene solo valores de ejemplo para desarrollo.
- La API envía cabeceras de seguridad HTTP (`helmet`) y no expone `X-Powered-By`.
- Las contraseñas se almacenan solo como hash (`users.password_hash`).
