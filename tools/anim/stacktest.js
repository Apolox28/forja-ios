// uso (desde tools/anim): node stacktest.js [k:eq,...]  (sin lista: las 460)
// Falla si un cable visible cambia de largo más de 15 cm en el ciclo y su pila se mueve menos de 3 cm (pila quieta mientras se tira).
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
    const cl = cables.map(() => [1e9, -1e9]), sy = stacks.map(() => [1e9, -1e9]);
    for (let i = 0; i < 24; i++) {
      st.update(i / 24); st.scene.updateMatrixWorld(true);
      cables.forEach((c, n) => { if (!vis(c)) return; const l = c.localToWorld(V().set(0, 0.5, 0)).distanceTo(c.localToWorld(V().set(0, -0.5, 0))); cl[n][0] = Math.min(cl[n][0], l); cl[n][1] = Math.max(cl[n][1], l); });
      stacks.forEach((s, n) => { if (!vis(s)) return; sy[n][0] = Math.min(sy[n][0], s.position.y); sy[n][1] = Math.max(sy[n][1], s.position.y); });
    }
    const dc = Math.max(...cl.map(r => r[1] - r[0])), ds = Math.max(...sy.map(r => r[1] - r[0]));
    if (dc > 0.15 && ds < 0.03) { bad++; console.log(k, 'pila quieta: cable cambia', (dc * 100).toFixed(0), 'cm, pila', (ds * 100).toFixed(1), 'cm'); }
  }
  console.log(bad ? 'PILAS QUIETAS (' + bad + ')' : 'PILAS OK');
  process.exit(0);
});
