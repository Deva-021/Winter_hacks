# Shared Contracts

The API contract between frontend and backend lives in two authoritative
places — there is deliberately no generated OpenAPI artifact to drift:

1. **`frontend/src/lib/types.ts`** — the TypeScript contract used by every
   fetch call in the app (strict mode, `next build` fails on any drift).
2. **`docs/API_DOCUMENTATION.md`** — the human contract: every endpoint,
   payload, error code and example.
3. **`backend/src/domain.py`** — the server-side validation that actually
   enforces the shapes (the authority; re-validated on every write).

Solver I/O contract: `backend/src/solver_io.py` (single entity→solver
translation, used by the AWS workflow and the local runner alike).
