// three's mergeGeometries, with every merged geometry marked as such: a merge's output is the game's own fresh,
// static copy (a village's walls, a bus's panels, a kind of person's body), so once the GPU has it the arrays
// on this side can go (see freeStatic in perf.js).
import { mergeGeometries as merge } from 'three/addons/utils/BufferGeometryUtils.js';

export function mergeGeometries(geos, useGroups) {
  const g = merge(geos, useGroups);
  if (g) g.userData.freeable = true;
  return g;
}

// a merged geometry kept in a cache and put on things built later: its arrays stay, since those things may
// still be merged with others or copied
export const keepArrays = (g) => { if (g) g.userData.freeable = false; return g; };
