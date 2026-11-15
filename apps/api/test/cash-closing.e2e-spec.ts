import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Cierre de caja contra PostgreSQL real: cuadratura, comentario obligatorio si no cuadra,
// resumen inmutable, fondo sugerido, historial, anulación después del cierre y concurrencia.
describe('Cierre de caja (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';
  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let orgA: string;
  let manager: string; // Encargado: opera, supervisa y anula pagos.
  let cashier: string; // Cajero: opera, sin ver lo esperado.
  let accountant: string; // Contabilidad: solo supervisa.
  let waiter: string;
  let principal: string;
  let register: string;
  let product: string; // $10.000
  let cash: string;
  let card: string;

  const base = () => `/orgs/${orgA}/branches/${principal}`;

  function sessionCookie(res: Response): string {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const cookie = header?.find((c) => c.startsWith('__Host-sid='));
    if (!cookie) {
      throw new Error('La respuesta no trae la cookie de sesión');
    }
    return cookie.split(';')[0];
  }

  async function addMember(label: string, roleName: string): Promise<string> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgA, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    await prisma.membership.create({ data: { organizationId: orgA, userId: user.id, roleId: role.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  async function openSession(openingFloat: number): Promise<string> {
    const res = await http().post(`${base()}/cash-sessions`).set('Cookie', cashier).send({ registerId: register, openingFloat }).expect(201);
    return res.body.id as string;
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
  const close = (sessionId: string, body: Record<string, unknown>, cookie = cashier) =>
    http().post(`${base()}/cash-sessions/${sessionId}/close`).set('Cookie', cookie).send(body);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    const res = await http()
      .post('/auth/sign-up')
      .send({ organizationName: 'Local cierre', slug: `closing-${suffix}`, name: 'Dueño', email: emailFor('owner'), password: PASSWORD })
      .expect(201);
    orgA = res.body.organizations[0].id as string;
    principal = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    register = (await prisma.cashRegister.findFirstOrThrow({ where: { branchId: principal } })).id;
    const category = await prisma.category.create({ data: { organizationId: orgA, name: 'Platos' } });
    product = (await prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name: 'Menú', price: 10000 } })).id;
    cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, kind: 'CASH' } })).id;
    card = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, name: 'Tarjeta de débito' } })).id;

    manager = await addMember('manager', 'Encargado');
    cashier = await addMember('cashier', 'Cajero');
    accountant = await addMember('accountant', 'Contabilidad');
    waiter = await addMember('waiter', 'Mesero');
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const byOrg = { organizationId: orgA };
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
    await prisma.auditLog.deleteMany({ where: { OR: [{ organizationId: orgA }, { actorUserId: { in: userIds } }] } });
    await prisma.membership.deleteMany({ where: byOrg });
    await prisma.role.deleteMany({ where: byOrg });
    await prisma.branch.deleteMany({ where: byOrg });
    await prisma.paymentMethod.deleteMany({ where: byOrg });
    await prisma.organization.deleteMany({ where: { id: orgA } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it('cuadra sin comentario, guarda el resumen y sugiere el fondo del turno siguiente', async () => {
    const sessionId = await openSession(20000);
    const orderId = await newOrder();
    await pay(orderId, { paymentMethodId: cash, amount: 4000, tipAmount: 500, cashSessionId: sessionId }).expect(201);
    await pay(orderId, { paymentMethodId: card, amount: 6000, tipAmount: 600, cashSessionId: sessionId }).expect(201);
    await http()
      .post(`${base()}/cash-sessions/${sessionId}/movements`)
      .set('Cookie', cashier)
      .send({ type: 'OUT', amount: 4500, reason: 'Retiro a caja fuerte' })
      .expect(201);

    // Esperado: 20.000 + 4.500 − 4.500 = 20.000. El cajero lo cuenta sin haberlo visto.
    const closed = await close(sessionId, { countedCash: 20000, cashLeftInDrawer: 15000 }).expect(200);
    expect(closed.body).toMatchObject({
      status: 'CLOSED',
      closing: {
        closedBy: { name: 'cashier' },
        countedCash: 20000,
        expectedCash: 20000,
        difference: 0,
        notes: null,
        cashLeftInDrawer: 15000,
      },
      totals: { salesTotal: 10000, tipsTotal: 1100, paymentsCount: 2, cashOut: 4500, expectedCash: 20000 },
    });

    const registers = await http().get(`${base()}/cash-registers`).set('Cookie', cashier).expect(200);
    expect(registers.body[0]).toMatchObject({ openSession: null, suggestedOpeningFloat: 15000 });

    // Un turno cerrado ya no recibe nada.
    expect((await close(sessionId, { countedCash: 20000 })).body.code).toBe('CASH_SESSION_CLOSED');
    const late = await pay(orderId, { paymentMethodId: card, amount: 1, cashSessionId: sessionId });
    expect(late.body.code).toBe('CASH_SESSION_CLOSED');
    const movement = await http()
      .post(`${base()}/cash-sessions/${sessionId}/movements`)
      .set('Cookie', cashier)
      .send({ type: 'IN', amount: 1000, reason: 'Tarde' });
    expect(movement.body.code).toBe('CASH_SESSION_CLOSED');

    // La caja se puede volver a abrir en un turno nuevo.
    const next = await openSession(15000);
    await close(next, { countedCash: 15000 }).expect(200);
  });

  it('si no cuadra, el comentario es obligatorio y la diferencia queda registrada', async () => {
    const sessionId = await openSession(10000);
    const short = await close(sessionId, { countedCash: 9500 });
    expect(short.status).toBe(400);
    expect(short.body.code).toBe('CLOSING_NOTES_REQUIRED');
    expect(short.body.message).toContain('faltan $500');

    await close(sessionId, { countedCash: 9500, cashLeftInDrawer: 10000 }).expect(400); // Más que lo contado.

    const closed = await close(sessionId, { countedCash: 9500, notes: 'Faltó vuelto de un billete de $500' }).expect(200);
    expect(closed.body.closing).toMatchObject({ difference: -500, notes: 'Faltó vuelto de un billete de $500' });

    const entry = await prisma.auditLog.findFirst({ where: { organizationId: orgA, action: 'cash_session.closed', entityId: sessionId } });
    expect(entry?.changes).toMatchObject({ after: { countedCash: 9500, expectedCash: 10000, difference: -500 } });
  });

  it('historial: la diferencia solo la ve quien supervisa; cerrar exige operar la caja', async () => {
    const sessionId = await openSession(0);
    await close(sessionId, { countedCash: 0 }, waiter).expect(403);
    await close(sessionId, { countedCash: 0 }, accountant).expect(403); // Supervisa, pero no opera.
    await close(sessionId, { countedCash: 0 }, manager).expect(200); // Cambio de turno: cierra otra persona.

    const supervisor = await http().get(`${base()}/cash-sessions`).query({ status: 'CLOSED' }).set('Cookie', accountant).expect(200);
    expect(supervisor.body.items[0]).toMatchObject({ id: sessionId, closedBy: { name: 'manager' }, difference: 0 });
    const operator = await http().get(`${base()}/cash-sessions`).query({ status: 'CLOSED' }).set('Cookie', cashier).expect(200);
    expect(operator.body.items[0]).not.toHaveProperty('difference');
  });

  it('tras el cierre, el efectivo no se anula (va como salida); la tarjeta sí, sin cambiar el resumen', async () => {
    const sessionId = await openSession(0);
    const orderId = await newOrder();
    const cashPaid = await pay(orderId, { paymentMethodId: cash, amount: 4000, cashSessionId: sessionId }).expect(201);
    const cardPaid = await pay(orderId, { paymentMethodId: card, amount: 6000, cashSessionId: sessionId }).expect(201);
    const closed = await close(sessionId, { countedCash: 4000 }).expect(200);

    const cashPaymentId = cashPaid.body.payments[0].id as string;
    const cardPaymentId = cardPaid.body.payments[1].id as string;
    const voidUrl = (paymentId: string) => `${base()}/orders/${orderId}/payments/${paymentId}/void`;

    const blocked = await http().post(voidUrl(cashPaymentId)).set('Cookie', manager).send({ reason: 'Devolución al cliente' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('CASH_SESSION_CLOSED');

    await http().post(voidUrl(cardPaymentId)).set('Cookie', manager).send({ reason: 'Devolución en el POS' }).expect(200);
    const after = await http().get(`${base()}/cash-sessions/${sessionId}`).set('Cookie', accountant).expect(200);
    expect(after.body.totals).toEqual(closed.body.totals); // El resumen guardado no cambia.
  });

  it('un pago simultáneo al cierre queda dentro del cierre o es rechazado, nunca a medias', async () => {
    const sessionId = await openSession(0);
    const orderId = await newOrder();
    const [payment, closing] = await Promise.all([
      pay(orderId, { paymentMethodId: cash, amount: 3000, cashSessionId: sessionId }),
      close(sessionId, { countedCash: 0, notes: 'Cierre de prueba simultáneo' }),
    ]);
    expect(closing.status).toBe(200);
    if (payment.status === 201) {
      expect(closing.body.totals.paymentsCount).toBe(1); // El pago llegó antes: está en el cierre.
    } else {
      expect(payment.body.code).toBe('CASH_SESSION_CLOSED'); // Llegó después: rechazado.
      expect(closing.body.totals.paymentsCount).toBe(0);
    }
  });
});
