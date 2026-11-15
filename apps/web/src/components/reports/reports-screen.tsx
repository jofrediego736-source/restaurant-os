"use client";

import { useState, type ReactNode } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import type { Branch, SalesReport } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import { todayIso } from "@/lib/orders";
import { can } from "@/lib/permissions";
import { barWidth, periodProblem, presetPeriods, shortDay, toCsv, type Period } from "@/lib/reports";
import { useApiData } from "@/lib/use-api-data";

function download(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Reportes de ventas (reports.view). Ventas = pedidos no cancelados por día del negocio; cobrado y
 * propinas = pagos vigentes del período. Montos con IVA: reporte de gestión, no tributario.
 */
export function ReportsScreen() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const [today] = useState(() => todayIso());
  const presets = presetPeriods(today);
  const [period, setPeriod] = useState<Period>(presets[0].period);
  const [branchId, setBranchId] = useState("");
  const [showAllProducts, setShowAllProducts] = useState(false);
  const problem = periodProblem(period);
  const params = new URLSearchParams({ from: period.from, to: period.to, ...(branchId && { branchId }) });
  const report = useApiData<SalesReport>(orgPath && !problem ? `${orgPath}/reports/sales?${params.toString()}` : null);

  if (!organization) {
    return null;
  }
  if (!can(organization, "reports.view")) {
    return <Alert tone="error">No tienes permiso para ver los reportes.</Alert>;
  }

  const suffix = `${period.from}-a-${period.to}`;
  const data = report.data;
  const activePreset = presets.find((preset) => preset.period.from === period.from && preset.period.to === period.to)?.key;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-slate-900">Reportes</h1>

      <Card className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Período">
          {presets.map((preset) => (
            <Button key={preset.key} variant={activePreset === preset.key ? "primary" : "secondary"} onClick={() => setPeriod(preset.period)}>
              {preset.label}
            </Button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <DateField id="report-from" label="Desde" value={period.from} onChange={(from) => setPeriod({ ...period, from })} />
          <DateField id="report-to" label="Hasta" value={period.to} onChange={(to) => setPeriod({ ...period, to })} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="report-branch" className="text-sm font-medium text-slate-800">
              Sucursal
            </label>
            <select
              id="report-branch"
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
            >
              <option value="">Todas</option>
              {branches.data?.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                  {branch.isActive ? "" : " (archivada)"}
                </option>
              ))}
            </select>
          </div>
        </div>
        {problem && <Alert tone="error">{problem}</Alert>}
      </Card>

      {report.error && <Alert tone="error">{report.error}</Alert>}
      {!problem && !data && !report.error && <Spinner label="Calculando…" />}

      {data && (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="Ventas" value={formatMoney(data.summary.sales)} strong />
            <Stat label="Pedidos" value={String(data.summary.orders)} />
            <Stat label="Ticket promedio" value={formatMoney(data.summary.averageTicket)} />
            <Stat label="Cobrado" value={formatMoney(data.summary.collected)} />
            <Stat label="Propinas" value={formatMoney(data.summary.tips)} />
            <Stat label="Por cobrar" value={formatMoney(data.summary.outstanding)} />
            <Stat label="Cancelados" value={`${data.summary.cancelledCount} · ${formatMoney(data.summary.cancelledAmount)}`} />
            <Stat label="Pagos anulados" value={String(data.summary.voidedPayments)} />
          </dl>
          <p className="text-xs text-slate-500">
            Ventas: pedidos no cancelados por día del negocio. Cobrado y propinas: pagos vigentes registrados en el período (un pedido
            de ayer cobrado hoy suma a lo cobrado de hoy). Montos con IVA; no es un documento tributario.
          </p>

          <Section
            title="Ventas por día"
            onDownload={() =>
              download(
                `ventas-por-dia-${suffix}.csv`,
                toCsv(["Día", "Pedidos", "Ventas"], data.byDay.map((row) => [row.date, row.orders, row.sales])),
              )
            }
          >
            <BarChart
              bars={data.byDay.map((row) => ({ key: row.date, label: shortDay(row.date), value: row.sales, title: `${row.date}: ${formatMoney(row.sales)} (${row.orders} pedidos)` }))}
            />
          </Section>

          <div className="grid gap-6 xl:grid-cols-2">
            <Section
              title="Por medio de pago"
              onDownload={() =>
                download(
                  `cobros-por-medio-${suffix}.csv`,
                  toCsv(["Medio de pago", "Pagos", "Monto", "Propinas"], data.byMethod.map((row) => [row.name, row.count, row.amount, row.tips])),
                )
              }
            >
              {data.byMethod.length === 0 ? (
                <Empty />
              ) : (
                <Table
                  headers={["Medio", "Pagos", "Monto", "Propinas"]}
                  rows={data.byMethod.map((row) => [row.name, String(row.count), formatMoney(row.amount), formatMoney(row.tips)])}
                />
              )}
            </Section>

            <Section
              title="Caja"
              onDownload={() =>
                download(
                  `caja-${suffix}.csv`,
                  toCsv(
                    ["Turnos cerrados", "Turnos con diferencia", "Faltantes", "Sobrantes", "Neto"],
                    [[data.cash.closedSessions, data.cash.sessionsWithDifference, data.cash.shortage, data.cash.surplus, data.cash.net]],
                  ),
                )
              }
            >
              <dl className="grid grid-cols-2 gap-3">
                <Stat label="Turnos cerrados" value={String(data.cash.closedSessions)} />
                <Stat label="No cuadraron" value={String(data.cash.sessionsWithDifference)} />
                <Stat label="Faltantes" value={formatMoney(-data.cash.shortage)} />
                <Stat label="Sobrantes" value={formatMoney(data.cash.surplus)} />
              </dl>
            </Section>
          </div>

          <Section
            title="Productos más vendidos"
            onDownload={() =>
              download(
                `productos-${suffix}.csv`,
                toCsv(["Producto", "Cantidad", "Monto"], data.products.map((row) => [row.name, row.quantity, row.amount])),
              )
            }
          >
            {data.products.length === 0 ? (
              <Empty />
            ) : (
              <>
                <HorizontalBars
                  rows={(showAllProducts ? data.products : data.products.slice(0, 10)).map((row) => ({
                    key: row.productId,
                    label: row.name,
                    detail: `${row.quantity} · ${formatMoney(row.amount)}`,
                    value: row.amount,
                  }))}
                />
                {data.products.length > 10 && (
                  <Button variant="ghost" className="self-start" onClick={() => setShowAllProducts((current) => !current)}>
                    {showAllProducts ? "Ver los 10 primeros" : `Ver todos (${data.products.length})`}
                  </Button>
                )}
              </>
            )}
          </Section>

          <Section
            title="Por hora del día"
            onDownload={() =>
              download(
                `ventas-por-hora-${suffix}.csv`,
                toCsv(["Hora", "Pedidos", "Ventas"], data.byHour.map((row) => [`${String(row.hour).padStart(2, "0")}:00`, row.orders, row.sales])),
              )
            }
          >
            <BarChart
              bars={data.byHour.map((row) => ({
                key: String(row.hour),
                label: String(row.hour).padStart(2, "0"),
                value: row.orders,
                title: `${String(row.hour).padStart(2, "0")}:00: ${row.orders} pedidos, ${formatMoney(row.sales)}`,
              }))}
            />
            <p className="text-xs text-slate-500">Cantidad de pedidos según la hora en que se tomaron.</p>
          </Section>

          {data.byBranch.length > 1 && (
            <Section
              title="Por sucursal"
              onDownload={() =>
                download(
                  `ventas-por-sucursal-${suffix}.csv`,
                  toCsv(["Sucursal", "Pedidos", "Ventas"], data.byBranch.map((row) => [row.name, row.orders, row.sales])),
                )
              }
            >
              <HorizontalBars
                rows={data.byBranch.map((row) => ({ key: row.branchId, label: row.name, detail: `${row.orders} pedidos · ${formatMoney(row.sales)}`, value: row.sales }))}
              />
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function DateField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-slate-800">
        {label}
      </label>
      <input id={id} type="date" value={value} onChange={(event) => onChange(event.target.value)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base" />
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={strong ? "text-2xl font-bold text-slate-900" : "text-lg font-semibold text-slate-900"}>{value}</dd>
    </div>
  );
}

function Section({ title, onDownload, children }: { title: string; onDownload: () => void; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <Button variant="ghost" onClick={onDownload}>
          Descargar para Excel
        </Button>
      </div>
      {children}
    </Card>
  );
}

function Empty() {
  return <p className="text-sm text-slate-600">Sin datos en este período.</p>;
}

/** Barras verticales con su etiqueta; se desplazan de lado si no caben (p. ej. 92 días en un celular). */
function BarChart({ bars }: { bars: { key: string; label: string; value: number; title: string }[] }) {
  const max = Math.max(0, ...bars.map((bar) => bar.value));
  return (
    <div className="overflow-x-auto">
      <ul className="flex h-48 min-w-full items-end gap-1" style={{ width: `max(100%, ${bars.length * 2}rem)` }}>
        {bars.map((bar) => (
          <li key={bar.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={bar.title}>
            <span className="sr-only">{bar.title}</span>
            <span className="w-full rounded-t bg-brand" style={{ height: `${Math.max(barWidth(bar.value, max), bar.value > 0 ? 2 : 0)}%` }} aria-hidden />
            <span className="text-[10px] whitespace-nowrap text-slate-500" aria-hidden>
              {bar.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HorizontalBars({ rows }: { rows: { key: string; label: string; detail: string; value: number }[] }) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-1">
          <div className="flex justify-between gap-3 text-sm">
            <span className="font-medium text-slate-900">{row.label}</span>
            <span className="shrink-0 text-slate-600">{row.detail}</span>
          </div>
          <span className="h-2 rounded-full bg-slate-100" aria-hidden>
            <span className="block h-2 rounded-full bg-brand" style={{ width: `${barWidth(row.value, max)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            {headers.map((header, index) => (
              <th key={header} className={`py-2 font-medium ${index > 0 ? "text-right" : ""}`}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]} className="border-b border-slate-100">
              {row.map((cell, index) => (
                <td key={index} className={`py-2 ${index > 0 ? "text-right" : "font-medium text-slate-900"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
