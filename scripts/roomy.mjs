// The mountain road, given elbow room: where one leg of it runs close below another (either side of a hairpin), both
// are moved a few metres apart, so that a bank no steeper than about 1 in 1 fits between them. The moves are eased
// out along the road, so its bends keep their shape. P: its points ({ x, z }, evenly spaced); ground(x, z); top: the
// level at its end.
export function roomy(P, ground, top, { half = 3.3, grade = 0.118 } = {}) {
  const n = P.length, D = P.map(() => ({ x: 0, z: 0 })), at = (i) => ({ x: P[i].x + D[i].x, z: P[i].z + D[i].z });
  let worst = 0;
  for (let it = 0; it < 500; it++) {
    const Q = P.map((_, i) => at(i)), S = [0]; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(Q[i].x - Q[i - 1].x, Q[i].z - Q[i - 1].z));
    // its level at each point (as world.js lays it)
    const r = Q.map((p) => ground(p.x, p.z)), y0 = r[0], hi = r.map((_, i) => { let a = 0, w = 0; for (let k = -4; k <= 4; k++) { const c = 5 - Math.abs(k); a += r[Math.max(0, Math.min(n - 1, i + k))] * c; w += c; } return a / w; }), lo = hi.slice();
    for (let i = n - 2; i >= 0; i--) { const d = grade * (S[i + 1] - S[i]); hi[i] = Math.max(hi[i], hi[i + 1] - d); lo[i] = Math.min(lo[i], lo[i + 1] + d); }
    for (let i = 1; i < n; i++) { const d = grade * (S[i] - S[i - 1]); hi[i] = Math.max(hi[i], hi[i - 1] - d); lo[i] = Math.min(lo[i], lo[i - 1] + d); }
    const y = hi.map((v, i) => { const m = (v + lo[i]) / 2, a = grade * S[i], b = grade * (S[n - 1] - S[i]); return Math.max(y0 - a, top - b, Math.min(y0 + a, top + b, m)); });
    const F = P.map(() => ({ x: 0, z: 0 })); worst = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const ds = S[j] - S[i]; if (ds < 32) continue;
      const dx = Q[j].x - Q[i].x, dz = Q[j].z - Q[i].z, d = Math.hypot(dx, dz) || 1, dy = Math.abs(y[j] - y[i]), need = Math.min(26, Math.max(15, dy / 1.1 + half * 2 + 2.2)) * Math.min(1, ds / 60);
      if (d >= need) continue;
      worst = Math.max(worst, dy / Math.max(0.5, d - half * 2 - 1.5));
      const f = ((need - d) / d) * 0.12; F[i].x -= dx * f; F[i].z -= dz * f; F[j].x += dx * f; F[j].z += dz * f;
    }
    // and nearer the hill where it would stand on a high wall, or further out of it where it would be cut in deep
    for (let i = 2; i < n - 2; i++) {
      const p = Q[i], e = 3, gx = (ground(p.x + e, p.z) - ground(p.x - e, p.z)) / (2 * e), gz = (ground(p.x, p.z + e) - ground(p.x, p.z - e)) / (2 * e), g = Math.hypot(gx, gz), off = y[i] - r[i], o = Math.sign(off) * Math.max(0, Math.abs(off) - 2.2);
      if (g > 0.15) { const m = Math.max(-0.3, Math.min(0.3, o * 0.08)) / g; F[i].x += gx * m; F[i].z += gz * m; }
    }
    for (let i = 0; i < n; i++) { const m = Math.hypot(F[i].x, F[i].z), k = m > 0.5 ? 0.5 / m : 1, e = Math.min(1, S[i] / 60, (S[n - 1] - S[i]) / 40); D[i].x = (D[i].x + F[i].x * k) * 0.995 * (e < 1 ? e ** 0.1 : 1); D[i].z = (D[i].z + F[i].z * k) * 0.995 * (e < 1 ? e ** 0.1 : 1); }
    D[0].x = D[0].z = D[n - 1].x = D[n - 1].z = 0;
    for (let pass = 0; pass < 5; pass++) { const O = D.map((d) => ({ ...d })); for (let i = 1; i < n - 1; i++) { D[i].x = (O[i - 1].x + O[i].x * 2 + O[i + 1].x) / 4; D[i].z = (O[i - 1].z + O[i].z * 2 + O[i + 1].z) / 4; } }
  }
  console.log('moved by up to', Math.max(...D.map((d) => Math.hypot(d.x, d.z))).toFixed(1), 'm; steepest bank between two legs', worst.toFixed(2));
  return P.map((_, i) => at(i));
}
