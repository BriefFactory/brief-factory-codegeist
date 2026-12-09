import React, { useEffect, useState } from 'react';
import {
  Box, Button, ButtonGroup, CodeBlock, DynamicTable, EmptyState, Heading, Inline, Link, Lozenge, ProgressBar,
  SectionMessage, Select, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, TextArea, Tooltip, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const FLAG_LABELS = {
  overdue: ['Overdue', 'removed'],
  blocker: ['Blocked', 'removed'],
  risk: ['Risk', 'moved'],
  unanswered: ['Unanswered', 'new'],
  superseded: ['Superseded', 'default'],
  'stale-page': ['Stale page', 'moved'],
  'no-owner': ['No owner', 'moved'],
  drift: ['Page and Jira disagree', 'removed'],
};

const STATUS = {
  verified: ['Verified', 'success'],
  weak: ['Weak support', 'moved'],
  unsupported: ['No source', 'removed'],
  'unknown-source': ['Unknown source', 'removed'],
  'quote-mismatch': ['Quote not found', 'removed'],
  'number-mismatch': ['Number not in source', 'removed'],
};

const lineStyle = xcss({ paddingBlock: 'space.050' });
const cardStyle = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });

function Flags({ flags }) {
  return (
    <Inline space="space.050" shouldWrap>
      {Object.entries(flags || {}).map(([k, n]) => FLAG_LABELS[k] ? <Lozenge key={k} appearance={FLAG_LABELS[k][1]}>{`${FLAG_LABELS[k][0]}: ${n}`}</Lozenge> : null)}
    </Inline>
  );
}

function Cites({ ids, sources }) {
  return (
    <Inline space="space.050">
      {ids.map((id) => {
        const i = sources.findIndex((s) => s.id === id);
        if (i < 0) return null;
        const s = sources[i];
        return (
          <Tooltip key={id} content={`${s.label}${s.author && !s.label.includes(s.author) ? `, ${s.author}` : ''} (${id})`}>
            <Link href={s.url} openNewTab>{`[${i + 1}]`}</Link>
          </Tooltip>
        );
      })}
    </Inline>
  );
}

function BriefTab({ data }) {
  const { brief, changes } = data;
  return (
    <Stack space="space.200">
      {changes && (changes.added.length || changes.removed.length || (changes.nowReplaced || []).length) ? (
        <SectionMessage appearance="information" title={`Since your last brief (${new Date(changes.since).toLocaleDateString()})`}>
          {changes.added.slice(0, 5).map((l, i) => <Text key={`a${i}`}>{`New: ${l.text}`}</Text>)}
          {(changes.nowReplaced || []).slice(0, 3).map((l, i) => <Text key={`n${i}`}>{`Now replaced: ${l.text.replace(/^No longer current:\s*/i, '')}`}</Text>)}
          {changes.removed.slice(0, 3).map((l, i) => <Text key={`r${i}`}>{`Gone: ${l.text}`}</Text>)}
        </SectionMessage>
      ) : null}
      {brief.sections.map((sec) => (
        <Stack key={sec.key} space="space.050">
          <Heading size="xsmall">{sec.title}</Heading>
          {sec.lines.map((l, i) => (
            <Box key={i} xcss={lineStyle}>
              <Inline space="space.075" shouldWrap alignBlock="center">
                <Text>{l.text}</Text>
                <Cites ids={l.cites} sources={brief.sources} />
                {l.flags.map((f) => FLAG_LABELS[f] ? <Lozenge key={f} appearance={FLAG_LABELS[f][1]}>{FLAG_LABELS[f][0]}</Lozenge> : null)}
              </Inline>
            </Box>
          ))}
        </Stack>
      ))}
      <Text size="small">{`${brief.sources.length} sources cited from ${brief.cardCount} pieces of evidence. No AI wrote this brief: every line is taken from the item and its linked work.`}</Text>
    </Stack>
  );
}

function EvidenceTab({ evidence }) {
  const head = { cells: [{ key: 'id', content: 'Id', width: 12 }, { key: 'kind', content: 'Type', width: 12 }, { key: 'text', content: 'Evidence' }, { key: 'src', content: 'Source', width: 22 }] };
  const rows = evidence.map((c) => ({
    key: c.id,
    cells: [
      { key: 'id', content: c.id },
      { key: 'kind', content: <Lozenge>{c.kind}</Lozenge> },
      { key: 'text', content: c.text },
      { key: 'src', content: <Link href={c.url} openNewTab>{c.author ? `${c.source}` : c.source}</Link> },
    ],
  }));
  return <DynamicTable head={head} rows={rows} rowsPerPage={15} />;
}

function VerifyTab({ markdown }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const run = async () => {
    setBusy(true);
    setRes(await invoke('verifyDraft', { draft }));
    setBusy(false);
  };
  const v = res?.verification;
  return (
    <Stack space="space.150">
      <Text>Paste any summary of this item, written by a person or an AI. Each sentence needs a source id like [C10001.1]. Brief Factory re-reads the sources and checks every claim, quote and number.</Text>
      <TextArea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="- Annual plans get a 20% discount [C10003.1]." resize="vertical" minimumRows={6} />
      <ButtonGroup>
        <Button appearance="primary" onClick={run} isDisabled={!draft.trim() || busy}>{busy ? 'Checking...' : 'Check every claim'}</Button>
        <Button onClick={() => setDraft(markdown)}>Start from the generated brief</Button>
      </ButtonGroup>
      {res && !res.ok ? <SectionMessage appearance="error"><Text>{res.error}</Text></SectionMessage> : null}
      {v ? (
        <Stack space="space.100">
          <SectionMessage appearance={v.passed ? 'success' : 'warning'} title={v.passed ? 'Every claim is backed by its source' : 'Some claims are not backed by their sources'}>
            <Text>{`${v.verified} of ${v.claimCount} claims verified (${v.coverage}%).`}</Text>
          </SectionMessage>
          <ProgressBar value={v.coverage / 100} appearance={v.passed ? 'success' : 'default'} />
          {v.results.map((r, i) => (
            <Box key={i} xcss={cardStyle}>
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center"><Lozenge appearance={STATUS[r.status]?.[1] || 'default'}>{STATUS[r.status]?.[0] || r.status}</Lozenge><Text>{r.sentence}</Text></Inline>
                {r.reasons.map((x, j) => <Text key={j} size="small">{x}</Text>)}
              </Stack>
            </Box>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

function PublishTab({ markdown, product }) {
  const [spaces, setSpaces] = useState(null);
  const [space, setSpace] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  useEffect(() => { invoke('listSpaces', {}).then((r) => setSpaces(r.ok ? r.spaces : [])); }, []);
  const go = async (target) => {
    setBusy(true);
    setRes(await invoke('publish', { target, spaceId: space?.value }));
    setBusy(false);
  };
  return (
    <Stack space="space.150">
      <Text>Publishing re-reads every source and verifies the brief again first. If any line is no longer backed by its source, nothing is published.</Text>
      {spaces === null ? <Spinner /> : (
        <Select
          placeholder={spaces.length ? 'Choose a Confluence space' : 'No space you can edit was found'}
          options={spaces.map((s) => ({ label: `${s.name} (${s.key})`, value: s.id }))}
          onChange={setSpace}
          value={space}
        />
      )}
      <ButtonGroup>
        <Button appearance="primary" isDisabled={busy || (!space && product === 'jira')} onClick={() => go('confluence')}>Publish as a Confluence page</Button>
        {product === 'jira' ? <Button isDisabled={busy} onClick={() => go('comment')}>Post as a Jira comment</Button> : null}
      </ButtonGroup>
      {res ? (
        res.ok && res.published
          ? <SectionMessage appearance="success" title="Published"><Link href={res.url} openNewTab>{res.title || 'Open it'}</Link></SectionMessage>
          : <SectionMessage appearance="error" title="Not published"><Text>{res.error || res.message}</Text></SectionMessage>
      ) : null}
      <Heading size="xxsmall">Markdown with citations, for any other tool</Heading>
      <CodeBlock language="markdown" text={markdown} showLineNumbers={false} />
    </Stack>
  );
}

export function BriefView({ product }) {
  const [data, setData] = useState(null);
  const load = async () => {
    setData(null);
    setData(await invoke('getBrief', {}));
  };
  useEffect(() => { load(); }, []);
  if (!data) return <Inline space="space.100" alignBlock="center"><Spinner /><Text>Reading the item, its comments, history and linked work...</Text></Inline>;
  if (!data.ok) return <SectionMessage appearance="error" title="Could not build the brief"><Text>{data.error}</Text></SectionMessage>;
  if (!data.brief.sections.length) return <EmptyState header="Nothing to brief yet" description="Add a description, comments or links, then refresh." />;
  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Flags flags={data.brief.flags} />
        <Button appearance="subtle" onClick={load}>Refresh</Button>
      </Inline>
      <Tabs id="bf-tabs">
        <TabList>
          <Tab>Brief</Tab>
          <Tab>{`Evidence (${data.evidence.length})`}</Tab>
          <Tab>Check a draft</Tab>
          <Tab>Publish</Tab>
        </TabList>
        <TabPanel><Box xcss={xcss({ paddingTop: 'space.150' })}><BriefTab data={data} /></Box></TabPanel>
        <TabPanel><Box xcss={xcss({ paddingTop: 'space.150' })}><EvidenceTab evidence={data.evidence} /></Box></TabPanel>
        <TabPanel><Box xcss={xcss({ paddingTop: 'space.150' })}><VerifyTab markdown={data.markdown} /></Box></TabPanel>
        <TabPanel><Box xcss={xcss({ paddingTop: 'space.150' })}><PublishTab markdown={data.markdown} product={product} /></Box></TabPanel>
      </Tabs>
    </Stack>
  );
}
