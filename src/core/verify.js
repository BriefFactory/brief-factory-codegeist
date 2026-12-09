// The cite-or-drop verifier. Any draft (written by a person, Rovo or an outside agent) is checked
// sentence by sentence against freshly fetched evidence. The agent cannot supply its own sources.
import { citationsIn, stripCitations, indexCards, unlinkCitations } from './evidence.js';
import { normalize, extractNumbers, contentWords, splitSentences, humanDate } from './text.js';

// Quote matching ignores the difference between double and single quotation marks.
const fold = (s) => normalize(s).replace(/"/g, "'");
const maskNumbers = (s) => fold(s).replace(/\d[\d,]*(?:\.\d+)?/g, '#');

const QUOTE_RE = /["\u201C]([^"\u201D]{4,400})["\u201D]/g;

function supportText(card) {
  return [card.text, card.label, card.author, card.at ? String(card.at).slice(0, 10) : '', card.at ? humanDate(card.at) : '', card.support || '',
    ...Object.values(card.meta || {}).filter((v) => typeof v === 'string' || typeof v === 'number')].join(' ');
}

function numberSet(text) {
  const set = new Set(extractNumbers(text));
  // Allow 2026-12-15 style dates to support "15", "12" and "2026".
  for (const m of String(text).matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    set.add(m[1]); set.add(String(Number(m[2]))); set.add(String(Number(m[3])));
  }
  return set;
}

/** Split a markdown draft into checkable claims, skipping headings, blank lines and the Sources list. */
export function draftClaims(markdown) {
  const claims = [];
  let inSources = false;
  for (const raw of unlinkCitations(markdown).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,6}\s/.test(line)) { inSources = /^#{1,6}\s*sources\b/i.test(line); continue; }
    if (inSources) continue;
    const body = line.replace(/^([-*+]|\d+[.)])\s+/, '');
    if (/^_?generated .*brief factory/i.test(body)) continue;
    // A citation covers the uncited sentences just before it in the same line or bullet.
    const parts = splitSentences(body);
    const merged = [];
    for (const p of parts) {
      if (merged.length && /^\[[^\]]+\]\.?$/.test(p)) merged[merged.length - 1] += ` ${p}`;
      else merged.push(p);
    }
    const pending = [];
    for (const p of merged) {
      const ids = citationsIn(p);
      if (!ids.length) { pending.push(p); continue; }
      for (const q of pending.splice(0)) claims.push(`${q} [${ids.join(', ')}]`);
      claims.push(p);
    }
    claims.push(...pending);
  }
  return claims;
}

function isStructural(sentence) {
  if (citationsIn(sentence).length) return false;
  const plain = stripCitations(sentence);
  if (/^generated .* by brief factory/i.test(plain)) return true;
  return contentWords(plain).length < 2 && !extractNumbers(plain).length && !/"/.test(plain);
}

/**
 * Verify one sentence. Returns { status, reasons, cites }.
 * status: verified | weak | unsupported | unknown-source | quote-mismatch | number-mismatch | structural
 */
export function verifySentence(sentence, byId) {
  if (isStructural(sentence)) return { sentence, status: 'structural', reasons: [], cites: [] };
  const cites = [...new Set(citationsIn(sentence))];
  if (!cites.length) return { sentence, status: 'unsupported', reasons: ['No citation. Add a source id like [C10001.1] or drop the sentence.'], cites };
  const unknown = cites.filter((id) => !byId.has(id));
  if (unknown.length) return { sentence, status: 'unknown-source', reasons: [`Unknown source id: ${unknown.join(', ')}. It is not in the evidence for this item.`], cites };

  const cited = cites.map((id) => byId.get(id));
  const corpus = cited.map(supportText).join(' ');
  const corpusNorm = normalize(corpus);
  const plain = stripCitations(sentence);

  const corpusFold = fold(corpus);
  const corpusMasked = maskNumbers(corpus);
  const quotes = [...plain.matchAll(QUOTE_RE)].map((m) => m[1]);
  for (const raw of quotes) {
    const qn = fold(raw).replace(/\u2026$/, '').replace(/\.\.\.$/, '');
    if (corpusFold.includes(qn)) continue;
    // Same words, different number: report the number, not a vague missing quote.
    const have = numberSet(corpus);
    if (corpusMasked.includes(maskNumbers(raw).replace(/\u2026$/, '').replace(/\.\.\.$/, ''))) {
      const bad = [...new Set(extractNumbers(raw))].filter((n) => !have.has(n));
      if (bad.length) return { sentence, status: 'number-mismatch', reasons: [`${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} not in the cited source${cites.length > 1 ? 's' : ''}. The rest of the quote matches.`], cites };
    }
    return { sentence, status: 'quote-mismatch', reasons: [`The quote "${raw}" does not appear word for word in ${cites.join(', ')}.`], cites };
  }

  const have = numberSet(corpus);
  const missing = [...new Set(extractNumbers(plain))].filter((n) => !have.has(n));
  if (missing.length) {
    return { sentence, status: 'number-mismatch', reasons: [`${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the cited source${cites.length > 1 ? 's' : ''}.`], cites };
  }

  // A sentence that is mostly a verified quote is framing around evidence, so the framing words are not held to the source.
  const quoted = contentWords(quotes.join(' ')).length;
  const allWords = contentWords(plain).length;
  if (quotes.length && allWords && quoted / allWords >= 0.5) return { sentence, status: 'verified', reasons: [], cites };
  const words = contentWords(plain.replace(QUOTE_RE, ' '));
  const corpusWords = new Set(contentWords(corpus));
  const overlap = words.length ? words.filter((w) => corpusWords.has(w) || [...corpusWords].some((c) => c.length > 4 && (c.startsWith(w.slice(0, 5)) || w.startsWith(c.slice(0, 5))))).length / words.length : 1;
  if (overlap < 0.34) {
    return { sentence, status: 'weak', reasons: [`Only ${Math.round(overlap * 100)}% of the sentence's key words appear in the cited source. Check that the source says this.`], cites };
  }
  return { sentence, status: 'verified', reasons: [], cites };
}

const FAILING = new Set(['unsupported', 'unknown-source', 'quote-mismatch', 'number-mismatch']);

/** Verify a whole draft against an evidence set. */
export function verifyDraft(markdown, cards) {
  const byId = indexCards(cards);
  const results = draftClaims(markdown).map((s) => verifySentence(s, byId));
  const claims = results.filter((r) => r.status !== 'structural');
  const counts = {};
  for (const r of claims) counts[r.status] = (counts[r.status] || 0) + 1;
  const failing = claims.filter((r) => FAILING.has(r.status));
  const verified = claims.filter((r) => r.status === 'verified').length;
  return {
    passed: failing.length === 0 && claims.length > 0,
    claimCount: claims.length,
    verified,
    coverage: claims.length ? Math.round((verified / claims.length) * 100) : 0,
    counts,
    results: claims,
  };
}

export function verificationNote(v) {
  return `Brief Factory checked ${v.claimCount} claims: ${v.verified} verified against their sources${v.counts.weak ? `, ${v.counts.weak} with weak support` : ''}.`;
}
