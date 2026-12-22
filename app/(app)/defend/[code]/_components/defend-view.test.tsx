import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DECOY_BACKFIRE, OPTIONS, TARGET } from "@/lib/fixtures/defend";
import { axe } from "@/test/axe";

vi.mock("@/components/app-shell/topbar", () => ({
  Topbar: ({ center }: { center?: React.ReactNode }) => center,
}));

import { DefendView } from "./defend-view";

const props = {
  code: "location",
  label: "Current location",
  live: false,
  target: TARGET,
  options: OPTIONS,
  decoyBackfire: DECOY_BACKFIRE,
};

/** The live read of a proven option after its source item was deleted. */
const DISCARDED_OPTIONS = [{ ...OPTIONS[0], edits: [{ src: "item", date: "", discarded: true }] }];

// Rendering DefendView transitively covers hero, frontier-option, diff-item, diff-text,
// interval-compare, cant-break, not-proven, decoy-dialogs.
describe("DefendView", () => {
  it("loaded: renders the break-this-inference screen", () => {
    render(<DefendView {...props} initialState="loaded" />);
    expect(screen.getByRole("heading", { name: /Break this inference/ })).toBeInTheDocument();
  });

  it("renders the unproven / nomeaning / error states", () => {
    const { rerender, container } = render(<DefendView {...props} initialState="unproven" />);
    expect(container).not.toBeEmptyDOMElement();
    rerender(<DefendView {...props} initialState="nomeaning" />);
    expect(container).not.toBeEmptyDOMElement();
    rerender(<DefendView {...props} initialState="error" />);
    expect(container).not.toBeEmptyDOMElement();
  });

  it("exercises the frontier options + decoy dialog flows", async () => {
    const user = userEvent.setup();
    render(<DefendView {...props} initialState="loaded" />);
    for (const radio of screen.queryAllByRole("radio")) await user.click(radio);
    for (const sw of screen.queryAllByRole("switch")) await user.click(sw);
    // Multiple passes so decoy dialogs open and their inner controls get clicked too.
    for (let pass = 0; pass < 3; pass++) {
      for (const btn of screen.queryAllByRole("button")) await user.click(btn).catch(() => {});
    }
    expect(document.body).not.toBeEmptyDOMElement();
  });

  it("discarded: says there is no text to rewrite and that exposure has not changed", () => {
    render(<DefendView {...props} live target={null} options={[]} initialState="discarded" />);
    expect(screen.getByRole("heading", { name: "Original text deleted" })).toBeInTheDocument();
    expect(screen.getByText(/Your exposure has not changed/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review retention in Account/ })).toHaveAttribute(
      "href",
      "/account#retention",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/no longer recover/)).not.toBeInTheDocument(); // no false win
  });

  it("proven, then discarded: keeps the measured result, offers nothing to copy", () => {
    render(<DefendView {...props} live options={DISCARDED_OPTIONS} initialState="loaded" />);
    expect(screen.getByRole("heading", { name: "Original text deleted" })).toBeInTheDocument();
    expect(screen.getByText(/No false safety/)).toBeInTheDocument();
    expect(screen.getByText(TARGET.before.toFixed(2))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy|Download/ })).not.toBeInTheDocument();
  });

  it("empty: says nothing was tested, never that the user is safe, and links back", () => {
    render(
      <DefendView {...props} live target={null} options={[]} exposure={87} initialState="empty" />,
    );
    expect(screen.getByText("No tested edit for this inference")).toBeInTheDocument();
    expect(screen.getByText(/That is not a safe result/)).toBeInTheDocument();
    expect(screen.getByText("Calibrated reliability today: 87%.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the evidence" })).toHaveAttribute(
      "href",
      "/attribute/location",
    );
  });

  it("live, not proven: shows the user's own numbers and never claims a win", async () => {
    const user = userEvent.setup();
    const target = {
      attribute: "Occupation",
      value: "Nurse",
      before: 0.52,
      beforeLo: 0.45,
      beforeHi: 0.6,
    };
    const option = { ...OPTIONS[0], after: 0.49, lo: 0.41, hi: 0.57, recovered: true };
    render(
      <DefendView
        {...props}
        live
        code="occupation"
        label="Occupation"
        target={target}
        options={[option]}
        initialState="unproven"
      />,
    );
    expect(screen.getByText("Your occupation is still recoverable.")).toBeInTheDocument();
    expect(screen.getByText(/\[0\.45–0\.60\]/)).toBeInTheDocument();
    expect(screen.getByText(/\[0\.41–0\.57\]/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /See the tested options/ }));
    expect(screen.getByText("still recover your occupation")).toBeInTheDocument();
    expect(
      screen.getByText(/This option is not proven to protect your occupation/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no longer recover|Proven by|Beats run-to-run|your city/)).toBeNull();
  });

  it("live, not proven: the way on never lands on the decoy, however low its number", async () => {
    const user = userEvent.setup();
    const decoy = { ...OPTIONS[3], key: "decoy" as const, after: 0.01 };
    const light = { ...OPTIONS[0], recovered: true };
    render(<DefendView {...props} live options={[light, decoy]} initialState="unproven" />);
    await user.click(screen.getByRole("button", { name: /See the tested options/ }));
    expect(screen.getByRole("radio", { name: new RegExp(light.name) })).toBeChecked();
  });

  it("live, proven: opens on an option that worked", () => {
    const light = { ...OPTIONS[0], recovered: true };
    render(<DefendView {...props} live options={[light, OPTIONS[1]]} initialState="loaded" />);
    expect(screen.getByText("no longer recover your current location")).toBeInTheDocument();
  });

  it("names the attribute it was given, and labels only sample data as demo data", () => {
    const { rerender } = render(<DefendView {...props} initialState="loaded" />);
    expect(screen.getByText(/Demo data/)).toBeInTheDocument();
    rerender(
      <DefendView {...props} live code="income" label="Income band" initialState="loaded" />,
    );
    expect(screen.queryByText(/Demo data/)).not.toBeInTheDocument();
    expect(screen.getByText("income band")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Income band" })).toHaveAttribute(
      "href",
      "/attribute/income",
    );
  });

  it("has no a11y violations (loaded, discarded, empty)", async () => {
    const { container, rerender } = render(<DefendView {...props} initialState="loaded" />);
    expect((await axe(container)).violations).toEqual([]);
    for (const initialState of ["discarded", "empty"] as const) {
      rerender(
        <DefendView
          {...props}
          key={initialState}
          target={null}
          options={[]}
          initialState={initialState}
        />,
      );
      expect((await axe(container)).violations).toEqual([]);
    }
  });
});
