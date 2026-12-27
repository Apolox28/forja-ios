// uso (desde tools/anim): node cabletest.js [lista.txt]  (sin lista: las 460)  -> solo imprime los que fallan.
// Falla si un cable visible ATRAVIESA un panel (caja con 2 lados > 30 cm): así el cable "se corta" antes de la rueda.
const load = require(require('path').resolve('nodemodel.js')), fs = require('fs');
let bad = 0;
load(() => {
  const V = () => new THREE.Vector3(), vis = o => { let v = o.visible; o.traverseAncestors(a => v = v && a.visible); return v; };
  for (const k of (process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8').split(/\s+/).filter(Boolean) : require('./combos_used.json'))) {
    const st = FORJA3D.createStage(...k.split(':')), cables = [], panels = [];
    st.scene.traverse(o => { const g = o.geometry, q = g && g.parameters; if (!o.isMesh || o.isSkinnedMesh || !q) return;
      if (g.type === 'CylinderGeometry' && q.radiusTop === 0.006) cables.push(o);
      else if (g.type === 'BoxGeometry' && [q.width, q.height, q.depth].filter(d => d > 0.3).length >= 2) panels.push(o); });
    let worst = 0, at = '';
    for (let i = 0; i < 24; i++) {
      st.update(i / 24); st.scene.updateMatrixWorld(true);
      for (const c of cables.filter(vis)) for (const p of panels.filter(vis)) {
        const q = p.geometry.parameters, inv = p.matrixWorld.clone().invert(); let n = 0;
        for (let s = 0; s <= 200; s++) { const v = c.localToWorld(V().set(0, s / 200 - 0.5, 0)).applyMatrix4(inv);
          if (Math.abs(v.x) < q.width / 2 && Math.abs(v.y) < q.height / 2 && Math.abs(v.z) < q.depth / 2) n++; }
        if (n > worst) { worst = n; at = (i / 24).toFixed(2) + ' panel ' + [q.width, q.height, q.depth].join('x'); }
      }
    }
    if (worst) { bad++; console.log(k, 'cable atraviesa panel en f', at); }
  }
  console.log(bad ? 'CABLES QUE ATRAVIESAN PANEL (' + bad + ')' : 'CABLES OK');
  process.exit(0);
});
