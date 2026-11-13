import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUuid } from '../common/uuid.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hasPermission, type Permission } from './permissions.js';
import { REQUIRED_PERMISSIONS } from './require-permission.decorator.js';
import type { TenantRequest } from './tenant.js';

const NOT_FOUND = 'Local no encontrado';

/**
 * Protege las rutas /orgs/:organizationId/...: el usuario debe ser miembro de ese local,
 * el local debe estar activo y el rol debe tener los permisos que exige la ruta.
 *
 * Un local inexistente y uno al que el usuario no pertenece responden igual (404),
 * para no revelar qué locales existen.
 */
@Injectable()
export class OrganizationGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TenantRequest>();
    const user = request.user;
    if (!user) {
      throw new UnauthorizedException();
    }

    const organizationId = request.params?.organizationId;
    if (!isUuid(organizationId)) {
      throw new NotFoundException(NOT_FOUND);
    }

    const membership = await this.prisma.membership.findUnique({
      where: { organizationId_userId: { organizationId, userId: user.id } },
      select: {
        id: true,
        status: true,
        allBranches: true,
        organization: {
          select: { id: true, name: true, slug: true, status: true, timezone: true, currency: true },
        },
        role: { select: { id: true, name: true, isSystem: true, permissions: true } },
        branches: { select: { branchId: true } },
      },
    });
    if (!membership) {
      throw new NotFoundException(NOT_FOUND);
    }

    if (membership.organization.status === 'SUSPENDED') {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'ORGANIZATION_SUSPENDED',
        message: 'El local está suspendido',
      });
    }

    if (membership.status === 'SUSPENDED') {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MEMBERSHIP_SUSPENDED',
        message: 'Tu acceso a este local está suspendido',
      });
    }

    const required =
      this.reflector.getAllAndOverride<Permission[] | undefined>(REQUIRED_PERMISSIONS, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (!required.every((permission) => hasPermission(membership.role, permission))) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'No tienes permiso para realizar esta acción',
      });
    }

    request.tenant = {
      organizationId,
      userId: user.id,
      membershipId: membership.id,
      organization: membership.organization,
      role: membership.role,
      allBranches: membership.allBranches || membership.role.isSystem,
      branchIds: membership.branches.map((assignment) => assignment.branchId),
    };
    return true;
  }
}
