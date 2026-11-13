import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Administra el personal de plataforma. Es la ÚNICA forma de otorgar ese acceso: la API no
 * tiene un endpoint para hacerlo, así que nadie puede volverse administrador desde la web.
 *
 *   pnpm --filter api platform:admin list
 *   pnpm --filter api platform:admin grant <email>
 *   pnpm --filter api platform:admin revoke <email>
 */
const USAGE = 'Uso: platform:admin list | grant <email> | revoke <email>';

async function main(): Promise<number> {
  const [command, rawEmail] = process.argv.slice(2);
  if (command !== 'list' && command !== 'grant' && command !== 'revoke') {
    console.error(USAGE);
    return 1;
  }
  const email = rawEmail?.trim().toLowerCase();
  if (command !== 'list' && !email) {
    console.error(USAGE);
    return 1;
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const audit = app.get(AuditService);

    if (command === 'list') {
      const admins = await prisma.platformAdmin.findMany({
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true, user: { select: { email: true, name: true } } },
      });
      if (admins.length === 0) {
        console.log('No hay administradores de plataforma.');
      }
      for (const { createdAt, user } of admins) {
        console.log(`${user.email}  (${user.name}, desde ${createdAt.toISOString()})`);
      }
      return 0;
    }

    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, isActive: true } });
    if (!user) {
      console.error(`No existe un usuario con el email ${email}. Primero debe crear su cuenta.`);
      return 1;
    }

    if (command === 'grant') {
      if (!user.isActive) {
        console.error('El usuario está desactivado.');
        return 1;
      }
      const existing = await prisma.platformAdmin.findUnique({ where: { userId: user.id } });
      if (existing) {
        console.log(`${email} ya es administrador de plataforma.`);
        return 0;
      }
      await prisma.$transaction(async (tx) => {
        await tx.platformAdmin.create({ data: { userId: user.id } });
        await audit.record({ action: 'platform.admin_granted', entityType: 'user', entityId: user.id }, tx);
      });
      console.log(`${email} ahora es administrador de plataforma.`);
      const enrolled = await prisma.mfaAuthenticator.findFirst({ where: { userId: user.id, confirmed: true } });
      if (!enrolled) {
        console.log('Aviso: aún no activa el segundo factor; /platform lo exige para entrar.');
      }
      return 0;
    }

    const { count } = await prisma.$transaction(async (tx) => {
      const deleted = await tx.platformAdmin.deleteMany({ where: { userId: user.id } });
      if (deleted.count > 0) {
        await audit.record({ action: 'platform.admin_revoked', entityType: 'user', entityId: user.id }, tx);
      }
      return deleted;
    });
    console.log(count > 0 ? `${email} ya no es administrador de plataforma.` : `${email} no era administrador de plataforma.`);
    return 0;
  } finally {
    await app.close();
  }
}

process.exitCode = await main();
