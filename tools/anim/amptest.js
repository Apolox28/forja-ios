// Amplitud: recorrido (cm) de manos, cadera, pies y cabeza en el ciclo. Marca los ejercicios casi estáticos.
// uso: node amptest.js [k:eq,...]   (sin lista: las combinaciones usadas por la biblioteca)
const path = require('path'), root = path.join(__dirname, '..', '..');
global.THREE = require(path.join(root, 'Resources', 'three.min.js')); globalThis.window = globalThis; global.requestAnimationFrame = () => {};
require(path.join(root, 'Resources', 'forja3d.js')); const F = globalThis.FORJA3D;
const list = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json');
const ISO = /plank|hold|hang|stretch|wallSit|lSit|vSit|bridgeHold|isom|deadHang|yoga|meditat|breath|pilates|neckFlexionWeighted/i; // sostenidos a propósito
const MIN = 12; // cm: por debajo, casi estático
const bad = [];
for (const it of list) {
  const [k, e] = it.split(':'); let st; try { st = F.createStage(k, e); } catch (x) { continue; }
  const P = { mano: [], cadera: [], pie: [], cabeza: [] };
  for (let i = 0; i < 24; i++) { st.update(i / 24); const j = st.state.j; P.mano.push(j.hand.L.clone(), j.hand.R.clone()); P.cadera.push(j.hip.clone()); P.pie.push(j.ank.L.clone(), j.ank.R.clone()); P.cabeza.push(j.head.clone()); }
  // recorrido por articulación: la mayor distancia entre dos instantes de la misma mano/pie
  const r = a => { let m = 0; for (let s = 0; s < 2; s++) { const q = a.filter((_, i) => a.length % 2 || i % 2 === s || a.length === 24); for (const p of q) for (const o of q) m = Math.max(m, p.distanceTo(o)); } return Math.round(m * 100); };
  const o = { mano: r(P.mano.filter((_, i) => i % 2 === 0)) , manoR: r(P.mano.filter((_, i) => i % 2 === 1)), cadera: r(P.cadera), pie: r(P.pie.filter((_, i) => i % 2 === 0)), pieR: r(P.pie.filter((_, i) => i % 2 === 1)), cabeza: r(P.cabeza) };
  const mx = Math.max(o.mano, o.manoR, o.cadera, o.pie, o.pieR, o.cabeza);
  if (mx < MIN && !ISO.test(k)) bad.push(`${it} (máx ${mx} cm: manos ${o.mano}/${o.manoR}, cadera ${o.cadera}, pies ${o.pie}/${o.pieR}, cabeza ${o.cabeza})`);
}
if (bad.length) { console.log(`RECORRIDO CORTO (${bad.length}):`); bad.forEach(b => console.log(b)); } else console.log('RECORRIDOS OK');
