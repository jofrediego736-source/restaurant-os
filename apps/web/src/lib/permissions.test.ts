import { describe, expect, it } from "vitest";
import { can, canAny } from "./permissions";

const owner = { role: { id: "r1", name: "Dueño", isSystem: true }, permissions: [] };
const cook = { role: { id: "r2", name: "Cocina", isSystem: false }, permissions: ["catalog.availability"] };

describe("permisos en el panel", () => {
  it("el Dueño puede todo; los demás, solo lo de su rol", () => {
    expect(can(owner, "catalog.manage")).toBe(true);
    expect(can(cook, "catalog.manage")).toBe(false);
    expect(can(cook, "catalog.availability")).toBe(true);
    expect(canAny(cook, ["catalog.manage", "catalog.availability"])).toBe(true);
    expect(canAny(cook, ["orders.cancel"])).toBe(false);
  });
});
