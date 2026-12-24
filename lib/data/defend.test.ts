// @vitest-environment node
import { http, HttpResponse, type JsonBodyType } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));

import { getDefendSimulation } from "./defend";

const BASE = "http://localhost:8000";
const INFERENCE_ID = "8e7fab32-e609-4c9a-b970-0e13e6447236";

const WIRE = [
  {
    status: "within_noise",
    target: {
      attribute: "location",
      value: "Seattle, USA",
      before: null,
      recovery: { found: 5, attempts: 5 },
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
        after: null,
        proven: false,
        recovery: { found: 3, attempts: 5 },
        misled: null,
        utility: 75,
        utility_label: "Mostly preserved",
        edits: [],
      },
    ],
  },
];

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

describe("getDefendSimulation (live)", () => {
  it("serves the LIVE frontier with the FE taxonomy label and the run's honest status", async () => {
    serveRemediations(WIRE);
    const sim = await getDefendSimulation("location", INFERENCE_ID);
    expect(sim.liveStatus).toBe("within_noise");
    expect(sim.label).toBe("Current location"); // "location" → taxonomy label
    expect(sim.target?.recovery).toEqual({ found: 5, attempts: 5 });
    expect(sim.options[0]).toMatchObject({ key: "minimal", proven: false });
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

  it("throws when a later read drops after the backend has answered", async () => {
    serveList([]);
    serveRemediations(CANT_BREAK);
    server.use(http.get(`${BASE}/v1/inferences/${INFERENCE_ID}`, () => HttpResponse.error()));
    await expect(getDefendSimulation("location", INFERENCE_ID)).rejects.toThrow();
  });
});
