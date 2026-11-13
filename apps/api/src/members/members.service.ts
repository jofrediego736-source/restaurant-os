import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { conflict, forbidden } from '../common/errors.js';
import { isUuid } from '../common/uuid.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertCanGrant } from '../roles/roles.service.js';
import type { UpdateMemberInput } from './members.schemas.js';

const NOT_FOUND = 'Miembro no encontrado';

const memberSelect = {
  id: true,
  userId: true,
  roleId: true,
  status: true,
  allBranches: true,
  createdAt: true,
  user: { select: { id: true, name: true, email: true, isActive: true } },
  role: { select: { id: true, name: true, isSystem: true, permissions: true } },
  branches: { select: { branch: { select: { id: true, name: true } } } },
} satisfies Prisma.MembershipSelect;

type MemberRow = Prisma.MembershipGetPayload<{ select: typeof memberSelect }>;

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(tenant: Tenant) {
    const members = await this.prisma.membership.findMany({
      where: { organizationId: tenant.organizationId },
      select: memberSelect,
      orderBy: { createdAt: 'asc' },
    });
    return members.map(toResponse);
  }

  async get(tenant: Tenant, membershipId: string) {
    return toResponse(await this.findMember(this.prisma, tenant, membershipId));
  }

  /**
   * Cambia rol, sucursales o estado de un miembro, aplicando las reglas anti-escalada:
   * no a uno mismo, no a alguien con más permisos, no otorgar más permisos de los propios
   * y nunca dejar el local sin un Dueño activo.
   */
  async update(tenant: Tenant, membershipId: string, input: UpdateMemberInput, ipAddress?: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      // Serializa los cambios de personal del local: dos dueños que se degradan mutuamente
      // al mismo tiempo no pueden dejar el local sin Dueño.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${tenant.organizationId}, 0))`;

      // El rol de quien hace el cambio se relee tras el bloqueo: pudo cambiar desde que empezó la petición.
      const actor = await tx.membership.findUnique({
        where: { organizationId_userId: { organizationId: tenant.organizationId, userId: tenant.userId } },
        select: { status: true, role: { select: { isSystem: true, permissions: true } } },
      });
      if (!actor || actor.status !== 'ACTIVE') {
        throw forbidden('MEMBERSHIP_SUSPENDED', 'Tu acceso a este local está suspendido');
      }

      const target = await this.findMember(tx, tenant, membershipId);
      if (target.userId === tenant.userId) {
        throw forbidden('SELF_MODIFICATION', 'No puedes cambiar tu propio rol, sucursales ni estado');
      }
      assertCanGrant(actor.role, target.role);

      const newRole =
        input.roleId && input.roleId !== target.roleId
          ? await tx.role.findFirst({ where: { id: input.roleId, organizationId: tenant.organizationId } })
          : null;
      if (input.roleId && input.roleId !== target.roleId) {
        if (!newRole) {
          throw new BadRequestException('El rol indicado no existe en el local');
        }
        assertCanGrant(actor.role, newRole);
      }

      const allBranches = input.allBranches ?? (input.branchIds ? false : target.allBranches);
      const currentBranchIds = target.branches.map(({ branch }) => branch.id);
      const branchIds = allBranches ? [] : [...new Set(input.branchIds ?? currentBranchIds)];
      if (!allBranches && branchIds.length === 0) {
        throw new BadRequestException('Asigna al menos una sucursal, o acceso a todas');
      }
      if (branchIds.length > 0) {
        const found = await tx.branch.count({ where: { id: { in: branchIds }, organizationId: tenant.organizationId } });
        if (found !== branchIds.length) {
          throw new BadRequestException('Alguna de las sucursales indicadas no existe en el local');
        }
      }

      const status = input.status ?? target.status;
      const losesOwnership =
        target.role.isSystem && target.status === 'ACTIVE' && ((newRole && !newRole.isSystem) || status !== 'ACTIVE');
      if (losesOwnership) {
        const otherOwners = await tx.membership.count({
          where: {
            organizationId: tenant.organizationId,
            id: { not: target.id },
            status: 'ACTIVE',
            role: { isSystem: true },
          },
        });
        if (otherOwners === 0) {
          throw conflict('LAST_OWNER', 'El local debe conservar al menos un Dueño activo');
        }
      }

      await tx.membership.update({
        where: { id: target.id },
        data: { roleId: newRole?.id ?? target.roleId, allBranches, status },
      });
      const branchesChanged = JSON.stringify([...currentBranchIds].sort()) !== JSON.stringify([...branchIds].sort());
      if (branchesChanged) {
        await tx.membershipBranch.deleteMany({ where: { membershipId: target.id } });
        await tx.membershipBranch.createMany({
          data: branchIds.map((branchId) => ({ organizationId: tenant.organizationId, membershipId: target.id, branchId })),
        });
      }

      const after = await this.findMember(tx, tenant, target.id);
      const changes = auditDiff(auditable(target), auditable(after), [
        'roleId',
        'roleName',
        'status',
        'allBranches',
        'branchIds',
      ]);
      if (changes) {
        await this.audit.record(
          {
            action: 'member.updated',
            organizationId: tenant.organizationId,
            actorUserId: tenant.userId,
            entityType: 'membership',
            entityId: target.id,
            changes,
            ipAddress,
          },
          tx,
        );
      }
      return after;
    });
    return toResponse(updated);
  }

  private async findMember(client: Prisma.TransactionClient, tenant: Tenant, membershipId: string): Promise<MemberRow> {
    const member = isUuid(membershipId)
      ? await client.membership.findFirst({
          where: { id: membershipId, organizationId: tenant.organizationId },
          select: memberSelect,
        })
      : null;
    if (!member) {
      throw new NotFoundException(NOT_FOUND);
    }
    return member;
  }
}

function auditable(member: MemberRow) {
  return {
    roleId: member.role.id,
    roleName: member.role.name,
    status: member.status,
    allBranches: member.allBranches,
    branchIds: member.branches.map(({ branch }) => branch.id).sort(),
  };
}

function toResponse(member: MemberRow) {
  return {
    id: member.id,
    user: member.user,
    role: { id: member.role.id, name: member.role.name, isSystem: member.role.isSystem },
    status: member.status,
    allBranches: member.allBranches,
    branches: member.branches.map(({ branch }) => branch),
    createdAt: member.createdAt,
  };
}
