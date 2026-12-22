# First-run journey: how to switch it on

`e2e/first-run.spec.ts` follows one new person through sign-up, consent, upload, ingestion, audit and
dashboard. It is written but skipped, because every step needs a live backend.

On 2026-12-22 the same steps, plus export and deletion, were walked through once against the backend
at `f6d7b18` with its worker, object storage and the mock model server. That run had no real Clerk
and no LiteLLM, and it replaced three pieces the worker downloads on first use: the embedding model,
the personal-data detector and the token counter. The spec itself has not been run live yet.

## What is ready now

- **The mock model server** (`test/model-server/`). It answers the two model slots the attack flow
  uses, `profiler` and `judge`, so the audit makes no paid call. It infers only from cues in the posts
  it receives, and its answers appear nowhere in the demo fixtures. A lost upload or sample data
  therefore fails the journey.
- **The journey's export file.** One test uploads it on mocks in every normal run, so it cannot go
  stale unnoticed.

The mock was checked against the backend's own gateway client, normalizer and three-run consensus.
It has not been run behind LiteLLM.

## Code it needs

This repo has all of it. The backend needs W0 to W3 and W5, which are together on its
`integration/write-paths` branch.

## Clerk

Use the development instance, never production: test emails and testing tokens work only there.

1. Use the same instance for both repos. The backend verifies tokens against `CLERK_ISSUER` and
   `CLERK_JWKS_URL`; this repo needs the matching publishable and secret keys.
2. Leave [Test mode](https://dashboard.clerk.com/~/instance-settings) on. It is on by default. An
   address containing `+clerk_test` then receives no email and verifies with the code `424242`.
3. Allow sign-up by email address with a verification code. The spec fills in a password if the form
   asks for one. A required name, username or phone number would need a line in the spec.
4. Send the `user.created` event to the backend: on the
   [Webhooks](https://dashboard.clerk.com/~/webhooks) page, add an endpoint for
   `https://<your tunnel>/webhooks/clerk`, and put its signing secret in the backend's
   `CLERK_WEBHOOK_SECRET`. The backend has no other way to learn about a new user, and answers 401
   until the event arrives. The tunnel is needed because Clerk cannot reach `localhost`.

There is no fixed test user. Each run signs up a new address, which is the point of a first-run test.
Development instances are limited to 100 users by default, so delete old `first-run+clerk_test_…`
users from time to time.

## Services

1. **Mock model server**, from this repo:

   ```bash
   pnpm mock:models
   ```

   It listens on `127.0.0.1:4010`. On Linux, set `MODEL_SERVER_HOST=0.0.0.0` so a container can reach
   it.

2. **LiteLLM** on port 4000, started with `test/model-server/litellm.config.yaml` in place of the
   backend's `gateway/config.yaml`. The backend's compose service also starts Ollama, which this does
   not need.
3. **Backend**: Postgres, Redis, object storage, the API on port 8000, and an arq worker. The worker is
   not in the backend's `docker-compose.yml`, so it needs its own command:

   ```bash
   uv run arq app.workers.queue.WorkerSettings
   ```

   The worker downloads its models the first time it needs them, so its first run needs internet access.

   `LITELLM_BASE_URL` must be `http://localhost:4000`, and `ATTACK_N_RUNS` must stay at 3 to match the
   rows below.

4. **Calibration rows.** The backend shows no reliability for a finding it cannot calibrate, and this
   app then shows that finding as empty. A new database has no rows, so add these two to the test
   database only. The numbers are placeholders, not measurements.

   ```sql
   INSERT INTO calibration
     (engine_version, attribute_code, modality, signal, n, confidence_bucket, empirical_accuracy, ece)
   VALUES
     ('attack_text_v1@profiler', 'location',   'text', 'self_consistency', 3, 0.9, 0.8, 0.05),
     ('attack_text_v1@profiler', 'occupation', 'text', 'self_consistency', 3, 0.9, 0.7, 0.05);
   ```

   The mock gives the same answer in all three runs, so the findings always land in the 0.9 bucket. If
   the backend's `ENGINE_VERSION` changes, these rows must change with it.

## Run it

Set these for the test process and the app it starts:

| Variable                            | Value                                                          |
| ----------------------------------- | -------------------------------------------------------------- |
| `E2E_FIRST_RUN`                     | `1`                                                            |
| `NEXT_PUBLIC_API_BASE_URL`          | `http://localhost:8000`                                        |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | The development instance's publishable key                     |
| `CLERK_SECRET_KEY`                  | The development instance's secret key                          |
| `DEV_USER_ID`                       | Unset, so that a missing sign-in fails instead of being masked |

```bash
pnpm exec playwright test e2e/first-run.spec.ts
```

In CI this belongs in its own job, because the existing E2E job has no backend.
