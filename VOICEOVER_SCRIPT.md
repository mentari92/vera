# Vera. demo voiceover (about 3 minutes 30 seconds)

For recording with your own voice. Spoken lines are plain paragraphs. Screen actions are in [brackets]. Pace target: about 140 words per minute, which puts the spoken text at roughly 3 minutes 20 seconds plus pauses.

## Before you record

- Use the production app only (the development install was removed, so each issue now shows one "Vera. Launch Gate" panel).
- Current live state: `GROW-1` is **Cleared**, Launch Confidence **100/100**, tags **Ads policy v7 · Mobile policy v2 · Web policy v2**. FIN-02 in the Ads page has Limit **40**.
- After your edit, the Ads page becomes **v8** and the panel will say `FIN-02: limit changed from 40 to 30 in Policy v8`, score **91/100**, finding `Ticket: 35 vs Policy limit: max 30.`
- Open three browser tabs first: Jira `GROW-1`, the Confluence page "Vera. Policy: Ads, Marketing, Legal & Finance Gate" (already in edit mode is fine), and Jira filters (Filters, then Search work items, switched to JQL).
- GROW-1 is clean: no sub-tasks and no comments. The overnight test sub-task GROW-3 and the old DRIFTED receipt were deleted, so the sub-task and receipt you create on camera are the only ones on screen.
- Every Confluence edit adds a page version. The Ads page is at v7 after the screenshot session on 2026-12-19 (v6 was the temporary 30, v7 restored 40). If you rehearse an edit first, add 2 to every version number in this script.
- After recording, reset with Vera. Console, "Reset sample values", then "Re-audit" on GROW-1 so the site is Cleared again for judges.

## Script

**[0:00 to 0:20] Jira, GROW-1, Vera. Launch Gate panel showing Cleared 100/100**

This is a real launch ticket: a spring sale with a landing page, an app update, and a paid campaign. Vera. has cleared it. Green, 100 out of 100, checked against three policy pages that live in Confluence.

Now watch what happens when one of those policies changes.

**[0:20 to 0:45] Switch to the Confluence tab. Point at the table, then change FIN-02 Limit from 40 to 30. Publish.]**

Our teams write launch rules in Confluence, not in Jira. This is the Finance and Legal policy. Every row is a rule: an ID, the launch fact it checks, the check, the limit, who owns it.

Finance just lowered the maximum discount from 40 percent to 30. I change one cell and publish. That is the only thing I touch.

**[0:45 to 1:15] Back to Jira. Wait about five seconds, reload GROW-1. The panel shows Drifted, 91/100, the amber Policy Drift banner, and the FIN-02 conflict row.]**

A few seconds later, the same ticket says Drifted.

Vera. caught the edit in Confluence, compared version 8 of the page with the version this launch was cleared against, and found the exact row that changed. FIN-02: limit changed from 40 to 30.

The ticket offers 35 percent. That was fine on Monday. Under today's rule it is a conflict, and the link takes you straight to the page version that says so.

**[1:15 to 1:40] Point at the findings table and the "Show 17 passing rules" button.]**

Nothing here is hardcoded. Vera. reads the tables at audit time and runs a deterministic check, so the same rules and the same facts always give the same answer. If a fact is blank, Vera. says "Not assessed". It never shows a green result it did not earn.

**[1:40 to 2:10] Click "Create Fix Sub-tasks (1)". Show the success message and the new sub-task in the Subtasks list. Then click "Post Audit Receipt" and scroll to the comment.]**

One click turns the conflict into work. Vera. creates a fix sub-task with the evidence and a link to the exact clause, and it never creates the same task twice.

Then I post an audit receipt. It is a normal Jira comment with the verdict, the time, the Confluence page versions, and a SHA-256 hash of every rule row. Months from now, anyone can see exactly which policy text this decision was based on.

**[2:10 to 2:35] Switch to the JQL tab. Type `veraState = "DRIFTED"` and run it. GROW-1 appears.]**

Because the verdict is stored on the issue, it is searchable. veraState equals DRIFTED gives me every launch that was approved under a rule that no longer exists. You can put that on a dashboard or use it in an automation.

**[2:35 to 3:05] Open Apps, then Vera. Console. Show the health strip, the Drifted filter, and the policies table with "FIN-02: limit changed from 40 to 30 in Policy v8".]**

The Vera. Console gives the whole picture. Jira and Confluence are connected, three policies are tracked, one launch has drifted. Each policy shows its version, how many rules it compiled, whether the table is valid, and the latest change.

On an empty site, one button creates the three sample policy packs as real, editable Confluence pages: web and SEO launches, mobile releases, and ads, legal and finance.

**[3:05 to 3:30] Stay on the Console, or show the manifest briefly.]**

Vera. also ships a Rovo agent with four actions. It can audit a launch, list drifted launches, explain a rule, and create fix tasks. The engine still makes every decision, and the agent cites the exact page and version. Everything you just saw works without Rovo, on any Jira plan.

It runs entirely on Atlassian, with no outside servers. Vera. flags conflicts against your own Confluence policies. Checklists are snapshots. Policies keep moving. Vera. keeps the two connected.

## Words to stress

- "Drifted" and "version 8": the moment of the demo.
- "35 percent" and "30": the concrete conflict.
- "never shows a green result it did not earn": the honesty point.

## After recording

1. Vera. Console, click "Reset sample values" (FIN-02 goes back to 40 as a new page version).
2. Open GROW-1 and click "Re-audit". It should show Cleared, 100/100.
