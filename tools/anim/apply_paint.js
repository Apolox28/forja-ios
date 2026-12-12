// Aplica el pintado por porciones a Resources/forja3d.js (usa paint.json). Correr una vez: node apply_paint.js
const fs = require('fs'), path = require('path');
const F = path.resolve(__dirname, '../../Resources/forja3d.js');
let s = fs.readFileSync(F, 'utf8');
if (s.includes('var PAINT =')) { console.log('ya aplicado'); process.exit(0); }
const EOL = s.includes('\r\n') ? '\r\n' : '\n';
function rep(a, b) { a = a.replace(/\n/g, EOL); b = b.replace(/\r?\n/g, EOL); if (!s.includes(a)) throw new Error('no encontrado: ' + a.slice(0, 60)); s = s.replace(a, () => b); }
const NEW = ['pecsM', 'pecsL', 'absU', 'absL', 'gluteUp', 'gluteLow', 'bicLong', 'bicShort', 'brachialis', 'triLong', 'triLat', 'triMed', 'rectFem', 'vastLat', 'vastMed', 'hamLat', 'hamMed', 'calfLat', 'calfMed', 'trapsL', 'absM', 'oblUp', 'oblLow', 'serratus', 'latsUp', 'latsLow', 'teresMajor', 'infraspinatus', 'rhomboids', 'tfl', 'sartorius', 'addLong', 'gracilis', 'addMagnus', 'semiTend', 'semiMem', 'peroneals', 'flexRad', 'flexUln', 'extRad', 'extUln', 'neckSCM', 'neckBack', 'pecMinor', 'teresMinor', 'vastInt', 'gluteMin', 'oblInt', 'transverse'];
rep("'lowbackV', 'absV'];", "'lowbackV', 'absV', " + NEW.map(n => "'" + n + "'").join(', ') + '];');
rep('      }\n      // suavizado:', `        // porciones: cortes de los músculos de arriba (mismas coordenadas)
        // formas completas: abdomen hasta abajo, trapecio hasta la pendiente del hombro, cuello entero y antebrazo hasta la muñeca
        W.abs[i] = ssm(0.25, 0.6, torso + gw('UpLeg') * 0.5) * front * soft(sup(x, y, 0, 133, 8.2, 15), 0.12);
        var slope = ssm(0.3, 0.6, torso + gw('Neck', 'Head') * 0.5) * ssm(0.15, 0.5, nv.y) * ssm(162, 165, y) * (1 - ssm(176, 179, y)) * (1 - ssm(15, 18, x)) * (1 - ssm(0.4, 0.75, nv.z));
        W.traps[i] = Math.max(W.traps[i], slope); W.trapsU[i] = Math.max(W.trapsU[i], slope);
        W.neck[i] = Math.max(W.neck[i], ssm(0.3, 0.6, torso + gw('Head')) * ssm(166, 169, y) * (1 - ssm(177, 180, y)) * soft(x / 6.8, 0.18) * (1 - slope));
        if (faW > 0.15) {
          var wr = ssm(0.3, 0.6, faW) * tW(fa.t, 0.02, 0.9, 0.05);
          W.forearms[i] = wr; W.forearmFlex[i] = wr * ssm(-0.15, 0.35, pd); W.forearmExt[i] = wr * ssm(0.15, -0.35, pd);
        }
        var pc = W.pecs[i]; if (pc) { var hi = ssm(158.5, 161.5, y), lo = 1 - ssm(151.5, 154.5, y); W.pecsU[i] = pc * hi; W.pecsL[i] = pc * lo; W.pecsM[i] = pc * (1 - hi) * (1 - lo); }
        var ab = W.abs[i]; if (ab) { var au = ssm(138, 140.5, y), al = 1 - ssm(129.5, 132, y); W.absU[i] = ab * au; W.absL[i] = ab * al; W.absM[i] = ab * (1 - au) * (1 - al); }
        var ob = W.obliques[i]; if (ob) { var ou = ssm(131.5, 134.5, y); W.oblUp[i] = ob * ou; W.oblLow[i] = ob * (1 - ou); }
        // serrato: costado de las costillas, bajo la axila
        W.serratus[i] = ssm(0.25, 0.6, torso) * ssm(0.25, 0.6, nv.x * sg) * ssm(-0.25, 0.1, nv.z) * soft(ell(x, y, 14, 146, 4.5, 6.5, -0.4), 0.18) * (1 - W.pecs[i]);
        var lt0 = W.lats[i]; if (lt0) { var lu = ssm(142, 147, y); W.latsUp[i] = lt0 * lu; W.latsLow[i] = lt0 * (1 - lu); }
        W.infraspinatus[i] = tm * back * soft(ell(x, y, 9.6, 154.5, 4.6, 4.2, 0.2), 0.16) * ssm(3.5, 5.5, x);
        W.teresMajor[i] = tm * back * soft(ell(x, y, 12.2, 148.2, 4.4, 2.4, 0.55), 0.18);
        W.rhomboids[i] = tm * back * soft(ell(x, y, 3.8, 154, 2.4, 6.5, -0.3), 0.18) * ssm(0.6, 1.4, x);
        var nf = ssm(-0.1, 0.2, nv.z); W.neckSCM[i] = W.neck[i] * nf;
        // la nuca es la parte del trapecio superior que sube por el cuello
        W.neckBack[i] = W.trapsU[i] * ssm(169, 172, y) * soft(x / 5.5, 0.18);
        var gt = W.glutes[i]; if (gt) { var gu = ssm(109.5, 112.5, y); W.gluteUp[i] = gt * gu; W.gluteLow[i] = gt * (1 - gu); }
        W.trapsL[i] = W.traps[i] * (1 - ssm(150, 154, y));
        if (armW > 0.15) {
          if (W.biceps[i]) { var bl = ssm(8, 20, ua.ang); W.bicLong[i] = W.biceps[i] * bl; W.bicShort[i] = W.biceps[i] * (1 - bl); }
          W.brachialis[i] = ssm(0.55, 0.8, armW) * tW(ua.t, 0.55, 0.95, 0.04) * angW(ua.ang, 78, 26, 10);
          if (W.triceps[i]) { var md = ssm(0.68, 0.76, ua.t), lt = angW(ua.ang, 125, 50, 8); W.triMed[i] = W.triceps[i] * md; W.triLat[i] = W.triceps[i] * (1 - md) * lt; W.triLong[i] = W.triceps[i] * (1 - md) * (1 - lt); }
        }
        if (thW > 0.15) {
          if (W.quads[i]) { var rf = angW(th.ang, 22, 22, 7) * (1 - ssm(0.72, 0.8, th.t)), lat = ssm(18, 30, th.ang); W.rectFem[i] = W.quads[i] * rf; W.vastLat[i] = W.quads[i] * (1 - rf) * lat; W.vastMed[i] = W.quads[i] * (1 - rf) * (1 - lat); }
          if (W.hams[i]) { var hl = angW(th.ang, 135, 46, 8); W.hamLat[i] = W.hams[i] * hl; W.hamMed[i] = W.hams[i] * (1 - hl); var st0 = angW(th.ang, -167, 18, 6); W.semiTend[i] = W.hamMed[i] * st0; W.semiMem[i] = W.hamMed[i] * (1 - st0); }
          var tg = ssm(0.3, 0.6, thW);
          W.sartorius[i] = tg * tW(th.t, 0.02, 0.9, 0.04) * angW(th.ang, 55 - 135 * clamp(th.t, 0, 0.9), 9, 4);
          W.addLong[i] = W.adductorsV[i];
          W.gracilis[i] = tg * ssm(1.5, 3, x) * tW(th.t, 0.08, 0.92, 0.04) * angW(th.ang, -96, 12, 5);
          W.addMagnus[i] = tg * tW(th.t, 0.06, 0.66, 0.04) * angW(th.ang, -128, 24, 8);
        }
        W.tfl[i] = ssm(0.3, 0.6, torso + gw('UpLeg')) * ssm(0.1, 0.45, nv.x * sg) * ssm(-0.1, 0.2, nv.z) * soft(ell(x, y, 13.6, 110, 3.6, 8, 0.15), 0.18);
        if (faW > 0.15) { var rd = ssm(-0.1, 0.2, td); W.flexRad[i] = W.forearmFlex[i] * rd; W.flexUln[i] = W.forearmFlex[i] * (1 - rd); W.extRad[i] = W.forearmExt[i] * rd; W.extUln[i] = W.forearmExt[i] * (1 - rd); }
        if (shW > 0.15) W.peroneals[i] = ssm(0.3, 0.6, shW) * tW(sk.t, 0.1, 0.78, 0.05) * angW(sk.ang, 88, 20, 8);
        if (shW > 0.15 && W.calves[i]) { var cl = angW(sk.ang, 135, 46, 8); W.calfLat[i] = W.calves[i] * cl; W.calfMed[i] = W.calves[i] * (1 - cl); }
        // músculos profundos: se pintan sobre la zona que tienen debajo
        W.pecMinor[i] = tm * front * soft(ell(x, y, 11.8, 160, 3.8, 5, 0.5), 0.18);
        W.teresMinor[i] = tm * back * soft(ell(x, y, 12.6, 151.4, 3.4, 1.7, 0.5), 0.18);
        W.gluteMin[i] = W.gluteMed[i] * soft(ell(x, y, 14, 115, 3.6, 5.5, 0.25), 0.18);
        W.oblInt[i] = ssm(0.25, 0.6, torso) * ssm(-0.1, 0.3, nv.z) * soft(ell(x, y, 10.8, 127.5, 3.2, 6.5, -0.35), 0.18);
        W.transverse[i] = ssm(0.3, 0.6, torso) * ssm(-0.3, 0.1, nv.z) * ssm(121, 123.5, y) * (1 - ssm(128.5, 131, y)) * soft(x / 15.5, 0.12);
        if (thW > 0.15) W.vastInt[i] = W.quads[i] * angW(th.ang, 22, 34, 8) * tW(th.t, 0.35, 0.78, 0.05);
      }
      // suavizado:`);
rep("core: ['absV'],", "core: ['abs', 'obliques', 'serratus'],");
rep("neck: ['neck']\n  };", "neck: ['neckSCM', 'neckBack']\n  };");
// ---- acabado tipo lámina anatómica: fibras, borde de tendón y separación entre músculos
rep('      W.__x = new Float32Array(n);', '      W.__x = new Float32Array(n);\n      W.__f = new Float32Array(n);');
rep('      }\n      // suavizado:', [
  '        // coordenada transversal a las fibras (cm), para dibujarlas',
  '        var fu = y, rolled = function (a, r) { return (a > 90 ? a - 180 : (a < -90 ? a + 180 : a)) * 0.01745 * r; };',
  '        if (W.pecs[i] > 0.1) fu = Math.atan2(y - 158, 21 - x) * 12;',
  '        else if (W.abs[i] > 0.1 || W.lowback[i] > 0.1) fu = x;',
  '        else if (W.traps[i] > 0.1) fu = Math.atan2(y - 161, 19 - x) * 12;',
  '        else if (W.lats[i] > 0.1) fu = Math.atan2(151 - y, 16 - x) * 13;',
  '        else if (W.obliques[i] > 0.1 || W.serratus[i] > 0.1) fu = (x + y) * 0.7;',
  '        else if (W.glutes[i] > 0.1 || W.gluteMed[i] > 0.1) fu = (x - y) * 0.7;',
  '        else if (thW > 0.5) fu = rolled(th.ang, 8);',
  '        else if (shW > 0.5) fu = rolled(sk.ang, 5.5);',
  '        else if (faW > 0.5) fu = rolled(fa.ang, 4);',
  '        else if (armW > 0.5) fu = rolled(ua.ang, 5);',
  '        W.__f[i] = fu;',
  '      }\n      // suavizado:'].join('\n'));
const GLSL_COLOR = (w, c) => c;
// sombreador de los ejercicios
rep("sh.vertexShader = 'attribute vec2 mw;\\nattribute float cav;\\nvarying vec2 vMw;\\nvarying float vCav;\\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\\n vMw = mw; vCav = cav;');\n      sh.fragmentShader = 'varying vec2 vMw;\\nvarying float vCav;\\n' +sh.fragmentShader",
  "sh.vertexShader = 'attribute vec2 mw;\\nattribute vec2 sf;\\nattribute float cav;\\nvarying vec2 vMw;\\nvarying vec2 vSf;\\nvarying float vCav;\\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\\n vMw = mw; vSf = sf; vCav = cav;');\n      sh.fragmentShader = 'varying vec2 vMw;\\nvarying vec2 vSf;\\nvarying float vCav;\\n' +sh.fragmentShader");
rep("' vec3 pc = mix(vec3(0.60, 0.04, 0.05), vec3(0.84, 0.12, 0.11), smoothstep(TH, 0.95, vMw.x));',\n        ' vec3 sc = mix(vec3(0.86, 0.36, 0.05), vec3(0.98, 0.56, 0.16), smoothstep(TH, 0.95, vMw.y));',",
  "' float fk = vSf.y / 1.5;',\n        ' float amp = 1.0 - smoothstep(0.25, 0.6, fwidth(fk));',\n        ' float fib = 1.0 + amp * (0.13 * sin(fk * 6.2832) + 0.05 * sin(fk * 15.1 + 1.7));',\n        ' vec3 pc = vec3(0.80, 0.09, 0.08) * fib;',\n        ' vec3 sc = vec3(0.97, 0.50, 0.09) * fib;',\n        ' vec3 tendon = vec3(0.93, 0.86, 0.80);',\n        ' pc = mix(pc, tendon, 0.65 * (1.0 - smoothstep(TH, TH + 0.2, vMw.x)));',\n        ' sc = mix(sc, tendon, 0.65 * (1.0 - smoothstep(TH, TH + 0.2, vMw.y)));',");
rep("' colM = mix(colM, pc, pa);',", "' colM = mix(colM, pc, pa);',\n        ' colM = mix(colM, tendon, 0.7 * max(pa, sa) * (1.0 - smoothstep(0.05, 0.4, vSf.x)));',");
// separación entre las porciones activas y fibra por vértice
rep("var mw = new Float32Array(n * 2);", "var mw = new Float32Array(n * 2), sf = new Float32Array(n * 2), all = active.p.concat(active.s);");
rep("mw[q * 2] = a; mw[q * 2 + 1] = b;", "mw[q * 2] = a; mw[q * 2 + 1] = b;\n          var w1 = 0, w2 = 0;\n          for (var z = 0; z < all.length; z++) { var wz = W[all[z]] ? W[all[z]][q] : 0; if (wz > w1) { w2 = w1; w1 = wz; } else if (wz > w2) w2 = wz; }\n          sf[q * 2] = (w2 > 0.2 && w1 + w2 < 1.15 && w1 < 0.82) ? w1 - w2 : 1; sf[q * 2 + 1] = W.__f ? W.__f[q] : 0;");
rep("g.setAttribute('mw', new T.BufferAttribute(mw, 2));", "g.setAttribute('mw', new T.BufferAttribute(mw, 2));\n        g.setAttribute('sf', new T.BufferAttribute(sf, 2));");
const paint = fs.readFileSync(path.join(__dirname, 'paint.json'), 'utf8').trim();
rep('  function createStage(key, eq, muscleOverride, view) {', `  var PAINT = ${paint};
  // grupo -> sus porciones
  var FAM = { pecs: /^(pecs|pecMinor)/, abs: /^(abs|obl|serratus|transverse)/, lats: /^(lats|traps|teres|rhomb|infra)/, delts: /^delts/, biceps: /^(bic|brach)/, triceps: /^tri/, forearms: /^(forearm|brachiorad|flex|ext)/, quads: /^(quads|rectFem|vast|sartorius)/, hams: /^(ham|semi)/, glutes: /^(glute|tfl)/, calves: /^(calf|calves|soleus|peroneals)/ };
  function createStage(key, eq, muscleOverride, view) {`);
rep("var active = { p: (d.p || []).slice(), s: (d.s || []).slice(),", "var pt = PAINT[key] || d;\n    var active = { p: (pt.p || []).slice(), s: (pt.s || []).slice(),");
rep('if (active.p.indexOf(mm) < 0) {', 'if (!active.p.concat(active.s).some(function (x) { return FAM[mm].test(x); })) {');
const cond = "(k === 'abs' || k === 'lowback' || active.both.indexOf(k) >= 0 ? 1 : sm)";
const cond2 = "(/^abs|^lowback/.test(k) || active.both.some(function (m) { return m === k || (FAM[m] && FAM[m].test(k)); }) ? 1 : sm)";
if (s.split(cond).length !== 3) throw new Error('condición de lado cambiada');
s = s.split(cond).join(cond2);
fs.writeFileSync(F, s);
console.log('aplicado');
