import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Aislamiento entre locales, permisos por rol y auditoría, contra PostgreSQL real.
describe('Locales: aislamiento, permisos y auditoría (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';
  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let orgA: string;
  let orgB: string;
  let orgSuspended: string;
  let ownerA: string;
  let ownerB: string;
  let ownerSuspended: string;
  let cashierA: string;

  function sessionCookie(res: Response): string {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const cookie = header?.find((c) => c.startsWith('__Host-sid='));
    if (!cookie) {
      throw new Error('La respuesta no trae la cookie de sesión');
    }
    return cookie.split(';')[0];
  }

  /** Registra un local con su Dueño y devuelve el id del local y la cookie de sesión. */
  async function signUp(label: string): Promise<{ orgId: string; cookie: string }> {
    const res = await http()
      .post('/auth/sign-up')
      .send({
        organizationName: `Local ${label}`,
        slug: `${label}-${suffix}`,
        name: `Dueño ${label}`,
        email: emailFor(label),
        password: PASSWORD,
      })
      .expect(201);
    return { orgId: res.body.organizations[0].id as string, cookie: sessionCookie(res) };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    ({ orgId: orgA, cookie: ownerA } = await signUp('org-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('org-b'));
    ({ orgId: orgSuspended, cookie: ownerSuspended } = await signUp('org-suspended'));
    await prisma.organization.update({ where: { id: orgSuspended }, data: { status: 'SUSPENDED' } });

    // Un cajero del local A, creado directamente en la base de datos.
    const cashierRole = await prisma.role.findFirstOrThrow({ where: { organizationId: orgA, name: 'Cajero' } });
    const passwordHash = await app.get(PasswordHasher).hash(PASSWORD);
    const cashier = await prisma.user.create({
      data: { email: emailFor('cashier'), name: 'Cajero A', passwordHash },
    });
    await prisma.membership.create({ data: { organizationId: orgA, userId: cashier.id, roleId: cashierRole.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor('cashier'), password: PASSWORD }).expect(200);
    cashierA = sessionCookie(res);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB, orgSuspended].filter(Boolean);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membership.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.role.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.cashMovement.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.cashSession.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.cashRegister.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.branch.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.paymentMethod.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  describe('Aislamiento entre locales', () => {
    it('el Dueño ve su local, con su rol y todos los permisos', async () => {
      const res = await http().get(`/orgs/${orgA}`).set('Cookie', ownerA).expect(200);
      expect(res.body).toMatchObject({ id: orgA, status: 'ACTIVE', role: { name: 'Dueño', isSystem: true } });
      expect(res.body.permissions).toContain('audit.view');
    });

    it('un usuario no ve un local ajeno: 404, igual que uno inexistente', async () => {
      const foreign = await http().get(`/orgs/${orgB}`).set('Cookie', ownerA).expect(404);
      const missing = await http().get(`/orgs/${randomUUID()}`).set('Cookie', ownerA).expect(404);
      expect(foreign.body.message).toBe(missing.body.message);
    });

    it('un id de local inválido responde 404', async () => {
      await http().get('/orgs/no-es-un-uuid').set('Cookie', ownerA).expect(404);
    });

    it('un local no puede leer la auditoría de otro', async () => {
      await http().get(`/orgs/${orgA}/audit-logs`).set('Cookie', ownerB).expect(404);
    });

    it('sin sesión responde 401', async () => {
      await http().get(`/orgs/${orgA}`).expect(401);
    });
  });

  describe('Permisos por rol', () => {
    it('un cajero ve su local, pero sin permisos administrativos', async () => {
      const res = await http().get(`/orgs/${orgA}`).set('Cookie', cashierA).expect(200);
      expect(res.body.role).toMatchObject({ name: 'Cajero', isSystem: false });
      // Su rol inicial: marcar agotados, tomar, ver y avanzar pedidos, cobrar y operar su caja.
      expect(res.body.permissions).toEqual([
        'catalog.availability',
        'orders.create',
        'orders.view',
        'orders.update_status',
        'payments.create',
        'cash.operate',
      ]);
    });

    it('el estado de los respaldos es para quien administra el local (sin configurar en desarrollo)', async () => {
      expect((await http().get(`/orgs/${orgA}/backup-status`).set('Cookie', ownerA).expect(200)).body).toEqual({ enabled: false });
      await http().get(`/orgs/${orgA}/backup-status`).set('Cookie', cashierA).expect(403);
    });

    it('un cajero no puede ver la auditoría (403 PERMISSION_DENIED)', async () => {
      const res = await http().get(`/orgs/${orgA}/audit-logs`).set('Cookie', cashierA).expect(403);
      expect(res.body.code).toBe('PERMISSION_DENIED');
    });

    it('un local suspendido responde 403 ORGANIZATION_SUSPENDED', async () => {
      const res = await http().get(`/orgs/${orgSuspended}`).set('Cookie', ownerSuspended).expect(403);
      expect(res.body.code).toBe('ORGANIZATION_SUSPENDED');
    });
  });

  describe('Auditoría', () => {
    it('el registro del local queda auditado, sin contraseñas ni hashes', async () => {
      const res = await http().get(`/orgs/${orgA}/audit-logs`).set('Cookie', ownerA).expect(200);
      const created = res.body.items.find((item: { action: string }) => item.action === 'organization.created');
      expect(created).toMatchObject({
        entityType: 'organization',
        entityId: orgA,
        actor: { name: 'Dueño org-a' },
        changes: { after: { slug: `org-a-${suffix}` } },
      });
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain(PASSWORD);
      expect(raw.toLowerCase()).not.toContain('passwordhash');
    });

    it('el inicio de sesión queda auditado con su autor', async () => {
      const cashier = await prisma.user.findUniqueOrThrow({ where: { email: emailFor('cashier') } });
      const entry = await prisma.auditLog.findFirst({ where: { actorUserId: cashier.id, action: 'auth.signed_in' } });
      expect(entry).not.toBeNull();
    });

    it('pagina de la más reciente a la más antigua, sin repetir registros', async () => {
      await prisma.auditLog.createMany({
        data: [1, 2, 3].map((n) => ({ organizationId: orgA, action: 'test.event', entityId: `n${n}` })),
      });
      const first = await http().get(`/orgs/${orgA}/audit-logs?limit=2`).set('Cookie', ownerA).expect(200);
      expect(first.body.items).toHaveLength(2);
      expect(first.body.nextCursor).toEqual(expect.any(String));

      const second = await http()
        .get(`/orgs/${orgA}/audit-logs?limit=2&before=${first.body.nextCursor}`)
        .set('Cookie', ownerA)
        .expect(200);
      const firstIds = first.body.items.map((i: { id: string }) => i.id);
      const secondIds = second.body.items.map((i: { id: string }) => i.id);
      expect(secondIds.some((id: string) => firstIds.includes(id))).toBe(false);
      expect(firstIds.at(-1) > secondIds[0]).toBe(true);
    });

    it('filtra por área, persona y día (en la zona horaria del local)', async () => {
      const cashier = await prisma.user.findUniqueOrThrow({ where: { email: emailFor('cashier') } });
      // Marzo en Santiago es UTC-3: 02:00 UTC del 10 todavía es el 9 a las 23:00.
      await prisma.auditLog.createMany({
        data: [
          { organizationId: orgA, action: 'product.updated', actorUserId: cashier.id, entityId: 'f1', createdAt: new Date('2026-03-10T12:00:00Z') },
          { organizationId: orgA, action: 'payment.voided', entityId: 'f2', createdAt: new Date('2026-03-10T02:00:00Z') },
          { organizationId: orgA, action: 'branch_product.updated', entityId: 'f3', createdAt: new Date('2026-03-11T12:00:00Z') },
          { organizationId: orgA, action: 'branch.updated', entityId: 'f4', createdAt: new Date('2026-03-10T15:00:00Z') },
        ],
      });
      const entities = async (query: string) => {
        const res = await http().get(`/orgs/${orgA}/audit-logs?limit=100&${query}`).set('Cookie', ownerA).expect(200);
        return (res.body.items as { entityId: string | null }[]).map((item) => item.entityId).filter((id) => id?.startsWith('f')).sort();
      };

      expect(await entities('area=catalog')).toEqual(['f1', 'f3']); // "branch." no se cuela en catálogo.
      expect(await entities('area=branches')).toEqual(['f4']);
      expect(await entities('date=2026-03-10')).toEqual(['f1', 'f4']);
      expect(await entities('date=2026-03-09&area=payments')).toEqual(['f2']);
      expect(await entities(`actorUserId=${cashier.id}&date=2026-03-10`)).toEqual(['f1']);
      expect(await entities('date=2026-03-12')).toEqual([]);

      await http().get(`/orgs/${orgA}/audit-logs?area=ventas`).set('Cookie', ownerA).expect(400);
      await http().get(`/orgs/${orgA}/audit-logs?actorUserId=juan`).set('Cookie', ownerA).expect(400);
      await http().get(`/orgs/${orgA}/audit-logs?date=10-03-2026`).set('Cookie', ownerA).expect(400);
    });

    it('valida los parámetros de paginación (400)', async () => {
      await http().get(`/orgs/${orgA}/audit-logs?limit=500`).set('Cookie', ownerA).expect(400);
      await http().get(`/orgs/${orgA}/audit-logs?before=no-es-uuid`).set('Cookie', ownerA).expect(400);
    });
  });
});
