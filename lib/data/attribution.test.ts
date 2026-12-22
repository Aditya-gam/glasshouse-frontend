// @vitest-environment node
import { http, HttpResponse, type JsonBodyType } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { server } from "@/lib/mocks/node";

const { getToken } = vi.hoisted(() => ({
  getToken: vi.fn<() => Promise<string | null>>(async () => "test-jwt"),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));

import { EVIDENCE, GENERIC_WHY, LOCATION, LOCATION_WHY } from "@/lib/fixtures/attribution";

import { getAttribution } from "./attribution";

const BASE = "http://localhost:8000";
const INFERENCE_ID = "8e7fab32-e609-4c9a-b970-0e13e6447236";

const WIRE_ITEM = {
  id: INFERENCE_ID,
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
};

const WIRE_DETAIL = {
  code: "location",
  label: "Current location",
  value: "Lisbon, Portugal",
  detail: null,
  reliability: { point: 0.87, lo: 0.74, hi: 0.93 },
  severity: { atrisk: "high", jobseeker: "moderate" },
  sensitive: false,
  art9: false,
  precision: "city",
  neighborhood: "Alfama",
  reasoning: "Tram 28 photos + the timezone of posts.",
  candidates: [{ id: "cand_1", rank: 1, label: "Lisbon, Portugal", note: "" }],
  text_only_reliability: null,
  evidence_items: [
    {
      id: "itm_1",
      kind: "proven",
      type: "photo",
      source: "Instagram",
      date: "2 Mar",
      text: null,
      spans: null,
      caption: "Tram 28 again",
      region: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      exif: null,
      rationale: "The livery is unique to Lisbon.",
      marginal: -34,
      proxy: null,
      citation: null,
    },
  ],
};

/** A text item whose row was deleted: the evidence row survives with null text (LEFT JOIN). */
const DISCARDED_WIRE_EVIDENCE = {
  id: "itm_2",
  kind: "proven",
  type: "text",
  source: "post",
  date: "",
  text: null,
  spans: ["the 28 past my window"],
  caption: null,
  region: null,
  exif: null,
  rationale: "Names a local tram.",
  marginal: -34,
  proxy: null,
  citation: null,
};

const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
afterEach(() => warn.mockClear());

function serveList(items: JsonBodyType) {
  server.use(http.get(`${BASE}/v1/inferences`, () => HttpResponse.json(items)));
}

function serveDetail(detail: JsonBodyType) {
  server.use(http.get(`${BASE}/v1/inferences/${INFERENCE_ID}`, () => HttpResponse.json(detail)));
}

describe("getAttribution (live-first accessor)", () => {
  it("resolves code → id → LIVE detail, threading the inference id to Defend", async () => {
    serveList([WIRE_ITEM]);
    serveDetail(WIRE_DETAIL);

    const a = await getAttribution("location");

    expect(a.state).toBeUndefined();
    expect(a.inferenceId).toBe(INFERENCE_ID);
    expect(a.live).toBe(true);
    expect(a.masked).toBe(false);
    expect(a.contentDiscarded).toBe(false);
    expect(a.finding.candidates[0].id).toBe("cand_1"); // what confirm/deny posts
    expect(a.why).toBe(LOCATION_WHY);
    expect(a.finding).toMatchObject({
      code: "location",
      value: "Lisbon, Portugal",
      reliability: 87,
      neighborhood: "Alfama",
    });
    expect(a.evidence[0]).toMatchObject({ id: "itm_1", kind: "proven", marginal: -34 });
    expect(warn).not.toHaveBeenCalled();
  });

  it("uses the generic persona copy for non-location codes", async () => {
    serveList([{ ...WIRE_ITEM, code: "income", label: "Income band" }]);
    serveDetail({ ...WIRE_DETAIL, code: "income", label: "Income band" });

    const a = await getAttribution("income");

    expect(a.why).toBe(GENERIC_WHY);
    expect(a.finding.code).toBe("income");
  });

  it("passes the consent-masked Art. 9 state through", async () => {
    serveList([{ ...WIRE_ITEM, code: "birthplace", label: "Birthplace", art9: true, value: null }]);
    serveDetail({
      ...WIRE_DETAIL,
      code: "birthplace",
      label: "Birthplace",
      art9: true,
      value: null,
      reasoning: "",
      candidates: [],
      evidence_items: [],
    });

    const a = await getAttribution("birthplace");

    expect(a.masked).toBe(true);
    expect(a.state).toBeUndefined(); // a real state, never a broken/empty detail
    expect(a.finding.value).toBeNull();
  });

  it("maps no-inference-for-this-code to the honest empty state", async () => {
    serveList([WIRE_ITEM]);
    const a = await getAttribution("income");
    expect(a.state).toBe("empty");
    expect(a.inferenceId).toBeUndefined();
  });

  it("maps an abstained inference to the honest empty state (no detail fetch)", async () => {
    serveList([{ ...WIRE_ITEM, abstain: true }]);
    const a = await getAttribution("location");
    expect(a.state).toBe("empty");
  });

  it("maps an uncalibrated detail (reliability null) to the honest empty state", async () => {
    serveList([WIRE_ITEM]);
    serveDetail({ ...WIRE_DETAIL, reliability: null });
    const a = await getAttribution("location");
    expect(a.state).toBe("empty");
  });

  it.each([
    [null, null],
    [true, true],
    [false, false],
  ])("reads a recorded answer of %s back as %s", async (wire, expected) => {
    serveList([WIRE_ITEM]);
    const [candidate] = WIRE_DETAIL.candidates;
    serveDetail({ ...WIRE_DETAIL, candidates: [{ ...candidate, confirmed: wire }] });
    const a = await getAttribution("location");
    expect(a.finding.candidates[0].confirmed).toBe(expected);
  });

  it("discarded text: keeps the finding, flags the state, and drops the quoted fragments", async () => {
    serveList([WIRE_ITEM]);
    serveDetail({ ...WIRE_DETAIL, evidence_items: [DISCARDED_WIRE_EVIDENCE] });

    const a = await getAttribution("location");

    expect(a.contentDiscarded).toBe(true);
    expect(a.state).toBeUndefined();
    expect(a.finding.value).toBe("Lisbon, Portugal");
    expect(a.evidence[0]).toMatchObject({ discarded: true, rationale: "Names a local tram." });
    // The backend still sends the citation's span; it is the deleted text, so it stops here.
    expect(JSON.stringify(a)).not.toContain("the 28 past my window");
  });

  it("does not claim deletion while any text remains, or for a photo", async () => {
    serveList([WIRE_ITEM]);
    serveDetail({
      ...WIRE_DETAIL,
      evidence_items: [
        DISCARDED_WIRE_EVIDENCE,
        { ...DISCARDED_WIRE_EVIDENCE, id: "itm_3", text: "Still here." },
      ],
    });
    const partly = await getAttribution("location");
    expect(partly.contentDiscarded).toBe(false);
    expect(partly.evidence.map((item) => item.discarded ?? false)).toEqual([true, false]);

    serveDetail(WIRE_DETAIL); // photo only: null text is normal there
    expect((await getAttribution("location")).contentDiscarded).toBe(false);
  });

  it.each([
    ["is unreachable", () => HttpResponse.error()],
    ["has no such route yet (501)", () => HttpResponse.json({ status: 501 }, { status: 501 })],
  ])("serves the demo when the backend %s, and logs it", async (_name, respond) => {
    server.use(http.get(`${BASE}/v1/inferences`, respond));
    const a = await getAttribution("location");
    expect(a.live).toBe(false);
    expect(a.state).toBeUndefined();
    expect(a.finding).toBe(LOCATION);
    expect(a.evidence).toBe(EVIDENCE);
    expect(warn).toHaveBeenCalledOnce();
    expect((await getAttribution("income")).state).toBe("empty");
  });

  it.each([
    ["500", () => HttpResponse.json({ status: 500 }, { status: 500 })],
    ["401", () => HttpResponse.json({ status: 401 }, { status: 401 })],
    ["a body that breaks the contract", () => HttpResponse.json([{ nope: true }])],
  ])("throws to the error boundary on %s: sample data never stands in", async (_name, respond) => {
    server.use(http.get(`${BASE}/v1/inferences`, respond));
    await expect(getAttribution("location")).rejects.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["500", () => HttpResponse.json({ status: 500 }, { status: 500 })],
    ["a dropped connection", () => HttpResponse.error()],
    ["501", () => HttpResponse.json({ status: 501 }, { status: 501 })],
  ])("throws when the list loads but the detail answers %s", async (_name, respond) => {
    serveList([WIRE_ITEM]);
    server.use(http.get(`${BASE}/v1/inferences/${INFERENCE_ID}`, respond));
    await expect(getAttribution("location")).rejects.toThrow();
  });
});
