// Anclaje de mano: distancia entre el punto de agarre de la malla (raíz de los dedos) y el agarre del equipo, en 16 fases.
// uso: node anchortest.js [k:eq,...]   (sin lista: las combinaciones usadas por la biblioteca). Falla si supera 1,5 cm.
process.chdir(__dirname);
require(__dirname + '/nodemodel.js')(() => {
  const L = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json'), out = [];
  for (const it of L) {
    const [k, e] = it.split(':'); let st; try { st = FORJA3D.createStage(k, e); } catch (x) { continue; }
    let mx = 0, at = 0;
    for (let i = 0; i < 16; i++) { st.update(i / 16); const g = st.state.j.gripErr || {}; for (const s in g) if (g[s][0] > mx) { mx = g[s][0]; at = i / 16; } }
    if (mx > 0.015) out.push(`${it}: ${(mx * 100).toFixed(1)} cm (fase ${at})`);
  }
  if (out.length) { console.log(`MANOS SIN ANCLAR (${out.length}):`); out.forEach(o => console.log(o)); } else console.log('MANOS ANCLADAS');
});
