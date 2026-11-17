import type { MetadataRoute } from "next";
import { APP_NAME, APP_SHORT_NAME, BRAND_COLOR } from "@/lib/brand";

/** Manifiesto de la app instalable: pantalla completa, cualquier orientación, se abre en el panel. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/panel",
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: `${APP_NAME}: ventas, cocina, caja y reportes de tu local.`,
    lang: "es-CL",
    start_url: "/panel",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: BRAND_COLOR,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
