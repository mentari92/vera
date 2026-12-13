/**
 * Policy Drift pipeline.
 *
 * 1. `onPolicyPageEvent` is a Confluence product trigger (page updated / snapshotted).
 *    It only decides whether the page is a tracked policy and enqueues `{ pageId, version }`
 *    (never the page body, keeping payloads tiny).
 * 2. `onDriftJob` is the async queue consumer (up to 900s). It recompiles the page, diffs
 *    version N against N-1 and flips every launch cleared against a changed rule to DRIFTED.
 */
import { Queue } from '@forge/events';
import { getPolicyIndex, addToPolicyIndex } from './services/store.js';
import { pageHasLabel } from './services/confluence.js';
import { processPolicyChange } from './services/vera.js';
import { POLICY_LABEL } from './engine/sample-packs.js';

export const DRIFT_QUEUE = 'vera-drift-queue';
const queue = new Queue({ key: DRIFT_QUEUE });

export async function onPolicyPageEvent(event) {
  const content = event && event.content;
  const pageId = content && content.id ? String(content.id) : null;
  if (!pageId || (content.type && content.type !== 'page')) return;

  let tracked = (await getPolicyIndex()).includes(pageId);
  if (!tracked) {
    try {
      tracked = await pageHasLabel(pageId, POLICY_LABEL);
      if (tracked) await addToPolicyIndex([pageId]);
    } catch (error) {
      console.warn(`Label lookup failed for page ${pageId}`, error.message);
    }
  }
  if (!tracked) return;

  const version = content.version && content.version.number ? content.version.number : null;
  const { jobId } = await queue.push({ body: { pageId, version } });
  console.log(`Queued drift check for policy page ${pageId} v${version} (job ${jobId})`);
}

export async function onDriftJob(event) {
  const { pageId } = (event && event.body) || {};
  if (!pageId) return;
  const result = await processPolicyChange(pageId);
  console.log(`Drift check for page ${pageId} v${result.version}: ${result.drifted.length} launch(es) drifted`, result.drifted);
}
