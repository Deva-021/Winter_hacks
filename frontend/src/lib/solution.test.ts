import { describe, expect, it } from "vitest";
import { buildPipeline, lateRsvpDelta } from "./solution";

describe("solution pipeline helpers", () => {
  it("computes the late-RSVP delta and never goes negative", () => {
    expect(lateRsvpDelta(403, 400)).toBe(3);
    expect(lateRsvpDelta(398, 400)).toBe(0);
    expect(lateRsvpDelta(400, null)).toBe(0);
  });

  it("marks the flagship flow as done when all stages ran", () => {
    const stages = buildPipeline({
      confirmed: 403, pending: 12, tables: 48, accessibleTables: 4,
      constraints: 70, feuds: 2, jobStatus: "SUCCEEDED", jobRuntimeMs: 700,
      planVersion: 2, planStatus: "draft", moved: 0, approvedSeated: 400,
      approvedVersion: 1, checkedIn: 12,
    });
    expect(stages).toHaveLength(7);
    expect(stages.every((s) => s.state === "done")).toBe(true);
    expect(stages[3].detail).toContain("0.70s");
    expect(stages[6].detail).toContain("0 moved");
  });

  it("flags a late RSVP that still needs a re-run", () => {
    const stages = buildPipeline({
      confirmed: 403, pending: 0, tables: 48, accessibleTables: 4,
      constraints: 70, feuds: 2, jobStatus: "SUCCEEDED",
      planVersion: 1, planStatus: "approved", moved: 0, approvedSeated: 400,
      approvedVersion: 1, checkedIn: 0,
    });
    const replan = stages.find((s) => s.id === "replan")!;
    expect(replan.state).toBe("active");
    expect(replan.detail).toContain("+3");
    expect(stages.find((s) => s.id === "event")!.state).toBe("todo");
  });

  it("returns todo stages for an empty wedding", () => {
    const stages = buildPipeline({
      confirmed: 0, pending: 0, tables: 0, accessibleTables: 0,
      constraints: 0, feuds: 0, checkedIn: 0,
    });
    expect(stages.every((s) => s.state === "todo")).toBe(true);
  });
});
