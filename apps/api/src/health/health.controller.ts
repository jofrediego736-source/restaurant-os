import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';

export type HealthStatus = {
  status: 'ok';
  database: 'up';
};

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  /** 200 si la API y la base de datos responden; 503 si la base de datos no responde. */
  @Public()
  @Get()
  async check(): Promise<HealthStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      // El detalle queda en el log del servidor; al cliente no se le expone.
      this.logger.error('La base de datos no responde', error instanceof Error ? error.stack : error);
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
    return { status: 'ok', database: 'up' };
  }
}
