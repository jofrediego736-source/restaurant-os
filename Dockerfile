# syntax=docker/dockerfile:1
#
# Imágenes de producción de la API y la web (instalación en el PC del local; ver deploy/).
#   docker build --target api -t restaurant-os-api .
#   docker build --target web -t restaurant-os-web .
# Una sola etapa compila todo; las imágenes finales no usan pnpm ni internet al arrancar.

FROM node:24-alpine AS build
WORKDIR /app
ENV CI=true NEXT_TELEMETRY_DISABLED=1
# La misma versión de pnpm que fija package.json (packageManager).
RUN npm install -g pnpm@12.18.0
COPY . .
RUN pnpm install --frozen-lockfile
# API: genera el cliente de Prisma y compila. Web: build de producción de Next.js.
RUN pnpm --filter api build && pnpm --filter web build

# ─── API ──────────────────────────────────────────────────────────────────────
FROM build AS api
ENV NODE_ENV=production PORT=3001
WORKDIR /app/apps/api
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3001/health || exit 1
# Aplica las migraciones pendientes y arranca. Si una migración falla, la API no inicia.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]

# ─── Web ──────────────────────────────────────────────────────────────────────
FROM build AS web
ENV NODE_ENV=production
WORKDIR /app/apps/web
# Next.js escribe su caché en .next/cache: la carpeta debe ser del usuario que la ejecuta.
RUN chown -R node:node .next
USER node
EXPOSE 3000
CMD ["./node_modules/.bin/next", "start", "--port", "3000", "--hostname", "0.0.0.0"]
