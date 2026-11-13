import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, SessionCookieProvider, type SessionRecord } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from './auth.types.js';

/**
 * Autentica cada petición a partir de la cookie de sesión.
 * Un usuario inexistente o desactivado invalida la sesión (responde null).
 */
@Injectable()
export class SessionAuthProvider extends SessionCookieProvider<AuthUser> {
  constructor(
    private readonly prisma: PrismaService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  protected async validate(session: SessionRecord): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, email: true, name: true, isActive: true },
    });
    if (!user?.isActive) {
      return null;
    }
    return { id: user.id, email: user.email, name: user.name };
  }
}
