// @vitest-environment node
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));

import { getAccountOverview } from "./account";

const BASE = "http://localhost:8000";

describe("getAccountOverview (live)", () => {
  it("serves the LIVE account and maps connections to the screen shape", async () => {
    server.use(
      http.get(`${BASE}/v1/account`, () =>
        HttpResponse.json({
          consents: {
            self_audit: {
              granted: true,
              policy_version: "2026-10-11",
              granted_at: "2026-10-11T09:00:00Z",
            },
            art9_inference: { granted: false, policy_version: null, granted_at: null },
            decoy: { granted: false, policy_version: null, granted_at: null },
          },
          retention: "retain",
          current_policy_version: "2026-10-11",
          connected_accounts: [
            {
              id: "22222222-2222-4222-8222-222222222222",
              platform: "reddit",
              handle: "u/marta",
              status: "active",
            },
          ],
        }),
      ),
    );

    const overview = await getAccountOverview();

    expect(overview?.live).toBe(true);
    expect(overview?.connections).toEqual([
      {
        id: "22222222-2222-4222-8222-222222222222",
        icon: "message-square",
        name: "Reddit",
        handle: "u/marta",
        status: "active",
      },
    ]);
  });

  it("tells an erased user apart from a sign-in the backend rejects", async () => {
    const refuse = (title: string) =>
      server.use(
        http.get("http://localhost:8000/v1/account", () =>
          HttpResponse.json({ type: "about:blank", title, status: 401 }, { status: 401 }),
        ),
      );
    refuse("unknown user");
    await expect(getAccountOverview()).resolves.toBeNull();
    refuse("invalid token");
    await expect(getAccountOverview()).rejects.toMatchObject({ status: 401 });
  });
});
