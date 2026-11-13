import { Test, TestingModule } from '@nestjs/testing';
import type { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { AppModule } from './../src/app.module.js';
import { PrismaSessionStore } from './../src/auth/prisma-session.store.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Batería oficial de @nestjs/authentication: verifica que el store cumpla el contrato,
// incluidas las condiciones de carrera (concurrent: true). Requiere PostgreSQL.
describe('PrismaSessionStore: contrato de @nestjs/authentication (e2e)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  // La batería crea un store por caso; no hace falta registrarlo en el módulo.
  const noopStorage = { registerSource: () => undefined } as unknown as AuthenticationStorage;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    // La batería usa IDs de usuario ficticios con el prefijo "user-".
    await prisma.session.deleteMany({ where: { userId: { startsWith: 'user-' } } });
    await moduleRef.close();
  });

  const cases = authenticationStoreContract(
    () => ({ sessions: new PrismaSessionStore(prisma, noopStorage) }),
    { contracts: ['sessions'], concurrent: true },
  );

  for (const testCase of cases) {
    it(testCase.name, () => testCase.run());
  }
});
