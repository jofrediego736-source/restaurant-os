import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Los archivos comparten la base de datos de desarrollo: se ejecutan uno a la vez.
    fileParallelism: false,
    // Las pruebas del segundo factor pueden esperar hasta ~5 s a que empiece un nuevo paso de
    // 30 s del código TOTP (awaitStableStep en test/totp.ts). El límite de 5 s por defecto
    // las cortaba a veces; con margen, una prueba que de verdad se cuelgue igual se detecta.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
