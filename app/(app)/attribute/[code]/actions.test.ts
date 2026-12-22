// @vitest-environment node
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken, refresh } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
  refresh: vi.fn<() => void>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));

import { confirmInferenceAction } from "./actions";

const INPUT = {
  inferenceId: "8e7fab32-e609-4c9a-b970-0e13e6447236",
  candidateId: "3f0e6a52-8a0b-4a55-9d0f-0f7a3c1b2d4e",
  confirmed: false,
};
const URL = `http://localhost:8000/v1/inferences/${INPUT.inferenceId}/confirm`;

beforeEach(() => {
  refresh.mockClear();
});

describe("confirmInferenceAction", () => {
  it("posts {candidate_id, confirmed} as the signed-in user and refreshes the page data", async () => {
    let seen: { auth: string | null; body: unknown } | undefined;
    server.use(
      http.post(URL, async ({ request }) => {
        seen = { auth: request.headers.get("authorization"), body: await request.json() };
        return HttpResponse.json({
          inference_id: INPUT.inferenceId,
          candidate_id: INPUT.candidateId,
          confirmed: false,
        });
      }),
    );
    await expect(confirmInferenceAction(INPUT)).resolves.toEqual({
      ok: true,
      live: true,
      confirmed: false,
    });
    expect(seen).toEqual({
      auth: "Bearer test-jwt",
      body: { candidate_id: INPUT.candidateId, confirmed: false },
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("acknowledges without storing only on a documented 501", async () => {
    server.use(http.post(URL, () => HttpResponse.json({ status: 501 }, { status: 501 })));
    await expect(confirmInferenceAction(INPUT)).resolves.toEqual({
      ok: true,
      live: false,
      confirmed: false,
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    ["500", () => HttpResponse.json({ status: 500 }, { status: 500 })],
    ["404 (not the caller's inference)", () => HttpResponse.json({ status: 404 }, { status: 404 })],
    ["network failure", () => HttpResponse.error()],
    ["a response that breaks the contract", () => HttpResponse.json({ nope: true })],
  ])("reports a failure on %s", async (_name, respond) => {
    server.use(http.post(URL, respond));
    await expect(confirmInferenceAction(INPUT)).resolves.toEqual({ ok: false, code: "error" });
  });

  it.each([
    ["a non-UUID inference id", { ...INPUT, inferenceId: "../account" }],
    ["a non-UUID candidate id", { ...INPUT, candidateId: "Lisbon, Portugal" }],
    ["a non-boolean answer", { ...INPUT, confirmed: "yes" }],
    ["nothing", undefined],
  ])("rejects %s without calling the backend", async (_name, input) => {
    let called = false;
    server.use(
      http.post("http://localhost:8000/*", () => {
        called = true;
        return HttpResponse.json({});
      }),
    );
    await expect(confirmInferenceAction(input)).resolves.toEqual({ ok: false, code: "error" });
    expect(called).toBe(false);
  });
});
