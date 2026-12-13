/**
 * Jira REST wrapper.
 *
 * UI resolvers and Rovo actions act asUser(), so Jira enforces the clicking user's own
 * permissions for reading issues, commenting and creating sub-tasks. The async drift
 * consumer has no user, so it updates the issue entity property asApp().
 */
import api, { route } from '@forge/api';

export const ENTITY_PROPERTY_KEY = 'vera-launch-gate';

export class JiraError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'JiraError';
    this.status = status;
    this.body = body;
  }
}

const requester = (actor) => (actor === 'app' ? api.asApp() : api.asUser());

async function request(path, { method = 'GET', body, actor = 'user' } = {}) {
  const options = { method, headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await requester(actor).requestJira(path, options);
  const raw = await res.text();
  if (!res.ok) throw new JiraError(`Jira ${method} failed with ${res.status}: ${raw.slice(0, 400)}`, res.status, raw);
  return raw ? JSON.parse(raw) : {};
}

/** Reads the issue as the user. Doubles as the permission check: users only see issues they can browse. */
export async function getIssue(issueKey, actor = 'user') {
  const issue = await request(route`/rest/api/3/issue/${issueKey}?fields=summary,project,issuetype,parent,status`, { actor });
  return {
    id: issue.id,
    key: issue.key,
    summary: issue.fields.summary,
    projectId: issue.fields.project.id,
    projectKey: issue.fields.project.key,
    isSubtask: Boolean(issue.fields.issuetype && issue.fields.issuetype.subtask),
    status: issue.fields.status && issue.fields.status.name
  };
}

/** Fetches summaries for many issues at once; issues the user cannot see are silently dropped. */
export async function bulkFetchIssues(issueKeys, actor = 'user') {
  if (issueKeys.length === 0) return [];
  const results = [];
  for (let i = 0; i < issueKeys.length; i += 100) {
    const data = await request(route`/rest/api/3/issue/bulkfetch`, {
      method: 'POST',
      actor,
      body: { issueIdsOrKeys: issueKeys.slice(i, i + 100), fields: ['summary', 'status'] }
    });
    for (const issue of data.issues || []) {
      results.push({ key: issue.key, summary: issue.fields.summary, status: issue.fields.status && issue.fields.status.name });
    }
  }
  return results;
}

/** Writes the JQL-searchable entity property (indexed by the jira:entityProperty module). */
export function setLaunchProperty(issueKey, value, actor = 'user') {
  return request(route`/rest/api/3/issue/${issueKey}/properties/${ENTITY_PROPERTY_KEY}`, { method: 'PUT', actor, body: value });
}

export function addComment(issueKey, adf, actor = 'user') {
  return request(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', actor, body: { body: adf } });
}

/** Issue types the user can create in a project (new paginated createmeta API). */
export async function getCreatableIssueTypes(projectKey) {
  const data = await request(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
  return data.issueTypes || data.values || [];
}

/** Required fields for an issue type that Vera. cannot fill and that have no default value. */
export async function getBlockingRequiredFields(projectKey, issueTypeId) {
  const data = await request(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${issueTypeId}?maxResults=200`);
  const fields = data.fields || data.values || [];
  const handled = new Set(['summary', 'project', 'issuetype', 'parent', 'description', 'reporter', 'labels']);
  return fields.filter((f) => f.required && !f.hasDefaultValue && !handled.has(f.fieldId || f.key)).map((f) => f.name || f.fieldId);
}

export function createIssue(fields) {
  return request(route`/rest/api/3/issue`, { method: 'POST', body: { fields } });
}

/** Links two issues with the standard "Relates" link type. */
export function linkIssues(inwardKey, outwardKey) {
  return request(route`/rest/api/3/issueLink`, {
    method: 'POST',
    body: { type: { name: 'Relates' }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } }
  });
}
