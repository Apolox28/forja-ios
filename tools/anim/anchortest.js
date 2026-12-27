// Anclaje de mano, en 16 fases:
//  1) la mano de la malla sigue al agarre del solver (raíz de los dedos), falla si supera 1,5 cm;
//  2) la palma toca alguna pieza del equipo: distancia a la caja de la pieza más cercana, falla si la mejor mano supera 4 cm en algún momento.
// uso: node anchortest.js [k:eq,...]   (sin lista: las combinaciones usadas por la biblioteca).
process.chdir(__dirname);
// manos libres a propósito: brazos cruzados, carrera, cinta, zercher (barra en los codos), pasar la pesa de mano en mano, asas no modeladas
const LIBRES = /^(backExtMachine|run|treadmillIncline|zercher|kbAroundWorld|beltSquat|nordic):/;
require(__dirname + '/nodemodel.js')(() => {
  const V = () => new THREE.Vector3(), vis = o => { let v = o.visible; o.traverseAncestors(a => v = v && a.visible); return v; };
  const L = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json'), out = [], out2 = [];
  for (const it of L) {
    const [k, e] = it.split(':'); let st; try { st = FORJA3D.createStage(k, e); } catch (x) { continue; }
    const B = {}, parts = []; st.scene.traverse(o => { if (o.isBone) B[o.name.replace(/^mixamorig[:_]?/, '')] = o; if (o.isMesh && !o.isSkinnedMesh) parts.push(o); });
    const chk = /barbell|dumbbell|kettlebell|cable|machine/.test(e) && !LIBRES.test(it);
    let mx = 0, at = 0, g2 = 0, at2 = 0;
    for (let i = 0; i < 16; i++) {
      st.update(i / 16); const g = st.state.j.gripErr || {}; for (const s in g) if (g[s][0] > mx) { mx = g[s][0]; at = i / 16; }
      if (!chk) continue;
      st.scene.updateMatrixWorld(true); const p = n => V().setFromMatrixPosition(B[n].matrixWorld);
      const boxes = parts.filter(vis).map(o => { o.geometry.computeBoundingBox(); return [o, o.geometry.boundingBox, o.matrixWorld.clone().invert()]; });
      const dist = s => { const palm = p(s + 'Hand').lerp(p(s + 'HandMiddle1'), 0.8); let m = 9; for (const [o, bb, inv] of boxes) m = Math.min(m, bb.clampPoint(palm.clone().applyMatrix4(inv), V()).applyMatrix4(o.matrixWorld).distanceTo(palm)); return m; };
      const best = Math.min(dist('Left'), dist('Right')); if (best > g2) { g2 = best; at2 = i / 16; }
    }
    if (mx > 0.015) out.push(`${it}: ${(mx * 100).toFixed(1)} cm (fase ${at})`);
    if (g2 > 0.04) out2.push(`${it}: mano a ${(g2 * 100).toFixed(1)} cm del equipo (fase ${at2})`);
  }
  if (out.length) { console.log(`MANOS SIN ANCLAR (${out.length}):`); out.forEach(o => console.log(o)); } else console.log('MANOS ANCLADAS');
  if (out2.length) { console.log(`MANOS SIN AGARRE (${out2.length}):`); out2.forEach(o => console.log(o)); } else console.log('MANOS EN EL EQUIPO');
  process.exit(0);
});
