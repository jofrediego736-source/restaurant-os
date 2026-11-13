import { StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

export const API_DOCS_PATH = 'docs';

/**
 * Configuración global de la aplicación HTTP.
 * Se usa en main.ts y en las pruebas e2e, para que ambos se comporten igual.
 */
export function configureApp(app: INestApplication, { production = false } = {}): void {
  // Cabeceras de seguridad estándar (y elimina X-Powered-By).
  // `upgrade-insecure-requests` solo en producción (HTTPS): en desarrollo, Safari la aplica
  // también a http://localhost, intenta cargar los archivos por https y la página queda en blanco.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: production ? [] : null },
      },
    }),
  );
  // Valida los parámetros declarados con un esquema: @Body({ schema }).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
}

/**
 * Documentación interactiva de la API (Swagger) en /docs y su JSON en /docs-json.
 * Solo se monta fuera de producción: no se publica la descripción de la API en el servidor real.
 */
export function setupApiDocs(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Restaurant OS API')
    .setDescription('API del panel administrativo, la tienda, la cocina y el delivery.')
    .setVersion('0.1.0')
    .addCookieAuth('__Host-sid')
    .build();
  SwaggerModule.setup(API_DOCS_PATH, app, () => SwaggerModule.createDocument(app, config));
}
