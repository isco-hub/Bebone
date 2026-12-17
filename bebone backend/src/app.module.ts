import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { StateModule } from './state/state.module';
import { UsersModule } from './users/users.module';
import { AdminModule } from './admin/admin.module';
import { HealthModule } from './health/health.module';
import { AppStateEntity, UserEntity, SessionEntity } from './db/entities';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USER || 'bebone',
      password: process.env.DB_PASS || 'bebone',
      database: process.env.DB_NAME || 'bebone',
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
