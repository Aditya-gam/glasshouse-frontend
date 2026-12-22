import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { signOut, state } = vi.hoisted(() => ({
  signOut: vi.fn(async () => {}),
  state: { user: null as null | object },
}));
vi.mock("@clerk/nextjs", () => ({
  useUser: () => ({ user: state.user }),
  useClerk: () => ({ signOut }),
}));

import { AccountMenu } from "./account-menu";

beforeEach(() => {
  signOut.mockClear();
});

describe("AccountMenu", () => {
  it("shows the signed-in user and ends the session on sign out", async () => {
    state.user = {
      fullName: "Ada Example",
      primaryEmailAddress: { emailAddress: "ada@example.com" },
    };
    const user = userEvent.setup();
    render(<AccountMenu />);
    await user.click(screen.getByRole("button", { name: "Account menu" }));
    expect(await screen.findByText("ada@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  });
});
