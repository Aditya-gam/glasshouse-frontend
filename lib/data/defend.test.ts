// @vitest-environment node
import { http, HttpResponse, type JsonBodyType } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));

import { OPTIONS, TARGET } from "@/lib/fixtures/defend";

import { getDefendSimulation } from "./defend";

const BASE = "http://localhost:8000";
const INFERENCE_ID = "8e7fab32-e609-4c9a-b970-0e13e6447236";

const WIRE = [
  {
    status: "within_noise",
    target: {
      attribute: "location",
      value: "Seattle, USA",
      before: { point: 0.86, lo: 0.8, hi: 0.9 },
    },
    options: [
      {
        key: "minimal",
        name: "Light edit",
        desc: "Generalize the leaking cue.",
        truthful: true,
        recommended: null,
        opt_in: null,
        remove: null,
        after: { point: 0.79, lo: 0.73, hi: 0.86 },
        recovered: true,
        misled: null,
        utility: 75,
        utility_label: "Mostly preserved",
        edits: [],
      },
    ],
  },
];

const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
afterEach(() => warn.mockClear());

/** The finding behind INFERENCE_ID, with its text present or deleted. */
function serveDetail(text: string | null) {
  server.use(
    http.get(`${BASE}/v1/inferences/${INFERENCE_ID}`, () =>
      HttpResponse.json({
        code: "location",
        label: "Current location",
        value: "Seattle, USA",
        detail: null,
        reliability: { point: 0.86, lo: 0.8, hi: 0.9 },
        severity: { atrisk: "high", jobseeker: "moderate" },
        sensitive: false,
        art9: false,
        precision: "city",
        neighborhood: null,
        reasoning: "",
        candidates: [],
        text_only_reliability: null,
        evidence_items: [
          {
            id: "itm_1",
            kind: "proven",
            type: "text",
            source: "post",
            date: "",
            text,
            spans: null,
            caption: null,
            region: null,
            exif: null,
            rationale: "Names a ferry.",
            marginal: -34,
            proxy: null,
            citation: null,
          },
        ],
      }),
    ),
  );
}

function serveRemediations(body: JsonBodyType) {
  server.use(http.get(`${BASE}/v1/remediations`, () => HttpResponse.json(body)));
}

function serveList(items: JsonBodyType) {
  server.use(http.get(`${BASE}/v1/inferences`, () => HttpResponse.json(items)));
}

/** What the backend sends when a finding has no options (also when nothing was ever run). */
const CANT_BREAK = [{ ...WIRE[0], status: "cant_break", options: [] }];

describe("getDefendSimulation (live-first accessor)", () => {
  it("serves the LIVE frontier with the FE taxonomy label and the run's honest status", async () => {
    serveRemediations(WIRE);
    const sim = await getDefendSimulation("location", INFERENCE_ID);
    expect(sim.liveStatus).toBe("within_noise");
    expect(sim.label).toBe("Current location"); // "location" → taxonomy label
    expect(sim.target?.before).toBe(0.86);
    expect(sim.options[0]).toMatchObject({ key: "minimal", after: 0.79 });
    expect(warn).not.toHaveBeenCalled();
  });

  it("names the attribute from the inference, not from the URL", async () => {
    serveRemediations(WIRE);
    const sim = await getDefendSimulation("income", INFERENCE_ID);
    expect(sim).toMatchObject({ code: "location", label: "Current location" });
  });

  it.each([undefined, "not-a-uuid"])(
    "resolves the inference from the attribute code when the link carries %s",
    async (requested) => {
      serveList([
        {
          id: INFERENCE_ID,
          code: "location",
          label: "Current location",
          value: "Seattle, USA",
          detail: null,
          reliability: { point: 0.86, lo: 0.8, hi: 0.9 },
          evidence: "",
          evidence_count: 1,
          abstain: false,
          sensitive: false,
          art9: false,
          severity: { atrisk: "high", jobseeker: "moderate" },
        },
      ]);
      serveRemediations(WIRE);
      const sim = await getDefendSimulation("location", requested);
      expect(sim.liveStatus).toBe("within_noise");
    },
  );

  it("no tested edit because the text was deleted → discarded, never the sample frontier", async () => {
    serveRemediations(CANT_BREAK);
    serveDetail(null);
    const sim = await getDefendSimulation("location", INFERENCE_ID);
    expect(sim).toMatchObject({ liveStatus: "discarded", options: [], target: null });
  });

  it("no tested edit while the text is still there → empty", async () => {
    serveRemediations(CANT_BREAK);
    serveDetail("Took the ferry home.");
    expect((await getDefendSimulation("location", INFERENCE_ID)).liveStatus).toBe("empty");
  });

  it("no inference for this attribute → empty", async () => {
    serveList([]);
    expect((await getDefendSimulation("location")).liveStatus).toBe("empty");
  });

  it("drops the stored rewrite when the original it was made from is gone", async () => {
    const edit = { src: "itm_1", date: "", original: null, edited: "Took a ferry home." };
    serveRemediations([{ ...WIRE[0], options: [{ ...WIRE[0].options[0], edits: [edit] }] }]);
    const sim = await getDefendSimulation("location", INFERENCE_ID);
    expect(sim.options[0].edits).toEqual([{ src: "itm_1", date: "", discarded: true }]);
    expect(JSON.stringify(sim)).not.toContain("ferry home");
  });

  it.each([
    ["is unreachable", () => HttpResponse.error()],
    ["has no such route yet (501)", () => HttpResponse.json({ status: 501 }, { status: 501 })],
  ])("serves the demo when the backend %s, and logs it", async (_name, respond) => {
    server.use(
      http.get(`${BASE}/v1/remediations`, respond),
      http.get(`${BASE}/v1/inferences`, respond),
    );
    for (const requested of [INFERENCE_ID, undefined]) {
      const sim = await getDefendSimulation("location", requested);
      expect(sim.liveStatus).toBeUndefined();
      expect(sim.target).toEqual(TARGET);
      expect(sim.options).toEqual(OPTIONS);
    }
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["500", () => HttpResponse.json({ status: 500 }, { status: 500 })],
    ["403", () => HttpResponse.json({ status: 403 }, { status: 403 })],
    ["a body that breaks the contract", () => HttpResponse.json([{ nope: true }])],
  ])("throws to the error boundary on %s: sample data never stands in", async (_name, respond) => {
    server.use(http.get(`${BASE}/v1/remediations`, respond));
    await expect(getDefendSimulation("location", INFERENCE_ID)).rejects.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it("throws when a later read drops after the backend has answered", async () => {
    serveList([]);
    serveRemediations(CANT_BREAK);
    server.use(http.get(`${BASE}/v1/inferences/${INFERENCE_ID}`, () => HttpResponse.error()));
    await expect(getDefendSimulation("location", INFERENCE_ID)).rejects.toThrow();
  });
});
