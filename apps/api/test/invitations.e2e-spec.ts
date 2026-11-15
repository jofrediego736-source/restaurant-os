import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Invitaciones de un solo uso, contra PostgreSQL real.
describe('Invitaciones (e2e)', () => {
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
  let workerB: string;
  let limitedA: string;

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

  async function addMember(orgId: string, label: string, roleName: string) {
    const role = await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name: roleName } });
    const user = await prisma.user.create({ data: { email: emailFor(label), name: label, passwordHash } });
    await prisma.membership.create({ data: { organizationId: orgId, userId: user.id, roleId: role.id } });
    const res = await http().post('/auth/sign-in').send({ email: emailFor(label), password: PASSWORD }).expect(200);
    return sessionCookie(res);
  }

  const roleIdOf = async (orgId: string, name: string) =>
    (await prisma.role.findFirstOrThrow({ where: { organizationId: orgId, name } })).id;

  async function invite(email: string, roleName = 'Cajero', extra: Record<string, unknown> = {}) {
    const res = await http()
      .post(`/orgs/${orgA}/invitations`)
      .set('Cookie', ownerA)
      .send({ email, roleId: await roleIdOf(orgA, roleName), ...extra })
      .expect(201);
    return res.body as { invitation: { id: string }; token: string; acceptPath: string };
  }

  const accept = (token: string, body: Record<string, unknown> = {}, cookie?: string) => {
    const req = http().post(`/invitations/${token}/accept`).send(body);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);

    ({ orgId: orgA, cookie: ownerA } = await signUp('inv-a'));
    ({ orgId: orgB, cookie: ownerB } = await signUp('inv-b'));
    workerB = await addMember(orgB, 'worker', 'Mesero');
    await prisma.role.create({ data: { organizationId: orgA, name: 'Solo personal', permissions: ['members.manage'] } });
    limitedA = await addMember(orgA, 'limited', 'Solo personal');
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
    await prisma.invitation.deleteMany({ where: { organizationId: { in: orgIds } } });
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

  it('crea una invitación: el enlace se muestra una vez y nunca en los listados', async () => {
    const created = await invite(emailFor('new-1'));
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.acceptPath).toBe(`/invitations/${created.token}`);

    const list = await http().get(`/orgs/${orgA}/invitations`).set('Cookie', ownerA).expect(200);
    expect(list.body.map((i: { email: string }) => i.email)).toContain(emailFor('new-1'));
    expect(JSON.stringify(list.body)).not.toContain(created.token);

    const preview = await http().get(`/invitations/${created.token}`).expect(200);
    expect(preview.body).toMatchObject({
      organization: { name: 'Local inv-a' },
      role: { name: 'Cajero' },
      email: emailFor('new-1'),
      accountExists: false,
    });
  });

  it('una cuenta nueva acepta con su propia contraseña y queda con sesión iniciada', async () => {
    const { token } = await invite(emailFor('new-2'));
    const res = await accept(token, { name: 'Nueva Cajera', password: PASSWORD }).expect(200);
    expect(res.body.organizations).toEqual([expect.objectContaining({ id: orgA, role: expect.objectContaining({ name: 'Cajero' }) })]);
    await http().get(`/orgs/${orgA}`).set('Cookie', sessionCookie(res)).expect(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: emailFor('new-2') } });
    expect(await prisma.auditLog.count({ where: { action: 'invitation.accepted', actorUserId: user.id } })).toBe(1);
  });

  it('un enlace solo sirve una vez', async () => {
    const { token } = await invite(emailFor('new-3'));
    await accept(token, { name: 'Uno', password: PASSWORD }).expect(200);
    const again = await accept(token, { name: 'Dos', password: PASSWORD }).expect(410);
    expect(again.body.code).toBe('INVITATION_INVALID');
  });

  it('de dos aceptaciones simultáneas solo una gana, y se crea una sola cuenta', async () => {
    const { token } = await invite(emailFor('race'));
    const results = await Promise.all([
      accept(token, { name: 'Primera', password: PASSWORD }),
      accept(token, { name: 'Segunda', password: PASSWORD }),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 410]);
    expect(await prisma.user.count({ where: { email: emailFor('race') } })).toBe(1);
  });

  it('una cuenta existente debe iniciar sesión con ese mismo email para aceptar', async () => {
    const { token } = await invite(emailFor('worker'), 'Mesero');
    const preview = await http().get(`/invitations/${token}`).expect(200);
    expect(preview.body.accountExists).toBe(true);

    const anonymous = await accept(token).expect(409);
    expect(anonymous.body.code).toBe('SIGN_IN_REQUIRED');
    await accept(token, {}, ownerB).expect(409);

    const usersBefore = await prisma.user.count();
    await accept(token, {}, workerB).expect(200);
    expect(await prisma.user.count()).toBe(usersBefore);
    await http().get(`/orgs/${orgA}`).set('Cookie', workerB).expect(200);
  });

  it('vencida, revocada o inexistente responden exactamente igual (410)', async () => {
    const expired = await invite(emailFor('expired'));
    await prisma.invitation.update({ where: { id: expired.invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const revoked = await invite(emailFor('revoked'));
    await http().delete(`/orgs/${orgA}/invitations/${revoked.invitation.id}`).set('Cookie', ownerA).expect(204);

    const bodies = await Promise.all(
      [expired.token, revoked.token, 'token-inventado'].map(async (token) => (await http().get(`/invitations/${token}`).expect(410)).body),
    );
    expect(bodies[0]).toEqual(bodies[1]);
    expect(bodies[1]).toEqual(bodies[2]);
    expect(await prisma.auditLog.count({ where: { action: 'invitation.revoked', entityId: revoked.invitation.id } })).toBe(1);
  });

  it('una nueva invitación al mismo email reemplaza a la pendiente', async () => {
    const first = await invite(emailFor('twice'));
    const second = await invite(emailFor('twice'), 'Mesero');
    await http().get(`/invitations/${first.token}`).expect(410);
    await http().get(`/invitations/${second.token}`).expect(200);

    const list = await http().get(`/orgs/${orgA}/invitations`).set('Cookie', ownerA).expect(200);
    expect(list.body.filter((i: { email: string }) => i.email === emailFor('twice'))).toHaveLength(1);
  });

  it('no se invita a quien ya es miembro', async () => {
    const res = await http()
      .post(`/orgs/${orgA}/invitations`)
      .set('Cookie', ownerA)
      .send({ email: emailFor('inv-a'), roleId: await roleIdOf(orgA, 'Cajero') })
      .expect(409);
    expect(res.body.code).toBe('ALREADY_MEMBER');
  });

  it('nadie invita con un rol más poderoso que el propio', async () => {
    // Las etiquetas del email van sin tildes ni ñ: la validación de email solo acepta caracteres ASCII.
    for (const [label, role] of [
      ['escalation-admin', 'Administrador'],
      ['escalation-owner', 'Dueño'],
    ]) {
      const res = await http()
        .post(`/orgs/${orgA}/invitations`)
        .set('Cookie', limitedA)
        .send({ email: emailFor(label), roleId: await roleIdOf(orgA, role) })
        .expect(403);
      expect(res.body.code).toBe('PERMISSION_ESCALATION');
    }
  });

  it('las sucursales se revalidan al aceptar', async () => {
    const branch = await prisma.branch.create({ data: { organizationId: orgA, name: 'Temporal' } });
    const { token } = await invite(emailFor('branch'), 'Cajero', { branchIds: [branch.id] });
    await prisma.branch.update({ where: { id: branch.id }, data: { isActive: false } });
    const res = await accept(token, { name: 'Sin sucursal', password: PASSWORD }).expect(409);
    expect(res.body.code).toBe('INVITATION_BRANCHES_GONE');
    expect(await prisma.user.count({ where: { email: emailFor('branch') } })).toBe(0);
  });

  it('valida los datos de la cuenta nueva', async () => {
    const { token } = await invite(emailFor('validation'));
    await accept(token).expect(400);
    await accept(token, { name: 'Clave corta', password: 'corta' }).expect(400);
  });

  it('las invitaciones de un local no se ven ni se revocan desde otro', async () => {
    const { invitation } = await invite(emailFor('isolated'));
    await http().delete(`/orgs/${orgB}/invitations/${invitation.id}`).set('Cookie', ownerB).expect(404);
    const list = await http().get(`/orgs/${orgB}/invitations`).set('Cookie', ownerB).expect(200);
    expect(list.body.map((i: { id: string }) => i.id)).not.toContain(invitation.id);
  });

  it('un rol con invitaciones pendientes no se puede eliminar', async () => {
    const role = await prisma.role.create({ data: { organizationId: orgA, name: 'Temporada', permissions: [] } });
    const { invitation } = await invite(emailFor('season'), 'Temporada');
    const blocked = await http().delete(`/orgs/${orgA}/roles/${role.id}`).set('Cookie', ownerA).expect(409);
    expect(blocked.body.code).toBe('ROLE_IN_USE');

    await http().delete(`/orgs/${orgA}/invitations/${invitation.id}`).set('Cookie', ownerA).expect(204);
    await http().delete(`/orgs/${orgA}/roles/${role.id}`).set('Cookie', ownerA).expect(204);
  });
});
