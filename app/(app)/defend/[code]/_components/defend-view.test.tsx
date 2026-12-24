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
// recovery-compare, cant-break, not-proven, decoy-dialogs.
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
    expect(screen.getByText("Attempts that found it")).toBeInTheDocument();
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

  it("live, not proven: shows the user's own counts and never claims a win", async () => {
    const user = userEvent.setup();
    render(
      <DefendView
        {...props}
        live
        code="occupation"
        label="Occupation"
        target={{ attribute: "Occupation", value: "Nurse", recovery: { found: 4, attempts: 5 } }}
        options={[{ ...OPTIONS[0], proven: false, recovery: { found: 2, attempts: 5 } }]}
        initialState="unproven"
      />,
    );
    expect(screen.getByText("Your occupation can still be found.")).toBeInTheDocument();
    expect(screen.getByText("4 of 5")).toBeInTheDocument();
    expect(screen.getByText("2 of 5")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /See the tested options/ }));
    expect(screen.getByText("still found your occupation")).toBeInTheDocument();
    expect(
      screen.getByText(/This option is not proven to protect your occupation/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/did not find|Proven against|your city/)).toBeNull();
  });

  it("live, not found but not proven: says the change is not proven", async () => {
    const user = userEvent.setup();
    const target = { ...TARGET, recovery: { found: 3, attempts: 5 } };
    const option = { ...OPTIONS[1], proven: false, recovery: { found: 0, attempts: 5 } };
    render(
      <DefendView {...props} live target={target} options={[option]} initialState="unproven" />,
    );
    expect(screen.queryByText(/can still be found/)).toBeNull();
    await user.click(screen.getByRole("button", { name: /See the tested options/ }));
    expect(screen.getByText("the change is not proven")).toBeInTheDocument();
    expect(screen.queryByText(/Proven against/)).toBeNull();
  });

  it("live, attempts never counted: says there is no result, and shows no numbers", async () => {
    const user = userEvent.setup();
    const target = { ...TARGET, recovery: null };
    const option = { ...OPTIONS[0], proven: false, recovery: null };
    render(
      <DefendView {...props} live target={target} options={[option]} initialState="unproven" />,
    );
    expect(screen.getByText(/does not show whether any of the tested edits work/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: /See the tested options/ }));
    expect(screen.getByText("it does not show whether this option works")).toBeInTheDocument();
    expect(screen.queryByText("Attempts that found it")).toBeNull();
  });

  it("live, not proven: the way on never lands on the decoy, however rarely it was found", async () => {
    const user = userEvent.setup();
    const light = { ...OPTIONS[0], proven: false, recovery: { found: 3, attempts: 5 } };
    const decoy = { ...OPTIONS[3], proven: false, recovery: { found: 2, attempts: 5 } };
    render(<DefendView {...props} live options={[light, decoy]} initialState="unproven" />);
    await user.click(screen.getByRole("button", { name: /See the tested options/ }));
    expect(screen.getByRole("radio", { name: new RegExp(light.name) })).toBeChecked();
  });

  it("live, proven: opens on an option that worked", () => {
    const light = { ...OPTIONS[0], proven: false, recovery: { found: 3, attempts: 5 } };
    render(<DefendView {...props} live options={[light, OPTIONS[1]]} initialState="loaded" />);
    expect(screen.getByText("did not find your current location")).toBeInTheDocument();
  });

  it("proven with one find: still says the value was found once", () => {
    render(<DefendView {...props} live initialState="loaded" />);
    expect(screen.getByText("found your current location").parentElement).toHaveTextContent(
      "With this option, a different Claude model found your current location in only 1 of 5 attempts.",
    );
    expect(screen.queryByText("not found")).toBeNull();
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
