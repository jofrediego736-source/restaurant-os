import type { ExecutionContext } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from '../audit/audit.module.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { MfaController } from './mfa.controller.js';
import { PrismaMfaStore } from './prisma-mfa.store.js';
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
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
        session: {
          absoluteTtl: '7d',
          idleTtl: '12h',
          // El panel web reenvía las peticiones del navegador a la API (apps/web/src/app/api).
          trustedOrigins: [config.get('WEB_ORIGIN', { infer: true })].filter(
            (origin): origin is string => origin !== undefined,
          ),
          metadata: (request) => ({
            userAgent: String(request.headers['user-agent'] ?? '').slice(0, 255),
          }),
        },
        // Segundo factor TOTP: secretos cifrados, 5 intentos fallidos por 15 minutos,
        // y 10 minutos para ingresar el código tras la contraseña.
        mfa: {
          encryption: { keys: [config.get('MFA_ENCRYPTION_KEY', { infer: true })] },
          issuer: 'Restaurant OS',
        },
      }),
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
  controllers: [AuthController, MfaController],
  providers: [
    AuthService,
    PrismaSessionStore,
    PrismaMfaStore,
    SessionAuthProvider,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
