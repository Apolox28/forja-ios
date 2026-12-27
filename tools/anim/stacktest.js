// uso (desde tools/anim): node stacktest.js [k:eq,...]  (sin lista: las 460)
// Falla si un cable visible cambia de largo más de 15 cm en el ciclo y su pila se mueve menos de 3 cm (pila quieta mientras se tira),
// o si la pila baja cuando el cable de la mano se alarga (pila al revés),
// o si en A/B el cable de la mano es más corto en la fase de esfuerzo que en la de reposo (polea en el sitio equivocado: el cable ayudaría).
const load = require(require('path').resolve('nodemodel.js'));
let bad = 0;
load(() => {
  const V = () => new THREE.Vector3(), vis = o => { let v = o.visible; o.traverseAncestors(a => v = v && a.visible); return v; };
  const L = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json');
  for (const k of L) {
    const st = FORJA3D.createStage(...k.split(':')), cables = [], stacks = [];
    st.scene.traverse(o => { const q = o.geometry && o.geometry.parameters;
      if (o.isMesh && !o.isSkinnedMesh && q && o.geometry.type === 'CylinderGeometry' && q.radiusTop === 0.006) cables.push(o);
      if (o.isGroup && o.children.filter(c => c.geometry && c.geometry.parameters && c.geometry.parameters.height === 0.042).length >= 10) stacks.push(o); });
    if (!stacks.length || !cables.length) continue;
    const cl = cables.map(() => [1e9, -1e9]), sy = stacks.map(() => [1e9, -1e9]), serL = cables.map(() => []), serY = [];
    for (let i = 0; i < 24; i++) {
      st.update(i / 24); st.scene.updateMatrixWorld(true);
      cables.forEach((c, n) => { if (!vis(c)) return; const l = c.localToWorld(V().set(0, 0.5, 0)).distanceTo(c.localToWorld(V().set(0, -0.5, 0))); serL[n][i] = l; cl[n][0] = Math.min(cl[n][0], l); cl[n][1] = Math.max(cl[n][1], l); });
      serY[i] = stacks[0].position.y; stacks.forEach((s, n) => { if (!vis(s)) return; sy[n][0] = Math.min(sy[n][0], s.position.y); sy[n][1] = Math.max(sy[n][1], s.position.y); });
    }
    const dc = Math.max(...cl.map(r => r[1] - r[0])), ds = Math.max(...sy.map(r => r[1] - r[0]));
    const cand = cl.map((r, n) => n).filter(n => Math.abs((cl[n][1] - cl[n][0]) - ds) > 0.02) /* fuera el tramo pila-rueda, que se acorta al subir la pila */, ci = cand.length ? cand.reduce((b, n) => cl[n][1] - cl[n][0] > cl[b][1] - cl[b][0] ? n : b, cand[0]) : 0, a = serL[ci], corr = (() => { if (a.length < 24) return 1; const ma = a.reduce((x, y) => x + y) / 24, mb = serY.reduce((x, y) => x + y) / 24; let c = 0; for (let i = 0; i < 24; i++) c += (a[i] - ma) * (serY[i] - mb); return c; })();
    if (dc > 0.15 && ds >= 0.03 && corr < 0) { bad++; console.log(k, 'pila al revés: baja cuando el cable se alarga'); }
    const D = st.def; if (!D.keys && !D.cyclic && dc > 0.15 && a.length === 24) { const ef = D.liftAt == null || D.liftAt === 1 ? 12 : 0, re = 12 - ef; if (a[ef] < a[re] - 0.03) { bad++; console.log(k, 'polea mal colocada: el cable se acorta', ((a[re] - a[ef]) * 100).toFixed(0), 'cm en el esfuerzo'); } }
    if (dc > 0.15 && ds < 0.03) { bad++; console.log(k, 'pila quieta: cable cambia', (dc * 100).toFixed(0), 'cm, pila', (ds * 100).toFixed(1), 'cm'); }
  }
  console.log(bad ? 'PILAS MAL (' + bad + ')' : 'PILAS OK');
  process.exit(0);
});
