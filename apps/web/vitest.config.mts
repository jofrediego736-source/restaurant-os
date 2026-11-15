import { defineConfig } from "vitest/config";

// Pruebas de la lógica del panel (sin navegador): reenvío a la API, errores, formatos.
// Las pruebas de componentes con Testing Library se agregarán más adelante.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
