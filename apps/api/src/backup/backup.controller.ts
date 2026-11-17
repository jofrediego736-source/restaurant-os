import { Controller, Get, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrganizationGuard } from '../access-control/organization.guard.js';
import { PERMISSIONS } from '../access-control/permissions.js';
import { RequirePermission } from '../access-control/require-permission.decorator.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { readBackupStatus } from './backup-status.js';

@Controller('orgs/:organizationId/backup-status')
@UseGuards(OrganizationGuard)
export class BackupController {
  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

  /** Cuándo fue el último respaldo del PC del local (y si se envió a Google Drive). */
  @Get()
  @RequirePermission(PERMISSIONS.ORGANIZATION_MANAGE)
  status() {
    return readBackupStatus(this.config.get('BACKUP_STATUS_FILE', { infer: true }));
  }
}
