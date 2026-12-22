// @vitest-environment node
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken, redirect } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));
vi.mock("next/navigation", () => ({ redirect }));

import { getAccountOverview } from "./account";
import { getAttributes } from "./attributes";
import { getAttribution } from "./attribution";
import { getConsentContext, requireSelfAuditConsent } from "./consent";
import { getDefendSimulation } from "./defend";
import { getTrustBenchmark } from "./trust";

/**
 * Sample data appears only in demo mode, which is a setting. A backend that is down, denies or
 * answers nonsense must reach the error page on every screen, whatever the failure looks like.
 */
const ACCESSORS: [string, () => Promise<unknown>][] = [
  ["dashboard", () => getAttributes()],
  ["attribution", () => getAttribution("location")],
  ["defend", () => getDefendSimulation("location", "8e7fab32-e609-4c9a-b970-0e13e6447236")],
  ["defend without an inference id", () => getDefendSimulation("location")],
  ["trust", () => getTrustBenchmark()],
  ["account", () => getAccountOverview()],
  ["onboarding consent", () => getConsentContext()],
  ["the consent gate", () => requireSelfAuditConsent()],
];

const FAILURES: [string, () => Response][] = [
  ["500", () => HttpResponse.json({ status: 500 }, { status: 500 })],
  ["501", () => HttpResponse.json({ status: 501 }, { status: 501 })],
  ["401", () => HttpResponse.json({ status: 401 }, { status: 401 })],
  ["a dropped connection", () => HttpResponse.error()],
  ["a body that breaks the contract", () => HttpResponse.json({ nope: true })],
];

afterEach(() => vi.unstubAllEnvs());

describe.each(ACCESSORS)("%s", (_screen, load) => {
  it.each(FAILURES)("throws on %s", async (_name, respond) => {
    server.use(http.all("http://localhost:8000/*", respond));
    await expect(load()).rejects.toThrow();
    expect(redirect).not.toHaveBeenCalled(); // an unreadable account is not "no consent yet"
  });

  it("demo mode answers without calling the backend", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    let called = false;
    server.use(
      http.all("http://localhost:8000/*", () => {
        called = true;
        return HttpResponse.error();
      }),
    );
    await load();
    expect(called).toBe(false);
  });
});
