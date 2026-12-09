import { makeAtlassian } from '../src/services/atlassian.js';
import { getBrief, publish } from '../src/app.js';
import { toMarkdown } from '../src/core/brief.js';
import { verifyDraft } from '../src/core/verify.js';
const site = `https://${process.argv[2]}`; const KEY = process.argv[3]; const SPACE = process.argv[4];
const auth = 'Basic ' + Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64');
const route = (s, ...v) => s.reduce((a, x, i) => a + x + (i < v.length ? encodeURIComponent(v[i]) : ''), '');
const call = async (path, init = {}) => fetch(site + path, { ...init, headers: { Authorization: auth, ...(init.headers || {}) } });
const me = await (await call('/rest/api/3/myself')).json();
const atl = makeAtlassian({ route, site, accountId: me.accountId, context: 'jira', jira: { user: call, app: call }, confluence: { user: call, app: call } });
console.log('spaces', (await atl.listSpaces()).map((s) => s.key).join(','));
const pub = await publish(atl, { type: 'issue', key: KEY }, { spaceId: SPACE });
console.log('publish', pub.published, pub.url, pub.verification.verified + '/' + pub.verification.claimCount);
// status page that disagrees with Jira
const status = await atl.createPage({ spaceId: (await atl.listSpaces()).find((s) => s.key === SPACE).id, title: 'Q1 campaign status ' + Date.now(), storage:
  `<p>The Q1 campaign starts on January 12 across 3 markets.</p><p>The EU pricing page (${KEY}) is done and live.</p><ac:task-list><ac:task><ac:task-id>1</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body>Book the launch webinar</ac:task-body></ac:task></ac:task-list><p>Is the webinar recorded for the partner portal?</p>` });
console.log('status page', status.url);
const id = status.id;
await new Promise((r) => setTimeout(r, 2500));
const { brief } = await getBrief(atl, { type: 'page', id });
console.log(toMarkdown(brief, { includeSources: false }));
const v = verifyDraft(toMarkdown(brief), brief.cards); console.log('page self-verify', v.verified + '/' + v.claimCount);
const ib = (await getBrief(atl, { type: 'issue', key: KEY })).brief;
console.log('issue pages:', ib.cards.filter((c) => c.meta.pageId).map((c) => c.label).filter((x, i, a) => a.indexOf(x) === i));
