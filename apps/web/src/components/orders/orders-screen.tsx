"use client";

import { useState } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api/client";
import type { Branch, OrderSummary } from "@/lib/api/types";
import { readPreference, writePreference } from "@/lib/browser-storage";
import { formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/format";
import { ordersQuery, PAYMENT_LABEL, STATUS_LABEL, todayIso, TYPE_LABEL, type OrderFilters, type StatusFilter } from "@/lib/orders";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";
import { PaymentBadge, StatusBadge } from "./order-badges";
import { OrderDetailDrawer } from "./order-detail";

type Page = { items: OrderSummary[]; nextCursor: string | null };

const STATUS_OPTIONS: [StatusFilter, string][] = [
  ["active", "Activos"],
  ["RECEIVED", STATUS_LABEL.RECEIVED],
  ["PREPARING", STATUS_LABEL.PREPARING],
  ["READY", STATUS_LABEL.READY],
  ["COMPLETED", STATUS_LABEL.COMPLETED],
  ["CANCELLED", STATUS_LABEL.CANCELLED],
  ["all", "Todos"],
];

/** Lista de pedidos de una sucursal, con filtros, y el detalle de cada uno para avanzarlo o cobrarlo. */
export function OrdersScreen() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const [chosenBranchId, setChosenBranchId] = useState<string | null>(() => readPreference("orders-branch"));
  const [filters, setFilters] = useState<OrderFilters>(() => ({ status: "active", payment: "all", date: todayIso() }));
  const activeBranches = branches.data?.filter((branch) => branch.isActive) ?? [];
  const branch = activeBranches.find((item) => item.id === chosenBranchId) ?? activeBranches[0] ?? null;
  const ordersPath = orgPath && branch ? `${orgPath}/branches/${branch.id}/orders` : null;
  const listPath = ordersPath && `${ordersPath}?${ordersQuery(filters)}`;
  const firstPage = useApiData<Page>(listPath);
  // Páginas siguientes ("Cargar más"), solo válidas para la consulta con que se pidieron.
  const [more, setMore] = useState<{ path: string; items: OrderSummary[]; nextCursor: string | null } | null>(null);
  const loadMore = useAction();
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);

  if (!organization) {
    return null;
  }
  if (!can(organization, "orders.view")) {
    return <Alert tone="error">No tienes permiso para ver pedidos.</Alert>;
  }
  if (branches.error) {
    return <Alert tone="error">{branches.error}</Alert>;
  }
  if (!branches.data) {
    return <Spinner label="Cargando sucursales…" />;
  }
  if (!branch || !ordersPath || !listPath) {
    return <Alert>No tienes sucursales activas asignadas.</Alert>;
  }

  const extra = more?.path === listPath ? more : null;
  const items = [...(firstPage.data?.items ?? []), ...(extra?.items ?? [])];
  const nextCursor = extra ? extra.nextCursor : (firstPage.data?.nextCursor ?? null);

  function update(change: Partial<OrderFilters>) {
    setFilters((current) => ({ ...current, ...change }));
  }

  function refresh() {
    setMore(null);
    firstPage.reload();
  }

  async function fetchMore() {
    if (!nextCursor || !ordersPath || !listPath) {
      return;
    }
    await loadMore.run(async () => {
      const page = await api<Page>(`${ordersPath}?${ordersQuery(filters, nextCursor)}`);
      setMore({ path: listPath, items: [...(extra?.items ?? []), ...page.items], nextCursor: page.nextCursor });
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Pedidos</h1>
        <Button variant="secondary" onClick={refresh}>
          Actualizar
        </Button>
      </div>

      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          id="orders-branch"
          label="Sucursal"
          value={branch.id}
          onChange={(value) => {
            setChosenBranchId(value);
            writePreference("orders-branch", value);
          }}
          options={activeBranches.map((item) => [item.id, item.name])}
        />
        <SelectField
          id="orders-status"
          label="Estado"
          value={filters.status}
          onChange={(value) => update({ status: value as StatusFilter })}
          options={STATUS_OPTIONS}
        />
        <SelectField
          id="orders-payment"
          label="Pago"
          value={filters.payment}
          onChange={(value) => update({ payment: value as OrderFilters["payment"] })}
          options={[["all", "Todos"], ["UNPAID", PAYMENT_LABEL.UNPAID], ["PARTIAL", PAYMENT_LABEL.PARTIAL], ["PAID", PAYMENT_LABEL.PAID]]}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="orders-date" className="text-sm font-medium text-slate-800">
            Día
          </label>
          <div className="flex gap-2">
            <input
              id="orders-date"
              type="date"
              value={filters.date}
              onChange={(event) => update({ date: event.target.value })}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base"
            />
            {filters.date ? (
              <Button variant="ghost" onClick={() => update({ date: "" })}>
                Todos
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => update({ date: todayIso() })}>
                Hoy
              </Button>
            )}
          </div>
        </div>
      </Card>

      {firstPage.error && <Alert tone="error">{firstPage.error}</Alert>}
      {!firstPage.data && !firstPage.error && <Spinner label="Cargando pedidos…" />}
      {firstPage.data && items.length === 0 && (
        <Card>
          <p className="text-sm text-slate-700">No hay pedidos con estos filtros.</p>
        </Card>
      )}

      {items.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((order) => (
            <li key={order.id}>
              <button
                type="button"
                onClick={() => setOpenOrderId(order.id)}
                className="flex min-h-11 w-full flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-lg font-bold text-slate-900">#{order.number}</span>
                  <span className="font-semibold text-slate-900">{formatMoney(order.total)}</span>
                </div>
                <span className="text-sm text-slate-600">
                  {TYPE_LABEL[order.type]}
                  {order.tableLabel && ` · Mesa ${order.tableLabel}`}
                  {order.contactName && ` · ${order.contactName}`}
                  {` · ${order.itemCount} ${order.itemCount === 1 ? "línea" : "líneas"}`}
                </span>
                <span className="text-xs text-slate-500">{formatDateTime(order.createdAt)}</span>
                <span className="flex flex-wrap gap-2">
                  <StatusBadge status={order.status} />
                  <PaymentBadge status={order.paymentStatus} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {loadMore.error && <Alert tone="error">{loadMore.error}</Alert>}
      {nextCursor && (
        <Button variant="secondary" loading={loadMore.pending} onClick={() => void fetchMore()} className="self-center">
          Cargar más
        </Button>
      )}

      {openOrderId && (
        <OrderDetailDrawer
          organization={organization}
          branchId={branch.id}
          orderId={openOrderId}
          onClose={() => setOpenOrderId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function SelectField({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-slate-800">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </div>
  );
}
