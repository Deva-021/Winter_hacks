# How a seat is chosen

The output is a map from a confirmed guest ID to a table ID. A chair drawn in the hall illustrates membership at that table. The printed chart and API use table assignments.

## One late family

Gulmarg has 48 tables, three in the warm zone. The first run seats 400 guests. Four people are on the Chopra invitation, one already confirmed. A reply accepting all four increases the attendance by three. Keeping the first draft approved gives the next run a reference even after it writes another draft.

| Decision | Simple alternative | WarmSeatAI | Where to see it |
| --- | --- | --- | --- |
| Together rules | Assign people one by one and risk a split | Merge overlapping mandatory groups with union-find and check contradictory pairs | Family rules |
| Scarce accessible tables | Fill by guest list order | Place locked and returning groups first where legal. Prioritise wheelchair needs among remaining groups | Seating studio |
| No direct fit | Stop when the first group cannot fit | Try bounded relocations, restoring the assignment and score on failure | Create plan |
| Winter comfort | Choose the nearest empty chair | Compare legal tables by elder draught risk, weighted disruption and cost | Thermal and guest explanations |
| Late replies | Start the plan over | Anchor to the approved chart and count returning guests separately | Review seating plan |
| Manual change | Trust the displayed capacity | Resubmit the whole assignment and independently check the rules | Floor map → Manual editor |

The comparison explains design choices. No timing advantage over another solver was measured.

## Trace the implementation

1. [Input adapter](../backend/src/solver_io.py) selects confirmed guests and supplies previous assignments. [Model](../backend/src/solver/model.py) builds groups, locks and conflicts. If A must sit with B, and B with C, the three consume three places together. A mandatory separation between A and C makes that input contradictory.
2. [Construction](../backend/src/solver/construct.py) filters infeasible candidates and tries to repair gaps. The search is bounded. A failed repair alone cannot prove impossibility.
3. [Scoring](../backend/src/solver/costs.py) tracks affected tables and households incrementally. The best-plan rank compares the number of elders in a draught, weighted stability cost and total cost in that order. Total cost includes family splits, relationships, warmth, distance, VIP requests, stability and table spread. Warmth is a preference. Mandatory separation, together groups, capacity, locks and wheelchair compatibility are binding.
4. [Annealing](../backend/src/solver/anneal.py) explores moves and swaps, allowing some temporary cost increases. It retains the best recorded state. A targeted pass looks for ways to reduce elder exposure. FEASIBLE means the checks passed. Global optimality is unproven.
5. [Independent validator](../backend/src/solver/validate.py) reads raw assignments and rules. The workflow checks again before persistence. Approval checks current attendance. An illegal manual move returns a validation error and does not replace an approved chart.
6. [Version comparison](../backend/src/plans_jobs.py) distinguishes guests added, guests departed and guests who changed tables. In the AWS check, stability was 400 / (400 + 0) = 100%. A table merely gaining a new guest does not count as a table affected by a move.

## Reproduce and interpret

Run `python scripts/winter_demo.py` for an in-memory example. Run `python -m pytest backend/tests -q` for the integration and solver cases. [Recorded solver medians](benchmarks.json) across three runs were 0.21 seconds at 100 guests, 0.99 at 400 and 1.81 at 1,000. These are earlier local measurements. They exclude network, queue, rendering and authentication time.

The [thermal finder](../frontend/src/lib/thermal.ts) counts free seats by table and filters by zone, party size and accessibility. A table must fit the whole party. A matching table is a candidate until the solver checks the full rules. The [route preview](../frontend/src/lib/aisle.ts) is a separate visual check. See [venue scope](VENUE_REVIEW.md).
