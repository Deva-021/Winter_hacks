# WarmSeatAI | Shaadi Seating Solver

[Open the wedding](https://main.d2oy1l8w463155.amplifyapp.com/) · [Run the demo](RELEASE_HANDOFF.md) · [AWS evidence](AWS_RELEASE.md)

## The wedding problem

Everyone would like a warm seat. Some guests need an accessible table. A family wants to sit together, yet Rajesh and Suresh Malhotra must sit apart. Three relatives confirm after the planner has already approved a seating chart. A useful planner has to explain who moved, who stayed and why.

WarmSeatAI assigns guests to **tables**. The 3D scene places chairs around each table for orientation. It does not specify a chair number or certify aisle and door clearances. A venue coordinator should confirm physical access before printing a plan.

![Kashmir invitation](screenshots/gulmarg-entrance.jpg)

## Latest release

Start an independent wedding from the dashboard and switch events on desktop or mobile. Search households before copying a private RSVP link or opening an email draft. A family can decline together, update wheelchair needs or add a plus-one after approval. Manual moves on the floor map use the existing validation and draft API. The hall adds occupancy labels, zoom, reset, full screen and an estimated route from the entrance.

[Algorithm comparisons](ALGORITHMS.md) · [Venue review and limits](VENUE_REVIEW.md) · [Short submission](SUBMISSION.md)

## What changed

- **An entrance for first visits.** Select Enter the wedding for a 12-second journey through four flower-covered arches to the mandap. The camera moves through 3D geometry. Instanced petals, brass, candles and a Blender stage sit against an original generated winter palace backdrop. Sound is opt-in. Skip intro, Escape, replay, reduced motion and a fallback without WebGL keep the planner reachable. Direct invitations and sign-in links bypass the film.
- **Two separate scenarios.** Srinagar glasshouse starts with 13 warm tables. Gulmarg palace keeps just three heated tables, including the two head tables. Each creates an independent wedding with 400 confirmed guests out of 417 invitees, 117 households, 48 tables and 70 rules. Both use the same roster so a planner can compare the effect of scarce heating.
- **A room you can inspect.** Drag to rotate, scroll to zoom, search by guest or table, change the view and open individual tables. Thermal displays capacity, open places and elder counts by zone. Filter for a late party and wheelchair access. That filter checks available space. The full solver checks the family rules before a proposal can be approved.
- **A safer replan.** The app checks for changes in who is attending and wheelchair compatibility even if the headcount is unchanged. It reads across pages of plans to locate the approved version. New proposals stay drafts until approved. A new demo cannot replace an existing guest list.

![The mandap in the live entrance](screenshots/gulmarg-mandap.jpg)

## How the solver decides

1. **Build the input.** Only confirmed guests participate. The approved guest-to-table map supplies the reference for stability and table locks. Mandatory together rules merge people into indivisible groups using union-find. Contradictory rules, invalid locks and insufficient capacity can stop a run before search.
2. **Find legal seats.** Keep eligible groups at their approved tables where possible. For unplaced groups, prioritise wheelchair requirements, elders, warmth preference, group size and relationship pressure. Reject candidates that break capacity, accessibility, separation or locks. Rank feasible placements by elder exposure, movement cost and preference cost.
3. **Repair a tight fit.** If a group has no space, try bounded relocations of other groups. When no feasible placement is found, the planner gets reasons to review. Search is bounded, so failure does not always prove that no arrangement exists.
4. **Improve the draft.** Simulated annealing explores legal moves and swaps. Incremental scoring updates affected costs for household splits, relationships, thermal comfort, walking distance, VIP preferences, occupancy and stability. A targeted pass searches for safer seats for elders. The best plan is ranked first by elders in the draught, then weighted disruption, then total cost. Thermal comfort is a preference. Capacity, wheelchair compatibility, locks and mandatory family rules remain binding.
5. **Validate independently.** A separate validator reads raw assignments and checks coverage, table IDs, capacity, wheelchair compatibility and hard rules. The workflow checks again before persistence. Approval checks against current attendance. The solver reports a feasible proposal without claiming a globally optimal arrangement.
6. **Explain the difference.** The app compares returning guest IDs across versions. Stability equals returning guests who kept their table divided by returning guests. New arrivals and departures are reported separately. A table that gains a new arrival alone does not count as a table affected by a move.

## What the demonstration proves

The live AWS test used Gulmarg. The first draft assigned **400 guests**, with zero elders in the draught. The operator approved version 1, then confirmed all four Chopra household members using the public RSVP API. One already had a seat. Version 2 seated **403** and kept **400** returning guests at their tables. Version 1 remained approved. This is a measured outcome for the fixture. A full room, unavailable accessible spaces or conflicting locks can require moves or a change in the venue.

![Local planner thermal view](screenshots/gulmarg-thermal.jpg)

## Implementation map

| Responsibility | Main files |
|---|---|
| Next.js, React, TypeScript and Three.js entrance | `frontend/src/components/Procession.tsx`, `venue3d/procession.ts`, `procession.css` |
| Room and thermal views | `frontend/src/components/venue3d/buildScene.ts`, `FloorCanvas.tsx`, `ThermalPanel.tsx`, `frontend/src/lib/thermal.ts` |
| Wedding data and RSVP handling | `backend/src/demodata.py`, `api_handlers.py`, `rsvp_handlers.py`, `db.py` |
| Planning and independent verification | `backend/src/solver/`, `solver_io.py`, `steps.py`, `plans_jobs.py` |
| AWS workflow and infrastructure | `backend/statemachine/optimization.asl.json`, `infrastructure/template.yaml`, `infrastructure/hosting.yaml` |
| Release and checks | `scripts/direct_release.py`, `verify_aws.py`, `check_cloud_solver.py`, `package_release.py` |

## Creative references

The supplied wedding photographs informed the brass, flowers, evening mountain light and stage. The supplied `refer.mp4` and [Kage](https://mengto.github.io/kage/) informed the title reveal and movement through a gateway. The site uses its own generated Kashmir artwork, Web Audio chimes and Three.js camera path. The existing Blender asset comes from `scripts/build_venue_asset.py`. The entrance renders in the browser. It does not require a downloaded movie or a Blender installation.


## Entrance and seating repair update

The existing Blender mandap asset is rendered with Three.js. A curved camera path passes through the floral arches. The entrance plays automatically after Enter the wedding and can be explored with scroll or the keyboard-accessible timeline. Open reception finishes the tour. The planner has additional Balcony and Guest arrival views and an updated sign-in backdrop.

The seating repair tries a single relocation first, then a bounded search of two relocations. A failed branch restores both assignments and scoring state. The independent validator still checks the completed plan. A regression fixture requires two occupants to move before a wheelchair guest and their companion can share the accessible table.

The attached improvement notes also propose adaptive large-neighbourhood search, exact subproblem objectives and benchmarks beyond 1,000 guests. Those remain research and testing work. Thermal zones still come from the planner. The separate Cognito flow keeps its existing email configuration.

Local verification for this update includes 37 backend tests, 24 frontend tests, CDK synthesis, CloudFormation lint and a successful Next.js production build. The entrance timeline also passed a keyboard check in Chromium. See [release evidence](AWS_RELEASE.md) for Amplify job 6 and the AWS scenario.
