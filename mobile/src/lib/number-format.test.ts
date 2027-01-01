import { describe, expect, it } from "vitest";

import { formatCompactNumber, formatPercent, roundTo } from "./number-format";

describe("number-format helpers", () => {
  it("rounds percentages with one decimal by default", () => {
    expect(formatPercent(53.666)).toBe("53.7%");
    expect(formatPercent(undefined)).toBe("0.0%");
  });

  it("formats compact numbers without long floating tails", () => {
    expect(formatCompactNumber(0.0266666666666667, 2)).toBe("0.03");
    expect(formatCompactNumber(189.7, 2)).toBe("189.7");
  });

  it("supports explicit decimal rounding", () => {
    expect(roundTo(25.345, 2)).toBe(25.35);
  });
});
