// Piezas flotantes: agrupa las piezas de equipo que se tocan (<= 1 cm) y exige que cada grupo llegue
// al suelo, a una mano o al cuerpo en todas las fases. uso: node floattest.js [k:eq,...] (sin args: todas)
const path = require('path'), load = require(path.resolve('nodemodel.js'));
const TOL = 0.01, FASES = +(process.env.FASES || 12);
load(() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const vis = o => { let v = o.visible; o.traverseAncestors(a => v = v && a.visible); return v; };
  const list = process.argv[2] ? process.argv[2].split(',') : require('./combos_used.json');
  // radio de cada hueso (segmento hueso->hijo) para "toca el cuerpo"
  const rad = n => /Hand|Finger|Thumb|Index|Middle|Ring|Pinky/.test(n) ? 0.05 : /Spine|Hips/.test(n) ? 0.16 : /Head/.test(n) ? 0.11 : /UpLeg/.test(n) ? 0.09 : /Leg|Arm|Neck|Shoulder/.test(n) ? 0.065 : /Foot|Toe/.test(n) ? 0.06 : 0.05;
  const bad = [], cab = [];
  for (const k of list) {
    const [key, eq] = k.split(':'); let st;
    try { st = FORJA3D.createStage(key, eq); } catch (e) { bad.push(k + ': no carga'); continue; }
    const bones = [], parts = [];
    st.scene.traverse(o => { if (o.isBone) bones.push(o); if (o.isMesh && !o.isSkinnedMesh && o.geometry) parts.push(o); });
    // muestras de vértices por pieza (máx 80), en local
    const samp = new Map(), mk = o => { const p = o.geometry.attributes.position; if (!p) return; const n = p.count, step = Math.max(1, Math.floor(n / 80)), a = []; for (let i = 0; i < n; i += step) a.push(V(p.getX(i), p.getY(i), p.getZ(i))); o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox, sz = bb.getSize(V()), ax = sz.x >= sz.y && sz.x >= sz.z ? 'x' : sz.y >= sz.z ? 'y' : 'z'; for (let t = 0; t <= 1.0001; t += 0.05) { const c = bb.getCenter(V()); c[ax] = bb.min[ax] + t * sz[ax]; a.push(c); } samp.set(o, a); }; // + eje largo: un cilindro solo tiene vértices en las tapas
    let worst = null, loose = null;
    for (let f = 0; f < FASES; f++) {
      st.update(f / FASES); st.scene.updateMatrixWorld(true); parts.length = 0; st.scene.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && o.geometry) { parts.push(o); if (!samp.has(o)) mk(o); } }); // las piezas que se rehacen en cada fotograma también cuentan
      const ps = parts.filter(o => vis(o) && samp.has(o));
      if (!ps.length) break;
      const W = ps.map(o => samp.get(o).map(v => v.clone().applyMatrix4(o.matrixWorld)));
      const inv = ps.map(o => o.matrixWorld.clone().invert());
      const ab = ps.map(o => new THREE.Box3().setFromObject(o).expandByScalar(TOL));
      // distancia de un punto mundial a la caja local de la pieza j (aprox. a su superficie)
      const near = (q, j, d = TOL) => { const l = q.clone().applyMatrix4(inv[j]); return ps[j].geometry.boundingBox.clampPoint(l, V()).applyMatrix4(ps[j].matrixWorld).distanceTo(q) <= d; };
      const par = ps.map((_, i) => i), fd = i => par[i] === i ? i : (par[i] = fd(par[i]));
      for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
        if (fd(a) === fd(b) || !ab[a].intersectsBox(ab[b])) continue;
        if (W[a].some(q => near(q, b)) || W[b].some(q => near(q, a))) par[fd(a)] = fd(b);
      }
      const segs = bones.filter(b => b.children.some(c => c.isBone)).flatMap(b => b.children.filter(c => c.isBone).map(c => [V().setFromMatrixPosition(b.matrixWorld), V().setFromMatrixPosition(c.matrixWorld), rad(b.name)]));
      const ok = new Set(), L = new THREE.Line3(), tmp = V();
      ps.forEach((o, i) => {
        if (ok.has(fd(i))) return;
        if (ab[i].min.y <= TOL + 0.0) { ok.add(fd(i)); return; }
        if (W[i].some(q => segs.some(([s, e, r]) => { L.set(s, e); return L.closestPointToPoint(q, true, tmp).distanceTo(q) <= r + TOL; })) || segs.some(([s, e, r]) => { for (let t = 0; t <= 1; t += 0.25) if (near(s.clone().lerp(e, t), i, r + TOL)) return true; })) ok.add(fd(i));
      });
      // cables: cada extremo debe tocar otra pieza (polea, pila, asa) o el cuerpo; apoyado en el suelo no basta
      ps.forEach((o, i) => {
        const m = o.material; if (!m || !m.color || m.color.getHex() !== 0xdfe3ea) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox, s3 = bb.getSize(V()).multiply(o.scale), ax = s3.x >= s3.y && s3.x >= s3.z ? 'x' : s3.y >= s3.z ? 'y' : 'z';
        if (s3[ax] < 0.1) return;
        for (const sg of [-1, 1]) {
          const e = bb.getCenter(V()); e[ax] += sg * bb.getSize(V())[ax] / 2; e.applyMatrix4(o.matrixWorld);
          const hit = ps.some((_, j) => j !== i && near(e, j, 0.02)) || segs.some(([sa, sb, r]) => { L.set(sa, sb); return L.closestPointToPoint(e, true, tmp).distanceTo(e) <= r + 0.03; });
          if (!hit && !loose) loose = { f: f / FASES, e: e.clone() };
        }
      });
      const free = {};
      ps.forEach((o, i) => { if (!ok.has(fd(i))) (free[fd(i)] = free[fd(i)] || { b: new THREE.Box3(), n: [] }).b.union(ab[i]), free[fd(i)].n.push(o.name || o.geometry.type.replace('Geometry', '')), (free[fd(i)].bx = free[fd(i)].bx || []).push(new THREE.Box3().setFromObject(o)); });
      for (const g of Object.values(free)) {
        const s = g.b.getSize(V()), sz = Math.max(s.x, s.y, s.z);
        if (sz < 0.04) continue; // motas
        if (!worst || sz > worst.sz) worst = { sz, f: f / FASES, y: g.b.min.y, c: g.b.getCenter(V()), n: [...new Set(g.n)].slice(0, 4).join('+'), bx: g.bx };
      }
    }
    if (worst && /^(wallBall|mbRotThrow|mbSlam|mbChestPass|mbOverheadThrow)$/.test(key) && worst.n === 'Sphere') worst = null; // balón lanzado: vuela de verdad
    if (loose) cab.push(k + ': cable suelto, extremo en ' + loose.e.toArray().map(v => v.toFixed(2)).join(',') + ' fase ' + loose.f.toFixed(2));
    if (worst) bad.push(k + ': flota ' + Math.round(worst.sz * 100) + ' cm (' + worst.n + ') centro ' + worst.c.toArray().map(v => v.toFixed(2)).join(',') + ', a ' + Math.round(worst.y * 100) + ' cm del suelo, fase ' + worst.f.toFixed(2)); if (worst && process.env.DBG) worst.bx.slice(0, 8).forEach(b => bad.push('   ' + b.min.toArray().map(v => v.toFixed(2)) + ' / ' + b.max.toArray().map(v => v.toFixed(2))));
  }
  if (bad.length) { console.log('PIEZAS FLOTANTES (' + bad.length + '):'); bad.forEach(l => console.log(l)); } else console.log('NADA FLOTA');
  if (cab.length) { console.log('CABLES SUELTOS (' + cab.length + '):'); cab.forEach(l => console.log(l)); } else console.log('CABLES UNIDOS');
  process.exit(0);
});
