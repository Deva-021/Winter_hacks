# Cost Estimation

Free-Tier-first model (per the event rules: building on the AWS Free
Tier counts in full; a new account also includes $200 in credits).

| Service | Usage pattern (hackathon demo) | Free-tier allowance | Expected cost |
|---|---|---|---|
| Amplify Hosting | 1 SSR app, low traffic | build+host; ~$0.01/min build beyond free, 15 GB/mo transfer | ~$0–1/mo |
| Cognito | 1–5 users, hosted UI | 50,000 MAUs free | $0 |
| API Gateway (×2 REST) | hundreds of calls, demo + judges | 1M calls/mo free (12 mo) | $0 |
| Lambda (×4) | seconds of solve time; 0.7s per 400-guest run | 1M requests + 400k GB-s free (always) | $0 |
| Step Functions | a handful of executions | 4,000 state transitions free (12 mo) — one 400-guest run ≈ 10 transitions | $0 |
| DynamoDB on-demand | single-table, tiny reads/writes | 25 GB + 25 RCU/WCU free (always) | $0 |
| S3 | a few export files | 5 GB free (12 mo) | $0 |
| EventBridge | a few RSVP events | free tier custom events | $0 |
| X-Ray | traced demo requests | 100k traces/mo free | $0 |
| CloudWatch | logs + 2 alarms | logs 5 GB ingest free; alarms ~$0.10 each | <$1 |

**Expected total for the event: $0–2.** Tear down with
`aws cloudformation delete-stack --stack-name warmseat-dev` and nothing
bills afterwards.

Cost discipline built in: on-demand billing everywhere (no provisioned
capacity), public API throttled at 5 rps, exports pre-signed with 15-min
expiry, log retention 30 days, and the SAM template contains nothing
with an idle cost beyond the two ~$0.10 alarms.
