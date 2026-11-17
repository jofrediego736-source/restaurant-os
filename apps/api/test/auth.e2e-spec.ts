import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types.js';
import { ALL_PERMISSIONS } from './../src/access-control/permissions.js';
import { DEFAULT_ROLE_TEMPLATES } from './../src/access-control/role-templates.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Flujos de autenticación contra PostgreSQL real. Requiere `pnpm db:up` y las migraciones.
// Todos los datos usan un sufijo único y se eliminan al terminar.
describe('Autenticación (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let passwordHash: string;
  const suffix = randomUUID().slice(0, 8);
  const PASSWORD = 'una-clave-bien-larga';

  const emailFor = (label: string) => `${label}-${suffix}@test.local`;
  const http = () => request(app.getHttpServer());

  /** Valor "nombre=valor" de la cookie de sesión de una respuesta. */
  function sessionCookie(res: Response): string {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const cookie = header?.find((c) => c.startsWith('__Host-sid='));
    if (!cookie) {
      throw new Error('La respuesta no trae la cookie de sesión');
    }
    return cookie.split(';')[0];
  }

  /** Crea un usuario directamente en la base de datos (sin pasar por el registro). */
  async function createUser(label: string, data: { isActive?: boolean } = {}) {
    return prisma.user.create({
      data: { email: emailFor(label), name: `Usuario ${label}`, passwordHash, ...data },
    });
  }

  function signIn(email: string, password = PASSWORD) {
    return http().post('/auth/sign-in').send({ email, password });
  }

  function signUp(overrides: Record<string, unknown> = {}) {
    return http()
      .post('/auth/sign-up')
      .send({
        organizationName: 'Local de prueba',
        slug: `local-${suffix}`,
        name: 'Dueño de prueba',
        email: emailFor('owner'),
        password: PASSWORD,
        ...overrides,
      });
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await app.get(PasswordHasher).hash(PASSWORD);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { endsWith: `-${suffix}@test.local` } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { slug: { endsWith: suffix } },
      select: { id: true },
    });
    const orgIds = orgs.map((o) => o.id);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ organizationId: { in: orgIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.membership.deleteMany({
      where: { OR: [{ userId: { in: userIds } }, { organizationId: { in: orgIds } }] },
    });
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

  describe('Registro', () => {
    it('en el modo normal el registro siempre está abierto', async () => {
      expect((await http().get('/auth/registration').expect(200)).body).toEqual({ open: true });
    });

    it('crea el local, sus roles iniciales y el Dueño, e inicia sesión', async () => {
      const res = await signUp().expect(201);

      const cookie = res.headers['set-cookie'] as unknown as string[];
      const session = cookie.find((c) => c.startsWith('__Host-sid='));
      expect(session).toMatch(/HttpOnly/i);
      expect(session).toMatch(/Secure/i);
      expect(session).toMatch(/SameSite=Lax/i);

      expect(res.body).toMatchObject({ email: emailFor('owner'), name: 'Dueño de prueba' });
      expect(res.body.organizations).toHaveLength(1);
      expect(res.body.organizations[0]).toMatchObject({
        slug: `local-${suffix}`,
        status: 'ACTIVE',
        role: { name: 'Dueño', isSystem: true },
      });
      const byName = (x: string, y: string) => x.localeCompare(y);
      expect([...res.body.organizations[0].permissions].sort(byName)).toEqual([...ALL_PERMISSIONS].sort(byName));
      expect(res.body).not.toHaveProperty('passwordHash');

      const org = await prisma.organization.findUniqueOrThrow({ where: { slug: `local-${suffix}` } });
      expect(await prisma.role.count({ where: { organizationId: org.id } })).toBe(DEFAULT_ROLE_TEMPLATES.length);

      const user = await prisma.user.findUniqueOrThrow({ where: { email: emailFor('owner') } });
      expect(user.passwordHash).not.toContain(PASSWORD);

      const me = await http().get('/auth/me').set('Cookie', sessionCookie(res)).expect(200);
      expect(me.body.email).toBe(emailFor('owner'));
    });

    it('rechaza un email ya registrado (409)', async () => {
      await signUp({ slug: `dup-email-a-${suffix}`, email: emailFor('dup') }).expect(201);
      await signUp({ slug: `dup-email-b-${suffix}`, email: emailFor('dup') }).expect(409);
    });

    it('rechaza un identificador de local ya usado (409) sin crear el usuario', async () => {
      await signUp({ slug: `dup-slug-${suffix}`, email: emailFor('slug-a') }).expect(201);
      await signUp({ slug: `dup-slug-${suffix}`, email: emailFor('slug-b') }).expect(409);
      expect(await prisma.user.findUnique({ where: { email: emailFor('slug-b') } })).toBeNull();
    });

    it('valida los datos de entrada (400)', async () => {
      await signUp({ slug: `short-pw-${suffix}`, email: emailFor('short'), password: 'corta' }).expect(400);
      await signUp({ slug: 'Slug Inválido', email: emailFor('bad-slug') }).expect(400);
    });
  });

  describe('Inicio de sesión', () => {
    it('inicia sesión con credenciales correctas', async () => {
      await createUser('login');
      const res = await signIn(emailFor('login')).expect(200);
      expect(res.body.email).toBe(emailFor('login'));
      await http().get('/auth/me').set('Cookie', sessionCookie(res)).expect(200);
    });

    it('acepta el email con mayúsculas y espacios', async () => {
      await createUser('upper');
      await signIn(`  ${emailFor('upper').toUpperCase()} `).expect(200);
    });

    it('responde el mismo error con contraseña incorrecta o email inexistente', async () => {
      await createUser('wrong');
      const wrongPassword = await signIn(emailFor('wrong'), 'otra-clave-cualquiera').expect(401);
      const unknownEmail = await signIn(emailFor('nobody')).expect(401);
      expect(wrongPassword.body.message).toBe('Credenciales inválidas');
      expect(unknownEmail.body.message).toBe(wrongPassword.body.message);
    });

    it('rechaza a un usuario desactivado, también en sus sesiones abiertas', async () => {
      const user = await createUser('inactive');
      const res = await signIn(emailFor('inactive')).expect(200);
      await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });

      await http().get('/auth/me').set('Cookie', sessionCookie(res)).expect(401);
      await signIn(emailFor('inactive')).expect(401);
    });

    it('rechaza un inicio de sesión enviado desde otro sitio (CSRF de login)', async () => {
      await createUser('csrf');
      await http()
        .post('/auth/sign-in')
        .set('Origin', 'https://sitio-malicioso.example')
        .send({ email: emailFor('csrf'), password: PASSWORD })
        .expect(403);
    });

    it('bloquea tras 5 intentos para la misma cuenta (429)', async () => {
      const email = emailFor('brute-force');
      for (let attempt = 1; attempt <= 5; attempt++) {
        await signIn(email, 'intento-fallido').expect(401);
      }
      await signIn(email, 'intento-fallido').expect(429);
    }, 20_000);
  });

  describe('Rutas protegidas y cierre de sesión', () => {
    it('responde 401 sin sesión', async () => {
      await http().get('/auth/me').expect(401);
    });

    it('cierra la sesión: la cookie deja de servir', async () => {
      await createUser('logout');
      const cookie = sessionCookie(await signIn(emailFor('logout')).expect(200));

      await http().post('/auth/sign-out').set('Cookie', cookie).expect(204);
      await http().get('/auth/me').set('Cookie', cookie).expect(401);
    });

    it('cierra todas las sesiones del usuario en todos sus dispositivos', async () => {
      await createUser('everywhere');
      const phone = sessionCookie(await signIn(emailFor('everywhere')).expect(200));
      const laptop = sessionCookie(await signIn(emailFor('everywhere')).expect(200));

      await http().post('/auth/sign-out-everywhere').set('Cookie', laptop).expect(204);
      await http().get('/auth/me').set('Cookie', phone).expect(401);
      await http().get('/auth/me').set('Cookie', laptop).expect(401);
    });
  });
});
