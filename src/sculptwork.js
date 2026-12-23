// Any shape by its name: `beast:cow`, or a piece of a person's body (see figure.js); with a `~` after it, the
// coarser one for a way off.
import { sculptBeast } from './species.js';
import { sculptPiece } from './figure.js';
export function sculptNamed(name) {
  const far = name.endsWith('~'), n = far ? name.slice(0, -1) : name;
  return n.startsWith('beast:') ? sculptBeast(n.slice(6), far) : sculptPiece(n, far);
}
