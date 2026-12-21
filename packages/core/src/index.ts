export const name = "@genesis/core";
export const stage = "m0-bootstrap";
export const implemented = false;
export const runtimeMode = "offline-mock";
export const description =
  "Core package bootstrap metadata for the offline-mock workspace.";

export {
  canonicalizeBehavior,
  canonicalizeContent,
  computeBehaviorHash,
  computeContentHash,
  parseAndValidateGenomeV0,
} from "./genome.js";
export { jcsSerialize } from "./jcs.js";
export { sha256Hex } from "./sha256.js";
export type {
  EntityDef,
  ErrorCode,
  EventDef,
  GenomeV0,
  GenomeValidationResult,
  Grid,
  InitialState,
  Meta,
  ObjectiveDef,
  OpObject,
  Patrol,
  Placement,
  ResourceDef,
  RuleDef,
  Simulation,
  TileDef,
  ValidationCode,
  ValidationError,
} from "./types.js";
