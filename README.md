# Brief Factory: Sourced Briefs for Jira and Confluence

Every claim comes with its source.

Brief Factory is an Atlassian Forge app that turns a Jira issue or a Confluence page into a short brief where every line links to the exact comment, field, history entry, linked issue or page it came from. It then checks any rewrite of that brief, by a person, Rovo or an outside AI agent, claim by claim against freshly read sources, and refuses to publish claims that the sources do not back.

Built for Atlassian Codegeist 2026.

## What it does

- **Sourced brief, in Jira and Confluence.** An issue panel in Jira and a byline item under every Confluence page show: snapshot (status, owner, priority, due date and how late it is), goal, what is decided (with replaced decisions marked), blockers and risks, open questions nobody has answered, next steps, changes in the last 14 days, related pages (with stale pages flagged) and, on Confluence pages, places where the page and Jira disagree.
- **What changed since your last brief.** Each brief is compared with the last one, so a returning teammate sees only what is new.
- **Check a draft.** Paste any summary. Each sentence must cite a source id. The verifier re-reads the sources and flags sentences with no source, unknown ids, quotes that are not word for word, numbers that are not in the source, and weak support.
- **Publish with footnotes.** Publish the brief, or a verified rewrite, as a Confluence page with numbered footnotes that link to every source, or as a Jira comment. Publishing verifies again and fails closed.
- **Rovo agent, Rovo skill and MCP server.** The same four actions power the "Brief Factory" Rovo agent, a reusable `sourced-brief` Rovo skill, and the "Brief Factory MCP" server (`rovo:mcp`), so Rovo Studio agents and outside MCP clients get the same cite-or-drop guarantee. See `mcp/SKILL.md`.
- **Sample data in one click.** A Jira global page creates a realistic launch issue with comments, a missed due date and a blocking issue, so anyone can see a full brief on an empty site.

## No language model inside the app

Every brief line is extracted from the source, so it is correct by construction and costs nothing to run. Writing happens in Rovo or in the user's own agent. Brief Factory supplies the evidence and checks the writing. The app makes no Forge LLM calls and no calls outside Atlassian.

## Citation ids

| Prefix | Meaning |
|---|---|
| `F-status`, `F-assignee`, `F-due`, `F-priority`, `F-summary` | Issue fields |
| `D3` | Sentence 3 of the issue description |
| `C10003.1` | Sentence 1 of comment 10003 |
| `H5001` | History entry 5001 (status, assignee, due date, priority, resolution) |
| `L9001` | Issue link 9001 with the other issue's live status |
| `P777.2` | Block 2 of Confluence page 777 |
| `J-MKT-42` | Live Jira status of an issue mentioned on a page |

Ids are stable across runs, so an agent's citations survive a re-fetch.

## Permissions and safety

- Jira data is read as the user (`asUser`), so the brief only contains what the person asking can see.
- A Jira module cannot always call Confluence as the user. In that case the app checks the user's permission on each page with the Confluence permission check API before reading it, and skips any page it cannot confirm (fail closed). From Jira, it only publishes into spaces whose home page the user can edit.
- The user's account id always comes from the Forge context, never from model inputs. Issue keys and page ids are validated.
- Writes (`publish-sourced-brief`) use `actionVerb: CREATE`, so Rovo asks the user to confirm.

## Project layout

```
manifest.yml              Forge modules, actions, Rovo agent, skill and MCP server
src/core/                 Pure engine: text, evidence, brief, verify, render (no Forge imports)
src/services/             Jira and Confluence REST adapters, sample data
src/app.js                Use cases shared by UI, Rovo actions and MCP tools
src/index.js              Forge resolver and action handlers
src/forge.js              The only file that touches the Forge runtime
src/frontend/             UI Kit: issue panel, page byline, Jira global page
prompts/agent.md          Rovo agent prompt
skills/sourced-brief/     Rovo skill (SKILL.md and references)
mcp/SKILL.md              Open-source skill for outside MCP clients
test/                     26 offline tests, including a fake Atlassian site
```

## Develop

```
npm install
npm test                                  # offline tests, no Atlassian account needed
node scripts/validate-manifest.cjs        # offline manifest schema check
npx forge login                           # needs an Atlassian API token
npx forge register "Brief Factory: Sourced Briefs"
npx forge deploy
npx forge install --site <your-site>.atlassian.net --product jira
npx forge install --site <your-site>.atlassian.net --product confluence
```

## License

MIT, Brief Factory.
