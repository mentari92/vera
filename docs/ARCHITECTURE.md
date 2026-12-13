# ARCHITECTURE & TECH STACK: Vera.

## 1. Tech Stack & Runtime Environment
- **Platform:** Atlassian Forge (100% Runs on Atlassian, zero external egress)
- **Runtime:** `nodejs22.x`
- **Frontend:** Atlassian Forge UI Kit (`@forge/react`)
- **Storage:** Forge KVS (`@forge/kvs` / `@forge/api` storage)
- **Async Processing:** Forge Async Events (`@forge/events`, 900s consumer timeout)
- **AI Layer:** Atlassian Rovo (`rovo:agent` + `action` modules, $0, no paid Forge LLMs)
- **CLI Pin:** `@forge/cli@14.2.0` on local Node `v24.11.1` (do NOT upgrade CLI to 16.x as it rejects Node 24.11.1)
- **Test Runner:** Node built-in `node --test`

## 2. Manifest Architecture (`manifest.yml`)
- **Compatibility:**
  ```yaml
  app:
    compatibility:
      jira:
        required: true
      confluence:
        required: false
  ```
- **Modules:**
  - `jira:issueContext` (always-visible status badge on every Jira issue)
  - `jira:issuePanel` (main Launch Gate panel: facts form, audit results, drift diff, 1-click actions)
  - `jira:globalPage` (Vera. Console: tracked launches, drifted filter, Confluence policy health & lint, Setup status)
  - `jira:entityProperty` (indexes `veraState` for JQL queries such as `veraState = "DRIFTED"`)
  - `trigger` (`avi:confluence:updated:page` and `avi:confluence:snapshotted:page`, with `filter.ignoreSelf: true`)
  - `consumer` (async queue consumer for drift re-audit so resolver never exceeds 25s limit)
  - `rovo:agent` ("Vera.") linked to 4 `action` modules:
    1. `audit-launch` (`actionVerb: GET`)
    2. `list-drifted` (`actionVerb: GET`)
    3. `explain-rule` (`actionVerb: GET`)
    4. `create-fix-subtasks` (`actionVerb: CREATE`, interactive only; authorize via `context.accountId`)
- **Least-Privilege OAuth Scopes (Verify with `forge lint`):**
  - `read:jira-work`
  - `write:jira-work`
  - `read:page:confluence`
  - `read:confluence-content.summary`
  - `read:confluence-content.all`
  - `search:confluence`
  - `read:space:confluence`
  - `write:page:confluence`
  - `write:confluence-content`
  - `storage:app`
- **External Permissions:** NONE (`permissions.external` omitted for zero egress).

## 3. Phase 0 Go/No-Go Risk Check (Must Run First)
Deploy minimal app to `vera-launch.atlassian.net` and verify cross-product Confluence API call from a Jira resolver (`api.asUser().requestConfluence` / `api.asApp().requestConfluence`):
- **Path A (Direct works):** Jira resolver fetches Confluence pages directly + Confluence triggers enqueue drift checks.
- **Path B (401 scope mismatch):** Confluence-side compiler/trigger writes compiled policy rules to shared Forge KVS (`storage:app`), and Jira resolvers read compiled policies from KVS. Document exact test result in `OVERNIGHT_REPORT.md`.

## 4. Core Engine Design (`src/engine/`)
- `adf-parser.js`: Extracts rows from Confluence ADF `table` nodes (`Rule ID | Field | Check | Limit | Severity | Owner | Rationale`), normalizes values, computes `sha256` per row, and returns structured rules + lint warnings for malformed rows.
- `rule-evaluator.js`: Pure deterministic evaluator (zero side effects, 100% unit-testable) supporting 8 operators:
  - `max`, `min`, `required`, `forbid_terms`, `require_terms`, `max_length`, `equals`, `url_required`.
  - Missing fact values return `NOT_ASSESSED` (never `PASS`).
  - Computes `verdict` (`CLEARED`, `BLOCKED`, `DRIFTED`, `NEEDS_DATA`) and `score` (0-100).
- `drift-detector.js`: Compares pinned rule hashes in Forge KVS against latest compiled policy version, returning exact row-level diffs (`oldLimit -> newLimit`).
- `sample-packs.js`: ADF document builders for the 3 editable Confluence policy pages (Web/SEO/GEO, Mobile/ASO, Ads/Marketing/Legal/Finance) + demo launch facts.

## 5. Forge KVS Schema
- `policy:index` -> list of tracked Confluence policy page IDs (avoids slow CQL search indexing lag right after seeding)
- `policy:compiled:{pageId}` -> `{ pageId, title, url, version, updatedAt, rules: [{ ruleId, field, check, limit, severity, owner, rationale, rowHash }] }`
- `launch:facts:{issueKey}` -> structured launch facts saved for the Jira issue
- `launch:clearance:{issueKey}` -> `{ issueKey, verdict, score, auditedAt, pinnedRules: { [ruleId]: { pageId, pageVersion, rowHash, limit } }, driftDiffs: [...] }`
- `launch:index` -> list of audited issue keys for the Global Console and `list-drifted` Rovo action

## 6. Hard Platform Limits & Guards
- UI resolvers: max 25s -> heavy multi-issue drift re-audits run in async `consumer` queue (900s).
- Queue / action payloads: pass only `{ pageId, version }` or `{ issueKey }` (never full page bodies, staying well below 4MB/5MB caps).
- Jira comments & descriptions: always construct valid ADF JSON (never raw plain strings).
- Sub-task creation: query project `createmeta` first; fall back cleanly to linked Task or ADF checklist comment on error.
