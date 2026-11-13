import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { conflict } from '../common/errors.js';
import type { Category, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertSameItems, assertUuid, emptyToNull, nextPosition, translateUniqueViolation } from './catalog.common.js';
import type { CreateCategoryInput, ReorderInput, UpdateCategoryInput } from './catalog.schemas.js';

const NOT_FOUND = 'Categoría no encontrada';
const AUDITED_FIELDS = ['name', 'description', 'isActive'] as const;

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Categorías del local en el orden del menú, incluidas las archivadas (isActive: false). */
  async list(tenant: Tenant) {
    const categories = await this.prisma.category.findMany({
      where: { organizationId: tenant.organizationId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { products: true } } },
    });
    return categories.map(toResponse);
  }

  async get(tenant: Tenant, categoryId: string) {
    assertUuid(categoryId, NOT_FOUND);
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, organizationId: tenant.organizationId },
      include: { _count: { select: { products: true } } },
    });
    if (!category) {
      throw new NotFoundException(NOT_FOUND);
    }
    return toResponse(category);
  }

  /** Crea la categoría al final del menú. */
  async create(tenant: Tenant, input: CreateCategoryInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    try {
      const category = await this.prisma.$transaction(async (tx) => {
        await assertNameFree(tx, organizationId, input.name);
        const { _max } = await tx.category.aggregate({ where: { organizationId }, _max: { sortOrder: true } });
        const created = await tx.category.create({
          data: {
            ...emptyToNull(input, ['description']),
            organizationId,
            sortOrder: nextPosition(_max.sortOrder),
          },
        });
        await this.audit.record(
          {
            action: 'category.created',
            organizationId,
            actorUserId,
            entityType: 'category',
            entityId: created.id,
            changes: { after: auditable(created) },
            ipAddress,
          },
          tx,
        );
        return created;
      });
      return toResponse({ ...category, _count: { products: 0 } });
    } catch (error) {
      throw translateUniqueViolation(error);
    }
  }

  /** Edita la categoría o la archiva (isActive: false). */
  async update(tenant: Tenant, categoryId: string, input: UpdateCategoryInput, actorUserId: string, ipAddress?: string) {
    assertUuid(categoryId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      await this.prisma.$transaction(async (tx) => {
        const before = await findCategory(tx, organizationId, categoryId);
        if (input.name !== undefined) {
          await assertNameFree(tx, organizationId, input.name, before.id);
        }
        const after = await tx.category.update({
          where: { id: before.id },
          data: emptyToNull(input, ['description']),
        });
        const changes = auditDiff(auditable(before), auditable(after), AUDITED_FIELDS);
        if (changes) {
          await this.audit.record(
            {
              action: 'category.updated',
              organizationId,
              actorUserId,
              entityType: 'category',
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
    return this.get(tenant, categoryId);
  }

  /** Borra una categoría vacía. Con productos, hay que moverlos o archivar la categoría. */
  async remove(tenant: Tenant, categoryId: string, actorUserId: string, ipAddress?: string): Promise<void> {
    assertUuid(categoryId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const category = await findCategory(tx, organizationId, categoryId);
      const products = await tx.product.count({ where: { organizationId, categoryId } });
      if (products > 0) {
        throw conflict(
          'CATEGORY_NOT_EMPTY',
          'La categoría tiene productos: muévelos a otra categoría o archívala en vez de borrarla',
        );
      }
      await tx.category.delete({ where: { id: category.id } });
      await this.audit.record(
        {
          action: 'category.deleted',
          organizationId,
          actorUserId,
          entityType: 'category',
          entityId: category.id,
          changes: { before: auditable(category) },
          ipAddress,
        },
        tx,
      );
    });
  }

  /** Reordena todas las categorías del local según la lista recibida. */
  async reorder(tenant: Tenant, input: ReorderInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.category.findMany({ where: { organizationId }, select: { id: true } });
      assertSameItems(
        current.map((category) => category.id),
        input.ids,
      );
      for (const [index, id] of input.ids.entries()) {
        await tx.category.updateMany({ where: { id, organizationId }, data: { sortOrder: index } });
      }
      await this.audit.record(
        {
          action: 'categories.reordered',
          organizationId,
          actorUserId,
          entityType: 'category',
          changes: { after: { order: input.ids } },
          ipAddress,
        },
        tx,
      );
    });
    return this.list(tenant);
  }
}

async function findCategory(tx: Prisma.TransactionClient, organizationId: string, categoryId: string): Promise<Category> {
  const category = await tx.category.findFirst({ where: { id: categoryId, organizationId } });
  if (!category) {
    throw new NotFoundException(NOT_FOUND);
  }
  return category;
}

/** Sin distinguir mayúsculas: "Rolls" y "rolls" serían la misma categoría para el cliente. */
async function assertNameFree(
  tx: Prisma.TransactionClient,
  organizationId: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const taken = await tx.category.findFirst({
    where: {
      organizationId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId && { id: { not: exceptId } }),
    },
    select: { id: true },
  });
  if (taken) {
    throw conflict('CATEGORY_NAME_TAKEN', 'Ya existe una categoría con ese nombre');
  }
}

function auditable(category: Category) {
  return { name: category.name, description: category.description, isActive: category.isActive };
}

function toResponse(category: Category & { _count: { products: number } }) {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
    productCount: category._count.products,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}
