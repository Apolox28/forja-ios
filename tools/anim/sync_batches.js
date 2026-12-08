// node sync_batches.js [escribir]: compara cada variants_bN.js con su región en variants.js; con "escribir" reescribe el lote desde variants.js (variants.js manda)
const fs = require('fs'); const v = fs.readFileSync('variants.js', 'utf8').replace(/\r\n/g, '\n'); const w = process.argv[2] === 'escribir';
for (const f of fs.readdirSync('.').filter(x => /^variants_b\d+\.js$/.test(x)).sort((a, b) => +a.match(/\d+/) - +b.match(/\d+/))) {
  const tag = '// lote ' + f, ti = v.indexOf(tag); if (ti < 0) { console.log(f, 'NO ESTÁ'); continue; }
  const st = ti + tag.length + 1, nx = v.indexOf('\n  // lote ', st); let reg = v.slice(st, nx >= 0 ? nx : v.length);
  const raw = fs.readFileSync(f, 'utf8'), crlf = raw.includes('\r\n'), b = raw.replace(/\r\n/g, '\n');
  const same = reg.replace(/\s+$/, '') === b.replace(/\s+$/, '');
  if (!same) { const rl = reg.split('\n'), bl = b.split('\n'); let n = 0; rl.forEach((l, i) => { if (l !== bl[i]) n++; }); console.log(f, 'DISTINTO', n, 'líneas'); if (w) { let o = reg.replace(/\s+$/, '') + '\n'; if (crlf) o = o.replace(/\n/g, '\r\n'); fs.writeFileSync(f, o); } }
}
console.log('fin');
