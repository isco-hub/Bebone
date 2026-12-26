import { Controller, Get } from '@nestjs/common';
import { DbService } from '../db/db.service.js';

@Controller('api/v1/health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Get()
  async health() {
    const status = await this.db.health();
    return { ok: status.ok, database: status.database, version: status.version };
  }
}
