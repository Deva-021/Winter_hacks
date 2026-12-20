# Hackathon Kit — Winter Hacks 2026

Everything needed for submission: the 3-minute demo script, the writeup
template, and the rules checklist (Winter Hacks rulebook, Dec 17–20 2026).

## Rules checklist (verify before submitting)

- [x] Project **uses AWS and the video shows it** (Step Functions console,
      X-Ray map, API Gateway, Cognito sign-in — not just the writeup)
- [x] Built during the event window (repo history starts Dec 17, 2026)
- [x] Public repository (push this repo to GitHub, `git log` shows event dates)
- [x] Demo video ≤ 3 minutes, on YouTube (public/unlisted), link opens
      signed-out — test it
- [x] Writeup lists the AI coding tools used (fill in below)
- [x] One submission per team (Team **Attack on WIFI**, 4 members)
- [x] No old-project reuse — this codebase was created for Winter Hacks
- [x] Deployed on AWS Free Tier (costs ≈ $0, see COST_ESTIMATION.md)

## Demo script (2:55, timed)

**0:00–0:20 — The problem (screen: landing page)**
"A winter shaadi with 400 guests. Grandparents need warm seats away from
the draught. Eight guests use wheelchairs. And these two uncles must
never share a table. WarmSeatAI treats seating as a constraint
optimization problem — on AWS."

**0:20–0:50 — Data (screen: dashboard → guests → venue)**
Create wedding → "Load demo data" (400 guests, 48 tables, 70
constraints, one click — 600/1000-guest buttons also available). Show
the venue canvas: warm zone, draught corridor, accessible tables, head
tables. Show constraints: mandatory together, separated uncles,
guardians, VIP.

**0:50–1:35 — The solve (screen: optimizer)**
Hit **Generate plan**. "Behind this button: API Gateway → Lambda starts
a **Step Functions** execution — load, validate, **solve** (simulated
annealing over hard-feasible moves), validate again independently,
compare with the previous plan, persist." Open the plan: 400 seated,
no hard violations, **0 elderly in the draught corridor** (see the
comfort-heatmap layer + occupancy rings on the canvas), all 8
wheelchair users at accessible tables, the uncles apart. Use the
search box to spotlight a family. Click a guest:
*"Must-sit-together group…"*, *"Warm-zone seat (winter comfort)"* —
**every seat has an explanation.**

**1:35–2:15 — Late RSVP, zero disruption (screen: phone-ish window)**
Copy the Chopra invite code (Guests → Households). Open
`/rsvp/WS-…` — the family confirms all four members (+3 late). Submit.
"The response is idempotent, publishes an **EventBridge** event, and the
dashboard flags the plan for re-optimization." Re-run the optimizer:
**plan v2 seats 403 guests — 0 existing guests moved.** Show the
stability strip: "400 kept · 0 moved", then the **Insights** page:
RSVP timeline chart, and the **relationship graph** — spotlight
Rajesh Malhotra to show his dashed-red "never together" edge to
Suresh. If time allows: mention the 1000-guest demo solves in ~1.4s.

**2:15–2:45 — AWS-native proof (screen: AWS console)**
First flash the **Agent Control Center** (hub map, workflow trace,
approval queue) and **Live Ops** (QR invite, one-tap check-in) — "the
agents are real deterministic modules and this is their live telemetry;
AI assigns nothing — it explains and orchestrates." Then the AWS
console: Step Functions execution and its six steps. X-Ray trace map
through the workflow. CloudWatch structured logs. One sentence:
"Cognito identity, two API Gateways — the private one rejects this
anonymous curl with 401 — DynamoDB single table, S3 exports with
pre-signed URLs, CloudWatch alarms. Amplify hosts the frontend; the
backend is an explicit SAM stack — `scripts/smoke_test_aws.py` signs
in, seeds 400 guests, runs the workflow and verifies the plan on the
real cloud."

**2:45–2:55 — Close**
"Every guest has a place. Every constraint has a solution. WarmSeatAI."

## Writeup template (fill in, ~500 words)

> **Problem.** Winter weddings seat hundreds of guests under conflicting
> rules: family cohesion, accessibility, elderly comfort away from
> draughts, feuding relatives, and RSVPs that arrive after the plan is
> approved. Planners solve this with spreadsheets and tears.
>
> **What we built.** WarmSeatAI — a seating optimization platform with a
> real constraint engine (hard constraints are never traded against the
> soft score; the solver explains every assignment in plain language),
> stability-aware re-optimization (a late RSVP for +3 guests moved 0 of
> 400 seated guests in our measured run), an interactive SVG venue
> editor with thermal zones, a public invite-link RSVP flow with
> idempotency, plan versioning and approval, exports (CSV/PDF), audit
> logs, and role-based multi-user access.
>
> **Where AWS fits.** Cognito (hosted UI, PKCE) for identity; API Gateway
> twice — a Cognito-authorized private API and a throttled public RSVP
> API; Lambda for all business logic; **Step Functions** orchestrating the
> optimization workflow (load → validate → solve → validate → compare →
> persist, with retries and failure recording); DynamoDB single-table
> with conditional writes for optimistic concurrency; S3 for exports
> (pre-signed); **EventBridge** for RSVP domain events feeding the live
> activity stream; CloudWatch + X-Ray for logs, metrics, alarms and
> tracing; Amplify Hosting for the frontend. The same Python handlers and
> solver run locally (JSON store, local workflow runner) and in Lambda —
> deployed in Stockholm. See [the AWS evidence](AWS_RELEASE.md).
>
> **Cloud outcome.** The draft seated 400 guests. All eight wheelchair users had accessible tables and no elders were assigned to the draught. Three additional RSVPs left the original 400 at their tables.
>
> **AI tools used.** GitHub Copilot / ZCode (GLM) — assisted code
> generation, tests, and docs; all logic reviewed, tested and owned by the
> team.

## Team

**Attack on WIFI** — Devendra Reddy Kalthireddy (leader), Muzzammil
Shaik, Vivek Bammidi (+ 4th seat as registered on the event page).
