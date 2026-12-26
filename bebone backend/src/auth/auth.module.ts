import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { DbModule } from '../db/db.module.js';

@Module({ imports: [DbModule], controllers: [AuthController] })
export class AuthModule {}
