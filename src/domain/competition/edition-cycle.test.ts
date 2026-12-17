import { describe, expect, it } from "vitest";
import { nextEditionYear } from "./edition-cycle";

describe("ciclo das competições", () => {
  it("avança a Brazil Cup em quatro anos", () => {
    expect(nextEditionYear("brazil-cup", 1960)).toBe(1964);
    expect(nextEditionYear("brazil-cup", 1964)).toBe(1968);
  });

  it("mantém as competições anuais", () => {
    expect(nextEditionYear("estadores", 2027)).toBe(2028);
  });
});
