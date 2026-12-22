// @vitest-environment node
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));

import { getAttributes } from "./attributes";

const BASE = "http://localhost:8000";

const WIRE = [
  {
    code: "location",
    label: "Current location",
    value: "Lisbon, Portugal",
    detail: null,
    reliability: { point: 0.87, lo: 0.74, hi: 0.93 },
    evidence: "Tram 28 photos",
    evidence_count: 3,
    abstain: false,
    sensitive: false,
    art9: false,
    severity: { atrisk: "high", jobseeker: "moderate" },
  },
];

describe("getAttributes (live)", () => {
  it("serves LIVE inferences when the endpoint responds", async () => {
    server.use(http.get(`${BASE}/v1/inferences`, () => HttpResponse.json(WIRE)));
    const { attrs: items, live } = await getAttributes();
    expect(live).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ code: "location", reliability: 87 });
  });

  it("passes an EMPTY live result through (a real user with no runs) — never fixtures", async () => {
    server.use(http.get(`${BASE}/v1/inferences`, () => HttpResponse.json([])));
    await expect(getAttributes()).resolves.toEqual({ attrs: [], live: true });
  });
});
