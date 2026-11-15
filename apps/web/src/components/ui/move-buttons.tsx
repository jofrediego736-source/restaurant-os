/** Botones para subir o bajar un elemento en una lista ordenada. */
export function MoveButtons({
  label,
  onMove,
  isFirst,
  isLast,
  disabled,
}: {
  /** Nombre del elemento, para los lectores de pantalla ("Subir Rolls"). */
  label: string;
  onMove: (direction: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
  disabled?: boolean;
}) {
  const base =
    "inline-flex size-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-brand";
  return (
    <span className="inline-flex">
      <button type="button" className={base} aria-label={`Subir ${label}`} disabled={disabled || isFirst} onClick={() => onMove(-1)}>
        ↑
      </button>
      <button type="button" className={base} aria-label={`Bajar ${label}`} disabled={disabled || isLast} onClick={() => onMove(1)}>
        ↓
      </button>
    </span>
  );
}
