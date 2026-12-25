// @vitest-environment node
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ getToken: async () => "test-jwt" }),
}));

import { startAuditAction } from "./actions";

const KEY = "11111111-1111-4111-8111-111111111111";
const PROBLEMS = "https://glasshouse.app/problems";

describe("startAuditAction", () => {
  it.each([
    [403, `${PROBLEMS}/consent-outdated`, "consent-outdated"],
    [403, `${PROBLEMS}/consent-missing`, "consent"],
    [500, "about:blank", "error"],
  ])("a %s of type %s → %s", async (status, type, code) => {
    server.use(
      http.post("http://localhost:8000/v1/runs", () =>
        HttpResponse.json({ type, title: "Refused", status }, { status }),
      ),
    );
    await expect(startAuditAction({ key: KEY })).resolves.toEqual({ ok: false, code });
  });
});
