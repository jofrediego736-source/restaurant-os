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

// Módulo de plataforma contra PostgreSQL real: acceso (platform_admins + segundo factor),
// listado y detalle de locales, y suspensión con motivo.
describe('Plataforma (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';

  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let organizationId: string;
  let ownerCookie: string;
  let adminCookie: string; // Administrador con segundo factor verificado.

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

  async function signIn(label: string): Promise<string> {
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  /** Activa el segundo factor y devuelve la cookie de la sesión, ya verificada. */
  async function enableMfa(cookie: string): Promise<string> {
    const enrolled = await http().post('/auth/mfa/enroll').set('Cookie', cookie).expect(201);
    await awaitStableStep();
    const confirmed = await http()
      .post('/auth/mfa/confirm')
      .set('Cookie', cookie)
      .send({ code: totp((enrolled.body as { secret: string }).secret, -1) })
      .expect(200);
    return sessionCookie(confirmed);
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    const signUp = await http()
      .post('/auth/sign-up')
      .send({
        organizationName: `Sushi Plataforma ${suffix}`,
        slug: `plataforma-${suffix}`,
        name: 'Dueña',
        email: emailFor('owner'),
        password: PASSWORD,
      })
      .expect(201);
    organizationId = (signUp.body as { organizations: { id: string }[] }).organizations[0].id;
    ownerCookie = sessionCookie(signUp);

    const admin = await createUser('admin');
    await prisma.platformAdmin.create({ data: { userId: admin.id } });
    adminCookie = await enableMfa(await signIn('admin'));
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
    await prisma.platformAdmin.deleteMany({ where: byUser });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membership.deleteMany({ where: { organizationId } });
    await prisma.role.deleteMany({ where: { organizationId } });
    await prisma.cashMovement.deleteMany({ where: { organizationId } });
    await prisma.cashSession.deleteMany({ where: { organizationId } });
    await prisma.cashRegister.deleteMany({ where: { organizationId } });
    await prisma.branch.deleteMany({ where: { organizationId } });
    await prisma.paymentMethod.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  describe('Acceso', () => {
    it('exige sesión', async () => {
      await http().get('/platform/organizations').expect(401);
    });

    it('un administrador sin segundo factor verificado recibe 401 mfa_required', async () => {
      const admin = await createUser('admin-sin-mfa');
      await prisma.platformAdmin.create({ data: { userId: admin.id } });
      const res = await http().get('/platform/organizations').set('Cookie', await signIn('admin-sin-mfa'));
      expect(res.status).toBe(401);
      expect(JSON.stringify(res.body)).toContain('mfa_required');
    });

    it('quien no es administrador recibe 404, aunque tenga el segundo factor verificado', async () => {
      await createUser('curioso');
      const cookie = await enableMfa(await signIn('curioso'));
      await http().get('/platform/organizations').set('Cookie', cookie).expect(404);
      await http()
        .patch(`/platform/organizations/${organizationId}/status`)
        .set('Cookie', cookie)
        .send({ status: 'SUSPENDED', reason: 'Intento sin permiso' })
        .expect(404);
    });

    it('el Dueño de un local tampoco tiene acceso', async () => {
      await http().get('/platform/organizations').set('Cookie', ownerCookie).expect(401); // Sin segundo factor.
    });
  });

  describe('Locales', () => {
    it('lista con búsqueda, filtro por estado y paginación', async () => {
      const res = await http()
        .get('/platform/organizations')
        .query({ search: `PLATAFORMA-${suffix}` })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({
        id: organizationId,
        slug: `plataforma-${suffix}`,
        status: 'ACTIVE',
        timezone: 'America/Santiago',
        currency: 'CLP',
        memberCount: 1,
        branchCount: 1,
      });

      const suspended = await http()
        .get('/platform/organizations')
        .query({ search: suffix, status: 'SUSPENDED' })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(suspended.body.items).toHaveLength(0);

      const page = await http().get('/platform/organizations').query({ limit: 1 }).set('Cookie', adminCookie).expect(200);
      expect(page.body.items).toHaveLength(1);
      if (page.body.nextCursor !== null) {
        const next = await http()
          .get('/platform/organizations')
          .query({ limit: 1, before: page.body.nextCursor })
          .set('Cookie', adminCookie)
          .expect(200);
        expect(next.body.items[0].id).not.toBe(page.body.items[0].id);
      }

      await http().get('/platform/organizations').query({ limit: 500 }).set('Cookie', adminCookie).expect(400);
    });

    it('detalle con el contacto de los Dueños; 404 si no existe', async () => {
      const res = await http().get(`/platform/organizations/${organizationId}`).set('Cookie', adminCookie).expect(200);
      expect(res.body.owners).toEqual([
        expect.objectContaining({ email: emailFor('owner'), name: 'Dueña', membershipStatus: 'ACTIVE' }),
      ]);
      expect(Object.keys(res.body).sort((a, b) => a.localeCompare(b))).toEqual([
        'branchCount',
        'createdAt',
        'currency',
        'id',
        'memberCount',
        'name',
        'owners',
        'slug',
        'status',
        'timezone',
      ]);
      await http().get(`/platform/organizations/${randomUUID()}`).set('Cookie', adminCookie).expect(404);
      await http().get('/platform/organizations/no-es-un-id').set('Cookie', adminCookie).expect(404);
    });

    it('suspende con motivo (el personal del local pierde el acceso) y reactiva', async () => {
      const url = `/platform/organizations/${organizationId}/status`;
      await http().patch(url).set('Cookie', adminCookie).send({ status: 'SUSPENDED' }).expect(400);
      await http().patch(url).set('Cookie', adminCookie).send({ status: 'SUSPENDED', reason: 'corto' }).expect(400);

      const reason = 'Falta de pago de la suscripción de noviembre';
      const suspended = await http().patch(url).set('Cookie', adminCookie).send({ status: 'SUSPENDED', reason }).expect(200);
      expect(suspended.body.status).toBe('SUSPENDED');

      const blocked = await http().get(`/orgs/${organizationId}`).set('Cookie', ownerCookie).expect(403);
      expect(blocked.body.code).toBe('ORGANIZATION_SUSPENDED');

      const again = await http().patch(url).set('Cookie', adminCookie).send({ status: 'SUSPENDED', reason }).expect(409);
      expect(again.body.code).toBe('ORGANIZATION_STATUS_UNCHANGED');

      await http()
        .patch(url)
        .set('Cookie', adminCookie)
        .send({ status: 'ACTIVE', reason: 'Pago recibido y verificado' })
        .expect(200);
      await http().get(`/orgs/${organizationId}`).set('Cookie', ownerCookie).expect(200);

      // Ambos cambios quedan en la auditoría del propio local, con el motivo.
      const logs = await prisma.auditLog.findMany({
        where: { organizationId, action: { in: ['organization.suspended', 'organization.reactivated'] } },
        orderBy: { id: 'asc' },
        select: { action: true, changes: true },
      });
      expect(logs).toEqual([
        { action: 'organization.suspended', changes: { before: { status: 'ACTIVE' }, after: { status: 'SUSPENDED', reason } } },
        {
          action: 'organization.reactivated',
          changes: { before: { status: 'SUSPENDED' }, after: { status: 'ACTIVE', reason: 'Pago recibido y verificado' } },
        },
      ]);
    });
  });
});
