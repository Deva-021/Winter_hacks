# Seating studio

## Follow one wedding through the system

Open the command center and choose Thermal in the 3D hall. Orange marks warm tables, blue marks draughts and lavender marks neutral seating. Select a zone below the hall to filter the table finder. Enter the size of a late party and check Wheelchair access if required. Choose a match to inspect the table. The finder checks capacity and table access only. The optimizer checks the actual guests and rules before assigning seats.

Saved versions retain their assignments after an RSVP changes. The banner shows which counts need reconciliation. Use Replan to generate a fresh draft. The thermal totals reflect the displayed version and current venue zones. Use Arrange tables or Floor plan to change the layout. Verify zone and access flags after moving a table.

Review and approve the first draft. Open the Chopra invitation in the guest list, confirm the remaining family members, and submit a new solver run. The last approved plan anchors the comparison. The next draft has its own version and requires planner approval.

```mermaid
flowchart LR
    Planner --> Amplify[Amplify Hosting · Next.js]
    Amplify --> Auth[Cognito]
    Amplify --> API[API Gateway]
    API --> CRUD[Planner Lambda]
    API --> RSVP[Public RSVP Lambda]
    CRUD --> DDB[(DynamoDB)]
    RSVP --> DDB
    RSVP --> EB[EventBridge]
    EB --> Feed[Activity Lambda]
    Feed --> DDB
    CRUD --> SF[Step Functions]
    SF --> Worker[Solver Lambda image]
    Worker --> DDB
    Worker --> S3[(Private S3 snapshots)]
    CRUD -. optional summary .-> Bedrock
```

## Solver decisions

The constructor groups guests who must sit together, then allocates groups within capacity, accessibility, lock and separation rules. CP-SAT refines contested warm, neutral and draught tables. On an incomplete allocation it searches the full room within a time budget. Refinement must match or improve the full weighted score to replace a feasible incumbent. Annealing then considers changes across the room. The independent validator checks the final assignments before a draft can be persisted. A time-limited feasible solution carries no global optimality guarantee.

The CDK path packages the solver as an x86-64 Lambda image with the pinned OR-Tools distribution. Docker is required on the machine publishing CDK assets. Plain SAM deployment runs the dependency-free solver. The app's agent center displays the actual recorded engine for new jobs.

## VS Code and local execution

Install dependencies from frontend with npm ci. Use Terminal → Run Task → WarmSeat: run locally. The API task resolves Python 3.12 and OR-Tools through uv. Existing processes on ports 3000 and 8088 must be stopped before starting another instance. WarmSeat: test solver executes the backend suite using the same dependency.

The synthetic guest data is local to this workspace. The source ZIP omits local records. On a fresh install create an event, select 400 guests and generate its first plan.

## AWS access

Agent Toolkit setup uses us-east-1 for the tool catalog. The application target is ap-south-1. Running the installer configures developer tooling. Hosting and provisioning require an activated AWS account. The CDK release requires Docker, a connected Amplify branch and the environment settings documented in RELEASE_HANDOFF.md.

## 3D reception and Blender

The command center opens on the live 3D seating model. Green chairs indicate assigned places. Gold, ivory and blue tabletops represent warm, neutral and draught tables. Click a table or select it from the keyboard-accessible list to inspect its capacity and accessibility. The venue editor opens in 3D and offers a floor plan for dragging tables.

Run Blender in background mode with scripts/build_venue_asset.py to export venue-decor.glb. The app loads that scene when available and renders its built-in floral stage otherwise. The venue photo is illustrative. The chair and table geometry represents planner records and is independent of decoration.

Use Find a seat to search for an assigned guest or a table. Select a table to focus the camera and expand a guest name to review the assignment. Open seats shows tables with available capacity in the current draft. The solver checks whether those places meet the guest requirements.
