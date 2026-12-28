// Continuidad del movimiento: 120 pasos por ciclo (la app usa fase lineal), incluido el salto del final al inicio.
// node motion.js [clave:equipo,...]  -> motion.json
const load = require('./nodemodel.js');
// cargadas y lanzamientos: el codo pasa de 178° a 103° en dos pasos a la velocidad real de la barra en el tirón explosivo (medido por el Supervisor)
const EXPLO = /^(powerClean|cleanPress|squatClean|hangClean|cleanJerk|wallBall)$/;
const only = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json');
const N = 120;
const med = a => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
load(() => {
  const T = THREE, res = [];
  const J = ['Hips', 'Head', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
  for (const it of only) {
    const [key, eq] = it.split(':');
    const st = FORJA3D.createStage(key, eq);
    let body = null; st.scene.traverse(o => { if (o.isSkinnedMesh && o.geometry.attributes.position.count > 5000) body = o; });
    const B = {}; body.skeleton.bones.forEach(b => B[b.name.replace(/^mixamorig[:_]?/, '')] = b);
    const P = J.map(() => []), A = { elbL: [], elbR: [], knL: [], knR: [] }, L = { armL: [], armR: [], legL: [], legR: [] };
    const wp = n => new T.Vector3().setFromMatrixPosition(B[n].matrixWorld);
    for (let k = 0; k < N; k++) {
      st.update(k / N); st.scene.updateMatrixWorld(true);
      J.forEach((n, i) => P[i].push(wp(n)));
      const ang = (a, b, c) => wp(a).sub(wp(b)).angleTo(wp(c).sub(wp(b))) * 57.3;
      A.elbL.push(ang('LeftArm', 'LeftForeArm', 'LeftHand')); A.elbR.push(ang('RightArm', 'RightForeArm', 'RightHand'));
      A.knL.push(ang('LeftUpLeg', 'LeftLeg', 'LeftFoot')); A.knR.push(ang('RightUpLeg', 'RightLeg', 'RightFoot'));
      L.armL.push(wp('LeftArm').distanceTo(wp('LeftForeArm'))); L.armR.push(wp('RightArm').distanceTo(wp('RightForeArm')));
      L.legL.push(wp('LeftUpLeg').distanceTo(wp('LeftLeg'))); L.legR.push(wp('RightUpLeg').distanceTo(wp('RightLeg')));
    }
    const flags = [];
    // saltos de posición: paso mucho mayor que el de sus vecinos
    J.forEach((n, i) => {
      const d = P[i].map((p, k) => p.distanceTo(P[i][(k + 1) % N]));
      for (let k = 0; k < N; k++) {
        const nb = []; for (let q = -4; q <= 4; q++) if (q) nb.push(d[(k + q + N) % N]);
        const m = med(nb);
        if (d[k] > 0.05 && d[k] > 4 * (m + 0.004)) flags.push({ t: 'salto', j: n, f: +(k / N).toFixed(3), cm: Math.round(d[k] * 100), vec: Math.round(m * 100) });
      }
    });
    // saltos de ángulo en codos y rodillas
    Object.keys(A).forEach(n => {
      const a = A[n], d = a.map((v, k) => Math.abs(a[(k + 1) % N] - v));
      for (let k = 0; k < N; k++) {
        const nb = []; for (let q = -4; q <= 4; q++) if (q) nb.push(d[(k + q + N) % N]);
        const m = med(nb);
        if (d[k] > 10 && d[k] > 4 * (m + 0.5) && !(EXPLO.test(key) && /^elb/.test(n))) flags.push({ t: 'angulo', j: n, f: +(k / N).toFixed(3), deg: Math.round(d[k]), vec: Math.round(m) });
      }
    });
    // huesos que se estiran
    Object.keys(L).forEach(n => { const a = L[n], m = med(a), mx = Math.max.apply(null, a.map(v => Math.abs(v - m))) / m; if (mx > 0.04) flags.push({ t: 'estira', j: n, pct: Math.round(mx * 100) }); });
    // salto al cerrar el ciclo (por separado, para destacarlo)
    const seam = flags.filter(f => f.f != null && (f.f >= (N - 1) / N - 1e-6 || f.f === 0)).length;
    res.push({ it, flags, seam });
  }
  require('fs').writeFileSync(__dirname + '/motion.json', JSON.stringify(res));
  const bad = res.filter(r => r.flags.length);
  console.log('revisadas', res.length, '| con avisos', bad.length);
});
