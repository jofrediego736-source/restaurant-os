/** Interruptor accesible (role="switch"), con el estado en palabras además del color. */
export function Switch({
  checked,
  onChange,
  label,
  onText,
  offText,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Qué controla, para los lectores de pantalla ("Disponibilidad de Roll Palta"). */
  label: string;
  onText: string;
  offText: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50"
    >
      <span className={`relative h-6 w-11 rounded-full transition-colors ${checked ? "bg-emerald-600" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </span>
      <span className={checked ? "text-emerald-700" : "text-slate-600"}>{checked ? onText : offText}</span>
    </button>
  );
}
