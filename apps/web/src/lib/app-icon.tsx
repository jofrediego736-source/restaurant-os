import { ImageResponse } from "next/og";
import { APP_NAME, BRAND_COLOR } from "./brand";

/**
 * Ícono de la app: la inicial del nombre en blanco sobre el color de la marca. "maskable" llena todo
 * el cuadro (Android lo recorta en círculo u otra forma) y deja la letra en la zona segura central.
 */
export function appIcon(size: number, { maskable = false } = {}): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: BRAND_COLOR,
          borderRadius: maskable ? 0 : size * 0.22,
          color: "white",
          fontSize: size * (maskable ? 0.42 : 0.58),
          fontWeight: 700,
        }}
      >
        {APP_NAME.charAt(0).toUpperCase()}
      </div>
    ),
    { width: size, height: size },
  );
}
