// A realistic marketing launch issue used by the tests and the demo seeder.
const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content) => ({ type: 'doc', version: 1, content });
const user = (displayName) => ({ accountId: displayName.toLowerCase(), displayName });

export const NOW = '2026-12-10T15:00:00.000Z';

export const issueBundle = {
  site: 'https://demo.atlassian.net',
  now: NOW,
  issue: {
    key: 'MKT-42',
    fields: {
      summary: 'Launch EU pricing page',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: user('Priya Shah'),
      reporter: user('Dana Lee'),
      priority: { name: 'High' },
      duedate: '2026-12-05',
      created: '2026-11-20T10:00:00.000Z',
      updated: '2026-12-09T12:00:00.000Z',
      description: doc(
        p('Publish localized pricing for Germany, France and Spain before the Q1 campaign. The page must show prices in EUR including VAT.'),
        p('Who signs off on the final copy?'),
      ),
      issuelinks: [
        { id: '9001', type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'LEGAL-7', fields: { summary: 'Review EU consumer terms', status: { name: 'In Review', statusCategory: { key: 'indeterminate' } } } } },
        { id: '9002', type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'WEB-3', fields: { summary: 'Add currency switcher', status: { name: 'Done', statusCategory: { key: 'done' } } } } },
      ],
      comment: {
        comments: [
          { id: '10001', author: user('Dana Lee'), created: '2026-11-24T09:00:00.000Z', body: doc(p('We decided to show prices with VAT included for all three markets. Annual plans get a 15% discount.')) },
          { id: '10002', author: user('Marco Rossi'), created: '2026-11-28T14:00:00.000Z', body: doc(p('Legal review of the consumer terms is a risk for the date, LEGAL-7 is still waiting on outside counsel.')) },
          { id: '10003', author: user('Priya Shah'), created: '2026-12-02T16:30:00.000Z', body: doc(p('Agreed with finance: annual plans get a 20% discount instead of 15%. Next step: I will update the pricing table by Friday.')) },
          { id: '10004', author: user('Priya Shah'), created: '2026-12-08T11:00:00.000Z', body: doc(p('Do we need a separate page for Switzerland, or is CHF out of scope?')) },
        ],
      },
    },
  },
  changelog: [
    { id: '5001', author: user('Priya Shah'), created: '2026-12-01T09:00:00.000Z', items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] },
    { id: '5002', author: user('Dana Lee'), created: '2026-11-21T09:00:00.000Z', items: [{ field: 'duedate', fromString: '2026-11-30', toString: '2026-12-05' }] },
  ],
  pages: [
    {
      id: '777',
      title: 'EU pricing launch plan',
      url: 'https://demo.atlassian.net/wiki/spaces/MKT/pages/777',
      lastUpdated: '2026-08-01T10:00:00.000Z',
      lastUpdatedBy: 'Dana Lee',
      blocks: [
        { type: 'paragraph', text: 'This plan covers the EU pricing launch for the Q1 campaign.', attrs: {} },
        { type: 'decision', text: 'Prices are shown in EUR only.', attrs: { state: 'DECIDED' } },
      ],
    },
  ],
};

export const pageInput = {
  site: 'https://demo.atlassian.net',
  now: NOW,
  page: {
    id: '888',
    title: 'Q1 campaign status',
    url: 'https://demo.atlassian.net/wiki/spaces/MKT/pages/888',
    lastUpdated: '2026-12-09T10:00:00.000Z',
    lastUpdatedBy: 'Dana Lee',
    blocks: [
      { type: 'paragraph', text: 'The Q1 campaign starts on January 12 across 3 markets.', attrs: {} },
      { type: 'decision', text: 'We will use the new pricing page as the campaign landing page.', attrs: { state: 'DECIDED' } },
      { type: 'paragraph', text: 'The EU pricing page (MKT-42) is done and live.', attrs: {} },
      { type: 'task', text: 'Add currency switcher WEB-3', attrs: { state: 'TODO', due: '2026-12-01', assignee: '@Marco Rossi' } },
      { type: 'task', text: 'Book the launch webinar', attrs: { state: 'TODO', due: null, assignee: null } },
      { type: 'paragraph', text: 'Is the webinar recorded for the partner portal?', attrs: {} },
    ],
  },
  referencedIssues: [
    { key: 'MKT-42', summary: 'Launch EU pricing page', status: 'In Progress', category: 'indeterminate' },
    { key: 'WEB-3', summary: 'Add currency switcher', status: 'Done', category: 'done' },
  ],
};
