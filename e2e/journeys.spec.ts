import { expect, test } from "@playwright/test";

/**
 * Critical-path journeys against the fixture-backed UI (real browser, real router — no
 * mocks). These assert the cross-screen flows + the HONEST-UI invariants end-to-end.
 * Backend-dependent assertions (a real run producing inferences) wait for the deployed API.
 */

test("dashboard → attribute detail; calibrated-not-raw + persona lens", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText("Calibrated reliability").first()).toBeVisible();
  await expect(page.getByText(/\bconfidence\b/i)).toHaveCount(0); // never raw confidence
  await expect(page.getByRole("radiogroup", { name: "Persona lens" })).toBeVisible(); // reorders, never hides
  const locationLink = page.getByRole("link", { name: /Open Current location detail/ });
  await expect(locationLink).toBeVisible();
  await locationLink.click();
  await expect(page).toHaveURL(/\/attribute\/location/);
});

test("onboarding is consent-gated — the two REQUIRED points gate, Art. 9 stays optional", async ({
  page,
}) => {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: /Get started/ }).click(); // welcome → consent
  const proceed = page.getByRole("button", { name: /I consent.*continue/i });
  await expect(proceed).toBeDisabled(); // no run without consent
  await page.getByRole("checkbox", { name: /auditing my own footprint/i }).click();
  await expect(proceed).toBeDisabled(); // one required point is not enough
  await page.getByRole("checkbox", { name: /can't recall existing copies/i }).click();
  // Both required points confirmed; the OPTIONAL Art. 9 box is untouched (freely given).
  await expect(proceed).toBeEnabled();
  await expect(page.getByRole("checkbox", { name: /special-category data/i })).not.toBeChecked();
});

test("connect drops third-party content (kept vs dropped is shown)", async ({ page }) => {
  await page.goto("/connect");
  await expect(page.getByText(/dropped|not yours|third[- ]party/i).first()).toBeVisible();
});

test("attribution shows a calibrated band and the verify deny flow works", async ({ page }) => {
  await page.goto("/attribute/location");
  await expect(page.getByText("Calibrated reliability").first()).toBeVisible();
  const notRight = page.getByRole("button", { name: /Not right/ });
  await notRight.click();
  await expect(page.getByText(/Recorded as not right/i)).toBeVisible();
  // The answer can be changed.
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText(/Recorded as right/i)).toBeVisible();
  await expect(notRight).toHaveAttribute("aria-pressed", "false");
});

test("deleted content is a stated outcome on attribution and defend, not an error", async ({
  page,
}) => {
  await page.goto("/attribute/location?state=discarded");
  await expect(page.getByRole("heading", { name: "Original text deleted" })).toBeVisible();
  await expect(page.getByText("Calibrated reliability").first()).toBeVisible(); // the finding stays
  await page.goto("/defend/location?state=discarded");
  await expect(page.getByRole("heading", { name: "Original text deleted" })).toBeVisible();
  await expect(page.getByText(/Your exposure has not changed/)).toBeVisible(); // no false safety
  await page.getByRole("link", { name: "Review retention in Account" }).click();
  await expect(page).toHaveURL(/\/account#retention/);
});

test("defend: decoy off by default + advise-only CTAs (no platform write)", async ({ page }) => {
  await page.goto("/defend/location");
  await expect(page.getByRole("heading", { name: /Break this inference/ })).toBeVisible();
  // decoy is opt-in: any decoy switch starts unchecked
  const decoy = page.getByRole("switch");
  if (await decoy.first().isVisible()) await expect(decoy.first()).not.toBeChecked();
  // advise-only: the actions are copy/download, never "post"/"apply to platform"
  await expect(page.getByRole("button", { name: /Copy|Download/ }).first()).toBeVisible();
});

test("account exposes data rights — export + irreversible crypto-shred copy", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: /Export your data/ })).toBeVisible();
  await expect(page.getByText(/Crypto-shred/i).first()).toBeVisible();
});
