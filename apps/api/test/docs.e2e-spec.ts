import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp, setupApiDocs } from './../src/app.setup.js';

describe('Documentación de la API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    setupApiDocs(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('publica la especificación OpenAPI con los endpoints de autenticación', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(res.body.info.title).toBe('Restaurant OS API');
    expect(res.body.paths).toHaveProperty('/auth/sign-in');
    expect(res.body.paths).toHaveProperty('/auth/sign-up');
  });

  it('documenta el cuerpo de la petición a partir de los esquemas Zod', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    const signIn = JSON.stringify(res.body.paths['/auth/sign-in'].post.requestBody ?? null);
    const spec = JSON.stringify(res.body);
    expect(signIn).not.toBe('null');
    expect(spec).toContain('"email"');
    expect(spec).toContain('"password"');
  });

  it('sirve la interfaz interactiva en /docs', async () => {
    const res = await request(app.getHttpServer()).get('/docs').expect(200);
    expect(res.text).toContain('swagger');
  });
});
