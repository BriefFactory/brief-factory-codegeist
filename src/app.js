// Use cases shared by the UI resolvers, the Rovo actions and the MCP tools.
import { buildIssueBrief, buildPageBrief, toMarkdown, snapshotOf, diffSnapshots } from './core/brief.js';
import { verifyDraft, verificationNote } from './core/verify.js';
import { draftToStorage, draftToAdf } from './core/render.js';
import { humanDate } from './core/text.js';

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9]{1,9}-\d{1,7}$/;
const PAGE_ID_RE = /^\d{1,20}$/;

export class UserError extends Error {}

/** Resolve the subject from explicit input, falling back to the page or issue the user is looking at. */
export function resolveSubject(input = {}, context = {}) {
  const key = String(input.issueKey || '').trim().toUpperCase();
  const page = String(input.pageId || '').trim();
  if (key && ISSUE_KEY_RE.test(key)) return { type: 'issue', key };
  if (page && PAGE_ID_RE.test(page)) return { type: 'page', id: page };
  if (key && !ISSUE_KEY_RE.test(key)) throw new UserError(`"${input.issueKey}" is not a Jira issue key like MKT-42.`);
  const jiraKey = context.jira?.issueKey || context.extension?.issue?.key;
  if (jiraKey && ISSUE_KEY_RE.test(String(jiraKey))) return { type: 'issue', key: String(jiraKey) };
  const contentId = context.confluence?.contentId || context.extension?.content?.id;
  if (contentId && PAGE_ID_RE.test(String(contentId))) return { type: 'page', id: String(contentId) };
  throw new UserError('Tell me which Jira issue (for example MKT-42) or Confluence page to brief.');
}

async function build(atl, subject) {
  if (subject.type === 'issue') return buildIssueBrief(await atl.issueBundle(subject.key));
  return buildPageBrief(await atl.pageBundle(subject.id));
}

/** Build a brief, compare it with the last one and remember it. */
export async function getBrief(atl, subject, { store, userId } = {}) {
  const brief = await build(atl, subject);
  // Snapshots are per user: a brief can contain text from pages only some people may read.
  const key = `snap:${userId}:${subject.type}:${subject.key || subject.id}`;
  let changes = null;
  if (store && userId) {
    const prev = await store.get(key);
    const snap = snapshotOf(brief);
    changes = diffSnapshots(prev, snap);
    const moved = changes ? changes.nowReplaced.length : 0;
    if (!changes || changes.added.length || changes.removed.length || moved) await store.set(key, snap);
  }
  return { brief, markdown: toMarkdown(brief), changes };
}

export async function verify(atl, subject, draft) {
  if (!String(draft || '').trim()) throw new UserError('Send the draft text to check.');
  if (String(draft).length > 60000) throw new UserError('The draft is too long. Keep it under 60,000 characters.');
  const brief = await build(atl, subject);
  return { verification: verifyDraft(draft, brief.cards), brief };
}

/**
 * Publish a brief to Confluence or as a Jira comment. A supplied draft must pass verification against
 * freshly fetched evidence. Without a draft the extractive brief is published, which always verifies.
 */
export async function publish(atl, subject, { draft, target = 'confluence', spaceId, title } = {}) {
  const brief = await build(atl, subject);
  const markdown = String(draft || '').trim() ? draft : toMarkdown(brief);
  const v = verifyDraft(markdown, brief.cards);
  if (!v.passed) {
    return { published: false, verification: v, message: `Not published. ${v.claimCount - v.verified} of ${v.claimCount} claims are not backed by the sources. Fix or remove them, then try again.` };
  }
  const note = `${verificationNote(v)} Sources were re-read on ${humanDate(new Date().toISOString())}.`;
  if (target === 'comment') {
    if (subject.type !== 'issue') throw new UserError('Comments can only be posted on Jira issues.');
    const c = await atl.addComment(subject.key, draftToAdf(markdown, brief.cards, { note }));
    return { published: true, target, title: 'Jira comment', url: c.url, verification: v };
  }
  let space = spaceId ? String(spaceId).trim() : null;
  if (space && !/^\d+$/.test(space)) {
    const match = (await atl.listSpaces()).find((x) => x.key.toLowerCase() === space.toLowerCase() || x.name.toLowerCase() === space.toLowerCase());
    if (!match) throw new UserError(`No space called "${spaceId}" that you can publish to.`);
    space = match.id;
  }
  if (!space) {
    if (subject.type === 'page') space = (await atl.getPage(subject.id))?.spaceId;
    if (!space) throw new UserError('Choose a Confluence space to publish to.');
  }
  const pageTitle = (title || `Sourced brief: ${brief.subject.title} (${humanDate(brief.generatedAt)})`).slice(0, 250);
  const page = await atl.createPage({ spaceId: space, title: pageTitle, storage: draftToStorage(markdown, brief.cards, { title: brief.subject.title, subjectUrl: brief.subject.url, note }) });
  if (subject.type === 'issue') await atl.linkPageToIssue(subject.key, page);
  return { published: true, target: 'confluence', title: page.title, url: page.url, verification: v };
}

/** Compact evidence list for agents. */
export function evidenceView(brief, limit = 120) {
  return brief.cards.slice(0, limit).map((c) => ({ id: c.id, kind: c.kind, text: c.text, source: c.label, author: c.author, at: c.at, url: c.url }));
}
