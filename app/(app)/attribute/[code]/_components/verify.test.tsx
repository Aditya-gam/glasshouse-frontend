import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { axe } from "@/test/axe";

import type { ConfirmInferenceResult } from "../actions";

const { confirmInferenceAction } = vi.hoisted(() => ({
  confirmInferenceAction: vi.fn<(input: unknown) => Promise<ConfirmInferenceResult>>(),
}));
vi.mock("../actions", () => ({ confirmInferenceAction }));

import { Verify } from "./verify";

const TARGET = {
  inferenceId: "8e7fab32-e609-4c9a-b970-0e13e6447236",
  candidateId: "3f0e6a52-8a0b-4a55-9d0f-0f7a3c1b2d4e",
};

const confirmButton = () => screen.getByRole("button", { name: "Confirm" });
const denyButton = () => screen.getByRole("button", { name: "Not right" });

beforeEach(() => {
  confirmInferenceAction.mockReset();
});

describe("Verify", () => {
  it("posts the candidate id and shows the answer as recorded once it is saved", async () => {
    const user = userEvent.setup();
    let finish: (result: ConfirmInferenceResult) => void = () => {};
    confirmInferenceAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<Verify target={TARGET} />);

    await user.click(confirmButton());

    expect(confirmInferenceAction).toHaveBeenCalledExactlyOnceWith({ ...TARGET, confirmed: true });
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    expect(screen.queryByText(/Recorded/)).not.toBeInTheDocument(); // not before it is true
    await user.click(denyButton()); // ignored while a save is in flight
    expect(confirmInferenceAction).toHaveBeenCalledOnce();

    finish({ ok: true, live: true, confirmed: true });
    expect(await screen.findByText("Recorded as right.")).toBeInTheDocument();
    expect(confirmButton()).toHaveAttribute("aria-pressed", "true");
    expect(denyButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the answer already on record and lets it be changed", async () => {
    const user = userEvent.setup();
    confirmInferenceAction.mockResolvedValue({ ok: true, live: true, confirmed: false });
    render(<Verify target={TARGET} recorded />);
    expect(screen.getByText("Recorded as right.")).toBeInTheDocument();

    await user.click(confirmButton()); // already the recorded answer: nothing to send
    expect(confirmInferenceAction).not.toHaveBeenCalled();

    await user.click(denyButton());
    expect(await screen.findByText(/Recorded as not right\./)).toBeInTheDocument();
    expect(confirmInferenceAction).toHaveBeenCalledExactlyOnceWith({ ...TARGET, confirmed: false });
    expect(denyButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("a failed save is shown and can be retried", async () => {
    const user = userEvent.setup();
    confirmInferenceAction.mockResolvedValueOnce({ ok: false, code: "error" });
    render(<Verify target={TARGET} />);
    await user.click(denyButton());

    expect(
      await screen.findByText("We could not confirm that your answer was saved."),
    ).toBeInTheDocument();
    expect(denyButton()).toHaveAttribute("aria-pressed", "false");

    confirmInferenceAction.mockResolvedValueOnce({ ok: true, live: true, confirmed: false });
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/Recorded as not right\./)).toBeInTheDocument();
    expect(confirmInferenceAction).toHaveBeenLastCalledWith({ ...TARGET, confirmed: false });
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    await waitFor(() => expect(denyButton()).toHaveFocus()); // keyboard users keep their place
  });

  it("a failed change keeps showing the recorded answer", async () => {
    const user = userEvent.setup();
    confirmInferenceAction.mockResolvedValue({ ok: false, code: "error" });
    render(<Verify target={TARGET} recorded />);
    await user.click(denyButton());
    expect(
      await screen.findByText(
        "We could not confirm that your change was saved. The last confirmed answer is: right.",
      ),
    ).toBeInTheDocument();
    expect(confirmButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("treats an unreachable server action as a failed save", async () => {
    const user = userEvent.setup();
    confirmInferenceAction.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<Verify target={TARGET} />);
    await user.click(confirmButton());
    expect(
      await screen.findByText("We could not confirm that your answer was saved."),
    ).toBeInTheDocument();
  });

  it("says nothing was stored when the endpoint is not live yet", async () => {
    const user = userEvent.setup();
    confirmInferenceAction.mockResolvedValue({ ok: true, live: false, confirmed: true });
    render(<Verify target={TARGET} />);
    await user.click(confirmButton());
    expect(
      await screen.findByText("Recorded as right (demo — nothing stored)."),
    ).toBeInTheDocument();
  });

  it("demo (no target): answers locally, never calls the server, and says so", async () => {
    const user = userEvent.setup();
    render(<Verify />);
    await user.click(denyButton());
    expect(
      await screen.findByText(/Recorded as not right \(demo — nothing stored\)/),
    ).toBeInTheDocument();
    expect(confirmInferenceAction).not.toHaveBeenCalled();
  });

  it("has no a11y violations (answered, failed)", async () => {
    const user = userEvent.setup();
    confirmInferenceAction.mockResolvedValue({ ok: false, code: "error" });
    const { container } = render(<Verify target={TARGET} recorded />);
    expect((await axe(container)).violations).toEqual([]);
    await user.click(denyButton());
    await screen.findByRole("button", { name: "Try again" });
    expect((await axe(container)).violations).toEqual([]);
  });
});
