const NODE_ENVS = ['development', 'test', 'production'] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];

export type EnvironmentVariables = {
  NODE_ENV: NodeEnv;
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

  const nodeEnv = config.NODE_ENV ?? 'development';
  if (typeof nodeEnv !== 'string' || !(NODE_ENVS as readonly string[]).includes(nodeEnv)) {
    errors.push(`NODE_ENV debe ser uno de: ${NODE_ENVS.join(', ')}`);
  }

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

  return { NODE_ENV: nodeEnv as NodeEnv, DATABASE_URL: databaseUrl as string, PORT: port };
}
