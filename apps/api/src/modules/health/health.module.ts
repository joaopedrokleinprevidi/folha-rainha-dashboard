import { Controller, Get, Module } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { Public } from '../auth/auth.constants';

@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Liveness probe, and deliberately also the keep-alive for the database.
   *
   * Supabase pauses a free project after 7 days without activity, and waking it
   * costs a slow first request. The `SELECT 1` below is real database traffic,
   * so the daily cron declared in vercel.json (`0 9 * * *` -> /health) is enough
   * to keep the project awake. Nothing more frequent is needed: the pause
   * window is measured in days, not minutes.
   */
  @Public()
  @Get()
  async check(): Promise<{
    status: 'ok' | 'degraded';
    database: 'up' | 'down';
    uptime: number;
    timestamp: string;
  }> {
    let database: 'up' | 'down' = 'down';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      database = 'up';
    } catch {
      database = 'down';
    }

    return {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
