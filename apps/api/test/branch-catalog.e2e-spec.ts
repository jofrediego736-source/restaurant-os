import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

type Row = { productId?: string; optionId?: string; price?: number; branchPrice?: number | null; isAvailable: boolean };

// Catálogo por sucursal (precio propio y agotados) contra PostgreSQL real.
describe('Catálogo por sucursal (e2e)', () => {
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
  let cookA: string; // Cocina, asignada solo a la sucursal Centro: puede marcar agotados ahí.
  let waiterA: string; // Mesero: sin permisos de catálogo.
  let mainBranch: string; // "Principal"
  let centro: string;
  let productId: string;
  let optionId: string;

  const url = (branchId: string, org = orgA) => `/orgs/${org}/branches/${branchId}/catalog`;
  const productOf = (body: { products: Row[] }) => body.products.find((p) => p.productId === productId);
  const optionOf = (body: { options: Row[] }) => body.options.find((o) => o.optionId === optionId);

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

  /** Miembro con un rol de las plantillas, opcionalmente restringido a algunas sucursales. */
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

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('branch-cat-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('branch-cat-b'));
    mainBranch = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;
    const created = await http().post(`/orgs/${orgA}/branches`).set('Cookie', ownerA).send({ name: 'Centro' }).expect(201);
    centro = created.body.id as string;

    const category = await http().post(`/orgs/${orgA}/catalog/categories`).set('Cookie', ownerA).send({ name: 'Rolls' }).expect(201);
    const product = await http()
      .post(`/orgs/${orgA}/catalog/products`)
      .set('Cookie', ownerA)
      .send({ categoryId: category.body.id, name: 'Roll Palta', price: 5990 })
      .expect(201);
    productId = product.body.id as string;
    const group = await http().post(`/orgs/${orgA}/catalog/modifier-groups`).set('Cookie', ownerA).send({ name: 'Agregados' }).expect(201);
    const withOption = await http()
      .post(`/orgs/${orgA}/catalog/modifier-groups/${group.body.id}/options`)
      .set('Cookie', ownerA)
      .send({ name: 'Extra palta', priceDelta: 900 })
      .expect(201);
    optionId = withOption.body.options[0].id as string;

    cookA = await addMember(orgA, 'cook', 'Cocina', [centro]);
    waiterA = await addMember(orgA, 'waiter', 'Mesero');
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

  it('sin ajustes, cada sucursal usa el precio base y todo está disponible', async () => {
    const res = await http().get(url(mainBranch)).set('Cookie', ownerA).expect(200);
    expect(productOf(res.body)).toMatchObject({ basePrice: 5990, branchPrice: null, price: 5990, isAvailable: true });
    expect(optionOf(res.body)).toMatchObject({ isAvailable: true });
  });

  it('el precio propio de una sucursal no afecta a las demás, y null vuelve al precio base', async () => {
    const res = await http().patch(`${url(centro)}/products/${productId}`).set('Cookie', ownerA).send({ price: 6490 }).expect(200);
    expect(productOf(res.body)).toMatchObject({ basePrice: 5990, branchPrice: 6490, price: 6490 });

    const main = await http().get(url(mainBranch)).set('Cookie', ownerA).expect(200);
    expect(productOf(main.body)).toMatchObject({ price: 5990, branchPrice: null });

    await http().patch(`${url(centro)}/products/${productId}`).set('Cookie', ownerA).send({ price: 10.5 }).expect(400);

    const reset = await http().patch(`${url(centro)}/products/${productId}`).set('Cookie', ownerA).send({ price: null }).expect(200);
    expect(productOf(reset.body)).toMatchObject({ branchPrice: null, price: 5990 });

    const entries = await prisma.auditLog.findMany({
      where: { organizationId: orgA, action: 'branch_product.updated', entityId: productId },
      orderBy: { id: 'asc' },
      select: { changes: true },
    });
    expect(entries.map((e) => e.changes)).toEqual([
      { before: { branchId: centro, price: null, isAvailable: true }, after: { branchId: centro, price: 6490, isAvailable: true } },
      { before: { branchId: centro, price: 6490, isAvailable: true }, after: { branchId: centro, price: null, isAvailable: true } },
    ]);
  });

  it('Cocina marca agotados en su sucursal, pero no cambia precios ni toca otras sucursales', async () => {
    const soldOut = await http()
      .patch(`${url(centro)}/products/${productId}`)
      .set('Cookie', cookA)
      .send({ isAvailable: false })
      .expect(200);
    expect(productOf(soldOut.body)).toMatchObject({ isAvailable: false });

    const optionOut = await http()
      .patch(`${url(centro)}/options/${optionId}`)
      .set('Cookie', cookA)
      .send({ isAvailable: false })
      .expect(200);
    expect(optionOf(optionOut.body)).toMatchObject({ isAvailable: false });

    // La sucursal Principal no cambia.
    const main = await http().get(url(mainBranch)).set('Cookie', ownerA).expect(200);
    expect(productOf(main.body)).toMatchObject({ isAvailable: true });
    expect(optionOf(main.body)).toMatchObject({ isAvailable: true });

    const price = await http().patch(`${url(centro)}/products/${productId}`).set('Cookie', cookA).send({ price: 1 });
    expect(price.status).toBe(403);
    expect(price.body.code).toBe('PERMISSION_DENIED');

    // A una sucursal no asignada responde 404, sin revelar que existe.
    await http().get(url(mainBranch)).set('Cookie', cookA).expect(404);
    await http().patch(`${url(mainBranch)}/products/${productId}`).set('Cookie', cookA).send({ isAvailable: false }).expect(404);

    await http().patch(`${url(centro)}/products/${productId}`).set('Cookie', cookA).send({ isAvailable: true }).expect(200);
  });

  it('un rol sin permisos de catálogo solo consulta', async () => {
    await http().get(url(centro)).set('Cookie', waiterA).expect(200);
    const res = await http().patch(`${url(centro)}/options/${optionId}`).set('Cookie', waiterA).send({ isAvailable: true });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('otro local no ve ni ajusta productos, opciones ni sucursales ajenas', async () => {
    const branchB = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } })).id;
    // Producto de A a través de una sucursal de B.
    await http().patch(`${url(branchB, orgB)}/products/${productId}`).set('Cookie', ownerB).send({ isAvailable: false }).expect(404);
    await http().patch(`${url(branchB, orgB)}/options/${optionId}`).set('Cookie', ownerB).send({ isAvailable: false }).expect(404);
    // Sucursal de A bajo el local B.
    await http().get(url(centro, orgB)).set('Cookie', ownerB).expect(404);
    const listB = await http().get(url(branchB, orgB)).set('Cookie', ownerB).expect(200);
    expect(listB.body).toMatchObject({ products: [], options: [] });
  });

  it('valida los cuerpos de las peticiones', async () => {
    await http().patch(`${url(centro)}/products/${productId}`).set('Cookie', ownerA).send({}).expect(400);
    await http().patch(`${url(centro)}/options/${optionId}`).set('Cookie', ownerA).send({}).expect(400);
    await http().patch(`${url(centro)}/products/no-es-uuid`).set('Cookie', ownerA).send({ isAvailable: true }).expect(404);
  });
});
