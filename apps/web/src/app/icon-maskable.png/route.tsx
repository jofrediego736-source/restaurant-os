import { appIcon } from "@/lib/app-icon";

/** Ícono de la app instalable (512×512, maskable). Se genera en el build. */
export function GET() {
  return appIcon(512, { maskable: true });
}
