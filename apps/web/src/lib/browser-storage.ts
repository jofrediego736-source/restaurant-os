/**
 * Comodidades guardadas en este navegador (por ejemplo, la sucursal elegida en la tablet).
 * Puede no estar disponible (modo privado, permisos): en ese caso simplemente no se recuerda.
 */
export function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(`restaurant-os:${key}`);
  } catch {
    return null;
  }
}

export function writePreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(`restaurant-os:${key}`, value);
  } catch {
    // Sin almacenamiento disponible: no se recuerda, y la pantalla vuelve a preguntar.
  }
}
