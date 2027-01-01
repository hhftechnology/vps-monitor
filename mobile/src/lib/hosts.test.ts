import { describe, expect, it } from "vitest";

import { normalizeHostNames } from "./hosts";

describe("normalizeHostNames", () => {
  it("supports string and object host payloads", () => {
    const normalized = normalizeHostNames([
      "alpha",
      { name: "beta" },
      { Name: "gamma" },
      { host: "delta" },
      { Host: "epsilon" },
    ]);

    expect(normalized).toEqual(["alpha", "beta", "gamma", "delta", "epsilon"]);
  });

  it("drops invalid values and de-duplicates host names", () => {
    const normalized = normalizeHostNames([
      "alpha",
      "alpha",
      { name: " " },
      null,
      undefined,
      { Name: "alpha" },
      { host: "zeta" },
    ]);

    expect(normalized).toEqual(["alpha", "zeta"]);
  });
});
