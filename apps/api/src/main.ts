import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { allowedOrigins, loadEnv } from './infrastructure/config/env';
import { AllExceptionsFilter } from './infrastructure/http/all-exceptions.filter';
import cookieParser from 'cookie-parser';
import type { NestExpressApplication } from '@nestjs/platform-express';

export async function createApp(): Promise<NestExpressApplication> {
  const env = loadEnv();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // The webhook route needs the untouched bytes to verify its HMAC, so the
    // raw body is captured alongside the parsed one.
    rawBody: true,
    logger:
      env.NODE_ENV === 'production'
        ? ['error', 'warn', 'log']
        : ['error', 'warn', 'log', 'debug'],
  });

  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.use(cookieParser());
  // No global ValidationPipe on purpose: input is validated per route with
  // ZodValidationPipe, which keeps schemas next to the handlers that use them
  // and avoids pulling in class-validator just to satisfy a pipe we never use.
  app.useGlobalFilters(new AllExceptionsFilter());

  app.enableCors({
    origin: allowedOrigins(env),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  return app;
}

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await createApp();
  await app.listen(env.PORT, '0.0.0.0');
  new Logger('Bootstrap').log(`API listening on http://localhost:${env.PORT}`);
}

// Only self-start when run directly (`node dist/main.js`). Under Vercel the
// serverless entrypoint drives the lifecycle instead.
if (require.main === module) {
  void bootstrap();
}
