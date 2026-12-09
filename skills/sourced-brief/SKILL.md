---
name: sourced-brief
description: Build a brief of a Jira issue or Confluence page where every claim cites its source, rewrite it for an audience, and verify the rewrite claim by claim before showing or publishing it.
compatibility: Jira, with Confluence optional. Works on the issue or page the user is viewing, or on a key or page id.
license: MIT
allowed-tools: get-sourced-brief get-brief-evidence verify-sourced-draft publish-sourced-brief
---

# Sourced brief

Use this skill when a user wants a summary, status update, catch-up, handover note or stakeholder brief of a Jira issue or a Confluence page, or wants an existing summary checked.

## Steps

1. Call `get-sourced-brief`. Pass `issueKey` (for example `MKT-42`) or `pageId` when the user names one; otherwise pass nothing and the current item is used.
2. Decisions: state only `currentDecisions` as the current position. Anything in `replacedDecisions` (also the section "Replaced decisions (no longer current)") was overruled; if you mention it, say it was replaced and cite the replacement.
3. Read the `flags` first. They count overdue work, blockers, unanswered questions, superseded decisions, stale pages and page and Jira disagreements. Lead with them.
4. If the user wants another format, rewrite the brief. Keep the ids in square brackets at the end of each sentence. Copy numbers, names and dates exactly.
5. Call `verify-sourced-draft` with your draft. Fix every problem it lists:
   - `unsupported`: add the right id from the brief or from `get-brief-evidence`, or remove the sentence.
   - `unknown-source`: the id does not exist. Look it up with `get-brief-evidence`.
   - `quote-mismatch`: a quoted phrase is not word for word in the source. Copy the exact words or drop the quote marks and paraphrase.
   - `number-mismatch`: a number is not in the cited source. Use the source's number.
   - `weak`: the cited source shares few words with the sentence. Check you cited the right source.
6. Verify again until `passed` is true, then show the draft and say how many claims were verified.
7. Publish with `publish-sourced-brief` only when the user asks. It verifies again and refuses to publish unsupported claims.

See `references/citation-ids.md` for what each id prefix means.
