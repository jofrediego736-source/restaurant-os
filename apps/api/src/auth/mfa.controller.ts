import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Post } from '@nestjs/common';
import { Authenticate, CurrentUser, MfaService, Public, SignInService } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { AuditService } from '../audit/audit.service.js';
import { badRequest, unauthorized } from '../common/errors.js';
import { mfaCodeSchema, mfaVerifySchema, type MfaCodeInput, type MfaVerifyInput } from './mfa.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';

const FIFTEEN_MINUTES = 15 * 60_000;

/**
 * Segundo factor (TOTP con app autenticadora) de la cuenta propia.
 * Es opcional para cada usuario. Desactivarlo o generar códigos nuevos exige una sesión
 * que ya pasó el segundo factor (`@Authenticate({ mfa: true })`).
 */
@Controller('auth/mfa')
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly signInService: SignInService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  /** Estado del segundo factor del usuario actual. */
  @Get()
  async status(@CurrentUser() user: AuthUser) {
    const enabled = await this.mfa.isEnrolled(user.id);
    return {
      enabled,
      remainingRecoveryCodes: enabled ? await this.mfa.remainingRecoveryCodes(user.id) : 0,
    };
  }

  /**
   * Paso 1 de la activación: genera el secreto y devuelve el enlace otpauth:// para el QR
   * (y el secreto, para ingresarlo a mano). No queda activo hasta confirmarlo.
   * 409 si ya está activo: hay que desactivarlo primero.
   */
  @Post('enroll')
  @Throttle({ default: { limit: 10, ttl: FIFTEEN_MINUTES } })
  enroll(@CurrentUser() user: AuthUser) {
    return this.mfa.enroll(user.id, user.email);
  }

  /**
   * Paso 2: confirma con un primer código de la app. Activa el segundo factor, deja esta
   * sesión verificada y devuelve los códigos de recuperación (se muestran una sola vez).
   */
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: FIFTEEN_MINUTES } })
  async confirm(@CurrentUser() user: AuthUser, @Body({ schema: mfaCodeSchema }) body: MfaCodeInput, @Ip() ip: string) {
    if (!(await this.signInService.confirmMfa(user.id, body.code))) {
      throw badRequest('INVALID_MFA_CODE', 'El código no es válido o ya fue usado');
    }
    const recoveryCodes = await this.mfa.generateRecoveryCodes(user.id);
    await this.audit.record({ action: 'auth.mfa_enabled', actorUserId: user.id, ipAddress: ip });
    return { recoveryCodes };
  }

  /**
   * Completa el inicio de sesión de una sesión pendiente con un código de la app o uno de
   * recuperación. Es pública porque la sesión pendiente aún no cuenta como iniciada.
   * Tras 5 códigos erróneos en 15 minutos, la cuenta rechaza todo código hasta que pasen.
   */
  @Public()
  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: FIFTEEN_MINUTES } })
  async verify(@Body({ schema: mfaVerifySchema }) body: MfaVerifyInput, @Ip() ip: string) {
    const issued = await this.signInService.completeMfa(body);
    if (!issued) {
      throw unauthorized('INVALID_MFA_CODE', 'El código no es válido, ya fue usado o la sesión expiró');
    }
    const userId = issued.session.userId;
    await this.audit.record({ action: 'auth.signed_in', actorUserId: userId, ipAddress: ip });
    if (body.recoveryCode !== undefined) {
      await this.audit.record({ action: 'auth.mfa_recovery_code_used', actorUserId: userId, ipAddress: ip });
    }
    return this.auth.me(userId);
  }

  /**
   * Reemplaza los códigos de recuperación por 10 nuevos (los anteriores dejan de servir).
   * Exige un código vigente: una sesión abierta en un equipo ajeno no basta.
   */
  @Authenticate({ mfa: true })
  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: FIFTEEN_MINUTES } })
  async regenerateRecoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body({ schema: mfaVerifySchema }) body: MfaVerifyInput,
    @Ip() ip: string,
  ) {
    await this.assertSecondFactor(user.id, body, ip);
    const recoveryCodes = await this.mfa.generateRecoveryCodes(user.id);
    await this.audit.record({ action: 'auth.mfa_recovery_codes_regenerated', actorUserId: user.id, ipAddress: ip });
    return { recoveryCodes };
  }

  /**
   * Desactiva el segundo factor y borra los códigos de recuperación. Exige un código vigente:
   * sin el celular (o un código de recuperación), una sesión abierta no puede quitarlo.
   */
  @Authenticate({ mfa: true })
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: FIFTEEN_MINUTES } })
  async disable(
    @CurrentUser() user: AuthUser,
    @Body({ schema: mfaVerifySchema }) body: MfaVerifyInput,
    @Ip() ip: string,
  ): Promise<void> {
    await this.assertSecondFactor(user.id, body, ip);
    await this.mfa.disable(user.id);
    await this.audit.record({ action: 'auth.mfa_disabled', actorUserId: user.id, ipAddress: ip });
  }

  /**
   * Confirma que quien actúa tiene el segundo factor ahora (código de la app o de recuperación).
   * Cada código sirve una vez y los errores cuentan para el bloqueo de la cuenta.
   */
  private async assertSecondFactor(userId: string, body: MfaVerifyInput, ip: string): Promise<void> {
    const valid =
      body.code !== undefined
        ? await this.mfa.verifyTotp(userId, body.code)
        : await this.mfa.verifyRecoveryCode(userId, body.recoveryCode ?? '');
    if (!valid) {
      throw badRequest('INVALID_MFA_CODE', 'El código no es válido o ya fue usado');
    }
    if (body.recoveryCode !== undefined) {
      await this.audit.record({ action: 'auth.mfa_recovery_code_used', actorUserId: userId, ipAddress: ip });
    }
  }
}
