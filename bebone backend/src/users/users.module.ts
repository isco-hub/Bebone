import { Module } from '@nestjs/common';
import { UsersController } from './users.controller.js';
import { DbModule } from '../db/db.module.js';

@Module({ imports: [DbModule], controllers: [UsersController] })
export class UsersModule {}
