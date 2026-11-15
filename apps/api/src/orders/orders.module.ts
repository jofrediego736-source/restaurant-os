import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { OrderPricingService } from './order-pricing.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [AuditModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderPricingService],
  /** Los pagos responden con el detalle del pedido actualizado. */
  exports: [OrdersService],
})
export class OrdersModule {}
