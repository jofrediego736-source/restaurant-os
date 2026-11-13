import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Verifica las restricciones del modelo multi-tenant contra PostgreSQL real.
// Requiere PostgreSQL en ejecución y las migraciones aplicadas.
// Los registros usan valores únicos y se eliminan al terminar.
describe('Modelo multi-tenant (e2e)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const created = { orgIds: [] as string[], userIds: [] as string[] };

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.membership.deleteMany({
      where: { OR: [{ organizationId: { in: created.orgIds } }, { userId: { in: created.userIds } }] },
    });
    await prisma.organization.deleteMany({ where: { id: { in: created.orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: created.userIds } } });
    await moduleRef.close();
  });

  async function createOrg(slug: string) {
    const org = await prisma.organization.create({ data: { name: `Test ${slug}`, slug } });
    created.orgIds.push(org.id);
    return org;
  }

  async function createUser(email: string) {
    const user = await prisma.user.create({
      data: { email, name: 'Usuario de prueba', passwordHash: 'not-a-real-hash' },
    });
    created.userIds.push(user.id);
    return user;
  }

  it('crea organización, usuario y membresía con valores por defecto', async () => {
    const org = await createOrg(`org-${suffix}`);
    const user = await createUser(`user-${suffix}@test.local`);
    const membership = await prisma.membership.create({
      data: { organizationId: org.id, userId: user.id, role: 'OWNER' },
    });

    expect(org.status).toBe('ACTIVE');
    expect(user.isActive).toBe(true);
    expect(membership.role).toBe('OWNER');
    expect(org.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('un usuario puede pertenecer a varias organizaciones con distinto rol', async () => {
    const orgA = await createOrg(`multi-a-${suffix}`);
    const orgB = await createOrg(`multi-b-${suffix}`);
    const user = await createUser(`multi-${suffix}@test.local`);
    await prisma.membership.create({ data: { organizationId: orgA.id, userId: user.id, role: 'ADMIN' } });
    await prisma.membership.create({ data: { organizationId: orgB.id, userId: user.id, role: 'CASHIER' } });

    const memberships = await prisma.membership.findMany({ where: { userId: user.id } });
    expect(memberships.map((m) => m.role).sort()).toEqual(['ADMIN', 'CASHIER']);
  });

  it('no permite dos usuarios con el mismo email', async () => {
    await createUser(`dup-${suffix}@test.local`);
    await expect(createUser(`dup-${suffix}@test.local`)).rejects.toMatchObject({ code: 'P2002' });
  });

  it('no permite dos organizaciones con el mismo slug', async () => {
    await createOrg(`dup-slug-${suffix}`);
    await expect(createOrg(`dup-slug-${suffix}`)).rejects.toMatchObject({ code: 'P2002' });
  });

  it('no permite repetir la membresía de un usuario en la misma organización', async () => {
    const org = await createOrg(`dup-member-${suffix}`);
    const user = await createUser(`dup-member-${suffix}@test.local`);
    await prisma.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'WAITER' } });
    await expect(
      prisma.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'KITCHEN' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('no permite borrar una organización que tiene membresías (onDelete: Restrict)', async () => {
    const org = await createOrg(`restrict-${suffix}`);
    const user = await createUser(`restrict-${suffix}@test.local`);
    await prisma.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'MANAGER' } });
    await expect(prisma.organization.delete({ where: { id: org.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
  });
});
