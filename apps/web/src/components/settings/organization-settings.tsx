"use client";

import { useState, type FormEvent } from "react";
import { useCurrentOrganization } from "@/components/panel/panel-shell";
import { useSession } from "@/components/panel/session-provider";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api/client";
import type { OrganizationSettings as Settings } from "@/lib/api/types";
import { timeZoneOptions } from "@/lib/timezones";
import { useAction } from "@/lib/use-action";
import { useApiData } from "@/lib/use-api-data";

/** Zonas que conoce el navegador (todos los actuales lo soportan; si no, solo las de Chile). */
function browserTimeZones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}

/**
 * Datos del local (organization.manage): nombre y zona horaria. La dirección web y la moneda se
 * muestran pero no se editan (la API rechaza cambiar la moneda: los montos son pesos enteros).
 */
export function OrganizationSettingsForm() {
  const organization = useCurrentOrganization();
  const settings = useApiData<Settings>(organization ? `/orgs/${organization.id}` : null);

  if (settings.error) {
    return <Alert tone="error">{settings.error}</Alert>;
  }
  if (!settings.data) {
    return <Spinner label="Cargando…" />;
  }
  // Tras guardar, los campos ya muestran lo guardado: el formulario no se reinicia (así se ve el aviso).
  return <Form key={settings.data.id} settings={settings.data} onSaved={settings.setData} />;
}

function Form({ settings, onSaved }: { settings: Settings; onSaved: (settings: Settings) => void }) {
  const { refresh } = useSession();
  const [name, setName] = useState(settings.name);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [saved, setSaved] = useState(false);
  const { run, pending, error } = useAction();
  const [zones] = useState(() => timeZoneOptions(settings.timezone, browserTimeZones()));
  const changed = name.trim() !== settings.name || timezone !== settings.timezone;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (timezone !== settings.timezone && !window.confirm("¿Cambiar la zona horaria? Afecta a qué día pertenecen los pedidos desde ahora y las horas de los reportes.")) {
      return;
    }
    setSaved(false);
    const ok = await run(async () => {
      const body = { ...(name.trim() !== settings.name && { name: name.trim() }), ...(timezone !== settings.timezone && { timezone }) };
      onSaved(await api<Settings>(`/orgs/${settings.id}`, { method: "PATCH", body }));
      // El nombre también aparece en el menú lateral y en la lista de locales.
      await refresh();
    });
    setSaved(ok);
  }

  return (
    <Card className="max-w-2xl">
      <form onSubmit={submit} className="flex flex-col gap-5">
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">Cambios guardados.</Alert>}
        <TextField label="Nombre del local" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="org-timezone" className="text-sm font-medium text-slate-800">
            Zona horaria
          </label>
          <select
            id="org-timezone"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            aria-describedby="org-timezone-hint"
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base"
          >
            {zones.map(([zone, label]) => (
              <option key={zone} value={zone}>
                {label}
              </option>
            ))}
          </select>
          <p id="org-timezone-hint" className="text-sm text-slate-600">
            Define a qué día pertenece cada pedido (la numeración se reinicia cada día) y las horas de los reportes. Un cambio rige desde
            ese momento.
          </p>
        </div>
        <TextField label="Dirección web" value={settings.slug} readOnly disabled hint="No se puede cambiar: rompería los enlaces que ya compartiste." />
        <TextField
          label="Moneda"
          value={settings.currency === "CLP" ? "Peso chileno (CLP)" : settings.currency}
          readOnly
          disabled
          hint="Por ahora todos los montos están en esta moneda."
        />
        <Button type="submit" className="self-start" loading={pending} disabled={!changed || name.trim() === ""}>
          Guardar
        </Button>
      </form>
    </Card>
  );
}
