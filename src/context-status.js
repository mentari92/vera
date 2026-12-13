/**
 * Dynamic properties handler for jira:issueContext.
 * Jira calls it while the panel is collapsed and shows the returned lozenge next to the
 * "Vera. Launch Gate" label, so the verdict is visible without expanding anything.
 */
import { getClearance } from './services/store.js';

const LOZENGE = {
  CLEARED: { label: 'Cleared', type: 'success' },
  BLOCKED: { label: 'Blocked', type: 'removed' },
  DRIFTED: { label: 'Drifted', type: 'moved' },
  NEEDS_DATA: { label: 'Needs data', type: 'default' }
};

export async function contextStatus(payload) {
  const issueKey = payload && payload.extension && payload.extension.issue && payload.extension.issue.key;
  const clearance = issueKey ? await getClearance(issueKey) : null;
  const value = clearance ? LOZENGE[clearance.verdict] || { label: clearance.verdict, type: 'default' } : { label: 'Not audited', type: 'default' };
  return { status: { type: 'lozenge', value } };
}
