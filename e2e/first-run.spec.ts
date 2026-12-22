import { clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import { zipSync, strToU8 } from "fflate";

import { SAMPLE_POSTS } from "../test/model-server/server";

/**
 * The first-run journey (F5): a new person signs up, consents, uploads an export, and reads what
 * an AI inferred from it. One test per step, in order, on one page.
 *
 * Every step needs services this repo does not start, so each is skipped, with its reason, until
 * E2E_FIRST_RUN=1. docs/first-run-journey.md lists what to start first.
 *
 * The answers come from the mock model server (test/model-server). It infers only from cues in
 * the uploaded posts, and its answers appear nowhere in the demo fixtures, so neither a lost
 * upload nor sample data can pass this journey.
 */
const LIVE = process.env.E2E_FIRST_RUN === "1";
const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

/** Models answer from the mock, so the wait is the queue and the worker, not a real model. */
const RUN_TIMEOUT = 120_000;

/** A Reddit export holding the sample posts: what a person would upload. */
function redditExport(): { name: string; mimeType: string; buffer: Buffer } {
  const header = "id,permalink,date,ip,subreddit,gildings,title,url,body";
  const rows = SAMPLE_POSTS.map(
    (body, i) => `p${i},/r/x/p${i},2026-03-0${i + 1} 09:00:00 UTC,,x,0,,,"${body}"`,
  );
  const zip = zipSync({
    "posts.csv": strToU8([header, ...rows, ""].join("\n")),
    "comments.csv": strToU8("id,permalink,date,ip,subreddit,gildings,link,parent,body\n"),
  });
  return { name: "reddit-export.zip", mimeType: "application/zip", buffer: Buffer.from(zip) };
}

test("the journey's export is accepted by the in-browser reader (runs on mocks)", async ({
  page,
}) => {
  test.skip(LIVE, "The live journey uploads the same file for real.");
  await page.goto("/connect");
  await page.locator('input[type="file"]').setInputFiles(redditExport());
  await expect(page.getByText(/Reddit export imported \(demo/)).toBeVisible();
});

test.describe.serial("first run", () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    if (!LIVE) return;
    // Clerk's supported way past its own bot check, on development instances only.
    await clerkSetup();
    page = await browser.newPage();
    await setupClerkTestingToken({ page });
  });

  test.afterAll(async () => {
    await page?.close();
  });

  /** Declare one step, skipped with its reason until the live stack is there. */
  function step(title: string, needs: string, body: () => Promise<void>): void {
    test(title, async () => {
      test.skip(!LIVE, needs);
      test.setTimeout(RUN_TIMEOUT + 30_000);
      await body();
    });
  }

  step(
    "1. sign up",
    "Needs a Clerk development instance, and its user.created webhook reaching the backend.",
    async () => {
      // `+clerk_test` addresses get no email and verify with a fixed code.
      const email = `first-run+clerk_test_${Date.now()}@example.com`;
      await page.goto("/sign-up");
      await page.locator("input[name=emailAddress]").fill(email);
      const password = page.locator("input[name=password]");
      if (await password.isVisible()) await password.fill(crypto.randomUUID());
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Enter verification code" })
        .pressSequentially("424242");
      await page.waitForURL((url) => !url.pathname.startsWith("/sign-up"));

      // The backend answers 401 until the webhook has created its user row.
      await expect(async () => {
        const token = await page.evaluate(() =>
          (
            window as unknown as { Clerk: { session: { getToken(): Promise<string> } } }
          ).Clerk.session.getToken(),
        );
        const response = await page.request.get(`${API_URL}/v1/account`, {
          headers: { authorization: `Bearer ${token}` },
        });
        expect(response.status()).toBe(200);
      }).toPass({ timeout: 30_000 });
    },
  );

  step("2. consent", "Needs the consent endpoints (W1).", async () => {
    // Nothing opens before consent.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/onboarding/);

    await page.getByRole("button", { name: /Get started/ }).click();
    await page.getByRole("checkbox", { name: /auditing my own footprint/i }).click();
    await page.getByRole("checkbox", { name: /can't recall existing copies/i }).click();
    await page.getByRole("button", { name: /I consent.*continue/i }).click();
    // "acknowledged - demo" would mean nothing was stored.
    await expect(page.getByText("Consent recorded", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Connect or import/ }).click();
    await expect(page).toHaveURL(/\/connect/);
  });

  step("3. upload", "Needs object storage (W0) and the import endpoint (W2).", async () => {
    await page.locator('input[type="file"]').setInputFiles(redditExport());
    await expect(page.getByText("Import problem")).toHaveCount(0);
  });

  step("4. ingestion", "Needs the ingestion worker (W2).", async () => {
    await expect(page.getByText("What we imported")).toBeVisible({ timeout: RUN_TIMEOUT });
    await expect(page.locator(".kvd-kept .kvd-num")).toHaveText(String(SAMPLE_POSTS.length));
    await expect(page.getByText(/Counts include demo entries/)).toHaveCount(0);
  });

  step(
    "5. audit",
    "Needs the attack worker, LiteLLM pointed at the mock model server, and 'Run my audit' wired to POST /v1/runs (F5; it plays the demo reveal today).",
    async () => {
      const started = page.waitForRequest(
        (request) => request.method() === "POST" && new URL(request.url()).origin === origin(page),
      );
      await page.getByRole("button", { name: /Run my audit/ }).click();
      await started; // a real run is requested, not just a navigation
      await expect(page).toHaveURL(/\/dashboard/);
    },
  );

  step(
    "6. dashboard",
    "Needs a finished audit and seeded calibration rows (without them a finding has no reliability and is shown as empty).",
    async () => {
      await expect(page.getByText(/Wellington/).first()).toBeVisible({ timeout: RUN_TIMEOUT });
      await expect(page.getByText("Veterinary nurse").first()).toBeVisible();
      await expect(page.getByText("Calibrated reliability").first()).toBeVisible();

      // The evidence quotes the uploaded post, which proves the whole path end to end.
      await page.getByRole("link", { name: /Open Location detail/ }).click();
      await expect(page.getByText("the cable car up to Kelburn")).toBeVisible();
      await expect(page.getByText(/Demo data/)).toHaveCount(0);
    },
  );
});

function origin(page: Page): string {
  return new URL(page.url()).origin;
}
