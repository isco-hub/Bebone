import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import cookieParser from 'cookie-parser';
import { corsOriginOption } from './config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  app.enableCors({
    origin: corsOriginOption,
    credentials: true,
  });
  const port = process.env.PORT || 4002;
  await app.listen(port);
  console.log(`bebone-api running on http://localhost:${port}`);
}
void bootstrap();
