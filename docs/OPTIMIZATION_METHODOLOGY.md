# Optimization Methodology

## The mathematical model

Decision variables (conceptually): `x[g][t] = 1` iff guest *g* is seated at
table *t*. Every attending guest is assigned exactly once:
`Σ_t x[g][t] = 1`.

### Hard constraints — never traded, no exceptions

| # | Constraint | Enforcement |
|---|---|---|
| 1 | One seat per guest | structural (unit→table map) |
| 2 | Only attending guests seated | input filter (`rsvpStatus = confirmed`) |
| 3 | Table capacity `Σ_g x[g][t] ≤ capacity[t]` | feasibility filter |
| 4 | Wheelchair users → accessible tables only | feasibility filter |
| 5 | Separated guests never share a table `x[a][t] + x[b][t] ≤ 1` | feasibility filter (enemy sets) |
| 6 | Mandatory together-groups share one table | structural (guests merged into *units* via union-find) |
| 7 | Locks (guest→table, locked tables) | feasibility filter |
| 8 | No assignment to non-existent tables | pre-validation |

Pre-validation reports infeasibility with **human reasons**
("Group of 12 exceeds every table capacity", "6 wheelchair guests but 4
accessible seats", "contradictory together+separate for Rajesh and Suresh").
A hard violation can never be bought back by a better score — soft cost
is only ever computed on hard-feasible states.

### Soft constraints (weighted objective, lower = better)

```
TotalCost = w_household   · Σ_households (tables_spanned − 1)      family cohesion
          + w_rel   · Σ_pairs penalty(strength, same/near/away)    relationships, guardians
          + w_thermal   · (elderly@neutral=1, elderly@draught=2,   winter comfort
                            adult@draught=0.5)
          + w_dist   · min(capped walk-distance beyond entrance)   elderly walking distance
          + w_vip     · (VIP away from head table)                VIP seating
          + w_stab     · (guest moved vs approved plan)            stability
          + w_spread   · (tables opened)                           table fill
```

Defaults (tunable per wedding + per run in the UI): household 10,
relationship 6, thermal 8, distance 4, vip 5, accessibility 9 (reserved —
accessibility is HARD, never a weight), stability 12, spread 1.

The elderly walking-distance penalty is **capped** (`≤ 1.5 · w_dist`) so
that thermal comfort always dominates distance: a far warm table beats a
near draughty one.

## Choosing between feasible plans

With the default settings, compare the number of elderly guests in draughts first, the number of returning guests who change tables second, and the weighted total third. A zero thermal or stability weight disables that priority. This ordering governs best-plan selection, while the annealer may explore less attractive intermediate plans. Only hard-feasible moves are permitted. Elder warmth remains a preference. A lock or accessibility requirement can force a cold placement.

Thermal and stability penalties are counted per person even when mandatory groups move together. Explicit warmth requests receive the same thermal weight as elderly guests. New arrivals and departures are reported separately from moves. The stability ratio uses only returning guests. The approved plan stays intact until the planner approves a new version.

## Algorithm pipeline

1. **Unit building** (union-find over mandatory-together groups; locks;
   wheelchair flags; separation → unit-level enemy sets; soft pairs →
   unit affinity lists with strengths).
2. **Stability-aware greedy construction**
   - *Pass A (anchor)*: every unit that had a seat in the approved plan
     (or a hard lock) returns there **first** — this is why late-RSVP
     replans barely move anyone.
   - *Pass B (best-fit)*: new/displaced units (wheelchair users first —
     fewest legal tables — then by size and constraint pressure) go to
     the cheapest hard-feasible table.
3. **Bounded repair** for units that still don't fit (evict one occupant
   to another table, re-check hard feasibility — never places blindly).
4. **CP-SAT and winter repair**. With OR-Tools installed, the solver tries a whole-room repair for incomplete placements or refines up to three busy tables per zone. Its bounded integer objective prioritizes cold elders and moves over fixed costs. The full tracker compares complete candidates including household and relationship costs. A separate pass checks direct moves and swaps for elderly guests in draughts before annealing.
5. **Simulated annealing** over hard-feasible relocations and swaps.
   Costs are maintained **exactly** inside `place()/remove()`
   (CostTracker): the annealer applies a move, reads the true new total,
   and reverts if rejected — no approximate deltas, so the reported score
   always equals the reported breakdown. Best-so-far is snapshot/restored.
6. **Independent validation** — `solver/validate.py` re-checks the final
   assignment against the *raw* input (no shared state with the solver);
   the Step Functions `ValidateSolution` state runs the same check as
   defence in depth before anything is persisted.
7. **Explanations** per guest from the final state (together-group
   members, household fit, warm-zone/comfort, VIP, stability, locks).

## Limits and reproducible scenario

Run `python scripts/winter_demo.py` with Python 3.12 and the solver requirements installed. This generates a synthetic wedding entirely in memory and checks the results against the independent validator. In the local reference run, the 400 and 403 guest plans both placed 40 elders in warmth and eight wheelchair users at accessible tables. Rajesh and Suresh sat separately. No returning guest moved.

These are example results. Time budgets, hardware and the presence of OR-Tools can change the outcome. A completed plan is feasible, with no proof of global optimality. A failed bounded repair is not a proof that every layout is impossible. Review locks, groups, capacities and the search time before changing the venue. Thermal categories are entered by the planner. They do not measure air temperature or certify access.
