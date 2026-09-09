import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { TrainingService, type TrainingResetSummary } from './training.service';

const resetBody = z.object({ storeId: z.string().min(1).optional() });
type ResetBody = z.infer<typeof resetBody>;

@Controller('training')
export class TrainingController {
  constructor(private readonly training: TrainingService) {}

  /**
   * Wipes what was created while playing. Refuses on anything but the
   * demonstration store, so it can never be pointed at the real one.
   */
  @Post('reset')
  @HttpCode(HttpStatus.OK)
  reset(
    @Body(new ZodValidationPipe(resetBody)) body: ResetBody,
  ): Promise<TrainingResetSummary> {
    return this.training.reset(body.storeId);
  }
}
