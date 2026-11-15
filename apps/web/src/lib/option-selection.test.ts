import { describe, expect, it } from "vitest";
import { firstInvalidGroup, toggleOption, type SelectableGroup } from "./option-selection";

const size: SelectableGroup = { id: "g1", name: "Tamaño", minSelect: 1, maxSelect: 1, optionIds: ["m", "g"] };
const extras: SelectableGroup = { id: "g2", name: "Agregados", minSelect: 0, maxSelect: 2, optionIds: ["q", "a", "j"] };

describe("elegir opciones", () => {
  it("en un grupo de una elección, otra opción reemplaza la anterior", () => {
    expect(toggleOption(["m"], size, "g")).toEqual(["g"]);
    expect(toggleOption(["m", "q"], size, "g").sort()).toEqual(["g", "q"]);
  });

  it("no pasa del máximo y se puede desmarcar", () => {
    let selected = toggleOption([], extras, "q");
    selected = toggleOption(selected, extras, "a");
    expect(toggleOption(selected, extras, "j")).toEqual(selected); // Máximo 2.
    expect(toggleOption(selected, extras, "q")).toEqual(["a"]);
  });

  it("detecta el grupo obligatorio sin elegir", () => {
    expect(firstInvalidGroup([size, extras], ["q"])?.name).toBe("Tamaño");
    expect(firstInvalidGroup([size, extras], ["g", "q"])).toBeNull();
  });
});
