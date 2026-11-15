import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tenant } from '../access-control/tenant.js';
import { auditDiff } from '../audit/audit-diff.js';
import { AuditService } from '../audit/audit.service.js';
import { assertSameItems, assertUuid, nextPosition, translateUniqueViolation } from '../catalog/catalog.common.js';
import { conflict } from '../common/errors.js';
import type { PaymentMethod, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreatePaymentMethodInput, UpdatePaymentMethodInput } from './payments.schemas.js';
import type { ReorderInput } from '../catalog/catalog.schemas.js';

const NOT_FOUND = 'Medio de pago no encontrado';
const AUDITED_FIELDS = ['name', 'kind', 'requiresReference', 'isActive'] as const;

/** Medios de pago del local: cada local define los suyos (efectivo, su POS, transferencia…). */
@Injectable()
export class PaymentMethodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Todos los medios de pago, en el orden en que se muestran al cobrar (incluidos los archivados). */
  async list(tenant: Tenant) {
    const methods = await this.prisma.paymentMethod.findMany({
      where: { organizationId: tenant.organizationId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return methods.map(toResponse);
  }

  async create(tenant: Tenant, input: CreatePaymentMethodInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    try {
      const method = await this.prisma.$transaction(async (tx) => {
        await assertNameFree(tx, organizationId, input.name);
        const { _max } = await tx.paymentMethod.aggregate({ where: { organizationId }, _max: { sortOrder: true } });
        const created = await tx.paymentMethod.create({
          data: { ...input, organizationId, sortOrder: nextPosition(_max.sortOrder) },
        });
        await this.audit.record(
          {
            action: 'payment_method.created',
            organizationId,
            actorUserId,
            entityType: 'payment_method',
            entityId: created.id,
            changes: { after: auditable(created) },
            ipAddress,
          },
          tx,
        );
        return created;
      });
      return toResponse(method);
    } catch (error) {
      throw translateUniqueViolation(error);
    }
  }

  /** Edita el medio de pago o lo archiva (isActive: false). */
  async update(tenant: Tenant, methodId: string, input: UpdatePaymentMethodInput, actorUserId: string, ipAddress?: string) {
    assertUuid(methodId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    try {
      const method = await this.prisma.$transaction(async (tx) => {
        const before = await findMethod(tx, organizationId, methodId);
        // El tipo decide qué pagos cuentan como efectivo del cajón: cambiarlo en un medio ya usado
        // descuadraría los turnos abiertos (y reescribiría el significado de los pagos pasados).
        if (input.kind !== undefined && input.kind !== before.kind && (await countPayments(tx, organizationId, before.id)) > 0) {
          throw conflict(
            'PAYMENT_METHOD_IN_USE',
            'Este medio de pago ya tiene pagos: no se puede cambiar su tipo. Crea un medio nuevo con el tipo correcto y archiva este',
          );
        }
        if (input.name !== undefined) {
          await assertNameFree(tx, organizationId, input.name, before.id);
        }
        const after = await tx.paymentMethod.update({ where: { id: before.id }, data: input });
        const changes = auditDiff(auditable(before), auditable(after), AUDITED_FIELDS);
        if (changes) {
          await this.audit.record(
            {
              action: 'payment_method.updated',
              organizationId,
              actorUserId,
              entityType: 'payment_method',
              entityId: after.id,
              changes,
              ipAddress,
            },
            tx,
          );
        }
        return after;
      });
      return toResponse(method);
    } catch (error) {
      throw translateUniqueViolation(error);
    }
  }

  /** Borra un medio de pago que nunca se usó. Si ya tiene pagos, se archiva (isActive: false). */
  async remove(tenant: Tenant, methodId: string, actorUserId: string, ipAddress?: string): Promise<void> {
    assertUuid(methodId, NOT_FOUND);
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const method = await findMethod(tx, organizationId, methodId);
      if ((await countPayments(tx, organizationId, method.id)) > 0) {
        throw conflict('PAYMENT_METHOD_IN_USE', 'Este medio de pago ya tiene pagos: no se puede eliminar, pero puedes archivarlo');
      }
      await tx.paymentMethod.delete({ where: { id: method.id } });
      await this.audit.record(
        {
          action: 'payment_method.deleted',
          organizationId,
          actorUserId,
          entityType: 'payment_method',
          entityId: method.id,
          changes: { before: auditable(method) },
          ipAddress,
        },
        tx,
      );
    });
  }

  /** Orden en que se muestran al cobrar: la lista completa, en el orden deseado. */
  async reorder(tenant: Tenant, input: ReorderInput, actorUserId: string, ipAddress?: string) {
    const organizationId = tenant.organizationId;
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.paymentMethod.findMany({ where: { organizationId }, select: { id: true } });
      assertSameItems(
        current.map((method) => method.id),
        input.ids,
      );
      for (const [index, id] of input.ids.entries()) {
        await tx.paymentMethod.updateMany({ where: { id, organizationId }, data: { sortOrder: index } });
      }
      await this.audit.record(
        {
          action: 'payment_methods.reordered',
          organizationId,
          actorUserId,
          entityType: 'payment_method',
          changes: { after: { order: input.ids } },
          ipAddress,
        },
        tx,
      );
    });
    return this.list(tenant);
  }
}

async function findMethod(tx: Prisma.TransactionClient, organizationId: string, methodId: string): Promise<PaymentMethod> {
  const method = await tx.paymentMethod.findFirst({ where: { id: methodId, organizationId } });
  if (!method) {
    throw new NotFoundException(NOT_FOUND);
  }
  return method;
}

/** Sin distinguir mayúsculas: "Efectivo" y "efectivo" serían el mismo medio para la caja. */
async function assertNameFree(
  tx: Prisma.TransactionClient,
  organizationId: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const taken = await tx.paymentMethod.findFirst({
    where: {
      organizationId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId && { id: { not: exceptId } }),
    },
    select: { id: true },
  });
  if (taken) {
    throw conflict('PAYMENT_METHOD_NAME_TAKEN', 'Ya existe un medio de pago con ese nombre');
  }
}

function auditable(method: PaymentMethod) {
  return { name: method.name, kind: method.kind, requiresReference: method.requiresReference, isActive: method.isActive };
}

function toResponse(method: PaymentMethod) {
  return {
    id: method.id,
    ...auditable(method),
    sortOrder: method.sortOrder,
    createdAt: method.createdAt,
    updatedAt: method.updatedAt,
  };
}

/** Pagos registrados con el medio, incluidos los anulados (siguen siendo parte del historial). */
function countPayments(tx: Prisma.TransactionClient, organizationId: string, paymentMethodId: string): Promise<number> {
  return tx.orderPayment.count({ where: { organizationId, paymentMethodId } });
}
