import { Module } from '@nestjs/common';
import { StateController } from './state.controller.js';
import { DbModule } from '../db/db.module.js';

@Module({ imports: [DbModule], controllers: [StateController] })
export class StateModule {}
