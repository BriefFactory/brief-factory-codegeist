// Evidence cards: every fact the brief can use, each with a stable id and a link to where it came from.
import { adfToBlocks, splitSentences, humanDate, truncate } from './text.js';

/**
 * Card ids are typed and stable across runs so an agent's citations survive a re-fetch:
 *   F-<field>        issue field (F-status, F-assignee, F-due, F-summary, F-priority)
 *   D<n>             sentence n of the issue description
 *   C<commentId>.<n> sentence n of a comment
 *   H<historyId>     a change in the issue history (status, assignee, due date)
 *   L<linkId>        an issue link (blocks, is blocked by, relates to)
 *   P<pageId>.<n>    block n of a linked Confluence page
 *   J-<KEY>          live status of a Jira issue referenced from a Confluence page
 */
export const CARD_TOKEN_RE = /^(?:F-[a-z]+|D\d+|C\d+\.\d+|H\d+|L\d+|P\d+\.\d+|J-[A-Z][A-Z0-9]*-\d+)$/;

/** Turn linked citations, [[C1.2]](https://...) or [C1.2](https://...), back into plain [C1.2]. */
export function unlinkCitations(text) {
  return String(text || '')
    .replace(/\[(\[[^\[\]\s]+\])\]\(\s*https?:\/\/[^)\s]*\)/g, '$1')
    .replace(/\[([A-Z][A-Za-z0-9.\-]*(?:\s*,\s*[A-Z][A-Za-z0-9.\-]*)*)\]\(\s*https?:\/\/[^)\s]*\)/g, '[$1]');
}

/** Make every plain [id] citation that matches a card a clickable link, for agents that render markdown. */
export function linkCitations(text, cards) {
  const byId = indexCards(cards);
  return String(text || '').replace(/\[([^\[\]]{1,120})\](?!\()/g, (m, inner) => {
    const parts = inner.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length || !parts.every((x) => CARD_TOKEN_RE.test(x) && byId.has(x))) return m;
    return parts.map((id) => `[[${id}]](${byId.get(id).url})`).join(' ');
  });
}

/** Return the citation ids in a sentence. Accepts [C1.2], [C1.2, D3] and [C1.2][D3]. */
export function citationsIn(sentence) {
  const ids = [];
  for (const m of String(sentence || '').matchAll(/\[([^\[\]]{1,120})\]/g)) {
    const parts = m[1].split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length && parts.every((x) => CARD_TOKEN_RE.test(x))) ids.push(...parts);
  }
  return ids;
}

export function stripCitations(sentence) {
  return String(sentence || '').replace(/\[([^\[\]]{1,120})\]/g, (all, inner) => {
    const parts = inner.split(/[,;\s]+/).filter(Boolean);
    return parts.length && parts.every((x) => CARD_TOKEN_RE.test(x)) ? '' : all;
  }).replace(/\s+([.,;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
}

function issueUrl(site, key) {
  return `${site}/browse/${key}`;
}

function displayName(user) {
  return user?.displayName || null;
}

/** Build evidence cards for a Jira issue bundle. */
export function issueEvidence(bundle) {
  const { site = '', issue, changelog = [], pages = [] } = bundle;
  const f = issue.fields || {};
  const key = issue.key;
  const url = issueUrl(site, key);
  const cards = [];
  const push = (c) => cards.push({ author: null, at: null, meta: {}, ...c });

  push({ id: 'F-summary', kind: 'field', label: `${key} summary`, text: f.summary || '', url, at: f.updated });
  if (f.status) {
    push({
      id: 'F-status', kind: 'field', label: `${key} status`, url, at: f.updated,
      text: `${key} is ${f.status.name}`,
      meta: { status: f.status.name, category: f.status.statusCategory?.key || null },
    });
  }
  push({
    id: 'F-assignee', kind: 'field', label: `${key} assignee`, url,
    text: f.assignee ? `${key} is assigned to ${displayName(f.assignee)}` : `${key} has no assignee`,
    meta: { assignee: displayName(f.assignee) },
  });
  if (f.priority) push({ id: 'F-priority', kind: 'field', label: `${key} priority`, url, text: `${key} priority is ${f.priority.name}`, meta: { priority: f.priority.name } });
  if (f.duedate) {
    push({
      id: 'F-due', kind: 'field', label: `${key} due date`, url,
      text: `${key} is due ${f.duedate} (${humanDate(f.duedate)})`,
      meta: { due: f.duedate },
    });
  }

  // Description, sentence by sentence.
  let n = 0;
  for (const block of adfToBlocks(f.description)) {
    if (block.type === 'heading') continue;
    const sentences = block.type === 'decision' || block.type === 'task' ? [block.text] : splitSentences(block.text);
    for (const s of sentences) {
      n += 1;
      push({ id: `D${n}`, kind: block.type === 'decision' ? 'decision' : 'description', label: `${key} description`, text: s, url, at: f.created, author: displayName(f.reporter), meta: { blockType: block.type, ...block.attrs } });
    }
  }

  // Comments, sentence by sentence.
  for (const c of f.comment?.comments || []) {
    const curl = `${url}?focusedCommentId=${c.id}`;
    let i = 0;
    for (const block of adfToBlocks(c.body)) {
      const sentences = block.type === 'decision' || block.type === 'task' ? [block.text] : splitSentences(block.text);
      for (const s of sentences) {
        i += 1;
        push({ id: `C${c.id}.${i}`, kind: 'comment', label: `Comment by ${displayName(c.author) || 'unknown'}`, text: s, url: curl, author: displayName(c.author), at: c.created, meta: { commentId: c.id, blockType: block.type, ...block.attrs } });
      }
    }
  }

  // History: status, assignee, due date and priority changes.
  for (const h of changelog) {
    for (const item of h.items || []) {
      if (!['status', 'assignee', 'duedate', 'priority', 'resolution'].includes(item.field)) continue;
      const from = item.fromString || 'none';
      const to = item.toString || 'none';
      push({
        id: `H${h.id}`, kind: 'history', label: `${key} history`, url, author: displayName(h.author), at: h.created,
        text: `${displayName(h.author) || 'Someone'} changed ${item.field === 'duedate' ? 'the due date' : item.field} of ${key} from ${from} to ${to} on ${humanDate(h.created)}`,
        meta: { field: item.field, from, to },
      });
      break; // one card per history entry keeps ids stable
    }
  }

  // Issue links.
  for (const l of f.issuelinks || []) {
    const other = l.inwardIssue || l.outwardIssue;
    if (!other) continue;
    const phrase = l.inwardIssue ? l.type?.inward : l.type?.outward;
    const st = other.fields?.status;
    push({
      id: `L${l.id}`, kind: 'link', label: `${key} ${phrase} ${other.key}`, url: issueUrl(site, other.key),
      text: `${key} ${phrase} ${other.key} (${other.fields?.summary || ''}), which is ${st?.name || 'unknown'}`,
      meta: { phrase, otherKey: other.key, otherStatus: st?.name || null, otherCategory: st?.statusCategory?.key || null },
    });
  }

  // Linked Confluence pages.
  for (const p of pages) cards.push(...pageEvidence(p, { site }));

  return cards.filter((c) => c.text && c.text.trim());
}

/** Build evidence cards for a Confluence page: decisions, tasks and paragraph sentences. */
export function pageEvidence(page, { referencedIssues = [], site = '' } = {}) {
  const cards = [];
  let n = 0;
  for (const block of page.blocks || []) {
    if (block.type === 'heading') continue;
    const sentences = ['decision', 'task', 'tableRow'].includes(block.type) ? [block.text] : splitSentences(block.text);
    for (const s of sentences) {
      n += 1;
      cards.push({
        id: `P${page.id}.${n}`,
        kind: block.type === 'decision' ? 'decision' : block.type === 'task' ? 'task' : 'page',
        label: page.title,
        text: truncate(s, 600),
        url: page.url,
        author: page.lastUpdatedBy || null,
        at: page.lastUpdated || null,
        meta: { pageId: page.id, blockType: block.type, ...block.attrs },
      });
    }
  }
  for (const ri of referencedIssues) {
    cards.push({
      id: `J-${ri.key}`, kind: 'jira', label: `${ri.key} (live)`, url: issueUrl(site, ri.key), author: null, at: ri.updated || null,
      text: `${ri.key} (${ri.summary}) is ${ri.status} in Jira`,
      meta: { key: ri.key, status: ri.status, category: ri.category, assignee: ri.assignee || null },
    });
  }
  return cards;
}

/** Find Jira issue keys mentioned in a page's text or smart links. */
export function findIssueKeys(blocks) {
  const keys = new Set();
  for (const b of blocks || []) {
    for (const m of String(b.text).matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/g)) keys.add(m[1]);
  }
  return [...keys];
}

export function indexCards(cards) {
  return new Map(cards.map((c) => [c.id, c]));
}

export const OWN_BRIEF_MARKER = 'Sourced brief published with Brief Factory';

/** True for pages this app published itself. They must never be used as evidence for a new brief. */
export function isOwnBrief(page) {
  if (!page) return false;
  if (/^Sourced brief:/i.test(page.title || '')) return true;
  return (page.blocks || []).slice(0, 3).some((b) => String(b.text || '').startsWith(OWN_BRIEF_MARKER));
}
