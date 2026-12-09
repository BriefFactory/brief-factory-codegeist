// Runs the real adapters against a live site with API-token basic auth. Not part of npm test.
// usage: FORGE_EMAIL=.. FORGE_API_TOKEN=.. node scripts/live-test.mjs <site> <projectKey>
import { makeAtlassian } from '../src/services/atlassian.js';
import { seedDemo } from '../src/services/seed.js';
import { getBrief, verify, publish } from '../src/app.js';
import { verifyDraft } from '../src/core/verify.js';

const site = `https://${process.argv[2]}`;
const auth = 'Basic ' + Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64');
const route = (s, ...v) => s.reduce((a, x, i) => a + x + (i < v.length ? encodeURIComponent(v[i]) : ''), '');
const call = async (path, init = {}) => fetch(site + path, { ...init, headers: { Authorization: auth, ...(init.headers || {}) } });
const me = await (await call('/rest/api/3/myself')).json();
const client = { route, site, accountId: me.accountId, context: 'jira', jira: { user: call, app: call }, confluence: { user: call, app: call } };
const atl = makeAtlassian(client);

const seed = process.argv[3] && process.argv[3] !== 'skip' ? await seedDemo(client, process.argv[3]) : { issueKey: process.argv[4] };
console.log('seeded', seed);
const subject = { type: 'issue', key: seed.issueKey };
const { brief, markdown } = await getBrief(atl, subject);
console.log(markdown.slice(0, 2600));
const v = verifyDraft(markdown, brief.cards);
console.log('self-verify', v.passed, v.verified + '/' + v.claimCount);
const bad = await verify(atl, subject, '- Annual plans get a 25% discount [C1.1].\n- The launch is on track.');
console.log('bad draft', bad.verification.results.map((r) => r.status));
console.log('non-verified lines:', JSON.stringify(v.results.filter((r) => r.status !== 'verified'), null, 1));
