// One-click sample data so a judge on an empty site can see a full brief in under a minute.
const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content) => ({ type: 'doc', version: 1, content });

export async function listProjects(client) {
  const { route } = client;
  const res = await client.jira.user(route`/rest/api/3/project/search?maxResults=50&action=create`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Listing projects failed with status ${res.status}`);
  return ((await res.json()).values || []).map((x) => ({ key: x.key, name: x.name }));
}

async function post(client, path, body) {
  const res = await client.jira.user(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Creating sample data failed with status ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 201 || res.status === 200 ? res.json().catch(() => ({})) : {};
}

export async function seedDemo(client, projectKey) {
  const { route } = client;
  const typesRes = await client.jira.user(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, { headers: { Accept: 'application/json' } });
  if (!typesRes.ok) throw new Error(`Reading issue types failed with status ${typesRes.status}`);
  const types = ((await typesRes.json()).issueTypes || (await Promise.resolve([]))).filter((t) => !t.subtask);
  const type = types.find((t) => /task/i.test(t.name)) || types[0];
  if (!type) throw new Error('This project has no issue type we can create.');
  const due = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);

  const blocker = await post(client, route`/rest/api/3/issue`, { fields: {
    project: { key: projectKey }, issuetype: { id: type.id }, summary: 'Review EU consumer terms',
    description: doc(p('Outside counsel reviews the consumer terms for Germany, France and Spain.')),
  } });
  const main = await post(client, route`/rest/api/3/issue`, { fields: {
    project: { key: projectKey }, issuetype: { id: type.id }, summary: 'Launch EU pricing page', duedate: due,
    description: doc(
      p('Publish localized pricing for Germany, France and Spain before the Q1 campaign. The page must show prices in EUR including VAT.'),
      p('Who signs off on the final copy?'),
    ),
  } });
  const comments = [
    'We decided to show prices with VAT included for all three markets. Annual plans get a 15% discount.',
    `Legal review of the consumer terms is a risk for the date, ${blocker.key} is still waiting on outside counsel.`,
    'Agreed with finance: annual plans get a 20% discount instead of 15%. Next step: I will update the pricing table by Friday.',
    'Do we need a separate page for Switzerland, or is CHF out of scope?',
  ];
  for (const c of comments) await post(client, route`/rest/api/3/issue/${main.key}/comment`, { body: doc(p(c)) });
  try {
    await post(client, route`/rest/api/3/issueLink`, { type: { name: 'Blocks' }, inwardIssue: { key: blocker.key }, outwardIssue: { key: main.key } });
  } catch { /* some sites rename the Blocks link type; the brief still works without it */ }
  return { issueKey: main.key, blockerKey: blocker.key };
}
