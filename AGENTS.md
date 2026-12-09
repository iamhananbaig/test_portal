# AGENTS.md

## Project Overview

Candidate Online Testing Portal — a hiring assessment platform with admin management and a candidate test-taking SPA. Full specs in `project.md` (product requirements) and `plan.md` (technical implementation plan).

**Note:** `plan.md` references `backend/` but the actual directory is `api/`.

## Monorepo Structure

| Directory | Purpose | Tech |
|---|---|---|
| `api/` | Laravel backend + Blade admin assets | Laravel 13, PHP 8.4, MySQL, JWT auth, Tailwind v4 |
| `frontend/` | React SPA (candidate portal + admin UI) | React 19, TypeScript 6, Vite 8, oxlint |

Two separate `package.json` files:
- `api/package.json` — Vite build for Blade-served admin assets (Tailwind CSS)
- `frontend/package.json` — Standalone React SPA (oxlint, TypeScript)

Backend-specific conventions live in `api/AGENTS.md`. Refer to it when writing PHP/Laravel code.

## Commands

### Full Setup (backend)

```bash
cd api && composer setup
```
Runs: `composer install` → `.env` copy → `key:generate` → `migrate --force` → `npm install --ignore-scripts` → `npm run build`

### Dev Servers

```bash
# Backend (Laravel + Vite HMR)
cd api && composer dev

# Frontend (React SPA)
cd frontend && npm run dev
```

### Docker (deployment)

`docker compose up -d --wait` from the repo root, configured by a root `.env` (copy `.env.docker.example`). Same layout as ifrs16: `web` (nginx + SPA, `127.0.0.1:5053`), `app` (PHP-FPM), `queue`, `scheduler`, optional `cloudflared` (`--profile tunnel`). Prod uses native MySQL over TCP (`host.docker.internal`, no socket mount); with MySQL in a container (dev), add `docker-compose.mysql-container.yml` via `COMPOSE_FILE`. Containers never seed — create admins with `php artisan app:create-admin <email>`. Full guide: `deploy/DEPLOY.md`.

### Tests (backend only)

```bash
cd api && php artisan test --compact                          # all tests
cd api && php artisan test --compact --filter=testName        # single test
cd api && composer test                                        # clear config + run tests
```

Tests use **SQLite in-memory** (configured in `api/phpunit.xml`), not MySQL. All Feature tests use `RefreshDatabase` via Pest config.

### Lint & Format

```bash
# Frontend lint
cd frontend && npm run lint

# Backend format (run after modifying PHP files)
cd api && vendor/bin/pint --dirty --format agent
```

### Frontend Build

```bash
cd frontend && npm run build    # tsc -b && vite build
cd api && npm run build         # vite build (Blade assets)
```

## Key Conventions

- **PHP 8 attributes** on models: `#[Fillable([...])]`, `#[Hidden([...])]` — not traditional `$fillable` arrays
- **Pest PHP** for testing, not PHPUnit directly. Tests use `beforeEach` for auth setup with `auth('api')->login()`.
- **Pint** for PHP formatting — always run `vendor/bin/pint --dirty --format agent` before finalizing PHP changes
- **oxlint** for frontend linting (not ESLint). Config at `frontend/.oxlintrc.json`.
- **JWT auth** via `tymon/jwt-auth` — not Sanctum for API auth
- Pass `--no-interaction` to all `php artisan make:` commands
- Create factories + seeders alongside models
- **Form Requests** for validation (e.g. `StoreCategoryRequest`, `StoreQuestionRequest`)
- **API Resources** for JSON responses (e.g. `CategoryResource`, `QuestionResource`)

## Frontend Conventions

House style shared with the other finance apps (`~/Projects/ifrs16_new`, sales_recon, payables_aging) — copy from there rather than inventing new patterns.

- **shadcn/ui on @base-ui/react** (`components.json`, style `radix-nova`) in `frontend/src/components/ui/` — copied from ifrs16; don't restyle them per page
- **Theme**: CSS-variable tokens in `frontend/src/index.css` (`bg-background`, `text-muted-foreground`, `border`, `primary`, `destructive`…). Use tokens or `components/app/tones.ts`; a raw palette colour needs a `dark:` pair
- Font: **Inter Variable** (`@fontsource-variable/inter`). Icons: **@phosphor-icons/react** (`…Icon` names) — not lucide
- **App shell**: `components/app/app-layout.tsx` — grouped collapsible sidebar, sticky top bar, `PageHeader` (title, description, `back` link, actions as children)
- **Shared**: `components/app/shared.tsx` (`Stat`, `StatusBadge`, `ErrorAlert`, `Loading`, `EmptyState`, `Description`), `data-table.tsx` + `data-table-columns.tsx` (TanStack Table v9, mobile cards), `score.tsx`, `confirm-dialog.tsx` (never `window.confirm`), `copy-button.tsx`, `image-lightbox.tsx`, `category-rows.tsx`, `searchable-select.tsx`, `candidate-shell.tsx`
- **Lists**: filters/page live in the URL via `hooks/use-list-params.ts`; server-paged lists use `hooks/use-server-table.ts` with `DataTable`
- **Selects**: `NativeSelect` for short lists, `SearchableSelect` (Combobox) for long ones (e.g. candidates)
- **Toasts**: `toast.success/error` from `@/lib/toast` (base-ui toast). Errors: `errorMessage` / `fieldErrors` from `@/lib/errors`
- **Dates / numbers**: `formatDate`, `formatDateTime`, `formatMarks`, `percent`, `formatCnic` in `@/lib/utils`
- Component files export only components (oxlint `only-export-components`); helpers go in `lib/` or `hooks/`. A `Button` rendering a `<Link>` needs `nativeButton={false}`
- **axios** clients in `frontend/src/services/api.ts`: default `api` (Bearer token, refreshes an expired token once, then redirects to `/admin/login`) and `candidateApi` (public)
- **react-router v8**. Admin routes under `/admin`, candidate routes under `/candidate`. Pages export default functions, no barrel exports
- Auth context at `frontend/src/context/AuthContext.tsx` — token + user in localStorage
- Vite dev server proxies `/api` and `/storage` to `http://127.0.0.1:8000`
- **react-hook-form** + **zod** for larger forms; **@tanstack/react-query** for server state

## Database

- Dev: MySQL 8 on `127.0.0.1:3306` (configured in `api/.env`)
- Tests: SQLite in-memory (overridden in `api/phpunit.xml`)
- Tables: users, categories, questions, question_options, tests, test_questions, candidate_answers, results, candidates, test_profiles, test_profile_categories

## Skills

Domain-specific skills available:
- **Root** (`.agents/skills/`): `frontend-design`, `agent-browser`

Activate the relevant skill when working in that domain.

## Laravel Boost MCP

The `laravel-boost` MCP server is configured for this project (runs `php artisan boost:mcp` from `api/`). Available tools:
- `database-query` — read-only DB queries
- `database-schema` — inspect table structure
- `search-docs` — search Laravel ecosystem docs (pass `packages` array to scope)
- `browser-logs` — read browser console logs
- `get-absolute-url` — resolve URLs

## API Routes (from `plan.md`)

45+ endpoints across 8 groups: Auth, Categories, Questions (including bulk upload), Test Profiles, Tests, Candidates, Marking, Results, plus public Candidate Portal routes. All defined in `api/routes/api.php`.
