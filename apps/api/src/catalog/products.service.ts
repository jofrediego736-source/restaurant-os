import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { badRequest, conflict } from '../common/errors.js';
import type { Prisma, Product } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  assertSameItems,
  assertUuid,
  emptyToNull,
  nextPosition,
  translateInUse,
  translateUniqueViolation,
} from './catalog.common.js';
import type {
  CreateProductInput,
  ListProductsQuery,
  ReorderInput,
  SetProductModifierGroupsInput,
  UpdateProductInput,
} from './catalog.schemas.js';

const NOT_FOUND = 'Producto no encontrado';
const AUDITED_FIELDS = ['categoryId', 'name', 'description', 'price', 'sku', 'isActive'] as const;

/** Grupos del producto, en su orden, con sus opciones en orden. */
const PRODUCT_DETAIL = {
  modifierGroups: {
    orderBy: { sortOrder: 'asc' },
    select: {
      group: {
        select: {
          id: true,
          name: true,
          minSelect: true,
          maxSelect: true,
          options: {
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            select: { id: true, name: true, priceDelta: true, sortOrder: true, isActive: true },
          },
        },
      },
    },
  },
} satisfies Prisma.ProductInclude;

type ProductWithGroups = Prisma.ProductGetPayload<{ include: typeof PRODUCT_DETAIL }>;

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Productos del local (o de una categoría), en el orden del menú, incluidos los archivados. */
  async list(tenant: Tenant, { categoryId }: ListProductsQuery) {
    const products = await this.prisma.product.findMany({
      where: { organizationId: tenant.organizationId, ...(categoryId && { categoryId }) },
      orderBy: [{ categoryId: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
      include: { modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { groupId: true } } },
    });
    return products.map((product) => ({
      ...toResponse(product),
      modifierGroupIds: product.modifierGroups.map((link) => link.groupId),
    }));
  }

  /** Detalle con sus grupos de opciones y las opciones de cada uno. */
  async get(tenant: Tenant, productId: string) {
    assertUuid(productId, NOT_FOUND);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, organizationId: tenant.organizationId },
      include: PRODUCT_DETAIL,
    });
    if (!product) {
      throw new NotFoundException(NOT_FOUND);
    }
    return toDetail(product);
  }

  /** Crea el producto al final de su categoría. */
  async create(tenant: Tenant, input: CreateProductInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    const data = emptyToNull(input, ['description', 'sku']);
    let productId: string;
    try {
      productId = await this.prisma.$transaction(async (tx) => {
        await assertCategory(tx, organizationId, data.categoryId);
        await assertNameFree(tx, organizationId, data.categoryId, data.name);
        if (data.sku) {
          await assertSkuFree(tx, organizationId, data.sku);
        }
        const { _max } = await tx.product.aggregate({
          where: { organizationId, categoryId: data.categoryId },
          _max: { sortOrder: true },
        });
        const created = await tx.product.create({
          data: { ...data, organizationId, sortOrder: nextPosition(_max.sortOrder) },
        });
        await this.audit.record(
          {
            action: 'product.created',
            organizationId,
            actorUserId,
            entityType: 'product',
            entityId: created.id,
            changes: { after: auditable(created) },
            ipAddress,
          },
          tx,
        );
        return created.id;
      });
    } catch (error) {
      throw translateUniqueViolation(error);
    }
    return this.get(tenant, productId);
  }

  /**
   * Edita el producto, lo mueve de categoría (queda al final de la nueva) o lo archiva
   * (isActive: false).
   */
  async update(tenant: Tenant, productId: string, input: UpdateProductInput, actorUserId: string, ipAddress?: string) {
    assertUuid(productId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    const data = emptyToNull(input, ['description', 'sku']);
    try {
      await this.prisma.$transaction(async (tx) => {
        const before = await findProduct(tx, organizationId, productId);
        const categoryId = data.categoryId ?? before.categoryId;
        const movesCategory = categoryId !== before.categoryId;
        if (movesCategory) {
          await assertCategory(tx, organizationId, categoryId);
        }
        if (data.name !== undefined || movesCategory) {
          await assertNameFree(tx, organizationId, categoryId, data.name ?? before.name, before.id);
        }
        if (data.sku) {
          await assertSkuFree(tx, organizationId, data.sku, before.id);
        }
        let sortOrder: number | undefined;
        if (movesCategory) {
          const { _max } = await tx.product.aggregate({ where: { organizationId, categoryId }, _max: { sortOrder: true } });
          sortOrder = nextPosition(_max.sortOrder);
        }
        const after = await tx.product.update({
          where: { id: before.id },
          data: { ...data, ...(sortOrder !== undefined && { sortOrder }) },
        });
        const changes = auditDiff(auditable(before), auditable(after), AUDITED_FIELDS);
        if (changes) {
          await this.audit.record(
            {
              action: 'product.updated',
              organizationId,
              actorUserId,
              entityType: 'product',
              entityId: after.id,
              changes,
              ipAddress,
            },
            tx,
          );
        }
      });
    } catch (error) {
      throw translateUniqueViolation(error);
    }
    return this.get(tenant, productId);
  }

  /**
   * Borra el producto y sus enlaces a grupos de opciones. Un producto ya vendido no se borra
   * (409 CATALOG_ITEM_IN_USE): se archiva (isActive: false).
   */
  async remove(tenant: Tenant, productId: string, actorUserId: string, ipAddress?: string): Promise<void> {
    assertUuid(productId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      await this.prisma.$transaction(async (tx) => {
        const product = await findProduct(tx, organizationId, productId);
        await tx.product.delete({ where: { id: product.id } });
        await this.audit.record(
          {
            action: 'product.deleted',
            organizationId,
            actorUserId,
            entityType: 'product',
            entityId: product.id,
            changes: { before: auditable(product) },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      throw translateInUse(error);
    }
  }


  /** Reordena todos los productos de una categoría según la lista recibida. */
  async reorder(tenant: Tenant, categoryId: string, input: ReorderInput, actorUserId: string, ipAddress?: string) {
    assertUuid(categoryId, 'Categoría no encontrada');
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const category = await tx.category.findFirst({ where: { id: categoryId, organizationId }, select: { id: true } });
      if (!category) {
        throw new NotFoundException('Categoría no encontrada');
      }
      const current = await tx.product.findMany({ where: { organizationId, categoryId }, select: { id: true } });
      assertSameItems(
        current.map((product) => product.id),
        input.ids,
      );
      for (const [index, id] of input.ids.entries()) {
        await tx.product.updateMany({ where: { id, organizationId }, data: { sortOrder: index } });
      }
      await this.audit.record(
        {
          action: 'products.reordered',
          organizationId,
          actorUserId,
          entityType: 'category',
          entityId: categoryId,
          changes: { after: { order: input.ids } },
          ipAddress,
        },
        tx,
      );
    });
    return this.list(tenant, { categoryId });
  }

  /** Define los grupos de opciones del producto y su orden (reemplaza los anteriores). */
  async setModifierGroups(
    tenant: Tenant,
    productId: string,
    input: SetProductModifierGroupsInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertUuid(productId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const product = await findProduct(tx, organizationId, productId);
      const found = await tx.modifierGroup.count({ where: { organizationId, id: { in: input.groupIds } } });
      if (found !== input.groupIds.length) {
        throw badRequest('INVALID_MODIFIER_GROUP', 'Uno o más grupos de opciones no existen en este local');
      }
      const previous = await tx.productModifierGroup.findMany({
        where: { productId: product.id },
        orderBy: { sortOrder: 'asc' },
        select: { groupId: true },
      });
      await tx.productModifierGroup.deleteMany({ where: { productId: product.id } });
      await tx.productModifierGroup.createMany({
        data: input.groupIds.map((groupId, index) => ({ organizationId, productId: product.id, groupId, sortOrder: index })),
      });
      await this.audit.record(
        {
          action: 'product.modifier_groups_updated',
          organizationId,
          actorUserId,
          entityType: 'product',
          entityId: product.id,
          changes: { before: { groupIds: previous.map((link) => link.groupId) }, after: { groupIds: input.groupIds } },
          ipAddress,
        },
        tx,
      );
    });
    return this.get(tenant, productId);
  }
}

async function findProduct(tx: Prisma.TransactionClient, organizationId: string, productId: string): Promise<Product> {
  const product = await tx.product.findFirst({ where: { id: productId, organizationId } });
  if (!product) {
    throw new NotFoundException(NOT_FOUND);
  }
  return product;
}

async function assertCategory(tx: Prisma.TransactionClient, organizationId: string, categoryId: string): Promise<void> {
  const category = await tx.category.findFirst({ where: { id: categoryId, organizationId }, select: { id: true } });
  if (!category) {
    throw badRequest('INVALID_CATEGORY', 'La categoría no existe en este local');
  }
}

/** Sin distinguir mayúsculas, dentro de la misma categoría. */
async function assertNameFree(
  tx: Prisma.TransactionClient,
  organizationId: string,
  categoryId: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const taken = await tx.product.findFirst({
    where: {
      organizationId,
      categoryId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId && { id: { not: exceptId } }),
    },
    select: { id: true },
  });
  if (taken) {
    throw conflict('PRODUCT_NAME_TAKEN', 'Ya existe un producto con ese nombre en la categoría');
  }
}

async function assertSkuFree(
  tx: Prisma.TransactionClient,
  organizationId: string,
  sku: string,
  exceptId?: string,
): Promise<void> {
  const taken = await tx.product.findFirst({
    where: { organizationId, sku, ...(exceptId && { id: { not: exceptId } }) },
    select: { id: true },
  });
  if (taken) {
    throw conflict('SKU_TAKEN', 'Ya existe un producto con ese SKU');
  }
}

function auditable(product: Product) {
  return {
    categoryId: product.categoryId,
    name: product.name,
    description: product.description,
    price: product.price,
    sku: product.sku,
    isActive: product.isActive,
  };
}

function toResponse(product: Product) {
  return {
    id: product.id,
    ...auditable(product),
    sortOrder: product.sortOrder,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function toDetail(product: ProductWithGroups) {
  return {
    ...toResponse(product),
    modifierGroups: product.modifierGroups.map((link) => link.group),
  };
}
