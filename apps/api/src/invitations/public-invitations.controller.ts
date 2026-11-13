import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Param, Post } from '@nestjs/common';
import { Authenticate, CurrentUser, Public, SignInService } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { acceptInvitationSchema, type AcceptInvitationInput } from './invitations.schemas.js';
import { InvitationsService } from './invitations.service.js';

const FIFTEEN_MINUTES = 15 * 60_000;

/** Rutas que usa la persona invitada, desde el enlace que recibió. */
@Controller('invitations')
export class PublicInvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly auth: AuthService,
    private readonly signInService: SignInService,
  ) {}

  /** Local, rol y email de la invitación, y si ya existe una cuenta con ese email. */
  @Public()
  @Get(':token')
  @Throttle({ default: { limit: 60, ttl: FIFTEEN_MINUTES } })
  preview(@Param('token') token: string) {
    return this.invitations.preview(token);
  }

  /**
   * Acepta la invitación. Cuenta nueva: enviar nombre y contraseña. Cuenta existente:
   * haber iniciado sesión con el email invitado y enviar un cuerpo vacío.
   */
  @Authenticate({ optional: true })
  @Post(':token/accept')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: FIFTEEN_MINUTES } })
  async accept(
    @Param('token') token: string,
    @Body({ schema: acceptInvitationSchema }) body: AcceptInvitationInput,
    @CurrentUser() user: AuthUser | null,
    @Ip() ip: string,
  ) {
    const { userId, signIn } = await this.invitations.accept(token, body, user, ip);
    if (signIn) {
      await this.signInService.signIn(userId, { method: 'invitation' });
    }
    return this.auth.me(userId);
  }
}
