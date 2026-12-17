import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  app.enableCors({
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',')
      : /^http:\/\/localhost:\d+$/,
    credentials: true,
  });
  const port = process.env.PORT || 4002;
  await app.listen(port);
  console.log(`bebone-api running on http://localhost:${port}`);
}
bootstrap();
