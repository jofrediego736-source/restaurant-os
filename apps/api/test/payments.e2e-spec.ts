import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

type Method = { id: string; name: string; kind: string; isActive: boolean };

// Medios de pago editables y pagos de pedidos contra PostgreSQL real: pagos parciales, vuelto,
// propina, anti-duplicado, concurrencia, anulación y permisos.
describe('Pagos (e2e)', () => {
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
  let cashier: string; // Cajero: registra pagos.
  let manager: string; // Encargado: además anula pagos y cancela pedidos.
  let waiter: string; // Mesero: no registra pagos.
  let principal: string;
  let product: string; // $10.000
  let cash: string;
  let pos: string; // Medio creado en la prueba, exige número de operación.
  let session: string; // Turno de caja abierto: los pagos en efectivo deben registrarse en uno.

  const methodsUrl = (org = orgA) => `/orgs/${org}/payment-methods`;
  const ordersUrl = () => `/orgs/${orgA}/branches/${principal}/orders`;
  const paymentsUrl = (orderId: string) => `${ordersUrl()}/${orderId}/payments`;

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
      .post(ordersUrl())
      .set('Cookie', cashier)
      .set('Idempotency-Key', randomUUID())
      .send({ type: 'DINE_IN', items: [{ productId: product, quantity: 1 }] })
      .expect(201);
    return res.body.id as string;
  }

  /** Registra un pago. Los pagos en efectivo van al turno de caja abierto de la prueba. */
  const pay = (orderId: string, body: Record<string, unknown>, cookie = cashier, key: string | null = randomUUID()) => {
    const req = http().post(paymentsUrl(orderId)).set('Cookie', cookie);
    const withSession = body.paymentMethodId === cash ? { cashSessionId: session, ...body } : body;
    return (key ? req.set('Idempotency-Key', key) : req).send(withSession);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('payments-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('payments-b'));
    principal = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    const category = await prisma.category.create({ data: { organizationId: orgA, name: 'Platos' } });
    product = (await prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name: 'Menú', price: 10000 } })).id;
    cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, kind: 'CASH' } })).id;

    cashier = await addMember('cashier', 'Cajero');
    const register = await prisma.cashRegister.findFirstOrThrow({ where: { organizationId: orgA, branchId: principal } });
    session = (
      await prisma.cashSession.create({
        data: { organizationId: orgA, branchId: principal, registerId: register.id, openRegisterId: register.id, openingFloat: 0 },
      })
    ).id;
    manager = await addMember('manager', 'Encargado');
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
    await prisma.orderItemModifier.deleteMany({ where: byOrg });
    await prisma.orderItem.deleteMany({ where: byOrg });
    await prisma.order.deleteMany({ where: byOrg });
    await prisma.orderCounter.deleteMany({ where: byOrg });
    await prisma.product.deleteMany({ where: byOrg });
    await prisma.category.deleteMany({ where: byOrg });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membership.deleteMany({ where: byOrg });
    await prisma.role.deleteMany({ where: byOrg });
    await prisma.cashMovement.deleteMany({ where: byOrg });
    await prisma.cashSession.deleteMany({ where: byOrg });
    await prisma.cashRegister.deleteMany({ where: byOrg });
    await prisma.branch.deleteMany({ where: byOrg });
    await prisma.paymentMethod.deleteMany({ where: byOrg });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  describe('Medios de pago', () => {
    it('cada local parte con medios de ejemplo y los edita a su gusto', async () => {
      const initial = await http().get(methodsUrl()).set('Cookie', cashier).expect(200);
      expect((initial.body as Method[]).map((m) => [m.name, m.kind])).toEqual([
        ['Efectivo', 'CASH'],
        ['Tarjeta de débito', 'CARD'],
        ['Tarjeta de crédito', 'CARD'],
        ['Transferencia', 'TRANSFER'],
      ]);

      const denied = await http().post(methodsUrl()).set('Cookie', cashier).send({ name: 'X', kind: 'OTHER' });
      expect(denied.status).toBe(403);

      const created = await http()
        .post(methodsUrl())
        .set('Cookie', ownerA)
        .send({ name: 'POS Getnet', kind: 'CARD', requiresReference: true })
        .expect(201);
      pos = created.body.id as string;
      expect(created.body).toMatchObject({ name: 'POS Getnet', requiresReference: true, isActive: true, sortOrder: 4 });

      const duplicate = await http().post(methodsUrl()).set('Cookie', ownerA).send({ name: 'pos getnet', kind: 'CARD' });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.code).toBe('PAYMENT_METHOD_NAME_TAKEN');

      const ids = (initial.body as Method[]).map((m) => m.id);
      const reordered = await http()
        .put(`${methodsUrl()}/order`)
        .set('Cookie', ownerA)
        .send({ ids: [pos, ...ids] })
        .expect(200);
      expect((reordered.body as Method[])[0].name).toBe('POS Getnet');
    });
  });

  describe('Pagos de un pedido', () => {
    it('pago parcial en efectivo con vuelto, luego el resto en el POS con propina', async () => {
      const orderId = await newOrder();

      const partial = await pay(orderId, { paymentMethodId: cash, amount: 4000, cashTendered: 5000 }).expect(201);
      expect(partial.body).toMatchObject({ total: 10000, paidAmount: 4000, balance: 6000, paymentStatus: 'PARTIAL' });
      expect(partial.body.payments[0]).toMatchObject({
        method: { name: 'Efectivo', kind: 'CASH' },
        amount: 4000,
        cashTendered: 5000,
        change: 1000,
        receivedBy: { name: 'cashier' },
      });

      const tooMuch = await pay(orderId, { paymentMethodId: cash, amount: 7000 });
      expect(tooMuch.status).toBe(409);
      expect(tooMuch.body.code).toBe('AMOUNT_EXCEEDS_BALANCE');

      const noReference = await pay(orderId, { paymentMethodId: pos, amount: 6000 });
      expect(noReference.status).toBe(400);
      expect(noReference.body.code).toBe('REFERENCE_REQUIRED');

      const paid = await pay(orderId, { paymentMethodId: pos, amount: 6000, tipAmount: 600, reference: 'OP-12345' }).expect(201);
      expect(paid.body).toMatchObject({ total: 10000, paidAmount: 10000, balance: 0, paymentStatus: 'PAID' });
      // La propina no suma al total del pedido.
      expect(paid.body.payments[1]).toMatchObject({ amount: 6000, tipAmount: 600, reference: 'OP-12345', change: null });

      const list = await http().get(ordersUrl()).set('Cookie', cashier).expect(200);
      expect((list.body.items as { id: string; paymentStatus: string }[]).find((o) => o.id === orderId)?.paymentStatus).toBe('PAID');
    });

    it('valida medio de pago, efectivo recibido y cabecera anti-duplicado', async () => {
      const orderId = await newOrder();
      const card = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, name: 'Tarjeta de débito' } })).id;
      const foreign = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgB } })).id;

      const cases: [Record<string, unknown>, number, string][] = [
        [{ paymentMethodId: card, amount: 1000, cashTendered: 2000 }, 400, 'CASH_TENDERED_NOT_CASH'],
        [{ paymentMethodId: cash, amount: 1000, tipAmount: 500, cashTendered: 1200 }, 400, 'INSUFFICIENT_CASH'],
        [{ paymentMethodId: foreign, amount: 1000 }, 400, 'INVALID_PAYMENT_METHOD'],
      ];
      for (const [body, status, code] of cases) {
        const res = await pay(orderId, body);
        expect({ status: res.status, code: res.body.code }).toEqual({ status, code });
      }
      await pay(orderId, { paymentMethodId: cash, amount: 1.5 }).expect(400);

      const missing = await pay(orderId, { paymentMethodId: cash, amount: 1000 }, cashier, null);
      expect(missing.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

      await http().patch(`${methodsUrl()}/${card}`).set('Cookie', ownerA).send({ isActive: false }).expect(200);
      const archived = await pay(orderId, { paymentMethodId: card, amount: 1000 });
      expect(archived.body.code).toBe('PAYMENT_METHOD_INACTIVE');
    });

    it('un reintento no cobra dos veces; la misma clave con otro monto, 422', async () => {
      const orderId = await newOrder();
      const key = randomUUID();
      await pay(orderId, { paymentMethodId: cash, amount: 3000 }, cashier, key).expect(201);
      const retry = await pay(orderId, { paymentMethodId: cash, amount: 3000 }, cashier, key).expect(201);
      expect(retry.body).toMatchObject({ paidAmount: 3000 });
      expect(retry.body.payments).toHaveLength(1);

      const reused = await pay(orderId, { paymentMethodId: cash, amount: 2000 }, cashier, key);
      expect(reused.status).toBe(422);
      expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

      const sameKey = randomUUID();
      await Promise.all([1, 2, 3].map(() => pay(orderId, { paymentMethodId: cash, amount: 1000 }, cashier, sameKey)));
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      expect(order.paidAmount).toBe(4000);
    });

    it('dos cobros simultáneos nunca superan el total del pedido', async () => {
      const orderId = await newOrder();
      const results = await Promise.all([
        pay(orderId, { paymentMethodId: cash, amount: 6000 }),
        pay(orderId, { paymentMethodId: cash, amount: 6000 }),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      expect(order.paidAmount).toBe(6000);
    });

    it('anular exige permiso y motivo; un pedido con pagos no se cancela hasta anularlos', async () => {
      const orderId = await newOrder();
      const paid = await pay(orderId, { paymentMethodId: cash, amount: 10000 }).expect(201);
      const paymentId = paid.body.payments[0].id as string;
      const voidUrl = `${paymentsUrl(orderId)}/${paymentId}/void`;

      const blocked = await http().post(`${ordersUrl()}/${orderId}/cancel`).set('Cookie', manager).send({ reason: 'Error del mesero' });
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('ORDER_HAS_PAYMENTS');

      await http().post(voidUrl).set('Cookie', cashier).send({ reason: 'Cobro duplicado' }).expect(403);
      await http().post(voidUrl).set('Cookie', manager).send({}).expect(400);
      const voided = await http().post(voidUrl).set('Cookie', manager).send({ reason: 'Cobro duplicado' }).expect(200);
      expect(voided.body).toMatchObject({ paidAmount: 0, balance: 10000, paymentStatus: 'UNPAID' });
      expect(voided.body.payments[0]).toMatchObject({ voidReason: 'Cobro duplicado', voidedBy: { name: 'manager' } });
      expect(voided.body.payments[0].voidedAt).toEqual(expect.any(String));

      const again = await http().post(voidUrl).set('Cookie', manager).send({ reason: 'Otra vez' });
      expect(again.body.code).toBe('PAYMENT_ALREADY_VOIDED');

      await http().post(`${ordersUrl()}/${orderId}/cancel`).set('Cookie', manager).send({ reason: 'Error del mesero' }).expect(200);
      const late = await pay(orderId, { paymentMethodId: cash, amount: 1000 });
      expect(late.status).toBe(409);
      expect(late.body.code).toBe('ORDER_CANCELLED');
    });

    it('un medio de pago usado no se borra; el Mesero no cobra; otro local no ve nada', async () => {
      const inUse = await http().delete(`${methodsUrl()}/${cash}`).set('Cookie', ownerA);
      expect(inUse.status).toBe(409);
      expect(inUse.body.code).toBe('PAYMENT_METHOD_IN_USE');

      // Usado: no cambia de tipo (descuadraría la caja), pero sí de nombre, y repetir el mismo tipo no es un cambio.
      const kindChange = await http().patch(`${methodsUrl()}/${cash}`).set('Cookie', ownerA).send({ kind: 'CARD' });
      expect(kindChange.status).toBe(409);
      expect(kindChange.body.code).toBe('PAYMENT_METHOD_IN_USE');
      expect((await prisma.paymentMethod.findUniqueOrThrow({ where: { id: cash } })).kind).toBe('CASH');
      await http().patch(`${methodsUrl()}/${cash}`).set('Cookie', ownerA).send({ name: 'Efectivo caja', kind: 'CASH' }).expect(200);

      const unused = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, name: 'Transferencia' } })).id;
      await http().patch(`${methodsUrl()}/${unused}`).set('Cookie', ownerA).send({ kind: 'OTHER' }).expect(200);
      await http().delete(`${methodsUrl()}/${unused}`).set('Cookie', ownerA).expect(204);

      const orderId = await newOrder();
      const denied = await pay(orderId, { paymentMethodId: cash, amount: 1000 }, waiter);
      expect(denied.status).toBe(403);

      const branchB = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } })).id;
      await http()
        .post(`/orgs/${orgB}/branches/${branchB}/orders/${orderId}/payments`)
        .set('Cookie', ownerB)
        .set('Idempotency-Key', randomUUID())
        .send({ paymentMethodId: cash, amount: 1000 })
        .expect(404);
    });
  });
});
