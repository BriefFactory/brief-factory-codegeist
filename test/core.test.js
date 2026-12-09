import test from 'node:test';
import assert from 'node:assert/strict';
import { issueBundle, pageInput } from './fixtures/issue.js';
import { buildIssueBrief, buildPageBrief, toMarkdown, toStorage, snapshotOf, diffSnapshots } from '../src/core/brief.js';
import { verifyDraft, verifySentence, draftClaims } from '../src/core/verify.js';
import { linkCitations, unlinkCitations, issueEvidence, citationsIn, stripCitations, findIssueKeys, indexCards, isOwnBrief } from '../src/core/evidence.js';
import { draftToStorage } from '../src/core/render.js';
import { adfToBlocks, splitSentences, extractNumbers, normalize } from '../src/core/text.js';

const section = (brief, key) => brief.sections.find((s) => s.key === key);

test('splitSentences keeps decimals and abbreviations together', () => {
  assert.deepEqual(splitSentences('Price is 9.99 EUR. Next, e.g. Spain follows. Done?'), ['Price is 9.99 EUR.', 'Next, e.g. Spain follows.', 'Done?']);
});

test('extractNumbers normalizes thousands and percents and ignores citation ids', () => {
  assert.deepEqual(extractNumbers('1,200 users saw a 15% lift [C10001.1]'), ['1200', '15']);
});

test('normalize folds curly quotes and dashes', () => {
  assert.equal(normalize('\u201CHello\u201D \u2014 world'), '"hello" - world');
});

test('adfToBlocks keeps decisions and tasks as their own blocks', () => {
  const blocks = adfToBlocks({ type: 'doc', content: [
    { type: 'decisionList', content: [{ type: 'decisionItem', attrs: { state: 'DECIDED' }, content: [{ type: 'text', text: 'Go with Stripe' }] }] },
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'TODO' }, content: [{ type: 'text', text: 'Ship it ' }, { type: 'mention', attrs: { text: '@Ana' } }] }] },
  ] });
  assert.equal(blocks[0].type, 'decision');
  assert.equal(blocks[1].type, 'task');
  assert.equal(blocks[1].attrs.assignee, '@Ana');
});

test('citation parsing accepts lists and ignores ordinary brackets', () => {
  assert.deepEqual(citationsIn('A [C10001.1, D2] and [TBD] and [J-MKT-42]'), ['C10001.1', 'D2', 'J-MKT-42']);
  assert.equal(stripCitations('Prices include VAT [C10001.1].'), 'Prices include VAT.');
});

test('evidence ids are typed and stable', () => {
  const ids = issueEvidence(issueBundle).map((c) => c.id);
  for (const id of ['F-summary', 'F-status', 'F-assignee', 'F-due', 'D1', 'D2', 'D3', 'C10001.1', 'C10001.2', 'C10003.2', 'H5001', 'L9001', 'P777.1', 'P777.2']) {
    assert.ok(ids.includes(id), `missing ${id}`);
  }
  assert.deepEqual(ids, issueEvidence(issueBundle).map((c) => c.id));
});

test('issue brief finds decisions, marks the superseded one, and flags blockers and questions', () => {
  const brief = buildIssueBrief(issueBundle);
  const decisions = section(brief, 'decisions').lines;
  const twenty = decisions.find((l) => l.text.includes('20% discount'));
  assert.ok(twenty && !twenty.flags.includes('superseded'));
  assert.ok(!decisions.some((l) => l.text.includes('15% discount')), 'a replaced decision is never listed as current');
  const replacedLines = section(brief, 'replaced').lines;
  const fifteen = replacedLines.find((l) => l.text.includes('15% discount'));
  assert.ok(fifteen.flags.includes('superseded'), 'the 15% decision is replaced by the 20% one');
  assert.ok(fifteen.text.startsWith('No longer current:'));

  const blockers = section(brief, 'blockers').lines;
  assert.ok(blockers.some((l) => l.text.startsWith('Blocked by LEGAL-7')));
  assert.ok(blockers.some((l) => l.flags.includes('overdue')));
  assert.ok(!blockers.some((l) => l.text.includes('WEB-3')), 'done links are not blockers');

  const questions = section(brief, 'questions').lines;
  assert.ok(questions.some((l) => l.text.includes('Switzerland')));
  assert.ok(questions.some((l) => l.text.includes('signs off')));

  assert.ok(section(brief, 'pages').lines[0].flags.includes('stale-page'));
  assert.ok(section(brief, 'changes').lines.some((l) => l.text.includes('To Do to In Progress')));
  assert.ok(brief.flags.overdue >= 1);
});

test('every line of a generated brief passes the verifier', () => {
  const brief = buildIssueBrief(issueBundle);
  const v = verifyDraft(toMarkdown(brief), brief.cards);
  const failing = v.results.filter((r) => r.status !== 'verified');
  assert.equal(v.passed, true, JSON.stringify(failing, null, 2));
  assert.equal(failing.length, 0, JSON.stringify(failing, null, 2));
  assert.equal(v.coverage, 100);
});

test('verifier catches the four ways an agent can get a brief wrong', () => {
  const { cards } = buildIssueBrief(issueBundle);
  const byId = indexCards(cards);
  assert.equal(verifySentence('Annual plans get a 20% discount [C10003.1].', byId).status, 'verified');
  assert.equal(verifySentence('Annual plans get a 25% discount [C10003.1].', byId).status, 'number-mismatch');
  assert.equal(verifySentence('Dana said "prices exclude VAT" [C10001.1].', byId).status, 'quote-mismatch');
  assert.equal(verifySentence('The launch is on track for all markets.', byId).status, 'unsupported');
  assert.equal(verifySentence('Legal is done [C99999.1].', byId).status, 'unknown-source');
  assert.equal(verifySentence('The marketing budget doubled for television spots [D1].', byId).status, 'weak');
});

test('a rewritten draft with one invented number fails, the rest still verify', () => {
  const { cards } = buildIssueBrief(issueBundle);
  const draft = [
    '## Where things stand',
    '- MKT-42 is In Progress and owned by Priya Shah [F-status, F-assignee].',
    '- It was due Dec 5 and is now overdue by 5 days [F-due].',
    '- Annual plans will get a 20% discount, up from 15% [C10003.1, C10001.2].',
    '- Legal review is blocking the launch, LEGAL-7 is In Review [L9001].',
    '- Launch traffic is expected to grow 40% [C10002.1].',
  ].join('\n');
  const v = verifyDraft(draft, cards);
  assert.equal(v.passed, false);
  assert.equal(v.claimCount, 5);
  assert.equal(v.verified, 4);
  assert.equal(v.results.at(-1).status, 'number-mismatch');
});

test('draftClaims skips headings and the Sources list', () => {
  const claims = draftClaims('# Title\n- One fact here is cited [D1].\n## Sources\n- [D1] MKT-42 description: https://x');
  assert.deepEqual(claims, ['One fact here is cited [D1].']);
});

test('page brief detects drift between the page and Jira', () => {
  const brief = buildPageBrief(pageInput);
  const drift = section(brief, 'drift').lines.map((l) => l.text);
  assert.ok(drift.some((t) => t.includes('treats MKT-42 as done') && t.includes('In Progress')));
  assert.ok(drift.some((t) => t.includes('WEB-3 is Done in Jira, but the page task is still open')));
  const next = section(brief, 'next').lines;
  assert.ok(next.some((l) => l.flags.includes('overdue')));
  assert.ok(next.some((l) => l.flags.includes('no-owner')));
  const v = verifyDraft(toMarkdown(brief), brief.cards);
  assert.equal(v.passed, true, JSON.stringify(v.results.filter((r) => r.status !== 'verified'), null, 2));
});

test('findIssueKeys reads keys from page text', () => {
  assert.deepEqual(findIssueKeys(pageInput.page.blocks), ['MKT-42', 'WEB-3']);
});

test('storage output links every footnote and escapes text', () => {
  const xml = toStorage(buildIssueBrief(issueBundle), { verifiedNote: 'Checked <all>' });
  assert.ok(xml.includes('<sup><a href="https://demo.atlassian.net/browse/MKT-42">[1]</a></sup>'));
  assert.ok(xml.includes('Checked &lt;all&gt;'));
  assert.ok(!/\u2014/.test(xml), 'no em dashes in generated output');
});

test('diffSnapshots reports what changed since the last brief', () => {
  const first = buildIssueBrief({ ...issueBundle, issue: { ...issueBundle.issue, fields: { ...issueBundle.issue.fields, comment: { comments: issueBundle.issue.fields.comment.comments.slice(0, 2) } } } });
  const second = buildIssueBrief(issueBundle);
  const d = diffSnapshots(snapshotOf(first), snapshotOf(second));
  assert.ok(d.added.some((l) => l.text.includes('20% discount')));
  assert.ok(d.added.some((l) => l.text.includes('Switzerland')));
});

test('generated text never uses em dashes', () => {
  const md = toMarkdown(buildIssueBrief(issueBundle)) + toMarkdown(buildPageBrief(pageInput));
  assert.ok(!md.includes('\u2014'));
});

test('an unassigned issue still produces a fully verified brief, and short uncited claims are caught', () => {
  const b = { ...issueBundle, issue: { ...issueBundle.issue, fields: { ...issueBundle.issue.fields, assignee: null } } };
  const brief = buildIssueBrief(b);
  const v = verifyDraft(toMarkdown(brief), brief.cards);
  assert.equal(v.coverage, 100, JSON.stringify(v.results.filter((r) => r.status !== 'verified')));
  assert.ok(section(brief, 'blockers').lines.some((l) => l.flags.includes('no-owner')));
  assert.equal(verifySentence('The launch is on track.', indexCards(brief.cards)).status, 'unsupported');
});

test('a number changed inside an otherwise matching quote is reported as a number mismatch', () => {
  const { cards } = buildIssueBrief(issueBundle);
  const byId = indexCards(cards);
  const r = verifySentence('"Agreed with finance: annual plans get a 25% discount instead of 15%." (Priya Shah, Dec 2) [C10003.1]', byId);
  assert.equal(r.status, 'number-mismatch');
  assert.ok(r.reasons[0].startsWith('25 is not in the cited source'));
  assert.equal(verifySentence('"Agreed with finance: plans get a free yacht." [C10003.1]', byId).status, 'quote-mismatch');
});

test('editing the generated brief: 20 to 25 gives Number not in source on that line only', () => {
  const brief = buildIssueBrief(issueBundle);
  const md = toMarkdown(brief).replace('plans get a 20% discount', 'plans get a 25% discount');
  const v = verifyDraft(md, brief.cards);
  assert.equal(v.passed, false);
  const bad = v.results.filter((r) => r.status !== 'verified');
  assert.equal(bad.length, 1);
  assert.equal(bad[0].status, 'number-mismatch');
});

test('quoting never doubles quotation marks and keeps verifying', () => {
  const b = { ...issueBundle, issue: { ...issueBundle.issue, fields: { ...issueBundle.issue.fields, comment: { comments: [
    { id: '1', author: { displayName: 'Dana Lee' }, created: '2026-12-01T10:00:00.000Z', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '"We decided to ship on Friday." She said "go" twice.' }] }] } },
  ] } } } };
  const brief = buildIssueBrief(b);
  const md = toMarkdown(brief);
  assert.ok(!md.includes('""'), md);
  assert.equal(verifyDraft(md, brief.cards).coverage, 100);
});

test('own published briefs are recognised', () => {
  assert.equal(isOwnBrief({ title: 'Sourced brief: Launch EU pricing page (Dec 9, 2026)', blocks: [] }), true);
  assert.equal(isOwnBrief({ title: 'Notes', blocks: [{ text: 'Sourced brief published with Brief Factory from X. Every line links to its source.' }] }), true);
  assert.equal(isOwnBrief({ title: 'Q1 campaign status', blocks: [{ text: 'Hello' }] }), false);
});

test('a decision that is still current is never reported as gone, and a newly replaced one says so', () => {
  const slice = (n) => buildIssueBrief({ ...issueBundle, issue: { ...issueBundle.issue, fields: { ...issueBundle.issue.fields, comment: { comments: issueBundle.issue.fields.comment.comments.slice(0, n) } } } });
  const full = buildIssueBrief(issueBundle);
  const same = diffSnapshots(snapshotOf(full), snapshotOf(buildIssueBrief(issueBundle)));
  assert.deepEqual([same.added, same.removed, same.nowReplaced], [[], [], []]);
  for (let n = 1; n < issueBundle.issue.fields.comment.comments.length; n++) {
    const d = diffSnapshots(snapshotOf(slice(n)), snapshotOf(full));
    const text = [...d.added, ...d.removed, ...d.nowReplaced].map((l) => l.text).join('\n');
    assert.ok(!text.includes('""'), 'no doubled quotes in the change list');
    assert.ok(!d.removed.some((l) => /20% discount/.test(l.text)), 'a current decision is not gone');
  }
  const d = diffSnapshots(snapshotOf(slice(2)), snapshotOf(full));
  assert.ok(d.nowReplaced.some((l) => l.text.includes('15%')), 'the old decision is reported as now replaced');
  assert.ok(!d.removed.some((l) => l.text.includes('15%')));
});

test('snapshots from an older format are ignored instead of producing a false diff', () => {
  const old = { at: '2026-12-01T00:00:00Z', lines: [{ section: 'decisions', key: 'decisions|C1.1', text: '""Old.""' }] };
  assert.equal(diffSnapshots(old, snapshotOf(buildIssueBrief(issueBundle))), null);
});

test('linked citations round trip: agents get clickable links and drafts with links still verify', () => {
  const brief = buildIssueBrief(issueBundle);
  const md = toMarkdown(brief);
  const linked = linkCitations(md, brief.cards);
  assert.match(linked, /\[\[C\d+\.\d+\]\]\(https:\/\/demo\.atlassian\.net\//);
  assert.deepEqual(citationsIn(unlinkCitations(linked)), citationsIn(md));
  const v = verifyDraft(linked, brief.cards);
  assert.equal(v.passed, true);
  assert.equal(v.coverage, 100);
  assert.ok(draftToStorage(linked, brief.cards).includes('<sup>'));
});
