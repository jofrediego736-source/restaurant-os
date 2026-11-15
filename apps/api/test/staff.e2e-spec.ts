import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

type Member = { cookie: string; membershipId: string; userId: string };

// Roles editables y gestión de personal, con las reglas anti-escalada, contra PostgreSQL real.
describe('Roles y personal (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';
  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  let orgA: string;
  let orgB: string;
  let ownerA: Member;
  let ownerA2: Member;
  let adminA: Member;
  let cashierA: Member;
  let limitedA: Member;
  let ownerB: string;
  let mainBranchA: string;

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

  async function membershipOf(orgId: string, email: string) {
    return prisma.membership.findFirstOrThrow({ where: { organizationId: orgId, user: { email } } });
  }

  /** Crea un miembro del local directamente en la base de datos e inicia su sesión. */
  async function addMember(orgId: string, label: string, roleName: string): Promise<Member> {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    const membership = await prisma.membership.create({ data: { organizationId: orgId, userId: user.id, roleId: role.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return { cookie: sessionCookie(res), membershipId: membership.id, userId: user.id };
  }

  const roleIdOf = async (orgId: string, name: string) =>
    (await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name } })).id;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    const a = await signUp('staff-a');
    orgA = a.orgId;
    const ownerAMembership = await membershipOf(orgA, emailFor('staff-a'));
    ownerA = { cookie: a.cookie, membershipId: ownerAMembership.id, userId: ownerAMembership.userId };
    ({ orgId: orgB, cookie: ownerB } = await signUp('staff-b'));
    mainBranchA = (await prisma.branch.findFirstOrThrow({ where: { organizationId: orgA } })).id;

    await prisma.role.create({
      data: { organizationId: orgA, name: 'Gerente acotado', permissions: ['members.manage', 'roles.manage'] },
    });
    ownerA2 = await addMember(orgA, 'owner2', 'Dueño');
    adminA = await addMember(orgA, 'admin', 'Administrador');
    cashierA = await addMember(orgA, 'cashier', 'Cajero');
    limitedA = await addMember(orgA, 'limited', 'Gerente acotado');

    // El cajero de A también trabaja en el local B.
    await prisma.membership.create({
      data: { organizationId: orgB, userId: cashierA.userId, roleId: await roleIdOf(orgB, 'Cajero') },
    });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgIds = [orgA, orgB].filter(Boolean);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membershipBranch.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.membership.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.role.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.cashMovement.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.cashSession.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.cashRegister.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.branch.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.paymentMethod.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  describe('Roles', () => {
    it('cualquier miembro consulta el catálogo de permisos y los roles del local', async () => {
      const catalog = await http().get(`/orgs/${orgA}/permissions`).set('Cookie', cashierA.cookie).expect(200);
      expect(catalog.body).toContainEqual({ key: 'audit.view', description: expect.any(String) });

      const roles = await http().get(`/orgs/${orgA}/roles`).set('Cookie', cashierA.cookie).expect(200);
      const names = roles.body.map((r: { name: string }) => r.name);
      expect(names).toEqual(expect.arrayContaining(['Dueño', 'Cajero', 'Contabilidad', 'Gerente acotado']));
      expect(roles.body.find((r: { name: string }) => r.name === 'Cajero').memberCount).toBe(1);
    });

    it('el Dueño crea un rol propio; nombres repetidos y permisos desconocidos se rechazan', async () => {
      const res = await http()
        .post(`/orgs/${orgA}/roles`)
        .set('Cookie', ownerA.cookie)
        .send({ name: 'Sushiman', description: 'Barra de sushi', permissions: ['branches.manage'] })
        .expect(201);
      expect(res.body).toMatchObject({ name: 'Sushiman', isSystem: false, permissions: ['branches.manage'] });

      const dup = await http()
        .post(`/orgs/${orgA}/roles`)
        .set('Cookie', ownerA.cookie)
        .send({ name: 'Sushiman', permissions: [] })
        .expect(409);
      expect(dup.body.code).toBe('ROLE_NAME_TAKEN');
      await http()
        .post(`/orgs/${orgA}/roles`)
        .set('Cookie', ownerA.cookie)
        .send({ name: 'Otro', permissions: ['permiso.inventado'] })
        .expect(400);
    });

    it('un cajero no puede crear roles (403)', async () => {
      await http().post(`/orgs/${orgA}/roles`).set('Cookie', cashierA.cookie).send({ name: 'X', permissions: [] }).expect(403);
    });

    it('nadie puede otorgar permisos que no tiene', async () => {
      const denied = await http()
        .post(`/orgs/${orgA}/roles`)
        .set('Cookie', limitedA.cookie)
        .send({ name: 'Auditor', permissions: ['audit.view'] })
        .expect(403);
      expect(denied.body.code).toBe('PERMISSION_ESCALATION');
      await http()
        .post(`/orgs/${orgA}/roles`)
        .set('Cookie', limitedA.cookie)
        .send({ name: 'Ayudante de roles', permissions: ['roles.manage'] })
        .expect(201);
    });

    it('nadie puede modificar un rol con más permisos que los propios', async () => {
      const res = await http()
        .patch(`/orgs/${orgA}/roles/${await roleIdOf(orgA, 'Administrador')}`)
        .set('Cookie', limitedA.cookie)
        .send({ description: 'Cambiado' })
        .expect(403);
      expect(res.body.code).toBe('PERMISSION_ESCALATION');
    });

    it('el rol Dueño no se puede editar ni eliminar', async () => {
      const ownerRole = await roleIdOf(orgA, 'Dueño');
      const edit = await http().patch(`/orgs/${orgA}/roles/${ownerRole}`).set('Cookie', ownerA.cookie).send({ name: 'Jefe' });
      expect(edit.status).toBe(403);
      expect(edit.body.code).toBe('SYSTEM_ROLE_LOCKED');
      await http().delete(`/orgs/${orgA}/roles/${ownerRole}`).set('Cookie', ownerA.cookie).expect(403);
    });

    it('editar los permisos de un rol queda auditado con el antes y el después', async () => {
      const roleId = await roleIdOf(orgA, 'Sushiman');
      await http()
        .patch(`/orgs/${orgA}/roles/${roleId}`)
        .set('Cookie', ownerA.cookie)
        .send({ permissions: ['branches.manage', 'audit.view'] })
        .expect(200);
      const entry = await prisma.auditLog.findFirst({ where: { action: 'role.updated', entityId: roleId } });
      expect(entry?.changes).toEqual({
        before: { permissions: ['branches.manage'] },
        after: { permissions: ['branches.manage', 'audit.view'] },
      });
    });

    it('un rol en uso no se puede eliminar; uno sin miembros sí, y queda auditado', async () => {
      const inUse = await http()
        .delete(`/orgs/${orgA}/roles/${await roleIdOf(orgA, 'Cajero')}`)
        .set('Cookie', ownerA.cookie)
        .expect(409);
      expect(inUse.body.code).toBe('ROLE_IN_USE');

      const roleId = await roleIdOf(orgA, 'Sushiman');
      await http().delete(`/orgs/${orgA}/roles/${roleId}`).set('Cookie', ownerA.cookie).expect(204);
      expect(await prisma.auditLog.count({ where: { action: 'role.deleted', entityId: roleId } })).toBe(1);
    });

    it('un rol de otro local responde 404', async () => {
      await http()
        .patch(`/orgs/${orgB}/roles/${await roleIdOf(orgA, 'Mesero')}`)
        .set('Cookie', ownerB)
        .send({ description: 'x' })
        .expect(404);
    });
  });

  describe('Personal', () => {
    it('solo quien gestiona personal ve la lista de miembros', async () => {
      await http().get(`/orgs/${orgA}/members`).set('Cookie', cashierA.cookie).expect(403);
      const res = await http().get(`/orgs/${orgA}/members`).set('Cookie', ownerA.cookie).expect(200);
      expect(res.body.map((m: { user: { email: string } }) => m.user.email)).toContain(emailFor('cashier'));
    });

    it('cambia el rol de un miembro, con efecto inmediato y auditado', async () => {
      await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ roleId: await roleIdOf(orgA, 'Mesero') })
        .expect(200);
      const org = await http().get(`/orgs/${orgA}`).set('Cookie', cashierA.cookie).expect(200);
      expect(org.body.role.name).toBe('Mesero');

      const entry = await prisma.auditLog.findFirst({
        where: { action: 'member.updated', entityId: cashierA.membershipId },
      });
      expect(entry?.changes).toMatchObject({ before: { roleName: 'Cajero' }, after: { roleName: 'Mesero' } });
    });

    it('asigna sucursales solo del mismo local', async () => {
      const res = await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ branchIds: [mainBranchA] })
        .expect(200);
      expect(res.body).toMatchObject({ allBranches: false, branches: [{ id: mainBranchA }] });

      const branchOfB = await prisma.branch.findFirstOrThrow({ where: { organizationId: orgB } });
      await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ branchIds: [branchOfB.id] })
        .expect(400);
      await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ allBranches: true, branchIds: [mainBranchA] })
        .expect(400);
    });

    it('suspende el acceso a un local sin afectar el acceso a otros, y lo reactiva', async () => {
      await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ status: 'SUSPENDED' })
        .expect(200);
      const suspended = await http().get(`/orgs/${orgA}`).set('Cookie', cashierA.cookie).expect(403);
      expect(suspended.body.code).toBe('MEMBERSHIP_SUSPENDED');
      await http().get(`/orgs/${orgB}`).set('Cookie', cashierA.cookie).expect(200);

      await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ status: 'ACTIVE' })
        .expect(200);
      await http().get(`/orgs/${orgA}`).set('Cookie', cashierA.cookie).expect(200);
    });

    it('nadie puede cambiar su propio rol ni suspenderse', async () => {
      const res = await http()
        .patch(`/orgs/${orgA}/members/${ownerA.membershipId}`)
        .set('Cookie', ownerA.cookie)
        .send({ status: 'SUSPENDED' })
        .expect(403);
      expect(res.body.code).toBe('SELF_MODIFICATION');
    });

    it('un Administrador no puede suspender al Dueño ni nombrar Dueños', async () => {
      const suspendOwner = await http()
        .patch(`/orgs/${orgA}/members/${ownerA.membershipId}`)
        .set('Cookie', adminA.cookie)
        .send({ status: 'SUSPENDED' })
        .expect(403);
      expect(suspendOwner.body.code).toBe('PERMISSION_ESCALATION');
      await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', adminA.cookie)
        .send({ roleId: await roleIdOf(orgA, 'Dueño') })
        .expect(403);
    });

    it('nadie puede asignar un rol con más permisos que los propios', async () => {
      const res = await http()
        .patch(`/orgs/${orgA}/members/${cashierA.membershipId}`)
        .set('Cookie', limitedA.cookie)
        .send({ roleId: await roleIdOf(orgA, 'Administrador') })
        .expect(403);
      expect(res.body.code).toBe('PERMISSION_ESCALATION');
    });

    it('un miembro de otro local responde 404', async () => {
      await http().get(`/orgs/${orgB}/members/${cashierA.membershipId}`).set('Cookie', ownerB).expect(404);
      await http().get(`/orgs/${orgA}/members/no-es-uuid`).set('Cookie', ownerA.cookie).expect(404);
    });

    it('dos Dueños que se degradan al mismo tiempo no dejan el local sin Dueño', async () => {
      const adminRole = await roleIdOf(orgA, 'Administrador');
      const [first, second] = await Promise.all([
        http().patch(`/orgs/${orgA}/members/${ownerA2.membershipId}`).set('Cookie', ownerA.cookie).send({ roleId: adminRole }),
        http().patch(`/orgs/${orgA}/members/${ownerA.membershipId}`).set('Cookie', ownerA2.cookie).send({ roleId: adminRole }),
      ]);
      expect([first.status, second.status].sort((a, b) => a - b)).toEqual([200, 403]);

      const activeOwners = await prisma.membership.count({
        where: { organizationId: orgA, status: 'ACTIVE', role: { isSystem: true } },
      });
      expect(activeOwners).toBe(1);
    });
  });
});
