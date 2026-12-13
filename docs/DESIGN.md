# DESIGN & UI/UX SPEC: Vera.

## 1. Design Philosophy
`Vera.` must look and feel like a polished v1.2 Atlassian Marketplace product, not a developer prototype:
- **Native Atlassian Forge UI Kit (`@forge/react`):** Consistent spacing, crisp Lozenge status badges, SectionMessages, DynamicTables, and clean Forms that automatically respect Jira Light and Dark themes.
- **One Screen, Zero Clutter:** Surface the verdict and actionable conflicts first. Never bury the core value behind tabs or nested modals.
- **Verifiability First:** Every finding displays the exact `Rule ID`, offending value, policy limit, and a clickable link directly to the source Confluence page and version number.
- **Anti-AI-Slop Rules:** No generic marketing buzzwords, no decorative emojis, no em-dashes in UI copy, no third-party brand logos (Apple, Google, Meta).

## 2. Status Visual Language (Atlassian Lozenge Appearances)
- `CLEARED` -> `appearance="success"` (Green)
- `BLOCKED` -> `appearance="removed"` (Red)
- `DRIFTED` -> `appearance="moved"` (Amber/Orange, highlighted with `SectionMessage appearance="warning"` showing the exact rule diff)
- `NOT_ASSESSED` / `NEEDS_DATA` -> `appearance="default"` (Neutral Gray)

## 3. Surface Layouts

### A. `jira:issueContext` (Always-Visible Glance Badge)
- Displays immediately on the right sidebar of every Jira issue without needing a click:
  - Status Lozenge (`CLEARED`, `DRIFTED`, `BLOCKED`, or `NOT AUDITED`)
  - Compact count (e.g., `3 conflicts` or `Policy v2`)

### B. `jira:issuePanel` (Main Launch Gate Surface)
1. **Header Bar:** Verdict Lozenge + Launch Confidence Score (`0-100`) + Pinned Policy Version tag (`Confluence v2`) + Primary action button **`Run Audit`** / **`Re-audit`**.
2. **Drift Alert Banner (Conditional):** Shown only when `verdict === "DRIFTED"`. Displays exact rule diff (`FIN-02: max_discount changed from 40 to 30 in Policy v2`) with a direct link to the updated Confluence page.
3. **Findings Table / List:**
   - Columns: `Severity` | `Rule ID & Finding` | `Source Policy (Clickable Link + Version)` | `Owner`
   - Each row shows concrete evidence (e.g., `Ticket: 40% vs Policy Limit: 30%`).
4. **Action Bar:**
   - **`Create Fix Sub-tasks`** (creates sub-tasks for open findings)
   - **`Post Audit Receipt`** (writes timestamped ADF comment with SHA-256 rule hashes)
   - **`Ask Vera in Rovo`** (shown ONLY when Rovo is enabled; hidden gracefully on Free sites)
5. **Collapsible Launch Facts Editor:**
   - Clean structured form for the 3 packs (Web/SEO/GEO URLs & flags, Mobile/ASO title/SDK/lead-time, Ads/Legal/Finance copy, discount %, ad spend $) with **`Save & Audit`** button.
6. **Empty / Onboarding State (Critical for Judges):**
   - If Confluence has no `vera-policy` pages yet, show a clean `SectionMessage` explaining Setup status (`Jira ✓ · Confluence Policies 0`) with a prominent **`Load Sample Workspace (3 Policy Packs + Demo Facts)`** button.

### C. `jira:globalPage` (Vera. Console)
1. **Setup Health Strip:** `Jira Connected ✓` | `Confluence Connected ✓ / ✗` | `Tracked Policies (N)` | `Drifted Launches (N)`.
2. **Tracked Launches Table:** Issue Key (clickable), Title, Verdict Lozenge, Score, Pinned Policy Version, Last Audited. Filterable by `All`, `Drifted`, `Blocked`, `Cleared`.
3. **Connected Confluence Policies Table:** Page Title (clickable), Version, Compiled Rules Count, Lint Status (`Valid` / `Needs Fix`), Last Synced.
4. **Quick Sample Seeder:** Button to create/re-seed the 3 Confluence policy packs into a chosen Confluence space.

## 4. Copy & Honesty Guidelines
- Always state: `"Flags conflicts against your Confluence policies"` (never `"Certifies legal compliance"`).
- Always show `"Not Assessed"` when a launch fact is blank, never a false green checkmark.
- Include a subtle footer note on Rovo surfaces: `"Vera Launch Gate works on any Jira plan; Rovo Agent requires Standard+."`
