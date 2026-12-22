export type ErrorCode = ValidationCode;

export type ValidationCode =
  | "E_SIZE_LIMIT"
  | "E_MAX_DEPTH"
  | "E_SCHEMA_VERSION"
  | "E_UNKNOWN_FIELD"
  | "E_FORBIDDEN_CONSTRUCT"
  | "E_INVALID_ID"
  | "E_RESERVED_ID"
  | "E_DUPLICATE_ID"
  | "E_UNKNOWN_OPCODE"
  | "E_BROKEN_REF"
  | "E_OUT_OF_BOUNDS"
  | "E_LIMIT_EXCEEDED"
  | "E_INVALID_DEFAULT_OR_RANGE"
  | "E_STACK_CONFLICT";

export interface ValidationError {
  code: ValidationCode;
  path: string;
  message: string;
  details?: Record<string, string | number | boolean | null>;
}

export interface Meta {
  title: string;
  summary: string;
  author?: string;
  tags?: string[];
}

export interface Grid {
  width: number;
  height: number;
  rows: string[][];
}

export interface TileDef {
  id: string;
  displayName?: string;
  glyph?: string;
  color?: string;
  description?: string;
  walkable?: boolean;
}

export interface EntityDef {
  id: string;
  displayName?: string;
  glyph?: string;
  color?: string;
  description?: string;
  blocksPlayer?: boolean;
}

export interface ResourceDef {
  id: string;
  displayName?: string;
  glyph?: string;
  color?: string;
  description?: string;
  initial: number;
  min?: number;
  max?: number;
  clamp?: boolean;
}

export interface EventDef {
  id: string;
  displayName?: string;
  description?: string;
}

export interface OpObject {
  op: string;
  tileId?: string;
  entityTypeId?: string;
  eventId?: string;
  resourceId?: string;
  cmp?: string;
  value?: number;
  delta?: number;
  x?: number;
  y?: number;
  count?: number;
  outcome?: string;
  reason?: string;
}

export interface RuleDef {
  id: string;
  displayName?: string;
  glyph?: string;
  color?: string;
  description?: string;
  priority?: number;
  once?: boolean;
  trigger: OpObject;
  conditions?: OpObject[];
  effects: OpObject[];
}

export interface ObjectiveDef {
  id: string;
  displayName?: string;
  glyph?: string;
  color?: string;
  description?: string;
  priority?: number;
  outcome: string;
  conditions: OpObject[];
}

export interface Patrol {
  axis: "x" | "y";
  dir: 1 | -1;
  min: number;
  max: number;
}

export interface Placement {
  instanceId: string;
  entityTypeId: string;
  x: number;
  y: number;
  patrol?: Patrol;
}

export interface InitialState {
  player: { x: number; y: number };
  entities: Placement[];
}

export interface Simulation {
  maxTurns: number;
  maxEventsPerStep?: number;
  simultaneousOutcomePolicy?: "lose_before_win" | "win_before_lose" | "draw";
  cascadeOverflowPolicy?: "halt_cascade_and_record";
}

export interface GenomeV0 {
  schemaVersion: "0.1.0";
  engineVersionRange: string;
  meta: Meta;
  grid: Grid;
  tiles: TileDef[];
  entities: EntityDef[];
  resources: ResourceDef[];
  events: EventDef[];
  rules: RuleDef[];
  objectives: ObjectiveDef[];
  initial: InitialState;
  simulation: Simulation;
}

export type GenomeValidationResult =
  | { ok: true; genome: GenomeV0; diagnostics: ValidationError[] }
  | { ok: false; diagnostics: ValidationError[] };
