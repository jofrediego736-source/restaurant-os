/** Fecha y hora en formato chileno ("15-11-2026, 14:05"), en la zona horaria del navegador. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

/** Diferencia de caja en palabras: "Cuadra", "Faltan $500" o "Sobran $200". */
export function describeDifference(difference: number, format: (amount: number) => string): string {
  if (difference === 0) {
    return "Cuadra";
  }
  return difference < 0 ? `Faltan ${format(-difference)}` : `Sobran ${format(difference)}`;
}
