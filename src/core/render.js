// Turn a verified markdown draft into Confluence storage format and Jira ADF, with numbered footnotes.
import { citationsIn, stripCitations, indexCards, unlinkCitations } from './evidence.js';
import { escapeXml, humanDate } from './text.js';

function inlineXml(text) {
  return escapeXml(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/_([^_]+)_/g, '<em>$1</em>');
}

/** Render a markdown draft whose citations have already been verified. */
export function draftToStorage(markdown, cards, { title, subjectUrl, note } = {}) {
  const byId = indexCards(cards);
  const order = [];
  const num = (id) => {
    if (!order.includes(id)) order.push(id);
    return order.indexOf(id) + 1;
  };
  const sups = (line) => citationsIn(line).filter((id) => byId.has(id)).map((id) => `<sup><a href="${escapeXml(byId.get(id).url)}">[${num(id)}]</a></sup>`).join('');
  const out = [];
  if (subjectUrl) out.push(`<p><em>Sourced brief published with Brief Factory from <a href="${escapeXml(subjectUrl)}">${escapeXml(title || subjectUrl)}</a>. Every line links to its source.</em></p>`);
  if (note) out.push(`<ac:structured-macro ac:name="info"><ac:rich-text-body><p>${escapeXml(note)}</p></ac:rich-text-body></ac:structured-macro>`);
  let list = false;
  let skip = false;
  for (const raw of unlinkCitations(markdown).split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h && /^sources\b/i.test(h[2])) { skip = true; continue; }
    if (h) skip = false;
    if (skip) continue;
    const bullet = /^([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (list && !bullet) { out.push('</ul>'); list = false; }
    if (!line || /^#\s/.test(line) || /^_?generated .*brief factory/i.test(line)) continue;
    if (h) { out.push(`<h${Math.max(2, h[1].length)}>${inlineXml(stripCitations(h[2]))}</h${Math.max(2, h[1].length)}>`); continue; }
    if (bullet) {
      if (!list) { out.push('<ul>'); list = true; }
      out.push(`<li>${inlineXml(stripCitations(bullet[2]))}${sups(bullet[2])}</li>`);
      continue;
    }
    out.push(`<p>${inlineXml(stripCitations(line))}${sups(line)}</p>`);
  }
  if (list) out.push('</ul>');
  out.push('<h2>Sources</h2><ol>');
  for (const id of order) {
    const c = byId.get(id);
    out.push(`<li><a href="${escapeXml(c.url)}">${escapeXml(c.label)}</a>${c.author && !c.label.includes(c.author) ? `, ${escapeXml(c.author)}` : ''}${c.at ? `, ${escapeXml(humanDate(c.at))}` : ''} <code>${escapeXml(id)}</code></li>`);
  }
  out.push('</ol>');
  return out.join('');
}

/** Jira comment ADF: the brief as bullets, each ending in links to its sources. */
export function draftToAdf(markdown, cards, { note } = {}) {
  const byId = indexCards(cards);
  const content = [];
  const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
  const linkNodes = (ids) => ids.filter((id) => byId.has(id)).flatMap((id) => [text(' '), text(`[${id}]`, [{ type: 'link', attrs: { href: byId.get(id).url } }])]);
  content.push({ type: 'paragraph', content: [text('Sourced brief by Brief Factory. Every line links to its source.', [{ type: 'em' }])] });
  if (note) content.push({ type: 'paragraph', content: [text(note)] });
  let list = null;
  let skip = false;
  for (const raw of unlinkCitations(markdown).split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h && /^sources\b/i.test(h[2])) { skip = true; continue; }
    if (h) skip = false;
    if (skip || !line || /^#\s/.test(line) || /^_?generated .*brief factory/i.test(line)) continue;
    const bullet = /^([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (h) { list = null; content.push({ type: 'heading', attrs: { level: Math.min(6, Math.max(3, h[1].length + 1)) }, content: [text(stripCitations(h[2]))] }); continue; }
    const body = bullet ? bullet[2] : line;
    const para = { type: 'paragraph', content: [text(stripCitations(body)), ...linkNodes(citationsIn(body))] };
    if (bullet) {
      if (!list) { list = { type: 'bulletList', content: [] }; content.push(list); }
      list.content.push({ type: 'listItem', content: [para] });
    } else { list = null; content.push(para); }
  }
  return { type: 'doc', version: 1, content };
}
