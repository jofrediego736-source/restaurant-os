import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Sucursales y configuración del local, contra PostgreSQL real.
describe('Sucursales y configuración del local (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';
  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let orgA: string;
  let orgB: string;
  let ownerA: string;
  let ownerB: string;
  let cashierA: string;
  let restrictedA: string;
  let mainBranchA: string;
  let assignedBranchA: string;

  function sessionCookie(res: Response): string {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const cookie = header?.find((c) => c.startsWith('__Host-sid='));
    if (!cookie) {
      throw new Error('La respuesta no trae la cookie de sesión');
    }
    return cookie.split(';')[0];
  }

  async function signUp(label: string) {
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

  /** Crea un miembro del local A directamente en la base de datos e inicia su sesión. */
  async function memberOfA(label: string, roleName: string, branchIds?: string[]) {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgA, name: roleName } });
    const user = await prisma.user.create({
      data: { email: emailFor(label), name: label, passwordHash: await app.get(PasswordHasher).hash(PASSWORD) },
    });
    const membership = await prisma.membership.create({
      data: { organizationId: orgA, userId: user.id, roleId: role.id, allBranches: !branchIds },
    });
    for (const branchId of branchIds ?? []) {
      await prisma.membershipBranch.create({
        data: { organizationId: orgA, membershipId: membership.id, branchId },
      });
    }
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    ({ orgId: orgA, cookie: ownerA } = await signUp('br-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('br-b'));
    mainBranchA = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA, name: 'Principal' } })).id;
    assignedBranchA = (
      await prisma.branch.create({ data: { organizationId: orgA, name: 'Ñuñoa' } })
    ).id;
    cashierA = await memberOfA('cashier', 'Cajero');
    restrictedA = await memberOfA('restricted-admin', 'Administrador', [assignedBranchA]);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB].filter(Boolean);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membershipBranch.deleteMany({ where: { organizationId: { in: orgIds } } });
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

  describe('Configuración del local', () => {
    it('el local nace con zona horaria de Chile y pesos chilenos', async () => {
      const res = await http().get(`/orgs/${orgA}`).set('Cookie', ownerA).expect(200);
      expect(res.body).toMatchObject({ timezone: 'America/Santiago', currency: 'CLP' });
    });

    it('el Dueño cambia la zona horaria y queda auditado', async () => {
      const res = await http()
        .patch(`/orgs/${orgA}`)
        .set('Cookie', ownerA)
        .send({ timezone: 'America/Punta_Arenas' })
        .expect(200);
      expect(res.body.timezone).toBe('America/Punta_Arenas');

      const entry = await prisma.auditLog.findFirst({ where: { organizationId: orgA, action: 'organization.updated' } });
      expect(entry?.changes).toEqual({
        before: { timezone: 'America/Santiago' },
        after: { timezone: 'America/Punta_Arenas' },
      });
    });

    it('normaliza la moneda, no permite cambiarla y rechaza códigos y zonas inválidas', async () => {
      const ok = await http().patch(`/orgs/${orgA}`).set('Cookie', ownerA).send({ currency: 'clp' }).expect(200);
      expect(ok.body.currency).toBe('CLP');
      await http().patch(`/orgs/${orgA}`).set('Cookie', ownerA).send({ currency: 'ABC' }).expect(400);
      // Una moneda real pero distinta: no se cambia (los montos son pesos enteros).
      const usd = await http().patch(`/orgs/${orgA}`).set('Cookie', ownerA).send({ currency: 'USD' });
      expect(usd.status).toBe(409);
      expect(usd.body.code).toBe('CURRENCY_CHANGE_NOT_SUPPORTED');
      expect((await prisma.organization.findUniqueOrThrow({ where: { id: orgA } })).currency).toBe('CLP');
      await http().patch(`/orgs/${orgA}`).set('Cookie', ownerA).send({ timezone: 'Marte/Base' }).expect(400);
      await http().patch(`/orgs/${orgA}`).set('Cookie', ownerA).send({}).expect(400);
    });

    it('un cajero no puede cambiar la configuración (403)', async () => {
      await http().patch(`/orgs/${orgA}`).set('Cookie', cashierA).send({ name: 'Otro nombre' }).expect(403);
    });
  });

  describe('Sucursales', () => {
    it('el registro crea la sucursal Principal, abierta y recibiendo pedidos', async () => {
      const res = await http().get(`/orgs/${orgA}/branches`).set('Cookie', ownerA).expect(200);
      expect(res.body[0]).toMatchObject({ id: mainBranchA, name: 'Principal', isActive: true, acceptingOrders: true });
    });

    it('crea una sucursal con dirección y coordenadas, y la audita', async () => {
      const res = await http()
        .post(`/orgs/${orgA}/branches`)
        .set('Cookie', ownerA)
        .send({
          name: 'Providencia',
          addressLine: 'Av. Providencia 1234',
          commune: 'Providencia',
          city: 'Santiago',
          phone: '+56 2 2345 6789',
          latitude: -33.4263,
          longitude: -70.6127,
        })
        .expect(201);
      expect(res.body).toMatchObject({ name: 'Providencia', latitude: -33.4263, longitude: -70.6127 });

      const entry = await prisma.auditLog.findFirst({
        where: { organizationId: orgA, action: 'branch.created', entityId: res.body.id },
      });
      expect(entry).not.toBeNull();
    });

    it('rechaza nombres repetidos (409) y datos inválidos (400)', async () => {
      await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: 'Principal' }).expect(409);
      await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: '' }).expect(400);
      await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: 'X', phone: 'llamar' }).expect(400);
      await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: 'Y', latitude: -33.4 }).expect(400);
    });

    it('pausa los pedidos de una sucursal y registra el antes y el después', async () => {
      const res = await http()
        .patch(`/orgs/${orgA}/branches/${mainBranchA}`)
        .set('Cookie', ownerA)
        .send({ acceptingOrders: false })
        .expect(200);
      expect(res.body.acceptingOrders).toBe(false);

      const entry = await prisma.auditLog.findFirst({
        where: { action: 'branch.updated', entityId: mainBranchA },
        orderBy: { id: 'desc' },
      });
      expect(entry?.changes).toEqual({ before: { acceptingOrders: true }, after: { acceptingOrders: false } });
    });

    it('archiva una sucursal sin borrarla', async () => {
      const created = await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: 'Temporal' });
      const res = await http()
        .patch(`/orgs/${orgA}/branches/${created.body.id}`)
        .set('Cookie', ownerA)
        .send({ isActive: false })
        .expect(200);
      expect(res.body.isActive).toBe(false);
      expect(await prisma.branch.count({ where: { id: created.body.id } })).toBe(1);
    });
  });

  describe('Aislamiento y permisos', () => {
    it('una sucursal de otro local responde 404, aunque se conozca su id', async () => {
      await http().get(`/orgs/${orgB}/branches/${mainBranchA}`).set('Cookie', ownerB).expect(404);
      await http()
        .patch(`/orgs/${orgB}/branches/${mainBranchA}`)
        .set('Cookie', ownerB)
        .send({ acceptingOrders: true })
        .expect(404);
    });

    it('un cajero ve las sucursales, pero no puede crearlas ni editarlas (403)', async () => {
      await http().get(`/orgs/${orgA}/branches`).set('Cookie', cashierA).expect(200);
      await http().post(`/orgs/${orgA}/branches`).set('Cookie', cashierA).send({ name: 'Nueva' }).expect(403);
      await http()
        .patch(`/orgs/${orgA}/branches/${mainBranchA}`)
        .set('Cookie', cashierA)
        .send({ acceptingOrders: true })
        .expect(403);
    });

    it('un miembro con acceso restringido solo ve y edita sus sucursales', async () => {
      const list = await http().get(`/orgs/${orgA}/branches`).set('Cookie', restrictedA).expect(200);
      expect(list.body.map((b: { id: string }) => b.id)).toEqual([assignedBranchA]);

      await http().get(`/orgs/${orgA}/branches/${mainBranchA}`).set('Cookie', restrictedA).expect(404);
      await http()
        .patch(`/orgs/${orgA}/branches/${mainBranchA}`)
        .set('Cookie', restrictedA)
        .send({ acceptingOrders: true })
        .expect(404);
      await http()
        .patch(`/orgs/${orgA}/branches/${assignedBranchA}`)
        .set('Cookie', restrictedA)
        .send({ phone: '+56 9 8765 4321' })
        .expect(200);
    });

    it('la base de datos impide asignar a un miembro una sucursal de otro local', async () => {
      const membership = await prisma.membership.findFirstOrThrow({ where: { organizationId: orgA } });
      const branchOfB = await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } });
      await expect(
        prisma.membershipBranch.create({
          data: { organizationId: orgA, membershipId: membership.id, branchId: branchOfB.id },
        }),
      ).rejects.toMatchObject({ code: 'P2003' });
    });
  });
});
