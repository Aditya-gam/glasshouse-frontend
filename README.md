# Glasshouse — Frontend

[![live demo](https://img.shields.io/badge/live-glasshouse--frontend.vercel.app-000000?logo=vercel&logoColor=white)](https://glasshouse-frontend.vercel.app/) [![CI](https://github.com/Aditya-gam/glasshouse-frontend/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Aditya-gam/glasshouse-frontend/actions/workflows/ci.yml) ![Next.js](https://img.shields.io/badge/Next.js-16-000000) ![license](https://img.shields.io/badge/license-MIT-blue)

Next.js frontend for **Glasshouse** (privacy self-audit: **Attack → Measure → Defend**). Part of the
[glasshouse](https://github.com/Aditya-gam/glasshouse) project — the spec (`docs/`) and the UI prototype
live in the hub repo.

**Stack:** Next.js 16 (App Router) · TypeScript strict · pnpm · Tailwind v4 · shadcn/ui · Lucide ·
TanStack Query · generated OpenAPI client (`@hey-api/openapi-ts`) + Zod at the boundary · OpenTelemetry.

## How it works

Glasshouse shows you your privacy exposure the way an adversary would — then helps you close it.
Every recommendation is **advise-only**: it never posts or changes anything on your behalf.

```mermaid
flowchart LR
  subgraph Glasshouse
    direction LR
    A["Attack<br/>an LLM infers private<br/>attributes from your content"] --> M["Measure<br/>calibrated reliability +<br/>per-persona severity"] --> D["Defend<br/>rewrite · generalize · remove,<br/>then re-attack to prove it holds"]
  end
  C["Your public content<br/>posts · bios · profiles"] --> A
  D -.->|"advise-only — you decide"| You["You act"]
```

## Architecture

The trust boundary is simple: **everything sensitive stays server-side.** Client Components hold
no secrets; the server-only Data Access Layer is the one place that authorizes requests, talks to
the backend, and returns minimal DTOs. See the [ADRs](docs/adr/) for the reasoning.

```mermaid
flowchart TB
  Browser["Browser — Client Components<br/>(no secrets · nonce-tagged scripts)"]
  subgraph Vercel["Next.js on Vercel"]
    Proxy["proxy.ts — Clerk session context<br/>+ strict CSP nonce (NOT the auth gate)"]
    RSC["Server Components"]
    DAL["Data Access Layer (server-only)<br/>authorize · Zod-parse · minimal DTOs"]
    RH["Route Handler<br/>SSE proxy /api/runs/:id/events"]
  end
  Clerk[("Clerk<br/>auth")]
  subgraph Backend["Backend — FastAPI (separate repo)"]
    API["/v1 API<br/>JWT verify · RBAC · ownership"]
    Engine["AI engine<br/>attack · measure · defend"]
  end
  Browser -.->|"every request: CSP nonce + session"| Proxy
  Browser -->|"TanStack Query"| RH
  Browser --> RSC
  RSC --> DAL
  RH --> DAL
  DAL -->|"Bearer JWT"| API
  Browser -->|"sign-in"| Clerk
  API --> Engine
```

## Prerequisites

- **Node 24** (Active LTS) — `nvm use` reads [`.nvmrc`](.nvmrc).
- **pnpm** — `corepack enable` (the version is pinned via `packageManager` in `package.json`).

## Getting started

```bash
nvm use            # Node 24
corepack enable    # pnpm
pnpm install
pnpm dev           # http://localhost:3000
```

Copy [`.env.example`](.env.example) to `.env.local` for Clerk auth + the backend URL. It sets
`DEMO_MODE=1`, so screens show sample data and need no backend. Clear it to use a running API.

To use the app with a local backend and without a Clerk account, create a local user there (`make
local-user`, see "Try it on your own export" in the backend's README) and pass its id:

```bash
DEV_USER_ID=... pnpm dev:local
```

It needs no `.env.local`. The Clerk key in that script is made up, so sign-in, sign-out and deleting the
account do not work, and Next.js reports failed requests to `clerk.invalid`.

An interactive **API reference** (Scalar) is served at [`/docs`](https://glasshouse-frontend.vercel.app/docs),
rendered from the vendored [`openapi/openapi.json`](openapi/openapi.json) — no backend needed.

## Scripts

| Script                         | Purpose                                             |
| ------------------------------ | --------------------------------------------------- |
| `pnpm dev`                     | Dev server (Turbopack).                             |
| `pnpm dev:local`               | Dev server on a local backend, without Clerk.       |
| `pnpm build`                   | Production build.                                   |
| `pnpm typecheck`               | `tsc --noEmit` (strict).                            |
| `pnpm lint`                    | ESLint (flat config, `eslint-config-next`).         |
| `pnpm test` / `test:run`       | Vitest + RTL + MSW (watch / once).                  |
| `pnpm test:coverage`           | Vitest with coverage (lcov → SonarCloud).           |
| `pnpm test:e2e`                | Playwright E2E — a11y, journeys, keyboard, CSP.     |
| `pnpm mock:models`             | Mock model server for the first-run journey.        |
| `pnpm format` / `format:check` | Prettier write / check.                             |
| `pnpm spec:pull`               | Refresh the vendored OpenAPI spec from the backend. |
| `pnpm api:generate`            | Regenerate the typed client (`@hey-api`).           |
| `pnpm analyze`                 | Bundle treemap (`@next/bundle-analyzer`).           |
| `pnpm size`                    | Bundle-size budget (size-limit).                    |

A husky `pre-commit` hook runs `lint-staged` (ESLint `--fix` + Prettier on staged files). CI runs
the full gate set — see [Testing](#testing) below.

## Security & privacy

This is a privacy product, so the security posture is part of the product:

- **Auth boundary in the DAL, not middleware** — `proxy.ts` is callback-free (Clerk session
  context only); authorization is enforced in `lib/dal/*` and re-verified by the backend, which
  survives the 2025 `x-middleware-subrequest` bypass CVE. ([ADR 0001](docs/adr/0001-auth-in-dal-not-middleware.md))
- **Strict nonce CSP** — `script-src` is nonce + `strict-dynamic` (no effective `unsafe-inline`),
  enforced in production, alongside HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy`, and `Cross-Origin-Opener-Policy`. ([ADR 0002](docs/adr/0002-clerk-managed-strict-csp.md))
- **No secrets client-side** — only `NEXT_PUBLIC_*` reach the browser; everything sensitive stays
  in the server-only DAL. Supply chain: Dependabot + a blocking `pnpm audit` gate.
- **HONEST-UI invariants** — calibrated reliability (never raw confidence), no-false-safety on
  Defend, decoy off-by-default → opt-in → per-use confirm, advise-only CTAs, a persona lens that
  reorders-never-hides, WCAG AA + full keyboard operability (incl. a skip link).

## Testing

A testing-trophy shape — static types plus a thick integration layer:

- **Unit / integration** — Vitest + React Testing Library + MSW (components, the DAL, route handlers).
- **Property-based** — fast-check over the severity / ordering domain invariants.
- **E2E (Playwright)** — real-browser WCAG-AA axe sweep (light + dark), critical-path journeys,
  **keyboard-only** operability, and a **CSP-violation** guard. The live **first-run journey** is
  written and skipped until its services exist: [how to switch it on](docs/first-run-journey.md).
- **CI gates** — `tsc` + ESLint + Prettier · OpenAPI client drift-guard · bundle-size budget
  (size-limit) · `pnpm audit` · Semgrep · CodeQL · SonarCloud (quality + coverage) · the Playwright suite.

## Deploy (Vercel)

Deployed on **Vercel** via native Git integration — every PR gets a preview URL and `main` deploys to
production. The repo is **zero-config**: Vercel auto-detects Next.js, picks Node 24 from
`engines` in `package.json` and pnpm from `packageManager`, so no `vercel.json` is needed.

**One-time setup (Vercel dashboard):**

1. **Add New → Project → Import** `Aditya-gam/glasshouse-frontend`. The **Next.js** preset is detected;
   leave the build/install commands as detected (`next build` / `pnpm install`).
2. Add the environment variables below for **Production** and **Preview**.
3. Deploy. PRs then build preview URLs automatically.

**Before connecting a deployment to a real backend:** the consent text `2026-12-22` is true only when
all of these hold. Until then, deploy with `DEMO_MODE=1`.

- The backend's `current_policy_version` is `2026-12-22`.
- Every model call goes to Claude at Anthropic, under its standard 30-day retention.
- Imported content is deleted after 180 days (W4), and `DELETED_LOGIN_DAYS` is at most 30.
- The backend stops a running audit when its consent is withdrawn (`app/services/live_run.py`).
- Database backups, off-provider copies included, are kept for at most 7 days.
- `GEONAMES_USERNAME` is unset: GeoNames would be a recipient the text does not name.

**Upload size:** uploads pass through this app, and Vercel refuses request bodies over
[4.5 MB](https://vercel.com/docs/functions/limitations#request-body-size) by default. So the browser
sends one compressed zip of the files the audit needs. In one test with made-up
comments, 12.4 MB of text went out as 4.3 MB. An export that is over the limit even then is refused
as too large. The backend's own limits are 50 MB as sent and 100 MB unpacked.

**Environment variables** (contract in [`.env.example`](.env.example)):

| Variable                                                          | Secret? | Notes                                                                                   |
| ----------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`                               | no      | Clerk instance — must **match** the instance the backend verifies JWTs against.         |
| `CLERK_SECRET_KEY`                                                | **yes** | Clerk secret; server-only.                                                              |
| `NEXT_PUBLIC_API_BASE_URL`                                        | no      | Deployed backend URL. Not used in demo mode.                                            |
| `DEMO_MODE`                                                       | no      | `1` shows sample data and calls no backend. Unset: a backend that fails shows an error. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `…_SIGN_UP_URL`                 | no      | `/sign-in` · `/sign-up`.                                                                |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` / `…_SIGN_UP_…` | no      | `/`.                                                                                    |
| `DEV_USER_ID`                                                     | **yes** | Dev-only `X-Dev-User-Id` fallback; leave **unset** in production (fail-closed).         |

> **Clerk instance:** use the shared **dev** instance for previews now (it must match the backend);
> migrating to a Clerk **production** instance is a later coordinated change with the backend. Auth is
> enforced in the DAL + backend, not middleware — see [`.claude/rules/frontend.md`](.claude/rules/frontend.md).

## Project structure

```
app/            App Router — routes + route-local _components/; app/api/ (server-side SSE proxy) · app/docs/ (Scalar API reference)
components/     Shared — ui/ (shadcn primitives) + app-shell, attribute, providers
lib/            dal/ (server-only data access) · api/ (generated client + Zod) · mocks/ (MSW) · fixtures/
e2e/            Playwright — a11y sweep · journeys · keyboard · CSP guard
docs/adr/       Architecture Decision Records (MADR)
test/           Shared test helpers · model-server/ (mock model for the first-run journey)
proxy.ts        Clerk session context + strict CSP nonce (NOT the auth boundary — enforcement is in the DAL)
next.config.ts  Static security headers + bundle analyzer
*.test.ts(x)    Vitest + RTL + MSW, colocated next to source
instrumentation.ts   OpenTelemetry registration
```

> **Status:** Frontend feature-complete on fixtures and hardened — all 7 screens, Clerk auth +
> server-only DAL + generated client + live-data wiring (the `runs` path), comprehensive tests
> (Vitest/RTL/MSW + Playwright a11y/keyboard/CSP + property-based), an enforced strict CSP +
> security headers, supply-chain + bundle-size gates, and Vercel CI/CD — all on `main`.
> Per-endpoint live screen-swaps land as the backend ships `/v1/inferences`, `/v1/eval/*`,
> `/v1/remediations`. Build order is tracked in the hub's `docs/11-roadmap/tasks-frontend.md`.
