import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

type History = { fromStatus: string | null; toStatus: string; reason: string | null; changedBy: { name: string } | null }[];

// Estados de los pedidos contra PostgreSQL real: transiciones, cancelación con motivo,
// historial, concurrencia y permisos.
describe('Estados de los pedidos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';
  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let orgA: string;
  let orgB: string;
  let ownerB: string;
  let cashier: string; // Cajero: toma y avanza pedidos, pero no cancela.
  let cook: string; // Cocina: avanza pedidos.
  let cook2: string;
  let manager: string; // Encargado: también cancela.
  let waiter: string; // Mesero: toma y ve pedidos, no los avanza.
  let principal: string;
  let bebida: string;

  const orders = (org = orgA, branchId = principal) => `/orgs/${org}/branches/${branchId}/orders`;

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

  async function addMember(orgId: string, label: string, roleName: string): Promise<string> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    await prisma.membership.create({ data: { organizationId: orgId, userId: user.id, roleId: role.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  async function newOrder(): Promise<{ id: string; number: number }> {
    const res = await http()
      .post(orders())
      .set('Cookie', cashier)
      .set('Idempotency-Key', randomUUID())
      .send({ type: 'TAKEAWAY', items: [{ productId: bebida, quantity: 1 }] })
      .expect(201);
    return res.body as { id: string; number: number };
  }

  const advance = (orderId: string, status: string, cookie = cook) =>
    http().post(`${orders()}/${orderId}/status`).set('Cookie', cookie).send({ status });
  const cancel = (orderId: string, reason: unknown, cookie = manager) =>
    http().post(`${orders()}/${orderId}/cancel`).set('Cookie', cookie).send({ reason });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA } = await signUp('status-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('status-b'));
    principal = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    const category = await prisma.category.create({ data: { organizationId: orgA, name: 'Bebidas' } });
    bebida = (await prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name: 'Bebida', price: 1500 } })).id;

    cashier = await addMember(orgA, 'cashier', 'Cajero');
    cook = await addMember(orgA, 'cook', 'Cocina');
    cook2 = await addMember(orgA, 'cook2', 'Cocina');
    manager = await addMember(orgA, 'manager', 'Encargado');
    waiter = await addMember(orgA, 'waiter', 'Mesero');
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB].filter(Boolean);
    const byOrg = { organizationId: { in: orgIds } };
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
    await prisma.paymentMethod.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it('recorre recibido → en preparación → listo → entregado, con historial y auditoría', async () => {
    const order = await newOrder();
    const created = await http().get(`${orders()}/${order.id}`).set('Cookie', cook).expect(200);
    expect(created.body.history).toEqual([
      expect.objectContaining({ fromStatus: null, toStatus: 'RECEIVED', changedBy: expect.objectContaining({ name: 'cashier' }) }),
    ]);

    await advance(order.id, 'PREPARING').expect(200);
    await advance(order.id, 'READY').expect(200);
    const done = await advance(order.id, 'COMPLETED', cashier).expect(200);
    expect(done.body.status).toBe('COMPLETED');
    expect((done.body.history as History).map((h) => [h.fromStatus, h.toStatus, h.changedBy?.name])).toEqual([
      [null, 'RECEIVED', 'cashier'],
      ['RECEIVED', 'PREPARING', 'cook'],
      ['PREPARING', 'READY', 'cook'],
      ['READY', 'COMPLETED', 'cashier'],
    ]);

    const audit = await prisma.auditLog.count({ where: { organizationId: orgA, entityId: order.id, action: 'order.status_changed' } });
    expect(audit).toBe(3);

    const ready = await http().get(orders()).query({ status: 'COMPLETED' }).set('Cookie', cook).expect(200);
    expect((ready.body.items as { id: string }[]).map((o) => o.id)).toContain(order.id);
  });

  it('no salta pasos ni retrocede; un pedido entregado ya no cambia', async () => {
    const order = await newOrder();
    const skip = await advance(order.id, 'READY');
    expect(skip.status).toBe(409);
    expect(skip.body.code).toBe('INVALID_STATUS_TRANSITION');
    expect(skip.body.message).toContain(`#${order.number}`);

    // Cancelar no se hace por /status.
    await advance(order.id, 'CANCELLED').expect(400);

    await advance(order.id, 'PREPARING').expect(200);
    const back = await advance(order.id, 'PREPARING');
    expect(back.body.code).toBe('INVALID_STATUS_TRANSITION');
    await advance(order.id, 'READY').expect(200);
    await advance(order.id, 'COMPLETED').expect(200);

    const late = await cancel(order.id, 'Ya se entregó, no corresponde');
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('cancelar exige permiso y motivo; un pedido cancelado ya no cambia', async () => {
    const order = await newOrder();
    await advance(order.id, 'PREPARING').expect(200);

    const denied = await cancel(order.id, 'Cliente se arrepintió', cashier);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('PERMISSION_DENIED');
    await cancel(order.id, undefined).expect(400);
    await cancel(order.id, '  ').expect(400);

    const cancelled = await cancel(order.id, 'Cliente se arrepintió').expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect((cancelled.body.history as History).at(-1)).toMatchObject({
      fromStatus: 'PREPARING',
      toStatus: 'CANCELLED',
      reason: 'Cliente se arrepintió',
      changedBy: { name: 'manager' },
    });

    expect((await cancel(order.id, 'Otra vez')).body.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await advance(order.id, 'READY')).body.code).toBe('INVALID_STATUS_TRANSITION');

    const entry = await prisma.auditLog.findFirst({ where: { organizationId: orgA, entityId: order.id, action: 'order.cancelled' } });
    expect(entry?.changes).toMatchObject({ before: { status: 'PREPARING' }, after: { status: 'CANCELLED', reason: 'Cliente se arrepintió' } });
  });

  it('si dos personas avanzan el mismo pedido a la vez, solo una lo logra', async () => {
    const order = await newOrder();
    const results = await Promise.all([advance(order.id, 'PREPARING', cook), advance(order.id, 'PREPARING', cook2)]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409);
    expect(['ORDER_STATUS_CHANGED', 'INVALID_STATUS_TRANSITION']).toContain(loser?.body.code);

    const changes = await prisma.orderStatusChange.count({ where: { orderId: order.id } });
    expect(changes).toBe(2); // Creación + un solo avance.
  });

  it('el Mesero no avanza pedidos; otro local no los toca', async () => {
    const order = await newOrder();
    const denied = await advance(order.id, 'PREPARING', waiter);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('PERMISSION_DENIED');

    const branchB = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } })).id;
    await http().post(`${orders(orgB, branchB)}/${order.id}/status`).set('Cookie', ownerB).send({ status: 'PREPARING' }).expect(404);
    await http().post(`${orders(orgB, branchB)}/${order.id}/cancel`).set('Cookie', ownerB).send({ reason: 'Intrusión' }).expect(404);
    await advance('no-es-uuid', 'PREPARING').expect(404);
  });
});
