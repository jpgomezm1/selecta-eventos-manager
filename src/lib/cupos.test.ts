import { describe, expect, it } from "vitest";
import { seCruzan } from "@/lib/cupos";

describe("seCruzan", () => {
  it("detecta franjas que se tocan por dentro", () => {
    expect(seCruzan("14:00:00", "17:00:00", "16:00:00", "23:00:00")).toBe(true);
  });
  it("franjas seguidas no se cruzan", () => {
    expect(seCruzan("14:00:00", "17:00:00", "17:00:00", "23:00:00")).toBe(false);
  });
  it("turno que pasa la medianoche", () => {
    expect(seCruzan("18:00:00", "00:00:00", "22:00:00", "23:30:00")).toBe(true);
    expect(seCruzan("18:00:00", "02:00:00", "08:00:00", "12:00:00")).toBe(false);
  });
  it("sin horario no se descarta el cruce", () => {
    expect(seCruzan(null, null, "08:00:00", "12:00:00")).toBe(true);
  });
});
