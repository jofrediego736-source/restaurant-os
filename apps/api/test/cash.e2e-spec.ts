import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

type Register = { id: string; name: string; openSession: { id: string; openedBy: { name: string } } | null };

// Cajas y turnos contra PostgreSQL real: varias cajas por sucursal, un turno abierto por caja,
// cierre ciego, movimientos de efectivo y pagos asociados a un turno.
describe('Caja (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';
  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let orgA: string;
  let orgB: string;
  let ownerA: string;
  let ownerB: string;
  let manager: string; // Encargado: administra cajas, opera y supervisa.
  let cashier: string; // Cajero: opera su caja.
  let cashier2: string;
  let accountant: string; // Contabilidad: solo supervisa (cash.view).
  let waiter: string; // Mesero: sin permisos de caja.
  let principal: string;
  let centro: string;
  let product: string; // $10.000
  let cash: string;
  let card: string;
  let caja1: string;
  let caja2: string;
  let session1: string; // Turno abierto en Caja 1 por el cajero.

  const base = (branchId = principal, org = orgA) => `/orgs/${org}/branches/${branchId}`;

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

  async function addMember(label: string, roleName: string): Promise<string> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgA, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    await prisma.membership.create({ data: { organizationId: orgA, userId: user.id, roleId: role.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  async function newOrder(): Promise<string> {
    const res = await http()
      .post(`${base()}/orders`)
      .set('Cookie', cashier)
      .set('Idempotency-Key', randomUUID())
      .send({ type: 'TAKEAWAY', items: [{ productId: product, quantity: 1 }] })
      .expect(201);
    return res.body.id as string;
  }

  const pay = (orderId: string, body: Record<string, unknown>) =>
    http().post(`${base()}/orders/${orderId}/payments`).set('Cookie', cashier).set('Idempotency-Key', randomUUID()).send(body);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('cash-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('cash-b'));
    principal = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    const category = await prisma.category.create({ data: { organizationId: orgA, name: 'Platos' } });
    product = (await prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name: 'Menú', price: 10000 } })).id;
    cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, kind: 'CASH' } })).id;
    card = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, name: 'Tarjeta de débito' } })).id;

    manager = await addMember('manager', 'Encargado');
    cashier = await addMember('cashier', 'Cajero');
    cashier2 = await addMember('cashier2', 'Cajero');
    accountant = await addMember('accountant', 'Contabilidad');
    waiter = await addMember('waiter', 'Mesero');
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB].filter(Boolean);
    const byOrg = { organizationId: { in: orgIds } };
    await prisma.orderPayment.deleteMany({ where: byOrg });
    await prisma.orderStatusChange.deleteMany({ where: byOrg });
    await prisma.orderItem.deleteMany({ where: byOrg });
    await prisma.order.deleteMany({ where: byOrg });
    await prisma.orderCounter.deleteMany({ where: byOrg });
    await prisma.product.deleteMany({ where: byOrg });
    await prisma.category.deleteMany({ where: byOrg });
    await prisma.cashMovement.deleteMany({ where: byOrg });
    await prisma.cashSession.deleteMany({ where: byOrg });
    await prisma.cashRegister.deleteMany({ where: byOrg });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membership.deleteMany({ where: byOrg });
    await prisma.role.deleteMany({ where: byOrg });
    await prisma.branch.deleteMany({ where: byOrg });
    await prisma.paymentMethod.deleteMany({ where: byOrg });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  describe('Cajas', () => {
    it('cada sucursal parte con una caja y el local agrega las que necesite', async () => {
      const initial = await http().get(`${base()}/cash-registers`).set('Cookie', cashier).expect(200);
      expect((initial.body as Register[]).map((r) => [r.name, r.openSession])).toEqual([['Caja 1', null]]);
      caja1 = (initial.body as Register[])[0].id;

      await http().post(`${base()}/cash-registers`).set('Cookie', cashier).send({ name: 'Caja 2' }).expect(403);
      const created = await http().post(`${base()}/cash-registers`).set('Cookie', manager).send({ name: 'Caja 2' }).expect(201);
      caja2 = created.body.id as string;
      const duplicate = await http().post(`${base()}/cash-registers`).set('Cookie', manager).send({ name: 'caja 2' });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.code).toBe('CASH_REGISTER_NAME_TAKEN');

      // Una sucursal creada por la API también parte con su caja.
      const branch = await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: 'Centro' }).expect(201);
      centro = branch.body.id as string;
      const centroRegisters = await http().get(`${base(centro)}/cash-registers`).set('Cookie', ownerA).expect(200);
      expect((centroRegisters.body as Register[]).map((r) => r.name)).toEqual(['Caja 1']);
    });
  });

  describe('Turnos', () => {
    it('dos cajas abiertas a la vez; una misma caja nunca tiene dos turnos abiertos', async () => {
      const opened = await http()
        .post(`${base()}/cash-sessions`)
        .set('Cookie', cashier)
        .send({ registerId: caja1, openingFloat: 20000, notes: 'Turno mañana' })
        .expect(201);
      session1 = opened.body.id as string;
      expect(opened.body).toMatchObject({ status: 'OPEN', openingFloat: 20000, register: { name: 'Caja 1' }, openedBy: { name: 'cashier' } });

      const twice = await http().post(`${base()}/cash-sessions`).set('Cookie', cashier2).send({ registerId: caja1, openingFloat: 0 });
      expect(twice.status).toBe(409);
      expect(twice.body.code).toBe('REGISTER_ALREADY_OPEN');

      await http().post(`${base()}/cash-sessions`).set('Cookie', cashier2).send({ registerId: caja2, openingFloat: 10000 }).expect(201);

      const registers = await http().get(`${base()}/cash-registers`).set('Cookie', cashier).expect(200);
      expect((registers.body as Register[]).map((r) => r.openSession?.openedBy.name)).toEqual(['cashier', 'cashier2']);

      // Dos aperturas simultáneas de la misma caja: solo una gana.
      const caja3 = (await http().post(`${base()}/cash-registers`).set('Cookie', manager).send({ name: 'Caja 3' }).expect(201)).body.id;
      const race = await Promise.all([
        http().post(`${base()}/cash-sessions`).set('Cookie', cashier).send({ registerId: caja3, openingFloat: 0 }),
        http().post(`${base()}/cash-sessions`).set('Cookie', cashier2).send({ registerId: caja3, openingFloat: 0 }),
      ]);
      expect(race.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);

      // Con un turno abierto no se archiva; una caja archivada no se abre.
      const archiveOpen = await http().patch(`${base()}/cash-registers/${caja3}`).set('Cookie', manager).send({ isActive: false });
      expect(archiveOpen.body.code).toBe('REGISTER_HAS_OPEN_SESSION');
      const caja4 = (await http().post(`${base()}/cash-registers`).set('Cookie', manager).send({ name: 'Caja 4' }).expect(201)).body.id;
      await http().patch(`${base()}/cash-registers/${caja4}`).set('Cookie', manager).send({ isActive: false }).expect(200);
      const inactive = await http().post(`${base()}/cash-sessions`).set('Cookie', cashier).send({ registerId: caja4, openingFloat: 0 });
      expect(inactive.body.code).toBe('CASH_REGISTER_INACTIVE');
    });

    it('cierre ciego: quien opera no ve lo esperado; quien supervisa, sí', async () => {
      const operator = await http().get(`${base()}/cash-sessions/${session1}`).set('Cookie', cashier).expect(200);
      expect(operator.body.totals).toBeNull();

      const supervisor = await http().get(`${base()}/cash-sessions/${session1}`).set('Cookie', accountant).expect(200);
      expect(supervisor.body.totals).toMatchObject({ expectedCash: 20000, paymentsCount: 0 });

      await http().get(`${base()}/cash-sessions/${session1}`).set('Cookie', waiter).expect(403);
      await http().get(`${base()}/cash-sessions`).set('Cookie', waiter).expect(403);
      const list = await http().get(`${base()}/cash-sessions`).query({ status: 'OPEN' }).set('Cookie', accountant).expect(200);
      expect(list.body.items.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Pagos y movimientos', () => {
    it('el efectivo exige un turno abierto de la sucursal; la tarjeta puede ir al turno o no', async () => {
      const orderId = await newOrder();
      const noSession = await pay(orderId, { paymentMethodId: cash, amount: 4000 });
      expect(noSession.status).toBe(400);
      expect(noSession.body.code).toBe('CASH_SESSION_REQUIRED');

      const centroSession = (
        await http()
          .post(`${base(centro)}/cash-sessions`)
          .set('Cookie', ownerA)
          .send({ registerId: (await prisma.cashRegister.findFirstOrThrow({ where: { branchId: centro } })).id, openingFloat: 0 })
          .expect(201)
      ).body.id;
      const otherBranch = await pay(orderId, { paymentMethodId: cash, amount: 4000, cashSessionId: centroSession });
      expect(otherBranch.body.code).toBe('INVALID_CASH_SESSION');

      await pay(orderId, { paymentMethodId: cash, amount: 4000, tipAmount: 500, cashTendered: 5000, cashSessionId: session1 }).expect(201);
      const paid = await pay(orderId, { paymentMethodId: card, amount: 6000, tipAmount: 600, cashSessionId: session1 }).expect(201);
      expect(paid.body.payments.map((p: { cashSessionId: string }) => p.cashSessionId)).toEqual([session1, session1]);

      // Una tarjeta sin turno (por ejemplo, un mesero con POS portátil) también se acepta.
      const another = await newOrder();
      await pay(another, { paymentMethodId: card, amount: 10000 }).expect(201);
    });

    it('movimientos de efectivo con motivo; lo esperado los descuenta y no suma la tarjeta ni los anulados', async () => {
      const url = `${base()}/cash-sessions/${session1}/movements`;
      await http().post(url).set('Cookie', waiter).send({ type: 'OUT', amount: 1000, reason: 'Prueba' }).expect(403);
      await http().post(url).set('Cookie', cashier).send({ type: 'OUT', amount: 8000 }).expect(400);
      await http().post(url).set('Cookie', cashier).send({ type: 'OUT', amount: 8000, reason: 'Retiro a caja fuerte' }).expect(201);
      const withIn = await http().post(url).set('Cookie', cashier).send({ type: 'IN', amount: 1000, reason: 'Sencillo' }).expect(201);
      expect(withIn.body.movements).toHaveLength(2);
      expect(withIn.body.totals).toBeNull(); // El cajero sigue sin ver lo esperado.

      const supervisor = await http().get(`${base()}/cash-sessions/${session1}`).set('Cookie', accountant).expect(200);
      // 20.000 fondo + 4.500 efectivo (monto + propina) + 1.000 entrada − 8.000 salida.
      expect(supervisor.body.totals).toMatchObject({
        expectedCash: 17500,
        salesTotal: 10000,
        tipsTotal: 1100,
        paymentsCount: 2,
        cashIn: 1000,
        cashOut: 8000,
      });

      // Anular el pago en efectivo lo descuenta de lo esperado.
      const order = await prisma.orderPayment.findFirstOrThrow({ where: { cashSessionId: session1, method: { kind: 'CASH' } } });
      await http()
        .post(`${base()}/orders/${order.orderId}/payments/${order.id}/void`)
        .set('Cookie', manager)
        .send({ reason: 'Cobro mal registrado' })
        .expect(200);
      const after = await http().get(`${base()}/cash-sessions/${session1}`).set('Cookie', accountant).expect(200);
      expect(after.body.totals).toMatchObject({ expectedCash: 13000, paymentsCount: 1, voidedCount: 1 });
    });

    it('otro local no ve ni opera las cajas ajenas', async () => {
      const branchB = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } })).id;
      await http().get(`${base(branchB, orgB)}/cash-sessions/${session1}`).set('Cookie', ownerB).expect(404);
      await http().post(`${base(branchB, orgB)}/cash-sessions`).set('Cookie', ownerB).send({ registerId: caja1, openingFloat: 0 }).expect(404);
      await http().get(`${base(principal, orgB)}/cash-registers`).set('Cookie', ownerB).expect(404);
    });
  });
});
