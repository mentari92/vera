# Vera. Launch Gate for Jira

Vera. turns live Confluence policy tables into a version pinned launch gate in Jira, and flags Policy Drift when a rule changes after a launch was cleared.

Growth teams write launch policies in Confluence and ship launches from Jira. Checklists copy the rules once and go stale. Vera. reads the policy table at audit time, pins each cleared launch to the exact page version and row hash, and flips the launch to `DRIFTED` when Finance, Legal or SEO edits a rule that the clearance depended on.

Vera. flags conflicts against your Confluence policies. It does not certify legal compliance.

| | |
| --- | --- |
| Source code | https://github.com/mentari92/vera |
| Forge installation link | [INSTALLATION_LINK] |
| Demo video | [YOUTUBE_DEMO_URL] |
| Production version | 2.2.0 (Forge production environment, eligible for Runs on Atlassian) |
| Live demo site | https://vera-launch.atlassian.net (project `GROW`, issue `GROW-1`) |

## What it does

- **Policy table compiler.** Reads Confluence pages labeled `vera-policy` (ADF body) and compiles every table with the header `Rule ID | Field | Check | Limit | Severity | Owner | Rationale`. Nothing is hardcoded: edit a cell and the next audit uses it.
- **Deterministic rule engine.** 8 checks: `max`, `min`, `required`, `forbid_terms`, `require_terms`, `max_length`, `equals`, `url_required`. A blank launch fact is `NOT_ASSESSED`, never a pass. Verdicts: `CLEARED`, `BLOCKED`, `DRIFTED`, `NEEDS_DATA`, plus a severity weighted Launch Confidence score (0 to 100).
- **Version pinned clearance and Policy Drift.** A cleared launch stores `{ pageId, pageVersion, rowSha256 }` per rule. Confluence page events (`avi:confluence:updated:page`, `avi:confluence:snapshotted:page`) enqueue `{ pageId, version }` on an async queue; the consumer (900s timeout) diffs version N against N-1 and marks affected launches `DRIFTED` with the exact change, for example `FIN-02: limit changed from 40 to 30 in Policy v2`.
- **Jira surfaces.** Issue panel (verdict, score, drift banner, findings with clause links, facts editor), issue context badge with a dynamic lozenge, the Vera. Console global page, and a JQL indexed entity property (`veraState = "DRIFTED"`, `veraScore`, `veraConflicts`).
- **One click actions.** Load Sample Workspace (3 editable policy pages plus demo facts), Create Fix Sub-tasks (createmeta, then linked Task, then a checklist comment), Post Audit Receipt (ADF comment with page versions and SHA-256 row hashes).
- **Rovo agent `Vera.`** with 4 actions: `audit-launch`, `list-drifted`, `explain-rule`, `create-fix-subtasks`. The engine decides, Rovo narrates and cites. The Jira UI delivers the full workflow without Rovo.

## Architecture

```mermaid
flowchart LR
  C[Confluence page labeled vera-policy] -->|ADF via requestConfluence| R[Resolvers]
  C -->|page updated or snapshotted| T[Trigger]
  T -->|pageId, version| Q[Async queue]
  Q --> K[Consumer, 900s]
  R --> E[Engine: compile, evaluate, drift]
  K --> E
  E --> S[(Forge KVS)]
  E --> J[Jira: entity property, comments, sub-tasks]
  S --> UI[Issue panel, context badge, Console]
  S --> A[Rovo actions]
```

Runs on Atlassian: no external egress (`permissions.external` is omitted), no remote back end, no paid LLM. The app is Jira required and Confluence optional (`app.compatibility`).

| Path | Purpose |
| --- | --- |
| `src/engine/adf-parser.js` | ADF table compiler, normalization, SHA-256 row hashes, lint warnings |
| `src/engine/rule-evaluator.js` | Pure evaluator for the 8 checks, verdict and score |
| `src/engine/drift-detector.js` | Pin map, drift diffs, N-1 vs N policy diffs |
| `src/engine/sample-packs.js` | The 3 policy packs (ADF builders) and demo facts |
| `src/engine/jira-adf.js` | ADF for receipts, fix descriptions and checklist comments |
| `src/services/` | KVS store, Confluence and Jira REST wrappers, orchestration |
| `src/resolvers/index.js` | UI Kit resolvers |
| `src/events.js` | Confluence trigger and drift queue consumer |
| `src/actions.js` | Rovo actions |
| `src/frontend/` | UI Kit surfaces: `panel.jsx`, `context.jsx`, `console.jsx` |

## Policy table format

| Rule ID | Field | Check | Limit | Severity | Owner | Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| FIN-02 | discount_pct | max | 40 | Blocker | Finance | Maximum discount Finance approved this quarter |
| ADS-01 | ad_copy | forbid_terms | guaranteed; clinically proven | Blocker | Legal | Claims we cannot substantiate |

Columns can be reordered. Severity is `Blocker`, `High`, `Medium` or `Low` (Low is advisory and never blocks). Rows that cannot be compiled are reported as lint warnings in the Console instead of being silently dropped. Any new `Field` used in a table appears automatically in the facts editor.

## Setup

Requirements: Node 22 or later and `@forge/cli@14.2.0` (pinned; see `docs/ARCHITECTURE.md`).

```sh
npm install
npm test                      # node --test, 47 tests
forge lint
forge deploy --non-interactive -e development
forge install --non-interactive --site <site>.atlassian.net --product jira -e development
forge install --non-interactive --site <site>.atlassian.net --product confluence -e development
```

Installing into Confluence is required for reading policy pages and receiving page events. Without it the panel shows `Setup status: Jira ✓ · Confluence ✗` and audits fall back to the compiled policies cached in KVS.

## Try it in 10 seconds

1. Open any Jira issue and add the **Vera. Launch Gate** panel from the apps button.
2. Click **Load Sample Workspace (3 Policy Packs + Demo Facts)**. Vera. creates three editable pages in your first Confluence space and clears the issue at 100.
3. In Confluence, open `Vera. Policy: Ads, Marketing, Legal & Finance Gate` and change the `FIN-02` limit from `40` to `30`.
4. Reload the issue. The badge and panel show `DRIFTED` with `FIN-02: limit changed from 40 to 30`.
5. Click **Create Fix Sub-tasks** and **Post Audit Receipt**, or search Jira with `veraState = "DRIFTED"`.

## Privacy & Data Handling

Vera. runs entirely on Atlassian Forge (Runs on Atlassian). It has no external egress, no remote back end and no third party services.

- **No personal data.** Vera. does not store personal data or Atlassian account IDs.
- **What is stored.** Forge KVS holds only compiled policy rules (Confluence page ID, title, version and rule rows), the launch facts entered on an issue, and launch verdicts with their pinned rule hashes.
- **What is written to Jira.** The verdict is mirrored to an issue entity property (`veraState`, `veraScore`, `veraConflicts`) for JQL. Fix sub-tasks and audit receipt comments are ordinary Jira content created as the clicking user, and the receipt mentions that user in the comment itself.
- **Access.** Data stays inside your Atlassian site and follows Jira and Confluence permissions (see Security notes).

Questions: https://github.com/mentari92/vera/issues

## Security notes

- Resolvers read the issue key from the Forge context, never from the client payload.
- Jira reads and writes from the UI and Rovo run `asUser()`, so Jira enforces the user's permissions. The async consumer has no user and only updates the entity property `asApp()`.
- Confluence policy reads use `asApp()` (shared reference data, and the consumer has no user). Page creation tries `asUser()` first so Confluence space permissions apply.
- The Console only lists launches the viewer can browse (`issue/bulkfetch` as the user).

## License

MIT, see [LICENSE](LICENSE). Copyright Mentari Rahman / Mentarich LLC.
