# Citation ids

| Prefix | Meaning | Example |
|---|---|---|
| `F-` | An issue field: summary, status, assignee, priority, due | `[F-due]` |
| `D` | Sentence n of the issue description | `[D1]` |
| `C<comment>.<n>` | Sentence n of a Jira comment | `[C10003.1]` |
| `H<id>` | A change in the issue history (status, assignee, due date, priority, resolution) | `[H5001]` |
| `L<id>` | An issue link such as "is blocked by" with the other issue's live status | `[L9001]` |
| `P<page>.<n>` | Block n of a Confluence page (sentence, decision, task or table row) | `[P777.2]` |
| `J-<KEY>` | The live Jira status of an issue mentioned on a Confluence page | `[J-MKT-42]` |

Several ids can share one bracket: `[F-status, F-assignee]`.
