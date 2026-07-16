# Nimikh Founder Financial Operating System (N-FOS)

Private, founders-only financial system for Nimikh. Two user accounts, ever: Abul Bashar Maruf
and Mohiuddin R.

**This repository currently contains infrastructure only.** No business features (ledger,
founder equity, reconciliation, etc.) exist yet — see the roadmap below.

## Read First

0. [`docs/governance/HANDOVER.md`](docs/governance/HANDOVER.md) — **start here.** Orientation for
   any new developer or AI agent: read order, project status, current blocker, rules not to
   violate.
1. [`NIMIKH-FOS-ARCHITECTURE.md`](NIMIKH-FOS-ARCHITECTURE.md) — **v4.0, LOCKED.** Vision, business
   rules, accounting rules, database philosophy, security, modules. Never edited for V1.
2. [`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`](NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md) — v1.0.
   Tech stack, schema detail, phases, acceptance/exit criteria. Evolves as Phase 1–6 proceed.

See [`docs/governance/`](docs/governance/) for live project status, roadmap progress, changelog,
known issues, and the decision log — kept current after every completed task, separate from the
documents above (which describe what to build, not where things currently stand).

## Project Structure

```
apps/
  api/        Fastify + Prisma + PostgreSQL backend — ALL business logic lives here
  web/        React (Vite) + Tailwind + shadcn/ui — a thin client over the API
packages/
  shared/     Shared TypeScript types/contracts (empty until Phase 1)
docker-compose.yml   Local PostgreSQL (+ optional Adminer)
```

## Prerequisites

- Node.js 20+ (`.nvmrc` pins the minimum; developed against Node 24)
- Docker Desktop (for local PostgreSQL via `docker compose`)
- Git

## First-Time Setup

```bash
# 1. Install dependencies (root — installs all workspaces)
npm install

# 2. Copy environment files and fill in real values
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
# Generate real secrets for JWT_ACCESS_SECRET / JWT_REFRESH_SECRET, e.g.:
#   openssl rand -hex 32

# 3. Start PostgreSQL
npm run db:up
# (optional DB inspection UI at http://localhost:8080)
docker compose --profile tools up -d adminer

# 4. Generate the Prisma Client and apply migrations
npm run prisma:generate --workspace=apps/api
npm run prisma:migrate:dev --workspace=apps/api

# 5. Run the apps (two terminals)
npm run dev:api   # http://localhost:4000
npm run dev:web   # http://localhost:5173
```

Open `http://localhost:5173` — it should show "API is ok — nfos-api", confirming the full
stack (Postgres → Prisma → Fastify → React) is wired correctly.

## Common Commands

| Command                                      | What it does                                      |
| -------------------------------------------- | ------------------------------------------------- |
| `npm run lint` / `npm run lint:fix`          | ESLint across every workspace                     |
| `npm run format` / `npm run format:check`    | Prettier across every workspace                   |
| `npm run typecheck`                          | TypeScript project-reference typecheck, both apps |
| `npm test`                                   | Vitest, both apps                                 |
| `npm run build`                              | Production build, both apps                       |
| `npm run db:up` / `npm run db:down`          | Start/stop the local Postgres container           |
| `npm run prisma:studio --workspace=apps/api` | Prisma's DB browser UI                            |

## Conventions

- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/) (enforced by
  commitlint on every commit) — e.g. `feat(api): add invoice endpoint`, `fix(web): correct
equity display rounding`.
- **Pre-commit** runs ESLint + Prettier on staged files only (via Husky + lint-staged).
- **All business logic lives in `apps/api`.** `apps/web` (and, later, an Android client) are
  thin clients over one versioned API — see Development Specification §2.

## Known, Accepted Gaps (infrastructure phase)

- `npm audit` reports vulnerabilities in the Vite/Vitest dev-tooling chain (dev server / test
  runner only, not shipped to production). Fixing requires an unverified major Vite version
  jump; left as a deliberate, documented trade-off rather than forced blindly. Revisit before
  Phase 6 hardening.
- The Prisma schema currently contains one placeholder `HealthCheck` model only — the real
  chart of accounts, journal engine, and integrity triggers (Equity Change Rule, Two-Check
  Rule, atomic reversal) are Phase 1 work, not infrastructure (Development Specification §1, §4).

## Roadmap

See Development Specification §4 for the full Phase 1–6 breakdown. Phase 1 (Ledger Foundation,
Security Shell & Correct Founder Equity) begins once this infrastructure is reviewed and
approved.
