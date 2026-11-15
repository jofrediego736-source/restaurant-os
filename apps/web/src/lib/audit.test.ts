import { describe, expect, it } from "vitest";
import { actionLabel, describeChanges, formatAuditValue } from "./audit";

describe("actionLabel", () => {
  it("traduce las acciones conocidas y deja las nuevas tal cual", () => {
    expect(actionLabel("payment.voided")).toBe("Anuló un pago");
    expect(actionLabel("report.exported")).toBe("report.exported");
  });
});

describe("describeChanges", () => {
  it("muestra solo lo que cambió, con montos y sin ids internos", () => {
    const rows = describeChanges({
      before: { name: "Roll", price: 8900, isActive: true, categoryId: "c1" },
      after: { name: "Roll", price: 9500, isActive: false, categoryId: "c2" },
    });
    expect(rows).toEqual([
      { label: "Precio", before: formatAuditValue("price", 8900), after: formatAuditValue("price", 9500) },
      { label: "Activo", before: "Sí", after: "No" },
    ]);
  });

  it("un registro con solo 'después' (una creación) lista lo informado", () => {
    expect(describeChanges({ after: { name: "Caja 2", branchId: "b1" } })).toEqual([{ label: "Nombre", before: null, after: "Caja 2" }]);
    expect(describeChanges(null)).toEqual([]);
  });
});
