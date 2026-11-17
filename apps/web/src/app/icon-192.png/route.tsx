import { appIcon } from "@/lib/app-icon";

/** Ícono de la app instalable (192×192). Se genera en el build. */
export function GET() {
  return appIcon(192);
}
