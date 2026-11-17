const NODE_ENVS = ['development', 'test', 'production'] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];

const REGISTRATION_MODES = ['open', 'single'] as const;

export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

export type EnvironmentVariables = {
  NODE_ENV: NodeEnv;
  DATABASE_URL: string;
  PORT: number;
  /** Llave con que se cifran los secretos TOTP en la base de datos (AES-256-GCM). */
  MFA_ENCRYPTION_KEY: string;
  /**
   * Orígenes del panel web, separados por coma (p. ej. http://localhost:3000, o en un local
   * "https://192.168.1.10,https://caja.local"). Sus peticiones llegan reenviadas por la web y la
   * protección CSRF de la API debe aceptarlas. Opcional: sin ella, solo el propio origen.
   */
  WEB_ORIGIN: string[];
  /**
   * "open" (por defecto): cualquiera registra un local. "single": instalación en el PC de un
   * local; el registro se cierra en cuanto existe uno.
   */
  REGISTRATION_MODE: RegistrationMode;
  /**
   * Archivo de estado que escribe el script de respaldos del PC del local (deploy/windows). Sin él
   * (desarrollo), la API informa que los respaldos no están configurados.
   */
  BACKUP_STATUS_FILE: string | undefined;
  /**
   * Cuántos intermediarios de confianza (la web, un balanceador) hay delante de la API. Con 1, la
   * API toma la IP del navegador de la cabecera X-Forwarded-For. 0 (por defecto) = no confiar en
   * esa cabecera: así nadie puede falsear su IP llamando a la API directamente.
   */
  TRUST_PROXY: number;
};

/** Máximo de intermediarios de confianza (más que esto suele ser un error de configuración). */
const MAX_TRUST_PROXY = 5;

/** Largo mínimo de MFA_ENCRYPTION_KEY, el que exige @nestjs/authentication para una llave en texto. */
export const MFA_KEY_MIN_LENGTH = 32;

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

  const mfaKey = config.MFA_ENCRYPTION_KEY;
  if (typeof mfaKey !== 'string' || mfaKey.trim() === '') {
    errors.push('MFA_ENCRYPTION_KEY es obligatoria');
  } else if (mfaKey.length < MFA_KEY_MIN_LENGTH) {
    errors.push(`MFA_ENCRYPTION_KEY debe tener al menos ${MFA_KEY_MIN_LENGTH} caracteres`);
  }

  const webOrigin = config.WEB_ORIGIN;
  const webOrigins =
    typeof webOrigin === 'string'
      ? webOrigin
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin !== '')
      : [];
  if ((webOrigin !== undefined && typeof webOrigin !== 'string') || webOrigins.some((origin) => !isOrigin(origin))) {
    errors.push('WEB_ORIGIN debe ser uno o más orígenes separados por coma, como http://localhost:3000 (sin ruta)');
  }

  const registrationMode = config.REGISTRATION_MODE ?? 'open';
  if (typeof registrationMode !== 'string' || !(REGISTRATION_MODES as readonly string[]).includes(registrationMode)) {
    errors.push(`REGISTRATION_MODE debe ser uno de: ${REGISTRATION_MODES.join(', ')}`);
  }

  const trustProxy = Number(config.TRUST_PROXY ?? 0);
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > MAX_TRUST_PROXY) {
    errors.push(`TRUST_PROXY debe ser un número entero entre 0 y ${MAX_TRUST_PROXY}`);
  }

  if (errors.length > 0) {
    throw new Error(`Variables de entorno inválidas:\n- ${errors.join('\n- ')}`);
  }

  return {
    NODE_ENV: nodeEnv as NodeEnv,
    DATABASE_URL: databaseUrl as string,
    PORT: port,
    MFA_ENCRYPTION_KEY: mfaKey as string,
    WEB_ORIGIN: webOrigins,
    REGISTRATION_MODE: registrationMode as RegistrationMode,
    BACKUP_STATUS_FILE:
      typeof config.BACKUP_STATUS_FILE === 'string' && config.BACKUP_STATUS_FILE.trim() !== '' ? config.BACKUP_STATUS_FILE.trim() : undefined,
    TRUST_PROXY: trustProxy,
  };
}

/** true si el valor es exactamente un origen (sin ruta, consulta ni barra final). */
function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}
