/** Zonas horarias de Chile, con un nombre claro; van primero en la lista. */
export const CHILE_TIME_ZONES: [string, string][] = [
  ["America/Santiago", "Chile continental (Santiago)"],
  ["America/Punta_Arenas", "Magallanes (Punta Arenas)"],
  ["Pacific/Easter", "Isla de Pascua"],
];

/**
 * Opciones del selector: las de Chile y luego todas las que conoce el navegador. La actual se
 * incluye siempre, aunque el navegador no la liste.
 */
export function timeZoneOptions(current: string, available: readonly string[]): [string, string][] {
  const chile = new Set(CHILE_TIME_ZONES.map(([zone]) => zone));
  const others = [...new Set([...available, current])].filter((zone) => zone && !chile.has(zone)).sort();
  return [...CHILE_TIME_ZONES, ...others.map((zone): [string, string] => [zone, zone.replace(/_/g, " ")])];
}
