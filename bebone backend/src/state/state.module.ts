import { Module } from '@nestjs/common';
import { StateController } from './state.controller';
import { DbModule } from '../db/db.module';

@Module({ imports: [DbModule], controllers: [StateController] })
export class StateModule {}
