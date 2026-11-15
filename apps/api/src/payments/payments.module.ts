import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { OrderPaymentsController } from './order-payments.controller.js';
import { OrderPaymentsService } from './order-payments.service.js';
import { PaymentMethodsController } from './payment-methods.controller.js';
import { PaymentMethodsService } from './payment-methods.service.js';

@Module({
  imports: [AuditModule, OrdersModule],
  controllers: [PaymentMethodsController, OrderPaymentsController],
  providers: [PaymentMethodsService, OrderPaymentsService],
})
export class PaymentsModule {}
