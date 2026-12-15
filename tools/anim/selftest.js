// Cuerpo contra cuerpo: cápsulas sobre los huesos de la malla (brazos, manos, piernas) contra tronco, cabeza y la otra extremidad.
// uso: node selftest.js [k:eq,...]   Falla si una cápsula se mete más de TOL (2,5 cm) en otra.
process.chdir(__dirname);
const TOL = +(process.env.TOL || 0.025), N = +(process.env.PASOS || 24);
require(__dirname + '/nodemodel.js')(() => {
  const T = THREE, L = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json'), out = [];
  const segD = (p1, q1, p2, q2) => { // distancia mínima entre segmentos
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2), a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
    let s, t; const c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
    s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0; t = (b * s + f) / e;
    if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    return p1.clone().add(d1.multiplyScalar(s)).distanceTo(p2.clone().add(d2.multiplyScalar(t)));
  };
  for (const it of L) {
    const [k, e] = it.split(':'); let st; try { st = FORJA3D.createStage(k, e); } catch (x) { continue; }
    let body = null; st.scene.traverse(o => { if (o.isSkinnedMesh && o.geometry.attributes.position.count > 5000) body = o; }); if (!body) continue;
    const B = {}; body.skeleton.bones.forEach(b => B[b.name.replace(/^mixamorig[:_]?/, '')] = b);
    const w = n => new T.Vector3().setFromMatrixPosition(B[n].matrixWorld);
    let worst = 0, where = '';
    for (let i = 0; i < N; i++) {
      st.update(i / N); st.scene.updateMatrixWorld(true);
      const C = {}; // [p, q, radio]
      const chest = w('Spine2'), hips = w('Hips'), head = w('Head');
      C.tronco = [hips.clone().lerp(chest, 0.25), chest, 0.10]; C.cabeza = [head.clone().add(new T.Vector3(0, 0.06, 0)), head.clone().add(new T.Vector3(0, 0.1, 0)), 0.085];
      for (const s of ['Left', 'Right']) {
        C['antebrazo' + s[0]] = [w(s + 'ForeArm').lerp(w(s + 'Hand'), 0.35), w(s + 'Hand'), 0.032];
        C['mano' + s[0]] = [w(s + 'Hand'), w(s + 'HandMiddle1'), 0.03];
        C['muslo' + s[0]] = [w(s + 'UpLeg').lerp(w(s + 'Leg'), 0.3), w(s + 'Leg'), 0.06];
        C['pierna' + s[0]] = [w(s + 'Leg').lerp(w(s + 'Foot'), 0.15), w(s + 'Foot'), 0.045];
      }
      const pairs = [];
      for (const s of 'LR') { for (const t of ['tronco', 'cabeza', 'musloL', 'musloR', 'piernaL', 'piernaR']) { pairs.push(['antebrazo' + s, t], ['mano' + s, t]); } }
      pairs.push(['musloL', 'musloR'], ['piernaL', 'piernaR'], ['antebrazoL', 'antebrazoR'], ['manoL', 'antebrazoR'], ['manoR', 'antebrazoL']);
      for (const [a, b] of pairs) { const A = C[a], Bc = C[b]; const pen = A[2] + Bc[2] - segD(A[0], A[1], Bc[0], Bc[1]); if (pen > worst) { worst = pen; where = `${a}/${b} fase ${(i / N).toFixed(2)}`; } }
    }
    if (worst > TOL) out.push([it, worst, where]);
  }
  out.sort((a, b) => b[1] - a[1]);
  if (out.length) { console.log(`CUERPO ATRAVESADO (${out.length}):`); out.forEach(o => console.log(`${o[0]}: ${(o[1] * 100).toFixed(1)} cm (${o[2]})`)); } else console.log('SIN AUTOCHOQUES');
});
