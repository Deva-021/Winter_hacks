# Venue review

The dashboard, plan viewer and floor map share table IDs. A table label shows occupied seats over capacity. Search by name to inspect the table, household, guest needs and explanation. Thermal colours show the planner’s assigned zones. They do not represent readings from sensors.

## Visual and interaction changes

- The hall has ivory panels, paired cornices, instanced chandelier drops, floral arrangements, arched windows and a stage. Overview, Stage, Warm side, Top view, Cinematic, Balcony and Guest arrival are camera presets. Use zoom, reset and full screen. Escape leaves full screen. The floor map serves as the WebGL fallback.
- Select **Accessible routes** under the hall. A dotted line connects the entrance area to an estimated turning circle near the selected accessible table. A warning appears when the search fails. The model uses the default entrance at y=800 and 0.0145 scene metres per floor unit. These are illustrative dimensions.
- The search uses a four-neighbour breadth-first traversal. It excludes table footprints with chair allowances, the stage and heater bases. It checks a 0.90 m path and 1.50 m turning diameter. A coarse grid can miss narrow openings. Wall details, temporary obstacles and custom door locations need on-site verification. A route warning does not alter the solver’s wheelchair flag.
- On **Review seating plan → Floor map**, enable **Manual editor** and drag a guest onto a destination table. Clicking the guest and choosing a table works without dragging. The server validates and saves successful moves as new drafts. Earlier approvals remain available.

## Coverage and limits

[Browser sample](render-sample.json) records a single local headless Chromium development run per size with a synthetic grid of ten guests per table, mocked API data and reduced motion. Time starts before navigation and ends at scene ready. The first run includes startup effects. Heap is approximate browser JS memory. The rate is 12 animation callbacks divided by elapsed time, not sustained GPU throughput or a hardware requirement. The 2,500 case exercises rendering only. The built-in solver scenario generator caps the roster at 1,000.

The current editor assigns tables. Permanent numbered chair assignments, independent floors, architectural CAD editing, free walking, general undo/redo, physical sensors and automatic route enforcement are outside this release. The balcony is a viewpoint. Guest arrival is an entrance view. Comparisons use saved assignment differences. Recheck clearances and heating in person.
