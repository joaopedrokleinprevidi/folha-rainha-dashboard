import { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { ZodSchema } from 'zod';

/**
 * Validates a body/query/param against a Zod schema and returns the PARSED
 * value, so controllers receive coerced, trimmed, fully-typed input.
 *
 * ZodError is turned into a 422 by AllExceptionsFilter.
 *
 * Usage: `@Query(new ZodValidationPipe(listProductsQuery)) query: ListProductsQuery`
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): T {
    return this.schema.parse(value);
  }
}
