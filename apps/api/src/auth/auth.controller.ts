import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { CurrentUser, Public, SignInService } from '@nestjs/authentication';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { signInSchema, signUpSchema, type SignInInput, type SignUpInput } from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';

const FIFTEEN_MINUTES = 15 * 60_000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly signInService: SignInService,
  ) {}

  /** Registra un local nuevo con su Dueño e inicia sesión. */
  @Public()
  @Post('sign-up')
  @SkipThrottle({ account: true })
  @Throttle({ default: { limit: 10, ttl: FIFTEEN_MINUTES } })
  async signUp(@Body({ schema: signUpSchema }) body: SignUpInput) {
    const { userId } = await this.auth.signUp(body);
    await this.signInService.signIn(userId, { method: 'password' });
    return this.auth.me(userId);
  }

  /** Inicia sesión con email y contraseña. */
  @Public()
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 30, ttl: FIFTEEN_MINUTES },
    account: { limit: 5, ttl: FIFTEEN_MINUTES },
  })
  async signIn(@Body({ schema: signInSchema }) body: SignInInput) {
    const userId = await this.auth.verifyCredentials(body);
    await this.signInService.signIn(userId, { method: 'password' });
    return this.auth.me(userId);
  }

  /** Cierra la sesión de este navegador. */
  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  async signOut(): Promise<void> {
    await this.signInService.signOut();
  }

  /** Cierra todas las sesiones del usuario, en todos sus dispositivos. */
  @Post('sign-out-everywhere')
  @HttpCode(HttpStatus.NO_CONTENT)
  async signOutEverywhere(@CurrentUser() user: AuthUser): Promise<void> {
    await this.signInService.signOutEverywhere(user.id);
  }

  /** Usuario actual y sus locales. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
