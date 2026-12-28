# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev                # API server in watch mode (tsx, src/server.ts)
npm run worker:dev         # BullMQ worker in watch mode (src/worker.ts)
npm run build              # tsup → dist/server.js + dist/worker.js (ESM, node22)
npm run typecheck          # tsc --noEmit
npm run lint               # eslint src (strictTypeChecked)
npm run format:check       # prettier

npm test                   # all vitest projects
npm run test:unit          # project "unit": src/**/*.test.ts
npm run test:integration   # project "integration": tests/integration/**/*.test.ts (Testcontainers Postgres)
npm run test:coverage      # v8, 80% threshold on src/modules/** and src/lib/**

# Single file / single test
npx vitest run src/modules/students/students.service.test.ts
npx vitest run --project unit -t "<test name substring>"

npm run db:generate        # drizzle-kit: SQL migration from src/db/schema → drizzle/
npm run db:migrate         # apply migrations
npm run db:seed            # idempotent dev seed
npm run docs:generate      # regenerate openapi.json from src/docs/openapi.ts
docker compose up -d postgres redis   # local infra
```

PR checklist (CONTRIBUTING.md): typecheck, lint, format:check, test, coverage ≥80%, and `docs:generate` when request/response schemas change.

Commits are enforced by commitlint (Conventional Commits, header ≤72 chars, subject not Start/Pascal/UPPER case). Husky runs lint-staged (eslint --fix + prettier) on commit.

## Architecture

Express 5 + TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), native ESM — **relative imports must use the `.js` extension**. PostgreSQL via Drizzle ORM, Redis (rate limiting + BullMQ), Zod v4 for validation and env, pino logging (`no-console` is a lint error).

### Request pipeline
`src/app.ts` `createApp()` defines the middleware order (request-id → pino-http/metrics → helmet → cors → hpp → body parsers → global rate limit → audit log → routes → 404 → `errorHandler`). Routers are mounted under `API_V1` (`/api/v1`). `src/server.ts` handles listen + graceful shutdown; `src/worker.ts` is a separate process consuming BullMQ queues from `src/jobs/`.

### Module layering (`src/modules/<name>/`)
Strict Routes → Controller → Service → Repository → DB (see `docs/ARCHITECTURE.md`):
- `*.routes.ts`: `authenticate`, `authorize(...roles)`, `validate({ params, query, body })` with Zod schemas from `*.schemas.ts`. `validate` replaces `req.params/query/body` with parsed values.
- `*.controller.ts`: class with arrow-function handlers wrapped in `try/catch → next(err)`; responds `{ data: ... }` (lists return the service result with `meta`/`pageInfo` directly).
- `*.service.ts`: business rules and **school-scoping checks** (non-`super_admin` callers must match the resource's `schoolId`; services receive `req.user?.schoolId`, `role`, `id` as args). Throws `AppError` subclasses from `src/lib/app-error.ts`; never touches req/res.
- `*.repository.ts`: Drizzle queries, soft-delete filtering (`deletedAt IS NULL`), optional `Transaction` param (`src/db/transaction.ts` `withTransaction`).
- Each layer exports a class plus a singleton (`studentsService = new StudentsService()`); constructors take dependencies with singleton defaults, which is how tests inject mocks.

Nested resources use sub-routers with `Router({ mergeParams: true })` exported from the child module and mounted by the parent (e.g. `gradeStudentsRouter` is mounted in `grades.routes.ts` at `/:gradeId/students`; school boards/teachers/principal in `schools.routes.ts`). Static paths like `/me` must be registered before `/:id` routes.

RBAC: 6 roles in `src/db/schema/users.ts` (`super_admin`, `admin`, `principal`, `class_teacher`, `teacher`, `student`). Route-level role gating is via `authorize`; finer ownership/school checks live in services, with helpers in `src/middleware/authorize.ts` (`canManageSchool`, `canManageGrade`, etc.).

### Adding a module
Schema in `src/db/schema/<name>.ts` + export from `schema/index.ts` → `db:generate` → schemas/repository/service/controller/routes → mount in `src/app.ts` → register paths in `src/docs/openapi.ts` → `docs:generate`.

### Assessment module (different shape)
`src/modules/assessment/` is an AI paper-generation/evaluation module using `@google/genai` (Gemini). It is functional rather than class-based: `builders/promptBuilder.ts` composes prompts from `prompts/*.system.md` (subject → STEM/social/literature mapping) and `config/*.json`, `services/generator.service.ts` calls Gemini with a retry-on-invalid-output loop, and `validators/paperValidator.ts` checks the generated paper. It reads `GEMINI_API_KEY` / `GEMINI_MODEL` from `process.env` directly (not through the Zod `env` schema).

### Config & infra
- `src/config/env.ts`: Zod-validated env; process exits on invalid config. Use the exported `env`, not `process.env` (assessment is the exception above).
- File uploads (`src/middleware/upload.ts`): multer disk storage under `./uploads`, used by chapter materials (`src/modules/chapters/materials`).
- Swagger UI at `/api/docs` in non-production; health probes `/healthz`, `/live`, `/ready`; Prometheus `/metrics` (optional `METRICS_TOKEN`).

## Testing conventions
- Colocated unit tests in `src/`: `*.service.test.ts` construct the service with mocked repositories; `*.repository.test.ts` test queries; `<module>.test.ts` are HTTP tests via supertest against `createApp()` with `vi.spyOn(<singleton>Repository, ...)` and JWTs signed with `env.JWT_ACCESS_SECRET` — no real DB.
- `tests/integration/` uses a Postgres Testcontainer started in `setup.ts` (runs migrations; requires Docker, falls back silently if unavailable).
- Fixtures use fixed UUID-v4 strings like `'11111111-1111-4111-a111-111111111111'`.
