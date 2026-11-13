import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

// En desarrollo, las variables están en el .env de la raíz del monorepo.
// En producción/CI llegan como variables de entorno reales y el archivo no existe.
const rootEnvFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // No es necesaria para `prisma generate`; sí para migraciones.
    url: process.env.DATABASE_URL,
  },
});
