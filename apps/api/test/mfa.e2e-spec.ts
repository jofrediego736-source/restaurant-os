import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { awaitStableStep, totp } from './totp.js';

// Segundo factor (TOTP) contra PostgreSQL real. Cada usuario inicia sesión 5 veces como máximo
// (límite "account" por email + IP). Los códigos usan pasos distintos (-1, 0, +1) porque cada
// paso se acepta una sola vez por usuario.
describe('Segundo factor TOTP (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';

  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  function sessionCookie(res: Response): string {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const cookie = header?.find((c) => c.startsWith('__Host-sid='));
    if (!cookie) {
      throw new Error('La respuesta no trae la cookie de sesión');
    }
    return cookie.split(';')[0];
  }

  async function createUser(label: string) {
    return prisma.user.create({ data: { email: emailFor(label), name: `Usuario ${label}`, passwordHash } });
  }

  async function signIn(label: string) {
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD });
    expect(res.status).toBe(200);
    return { body: res.body as Record<string, unknown>, cookie: sessionCookie(res) };
  }

  /** Activa el segundo factor con la sesión dada. Devuelve el secreto y los códigos de recuperación. */
  async function enable(cookie: string) {
    const enrolled = await http().post('/auth/mfa/enroll').set('Cookie', cookie);
    expect(enrolled.status).toBe(201);
    const secret = (enrolled.body as { secret: string }).secret;
    await awaitStableStep();
    const confirmed = await http().post('/auth/mfa/confirm').set('Cookie', cookie).send({ code: totp(secret, -1) });
    expect(confirmed.status).toBe(200);
    return {
      secret,
      recoveryCodes: (confirmed.body as { recoveryCodes: string[] }).recoveryCodes,
      cookie: sessionCookie(confirmed),
    };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const byUser = { userId: { in: userIds } };
    await prisma.session.deleteMany({ where: byUser });
    await prisma.mfaAuthenticator.deleteMany({ where: byUser });
    await prisma.mfaRecoveryCode.deleteMany({ where: byUser });
    await prisma.mfaFailure.deleteMany({ where: byUser });
    await prisma.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it('exige sesión para ver el estado', async () => {
    await http().get('/auth/mfa').expect(401);
  });

  it('flujo completo: activar, iniciar sesión con código y con código de recuperación, regenerar y desactivar', async () => {
    const user = await createUser('ana');

    // Inicio de sesión 1: sin segundo factor, la respuesta trae la cuenta.
    const first = await signIn('ana');
    expect(first.body.email).toBe(emailFor('ana'));
    expect((await http().get('/auth/mfa').set('Cookie', first.cookie)).body).toEqual({
      enabled: false,
      remainingRecoveryCodes: 0,
    });

    // Activación: enlace para el QR y confirmación con un código.
    const enrolled = await http().post('/auth/mfa/enroll').set('Cookie', first.cookie).expect(201);
    const { secret, uri } = enrolled.body as { secret: string; uri: string };
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain('issuer=Restaurant%20OS');

    // Un código fuera de la ventana se rechaza.
    const wrong = await http().post('/auth/mfa/confirm').set('Cookie', first.cookie).send({ code: totp(secret, 5) });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe('INVALID_MFA_CODE');
    await http().post('/auth/mfa/confirm').set('Cookie', first.cookie).send({ code: '12ab56' }).expect(400);

    await awaitStableStep();
    const confirmed = await http()
      .post('/auth/mfa/confirm')
      .set('Cookie', first.cookie)
      .send({ code: totp(secret, -1) })
      .expect(200);
    const recoveryCodes = (confirmed.body as { recoveryCodes: string[] }).recoveryCodes;
    expect(recoveryCodes).toHaveLength(10);
    const verifiedCookie = sessionCookie(confirmed); // La sesión rota a una verificada.
    expect((await http().get('/auth/mfa').set('Cookie', verifiedCookie)).body).toEqual({
      enabled: true,
      remainingRecoveryCodes: 10,
    });

    // El secreto se guarda cifrado, nunca en texto plano. Ya activo, no se puede volver a activar.
    const stored = await prisma.mfaAuthenticator.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stored.confirmed).toBe(true);
    expect(stored.secret).not.toContain(secret);
    await http().post('/auth/mfa/enroll').set('Cookie', verifiedCookie).expect(409);

    // Inicio de sesión 2: queda pendiente y no entrega datos de la cuenta.
    const pending = await signIn('ana');
    expect(pending.body).toEqual({ mfaRequired: true });
    const meWhilePending = await http().get('/auth/me').set('Cookie', pending.cookie);
    expect(meWhilePending.status).toBe(401);
    expect(JSON.stringify(meWhilePending.body)).toContain('mfa_required');

    // Validación del cuerpo: formato, y exactamente uno de los dos códigos.
    await http().post('/auth/mfa/verify').set('Cookie', pending.cookie).send({ code: '123' }).expect(400);
    await http()
      .post('/auth/mfa/verify')
      .set('Cookie', pending.cookie)
      .send({ code: '123456', recoveryCode: recoveryCodes[0] })
      .expect(400);

    const code = totp(secret, 0);
    const verified = await http().post('/auth/mfa/verify').set('Cookie', pending.cookie).send({ code }).expect(200);
    expect(verified.body.email).toBe(emailFor('ana'));
    const signedIn = sessionCookie(verified);
    await http().get('/auth/me').set('Cookie', signedIn).expect(200);
    await http().get('/auth/me').set('Cookie', pending.cookie).expect(401); // La sesión pendiente se reemplazó.

    // Inicio de sesión 3: el mismo código no sirve dos veces; un código de recuperación sí.
    const third = await signIn('ana');
    const replay = await http().post('/auth/mfa/verify').set('Cookie', third.cookie).send({ code });
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('INVALID_MFA_CODE');
    await http()
      .post('/auth/mfa/verify')
      .set('Cookie', third.cookie)
      .send({ recoveryCode: recoveryCodes[0] })
      .expect(200);
    expect((await http().get('/auth/mfa').set('Cookie', signedIn)).body.remainingRecoveryCodes).toBe(9);

    // Inicio de sesión 4: un código de recuperación usado ya no sirve.
    const fourth = await signIn('ana');
    await http().post('/auth/mfa/verify').set('Cookie', fourth.cookie).send({ recoveryCode: recoveryCodes[0] }).expect(401);

    // Regenerar códigos exige un código vigente: sin él o con uno erróneo, 400 y nada cambia.
    await http().post('/auth/mfa/recovery-codes').set('Cookie', signedIn).send({}).expect(400);
    const wrongRegen = await http().post('/auth/mfa/recovery-codes').set('Cookie', signedIn).send({ code: totp(secret, 5) });
    expect(wrongRegen.status).toBe(400);
    expect(wrongRegen.body.code).toBe('INVALID_MFA_CODE');
    expect((await http().get('/auth/mfa').set('Cookie', signedIn)).body.remainingRecoveryCodes).toBe(9);

    // Con un código de la app que no se haya usado: los códigos anteriores dejan de servir.
    const regenerated = await http()
      .post('/auth/mfa/recovery-codes')
      .set('Cookie', signedIn)
      .send({ code: totp(secret, 1) })
      .expect(200);
    const newCodes = (regenerated.body as { recoveryCodes: string[] }).recoveryCodes;
    expect(newCodes).toHaveLength(10);
    await http().post('/auth/mfa/verify').set('Cookie', fourth.cookie).send({ recoveryCode: recoveryCodes[1] }).expect(401);

    // Desactivar también exige un código; aquí, uno de recuperación nuevo. Luego, inicio de
    // sesión 5 vuelve a entregar la cuenta directamente.
    await http().delete('/auth/mfa').set('Cookie', signedIn).send({}).expect(400);
    await http().delete('/auth/mfa').set('Cookie', signedIn).send({ recoveryCode: newCodes[0] }).expect(204);
    expect(await prisma.mfaAuthenticator.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.mfaRecoveryCode.count({ where: { userId: user.id } })).toBe(0);
    const fifth = await signIn('ana');
    expect(fifth.body.email).toBe(emailFor('ana'));

    const actions = await prisma.auditLog.findMany({
      where: { actorUserId: user.id, action: { startsWith: 'auth.mfa_' } },
      select: { action: true },
    });
    expect(actions.map((a) => a.action).sort((a, b) => a.localeCompare(b))).toEqual([
      'auth.mfa_disabled',
      'auth.mfa_enabled',
      'auth.mfa_recovery_code_used', // Al ingresar (sesión 3).
      'auth.mfa_recovery_code_used', // Al desactivar.
      'auth.mfa_recovery_codes_regenerated',
    ]);
  });

  it('desactivar o regenerar códigos exige una sesión que pasó el segundo factor', async () => {
    await createUser('beto');
    const older = await signIn('beto'); // Sesión iniciada antes de activar el segundo factor.
    const newer = await signIn('beto');
    await enable(newer.cookie);

    for (const res of [
      await http().delete('/auth/mfa').set('Cookie', older.cookie),
      await http().post('/auth/mfa/recovery-codes').set('Cookie', older.cookie),
    ]) {
      expect(res.status).toBe(401);
      expect(JSON.stringify(res.body)).toContain('mfa_required');
    }
    expect((await http().get('/auth/mfa').set('Cookie', older.cookie)).body.enabled).toBe(true);
  });

  it('bloquea la cuenta tras 5 códigos erróneos, aunque luego llegue el correcto', async () => {
    await createUser('carla');
    const session = await signIn('carla');
    const { secret } = await enable(session.cookie);

    const pending = await signIn('carla');
    for (let i = 0; i < 5; i++) {
      await http().post('/auth/mfa/verify').set('Cookie', pending.cookie).send({ code: totp(secret, 5 + i) }).expect(401);
    }
    await awaitStableStep();
    await http().post('/auth/mfa/verify').set('Cookie', pending.cookie).send({ code: totp(secret, 0) }).expect(401);
  });
});
