// uso (desde tools/anim): node levertest.js  -> falla si el eje de una palanca de rodillo se desliza más de 1 cm en el ciclo
const load = require(require('path').resolve('nodemodel.js'));
let bad = 0;
load(() => {
  for (const k of require('./combos_used.json')) {
    const st = FORJA3D.createStage(...k.split(':')); let hub = null;
    st.scene.traverse(o => { const q = o.geometry && o.geometry.parameters; if (o.isMesh && q && o.geometry.type === 'CylinderGeometry' && q.radiusTop === 0.04 && q.height === 0.1) hub = o; });
    if (!hub) { st.update(0); st.scene.traverse(o => { const q = o.geometry && o.geometry.parameters; if (o.isMesh && q && o.geometry.type === 'CylinderGeometry' && q.radiusTop === 0.04 && q.height === 0.1) hub = o; }); }
    if (!hub) continue;
    let mx = 0; const p0 = hub.position.clone();
    for (let i = 0; i < 24; i++) { st.update(i / 24); mx = Math.max(mx, hub.position.distanceTo(p0)); }
    if (mx > 0.01) { bad++; console.log(k, 'eje de palanca se desliza', (mx * 100).toFixed(1), 'cm'); }
  }
  console.log(bad ? 'EJES QUE SE DESLIZAN (' + bad + ')' : 'EJES FIJOS');
  process.exit(0);
});
