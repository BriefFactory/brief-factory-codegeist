// Text utilities shared by every part of the engine. Pure functions, no Forge imports.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Normalize text for containment checks: case, curly quotes, dashes, whitespace. */
export function normalize(s) {
  return String(s || '')
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Split a paragraph into sentences without breaking on common abbreviations or decimals. */
export function splitSentences(paragraph) {
  const text = String(paragraph || '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const out = [];
  let start = 0;
  const re = /([.!?])(["')\]]*)\s+(?=["'(\[]?[A-Z0-9@#])/g;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[1].length + m[2].length;
    const before = text.slice(Math.max(start, end - 6), end);
    if (/\b(e\.g|i\.e|vs|etc|Mr|Ms|Dr|No|approx)\.$/i.test(before)) continue;
    out.push(text.slice(start, end).trim());
    start = re.lastIndex;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out.filter(Boolean);
}

/** Extract numeric tokens (1,200 -> 1200, 12.5%, $40k) for number support checks. */
export function extractNumbers(s) {
  const text = String(s || '').replace(/\[[A-Za-z][A-Za-z0-9.\-]*\]/g, ' ');
  const out = [];
  const re = /(?<![A-Za-z0-9])\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s?(%|k|m|bn)?(?![A-Za-z0-9])/gi;
  let m;
  while ((m = re.exec(text))) {
    let n = m[1].replace(/,/g, '');
    if (m[2]) n += '.' + m[2];
    out.push(n);
  }
  return out;
}

const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have he her his i if in into is it its ' +
  'me my no not of on or our she so that the their them then there these they this to too was we were what when where which who ' +
  'will with would you your yes also just than very about over after before should may might must been being per via up out all any').split(' '));

/** Content words for lexical support scoring. */
export function contentWords(s) {
  return normalize(s)
    .replace(/\[[a-z][a-z0-9.\-]*\]/g, ' ')
    .split(/[^a-z0-9%$]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** "2026-12-15" -> "Dec 15, 2026" so a human-readable date in a draft still matches. */
export function humanDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

export function daysBetween(aIso, bIso) {
  const a = Date.parse(aIso);
  const b = Date.parse(bIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

export function truncate(s, n = 280) {
  const t = String(s || '').trim();
  return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, '') + '\u2026';
}

/**
 * Convert Atlassian Document Format into blocks: [{ type, text, attrs }].
 * Keeps decision items and task items as their own blocks so the engine can treat them specially.
 */
export function adfToBlocks(adf) {
  const blocks = [];
  if (!adf || typeof adf !== 'object') return blocks;

  const inline = (node) => {
    if (!node) return '';
    switch (node.type) {
      case 'text': return node.text || '';
      case 'hardBreak': return ' ';
      case 'mention': return node.attrs?.text ? (node.attrs.text.startsWith('@') ? node.attrs.text : '@' + node.attrs.text) : '@someone';
      case 'emoji': return node.attrs?.text || '';
      case 'date': {
        const ts = Number(node.attrs?.timestamp);
        return Number.isFinite(ts) ? humanDate(new Date(ts).toISOString()) : '';
      }
      case 'status': return node.attrs?.text || '';
      case 'inlineCard': return node.attrs?.url || '';
      default: return (node.content || []).map(inline).join('');
    }
  };

  const walk = (node, ctx = {}) => {
    if (!node) return;
    const t = node.type;
    if (t === 'decisionItem') {
      blocks.push({ type: 'decision', text: inline(node).trim(), attrs: { state: node.attrs?.state || 'DECIDED' } });
      return;
    }
    if (t === 'taskItem') {
      const dateNode = (node.content || []).find((c) => c.type === 'date');
      const mention = (node.content || []).find((c) => c.type === 'mention');
      blocks.push({
        type: 'task',
        text: inline(node).trim(),
        attrs: {
          state: node.attrs?.state || 'TODO',
          due: dateNode ? new Date(Number(dateNode.attrs.timestamp)).toISOString().slice(0, 10) : null,
          assignee: mention?.attrs?.text || null,
        },
      });
      return;
    }
    if (t === 'heading') {
      blocks.push({ type: 'heading', text: inline(node).trim(), attrs: { level: node.attrs?.level || 1 } });
      return;
    }
    if (t === 'paragraph' || t === 'codeBlock') {
      const text = inline(node).trim();
      if (text) blocks.push({ type: ctx.inList ? 'listItem' : 'paragraph', text, attrs: {} });
      return;
    }
    if (t === 'tableRow') {
      const cells = (node.content || []).map((c) => inline(c).trim());
      if (cells.some(Boolean)) blocks.push({ type: 'tableRow', text: cells.join(' | '), attrs: { cells } });
      return;
    }
    const inList = ctx.inList || t === 'bulletList' || t === 'orderedList';
    for (const c of node.content || []) walk(c, { inList });
  };

  walk(adf);
  return blocks.filter((b) => b.text);
}

/** Minimal Confluence storage (XHTML) to blocks, used when ADF is not available. */
export function storageToBlocks(xhtml) {
  const html = String(xhtml || '');
  const blocks = [];
  const decode = (s) => s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const re = /<(h[1-6]|p|li|tr)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[1].toLowerCase();
    const text = decode(m[2]);
    if (!text) continue;
    blocks.push({ type: tag.startsWith('h') ? 'heading' : tag === 'li' ? 'listItem' : tag === 'tr' ? 'tableRow' : 'paragraph', text, attrs: {} });
  }
  return blocks;
}

export function escapeXml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
