import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp, setupApiDocs } from './app.setup.js';
import type { EnvironmentVariables } from './config/env.validation.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const production = config.get('NODE_ENV', { infer: true }) === 'production';

  configureApp(app, { production });
  if (!production) {
    setupApiDocs(app);
  }

  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
