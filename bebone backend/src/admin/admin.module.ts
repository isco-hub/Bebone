import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { DbModule } from '../db/db.module.js';

@Module({ imports: [DbModule], controllers: [AdminController] })
export class AdminModule {}
