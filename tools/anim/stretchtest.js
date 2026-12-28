// Deformación de la malla ("explosión"): cada arista y cada triángulo contra la pose de reposo, en todo el ciclo.
// uso: PASOS=12 node stretchtest.js [k:eq,...]   Falla si en una zona (hombro, codo, cadera, rodilla, tronco)
// alguna arista se estira más de ESTIRA (x1,6) o un triángulo pierde más de AREA (75 %) de su superficie.
process.chdir(__dirname);
const N = +(process.env.PASOS || 12), ESTIRA = +(process.env.ESTIRA || 1.6), AREA = +(process.env.AREA || 0.25), MINC = +(process.env.MINC || 3);
require(__dirname + '/nodemodel.js')(() => {
  const T = THREE, L = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json'), out = [];
  let topo = null; // aristas, triángulos y zona por vértice: iguales para todas las combinaciones
  const zoneOf = n0 => { const n = n0.replace(/Twist.*$/, ''); return /Shoulder|Arm$/.test(n) && !/ForeArm/.test(n) ? 'hombro' : /ForeArm/.test(n) ? 'codo' : /UpLeg|Hips/.test(n) ? 'cadera' : /Leg$/.test(n) ? 'rodilla' : /Spine|Neck/.test(n) ? 'tronco' : null; };
  for (const it of L) {
    const [k, e] = it.split(':'); let st; try { st = FORJA3D.createStage(k, e); } catch (x) { continue; }
    let body = null; st.scene.traverse(o => { if (o.isSkinnedMesh && o.geometry.attributes.position.count > 5000) body = o; }); if (!body) continue;
    const g = body.geometry, P = g.attributes.position, n = P.count, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!topo) {
      const idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i), E = new Map(), tri = [];
      for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; tri.push(a, b, c); [[a, b], [b, c], [c, a]].forEach(([p, q]) => { const key = p < q ? p * n + q : q * n + p; if (!E.has(key)) E.set(key, [Math.min(p, q), Math.max(p, q)]); }); }
      const zone = new Array(n);
      for (let i = 0; i < n; i++) { let bw = -1, bi = 0; for (let c = 0; c < 4; c++) { const G = ['getX', 'getY', 'getZ', 'getW'][c], w = sw[G](i); if (w > bw) { bw = w; bi = si[G](i); } } zone[i] = zoneOf(body.skeleton.bones[bi].name.replace(/^mixamorig[:_]?/, '')); }
      const edges = [...E.values()].filter(([p, q]) => zone[p] && zone[p] === zone[q]);
      const tris = []; for (let t = 0; t < tri.length; t += 3) { const z = zone[tri[t]]; if (z && zone[tri[t + 1]] === z && zone[tri[t + 2]] === z) tris.push(tri[t], tri[t + 1], tri[t + 2]); }
      // referencia: de pie con los brazos relajados (la pose de unión es una T y deforma la axila de por sí)
      const [rk, rph] = (process.env.REF || 'calf:none@0').split('@'), rs = FORJA3D.createStage(...rk.split(':')); let rb = null; rs.scene.traverse(o => { if (o.isSkinnedMesh && o.geometry.attributes.position.count > 5000) rb = o; });
      rs.update(+rph); rs.scene.updateMatrixWorld(true); const R = new Float32Array(n * 3), u = new T.Vector3();
      for (let i = 0; i < n; i++) { u.fromBufferAttribute(rb.geometry.attributes.position, i); rb.boneTransform(i, u); u.applyMatrix4(rb.matrixWorld); R[i * 3] = u.x; R[i * 3 + 1] = u.y; R[i * 3 + 2] = u.z; }
      const len = edges.map(([p, q]) => Math.hypot(R[p * 3] - R[q * 3], R[p * 3 + 1] - R[q * 3 + 1], R[p * 3 + 2] - R[q * 3 + 2]));
      const ar = []; for (let t = 0; t < tris.length; t += 3) { const A = new T.Vector3().fromArray(R, tris[t] * 3), B = new T.Vector3().fromArray(R, tris[t + 1] * 3), C = new T.Vector3().fromArray(R, tris[t + 2] * 3); ar.push(B.sub(A).cross(C.sub(A)).length()); }
      topo = { edges, len, tris, ar, zone };
    }
    const sc = 1; // la referencia ya está en unidades del mundo
    const pos = new Float32Array(n * 3), v = new T.Vector3();
    const worst = {}; // zona -> [peor estiramiento, fase, aristas malas, peor área, fase, triángulos malos]
    for (let s = 0; s < N; s++) {
      const ph = s / N; st.update(ph); st.scene.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); body.boneTransform(i, v); v.applyMatrix4(body.matrixWorld); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
      const cnt = {};
      topo.edges.forEach(([p, q], ei) => {
        const l0 = topo.len[ei] * sc; if (l0 < 0.002) return;
        const r = Math.hypot(pos[p * 3] - pos[q * 3], pos[p * 3 + 1] - pos[q * 3 + 1], pos[p * 3 + 2] - pos[q * 3 + 2]) / l0, z = topo.zone[p];
        const W = worst[z] || (worst[z] = [1, 0, 0, 1, 0, 0]);
        if (r > ESTIRA) cnt[z + 'e'] = (cnt[z + 'e'] || 0) + 1;
        if (r > W[0]) { W[0] = r; W[1] = ph; }
      });
      for (let t = 0, ti = 0; t < topo.tris.length; t += 3, ti++) {
        const a0 = topo.ar[ti] * sc * sc; if (a0 < 1e-6) continue;
        const a = topo.tris[t] * 3, b = topo.tris[t + 1] * 3, c = topo.tris[t + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
        const r = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / a0, z = topo.zone[topo.tris[t]];
        const W = worst[z] || (worst[z] = [1, 0, 0, 1, 0, 0]);
        if (r < AREA) cnt[z + 'a'] = (cnt[z + 'a'] || 0) + 1;
        if (r < W[3]) { W[3] = r; W[4] = ph; }
      }
      for (const z in worst) { worst[z][2] = Math.max(worst[z][2], cnt[z + 'e'] || 0); worst[z][5] = Math.max(worst[z][5], cnt[z + 'a'] || 0); }
    }
    const bad = Object.entries(worst).filter(([, W]) => W[2] >= MINC || W[5] >= MINC);
    if (process.env.TODO) console.log(it, Object.entries(worst).map(([z, W]) => `${z} x${W[0].toFixed(2)}@${W[1].toFixed(2)}(${W[2]}) a${W[3].toFixed(2)}@${W[4].toFixed(2)}(${W[5]})`).join(' | '));
    if (bad.length) out.push([it, bad.map(([z, W]) => `${z}: ${W[2] >= MINC ? `${W[2]} aristas >x${ESTIRA} (máx x${W[0].toFixed(2)} fase ${W[1].toFixed(2)})` : ''}${W[5] >= MINC ? ` ${W[5]} triángulos <${AREA * 100}% (mín ${(W[3] * 100).toFixed(0)}% fase ${W[4].toFixed(2)})` : ''}`).join('; '), bad.reduce((m, [, W]) => Math.max(m, W[2] + W[5]), 0)]);
  }
  out.sort((a, b) => b[2] - a[2]);
  if (out.length) { console.log(`MALLA DEFORMADA (${out.length}):`); out.forEach(o => console.log(`${o[0]}: ${o[1]}`)); } else console.log('MALLA SANA');
});
