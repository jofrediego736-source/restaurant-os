/** Montos en formato chileno. Los montos de la API son enteros en la unidad mínima de la moneda. */
export function formatMoney(amount: number, currency = "CLP"): string {
  return new Intl.NumberFormat("es-CL", { style: "currency", currency }).format(amount);
}

/**
 * Identificador para la URL del local ("Sushi Tokio" → "sushi-tokio"): minúsculas, sin tildes,
 * solo letras, números y guiones, como lo exige la API.
 */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}
