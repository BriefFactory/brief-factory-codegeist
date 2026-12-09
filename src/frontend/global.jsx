import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Heading, Link, List, ListItem, SectionMessage, Select, Spinner, Stack, Text } from '@forge/react';
import { invoke, router } from '@forge/bridge';

function Start() {
  const [projects, setProjects] = useState(null);
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  useEffect(() => { invoke('listProjects', {}).then((r) => setProjects(r.ok ? r.projects : [])); }, []);
  const seed = async () => {
    setBusy(true);
    setRes(await invoke('seedDemo', { projectKey: project?.value }));
    setBusy(false);
  };
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="large">Brief Factory: sourced briefs</Heading>
        <Text>Every claim comes with its source. Brief Factory turns a Jira issue or a Confluence page into a short brief where each line links to the comment, field, history entry, linked issue or page it came from. It then checks any rewrite, by a person, Rovo or an outside AI agent, claim by claim before it can be published.</Text>
      </Stack>
      <Stack space="space.100">
        <Heading size="small">Where to find it</Heading>
        <List type="unordered">
          <ListItem><Text>Jira: open any issue and select "Sourced brief" in the issue panel.</Text></ListItem>
          <ListItem><Text>Confluence: select "Sourced brief" under the page title.</Text></ListItem>
          <ListItem><Text>Rovo: chat with the "Brief Factory" agent, or add the Brief Factory tools to your own agent.</Text></ListItem>
          <ListItem><Text>Any MCP client: connect to the Brief Factory MCP server (see the app listing for setup).</Text></ListItem>
        </List>
      </Stack>
      <Stack space="space.100">
        <Heading size="small">Try it with sample data</Heading>
        <Text>Creates two issues in the project you choose: a launch task with a description, four comments, a due date in the past and a blocking issue.</Text>
        {projects === null ? <Spinner /> : (
          <Select placeholder="Choose a project" options={projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))} onChange={setProject} value={project} />
        )}
        <Button appearance="primary" isDisabled={!project || busy} onClick={seed}>{busy ? 'Creating...' : 'Create sample issues'}</Button>
        {res ? (res.ok
          ? <SectionMessage appearance="success" title="Sample issues created"><Text>{`Open ${res.issueKey} and look for the Sourced brief panel.`}</Text><Button onClick={() => router.navigate(`/browse/${res.issueKey}`)}>{`Open ${res.issueKey}`}</Button></SectionMessage>
          : <SectionMessage appearance="error"><Text>{res.error}</Text></SectionMessage>) : null}
      </Stack>
      <Text size="small">No language model runs inside this app. Rovo agents and outside agents do the writing; Brief Factory supplies the evidence and checks the result.</Text>
      <Link href="https://payhip.com/BriefFactory" openNewTab>Brief Factory</Link>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><Start /></React.StrictMode>);
