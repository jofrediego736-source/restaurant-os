import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { businessDate, dayRange, fromDateColumn, toDateColumn } from './../src/orders/business-date.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Reporte de ventas contra PostgreSQL real, con datos conocidos: pedidos (uno cancelado), pagos
// en dos medios con propina y uno anulado, otra sucursal, un día anterior, un cierre de caja con
// faltante, permisos, sucursales asignadas y otro local.
describe('Reportes (e2e)', () => {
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
  let principal: string;
  let centro: string;
  let roll: string; // $10.000
  let soda: string; // $5.000
  let card: string;
  let cash: string;
  let session: string;
  let today: string;
  let threeDaysAgo: string;

  const reportUrl = (org = orgA) => `/orgs/${org}/reports/sales`;
  const ordersUrl = (branch: string) => `/orgs/${orgA}/branches/${branch}/orders`;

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
      .send({ organizationName: `Local ${label}`, slug: `${label}-${suffix}`, name: `Dueño ${label}`, email: emailFor(label), password: PASSWORD })
      .expect(201);
    return { orgId: res.body.organizations[0].id as string, cookie: sessionCookie(res) };
  }

  async function addMember(label: string, roleName: string, branchIds?: string[]): Promise<string> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgA, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    const membership = await prisma.membership.create({
      data: { organizationId: orgA, userId: user.id, roleId: role.id, allBranches: branchIds === undefined },
    });
    for (const branchId of branchIds ?? []) {
      await prisma.membershipBranch.create({ data: { organizationId: orgA, membershipId: membership.id, branchId } });
    }
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  async function order(branch: string, items: { productId: string; quantity: number }[]): Promise<string> {
    const res = await http()
      .post(ordersUrl(branch))
      .set('Cookie', ownerA)
      .set('Idempotency-Key', randomUUID())
      .send({ type: 'DINE_IN', items })
      .expect(201);
    return res.body.id as string;
  }

  async function pay(orderId: string, body: Record<string, unknown>): Promise<string> {
    const res = await http()
      .post(`${ordersUrl(principal)}/${orderId}/payments`)
      .set('Cookie', ownerA)
      .set('Idempotency-Key', randomUUID())
      .send(body)
      .expect(201);
    return (res.body.payments as { id: string }[]).at(-1)?.id ?? '';
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('reports-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('reports-b'));
    principal = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    centro = (await prisma.branch.create({ data: { organizationId: orgA, name: 'Centro' } })).id;
    const category = await prisma.category.create({ data: { organizationId: orgA, name: 'Carta' } });
    roll = (await prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name: 'Roll', price: 10000 } })).id;
    soda = (await prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name: 'Bebida', price: 5000 } })).id;
    card = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, name: 'Tarjeta de débito' } })).id;
    cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { organizationId: orgA, kind: 'CASH' } })).id;
    const register = await prisma.cashRegister.findFirstOrThrow({ where: { organizationId: orgA, branchId: principal } });
    session = (
      await prisma.cashSession.create({
        data: { organizationId: orgA, branchId: principal, registerId: register.id, openRegisterId: register.id, openingFloat: 0 },
      })
    ).id;

    today = businessDate('America/Santiago');
    threeDaysAgo = fromDateColumn(new Date(toDateColumn(today).getTime() - 3 * 86_400_000));

    // Hoy, en Principal:
    const first = await order(principal, [{ productId: roll, quantity: 2 }]); // $20.000, pagado con tarjeta + $2.000 de propina
    await pay(first, { paymentMethodId: card, amount: 20000, tipAmount: 2000 });
    const second = await order(principal, [{ productId: soda, quantity: 1 }]); // $5.000, $3.000 en efectivo: faltan $2.000
    await pay(second, { paymentMethodId: cash, amount: 3000, cashSessionId: session });
    const cancelled = await order(principal, [{ productId: roll, quantity: 1 }]); // $10.000, cancelado
    await http().post(`${ordersUrl(principal)}/${cancelled}/cancel`).set('Cookie', ownerA).send({ reason: 'Cliente se fue' }).expect(200);
    const voided = await order(principal, [{ productId: soda, quantity: 1 }]); // $5.000; el pago se anula: faltan $5.000
    const paymentId = await pay(voided, { paymentMethodId: card, amount: 5000 });
    await http()
      .post(`${ordersUrl(principal)}/${voided}/payments/${paymentId}/void`)
      .set('Cookie', ownerA)
      .send({ reason: 'Cobro duplicado' })
      .expect(200);
    // Hoy, en Centro: $10.000 sin pagar.
    await order(centro, [{ productId: roll, quantity: 1 }]);

    // Hace tres días: un pedido entregado de $7.000 (directo en la base de datos, con su fecha).
    await prisma.order.create({
      data: {
        organizationId: orgA,
        branchId: principal,
        number: 1,
        businessDate: toDateColumn(threeDaysAgo),
        type: 'TAKEAWAY',
        status: 'COMPLETED',
        subtotal: 7000,
        total: 7000,
        idempotencyKey: randomUUID(),
        requestHash: 'x'.repeat(64),
        createdAt: new Date(dayRange(threeDaysAgo, 'America/Santiago').start.getTime() + 12 * 3_600_000),
      },
    });
    // Un turno cerrado hoy con un faltante de $500.
    await prisma.cashSession.create({
      data: {
        organizationId: orgA,
        branchId: principal,
        registerId: register.id,
        status: 'CLOSED',
        openingFloat: 0,
        closedAt: new Date(),
        countedCash: 2500,
        expectedCash: 3000,
        difference: -500,
      },
    });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { endsWith: `-${suffix}@test.local` } }, select: { id: true } });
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
    await prisma.auditLog.deleteMany({ where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] } });
    await prisma.membershipBranch.deleteMany({ where: byOrg });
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

  it('resume ventas, cobros, productos, sucursales, horas y caja del día', async () => {
    const res = await http().get(reportUrl()).query({ from: today, to: today }).set('Cookie', ownerA).expect(200);
    const report = res.body;
    expect(report.summary).toEqual({
      orders: 4, // El cancelado no cuenta.
      sales: 40000,
      averageTicket: 10000,
      collected: 23000, // $20.000 con tarjeta + $3.000 en efectivo (el pago anulado no cuenta).
      tips: 2000,
      outstanding: 17000, // $2.000 + $5.000 + $10.000 de Centro.
      cancelledCount: 1,
      cancelledAmount: 10000,
      voidedPayments: 1,
    });
    expect(report.byMethod).toEqual([
      expect.objectContaining({ methodId: cash, count: 1, amount: 3000, tips: 0 }),
      expect.objectContaining({ methodId: card, count: 1, amount: 20000, tips: 2000 }),
    ]);
    expect(report.products).toEqual([
      { productId: roll, name: 'Roll', quantity: 3, amount: 30000 },
      { productId: soda, name: 'Bebida', quantity: 2, amount: 10000 },
    ]);
    expect(report.byBranch).toEqual([
      { branchId: principal, name: expect.any(String), orders: 3, sales: 30000 },
      { branchId: centro, name: 'Centro', orders: 1, sales: 10000 },
    ]);
    expect(report.byHour).toHaveLength(24);
    expect(report.byHour.reduce((sum: number, row: { orders: number }) => sum + row.orders, 0)).toBe(4);
    expect(report.byDay).toEqual([{ date: today, orders: 4, sales: 40000 }]);
    expect(report.cash).toEqual({ closedSessions: 1, sessionsWithDifference: 1, shortage: -500, surplus: 0, net: -500 });
  });

  it('incluye todos los días del rango, también los sin ventas', async () => {
    const res = await http().get(reportUrl()).query({ from: threeDaysAgo, to: today }).set('Cookie', ownerA).expect(200);
    expect(res.body.byDay).toHaveLength(4);
    expect(res.body.byDay[0]).toEqual({ date: threeDaysAgo, orders: 1, sales: 7000 });
    expect(res.body.byDay[1]).toMatchObject({ orders: 0, sales: 0 });
    expect(res.body.summary.sales).toBe(47000);
  });

  it('filtra por sucursal y respeta las sucursales asignadas', async () => {
    const onlyCentro = await http().get(reportUrl()).query({ from: today, to: today, branchId: centro }).set('Cookie', ownerA).expect(200);
    expect(onlyCentro.body.summary).toMatchObject({ orders: 1, sales: 10000, collected: 0 });
    expect(onlyCentro.body.byMethod).toEqual([]);
    expect(onlyCentro.body.cash.closedSessions).toBe(0);

    // Contabilidad (con reports.view en las plantillas) asignada solo a Centro.
    const accountant = await addMember('accountant', 'Contabilidad', [centro]);
    const own = await http().get(reportUrl()).query({ from: today, to: today }).set('Cookie', accountant).expect(200);
    expect(own.body.summary).toMatchObject({ orders: 1, sales: 10000 });
    expect(own.body.byBranch.map((row: { branchId: string }) => row.branchId)).toEqual([centro]);
    await http().get(reportUrl()).query({ from: today, to: today, branchId: principal }).set('Cookie', accountant).expect(404);
  });

  it('exige reports.view, no cruza locales y valida el período', async () => {
    const cashier = await addMember('cashier', 'Cajero');
    const denied = await http().get(reportUrl()).query({ from: today, to: today }).set('Cookie', cashier).expect(403);
    expect(denied.body.code).toBe('PERMISSION_DENIED');

    await http().get(reportUrl()).query({ from: today, to: today, branchId: principal }).set('Cookie', ownerB).expect(404);
    await http().get(reportUrl(orgA)).query({ from: today, to: today }).set('Cookie', ownerB).expect(404);

    await http().get(reportUrl()).query({ to: today }).set('Cookie', ownerA).expect(400);
    await http().get(reportUrl()).query({ from: today, to: threeDaysAgo }).set('Cookie', ownerA).expect(400);
    await http().get(reportUrl()).query({ from: '2026-01-01', to: '2026-06-30' }).set('Cookie', ownerA).expect(400);
  });
});
