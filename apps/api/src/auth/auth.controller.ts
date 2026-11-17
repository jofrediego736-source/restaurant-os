import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Post } from '@nestjs/common';
import { CurrentUser, Public, SignInService } from '@nestjs/authentication';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { AuditService } from '../audit/audit.service.js';
import { signInSchema, signUpSchema, type SignInInput, type SignUpInput } from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';

const FIFTEEN_MINUTES = 15 * 60_000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly signInService: SignInService,
    private readonly audit: AuditService,
  ) {}

  /** Si se puede registrar un local nuevo (en la instalación de un solo local, solo la primera vez). */
  @Public()
  @Get('registration')
  async registration() {
    return { open: await this.auth.registrationOpen() };
  }

  /** Registra un local nuevo con su Dueño e inicia sesión. */
  @Public()
  @Post('sign-up')
  @SkipThrottle({ account: true })
  @Throttle({ default: { limit: 10, ttl: FIFTEEN_MINUTES } })
  async signUp(@Body({ schema: signUpSchema }) body: SignUpInput, @Ip() ip: string) {
    const { userId } = await this.auth.signUp(body, ip);
    await this.signInService.signIn(userId, { method: 'password' });
    return this.auth.me(userId);
  }

  /**
   * Inicia sesión con email y contraseña. Si el usuario activó el segundo factor, la sesión
   * queda pendiente y la respuesta es solo `{ mfaRequired: true }`: los datos de la cuenta
   * se entregan en POST /auth/mfa/verify, después del código.
   */
  @Public()
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 30, ttl: FIFTEEN_MINUTES },
    account: { limit: 5, ttl: FIFTEEN_MINUTES },
  })
  async signIn(@Body({ schema: signInSchema }) body: SignInInput, @Ip() ip: string) {
    const userId = await this.auth.verifyCredentials(body);
    const { session } = await this.signInService.signIn(userId, { method: 'password' });
    if (session.mfa === 'pending') {
      return { mfaRequired: true };
    }
    await this.audit.record({ action: 'auth.signed_in', actorUserId: userId, ipAddress: ip });
    return this.auth.me(userId);
  }

  /** Cierra la sesión de este navegador. */
  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  async signOut(@CurrentUser() user: AuthUser, @Ip() ip: string): Promise<void> {
    await this.signInService.signOut();
    await this.audit.record({ action: 'auth.signed_out', actorUserId: user.id, ipAddress: ip });
  }

  /** Cierra todas las sesiones del usuario, en todos sus dispositivos. */
  @Post('sign-out-everywhere')
  @HttpCode(HttpStatus.NO_CONTENT)
  async signOutEverywhere(@CurrentUser() user: AuthUser, @Ip() ip: string): Promise<void> {
    await this.signInService.signOutEverywhere(user.id);
    await this.audit.record({ action: 'auth.signed_out_everywhere', actorUserId: user.id, ipAddress: ip });
  }

  /** Usuario actual y sus locales. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
