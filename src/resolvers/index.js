/**
 * UI Kit resolvers for the issue panel, issue context badge and the Vera. Console.
 *
 * The issue key always comes from the Forge invocation context (the issue the user is
 * looking at), never from the client payload, so one issue's panel cannot act on another.
 * Every resolver returns `{ error }` instead of throwing, so the UI can show a clean
 * SectionMessage rather than a generic Forge error.
 */
import Resolver from '@forge/resolver';
import * as vera from '../services/vera.js';
import { getClearance } from '../services/store.js';

const resolver = new Resolver();

/** Reads the issue key from the module context (jira:issuePanel / jira:issueContext). */
function issueKeyFrom(req) {
  const issue = req.context && req.context.extension && req.context.extension.issue;
  if (!issue || !issue.key) throw new vera.VeraError('This action only works from a Jira issue.');
  return issue.key;
}

/** Reads the Confluence page ID from the module context (confluence:contentBylineItem). */
function pageIdFrom(req) {
  const content = req.context && req.context.extension && req.context.extension.content;
  if (!content || !content.id) throw new vera.VeraError('This action only works from a Confluence page.');
  return String(content.id);
}

/** Wraps a handler so expected errors become `{ error: message }` and unexpected ones are logged. */
const safe = (handler) => async (req) => {
  try {
    return await handler(req);
  } catch (error) {
    if (!(error instanceof vera.VeraError)) console.error('Vera. resolver failed', error);
    return { error: error.message || 'Something went wrong. Check the app logs for details.' };
  }
};

resolver.define('getIssueState', safe((req) => vera.getIssueState(issueKeyFrom(req))));

resolver.define('runAudit', safe(async (req) => ({ clearance: await vera.runAudit(issueKeyFrom(req)) })));

resolver.define(
  'saveFacts',
  safe(async (req) => {
    const { values, packs } = req.payload || {};
    const clearance = await vera.saveFactsAndAudit(issueKeyFrom(req), values || {}, packs);
    return { clearance };
  })
);

resolver.define('loadSampleWorkspace', safe((req) => vera.loadSampleWorkspace({ issueKey: issueKeyFrom(req) })));

resolver.define('createFixTasks', safe((req) => vera.createFixTasks(issueKeyFrom(req))));

resolver.define('postReceipt', safe((req) => vera.postReceipt(issueKeyFrom(req), req.context.accountId)));

/** Cheap badge data for jira:issueContext: reads KVS only, no Confluence round trips. */
resolver.define(
  'getBadge',
  safe(async (req) => {
    const clearance = await getClearance(issueKeyFrom(req));
    if (!clearance) return { verdict: null };
    return {
      verdict: clearance.verdict,
      score: clearance.score,
      conflicts: clearance.counts ? clearance.counts.conflicts : 0,
      notAssessed: clearance.counts ? clearance.counts.notAssessed : 0,
      policies: (clearance.policies || []).map((p) => ({ title: p.title, version: p.version })),
      driftCount: (clearance.driftDiffs || []).length,
      auditedAt: clearance.auditedAt
    };
  })
);

resolver.define('getConsoleState', safe(() => vera.getConsoleState()));

resolver.define(
  'seedSamples',
  safe((req) => {
    const { spaceId, reset } = req.payload || {};
    return vera.loadSampleWorkspace({ spaceId, resetContent: Boolean(reset) });
  })
);

resolver.define('getPolicyImpact', safe((req) => vera.getPolicyImpact(pageIdFrom(req))));

resolver.define(
  'refreshPolicyImpact',
  safe(async (req) => {
    const pageId = pageIdFrom(req);
    const recheck = await vera.processPolicyChange(pageId);
    const impact = await vera.getPolicyImpact(pageId);
    return { ...impact, recheck };
  })
);

export const handler = resolver.getDefinitions();
