/** Un producto listo para vender en la sucursal elegida: precio, disponibilidad y sus grupos. */
export type SellableProduct = {
  id: string;
  categoryId: string;
  name: string;
  price: number;
  isAvailable: boolean;
  groups: SellableGroup[];
};

export type SellableGroup = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: { id: string; name: string; priceDelta: number; isAvailable: boolean }[];
};
