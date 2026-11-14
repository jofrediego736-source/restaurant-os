import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { badRequest, conflict } from '../common/errors.js';
import type { ModifierGroup, ModifierOption, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertSameItems, assertUuid, nextPosition, translateInUse, translateUniqueViolation } from './catalog.common.js';
import type {
  CreateModifierGroupInput,
  CreateModifierOptionInput,
  ReorderInput,
  UpdateModifierGroupInput,
  UpdateModifierOptionInput,
} from './catalog.schemas.js';

const GROUP_NOT_FOUND = 'Grupo de opciones no encontrado';
const OPTION_NOT_FOUND = 'Opción no encontrada';
const GROUP_FIELDS = ['name', 'minSelect', 'maxSelect'] as const;
const OPTION_FIELDS = ['name', 'priceDelta', 'isActive'] as const;

const GROUP_DETAIL = {
  options: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
  _count: { select: { products: true } },
} satisfies Prisma.ModifierGroupInclude;

type GroupWithOptions = Prisma.ModifierGroupGetPayload<{ include: typeof GROUP_DETAIL }>;

@Injectable()
export class ModifierGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Grupos del local con sus opciones y cuántos productos los usan. */
  async list(tenant: Tenant) {
    const groups = await this.prisma.modifierGroup.findMany({
      where: { organizationId: tenant.organizationId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: GROUP_DETAIL,
    });
    return groups.map(toResponse);
  }

  async get(tenant: Tenant, groupId: string) {
    assertUuid(groupId, GROUP_NOT_FOUND);
    const group = await this.prisma.modifierGroup.findFirst({
      where: { id: groupId, organizationId: tenant.organizationId },
      include: GROUP_DETAIL,
    });
    if (!group) {
      throw new NotFoundException(GROUP_NOT_FOUND);
    }
    return toResponse(group);
  }

  async create(tenant: Tenant, input: CreateModifierGroupInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    const group = await this.prisma.$transaction(async (tx) => {
      const created = await tx.modifierGroup.create({ data: { ...input, organizationId } });
      await this.audit.record(
        {
          action: 'modifier_group.created',
          organizationId,
          actorUserId,
          entityType: 'modifier_group',
          entityId: created.id,
          changes: { after: groupAuditable(created) },
          ipAddress,
        },
        tx,
      );
      return created;
    });
    return this.get(tenant, group.id);
  }

  /** Edita el nombre o las reglas de elección. El mínimo nunca puede superar al máximo. */
  async update(tenant: Tenant, groupId: string, input: UpdateModifierGroupInput, actorUserId: string, ipAddress?: string) {
    assertUuid(groupId, GROUP_NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const before = await findGroup(tx, organizationId, groupId);
      const minSelect = input.minSelect ?? before.minSelect;
      const maxSelect = input.maxSelect ?? before.maxSelect;
      if (minSelect > maxSelect) {
        throw badRequest('INVALID_SELECTION_RANGE', 'El mínimo de opciones no puede superar al máximo');
      }
      const after = await tx.modifierGroup.update({ where: { id: before.id }, data: input });
      const changes = auditDiff(groupAuditable(before), groupAuditable(after), GROUP_FIELDS);
      if (changes) {
        await this.audit.record(
          {
            action: 'modifier_group.updated',
            organizationId,
            actorUserId,
            entityType: 'modifier_group',
            entityId: after.id,
            changes,
            ipAddress,
          },
          tx,
        );
      }
    });
    return this.get(tenant, groupId);
  }

  /**
   * Borra el grupo y sus opciones, solo si ningún producto lo usa y ninguna de sus opciones se
   * vendió (409 CATALOG_ITEM_IN_USE: archiva las opciones en vez de borrar el grupo).
   */
  async remove(tenant: Tenant, groupId: string, actorUserId: string, ipAddress?: string): Promise<void> {
    assertUuid(groupId, GROUP_NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      await this.prisma.$transaction(async (tx) => {
        const group = await findGroup(tx, organizationId, groupId);
        const products = await tx.productModifierGroup.count({ where: { organizationId, groupId } });
        if (products > 0) {
          throw conflict('MODIFIER_GROUP_IN_USE', 'Hay productos que usan este grupo: quítalo de ellos antes de borrarlo');
        }
        await tx.modifierGroup.delete({ where: { id: group.id } });
        await this.audit.record(
          {
            action: 'modifier_group.deleted',
            organizationId,
            actorUserId,
            entityType: 'modifier_group',
            entityId: group.id,
            changes: { before: groupAuditable(group) },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      throw translateInUse(error);
    }
  }

  // ─── Opciones ─────────────────────────────────────────────────────────────

  /** Agrega una opción al final del grupo. */
  async createOption(
    tenant: Tenant,
    groupId: string,
    input: CreateModifierOptionInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertUuid(groupId, GROUP_NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      await this.prisma.$transaction(async (tx) => {
        const group = await findGroup(tx, organizationId, groupId);
        await assertOptionNameFree(tx, organizationId, group.id, input.name);
        const { _max } = await tx.modifierOption.aggregate({
          where: { organizationId, groupId: group.id },
          _max: { sortOrder: true },
        });
        const created = await tx.modifierOption.create({
          data: { ...input, organizationId, groupId: group.id, sortOrder: nextPosition(_max.sortOrder) },
        });
        await this.audit.record(
          {
            action: 'modifier_option.created',
            organizationId,
            actorUserId,
            entityType: 'modifier_option',
            entityId: created.id,
            changes: { after: { groupId: group.id, ...optionAuditable(created) } },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      throw translateUniqueViolation(error);
    }
    return this.get(tenant, groupId);
  }

  /** Edita la opción o la archiva (isActive: false). */
  async updateOption(
    tenant: Tenant,
    groupId: string,
    optionId: string,
    input: UpdateModifierOptionInput,
    actorUserId: string,
    ipAddress?: string,
  ) {
    assertUuid(groupId, GROUP_NOT_FOUND);
    assertUuid(optionId, OPTION_NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      await this.prisma.$transaction(async (tx) => {
        const before = await findOption(tx, organizationId, groupId, optionId);
        if (input.name !== undefined) {
          await assertOptionNameFree(tx, organizationId, groupId, input.name, before.id);
        }
        const after = await tx.modifierOption.update({ where: { id: before.id }, data: input });
        const changes = auditDiff(optionAuditable(before), optionAuditable(after), OPTION_FIELDS);
        if (changes) {
          await this.audit.record(
            {
              action: 'modifier_option.updated',
              organizationId,
              actorUserId,
              entityType: 'modifier_option',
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
    return this.get(tenant, groupId);
  }

  /**
   * Borra la opción. Una opción ya vendida no se borra (409 CATALOG_ITEM_IN_USE): se archiva
   * (isActive: false).
   */
  async removeOption(tenant: Tenant, groupId: string, optionId: string, actorUserId: string, ipAddress?: string) {
    assertUuid(groupId, GROUP_NOT_FOUND);
    assertUuid(optionId, OPTION_NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      await this.prisma.$transaction(async (tx) => {
        const option = await findOption(tx, organizationId, groupId, optionId);
        await tx.modifierOption.delete({ where: { id: option.id } });
        await this.audit.record(
          {
            action: 'modifier_option.deleted',
            organizationId,
            actorUserId,
            entityType: 'modifier_option',
            entityId: option.id,
            changes: { before: { groupId, ...optionAuditable(option) } },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      throw translateInUse(error);
    }
    return this.get(tenant, groupId);
  }

  /** Reordena todas las opciones del grupo según la lista recibida. */
  async reorderOptions(tenant: Tenant, groupId: string, input: ReorderInput, actorUserId: string, ipAddress?: string) {
    assertUuid(groupId, GROUP_NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const group = await findGroup(tx, organizationId, groupId);
      const current = await tx.modifierOption.findMany({ where: { organizationId, groupId: group.id }, select: { id: true } });
      assertSameItems(
        current.map((option) => option.id),
        input.ids,
      );
      for (const [index, id] of input.ids.entries()) {
        await tx.modifierOption.updateMany({ where: { id, organizationId, groupId: group.id }, data: { sortOrder: index } });
      }
      await this.audit.record(
        {
          action: 'modifier_options.reordered',
          organizationId,
          actorUserId,
          entityType: 'modifier_group',
          entityId: group.id,
          changes: { after: { order: input.ids } },
          ipAddress,
        },
        tx,
      );
    });
    return this.get(tenant, groupId);
  }
}

async function findGroup(tx: Prisma.TransactionClient, organizationId: string, groupId: string): Promise<ModifierGroup> {
  const group = await tx.modifierGroup.findFirst({ where: { id: groupId, organizationId } });
  if (!group) {
    throw new NotFoundException(GROUP_NOT_FOUND);
  }
  return group;
}

/** La opción, solo si pertenece a ese grupo y a ese local. */
async function findOption(
  tx: Prisma.TransactionClient,
  organizationId: string,
  groupId: string,
  optionId: string,
): Promise<ModifierOption> {
  const option = await tx.modifierOption.findFirst({ where: { id: optionId, groupId, organizationId } });
  if (!option) {
    throw new NotFoundException(OPTION_NOT_FOUND);
  }
  return option;
}

/** Sin distinguir mayúsculas, dentro del mismo grupo. */
async function assertOptionNameFree(
  tx: Prisma.TransactionClient,
  organizationId: string,
  groupId: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const taken = await tx.modifierOption.findFirst({
    where: {
      organizationId,
      groupId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId && { id: { not: exceptId } }),
    },
    select: { id: true },
  });
  if (taken) {
    throw conflict('OPTION_NAME_TAKEN', 'Ya existe una opción con ese nombre en el grupo');
  }
}

function groupAuditable(group: ModifierGroup) {
  return { name: group.name, minSelect: group.minSelect, maxSelect: group.maxSelect };
}

function optionAuditable(option: ModifierOption) {
  return { name: option.name, priceDelta: option.priceDelta, isActive: option.isActive };
}

function toResponse(group: GroupWithOptions) {
  return {
    id: group.id,
    ...groupAuditable(group),
    productCount: group._count.products,
    options: group.options.map((option) => ({
      id: option.id,
      ...optionAuditable(option),
      sortOrder: option.sortOrder,
    })),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  };
}
