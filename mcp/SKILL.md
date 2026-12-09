---
name: brief-factory-sourced-briefs
description: Use the Brief Factory MCP tools to brief Jira issues and Confluence pages with a citation on every claim, and to verify any summary you write before you present it as fact or publish it.
license: MIT
---

# Brief Factory MCP for outside agents

Connect your MCP client (Claude Code, Cursor, or any client that supports remote MCP servers) to:

```
https://mcp.atlassian.com/forge/<APP_ID>
```

A site admin must first turn on the Brief Factory tools in Atlassian Administration, under Apps, Sites, your site, Connected apps, Brief Factory, Tools. Your client then opens an Atlassian consent screen. Every tool runs with your own Jira and Confluence permissions.

## The rule

Never state a fact about a Jira issue or Confluence page unless you can cite it. Write the source id in square brackets after each claim, for example `Annual plans get a 20% discount [C10003.1].`

Citations come as markdown links like `[[C123.1]](url)`; keep them so every claim is clickable. `verify-sourced-draft` accepts them. The `sources` array gives id, label and url.

Decisions that a later decision replaced come back under "Replaced decisions (no longer current)" and in `replacedDecisions`. Never state those as current; say they were replaced and cite what replaced them.

## Tools

| Tool | Use it to |
|---|---|
| `get-sourced-brief` | Get a ready brief with ids on every line, plus flags and what changed since the last brief |
| `get-brief-evidence` | Look up facts and their ids, optionally filtered by a word |
| `verify-sourced-draft` | Check your draft. It re-reads the sources and returns every sentence that has no source, an unknown id, a quote that is not word for word, a number not in the source, or weak support |
| `publish-sourced-brief` | Publish a verified draft as a Confluence page with footnotes, or as a Jira comment. Ask the user first |

## Workflow for coding and research agents

1. Before you start work on a Jira issue, call `get-sourced-brief` with its key so you know what was decided and what is blocked.
2. When you write a status update, release note or handover, cite ids, then call `verify-sourced-draft` and fix every problem until it passes.
3. Publish only when the user asks.
