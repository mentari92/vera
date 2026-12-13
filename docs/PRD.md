# PRD: Vera. (Launch Gate for Jira)

## 1. Overview
- **Product Name:** `Vera.` (`Vera. — Launch Gate for Jira`)
- **Name Meaning:** From Latin *Veritas* (Verify, Version, Verdict).
- **One-Sentence Verb:** Turns live Confluence policy tables into a version-pinned launch gate in Jira that automatically flags Policy Drift when rules change.
- **Target Audience:** Digital Growth Teams (Marketing Ops, SEO/GEO Leads, Mobile/ASO Release Managers, Legal & Finance approvers, and digital agencies such as Mentarich LLC).
- **Hackathon Target:** Atlassian Codegeist 2026 ($120,000 pool, deadline Dec 22, 2026 12:00 PT / Dec 23 04:00 GMT+8).
  - **Primary Category:** Apps for Business Teams
  - **Bonus Track:** Best Agents (Rovo) ($1,500)
  - **Explicit Exclusion:** Do NOT submit or enable Atlassian Marketplace licensing/listing before judging ends (submitting for Marketplace listing disables the Forge installation link required by judges, and a submission can win at most 1 bonus prize).

## 2. Core Problem
Growth teams store launch policies in Confluence, but execute launches in Jira. Existing Marketplace checklists store static items, and Confluence approvals only approve pages. Neither stores the relationship `(Jira Issue, Confluence Policy Version)`. When Finance lowers a max discount cap or Legal bans an ad phrase in Confluence, previously cleared Jira launch tickets silently become non-compliant.

## 3. Core Features (Must-Have)
1. **Live Confluence Policy Table Compiler (Zero Hardcoded Rules)**
   - Reads real Confluence pages labeled `vera-policy` via Confluence REST API (`atlas_doc_format`).
   - Parses structured rule tables: `Rule ID | Field | Check | Limit | Severity | Owner | Rationale`.
   - Editing any value in Confluence immediately changes Jira audit verdicts on the next audit.
2. **Version-Pinned Clearance & Policy Drift Detection (Killer Feature)**
   - Pins each cleared Jira ticket to `{ policyPageId, pageVersion, rowSha256 }`.
   - Subscribes to `avi:confluence:updated:page` and `avi:confluence:snapshotted:page` triggers.
   - Computes row-level diffs between version `N` and `N-1`; automatically flips affected Jira issues from `CLEARED` to `DRIFTED` with the exact diff (`max_discount: 40 -> 30`).
3. **3 Built-In Industry Policy Packs (Seeded as Editable Confluence Pages)**
   - **Pack 1: Web, SEO & GEO Launch** (301 redirect map, canonical check, JSON-LD schema, `llms.txt` / GEO readiness, `noindex` guard, Core Web Vitals budget).
   - **Pack 2: Mobile App & ASO Release** (App Store/Play Store title & subtitle length caps, trial pricing in screenshots, Privacy Manifest & SDK inventory match, build approval lead time >= 48h).
   - **Pack 3: Ads, Marketing, Legal & Finance Gate** (prohibited claims e.g. "guaranteed", "clinically proven" without substantiation link, mandatory "Terms apply" disclaimer, max discount % cap, ad spend cap requiring Finance sign-off).
4. **One-Click Actions & Empty-Site Judge Proofing**
   - **1-Click Load Sample Workspace:** Creates 3 real editable Confluence pages labeled `vera-policy` in the first available Confluence space and seeds sample launch facts on the Jira issue so judges on a brand-new empty site can test end-to-end in 10 seconds.
   - **Create Fix Sub-tasks:** Uses Jira `createmeta` to create sub-tasks with ADF descriptions and deep links to exact Confluence clauses (falls back to linked Task or checklist comment if Sub-task is unavailable).
   - **Post Audit Receipt:** Posts a timestamped ADF audit comment with Confluence page versions and SHA-256 rule hashes.
5. **Rovo Agent (`Vera.`) + 4 Forge Actions**
   - Deterministic rule engine always decides verdicts; Rovo narrates, cites exact Confluence URLs/versions, answers portfolio questions ("Which launches are drifted or blocked?"), and executes interactive actions.
   - Jira UI MUST deliver 100% of core value even when Rovo is unavailable (Free Atlassian dev sites).

## 4. Target 4-Minute Demo Flow
- **0:00-0:20 (Hook):** Show Jira ticket `GROW-142` with green `CLEARED` badge (`Policy v1`). Click Re-audit after policy update -> flips red `DRIFTED` in 1.5s. ("This launch was approved nine days ago. The rule that approved it doesn't exist anymore.")
- **0:20-0:45 (Framing):** Explain 3 packs (Web/SEO/GEO, Mobile/ASO, Ads/Legal/Finance); checklists are snapshots, policies are moving targets.
- **0:45-1:45 (Audit & Citations):** Show 3 violations with exact Confluence clause links, page version, and drift diff.
- **1:45-2:15 (Jira State Change):** 1 click -> create fix sub-tasks + post audit receipt comment + update JQL entity property.
- **2:15-2:55 (Rovo Agent):** Ask Vera which launches are at risk this week -> grounded answer with Confluence links.
- **2:55-3:30 (Judge Self-Test):** Empty site -> 1-click Load Sample -> live edit a Confluence table number -> re-audit flips verdict ("Nothing here is hardcoded").
- **3:30-4:00 (Closing):** Zero external egress (Runs on Atlassian), least-privilege scopes, 3 clicks to install.

## 5. Constraints & Non-Goals
- **Budget:** $0 (no paid Forge LLMs, no external servers).
- **Trademark & Content Safety:** Never display third-party logos (Apple, Google, Meta) in UI or demo assets. Never claim "certifies legal compliance" (use "flags conflicts with your Confluence policies").
