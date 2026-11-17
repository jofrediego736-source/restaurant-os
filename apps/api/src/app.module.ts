import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BranchesModule } from './branches/branches.module.js';
import { CashModule } from './cash/cash.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { BackupModule } from './backup/backup.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { validateEnv } from './config/env.validation.js';
import { HealthModule } from './health/health.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { MembersModule } from './members/members.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RolesModule } from './roles/roles.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // .env de la raíz del monorepo. src/ y dist/ están ambos tres niveles por debajo.
      // Si el archivo no existe (producción), se usan las variables de entorno del sistema.
      envFilePath: join(import.meta.dirname, '..', '..', '..', '.env'),
      validate: validateEnv,
    }),
    PrismaModule,
    AuthModule,
    AuditModule,
    OrganizationsModule,
    BranchesModule,
    CatalogModule,
    OrdersModule,
    PaymentsModule,
    CashModule,
    ReportsModule,
    BackupModule,
    RolesModule,
    MembersModule,
    InvitationsModule,
    PlatformModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
