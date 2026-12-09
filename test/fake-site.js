// A small fake Atlassian site that answers the REST calls the app makes.
import { issueBundle, pageInput } from './fixtures/issue.js';

const route = (strings, ...vals) => strings.reduce((acc, s, i) => acc + s + (i < vals.length ? encodeURIComponent(vals[i]) : ''), '');
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

export function fakeSite({ existingTitles = [], readablePages = ['777'], editableHomepages = ['100'], userConfluenceBlocked = true } = {}) {
  const calls = [];
  const created = { pages: [], comments: [], remoteLinks: [] };
  const issue = { ...issueBundle.issue, changelog: { histories: issueBundle.changelog } };

  const jira = async (path, init = {}) => {
    calls.push(['jira', init.method || 'GET', path]);
    const u = decodeURIComponent(path);
    if (u.startsWith('/rest/api/3/issue/MKT-42?')) return res(200, issue);
    if (u.startsWith('/rest/api/3/issue/NOPE-1?')) return res(404, {});
    if (u === '/rest/api/3/issue/MKT-42/remotelink' && (init.method || 'GET') === 'GET') return res(200, [{ object: { url: 'https://demo.atlassian.net/wiki/spaces/MKT/pages/777/EU+pricing' } }, { globalId: 'brief-factory-555', object: { url: 'https://demo.atlassian.net/wiki/spaces/MKT/pages/555/x' } }]);
    if (u === '/rest/api/3/issue/MKT-42/remotelink') { created.remoteLinks.push(JSON.parse(init.body)); return res(201, {}); }
    if (u === '/rest/api/3/issue/MKT-42/comment') { created.comments.push(JSON.parse(init.body)); return res(201, { id: '20001' }); }
    if (u === '/rest/api/3/search/jql') return res(200, { issues: pageInput.referencedIssues.map((r) => ({ key: r.key, fields: { summary: r.summary, status: { name: r.status, statusCategory: { key: r.category } }, updated: '2026-12-09T00:00:00.000Z' } })) });
    return res(404, { path: u });
  };

  const confluencePage = (id) => {
    if (id === '777') return { id: '777', title: 'EU pricing launch plan', spaceId: '1', version: { createdAt: '2026-08-01T10:00:00.000Z', authorId: 'dana' }, _links: { webui: '/spaces/MKT/pages/777' }, body: { atlas_doc_format: { value: JSON.stringify({ type: 'doc', content: [p('This plan covers the EU pricing launch for the Q1 campaign.'), { type: 'decisionList', content: [{ type: 'decisionItem', attrs: { state: 'DECIDED' }, content: [{ type: 'text', text: 'Prices are shown in EUR only.' }] }] }] }) } } };
    if (id === '555') return { id: '555', title: 'Sourced brief: Launch EU pricing page (Dec 9, 2026)', spaceId: '1', version: { createdAt: '2026-12-09T10:00:00.000Z' }, _links: { webui: '/spaces/MKT/pages/555' }, body: { atlas_doc_format: { value: JSON.stringify({ type: 'doc', content: [p('Sourced brief published with Brief Factory from Launch EU pricing page. Every line links to its source.')] }) } } };
    if (id === '999') return { id: '999', title: 'Secret HR page', spaceId: '2', version: { createdAt: '2026-12-01T10:00:00.000Z' }, _links: { webui: '/spaces/HR/pages/999' }, body: { atlas_doc_format: { value: JSON.stringify({ type: 'doc', content: [p('Salary bands for MKT-42 team.')] }) } } };
    if (id === '888') return { id: '888', title: 'Q1 campaign status', spaceId: '1', version: { createdAt: '2026-12-09T10:00:00.000Z' }, _links: { webui: '/spaces/MKT/pages/888' }, body: { atlas_doc_format: { value: JSON.stringify({ type: 'doc', content: [p('The EU pricing page (MKT-42) is done and live.'), { type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'TODO' }, content: [{ type: 'text', text: 'Add currency switcher WEB-3' }] }] }] }) } } };
    return null;
  };

  const confluence = (as) => async (path, init = {}) => {
    calls.push([`confluence-${as}`, init.method || 'GET', path]);
    const u = decodeURIComponent(path);
    if (as === 'user' && userConfluenceBlocked) return res(403, {});
    let m;
    if ((m = /^\/wiki\/rest\/api\/content\/(\d+)\/permission\/check$/.exec(u))) {
      const body = JSON.parse(init.body);
      const ok = body.operation === 'read' ? (readablePages.includes(m[1]) || m[1] === '555') : editableHomepages.includes(m[1]);
      return res(200, { hasPermission: ok });
    }
    if ((m = /^\/wiki\/api\/v2\/pages\/(\d+)\?/.exec(u))) { const pg = confluencePage(m[1]); return pg ? res(200, pg) : res(404, {}); }
    if (u.startsWith('/wiki/rest/api/user?accountId=dana')) return res(200, { displayName: 'Dana Lee' });
    if (u.startsWith('/wiki/rest/api/search?')) return res(200, { results: [{ content: { id: '777' } }, { content: { id: '555' } }, { content: { id: '999' } }] });
    if (u.startsWith('/wiki/api/v2/spaces?')) return res(200, { results: [{ id: '1', key: 'MKT', name: 'Marketing', homepageId: '100' }, { id: '2', key: 'HR', name: 'People', homepageId: '200' }] });
    if (u === '/wiki/api/v2/pages' && init.method === 'POST') { const b = JSON.parse(init.body); if (existingTitles.includes(b.title) || created.pages.some((x) => x.title === b.title)) return res(400, { errors: [{ status: 400, code: 'BAD_REQUEST', title: 'A page with this title already exists: A page already exists with the same TITLE in this space' }] }); created.pages.push(b); return res(200, { id: '4242', title: b.title, _links: { webui: '/spaces/MKT/pages/4242' } }); }
    return res(404, { path: u });
  };

  const client = {
    route,
    accountId: 'priya',
    site: 'https://demo.atlassian.net',
    context: 'jira',
    jira: { user: jira, app: jira },
    confluence: { user: confluence('user'), app: confluence('app') },
  };
  return { client, calls, created };
}

export function memoryStore() {
  const m = new Map();
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } };
}
