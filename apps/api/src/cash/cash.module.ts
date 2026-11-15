import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CashRegistersController } from './cash-registers.controller.js';
import { CashRegistersService } from './cash-registers.service.js';
import { CashSessionsController } from './cash-sessions.controller.js';
import { CashSessionsService } from './cash-sessions.service.js';

@Module({
  imports: [AuditModule],
  controllers: [CashRegistersController, CashSessionsController],
  providers: [CashRegistersService, CashSessionsService],
})
export class CashModule {}
