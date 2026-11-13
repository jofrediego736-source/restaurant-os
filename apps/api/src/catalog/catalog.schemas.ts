import { z } from 'zod';

/** Texto obligatorio, sin espacios sobrantes. */
const requiredText = (max: number, label: string) =>
  z
    .string({ error: `${label} es obligatorio` })
    .trim()
    .min(1, { error: `${label} es obligatorio` })
    .max(max, { error: `${label} no puede superar los ${max} caracteres` });

/** Texto opcional. Un texto vacío se guarda como null (lo normaliza el servicio). */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `${label} no puede superar los ${max} caracteres` })
    .nullable()
    .optional();

/**
 * Monto entero en la unidad mínima de la moneda del local (CLP: pesos, sin decimales).
 * El tope evita errores de tipeo absurdos y queda muy por debajo del límite de la columna.
 */
const amount = (label: string, max: number) =>
  z
    .number({ error: `${label} debe ser un número` })
    .int({ error: `${label} debe ser un número entero (sin decimales)` })
    .min(0, { error: `${label} no puede ser negativo` })
    .max(max, { error: `${label} no puede superar ${max}` });

const MAX_PRICE = 100_000_000;
const MAX_PRICE_DELTA = 10_000_000;
/** Opciones que se pueden exigir o permitir como máximo en un grupo. */
const MAX_SELECTIONS = 50;

/** Al editar, al menos un campo. */
const notEmpty = (input: Record<string, unknown>) => Object.values(input).some((value) => value !== undefined);
const NOT_EMPTY = { error: 'Indica al menos un campo para actualizar' };

const uuid = (label: string) => z.uuid({ error: `${label} no es válido` });

/** Lista completa de IDs en el orden deseado, sin repetidos. */
export const reorderSchema = z.object({
  ids: z
    .array(uuid('Un id'), { error: 'ids debe ser una lista' })
    .min(1, { error: 'Indica al menos un id' })
    .max(500, { error: 'Demasiados elementos' })
    .refine((ids) => new Set(ids).size === ids.length, { error: 'La lista tiene ids repetidos' }),
});

// ─── Categorías ─────────────────────────────────────────────────────────────

const categoryFields = {
  name: requiredText(80, 'El nombre de la categoría'),
  description: optionalText(500, 'La descripción'),
};

export const createCategorySchema = z.object(categoryFields);

export const updateCategorySchema = z
  .object({ ...categoryFields, name: categoryFields.name.optional(), isActive: z.boolean().optional() })
  .refine(notEmpty, NOT_EMPTY);

// ─── Productos ──────────────────────────────────────────────────────────────

const productFields = {
  categoryId: uuid('La categoría'),
  name: requiredText(120, 'El nombre del producto'),
  description: optionalText(1000, 'La descripción'),
  price: amount('El precio', MAX_PRICE),
  sku: optionalText(64, 'El SKU'),
};

export const createProductSchema = z.object(productFields);

export const updateProductSchema = z
  .object({
    categoryId: productFields.categoryId.optional(),
    name: productFields.name.optional(),
    description: productFields.description,
    price: productFields.price.optional(),
    sku: productFields.sku,
    isActive: z.boolean().optional(),
  })
  .refine(notEmpty, NOT_EMPTY);

export const listProductsQuery = z.object({
  categoryId: uuid('La categoría').optional(),
});

/** Grupos de opciones del producto, en el orden en que se ofrecen. Reemplaza la lista anterior. */
export const setProductModifierGroupsSchema = z.object({
  groupIds: z
    .array(uuid('Un grupo'), { error: 'groupIds debe ser una lista' })
    .max(20, { error: 'Un producto puede tener como máximo 20 grupos de opciones' })
    .refine((ids) => new Set(ids).size === ids.length, { error: 'La lista tiene grupos repetidos' }),
});

// ─── Grupos de opciones ─────────────────────────────────────────────────────

const selection = (label: string, min: number) =>
  z
    .number({ error: `${label} debe ser un número` })
    .int({ error: `${label} debe ser un número entero` })
    .min(min, { error: `${label} no puede ser menor que ${min}` })
    .max(MAX_SELECTIONS, { error: `${label} no puede superar ${MAX_SELECTIONS}` });

const modifierGroupFields = {
  name: requiredText(80, 'El nombre del grupo'),
  /** 0 = opcional; 1 o más = obligatorio. */
  minSelect: selection('El mínimo de opciones', 0),
  maxSelect: selection('El máximo de opciones', 1),
};

const MIN_LE_MAX = { error: 'El mínimo de opciones no puede superar al máximo', path: ['minSelect'] };

export const createModifierGroupSchema = z
  .object({
    name: modifierGroupFields.name,
    minSelect: modifierGroupFields.minSelect.default(0),
    maxSelect: modifierGroupFields.maxSelect.default(1),
  })
  .refine((input) => input.minSelect <= input.maxSelect, MIN_LE_MAX);

/** El servicio vuelve a comprobar mínimo ≤ máximo combinando con los valores guardados. */
export const updateModifierGroupSchema = z
  .object({
    name: modifierGroupFields.name.optional(),
    minSelect: modifierGroupFields.minSelect.optional(),
    maxSelect: modifierGroupFields.maxSelect.optional(),
  })
  .refine(notEmpty, NOT_EMPTY)
  .refine(
    (input) => input.minSelect === undefined || input.maxSelect === undefined || input.minSelect <= input.maxSelect,
    MIN_LE_MAX,
  );

const modifierOptionFields = {
  name: requiredText(80, 'El nombre de la opción'),
  priceDelta: amount('El precio adicional', MAX_PRICE_DELTA),
};

export const createModifierOptionSchema = z.object({
  name: modifierOptionFields.name,
  priceDelta: modifierOptionFields.priceDelta.default(0),
});

export const updateModifierOptionSchema = z
  .object({
    name: modifierOptionFields.name.optional(),
    priceDelta: modifierOptionFields.priceDelta.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(notEmpty, NOT_EMPTY);

export type ReorderInput = z.infer<typeof reorderSchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuery>;
export type SetProductModifierGroupsInput = z.infer<typeof setProductModifierGroupsSchema>;
export type CreateModifierGroupInput = z.infer<typeof createModifierGroupSchema>;
export type UpdateModifierGroupInput = z.infer<typeof updateModifierGroupSchema>;
export type CreateModifierOptionInput = z.infer<typeof createModifierOptionSchema>;
export type UpdateModifierOptionInput = z.infer<typeof updateModifierOptionSchema>;

// ─── Por sucursal ───────────────────────────────────────────────────────────

/**
 * Ajustes de un producto en una sucursal. `price: null` vuelve al precio base.
 * Cambiar el precio exige catalog.manage; la disponibilidad, catalog.availability o catalog.manage.
 */
export const updateBranchProductSchema = z
  .object({
    price: amount('El precio', MAX_PRICE).nullable().optional(),
    isAvailable: z.boolean({ error: 'isAvailable debe ser verdadero o falso' }).optional(),
  })
  .refine(notEmpty, NOT_EMPTY);

export const updateBranchOptionSchema = z.object({
  isAvailable: z.boolean({ error: 'isAvailable es obligatorio y debe ser verdadero o falso' }),
});

export type UpdateBranchProductInput = z.infer<typeof updateBranchProductSchema>;
export type UpdateBranchOptionInput = z.infer<typeof updateBranchOptionSchema>;
