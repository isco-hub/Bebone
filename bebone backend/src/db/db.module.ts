import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DbService } from './db.service.js';
import { AppStateEntity, UserEntity, SessionEntity } from './entities.js';

@Module({
  imports: [TypeOrmModule.forFeature([AppStateEntity, UserEntity, SessionEntity])],
  providers: [DbService],
  exports: [DbService],
})
export class DbModule {}
