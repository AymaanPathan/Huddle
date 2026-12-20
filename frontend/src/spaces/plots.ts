// Where things stand in the world: a street grid with Huddle in the middle and one plot per person.

export interface Plot {
  x: number;
  z: number;
}

/** From the middle of one plot to the middle of the next. The streets run halfway between. */
export const BLOCK = 4.4;
export const PLOT = 3;
export const FLOOR = 0.46;
/** Taller buildings would hide the ones behind them. */
export const MOST_FLOORS = 10;

/** The closest free places first, so the town stays compact and nobody moves when someone joins. */
export function plotsFor(count: number): Plot[] {
  const ring = Math.ceil((Math.sqrt(count + 1) - 1) / 2) + 1;
  const cells: Plot[] = [];
  for (let x = -ring; x <= ring; x++) for (let z = -ring; z <= ring; z++) if (x !== 0 || z !== 0) cells.push({ x, z });
  const turn = ({ x, z }: Plot) => (Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2);
  cells.sort((a, b) => a.x ** 2 + a.z ** 2 - (b.x ** 2 + b.z ** 2) || turn(a) - turn(b));
  return cells.slice(0, count).map(({ x, z }) => ({ x: x * BLOCK, z: z * BLOCK }));
}

/** Along the streets from Huddle to a plot. `lane` keeps two routes in one street apart. */
export function routeTo({ x, z }: Plot, lane: number): [number, number][] {
  const direct = (x === 0 && Math.abs(z) === BLOCK) || (z === 0 && Math.abs(x) === BLOCK);
  if (direct) {
    return x === 0
      ? [
          [lane, 0],
          [lane, z],
        ]
      : [
          [0, lane],
          [x, lane],
        ];
  }
  const half = BLOCK / 2;
  const street = half * (z < 0 ? -1 : 1) + lane;
  const turn = x === 0 ? half + lane : x - half * Math.sign(x) + lane;
  return [
    [lane, 0],
    [lane, street],
    [turn, street],
    [turn, z],
    [x, z],
  ];
}
