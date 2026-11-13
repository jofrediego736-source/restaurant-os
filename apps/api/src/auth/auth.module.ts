import type { ExecutionContext } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from '../audit/audit.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PrismaSessionStore } from './prisma-session.store.js';
import { SessionAuthProvider } from './session-auth.provider.js';
import './auth.types.js';

/** Email del cuerpo de la petición, normalizado, si existe. */
function bodyEmail(context: ExecutionContext): string | undefined {
  const body: unknown = context.switchToHttp().getRequest<{ body?: unknown }>().body;
  if (typeof body === 'object' && body !== null && 'email' in body && typeof body.email === 'string') {
    return body.email.trim().toLowerCase();
  }
  return undefined;
}

@Module({
  imports: [
    AuditModule,
    AuthenticationModule.forRoot({
      session: {
        absoluteTtl: '7d',
        idleTtl: '12h',
        metadata: (request) => ({
          userAgent: String(request.headers['user-agent'] ?? '').slice(0, 255),
        }),
      },
    }),
    ThrottlerModule.forRoot({
      // Agrupa los clientes IPv6 por su prefijo /64 (una misma conexión suele tener muchas direcciones).
      ipv6SubnetPrefix: 64,
      throttlers: [
        // Por IP, en todas las rutas.
        { name: 'default', ttl: 60_000, limit: 100 },
        // Por email + IP, en las peticiones que traen un email (inicio de sesión).
        {
          name: 'account',
          ttl: 15 * 60_000,
          limit: 5,
          skipIf: (context) => bodyEmail(context) === undefined,
          getTracker: (req: Record<string, unknown>, context) => `${bodyEmail(context)}|${String(req.ip)}`,
        },
      ],
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    PrismaSessionStore,
    SessionAuthProvider,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
