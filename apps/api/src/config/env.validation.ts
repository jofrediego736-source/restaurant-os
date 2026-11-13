export type EnvironmentVariables = {
  DATABASE_URL: string;
  PORT: number;
};

/**
 * Valida las variables de entorno al arrancar la API.
 * Si alguna es inválida, la aplicación no inicia.
 * Los mensajes de error nunca incluyen los valores (pueden contener secretos).
 */
export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const errors: string[] = [];

  const databaseUrl = config.DATABASE_URL;
  if (typeof databaseUrl !== 'string' || databaseUrl.trim() === '') {
    errors.push('DATABASE_URL es obligatoria');
  } else if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    errors.push('DATABASE_URL debe comenzar con postgresql:// o postgres://');
  }

  const port = Number(config.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT debe ser un número entero entre 1 y 65535');
  }

  if (errors.length > 0) {
    throw new Error(`Variables de entorno inválidas:\n- ${errors.join('\n- ')}`);
  }

  return { DATABASE_URL: databaseUrl as string, PORT: port };
}
