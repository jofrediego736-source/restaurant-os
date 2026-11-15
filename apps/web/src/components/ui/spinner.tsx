/** Indicador de carga con texto para lectores de pantalla. */
export function Spinner({ label = "Cargando…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 text-sm text-slate-600">
      <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      {label}
    </div>
  );
}
