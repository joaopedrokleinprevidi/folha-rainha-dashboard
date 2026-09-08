import { Global, Module } from '@nestjs/common';
import { ENV, loadEnv } from './config/env';
import { CryptoService } from './crypto/crypto.service';
import { PrismaService } from './database/prisma.service';

/**
 * Cross-cutting singletons. Global so that feature modules can inject the
 * database, the validated env and the token cipher without re-importing.
 */
@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: loadEnv },
    PrismaService,
    CryptoService,
  ],
  exports: [ENV, PrismaService, CryptoService],
})
export class InfrastructureModule {}
