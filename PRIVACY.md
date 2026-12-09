# Brief Factory privacy note

Brief Factory (Sourced Briefs for Jira and Confluence) runs entirely on Atlassian Forge.

- It reads Jira issues, comments, history and links, and Confluence pages, only when a user asks for a brief, and only what that user is allowed to see.
- It stores one small snapshot of each brief (the brief lines, not the full page or issue text) in Forge storage so it can show what changed since the last brief. Uninstalling the app deletes this data.
- It sends no data outside Atlassian. It makes no calls to external services and no calls to any language model.
- It does not collect analytics or personal data.

Contact: michael@brieffactory.com
