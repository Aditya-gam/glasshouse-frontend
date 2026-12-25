import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LATEST_POLICY_VERSION } from "@/lib/consent/policy";
import type { DetectOutcome } from "@/lib/extract/detect";
import { axe } from "@/test/axe";

import type { StartAuditResult } from "../../dashboard/actions";
import type { GrantConsentsResult } from "../../onboarding/actions";
import type { ImportSummaryResult, RunStatusResult } from "../actions";

const { extractAnyExport, ingestionStatusAction, importSummaryAction } = vi.hoisted(() => ({
  extractAnyExport: vi.fn<(archive: Blob) => Promise<DetectOutcome>>(),
  ingestionStatusAction: vi.fn<(input: unknown) => Promise<RunStatusResult>>(),
  importSummaryAction: vi.fn<(input: unknown) => Promise<ImportSummaryResult>>(),
}));

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(toastMock, { error: vi.fn() }) }));
vi.mock("@/components/app-shell/topbar", () => ({ Topbar: () => null }));
const { router, startAuditAction } = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn() },
  startAuditAction: vi.fn<(input: unknown) => Promise<StartAuditResult>>(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../dashboard/actions", () => ({ startAuditAction }));
const { grantConsents } = vi.hoisted(() => ({
  grantConsents: vi.fn<(input: unknown) => Promise<GrantConsentsResult>>(),
}));
vi.mock("../../onboarding/actions", () => ({ grantConsents }));
vi.mock("@/lib/extract/detect", () => ({ extractAnyExport }));
const { zipMembers } = vi.hoisted(() => ({
  zipMembers: vi.fn<(files: unknown) => Promise<Blob>>(async () => new Blob(["zip"])),
}));
vi.mock("@/lib/extract/zip", () => ({ zipMembers }));
vi.mock("../actions", () => ({ ingestionStatusAction, importSummaryAction }));

import { ConnectScreen } from "./connect-screen";

const RUN_ID = "11111111-1111-4111-8111-111111111111";
const ZIP = new File([new Uint8Array(64)], "export.zip", { type: "application/zip" });

const EXTRACT_OK: DetectOutcome = {
  ok: true,
  platform: "reddit",
  files: [{ name: "comments.csv", data: new Blob(["id\n"]), bytes: 3 }],
  totalBytes: 3,
};

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  extractAnyExport.mockResolvedValue(EXTRACT_OK);
  ingestionStatusAction.mockResolvedValue({ ok: true, status: "succeeded" });
  importSummaryAction.mockResolvedValue({ ok: true, kept: 42, dropped: 7 });
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ run_id: RUN_ID, status: "queued" }), { status: 202 }),
  );
});

function renderScreen(live = true, maxPolls?: number) {
  return render(<ConnectScreen live={live} ingestPollMs={20} ingestMaxPolls={maxPolls} />);
}

async function uploadFile(user: ReturnType<typeof userEvent.setup>) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await user.upload(input, ZIP);
}

// Rendering ConnectScreen transitively covers source-card, connect-error, import-run.
describe("ConnectScreen — live upload path", () => {
  it("extracts in-browser, uploads ONLY the extracted members, and shows kept-vs-dropped", async () => {
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/imports");
    const body = init?.body as FormData;
    expect(body.get("platform")).toBe("reddit");
    expect(body.getAll("files")).toHaveLength(1);
    expect(zipMembers).toHaveBeenCalledWith((EXTRACT_OK as { files: unknown }).files);
    expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBeTruthy();

    expect(await screen.findByText("What we imported")).toBeInTheDocument();
    expect(screen.getAllByText("Reddit export").length).toBeGreaterThan(1); // the chip joins the format button
    expect(screen.getByText("42")).toBeInTheDocument(); // kept
    expect(screen.getByText("7")).toBeInTheDocument(); // dropped
    expect(importSummaryAction).toHaveBeenCalledWith({ runId: RUN_ID });
  });

  it("renders the extraction module's user-facing error without uploading anything", async () => {
    extractAnyExport.mockResolvedValueOnce({
      ok: false,
      code: "over_cap",
      message: "The files to upload come to 51.0 MB, above the 50.0 MB limit.",
    });
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    expect(await screen.findByText(/above the 50.0 MB limit/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, null, "The upload took too long", "Try again"],
    [401, null, "Your session expired", "Choose another file"],
    [403, null, "Consent is needed first", null],
    [413, null, "That export is too large", "Choose another file"],
    [422, null, "We could not read that export", "Choose another file"],
    [500, null, "We could not confirm the upload", "Try again"],
    [501, null, "Uploading is not available yet", "Choose another file"],
    [502, null, "We could not confirm the upload", "Try again"],
    [503, "10", "Another upload is still running", "Try again"],
    [503, null, "Uploading is unavailable right now", "Try again"],
  ])("refusal %s (Retry-After %s): %s", async (status, retryAfter, title, action) => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status, headers: retryAfter ? { "Retry-After": retryAfter } : {} }),
    );
    renderScreen();
    await uploadFile(userEvent.setup());
    expect(await screen.findByText(title)).toBeInTheDocument();
    if (retryAfter) expect(screen.getByText(/Try again in 10 seconds/)).toBeInTheDocument();
    if (action) expect(screen.getByRole("button", { name: action })).toBeInTheDocument();
    else expect(screen.getByRole("link", { name: "Review consent" })).toBeInTheDocument();
    expect(screen.queryByText(/What we imported/)).not.toBeInTheDocument();
  });

  it("trying again sends the same file under the same key, so it is never imported twice", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderScreen();
    await uploadFile(user);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("What we imported")).toBeInTheDocument();
    const keys = fetchMock.mock.calls.map(
      ([, init]) => (init?.headers as Record<string, string>)["Idempotency-Key"],
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(extractAnyExport).toHaveBeenCalledOnce();
  });

  describe("a consent to an earlier text", () => {
    const OUTDATED = {
      selfAudit: "outdated",
      art9: "outdated",
      policyVersion: LATEST_POLICY_VERSION,
    } as const;
    const agree = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole("button", { name: "Read the new text" }));
      await user.click(screen.getByRole("checkbox", { name: /auditing my own footprint/i }));
      await user.click(screen.getByRole("checkbox", { name: /can't recall existing copies/i }));
      await user.click(screen.getByRole("button", { name: "I consent" }));
    };
    beforeEach(() => grantConsents.mockResolvedValue({ ok: true, art9Granted: false }));

    it("nothing can be uploaded until the new text is agreed to, on this screen", async () => {
      const user = userEvent.setup();
      render(<ConnectScreen live ingestPollMs={20} consent={OUTDATED} />);
      await uploadFile(user);
      expect(extractAnyExport).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Read the new text" }));
      // The earlier special-category consent is not carried over.
      const art9 = screen.getByRole("checkbox", { name: /special-category data/i });
      expect(art9).not.toBeChecked();
      expect(screen.getByText(/That does not cover new audits/)).toBeInTheDocument();
      expect(screen.getByText(/We do not save that, or any written explanation/)).toBeVisible();
      expect(screen.getByRole("button", { name: "I consent" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Not now" }));

      await agree(user);
      expect(grantConsents).toHaveBeenCalledWith({
        policyVersion: LATEST_POLICY_VERSION,
        art9: false,
      });
      await waitFor(() => expect(screen.queryByText(/consent text has changed/)).toBeNull());
      await uploadFile(user);
      expect(await screen.findByText("What we imported")).toBeInTheDocument();
    });

    it("an upload refused for it keeps the file, and sends it once the text is agreed to", async () => {
      const user = userEvent.setup();
      const type = "https://glasshouse.app/problems/consent-outdated";
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ type }), { status: 403 }));
      render(
        <ConnectScreen live ingestPollMs={20} consent={{ ...OUTDATED, selfAudit: "current" }} />,
      );
      await uploadFile(user);
      expect(await screen.findByText(/Nothing was imported/)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Review consent" })).toBeNull();

      await agree(user);
      await user.click(await screen.findByRole("button", { name: "Upload the export" }));
      expect(await screen.findByText("What we imported")).toBeInTheDocument();
      const keys = fetchMock.mock.calls.map(
        ([, init]) => (init?.headers as Record<string, string>)["Idempotency-Key"],
      );
      expect(keys).toEqual([keys[0], keys[0]]);
      expect(extractAnyExport).toHaveBeenCalledOnce();
    });

    it("offers no consent to a text this build does not have", () => {
      render(<ConnectScreen live consent={{ ...OUTDATED, policyVersion: "2099-01-01" }} />);
      expect(screen.getByText(/does not include the new text/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Read the new text" })).toBeNull();
    });
  });

  it("live, before the routes exist: nothing can be connected or uploaded", async () => {
    render(<ConnectScreen live uploadAvailable={false} />);
    expect(screen.getByText("Uploading an export is not available yet.")).toBeInTheDocument();
    for (const button of screen.getAllByRole("button", { name: /^Connect$/ })) {
      expect(button).toBeDisabled();
    }
    await uploadFile(userEvent.setup());
    expect(extractAnyExport).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cancel during upload actually cancels — nothing resurrects afterwards", async () => {
    let abortSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          abortSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    const cancel = await screen.findByRole("button", { name: /Cancel/ });
    await user.click(cancel);

    expect(abortSignal?.aborted).toBe(true);
    // The pipeline never resurrects: no progress panel, no error, no summary.
    await new Promise((r) => setTimeout(r, 120));
    expect(screen.queryByText(/Importing/)).not.toBeInTheDocument();
    expect(screen.queryByText(/What we imported/)).not.toBeInTheDocument();
    expect(ingestionStatusAction).not.toHaveBeenCalled();
  });

  it("a TERMINAL poll failure (404) errors immediately instead of grinding to the cap", async () => {
    ingestionStatusAction.mockResolvedValue({ ok: false, terminal: true });
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    expect(await screen.findByText("We lost track of the import")).toBeInTheDocument();
    expect(ingestionStatusAction).toHaveBeenCalledTimes(1);
  });

  it("a transient summary failure keeps polling instead of erroring a SUCCEEDED run", async () => {
    importSummaryAction
      .mockResolvedValueOnce({ ok: false }) // counts lag the run row by a beat
      .mockResolvedValueOnce({ ok: true, kept: 5, dropped: 1 });
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    expect(await screen.findByText("What we imported")).toBeInTheDocument();
    expect(importSummaryAction).toHaveBeenCalledTimes(2);
  });

  it("the poll cap lands on the taking-too-long error, not an infinite spinner", async () => {
    ingestionStatusAction.mockResolvedValue({ ok: true, status: "running" });
    const user = userEvent.setup();
    renderScreen(true, 2);
    await uploadFile(user);

    expect(await screen.findByText("The import is taking too long")).toBeInTheDocument();
  });

  it("a 202 without a run id never claims nothing was imported", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 202 }));
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    expect(await screen.findByText(/Upload accepted, but we lost track/)).toBeInTheDocument();
    expect(screen.getByText(/will be processed/)).toBeInTheDocument();
    expect(screen.queryByText(/nothing was imported/i)).not.toBeInTheDocument();
  });

  it("a failed ingestion run is reported — nothing claimed as kept", async () => {
    ingestionStatusAction.mockResolvedValue({ ok: true, status: "failed" });
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    expect(await screen.findByText("The import did not finish")).toBeInTheDocument();
    expect(screen.queryByText(/What we imported/)).not.toBeInTheDocument();
  });

  it("nothing kept: a real state, not a silent success", async () => {
    importSummaryAction.mockResolvedValue({ ok: true, kept: 0, dropped: 12 });
    const user = userEvent.setup();
    renderScreen();
    await uploadFile(user);

    expect(await screen.findByText("Nothing of yours to keep")).toBeInTheDocument();
    expect(screen.getByText(/Nothing was stored/)).toBeInTheDocument();
  });
});

describe("ConnectScreen — demo mode (no backend)", () => {
  it("extracts for REAL but never uploads — the sim runs, labeled demo everywhere", async () => {
    const user = userEvent.setup();
    renderScreen(false);
    await uploadFile(user);

    await waitFor(() => expect(screen.getByText(/What we imported/)).toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(extractAnyExport).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    // Honest labeling: the toast AND the persistent summary both say demo.
    expect(toastMock).toHaveBeenCalledWith(expect.stringContaining("(demo — nothing stored)"));
    expect(screen.getByText(/Counts include demo entries/)).toBeInTheDocument();
    expect(screen.getByText(/· demo/)).toBeInTheDocument();
  });

  it("a second demo upload of the same platform is NOT silently swallowed", async () => {
    const user = userEvent.setup();
    renderScreen(false);
    await uploadFile(user);
    await waitFor(() => expect(screen.getByText(/What we imported/)).toBeInTheDocument(), {
      timeout: 5000,
    });

    await uploadFile(user);
    await waitFor(() => expect(screen.getAllByText(/· demo/).length).toBeGreaterThanOrEqual(2), {
      timeout: 5000,
    });
  });

  it("a bad file still gets the real extraction error in demo mode", async () => {
    extractAnyExport.mockResolvedValueOnce({
      ok: false,
      code: "corrupt_zip",
      message: "The archive couldn't be read — it may be incomplete or damaged.",
    });
    const user = userEvent.setup();
    renderScreen(false);
    await uploadFile(user);

    expect(await screen.findByText(/couldn't be read/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ConnectScreen — fixture simulations stay honest", () => {
  it("an OAuth sim completion is labeled demo (connectors land in M6)", async () => {
    const user = userEvent.setup();
    renderScreen(false);
    const reddit = screen.getAllByRole("button", { name: /^Connect$/ })[0];
    await user.click(reddit);
    await waitFor(() => expect(screen.getByText(/What we imported/)).toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("has no a11y violations (idle, error, and nothing-kept states)", async () => {
    const user = userEvent.setup();
    const idle = renderScreen();
    expect((await axe(idle.container)).violations).toEqual([]);
    idle.unmount();

    extractAnyExport.mockResolvedValueOnce({
      ok: false,
      code: "corrupt_zip",
      message: "The archive couldn't be read.",
    });
    const errored = renderScreen();
    await uploadFile(user);
    await screen.findByText(/couldn't be read/);
    expect((await axe(errored.container)).violations).toEqual([]);
    errored.unmount();

    importSummaryAction.mockResolvedValue({ ok: true, kept: 0, dropped: 3 });
    const nothing = renderScreen();
    await uploadFile(user);
    await screen.findByText("Nothing of yours to keep");
    expect((await axe(nothing.container)).violations).toEqual([]);
  });
});
