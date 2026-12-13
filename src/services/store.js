/**
 * Forge Key-Value Storage access. All keys follow the schema in docs/ARCHITECTURE.md:
 *   policy:index                 -> string[] of tracked Confluence page IDs
 *   policy:compiled:{pageId}     -> compiled policy (rules, version, lint warnings, last change)
 *   launch:facts:{issueKey}      -> { values, packs, updatedAt, updatedBy }
 *   launch:clearance:{issueKey}  -> latest audit / clearance record
 *   launch:index                 -> string[] of audited issue keys
 *
 * KVS is only reachable from backend functions (resolvers, triggers, consumers, actions).
 */
import { kvs } from '@forge/kvs';

const KEYS = {
  policyIndex: 'policy:index',
  compiled: (pageId) => `policy:compiled:${pageId}`,
  facts: (issueKey) => `launch:facts:${issueKey}`,
  clearance: (issueKey) => `launch:clearance:${issueKey}`,
  launchIndex: 'launch:index'
};

/** Appends values to a stored list without duplicates. Returns the new list. */
async function addToList(key, values) {
  const list = (await kvs.get(key)) || [];
  const merged = [...new Set([...list, ...values.map(String)])];
  if (merged.length !== list.length) await kvs.set(key, merged);
  return merged;
}

export const getPolicyIndex = async () => (await kvs.get(KEYS.policyIndex)) || [];
export const addToPolicyIndex = (pageIds) => addToList(KEYS.policyIndex, pageIds);
export async function removeFromPolicyIndex(pageId) {
  const list = await getPolicyIndex();
  await kvs.set(KEYS.policyIndex, list.filter((id) => id !== String(pageId)));
  await kvs.delete(KEYS.compiled(pageId));
}

export const getCompiled = (pageId) => kvs.get(KEYS.compiled(pageId));
export const setCompiled = (pageId, compiled) => kvs.set(KEYS.compiled(pageId), compiled);

export const getFacts = async (issueKey) => (await kvs.get(KEYS.facts(issueKey))) || { values: {}, packs: null };
export const setFacts = (issueKey, facts) => kvs.set(KEYS.facts(issueKey), facts);

export const getClearance = (issueKey) => kvs.get(KEYS.clearance(issueKey));
export const setClearance = (issueKey, clearance) => kvs.set(KEYS.clearance(issueKey), clearance);

export const getLaunchIndex = async () => (await kvs.get(KEYS.launchIndex)) || [];
export const addToLaunchIndex = (issueKey) => addToList(KEYS.launchIndex, [issueKey]);
