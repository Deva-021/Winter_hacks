# Planner services and human approval

| Planner responsibility | Source or action | Evidence in the application |
| --- | --- | --- |
| Guest intelligence | Guest API, CSV parser and household records | Guest list and attendance |
| Relationships | Stored together, separate, guardian and proximity rules | Constraint editor and relationship graph |
| Venue intelligence | Venue table coordinates, zones, accessible flags and capacities | Interactive floor planner |
| Optimization | Feasibility checks, heuristic search, independent validator | Job progress and a versioned draft |
| Accessibility | Eligibility checks and assignment validation | Wheelchair and thermal comfort metrics |
| Live operations | Check-in commands and public RSVP mutations | Activity feed and pending replan |
| Analytics | Aggregations from the current wedding and plan | Utilization, attendance and history |
| Communication | Household invite codes and RSVP event consumer | Public invitation and planner activity |

The agent center reads the current wedding. A planner can request a briefing through POST /api/v1/weddings/{weddingId}/briefing. The handler checks membership, calls the analytics service and extracts three numbers. With an enabled regional Bedrock model it uses Converse to summarize those numbers. If inference fails, the response identifies the direct-count source. The model has no seat-edit or approval tools. A planner reviews drafts, seat explanations and changes before approving.

The workflow worker propagates failures to Step Functions so the catch path can mark the job failed. Transient intermediate state is kept in private S3 objects. EventBridge may deliver an RSVP more than once. The consumer keys its activity row by event timestamp and ID so retries update the same entry.
