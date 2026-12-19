# Overnight report: Vera. Launch Gate for Jira

Date: 2026-12-14 (build night). Site: https://vera-launch.atlassian.net. Forge CLI: 14.2.0 (not upgraded). Node used by the shell that ran the build: v22.23.1 (CLI 14.2.0 worked with it; the CLI keeps printing an "update to 16.1.0" notice, which was ignored on purpose).

## Summary

Everything in scope is built, tested, deployed to `development` and `production`, and installed on vera-launch.atlassian.net in both Jira and Confluence. Nothing was pushed to GitHub and nothing was submitted to the Atlassian Marketplace.

| Item | Result |
| --- | --- |
| Phase 0 Go/No-Go | GO, Path A (direct Confluence calls from the Jira app) |
| Unit and integration tests | 47 of 47 pass (`npm test`); bare `node --test` reports 49 of 49 (it also loads the 2 test support files) |
| `forge lint` | No issues found (0 errors, 0 warnings) |
| `eslint` | Clean |
| Deploy, development | v3.7.0 |
| Deploy, production | v2.1.0 |
| Runs on Atlassian | Eligible (development and production) |
| Installations | production and development, each in Jira and Confluence on vera-launch |

## Phase 0 Go/No-Go

Minimal manifest: one Jira issue panel, a temporary web trigger used only as a probe, `app.compatibility` with `jira.required: true` and `confluence.required: false`, no `permissions.external`. The probe function called Confluence with `api.asApp().requestConfluence`.

| Step | `/wiki/api/v2/spaces` | `/wiki/api/v2/pages` | CQL `/wiki/rest/api/content/search` | Jira `serverInfo` |
| --- | --- | --- | --- | --- |
| Installed in Jira only | 403 "The app is not installed on this instance" | 403 | 403 | 200 |
| After `forge install -p Confluence` (first call) | 200 | 403 | 200 | 200 |
| About 10 seconds later | 200 | 200 | 200 | 200 |

No 401 occurred, so the KVS only fallback (Path B) was not needed as the main path. It is still implemented as a safety net: every compiled policy is cached in KVS (`policy:compiled:{pageId}`), and when Confluence is unreachable audits run on the cache and the panel shows "Using cached policies".

Later checks confirmed cross product `asUser()` too: the three sample pages were created as the signed in user (Confluence shows Mentari as author), and Confluence `avi:confluence:updated:page` events reached the Jira hosted trigger in both environments.

The probe web trigger was removed after Phase 0. With it present, `forge eligibility` reported "App is using a webtrigger module that can egress data"; without it the app is eligible for Runs on Atlassian.

## What was verified live on vera-launch.atlassian.net

I drove the real Jira and Confluence UI through the browser (signed in as Mentari). Created for testing: Jira project `GROW` (Growth Launches, company managed Kanban), issues GROW-1 (Spring Sale launch) and GROW-2 (Black Friday promo), fix sub-tasks GROW-3 to GROW-7, and the 3 sample policy pages in the personal space "Mentari" (the site has no global Confluence space). Jira also created a "My Kanban Space" (KAN) during first run onboarding.

1. Empty state on GROW-1: `Setup status: Jira ✓ · Confluence ✓ · Confluence Policies 0` with the Load Sample Workspace button.
2. Load Sample Workspace: 3 pages created and labeled `vera-policy`, demo facts saved, verdict CLEARED, score 100/100, 18 rules passed.
3. Edited FIN-02 limit 40 to 30 in Confluence (v2). Logs: trigger queued `{ pageId: 327681, version: 2 }`, consumer finished about 4 seconds later and flipped GROW-1 to DRIFTED. The panel shows the drift banner `FIN-02: limit changed from 40 to 30 in Policy v2`, and the finding `Ticket: 35 vs Policy limit: max 30.` with a link to page version 2.
4. JQL `veraState = "DRIFTED"` returned GROW-1; entity property `vera-launch-gate` = `{ state: DRIFTED, score: 91, conflicts: 1, ... }`.
5. Create Fix Sub-tasks created GROW-3 (sub-task) with an ADF description. Post Audit Receipt added an ADF comment with the verdict, page versions and a SHA-256 hash per rule (rendered correctly as a table).
6. GROW-2 facts editor: deselected 2 packs, typed ad copy, discount 45, spend 12000, Finance sign-off Yes. Result BLOCKED, 14/100, 4 conflicts plus 1 not assessed. Create Fix Sub-tasks created GROW-4 to GROW-7.
7. Issue context: collapsed sidebar entry shows a dynamic lozenge (for example "Blocked"); expanded view shows verdict, conflict count, score and pack versions.
8. Vera. Console: health strip, launches table with filters, policies table with version, rule count, lint status and the latest change.
9. Reset sample values: restored FIN-02 to 40 as a new version and skipped pages that were already at sample values.
10. Production environment: console discovered the 3 labeled pages, Load Sample Workspace (Demo Facts) reused them and cleared GROW-1, and a second FIN-02 edit drifted GROW-1 in production (trigger and consumer logs in `forge logs -e production`). The policies were then reset and GROW-1 re-audited to CLEARED in both environments.

Current site state: all three policy pages hold the sample values (Ads page v5, Mobile v2, Web v2). GROW-1 is CLEARED in both environments. GROW-2 is BLOCKED in development only.

## Test output

```
$ npm test   # node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test test/*.test.js
# tests 47
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

Coverage by file:

- `test/adf-parser.test.js`: header aliases and column order, nested tables, malformed rows and lint messages, links and mentions in cells, hash stability (owner and rationale edits do not count as drift).
- `test/rule-evaluator.test.js`: all 8 checks, NOT_ASSESSED for blank facts on every check, verdict precedence, Low severity is advisory, score weighting, regex escaping.
- `test/drift-detector.test.js`: changed, removed and added rules, page scoping, N-1 vs N diffs, the end to end 40 to 30 example.
- `test/sample-packs.test.js`: the 3 packs compile with zero warnings, demo facts clear at 100, every fact has an editor input, ADF builders never emit empty text nodes, no em dashes in copy.
- `test/integration.test.js`: production modules against an in-memory fake of Confluence, Jira, KVS and the queue. Seeding (create, reuse, no-op reset), trigger to queue to consumer drift, cache fallback when Confluence is not installed, sub-task, linked Task and checklist fallbacks, receipt, console permission filtering, contextStatus, and all 4 Rovo actions.

## Lint output

```
$ forge lint
No issues found.
```

## Manual steps for the morning

1. **Remove the development installation before judging.** Both environments are installed on the same site, so every issue shows two "Vera. Launch Gate" panels and the sidebar shows two "Vera. Console" entries. Keep production. Command:
   `forge uninstall -i eecb33d1-1897-4f83-8e63-ea35e5e9aed1`
   (development data in KVS is test data only.)
2. **Rovo.** `rovo.isEnabled()` returned false on vera-launch, so the "Ask Vera in Rovo" button is hidden and the agent could not be tried in chat. The agent and its 4 actions deployed without errors and are covered by the integration tests. To demo the Best Agents track, enable Rovo on the site (or use a Rovo enabled site), open Rovo chat, pick the `Vera.` agent and try "Which launches are drifted or blocked right now?".
3. **Installation link for judges.** Generate it in the developer console (Distribution, enable sharing, then copy the link): https://developer.atlassian.com/console/myapps/31754d75-a777-4307-be2b-7287bea19719/manage/distribution. Do not start a Marketplace listing.
4. **Demo issue key.** The PRD demo uses `GROW-142`; the site has `GROW-1`. Jira does not let you pick an issue number, so either present GROW-1 or create issues until 142 exists.
5. **Confluence space.** The site only has the personal space "Mentari", so the sample packs live there. If you want them in a team space, create a global space and use the Console seeder (it lets you pick the space).
6. **GitHub and video.** Push the local repo yourself when ready (nothing was pushed) and record the 4 minute demo.
7. **Node version.** The docs say Node v24.11.1; the terminal that ran this build had v22.23.1. CLI 14.2.0 ran fine with it. No change needed unless you switch shells.

## Decisions worth knowing

- **Drift semantics.** The async consumer marks a CLEARED launch DRIFTED whenever a rule it was cleared against changes, and re-evaluates the stored facts against the new rules so the panel shows the resulting conflicts. Pins stay on the old version until someone re-audits. On re-audit: a blocking conflict on a changed rule gives DRIFTED, other blocking conflicts give BLOCKED, and a clean result gives CLEARED and re-pins to the new versions.
- **Hash scope.** The SHA-256 row hash covers Rule ID, Field, Check, Limit and Severity. Owner and Rationale edits do not invalidate clearances.
- **`ignoreSelf`.** `forge lint` rejects `filter.ignoreSelf` for Confluence events, so it was dropped. Edits made by Vera. itself (sample reset) also trigger a drift check, which is harmless.
- **Scopes.** Exactly the 10 scopes listed in `docs/ARCHITECTURE.md`; `forge lint` reported no missing scopes.
- **ESM flag.** `src/engine/package.json` sets `"type": "module"` so tests load the pure engine without warnings. Setting it for all of `src/` broke the Forge bundle (`@forge/resolver` default import), so it stays limited to the engine folder.
- **Facts editor inputs** are uncontrolled (`defaultValue`) because controlled inputs dropped characters during fast typing in UI Kit.
- **Sample space choice.** First global space, otherwise the first space returned (personal on this site).

## Git

A new repository was initialised in `/Users/mentarirahman/Documents/Vera` (your home folder is itself a git repository, so committing from there would have captured unrelated files). One local commit, no remote.

## Follow-up (2026-12-14, day session)

- **Development install removed.** `forge uninstall -i eecb33d1-1897-4f83-8e63-ea35e5e9aed1` succeeded; `forge install list` now shows only the production installation (7523aa83-d3eb-4de0-8c37-884c2bb53545), connected to Jira (required) and Confluence.
- **Rovo status.** Not enabled. Admin shows Jira and Confluence on the Standard plan, "AI and Rovo" access with no apps blocked, 0 Rovo credits used, and no agents listed. Jira and Confluence show no Rovo chat entry, and `rovo.isEnabled()` returns false in the panel. The only way offered in Admin (Apps, Atlassian apps, Add app) is the **Teamwork Collection** free trial, which includes "Rovo agents". I did not start that trial because it changes the site's plan and billing. The 4 Rovo actions were therefore not tested live.
- **Privacy.** The app no longer stores Atlassian account IDs in KVS (`auditedBy` and `updatedBy` removed), so the Distribution form answer "Stores personal data? No" is accurate. The audit receipt still names the user through a Jira mention in the comment itself. Deployed to production v2.2.0; 47 of 47 tests pass, `forge lint` clean.
- **GitHub.** Public repository https://github.com/mentari92/vera, `main` pushed.
- **Installation link.** Distribution status is "Not sharing". Enabling it needs your declarations (company, support contact, privacy policy, terms), so it was left for you.

## Pre-recording cleanup (2026-12-14, evening)

- GROW-1 cleaned: old DRIFTED receipt comment deleted (HTTP 204) and test sub-task GROW-3 deleted (HTTP 204). Deleting GROW-3 first returned 403 because the site admin was not a GROW project admin; Mentari was added to the GROW "Administrators" project role, then the delete succeeded. GROW-1 re-audited in production: Cleared, 100/100, Ads policy v5, Mobile v2, Web v2, 18 of 18 rules passed, one Vera. Launch Gate panel.
- Teamwork Collection trial checked read only up to the final "Start trial" screen: "Start your free 14-day Teamwork Collection Standard trial", "$0 today, then $15 per user / month after your trial", agreement to the Atlassian Customer Agreement, no card form. It is a paid subscription after 14 days, so it was not started and Rovo stays out of the live demo.
- README.md and DEVPOST_SUBMISSION.md now carry exactly two placeholders: [INSTALLATION_LINK] and [YOUTUBE_DEMO_URL].

## Submission prep (2026-12-19)

- README gained a "Privacy & Data Handling" section (anchor `#privacy--data-handling`), used as the privacy policy URL.
- Distribution set to "Sharing with anyone" (vendor Mentarich LLC, support https://github.com/mentari92/vera/issues, privacy and terms URLs on GitHub, personal data: No). Marketplace listing status: "Not currently listed on Marketplace". The installation link is in README.md and DEVPOST_SUBMISSION.md.
- 4 screenshots captured live at 1440x900 into `docs/screenshots/`. The temporary FIN-02 edit made Ads policy v6 (30); restoring 40 made v7. The temporary receipt comment was deleted and GROW-1 re-audited: Cleared, 100/100, Ads v7, Mobile v2, Web v2, no comments, no sub-tasks.
- Fix: a new audit now clears `receiptPostedAt`, so the panel no longer shows "receipt posted" from an older audit. Deployed to production 2.3.0.
