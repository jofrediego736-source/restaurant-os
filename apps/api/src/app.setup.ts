import { StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import helmet from 'helmet';

/**
 * Configuración global de la aplicación HTTP.
 * Se usa en main.ts y en las pruebas e2e, para que ambos se comporten igual.
 */
export function configureApp(app: INestApplication): void {
  // Cabeceras de seguridad estándar (y elimina X-Powered-By).
  app.use(helmet());
  // Valida los parámetros declarados con un esquema: @Body({ schema }).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
}
