import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Catálogo (categorías, productos, grupos de opciones) contra PostgreSQL real:
// permisos, aislamiento entre locales, reglas de negocio y auditoría.
describe('Catálogo (e2e)', () => {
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
  let managerA: string; // Encargado: tiene catalog.manage.
  let cashierA: string; // Cajero: solo consulta.

  const base = (org: string) => `/orgs/${org}/catalog`;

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

  /** Crea un miembro con un rol de las plantillas iniciales e inicia su sesión. */
  async function addMember(orgId: string, label: string, roleName: string): Promise<string> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    await prisma.membership.create({ data: { organizationId: orgId, userId: user.id, roleId: role.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  async function createCategory(name: string, cookie = ownerA, org = orgA): Promise<string> {
    const res = await http().post(`${base(org)}/categories`).set('Cookie', cookie).send({ name }).expect(201);
    return res.body.id as string;
  }

  async function createProduct(categoryId: string, name: string, price = 4990): Promise<string> {
    const res = await http()
      .post(`${base(orgA)}/products`)
      .set('Cookie', ownerA)
      .send({ categoryId, name, price })
      .expect(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('catalog-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('catalog-b'));
    managerA = await addMember(orgA, 'manager', 'Encargado');
    cashierA = await addMember(orgA, 'cashier', 'Cajero');
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB].filter(Boolean);
    const byOrg = { organizationId: { in: orgIds } };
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

  describe('Permisos y aislamiento', () => {
    it('todo el personal consulta el catálogo; solo quien tiene catalog.manage lo edita', async () => {
      await http().get(`${base(orgA)}/categories`).set('Cookie', cashierA).expect(200);
      await http().get(`${base(orgA)}/products`).set('Cookie', cashierA).expect(200);
      await http().get(`${base(orgA)}/modifier-groups`).set('Cookie', cashierA).expect(200);

      const denied = await http().post(`${base(orgA)}/categories`).set('Cookie', cashierA).send({ name: 'Postres' });
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('PERMISSION_DENIED');

      // El Encargado puede editar el catálogo con su rol inicial.
      await createCategory('Bebidas encargado', managerA);
    });

    it('otro local no ve ni toca el catálogo ajeno', async () => {
      const categoryId = await createCategory('Solo del local A');
      const productId = await createProduct(categoryId, 'Producto de A');

      await http().get(`${base(orgB)}/categories/${categoryId}`).set('Cookie', ownerB).expect(404);
      await http().get(`${base(orgB)}/products/${productId}`).set('Cookie', ownerB).expect(404);
      await http().patch(`${base(orgB)}/products/${productId}`).set('Cookie', ownerB).send({ price: 1 }).expect(404);
      await http().get(`${base(orgA)}/categories`).set('Cookie', ownerB).expect(404); // No es miembro de A.
      const listB = await http().get(`${base(orgB)}/categories`).set('Cookie', ownerB).expect(200);
      expect(listB.body).toEqual([]);

      // Un producto del local B no puede usar una categoría del local A.
      const intrusion = await http()
        .post(`${base(orgB)}/products`)
        .set('Cookie', ownerB)
        .send({ categoryId, name: 'Intruso', price: 1000 });
      expect(intrusion.status).toBe(400);
      expect(intrusion.body.code).toBe('INVALID_CATEGORY');
    });
  });

  describe('Categorías', () => {
    it('crea al final, rechaza nombres repetidos sin importar mayúsculas, archiva y audita', async () => {
      const rolls = await createCategory('Rolls');
      const res = await http().post(`${base(orgA)}/categories`).set('Cookie', ownerA).send({ name: 'Hand rolls' }).expect(201);
      expect(res.body).toMatchObject({ name: 'Hand rolls', isActive: true, productCount: 0, description: null });

      const duplicate = await http().post(`${base(orgA)}/categories`).set('Cookie', ownerA).send({ name: '  ROLLS ' });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.code).toBe('CATEGORY_NAME_TAKEN');

      // Cambiar solo las mayúsculas del propio nombre está permitido.
      await http().patch(`${base(orgA)}/categories/${rolls}`).set('Cookie', ownerA).send({ name: 'ROLLS' }).expect(200);

      const archived = await http()
        .patch(`${base(orgA)}/categories/${rolls}`)
        .set('Cookie', ownerA)
        .send({ isActive: false, description: '' })
        .expect(200);
      expect(archived.body).toMatchObject({ isActive: false, description: null });

      const entry = await prisma.auditLog.findFirst({
        where: { organizationId: orgA, action: 'category.updated', entityId: rolls },
        orderBy: { id: 'desc' },
      });
      expect(entry?.changes).toMatchObject({ before: { isActive: true }, after: { isActive: false } });
    });

    it('reordena con la lista completa; una lista incompleta se rechaza', async () => {
      const current = await http().get(`${base(orgA)}/categories`).set('Cookie', ownerA).expect(200);
      const ids = (current.body as { id: string }[]).map((c) => c.id);
      const reversed = [...ids].reverse();

      const res = await http().put(`${base(orgA)}/categories/order`).set('Cookie', ownerA).send({ ids: reversed }).expect(200);
      expect((res.body as { id: string }[]).map((c) => c.id)).toEqual(reversed);

      const partial = await http().put(`${base(orgA)}/categories/order`).set('Cookie', ownerA).send({ ids: reversed.slice(1) });
      expect(partial.status).toBe(400);
      expect(partial.body.code).toBe('REORDER_MISMATCH');
    });

    it('solo borra categorías vacías', async () => {
      const full = await createCategory('Con productos');
      await createProduct(full, 'Algo');
      const blocked = await http().delete(`${base(orgA)}/categories/${full}`).set('Cookie', ownerA);
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('CATEGORY_NOT_EMPTY');

      const empty = await createCategory('Vacía');
      await http().delete(`${base(orgA)}/categories/${empty}`).set('Cookie', ownerA).expect(204);
      await http().get(`${base(orgA)}/categories/${empty}`).set('Cookie', ownerA).expect(404);
    });
  });

  describe('Productos', () => {
    it('valida el precio, el nombre por categoría y el SKU', async () => {
      const sushi = await createCategory('Sushi');
      const promos = await createCategory('Promociones');

      const created = await http()
        .post(`${base(orgA)}/products`)
        .set('Cookie', ownerA)
        .send({ categoryId: sushi, name: 'Roll Acevichado', price: 6990, sku: 'R-001', description: 'Salmón y palta' })
        .expect(201);
      expect(created.body).toMatchObject({
        categoryId: sushi,
        name: 'Roll Acevichado',
        price: 6990,
        sku: 'R-001',
        isActive: true,
        sortOrder: 0,
        modifierGroups: [],
      });

      await http().post(`${base(orgA)}/products`).set('Cookie', ownerA).send({ categoryId: sushi, name: 'X', price: 4990.5 }).expect(400);
      await http().post(`${base(orgA)}/products`).set('Cookie', ownerA).send({ categoryId: sushi, name: 'X', price: -10 }).expect(400);

      const sameName = await http()
        .post(`${base(orgA)}/products`)
        .set('Cookie', ownerA)
        .send({ categoryId: sushi, name: 'roll acevichado', price: 1000 });
      expect(sameName.status).toBe(409);
      expect(sameName.body.code).toBe('PRODUCT_NAME_TAKEN');
      // El mismo nombre en otra categoría sí se permite.
      await createProduct(promos, 'Roll Acevichado', 5990);

      const sameSku = await http()
        .post(`${base(orgA)}/products`)
        .set('Cookie', ownerA)
        .send({ categoryId: promos, name: 'Otro', price: 1000, sku: 'R-001' });
      expect(sameSku.status).toBe(409);
      expect(sameSku.body.code).toBe('SKU_TAKEN');
    });

    it('se mueve de categoría quedando al final, se archiva y se borra', async () => {
      const from = await createCategory('Origen');
      const to = await createCategory('Destino');
      await createProduct(to, 'Ya estaba');
      const productId = await createProduct(from, 'Viajero');

      const moved = await http()
        .patch(`${base(orgA)}/products/${productId}`)
        .set('Cookie', ownerA)
        .send({ categoryId: to, price: 7500 })
        .expect(200);
      expect(moved.body).toMatchObject({ categoryId: to, price: 7500, sortOrder: 1 });

      const list = await http().get(`${base(orgA)}/products`).query({ categoryId: to }).set('Cookie', ownerA).expect(200);
      expect((list.body as { name: string }[]).map((p) => p.name)).toEqual(['Ya estaba', 'Viajero']);

      await http().patch(`${base(orgA)}/products/${productId}`).set('Cookie', ownerA).send({ isActive: false }).expect(200);
      await http().delete(`${base(orgA)}/products/${productId}`).set('Cookie', ownerA).expect(204);
      await http().get(`${base(orgA)}/products/${productId}`).set('Cookie', ownerA).expect(404);

      const audit = await prisma.auditLog.findMany({
        where: { organizationId: orgA, entityId: productId },
        orderBy: { id: 'asc' },
        select: { action: true },
      });
      expect(audit.map((a) => a.action)).toEqual(['product.created', 'product.updated', 'product.updated', 'product.deleted']);
    });

    it('reordena los productos de una categoría', async () => {
      const category = await createCategory('Para ordenar');
      const first = await createProduct(category, 'Primero');
      const second = await createProduct(category, 'Segundo');
      const res = await http()
        .put(`${base(orgA)}/categories/${category}/products/order`)
        .set('Cookie', ownerA)
        .send({ ids: [second, first] })
        .expect(200);
      expect((res.body as { id: string }[]).map((p) => p.id)).toEqual([second, first]);
    });
  });

  describe('Grupos de opciones', () => {
    it('arma un tamaño obligatorio, lo asigna a un producto y respeta sus reglas', async () => {
      const group = await http()
        .post(`${base(orgA)}/modifier-groups`)
        .set('Cookie', ownerA)
        .send({ name: 'Tamaño', minSelect: 1, maxSelect: 1 })
        .expect(201);
      const groupId = group.body.id as string;

      await http().post(`${base(orgA)}/modifier-groups`).set('Cookie', ownerA).send({ name: 'Mal', minSelect: 2, maxSelect: 1 }).expect(400);
      const range = await http().patch(`${base(orgA)}/modifier-groups/${groupId}`).set('Cookie', ownerA).send({ minSelect: 2 });
      expect(range.status).toBe(400);
      expect(range.body.code).toBe('INVALID_SELECTION_RANGE');

      await http().post(`${base(orgA)}/modifier-groups/${groupId}/options`).set('Cookie', ownerA).send({ name: 'Mediano' }).expect(201);
      const withLarge = await http()
        .post(`${base(orgA)}/modifier-groups/${groupId}/options`)
        .set('Cookie', ownerA)
        .send({ name: 'Grande', priceDelta: 1500 })
        .expect(201);
      expect(withLarge.body.options).toEqual([
        expect.objectContaining({ name: 'Mediano', priceDelta: 0, sortOrder: 0, isActive: true }),
        expect.objectContaining({ name: 'Grande', priceDelta: 1500, sortOrder: 1 }),
      ]);
      const duplicate = await http()
        .post(`${base(orgA)}/modifier-groups/${groupId}/options`)
        .set('Cookie', ownerA)
        .send({ name: 'GRANDE' });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.code).toBe('OPTION_NAME_TAKEN');

      const [mediano, grande] = (withLarge.body.options as { id: string }[]).map((o) => o.id);
      const reordered = await http()
        .put(`${base(orgA)}/modifier-groups/${groupId}/options/order`)
        .set('Cookie', ownerA)
        .send({ ids: [grande, mediano] })
        .expect(200);
      expect((reordered.body.options as { name: string }[]).map((o) => o.name)).toEqual(['Grande', 'Mediano']);

      const category = await createCategory('Pizzas');
      const productId = await createProduct(category, 'Pizza napolitana', 8990);
      const detail = await http()
        .put(`${base(orgA)}/products/${productId}/modifier-groups`)
        .set('Cookie', ownerA)
        .send({ groupIds: [groupId] })
        .expect(200);
      expect(detail.body.modifierGroups).toEqual([
        expect.objectContaining({
          id: groupId,
          name: 'Tamaño',
          minSelect: 1,
          maxSelect: 1,
          options: [expect.objectContaining({ name: 'Grande' }), expect.objectContaining({ name: 'Mediano' })],
        }),
      ]);

      // Un grupo en uso no se borra; tras quitarlo del producto, sí (y sus opciones con él).
      const inUse = await http().delete(`${base(orgA)}/modifier-groups/${groupId}`).set('Cookie', ownerA);
      expect(inUse.status).toBe(409);
      expect(inUse.body.code).toBe('MODIFIER_GROUP_IN_USE');
      await http().put(`${base(orgA)}/products/${productId}/modifier-groups`).set('Cookie', ownerA).send({ groupIds: [] }).expect(200);
      await http().delete(`${base(orgA)}/modifier-groups/${groupId}`).set('Cookie', ownerA).expect(204);
      expect(await prisma.modifierOption.count({ where: { groupId } })).toBe(0);
    });

    it('no se asigna un grupo de otro local', async () => {
      const foreign = await http()
        .post(`${base(orgB)}/modifier-groups`)
        .set('Cookie', ownerB)
        .send({ name: 'Grupo de B' })
        .expect(201);
      const category = await createCategory('Con grupo ajeno');
      const productId = await createProduct(category, 'Producto');
      const res = await http()
        .put(`${base(orgA)}/products/${productId}/modifier-groups`)
        .set('Cookie', ownerA)
        .send({ groupIds: [foreign.body.id] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_MODIFIER_GROUP');
      await http().get(`${base(orgA)}/modifier-groups/${foreign.body.id}`).set('Cookie', ownerA).expect(404);
    });

    it('archiva y borra opciones solo dentro de su grupo', async () => {
      const a = await http().post(`${base(orgA)}/modifier-groups`).set('Cookie', ownerA).send({ name: 'Agregados', maxSelect: 3 }).expect(201);
      const b = await http().post(`${base(orgA)}/modifier-groups`).set('Cookie', ownerA).send({ name: 'Salsas' }).expect(201);
      const withOption = await http()
        .post(`${base(orgA)}/modifier-groups/${a.body.id}/options`)
        .set('Cookie', ownerA)
        .send({ name: 'Extra queso', priceDelta: 800 })
        .expect(201);
      const optionId = withOption.body.options[0].id as string;

      // La opción del grupo A no se edita a través del grupo B.
      await http().patch(`${base(orgA)}/modifier-groups/${b.body.id}/options/${optionId}`).set('Cookie', ownerA).send({ isActive: false }).expect(404);

      const archived = await http()
        .patch(`${base(orgA)}/modifier-groups/${a.body.id}/options/${optionId}`)
        .set('Cookie', ownerA)
        .send({ isActive: false })
        .expect(200);
      expect(archived.body.options[0]).toMatchObject({ name: 'Extra queso', isActive: false });

      const removed = await http().delete(`${base(orgA)}/modifier-groups/${a.body.id}/options/${optionId}`).set('Cookie', ownerA).expect(200);
      expect(removed.body.options).toEqual([]);
    });
  });
});
