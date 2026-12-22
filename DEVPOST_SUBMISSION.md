# Vera. Launch Gate for Jira

**Tagline:** Turns live Confluence policy tables into a version pinned launch gate in Jira that flags Policy Drift when rules change.

- **Category:** Apps for Business Teams
- **Bonus track:** Best Agents (Rovo agent `Vera.` with 4 Forge actions)
- **Built by:** Mentari Rahman, Mentarich LLC
- **Source code:** https://github.com/mentari92/vera (MIT)
- **Forge installation link:** https://developer.atlassian.com/console/install/31754d75-a777-4307-be2b-7287bea19719?signature=AYABeMxIQWK1lUi67hpep9IhQTsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB3bNq%2FZ4uOSjgnBT7nraMxAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJKpCtnOWuu49Zr1ogIBEIA7ZHuPwjLm%2BqP9V8R7fev0ilYiZLtxKIjtzskC5UCaDQN6znEbzLsxejL53qwaGI4AaziYXfXYky7E6AcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEsKzkrOGk6DvUKLjzDjR4YAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMxPPDUULm%2BSw9AsdxAgEQgDu5FtDbW%2BSnSLcpsIWk0B%2BACms4RgFSwPN9vtvnt7%2FbZF4kklAFpJOdB2g%2F%2BQYDZEs%2BdHxueVBhmHsz%2BAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAYL7PqnGKuArS8iIcuS%2FuycAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw6BcCl1557ji7xnbECARCAOzowPlf5eX9FsgJkRFYbhAmxSK87aGkKzJCrUL%2FL%2F3s0WE2Q%2FaZFM3lhCm7YlblR8dUo5lwlPq9i5rvFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAFTzz6BOnf1kNnUrOXreaKf%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJAXUKVtuTJytgc4ZFi2ttOXDQvU%2Ftl2ll7Pzsmru1GLk1yEUdPNqBlVfnc9%2BqJUjqUFjeuvKNKZKS2l%2B1OtGl8aQ4%3D&product=jira&product=confluence
- **Demo video:** https://youtu.be/UMsObVvKmYg
- **Version:** production 2.11.0

## Inspiration

At Mentarich we run launches for web, mobile and paid campaigns. The rules for those launches live in Confluence: the redirect checklist, the store listing limits, the discount cap Finance approved this quarter. The launches themselves live in Jira.

The gap between the two is where things go wrong. A ticket gets approved on Monday. On Wednesday Finance lowers the maximum discount from 40% to 30%. The ticket still says approved, and nobody connects the two events until the campaign is live.

Checklist apps copy the rules into Jira once, so they go stale. Confluence approvals approve a page, not a launch. Neither one stores the relationship we actually care about: this Jira issue was cleared against this exact version of this policy.

## What it does

Vera. reads Confluence pages labeled `vera-policy` and compiles their rule tables (`Rule ID | Field | Check | Limit | Severity | Owner | Rationale`) at audit time. A deterministic engine checks the launch facts on the Jira issue against those rules and returns `CLEARED`, `BLOCKED`, `NEEDS_DATA` or `DRIFTED`, with a Launch Confidence score.

When a launch is cleared, Vera. pins every rule to its page version and a SHA-256 hash of the row. If someone later edits a rule in Confluence, a product trigger puts the page on an async queue, the consumer diffs version N against N-1, and every launch cleared against the old row flips to `DRIFTED` with the exact change: `FIN-02: limit changed from 40 to 30 in Policy v2`.

From the issue panel a user can:

- see each conflict with the ticket value, the policy limit and a link to the exact Confluence page version
- create fix sub-tasks (Vera. checks `createmeta` first, then falls back to a linked Task or a checklist comment)
- post an audit receipt comment that lists page versions and rule hashes
- edit launch facts and choose which policy packs apply

The issue sidebar shows the verdict as a lozenge without opening anything. The Vera. Console lists tracked launches by verdict and the health of every policy page, including lint warnings for rows that could not be compiled. On the Confluence side, the **Vera. Policy Impact** byline item sits directly under every policy page title so Finance, Legal and SEO owners see the exact blast radius (every Jira launch pinned to that policy version) before and after editing a rule. The verdict is also an indexed entity property, so `veraState = "DRIFTED"` works in JQL.

Three editable policy packs come with the app: Web, SEO & GEO Launch; Mobile App & ASO Release; and Ads, Marketing, Legal & Finance Gate. On an empty site, one click creates them as real Confluence pages and fills the issue with demo facts.

The Rovo agent `Vera.` answers questions such as "Which launches are drifted or blocked?" and "Explain FIN-02". It never decides a verdict. It calls the same engine through four actions (`audit-launch`, `list-drifted`, `explain-rule`, `create-fix-subtasks`) and cites the page title, version and URL that the engine returns. The Jira UI does the whole job without Rovo, so teams on any Jira plan can use it.

The demo video shows the full end-to-end loop live: Jira Launch Gate + async Policy Drift, JQL `veraState = "DRIFTED"`, the redesigned zero-egress Forge Custom UI Vera. Console & Vera. Launch Gate, the live Rovo agent `Vera.` invoking `audit-launch` with Confluence v2 citations, and the bidirectional Confluence **Vera. Policy Impact** byline. All four Rovo actions and the Confluence byline are also covered end to end in the 48-test integration suite.

Vera. flags conflicts against your Confluence policies. It does not certify legal compliance.

## How we built it

Vera. is a single Forge app: Jira required, Confluence optional through `app.compatibility`. It combines zero-egress Forge Custom UI (designed in Pencil `vera.pen` with a warm espresso-earth, terracotta, ochre, and olive editorial palette, bundled locally with `esbuild` using system fonts and zero external CDNs) for the two hero Jira screens (`Vera. Launch Gate` issue panel with precision radial Launch Confidence gauge, color-coded domain pack coverage strip, data-driven visual Policy Threshold Scale bar, and cryptographic SHA-256 provenance chain; and `Vera. Console` executive command deck with portfolio telemetry KPIs, live bidirectional Confluence-to-Jira pipeline rail, and compact pinned-pack ledgers) with UI Kit (`@forge/react`) for the lightweight Jira issue context lozenge and the Confluence **Vera. Policy Impact** byline item (`confluence:contentBylineItem`); Forge KVS for compiled policies and clearances; Forge async events for drift re-audits; and `rovo:agent` with `action` modules for the agent.

Before writing features we ran a go or no go check. We deployed a minimal app to a fresh site and called Confluence from a function in the Jira app. Before the Confluence half was installed, calls returned 403 "The app is not installed on this instance". After `forge install --product confluence`, the same calls returned 200. That confirmed the direct path. We still kept a fallback: every compiled policy is stored in KVS, so if Confluence is unreachable the audit runs on the cached copy and the panel says so.

The engine is plain JavaScript with no side effects. The ADF compiler, the evaluator and the drift detector are covered by 48 `node --test` tests, including an in-memory fake of Confluence, Jira, KVS and the queue that runs the real trigger, consumer, Confluence Policy Impact byline and Rovo action code end to end.

The app has no external egress and no remote back end, and Forge reports production v2.11.0 as eligible for Runs on Atlassian.

## Challenges we ran into

Confluence product events do not support the `ignoreSelf` filter, so the trigger has to decide cheaply whether a page matters. It checks the KVS policy index first and only then asks Confluence for the page labels.

A drift event alone is not enough for a useful screen. The first version flipped the badge to `DRIFTED` but still showed the old, passing findings. Now the consumer re-evaluates the stored facts against the new rules while keeping the pins on the old version, so the panel shows exactly which conflict the policy change caused.

UI Kit renders through an async bridge. Controlled text inputs dropped characters when someone typed quickly, so the facts editor uses uncontrolled inputs.

## Accomplishments that we're proud of

- Nothing in an audit is hardcoded. Change a number in Confluence and the next verdict changes.
- A blank fact is reported as "Not assessed". The app never shows a green result it did not earn.
- The full bidirectional loop works on a live site: Confluence edit, trigger, queue, consumer, `DRIFTED` badge, Confluence `Vera. Policy Impact` blast-radius byline, live Rovo agent `Vera.` citing Confluence v2, JQL result, fix sub-tasks and SHA-256 audit receipt.

## What we learned

Policy text and launch work have different lifecycles. Storing the relation between an issue and a policy version is a small data model change, and it answers a question teams usually cannot answer today: which approvals were based on a rule that no longer exists?

## What's next for Vera.

- Per project default packs, so a mobile project only applies the mobile pack
- Conditional rules (for example, a substantiation link only when a claim term appears)
- Automated Slack and email alerts when a policy edit flips a launch to `DRIFTED`

## Built with

Atlassian Forge, Forge Custom UI, Forge UI Kit, Forge KVS, Forge async events, Rovo agents and actions, Jira Cloud REST API v3, Confluence Cloud REST API v2, React, esbuild, JavaScript, Node.js test runner.

## Try it out

1. Install Vera. on a Jira site that also has Confluence, and add it to Confluence when prompted.
2. Open any issue, add the Vera. Launch Gate panel and click **Load Sample Workspace**.
3. Edit the `FIN-02` limit in the Ads, Marketing, Legal & Finance Gate page from 40 to 30 and reload the issue.

Source code (MIT): https://github.com/mentari92/vera
