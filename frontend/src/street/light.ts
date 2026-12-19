import type { V3 } from './town.ts';

// One description of the light, used both when it is calculated (tools/bake.mjs)
// and when it is shown, so the two always agree.

/** Sunlight on a surface facing the sun. */
export const SUN_LIGHT: V3 = [4.6, 3.75, 2.75];
/** Brightness of the sky straight up, and near the horizon. */
export const SKY_ZENITH: V3 = [0.36, 0.52, 0.86];
export const SKY_HORIZON: V3 = [0.92, 0.9, 0.86];
/** What comes up from far-away ground. */
export const GROUND_LIGHT: V3 = [0.3, 0.26, 0.2];
/** The brightest value the light map can hold. */
export const LIGHT_RANGE = 6;
