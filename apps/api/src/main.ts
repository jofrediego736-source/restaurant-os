import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp, setupApiDocs } from './app.setup.js';
import type { EnvironmentVariables } from './config/env.validation.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const production = config.get('NODE_ENV', { infer: true }) === 'production';

  // Detrás de la web (o de un balanceador), la IP del navegador llega en X-Forwarded-For. Solo se
  // confía en ella si TRUST_PROXY lo indica: el límite de intentos y la auditoría usan esa IP.
  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy > 0) {
    app.set('trust proxy', trustProxy);
  }

  configureApp(app, { production });
  if (!production) {
    setupApiDocs(app);
  }

  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
