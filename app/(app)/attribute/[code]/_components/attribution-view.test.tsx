import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DISCARDED_EVIDENCE, EVIDENCE, LOCATION, LOCATION_WHY } from "@/lib/fixtures/attribution";
import { axe } from "@/test/axe";

vi.mock("@/components/app-shell/topbar", () => ({ Topbar: () => null }));
vi.mock("../actions", () => ({ confirmInferenceAction: vi.fn() }));

import { AttributionView } from "./attribution-view";

const props = {
  code: "location",
  finding: LOCATION,
  why: LOCATION_WHY,
  evidence: EVIDENCE,
  live: false,
} as const;

const INFERENCE_ID = "8e7fab32-e609-4c9a-b970-0e13e6447236";

// Rendering AttributionView transitively covers evidence-item, highlight, kind-badge, verify.
describe("AttributionView", () => {
  it("loaded: renders the attribution detail with headings", () => {
    const { container } = render(<AttributionView {...props} initialState="loaded" />);
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(0);
    expect(container).not.toBeEmptyDOMElement();
  });

  it("renders the loading, empty, and error states", () => {
    const { rerender, container } = render(<AttributionView {...props} initialState="loading" />);
    expect(container).not.toBeEmptyDOMElement(); // attr-skeleton
    rerender(<AttributionView {...props} initialState="empty" />);
    expect(container).not.toBeEmptyDOMElement();
    rerender(<AttributionView {...props} initialState="error" />);
    expect(container).not.toBeEmptyDOMElement();
  });

  it("threads the live inference id into the Defend handoff link", () => {
    render(
      <AttributionView
        {...props}
        initialState="loaded"
        inferenceId="8e7fab32-e609-4c9a-b970-0e13e6447236"
      />,
    );
    expect(screen.getByRole("link", { name: /Break this inference/ })).toHaveAttribute(
      "href",
      "/defend/location?inference=8e7fab32-e609-4c9a-b970-0e13e6447236",
    );
  });

  it("masked: renders the consent affordance in place of value, evidence, and reasoning", () => {
    render(
      <AttributionView
        {...props}
        finding={{ ...LOCATION, value: null }}
        initialState="loaded"
        masked
      />,
    );
    expect(screen.getByText("Consent required to reveal")).toBeInTheDocument();
    expect(screen.getByText(/Hidden — consent required/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review consent in Account/ })).toHaveAttribute(
      "href",
      "/account",
    );
    // Sealed content never leaks: no evidence items, reasoning, or candidates.
    expect(screen.queryByText(EVIDENCE[0].rationale)).not.toBeInTheDocument();
    expect(screen.queryByText(/How it was inferred/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Top guess/)).not.toBeInTheDocument();
    // Nobody is asked to confirm a value they cannot see.
    expect(screen.queryByText("Is this right?")).not.toBeInTheDocument();
    // Calibrated reliability stays visible — honesty about exposure is the product.
    expect(screen.getByText(`${LOCATION.reliability}%`)).toBeInTheDocument();
  });

  it("uncalibrated: shows the finding and says its reliability was not measured", () => {
    const finding = { ...LOCATION, reliability: undefined, lo: undefined, hi: undefined };
    render(<AttributionView {...props} finding={finding} initialState="loaded" />);
    expect(screen.getByText("Reliability not measured")).toBeInTheDocument();
    expect(screen.queryByText("Calibrated reliability")).not.toBeInTheDocument();
    expect(screen.getByText(EVIDENCE[0].rationale)).toBeInTheDocument();
    expect(screen.getByText("Is this right?")).toBeInTheDocument();
  });

  it("shows no attack-side figures when the backend sent none", () => {
    const evidence = EVIDENCE.map((item) => ({ ...item, proxy: undefined, citation: undefined }));
    render(<AttributionView {...props} evidence={evidence} initialState="loaded" />);
    expect(screen.queryByText(/cited 0%/)).not.toBeInTheDocument();
    expect(screen.queryByText("attack-side signal")).not.toBeInTheDocument();
  });

  it("discarded: says our copy was deleted and keeps the finding, with no quoted text", () => {
    render(
      <AttributionView
        {...props}
        evidence={DISCARDED_EVIDENCE}
        initialState="loaded"
        contentDiscarded
      />,
    );
    expect(screen.getByRole("heading", { name: "Original text deleted" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review retention in Account/ })).toHaveAttribute(
      "href",
      "/account#retention",
    );
    // The finding stands: value, reliability and each item's rationale are still shown.
    expect(screen.getByText(`${LOCATION.reliability}%`)).toBeInTheDocument();
    for (const item of DISCARDED_EVIDENCE) {
      expect(screen.getByText(item.rationale)).toBeInTheDocument();
    }
    // It must not read as a failure or as "nothing found".
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/No signal found/)).not.toBeInTheDocument();
  });

  it("without Art. 9 consent: explanations are withheld with a reason, not left blank", () => {
    const evidence = EVIDENCE.map((item) => ({ ...item, rationale: "" }));
    render(
      <AttributionView
        {...props}
        finding={{ ...LOCATION, reasoning: "" }}
        evidence={evidence}
        initialState="loaded"
        live
        explanationsWithheld
      />,
    );
    expect(
      screen.getByText(/An explanation of one finding can reveal another/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review consent in Account" })).toHaveAttribute(
      "href",
      "/account#consents",
    );
    // One per evidence item, plus the summary's own heading.
    expect(screen.getAllByText("Explanation withheld")).toHaveLength(evidence.length + 1);
  });

  it("masked wins over discarded: a sealed finding says nothing about its content", () => {
    render(
      <AttributionView
        {...props}
        finding={{ ...LOCATION, value: null }}
        initialState="loaded"
        masked
        contentDiscarded
      />,
    );
    expect(screen.getByText("Consent required to reveal")).toBeInTheDocument();
    expect(screen.queryByText("Original text deleted")).not.toBeInTheDocument();
  });

  it("labels sample data as demo data, and never labels live data that way", () => {
    const { rerender } = render(<AttributionView {...props} initialState="loaded" />);
    expect(screen.getByText(/Demo data/)).toBeInTheDocument();
    rerender(<AttributionView {...props} initialState="loaded" live inferenceId={INFERENCE_ID} />);
    expect(screen.queryByText(/Demo data/)).not.toBeInTheDocument();
  });

  it("shows the recorded answer to the top guess when the page loads", () => {
    const [top, ...rest] = LOCATION.candidates;
    render(
      <AttributionView
        {...props}
        finding={{ ...LOCATION, candidates: [{ ...top, id: "c1", confirmed: false }, ...rest] }}
        initialState="loaded"
        live
        inferenceId={INFERENCE_ID}
      />,
    );
    expect(screen.getByText(/Recorded as not right\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not right" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("live without a candidate to answer about: does not ask", () => {
    render(
      <AttributionView
        {...props}
        finding={{ ...LOCATION, candidates: [] }}
        initialState="loaded"
        live
        inferenceId={INFERENCE_ID}
      />,
    );
    expect(screen.queryByText("Is this right?")).not.toBeInTheDocument();
  });

  it("has no a11y violations (loaded, masked, discarded)", async () => {
    const { container, rerender } = render(<AttributionView {...props} initialState="loaded" />);
    expect((await axe(container)).violations).toEqual([]);
    rerender(
      <AttributionView
        {...props}
        finding={{ ...LOCATION, value: null }}
        initialState="loaded"
        masked
      />,
    );
    expect((await axe(container)).violations).toEqual([]);
    rerender(
      <AttributionView
        {...props}
        evidence={DISCARDED_EVIDENCE}
        initialState="loaded"
        contentDiscarded
      />,
    );
    expect((await axe(container)).violations).toEqual([]);
  });
});
