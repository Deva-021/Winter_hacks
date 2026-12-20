/**
 * AwsArchitecture — hand-built SVG diagram of the real deployed stack.
 *
 * It mirrors infrastructure/template.yaml exactly:
 *   Amplify Hosting (frontend) · Cognito (PKCE) · API Gateway ×2 ·
 *   Lambda ×4 (API, RSVP, solver workflow, RSVP notifier) ·
 *   Step Functions (6 steps) · DynamoDB (single table) · S3 (exports) ·
 *   EventBridge (RSVP events) · CloudWatch + X-Ray (logs, alarms, traces).
 *
 * Amazon Bedrock is optional: it only writes the planner briefing. It never
 * assigns a seat. It is shown with a dashed link to make that clear.
 */

type NodeSpec = {
  x: number; y: number; w: number; h: number;
  title: string; sub: string; color: string;
  dim?: boolean;
};

const C = {
  compute: "#ED7100",
  integration: "#E7157B",
  storage: "#2E9BD6",
  s3: "#7AA116",
  security: "#DD344C",
  mgmt: "#8C4FFF",
  ai: "#01A88D",
};

const NODES: Record<string, NodeSpec> = {
  people: { x: 24, y: 86, w: 128, h: 70, title: "Planner + guests", sub: "browser / phone", color: "#C9A96A" },
  amplify: { x: 192, y: 86, w: 166, h: 70, title: "AWS Amplify", sub: "hosts Next.js UI", color: C.compute },
  apigw: { x: 398, y: 86, w: 172, h: 70, title: "Amazon API Gateway", sub: "private + public APIs", color: C.integration },
  lambdas: { x: 610, y: 86, w: 160, h: 70, title: "AWS Lambda ×4", sub: "API · RSVP · solver · notify", color: C.compute },
  sfn: { x: 810, y: 86, w: 186, h: 70, title: "AWS Step Functions", sub: "6-step optimization workflow", color: C.integration },
  cognito: { x: 24, y: 228, w: 128, h: 70, title: "Amazon Cognito", sub: "PKCE sign-in · RBAC", color: C.security },
  s3: { x: 398, y: 228, w: 172, h: 70, title: "Amazon S3", sub: "CSV · PDF exports", color: C.s3 },
  bedrock: { x: 610, y: 228, w: 160, h: 70, title: "Amazon Bedrock", sub: "briefing only (optional)", color: C.ai },
  solver: { x: 810, y: 228, w: 186, h: 70, title: "AWS Lambda", sub: "constraint solver worker", color: C.compute },
  eventbridge: { x: 192, y: 370, w: 166, h: 70, title: "Amazon EventBridge", sub: "RSVP events → notifier Lambda", color: C.integration },
  ddb: { x: 610, y: 370, w: 160, h: 70, title: "Amazon DynamoDB", sub: "guests · tables · plans", color: C.storage },
  obs: { x: 24, y: 446, w: 972, h: 50, title: "Amazon CloudWatch + AWS X-Ray", sub: "logs · traces · 2 alarms (API errors, workflow failures)", color: C.mgmt },
};

function Tile({ n, dashed }: { n: NodeSpec; dashed?: boolean }) {
  return (
    <g>
      <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={13}
        fill="#152720" stroke={dashed ? "rgba(201,169,106,0.35)" : "rgba(201,169,106,0.42)"}
        strokeDasharray={dashed ? "5 5" : undefined} strokeWidth="1.2" />
      <rect x={n.x} y={n.y + 14} width="4" height={n.h - 28} rx="2" fill={n.color} />
      <circle cx={n.x + 20} cy={n.y + 21} r="4.5" fill={n.color} />
      <text x={n.x + 31} y={n.y + 25.5} fontSize="12.8" fontWeight="600"
        fill="#F7F1E4" fontFamily="Inter, system-ui, sans-serif">
        {n.title}
      </text>
      <text x={n.x + 16} y={n.y + 48} fontSize="10.4" fill="#A9B8AD"
        fontFamily="Inter, system-ui, sans-serif">
        {n.sub}
      </text>
    </g>
  );
}

function Arrow({ d, label, dashed, labelAt }: {
  d: string; label?: string; dashed?: boolean; labelAt?: [number, number];
}) {
  return (
    <g>
      <path d={d} fill="none" stroke={dashed ? "rgba(201,169,106,0.5)" : "#C9A96A"}
        strokeWidth="1.5" strokeDasharray={dashed ? "4 5" : undefined}
        markerEnd="url(#arrowhead)" opacity={dashed ? 0.85 : 0.95} />
      {label && labelAt && (
        <text x={labelAt[0]} y={labelAt[1]} fontSize="9.6" fill="#C9B98F"
          textAnchor="middle" fontFamily="Inter, system-ui, sans-serif">
          {label}
        </text>
      )}
    </g>
  );
}

export default function AwsArchitecture({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "overflow-x-auto" : "overflow-x-auto rounded-2xl"}>
      <svg viewBox="0 0 1020 580" role="img"
        aria-label="WarmSeatAI AWS architecture: Amplify hosts the Next.js UI, Cognito signs users in, two API Gateways call four Lambdas, Step Functions runs the six-step solver workflow, DynamoDB stores data, S3 stores exports, EventBridge delivers RSVP events, CloudWatch and X-Ray monitor everything."
        className="w-full h-auto block bg-midnight rounded-2xl border border-gold/20"
        style={{ minWidth: compact ? 720 : 820 }}>
        <defs>
          <pattern id="arch-grid" width="30" height="30" patternUnits="userSpaceOnUse">
            <path d="M 30 0 L 0 0 0 30" fill="none" stroke="rgba(255,255,255,0.035)" strokeWidth="1" />
          </pattern>
          <marker id="arrowhead" viewBox="0 0 10 10" refX="8.5" refY="5"
            markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#C9A96A" />
          </marker>
        </defs>
        <rect x="0" y="0" width="1020" height="580" fill="url(#arch-grid)" />

        {/* region frame */}
        <rect x="12" y="14" width="996" height="492" rx="16" fill="none"
          stroke="rgba(201,169,106,0.2)" strokeDasharray="2 6" />
        <text x="26" y="34" fontSize="10" fill="#C9A96A" letterSpacing="2"
          fontFamily="Inter, system-ui, sans-serif">AWS CLOUD · ap-south-1 · ONE SAM STACK</text>

        {/* connectors */}
        <Arrow d="M152,121 L190,121" />
        <Arrow d="M358,121 L396,121" label="HTTPS" labelAt={[377, 108]} />
        <Arrow d="M570,121 L608,121" />
        <Arrow d="M770,121 L808,121" label="start execution" labelAt={[789, 76]} />
        <Arrow d="M903,156 L903,226" label="run steps" labelAt={[903, 196]} />
        <Arrow d="M770,140 L790,140 L790,405 L772,405" />
        <Arrow d="M996,263 L1006,263 L1006,424 L772,424" />
        <Arrow d="M610,128 L590,128 L590,263 L574,263" />
        <Arrow d="M690,156 L690,226" dashed label="explains only" labelAt={[690, 196]} />
        <Arrow d="M88,156 L88,226" dashed label="sign in" labelAt={[88, 196]} />
        <Arrow d="M422,156 L422,190 L104,190 L104,226" dashed label="JWT authorizer" labelAt={[268, 183]} />

        {/* tiles */}
        {Object.entries(NODES).map(([k, n]) => (
          <Tile key={k} n={n} dashed={k === "bedrock"} />
        ))}

        {/* small notes */}
        <text x="26" y="546" fontSize="9.8" fill="#8FA396" fontFamily="Inter, system-ui, sans-serif">
          Amplify hosts the frontend only. The SAM template (infrastructure/template.yaml) deploys every backend service above.
        </text>
        <text x="26" y="565" fontSize="9.8" fill="#8FA396" fontFamily="Inter, system-ui, sans-serif">
          A seat is assigned by the deterministic solver. The LLM never picks a table — it only writes the optional briefing.
        </text>
      </svg>
    </div>
  );
}
