import { Injectable, NotFoundException } from '@nestjs/common';
import { assertBranchAccess } from '../access-control/branch-access.js';
import type { Tenant } from '../access-control/tenant.js';
import { Prisma } from '../generated/prisma/client.js';
import { dayRange, fromDateColumn, toDateColumn } from '../orders/business-date.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SalesReportQuery } from './reports.schemas.js';

/** Los SUM de PostgreSQL llegan como bigint: a número (los montos en pesos caben de sobra). */
const n = (value: bigint | number | null): number => Number(value ?? 0);

/**
 * Reporte de ventas de un rango de días. Definiciones:
 * - Ventas: total de los pedidos no cancelados, por día del negocio en que se tomaron.
 * - Cobrado: pagos vigentes (no anulados) registrados en el rango, en la zona horaria del local;
 *   un pedido de ayer cobrado hoy suma a las ventas de ayer y a lo cobrado de hoy.
 * - Propinas: aparte; no suman a las ventas ni a lo cobrado.
 * Los montos incluyen IVA: es un reporte de gestión, no un documento tributario.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async sales(tenant: Tenant, query: SalesReportQuery) {
    const organizationId = tenant.organizationId;
    const branchIds = await this.branchScope(tenant, query.branchId);
    const timeZone = tenant.organization.timezone;
    const start = dayRange(query.from, timeZone).start;
    const end = dayRange(query.to, timeZone).end;
    // Sucursales: todas las del local (null) o una lista (la elegida o las asignadas).
    const onOrders = branchIds === null ? Prisma.empty : Prisma.sql`AND o.branch_id = ANY(${branchIds}::uuid[])`;
    const onSessions = branchIds === null ? Prisma.empty : Prisma.sql`AND s.branch_id = ANY(${branchIds}::uuid[])`;
    const ordersInRange = Prisma.sql`o.organization_id = ${organizationId}::uuid AND o.business_date BETWEEN ${query.from}::date AND ${query.to}::date ${onOrders}`;

    const [summary] = await this.prisma.$queryRaw<
      { orders: bigint; sales: bigint | null; cancelled_count: bigint; cancelled_amount: bigint | null; outstanding: bigint | null }[]
    >`
      SELECT count(*) FILTER (WHERE o.status <> 'CANCELLED') AS orders,
             sum(o.total) FILTER (WHERE o.status <> 'CANCELLED') AS sales,
             count(*) FILTER (WHERE o.status = 'CANCELLED') AS cancelled_count,
             sum(o.total) FILTER (WHERE o.status = 'CANCELLED') AS cancelled_amount,
             sum(o.total - o.paid_amount) FILTER (WHERE o.status <> 'CANCELLED' AND o.paid_amount < o.total) AS outstanding
      FROM orders o
      WHERE ${ordersInRange}`;

    const byDayRows = await this.prisma.$queryRaw<{ day: string; orders: bigint; sales: bigint }[]>`
      SELECT o.business_date::text AS day, count(*) AS orders, sum(o.total) AS sales
      FROM orders o
      WHERE ${ordersInRange} AND o.status <> 'CANCELLED'
      GROUP BY o.business_date`;

    const byHourRows = await this.prisma.$queryRaw<{ hour: number; orders: bigint; sales: bigint }[]>`
      SELECT extract(hour FROM o.created_at AT TIME ZONE ${timeZone})::int AS hour, count(*) AS orders, sum(o.total) AS sales
      FROM orders o
      WHERE ${ordersInRange} AND o.status <> 'CANCELLED'
      GROUP BY 1`;

    // Un producto renombrado conserva su id: se muestra con el nombre de su venta más reciente.
    const productRows = await this.prisma.$queryRaw<{ product_id: string; name: string; quantity: bigint; amount: bigint }[]>`
      SELECT i.product_id, (array_agg(i.product_name ORDER BY o.created_at DESC))[1] AS name,
             sum(i.quantity) AS quantity, sum(i.line_total) AS amount
      FROM orders o
      JOIN order_items i ON i.organization_id = o.organization_id AND i.order_id = o.id
      WHERE ${ordersInRange} AND o.status <> 'CANCELLED'
      GROUP BY i.product_id
      ORDER BY amount DESC, name ASC`;

    const branchRows = await this.prisma.$queryRaw<{ branch_id: string; name: string; orders: bigint; sales: bigint }[]>`
      SELECT o.branch_id, b.name, count(*) AS orders, sum(o.total) AS sales
      FROM orders o
      JOIN branches b ON b.organization_id = o.organization_id AND b.id = o.branch_id
      WHERE ${ordersInRange} AND o.status <> 'CANCELLED'
      GROUP BY o.branch_id, b.name
      ORDER BY sales DESC, b.name ASC`;

    const methodRows = await this.prisma.$queryRaw<
      { method_id: string; name: string; kind: string; count: bigint; amount: bigint | null; tips: bigint | null; voided: bigint }[]
    >`
      SELECT m.id AS method_id, m.name, m.kind::text AS kind,
             count(*) FILTER (WHERE p.voided_at IS NULL) AS count,
             sum(p.amount) FILTER (WHERE p.voided_at IS NULL) AS amount,
             sum(p.tip_amount) FILTER (WHERE p.voided_at IS NULL) AS tips,
             count(*) FILTER (WHERE p.voided_at IS NOT NULL) AS voided
      FROM order_payments p
      JOIN orders o ON o.organization_id = p.organization_id AND o.id = p.order_id
      JOIN payment_methods m ON m.organization_id = p.organization_id AND m.id = p.payment_method_id
      WHERE p.organization_id = ${organizationId}::uuid AND p.created_at >= ${start} AND p.created_at < ${end} ${onOrders}
      GROUP BY m.id, m.name, m.kind, m.sort_order
      ORDER BY m.sort_order ASC, m.name ASC`;

    const [cash] = await this.prisma.$queryRaw<
      { closed: bigint; with_difference: bigint; shortage: bigint | null; surplus: bigint | null }[]
    >`
      SELECT count(*) AS closed,
             count(*) FILTER (WHERE s.difference <> 0) AS with_difference,
             sum(s.difference) FILTER (WHERE s.difference < 0) AS shortage,
             sum(s.difference) FILTER (WHERE s.difference > 0) AS surplus
      FROM cash_sessions s
      WHERE s.organization_id = ${organizationId}::uuid AND s.status = 'CLOSED'
        AND s.closed_at >= ${start} AND s.closed_at < ${end} ${onSessions}`;

    const orders = n(summary?.orders ?? 0);
    const sales = n(summary?.sales ?? 0);
    const byMethod = methodRows
      .filter((row) => n(row.count) > 0)
      .map((row) => ({ methodId: row.method_id, name: row.name, kind: row.kind, count: n(row.count), amount: n(row.amount), tips: n(row.tips) }));
    const shortage = n(cash?.shortage ?? 0);
    const surplus = n(cash?.surplus ?? 0);

    return {
      from: query.from,
      to: query.to,
      branchId: query.branchId ?? null,
      timeZone,
      summary: {
        orders,
        sales,
        averageTicket: orders > 0 ? Math.round(sales / orders) : 0,
        collected: byMethod.reduce((sum, row) => sum + row.amount, 0),
        tips: byMethod.reduce((sum, row) => sum + row.tips, 0),
        outstanding: n(summary?.outstanding ?? 0),
        cancelledCount: n(summary?.cancelled_count ?? 0),
        cancelledAmount: n(summary?.cancelled_amount ?? 0),
        voidedPayments: methodRows.reduce((sum, row) => sum + n(row.voided), 0),
      },
      byDay: everyDay(query.from, query.to).map((date) => {
        const row = byDayRows.find((item) => item.day === date);
        return { date, orders: n(row?.orders ?? 0), sales: n(row?.sales ?? 0) };
      }),
      byHour: Array.from({ length: 24 }, (_, hour) => {
        const row = byHourRows.find((item) => item.hour === hour);
        return { hour, orders: n(row?.orders ?? 0), sales: n(row?.sales ?? 0) };
      }),
      byMethod,
      products: productRows.map((row) => ({ productId: row.product_id, name: row.name, quantity: n(row.quantity), amount: n(row.amount) })),
      byBranch: branchRows.map((row) => ({ branchId: row.branch_id, name: row.name, orders: n(row.orders), sales: n(row.sales) })),
      cash: { closedSessions: n(cash?.closed ?? 0), sessionsWithDifference: n(cash?.with_difference ?? 0), shortage, surplus, net: shortage + surplus },
    };
  }

  /**
   * Sucursales del reporte: la pedida (si la persona tiene acceso y es del local), todas las del
   * local (null) o, sin acceso a todas, solo las asignadas.
   */
  private async branchScope(tenant: Tenant, branchId: string | undefined): Promise<string[] | null> {
    if (branchId) {
      assertBranchAccess(tenant, branchId);
      const exists = await this.prisma.branch.count({ where: { id: branchId, organizationId: tenant.organizationId } });
      if (!exists) {
        throw new NotFoundException('Sucursal no encontrada');
      }
      return [branchId];
    }
    return tenant.allBranches ? null : tenant.branchIds;
  }
}

/** Todos los días AAAA-MM-DD entre from y to, ambos incluidos (también los sin ventas). */
export function everyDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let time = toDateColumn(from).getTime(); time <= toDateColumn(to).getTime(); time += 86_400_000) {
    days.push(fromDateColumn(new Date(time)));
  }
  return days;
}
