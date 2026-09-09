import { Module } from '@nestjs/common';
import { TrainingController } from './training.controller';
import { TrainingService } from './training.service';

/**
 * The sandbox.
 *
 * Training mode itself lives in two places that already existed:
 * `StoreScopeService` decides it answers from the demonstration store, and
 * `PlatformWriter` refuses to send anything from it. This module only adds the
 * one thing neither of those can do — putting the sandbox back.
 */
@Module({
  controllers: [TrainingController],
  providers: [TrainingService],
})
export class TrainingModule {}
