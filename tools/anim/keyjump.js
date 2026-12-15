// Saltos por claves que no se pueden interpolar: entre dos fases seguidas, una propiedad que es objeto/lista en una
// y falta en la otra, listas de distinto largo o textos distintos. node keyjump.js [clave:equipo,...]
global.FORJA3D_NO_BAKE = 1;
require('./nodemodel.js')(() => {
  const only = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json');
  const seen = new Set(), out = [];
  for (const it of only) {
    const [k, e] = it.split(':'); if (seen.has(k)) continue; seen.add(k);
    const d = FORJA3D.createStage(k, e).def; if (!d.keys) continue;
    const K = d.keys, bad = [];
    const cmp = (x, y, p) => {
      const ox = x !== null && typeof x === 'object', oy = y !== null && typeof y === 'object';
      if (Array.isArray(x) && Array.isArray(y)) { if (x.length !== y.length && x.every(v => typeof v === 'number')) bad.push(p + ' largo ' + x.length + '/' + y.length); else x.forEach((v, i) => cmp(v, y[i], p + '[' + i + ']')); return; }
      if (ox && oy) { new Set([...Object.keys(x), ...Object.keys(y)]).forEach(q => cmp(x[q], y[q], p + '.' + q)); return; }
      if (ox !== oy && (x != null || y != null)) { bad.push(p + ' ' + (ox ? 'objeto' : JSON.stringify(x)) + '/' + (oy ? 'objeto' : JSON.stringify(y))); return; }
      if (typeof x === 'string' && typeof y === 'string' && x !== y) bad.push(p + ' ' + x + '/' + y);
    };
    for (let i = 0; i < K.length - 1; i++) { const n = bad.length; cmp(K[i][1], K[i + 1][1], ''); for (let q = n; q < bad.length; q++) bad[q] = K[i][0] + '→' + K[i + 1][0] + ' ' + bad[q]; }
    if (bad.length) out.push(k + ': ' + bad.slice(0, 4).join(' | ') + (bad.length > 4 ? ' (+' + (bad.length - 4) + ')' : ''));
  }
  console.log(out.join('\n')); console.log('con saltos de clave:', out.length);
});
