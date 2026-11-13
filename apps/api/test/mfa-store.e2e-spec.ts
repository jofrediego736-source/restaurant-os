import { Test, TestingModule } from '@nestjs/testing';
import type { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { AppModule } from './../src/app.module.js';
import { PrismaMfaStore } from './../src/auth/prisma-mfa.store.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Batería oficial de @nestjs/authentication para el almacenamiento del segundo factor,
// incluidas las carreras (concurrent: true) y el bloqueo ante ráfagas de intentos.
describe('PrismaMfaStore: contrato de @nestjs/authentication (e2e)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  const noopStorage = { registerSource: () => undefined } as unknown as AuthenticationStorage;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    // La batería usa IDs de usuario ficticios con el prefijo "user-".
    const where = { userId: { startsWith: 'user-' } };
    await prisma.mfaAuthenticator.deleteMany({ where });
    await prisma.mfaRecoveryCode.deleteMany({ where });
    await prisma.mfaFailure.deleteMany({ where });
    await moduleRef.close();
  });

  const cases = authenticationStoreContract(
    () => ({ mfa: new PrismaMfaStore(prisma, noopStorage) }),
    { contracts: ['mfa'], concurrent: true },
  );

  for (const testCase of cases) {
    it(testCase.name, () => testCase.run());
  }
});
