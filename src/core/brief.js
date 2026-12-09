// The brief builder. Extractive by design: every line is a quote or a fact taken from a card,
// so the brief is correct without a language model. Rovo (or any MCP client) can rewrite it,
// and verify.js checks the rewrite.
import { contentWords, daysBetween, humanDate, normalize, truncate, escapeXml } from './text.js';
import { issueEvidence, pageEvidence, indexCards } from './evidence.js';

export const DECISION_RE = /\b(decided|decision:|we(?:'re| are| will)? go(?:ing)? with|agreed|approved|sign(?:ed)?[- ]off|final call|we chose|chosen|settled on|will use|won't support|will not support|ruled out|dropping)\b/i;
export const RISK_RE = /\b(block(?:ed|er|ing)?|risk|concern(?:ed)?|waiting (?:on|for)|depends on|dependency|can't|cannot|delay(?:ed)?|slip(?:s|ped|ping)?|at risk|outage|regression|escalat(?:e|ed|ion)|legal review|not yet approved)\b/i;
export const ACTION_RE = /\b(next step|action item|todo|to do|i'll|i will|we'll|we need to|please|follow up|by (?:mon|tue|wed|thu|fri|sat|sun|eod|end of)\w*|owner:)\b/i;
export const DONE_WORDS_RE = /\b(done|complete(?:d)?|shipped|live|released|finished|resolved|closed)\b/i;

const SECTION_ORDER = ['snapshot', 'drift', 'goal', 'decisions', 'replaced', 'blockers', 'questions', 'next', 'changes', 'pages'];
export const SECTION_TITLES = {
  snapshot: 'Snapshot',
  goal: 'Goal',
  decisions: 'What is decided (current)',
  replaced: 'Replaced decisions (no longer current)',
  blockers: 'Blockers and risks',
  questions: 'Open questions',
  next: 'Next steps',
  changes: 'Recent changes',
  pages: 'Related pages',
  drift: 'Page and Jira disagree',
};

function who(card) {
  const bits = [];
  if (card.author) bits.push(card.author);
  if (card.at) bits.push(humanDate(card.at).replace(/, \d{4}$/, ''));
  return bits.length ? ` (${bits.join(', ')})` : '';
}

/** Wrap text in one pair of quotation marks. Strips a wrapping pair already there, and turns inner double quotes into single quotes. */
export function q(text, n = 240) {
  let t = String(text || '').trim();
  while (/^["\u201C].*["\u201D]$/s.test(t) && t.length > 2) t = t.slice(1, -1).trim();
  t = t.replace(/["\u201C\u201D]/g, "'");
  return `"${truncate(t, n)}"`;
}

function quoteLine(card, flags = []) {
  return { text: `${q(card.text)}${who(card)}`, cites: [card.id], flags };
}

function similar(a, b) {
  const wa = new Set(contentWords(a));
  const wb = new Set(contentWords(b));
  if (!wa.size || !wb.size) return 0;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter += 1;
  return inter / Math.min(wa.size, wb.size);
}

/** Mark older decisions that a later, similar decision replaces. */
export function supersession(decisionCards) {
  const sorted = [...decisionCards].sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  const replacedBy = new Map();
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (similar(sorted[i].text, sorted[j].text) >= 0.5) replacedBy.set(sorted[i].id, sorted[j].id);
    }
  }
  return replacedBy;
}

/**
 * Decision cards: decision blocks, sentences with decision language, and the sentences that follow
 * a decision in the same comment (a comment that opens with "We decided" is a decision comment).
 */
export function withDecisionContext(cards) {
  const out = [];
  let openComment = null;
  for (const c of cards) {
    const isQ = /\?\s*$/.test(c.text);
    const commentId = c.kind === 'comment' ? c.meta.commentId : null;
    if (commentId !== openComment) openComment = null;
    if (c.kind === 'decision' || (['comment', 'description', 'page'].includes(c.kind) && DECISION_RE.test(c.text) && !isQ)) {
      out.push(c);
      if (commentId) openComment = commentId;
    } else if (openComment && commentId === openComment && !isQ && !RISK_RE.test(c.text) && !ACTION_RE.test(c.text)) {
      out.push(c);
    }
  }
  return out;
}

/** Questions asked in comments that nobody else has replied to since. */
export function openQuestions(cards) {
  const comments = cards.filter((c) => c.kind === 'comment');
  const out = [];
  for (const q of comments.filter((c) => /\?\s*$/.test(c.text))) {
    const reply = comments.find((c) => c.at > q.at && c.author !== q.author && c.meta.commentId !== q.meta.commentId);
    out.push({ card: q, answeredBy: reply || null });
  }
  // Questions on linked pages belong to those pages, so only the item's own description counts here.
  for (const d of cards.filter((c) => c.kind === 'description' && /\?\s*$/.test(c.text))) {
    out.push({ card: d, answeredBy: null });
  }
  return out;
}

/** Build the brief for a Jira issue bundle. */
export function buildIssueBrief(bundle) {
  const now = bundle.now || new Date().toISOString();
  const cards = issueEvidence(bundle);
  const byId = indexCards(cards);
  const f = bundle.issue.fields || {};
  const key = bundle.issue.key;
  const s = Object.fromEntries(SECTION_ORDER.map((k) => [k, []]));

  // Snapshot
  const status = byId.get('F-status');
  const snap = [];
  if (status) snap.push({ text: `${key} "${f.summary}" is ${status.meta.status}.`, cites: ['F-summary', 'F-status'], flags: [] });
  const asg = byId.get('F-assignee');
  if (asg) snap.push({ text: asg.meta.assignee ? `Owner: ${asg.meta.assignee}.` : `${key} has no assignee.`, cites: ['F-assignee'], flags: asg.meta.assignee ? [] : ['no-owner'] });
  if (byId.get('F-priority')) snap.push({ text: `Priority: ${byId.get('F-priority').meta.priority}.`, cites: ['F-priority'], flags: [] });
  const due = byId.get('F-due');
  if (due) {
    const late = daysBetween(due.meta.due, now.slice(0, 10));
    const isDone = status?.meta.category === 'done';
    const flags = late > 0 && !isDone ? ['overdue'] : [];
    if (flags.length) due.support = `overdue by ${late} days as of ${humanDate(now)}`;
    snap.push({ text: `Due ${humanDate(due.meta.due)}${flags.length ? `, overdue by ${late} day${late === 1 ? '' : 's'}` : ''}.`, cites: ['F-due'], flags });
  }
  s.snapshot = snap;

  // Goal: first two description sentences that are not questions.
  s.goal = cards.filter((c) => c.kind === 'description' && !/\?\s*$/.test(c.text)).slice(0, 2).map((c) => ({ text: c.text, cites: [c.id], flags: [] }));

  // Decisions from decision blocks and decision language, newest first.
  const decisionCards = withDecisionContext(cards);
  const replaced = supersession(decisionCards);
  const ordered = [...decisionCards].sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')));
  for (const c of ordered) {
    const line = quoteLine(c);
    if (replaced.has(c.id)) {
      line.text = `No longer current: ${line.text}`;
      line.flags.push('superseded');
      line.cites.push(replaced.get(c.id));
      s.replaced.push(line);
    } else s.decisions.push(line);
  }

  // Blockers and risks.
  for (const l of cards.filter((c) => c.kind === 'link')) {
    if (/blocked by|depends on/i.test(l.meta.phrase || '') && l.meta.otherCategory !== 'done') {
      s.blockers.push({ text: `Blocked by ${l.meta.otherKey}, which is still ${l.meta.otherStatus}.`, cites: [l.id], flags: ['blocker'] });
    }
  }
  if (due && snap.at(-1)?.flags.includes('overdue')) s.blockers.push({ text: `Past its due date of ${humanDate(due.meta.due)}.`, cites: ['F-due', 'F-status'], flags: ['overdue'] });
  if (asg && !asg.meta.assignee && status?.meta.category !== 'done') s.blockers.push({ text: `${key} has no assignee.`, cites: ['F-assignee'], flags: ['no-owner'] });
  for (const c of cards.filter((x) => ['comment', 'description', 'page'].includes(x.kind) && RISK_RE.test(x.text) && !decisionCards.includes(x))) {
    s.blockers.push(quoteLine(c, ['risk']));
  }

  // Open questions.
  for (const q of openQuestions(cards)) {
    if (q.answeredBy) continue;
    s.questions.push(quoteLine(q.card, ['unanswered']));
  }

  // Next steps.
  for (const c of cards.filter((x) => (x.kind === 'comment' || x.kind === 'description' || x.kind === 'task') && (ACTION_RE.test(x.text) || (x.kind === 'task' && x.meta.state !== 'DONE')))) {
    if (decisionCards.includes(c) || /\?\s*$/.test(c.text)) continue;
    s.next.push(quoteLine(c));
  }

  // Recent changes in the last 14 days.
  s.changes = cards
    .filter((c) => c.kind === 'history' && daysBetween(c.at, now) <= 14)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .map((c) => ({ text: `${c.text}.`, cites: [c.id], flags: [] }));

  // Related pages and how fresh they are.
  for (const p of bundle.pages || []) {
    const age = daysBetween(p.lastUpdated, now);
    const first = cards.find((c) => c.meta.pageId === p.id);
    const flags = age != null && age > 90 ? ['stale-page'] : [];
    if (!first) continue;
    if (flags.length) first.support = `${first.support || ''} last updated ${age} days ago`;
    s.pages.push({ text: `${p.title}, last updated ${humanDate(p.lastUpdated)}${flags.length ? `, ${age} days ago` : ''}.`, cites: [first.id], flags });
  }

  return finish({ kind: 'issue', subject: { key, title: f.summary, url: `${bundle.site || ''}/browse/${key}` }, sections: s, cards, now });
}

/** Build the brief for a Confluence page, cross-checked against the Jira issues it mentions. */
export function buildPageBrief({ page, referencedIssues = [], site = '', now = new Date().toISOString() }) {
  const cards = pageEvidence(page, { referencedIssues, site });
  const s = Object.fromEntries(SECTION_ORDER.map((k) => [k, []]));
  const first = cards.find((c) => c.id.startsWith('P'));
  const age = daysBetween(page.lastUpdated, now);
  if (first) {
    if (age > 90) first.support = `${first.support || ''} last updated ${age} days ago`;
    s.snapshot.push({ text: `${q(page.title)} was last updated ${humanDate(page.lastUpdated)}${page.lastUpdatedBy ? ` by ${page.lastUpdatedBy}` : ''}.`, cites: [first.id], flags: age > 90 ? ['stale-page'] : [] });
  }
  s.goal = cards.filter((c) => c.kind === 'page' && !/\?\s*$/.test(c.text)).slice(0, 2).map((c) => ({ text: c.text, cites: [c.id], flags: [] }));

  const decisionCards = cards.filter((c) => c.kind === 'decision' || (c.kind === 'page' && DECISION_RE.test(c.text) && !/\?\s*$/.test(c.text)));
  const replaced = supersession(decisionCards);
  for (const c of decisionCards) {
    const line = { text: q(c.text), cites: [c.id], flags: [] };
    if (replaced.has(c.id)) {
      line.text = `No longer current: ${line.text}`;
      line.flags.push('superseded');
      line.cites.push(replaced.get(c.id));
      s.replaced.push(line);
    } else s.decisions.push(line);
  }
  for (const c of cards.filter((x) => x.kind === 'page' && RISK_RE.test(x.text) && !decisionCards.includes(x))) s.blockers.push({ text: q(c.text), cites: [c.id], flags: ['risk'] });
  for (const c of cards.filter((x) => x.kind === 'task' && x.meta.state !== 'DONE')) {
    const late = c.meta.due ? daysBetween(c.meta.due, now.slice(0, 10)) : null;
    const flags = late > 0 ? ['overdue'] : [];
    if (flags.length) c.support = `overdue by ${late} days as of ${humanDate(now)}`;
    s.next.push({ text: `${truncate(c.text, 200)}${c.meta.assignee ? '' : ' (no owner)'}${flags.length ? `, overdue by ${late} day${late === 1 ? '' : 's'}` : ''}.`, cites: [c.id], flags: c.meta.assignee ? flags : [...flags, 'no-owner'] });
  }
  for (const c of cards.filter((x) => x.kind === 'page' && /\?\s*$/.test(x.text))) s.questions.push({ text: q(c.text), cites: [c.id], flags: ['unanswered'] });

  // Drift: the page claims work is done while Jira says otherwise, or the reverse.
  const jiraById = new Map(cards.filter((c) => c.kind === 'jira').map((c) => [c.meta.key, c]));
  for (const c of cards.filter((x) => x.id.startsWith('P'))) {
    for (const m of c.text.matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/g)) {
      const j = jiraById.get(m[1]);
      if (!j) continue;
      const pageSaysDone = (c.kind === 'task' && c.meta.state === 'DONE') || (c.kind !== 'task' && DONE_WORDS_RE.test(c.text) && !/\bnot (?:yet )?(?:done|complete|shipped|live)/i.test(c.text));
      const jiraDone = j.meta.category === 'done';
      if (pageSaysDone && !jiraDone) s.drift.push({ text: `The page treats ${j.meta.key} as done, but Jira says it is ${j.meta.status}.`, cites: [c.id, j.id], flags: ['drift'] });
      if (c.kind === 'task' && c.meta.state !== 'DONE' && jiraDone) s.drift.push({ text: `${j.meta.key} is ${j.meta.status} in Jira, but the page task is still open.`, cites: [c.id, j.id], flags: ['drift'] });
    }
  }
  for (const j of jiraById.values()) s.pages.push({ text: `${j.meta.key}: ${j.meta.status}.`, cites: [j.id], flags: [] });

  return finish({ kind: 'page', subject: { key: page.id, title: page.title, url: page.url }, sections: s, cards, now });
}

function finish({ kind, subject, sections, cards, now }) {
  const titles = kind === 'page' ? { ...SECTION_TITLES, pages: 'Jira issues on this page' } : SECTION_TITLES;
  const ordered = SECTION_ORDER.filter((k) => sections[k].length).map((k) => ({ key: k, title: titles[k], lines: dedupe(sections[k]) }));
  const flags = {};
  for (const sec of ordered) for (const l of sec.lines) for (const fl of l.flags) flags[fl] = (flags[fl] || 0) + 1;
  const used = new Set(ordered.flatMap((sec) => sec.lines.flatMap((l) => l.cites)));
  const byId = indexCards(cards);
  const sources = [...used].filter((id) => byId.has(id)).map((id) => {
    const c = byId.get(id);
    return { id, label: c.label, url: c.url, author: c.author, at: c.at, kind: c.kind };
  });
  return { kind, subject, generatedAt: now, sections: ordered, flags, sources, cardCount: cards.length, cards };
}

function dedupe(lines) {
  const seen = new Set();
  return lines.filter((l) => {
    const k = normalize(l.text);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Markdown with inline citations, the format Rovo and MCP clients receive. */
export function toMarkdown(brief, { includeSources = true } = {}) {
  const out = [`# Sourced brief: ${brief.subject.title}`, '', `_Generated ${humanDate(brief.generatedAt)} by Brief Factory. Every line cites its source._`, ''];
  for (const sec of brief.sections) {
    out.push(`## ${sec.title}`);
    for (const l of sec.lines) out.push(`- ${l.text} [${l.cites.join(', ')}]`);
    out.push('');
  }
  if (includeSources) {
    out.push('## Sources');
    for (const src of brief.sources) out.push(`- [${src.id}] ${src.label}${src.author && !src.label.includes(src.author) ? `, ${src.author}` : ''}${src.at ? `, ${humanDate(src.at)}` : ''}: ${src.url}`);
  }
  return out.join('\n');
}

/** Confluence storage format with numbered footnotes that link to each source. */
export function toStorage(brief, { verifiedNote } = {}) {
  const num = new Map(brief.sources.map((s, i) => [s.id, i + 1]));
  const sup = (ids) => ids.filter((id) => num.has(id)).map((id) => `<sup><a href="${escapeXml(brief.sources[num.get(id) - 1].url)}">[${num.get(id)}]</a></sup>`).join('');
  const parts = [];
  parts.push(`<p><em>Sourced brief generated by Brief Factory on ${escapeXml(humanDate(brief.generatedAt))} from <a href="${escapeXml(brief.subject.url)}">${escapeXml(brief.subject.title)}</a>. Every line links to its source.</em></p>`);
  if (verifiedNote) parts.push(`<ac:structured-macro ac:name="info"><ac:rich-text-body><p>${escapeXml(verifiedNote)}</p></ac:rich-text-body></ac:structured-macro>`);
  for (const sec of brief.sections) {
    parts.push(`<h2>${escapeXml(sec.title)}</h2><ul>`);
    for (const l of sec.lines) parts.push(`<li>${escapeXml(l.text)}${sup(l.cites)}</li>`);
    parts.push('</ul>');
  }
  parts.push('<h2>Sources</h2><ol>');
  for (const s of brief.sources) parts.push(`<li><a href="${escapeXml(s.url)}">${escapeXml(s.label)}</a>${s.author && !s.label.includes(s.author) ? `, ${escapeXml(s.author)}` : ''}${s.at ? `, ${escapeXml(humanDate(s.at))}` : ''} <code>${escapeXml(s.id)}</code></li>`);
  parts.push('</ol>');
  return parts.join('');
}

const SNAPSHOT_VERSION = 2;
const sameLine = (text) => String(text || '').replace(/^No longer current:\s*/i, '').replace(/["'\u2018\u2019\u201C\u201D]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** A compact snapshot used to tell people what changed since the last brief. */
export function snapshotOf(brief) {
  return {
    v: SNAPSHOT_VERSION,
    at: brief.generatedAt,
    lines: brief.sections.flatMap((sec) => sec.lines.map((l) => ({ section: sec.key, key: sameLine(l.text), text: l.text }))),
  };
}

/**
 * What changed since the previous brief. A line is matched by its wording, not by where it sits, so a
 * decision that is still current is never reported as gone, and one that moved to "replaced" says so.
 * Snapshots from an older format are ignored.
 */
export function diffSnapshots(prev, curr) {
  if (!prev || prev.v !== SNAPSHOT_VERSION) return null;
  const before = new Map(prev.lines.map((l) => [l.key, l]));
  const after = new Map(curr.lines.map((l) => [l.key, l]));
  const added = curr.lines.filter((l) => !before.has(l.key));
  const removed = prev.lines.filter((l) => !after.has(l.key));
  const nowReplaced = curr.lines.filter((l) => before.has(l.key) && l.section === 'replaced' && before.get(l.key).section !== 'replaced');
  return { since: prev.at, added, removed, nowReplaced };
}
