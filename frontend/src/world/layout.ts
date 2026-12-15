import type { CircleDetail, PersonView } from '../lib/types';
import { hueOf } from '../ui/bits';

export type Vec = [number, number, number];

/** Where one helper lives in the world. */
export interface Spot {
  person: PersonView;
  hue: number;
  pos: Vec;
  /** Lives in the same city as the parent, so they can walk over. */
  near: boolean;
  /** Which way the house faces: towards the parent. */
  facing: number;
}

export const PARENT: Vec = [0, 0, 0];
export const TOWER: Vec = [0, 0, -5.6];
export const PHARMACY: Vec = [5.6, 0, -3.8];
export const HOSPITAL: Vec = [-5.8, 0, -3.6];

const NEAR_RADIUS = 7;
const FAR_RADIUS = 11.2;
/** Helpers sit in front and to the sides. The tower and shops are behind. */
const SPREAD = (250 * Math.PI) / 180;

const city = (text: string): string => text.trim().toLowerCase();

export function layout(circle: CircleDetail): { spots: Spot[]; islandRadius: number } {
  const home = city(circle.parent.city);
  const near = circle.people.filter((p) => city(p.city) === home);
  const far = circle.people.filter((p) => city(p.city) !== home);
  const spots = [...ring(near, NEAR_RADIUS, true, 0), ...ring(far, FAR_RADIUS, false, far.length > 1 ? 0 : 0.35)];
  return { spots, islandRadius: far.length > 0 ? FAR_RADIUS + 2.4 : NEAR_RADIUS + 3 };
}

function ring(people: PersonView[], radius: number, near: boolean, shift: number): Spot[] {
  return people.map((person, i) => {
    const angle = -SPREAD / 2 + ((i + 0.5) * SPREAD) / people.length + shift;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;
    return { person, hue: hueOf(person.name), pos: [x, 0, z], near, facing: Math.atan2(-x, -z) };
  });
}

/** A point just in front of a house, where its person stands. */
export function doorstep(pos: Vec, facing: number, distance = 2): Vec {
  return [pos[0] + Math.sin(facing) * distance, 0, pos[2] + Math.cos(facing) * distance];
}

export function hsl(hue: number, saturation: number, lightness: number): string {
  return `hsl(${String(hue)}, ${String(saturation)}%, ${String(lightness)}%)`;
}
