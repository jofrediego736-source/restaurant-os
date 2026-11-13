import { Injectable, NotFoundException, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Protege /platform/...: solo el personal de Restaurant OS registrado en platform_admins.
 * El segundo factor verificado lo exige `@Authenticate({ mfa: true })` en el controlador,
 * antes de llegar aquí. Quien no es administrador recibe 404: no se revela que la ruta existe.
 */
@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user) {
      throw new UnauthorizedException();
    }
    const admin = await this.prisma.platformAdmin.findUnique({ where: { userId: user.id }, select: { userId: true } });
    if (!admin) {
      throw new NotFoundException();
    }
    return true;
  }
}
