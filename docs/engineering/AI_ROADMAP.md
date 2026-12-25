# AI Roadmap — Furkan Issue Tracker

**Target Phase:** Phase 9 (foundational privacy/audit hooks designed in Phase 3)  
**Guiding Principle:** AI augments engineers and triagers with verifiable, reviewable assistance — never silent mutations, never unauthorized data sharing, never vendor lock-in.

---

## 1. Modular AI Architecture (`apps/api/src/modules/ai/`)

```mermaid
flowchart LR
  UI["Web & Mobile UI (Accept / Edit / Reject)"]
  Ctrl["AiController (Auth + CASL + Rate Limit)"]
  Svc["AiOrchestratorService (Context Scoping + Prompt Guard)"]
  Reg["AiProviderRegistry"]
  OAI["OpenAI-Compatible Adapter"]
  Gem["Gemini Adapter"]
  Ant["Anthropic Adapter"]
  Val["Zod Output Validator"]
  Log["AiUsageLog & Cost Meter (PostgreSQL)"]

  UI --> Ctrl --> Svc
  Svc -->|"Scoped DB Fetch (User's Authorized Issues Only)"| Reg
  Reg --> OAI
  Reg --> Gem
  Reg --> Ant
  OAI --> Val
  Gem --> Val
  Ant --> Val
  Val --> Log
  Val --> UI
```

### Core Interfaces
- `AiProvider` interface: `generateText()`, `generateStructured<T>(schema)`, `embed()` (for duplicate detection & semantic search).
- Model configuration via server-side environment variables (`AI_PROVIDER`, `AI_MODEL`, `AI_EMBEDDING_MODEL`, `AI_API_KEY`, `AI_BASE_URL`, `AI_TIMEOUT_MS`, `AI_MAX_TOKENS`).
- Zero client-side API keys; all calls originate inside `apps/api`.

### Planned Data Models (introduced in Phase 3/9)
- `AiWorkspaceConfig`: `workspaceId`, `enabled` (default `false` opt-in), `provider`, `allowedFeatures`, `monthlyTokenBudget`, `redactEmails`.
- `AiUsageLog`: `id`, `workspaceId`, `userId`, `feature`, `provider`, `model`, `promptTokens`, `completionTokens`, `estimatedCostUsd`, `latencyMs`, `status`, `errorCode`, `createdAt`.
- `AiSuggestion`: `id`, `issueId`, `feature`, `payload` (JSON), `status` (`PENDING | ACCEPTED | REJECTED`), `reviewedBy`, `reviewedAt`, `createdAt`.

---

## 2. Incremental Capability Rollout

| Step | Capability | Input → Structured Output | Guardrails | Prerequisite |
|---|---|---|---|---|
| AI-1 | **AI Issue Assistant** | Rough notes / draft → `{ title, description, reproSteps[], missingInfo[] }` | User reviews diff before applying; never auto-submits. | Phase 4, Phase 5 (`AiWorkspaceConfig`) |
| AI-2 | **AI Issue Classification** | Issue title/desc/comments → `{ type, priority, severity, labels[], suggestedTeamId, confidence, rationale }` | Suggestions shown as dismissible chips; explicit click to apply. | Phase 4, Phase 5 (teams/labels) |
| AI-3 | **AI Bug Analysis & Dev Assistant** | Authorized issue + evidence metadata → `{ possibleCauses[], debuggingChecklist[], testScenarios[], infoNeeded[] }` | Only sends redacted authorized text (never raw secrets/cookies). | AI-1 |
| AI-4 | **AI Summarization** | Issue thread / project activity window → `{ summary, keyDecisions[], openQuestions[], nextActions[] }` | Cached by `(issueId, lastActivityAt)` to cut cost. | Phase 4 |
| AI-5 | **AI Duplicate Detection** | Issue embedding (`pgvector`) → top-K semantically similar issues in **same project/workspace** with explanation | Tenant-filtered vector query **before** similarity return; user chooses "Mark Duplicate" / "Link". | Phase 3 (`pgvector` or external index), Phase 7 (issue links) |
| AI-6 | **AI Natural-Language Search** | User query → validated `IssueFilterDto` (Zod allowlist, **never raw SQL**) | Parsed filter chips displayed visibly; standard CASL/tenant query executes it. | Phase 4 |
| AI-7 | **AI Project Intelligence** | Authorized project metrics & overdue/recurring issues → `{ risks[], recurringPatterns[], bottleneckSummary, recommendations[] }` | Grounded strictly in real DB aggregates (citations to issue IDs). | Phase 5, Phase 11 (analytics) |

---

## 3. Non-Negotiable AI Safety & Engineering Controls

1. **Authorization Before Retrieval:** Fetch context using the calling user's CASL/workspace-scoped query *before* constructing any prompt. Never retrieve cross-workspace issues for RAG/embeddings.
2. **Privacy Controls:** Per-workspace opt-in (`enabled: false` by default). Strip passwords, tokens, session IDs, and optionally emails before sending prompts externally. Do not send private attachments unless explicitly enabled and supported.
3. **Human-in-the-Loop:** AI never silently changes status, assignee, priority, permissions, or deletes records. Every mutating action requires explicit user confirmation.
4. **Structured Output Validation:** Validate every LLM response against a strict Zod schema; retry once or fail gracefully with a clear error message on malformed output.
5. **Resilience & Cost Control:** Hard timeouts (e.g., 15s), per-user & per-workspace rate limits, monthly token budget circuit breaker, exponential backoff only on transient 429/5xx, and graceful degradation (core tracker always works with AI disabled).
6. **Observability & Audit:** Log token counts, latency, error rates, and acceptance/rejection ratios to `AiUsageLog` (do not persist raw sensitive prompts unless workspace enables debug retention).
7. **Evaluation Harness:** Maintain golden prompt/output regression tests for classification, NL-to-filter conversion, and duplicate detection before promoting model changes.
