export type Sample = { time: number; bpm: number };

export type FhrSegType =
  | "bradycardia"
  | "tachycardia"
  | "deceleration_early"
  | "deceleration_late"
  | "deceleration_variable"
  | "prolonged_deceleration"
  | "reduced_variability"
  | "sinusoidal_pattern"
  | "signal_loss";

export type UterusSegType =
  | "contraction"
  | "long_contraction"
  | "tachysystole"
  | "hypertonus";

export interface FhrSegment {
  type: FhrSegType;
  startTime: number;
  endTime: number;
  durationSec: number;
  minBpm?: number;
  maxBpm?: number;
  baselineAtStart?: number;
  nadirTime?: number;
  depthBpm?: number;
  score?: number;
  details?: Record<string, unknown>;
}

export interface UterusSegment {
  type: UterusSegType;
  startTime: number;
  endTime: number;
  durationSec: number;
  peakTime?: number;
  peakValue?: number;
  details?: Record<string, unknown>;
}
