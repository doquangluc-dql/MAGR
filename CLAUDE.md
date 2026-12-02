# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

MAGR is a graduation thesis project: an AI-assisted handwritten math exam grading system. Teachers create exams, questions (LaTeX), and step-by-step rubrics. Students upload photos of their handwritten solutions. Those photos go through OCR, then an LLM grades them against the rubric, and the teacher can override the result and publish it. Code comments, UI strings, log messages and docs (`SYSTEM_DESIGN.md`, `modal-ocr/README.md`) are mostly in Vietnamese.

## Commands

There are no test suites in this repo. CI (`.github/workflows/ci.yml`) only checks that each part builds or compiles.

Backend (`backend/`, NestJS 10 + Prisma):
```bash
npm run start:dev                     # watch mode, port 3000
npm run build                         # nest build (what CI runs)
npx prisma validate && npx prisma generate
npx prisma db push                    # schema sync; no migrations dir. Prod: container CMD and `npm run start:prod` run db push on start; `.github/workflows/db-push.yml` pushes on schema changes to main (needs repo secret DATABASE_URL)
```

Frontend (`frontend/`, React 18 + Vite):
```bash
npm run dev                           # port 5173
npm run build                         # tsc && vite build (what CI runs)
```
`npm run lint` exists, but there is no ESLint config in the repo.

AI worker / OCR (Python 3.10, deployed to Modal):
```bash
cd ai-worker && modal deploy modal_worker.py   # app "magr-ai-worker"; run from ai-worker/ so ocr_client is importable
modal deploy modal-ocr/modal_ocr.py      # GPU OCR service (baidu/Unlimited-OCR on L4)
python modal-ocr/client_test.py          # manual smoke test against the deployed OCR URL
modal app logs <app> --timestamps --since 30m  # old crash lines persist in plain `logs`; compare against `modal app history <app>`
```
The Modal CLI lives in `modal-ocr/.venv` (`source modal-ocr/.venv/bin/activate`); it is not installed system-wide. Local Python modules imported by a Modal function must be added to its image with `.add_local_python_source(...)` (Modal ≥ 1.0 doesn't auto-mount them).

Full stack locally: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build` (Postgres, RabbitMQ, backend, frontend; OCR and grading always run on Modal). Copy `.env.example` to `.env` first.

Bulk student registration: `python scripts/import_students.py <csv>` (local only: `scripts/` and `*.csv` are gitignored, so this script is not in the repo). It posts to `localhost:3000/auth/register`, using email `<mssv>@gm.uit.edu.vn` and the MSSV as the password.

## Architecture

**Request flow (current, Modal-based):**
1. A student calls `POST /submissions/presigned-url`. The backend creates or updates a `Submission` (`NOT_SUBMITTED`) and returns an S3 pre-signed PUT URL. The browser uploads the image straight to S3.
2. `POST /submissions` confirms the upload: status becomes `SUBMITTED` and `ocrStatus` becomes `PROCESSING`. The backend then makes a **fire-and-forget `fetch` to `MODAL_OCR_URL`** and stores the result through `saveOcrResult` (`ocrContent` plus `ocrBboxes` JSON, which the frontend draws in `ImageViewerWithBbox`).
3. A teacher picks submissions on the per-question grading page and calls `POST /submissions/trigger-grading`. Each submission is set to `GRADING`, then `SubmissionsService.runGradingPipeline` runs in the background:
   - **Transcription (`ensureTranscript`):** the backend POSTs to `MODAL_TRANSCRIBE_URL` (`transcribe_submission` in `modal_worker.py`, logic in `ai-worker/transcriber.py`). The worker draws the Unlimited-OCR boxes on the image as labeled regions B1…Bn and asks Gemini (`OPENROUTER_TRANSCRIBE_MODEL`, default `google/gemini-3.7-flash`) to transcribe each region. The JSON schema uses a `box_id` enum. The result is stored in `Submission.transcript` and is **cached per `imageUrl`**, so regrading does not call Gemini again. `POST /submissions/:id/transcribe` forces a re-run. Unlimited-OCR's own text is no longer used for grading. Only its boxes are.
   - **Grading:** the backend POSTs the region-labeled transcript (`[B1] …`) to `MODAL_WORKER_URL` (`grade_submission`, Gemma via `OPENROUTER_MODEL`). **The backend**, not the worker, saves the response through `EvaluationsService.saveAiEvaluation` or `saveAiEvaluationError`. Both clear `GRADING`.
   - If `MODAL_TRANSCRIBE_URL` is unset, the pipeline falls back to grading the raw `ocrContent`.
   - **The rubric is treated as ground truth.** For each step, Gemma also returns `rubric_issue`, a teacher-only note that is set when the rubric step looks mathematically wrong or the student used a different valid method. It is stored in `StepEvaluation.rubricIssue`, stripped from student responses, and shown as "⚠ Cần xem" in the teacher UI. The score on flagged steps is not reliable, so the teacher decides.
   - **Error localization** (`ai-worker/localizer.py`, run inside `grade_submission` when some steps are wrong and the backend sent `regions`): Gemini (`OPENROUTER_LOCALIZE_MODEL`, falling back to the transcribe model) gets the image with labeled regions B1…Bn, the transcription of each region, and the wrong steps. For each error it picks a `region_id` (enum) and returns a tight `box_2d` (Gemini's `[ymin,xmin,ymax,xmax]` 0-1000 format) plus a `focus_area` with the wrong part wrapped in `\textcolor{red}{}`. Boxes are clamped into the chosen region and fall back to the whole region if invalid. Large regions (more than 15% of image height) are re-boxed on a zoomed crop. The result is stored in `StepEvaluation.errorMarks` (`[x1,y1,x2,y2]` 0-999). Teachers can remove marks through the override API. Students see red numbered boxes (`ErrorMarkedImage`, rendered by `ErrorFocus`) after publish. A localization failure never fails grading.
   - Before a question is saved, the frontend calls `POST /questions/check-rubric`. That proxies to the Modal `check_rubric` endpoint (`MODAL_RUBRIC_CHECK_URL`, or derived from `MODAL_WORKER_URL`) and warns the teacher about suspected rubric errors. It never blocks saving.
   - `StuckJobsService` (every 5 min) resets submissions stuck in `GRADING` / transcript `PROCESSING` / OCR `PROCESSING` for more than 15 min (uses `gradingStartedAt` / `transcriptStartedAt`), since background Modal calls die if the backend restarts.
   - `Evaluation.aiTotalScore` and `StepEvaluation.aiMarkedIncorrect` keep the AI's original verdict when a teacher overrides; the teacher "Thống kê" tab (`ExamStatsPanel`, `utils/examStats.ts`) uses them to measure AI accuracy. Both are stripped for students. Grade CSV export and bulk publish (`POST /evaluations/publish-batch`) are also teacher features.
4. Students can file appeals (`Appeal` model, `backend/src/appeals/`) on published results, either per rubric step or for the whole question. Teachers answer them in the exam's "Giải đáp thắc mắc" tab. A teacher can override step evaluations (`PUT /evaluations/:id/override`) and publish (`POST /evaluations/submission/:id/publish`, which sets `isPublished`). Students only see published results.

All Modal calls are synchronous HTTP calls that the backend runs in the background without awaiting them. The API returns before grading finishes, and the frontend polls by re-fetching.

**Legacy RabbitMQ leftovers:** the `rabbitmq` service in `docker-compose.yml` and the `@EventPattern` handlers in `evaluations.controller.ts` come from the earlier queue-based design. `SYSTEM_DESIGN.md` plans to remove RabbitMQ in favour of Modal webhooks. The target deployment there is Vercel, Render, Neon, S3 and Modal, with Terraform planned. Put new work on the Modal path.

**Backend:** there is one Nest module per domain (`auth`, `exams`, `questions`, `submissions`, `evaluations`, `appeals`) plus a global `PrismaModule`. Auth is JWT via `JwtAuthGuard`, with role checks through `@Roles(Role.TEACHER|STUDENT)` and `RolesGuard`. `S3Service` supports both AWS S3 and custom endpoints (R2/MinIO) through `S3_ENDPOINT` and `S3_EXTERNAL_ENDPOINT`, and rewrites URLs for the client host. Deletes cascade by hand: StepEvaluation, then Evaluation, then Submission, because the schema has no `onDelete` cascades. The exception is `Appeal`, which cascades with its submission and student, and is set to null when its rubric step is deleted.

**Security:** these are cross-cutting and easy to break:
- `ThrottlerGuard` is global (120 req/min per IP). Auth endpoints have stricter `@Throttle` limits. `main.ts` sets `trust proxy` (needed behind Render), `helmet`, and CORS from `CORS_ORIGINS`.
- Teacher endpoints must call `AccessService` (`src/common/access.service.ts`) to check that the teacher owns the exam, question, submission or evaluation. Role checks alone are not enough.
- `Exam.deadline` (optional) is enforced server-side in `SubmissionsService.assertBeforeDeadline`. After the deadline a student cannot get an upload URL, confirm, or delete a submission. Teachers set it with `PUT /exams/:id/deadline`.
- `/auth/register` only creates STUDENT accounts. Teacher accounts are created directly in the DB.
- Password change and reset use a 6-digit email OTP (`PasswordResetCode`, bcrypt-hashed, 10 min TTL, 5 attempts). The OTP is sent through `MailService` (SMTP env vars; on dev it logs the code instead of sending). Changing the password sets `passwordChangedAt`, and `JwtStrategy` rejects older tokens.
- `getJwtSecret()` throws in production if `JWT_SECRET` is missing.
- Modal endpoints (`grade_submission`, `transcribe_submission`, OCR `predict`) reject calls without `X-Worker-Token` when `WORKER_TOKEN` is set. The backend and `ocr_client.py` send this header.

**Data model** (`backend/prisma/schema.prisma`): User (TEACHER/STUDENT) → Exam (teacher-owned, with students enrolled through `ExamStudent`) → Question (LaTeX `content`) → ordered `RubricStep`s (`stepIndex`, `latexContent`, `maxScore`). A Submission is one per student per question. It has an optional `Evaluation`, which holds `StepEvaluation`s linked to rubric steps, each with `isMarkedIncorrect`, `aiReasoning` and `teacherFeedback`. `SubmissionStatus` is `NOT_SUBMITTED → SUBMITTED → GRADING (AI in flight) → SUBMITTED/GRADED`, where `GRADED` means published. `transcriptStatus` tracks the Gemini transcription separately. Students only receive `transcript` once a result is published (stripped in `ExamsService.findOne`).

**Frontend:** most UI lives in one large file, `frontend/src/App.tsx`, covering both the teacher and student views. Newer features live in `components/`: `QuestionStudentTable` (per-question grading page), `TranscriptPanel` (region list with two-way hover against `ImageViewerWithBbox`), and `TeacherAppealsPanel` / `StudentAppealPanel`. Shared status helpers are in `utils/submissionStatus.tsx`. It uses axios with a global `baseURL` (`VITE_API_URL`, falling back to `http://<host>:3000`) and a bearer token set in `context/AuthContext.tsx`. Math is rendered by `components/MathRenderer.tsx`. In production, nginx serves it as an SPA.

**Config:** `ai-worker/modal_worker.py` loads Modal secrets from `../.env.production` through `modal.Secret.from_dotenv`. Deploy from a checkout where that file exists. `.github/workflows/cd.yml` builds the backend and frontend images and pushes them to GHCR on every push to `main`.
