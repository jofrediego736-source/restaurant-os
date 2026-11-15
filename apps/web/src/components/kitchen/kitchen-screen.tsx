"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api, ApiError } from "@/lib/api/client";
import type { Branch, KitchenOrder, OrderStatus } from "@/lib/api/types";
import { readPreference, writePreference } from "@/lib/browser-storage";
import {
  byStatusOldestFirst,
  formatWait,
  KITCHEN_COLUMNS,
  minutesSince,
  newOrderIds,
  parseThresholds,
  urgency,
  type UrgencyThresholds,
} from "@/lib/kitchen";
import { nextStep, TYPE_LABEL } from "@/lib/orders";
import { can } from "@/lib/permissions";
import { useApiData } from "@/lib/use-api-data";

const REFRESH_MS = 5_000;
type Page = { items: KitchenOrder[]; nextCursor: string | null };
/** Últimos pedidos recibidos de la API. Un corte de conexión conserva lo último y lo avisa. */
type Feed = { path: string; orders: KitchenOrder[]; truncated: boolean; error: string | null; updatedAt: number };

const URGENCY_CLASS = {
  normal: "border-slate-200 bg-white",
  warning: "border-amber-400 bg-amber-50",
  late: "border-red-500 bg-red-50",
} as const;

/** Dos tonos cortos con Web Audio (sin archivos de sonido). */
function beep(context: AudioContext) {
  for (const [offset, frequency] of [
    [0, 880],
    [0.25, 1320],
  ] as const) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.3, context.currentTime + offset);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + offset + 0.2);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(context.currentTime + offset);
    oscillator.stop(context.currentTime + offset + 0.2);
  }
}

/**
 * Pantalla de cocina: pedidos activos de una sucursal en tres columnas (pestañas en pantallas
 * angostas), con tiempo de espera por colores. Se actualiza cada 5 segundos.
 */
export function KitchenScreen() {
  const organization = useCurrentOrganization();
  const orgPath = organization ? `/orgs/${organization.id}` : null;
  const branches = useApiData<Branch[]>(orgPath && `${orgPath}/branches`);
  const [chosenBranchId, setChosenBranchId] = useState<string | null>(() => readPreference("kitchen-branch"));
  const [thresholds, setThresholds] = useState<UrgencyThresholds>(() => parseThresholds(readPreference("kitchen-thresholds")));
  const [feed, setFeed] = useState<Feed | null>(null);
  const [version, setVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<OrderStatus>("RECEIVED");
  const [soundOn, setSoundOn] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<{ path: string; ids: Set<string> } | null>(null);

  const activeBranches = branches.data?.filter((branch) => branch.isActive) ?? [];
  const branch = activeBranches.find((item) => item.id === chosenBranchId) ?? activeBranches[0] ?? null;
  const ordersPath = orgPath && branch ? `${orgPath}/branches/${branch.id}/orders` : null;
  // Sin filtro de día: un pedido de anoche que siga abierto también debe verse.
  const listPath = ordersPath && `${ordersPath}?status=RECEIVED,PREPARING,READY&include=items&limit=100`;

  // Consulta periódica. El estado solo cambia al llegar la respuesta.
  useEffect(() => {
    if (!listPath) {
      return;
    }
    let active = true;
    let controller: AbortController | null = null;
    const load = () => {
      if (document.visibilityState === "hidden") {
        return;
      }
      controller?.abort();
      controller = new AbortController();
      api<Page>(listPath, { signal: controller.signal })
        .then((page) => {
          if (!active) {
            return;
          }
          const previous = seen.current?.path === listPath ? seen.current.ids : null;
          if (newOrderIds(previous, page.items).length > 0 && audio.current) {
            beep(audio.current);
          }
          seen.current = { path: listPath, ids: new Set(page.items.map((order) => order.id)) };
          setFeed({ path: listPath, orders: page.items, truncated: page.nextCursor !== null, error: null, updatedAt: Date.now() });
        })
        .catch((caught: unknown) => {
          if (!active || (caught instanceof DOMException && caught.name === "AbortError")) {
            return;
          }
          const message = caught instanceof ApiError ? caught.message : "No se pudo actualizar.";
          setFeed((current) =>
            current?.path === listPath ? { ...current, error: message } : { path: listPath, orders: [], truncated: false, error: message, updatedAt: 0 },
          );
        });
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [listPath, version]);

  // Reloj para los tiempos de espera.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Pantalla siempre encendida mientras esta sección está abierta (si el navegador lo permite).
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const request = () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) {
        return;
      }
      navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (active) {
            lock = sentinel;
          } else {
            void sentinel.release();
          }
        })
        .catch(() => {
          // Sin permiso (batería baja, navegador): la pantalla se apaga según el equipo.
        });
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, []);

  const advance = useCallback(
    async (order: KitchenOrder) => {
      const step = nextStep(order.status);
      if (!step || !ordersPath) {
        return;
      }
      setPending(order.id);
      setActionError(null);
      try {
        await api(`${ordersPath}/${order.id}/status`, { method: "POST", body: { status: step.status } });
      } catch (caught) {
        setActionError(caught instanceof ApiError ? caught.message : "No se pudo cambiar el estado.");
      } finally {
        setPending(null);
        setVersion((current) => current + 1);
      }
    },
    [ordersPath],
  );

  if (!organization) {
    return null;
  }
  if (!can(organization, "orders.view")) {
    return <Alert tone="error">No tienes permiso para ver los pedidos.</Alert>;
  }
  if (branches.error) {
    return <Alert tone="error">{branches.error}</Alert>;
  }
  if (!branches.data) {
    return <Spinner label="Cargando sucursales…" />;
  }
  if (!branch || !listPath) {
    return <Alert>No tienes sucursales activas asignadas.</Alert>;
  }

  const current = feed?.path === listPath ? feed : null;
  const canAdvance = can(organization, "orders.update_status");

  function enableSound() {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume();
      beep(audio.current);
      setSoundOn(true);
    } catch {
      setSoundOn(false);
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-slate-900">Cocina</h1>
          <label htmlFor="kitchen-branch" className="sr-only">
            Sucursal
          </label>
          <select
            id="kitchen-branch"
            value={branch.id}
            onChange={(event) => {
              setChosenBranchId(event.target.value);
              writePreference("kitchen-branch", event.target.value);
            }}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
          >
            {activeBranches.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={soundOn ? "secondary" : "primary"} onClick={enableSound}>
            {soundOn ? "🔔 Sonido activo" : "Activar sonido"}
          </Button>
          <Button variant="secondary" onClick={toggleFullscreen}>
            Pantalla completa
          </Button>
          <Button variant="ghost" onClick={() => setSettingsOpen(true)}>
            Tiempos
          </Button>
        </div>
      </div>

      {current?.error && (
        <Alert tone="error">
          Sin conexión con el servidor: se muestran los últimos pedidos recibidos. Reintentando… ({current.error})
        </Alert>
      )}
      {actionError && <Alert tone="error">{actionError}</Alert>}
      {current?.truncated && <Alert>Hay más de 100 pedidos activos: se muestran los 100 más recientes.</Alert>}

      {!current ? (
        <Spinner label="Cargando pedidos…" />
      ) : (
        <>
          {/* En pantallas angostas, una columna a la vez. */}
          <div role="tablist" aria-label="Estados" className="grid grid-cols-3 gap-2 lg:hidden">
            {KITCHEN_COLUMNS.map((column) => (
              <button
                key={column.status}
                type="button"
                role="tab"
                aria-selected={tab === column.status}
                onClick={() => setTab(column.status)}
                className={`min-h-11 rounded-lg border px-2 text-sm font-semibold ${tab === column.status ? "border-brand bg-brand-soft text-brand" : "border-slate-300 bg-white text-slate-700"}`}
              >
                {column.label} ({byStatusOldestFirst(current.orders, column.status).length})
              </button>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            {KITCHEN_COLUMNS.map((column) => {
              const orders = byStatusOldestFirst(current.orders, column.status);
              return (
                <section
                  key={column.status}
                  aria-label={column.label}
                  className={`flex-col gap-3 ${tab === column.status ? "flex" : "hidden"} lg:flex`}
                >
                  <h2 className="hidden text-sm font-semibold uppercase tracking-wide text-slate-500 lg:block">
                    {column.label} ({orders.length})
                  </h2>
                  {orders.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500">Sin pedidos</p>}
                  {orders.map((order) => (
                    <KitchenTicket
                      key={order.id}
                      order={order}
                      now={now}
                      thresholds={thresholds}
                      canAdvance={canAdvance}
                      pending={pending === order.id}
                      onAdvance={() => void advance(order)}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        </>
      )}

      {settingsOpen && (
        <ThresholdsDialog
          value={thresholds}
          onClose={() => setSettingsOpen(false)}
          onSave={(value) => {
            setThresholds(value);
            writePreference("kitchen-thresholds", JSON.stringify(value));
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}

function KitchenTicket({
  order,
  now,
  thresholds,
  canAdvance,
  pending,
  onAdvance,
}: {
  order: KitchenOrder;
  now: number;
  thresholds: UrgencyThresholds;
  canAdvance: boolean;
  pending: boolean;
  onAdvance: () => void;
}) {
  const minutes = minutesSince(order.createdAt, now);
  const level = order.status === "READY" ? "normal" : urgency(minutes, thresholds);
  const step = nextStep(order.status);
  const shortLabel: Record<string, string> = { PREPARING: "Empezar", READY: "Listo", COMPLETED: "Entregado" };

  return (
    <article className={`flex flex-col gap-3 rounded-xl border-2 p-4 shadow-sm ${URGENCY_CLASS[level]}`}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-3xl font-bold text-slate-900">#{order.number}</p>
          <p className="text-base font-medium text-slate-700">
            {order.type === "DINE_IN" && order.tableLabel ? `Mesa ${order.tableLabel}` : TYPE_LABEL[order.type]}
            {order.contactName && ` · ${order.contactName}`}
          </p>
        </div>
        <p className={`text-xl font-bold ${level === "late" ? "text-red-700" : level === "warning" ? "text-amber-700" : "text-slate-600"}`}>
          {formatWait(minutes)}
        </p>
      </header>
      <ul className="flex flex-col gap-2">
        {order.items.map((item) => (
          <li key={item.id} className="text-lg leading-snug text-slate-900">
            <span className="font-bold">{item.quantity} ×</span> {item.productName}
            {item.modifiers.length > 0 && <span className="block pl-6 text-base text-slate-700">{item.modifiers.map((modifier) => modifier.optionName).join(", ")}</span>}
            {item.notes && <span className="block pl-6 text-base font-semibold text-amber-800">⚠ {item.notes}</span>}
          </li>
        ))}
      </ul>
      {order.notes && <p className="rounded-lg bg-amber-100 p-2 text-base font-semibold text-amber-900">Nota: {order.notes}</p>}
      {canAdvance && step && (
        <Button onClick={onAdvance} loading={pending} className="min-h-14 text-lg">
          {shortLabel[step.status] ?? step.action}
        </Button>
      )}
    </article>
  );
}

function ThresholdsDialog({
  value,
  onClose,
  onSave,
}: {
  value: UrgencyThresholds;
  onClose: () => void;
  onSave: (value: UrgencyThresholds) => void;
}) {
  const [warning, setWarning] = useState(String(value.warning));
  const [late, setLate] = useState(String(value.late));
  const parsed = parseThresholds(JSON.stringify({ warning: Number(warning), late: Number(late) }));
  const valid = parsed.warning === Number(warning) && parsed.late === Number(late);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid) {
      onSave(parsed);
    }
  }

  return (
    <Dialog title="Tiempos de espera" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-slate-600">Se guardan en esta pantalla. Los pedidos listos no cambian de color.</p>
        <TextField label="Amarillo desde (minutos)" value={warning} onChange={(event) => setWarning(event.target.value)} inputMode="numeric" />
        <TextField
          label="Rojo desde (minutos)"
          value={late}
          onChange={(event) => setLate(event.target.value)}
          inputMode="numeric"
          error={valid ? undefined : "El rojo debe ser mayor que el amarillo (máximo 240 minutos)"}
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={!valid}>
            Guardar
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
