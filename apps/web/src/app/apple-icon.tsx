import { appIcon } from "@/lib/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Ícono al "Agregar a inicio" en iPhone (iOS le aplica sus propias esquinas redondeadas). */
export default function AppleIcon() {
  return appIcon(180, { maskable: true });
}
