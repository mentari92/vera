/**
 * In-memory stand-ins for Confluence, Jira, Forge KVS and the Forge queue.
 * They patch the real SDK objects (`@forge/api` asApp/asUser, the `kvs` instance and
 * `Queue.prototype.push`) so the production modules run unchanged in `node --test`.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const forgeApi = require('@forge/api');
const { kvs } = require('@forge/kvs');
const { Queue } = require('@forge/events');

const json = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
  json: async () => body
});

export function installFakeAtlassian() {
  const world = {
    kv: new Map(),
    queue: [],
    confluenceInstalled: true,
    spaces: [{ id: '1', key: 'MKT', name: 'Marketing', type: 'global' }],
    pages: new Map(), // id -> { id, title, spaceId, labels:Set, versions:[adfString] }
    issues: new Map([['GROW-1', { id: '10000', key: 'GROW-1', summary: 'Spring Sale launch', projectId: '10001', projectKey: 'GROW', subtask: false }]]),
    issueTypes: [
      { id: '10007', name: 'Task', subtask: false, hierarchyLevel: 0 },
      { id: '10008', name: 'Sub-task', subtask: true, hierarchyLevel: -1 }
    ],
    requiredFields: {},
    failCreate: false,
    created: [],
    comments: [],
    links: [],
    properties: new Map(),
    nextPageId: 500,
    nextIssue: 2,
    calls: []
  };

  /** Simulates a person editing a page in Confluence (new version). */
  world.editPage = (pageId, mutate) => {
    const page = world.pages.get(String(pageId));
    const adf = JSON.parse(page.versions[page.versions.length - 1]);
    mutate(adf);
    page.versions.push(JSON.stringify(adf));
    return page.versions.length;
  };

  const pageBody = (page, version) => ({
    id: page.id,
    title: page.title,
    spaceId: page.spaceId,
    version: { number: version, createdAt: '2026-12-14T00:00:00.000Z' },
    body: { atlas_doc_format: { value: page.versions[version - 1], representation: 'atlas_doc_format' } },
    _links: { webui: `/spaces/MKT/pages/${page.id}`, base: 'https://vera.example/wiki' }
  });

  function confluence(path, options = {}) {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    const url = new URL(path.value_, 'https://vera.example');
    world.calls.push(`C ${method} ${url.pathname}`);
    if (!world.confluenceInstalled) return json(403, { code: 403, message: 'The app is not installed on this instance' });
    const p = url.pathname;
    let m;
    if (p === '/wiki/api/v2/spaces') return json(200, { results: world.spaces });
    if (p === '/wiki/rest/api/content/search') {
      const results = [...world.pages.values()].filter((pg) => pg.labels.has('vera-policy')).map((pg) => ({ id: pg.id }));
      return json(200, { results });
    }
    if (p === '/wiki/api/v2/pages' && method === 'GET') {
      const found = [...world.pages.values()].find((pg) => pg.spaceId === url.searchParams.get('space-id') && pg.title === url.searchParams.get('title'));
      return json(200, { results: found ? [{ id: found.id, version: { number: found.versions.length } }] : [] });
    }
    if (p === '/wiki/api/v2/pages' && method === 'POST') {
      const id = String(world.nextPageId++);
      world.pages.set(id, { id, title: body.title, spaceId: body.spaceId, labels: new Set(), versions: [body.body.value] });
      return json(200, { id });
    }
    if ((m = p.match(/^\/wiki\/api\/v2\/pages\/(\d+)\/labels$/))) {
      const page = world.pages.get(m[1]);
      return json(200, { results: page ? [...page.labels].map((name) => ({ name })) : [] });
    }
    if ((m = p.match(/^\/wiki\/api\/v2\/pages\/(\d+)$/))) {
      const page = world.pages.get(m[1]);
      if (!page) return json(404, { message: 'not found' });
      if (method === 'PUT') {
        if (body.version.number !== page.versions.length + 1) return json(409, { message: 'version conflict' });
        page.versions.push(body.body.value);
        return json(200, { id: page.id });
      }
      const version = Number(url.searchParams.get('version')) || page.versions.length;
      return json(200, pageBody(page, version));
    }
    if ((m = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/label$/))) {
      body.forEach((l) => world.pages.get(m[1]).labels.add(l.name));
      return json(200, { results: body });
    }
    return json(404, { message: `unhandled ${method} ${p}` });
  }

  function jira(path, options = {}) {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    const url = new URL(path.value_, 'https://vera.example');
    const p = url.pathname;
    world.calls.push(`J ${method} ${p}`);
    let m;
    if (p === '/rest/api/3/serverInfo') return json(200, { baseUrl: 'https://vera.example' });
    if (p === '/rest/api/3/issue/bulkfetch') {
      const issues = body.issueIdsOrKeys.filter((k) => world.issues.has(k)).map((k) => ({ key: k, fields: { summary: world.issues.get(k).summary, status: { name: 'To Do' } } }));
      return json(200, { issues });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/createmeta\/(\w+)\/issuetypes\/(\d+)$/))) {
      return json(200, { fields: world.requiredFields[m[2]] || [{ fieldId: 'summary', required: true }, { fieldId: 'project', required: true }] });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/createmeta\/(\w+)\/issuetypes$/))) return json(200, { issueTypes: world.issueTypes });
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/properties\/(.+)$/))) {
      world.properties.set(`${m[1]}:${m[2]}`, body);
      return json(200, {});
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/comment$/))) {
      world.comments.push({ issueKey: m[1], body: body.body });
      return json(201, { id: String(world.comments.length) });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)$/))) {
      const issue = world.issues.get(m[1]);
      if (!issue) return json(404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] });
      return json(200, { id: issue.id, key: issue.key, fields: { summary: issue.summary, project: { id: issue.projectId, key: issue.projectKey }, issuetype: { subtask: issue.subtask }, status: { name: 'To Do' } } });
    }
    if (p === '/rest/api/3/issue' && method === 'POST') {
      if (world.failCreate) return json(400, { errors: { issuetype: 'not allowed' } });
      const key = `GROW-${world.nextIssue++}`;
      world.created.push({ key, fields: body.fields });
      return json(201, { key, id: key });
    }
    if (p === '/rest/api/3/issueLink') {
      world.links.push(body);
      return json(201, undefined);
    }
    return json(404, { message: `unhandled ${method} ${p}` });
  }

  const requester = { requestConfluence: async (path, options) => confluence(path, options), requestJira: async (path, options) => jira(path, options) };
  forgeApi.asApp = () => requester;
  forgeApi.asUser = () => requester;

  kvs.get = async (key) => (world.kv.has(key) ? structuredClone(world.kv.get(key)) : undefined);
  kvs.set = async (key, value) => void world.kv.set(key, structuredClone(value));
  kvs.delete = async (key) => void world.kv.delete(key);

  Queue.prototype.push = async function push(events) {
    world.queue.push(...(Array.isArray(events) ? events : [events]));
    return { jobId: `job-${world.queue.length}` };
  };

  return world;
}

/** Changes the Limit cell of a rule row inside an ADF document. */
export function setLimit(adf, ruleId, value) {
  const table = adf.content.find((n) => n.type === 'table');
  const row = table.content.find((r) => JSON.stringify(r).includes(`"${ruleId}"`));
  row.content[3].content = [{ type: 'paragraph', content: [{ type: 'text', text: value }] }];
}
