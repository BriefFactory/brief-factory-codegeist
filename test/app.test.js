import { linkTitle } from '../src/services/atlassian.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSite, memoryStore } from './fake-site.js';
import { makeAtlassian } from '../src/services/atlassian.js';
import { getBrief, verify, publish, resolveSubject, UserError } from '../src/app.js';

test('resolveSubject prefers inputs, falls back to context, rejects junk', () => {
  assert.deepEqual(resolveSubject({ issueKey: 'mkt-42' }), { type: 'issue', key: 'MKT-42' });
  assert.deepEqual(resolveSubject({}, { jira: { issueKey: 'ABC-1' } }), { type: 'issue', key: 'ABC-1' });
  assert.deepEqual(resolveSubject({}, { confluence: { contentId: '888' } }), { type: 'page', id: '888' });
  assert.throws(() => resolveSubject({ issueKey: 'DROP TABLE' }), UserError);
  assert.throws(() => resolveSubject({}, {}), UserError);
});

test('from Jira, linked pages are read only after a permission check, and restricted pages are left out', async () => {
  const site = fakeSite({ readablePages: ['777'] });
  const atl = makeAtlassian(site.client);
  const { brief } = await getBrief(atl, { type: 'issue', key: 'MKT-42' });
  const pageIds = [...new Set(brief.cards.filter((c) => c.meta.pageId).map((c) => c.meta.pageId))];
  assert.deepEqual(pageIds, ['777']);
  assert.ok(!site.calls.some(([who, , path]) => who === 'confluence-app' && path.includes('/pages/999?')), 'the restricted page body is never fetched');
  assert.ok(brief.cards.some((c) => c.text === 'Prices are shown in EUR only.'));
});

test('the second brief reports what changed', async () => {
  const site = fakeSite();
  const atl = makeAtlassian(site.client);
  const store = memoryStore();
  const first = await getBrief(atl, { type: 'issue', key: 'MKT-42' }, { store, userId: 'priya' });
  assert.equal(first.changes, null);
  const again = await getBrief(atl, { type: 'issue', key: 'MKT-42' }, { store, userId: 'priya' });
  assert.deepEqual(again.changes.added, []);
  const other = await getBrief(atl, { type: 'issue', key: 'MKT-42' }, { store, userId: 'someone-else' });
  assert.equal(other.changes, null, 'snapshots are never shared between users');
});

test('verify works against freshly fetched evidence', async () => {
  const atl = makeAtlassian(fakeSite().client);
  const { verification } = await verify(atl, { type: 'issue', key: 'MKT-42' }, '- Annual plans get a 20% discount [C10003.1].\n- Annual plans get a 30% discount [C10003.1].');
  assert.equal(verification.verified, 1);
  assert.equal(verification.results[1].status, 'number-mismatch');
});

test('publish refuses an unsupported draft and creates nothing', async () => {
  const site = fakeSite();
  const atl = makeAtlassian(site.client);
  const r = await publish(atl, { type: 'issue', key: 'MKT-42' }, { draft: '- The launch is on track.', spaceId: '1' });
  assert.equal(r.published, false);
  assert.equal(site.created.pages.length, 0);
});

test('publish creates a footnoted page in a space the user can edit, and links it to the issue', async () => {
  const site = fakeSite();
  const atl = makeAtlassian(site.client);
  const r = await publish(atl, { type: 'issue', key: 'MKT-42' }, { spaceId: 'MKT' });
  assert.equal(r.published, true);
  assert.equal(r.url, 'https://demo.atlassian.net/wiki/spaces/MKT/pages/4242');
  const page = site.created.pages[0];
  assert.equal(page.spaceId, '1');
  assert.ok(page.body.value.includes('<h2>Sources</h2>'));
  assert.ok(page.body.value.includes('focusedCommentId=10003'));
  assert.equal(site.created.remoteLinks.length, 1);
});

test('publish refuses a space the user cannot edit', async () => {
  const atl = makeAtlassian(fakeSite().client);
  await assert.rejects(() => publish(atl, { type: 'issue', key: 'MKT-42' }, { spaceId: '2' }), /cannot publish/);
});

test('publish as a Jira comment posts ADF with source links', async () => {
  const site = fakeSite();
  const atl = makeAtlassian(site.client);
  const r = await publish(atl, { type: 'issue', key: 'MKT-42' }, { target: 'comment', draft: '## Update\n- Annual plans get a 20% discount [C10003.1].' });
  assert.equal(r.published, true);
  const adf = site.created.comments[0].body;
  const links = JSON.stringify(adf).match(/focusedCommentId=10003/g);
  assert.ok(links && links.length >= 1);
});

test('page brief from Confluence cross-checks live Jira status', async () => {
  const site = fakeSite({ userConfluenceBlocked: false });
  site.client.context = 'confluence';
  const atl = makeAtlassian(site.client);
  const { brief } = await getBrief(atl, { type: 'page', id: '888' });
  const drift = brief.sections.find((s) => s.key === 'drift');
  assert.ok(drift.lines.some((l) => l.text.includes('MKT-42')));
});

test('in Confluence a user who cannot read a page gets nothing, the app does not read it for them', async () => {
  const site = fakeSite({ userConfluenceBlocked: true });
  site.client.context = 'confluence';
  const atl = makeAtlassian(site.client);
  await assert.rejects(() => getBrief(atl, { type: 'page', id: '888' }));
  assert.ok(!site.calls.some(([who, , path]) => who === 'confluence-app' && path.includes('/pages/888')));
});

test('the app never reads its own published briefs back in as evidence', async () => {
  const site = fakeSite();
  const atl = makeAtlassian(site.client);
  const { brief } = await getBrief(atl, { type: 'issue', key: 'MKT-42' });
  assert.ok(!brief.cards.some((c) => c.meta.pageId === '555'));
  assert.ok(!brief.cards.some((c) => /Sourced brief/.test(c.label)));
});

test('publishing into a space that already has a page with that title adds a time suffix', async () => {
  const title = 'Sourced brief: Launch EU pricing page (Dec 10, 2026)';
  const site = fakeSite({ existingTitles: [title] });
  const atl = makeAtlassian(site.client);
  const r = await publish(atl, { type: 'issue', key: 'MKT-42' }, { spaceId: 'MKT', title });
  assert.equal(r.published, true);
  assert.equal(r.title, site.created.pages[0].title, 'the result carries the real page title for the link text');
  assert.match(site.created.pages[0].title, /^Sourced brief: Launch EU pricing page \(Dec 10, 2026\) at \d\d:\d\d UTC$/);
  const again = await publish(atl, { type: 'issue', key: 'MKT-42' }, { spaceId: 'MKT', title });
  assert.equal(again.published, true);
  assert.equal(site.created.pages.length, 2);
});

test('a failed write surfaces the product reason', async () => {
  const site = fakeSite();
  const orig = site.client.confluence.app;
  site.client.confluence.app = async (path, init) => (String(path).includes('/wiki/api/v2/pages') && init?.method === 'POST'
    ? { ok: false, status: 400, json: async () => ({ errors: [{ title: 'Body is too large' }] }) }
    : orig(path, init));
  const atl = makeAtlassian(site.client);
  await assert.rejects(() => publish(atl, { type: 'issue', key: 'MKT-42' }, { spaceId: 'MKT' }), (e) => e.status === 400 && e.reason === 'Body is too large' && /Body is too large/.test(e.message));
});

test('the web link title does not double the "Sourced brief:" prefix', () => {
  assert.equal(linkTitle('Sourced brief: Launch EU pricing page (Dec 9, 2026) at 15:19 UTC'), 'Sourced brief: Launch EU pricing page (Dec 9, 2026) at 15:19 UTC');
  assert.equal(linkTitle('Launch plan'), 'Sourced brief: Launch plan');
});

test('publishing from Jira adds a web link to the issue whose title has one "Sourced brief:" prefix', async () => {
  const site = fakeSite();
  const atl = makeAtlassian(site.client);
  const r = await publish(atl, { type: 'issue', key: 'MKT-42' }, { spaceId: 'MKT' });
  assert.equal(r.published, true);
  assert.equal(site.created.remoteLinks.length, 1);
  const t = site.created.remoteLinks[0].object.title;
  assert.equal(t, site.created.pages[0].title);
  assert.equal((t.match(/Sourced brief:/g) || []).length, 1);
});
