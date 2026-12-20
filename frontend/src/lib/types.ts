/**
 * Typed API contract — mirrors backend handlers exactly.
 * Single source of truth for every fetch call in the app.
 */

export type RsvpStatus = "pending" | "confirmed" | "declined";
export type AgeGroup = "child" | "adult" | "elderly";
export type Zone = "warm" | "neutral" | "draught";
export type Role = "owner" | "planner" | "coordinator" | "viewer";
export type ConstraintType =
  | "together"
  | "separate"
  | "nearby"
  | "warm_zone"
  | "vip_table"
  | "guardian"
  | "lock";
export type Priority = "mandatory" | "high" | "medium" | "low";

export interface Wedding {
  weddingId: string;
  name: string;
  eventDate: string;
  venueName: string;
  status: string;
  guestCapacity: number;
  members: { username: string; role: Role; name?: string }[];
  venue: { entrance: { x: number; y: number }; stage: { x: number; y: number } };
  solverWeights: Record<string, number>;
  version: number;
  createdAt: number;
  yourRole?: Role;
}

export interface Guest {
  guestId: string;
  name: string;
  householdId: string;
  householdName: string;
  rsvpStatus: RsvpStatus;
  ageGroup: AgeGroup;
  wheelchair: boolean;
  vip: boolean;
  dietary: string;
  language: string;
  notes: string;
  checkedInAt?: number;
  version: number;
}

export interface VenueTable {
  tableId: string;
  name: string;
  shape: "round" | "rect";
  capacity: number;
  x: number;
  y: number;
  zone: Zone;
  wheelchairAccessible: boolean;
  vipEligible: boolean;
  locked: boolean;
  version: number;
}

export interface Constraint {
  constraintId: string;
  type: ConstraintType;
  priority: Priority;
  guests: string[];
  params: { tableId?: string };
  enabled: boolean;
}

export interface Household {
  householdId: string;
  name: string;
  inviteCode: string;
  memberCount: number;
  members: {
    guestId: string;
    name: string;
    rsvpStatus: RsvpStatus;
    ageGroup: AgeGroup;
    wheelchair: boolean;
    vip: boolean;
  }[];
}

export interface PlanSummary {
  version: number;
  status: "draft" | "approved" | "superseded";
  createdAt: number;
  approvedAt?: number;
  origin: "optimizer" | "manual-edit";
  score?: { total: number; breakdown: Record<string, number> };
  metrics?: {engine?: string; runtimeMs?: number; guests?: number; movedFromPrevious?: number; tablesUsed?: number; iterations?: number};
  comparison?: { moved: number; kept: number; stabilityRatio?: number };
  seated: number;
  summary?: { seated: number; tablesUsed: number; movedFromPrevious: number };
}

export interface SeatingPlan {
  version: number;
  status: "draft" | "approved" | "superseded";
  origin: "optimizer" | "manual-edit";
  assignments: Record<string, string>;
  explanations: Record<string, string[]>;
  score: { total: number; breakdown: Record<string, number> };
  metrics: Record<string, number>;
  warnings: string[];
  comparison: {
    moved: number;
    kept: number;
    tablesAffected?: number;
    stabilityRatio?: number;
    previousVersion?: number;
    movedGuests?: string[];
    added?: number;
    departed?: number;
  };
  summary?: { seated: number; tablesUsed: number; movedFromPrevious: number };
  createdAt: number;
}

export interface Job {
  jobId: string;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";
  progress: number;
  stage: string;
  submittedBy: string;
  executionArn?: string;
  input: { guestCount: number; tableCount: number };
  result?: {
    status: string;
    score?: number;
    planVersion?: number;
    movedFromPrevious?: number;
    metrics?: {engine?: string; runtimeMs?: number; guests?: number; movedFromPrevious?: number; tablesUsed?: number; iterations?: number};
    violations?: { type: string; message: string }[];
    warnings?: string[];
  };
  failureReason?: string;
  createdAt: number;
}

export interface Analytics {
  attendance: { total: number; confirmed: number; pending: number; declined: number };
  seating: {
    planVersion: number | null;
    planStatus: string | null;
    approvedVersion: number | null;
    seated: number;
    unseated: number;
    tablesUsed: number;
    totalSeats: number;
    avgOccupancy: number;
    utilization: {
      tableId: string;
      name: string;
      capacity: number;
      seated: number;
      zone: Zone;
      fill: number;
    }[];
  };
  comfort: {
    elderlyTotal: number;
    elderlyAtWarm: number;
    elderlyAtDraught: number;
    wheelchairTotal: number;
    wheelchairSeatedAccessible: number;
  };
  rsvpTimeline: {
    ts: number;
    household: string;
    attending: number;
    plusOnes: number;
  }[];
  stability: { moved?: number; kept?: number; stabilityRatio?: number };
  history: {
    jobId: string;
    status: string;
    score?: number;
    moved?: number;
    runtimeMs?: number;
    createdAt: number;
  }[];
}

export interface AuditEvent {
  actor: string;
  action: string;
  entity: string;
  details: Record<string, unknown>;
  ts: number;
}

export interface ActivityEvent {
  kind: string;
  message: string;
  ts: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; violations?: { type: string; message: string }[] };
}
