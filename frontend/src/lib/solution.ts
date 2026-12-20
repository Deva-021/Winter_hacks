/**
 * Pure helpers for the Solution map page (pipeline + "hard part" decode).
 * Kept free of React so they can be unit-tested with Vitest.
 */

export type StageState = "done" | "active" | "todo";

export interface PipelineInput {
  confirmed: number;
  pending: number;
  tables: number;
  accessibleTables: number;
  constraints: number;
  feuds: number;
  jobStatus?: string | null;
  jobRuntimeMs?: number | null;
  planVersion?: number | null;
  planStatus?: string | null;
  moved?: number | null;
  approvedSeated?: number | null;
  approvedVersion?: number | null;
  checkedIn: number;
}

export interface PipelineStage {
  id: string;
  step: string;
  title: string;
  detail: string;
  state: StageState;
  href: string;
}

/** How many confirmed guests are not yet covered by the approved plan. */
export function lateRsvpDelta(confirmed: number, approvedSeated?: number | null): number {
  if (approvedSeated == null) return 0;
  return Math.max(0, confirmed - approvedSeated);
}

export function buildPipeline(i: PipelineInput): PipelineStage[] {
  const jobOk = i.jobStatus === "SUCCEEDED";
  const jobRunning = i.jobStatus === "RUNNING" || i.jobStatus === "QUEUED";
  const planApproved = i.planStatus === "approved" || !!i.approvedVersion;
  const delta = lateRsvpDelta(i.confirmed, i.approvedSeated);
  const replanned = !!i.planVersion && i.planVersion > 1 && i.moved != null;
  const runtime = i.jobRuntimeMs != null ? ` · ${(i.jobRuntimeMs / 1000).toFixed(2)}s` : "";

  return [
    {
      id: "guests", step: "01", title: "Guest list", href: "/guests",
      detail: `${i.confirmed} confirmed · ${i.pending} pending`,
      state: i.confirmed > 0 ? "done" : "todo",
    },
    {
      id: "venue", step: "02", title: "Venue mapped", href: "/venue",
      detail: `${i.tables} tables · ${i.accessibleTables} accessible`,
      state: i.tables > 0 ? "done" : "todo",
    },
    {
      id: "rules", step: "03", title: "Rules set", href: "/constraints",
      detail: `${i.constraints} rules · ${i.feuds} never-together`,
      state: i.constraints > 0 ? "done" : "todo",
    },
    {
      id: "solve", step: "04", title: process.env.NEXT_PUBLIC_API_MODE === "aws" ? "Step Functions solves" : "Local solver", href: "/optimizer",
      detail: i.jobStatus
        ? `${i.jobStatus}${runtime}`
        : "No run yet",
      state: jobOk ? "done" : jobRunning ? "active" : "todo",
    },
    {
      id: "approve", step: "05", title: "You approve the plan", href: i.planVersion ? `/plans/${i.planVersion}` : "/optimizer",
      detail: i.planVersion
        ? (i.approvedVersion && i.planStatus !== "approved"
          ? `v${i.planVersion} draft · v${i.approvedVersion} approved`
          : `v${i.planVersion} · ${i.planStatus || "draft"}`)
        : "Draft lands here",
      state: planApproved ? "done" : i.planVersion ? "active" : "todo",
    },
    {
      id: "event", step: "06", title: "Event day", href: "/live",
      detail: `${i.checkedIn} checked in`,
      state: i.checkedIn > 0 ? "done" : "todo",
    },
    {
      id: "replan", step: "07", title: "Late RSVP → stable re-plan", href: "/optimizer",
      detail: replanned
        ? `v${i.planVersion} · ${i.moved} moved${delta > 0 ? ` · +${delta} new` : ""}`
        : delta > 0
          ? `+${delta} guests since approval — re-run`
          : "Waiting for a late RSVP",
      state: replanned ? "done" : delta > 0 ? "active" : "todo",
    },
  ];
}
