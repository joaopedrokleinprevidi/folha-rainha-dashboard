import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  ADJUSTMENT_ORDER_BY,
  orderAdjustmentSelect,
  toOrderAdjustmentDto,
  type CreateAdjustmentBody,
  type OrderAdjustmentDto,
} from './sales.schemas';

/**
 * The money a sale actually cost, beyond what the model predicts.
 *
 * A reprint. A courier that charged extra. A package sent twice. None of that
 * exists in any storefront API, so without a place to record it the money just
 * disappears from the profit figure and the owner never learns where it went.
 *
 * Two decisions carry the whole feature:
 *
 * 1. Adjustments work on ANY order, synced or manual. A Nuvemshop sale can cost
 *    an unexpected R$ 20 just as easily as an Instagram one, and a feature that
 *    only covered manual sales would be a feature nobody uses.
 * 2. `productId` is the point. Linking the cost to a product turns "we lost
 *    money somewhere" into "this shirt eats R$ 20 every time we ship it" — a
 *    question the product screen can answer and the buyer can act on.
 *
 * `amount` is stored positive, always. `netAdjustments()` in the profit engine
 * owns the direction, and it is the only place that knows it.
 */
@Injectable()
export class AdjustmentsService {
  private readonly logger = new Logger(AdjustmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async listForOrder(
    orderId: string,
    storeId?: string,
  ): Promise<OrderAdjustmentDto[]> {
    const scopedStoreId = await this.storeScope.requireId(storeId);
    await this.requireOrder(orderId, scopedStoreId);

    const rows = await this.prisma.orderAdjustment.findMany({
      where: { orderId },
      select: orderAdjustmentSelect,
      orderBy: ADJUSTMENT_ORDER_BY,
    });

    return rows.map(toOrderAdjustmentDto);
  }

  /** The product's history of surprises, across every order it appeared in. */
  async listForProduct(
    productId: string,
    storeId?: string,
  ): Promise<OrderAdjustmentDto[]> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId: scopedStoreId },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Produto não encontrado.');

    const rows = await this.prisma.orderAdjustment.findMany({
      // Scoped by the ORDER's store as well: a product link is nullable, and
      // an id must never be able to read another store's ledger.
      where: { productId, order: { storeId: scopedStoreId } },
      select: orderAdjustmentSelect,
      orderBy: ADJUSTMENT_ORDER_BY,
    });

    return rows.map(toOrderAdjustmentDto);
  }

  async create(
    orderId: string,
    body: CreateAdjustmentBody,
    storeId?: string,
  ): Promise<OrderAdjustmentDto> {
    const scopedStoreId = await this.storeScope.requireId(storeId);
    await this.requireOrder(orderId, scopedStoreId);

    const link = await this.resolveLink(scopedStoreId, body);

    const created = await this.prisma.orderAdjustment.create({
      data: {
        orderId,
        productId: link.productId,
        variantId: link.variantId,
        kind: body.kind,
        description: body.description,
        // Stored exactly as sent. The kind is the sign, and negating here would
        // give that convention a second home.
        amount: body.amount,
      },
      select: orderAdjustmentSelect,
    });

    this.logger.log(
      `Lançamento ${body.kind} de ${body.amount} registrado no pedido ${orderId}.`,
    );

    return toOrderAdjustmentDto(created);
  }

  async remove(id: string, storeId?: string): Promise<void> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const adjustment = await this.prisma.orderAdjustment.findFirst({
      where: { id, order: { storeId: scopedStoreId } },
      select: { id: true },
    });
    if (!adjustment) throw new NotFoundException('Lançamento não encontrado.');

    await this.prisma.orderAdjustment.delete({ where: { id: adjustment.id } });
  }

  // --- Internals ------------------------------------------------------------

  private async requireOrder(orderId: string, storeId: string): Promise<void> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, storeId },
      select: { id: true },
    });
    if (!order) throw new NotFoundException('Pedido não encontrado.');
  }

  /**
   * Resolves which catalog rows this cost belongs to.
   *
   * Naming only the variant is the common case — the operator is looking at the
   * line that went wrong — so the product is filled in from it rather than
   * asked for twice.
   */
  private async resolveLink(
    storeId: string,
    body: CreateAdjustmentBody,
  ): Promise<{ productId: string | null; variantId: string | null }> {
    if (body.variantId) {
      const variant = await this.prisma.productVariant.findFirst({
        where: { id: body.variantId, product: { storeId } },
        select: { id: true, productId: true },
      });
      if (!variant) {
        throw new BadRequestException('Variação não encontrada nesta loja.');
      }

      if (body.productId && body.productId !== variant.productId) {
        throw new BadRequestException(
          'A variação informada não pertence ao produto informado.',
        );
      }

      return { productId: variant.productId, variantId: variant.id };
    }

    if (body.productId) {
      const product = await this.prisma.product.findFirst({
        where: { id: body.productId, storeId },
        select: { id: true },
      });
      if (!product) {
        throw new BadRequestException('Produto não encontrado nesta loja.');
      }

      return { productId: product.id, variantId: null };
    }

    // An unattributed cost is still worth recording: it belongs to the order
    // even when no single product is to blame.
    return { productId: null, variantId: null };
  }
}
