import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { ModifierGroupsController } from './modifier-groups.controller.js';
import { ModifierGroupsService } from './modifier-groups.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  imports: [AuditModule],
  controllers: [CategoriesController, ProductsController, ModifierGroupsController],
  providers: [CategoriesService, ProductsService, ModifierGroupsService],
})
export class CatalogModule {}
