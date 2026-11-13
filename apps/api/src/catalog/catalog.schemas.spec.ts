import {
  createModifierGroupSchema,
  createProductSchema,
  reorderSchema,
  updateCategorySchema,
  updateModifierGroupSchema,
} from './catalog.schemas.js';

const CATEGORY_ID = '01a1d4fb-cf48-729b-9e46-05af1b71bb8a';

describe('Esquemas del catálogo', () => {
  it('el precio es un entero no negativo (CLP sin decimales)', () => {
    const base = { categoryId: CATEGORY_ID, name: 'Roll Acevichado' };
    expect(createProductSchema.safeParse({ ...base, price: 4990 }).success).toBe(true);
    expect(createProductSchema.safeParse({ ...base, price: 0 }).success).toBe(true);
    expect(createProductSchema.safeParse({ ...base, price: 4990.5 }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, price: -1 }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, price: '4990' }).success).toBe(false);
  });

  it('limpia espacios del nombre y exige que no quede vacío', () => {
    const parsed = createProductSchema.parse({ categoryId: CATEGORY_ID, name: '  Gyozas  ', price: 3500 });
    expect(parsed.name).toBe('Gyozas');
    expect(createProductSchema.safeParse({ categoryId: CATEGORY_ID, name: '   ', price: 3500 }).success).toBe(false);
  });

  it('un grupo nuevo es opcional de una opción por defecto, y el mínimo no supera al máximo', () => {
    expect(createModifierGroupSchema.parse({ name: 'Salsas' })).toEqual({ name: 'Salsas', minSelect: 0, maxSelect: 1 });
    expect(createModifierGroupSchema.safeParse({ name: 'Tamaño', minSelect: 1, maxSelect: 1 }).success).toBe(true);
    expect(createModifierGroupSchema.safeParse({ name: 'X', minSelect: 3, maxSelect: 2 }).success).toBe(false);
    expect(createModifierGroupSchema.safeParse({ name: 'X', maxSelect: 0 }).success).toBe(false);
    expect(updateModifierGroupSchema.safeParse({ minSelect: 2, maxSelect: 1 }).success).toBe(false);
    // Solo uno de los dos: el servicio lo compara con el valor guardado.
    expect(updateModifierGroupSchema.safeParse({ minSelect: 5 }).success).toBe(true);
  });

  it('una edición sin campos se rechaza', () => {
    expect(updateCategorySchema.safeParse({}).success).toBe(false);
    expect(updateCategorySchema.safeParse({ isActive: false }).success).toBe(true);
  });

  it('un reordenamiento no acepta ids repetidos ni inválidos', () => {
    expect(reorderSchema.safeParse({ ids: [CATEGORY_ID] }).success).toBe(true);
    expect(reorderSchema.safeParse({ ids: [CATEGORY_ID, CATEGORY_ID] }).success).toBe(false);
    expect(reorderSchema.safeParse({ ids: ['no-es-uuid'] }).success).toBe(false);
    expect(reorderSchema.safeParse({ ids: [] }).success).toBe(false);
  });
});
