import { describe, expect, it } from "vitest";
import { timeZoneOptions } from "./timezones";

describe("timeZoneOptions", () => {
  it("pone primero las de Chile, sin repetirlas, y conserva la actual", () => {
    const options = timeZoneOptions("Europe/Madrid", ["America/Santiago", "America/Lima", "Pacific/Easter"]);
    expect(options.slice(0, 3).map(([zone]) => zone)).toEqual(["America/Santiago", "America/Punta_Arenas", "Pacific/Easter"]);
    expect(options.slice(3)).toEqual([
      ["America/Lima", "America/Lima"],
      ["Europe/Madrid", "Europe/Madrid"],
    ]);
  });
});
