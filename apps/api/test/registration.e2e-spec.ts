import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Instalación en el PC de un local (REGISTRATION_MODE=single): con un local ya registrado, el
// registro público se cierra. La variable se fija antes de cargar la aplicación; Vitest aísla
// cada archivo de pruebas, así que las demás siguen en el modo abierto.
vi.hoisted(() => {
  process.env.REGISTRATION_MODE = 'single';
});

describe('Registro en la instalación de un solo local (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let existingOrg: string;
  const suffix = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    // El local "ya instalado" (la base de datos de pruebas puede no tener ninguno).
    existingOrg = (await prisma.organization.create({ data: { name: 'Local instalado', slug: `instalado-${suffix}` } })).id;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: existingOrg } });
    await app.close();
  });

  it('informa que el registro está cerrado y lo rechaza sin crear nada', async () => {
    expect((await http().get('/auth/registration').expect(200)).body).toEqual({ open: false });

    const res = await http()
      .post('/auth/sign-up')
      .send({ organizationName: 'Otro local', slug: `otro-${suffix}`, name: 'Intruso', email: `intruso-${suffix}@test.local`, password: 'una-clave-bien-larga' })
      .expect(403);
    expect(res.body.code).toBe('REGISTRATION_CLOSED');
    expect(await prisma.organization.count({ where: { slug: `otro-${suffix}` } })).toBe(0);
    expect(await prisma.user.count({ where: { email: `intruso-${suffix}@test.local` } })).toBe(0);
  });
});
