import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LATEST_POLICY_VERSION } from "@/lib/consent/policy";

import type { AuditStatusResult, StartAuditResult } from "../actions";

const { auditStatusAction, startAuditAction, grantConsents } = vi.hoisted(() => ({
  auditStatusAction: vi.fn<() => Promise<AuditStatusResult>>(async () => ({
    ok: true,
    status: "failed",
  })),
  startAuditAction: vi.fn<() => Promise<StartAuditResult>>(async () => ({
    ok: false,
    code: "consent-outdated",
  })),
  grantConsents: vi.fn(async () => ({ ok: true, art9Granted: false })),
}));
vi.mock("../actions", () => ({ auditStatusAction, startAuditAction }));
vi.mock("../../onboarding/actions", () => ({ grantConsents }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

import { LiveAudit } from "./live-audit";

describe("LiveAudit, running a failed audit again", () => {
  it("refused for an earlier text: asks for consent here, then offers the audit again", async () => {
    const user = userEvent.setup();
    render(
      <LiveAudit
        runId="run"
        pollMs={5}
        consent={{ selfAudit: "current", art9: "none", policyVersion: LATEST_POLICY_VERSION }}
      />,
    );
    await user.click(await screen.findByRole("button", { name: /Run the audit again/ }));
    expect(await screen.findByText(/consent text has changed since you agreed/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Run the audit again/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Read the new text" }));
    await user.click(screen.getByRole("checkbox", { name: /auditing my own footprint/i }));
    await user.click(screen.getByRole("checkbox", { name: /can't recall existing copies/i }));
    await user.click(screen.getByRole("button", { name: "I consent" }));
    expect(await screen.findByRole("button", { name: /Run the audit again/ })).toBeVisible();
  });
});
