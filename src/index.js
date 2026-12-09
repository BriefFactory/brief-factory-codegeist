// Forge entry points: the UI resolver, and the Rovo actions that the agent and the MCP server expose.
import Resolver from '@forge/resolver';
import { atlassianFor, siteUrl, store } from './forge.js';
import { linkCitations } from './core/evidence.js';
import { getBrief, verify, publish, resolveSubject, evidenceView, UserError } from './app.js';
import { listProjects, seedDemo } from './services/seed.js';

function productOf(ctx) {
  const t = ctx?.extension?.type || '';
  return t.startsWith('confluence') ? 'confluence' : 'jira';
}

function errorMessage(e) {
  if (e instanceof UserError) return e.message;
  console.error(e);
  if (e.status === 404) return 'That item was not found, or you do not have access to it.';
  if (e.status === 403 || e.status === 401) return `You do not have permission to do that.${e.reason ? ` (${e.reason})` : ''}`;
  if (e.status === 400 && e.reason) return `Atlassian rejected the request: ${e.reason}`;
  if (e.status && e.reason) return `Atlassian returned an error (${e.status}): ${e.reason}`;
  return `Something went wrong: ${String(e.message || e).slice(0, 200)}`;
}

// ---------- UI resolver ----------
const resolver = new Resolver();

async function uiSetup(req) {
  const ctx = req.context;
  const site = await siteUrl({ siteUrl: ctx.siteUrl });
  const { atl, client } = await atlassianFor({ accountId: ctx.accountId, site, context: productOf(ctx) });
  return { atl, client, ctx };
}

const safe = (fn) => async (req) => {
  try {
    return { ok: true, ...(await fn(req)) };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
};

resolver.define('getBrief', safe(async (req) => {
  const { atl, ctx } = await uiSetup(req);
  const subject = resolveSubject(req.payload || {}, ctx);
  const { brief, markdown, changes } = await getBrief(atl, subject, { store, userId: ctx.accountId });
  const { cards, ...view } = brief;
  return { brief: view, evidence: evidenceView(brief, 400), markdown, changes };
}));

resolver.define('verifyDraft', safe(async (req) => {
  const { atl, ctx } = await uiSetup(req);
  const { verification } = await verify(atl, resolveSubject({}, ctx), req.payload.draft);
  return { verification };
}));

resolver.define('listSpaces', safe(async (req) => {
  const { atl } = await uiSetup(req);
  return { spaces: await atl.listSpaces() };
}));

resolver.define('publish', safe(async (req) => {
  const { atl, ctx } = await uiSetup(req);
  const { target, spaceId, draft } = req.payload || {};
  return publish(atl, resolveSubject({}, ctx), { target, spaceId, draft });
}));

resolver.define('listProjects', safe(async (req) => {
  const { client } = await uiSetup(req);
  return { projects: await listProjects(client) };
}));

resolver.define('seedDemo', safe(async (req) => {
  const { client } = await uiSetup(req);
  const key = String(req.payload?.projectKey || '');
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key)) throw new UserError('Pick a project first.');
  return seedDemo(client, key);
}));

export const handler = resolver.getDefinitions();

// ---------- Rovo actions (also exposed as MCP tools) ----------
async function actionSetup(payload, context) {
  const site = await siteUrl({ payloadContext: payload?.context });
  const product = payload?.context?.confluence ? 'confluence' : 'jira';
  // accountId always comes from the Forge context, never from the model's inputs.
  const { atl } = await atlassianFor({ accountId: context?.principal?.accountId || context?.accountId, site, context: product });
  return { atl, userId: context?.principal?.accountId || context?.accountId, subject: resolveSubject(payload || {}, payload?.context || {}) };
}

const action = (fn) => async (payload, context) => {
  try {
    return await fn(payload || {}, context || {});
  } catch (e) {
    return { error: errorMessage(e) };
  }
};

const decisionLines = (brief, key) => (brief.sections.find((x) => x.key === key)?.lines || []).map((l) => linkCitations(`${l.text} [${l.cites.join(', ')}]`, brief.cards));

export const getSourcedBrief = action(async (payload, context) => {
  const { atl, subject, userId } = await actionSetup(payload, context);
  const { brief, markdown, changes } = await getBrief(atl, subject, { store, userId });
  return {
    subject: brief.subject,
    flags: brief.flags,
    brief: linkCitations(markdown, brief.cards),
    currentDecisions: decisionLines(brief, 'decisions'),
    replacedDecisions: decisionLines(brief, 'replaced'),
    changesSinceLastBrief: changes ? { since: changes.since, added: changes.added.map((l) => l.text), removed: changes.removed.map((l) => l.text), nowReplaced: (changes.nowReplaced || []).map((l) => l.text) } : null,
    sources: brief.sources.map((s) => ({ id: s.id, label: s.label, url: s.url })),
    instructions: 'Cite with the markdown links exactly as they appear, like [[C123.1]](url), so every citation is clickable; never write a bare id. Keep every citation when you rewrite this. State only currentDecisions as the current position. Anything in replacedDecisions is no longer current: if you mention it, say it was replaced and cite the replacement. Run verify-sourced-draft on your rewrite before showing or publishing it.',
  };
});

export const getEvidence = action(async (payload, context) => {
  const { atl, subject } = await actionSetup(payload, context);
  const { brief } = await getBrief(atl, subject);
  const q = String(payload.query || '').toLowerCase().trim();
  let ev = evidenceView(brief, 400);
  if (q) ev = ev.filter((c) => `${c.text} ${c.source} ${c.author || ''}`.toLowerCase().includes(q));
  return { subject: brief.subject, count: ev.length, evidence: ev.slice(0, 60) };
});

export const verifySourcedDraft = action(async (payload, context) => {
  const { atl, subject } = await actionSetup(payload, context);
  const { verification } = await verify(atl, subject, payload.draft);
  return {
    passed: verification.passed,
    coverage: verification.coverage,
    claims: verification.claimCount,
    verified: verification.verified,
    problems: verification.results.filter((r) => r.status !== 'verified').map((r) => ({ sentence: r.sentence, status: r.status, reason: r.reasons[0] })),
  };
});

export const publishSourcedBrief = action(async (payload, context) => {
  const { atl, subject } = await actionSetup(payload, context);
  const res = await publish(atl, subject, { draft: payload.draft, target: payload.target === 'comment' ? 'comment' : 'confluence', spaceId: payload.spaceId });
  return {
    published: res.published,
    url: res.url || null,
    title: res.title || null,
    message: res.message || (res.published ? `Published. ${res.verification.verified} of ${res.verification.claimCount} claims verified.` : undefined),
    problems: res.published ? [] : res.verification.results.filter((r) => r.status !== 'verified').map((r) => ({ sentence: r.sentence, status: r.status, reason: r.reasons[0] })),
  };
});
