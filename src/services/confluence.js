/**
 * Confluence REST wrapper used by the Jira-hosted functions.
 *
 * Phase 0 result (see OVERNIGHT_REPORT.md): with `app.compatibility.confluence.required: false`
 * and the app installed into Confluence, `api.asApp().requestConfluence` works directly
 * from Jira functions (Path A). Reads use asApp() because policy pages are shared,
 * organisation-wide reference data and the async consumer has no user context.
 * Page creation and edits from the UI use asUser() so Confluence enforces the clicking
 * user's own space permissions; asApp() is only used as a fallback when the user has not
 * granted Confluence consent yet.
 */
import api, { route } from '@forge/api';

export class ConfluenceError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'ConfluenceError';
    this.status = status;
    this.body = body;
  }
}

const requester = (actor) => (actor === 'user' ? api.asUser() : api.asApp());

/** Performs a request and returns parsed JSON, throwing ConfluenceError on non-2xx responses. */
async function request(path, { method = 'GET', body, actor = 'app' } = {}) {
  const options = { method, headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await requester(actor).requestConfluence(path, options);
  const raw = await res.text();
  if (!res.ok) {
    throw new ConfluenceError(`Confluence ${method} failed with ${res.status}: ${raw.slice(0, 300)}`, res.status, raw);
  }
  return raw ? JSON.parse(raw) : {};
}

/**
 * Runs a write as the current user, and falls back to the app identity only when the
 * user context is unavailable or has not consented to Confluence access yet.
 */
async function writeAsUserThenApp(makeCall) {
  try {
    return await makeCall('user');
  } catch (error) {
    const consentMissing = !error.status || error.status === 401;
    if (!consentMissing) throw error;
    console.warn('Confluence asUser write unavailable, retrying asApp:', error.message);
    return makeCall('app');
  }
}

/** Base URL of the Confluence site ("https://site.atlassian.net/wiki"), cached per invocation. */
let cachedBase = null;
export async function getWikiBase() {
  if (cachedBase) return cachedBase;
  const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
  const info = await res.json();
  cachedBase = `${String(info.baseUrl || '').replace(/\/$/, '')}/wiki`;
  return cachedBase;
}

/** Link to the exact page version, used for clause citations. */
export const versionUrl = (base, pageId, version) => `${base}/pages/viewpage.action?pageId=${pageId}&pageVersion=${version}`;

/**
 * Fetches a page with its ADF body. Pass `version` to fetch a historical version (N-1 diffs).
 * @returns {{ id, title, version, spaceId, url, versionUrl, adf }}
 */
export async function getPage(pageId, version) {
  const path = version
    ? route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format&version=${version}`
    : route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`;
  const page = await request(path);
  const base = (page._links && page._links.base) || (await getWikiBase());
  const number = page.version && page.version.number;
  return {
    id: String(page.id),
    title: page.title,
    version: number,
    spaceId: page.spaceId,
    updatedAt: page.version && page.version.createdAt,
    url: page._links && page._links.webui ? `${base}${page._links.webui}` : versionUrl(base, page.id, number),
    versionUrl: versionUrl(base, page.id, number),
    adf: page.body && page.body.atlas_doc_format ? page.body.atlas_doc_format.value : null
  };
}

/** CQL search for pages carrying the policy label. Search indexing can lag a few seconds after seeding. */
export async function searchLabeledPageIds(label) {
  const cql = `label = "${label}" and type = page`;
  const data = await request(route`/wiki/rest/api/content/search?cql=${cql}&limit=50`);
  return (data.results || []).map((r) => String(r.id));
}

/** True when the page currently carries the label. */
export async function pageHasLabel(pageId, label) {
  const data = await request(route`/wiki/api/v2/pages/${pageId}/labels?limit=100`);
  return (data.results || []).some((l) => l.name === label);
}

/** Lists current spaces, global spaces first, so the seeder can pick "the first available space". */
export async function listSpaces() {
  const data = await request(route`/wiki/api/v2/spaces?limit=50&status=current`);
  const spaces = (data.results || []).map((s) => ({ id: String(s.id), key: s.key, name: s.name, type: s.type }));
  return spaces.sort((a, b) => (a.type === 'global' ? 0 : 1) - (b.type === 'global' ? 0 : 1));
}

/** Finds a current page by exact title in a space. */
export async function findPageByTitle(spaceId, title) {
  const data = await request(route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&status=current&limit=1`);
  const page = (data.results || [])[0];
  return page ? { id: String(page.id), version: page.version && page.version.number } : null;
}

/** Creates a page with an ADF body. */
export function createPage(spaceId, title, adf) {
  return writeAsUserThenApp((actor) =>
    request(route`/wiki/api/v2/pages`, {
      method: 'POST',
      actor,
      body: { spaceId, status: 'current', title, body: { representation: 'atlas_doc_format', value: JSON.stringify(adf) } }
    })
  );
}

/** Replaces a page body, creating version N+1. */
export function updatePage(pageId, title, adf, currentVersion, message) {
  return writeAsUserThenApp((actor) =>
    request(route`/wiki/api/v2/pages/${pageId}`, {
      method: 'PUT',
      actor,
      body: {
        id: pageId,
        status: 'current',
        title,
        body: { representation: 'atlas_doc_format', value: JSON.stringify(adf) },
        version: { number: currentVersion + 1, message }
      }
    })
  );
}

/** Adds a global label to a page (idempotent on the Confluence side). */
export function addLabel(pageId, label) {
  return writeAsUserThenApp((actor) =>
    request(route`/wiki/rest/api/content/${pageId}/label`, { method: 'POST', actor, body: [{ prefix: 'global', name: label }] })
  );
}

/**
 * Connection check for the Setup strip. A 403 "app is not installed" means the optional
 * Confluence half of the app has not been installed on this site yet.
 */
export async function checkConnection() {
  try {
    await request(route`/wiki/api/v2/spaces?limit=1`);
    return { connected: true };
  } catch (error) {
    const notInstalled = error.status === 403 && /not installed/i.test(error.body || '');
    return {
      connected: false,
      status: error.status || null,
      reason: notInstalled
        ? 'Vera. is not installed in Confluence on this site yet. Install the Confluence part of the app to read policy pages.'
        : `Confluence request failed (${error.status || error.message}).`
    };
  }
}
