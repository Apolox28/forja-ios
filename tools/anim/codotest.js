// Rango del codo por patrón en TODO el ciclo (tabla común del Supervisor, criterios-r1.md): solo los "grave si".
// uso: node codotest.js [combos]   PASOS=24 por defecto
const load = require(require('path').resolve(__dirname, 'nodemodel.js'));
const REGLAS = [ // [patrón de la clave, nombre, máx mínimo, mín máximo (opcional)]
  [/^(pulldown|pullup|chinup|latPull)/, 'jalón/dominada', 140],
  [/^(curl|preacherCurl|concentrationCurl|spiderCurl|hammerCurl)/, 'curl', 135, 90], // la tabla común solo marca grave que no estire; mín >90 = claramente no flexiona
  [/^(bench(?!Dip)|incline|decline|floorPress|ohp|tatePress|pushPress)/, 'press', 150], // Bradford es parcial a propósito; benchDip no es press
];
load(() => {
  const D = 180 / Math.PI, N = +process.env.PASOS || 24;
  const L = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json');
  const malos = [];
  for (const k of L) {
    const r = REGLAS.find(x => x[0].test(k)); if (!r) continue;
    const st = FORJA3D.createStage(...k.split(':')), B = {};
    st.scene.traverse(o => { if (o.isBone) B[o.name.replace(/^mixamorig[:_]?/, '')] = o; });
    let mx = 0, mn = 180;
    for (let i = 0; i < N; i++) {
      st.update(i / N); st.scene.updateMatrixWorld(true);
      const p = n => new THREE.Vector3().setFromMatrixPosition(B[n].matrixWorld);
      for (const s of ['Left', 'Right']) {
        if (st.def && st.def.side && s[0] !== st.def.side) continue;
        const e = p(s + 'ForeArm'), a = p(s + 'Arm').sub(e), h = p(s + 'Hand').sub(e), c = a.angleTo(h) * D;
        mx = Math.max(mx, c); mn = Math.min(mn, c);
      }
    }
    const f = [];
    if (mx < r[2]) f.push(`codo máx ${mx.toFixed(0)}° < ${r[2]} (no estira)`);
    if (r[3] && mn > r[3]) f.push(`codo mín ${mn.toFixed(0)}° > ${r[3]} (no flexiona)`);
    if (f.length) malos.push(`${k} [${r[1]}]: ${f.join(' | ')}`);
  }
  console.log(malos.length ? malos.join('\n') + `\nRANGO DE CODO GRAVE (${malos.length})` : 'CODOS OK');
});
