import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { DEFAULT_ROLE_TEMPLATES, buildDefaultRoles } from './../src/access-control/role-templates.js';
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
    const byOrg = { organizationId: { in: created.orgIds } };
    await prisma.membership.deleteMany({ where: { OR: [byOrg, { userId: { in: created.userIds } }] } });
    await prisma.role.deleteMany({ where: byOrg });
    await prisma.paymentMethod.deleteMany({ where: { organizationId: { in: created.orgIds } } });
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

  function createRole(organizationId: string, name: string) {
    return prisma.role.create({ data: { organizationId, name, permissions: [] } });
  }

  it('crea organización, rol, usuario y membresía con valores por defecto', async () => {
    const org = await createOrg(`org-${suffix}`);
    const role = await createRole(org.id, 'Sushiman');
    const user = await createUser(`user-${suffix}@test.local`);
    const membership = await prisma.membership.create({
      data: { organizationId: org.id, userId: user.id, roleId: role.id },
    });

    expect(org.status).toBe('ACTIVE');
    expect(user.isActive).toBe(true);
    expect(role.isSystem).toBe(false);
    expect(membership.roleId).toBe(role.id);
    expect(org.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('crea los roles iniciales de un local con un único rol de sistema', async () => {
    const org = await createOrg(`defaults-${suffix}`);
    await prisma.role.createMany({ data: buildDefaultRoles(org.id) });

    const roles = await prisma.role.findMany({ where: { organizationId: org.id } });
    expect(roles).toHaveLength(DEFAULT_ROLE_TEMPLATES.length);
    expect(roles.filter((r) => r.isSystem).map((r) => r.name)).toEqual(['Dueño']);
  });

  it('un usuario puede pertenecer a varias organizaciones con distinto rol', async () => {
    const orgA = await createOrg(`multi-a-${suffix}`);
    const orgB = await createOrg(`multi-b-${suffix}`);
    const roleA = await createRole(orgA.id, 'Barista');
    const roleB = await createRole(orgB.id, 'Pizzero');
    const user = await createUser(`multi-${suffix}@test.local`);
    await prisma.membership.create({ data: { organizationId: orgA.id, userId: user.id, roleId: roleA.id } });
    await prisma.membership.create({ data: { organizationId: orgB.id, userId: user.id, roleId: roleB.id } });

    const memberships = await prisma.membership.findMany({
      where: { userId: user.id },
      include: { role: true },
    });
    expect(memberships.map((m) => m.role.name).sort((a, b) => a.localeCompare(b))).toEqual([
      'Barista',
      'Pizzero',
    ]);
  });

  it('no permite asignar a un usuario un rol de otra organización', async () => {
    const orgA = await createOrg(`isolation-a-${suffix}`);
    const orgB = await createOrg(`isolation-b-${suffix}`);
    const roleOfB = await createRole(orgB.id, 'Rol de B');
    const user = await createUser(`isolation-${suffix}@test.local`);

    await expect(
      prisma.membership.create({ data: { organizationId: orgA.id, userId: user.id, roleId: roleOfB.id } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('no permite dos roles con el mismo nombre en un local, pero sí en locales distintos', async () => {
    const orgA = await createOrg(`role-name-a-${suffix}`);
    const orgB = await createOrg(`role-name-b-${suffix}`);
    await createRole(orgA.id, 'Cajero');

    await expect(createRole(orgA.id, 'Cajero')).rejects.toMatchObject({ code: 'P2002' });
    await expect(createRole(orgB.id, 'Cajero')).resolves.toMatchObject({ name: 'Cajero' });
  });

  it('no permite eliminar un rol asignado a algún miembro', async () => {
    const org = await createOrg(`role-in-use-${suffix}`);
    const role = await createRole(org.id, 'En uso');
    const user = await createUser(`role-in-use-${suffix}@test.local`);
    await prisma.membership.create({ data: { organizationId: org.id, userId: user.id, roleId: role.id } });

    await expect(prisma.role.delete({ where: { id: role.id } })).rejects.toMatchObject({ code: 'P2003' });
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
    const roleA = await createRole(org.id, 'Mesero');
    const roleB = await createRole(org.id, 'Cocina');
    const user = await createUser(`dup-member-${suffix}@test.local`);
    await prisma.membership.create({ data: { organizationId: org.id, userId: user.id, roleId: roleA.id } });
    await expect(
      prisma.membership.create({ data: { organizationId: org.id, userId: user.id, roleId: roleB.id } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('no permite borrar una organización que tiene datos asociados (onDelete: Restrict)', async () => {
    const org = await createOrg(`restrict-${suffix}`);
    await createRole(org.id, 'Encargado');
    await expect(prisma.organization.delete({ where: { id: org.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
  });
});
