import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_CASH_REGISTER_NAME } from '../access-control/role-templates.js';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { isUuid } from '../common/uuid.js';
import type { Branch, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateBranchInput, UpdateBranchInput } from './branches.schemas.js';

const NOT_FOUND = 'Sucursal no encontrada';
const DUPLICATE_NAME = 'Ya existe una sucursal con ese nombre en el local';

/** Nombre de la sucursal con la que nace cada local al registrarse. */
export const DEFAULT_BRANCH_NAME = 'Principal';

const AUDITED_FIELDS = [
  'name',
  'addressLine',
  'commune',
  'city',
  'phone',
  'latitude',
  'longitude',
  'isActive',
  'acceptingOrders',
] as const;

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Sucursales del local a las que el usuario tiene acceso. */
  async list(tenant: Tenant) {
    const branches = await this.prisma.branch.findMany({
      where: { organizationId: tenant.organizationId, ...this.accessFilter(tenant) },
      orderBy: { createdAt: 'asc' },
    });
    return branches.map(toResponse);
  }

  async get(tenant: Tenant, branchId: string) {
    return toResponse(await this.findAccessible(this.prisma, tenant, branchId));
  }

  async create(tenant: Tenant, input: CreateBranchInput, actorUserId: string, ipAddress?: string) {
    try {
      const branch = await this.prisma.$transaction(async (tx) => {
        const created = await tx.branch.create({
          data: { ...emptyTextToNull(input), organizationId: tenant.organizationId },
        });
        // Cada sucursal parte con una caja; el local la renombra o agrega otras.
        await tx.cashRegister.create({
          data: { organizationId: tenant.organizationId, branchId: created.id, name: DEFAULT_CASH_REGISTER_NAME },
        });
        await this.audit.record(
          {
            action: 'branch.created',
            organizationId: tenant.organizationId,
            actorUserId,
            entityType: 'branch',
            entityId: created.id,
            changes: { after: auditable(created) },
            ipAddress,
          },
          tx,
        );
        return created;
      });
      return toResponse(branch);
    } catch (error) {
      throw translateUniqueViolation(error);
    }
  }

  async update(tenant: Tenant, branchId: string, input: UpdateBranchInput, actorUserId: string, ipAddress?: string) {
    try {
      const branch = await this.prisma.$transaction(async (tx) => {
        const before = await this.findAccessible(tx, tenant, branchId);
        const after = await tx.branch.update({ where: { id: before.id }, data: emptyTextToNull(input) });
        const changes = auditDiff(auditable(before), auditable(after), AUDITED_FIELDS);
        if (changes) {
          await this.audit.record(
            {
              action: 'branch.updated',
              organizationId: tenant.organizationId,
              actorUserId,
              entityType: 'branch',
              entityId: after.id,
              changes,
              ipAddress,
            },
            tx,
          );
        }
        return after;
      });
      return toResponse(branch);
    } catch (error) {
      throw translateUniqueViolation(error);
    }
  }

  /**
   * La sucursal, solo si pertenece al local de la URL y el usuario tiene acceso a ella.
   * En cualquier otro caso responde 404, sin revelar si existe.
   */
  private async findAccessible(client: Prisma.TransactionClient, tenant: Tenant, branchId: string): Promise<Branch> {
    if (!isUuid(branchId) || (!tenant.allBranches && !tenant.branchIds.includes(branchId))) {
      throw new NotFoundException(NOT_FOUND);
    }
    const branch = await client.branch.findFirst({ where: { id: branchId, organizationId: tenant.organizationId } });
    if (!branch) {
      throw new NotFoundException(NOT_FOUND);
    }
    return branch;
  }

  private accessFilter(tenant: Tenant): Prisma.BranchWhereInput {
    return tenant.allBranches ? {} : { id: { in: tenant.branchIds } };
  }
}

/** Los campos de texto opcionales enviados vacíos ("") se guardan como null. */
function emptyTextToNull<T extends Partial<Record<'addressLine' | 'commune' | 'city', string | null>>>(input: T): T {
  const result = { ...input };
  for (const field of ['addressLine', 'commune', 'city'] as const) {
    if (result[field] === '') {
      result[field] = null as T[typeof field];
    }
  }
  return result;
}

/** Campos de la sucursal en tipos simples (las coordenadas Decimal pasan a número). */
function auditable(branch: Branch) {
  return {
    name: branch.name,
    addressLine: branch.addressLine,
    commune: branch.commune,
    city: branch.city,
    phone: branch.phone,
    latitude: branch.latitude?.toNumber() ?? null,
    longitude: branch.longitude?.toNumber() ?? null,
    isActive: branch.isActive,
    acceptingOrders: branch.acceptingOrders,
  };
}

function toResponse(branch: Branch) {
  return {
    id: branch.id,
    ...auditable(branch),
    createdAt: branch.createdAt,
    updatedAt: branch.updatedAt,
  };
}

function translateUniqueViolation(error: unknown): unknown {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
    return new ConflictException(DUPLICATE_NAME);
  }
  return error;
}
