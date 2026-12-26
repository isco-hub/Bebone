import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { StateModule } from './state/state.module.js';
import { UsersModule } from './users/users.module.js';
import { AdminModule } from './admin/admin.module.js';
import { HealthModule } from './health/health.module.js';
import { AppStateEntity, UserEntity, SessionEntity } from './db/entities.js';
import { SameOriginGuard } from './security/same-origin.guard.js';

@Module({
  providers: [{ provide: APP_GUARD, useClass: SameOriginGuard }],
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USER || 'bebone',
      password: process.env.DB_PASS || 'bebone',
      database: process.env.DB_NAME || 'bebone',
      schema: process.env.DB_SCHEMA || undefined,
      entities: [AppStateEntity, UserEntity, SessionEntity],
      synchronize: process.env.NODE_ENV !== 'production', // auto-migrate in dev
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
      poolSize: 10,
      connectTimeoutMS: 5000,
    }),
    AuthModule,
    StateModule,
    UsersModule,
    AdminModule,
    HealthModule,
  ],
})
export class AppModule {}
