import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  UnauthorizedException,
} from '@nestjs/common';

/** 400 con un código estable que el frontend puede interpretar. */
export function badRequest(code: string, message: string): BadRequestException {
  return new BadRequestException({ statusCode: 400, code, message });
}

/** 401 con un código estable que el frontend puede interpretar. */
export function unauthorized(code: string, message: string): UnauthorizedException {
  return new UnauthorizedException({ statusCode: 401, code, message });
}

/** 403 con un código estable que el frontend puede interpretar. */
export function forbidden(code: string, message: string): ForbiddenException {
  return new ForbiddenException({ statusCode: 403, code, message });
}

/** 409 con un código estable que el frontend puede interpretar. */
export function conflict(code: string, message: string): ConflictException {
  return new ConflictException({ statusCode: 409, code, message });
}

/** 410 con un código estable: el recurso existió pero ya no se puede usar. */
export function gone(code: string, message: string): GoneException {
  return new GoneException({ statusCode: 410, code, message });
}

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
