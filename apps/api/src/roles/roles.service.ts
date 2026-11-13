import { Injectable, NotFoundException } from '@nestjs/common';
import { ALL_PERMISSIONS, effectivePermissions, hasPermission, type Permission } from '../access-control/permissions.js';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { conflict, forbidden, isUniqueViolation } from '../common/errors.js';
import { isUuid } from '../common/uuid.js';
import type { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateRoleInput, UpdateRoleInput } from './roles.schemas.js';

const NOT_FOUND = 'Rol no encontrado';

/**
 * Nadie puede otorgar (ni manejar un rol que tenga) permisos que no tiene.
 * Un rol de sistema solo lo maneja quien tiene el rol de sistema.
 */
export function assertCanGrant(
  actorRole: { isSystem: boolean; permissions: readonly string[] },
  target: { isSystem: boolean; permissions: readonly string[] },
): void {
  const required = target.isSystem ? ALL_PERMISSIONS : effectivePermissions(target);
  const missing = required.filter((permission) => !hasPermission(actorRole, permission));
  if ((target.isSystem && !actorRole.isSystem) || missing.length > 0) {
    throw forbidden('PERMISSION_ESCALATION', 'No puedes otorgar ni modificar permisos que tú no tienes');
  }
}

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(tenant: Tenant) {
    const roles = await this.prisma.role.findMany({
      where: { organizationId: tenant.organizationId },
      include: { _count: { select: { memberships: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return roles.map((role) => ({ ...toResponse(role), memberCount: role._count.memberships }));
  }

  async create(tenant: Tenant, input: CreateRoleInput, ipAddress?: string) {
    const permissions = unique(input.permissions);
    assertCanGrant(tenant.role, { isSystem: false, permissions });
    try {
      const role = await this.prisma.$transaction(async (tx) => {
        const created = await tx.role.create({
          data: {
            organizationId: tenant.organizationId,
            name: input.name,
            description: input.description ?? null,
            permissions,
          },
        });
        await this.audit.record(
          {
            action: 'role.created',
            organizationId: tenant.organizationId,
            actorUserId: tenant.userId,
            entityType: 'role',
            entityId: created.id,
            changes: { after: auditable(created) },
            ipAddress,
          },
          tx,
        );
        return created;
      });
      return toResponse(role);
    } catch (error) {
      throw isUniqueViolation(error) ? conflict('ROLE_NAME_TAKEN', 'Ya existe un rol con ese nombre') : error;
    }
  }

  async update(tenant: Tenant, roleId: string, input: UpdateRoleInput, ipAddress?: string) {
    try {
      const role = await this.prisma.$transaction(async (tx) => {
        const before = await this.findEditable(tx, tenant, roleId);
        const permissions = input.permissions && unique(input.permissions);
        if (permissions) {
          assertCanGrant(tenant.role, { isSystem: false, permissions });
        }
        const after = await tx.role.update({
          where: { id: before.id },
          data: { name: input.name, description: input.description, permissions },
        });
        const changes = auditDiff(auditable(before), auditable(after), ['name', 'description', 'permissions']);
        if (changes) {
          await this.audit.record(
            {
              action: 'role.updated',
              organizationId: tenant.organizationId,
              actorUserId: tenant.userId,
              entityType: 'role',
              entityId: after.id,
              changes,
              ipAddress,
            },
            tx,
          );
        }
        return after;
      });
      return toResponse(role);
    } catch (error) {
      throw isUniqueViolation(error) ? conflict('ROLE_NAME_TAKEN', 'Ya existe un rol con ese nombre') : error;
    }
  }

  async remove(tenant: Tenant, roleId: string, ipAddress?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const role = await this.findEditable(tx, tenant, roleId);
      const members = await tx.membership.count({ where: { roleId: role.id } });
      if (members > 0) {
        throw conflict('ROLE_IN_USE', 'El rol está asignado a miembros del local: reasígnalos antes de eliminarlo');
      }
      const pendingInvitations = await tx.invitation.count({
        where: { roleId: role.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      });
      if (pendingInvitations > 0) {
        throw conflict('ROLE_IN_USE', 'El rol tiene invitaciones pendientes: revócalas antes de eliminarlo');
      }
      // Las invitaciones ya cerradas (aceptadas, revocadas o vencidas) se van con el rol; su historia queda en la auditoría.
      await tx.invitation.deleteMany({ where: { roleId: role.id } });
      await tx.role.delete({ where: { id: role.id } });
      await this.audit.record(
        {
          action: 'role.deleted',
          organizationId: tenant.organizationId,
          actorUserId: tenant.userId,
          entityType: 'role',
          entityId: role.id,
          changes: { before: auditable(role) },
          ipAddress,
        },
        tx,
      );
    });
  }

  /** Rol del local que el usuario puede modificar: no de sistema y sin permisos que él no tenga. */
  private async findEditable(tx: Prisma.TransactionClient, tenant: Tenant, roleId: string): Promise<Role> {
    const role = isUuid(roleId)
      ? await tx.role.findFirst({ where: { id: roleId, organizationId: tenant.organizationId } })
      : null;
    if (!role) {
      throw new NotFoundException(NOT_FOUND);
    }
    if (role.isSystem) {
      throw forbidden('SYSTEM_ROLE_LOCKED', 'El rol Dueño no se puede modificar ni eliminar');
    }
    assertCanGrant(tenant.role, role);
    return role;
  }
}

function unique(permissions: readonly Permission[]): Permission[] {
  return [...new Set(permissions)];
}

function auditable(role: Role) {
  return { name: role.name, description: role.description, permissions: role.permissions };
}

function toResponse(role: Role) {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    permissions: effectivePermissions(role),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
}
