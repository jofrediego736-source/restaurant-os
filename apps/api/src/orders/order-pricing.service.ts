import { Injectable } from '@nestjs/common';
import { badRequest } from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { OrderItemInput } from './orders.schemas.js';

/** Tope de un pedido (y de cada línea), muy por debajo del límite de las columnas enteras. */
export const MAX_ORDER_TOTAL = 999_999_999;

export type PricedModifier = {
  optionId: string;
  groupName: string;
  optionName: string;
  priceDelta: number;
};

export type PricedItem = {
  productId: string;
  productName: string;
  unitPrice: number;
  optionsPrice: number;
  quantity: number;
  lineTotal: number;
  notes: string | null;
  modifiers: PricedModifier[];
};

export type PricedOrder = { items: PricedItem[]; subtotal: number; total: number };

/** Producto con su ajuste en la sucursal y sus grupos (con opciones y su disponibilidad). */
const productForPricing = (branchId: string) =>
  ({
    branchSettings: { where: { branchId } },
    modifierGroups: {
      orderBy: { sortOrder: 'asc' },
      include: {
        group: {
          include: {
            options: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { branchSettings: { where: { branchId } } } },
          },
        },
      },
    },
  }) satisfies Prisma.ProductInclude;

type ProductForPricing = Prisma.ProductGetPayload<{ include: ReturnType<typeof productForPricing> }>;

/**
 * Calcula los precios de un pedido en el servidor, con el catálogo y los precios de la sucursal.
 * El cliente solo envía qué pidió; los montos nunca vienen de él.
 */
@Injectable()
export class OrderPricingService {
  async price(
    client: Prisma.TransactionClient,
    organizationId: string,
    branchId: string,
    items: readonly OrderItemInput[],
  ): Promise<PricedOrder> {
    const productIds = [...new Set(items.map((item) => item.productId))];
    const products = await client.product.findMany({
      where: { organizationId, id: { in: productIds } },
      include: productForPricing(branchId),
    });
    const byId = new Map(products.map((product) => [product.id, product]));

    const priced = items.map((item, index) => priceItem(item, index + 1, byId.get(item.productId)));
    const subtotal = priced.reduce((sum, item) => sum + item.lineTotal, 0);
    if (subtotal > MAX_ORDER_TOTAL) {
      throw badRequest('ORDER_TOO_LARGE', 'El total del pedido supera el máximo permitido');
    }
    // Sin descuentos ni propinas todavía: llegarán con promociones y pagos.
    return { items: priced, subtotal, total: subtotal };
  }
}

function priceItem(item: OrderItemInput, line: number, product: ProductForPricing | undefined): PricedItem {
  if (!product) {
    throw badRequest('INVALID_PRODUCT', `Línea ${line}: el producto no existe en este local`);
  }
  if (!product.isActive) {
    throw badRequest('PRODUCT_UNAVAILABLE', `Línea ${line}: "${product.name}" no está a la venta`);
  }
  const setting = product.branchSettings.at(0);
  if (setting && !setting.isAvailable) {
    throw badRequest('PRODUCT_SOLD_OUT', `Línea ${line}: "${product.name}" está agotado en esta sucursal`);
  }

  // Cada opción elegida debe pertenecer a un grupo del producto.
  const groups = product.modifierGroups.map((link) => link.group);
  const optionIndex = new Map(groups.flatMap((group) => group.options.map((option) => [option.id, { group, option }] as const)));
  const chosen = item.optionIds.map((optionId) => {
    const found = optionIndex.get(optionId);
    if (!found) {
      throw badRequest('INVALID_OPTION', `Línea ${line}: una de las opciones no corresponde a "${product.name}"`);
    }
    const { option } = found;
    if (!option.isActive || option.branchSettings.at(0)?.isAvailable === false) {
      throw badRequest('OPTION_UNAVAILABLE', `Línea ${line}: "${option.name}" no está disponible`);
    }
    return found;
  });

  // Reglas de cada grupo: mínimo y máximo de opciones.
  for (const group of groups) {
    const count = chosen.filter((entry) => entry.group.id === group.id).length;
    if (count < group.minSelect || count > group.maxSelect) {
      const rule =
        group.minSelect === group.maxSelect
          ? `exactamente ${group.minSelect}`
          : `entre ${group.minSelect} y ${group.maxSelect}`;
      throw badRequest('INVALID_SELECTION', `Línea ${line}: en "${group.name}" elige ${rule} (elegiste ${count})`);
    }
  }

  // Las opciones se guardan en el orden del menú (grupo y opción), no en el que llegaron.
  const modifiers: PricedModifier[] = groups.flatMap((group) =>
    group.options
      .filter((option) => item.optionIds.includes(option.id))
      .map((option) => ({ optionId: option.id, groupName: group.name, optionName: option.name, priceDelta: option.priceDelta })),
  );
  const unitPrice = setting?.price ?? product.price;
  const optionsPrice = modifiers.reduce((sum, modifier) => sum + modifier.priceDelta, 0);
  const lineTotal = (unitPrice + optionsPrice) * item.quantity;
  if (lineTotal > MAX_ORDER_TOTAL) {
    throw badRequest('ORDER_TOO_LARGE', `Línea ${line}: el total de la línea supera el máximo permitido`);
  }

  return {
    productId: product.id,
    productName: product.name,
    unitPrice,
    optionsPrice,
    quantity: item.quantity,
    lineTotal,
    notes: item.notes ? item.notes : null,
    modifiers,
  };
}
