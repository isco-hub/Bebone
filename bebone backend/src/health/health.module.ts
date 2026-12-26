import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { DbModule } from '../db/db.module.js';

@Module({ imports: [DbModule], controllers: [HealthController] })
export class HealthModule {}
