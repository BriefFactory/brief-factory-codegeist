// Product API adapters. Everything is injected (requesters and the route tag), so the same code runs
// inside Forge and inside the offline tests with a fake Atlassian site.
import { adfToBlocks, storageToBlocks } from '../core/text.js';
import { findIssueKeys, isOwnBrief } from '../core/evidence.js';

const ISSUE_FIELDS = 'summary,status,assignee,reporter,priority,duedate,created,updated,description,issuelinks,comment';
const MAX_PAGES = 3;

/** Pull the product's own explanation out of an error response. */
async function reason(res) {
  if (res.__why !== undefined) return res.__why;
  try {
    const body = await res.json();
    const e = body?.errors?.[0];
    const msg = (typeof e === 'string' ? e : e?.title || e?.message || e?.detail) || body?.message || (body?.errorMessages || [])[0];
    res.__why = msg ? String(msg).slice(0, 300) : '';
  } catch {
    res.__why = '';
  }
  return res.__why;
}

async function json(res, what) {
  if (!res.ok) {
    const why = await reason(res);
    const err = new Error(`${what} failed with status ${res.status}${why ? `: ${why}` : ''}`);
    err.status = res.status;
    err.reason = why;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

/**
 * client = {
 *   route,                         // the @forge/api route tag
 *   jira:        { user, app },    // (route, init) => Response, as the user and as the app
 *   confluence:  { user, app },
 *   accountId,                     // the person asking, from the Forge context (never from inputs)
 *   site,                          // https://your-site.atlassian.net
 * }
 */
/** Title for the web link on the issue. The page title usually starts with "Sourced brief:" already, so do not add it twice. */
export function linkTitle(title) {
  const t = String(title || '').trim();
  return /^sourced brief\b/i.test(t) ? t : `Sourced brief: ${t}`;
}

export function makeAtlassian(client) {
  const { route } = client;

  /**
   * Call Confluence as the user. Only when the caller has already confirmed the user's permission
   * (appAllowed) may it fall back to the app's own access, which is what a Jira module needs.
   */
  async function confluence(path, init, { appAllowed = false } = {}) {
    let res = null;
    try {
      res = await client.confluence.user(path, init);
      if (res.ok || ![401, 403].includes(res.status)) return res;
    } catch (e) {
      if (!appAllowed || !client.confluence.app) throw e;
    }
    if (!appAllowed || !client.confluence.app) return res;
    return client.confluence.app(path, init);
  }

  async function userCan(pageId, operation = 'read') {
    if (!client.accountId || !client.confluence.app) return false;
    try {
      const res = await client.confluence.app(route`/wiki/rest/api/content/${pageId}/permission/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ subject: { type: 'user', identifier: client.accountId }, operation }),
      });
      if (!res.ok) return false;
      const body = await res.json();
      return body.hasPermission === true;
    } catch {
      return false; // fail closed: a page we cannot check is never shown
    }
  }

  async function getIssue(key) {
    const res = await client.jira.user(route`/rest/api/3/issue/${key}?fields=${ISSUE_FIELDS}&expand=changelog`, { headers: { Accept: 'application/json' } });
    return json(res, `Reading ${key}`);
  }

  async function getPage(pageId, { checkAccess = false } = {}) {
    if (checkAccess && !(await userCan(pageId, 'read'))) return null;
    const res = await confluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`, { headers: { Accept: 'application/json' } }, { appAllowed: checkAccess });
    if (res.status === 404) return null;
    const page = await json(res, `Reading page ${pageId}`);
    let adf = null;
    try { adf = JSON.parse(page.body?.atlas_doc_format?.value || 'null'); } catch { adf = null; }
    const blocks = adf ? adfToBlocks(adf) : storageToBlocks(page.body?.storage?.value);
    let lastUpdatedBy = null;
    if (page.version?.authorId) {
      try {
        const u = await confluence(route`/wiki/rest/api/user?accountId=${page.version.authorId}`, { headers: { Accept: 'application/json' } }, { appAllowed: checkAccess });
        if (u.ok) lastUpdatedBy = (await u.json()).displayName || null;
      } catch { /* the name is optional */ }
    }
    return {
      id: String(page.id),
      title: page.title,
      url: `${client.site}/wiki${page._links?.webui || `/pages/viewpage.action?pageId=${page.id}`}`,
      spaceId: page.spaceId,
      lastUpdated: page.version?.createdAt || page.createdAt || null,
      lastUpdatedBy,
      blocks,
    };
  }

  /** Confluence pages tied to an issue: remote links first, then pages that mention the key. */
  async function relatedPageIds(key) {
    const ids = [];
    try {
      const res = await client.jira.user(route`/rest/api/3/issue/${key}/remotelink`, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        for (const rl of await res.json()) {
          if (String(rl.globalId || '').startsWith('brief-factory-')) continue; // our own published briefs
          const url = rl.object?.url || '';
          const m = /pageId=(\d+)/.exec(url) || /\/pages\/(\d+)/.exec(url);
          if (m) ids.push(m[1]);
        }
      }
    } catch { /* remote links are optional */ }
    try {
      const cql = `type = page AND text ~ "${key}" AND title !~ "Sourced brief" ORDER BY lastmodified DESC`;
      const res = await confluence(route`/wiki/rest/api/search?cql=${cql}&limit=${MAX_PAGES}`, { headers: { Accept: 'application/json' } }, { appAllowed: true }); // ids only; each page is permission-checked before it is read
      if (res.ok) for (const r of (await res.json()).results || []) if (r.content?.id) ids.push(String(r.content.id));
    } catch { /* Confluence may not be connected */ }
    return [...new Set(ids)].slice(0, MAX_PAGES);
  }

  async function issueBundle(key, { withPages = true } = {}) {
    const issue = await getIssue(key);
    const changelog = issue.changelog?.histories || [];
    const pages = [];
    if (withPages) {
      for (const id of await relatedPageIds(key)) {
        try {
          const p = await getPage(id, { checkAccess: true });
          if (p && !isOwnBrief(p)) pages.push(p);
        } catch { /* skip pages we cannot read */ }
      }
    }
    return { site: client.site, issue, changelog, pages, now: new Date().toISOString() };
  }

  async function pageBundle(pageId) {
    const page = await getPage(pageId);
    if (!page) throw Object.assign(new Error(`Page ${pageId} was not found`), { status: 404 });
    const keys = findIssueKeys(page.blocks).slice(0, 25);
    let referencedIssues = [];
    if (keys.length) {
      const jql = `key in (${keys.join(',')})`;
      try {
        const res = await client.jira.user(route`/rest/api/3/search/jql`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ jql, fields: ['summary', 'status', 'assignee', 'updated'], maxResults: 25 }),
        });
        if (res.ok) {
          referencedIssues = ((await res.json()).issues || []).map((i) => ({
            key: i.key,
            summary: i.fields.summary,
            status: i.fields.status?.name,
            category: i.fields.status?.statusCategory?.key,
            assignee: i.fields.assignee?.displayName || null,
            updated: i.fields.updated,
          }));
        }
      } catch { /* Jira may not be connected; the page brief still works */ }
    }
    return { page, referencedIssues, site: client.site, now: new Date().toISOString() };
  }

  /** Spaces the user may publish into: the user can edit the space's home page. */
  async function listSpaces() {
    const res = await confluence(route`/wiki/api/v2/spaces?limit=50&status=current`, { headers: { Accept: 'application/json' } }, { appAllowed: true });
    const body = await json(res, 'Listing spaces');
    const spaces = (body.results || []).map((s) => ({ id: String(s.id), key: s.key, name: s.name, homepageId: s.homepageId ? String(s.homepageId) : null }));
    if (client.context === 'confluence') return spaces;
    const allowed = [];
    for (const sp of spaces) if (sp.homepageId && (await userCan(sp.homepageId, 'update'))) allowed.push(sp);
    return allowed;
  }

  async function createPage({ spaceId, title, storage, parentId }) {
    let appAllowed = false;
    if (client.context !== 'confluence') {
      // From Jira the app publishes on the user's behalf, but only into a space the user can edit.
      const sp = (await listSpaces()).find((x) => x.id === String(spaceId));
      if (!sp) throw Object.assign(new Error('You cannot publish to that space'), { status: 403 });
      appAllowed = true;
    }
    const attempt = async (t) => confluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ spaceId, status: 'current', title: t, parentId: parentId || undefined, body: { representation: 'storage', value: storage } }),
    }, { appAllowed });
    // Confluence rejects a second page with the same title in a space (HTTP 400). Add the time, then a counter.
    const stamp = new Date().toISOString().slice(11, 16) + ' UTC';
    const candidates = [title, `${title} at ${stamp}`, ...[2, 3, 4].map((n) => `${title} at ${stamp} (${n})`)];
    let res = null;
    for (const t of candidates) {
      res = await attempt(t);
      if (res.ok) break;
      const why = await reason(res);
      if (!(res.status === 400 && /already exists|same title/i.test(why))) break;
    }
    const page = await json(res, 'Creating the page');
    return { id: String(page.id), title: page.title, url: `${client.site}/wiki${page._links?.webui || ''}` };
  }

  async function linkPageToIssue(key, page) {
    try {
      await client.jira.user(route`/rest/api/3/issue/${key}/remotelink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ globalId: `brief-factory-${page.id}`, object: { url: page.url, title: linkTitle(page.title) } }),
      });
    } catch { /* the page exists either way */ }
  }

  async function addComment(key, adf) {
    const res = await client.jira.user(route`/rest/api/3/issue/${key}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ body: adf }),
    });
    const c = await json(res, `Commenting on ${key}`);
    return { id: c.id, url: `${client.site}/browse/${key}?focusedCommentId=${c.id}` };
  }

  return { getIssue, getPage, issueBundle, pageBundle, listSpaces, createPage, linkPageToIssue, addComment, relatedPageIds };
}
