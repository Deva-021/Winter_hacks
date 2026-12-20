# Release boundaries

- The Stockholm deployment serves the site, planner APIs, invitation flow and solver. The cloud scenario uses IAM-authorised Lambda test events for organiser calls. A human sign-in, email confirmation and authenticated browser session still need acceptance testing. An expired session may require signing in again.
- The solver prioritises hard feasibility and uses bounded heuristics. It cannot guarantee a global optimum or zero moves for arbitrary RSVPs. Guardian preferences use soft scoring. Add a mandatory together rule when co-seating is essential.
- The map uses table-level zones and accessibility flags supplied by the planner. It cannot verify measured temperature, door clearances or route safety. Custom table positions need a visual check. Changes to the demo generator only affect new weddings.
- The thermal finder checks free places and accessibility. It does not reserve seats or test relationship rules. Generate and approve a plan to commit assignments.
- Dashboard updates use polling. Large lists are read by wedding partition before in-handler filtering. A successful 1,000-person solver run does not establish sustained concurrent-user capacity.
- Approvals touch multiple records. Coordinate a single approver for each event until concurrent approvals have been tested and made atomic.
- The local JSON adapter assumes a single writer. The cloud deployment uses DynamoDB in one region. Multi-region recovery, load tests, alarm delivery and operational restore drills remain outside this release verification.
- The built-in PDF writer transliterates names. Check the CSV for exact spellings. Export files and synthetic weddings need a retention policy.
- The hosted build uses Python construction and annealing. OR-Tools and a Bedrock model are optional and disabled in this release. Planner briefings use aggregate counts.

See [the release report](AWS_RELEASE.md) for the checks actually performed.
