import { describe, expect, it } from "vitest";

import { consentStanding } from "./standing";

const NOW = "2026-12-22";

describe("consentStanding", () => {
  it.each([
    ["never agreed", { granted: false }, "none"],
    ["withdrawn, whatever the version", { granted: false, policyVersion: NOW }, "none"],
    ["agreed to an earlier text", { granted: true, policyVersion: "2026-10-12" }, "outdated"],
    ["agreed to a text nobody recorded", { granted: true }, "outdated"],
    ["agreed to the text in force", { granted: true, policyVersion: NOW }, "current"],
  ])("%s → %s", (_case, state, standing) => {
    expect(consentStanding(state, NOW)).toBe(standing);
  });
});
