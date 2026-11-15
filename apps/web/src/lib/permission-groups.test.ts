import { describe, expect, it } from "vitest";
import { groupPermissions } from "./permission-groups";

describe("groupPermissions", () => {
  it("agrupa por prefijo y deja los desconocidos en Otros", () => {
    const groups = groupPermissions([
      { key: "cash.view", description: "" },
      { key: "cash_registers.manage", description: "" },
      { key: "orders.view", description: "" },
      { key: "payment_methods.manage", description: "" },
      { key: "inventory.view", description: "" },
    ]);
    expect(groups.map((group) => [group.label, group.permissions.map((p) => p.key)])).toEqual([
      ["Pedidos", ["orders.view"]],
      ["Pagos", ["payment_methods.manage"]],
      ["Caja", ["cash.view", "cash_registers.manage"]],
      ["Otros", ["inventory.view"]],
    ]);
  });
});
