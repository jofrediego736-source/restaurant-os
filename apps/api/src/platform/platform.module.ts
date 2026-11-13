import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { PlatformController } from './platform.controller.js';
import { PlatformGuard } from './platform.guard.js';
import { PlatformService } from './platform.service.js';

@Module({
  imports: [AuditModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformGuard],
})
export class PlatformModule {}
