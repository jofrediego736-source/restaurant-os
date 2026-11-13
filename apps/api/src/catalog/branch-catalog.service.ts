import { Injectable, NotFoundException } from '@nestjs/common';
import { hasPermission, PERMISSIONS } from '../access-control/permissions.js';
import type { Tenant } from '../access-control/tenant.js';
import { AuditService } from '../audit/audit.service.js';
import { forbidden } from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertUuid } from './catalog.common.js';
import type { UpdateBranchOptionInput, UpdateBranchProductInput } from './catalog.schemas.js';

const BRANCH_NOT_FOUND = 'Sucursal no encontrada';
const PRODUCT_NOT_FOUND = 'Producto no encontrado';
const OPTION_NOT_FOUND = 'Opción no encontrada';

/**
 * Catálogo visto desde una sucursal: precio propio (opcional) y agotados.
 * Sin ajuste guardado, un producto usa el precio base y está disponible.
 */
@Injectable()
export class BranchCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Productos y opciones del local con el precio y la disponibilidad en esta sucursal. */
  async get(tenant: Tenant, branchId: string) {
    const organizationId = tenant.organizationId;
    await findAccessibleBranch(this.prisma, tenant, branchId);
    const [products, options] = await Promise.all([
      this.prisma.product.findMany({
        where: { organizationId },
        orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { id: 'asc' }],
        include: { branchSettings: { where: { branchId } } },
      }),
      this.prisma.modifierOption.findMany({
        where: { organizationId },
        orderBy: [{ groupId: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
        include: { branchSettings: { where: { branchId } } },
      }),
    ]);
    return {
      branchId,
      products: products.map((product) => {
        const setting = product.branchSettings.at(0);
        return {
          productId: product.id,
          categoryId: product.categoryId,
          name: product.name,
          isActive: product.isActive,
          basePrice: product.price,
          branchPrice: setting?.price ?? null,
          /** Precio que se cobra en esta sucursal. */
          price: setting?.price ?? product.price,
          isAvailable: setting?.isAvailable ?? true,
        };
      }),
      options: options.map((option) => ({
        optionId: option.id,
        groupId: option.groupId,
        name: option.name,
        isActive: option.isActive,
        isAvailable: option.branchSettings.at(0)?.isAvailable ?? true,
      })),
    };
  }

  /** Cambia el precio propio de la sucursal y/o marca el producto agotado o disponible. */
  async updateProduct(
    tenant: Tenant,
    branchId: string,
    productId: string,
    input: UpdateBranchProductInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    if (input.price !== undefined) {
      assertCan(tenant, 'price');
    }
    if (input.isAvailable !== undefined) {
      assertCan(tenant, 'availability');
    }
    assertUuid(productId, PRODUCT_NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      await findAccessibleBranch(tx, tenant, branchId);
      const product = await tx.product.findFirst({ where: { id: productId, organizationId }, select: { id: true } });
      if (!product) {
        throw new NotFoundException(PRODUCT_NOT_FOUND);
      }
      const before = await tx.branchProduct.findUnique({ where: { branchId_productId: { branchId, productId } } });
      const after = await tx.branchProduct.upsert({
        where: { branchId_productId: { branchId, productId } },
        create: { organizationId, branchId, productId, ...input },
        update: input,
      });
      const previous = { price: before?.price ?? null, isAvailable: before?.isAvailable ?? true };
      const current = { price: after.price, isAvailable: after.isAvailable };
      if (previous.price !== current.price || previous.isAvailable !== current.isAvailable) {
        await this.audit.record(
          {
            action: 'branch_product.updated',
            organizationId,
            actorUserId,
            entityType: 'product',
            entityId: productId,
            changes: { before: { branchId, ...previous }, after: { branchId, ...current } },
            ipAddress,
          },
          tx,
        );
      }
    });
    return this.get(tenant, branchId);
  }

  /** Marca una opción agotada o disponible en la sucursal. */
  async updateOption(
    tenant: Tenant,
    branchId: string,
    optionId: string,
    input: UpdateBranchOptionInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertCan(tenant, 'availability');
    assertUuid(optionId, OPTION_NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      await findAccessibleBranch(tx, tenant, branchId);
      const option = await tx.modifierOption.findFirst({ where: { id: optionId, organizationId }, select: { id: true } });
      if (!option) {
        throw new NotFoundException(OPTION_NOT_FOUND);
      }
      const before = await tx.branchModifierOption.findUnique({ where: { branchId_optionId: { branchId, optionId } } });
      await tx.branchModifierOption.upsert({
        where: { branchId_optionId: { branchId, optionId } },
        create: { organizationId, branchId, optionId, isAvailable: input.isAvailable },
        update: { isAvailable: input.isAvailable },
      });
      const wasAvailable = before?.isAvailable ?? true;
      if (wasAvailable !== input.isAvailable) {
        await this.audit.record(
          {
            action: 'branch_modifier_option.updated',
            organizationId,
            actorUserId,
            entityType: 'modifier_option',
            entityId: optionId,
            changes: { before: { branchId, isAvailable: wasAvailable }, after: { branchId, isAvailable: input.isAvailable } },
            ipAddress,
          },
          tx,
        );
      }
    });
    return this.get(tenant, branchId);
  }
}

/**
 * Precio: solo catalog.manage. Disponibilidad: catalog.availability o catalog.manage
 * (quien puede editar todo el catálogo también puede marcar agotados).
 */
function assertCan(tenant: Tenant, change: 'price' | 'availability'): void {
  const canManage = hasPermission(tenant.role, PERMISSIONS.CATALOG_MANAGE);
  const allowed = change === 'price' ? canManage : canManage || hasPermission(tenant.role, PERMISSIONS.CATALOG_AVAILABILITY);
  if (!allowed) {
    throw forbidden('PERMISSION_DENIED', 'No tienes permiso para realizar esta acción');
  }
}

/** La sucursal, solo si es del local y el usuario tiene acceso a ella; si no, 404. */
async function findAccessibleBranch(client: Prisma.TransactionClient, tenant: Tenant, branchId: string): Promise<void> {
  assertUuid(branchId, BRANCH_NOT_FOUND);
  if (!tenant.allBranches && !tenant.branchIds.includes(branchId)) {
    throw new NotFoundException(BRANCH_NOT_FOUND);
  }
  const branch = await client.branch.findFirst({
    where: { id: branchId, organizationId: tenant.organizationId },
    select: { id: true },
  });
  if (!branch) {
    throw new NotFoundException(BRANCH_NOT_FOUND);
  }
}
