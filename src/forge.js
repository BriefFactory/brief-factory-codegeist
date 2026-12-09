// The only file that touches the Forge runtime. Everything else is plain, testable JavaScript.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { makeAtlassian } from './services/atlassian.js';

export const store = {
  get: (key) => kvs.get(key),
  set: (key, value) => kvs.set(key, value),
};

export function rawClient({ accountId, site, context }) {
  return {
    route,
    accountId,
    site,
    context,
    jira: { user: (r, init) => api.asUser().requestJira(r, init), app: (r, init) => api.asApp().requestJira(r, init) },
    confluence: { user: (r, init) => api.asUser().requestConfluence(r, init), app: (r, init) => api.asApp().requestConfluence(r, init) },
  };
}

/** Work out the site URL from whatever context Forge gave us. */
export async function siteUrl({ siteUrl: fromUi, payloadContext } = {}) {
  if (fromUi) return fromUi.replace(/\/$/, '');
  const url = payloadContext?.jira?.url || payloadContext?.confluence?.url;
  if (url) {
    try { return new URL(url).origin; } catch { /* fall through */ }
  }
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
    if (res.ok) return (await res.json()).baseUrl;
  } catch { /* Jira may not be installed */ }
  return '';
}

export async function atlassianFor({ accountId, site, context }) {
  const client = rawClient({ accountId, site, context });
  return { atl: makeAtlassian(client), client };
}
