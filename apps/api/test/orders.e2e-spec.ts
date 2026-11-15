import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

type Item = { productId: string; quantity: number; optionIds?: string[]; notes?: string };

// Pedidos contra PostgreSQL real: precios calculados en el servidor, reglas del catálogo,
// numeración diaria, anti-duplicado, permisos y aislamiento entre locales.
describe('Pedidos (e2e)', () => {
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
  let waiterA: string; // Mesero: toma y ve pedidos.
  let cookA: string; // Cocina: solo ve pedidos.
  let centroWaiter: string; // Mesero asignado solo a Centro.
  let principal: string;
  let centro: string;
  // Catálogo
  let pizza: string;
  let bebida: string;
  let archivado: string;
  let productOfB: string;
  let sizeGroup: string;
  let extrasGroup: string;
  let mediana: string;
  let grande: string;
  let queso: string;
  let aceitunas: string;
  let jamon: string;
  let champinon: string; // Archivada.

  const orders = (branchId: string, org = orgA) => `/orgs/${org}/branches/${branchId}/orders`;
  const catalog = (org = orgA) => `/orgs/${org}/catalog`;
  const idem = () => randomUUID();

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

  async function addMember(orgId: string, label: string, roleName: string, branchIds?: string[]): Promise<string> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    const membership = await prisma.membership.create({
      data: { organizationId: orgId, userId: user.id, roleId: role.id, allBranches: branchIds === undefined },
    });
    if (branchIds) {
      await prisma.membershipBranch.createMany({
        data: branchIds.map((branchId) => ({ organizationId: orgId, membershipId: membership.id, branchId })),
      });
    }
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  /** Catálogo de prueba creado directo en la base de datos (las rutas del catálogo ya tienen sus pruebas). */
  async function seedCatalog() {
    const category = await prisma.category.create({ data: { organizationId: orgA, name: 'Pizzas y bebidas' } });
    const product = (name: string, price: number, isActive = true) =>
      prisma.product.create({ data: { organizationId: orgA, categoryId: category.id, name, price, isActive } });
    pizza = (await product('Pizza napolitana', 8990)).id;
    bebida = (await product('Bebida', 1500)).id;
    archivado = (await product('Producto archivado', 1000, false)).id;

    const size = await prisma.modifierGroup.create({ data: { organizationId: orgA, name: 'Tamaño', minSelect: 1, maxSelect: 1 } });
    const extras = await prisma.modifierGroup.create({ data: { organizationId: orgA, name: 'Agregados', minSelect: 0, maxSelect: 2 } });
    sizeGroup = size.id;
    extrasGroup = extras.id;
    const option = (groupId: string, name: string, priceDelta: number, sortOrder: number, isActive = true) =>
      prisma.modifierOption.create({ data: { organizationId: orgA, groupId, name, priceDelta, sortOrder, isActive } });
    mediana = (await option(sizeGroup, 'Mediana', 0, 0)).id;
    grande = (await option(sizeGroup, 'Grande', 2000, 1)).id;
    queso = (await option(extrasGroup, 'Extra queso', 800, 0)).id;
    aceitunas = (await option(extrasGroup, 'Aceitunas', 500, 1)).id;
    jamon = (await option(extrasGroup, 'Jamón', 700, 2)).id;
    champinon = (await option(extrasGroup, 'Champiñón', 600, 3, false)).id;
    await prisma.productModifierGroup.createMany({
      data: [
        { organizationId: orgA, productId: pizza, groupId: sizeGroup, sortOrder: 0 },
        { organizationId: orgA, productId: pizza, groupId: extrasGroup, sortOrder: 1 },
      ],
    });
    // En Centro: la pizza cuesta más, la bebida está agotada y no quedan aceitunas.
    await prisma.branchProduct.create({ data: { organizationId: orgA, branchId: centro, productId: pizza, price: 9490 } });
    await prisma.branchProduct.create({ data: { organizationId: orgA, branchId: centro, productId: bebida, isAvailable: false } });
    await prisma.branchModifierOption.create({ data: { organizationId: orgA, branchId: centro, optionId: aceitunas, isAvailable: false } });

    const categoryB = await prisma.category.create({ data: { organizationId: orgB, name: 'De B' } });
    productOfB = (await prisma.product.create({ data: { organizationId: orgB, categoryId: categoryB.id, name: 'Ajeno', price: 100 } })).id;
  }

  /** Se arma al usarse: los IDs existen recién después de beforeAll. */
  const pizzaGrandeConQueso = (): Item => ({ productId: pizza, quantity: 2, optionIds: [queso, grande], notes: 'Bien cocida' });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('orders-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('orders-b'));
    principal = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    centro = (await prisma.branch.create({ data: { organizationId: orgA, name: 'Centro' } })).id;
    await seedCatalog();
    waiterA = await addMember(orgA, 'waiter', 'Mesero');
    cookA = await addMember(orgA, 'cook', 'Cocina');
    centroWaiter = await addMember(orgA, 'centro-waiter', 'Mesero', [centro]);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB].filter(Boolean);
    const byOrg = { organizationId: { in: orgIds } };
    await prisma.orderItemModifier.deleteMany({ where: byOrg });
    await prisma.orderItem.deleteMany({ where: byOrg });
    await prisma.order.deleteMany({ where: byOrg });
    await prisma.orderCounter.deleteMany({ where: byOrg });
    await prisma.branchProduct.deleteMany({ where: byOrg });
    await prisma.branchModifierOption.deleteMany({ where: byOrg });
    await prisma.productModifierGroup.deleteMany({ where: byOrg });
    await prisma.product.deleteMany({ where: byOrg });
    await prisma.category.deleteMany({ where: byOrg });
    await prisma.modifierOption.deleteMany({ where: byOrg });
    await prisma.modifierGroup.deleteMany({ where: byOrg });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membershipBranch.deleteMany({ where: byOrg });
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

  describe('Precios calculados en el servidor', () => {
    it('suma precio base, opciones y cantidades, con las opciones en el orden del menú', async () => {
      const res = await http()
        .post(`${orders(principal)}/quote`)
        .set('Cookie', waiterA)
        .send({ items: [pizzaGrandeConQueso(), { productId: bebida, quantity: 1 }] })
        .expect(200);
      expect(res.body.items[0]).toMatchObject({
        productName: 'Pizza napolitana',
        unitPrice: 8990,
        optionsPrice: 2800,
        quantity: 2,
        lineTotal: 23580,
        notes: 'Bien cocida',
        modifiers: [
          { optionId: grande, groupName: 'Tamaño', optionName: 'Grande', priceDelta: 2000 },
          { optionId: queso, groupName: 'Agregados', optionName: 'Extra queso', priceDelta: 800 },
        ],
      });
      expect(res.body).toMatchObject({ subtotal: 25080, total: 25080 });
    });

    it('usa el precio de la sucursal cuando tiene uno propio', async () => {
      const res = await http()
        .post(`${orders(centro)}/quote`)
        .set('Cookie', waiterA)
        .send({ items: [{ productId: pizza, quantity: 1, optionIds: [mediana] }] })
        .expect(200);
      expect(res.body).toMatchObject({ total: 9490, items: [{ unitPrice: 9490 }] });
    });

    it('rechaza lo que no cumple las reglas del catálogo', async () => {
      const cases: [string, Item[], string][] = [
        ['falta el tamaño', [{ productId: pizza, quantity: 1 }], 'INVALID_SELECTION'],
        ['dos tamaños', [{ productId: pizza, quantity: 1, optionIds: [mediana, grande] }], 'INVALID_SELECTION'],
        ['tres agregados (máximo 2)', [{ productId: pizza, quantity: 1, optionIds: [mediana, queso, aceitunas, jamon] }], 'INVALID_SELECTION'],
        ['opción de otro producto', [{ productId: bebida, quantity: 1, optionIds: [queso] }], 'INVALID_OPTION'],
        ['opción archivada', [{ productId: pizza, quantity: 1, optionIds: [mediana, champinon] }], 'OPTION_UNAVAILABLE'],
        ['producto archivado', [{ productId: archivado, quantity: 1 }], 'PRODUCT_UNAVAILABLE'],
        ['producto de otro local', [{ productId: productOfB, quantity: 1 }], 'INVALID_PRODUCT'],
      ];
      for (const [label, items, code] of cases) {
        const res = await http().post(`${orders(principal)}/quote`).set('Cookie', waiterA).send({ items });
        expect({ label, status: res.status, code: res.body.code }).toEqual({ label, status: 400, code });
      }

      // Agotados de la sucursal Centro.
      const soldOut = await http().post(`${orders(centro)}/quote`).set('Cookie', waiterA).send({ items: [{ productId: bebida, quantity: 1 }] });
      expect(soldOut.body.code).toBe('PRODUCT_SOLD_OUT');
      const noOlives = await http()
        .post(`${orders(centro)}/quote`)
        .set('Cookie', waiterA)
        .send({ items: [{ productId: pizza, quantity: 1, optionIds: [mediana, aceitunas] }] });
      expect(noOlives.body.code).toBe('OPTION_UNAVAILABLE');

      // El cliente no puede imponer precios: los campos desconocidos se ignoran.
      const res = await http()
        .post(`${orders(principal)}/quote`)
        .set('Cookie', waiterA)
        .send({ items: [{ productId: bebida, quantity: 1, unitPrice: 1 }], total: 1 })
        .expect(200);
      expect(res.body.total).toBe(1500);
    });
  });

  describe('Creación', () => {
    it('exige Idempotency-Key, numera por día y guarda una copia de nombres y precios', async () => {
      const body = { type: 'DINE_IN', tableLabel: 'Mesa 4', items: [pizzaGrandeConQueso()] };
      const missing = await http().post(orders(principal)).set('Cookie', waiterA).send(body);
      expect(missing.status).toBe(400);
      expect(missing.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

      const first = await http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', idem()).send(body).expect(201);
      expect(first.body).toMatchObject({
        branchId: principal,
        number: 1,
        type: 'DINE_IN',
        status: 'RECEIVED',
        tableLabel: 'Mesa 4',
        subtotal: 23580,
        total: 23580,
        createdBy: { name: 'waiter' },
        items: [{ productName: 'Pizza napolitana', unitPrice: 8990, optionsPrice: 2800, quantity: 2, lineTotal: 23580 }],
      });
      expect(first.body.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const second = await http()
        .post(orders(principal))
        .set('Cookie', waiterA)
        .set('Idempotency-Key', idem())
        .send({ type: 'TAKEAWAY', contactName: 'Ana', items: [{ productId: bebida, quantity: 3 }] })
        .expect(201);
      expect(second.body).toMatchObject({ number: 2, total: 4500, contactName: 'Ana' });

      // La numeración es por sucursal: Centro parte en 1.
      const centroFirst = await http()
        .post(orders(centro))
        .set('Cookie', waiterA)
        .set('Idempotency-Key', idem())
        .send({ type: 'TAKEAWAY', items: [{ productId: pizza, quantity: 1, optionIds: [mediana] }] })
        .expect(201);
      expect(centroFirst.body).toMatchObject({ number: 1, total: 9490 });

      // Editar el catálogo después no cambia el pedido.
      await prisma.product.update({ where: { id: pizza }, data: { name: 'Pizza renombrada', price: 99990 } });
      const detail = await http().get(`${orders(principal)}/${first.body.id}`).set('Cookie', waiterA).expect(200);
      expect(detail.body.items[0]).toMatchObject({ productName: 'Pizza napolitana', unitPrice: 8990 });
      await prisma.product.update({ where: { id: pizza }, data: { name: 'Pizza napolitana', price: 8990 } });
    });

    it('un reintento con la misma clave devuelve el mismo pedido; con otro contenido, 422', async () => {
      const key = idem();
      const body = { type: 'TAKEAWAY', items: [{ productId: bebida, quantity: 1 }] };
      const first = await http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', key).send(body).expect(201);
      const retry = await http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', key).send(body).expect(201);
      expect(retry.body).toMatchObject({ id: first.body.id, number: first.body.number });

      const reused = await http()
        .post(orders(principal))
        .set('Cookie', waiterA)
        .set('Idempotency-Key', key)
        .send({ ...body, items: [{ productId: bebida, quantity: 2 }] });
      expect(reused.status).toBe(422);
      expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

      // Tres envíos simultáneos con la misma clave crean un solo pedido.
      const sameKey = idem();
      const results = await Promise.all(
        [1, 2, 3].map(() => http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', sameKey).send(body)),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await prisma.order.count({ where: { organizationId: orgA, idempotencyKey: sameKey } })).toBe(1);
    });

    it('pedidos simultáneos reciben números distintos y correlativos', async () => {
      const body = { type: 'TAKEAWAY', items: [{ productId: bebida, quantity: 1 }] };
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map(() => http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', idem()).send(body)),
      );
      const numbers = results.map((r) => r.body.number as number).sort((a, b) => a - b);
      expect(new Set(numbers).size).toBe(5);
      expect(numbers.at(-1)! - numbers[0]).toBe(4);
    });

    it('una sucursal en pausa no recibe pedidos, pero un reintento sí devuelve el pedido ya creado', async () => {
      const key = idem();
      const body = { type: 'TAKEAWAY', items: [{ productId: bebida, quantity: 1 }] };
      await http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', key).send(body).expect(201);

      await prisma.branch.update({ where: { id: principal }, data: { acceptingOrders: false } });
      const paused = await http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', idem()).send(body);
      expect(paused.status).toBe(409);
      expect(paused.body.code).toBe('BRANCH_NOT_ACCEPTING_ORDERS');
      await http().post(orders(principal)).set('Cookie', waiterA).set('Idempotency-Key', key).send(body).expect(201);
      await prisma.branch.update({ where: { id: principal }, data: { acceptingOrders: true } });
    });
  });

  describe('Consulta y permisos', () => {
    it('lista con filtros y paginación', async () => {
      const page = await http().get(orders(principal)).query({ limit: 2 }).set('Cookie', cookA).expect(200);
      expect(page.body.items).toHaveLength(2);
      expect(page.body.nextCursor).toEqual(expect.any(String));
      expect(page.body.items[0].number).toBeGreaterThan(page.body.items[1].number);

      const next = await http()
        .get(orders(principal))
        .query({ limit: 2, before: page.body.nextCursor })
        .set('Cookie', cookA)
        .expect(200);
      expect(next.body.items[0].id).not.toBe(page.body.items[1].id);

      const today = page.body.items[0].businessDate as string;
      const byDate = await http().get(orders(principal)).query({ date: today, status: 'RECEIVED' }).set('Cookie', cookA).expect(200);
      expect(byDate.body.items.length).toBeGreaterThan(0);
      const otherDay = await http().get(orders(principal)).query({ date: '2000-01-01' }).set('Cookie', cookA).expect(200);
      expect(otherDay.body.items).toEqual([]);
    });

    it('filtra por varios estados y por estado de pago, en la base de datos', async () => {
      const all = await http().get(orders(principal)).query({ limit: 100 }).set('Cookie', cookA).expect(200);
      const [partial, paid, unpaid, preparing] = all.body.items as { id: string; total: number }[];
      // Pagos simulados directo en la columna: aquí se prueba el filtro, no el flujo de cobro.
      await prisma.order.update({ where: { id: partial.id }, data: { paidAmount: 1 } });
      await prisma.order.update({ where: { id: paid.id }, data: { paidAmount: paid.total } });
      await prisma.order.update({ where: { id: preparing.id }, data: { status: 'PREPARING' } });

      const ids = async (query: Record<string, string>) => {
        const res = await http().get(orders(principal)).query({ limit: 100, ...query }).set('Cookie', cookA).expect(200);
        return (res.body.items as { id: string; paymentStatus: string }[]).map((item) => item.id);
      };
      expect(await ids({ payment: 'PARTIAL' })).toEqual([partial.id]);
      expect(await ids({ payment: 'PAID' })).toEqual([paid.id]);
      const unpaidIds = await ids({ payment: 'UNPAID' });
      expect(unpaidIds).toContain(unpaid.id);
      expect(unpaidIds).not.toContain(partial.id);
      expect(unpaidIds).not.toContain(paid.id);

      expect(await ids({ status: 'PREPARING' })).toEqual([preparing.id]);
      const active = await ids({ status: 'RECEIVED, PREPARING,READY' });
      expect(active).toHaveLength(all.body.items.length);
      expect(await ids({ status: 'PREPARING', payment: 'PAID' })).toEqual([]);

      await http().get(orders(principal)).query({ status: 'RECEIVED,LISTO' }).set('Cookie', cookA).expect(400);
      await http().get(orders(principal)).query({ payment: 'DEBE' }).set('Cookie', cookA).expect(400);

      // Se deja todo como estaba para las demás pruebas.
      await prisma.order.updateMany({ where: { id: { in: [partial.id, paid.id] } }, data: { paidAmount: 0 } });
      await prisma.order.update({ where: { id: preparing.id }, data: { status: 'RECEIVED' } });
    });

    it('include=items trae lo que la cocina prepara (productos, opciones y notas), sin precios', async () => {
      type KitchenOrder = {
        id: string;
        itemCount: number;
        notes: string | null;
        items: { productName: string; quantity: number; notes: string | null; modifiers: { optionName: string }[] }[];
      };
      const res = await http().get(orders(principal)).query({ limit: 100, include: 'items' }).set('Cookie', cookA).expect(200);
      const list = res.body.items as KitchenOrder[];
      expect(list.length).toBeGreaterThan(0);
      expect(JSON.stringify(res.body)).not.toMatch(/unitPrice|lineTotal|priceDelta/);

      let modifiersSeen = 0;
      for (const order of list) {
        expect(order.items).toHaveLength(order.itemCount);
        const detail = await http().get(`${orders(principal)}/${order.id}`).set('Cookie', cookA).expect(200);
        expect(order.notes).toBe(detail.body.notes);
        expect(
          order.items.map((item) => [item.productName, item.quantity, item.notes, item.modifiers.map((m) => m.optionName)]),
        ).toEqual(
          (detail.body.items as KitchenOrder['items']).map((item) => [
            item.productName,
            item.quantity,
            item.notes,
            item.modifiers.map((m) => m.optionName),
          ]),
        );
        modifiersSeen += order.items.reduce((sum, item) => sum + item.modifiers.length, 0);
      }
      expect(modifiersSeen).toBeGreaterThan(0); // Hay pedidos con opciones en las pruebas anteriores.

      const plain = await http().get(orders(principal)).query({ limit: 1 }).set('Cookie', cookA).expect(200);
      expect(plain.body.items[0]).not.toHaveProperty('items');
      await http().get(orders(principal)).query({ include: 'payments' }).set('Cookie', cookA).expect(400);
    });

    it('Cocina ve pedidos pero no los toma; cada quien solo ve sus sucursales; otro local, nada', async () => {
      const body = { type: 'TAKEAWAY', items: [{ productId: bebida, quantity: 1 }] };
      const denied = await http().post(orders(principal)).set('Cookie', cookA).set('Idempotency-Key', idem()).send(body);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('PERMISSION_DENIED');

      await http().get(orders(principal)).set('Cookie', centroWaiter).expect(404);
      await http().get(orders(centro)).set('Cookie', centroWaiter).expect(200);

      const one = (await http().get(orders(principal)).query({ limit: 1 }).set('Cookie', ownerA)).body.items[0].id as string;
      await http().get(`${orders(centro)}/${one}`).set('Cookie', ownerA).expect(404); // Pedido de otra sucursal.
      await http().get(orders(principal, orgB)).set('Cookie', ownerB).expect(404);
      const branchB = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } })).id;
      await http().get(`${orders(branchB, orgB)}/${one}`).set('Cookie', ownerB).expect(404);
    });
  });

  describe('Catálogo vendido', () => {
    it('un producto u opción ya vendidos no se borran: se archivan', async () => {
      const product = await http().delete(`${catalog()}/products/${pizza}`).set('Cookie', ownerA);
      expect(product.status).toBe(409);
      expect(product.body.code).toBe('CATALOG_ITEM_IN_USE');

      const option = await http().delete(`${catalog()}/modifier-groups/${extrasGroup}/options/${queso}`).set('Cookie', ownerA);
      expect(option.status).toBe(409);
      expect(option.body.code).toBe('CATALOG_ITEM_IN_USE');

      // Un grupo sin productos, pero con opciones vendidas, tampoco se borra.
      await prisma.productModifierGroup.deleteMany({ where: { groupId: sizeGroup } });
      const group = await http().delete(`${catalog()}/modifier-groups/${sizeGroup}`).set('Cookie', ownerA);
      expect(group.status).toBe(409);
      expect(group.body.code).toBe('CATALOG_ITEM_IN_USE');

      await http().patch(`${catalog()}/products/${pizza}`).set('Cookie', ownerA).send({ isActive: false }).expect(200);
    });
  });
});
