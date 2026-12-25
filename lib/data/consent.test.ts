// @vitest-environment node
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkConsent } from "@/lib/consent/standing";
import { server } from "@/lib/mocks/node";

const { getToken, redirect, redirectToSignIn } = vi.hoisted(() => ({
  redirectToSignIn: vi.fn(() => {
    throw new Error("NEXT_REDIRECT:/sign-in");
  }),
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken, redirectToSignIn }) }));
vi.mock("next/navigation", () => ({ redirect }));

import { getAccountOverview } from "./account";
import { getConsentContext, requireSelfAuditConsent } from "./consent";

const BASE = "http://localhost:8000";

const account = (selfAuditGranted: boolean) => ({
  consents: {
    self_audit: {
      granted: selfAuditGranted,
      policy_version: selfAuditGranted ? "2026-10-11" : null,
      granted_at: selfAuditGranted ? "2026-10-11T09:00:00Z" : null,
    },
    art9_inference: { granted: false, policy_version: null, granted_at: null },
    decoy: { granted: false, policy_version: null, granted_at: null },
  },
  retention: "retain",
  current_policy_version: "2026-10-11",
  connected_accounts: [],
});

afterEach(() => {
  redirect.mockClear();
});

describe("getConsentContext (live)", () => {
  it("serves the LIVE account when the endpoint responds", async () => {
    server.use(http.get(`${BASE}/v1/account`, () => HttpResponse.json(account(true))));
    const ctx = await getConsentContext();
    expect(ctx.live).toBe(true);
    expect(ctx.account.selfAudit.granted).toBe(true);
  });
});

describe("requireSelfAuditConsent (the F1 route gate)", () => {
  it("redirects to /onboarding when the LIVE account has no self_audit consent", async () => {
    server.use(http.get(`${BASE}/v1/account`, () => HttpResponse.json(account(false))));
    await expect(requireSelfAuditConsent()).rejects.toThrow("NEXT_REDIRECT:/onboarding");
    expect(redirect).toHaveBeenCalledWith("/onboarding");
  });

  it("passes when the LIVE account holds self_audit consent", async () => {
    server.use(http.get(`${BASE}/v1/account`, () => HttpResponse.json(account(true))));
    await expect(requireSelfAuditConsent()).resolves.toMatchObject({
      selfAudit: { granted: true },
    });
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("a signed-in user who agreed to an earlier text", () => {
  it("is not locked out: the gate lets them read, and says the consent is outdated", async () => {
    const outdated = { ...account(true), current_policy_version: "2026-12-22" };
    server.use(http.get(`${BASE}/v1/account`, () => HttpResponse.json(outdated)));
    const passed = await requireSelfAuditConsent();
    expect(redirect).not.toHaveBeenCalled();
    expect(passed && checkConsent(passed)).toEqual({
      selfAudit: "outdated",
      art9: "none",
      policyVersion: "2026-12-22",
    });
  });
});

describe("a first audit still running when the user comes back", () => {
  it("is put in the address, so a refresh after it ends still shows it", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    server.use(
      http.get(`${BASE}/v1/account`, () => HttpResponse.json(account(true))),
      http.get(`${BASE}/v1/inferences`, () => HttpResponse.json([])),
      http.get(`${BASE}/v1/runs`, () =>
        HttpResponse.json({ items: [{ id, type: "attack", status: "running" }] }),
      ),
    );
    const { default: DashboardPage } = await import("@/app/(app)/dashboard/page");
    await expect(DashboardPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      `NEXT_REDIRECT:/dashboard?run=${id}`,
    );
  });
});

describe("a signed-in user without self_audit consent", () => {
  it("can open Account, and is still refused by the dashboard", async () => {
    server.use(http.get(`${BASE}/v1/account`, () => HttpResponse.json(account(false))));

    const { default: AccountPage } = await import("@/app/(app)/account/page");
    await expect(AccountPage()).resolves.toBeDefined();
    expect(redirect).not.toHaveBeenCalled();

    const { default: DashboardPage } = await import("@/app/(app)/dashboard/page");
    await expect(DashboardPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "NEXT_REDIRECT:/onboarding",
    );
  });
});

describe("a signed-out visitor", () => {
  it.each([
    ["the consent gate", requireSelfAuditConsent],
    ["the consent step", getConsentContext],
    ["Account", getAccountOverview],
  ])("%s sends them to sign in, without calling the backend", async (_name, load) => {
    getToken.mockResolvedValueOnce(null);
    // No handler for /v1/account: a call would fail the test with a different error.
    await expect(load()).rejects.toThrow("NEXT_REDIRECT:/sign-in");
  });
});
