// Forja 3D (v3) — animaciones de ejercicios con three.js
// FORJA3D.createStage(pattern, equipment, muscleOverride) -> { scene, camera, update(phase) }
// FORJA3D.mount(canvas, pattern, equipment, opts)   (animación en bucle)
(function (global) {
  'use strict';
  var T = global.THREE;
  if (T.ColorManagement) T.ColorManagement.legacyMode = false;

  // ---------------------------------------------------------------------------
  //  Medidas (metros)
  // ---------------------------------------------------------------------------
  // Medidas tomadas del esqueleto del modelo (escala: cadera a 0,97 m)
  var SPINE = 0.4038, SHO_F = -0.0354, UA = 0.2228, FAW = 0.2643, GRIP = 0.104, FA = FAW + GRIP, TH = 0.4519, SH = 0.4323;
  var SHO_W = 0.1748, HIP_W = 0.0808, ANK = 0.0883, REACH = UA + FA;
  var Y = new T.Vector3(0, 1, 0);

  function V(x, y, z) { return new T.Vector3(x || 0, y || 0, z || 0); }
  function rad(a) { return a * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }

  // ---------------------------------------------------------------------------
  //  Cinemática
  // ---------------------------------------------------------------------------
  // polo de codo o rodilla; si viene mezclado entre una fase con polo y otra sin él, el que falta es el de por defecto
  function poleOf(p, def, sg) {
    if (p && p.mixPole) {
      var a = p.mixPole[0] ? V(p.mixPole[0][0], p.mixPole[0][1], (p.mixPole[0][2] || 0) * sg) : def.clone(), b = p.mixPole[1] ? V(p.mixPole[1][0], p.mixPole[1][1], (p.mixPole[1][2] || 0) * sg) : def.clone();
      a.normalize(); b.normalize(); var tq = p.mixPole[2];
      if (a.dot(b) > -0.3) return a.lerp(b, tq).normalize(); // giro corto
      var mid = V(0, 0, sg); mid.sub(a.clone().multiplyScalar(mid.dot(a))); if (mid.lengthSq() < 1e-4) mid = V(1, 0, 0); mid.normalize(); // polos casi opuestos: el codo pasa por fuera, sin dar la vuelta
      return tq < 0.5 ? a.lerp(mid, tq * 2).normalize() : mid.lerp(b, tq * 2 - 1).normalize();
    }
    return (p ? V(p[0], p[1], (p[2] || 0) * sg) : def.clone()).normalize();
  }
  // soft: banda (fracción del largo) en la que la extensión final se suaviza; sin ella el codo salta al bloquearse
  function ik(root, target, l1, l2, pole, soft, fbDir) {
    var d = target.clone().sub(root), L = l1 + l2, raw = d.length(), u = raw / L;
    if (soft && u > 1 - soft) raw = u >= 1 + soft ? L : L * (1 - (1 + soft - u) * (1 + soft - u) / (4 * soft));
    var dist = clamp(raw, 1e-4, L - 1e-4);
    var dn = d.clone().normalize();
    var a = Math.acos(clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1));
    var pn = pole.length() > 0.999 ? pole.clone().normalize() : pole.clone(), p = pn.clone().sub(dn.clone().multiplyScalar(pn.dot(dn)));
    // polo casi paralelo al hueso: se mezcla poco a poco con 'abajo y atrás' para que la articulación no dé la vuelta de golpe
    var pw = Math.max(0, 1 - p.length() / 0.7); if (pw > 0) { var fb = fbDir ? fbDir.clone() : V(-0.3, -1, 0); fb.sub(dn.clone().multiplyScalar(fb.dot(dn))); if (fb.length() > 0.25) p.add(fb.normalize().multiplyScalar(pw * pw)); } // respaldo casi paralelo al hueso: normalizarlo daría una dirección al azar (rodillas cruzadas)
    if (p.lengthSq() < 1e-6) p = V(0, 1, 0).sub(dn.clone().multiplyScalar(dn.y));
    p.normalize();
    var mid = root.clone().add(dn.clone().multiplyScalar(Math.cos(a) * l1)).add(p.multiplyScalar(Math.sin(a) * l1));
    var end = mid.clone().add(target.clone().sub(mid).normalize().multiplyScalar(l2));
    return [mid, end];
  }
  function dirS(a) { return V(Math.sin(rad(a)), -Math.cos(rad(a)), 0); }          // plano sagital (0 = abajo, + = delante)
  function dirF(a, sg) { return V(0, -Math.cos(rad(a)), sg * Math.sin(rad(a))); } // plano frontal (+ = hacia fuera)
  function footVec(f) { return V(Math.cos(rad(f)), -Math.sin(rad(f)), 0); }        // 0 = plano hacia delante, + = punta abajo
  function footUp(f) { return V(Math.sin(rad(f)), Math.cos(rad(f)), 0); }

  function num(v) { return typeof v === 'boolean' ? (v ? 1 : 0) : v; }
  // Palmas con nombre distinto y polos que solo define una fase: se guardan los dos extremos y se mezclan al resolver
  var PALMS = { sup: 1, pro: 1, neu: 1, semi: 1 };
  function softPair(key, a, b, t) {
    if (key === 'pole' && (Array.isArray(a) || Array.isArray(b)) && (a == null || b == null || (Array.isArray(a) && Array.isArray(b) && a.length && b.length))) return { mixPole: [a || null, b || null, t] }; // dos polos: se giran (no se mezclan componente a componente)
    if (key === 'palm' && a !== b && (PALMS[a] || Array.isArray(a) || a == null) && (PALMS[b] || Array.isArray(b) || b == null) && !(Array.isArray(a) && Array.isArray(b))) return { mixPalm: [a || 'neu', b || 'neu', t] };
    return undefined;
  }
  function mixVal(a, b, t) {
    a = num(a); b = num(b);
    if (typeof a === 'number' && b === undefined) return lerp(a, 0, t);
    if (a === undefined && typeof b === 'number') return lerp(0, b, t);
    if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, t);
    if (Array.isArray(a) && Array.isArray(b)) return a.map(function (v, i) { return mixVal(v, b[i], t); });
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      var r = {}, k;
      for (k in a) { var sp = softPair(k, a[k], b[k], t); r[k] = sp !== undefined ? sp : (k in b) ? mixVal(a[k], b[k], t) : (typeof num(a[k]) === 'number' ? mixVal(a[k], undefined, t) : a[k]); }
      for (k in b) if (!(k in r)) { var sq = softPair(k, undefined, b[k], t); r[k] = sq !== undefined ? sq : (typeof num(b[k]) === 'number') ? mixVal(undefined, b[k], t) : b[k]; }
      return r;
    }
    return t < 0.5 ? a : b;
  }

  function boneFront(a, b, torsoFwd) {
    var d = b.clone().sub(a).normalize();
    var f = V(0, 0, 1).cross(d);
    if (f.lengthSq() < 0.09) f = torsoFwd.clone().sub(d.clone().multiplyScalar(torsoFwd.dot(d)));
    if (f.lengthSq() < 1e-6) f = V(0, 1, 0);
    return f.normalize();
  }

  // Resuelve una postura -> articulaciones 3D
  function solve(f) {
    var j = {};
    var tt = rad(f.torso || 0);
    j.up = V(Math.sin(tt), Math.cos(tt), 0);
    j.fwd = V(Math.cos(tt), -Math.sin(tt), 0);
    j.side = V(0, 0, 1);
    // inclinación lateral del tronco (f.lean, + = hacia la derecha): la columna gira sobre el eje frontal; la pelvis no se inclina
    j.upP = j.up.clone(); // pelvis: no sigue la inclinación lateral
    if (f.lean) { var lr = rad(f.lean); j.up.applyAxisAngle(j.fwd, lr); j.side.applyAxisAngle(j.fwd, lr); }
    // giro del tronco (twist, + = el pecho gira hacia la izquierda): la pelvis no gira
    var twr = rad(f.twist || 0);
    j.fwdT = twr ? j.fwd.clone().applyAxisAngle(j.up, twr) : j.fwd.clone();
    j.sideT = twr ? j.side.clone().applyAxisAngle(j.up, twr) : j.side.clone();
    j.shr = f.shr || 0;
    j.hip = V(f.hip[0] + (f._bOff ? f._bOff[0] : 0), f.hip[1] + (f._bOff ? f._bOff[1] : 0), f.hip[2] || 0);
    j.shoC = j.hip.clone().add(j.up.clone().multiplyScalar(SPINE)).add(j.fwd.clone().multiplyScalar(SHO_F));
    var hu = j.up.clone();
    if (f.head) hu = j.up.clone().multiplyScalar(Math.cos(rad(f.head))).add(j.fwd.clone().multiplyScalar(Math.sin(rad(f.head))));
    j.headUp = hu;
    j.headFwd = V(hu.y, -hu.x, 0);
    if (twr) { j.headUp = hu.clone().applyAxisAngle(j.up, twr * 0.8); j.headFwd = j.headFwd.applyAxisAngle(j.up, twr * 0.8); }
    j.neck = j.shoC.clone().add(j.up.clone().multiplyScalar(0.09)).add(j.fwd.clone().multiplyScalar(0.03));
    j.head = j.neck.clone().add(hu.clone().multiplyScalar(0.15)).add(j.headFwd ? V(0, 0, 0) : V(0, 0, 0));
    j.sho = {}; j.el = {}; j.hand = {}; j.hipJ = {}; j.knee = {}; j.ank = {}; j.toe = {};
    j.footDir = {}; j.footUp = {}; j.palm = {}; j.handDir = {}; j.handMode = {};
    [-1, 1].forEach(function (sg) {
      var k = sg < 0 ? 'L' : 'R';
      j.sho[k] = j.shoC.clone().add(j.sideT.clone().multiplyScalar(sg * SHO_W)).add(V(0, j.shr, 0));
      j.hipJ[k] = j.hip.clone().add(V(0, 0, sg * HIP_W));

      // ---- Brazos ----
      var A = (k === 'L' ? f.armsL : f.armsR) || f.arms || { ua: 0, fa: 0 };
      var sh = j.sho[k], target = null;
      var gw = A.gw != null ? A.gw : 0.24;
      if (A.ik) target = V(A.ik[0], A.ik[1], A.ik.length > 2 ? A.ik[2] * sg : sg * gw);
      else if (A.relC) target = j.shoC.clone().add(j.fwdT.clone().multiplyScalar(A.relC[0])).add(j.up.clone().multiplyScalar(A.relC[1])).add(j.sideT.clone().multiplyScalar(sg * gw));
      else if (A.rel) target = sh.clone().add(V(A.rel[0], A.rel[1], (A.rel[2] || 0) * sg));
      else if (A.temple) target = j.head.clone().add(j.headFwd.clone().multiplyScalar(A.templeF != null ? A.templeF : -0.02)).add(V(0, -0.01, sg * (A.templeW || 0.13))); // templeF/templeW: manos delante de la frente (disco)
      // desplazamiento precalculado para que la pesa no atraviese el cuerpo
      var hOff = f._hOff && f._hOff[k];
      if (hOff && (Math.abs(hOff[0]) + Math.abs(hOff[1]) + Math.abs(hOff[2])) > 1e-4) {
        var e0 = null;
        if (!target) {
          var dA0 = A.plane === 'f' ? dirF(A.ua, sg) : dirS(A.ua), dB0 = A.plane === 'f' ? dirF(A.fa, sg) : dirS(A.fa); if (A.faIn) { var fi0 = A.faIn * Math.PI / 180; dB0 = dB0.multiplyScalar(Math.cos(fi0)).add(V(0, 0, -sg * Math.sin(fi0))).normalize(); } if (A.uaIn) { var ui0 = A.uaIn * Math.PI / 180; dA0 = dA0.multiplyScalar(Math.cos(ui0)).add(V(0, 0, -sg * Math.sin(ui0))).normalize(); }
          e0 = sh.clone().add(dA0.multiplyScalar(UA));
          target = e0.clone().add(dB0.multiplyScalar(FA));
          // el polo apunta al codo de la postura sin desvío: al pasar a IK el codo no salta
          var ax0 = target.clone().sub(sh).normalize(), pv0 = e0.clone().sub(sh);
          pv0.sub(ax0.multiplyScalar(pv0.dot(ax0)));
          if (!A.pole || A.pole.mixPole) A = Object.assign({}, A, { pole: pv0.lengthSq() > 1e-8 ? [pv0.x, pv0.y, pv0.z * sg] : [0, -1, 0.35] });
        }
        target = target.clone().add(V(hOff[0], hOff[1], hOff[2]));
        if (A.pin && e0) target = e0.clone().add(target.clone().sub(e0).normalize().multiplyScalar(FA)); // codo apoyado (banco Scott): el desvío solo gira el antebrazo
      }
      if (target) {
        if (A.straight) {
          var full = sh.clone().add(target.clone().sub(sh).normalize().multiplyScalar(REACH * 1.03)); // 1,03: pasado el margen suave del IK, el brazo queda recto de verdad
          target = target.clone().lerp(full, clamp(num(A.straight), 0, 1));
        } else {
          var dRe = target.distanceTo(sh) / REACH; // mano casi al alcance (bloqueo de press, colgado): el brazo termina de estirarse
          var hang = f._free ? ssm(-0.46, -0.55, target.y - sh.y) * ssm(0.3, 0.2, Math.hypot(target.x - sh.x, target.z - sh.z)) : 0; // colgando con peso: brazo recto (antes de alargar el agarre ya lo estaba)
          if (dRe > 0.8 && dRe < 1.05 && A.hand !== 'flat' && !(A.pin && e0)) target = target.clone().lerp(sh.clone().add(target.clone().sub(sh).normalize().multiplyScalar(REACH * 1.03)), ssm(0.8, 0.99 - 0.09 * hang, dRe));
        }
        var wrT = (A.wrist && A.wristIk && A.hand !== 'flat') ? rad(num(A.wrist)) : 0, FAk = wrT ? Math.sqrt(FAW * FAW + GRIP * GRIP + 2 * FAW * GRIP * Math.cos(wrT)) : FA; // muñeca doblada: el agarre queda más cerca del codo y fuera de la línea del antebrazo
        var dMin = Math.sqrt(UA * UA + FAk * FAk + 2 * UA * FAk * Math.cos(rad(A.flexMax || 150))), dT = target.distanceTo(sh); // codo como mucho a 150°: la mano no se mete en el hombro
        if (dT < dMin && dT > 1e-4) target = sh.clone().add(target.clone().sub(sh).multiplyScalar(dMin / dT));
        var pole = poleOf(A.pole, j.fwd.clone().multiplyScalar(-0.6).add(j.up.clone().multiplyScalar(-1)).add(V(0, 0, sg * 0.35)), sg);
        var r = ik(sh, target, UA, FAk, pole, 0.03, V(-0.2, -1, 0.7 * sg));
        j.el[k] = r[0]; j.hand[k] = r[1]; if (wrT) { j.wrB = j.wrB || {}; j.wrB[k] = Math.atan2(GRIP * Math.sin(wrT), FAW + GRIP * Math.cos(wrT)); } j.tgt = j.tgt || {}; j.tgt[k] = { p: target.clone(), straight: !!(A.straight && num(A.straight) > 0.01) };
      } else {
        var dA = A.plane === 'f' ? dirF(A.ua, sg) : dirS(A.ua);
        var dB = A.plane === 'f' ? dirF(A.fa, sg) : dirS(A.fa);
        if (A.faIn) { var fi = A.faIn * Math.PI / 180; dB = dB.multiplyScalar(Math.cos(fi)).add(V(0, 0, -sg * Math.sin(fi))).normalize(); }
        if (A.uaIn) { var ui = A.uaIn * Math.PI / 180; dA = dA.multiplyScalar(Math.cos(ui)).add(V(0, 0, -sg * Math.sin(ui))).normalize(); } // uaIn: húmero hacia el centro // faIn: antebrazo girado hacia el centro (manos juntas en una cuerda)
        j.el[k] = sh.clone().add(dA.multiplyScalar(UA));
        j.hand[k] = j.el[k].clone().add(dB.multiplyScalar(FA));
      }
      // Orientación de la mano: palma
      var fd = j.hand[k].clone().sub(j.el[k]).normalize();
      var front = boneFront(j.el[k], j.hand[k], j.fwd);
      var palm;
      var pm = A.palm || 'neu';
      var palmVec = function (q) {
        if (Array.isArray(q)) return V(q[0], q[1], (q[2] || 0) * sg);
        if (q === 'sup') return front.clone();
        if (q === 'pro') return front.clone().multiplyScalar(-1);
        if (q === 'semi') return front.clone().multiplyScalar(0.72).add(V(0, 0, -sg * 0.69)); // semisupina (barra Z): entre supina y neutra
        return V(0, 0, -sg); // neutra: palmas hacia el cuerpo
      };
      if (pm && pm.mixPalm) {
        // de supina a prona (o al revés) la muñeca gira pasando por neutra, nunca da la vuelta de golpe
        var pa = palmVec(pm.mixPalm[0]).normalize(), pb = palmVec(pm.mixPalm[1]).normalize(), pt = pm.mixPalm[2], nu = V(0, 0, -sg);
        if (pa.dot(pb) < -0.3) palm = pt < 0.5 ? pa.lerp(nu, pt * 2) : nu.lerp(pb, pt * 2 - 1);
        else palm = pa.lerp(pb, pt);
      } else palm = palmVec(pm);
      palm.sub(fd.clone().multiplyScalar(palm.dot(fd)));
      if (palm.lengthSq() < 1e-4) palm = front.clone();
      j.palm[k] = palm.normalize();
      j.handMode[k] = A.hand || 'fist';
      j.wrist = j.wrist || {};
      if (A.wrist && !(A.hand === 'flat')) {
        if (j.wrB && j.wrB[k] != null) { var bW = j.wrB[k], u0 = fd.clone(), p0 = j.palm[k].clone(); fd = u0.clone().multiplyScalar(Math.cos(bW)).sub(p0.clone().multiplyScalar(Math.sin(bW))).normalize(); j.palm[k] = p0.multiplyScalar(Math.cos(bW)).add(u0.multiplyScalar(Math.sin(bW))).normalize(); delete j.wrB[k]; } // el antebrazo se aparta de la línea codo-agarre para que la mano doblada caiga en el objetivo
        var wax = fd.clone().cross(j.palm[k]).normalize(), wr = rad(num(A.wrist));
        var hd2 = fd.clone().multiplyScalar(Math.cos(wr)).add(j.palm[k].clone().multiplyScalar(Math.sin(wr))).normalize();
        var pl2 = j.palm[k].clone().multiplyScalar(Math.cos(wr)).sub(fd.clone().multiplyScalar(Math.sin(wr))).normalize();
        var wpt = j.el[k].clone().add(fd.clone().multiplyScalar(FAW));
        j.hand[k] = wpt.clone().add(hd2.clone().multiplyScalar(GRIP));
        j.palm[k] = pl2; j.wrist[k] = hd2; j.fdT = j.fdT || {}; j.fdT[k] = fd.clone(); // antebrazo real (la malla lo necesita: el agarre no está en su línea)
        if (j.tgt && j.tgt[k]) j.tgt[k].p = j.hand[k].clone(); // la mano gira alrededor de la muñeca
      }
      if (A.hand === 'flat' && A.flatDir) {
        j.handDir[k] = V(A.flatDir[0], A.flatDir[1], (A.flatDir[2] || 0) * sg).normalize();
        j.palm[k] = A.flatPalm ? V(A.flatPalm[0], A.flatPalm[1], (A.flatPalm[2] || 0) * sg).normalize() : V(0, -1, 0); // flatPalm: palma de la mano abierta (por defecto hacia el suelo)
      } else j.handDir[k] = (j.wrist && j.wrist[k]) ? j.wrist[k] : fd;

      // ---- Piernas ----
      var Lg = (k === 'L' ? f.legsL : f.legsR) || f.legs || { th: 0, sh: 0 };
      var hp = j.hipJ[k];
      var fw = Lg.fw != null ? Lg.fw : 0.12;
      var ank = null, fAng = Lg.foot;
      if (Lg.ball) { // apoyo en la bola del pie (gemelos, talón levantado)
        var bf = fAng || 0;
        var ball = V(Lg.ball[0], Lg.ball[1], sg * fw);
        ank = ball.clone().sub(footVec(bf).multiplyScalar(0.13)).add(footUp(bf).multiplyScalar(ANK));
      } else if (Lg.ik) ank = V(Lg.ik[0], Lg.ik[1], Lg.ik.length > 2 ? Lg.ik[2] * sg : sg * fw);
      else if (Lg.rel) ank = hp.clone().add(V(Lg.rel[0], Lg.rel[1], (Lg.rel[2] || 0) * sg));
      if (ank && !Lg.ball && ank.y < ANK) ank.y = ANK;
      if (ank) {
        var kdl = Math.abs(ank.clone().sub(hp).normalize().y), kdef = V(1, 0.15, sg * 0.18).lerp(V(0, 1, sg * 0.25), 1 - ssm(0.3, 0.6, kdl)); // pierna casi horizontal (tumbado): rodilla arriba y afuera, si no se cruza con la otra
        var kp = poleOf(Lg.pole, kdef, sg);
        // punta del pie abierta: la rodilla sigue la dirección de los dedos
        if (Lg.toe) kp.add(V(0, 0, sg * Math.tan(rad(Lg.toe)) * kp.length()));
        var rl = ik(hp, ank, TH, SH, kp, 0.03, V(1, 0, 0));
        j.knee[k] = rl[0]; j.ank[k] = rl[1];
      } else {
        var tA = Lg.plane === 'f' ? dirF(Lg.th, sg) : dirS(Lg.th);
        var sA = Lg.plane === 'f' ? dirF(Lg.sh, sg) : dirS(Lg.sh);
        j.knee[k] = hp.clone().add(tA.multiplyScalar(TH));
        j.ank[k] = j.knee[k].clone().add(sA.multiplyScalar(SH));
      }
      if (fAng == null && Lg.footRel == null && !Lg.footFlip && j.ank[k].y < 0.14 + (Lg.base || 0)) fAng = 0;
      var footDir, fUp;
      if (Lg.footRel != null) {
        var sd = j.ank[k].clone().sub(j.knee[k]).normalize(), pp = V(-sd.y, sd.x, 0).normalize();
        var a = rad(Lg.footRel);
        footDir = pp.clone().multiplyScalar(Math.cos(a)).add(sd.clone().multiplyScalar(Math.sin(a))).normalize();
        fUp = V(-footDir.y, footDir.x, 0);
      } else if (fAng != null) { footDir = footVec(fAng); fUp = footUp(fAng); }
      else {
        var shin = j.ank[k].clone().sub(j.knee[k]).normalize();
        footDir = V(-shin.y, shin.x, 0);
        if (Lg.footFlip) footDir.multiplyScalar(-1);
        if (footDir.lengthSq() < 1e-6) footDir = V(1, 0, 0);
        footDir.normalize();
        fUp = V(-footDir.y, footDir.x, 0);
        if (Lg.footFlip) fUp.multiplyScalar(-1);
      }
      if (Lg.toe) { footDir = footDir.clone().applyAxisAngle(fUp, -sg * rad(Lg.toe)); }
      // la bola del pie nunca bajo el suelo: si quedaría hundida, el pie gira sobre el tobillo (menos punta) hasta apoyarla
      var onBall = false;
      if (!Lg.ball && j.ank[k].y < 0.3) {
        var bAx = footDir.clone().cross(fUp).normalize(), ballY = function () { return j.ank[k].y + footDir.y * 0.13 - fUp.y * (ANK - 0.012); };
        for (var it = 0; it < 30 && ballY() < 0.0115; it++) { var ry = ballY(); footDir.applyAxisAngle(bAx, rad(2)); fUp.applyAxisAngle(bAx, rad(2)); if (ballY() < ry) { footDir.applyAxisAngle(bAx, rad(-4)); fUp.applyAxisAngle(bAx, rad(-4)); } onBall = true; }
        if (!onBall && footDir.y < -0.3 && ballY() < 0.05) onBall = true;
      }
      j.footDir[k] = footDir; j.footUp[k] = fUp;
      j.ball = j.ball || {}; j.ball[k] = !!Lg.ball || onBall || (fAng != null && fAng > 18 && j.ank[k].y < 0.2); // talón levantado junto al suelo: los dedos se doblan y quedan apoyados
      j.toe[k] = j.ank[k].clone().add(footDir.clone().multiplyScalar(0.17)).add(fUp.clone().multiplyScalar(-ANK + 0.02));
    });
    if (f.roll) { // también con ángulo 0: el desplazamiento se aplica siempre
      var ra = rad(f.roll[0]), ya = rad(f.roll[4] || 0), RY = V(0, 1, 0), RX = V(1, 0, 0), off = V(f.roll[1] || 0, f.roll[2] || 0, f.roll[3] || 0);
      var DIRS = { upP: 1, up: 1, fwd: 1, side: 1, fwdT: 1, sideT: 1, headUp: 1, headFwd: 1, footDir: 1, footUp: 1, palm: 1, handDir: 1, wrist: 1 };
      Object.keys(j).forEach(function (q) {
        var v = j[q], dir = !!DIRS[q];
        var one = function (w) { w.applyAxisAngle(RX, ra); if (!dir) w.add(off); if (ya) w.applyAxisAngle(RY, ya); };
        if (v && v.isVector3) one(v);
        else if (v && typeof v === 'object') Object.keys(v).forEach(function (s2) { if (v[s2] && v[s2].isVector3) one(v[s2]); });
      });
      if (j.tgt) Object.keys(j.tgt).forEach(function (s2) { var p = j.tgt[s2] && j.tgt[s2].p; if (p && p.isVector3) { p.applyAxisAngle(RX, ra); p.add(off); if (ya) p.applyAxisAngle(V(0, 1, 0), ya); } });
    }
    return j;
  }

  // ---------------------------------------------------------------------------
  //  Cuerpo
  // ---------------------------------------------------------------------------
  function radiusAt(knots, s) {
    for (var i = 0; i < knots.length - 1; i++) {
      var a = knots[i], b = knots[i + 1];
      if (s <= b[0]) { var u = (s - a[0]) / (b[0] - a[0]); u = (1 - Math.cos(u * Math.PI)) / 2; return lerp(a[1], b[1], u); }
    }
    return knots[knots.length - 1][1];
  }
  function limbGeo(L, knots) {
    var pts = [], i, r0 = knots[0][1], r1 = knots[knots.length - 1][1];
    for (i = 0; i <= 6; i++) { var a = (Math.PI / 2) * i / 6; pts.push(new T.Vector2(r0 * Math.sin(a), -r0 * Math.cos(a) * 0.8)); }
    for (i = 1; i <= 22; i++) { var s = i / 22; pts.push(new T.Vector2(radiusAt(knots, s), s * L)); }
    for (i = 1; i <= 6; i++) { var b = (Math.PI / 2) * i / 6; pts.push(new T.Vector2(r1 * Math.cos(b), L + r1 * Math.sin(b) * 0.8)); }
    pts[pts.length - 1].x = 0;
    var g = new T.LatheGeometry(pts, 32);
    g.computeVertexNormals();
    return g;
  }
  var SPH = new T.SphereGeometry(1, 36, 26);
  var KN = {
    ua: [[0, 0.052], [0.25, 0.048], [0.6, 0.049], [0.92, 0.04], [1, 0.038]],
    fa: [[0, 0.043], [0.25, 0.046], [0.8, 0.031], [1, 0.027]],
    th: [[0, 0.088], [0.3, 0.08], [0.85, 0.058], [1, 0.053]],
    sh: [[0, 0.052], [0.22, 0.056], [0.75, 0.036], [1, 0.03]],
    neck: [[0, 0.062], [1, 0.052]]
  };
  var MUSCLES = ['pecs', 'pecsU', 'abs', 'lats', 'traps', 'trapsU', 'lowback', 'glutes', 'gluteMed', 'delts', 'deltsF', 'deltsS', 'deltsR', 'biceps', 'triceps', 'forearms', 'brachiorad', 'forearmFlex', 'forearmExt', 'quads', 'hipFlex', 'adductors', 'hams', 'calves', 'soleus', 'tibialis', 'obliques', 'trapsM', 'neck', 'adductorsV', 'quadsV', 'scapV', 'latsV', 'lowbackV', 'absV', 'pecsM', 'pecsL', 'absU', 'absL', 'gluteUp', 'gluteLow', 'bicLong', 'bicShort', 'brachialis', 'triLong', 'triLat', 'triMed', 'rectFem', 'vastLat', 'vastMed', 'hamLat', 'hamMed', 'calfLat', 'calfMed', 'trapsL', 'absM', 'oblUp', 'oblLow', 'serratus', 'latsUp', 'latsLow', 'teresMajor', 'infraspinatus', 'rhomboids', 'tfl', 'sartorius', 'addLong', 'gracilis', 'addMagnus', 'semiTend', 'semiMem', 'peroneals', 'flexRad', 'flexUln', 'extRad', 'extUln', 'neckSCM', 'neckBack', 'pecMinor', 'teresMinor', 'vastInt', 'gluteMin', 'oblInt', 'transverse'];
  var MUSCLE_MAP = { chest: 'pecs', back: 'lats', shoulders: 'delts', biceps: 'biceps', triceps: 'triceps', forearms: 'forearms',
    quads: 'quads', hamstrings: 'hams', glutes: 'glutes', calves: 'calves', core: 'abs' };
  var SKIN = 0xe7e8ec;

  function makeBody(scene, active) {
    var skin = new T.MeshStandardMaterial({ color: SKIN, roughness: 0.55, metalness: 0.0 });
    var skinDark = new T.MeshStandardMaterial({ color: 0xd5d7dd, roughness: 0.6 });
    var mats = {};
    MUSCLES.forEach(function (m) {
      var on = active.p.indexOf(m) >= 0, sec = active.s.indexOf(m) >= 0;
      mats[m] = new T.MeshStandardMaterial({ color: on ? 0xd8262d : (sec ? 0xee8a2e : SKIN), roughness: 0.5,
        emissive: on ? 0x5c0505 : (sec ? 0x2e1300 : 0x000000) });
    });
    var body = { m: {} };
    function add(geo, mat) { var x = new T.Mesh(geo, mat); x.castShadow = true; x.receiveShadow = true; scene.add(x); return x; }
    var uaG = limbGeo(UA, KN.ua), faG = limbGeo(FA - 0.06, KN.fa), thG = limbGeo(TH, KN.th), shG = limbGeo(SH, KN.sh), nkG = limbGeo(0.14, KN.neck);
    var m = body.m;
    ['pelvis', 'waist', 'ribs', 'girdle', 'head', 'jaw', 'chin', 'nose', 'brow', 'earL', 'earR'].forEach(function (n) { m[n] = add(SPH, skin); });
    m.neck = add(nkG, skin);
    m.pecL = add(SPH, mats.pecs); m.pecR = add(SPH, mats.pecs);
    m.abs = [0, 1, 2, 3, 4, 5].map(function () { return add(SPH, mats.abs); });
    m.oblL = add(SPH, mats.abs); m.oblR = add(SPH, mats.abs);
    m.lat = [add(SPH, mats.lats), add(SPH, mats.lats)];
    m.traps = add(SPH, mats.traps); m.lowback = add(SPH, mats.lowback);
    m.gluteL = add(SPH, mats.glutes); m.gluteR = add(SPH, mats.glutes);
    ['L', 'R'].forEach(function (k) {
      m['ua' + k] = add(uaG, skin); m['fa' + k] = add(faG, skin);
      m['delt' + k] = add(SPH, mats.delts); m['bic' + k] = add(SPH, mats.biceps); m['tri' + k] = add(SPH, mats.triceps);
      m['for' + k] = add(SPH, mats.forearms); m['elb' + k] = add(SPH, skin);
      m['palm' + k] = add(SPH, skin); m['fing' + k] = add(SPH, skin); m['knk' + k] = add(SPH, skinDark); m['thumb' + k] = add(SPH, skin);
      m['th' + k] = add(thG, skin); m['sh' + k] = add(shG, skin);
      m['quad' + k] = add(SPH, mats.quads); m['vmo' + k] = add(SPH, mats.quads); m['ham' + k] = add(SPH, mats.hams);
      m['calf' + k] = add(SPH, mats.calves); m['pat' + k] = add(SPH, skin);
      m['heel' + k] = add(SPH, skin); m['arch' + k] = add(SPH, skin); m['toes' + k] = add(SPH, skin);
      m['malL' + k] = add(SPH, skin); m['malR' + k] = add(SPH, skin);
    });
    return body;
  }

  var _m = new T.Matrix4();
  // Elipsoide en un sistema (eje1, eje2, eje3) con radios (r1, r2, r3); los ejes deben ser ortonormales y diestros
  function placeFrame(mesh, pos, a1, a2, a3, r1, r2, r3) {
    _m.makeBasis(a1, a2, a3);
    mesh.quaternion.setFromRotationMatrix(_m);
    mesh.position.copy(pos);
    mesh.scale.set(r1, r2, r3);
  }
  function placeAlong(mesh, a, b) {
    var d = b.clone().sub(a).normalize();
    mesh.position.copy(a); mesh.quaternion.setFromUnitVectors(Y, d); mesh.scale.set(1, 1, 1);
  }
  function onBone(mesh, a, b, s, front, off, rLen, rFront, rSide) {
    var d = b.clone().sub(a), L = d.length(); d.normalize();
    var f = front.clone().sub(d.clone().multiplyScalar(front.dot(d))).normalize();
    var sd = f.clone().cross(d).normalize();
    placeFrame(mesh, a.clone().add(d.clone().multiplyScalar(L * s)).add(f.clone().multiplyScalar(off)), f, d, sd, rFront, rLen, rSide);
  }

  function poseBody(body, j) {
    var m = body.m, up = j.up, fwd = j.fwd, side = j.side;
    function at(base, u, f, s) { return base.clone().add(up.clone().multiplyScalar(u)).add(fwd.clone().multiplyScalar(f)).add(side.clone().multiplyScalar(s || 0)); }
    placeFrame(m.pelvis, at(j.hip, 0.02, -0.005), fwd, up, side, 0.115, 0.105, 0.165);
    placeFrame(m.waist, at(j.hip, 0.18, 0.005), fwd, up, side, 0.105, 0.14, 0.138);
    placeFrame(m.ribs, at(j.hip, 0.34, 0.012), fwd, up, side, 0.128, 0.17, 0.165);
    placeFrame(m.girdle, at(j.hip, 0.45 + j.shr * 0.5, 0.0), fwd, up, side, 0.105, 0.075, 0.2);
    // cabeza
    var hu = j.headUp, hf = j.headFwd, hd = j.head;
    placeAlong(m.neck, at(j.shoC, -0.02, -0.012), hd.clone().add(hu.clone().multiplyScalar(-0.06)));
    placeFrame(m.head, hd, hf, hu, side, 0.095, 0.115, 0.085);
    placeFrame(m.jaw, hd.clone().add(hu.clone().multiplyScalar(-0.06)).add(hf.clone().multiplyScalar(0.03)), hf, hu, side, 0.065, 0.05, 0.065);
    placeFrame(m.chin, hd.clone().add(hu.clone().multiplyScalar(-0.095)).add(hf.clone().multiplyScalar(0.07)), hf, hu, side, 0.03, 0.025, 0.035);
    placeFrame(m.nose, hd.clone().add(hf.clone().multiplyScalar(0.093)).add(hu.clone().multiplyScalar(-0.015)), hf, hu, side, 0.02, 0.032, 0.014);
    placeFrame(m.brow, hd.clone().add(hf.clone().multiplyScalar(0.075)).add(hu.clone().multiplyScalar(0.03)), hf, hu, side, 0.022, 0.016, 0.07);
    placeFrame(m.earL, hd.clone().add(side.clone().multiplyScalar(-0.085)), hf, hu, side, 0.02, 0.032, 0.012);
    placeFrame(m.earR, hd.clone().add(side.clone().multiplyScalar(0.085)), hf, hu, side, 0.02, 0.032, 0.012);
    // torso
    placeFrame(m.pecL, at(j.hip, 0.4, 0.098, -0.082), fwd, up, side, 0.048, 0.075, 0.095);
    placeFrame(m.pecR, at(j.hip, 0.4, 0.098, 0.082), fwd, up, side, 0.048, 0.075, 0.095);
    for (var i = 0; i < 6; i++) {
      var row = Math.floor(i / 2), sg = i % 2 ? 1 : -1;
      placeFrame(m.abs[i], at(j.hip, 0.29 - row * 0.072, 0.09, sg * 0.038), fwd, up, side, 0.02, 0.031, 0.035);
    }
    placeFrame(m.oblL, at(j.hip, 0.2, 0.035, -0.115), fwd, up, side, 0.05, 0.11, 0.035);
    placeFrame(m.oblR, at(j.hip, 0.2, 0.035, 0.115), fwd, up, side, 0.05, 0.11, 0.035);
    placeFrame(m.lat[0], at(j.hip, 0.33, -0.035, -0.14), fwd, up, side, 0.065, 0.15, 0.055);
    placeFrame(m.lat[1], at(j.hip, 0.33, -0.035, 0.14), fwd, up, side, 0.065, 0.15, 0.055);
    placeFrame(m.traps, at(j.shoC, 0.035 + j.shr * 0.7, -0.04), fwd, up, side, 0.055, 0.065 + j.shr * 0.6, 0.15);
    placeFrame(m.lowback, at(j.hip, 0.13, -0.08), fwd, up, side, 0.04, 0.1, 0.1);
    placeFrame(m.gluteL, at(j.hip, -0.025, -0.07, -0.072), fwd, up, side, 0.08, 0.09, 0.08);
    placeFrame(m.gluteR, at(j.hip, -0.025, -0.07, 0.072), fwd, up, side, 0.08, 0.09, 0.08);

    ['L', 'R'].forEach(function (k) {
      var sg = k === 'L' ? -1 : 1;
      var sh = j.sho[k], el = j.el[k], gr = j.hand[k];
      placeAlong(m['ua' + k], sh, el);
      var fdir = gr.clone().sub(el).normalize();
      var wrist = el.clone().add(fdir.clone().multiplyScalar(FA - 0.065));
      placeAlong(m['fa' + k], el, wrist);
      // deltoide
      var outv = V(0, 0, sg), ad = el.clone().sub(sh).normalize();
      var dpos = sh.clone().add(outv.clone().multiplyScalar(0.025)).add(ad.clone().multiplyScalar(0.035)).add(V(0, 0.005, 0));
      var a2 = ad.clone(), a1 = outv.clone().sub(a2.clone().multiplyScalar(outv.dot(a2)));
      if (a1.lengthSq() < 1e-4) a1 = fwd.clone(); a1.normalize();
      placeFrame(m['delt' + k], dpos, a1, a2, a1.clone().cross(a2).normalize(), 0.07, 0.085, 0.072);
      var af = boneFront(sh, el, fwd);
      onBone(m['bic' + k], sh, el, 0.58, af, 0.02, 0.095, 0.032, 0.037);
      onBone(m['tri' + k], sh, el, 0.45, af, -0.022, 0.12, 0.031, 0.039);
      onBone(m['elb' + k], sh, el, 1.0, af, -0.028, 0.03, 0.022, 0.026);
      var ff = boneFront(el, gr, fwd);
      onBone(m['for' + k], el, wrist, 0.28, ff, 0.012, 0.1, 0.033, 0.039);
      // mano: palma, dedos, nudillos y pulgar
      var hdv = j.handDir[k], n = j.palm[k].clone();
      n.sub(hdv.clone().multiplyScalar(n.dot(hdv))).normalize();
      var kx = hdv.clone().cross(n).normalize();
      var flat = j.handMode[k] === 'flat';
      var a1h = n, a2h = hdv, a3h = n.clone().cross(hdv).normalize();
      placeFrame(m['palm' + k], wrist.clone().add(hdv.clone().multiplyScalar(0.045)), a1h, a2h, a3h, 0.019, 0.05, 0.042);
      if (flat) {
        placeFrame(m['fing' + k], wrist.clone().add(hdv.clone().multiplyScalar(0.125)), a1h, a2h, a3h, 0.012, 0.05, 0.041);
        placeFrame(m['knk' + k], wrist.clone().add(hdv.clone().multiplyScalar(0.085)).add(n.clone().multiplyScalar(-0.006)), a1h, a2h, a3h, 0.014, 0.016, 0.043);
      } else {
        placeFrame(m['fing' + k], wrist.clone().add(hdv.clone().multiplyScalar(0.088)).add(n.clone().multiplyScalar(0.02)), a1h, a2h, a3h, 0.03, 0.03, 0.042);
        placeFrame(m['knk' + k], wrist.clone().add(hdv.clone().multiplyScalar(0.09)).add(n.clone().multiplyScalar(-0.008)), a1h, a2h, a3h, 0.016, 0.019, 0.044);
      }
      var thumbSide = sg;
      var tdir = hdv.clone().add(n.clone().multiplyScalar(flat ? 0.1 : 0.9)).add(kx.clone().multiplyScalar(thumbSide * (flat ? 0.6 : 0.2))).normalize();
      var tpos = wrist.clone().add(hdv.clone().multiplyScalar(0.04)).add(kx.clone().multiplyScalar(thumbSide * 0.04)).add(n.clone().multiplyScalar(0.018));
      var t1 = n.clone().sub(tdir.clone().multiplyScalar(n.dot(tdir))).normalize();
      placeFrame(m['thumb' + k], tpos.clone().add(tdir.clone().multiplyScalar(0.018)), t1, tdir, t1.clone().cross(tdir).normalize(), 0.012, 0.034, 0.013);

      // piernas
      var hp = j.hipJ[k], kn = j.knee[k], an = j.ank[k];
      placeAlong(m['th' + k], hp, kn);
      placeAlong(m['sh' + k], kn, an);
      var tf = boneFront(hp, kn, fwd);
      onBone(m['quad' + k], hp, kn, 0.45, tf, 0.026, 0.2, 0.05, 0.066);
      onBone(m['vmo' + k], hp, kn, 0.8, tf.clone().add(V(0, 0, -sg * 0.8)).normalize(), 0.024, 0.065, 0.032, 0.036);
      onBone(m['ham' + k], hp, kn, 0.5, tf, -0.028, 0.18, 0.045, 0.062);
      var sf = boneFront(kn, an, fwd);
      onBone(m['calf' + k], kn, an, 0.28, sf, -0.022, 0.12, 0.037, 0.046);
      onBone(m['pat' + k], hp, kn, 1.0, tf, 0.04, 0.035, 0.022, 0.035);
      // pie: talón, arco y dedos
      var fdv = j.footDir[k], fu = j.footUp[k], fz = fdv.clone().cross(fu).normalize();
      placeFrame(m['heel' + k], an.clone().add(fu.clone().multiplyScalar(-0.045)).add(fdv.clone().multiplyScalar(-0.025)), fdv, fu, fz, 0.04, 0.035, 0.036);
      placeFrame(m['arch' + k], an.clone().add(fu.clone().multiplyScalar(-0.045)).add(fdv.clone().multiplyScalar(0.06)), fdv, fu, fz, 0.085, 0.032, 0.043);
      placeFrame(m['toes' + k], an.clone().add(fu.clone().multiplyScalar(-0.058)).add(fdv.clone().multiplyScalar(0.145)), fdv, fu, fz, 0.04, 0.02, 0.044);
      placeFrame(m['malL' + k], an.clone().add(fz.clone().multiplyScalar(-0.03)), fdv, fu, fz, 0.018, 0.022, 0.016);
      placeFrame(m['malR' + k], an.clone().add(fz.clone().multiplyScalar(0.03)), fdv, fu, fz, 0.018, 0.022, 0.016);
    });
  }

  // ---------------------------------------------------------------------------
  //  Equipamiento
  // ---------------------------------------------------------------------------
  var MAT = {};
  function mats() {
    if (MAT.metal) return MAT;
    MAT.metal = new T.MeshStandardMaterial({ color: 0xb8c0cc, roughness: 0.28, metalness: 0.85 });
    MAT.frame = new T.MeshStandardMaterial({ color: 0x343a46, roughness: 0.5, metalness: 0.45 });
    MAT.frameLight = new T.MeshStandardMaterial({ color: 0x4a5262, roughness: 0.45, metalness: 0.5 });
    MAT.plate = new T.MeshStandardMaterial({ color: 0x23262d, roughness: 0.55, metalness: 0.2 });
    MAT.plateRim = new T.MeshStandardMaterial({ color: 0x3a3f49, roughness: 0.4, metalness: 0.4 });
    MAT.pad = new T.MeshStandardMaterial({ color: 0x262b35, roughness: 0.85 });
    MAT.stack = new T.MeshStandardMaterial({ color: 0x8f97a5, roughness: 0.35, metalness: 0.7 });
    MAT.cable = new T.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.4 });
    MAT.mat = new T.MeshStandardMaterial({ color: 0x2c5b88, roughness: 0.9 });
    MAT.belt = new T.MeshStandardMaterial({ color: 0x15171b, roughness: 0.95 });
    MAT.rubber = new T.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.9 });
    MAT.accent = new T.MeshStandardMaterial({ color: 0xff8a3d, roughness: 0.5 });
    return MAT;
  }
  function shadowOn(m) { m.castShadow = true; m.receiveShadow = true; return m; }
  function box(parent, w, h, d, mat, x, y, z) { var m = shadowOn(new T.Mesh(new T.BoxGeometry(w, h, d), mat)); m.position.set(x, y, z); parent.add(m); return m; }
  function cyl(parent, r, h, mat, seg) { var m = shadowOn(new T.Mesh(new T.CylinderGeometry(r, r, h, seg || 24), mat)); parent.add(m); return m; }
  function cylX(parent, r, len, mat, x, y, z) { var c = cyl(parent, r, len, mat); c.rotation.z = Math.PI / 2; c.position.set(x, y, z); return c; }
  function cylZ(parent, r, len, mat, x, y, z) { var c = cyl(parent, r, len, mat); c.rotation.x = Math.PI / 2; c.position.set(x, y, z); return c; }
  function segment(mesh, a, b) {
    var d = b.clone().sub(a), L = d.length();
    mesh.position.copy(a.clone().add(b).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(Y, d.normalize());
    mesh.scale.set(1, Math.max(L, 1e-4), 1);
  }
  function beam(parent, a, b, w, mat) { var m = box(parent, w, 1, w, mat, 0, 0, 0); segment(m, a, b); return m; }
  function cableMesh(parent) { var m = new T.Mesh(new T.CylinderGeometry(0.006, 0.006, 1, 8), mats().cable); parent.add(m); return m; }

  function barbell(parent) {
    var g = new T.Group(), M = mats();
    cylZ(g, 0.015, 2.1, M.metal, 0, 0, 0);
    [-1, 1].forEach(function (sg) {
      [0.64, 0.7].forEach(function (z) {
        cylZ(g, 0.225, 0.045, M.plate, 0, 0, sg * z).geometry = new T.CylinderGeometry(0.225, 0.225, 0.045, 48);
        var rim = new T.Mesh(new T.TorusGeometry(0.219, 0.011, 8, 48), M.plateRim); rim.position.z = sg * (z + 0.023); g.add(rim);
        var hub = cylZ(g, 0.05, 0.05, M.plateRim, 0, 0, sg * z);
      });
      cylZ(g, 0.035, 0.05, M.metal, 0, 0, sg * 0.6);
      cylZ(g, 0.026, 0.3, M.metal, 0, 0, sg * 0.82);
    });
    parent.add(g); return g;
  }
  // Barra Z: eje a lo largo de Z local; los tramos de agarre forman un ángulo (zigzag) en el plano X-Z
  function ezBar(parent) {
    var g = new T.Group(), M = mats();
    var pts = [[-0.62, 0], [-0.25, 0], [-0.2, 0.028], [-0.14, -0.012], [-0.07, 0.012], [0.07, 0.012], [0.14, -0.012], [0.2, 0.028], [0.25, 0], [0.62, 0]];
    for (var i = 0; i < pts.length - 1; i++) { var a = V(pts[i][1], 0, pts[i][0]), b = V(pts[i + 1][1], 0, pts[i + 1][0]); var c = cyl(g, 0.014, 1, M.metal, 16); segment(c, a, b); }
    [-1, 1].forEach(function (sg) {
      [0.4, 0.445].forEach(function (z) { cylZ(g, 0.16, 0.04, M.plate, 0, 0, sg * z).geometry = new T.CylinderGeometry(0.16, 0.16, 0.04, 40); cylZ(g, 0.04, 0.045, M.plateRim, 0, 0, sg * z); });
      cylZ(g, 0.03, 0.04, M.metal, 0, 0, sg * 0.37); cylZ(g, 0.024, 0.2, M.metal, 0, 0, sg * 0.53);
    });
    parent.add(g); return g;
  }
  // Mancuerna: eje del agarre = eje Z local
  function dumbbell(parent) {
    var g = new T.Group(), M = mats();
    cylZ(g, 0.016, 0.14, M.metal, 0, 0, 0);
    [-1, 1].forEach(function (sg) {
      var p = cyl(g, 0.08, 0.06, M.plate, 6); p.rotation.x = Math.PI / 2; p.rotation.y = 0; p.position.z = sg * 0.1;
      cylZ(g, 0.03, 0.02, M.metal, 0, 0, sg * 0.072);
    });
    parent.add(g); return g;
  }
  function kettlebell(parent) {
    var g = new T.Group(), M = mats();
    var b = shadowOn(new T.Mesh(new T.SphereGeometry(0.115, 32, 24), M.plate)); b.position.y = -0.16; b.scale.set(1, 0.92, 1); g.add(b);
    var hdl = new T.Mesh(new T.TorusGeometry(0.065, 0.015, 12, 32, Math.PI), M.plate); hdl.position.y = -0.065; hdl.rotation.y = Math.PI / 2; g.add(hdl);
    parent.add(g); return g;
  }
  // Torre de polea (cruce de poleas / jalón): discos que suben y bajan
  function stackTower(parent, x, z, rotY) {
    var g = new T.Group(), M = mats();
    g.position.set(x, 0, z); g.rotation.y = rotY || 0;
    box(g, 0.06, 2.3, 0.06, M.frame, 0, 1.15, -0.18); box(g, 0.06, 2.3, 0.06, M.frame, 0, 1.15, 0.18);
    box(g, 0.1, 0.06, 0.44, M.frame, 0, 2.3, 0); box(g, 0.36, 0.014, 0.5, M.frame, 0, 0.007, 0);
    // sin panel de fondo: según hacia dónde mire la torre, el cable a la rueda lo cruzaba y se veía cortado
    cyl(g, 0.007, 2.256, M.metal).position.set(0, 1.142, -0.06); cyl(g, 0.007, 2.256, M.metal).position.set(0, 1.142, 0.06); box(g, 0.17, 0.055, 0.26, M.frame, 0, 0.0415, 0); // guías de la base al travesaño; tope bajo los discos
    var stack = new T.Group(); g.add(stack);
    for (var i = 0; i < 14; i++) box(stack, 0.17, 0.042, 0.26, M.stack, 0, 0.09 + i * 0.046, 0);
    box(stack, 0.04, 0.03, 0.04, M.accent, -0.1, 0.09 + 13 * 0.046, 0);
    var pul = new T.Mesh(new T.TorusGeometry(0.05, 0.014, 10, 24), M.metal); pul.position.set(0, 2.24, 0); g.add(pul);
    parent.add(g);
    return {
      group: g, stack: stack,
      top: function () { return g.localToWorld(V(0, 2.24, 0)); },
      stackTop: function () { return g.localToWorld(V(0, 0.7 + stack.position.y, 0)); }
    };
  }
  // Pila de máquina comercial (con carcasa, sin cables a la vista)
  function machineStack(parent, x, z, rotY) {
    var g = new T.Group(), M = mats();
    g.position.set(x, 0, z); g.rotation.y = rotY || 0;
    box(g, 0.44, 0.06, 0.46, M.frame, 0, 0.03, 0);
    box(g, 0.04, 1.42, 0.42, M.frame, -0.18, 0.74, 0); box(g, 0.04, 1.42, 0.42, M.frame, 0.18, 0.74, 0);
    box(g, 0.4, 0.06, 0.44, M.frame, 0, 1.46, 0); box(g, 0.4, 1.36, 0.02, M.frameLight, 0, 0.74, -0.2);
    var stack = new T.Group(); g.add(stack);
    for (var i = 0; i < 12; i++) box(stack, 0.28, 0.042, 0.2, M.stack, 0, 0.1 + i * 0.047, 0);
    box(stack, 0.04, 0.03, 0.04, M.accent, 0.16, 0.1 + 11 * 0.047, 0.05);
    cyl(g, 0.008, 1.37, M.metal).position.set(-0.07, 0.745, 0); cyl(g, 0.008, 1.37, M.metal).position.set(0.07, 0.745, 0); box(g, 0.28, 0.02, 0.2, M.frame, 0, 0.069, 0); // guías de base a techo; tope bajo los discos
    // cable: de la pila a la polea alta, por el frente de la torre hasta el suelo y por el suelo hasta la base de la máquina
    [[1.375, 0], [1.375, 0.25], [0.035, 0.25]].forEach(function (p) { var w = cyl(g, 0.035, 0.025, M.metal); w.rotation.z = Math.PI / 2; w.position.set(0, p[0], p[1]); });
    box(g, 0.05, 0.05, 0.06, M.frame, 0, 1.43, 0.23); box(g, 0.05, 0.03, 0.06, M.frame, 0, 0.015, 0.23);
    beam(g, V(0, 1.41, 0), V(0, 1.41, 0.25), 0.009, M.cable || M.metal); beam(g, V(0, 1.375, 0.285), V(0, 0.035, 0.285), 0.009, M.cable || M.metal);
    var up = cyl(g, 0.0045, 1, M.cable || M.metal, 8);
    parent.add(g);
    return { group: g, stack: stack, compact: true, up: up };
  }
  // tramo de suelo del cable: hasta la pieza apoyada en el suelo más cercana a la torre, con su rueda; si no hay ninguna, el cable muere en la polea baja
  function floorCable(scene, g) {
    var M = mats(), a = V(0, 0.012, 0.285), best = null; scene.updateMatrixWorld(true); g.localToWorld(a);
    scene.traverse(function (o) {
      var gt = o.isMesh && !o.isSkinnedMesh && o.visible && o.geometry && o.geometry.type; if (gt !== 'BoxGeometry' && gt !== 'CylinderGeometry') return;
      for (var p = o; p; p = p.parent) if (p === g || p.visible === false) return;
      o.geometry.computeBoundingBox(); var b = o.geometry.boundingBox, sz = b.getSize(V(0, 0, 0)).multiply(o.getWorldScale(V(1, 1, 1)));
      if ([sz.x, sz.y, sz.z].sort(function (x, y) { return x - y; })[1] < 0.03) return; // otros cables
      var q = o.localToWorld(b.clampPoint(o.worldToLocal(a.clone()), V(0, 0, 0))), l = q.distanceTo(a);
      if (q.y < 0.09 && l < 1.3 && (!best || l < best.l)) best = { l: l, q: q };
    });
    if (!best || best.l < 0.05) return;
    var e = best.q; e.y = 0.012; var u = e.clone().sub(a).normalize(), c = e.clone().addScaledVector(u, -0.035);
    beam(scene, a, V(c.x, 0.012, c.z), 0.009, M.cable || M.metal);
    var w = cyl(scene, 0.035, 0.025, M.metal); w.position.set(c.x, 0.04, c.z); w.quaternion.setFromUnitVectors(V(0, 1, 0), V(-u.z, 0, u.x));
    beam(scene, V(c.x, 0.04, c.z), V(e.x + u.x * 0.02, 0.04, e.z + u.z * 0.02), 0.03, M.frame);
  }
  // Máquina Smith: guías verticales, barra con carros deslizantes, ganchos y topes de seguridad
  function smithMachine(parent, x) {
    var g = new T.Group(), M = mats(); g.position.set(x, 0, 0);
    [-1, 1].forEach(function (sg) {
      box(g, 0.08, 2.35, 0.08, M.frame, -0.32, 1.175, sg * 0.95); box(g, 0.08, 2.35, 0.08, M.frame, 0.32, 1.175, sg * 0.95);
      box(g, 0.72, 0.08, 0.08, M.frame, 0, 2.31, sg * 0.95); box(g, 0.72, 0.06, 0.1, M.frame, 0, 0.03, sg * 0.95);
      cyl(g, 0.022, 2.2, M.metal).position.set(0, 1.15, sg * 0.88);
      box(g, 0.1, 0.03, 0.08, M.accent, 0, 0.45, sg * 0.88); // tope de seguridad
      for (var h = 0.6; h < 2.0; h += 0.16) box(g, 0.03, 0.025, 0.03, M.frameLight, -0.06, h, sg * 0.9); // ganchos
      box(g, 0.02, 2.21, 0.03, M.frameLight, -0.06, 1.165, sg * 0.93); // cremallera que sujeta los ganchos, de la base al travesaño
    });
    box(g, 0.08, 0.08, 1.98, M.frame, -0.32, 2.31, 0); box(g, 0.08, 0.08, 1.98, M.frame, 0.32, 2.31, 0);
    box(g, 0.8, 0.02, 2.0, M.rubber, 0, 0.01, 0);
    var carriage = new T.Group(); g.add(carriage);
    [-1, 1].forEach(function (sg) { box(carriage, 0.09, 0.14, 0.07, M.frameLight, 0, 0, sg * 0.88); box(carriage, 0.05, 0.03, 0.05, M.metal, -0.06, 0.04, sg * 0.88); });
    parent.add(g);
    return { group: g, carriage: carriage };
  }

  // ---------------------------------------------------------------------------
  //  Ejercicios (v4, proporciones del modelo)
  //  A/B: inicio y posición de trabajo (subida, pausa, bajada lenta) · keys: secuencia cíclica suave (Catmull-Rom)
  // ---------------------------------------------------------------------------
  var STAND = [0, 0.97];
  var FEET = { ik: [0.0, ANK] };
  var HANG = -0.545; // mano colgando bajo el hombro
  var P = {};
  function def(k, o) { P[k] = o; }

  // ---- Piernas ----
  def('squat', { p: ['quads'], s: ['glutes', 'adductors', 'soleus'], load: 'back', scene: ['rack'], smith: true, cam: { az: 32 },
    A: { hip: STAND, torso: 4, legs: { ik: [0.02, ANK], fw: 0.16 }, arms: { bar: 'back' } },
    B: { hip: [-0.22, 0.52], torso: 40, head: -22, legs: { ik: [0.02, ANK], fw: 0.16 }, arms: { bar: 'back' } } });
  def('frontSquat', { p: ['quads'], s: ['glutes', 'adductors', 'abs'], load: 'goblet', cam: { az: 35 },
    A: { hip: STAND, torso: 3, legs: { ik: [0.02, ANK], fw: 0.16 }, arms: { relC: [0.25, -0.03], gw: 0.045, pole: [0, -1, 0.5], palm: [0, 0.6, -1] } },
    B: { hip: [-0.18, 0.5], torso: 20, head: -12, legs: { ik: [0.02, ANK], fw: 0.16 }, arms: { relC: [0.25, -0.03], gw: 0.045, pole: [0, -1, 0.5], palm: [0, 0.6, -1] } } });
  P.frontSquat.eqOv = { kettlebell: function (d) { function v(p) { return Object.assign({}, p, { arms: Object.assign({}, p.arms, { relC: [0.31, 0.05] }) }); } return { A: v(d.A), B: v(d.B) }; } }; // pesa rusa: el asa va dentro del puño y la bola libra el pecho
  // Bisagras: posturas calculadas por altura de barra (barra vertical pegada a las piernas)
  function hingeKeys(list, bx) {
    var poses = list.map(function (q) {
      return { hip: [q[0], q[1]], torso: q[2], head: -q[2] * 0.35, legs: { ik: [-0.04, ANK], fw: 0.11 }, arms: { ik: [bx, q[3]], gw: 0.24, palm: 'pro' } };
    });
    var keys = [], n = poses.length;
    keys.push([0, poses[0]]);
    poses.forEach(function (p, i) { keys.push([0.04 + 0.36 * i / (n - 1), p]); });
    keys.push([0.5, poses[n - 1]]);
    for (var i = n - 2; i >= 0; i--) keys.push([0.5 + 0.42 * (n - 1 - i) / (n - 1), poses[i]]);
    keys.push([1, poses[0]]);
    return keys;
  }
  def('deadlift', { p: ['glutes', 'hams', 'lowback'], s: ['quads', 'adductors', 'traps', 'forearms'], load: 'bar', cam: { az: 18 }, thumb: 0.05, keys: hingeKeys([[-0.31, 0.66, 70, 0.225], [-0.32, 0.74, 70, 0.33], [-0.32, 0.83, 68, 0.45], [-0.29, 0.9, 60, 0.58], [-0.24, 0.94, 48, 0.7], [-0.1, 0.97, 24, 0.82], [-0.02, 0.97, 2, 0.83]], 0.082) }); // el tronco mantiene su ángulo al despegar y la rodilla se estira poco a poco (antes se bloqueaba a media subida con el tronco a 48°)
  def('rdl', { p: ['hams'], s: ['glutes', 'adductors', 'lowback'], load: 'bar', cam: { az: 18 }, thumb: 0.45, keys: hingeKeys([[-0.02, 0.97, 2, 0.83], [-0.13, 0.95, 33, 0.7], [-0.21, 0.94, 56, 0.6], [-0.26, 0.93, 72, 0.5], [-0.28, 0.92, 78, 0.45]], 0.085) }); // rodilla a ~157° (15-25° de flexión), la cadera va atrás y no baja
  def('goodMorning', { p: ['hams'], s: ['glutes', 'adductors', 'lowback'], load: 'back', cam: { az: 20 },
    A: { hip: STAND, torso: 2, legs: { ik: [0.0, ANK], fw: 0.15 }, arms: { bar: 'back' } },
    B: { hip: [-0.19, 0.94], torso: 72, head: -28, legs: { ik: [0.0, ANK], fw: 0.15 }, arms: { bar: 'back' } } });
  // Zancada larga: pies juntos -> paso -> bajada -> subida -> vuelta. Una mancuerna en cada mano.
  (function () {
    var hold = { rel: [0.0, HANG, 0.08], palm: 'neu' };
    var stand = { hip: [0, 0.97], torso: 0, legsL: { ball: [0.13, 0.0], foot: 0 }, legsR: { ik: [0, ANK] }, arms: hold };
    var lift = { hip: [0.08, 0.96], torso: 0, legsL: { ball: [0.13, 0.0], foot: 0 }, legsR: { ik: [0.38, 0.25] }, arms: hold };
    var plant = { hip: [0.33, 0.9], torso: 0, legsL: { ball: [0.13, 0.012], foot: 30 }, legsR: { ik: [0.78, ANK] }, arms: hold };
    var bottom = { hip: [0.35, 0.5], torso: 5, legsL: { ball: [0.13, 0.016], foot: 55 }, legsR: { ik: [0.78, ANK] }, arms: hold };
    def('lunge', { side: 'R', p: ['quads'], s: ['glutes', 'adductors', 'soleus'], load: 'hands', cam: { az: 28 }, thumb: 0.45,
      keys: [[0, stand], [0.08, stand], [0.2, lift], [0.32, plant], [0.48, bottom], [0.56, bottom], [0.72, plant], [0.84, lift], [0.94, stand], [1, stand]] });
    P.lunge.eqOv = { kettlebell: function (d) { return { load: 'goblet', keys: d.keys && d.keys.map(function (k) { return [k[0], Object.assign({}, k[1], { arms: { relC: [0.25, -0.03], gw: 0.045, palm: [0, 0.6, -1], pole: [0, -1, 0.5] } })]; }) }; } }; // pesa rusa sujeta al pecho (copa)
  })();
  def('legPress', { p: ['quads'], s: ['glutes', 'adductors', 'soleus'], load: 'sled', scene: ['legPress'], cam: { dist: 1.0, az: 4 },
    A: { hip: [-0.32, 0.56], torso: -50, legs: { ik: [0.04, 0.88], fw: 0.15, foot: -135, pole: [-0.4, 1, 0.25] }, arms: { ik: [-0.22, 0.5], gw: 0.3, palm: 'neu', pole: [0.3, -1, 0.9] } },
    B: { hip: [-0.32, 0.56], torso: -50, legs: { ik: [0.3, 1.13], fw: 0.15, foot: -135, pole: [-0.4, 1, 0.25] }, arms: { ik: [-0.22, 0.5], gw: 0.3, palm: 'neu', pole: [0.3, -1, 0.9] } } });
  def('legExt', { p: ['quads'], load: 'machine', stack: true, scene: ['legExt'], machinePos: [-0.55, -0.62, 0], cam: { az: 35 },
    A: { hip: [-0.08, 0.58], torso: -10, legs: { th: 90, sh: 6, footRel: 0 }, arms: { ik: [0.0, 0.5], gw: 0.27, palm: 'neu' } },
    B: { hip: [-0.08, 0.58], torso: -10, legs: { th: 90, sh: 86, footRel: 0 }, arms: { ik: [0.0, 0.5], gw: 0.27, palm: 'neu' } } });
  def('legCurl', { p: ['hams'], s: ['calves'], load: 'machine', stack: true, scene: ['legCurl'], machinePos: [0.95, -0.55, 0], cam: { az: 22 },
    A: { hip: [-0.05, 0.6], torso: 90, head: -10, legs: { th: -90, sh: -92, footRel: 25, footFlip: true }, arms: { ik: [0.5, 0.48], gw: 0.24, palm: 'pro' } },
    B: { hip: [-0.05, 0.6], torso: 90, head: -10, legs: { th: -94, sh: -228, footRel: 25, footFlip: true }, arms: { ik: [0.5, 0.48], gw: 0.24, palm: 'pro' } } });
  def('calf', { p: ['calves'], s: ['soleus'], load: 'hands', stack: true, scene: ['step'], cam: { az: 22 },
    A: { hip: [-0.08, 0.985], torso: 0, legs: { ball: [0.08, 0.105], foot: -32, fw: 0.11 }, arms: { rel: [0.02, HANG, 0.06], palm: 'neu' } },
    B: { hip: [0.02, 1.115], torso: 0, legs: { ball: [0.08, 0.105], foot: 38, fw: 0.11 }, arms: { rel: [0.02, HANG, 0.06], palm: 'neu' } } });
  // En máquina: almohadillas sobre los hombros en dos guías verticales y las dos manos en sus agarres (también en las variantes a una pierna)
  P.calf.eqOv = { machine: function (d) {
    var ar = function (p) { return p && Object.assign({}, p, { arms: { rel: [0.2, 0.0, 0.07], palm: 'neu' }, armsL: null, armsR: null }); };
    return { yoke: { rail: -0.42, grips: true }, load: 'none', boxes: null, A: ar(d.A), B: ar(d.B), keys: d.keys && d.keys.map(function (k) { return [k[0], ar(k[1])]; }) };
  } };
  def('seatedCalf', { p: ['soleus'], s: ['calves'], load: 'plates', scene: ['seatedCalf'], cam: { az: 30 },
    A: { hip: [-0.24, 0.6], torso: 2, legs: { ball: [0.3, 0.205], foot: -18, fw: 0.12, pole: [1, 0.6, 0] }, arms: { ik: [0.12, 0.72], gw: 0.24, palm: 'pro' } },
    B: { hip: [-0.24, 0.6], torso: 2, legs: { ball: [0.3, 0.205], foot: 30, fw: 0.12, pole: [1, 0.6, 0] }, arms: { ik: [0.12, 0.78], gw: 0.24, palm: 'pro' } } });
  def('hipThrust', { p: ['glutes'], s: ['hams', 'quads'], load: 'hip', stack: true, scene: ['thrustBench'], cam: { az: 28 },
    A: { hip: [-0.12, 0.31], torso: -51, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { bar: 'hip' } },
    B: { hip: [-0.03, 0.62], torso: -98, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { bar: 'hip' } } });
  def('gluteKickback', { side: 'R', p: ['glutes'], s: ['hams'], load: 'ankle', stack: true, scene: ['towerFront'], cam: { az: 6 },
    A: { hip: [0, 0.97], torso: 32, legsL: FEET, legsR: { th: 6, sh: 4 }, arms: { ik: [0.69, 1.17], gw: 0.36, palm: 'neu', pole: [-0.3, -1, 0.4] } },
    B: { hip: [0, 0.97], torso: 32, legsL: FEET, legsR: { th: -62, sh: -56 }, arms: { ik: [0.69, 1.17], gw: 0.36, palm: 'neu', pole: [-0.3, -1, 0.4] } } });

  // ---- Pecho ----
  def('bench', { p: ['pecs'], s: ['pecsU', 'deltsF', 'triceps'], load: 'bar', scene: ['bench', 'benchRack'], smith: true, liftAt: 0, cam: { y: 0.72 },
    A: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ik: [-0.29, 0.98], gw: 0.34, palm: 'pro', pole: [0.25, -1, 0.25] } },
    B: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ik: [-0.2, 0.71], gw: 0.34, palm: 'pro', pole: [0.25, -1, 0.25] } } }); // codos a ~60° del tronco abajo, antebrazo vertical (no a 80°)
  def('incline', { p: ['pecsU'], s: ['pecs', 'deltsF', 'triceps'], load: 'bar', scene: ['inclineBench'], smith: true, liftAt: 0,
    A: { hip: [0.05, 0.56], torso: -52, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { ik: [-0.26, 1.25], gw: 0.34, palm: 'pro', pole: [0, -1, 0.25] } },
    B: { hip: [0.05, 0.56], torso: -52, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { ik: [-0.125, 0.885], gw: 0.34, palm: 'pro', pole: [0, -1, 0.25] } } });
  P.bench.eqOv = Object.assign({}, P.bench.eqOv, { machine: function (d) { return { A: Object.assign({}, d.A, { arms: Object.assign({}, d.A.arms, { ik: [d.B.arms.ik[0] - 0.02, d.A.arms.ik[1]] }) }) }; } }); // Smith: barra vertical sobre el pecho
  P.incline.eqOv = { machine: function (d) { return { A: Object.assign({}, d.A, { arms: Object.assign({}, d.A.arms, { ik: [d.B.arms.ik[0], d.A.arms.ik[1]] }) }) }; } }; // Smith: la barra solo sube y baja, así que arriba la mano queda sobre el pecho (antes iba en diagonal y se separaba de la barra)
  def('fly', { p: ['pecs'], s: ['pecsU', 'deltsF'], load: 'hands', scene: ['bench'], liftAt: 0, cam: { y: 0.72, az: 50 },
    A: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ik: [-0.3, 1.07, 0.12], pole: [0.4, -0.6, 0.5], palm: [0, 0, -1] } }, // apertura: codo casi fijo y poco doblado (no es un press)
    B: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ik: [-0.3, 0.6, 0.72], pole: [0.4, -0.6, 0.5], palm: [0, 1, -0.3] } },
    M: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ik: [-0.3, 0.93, 0.56], pole: [0.4, -0.6, 0.5], palm: [0, 0.6, -0.8] } } });
  def('pullover', { p: ['lats'], s: ['pecs', 'triceps'], load: 'single', scene: ['bench'], liftAt: 0, cam: { y: 0.72 },
    A: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ua: 178, fa: 184, uaIn: 1, faIn: 21, palm: [1, 0, 0] } /* codos algo abiertos: la mancuerna cuelga entre los antebrazos */ },
    B: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ua: 262, fa: 270, uaIn: 1, faIn: 21, palm: [0, 1, 0] } } });
  // Press de pecho: palancas que salen desde abajo; agarres a la altura del pecho
  def('chestPress', { p: ['pecs'], s: ['pecsU', 'deltsF', 'triceps'], load: 'machine', stack: true, scene: ['chestPress'], machinePos: [-0.72, -0.5, 0], cam: { az: 38 },
    A: { hip: [-0.1, 0.56], torso: -8, legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ik: [0.05, 0.88], gw: 0.27, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } },
    B: { hip: [-0.1, 0.56], torso: -8, legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ik: [0.31, 0.9], gw: 0.24, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } } });
  // Cruce de poleas: cada mano con su agarre (unilateral); los brazos siempre por delante del cuerpo
  def('cableFly', { p: ['pecs'], s: ['pecsU'], load: 'twinCable', stack: true, cam: { az: 55, dist: 1.1 },
    A: { hip: [0, 0.96], torso: 14, legsL: { ik: [-0.18, ANK] }, legsR: { ik: [0.22, ANK] }, arms: { ik: [0.15, 1.42, 0.71], pole: [-1, 0.35, 0.55], palm: [0.4, -0.1, -1] } }, // manos a ~55 cm del hombro en todo el arco: codo casi fijo
    M: { hip: [0, 0.96], torso: 14, legsL: { ik: [-0.18, ANK] }, legsR: { ik: [0.22, ANK] }, arms: { ik: [0.46, 1.16, 0.5], pole: [-0.8, 0.2, 0.75], palm: [0.2, -0.05, -1] } },
    B: { hip: [0, 0.96], torso: 14, legsL: { ik: [-0.18, ANK] }, legsR: { ik: [0.22, ANK] }, arms: { ik: [0.5, 1.04, 0.07], pole: [-0.6, 0.1, 0.9], palm: [0, 0, -1] } } });
  def('dip', { p: ['pecs'], s: ['triceps', 'deltsF', 'pecsU'], load: 'none', scene: ['dipStation'], liftAt: 0,
    A: { hip: [-0.02, 1.42], torso: 6, legs: { rel: [-0.26, -0.7], pole: [1, 0, 0] }, arms: { ik: [0.0, 1.26], gw: 0.25, pole: [-1, 0, 0.2], palm: 'neu' } },
    B: { hip: [-0.06, 1.21], torso: 15, legs: { rel: [-0.26, -0.7], pole: [1, 0, 0] }, arms: { ik: [0.0, 1.26], gw: 0.25, pole: [-1, 0, 0.2], palm: 'neu' } } });
  // Flexiones: cuerpo recto (piernas alineadas con el tronco), codos hacia atrás
  def('pushup', { p: ['pecs'], s: ['pecsU', 'deltsF', 'triceps', 'abs'], load: 'none', liftAt: 0, cam: { y: 0.4, az: 30 },
    A: { hip: [-0.08, 0.505], torso: 74, legs: { ik: [-0.92, 0.207], fw: 0.1, foot: 65, pole: [0, -1, 0] }, arms: { ik: [0.33, 0.06], gw: 0.29, pole: [-1, 0.3, 0.45], hand: 'flat', flatDir: [1, 0, 0.15] } },
    B: { hip: [-0.03, 0.315], torso: 85, legs: { ik: [-0.92, 0.207], fw: 0.1, foot: 65, pole: [0, -1, 0] }, arms: { ik: [0.33, 0.06], gw: 0.29, pole: [-1, 0.3, 0.45], hand: 'flat', flatDir: [1, 0, 0.15] } } });

  // ---- Espalda ----
  def('row', { p: ['lats', 'trapsM'], s: ['deltsR', 'biceps', 'lowback'], load: 'bar',
    A: { hip: [-0.15, 0.87], torso: 64, head: -28, legs: FEET, arms: { ik: [0.235, 0.55], gw: 0.27, pole: [-1, 0.5, 0.4], palm: 'pro' } },
    B: { hip: [-0.15, 0.87], torso: 64, head: -28, legs: FEET, arms: { ik: [0.09, 0.79], gw: 0.27, pole: [-1, 0.5, 0.4], palm: 'pro' } } });
  def('dbRow', { side: 'R', p: ['lats', 'trapsM'], s: ['deltsR', 'biceps'], load: 'handR', scene: ['rowBench'], cam: { az: 25 },
    A: { hip: [-0.1, 0.97], torso: 82, head: -20, legsL: { ik: [-0.52, 0.53], pole: [0, -1, 0] }, legsR: { ik: [0.0, ANK, 0.34] },
      armsL: { ik: [0.4, 0.5, 0.2], hand: 'flat', flatDir: [1, 0, 0] }, armsR: { ik: [0.31, 0.54, 0.24], pole: [-1, 0.6, 0.35], palm: 'neu' } },
    B: { hip: [-0.1, 0.97], torso: 82, head: -20, legsL: { ik: [-0.52, 0.53], pole: [0, -1, 0] }, legsR: { ik: [0.0, ANK, 0.34] },
      armsL: { ik: [0.4, 0.5, 0.2], hand: 'flat', flatDir: [1, 0, 0] }, armsR: { ik: [0.25, 0.78, 0.25], pole: [-1, 0.6, 0.35], palm: 'neu' } } });
  // Jalón: visto por detrás, polea delante; la barra baja hasta la parte alta del pecho
  def('pulldown', { p: ['lats'], s: ['biceps', 'deltsR', 'traps'], load: 'pulldown', stack: true, scene: ['pulldown'], cam: { az: -128, el: 14 },
    A: { hip: [0, 0.57], torso: -8, legs: { ik: [0.42, ANK], fw: 0.16 }, arms: { relC: [0.12, 0.44], gw: 0.42, pole: [0, -1, 0.6], palm: 'pro' } },
    B: { hip: [0, 0.57], torso: -20, head: 10, legs: { ik: [0.42, ANK], fw: 0.16 }, arms: { relC: [0.2, 0.03], gw: 0.42, pole: [0, -1, 0.6], palm: 'pro' } } });
  // Dominadas: la barra llega a la altura de las clavículas
  def('pullup', { p: ['lats'], s: ['biceps', 'deltsR', 'traps', 'forearms'], load: 'none', scene: ['pullFrame'], cam: { az: -140, el: 10 },
    A: { hip: [-0.03, 1.32], torso: 0, legs: { rel: [-0.2, -0.8], fw: 0.06 }, arms: { ik: [0.0, 2.22], gw: 0.4, pole: [0.2, -1, 0.7], palm: 'pro' } },
    B: { hip: [-0.07, 1.78], torso: -10, head: 8, legs: { rel: [-0.2, -0.8], fw: 0.06 }, arms: { ik: [0.0, 2.22], gw: 0.4, pole: [0.2, -1, 0.7], palm: 'pro' } } });
  // Remo sentado: codos por fuera del cuerpo, el agarre llega al abdomen
  def('seatedRow', { p: ['lats', 'trapsM'], s: ['deltsR', 'biceps', 'lowback'], load: 'seatedRow', /* pies en la plataforma con la rodilla a ~145° (antes 103°: rodillas al pecho) */ stack: true, scene: ['seatedRow'], cam: { az: 28 },
    A: { hip: [-0.38, 0.45], torso: 16, legs: { ik: [0.45, 0.33], fw: 0.14, foot: -72, pole: [0.2, 1, 0.2] }, arms: { ik: [0.2, 0.8], gw: 0.06, pole: [-1, -0.4, 0.8], palm: 'neu' } },
    B: { hip: [-0.38, 0.45], torso: -4, legs: { ik: [0.45, 0.33], fw: 0.14, foot: -72, pole: [0.2, 1, 0.2] }, arms: { ik: [-0.22, 0.76], gw: 0.07, pole: [-1, -0.4, 0.8], palm: 'neu' } } });
  // Face pull: los codos quedan por debajo de las manos (rotación externa)
  def('facePull', { p: ['deltsR'], s: ['deltsS', 'traps', 'biceps'], load: 'facePull', stack: true, scene: ['towerFront'], cam: { az: 6 },
    A: { hip: [-0.05, 0.96], torso: -3, legsL: { ik: [-0.2, ANK] }, legsR: { ik: [0.12, ANK] }, arms: { ik: [0.4, 1.47], gw: 0.08, pole: [-0.5, -0.8, 0.6], palm: 'neu' } },
    B: { hip: [-0.05, 0.96], torso: -3, legsL: { ik: [-0.2, ANK] }, legsR: { ik: [0.12, ANK] }, arms: { ik: [0.0, 1.59], gw: 0.22, pole: [-0.6, -0.2, 1], palm: 'neu' } } }); // la cuerda se abre hasta las sienes, codos altos y afuera
  def('hyperext', { p: ['lowback'], s: ['glutes', 'hams'], load: 'none', scene: ['hyperBench'], cam: { az: 12 },
    A: { hip: [0, 0.98], torso: 132, legs: { ik: [-0.58, 0.38], fw: 0.1 }, arms: { relC: [0.21, -0.06], gw: -0.03, pole: [0.1, -1, 0.9], palm: 'neu' } },
    B: { hip: [0, 0.98], torso: 48, legs: { ik: [-0.58, 0.38], fw: 0.1 }, arms: { relC: [0.21, -0.06], gw: -0.03, pole: [0.1, -1, 0.9], palm: 'neu' } } });
  def('shrug', { p: ['trapsU'], s: ['traps', 'forearms'], load: 'handsFront', stack: true, cam: { az: 55 },
    A: { hip: STAND, torso: 0, legs: FEET, arms: { rel: [0.05, HANG, 0.06], palm: 'pro' }, shr: -0.02 }, // hombros caídos abajo, bien arriba: ~9 cm de recorrido
    B: { hip: STAND, torso: 0, legs: FEET, arms: { rel: [0.05, HANG, 0.06], palm: 'pro' }, shr: 0.072 } });

  // ---- Hombros ----
  def('ohp', { p: ['deltsF'], s: ['deltsS', 'triceps', 'pecsU', 'traps'], load: 'bar', stack: true,
    A: { hip: STAND, torso: 0, legs: FEET, arms: { ik: [0.1, 1.405], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } },
    B: { hip: STAND, torso: -2, legs: FEET, arms: { ik: [0.0, 1.88], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } } });
  def('lateralRaise', { p: ['deltsS'], s: ['deltsF', 'traps'], load: 'hands', stack: true, cam: { az: 70 },
    A: { hip: STAND, torso: 0, legs: FEET, arms: { ua: 8, fa: 12, plane: 'f', palm: [0, 0, -1] } },
    B: { hip: STAND, torso: 0, legs: FEET, arms: { ua: 85, fa: 92, plane: 'f', palm: [0, -1, -0.15] } } });
  def('frontRaise', { p: ['deltsF'], s: ['pecsU', 'deltsS'], load: 'hands', stack: true, cam: { az: 28 },
    A: { hip: STAND, torso: 0, legs: FEET, arms: { ua: 12, fa: 16, palm: 'pro' } },
    B: { hip: STAND, torso: 0, legs: FEET, arms: { ua: 88, fa: 94, palm: 'pro' } } });
  P.lateral = P.frontRaise;
  def('uprightRow', { p: ['deltsS'], s: ['deltsF', 'traps', 'trapsU', 'biceps'], load: 'handsFront', stack: true, cam: { az: 62 },
    A: { hip: STAND, torso: 0, legs: FEET, arms: { rel: [0.12, HANG, -0.03], pole: [-0.2, 0.6, 1.4], palm: 'pro' } },
    B: { hip: STAND, torso: 0, legs: FEET, arms: { rel: [0.18, -0.07, -0.025], pole: [-0.5, 0.75, 1.5], palm: 'pro' } } });
  // Polea: barra recta delante de los muslos colgada de la polea baja de una torre enfrente. Máquina: agarres con palanca.
  function cableBarOv(fw) { return function (d) {
    var ar = function (p) { return p && Object.assign({}, p, { arms: Object.assign({}, p.arms, { rel: [Math.max(fw, p.arms.rel[0]), p.arms.rel[1], Math.min(p.arms.rel[2], 0.0)] }) }); };
    return { scene: ['towerFront'], anchor: [0.72, 0.12, 0], handleW: 0.5, A: ar(d.A), B: ar(d.B) };
  }; }
  P.shrug.eqOv = { cable: cableBarOv(0.15), machine: { load: 'grips' } };
  P.uprightRow.eqOv = { cable: cableBarOv(0.12) };

  // ---- Brazos ----
  def('curl', { p: ['biceps'], s: ['forearms'], load: 'hands', stack: true,
    A: { hip: STAND, torso: 0, legs: FEET, arms: { ua: 8, fa: 8, palm: 'sup' } }, // abajo las manos quedan delante de los muslos: el cable de la polea no pasa por la pierna
    B: { hip: STAND, torso: 0, legs: FEET, arms: { ua: 10, fa: 150, palm: 'sup' } } });
  def('preacherCurl', { p: ['biceps'], s: ['forearms'], load: 'hands', stack: true, scene: ['preacher'], cam: { az: 68 },
    A: { hip: [-0.12, 0.6], torso: 5, head: -6, legs: { ik: [0.28, ANK], fw: 0.16 }, arms: { ua: 70, fa: 76, palm: 'sup', pin: 1 } },
    B: { hip: [-0.12, 0.6], torso: 5, head: -6, legs: { ik: [0.28, ANK], fw: 0.16 }, arms: { ua: 70, fa: 180, palm: 'sup', pin: 1 } } }); // arriba el codo cierra a ~55° (con fa 155 se quedaba en 95°)
  P.preacherCurl.eqOv = { machine: { load: 'grips', leverPivot: [0.16, 0.923, 0.33], leverFloor: true },
    dumbbell: function (d) { var ar = function (p, fa) { return Object.assign({}, p, { arms: { ua: 70, fa: fa, palm: 'sup', gw: 0.21, pin: 1 } }); }; return { A: ar(d.A, 76), B: ar(d.B, 180) }; } }; // mancuernas: codo fijo en el cojín como con barra, manos algo más abiertas para que las pesas no choquen
  // máquina: agarre con palanca que gira en el eje del codo
  def('pushdown', { p: ['triceps'], load: 'pushdown', stack: true, scene: ['towerFront'], cam: { az: 6 },
    A: { hip: [-0.05, 0.96], torso: 10, legs: FEET, arms: { ua: -6, fa: 105, palm: 'pro' } },
    B: { hip: [-0.05, 0.96], torso: 10, legs: FEET, arms: { ua: -3, fa: 16, palm: 'pro' } } });
  // Extensión sobre la cabeza: ambas manos sujetan la mancuerna por el disco superior
  def('ohExt', { p: ['triceps'], load: 'overhead', stack: true, liftAt: 0, cam: { az: 25 },
    A: { hip: STAND, torso: 0, legs: FEET, arms: { relC: [-0.03, 0.52], gw: 0.03, pole: [0.15, 1, 0.15], palm: 'pro' } },
    B: { hip: STAND, torso: 0, legs: FEET, arms: { relC: [-0.2, 0.08], gw: 0.03, pole: [0, 1, 0.1], palm: 'pro' } } });
  P.ohExt.eqOv = (function () { function sep(gw, palm) { return function (d) { var f = function (p) { return p && Object.assign({}, p, { arms: Object.assign({}, p.arms, { gw: gw, palm: palm || p.arms.palm }) }); }; return { A: f(d.A), B: f(d.B) }; }; } return { barbell: function (d) { var u = function (p, fa, ui, fi) { return Object.assign({}, p, { arms: { ua: 165, fa: fa, uaIn: ui, faIn: fi, gw: 0.1, palm: 'pro', pin: 1 } }); }; return { A: u(d.A, 171, -4, 13), B: u(d.B, 288, -15, 21) }; }, cable: function (d) { var r = sep(0.07, 'neu')(d), t = function (p, rc) { return Object.assign({}, p, { torso: 20, head: -8, arms: Object.assign({}, p.arms, { relC: rc }) }); }; var u = function (p, fa, ui, fi) { return Object.assign({}, p, { torso: 20, head: -8, arms: { ua: 150, fa: fa, uaIn: ui, faIn: fi, gw: 0.07, palm: 'neu', pin: 1 } }); }; return { A: u(r.A, 158, -10, 23), B: u(r.B, 285, -18, 28) }; } /* húmero fijo junto a la cabeza: solo se mueve el antebrazo */ /* de espaldas a la polea alta, inclinado: extiende hacia delante y arriba, lejos de la rueda (antes subía hacia ella y la resistencia iba al revés) */, dumbbell: function (d) { var r = sep(0.056)(d), u = function (p, ua, fa, ui, fi) { return Object.assign({}, p, { arms: { ua: ua, fa: fa, uaIn: ui, faIn: fi, gw: 0.056, palm: 'pro', pin: 1 } }); }; return { A: u(r.A, 172, 178, -5, 20), B: u(r.B, 165, 290, -20, 35) }; } }; })(); // manos separadas: barra EZ, cuerda o una mancuerna sujeta por el disco
  def('skullCrusher', { p: ['triceps'], load: 'bar', scene: ['bench'], liftAt: 0, cam: { y: 0.72 },
    A: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ua: 178, fa: 180, palm: 'pro' } },
    B: { hip: [0.1, 0.56], torso: -90, legs: { ik: [0.55, ANK], fw: 0.24 }, arms: { ua: 198, fa: 298, palm: 'pro' } } });
  // Patada de tríceps: brazo por fuera de la pierna, codo alto y fijo
  def('kickback', { side: 'R', p: ['triceps'], load: 'handR', stack: true, scene: ['rowBench'], cam: { az: 25 },
    A: { hip: [-0.1, 0.97], torso: 82, head: -20, legsL: { ik: [-0.52, 0.53], pole: [0, -1, 0] }, legsR: { ik: [0.02, ANK, 0.38] },
      armsL: { ik: [0.4, 0.5, 0.2], hand: 'flat', flatDir: [1, 0, 0] }, armsR: { ua: -75, fa: 5, uaIn: -14, faIn: -10, palm: 'neu', pin: 1 } },
    B: { hip: [-0.1, 0.97], torso: 82, head: -20, legsL: { ik: [-0.52, 0.53], pole: [0, -1, 0] }, legsR: { ik: [0.02, ANK, 0.38] },
      armsL: { ik: [0.4, 0.5, 0.2], hand: 'flat', flatDir: [1, 0, 0] }, armsR: { ua: -75, fa: -72, uaIn: -14, faIn: -10, palm: 'neu', pin: 1 } } });

  // ---- Core ----
  def('plank', { p: ['abs'], s: ['deltsF', 'glutes', 'quads'], load: 'none', scene: ['mat'], cam: { y: 0.3, az: 10, el: 8, el2: 14, dist: 1.15 }, // cámara baja de perfil: se ve la altura del cuerpo sobre el suelo
    A: { hip: [-0.3, 0.33], torso: 94.5, head: -4, legs: { ik: [-1.2, 0.207], fw: 0.1, foot: 65, pole: [0, -1, 0] }, arms: { ua: 0, fa: 90, palm: [0, -1, -0.5] } },
    B: { hip: [-0.3, 0.338], torso: 95.6, head: -4, legs: { ik: [-1.2, 0.207], fw: 0.1, foot: 65, pole: [0, -1, 0] }, arms: { ua: 0, fa: 90, palm: [0, -1, -0.5] } } });
  def('crunch', { p: ['abs'], machinePos: [-0.7, -0.8, 0], load: 'none', stack: true, scene: ['mat'], cam: { y: 0.35, az: 35 },
    A: { hip: [0, 0.133], torso: -90, legs: { ik: [0.5, ANK], fw: 0.1, pole: [1, 0.2, 0.17] }, arms: { temple: 1, pole: [0.3, 0.2, 1], palm: [0, 0, -1] } },
    B: { hip: [0, 0.133], torso: -64, head: 12, legs: { ik: [0.5, ANK], fw: 0.1, pole: [1, 0.2, 0.17] }, arms: { temple: 1, pole: [0.3, 0.2, 1], palm: [0, 0, -1] } } });
  // Elevación de piernas: los pies mantienen la misma posición respecto a la pierna
  def('legRaise', { p: ['hipFlex', 'abs'], s: ['quads'], load: 'none', scene: ['mat'], cam: { y: 0.4 },
    A: { hip: [0, 0.145], torso: -90, legs: { th: 86, sh: 87, footRel: 25 }, arms: { ua: 88, fa: 88, palm: [0, -1, 0] } },
    B: { hip: [0, 0.145], torso: -90, legs: { th: 178, sh: 180, footRel: 25 }, arms: { ua: 88, fa: 88, palm: [0, -1, 0] } } });
  def('hangLeg', { p: ['hipFlex', 'abs'], s: ['forearms'], load: 'none', scene: ['pullFrame'],
    A: { hip: [-0.02, 1.32], torso: 0, legs: { th: 4, sh: 0, footRel: 20 }, arms: { ik: [0.0, 2.22], gw: 0.4, straight: 1, palm: 'pro' } },
    B: { hip: [0.0, 1.32], torso: -6, legs: { th: 92, sh: 92, footRel: 20 }, arms: { ik: [0.0, 2.22], gw: 0.4, straight: 1, palm: 'pro' } } });

  // ---- Frontales / cuerpo completo ----
  def('abduction', { side: 'R', p: ['gluteMed'], s: ['glutes'], load: 'ankleSide', stack: true, scene: ['towerSide'], cam: { az: 70 },
    A: { hip: STAND, torso: 0, legsL: FEET, legsR: { th: 2, sh: 2, plane: 'f' }, armsL: { ik: [0.0, 1.12, 0.6], palm: 'neu' }, armsR: { rel: [0.03, HANG, 0.06], palm: 'neu' } },
    B: { hip: [0, 0.97], torso: -2, legsL: FEET, legsR: { th: 50, sh: 50, plane: 'f' }, armsL: { ik: [0.0, 1.12, 0.6], palm: 'neu' }, armsR: { rel: [0.03, HANG, 0.06], palm: 'neu' } } });
  (function () {
    var down = { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.1 }, arms: { ua: 6, fa: 4, plane: 'f', palm: [0, 0, -1] } };
    var air1 = { hip: [0, 1.05], torso: 0, legs: { ik: [0, 0.17], fw: 0.21, foot: 25 }, arms: { ua: 80, fa: 84, plane: 'f', palm: [0, -1, 0] } };
    var wide = { hip: [0, 0.94], torso: 0, legs: { ik: [0, ANK], fw: 0.32 }, arms: { ua: 168, fa: 172, plane: 'f', palm: [0.7, 0, -0.7] } }; // palmas adelante y adentro: el giro no pasa por la dirección del brazo
    def('jumpingJack', { p: ['delts', 'calves'], s: ['quads', 'glutes'], load: 'none', cam: { az: 70 }, thumb: 0.45,
      keys: [[0, down], [0.1, down], [0.25, air1], [0.4, wide], [0.52, wide], [0.68, air1], [0.84, down], [1, down]] });
  })();
  def('swing', { p: ['glutes', 'hams'], s: ['delts', 'lowback', 'abs'], load: 'kb',
    A: { hip: [-0.25, 0.74], torso: 58, legs: { ik: [0.0, ANK], fw: 0.2 }, arms: { ik: [-0.05, 0.5], gw: 0.04, straight: 1, palm: 'pro' } },
    B: { hip: STAND, torso: -2, legs: { ik: [0.0, ANK], fw: 0.2 }, arms: { ik: [0.62, 1.3], gw: 0.04, straight: 1, palm: 'pro' } } });

  // ---- Cardio (cíclicos) ----
  def('run', { p: ['quads', 'hams', 'calves', 'glutes'], load: 'none', cyclic: 'run', scene: ['treadmill'], cam: { az: 28 } });
  def('walk', { p: ['forearms', 'traps'], s: ['quads', 'calves'], load: 'hands', cyclic: 'walk', cam: { az: 30 } });
  def('bike', { p: ['quads', 'calves'], s: ['hams', 'glutes'], load: 'none', cyclic: 'bike', scene: ['bike'] });
  def('rowErg', { p: ['lats', 'quads'], s: ['hams', 'biceps', 'lowback'], load: 'none', cyclic: 'rowErg', scene: ['rower'], cam: { az: 22 } });
  // ---- técnica: pies abiertos ~15° con las rodillas siguiendo la punta del pie (sentadilla, prensa, hip thrust)
  function toeOut(k, deg) { ['A', 'B'].forEach(function (f) { var L = P[k] && P[k][f] && P[k][f].legs; if (L) P[k][f].legs = Object.assign({}, L, { toe: deg }); }); }
  def('jumpRope', { p: ['calves'], s: ['delts', 'forearms'], load: 'rope', cyclic: 'jumpRope', cam: { az: 62 } });
  toeOut('squat', 15); toeOut('frontSquat', 15); toeOut('legPress', 12); toeOut('hipThrust', 10);
  // segunda perspectiva elegida a mano donde la máquina tapa la vista automática
  // <<VARIANTES
  // ---- Variantes de la biblioteca: cada ejercicio con su propio recorrido (técnica según ExRx) ----
  function cloneP(o) { return JSON.parse(JSON.stringify(o)); }
  function variant(k, base, ov) {
    var b = cloneP(P[base]);
    Object.keys(ov || {}).forEach(function (x) {
      if ((x === 'A' || x === 'B' || x === 'M') && b[x] && ov[x]) Object.keys(ov[x]).forEach(function (y) { if (ov[x][y] === null) delete b[x][y]; else b[x][y] = ov[x][y]; });
      else if (ov[x] === null) delete b[x];
      else b[x] = ov[x];
    });
    if (ov && (ov.A || ov.B || ov.keys) && !('M' in ov)) delete b.M; // la postura intermedia solo vale para las A y B con las que se definió
    P[k] = b; return b;
  }
  function eachArm(k, fn) { ['A', 'B'].forEach(function (f) { var a = P[k][f]; if (!a) return; ['arms', 'armsL', 'armsR'].forEach(function (n) { if (a[n]) a[n] = fn(cloneP(a[n]), f, n); }); }); }
  var RELAX = { rel: [0.02, HANG, 0.05], palm: 'neu' };
  // oblicuos como sinergistas (ExRx)
  P.crunch.s = ['obliques']; P.plank.s = (P.plank.s || []).concat(['obliques']);
  // polea baja delante para los curls con cable
  P.curl.towerPos = [0.85, 0]; P.curl.anchor = [0.78, 0.14, 0];

  // ---------------- Bíceps y antebrazo ----------------
  // Martillo: palmas enfrentadas todo el recorrido; trabaja sobre todo el braquiorradial
  variant('curlHammer', 'curl', { p: ['brachiorad'], s: ['biceps', 'forearms'] });
  eachArm('curlHammer', function (a) { a.palm = 'neu'; return a; });
  // Con cuerda en polea baja: agarre neutro (martillo) con la cuerda
  variant('curlRope', 'curlHammer', { rope: true, A: { arms: { ua: 14, fa: 17, palm: 'neu' } } }); // abajo las manos algo adelantadas: la cuerda no roza los muslos
  // Inverso: agarre prono; braquiorradial y extensores del antebrazo
  variant('curlReverse', 'curl', { p: ['brachiorad'], s: ['biceps', 'forearmExt'] });
  eachArm('curlReverse', function (a) { a.palm = 'pro'; return a; });
  // Alterno: un brazo sube mientras el otro espera abajo (con supinación)
  (function () {
    var dn = { ua: 2, fa: 4, palm: 'sup' }, up = { ua: 14, fa: 136, palm: 'sup' };
    var base = { hip: STAND, torso: 0, legs: FEET };
    function pose(r, l) { return Object.assign({}, base, { armsR: r, armsL: l }); }
    variant('curlAlt', 'curl', { A: null, B: null, keys: [[0, pose(dn, dn)], [0.22, pose(up, dn)], [0.44, pose(dn, dn)], [0.5, pose(dn, dn)], [0.72, pose(dn, up)], [0.94, pose(dn, dn)], [1, pose(dn, dn)]], thumb: 0.22 });
  })();
  // Inclinado: sentado en banco a 45-60°, brazos colgando por detrás del torso; supina al subir
  variant('curlIncline', 'curl', { scene: ['inclineBench'], s: ['brachiorad'], cam: { az: 70, y: 0.75 },
    A: { hip: [0.05, 0.56], torso: -50, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { rel: [0.09, HANG + 0.015, 0.12], palm: 'neu', pole: [0, -1, 0.35] } }, // brazos colgando en vertical junto a la cadera, estirados (antes sobre los muslos y a 153°)
    B: { hip: [0.05, 0.56], torso: -50, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { rel: [0.32, 0.0, 0.08], palm: 'sup', pole: [0, -1, 0.35] } } }); // el codo no se adelanta
  // a mitad de recorrido la mano describe el arco con el codo fijo bajo el hombro
  (function (d) { var M = Object.assign({}, d.B, { arms: { rel: [0.27, -0.36, 0.065], palm: 'neu', pole: [0, -1, 0.35] } }); d.keys = [[0, d.A], [0.25, M], [0.5, d.B], [0.75, M], [1, d.A]]; })(P.curlIncline);
  // Araña: boca abajo sobre banco inclinado, brazos colgando en vertical; el codo no se mueve
  variant('curlSpider', 'curl', { scene: ['proneIncline'], s: ['brachiorad'], cam: { az: 60, y: 0.75 },
    A: { hip: [-0.1, 0.88], torso: 45, head: -8, legs: { ik: [-0.45, ANK], fw: 0.14 }, arms: { ua: 22, fa: 24, palm: 'sup', pin: 1 } },
    B: { hip: [-0.1, 0.88], torso: 45, head: -8, legs: { ik: [-0.45, ANK], fw: 0.14 }, arms: { ua: 22, fa: 176, palm: 'sup', pin: 1 } } }); // arriba el codo cierra a ~45°
  // Concentrado: sentado, codo apoyado en la cara interna del muslo; solo trabaja el brazo derecho
  variant('concentrationCurl', 'curl', { side: 'R', load: 'handR', scene: ['stool'], s: ['brachiorad'], cam: { az: 40, y: 0.7 },
    A: { hip: [-0.12, 0.52], torso: 46, legs: { ik: [0.3, ANK, 0.34], fw: 0.3, pole: [1, 0, 0.3] }, armsR: { ua: 0, fa: 4, palm: 'sup', pole: [1, 0, -0.2] }, armsL: { rel: [0.26, -0.32, 0.06], hand: 'flat', flatDir: [1, -0.3, 0] }, arms: null },
    B: { hip: [-0.12, 0.52], torso: 46, legs: { ik: [0.3, ANK, 0.34], fw: 0.3, pole: [1, 0, 0.3] }, armsR: { ua: 0, fa: 98, palm: 'sup', pole: [1, 0, -0.2] }, armsL: { rel: [0.26, -0.32, 0.06], hand: 'flat', flatDir: [1, -0.3, 0] }, arms: null } });
  // Curl concentrado con el codo fijo en la cara interna del muslo derecho: el brazo cuelga hacia dentro, entre las piernas, y solo gira el antebrazo
  var concBase = { hip: P.concentrationCurl.A.hip, torso: P.concentrationCurl.A.torso, legs: P.concentrationCurl.A.legs, armsL: P.concentrationCurl.A.armsL, arms: null };
  function concKeys(palm, inz) {
    var base = concBase;
    var S = solve(Object.assign({}, base, { arms: { ua: 0, fa: 0 } })).sho.R, u = V(0.05, -1, inz || -0.33).normalize(), E = S.clone().add(u.clone().multiplyScalar(UA));
    var f = V(1, 0, 0).sub(u.clone().multiplyScalar(u.x)).normalize();
    function at(deg) {
      var r = deg * Math.PI / 180, H = E.clone().add(u.clone().multiplyScalar(Math.cos(r) * FA)).add(f.clone().multiplyScalar(Math.sin(r) * FA));
      var ax = H.clone().sub(S).normalize(), pole = E.clone().sub(S).sub(ax.multiplyScalar(E.clone().sub(S).dot(ax)));
      return Object.assign({}, base, { armsR: { ik: [H.x, H.y, H.z], palm: palm, pole: [pole.x, pole.y, pole.z] } });
    }
    return [[0, at(4)], [0.1, at(4)], [0.25, at(55)], [0.4, at(108)], [0.5, at(124)], [0.6, at(124)], [0.75, at(70)], [0.9, at(14)], [1, at(4)]];
  }
  P.concentrationCurl.keys = concKeys('sup', -0.15); P.concentrationCurl.A = null; P.concentrationCurl.B = null; P.concentrationCurl.period = 3200; P.concentrationCurl.thumb = 0.5;
  // Bayesiano: polea baja detrás; el brazo empieza por detrás del cuerpo (bíceps estirado); un solo brazo
  variant('curlBayesian', 'curl', { side: 'R', load: 'cableR', towerPos: [-1.0, 0.24], anchor: [-0.92, 0.16, 0.24], s: ['brachiorad'], cam: { az: 50 },
    A: { hip: STAND, torso: 6, legsL: { ik: [0.16, ANK] }, legsR: { ik: [-0.14, ANK], fw: 0.08 }, legs: null, armsR: { ua: -22, fa: -18, palm: 'sup' }, armsL: RELAX, arms: null },
    B: { hip: STAND, torso: 6, legsL: { ik: [0.16, ANK] }, legsR: { ik: [-0.14, ANK] }, legs: null, armsR: { ua: -16, fa: 100, palm: 'sup' }, armsL: RELAX, arms: null } });
  // Curl de muñeca: antebrazos sobre los muslos, solo se mueve la muñeca (flexores)
  variant('wristCurl', 'curl', { p: ['forearmFlex'], s: [], scene: ['stool'], cam: { az: 55, y: 0.6, dist: 0.8 },
    A: { hip: [-0.12, 0.52], torso: 45, legs: { ik: [0.3, ANK], fw: 0.24 }, arms: { ua: 0, fa: 95, uaIn: 0, faIn: 0, palm: 'sup', pin: 1, wrist: -50 } },
    B: { hip: [-0.12, 0.52], torso: 45, legs: { ik: [0.3, ANK], fw: 0.24 }, arms: { ua: 0, fa: 95, uaIn: 0, faIn: 0, palm: 'sup', pin: 1, wrist: 45 } } }); // antebrazo apoyado en el muslo: solo se mueve la muñeca // antebrazo apoyado en el muslo: solo se mueve la muñeca
  variant('wristCurlRev', 'wristCurl', { p: ['forearmExt'] });
  eachArm('wristCurlRev', function (a, f) { a.palm = 'pro'; a.wrist = f === 'A' ? 40 : -45; return a; });
  // Cuerdas de batalla: media sentadilla y ondas alternas con los brazos
  (function () {
    var base = { hip: [-0.06, 0.82], torso: 18, head: -14, legs: { ik: [0.04, ANK], fw: 0.2, toe: 12 } };
    function pose(r, l) { return Object.assign({}, base, { armsR: { relC: [0.42, -0.2 + r], gw: 0.12, palm: 'neu', pole: [0, -1, 0.5] }, armsL: { relC: [0.42, -0.2 + l], gw: 0.12, palm: 'neu', pole: [0, -1, 0.5] } }); }
    variant('battleRopes', 'curl', { load: 'battle', stack: false, p: ['deltsF', 'forearms'], s: ['biceps', 'abs', 'quads', 'glutes'], period: 700, A: null, B: null, cam: { az: 40 },
      keys: [[0, pose(0.14, -0.12)], [0.5, pose(-0.12, 0.14)], [1, pose(0.14, -0.12)]] });
  })();

  // ---------------- Tríceps ----------------
  // Cuerda: agarre neutro; abajo las manos se separan a los lados de los muslos
  variant('pushdownRope', 'pushdown', { rope: true,
    A: { arms: { ua: -6, fa: 105, faIn: 22, palm: 'neu', pin: 1 } },
    B: { arms: { ua: -4, fa: 22, faIn: 0, palm: 'neu', pin: 1 } } }); // codo fijo al costado; abajo la cuerda se abre
  // Agarre inverso (supino)
  variant('pushdownReverse', 'pushdown', {});
  eachArm('pushdownReverse', function (a) { a.palm = 'sup'; return a; });
  // A una mano (agarre supino según ExRx); solo el brazo derecho
  variant('pushdownOneArm', 'pushdown', { side: 'R', load: 'cableR', anchor: [0.72, 2.12, 0.17],
    A: { armsR: { ua: 4, fa: 105, palm: 'sup' }, armsL: { rel: [0.1, -0.3, 0.1], palm: 'neu' }, arms: null },
    B: { armsR: { ua: 10, fa: 26, palm: 'sup' } /* la mano acaba delante del muslo: el cable no lo cruza */, armsL: { rel: [0.1, -0.3, 0.1], palm: 'neu' }, arms: null } });
  // Press de banca agarre cerrado: manos al ancho de hombros, codos pegados; principal el tríceps
  variant('benchClose', 'bench', { p: ['triceps'], s: ['pecs', 'pecsU', 'deltsF'] });
  eachArm('benchClose', function (a) { a.gw = 0.21; a.pole = [0.8, -1, 0.1]; return a; }); // agarre al ancho de hombros, codos pegados (30-45°)
  // Press JM: agarre cerrado, la barra baja hacia la parte alta del pecho/barbilla con los codos hacia los pies
  variant('benchJM', 'benchClose', {});
  eachArm('benchJM', function (a, f) { if (f === 'B') a.ik = [-0.34, 0.78]; a.pole = [0.6, -1, 0.15]; return a; });
  // Flexiones diamante: manos juntas bajo el pecho; principal el tríceps
  variant('pushupDiamond', 'pushup', { p: ['triceps'], s: ['pecs', 'deltsF'] });
  eachArm('pushupDiamond', function (a) { a.gw = 0.12; a.flatDir = [1, 0, -0.6]; a.pole = [-1, 0.2, 0.25]; return a; });
  // Fondos en banco: manos en el borde del banco detrás de la cadera, piernas estiradas
  variant('benchDip', 'dip', { p: ['triceps'], s: ['deltsF', 'pecs'], scene: ['dipBench'], cam: { az: 45, y: 0.5 },
    A: { hip: [0.01, 0.655], torso: -6, legs: { ik: [0.76, ANK], fw: 0.12 }, arms: { ik: [-0.09, 0.47], gw: 0.17, hand: 'flat', flatDir: [1, 0, 0], pole: [-1, 0.2, -0.05] } },
    B: { hip: [0.0, 0.5], torso: 4, legs: { ik: [0.76, ANK], fw: 0.12 }, arms: { ik: [-0.09, 0.47], gw: 0.17, hand: 'flat', flatDir: [1, 0, 0], pole: [-1, 0.2, -0.05] } } });
  // Fondos en máquina: sentado, empuja los agarres hacia abajo junto a la cadera
  variant('dipMachine', 'dip', { liftAt: 1, p: ['triceps'], s: ['pecs', 'deltsF'], load: 'grips', stack: true, scene: ['stool'], cam: { az: 40, y: 0.8 },
    A: { hip: [-0.05, 0.52], torso: 6, legs: { ik: [0.36, ANK], fw: 0.15 }, arms: { rel: [0.03, -0.33, 0.09], palm: 'neu', pole: [-1, 0.2, 0.3] } },
    B: { hip: [-0.05, 0.52], torso: 6, legs: { ik: [0.36, ANK], fw: 0.15 }, arms: { rel: [0.02, -0.52, 0.07], palm: 'neu', pole: [-1, 0.2, 0.3] } } });
  // segunda perspectiva de las variantes de brazo: de frente al músculo que trabaja
  cam2('concentrationCurl', 95, 14); cam2('wristCurl', 95, 26); cam2('wristCurlRev', 95, 26); cam2('curlSpider', 105, 8);
  cam2('curlIncline', 100, 14); cam2('curlBayesian', 95, 10);
  cam2('dipMachine', 92, 12);

  // lote variants_b2.js

  // ---------------- Pecho ----------------
  // ayuda: posición de los hombros para una postura (para colocar agarres relativos)
  function shoAt(f) { return solve(Object.assign({}, f, { arms: { ua: 0, fa: 0 } })).shoC; }
  // cuerpo recto de los tobillos a los hombros (flexiones): devuelve cadera e inclinación del tronco
  function lineBody(ank, sho) {
    var a = V(ank[0], ank[1], 0), s0 = V(sho[0], sho[1], 0), L = TH + SH, t = L / (L + SPINE);
    var hip = a.clone().lerp(s0, t), up = s0.clone().sub(hip).normalize();
    return { hip: [hip.x, hip.y], torso: Math.atan2(up.x, up.y) * 180 / Math.PI };
  }
  // Declinado: cabeza más baja que la cadera, piernas sujetas; la barra baja a la parte baja del pecho
  (function () {
    var base = { hip: [0.08, 0.66], torso: -108, legs: { ik: [0.42, 0.42], fw: 0.14, pole: [0.2, 1, 0.1], foot: 20 } };
    var sc0 = shoAt(base);
    variant('decline', 'bench', { scene: ['declineBench'], smith: false, cam: { y: 0.6, az: 40 },
      A: Object.assign({}, base, { arms: { ik: [sc0.x + 0.05, sc0.y + 0.46], gw: 0.34, palm: 'pro', pole: [0, -1, 0.25] } }),
      B: Object.assign({}, base, { arms: { ik: [sc0.x + 0.13, sc0.y + 0.17], gw: 0.34, palm: 'pro', pole: [0, -1, 0.25] } }) });
  })();
  // Press de suelo: tumbado en el suelo, rodillas flexionadas; los codos tocan el suelo abajo
  (function () {
    var base = { hip: [0.1, 0.13], torso: -90, legs: { ik: [0.45, ANK], fw: 0.18 } };
    var sc0 = shoAt(base);
    variant('floorPress', 'bench', { scene: ['mat'], smith: false, cam: { y: 0.35, az: 40 },
      A: Object.assign({}, base, { arms: { ik: [sc0.x + 0.01, sc0.y + 0.46], gw: 0.4, palm: 'pro' } }),
      B: Object.assign({}, base, { arms: { ik: [sc0.x + 0.07, sc0.y + 0.3], gw: 0.4, palm: 'pro', pole: [0, 0.15, 1] } }) }); // el codo apenas toca el suelo
  })();
  // Aperturas inclinadas: banco inclinado; principal el pectoral superior
  variant('flyIncline', 'fly', { p: ['pecsU'], s: ['pecs', 'deltsF'], scene: ['inclineBench'], cam: { az: 50, y: 0.85 },
    A: { hip: [0.05, 0.56], torso: -50, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { relC: [0.55, 0.0], gw: 0.12, pole: [0.4, -0.6, 0.5], palm: [0, 0, -1] } },
    M: { hip: [0.05, 0.56], torso: -50, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { relC: [0.48, 0.0], gw: 0.56, pole: [0.4, -0.6, 0.5], palm: [0.2, 0.5, -0.8] } },
    B: { hip: [0.05, 0.56], torso: -50, legs: { ik: [0.52, ANK], fw: 0.22 }, arms: { relC: [0.12, 0.0], gw: 0.72, pole: [0.4, -0.6, 0.5], palm: [0.4, 0.8, -0.3] } } });
  // Cruce de abajo arriba: poleas bajas; las manos suben de la cadera a la altura del pecho (pectoral superior)
  variant('cableFlyLow', 'cableFly', { p: ['pecsU'], s: ['pecs', 'deltsF'], pulleyY: 0.22,
    A: { hip: [0, 0.97], torso: 6, arms: { ik: [0.17, 0.96, 0.51], pole: [-0.5, -0.6, 0.6], palm: [0.3, 0.6, -0.7] } },
    M: { hip: [0, 0.97], torso: 6, arms: { ik: [0.41, 1.09, 0.41], pole: [-0.5, -0.6, 0.6], palm: [0.15, 0.5, -0.85] } },
    B: { hip: [0, 0.97], torso: 6, arms: { ik: [0.53, 1.28, 0.07], pole: [-0.5, -0.6, 0.6], palm: [0, 0.4, -1] } } });
  // Cruce de arriba abajo: poleas altas; las manos bajan hasta delante de la cadera (pectoral inferior)
  variant('cableFlyHigh', 'cableFly', { twinPos: [[0.1, -1.05], [0.1, 1.05]], p: ['pecs'], s: ['pecsU', 'deltsF'],
    A: { hip: [0, 0.96], torso: 18, arms: { ik: [0.09, 1.61, 0.66], pole: [-1, 0.35, 0.55], palm: [0.4, -0.2, -1] } },
    M: { hip: [0, 0.96], torso: 18, arms: { ik: [0.41, 1.16, 0.58], pole: [-0.8, 0.2, 0.75], palm: [0.2, -0.1, -1] } },
    B: { hip: [0, 0.96], torso: 18, arms: { ik: [0.4, 0.91, 0.08], pole: [-0.6, 0.1, 0.9], palm: [0, 0, -1] } } });
  // Pec deck: sentado, antebrazos verticales en las almohadillas, brazos paralelos al suelo; se juntan delante
  // Peck deck (mariposa de almohadillas): sentado con la espalda apoyada, brazos a la altura de los hombros con los codos a 90°
  // y los antebrazos verticales contra las almohadillas; cierra los codos delante del pecho (aducción horizontal)
  variant('pecDeck', 'cableFly', { load: 'none', stack: true, scene: ['seatBack'], machinePos: [-0.75, -0.55, 0], twinPos: null, pecPads: true, cam: { az: 50, y: 0.95 },
    A: { hip: [-0.08, 0.52], torso: -4, legs: { ik: [0.4, ANK], fw: 0.16 }, legsL: null, legsR: null, arms: { relC: [-0.02, 0.29], gw: 0.4, pole: [-0.15, -0.35, 1], palm: [0, 0, -1] } },
    B: { hip: [-0.08, 0.52], torso: -4, legs: { ik: [0.4, ANK], fw: 0.16 }, legsL: null, legsR: null, arms: { relC: [0.22, 0.27], gw: 0.17, pole: [1, -0.35, 0.1], palm: [0, 0, -1] } } });
  // Press inclinado en máquina: los agarres suben y hacia delante (pectoral superior)
  variant('chestPressIncline', 'chestPress', { p: ['pecsU'], s: ['pecs', 'deltsF', 'triceps'],
    A: { arms: { ik: [0.03, 0.96], gw: 0.27, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } },
    B: { arms: { ik: [0.25, 1.1], gw: 0.24, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } } });
  // Pallof press: de lado a la polea, las manos salen del pecho hacia delante sin girar el tronco (antirrotación)
  variant('pallof', 'chestPress', { p: ['obliques', 'abs'], s: ['deltsF', 'glutes'], load: 'cableL', stack: true, scene: [], towerPos: [0.05, -0.95], anchor: [0.05, 1.22, -0.87], machinePos: null, cam: { az: 70 },
    A: { hip: [0, 0.93], torso: 0, legs: { ik: [0.0, ANK], fw: 0.2 }, arms: { relC: [0.245, -0.12], gw: 0.03, palm: 'neu', pole: [-1, -0.6, 0.3] } },
    B: { hip: [0, 0.93], torso: 0, legs: { ik: [0.0, ANK], fw: 0.2 }, arms: { relC: [0.53, -0.1], gw: 0.03, palm: 'neu', pole: [-1, -0.6, 0.3] } } });
  // Flexiones inclinadas (manos en un banco) y declinadas (pies en un banco)
  (function () {
    var inA = { hip: [-0.16, 0.763], torso: 58.3 }, inB = { hip: [-0.116, 0.585], torso: 69.5 }; // cuerpo recto tobillo-hombro (calculado con el hombro real); codo 159° arriba, 61° abajo
    variant('pushupIncline', 'pushup', { scene: ['handBench'], cam: { y: 0.55, az: 30 },
      A: { hip: inA.hip, torso: inA.torso, arms: { ik: [0.33, 0.5], gw: 0.29, pole: [-1, 0.3, 0.45], hand: 'flat', flatDir: [1, 0, 0.15] } },
      B: { hip: inB.hip, torso: inB.torso, arms: { ik: [0.33, 0.5], gw: 0.29, pole: [-1, 0.3, 0.45], hand: 'flat', flatDir: [1, 0, 0.15] } } });
    var deA = lineBody([-0.95, 0.56], [0.31, 0.6]), deB = lineBody([-0.95, 0.56], [0.36, 0.28]);
    variant('pushupDecline', 'pushup', { p: ['pecsU'], s: ['pecs', 'deltsF', 'triceps'], scene: ['footBench'], cam: { y: 0.45, az: 30 },
      A: { hip: deA.hip, torso: deA.torso, legs: { ik: [-0.95, 0.56], fw: 0.1, foot: 70, pole: [0, -1, 0] } },
      B: { hip: deB.hip, torso: deB.torso, legs: { ik: [-0.95, 0.56], fw: 0.1, foot: 70, pole: [0, -1, 0] } } });
  })();

  // ---------------- Hombros ----------------
  var OHP_LO = [0.135, 0.04], OHP_HI = [0.035, 0.51];
  // Press militar sentado (barra o mancuernas): sentado con respaldo
  variant('ohpSeated', 'ohp', { scene: ['seatBack'], cam: { az: 32, y: 0.95 },
    A: { hip: [-0.06, 0.52], torso: -4, legs: { ik: [0.38, ANK], fw: 0.2 }, arms: { relC: OHP_LO, gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } },
    B: { hip: [-0.06, 0.52], torso: -4, legs: { ik: [0.38, ANK], fw: 0.2 }, arms: { relC: OHP_HI, gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } } });
  P.ohpSeated.eqOv = { dumbbell: { A: { hip: [-0.06, 0.52], torso: -4, legs: { ik: [0.38, ANK], fw: 0.2 }, arms: { relC: [OHP_LO[0] + 0.05, OHP_LO[1] + 0.02], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } }, B: { hip: [-0.06, 0.52], torso: -4, legs: { ik: [0.38, ANK], fw: 0.2 }, arms: { relC: [OHP_HI[0] + 0.07, OHP_HI[1] + 0.06], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } } } }; // con mancuernas las manos iban 6 cm más atrás: el antebrazo rozaba el respaldo y la malla no se recalculaba
  // Press de hombro en máquina: sentado, agarres que suben en vertical
  variant('ohpMachine', 'ohpSeated', { load: 'grips', machinePos: [-0.75, -0.55, 0], A: { arms: { relC: [0.135, 0.075], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } } }); // abajo algo más alto: el codo no pasa de 155°
  // Press Arnold: empieza con las palmas hacia ti y los codos delante; los codos se abren mientras sube
  (function () {
    var b = { hip: STAND, torso: 0, legs: FEET };
    var st = Object.assign({}, b, { arms: { relC: [0.2, 0.02], gw: 0.13, palm: 'sup', pole: [1, -1, 0.2] } });
    var md = Object.assign({}, b, { arms: { relC: [0.1, 0.12], gw: 0.27, palm: 'pro', pole: [0.2, -1, 1] } });
    var tp = Object.assign({}, b, { arms: { relC: [0.035, 0.5], gw: 0.2, palm: 'pro', pole: [0.2, -1, 1] } });
    variant('arnoldPress', 'ohp', { load: 'hands', A: null, B: null, thumb: 0.5,
      keys: [[0, st], [0.12, st], [0.3, md], [0.46, tp], [0.56, tp], [0.72, md], [0.9, st], [1, st]] });
  })();
  // Push press: pequeña flexión de rodillas y empuje de piernas que impulsa la barra por encima de la cabeza
  (function () {
    var rack = { hip: STAND, torso: 0, legs: FEET, arms: { relC: [0.16, 0.05], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } };
    var dip = Object.assign({}, rack, { hip: [-0.04, 0.89], torso: 2 });
    var drive = Object.assign({}, rack, { hip: [0, 0.98], arms: { relC: [0.17, 0.26], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } });
    var top = Object.assign({}, rack, { arms: { relC: [0.035, 0.51], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } });
    variant('pushPress', 'ohp', { A: null, B: null, bakeBar: true, s: ['deltsS', 'triceps', 'pecsU', 'quads', 'glutes'], thumb: 0.36,
      keys: [[0, rack], [0.1, rack], [0.24, dip], [0.32, drive], [0.44, top], [0.56, top], [0.8, rack], [1, rack]] });
  })();
  // Press landmine: con un brazo, la barra sale del hombro hacia arriba y delante en diagonal
  variant('landminePress', 'ohp', { side: 'R', load: 'landmine', stack: false, cam: { az: 15 }, /* de perfil: de frente el brazo estirado parecía doblado */
    A: { hip: [-0.02, 0.95], torso: 12, legsL: { ik: [0.22, ANK] }, legsR: { ik: [-0.24, ANK] }, legs: null, armsR: { relC: [0.3, -0.08], gw: 0.13, pole: [0.4, -1, 0], palm: 'neu' }, armsL: RELAX, arms: null },
    B: { hip: [-0.02, 0.95], torso: 12, legsL: { ik: [0.22, ANK] }, legsR: { ik: [-0.24, ANK] }, legs: null, armsR: { relC: [0.38, 0.43], gw: 0.15, pole: [-0.2, -1, 0.1], palm: 'neu', straight: 1 }, armsL: RELAX, arms: null } }); // arriba el brazo termina estirado en diagonal, ~50° sobre la horizontal
  // Pájaros con mancuernas: tronco casi horizontal; los brazos se abren a los lados con el codo algo flexionado
  variant('reverseFlyDb', 'lateralRaise', { p: ['deltsR'], s: ['deltsS', 'traps'], cam: { az: 25 },
    A: { hip: [-0.2, 0.86], torso: 72, head: -24, legs: { ik: [0.0, ANK], fw: 0.15 }, arms: { ua: 6, fa: 14, plane: 'f', palm: 'neu' } },
    B: { hip: [-0.2, 0.86], torso: 72, head: -24, legs: { ik: [0.0, ANK], fw: 0.15 }, arms: { ua: 78, fa: 92, plane: 'f', palm: [0, -1, 0] } } });
  // Pájaros en máquina (pec deck inverso): pecho contra el cojín; los agarres van atrás hasta detrás de la espalda
  variant('reverseFlyMachine', 'lateralRaise', { p: ['deltsR'], s: ['deltsS', 'traps'], load: 'grips', stack: true, scene: ['chestPad'], machinePos: [1.2, -0.45, 0], cam: { az: -40, y: 1.0 },
    A: { hip: [-0.05, 0.52], torso: 8, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.56, 0.1], gw: 0.26, pole: [0, 0.5, 1], palm: 'neu' } },
    M: { hip: [-0.05, 0.52], torso: 8, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.42, 0.1], gw: 0.6, pole: [0, 0.5, 1], palm: 'neu' } }, // punto medio del arco: el codo no se dobla a media apertura
    B: { hip: [-0.05, 0.52], torso: 8, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.02, 0.1], gw: 0.75, pole: [0, 0.5, 1], palm: 'neu' } } });
  // Pájaros en polea: de frente a dos poleas a la altura del hombro; los cables se cruzan
  variant('reverseFlyCable', 'cableFly', { p: ['deltsR'], s: ['deltsS', 'traps'], twinPos: [[0.95, 0.25], [0.95, -0.25]], pulleyY: 1.42, cam: { az: -45 },
    A: null, B: null, M: null, keys: (function () { function p(x, y, g) { return { hip: [0, 0.97], torso: 0, legsL: { ik: [0.12, ANK] }, legsR: { ik: [-0.14, ANK] }, arms: { relC: [x, y], gw: g, pole: [0, 0.2, 1], palm: 'neu' } }; }
      var a = p(0.5, -0.02, 0.035) /* las manos se juntan sin atravesarse */, m = p(0.49, -0.01, 0.41), n = p(0.32, 0, 0.61), b = p(0.06, 0, 0.71); return [[0, a], [0.1, a], [0.2, m], [0.32, n], [0.45, b], [0.55, b], [0.68, n], [0.8, m], [0.92, a], [1, a]]; })() }); // la mano va en arco: el codo se queda casi fijo
  // Elevaciones en Y: los brazos suben en diagonal (en Y) por encima de la cabeza; trapecio inferior y deltoides
  variant('yRaise', 'lateralRaise', { p: ['traps', 'deltsS'], s: ['deltsF'],
    A: { hip: STAND, torso: 8, legs: FEET, arms: { ua: 12, fa: 16, uaIn: -4, faIn: -4, palm: 'neu' } },
    B: { hip: STAND, torso: 8, legs: FEET, arms: { ua: 150, fa: 154, uaIn: -22, faIn: -22, palm: 'neu' } } });
  // Elevaciones laterales en máquina: sentado, codos flexionados contra las almohadillas, suben hasta la horizontal
  variant('lateralRaiseMachine', 'lateralRaise', { load: 'grips', leverPivot: [0.36, 0.93, 0.17], stack: true, scene: ['stool'], machinePos: [0.95, -0.6, 0], cam: { az: 50, y: 0.9, az2: -160 },
    // codos a los lados doblados a 90° (antebrazo hacia delante); suben hasta la altura del hombro girando sobre el eje de la máquina
    A: { hip: [-0.05, 0.52], torso: 6, legs: { ik: [0.36, ANK], fw: 0.15 }, arms: { ik: [0.23, 0.65, 0.2], pole: [0, -1, 0.3], palm: 'neu' } },
    B: { hip: [-0.05, 0.52], torso: 6, legs: { ik: [0.36, ANK], fw: 0.15 }, arms: { ik: [0.23, 0.91, 0.45], pole: [-0.2, 0, 1], palm: 'neu' } } });
  // Elevación lateral en polea: un brazo; la polea baja queda del lado contrario y el cable cruza por delante
  variant('lateralRaiseCable', 'lateralRaise', { side: 'R', load: 'cableR', towerPos: [0.45, -0.85], anchor: [0.45, 0.16, -0.78], // el cable pasa por delante de los muslos
    M: { hip: STAND, torso: 0, legs: FEET, armsR: { rel: [0.15, -0.34, 0.45], palm: [0, -0.5, -1] }, armsL: { rel: [0.05, -0.3, -0.02], palm: 'neu' }, arms: null },
    A: { hip: STAND, torso: 0, legs: FEET, armsR: { rel: [0.17, -0.545, 0.02], palm: 'neu' }, armsL: { rel: [0.05, -0.3, -0.02], palm: 'neu' }, arms: null },
    B: { hip: STAND, torso: 0, legs: FEET, armsR: { rel: [0.1, -0.02, 0.57], palm: [0, -1, 0] }, armsL: { rel: [0.05, -0.3, -0.02], palm: 'neu' }, arms: null } });
  // Leñador en polea: de arriba a abajo en diagonal con giro del tronco; oblicuos
  (function () {
    // Giro con cable de arriba hacia abajo (StrengthLog/Motra): polea alta a la derecha, pies algo más abiertos que la cadera,
    // brazos casi rectos con las dos manos en el asa; el tronco gira y baja en diagonal hasta fuera de la rodilla izquierda;
    // el pie derecho (el de atrás) pivota sobre la punta al final
    function hands(x, y, z, st) { return { armsR: { ik: [x, y, z + 0.035], palm: [0, -0.3, -1], straight: st, pole: [0, -1, 0.3] }, armsL: { ik: [x, y, -(z - 0.035)], palm: [0, -0.3, -1], straight: st, pole: [0, -1, 0.3] } }; }
    function lg(rf) { return { legsL: { ik: [0.0, ANK, 0.22], fw: 0.22, toe: 10 }, legsR: rf ? { ik: [-0.02, ANK + 0.045, 0.22], fw: 0.22, foot: 32, toe: -28 } : { ik: [0.0, ANK, 0.22], fw: 0.22, toe: 10, foot: 0 } }; }
    var hi = Object.assign({ hip: [0, 0.95], torso: 0, head: -10, twist: -38 }, lg(false), hands(0.34, 1.6, 0.3, 0.9));
    var md = Object.assign({ hip: [-0.02, 0.9], torso: 14, head: 0, twist: 0 }, lg(false), hands(0.42, 1.18, 0.1, 0.9));
    var lo = Object.assign({ hip: [-0.08, 0.76], torso: 42, head: 12, twist: 40 }, lg(true), hands(0.3, 0.68, -0.3, 0.9));
    variant('woodchop', 'lateralRaise', { p: ['obliques'], s: ['abs', 'delts'], load: 'cableR', stack: true, towerPos: [0.75, 0.95], anchor: [0.75, 2.05, 0.88], A: null, B: null, period: 3000, thumb: 0.45,
      keys: [[0, hi], [0.1, hi], [0.27, md], [0.45, lo], [0.55, lo], [0.78, md], [0.95, hi], [1, hi]], cam: { az: 125, el: 12 } });
  })();

  cam2('woodchop', 40, 12); cam2('pecDeck', 92, 12); cam2('chestPressIncline', 95, 12); cam2('ohpMachine', 92, 10); cam2('lateralRaiseMachine', -160, 12); cam2('reverseFlyMachine', -120, 14);

  // lote variants_b3.js

  // ---------------- Espalda ----------------
  // ayuda: convierte un agarre relativo al tronco en coordenadas del mundo (para interpolar sin saltos)
  function relIk(pose, rc, gw) { var j0 = solve(Object.assign({}, pose, { arms: { ua: 0, fa: 0 } })); var p = j0.shoC.clone().add(j0.fwd.clone().multiplyScalar(rc[0])).add(j0.up.clone().multiplyScalar(rc[1])); return [p.x, p.y]; }
  // Remo con barra agarre supino: palmas hacia arriba, agarre al ancho de hombros
  variant('rowUnder', 'row', { s: ['biceps', 'deltsR', 'lowback'] });
  eachArm('rowUnder', function (a) { a.palm = 'sup'; a.gw = 0.22; return a; });
  // Remo Pendlay: tronco paralelo al suelo; la barra sale del suelo en cada repetición hasta la parte baja del pecho
  (function () {
    var b = { hip: [-0.3, 0.74], torso: 85, head: -30, legs: { ik: [-0.16, ANK], fw: 0.15 } };
    var fl = Object.assign({}, b, { arms: { ik: relIk(b, [0.52, -0.03]), gw: 0.27, pole: [-1, 0.5, 0.4], palm: 'pro' } });
    var ch = Object.assign({}, b, { arms: { ik: relIk(b, [0.16, -0.08]), gw: 0.27, pole: [-1, 0.5, 0.4], palm: 'pro' } }); // la barra toca la parte baja del pecho
    var md = Object.assign({}, b, { arms: { ik: [0.17, 0.46], gw: 0.27, pole: [-1, 0.5, 0.4], palm: 'pro' } });
    variant('pendlayRow', 'row', { A: null, B: null, bakeBar: true, cam: { az: 25 },
      // la barra rodea las rodillas por delante en un ligero arco (las rodillas no se mueven)
      keys: [[0, fl], [0.1, fl], [0.23, md], [0.33, ch], [0.42, ch], [0.62, md], [0.76, fl], [1, fl]] });
  })();
  // Remo en T: la barra (anclada detrás) pasa entre las piernas; agarre en V cerrado
  variant('tBarRow', 'row', { load: 'landmine', minePivot: [-1.6, 0.07, 0], mineBoth: true, mineOver: 0.2, minePlateR: 0.115, bakeBar: false, cam: { az: 30 },
    A: { hip: [-0.22, 0.76], torso: 62, head: -24, legs: { ik: [0.0, ANK], fw: 0.21 }, arms: { relC: [0.57, -0.02], gw: 0.05, palm: 'neu', pole: [-1, 0.6, 0.4] } },
    B: { hip: [-0.22, 0.76], torso: 62, head: -24, legs: { ik: [0.0, ANK], fw: 0.21 }, arms: { relC: [0.31, -0.05], gw: 0.05, palm: 'neu', pole: [-1, 0.6, 0.4] } } });
  // Remo Meadows: un brazo, la barra anclada en el suelo delante y a un lado; el codo sube alto y hacia atrás
  variant('meadowsRow', 'row', { side: 'R', load: 'landmine', minePivot: [0.55, 0.07, -1.4], cam: { az: 40 },
    A: { hip: [-0.15, 0.85], torso: 60, head: -20, legsL: { ik: [0.22, ANK] }, legsR: { ik: [-0.18, ANK, 0.16] }, legs: null, armsR: { relC: [0.5, 0.02], gw: 0.2, palm: 'pro', pole: [-1, 0.6, 0.5] }, armsL: { ik: [0.2, 0.56, 0.16], hand: 'flat', flatDir: [1, -0.8, 0], pole: [0, 0.2, -1] }, arms: null },
    B: { hip: [-0.15, 0.85], torso: 60, head: -20, legsL: { ik: [0.22, ANK] }, legsR: { ik: [-0.18, ANK, 0.16] }, legs: null, armsR: { relC: [0.26, -0.05], gw: 0.32, palm: 'pro', pole: [-1, 0.6, 0.5] }, armsL: { ik: [0.2, 0.56, 0.16], hand: 'flat', flatDir: [1, -0.8, 0], pole: [0, 0.2, -1] }, arms: null } });
  // Remo invertido: cuerpo recto bajo una barra fija; el pecho sube hasta la barra
  (function () {
    var lo = lineBody([1.0, ANK], [-0.11, 0.48]), hi = lineBody([1.0, ANK], [-0.12, 0.805]);
    var legs = { ik: [1.0, ANK], fw: 0.1, foot: -72 };
    var arms = { ik: [0.011, 1.006], gw: 0.3, palm: 'pro', pole: [0.2, -1, 0.5] }; // a la altura real de la barra: arriba la mano quedaba 3,6 cm por debajo
    variant('invertedRow', 'row', { load: 'none', scene: ['lowBar'], cam: { az: 40, y: 0.55 },
      A: { hip: lo.hip, torso: lo.torso, head: 0, legs: legs, arms: arms }, B: { hip: hi.hip, torso: hi.torso, head: 0, legs: legs, arms: arms } });
  })();
  // Remo con pecho apoyado (banco inclinado boca abajo): los brazos cuelgan y los codos suben hacia atrás
  (function () {
    var b = { hip: [-0.1, 0.88], torso: 45, head: 10, legs: { ik: [-0.45, ANK], fw: 0.14 } };
    var s0 = shoAt(b), top = relIk(b, [0.17, -0.15]); // las mancuernas llegan a la altura de las costillas sin llevar el codo demasiado atrás
    variant('chestSupportedRow', 'row', { load: 'hands', scene: ['proneBench'], cam: { az: 55, y: 0.75 },
      A: Object.assign({}, b, { arms: { ik: [s0.x + 0.04, s0.y - REACH + 0.014, 0.22], palm: 'neu', pole: [-1, 0.6, 0.4] } }),
      B: Object.assign({}, b, { arms: { ik: [top[0], top[1], 0.34], palm: 'neu', pole: [-1, 0.6, 0.4] } }) });
  })();
  // Jalones: agarre estrecho neutro (V), supino y a una mano
  variant('pulldownClose', 'pulldown', { handleW: 0.2, s: ['biceps', 'brachiorad', 'deltsR', 'traps'], B: { arms: { relC: [0.25, -0.07], gw: 0.42, pole: [0, -1, 0.6], palm: 'pro' } } }); // el agarre estrecho baja hasta la parte alta del pecho
  eachArm('pulldownClose', function (a, f) { a.gw = 0.07; a.palm = 'neu'; if (f === 'A') a.relC = [0.24, 0.5]; return a; }); P.pulldownClose.B = Object.assign({}, P.pulldownClose.B, { torso: -26 }); // agarre estrecho: arriba la mano sube más para que el brazo quede estirado
  variant('pulldownUnder', 'pulldown', { twP: 90, s: ['biceps', 'deltsR', 'traps'] });
  // Jalón en máquina: palancas con eje delante a la altura del pecho; el agarre baja en arco (antes era la torre de polea)
  P.pulldown.eqOv = Object.assign({}, P.pulldown.eqOv, { machine: function (d) { return { load: 'grips', leverPivot: [0.62, 1.27, 0.43], scene: ['pulldown'], stack: false, A: Object.assign({}, d.A, { arms: Object.assign({}, d.A.arms, { relC: [0.16, 0.53] }) }) }; } });
  // Extensión de tríceps en máquina: sentado con los brazos en el cojín y la palanca que gira en el eje del codo (antes era la torre de polea)
  P.pushdown.eqOv = Object.assign({}, P.pushdown.eqOv, { machine: function () { var c = P.preacherCurl; return { load: 'grips', leverPivot: [0.16, 0.923, 0.33], leverFloor: true, scene: c.scene, cam: Object.assign({}, c.cam, { az2: 160 }), stack: c.stack, // vista 2 de espaldas: se ve el tríceps
    A: Object.assign({}, c.B, { arms: { ua: 70, fa: 178, palm: 'neu', pin: 1 } }), B: Object.assign({}, c.A, { arms: { ua: 70, fa: 80, palm: 'neu', pin: 1 } }) }; } });
  eachArm('pulldownUnder', function (a, f) { a.gw = 0.24; a.palm = 'sup'; if (f === 'A') a.relC = [0.1, 0.55]; return a; });
  variant('pulldownOneArm', 'pulldown', { side: 'R', load: 'cableR', towerPos: [0.68, 0], anchor: [0.2, 2.42, 0.18],
    A: { armsR: { relC: [0.12, 0.54], gw: 0.2, pole: [0, -1, 0.6], palm: 'neu' }, armsL: { rel: [0.2, -0.36, 0.0], hand: 'flat', flatDir: [1, -0.3, 0] }, arms: null },
    B: { armsR: { relC: [0.17, 0.02], gw: 0.21, pole: [0, -1, 0.6], palm: 'neu' }, armsL: { rel: [0.2, -0.36, 0.0], hand: 'flat', flatDir: [1, -0.3, 0] }, arms: null } });
  // Jalón con brazos rectos (y pullover en polea): brazos estirados de arriba a los muslos
  variant('straightArmPulldown', 'pushdown', { p: ['lats'], s: ['triceps', 'deltsR'], handleW: 0.6,
    A: { hip: [-0.08, 0.95], torso: 22, legs: FEET, arms: { relC: [0.42, 0.3], gw: 0.25, palm: 'pro', straight: 1 } },
    B: { hip: [-0.08, 0.95], torso: 22, legs: FEET, arms: { relC: [0.3, -0.45], gw: 0.22, palm: 'pro', straight: 1 } } });
  // Ski ergómetro: tirón doble desde arriba con flexión de cadera y rodillas
  (function () {
    var up = { hip: [0, 0.97], torso: -2, legs: { ik: [0.0, ANK], fw: 0.14 }, arms: { relC: [0.28, 0.36], gw: 0.17, palm: 'neu', straight: 0.9 } };
    var dn = { hip: [-0.18, 0.82], torso: 42, head: -12, legs: { ik: [0.0, ANK], fw: 0.14 }, arms: { relC: [0.15, -0.44], gw: 0.23, palm: 'neu' } }; // asas por fuera de los muslos
    variant('skiErg', 'pushdown', { p: ['lats', 'triceps', 'abs'], s: ['deltsR', 'quads', 'glutes'], load: 'twinCable', twinPos: [[0.62, -0.32], [0.62, 0.32]], pulleyY: 2.05, stack: true, A: null, B: null, period: 1400, cam: { az: 40 },
      keys: [[0, up], [0.38, dn], [0.5, dn], [1, up]] });
  })();
  // Dominadas: agarre neutro, supinas (chin-up) y colgarse de la barra
  variant('deadHang', 'pullup', { p: ['forearms'], s: ['lats', 'deltsR'], A: { hip: [-0.03, 1.3], arms: { ik: [0.0, 2.22], gw: 0.4, palm: 'pro', straight: 1 } }, B: { hip: [-0.03, 1.315], torso: 0, head: 0, arms: { ik: [0.0, 2.22], gw: 0.4, palm: 'pro', straight: 1 } } }); // cuelga con los brazos estirados
  // Remo sentado a una mano y remo en máquina con pecho apoyado
  variant('seatedRowOneArm', 'seatedRow', { side: 'R', load: 'cableR', anchor: [0.95, 0.5, 0.12],
    A: { armsR: { ik: [0.2, 0.8, 0.12], pole: [-1, -0.5, 0.2], palm: 'neu' }, armsL: { rel: [0.32, -0.3, 0.02], hand: 'flat', flatDir: [1, -0.3, 0] }, arms: null, twist: -10 },
    B: { armsR: { ik: [-0.22, 0.76, 0.17], pole: [-1, -0.5, 0.2], palm: 'neu' }, armsL: { rel: [0.32, -0.3, 0.02], hand: 'flat', flatDir: [1, -0.3, 0] }, arms: null, twist: 12 } });
  variant('seatedRowMachine', 'seatedRow', { load: 'grips', stack: true, scene: ['chestPad'], machinePos: [0.75, -0.55, 0], s: ['deltsR', 'biceps'], cam: { az: 40 },
    A: { hip: [-0.05, 0.52], torso: 6, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.52, -0.1], gw: 0.19, palm: 'neu', pole: [-1, -0.45, 0.2] } },
    B: { hip: [-0.05, 0.52], torso: 6, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.155, -0.25], gw: 0.19, palm: 'neu', pole: [-1, -0.45, 0.2] } } }); // final: manos junto a las costillas bajas, codos atrás
  // ---------------- Bisagra de cadera ----------------
  // Sumo: piernas muy abiertas con las puntas hacia fuera, agarre por dentro de las rodillas, tronco más vertical
  (function () {
    var k = hingeKeys([[-0.22, 0.5, 55, 0.225], [-0.18, 0.62, 48, 0.39], [-0.12, 0.78, 35, 0.6], [-0.06, 0.88, 18, 0.74], [-0.02, 0.94, 3, 0.8]], 0.07);
    k.forEach(function (q) { q[1] = cloneP(q[1]); q[1].legs = { ik: [-0.04, ANK], fw: 0.34, toe: 32 }; q[1].arms.gw = 0.17; });
    variant('sumoDeadlift', 'deadlift', { p: ['glutes', 'quads', 'adductors'], s: ['hams', 'lowback', 'traps', 'forearms'], keys: k, thumb: 0.05 });
  })();
  // Rack pull: la barra arranca desde los pines a la altura de las rodillas
  variant('rackPull', 'deadlift', { scene: ['rackPins'], pinY: 0.536, p: ['glutes', 'lowback', 'traps'], s: ['hams', 'forearms'], thumb: 0.05,
    keys: hingeKeys([[-0.31, 0.87, 66, 0.53], [-0.29, 0.92, 58, 0.62], [-0.27, 0.98, 56, 0.7], [-0.11, 0.98, 27, 0.82], [-0.02, 0.97, 2, 0.83]], 0.082) });
  // Peso muerto piernas rígidas: rodillas casi estiradas, la barra baja hacia los pies
  variant('stiffLeg', 'rdl', { keys: hingeKeys([[-0.02, 0.97, 2, 0.83], [-0.13, 0.95, 35, 0.77], [-0.2, 0.94, 60, 0.645], [-0.25, 0.93, 80, 0.505]], 0.085) });
  // Barra hexagonal: manos a los costados con agarre neutro, más flexión de rodillas y tronco más vertical
  (function () {
    function pose(h, t) { var b = { hip: h, torso: t, head: -t * 0.3, legs: { ik: [-0.045, ANK], fw: 0.13 } }; /* pies algo atrás: la barra no roza las espinillas */ var s0 = shoAt(b); return Object.assign(b, { arms: { ik: [s0.x, s0.y - REACH + 0.006], gw: 0.29, palm: 'neu', pole: [-1, 0.2, 0.6] } }); }
    var p0 = pose([-0.19, 0.5], 42), p1 = pose([-0.14, 0.68], 30), p2 = pose([-0.06, 0.88], 14), p3 = pose([0, 0.97], 1);
    variant('trapBarDeadlift', 'deadlift', { load: 'hexbar', p: ['quads', 'glutes'], s: ['hams', 'lowback', 'traps', 'forearms', 'adductors'], thumb: 0.05,
      keys: [[0, p0], [0.06, p0], [0.22, p1], [0.36, p2], [0.5, p3], [0.6, p3], [0.74, p2], [0.86, p1], [0.96, p0], [1, p0]] });
  })();
  // Cargada de potencia: tirón desde el suelo, extensión explosiva, recepción con la barra en los hombros
  (function () {
    var ft = { ik: [-0.04, ANK], fw: 0.13 };
    function hp(h, t, bar, extra) { return Object.assign({ hip: h, torso: t, head: -t * 0.3, legs: ft, arms: { ik: bar, gw: 0.25, palm: 'pro' } }, extra || {}); }
    var P0 = hp([-0.34, 0.635], 74, [0.082, 0.225]), P1 = hp([-0.33, 0.84], 74, [0.1, 0.45]), P2 = hp([-0.14, 0.95], 22, [0.125, 0.83]); /* la barra pasa pegada por delante de rodillas y muslos (antes los atravesaba y el horneado la apartaba 10-14 cm) */
    var P3 = hp([0.0, 1.0], -4, [0.11, 0.93], { shr: 0.05 }); P3.arms.pole = [0, 1, 0.8]; // mismo polo que el tirón alto: el codo no da la vuelta al doblarse
    var b4 = { hip: [-0.04, 0.94], torso: 4, legs: ft }, P4 = Object.assign({}, b4, { arms: { ik: relIk(b4, [0.16, 0.03]), gw: 0.27, palm: 'pro', pole: [0, 1, 0.8] } });
    var b5 = { hip: [-0.12, 0.84], torso: 10, head: -8, legs: ft }, P5 = Object.assign({}, b5, { arms: { ik: relIk(b5, [0.1, 0.11]), gw: 0.3, palm: 'pro', wrist: -80, wristIk: 1, pole: [0.5,-0.6,1] } }); /* rack: codos altos y por delante */
    var bT = { hip: [-0.08, 0.9], torso: 7, legs: ft }, PT = Object.assign({}, bT, { arms: { ik: relIk(bT, [0.24,0.03]), gw: 0.27, palm: 'pro', wrist: -40, wristIk: 1, pole: [0.5,-0.2,1] } }); // giro de codos: pasan por delante antes del rack (sin saltos de antebrazo)
    var b6 = { hip: STAND, torso: 2, head: -8, legs: ft }, P6 = Object.assign({}, b6, { arms: { ik: relIk(b6, [0.1, 0.09]), gw: 0.29, palm: 'pro', wrist: -80, wristIk: 1, pole: [1,-0.3,0] } });
    var bm = { hip: [-0.04, 0.96], torso: 6, head: -4, legs: ft }, PM = Object.assign({}, bm, { arms: { ik: relIk(bm, [0.26, -0.14]), gw: 0.28, palm: 'pro', wrist: -20, wristIk: 1, pole: [0.8,-0.8,0.6] } }); // al bajar del rack el codo vuelve por fuera, sin latigazo
    variant('powerClean', 'deadlift', { cam: { az: 48, el: 8 }, p: ['glutes', 'quads', 'traps'], s: ['hams', 'deltsF', 'calves', 'lowback'], bakeBar: true, thumb: 0.5,
      keys: [[0, P0], [0.06, P0], [0.18, P1], [0.24, P2], [0.28, P3], [0.385, P4], [0.415, PT], [0.45, P5], [0.5, P6], [0.6, P6], [0.66, PM], [0.72, P2], [0.86, P1], [0.96, P0], [1, P0]] });
  })();
  // Peso muerto a una pierna: apoyo en la izquierda, la derecha se estira hacia atrás; mancuerna en la mano derecha
  variant('singleLegRdl', 'rdl', { side: 'L', load: 'handR', p: ['glutes', 'hams'], s: ['adductors', 'lowback'], keys: null, cam: { az: 25 },
    A: { hip: [0, 0.97], torso: 2, legsL: { ik: [0.0, ANK], fw: 0.1 }, legsR: { th: -3, sh: -7, fw: 0.1, foot: 10 }, armsR: { rel: [0.04, HANG, 0.03], palm: 'pro' }, armsL: { rel: [0.02, HANG, 0.05], palm: 'neu' } },
    B: { hip: [-0.1, 0.9], torso: 78, head: -25, legsL: { ik: [0.0, ANK], fw: 0.1 }, legsR: { th: -78, sh: -82, fw: 0.1, foot: 80 }, armsR: { rel: [0.03, HANG, 0.03], palm: 'pro' }, armsL: { rel: [0.02, HANG, 0.05], palm: 'neu' } } });
  // Hiperextensiones con disco abrazado al pecho
  variant('hyperextWeighted', 'hyperext', { load: 'plate', plateAtHands: 'grip' }); // disco en la nuca, agarrado por los lados: se ve desde arriba
  eachArm('hyperextWeighted', function (a) { a.relC = [0.22, -0.06]; a.gw = 0.15; a.palm = 'neu'; a.pole = [-0.3, -1, 0.8]; return a; }); // abrazado contra el pecho
  // Superman: boca abajo en el suelo; se elevan a la vez el pecho, los brazos y las piernas
  variant('superman', 'hyperext', { scene: ['mat'], cam: { az: 30, y: 0.25 },
    A: { hip: [0, 0.165], torso: 89, head: -14, legs: { th: -90, sh: -90, fw: 0.1, foot: 72 }, arms: { ua: 90, fa: 90, palm: [0, -1, 0], gw: 0.25 } },
    B: { hip: [0, 0.165], torso: 76, head: -18, legs: { th: -101, sh: -101, fw: 0.1, foot: 72 }, arms: { ua: 104, fa: 104, palm: [0, -1, 0], gw: 0.25 } } });

  // lote variants_b4.js

  // ---------------- Piernas: sentadillas ----------------
  var HANGD = { rel: [0.02, HANG, 0.09], palm: 'neu' };
  // Con peso corporal: brazos extendidos al frente para equilibrar
  variant('squatBW', 'squat', { load: 'none', scene: [], smith: false,
    A: { arms: { rel: [0.5, -0.03, 0], palm: 'pro', straight: 1 } }, B: { arms: { rel: [0.5, -0.03, 0], palm: 'pro', straight: 1 } } });
  // Con mancuernas: las mancuernas cuelgan a los costados
  variant('squatDb', 'squat', { load: 'hands', scene: [], smith: false, A: { arms: HANGD }, B: { arms: HANGD } });
  // En caja: se sienta atrás sobre la caja con las tibias casi verticales
  variant('boxSquat', 'squat', { boxes: [[-0.31, 0.44, 0, 0.36, 0.36]],
    A: { legs: { ik: [0.02, ANK], fw: 0.2, toe: 20 } }, B: { hip: [-0.27, 0.555], torso: 32, legs: { ik: [0.02, ANK], fw: 0.2, toe: 20 } } });
  // Con salto: bajada, salto explosivo con los brazos y aterrizaje amortiguado
  (function () {
    var lg = function (y, f) { return { ik: [0.02, y], fw: 0.15, toe: 12, foot: f }; };
    var S = { hip: STAND, torso: 2, legs: lg(ANK, 0), arms: { rel: [0.02, HANG, 0.08], palm: 'neu' } };
    var D = { hip: [-0.2, 0.6], torso: 32, head: -10, legs: lg(ANK, 0), arms: { rel: [-0.08, -0.5, 0.08], palm: 'neu' } };
    var J = { hip: [0.0, 1.24], torso: -2, legs: lg(ANK + 0.27, 40), arms: { rel: [0.3, 0.02, 0.1], palm: 'neu' } };
    var L = { hip: [-0.12, 0.76], torso: 18, legs: lg(ANK, 0), arms: { rel: [0.12, -0.42, 0.08], palm: 'neu' } };
    variant('jumpSquat', 'squat', { load: 'none', scene: [], smith: false, A: null, B: null, p: ['quads', 'glutes'], s: ['calves', 'hams'], thumb: 0.32,
      keys: [[0, S], [0.26, D], [0.44, J], [0.6, L], [0.8, S], [1, S]] });
  })();
  // En pared: espalda apoyada, muslos paralelos al suelo (isométrico)
  variant('wallSit', 'squat', { load: 'none', scene: [], smith: false, boxes: [[-0.285, 1.7, 0, 0.08, 0.9, 1.7, 1]], cam: { az: 40 },
    A: { hip: [-0.1, 0.5], torso: 0, legs: { ik: [0.36, ANK], fw: 0.15 }, arms: { rel: [0.46, -0.04, 0], palm: 'neu', hand: 'relax', straight: 1 } },
    B: { hip: [-0.1, 0.505], torso: 0, legs: { ik: [0.36, ANK], fw: 0.15 }, arms: { rel: [0.46, -0.03, 0], palm: 'neu', hand: 'relax', straight: 1 } } });
  // Pistol: sentadilla a una pierna (izquierda) con la otra extendida al frente
  variant('pistol', 'squat', { side: 'L', load: 'none', scene: [], smith: false, p: ['quads', 'glutes'], s: ['adductors', 'soleus'], cam: { az: 50 },
    A: { hip: [0, 0.97], torso: 2, legs: null, legsL: { ik: [0.0, ANK], fw: 0.1 }, legsR: { ik: [0.39, 0.175], fw: 0.17, foot: -10 }, arms: { rel: [0.45, -0.05, 0], palm: 'pro', straight: 1 } },
    B: { hip: [-0.22, 0.43], torso: 38, head: -10, legs: null, legsL: { ik: [0.02, ANK], fw: 0.1 }, legsR: { ik: [0.63, 0.39], fw: 0.17, foot: -15 }, arms: { rel: [0.5, 0.06, 0], palm: 'pro', straight: 1 } } });
  // Sissy: rodillas muy adelante sobre la punta de los pies, cadera extendida e inclinación hacia atrás
  variant('sissySquat', 'squat', { load: 'none', scene: [], smith: false, p: ['quads'], s: ['abs', 'hipFlex'], cam: { az: 70 },
    A: { hip: STAND, torso: 0, legs: { ball: [0.13, 0.0], foot: 0, fw: 0.12 }, arms: { rel: [0.35, -0.12, 0.05], palm: 'neu', straight: 1 } },
    B: { hip: [0.18, 0.62], torso: -36, head: 14, legs: { ball: [0.13, 0.0], foot: 44, fw: 0.12 }, arms: { rel: [0.4, -0.05, 0.05], palm: 'neu', straight: 1 } } });
  // Hack: espalda contra el respaldo inclinado que baja con el cuerpo; pies en la plataforma
  (function () {
    function hk(t, d0, rl) {
      var up = V(Math.sin(rad(t)), Math.cos(rad(t)), 0), a = V(-0.26, t < -30 ? 0.98 : 0.95, 0), b = a.clone().sub(up.clone().multiplyScalar(d0));
      var base = { torso: t, head: -t * 0.55, legs: { ik: [0.2, (t < -30 ? 0.06 : 0.1) + ANK + (t < -30 ? 0.012 : 0)], fw: 0.16, toe: 15, foot: t < -30 ? -20 : 0 }, arms: { rel: rl, palm: 'neu' } };
      return { A: Object.assign({ hip: [a.x, a.y] }, cloneP(base)), B: Object.assign({ hip: [b.x, b.y] }, cloneP(base)) };
    }
    var h1 = hk(-38, 0.4, [0.25, -0.04, 0.07]), h2 = hk(-26, 0.42, [0.2, -0.04, 0.07]);
    variant('hackSquat', 'squat', { load: 'none', stack: false, scene: [], smith: false, backPad: true, yoke: { grips: true }, hackSled: { at: [0.2, 0.06], tilt: 20 }, machinePos: null, boxes: null, p: ['quads', 'glutes'], s: ['adductors', 'soleus'], A: h1.A, B: h1.B, cam: { az: 38, dist: 1.15, y: 0.85 } });
    variant('pendulumSquat', 'hackSquat', { liftAt: 0, cam: { az: 40 }, yoke: { pivot: 'auto', grips: true }, stack: true, hackSled: false, boxes: [[0.24, 0.1, 0, 0.5, 0.62, 0.08, 1]], machinePos: [-0.75, -0.6, 0], A: h2.A, B: h2.B });
  })();
  // Salto al cajón: contramovimiento, salto, aterrizaje amortiguado sobre la caja y bajada
  (function () {
    var lg = function (x, y) { return { ik: [x, y], fw: 0.14, foot: 0 }; };
    var S = { hip: [0, 0.97], torso: 2, legs: lg(0.02, ANK), arms: { rel: [0.02, HANG, 0.08], palm: 'neu' } };
    var C = { hip: [-0.16, 0.72], torso: 30, head: -10, legs: lg(0.02, ANK), arms: { rel: [-0.09, -0.49, 0.08], palm: 'neu' } };
    var Air = { hip: [0.28, 1.34], torso: 14, legs: lg(0.36, 0.8), arms: { rel: [0.2, -0.15, 0.1], palm: 'neu' } };
    var Ld = { hip: [0.45, 1.1], torso: 28, legs: lg(0.62, 0.5 + ANK), arms: { rel: [0.25, -0.35, 0.08], palm: 'neu' } };
    var T2 = { hip: [0.6, 1.47], torso: 2, legs: lg(0.62, 0.5 + ANK), arms: { rel: [0.02, HANG, 0.08], palm: 'neu' } };
    var B1 = { hip: [0.28, 1.34], torso: 4, legs: lg(0.27, 0.6), arms: { rel: [0.05, -0.45, 0.1], palm: 'neu' } };
    variant('boxJump', 'squat', { load: 'none', scene: [], smith: false, p: ['quads', 'glutes'], s: ['calves', 'hams'], boxes: [[0.64, 0.5, 0, 0.5, 0.6]], A: null, B: null, thumb: 0.36, cam: { az: 70 },
      keys: [[0, S], [0.12, S], [0.24, C], [0.36, Air], [0.46, Ld], [0.58, T2], [0.7, T2], [0.84, B1], [0.94, S], [1, S]] });
  })();
  // Zercher: la barra apoyada en el pliegue de los codos, manos juntas delante del pecho
  variant('zercher', 'squat', { load: 'zercher', scene: [], smith: false, p: ['quads', 'glutes'], s: ['abs', 'traps', 'biceps'],
    A: { arms: { relC: [0.26, 0.04], gw: 0.06, palm: 'sup', pole: [0.6,-1,0] } }, B: { arms: { relC: [0.26, 0.04], gw: 0.06, palm: 'sup', pole: [0.6,-1,0] } } });
  // Sentadilla frontal: barra apoyada delante de los hombros con los codos altos; tronco más vertical
  var RACK = { relC: [0.1, 0.09], gw: 0.29, palm: 'pro', wrist: -80, wristIk: 1, pole: [1,-0.3,0] }, RACKB = Object.assign({}, RACK, { relC: [0.1, 0.14] }); // rack frontal: barra sobre la clavícula y codos adelantados; con las manos algo más abiertas que los hombros el codo cabe sin alejar la barra (antes quedaba 28 cm delante, ante la boca)
  variant('frontSquatBar', 'frontSquat', { load: 'bar', s: ['glutes', 'adductors', 'abs'],
    A: { hip: STAND, torso: 2, arms: RACK }, B: { hip: [-0.15, 0.5], torso: 22, head: -8, arms: RACKB } });
  // Thruster: sentadilla frontal y, al subir, la barra sigue hasta arriba en un solo movimiento
  (function () {
    var lg = { ik: [0.02, ANK], fw: 0.16, toe: 15 };
    var R = { hip: STAND, torso: 2, legs: lg, arms: RACK }, Q = { hip: [-0.15, 0.5], torso: 22, head: -8, legs: lg, arms: RACKB };
    var U = { hip: [-0.05, 0.86], torso: 8, legs: lg, arms: { relC: [0.19, 0.12], gw: 0.25, palm: 'pro', pole: [1, 0.25, 0.6] } };
    var P = { hip: STAND, torso: 0, legs: lg, arms: { relC: [0.035, 0.51], gw: 0.25, palm: 'pro', pole: [0.4, -1, 0.5] } };
    variant('thruster', 'frontSquat', { load: 'bar', A: null, B: null, bakeBar: true, p: ['quads', 'deltsF'], s: ['glutes', 'triceps', 'deltsS'], thumb: 0.5,
      keys: [[0, R], [0.08, R], [0.28, Q], [0.36, Q], [0.48, U], [0.58, P], [0.68, P], [0.86, R], [1, R]] });
  })();
  // Wall ball: sentadilla con el balón al pecho y lanzamiento hacia arriba al subir
  (function () {
    var lg = { ik: [0.02, ANK], fw: 0.16, toe: 15 };
    var R = { hip: STAND, torso: 2, legs: lg, arms: { relC: [0.31, -0.06], gw: 0.13, palm: 'neu', pole: [1, -1, 0.5] } };
    var Q = { hip: [-0.18, 0.52], torso: 24, head: -8, legs: lg, arms: { relC: [0.32, -0.04], gw: 0.13, palm: 'neu', pole: [1, -1, 0.5] } };
    var T3 = { hip: STAND, torso: -2, legs: lg, arms: { relC: [0.24, 0.525], gw: 0.13, palm: 'neu', pole: [1, -1, 0.5] } };
    var Cc = { hip: STAND, torso: 0, legs: lg, arms: { relC: [0.32, 0.25], gw: 0.13, palm: 'neu', pole: [1, -1, 0.5] } };
    variant('wallBall', 'frontSquat', { load: 'medball', flight: [0.46, 0.8, 0.75, 0.45], boxes: [[0.97, 3, 0, 0.06, 1.1, 3, 1], [0.935, 2.85, 0, 0.02, 0.4, 0.4, 2]], /* pared y diana */ A: null, B: null, p: ['quads', 'glutes', 'deltsF'], s: ['triceps', 'abs'], thumb: 0.3,
      keys: [[0, R], [0.18, Q], [0.26, Q], [0.38, R], [0.42, Object.assign({}, Cc, { arms: Object.assign({}, Cc.arms, { relC: [0.37, 0.24] }) })] /* el balón sube por delante de la cara */, [0.46, T3], [0.8, T3], [0.86, Cc], [1, R]] });
  })();

  // ---------------- Piernas: zancadas y subidas ----------------
  // Búlgara: pie trasero apoyado en un banco; trabaja sobre todo la pierna delantera (derecha)
  (function () {
    var rear = { ik: [-0.6, 0.51], fw: 0.07, foot: 150, pole: [0, -1, 0] }, front = { ik: [0.32, ANK], fw: 0.1 }; // pie delantero al alcance: antes la pierna no llegaba arriba y el pie flotaba
    var top = { hip: [-0.07, 0.88], torso: 4, legsL: rear, legsR: front }, bot = { hip: [-0.14, 0.6], torso: 12, legsL: rear, legsR: front };
    variant('bulgarian', 'lunge', { keys: null, load: 'hands', boxes: [[-0.77, 0.45, -0.1, 0.32, 0.5]], p: ['quads', 'glutes'], s: ['adductors', 'soleus'],
      A: Object.assign({ arms: HANGD }, top), B: Object.assign({ arms: HANGD }, bot) });
    variant('bulgarianBar', 'bulgarian', { load: 'back', A: { arms: { bar: 'back' } }, B: { arms: { bar: 'back' } } });
  })();
  // Zancadas con barra (y en Smith): la barra en la espalda en vez de mancuerna
  variant('lungeBar', 'lunge', { load: 'back' });
  P.lungeBar.keys.forEach(function (q) { q[1] = cloneP(q[1]); q[1].arms = { bar: 'back' }; });
  // Zancada alterna (caminando): primero adelanta la derecha y luego la izquierda
  (function () {
    var hold = HANGD;
    function st(lx, rx, ly, ry, lf, rf, hip, tor) { return { hip: hip, torso: tor || 0, legsL: { ball: [lx, ly], foot: lf }, legsR: { ball: [rx, ry], foot: rf }, arms: hold }; }
    var stand = st(0.13, 0.13, 0, 0, 0, 0, [0, 0.97]);
    var rLift = st(0.13, 0.42, 0, 0.2, 0, 0, [0.11, 0.945]), rPlant = st(0.13, 0.91, 0.012, 0, 30, 0, [0.34, 0.855]), rBot = st(0.13, 0.91, 0.016, 0, 55, 0, [0.35, 0.5], 5);
    var lLift = st(0.42, 0.13, 0.2, 0, 0, 0, [0.11, 0.945]), lPlant = st(0.91, 0.13, 0, 0.012, 0, 30, [0.34, 0.855]), lBot = st(0.91, 0.13, 0, 0.016, 0, 55, [0.35, 0.5], 5);
    variant('lungeAlt', 'lunge', { side: null, load: 'hands', thumb: 0.24,
      keys: [[0, stand], [0.06, rLift], [0.13, rPlant], [0.22, rBot], [0.31, rPlant], [0.38, rLift], [0.46, stand], [0.52, stand], [0.58, lLift], [0.65, lPlant], [0.74, lBot], [0.83, lPlant], [0.9, lLift], [0.98, stand], [1, stand]] });
  })();
  // Zancada hacia atrás: la pierna izquierda da el paso atrás; trabaja la delantera (derecha)
  (function () {
    function st(lx, ly, lf, hip, tor) { return { hip: hip, torso: tor || 0, legsL: { ball: [lx, ly], foot: lf }, legsR: { ball: [0.13, 0], foot: 0 }, arms: HANGD }; }
    var stand = st(0.13, 0, 0, [0, 0.97]), lift = st(-0.12, 0.2, 10, [-0.05, 0.96]), plant = st(-0.6, 0.012, 38, [-0.18, 0.9], 4), bot = st(-0.6, 0.016, 58, [-0.2, 0.52], 8);
    variant('reverseLunge', 'lunge', { load: 'hands', keys: [[0, stand], [0.08, stand], [0.18, lift], [0.3, plant], [0.46, bot], [0.54, bot], [0.7, plant], [0.82, lift], [0.94, stand], [1, stand]] });
  })();
  // Zancada lateral: paso al costado con la derecha y la cadera atrás sobre esa pierna; la izquierda queda estirada
  (function () {
    var arms = { relC: [0.25, -0.03], gw: 0.045, palm: [0, 0.6, -1], pole: [0, -1, 0.5] };
    function st(rz, hip, tor) { return { hip: hip, torso: tor || 0, legsL: { ik: [0.0, ANK, 0.11], fw: 0.11 }, legsR: { ik: [0.04, ANK, rz], fw: 0.11, toe: 18 }, arms: arms }; }
    var stand = st(0.11, [0, 0.97, 0]), step = st(1.0, [-0.02, 0.9, 0.24]), bot = st(1.0, [-0.2, 0.6, 0.7], 32);
    variant('lateralLunge', 'lunge', { load: 'goblet', p: ['quads', 'glutes', 'adductors'], s: ['hams'], cam: { az: 80 },
      keys: [[0, stand], [0.1, stand], [0.24, step], [0.42, bot], [0.52, bot], [0.7, step], [0.86, stand], [1, stand]] });
  })();
  // Step-up: sube al cajón con la derecha, junta la izquierda y baja
  (function () {
    var H = 0.42;
    function st(lx, ly, rx, ry, hip, tor) { return { hip: hip, torso: tor || 0, legsL: { ik: [lx, ly], fw: 0.11, foot: 0 }, legsR: { ik: [rx, ry], fw: 0.11, foot: 0 }, arms: HANGD }; }
    var S = st(0.0, ANK, 0.0, ANK, [0, 0.97]), R1 = st(0.0, ANK, 0.42, H + ANK, [0.05, 0.95], 8), U = st(-0.06, ANK + 0.1, 0.42, H + ANK, [0.36, 1.32], 6);
    var T4 = st(0.42, H + ANK, 0.42, H + ANK, [0.42, H + 0.97]), D1 = st(0.0, ANK, 0.42, H + ANK, [0.16, 1.12], 10);
    var R0 = st(0.0, ANK, 0.08, H + ANK + 0.04, [0.02, 0.96], 4), L1 = st(0.28, H + ANK + 0.05, 0.42, H + ANK, [0.4, H + 0.93], 4), L2 = st(0.06, H + ANK + 0.03, 0.42, H + ANK, [0.33, 1.27], 9);
    variant('stepUp', 'lunge', { load: 'hands', boxes: [[0.46, H, 0, 0.42, 0.6]], p: ['glutes', 'quads'], s: ['adductors', 'soleus'], cam: { az: 60 },
      keys: [[0, S], [0.05, R0], [0.12, R1], [0.26, U], [0.36, T4], [0.42, T4], [0.47, L1], [0.53, L2], [0.62, D1], [0.72, R1], [0.8, R0], [0.9, S], [1, S]] });
  })();

  // ---------------- Piernas: máquinas ----------------
  // Prensa a una pierna: empuja la derecha; la izquierda descansa en el suelo
  variant('legPressSingle', 'legPress', { side: 'R', A: { legs: null, legsR: P.legPress.A.legs, legsL: { ik: [0.02, ANK], fw: 0.2 } }, B: { legs: null, legsR: P.legPress.B.legs, legsL: { ik: [0.02, ANK], fw: 0.2 } } });
  // Prensa horizontal: sentado, empuja la plataforma en horizontal
  variant('legPressHoriz', 'legPress', { scene: ['seatBack'], sled: true, cam: { az: 30 },
    A: { hip: [-0.32, 0.52], torso: -18, legs: { ik: [0.2, 0.62], fw: 0.15, foot: -90, pole: [0, 1, 0.3] }, arms: { ik: [-0.22, 0.48], gw: 0.3, palm: 'neu' } },
    B: { hip: [-0.32, 0.52], torso: -18, legs: { ik: [0.62, 0.62], fw: 0.15, foot: -90, pole: [0, 1, 0.3] }, arms: { ik: [-0.22, 0.48], gw: 0.3, palm: 'neu' } } });
  // Extensión de cuádriceps a una pierna (derecha)
  variant('legExtSingle', 'legExt', { side: 'R', A: { legs: null, legsL: { th: 90, sh: 6, footRel: 0 }, legsR: { th: 90, sh: 6, footRel: 0 } }, B: { legs: null, legsL: { th: 90, sh: 6, footRel: 0 }, legsR: { th: 90, sh: 86, footRel: 0 } } });
  // Curl nórdico: de rodillas con los tobillos sujetos; el cuerpo recto baja lento hacia delante y vuelve
  (function () {
    function nd(a, arms) { var kx = 0, ky = 0.1; return { hip: [kx + TH * Math.sin(rad(a)), ky + TH * Math.cos(rad(a))], torso: a, head: -a * 0.2, legs: { th: -a, sh: -90, fw: 0.11, foot: 90 }, arms: arms }; }
    var ch = { relC: [0.22, -0.06], gw: 0.12, palm: 'neu', pole: [0, -1, 0.5] }, rc = { relC: [0.42, 0.22], gw: 0.2, palm: 'pro', pole: [0, -1, 0.5] };
    variant('nordic', 'legCurl', { load: 'none', stack: false, scene: ['mat'], machinePos: null, boxes: [[-0.45, 0.255, 0, 0.1, 0.5, 0.07, 1], [-0.45, 0.185, -0.22, 0.05, 0.05, 0.185, 1], [-0.45, 0.185, 0.22, 0.05, 0.05, 0.185, 1], [-0.3, 0.02, 0, 0.6, 0.56, 0.02, 1]] /* taco sobre dos postes y base en el suelo */, A: null, B: null, cam: { az: 30, y: 0.4 },
      keys: [[0, nd(4, ch)], [0.1, nd(4, ch)], [0.55, nd(58, ch)], [0.64, nd(68, rc)], [0.74, nd(46, rc)], [0.9, nd(8, ch)], [1, nd(4, ch)]] });
  })();
  // Curl femoral de pie: una pierna (derecha), el talón sube hacia el glúteo contra el rodillo
  variant('legCurlStanding', 'legCurl', { side: 'R', scene: [], roller: 'back', machinePos: [0.6, -0.6, 0], cam: { az: 40 }, boxes: [[0.4, 1.248, 0, 0.035, 0.66, 0.035, 1], [0.4, 1.248, -0.33, 0.05, 0.05, 0, 1], [0.4, 1.248, 0.33, 0.05, 0.05, 0, 1]],
    A: { hip: STAND, torso: 8, head: 0, legs: null, legsL: { ik: [0.0, ANK], fw: 0.11 }, legsR: { th: 3, sh: 3, fw: 0.11, footRel: 5 }, arms: { relC: [0.36, -0.06], gw: 0.2, palm: 'pro', pole: [0, -1, 0.5] } },
    B: { hip: STAND, torso: 8, head: 0, legs: null, legsL: { ik: [0.0, ANK], fw: 0.11 }, legsR: { th: 10, sh: -100, fw: 0.11, footRel: 5 }, arms: { relC: [0.36, -0.06], gw: 0.2, palm: 'pro', pole: [0, -1, 0.5] } } });
  // Curl femoral sentado: piernas estiradas sobre el rodillo y flexión de rodillas hacia abajo
  variant('legCurlSeated', 'legCurl', { boxes: [[0.24, 0.735, 0, 0.12, 0.42, 0.07], [0.24, 0.7, 0.19, 0.035, 0.035, 0, 1], [0.24, 0.7, -0.19, 0.035, 0.035, 0, 1]], /* almohadilla que sujeta los muslos */ scene: ['seatBack'], roller: 'back', machinePos: [-0.7, -0.6, 0], cam: { az: 40 },
    A: { hip: [-0.08, 0.56], torso: -10, head: 0, legs: { th: 90, sh: 90, footRel: 10 }, arms: { ik: [0.02, 0.5], gw: 0.27, palm: 'neu' } },
    B: { hip: [-0.08, 0.56], torso: -10, head: 0, legs: { th: 90, sh: -4, footRel: 10 }, arms: { ik: [0.02, 0.5], gw: 0.27, palm: 'neu' } } });

  // ---------------- Glúteo ----------------
  // cuerpo recto inclinado, girando sobre la punta de los pies (bx)
  function trxPlank(t, bx) { var q = t * Math.PI / 180, c = Math.cos(q), s = Math.sin(q); return { hip: [bx - 0.13 * c + 0.0883 * s + 0.878 * s, 0.13 * s + 0.0883 * c + 0.878 * c], torso: t, head: -8, legsL: null, legsR: null, legs: { ball: [bx, 0], foot: t, fw: 0.12 } }; }
  // minibanda: lazo cerrado que rodea los dos muslos por encima de la rodilla (tres vueltas juntas = cinta ancha)
  function thighLoop() {
    return [0.075, 0.09, 0.105].map(function (u) {
      var p = []; for (var i = 0; i <= 14; i++) p.push({ th: i < 7 ? 'L' : 'R', u: u, a: (i < 7 ? i : i - 7) * 30 }); p[14] = p[0]; return p; });
  }
  function bridge(hip, sho) { var up = V(sho[0] - hip[0], sho[1] - hip[1], 0).normalize(); return { hip: hip, torso: Math.atan2(up.x, up.y) * 180 / Math.PI }; }
  (function () {
    var SH0 = [-0.43, 0.12], lo = bridge([-0.03, 0.14], SH0), hi = bridge([0.05, 0.37], SH0);
    var lg = { ik: [0.36, ANK], fw: 0.15 }, flat = { ik: [0.06, 0.05], gw: 0.27, hand: 'flat', flatDir: [1, 0, 0], pole: [0, 0.4, 1] }; // brazos estirados en el suelo junto al cuerpo
    variant('gluteBridgeBar', 'hipThrust', { scene: ['mat'], load: 'hip', A: { hip: lo.hip, torso: lo.torso, legs: lg }, B: { hip: hi.hip, torso: hi.torso, legs: lg } });
    variant('gluteBridge', 'hipThrust', { scene: ['mat'], load: 'none', A: { hip: lo.hip, torso: lo.torso, legs: lg, arms: flat }, B: { hip: hi.hip, torso: hi.torso, legs: lg, arms: flat } });
    var fr = { ik: [0.27, ANK, 0.035], fw: 0.03, pole: [0, 1, 0.75], toe: 45 }, hf = bridge([0.03, 0.29], SH0);
    variant('frogPump', 'hipThrust', { scene: ['mat'], load: 'none', s: ['adductors', 'hams'], A: { hip: lo.hip, torso: lo.torso, legs: fr, arms: flat }, B: { hip: hf.hip, torso: hf.torso, legs: fr, arms: flat } });
    // Puente con fitball: talones sobre el balón; la cadera sube y las rodillas traen el balón hacia el glúteo
    var a1 = [0.72, 0.66], a2 = [0.52, 0.56], b1 = bridge([-0.07, 0.29], [-0.43, 0.12]), b2 = bridge([-0.16, 0.44], [-0.43, 0.155]); // hombro, cadera y rodilla en línea en todo el recorrido
    variant('ballLegCurl', 'hipThrust', { scene: ['mat'], load: 'stabBall', p: ['hams'], s: ['glutes', 'calves'], cam: { az: 30, y: 0.4 },
      A: { hip: b1.hip, torso: b1.torso, head: 24, legs: { ik: a1, fw: 0.1, foot: -58, pole: [0.3, 1, 0.1] }, arms: flat }, B: { hip: b2.hip, torso: b2.torso, head: 46, legs: { ik: a2, fw: 0.1, foot: -55, pole: [0.3, 1, 0.1] }, arms: flat } });
  })();
  // Hip thrust a una pierna: apoyada la derecha; la izquierda flexionada en el aire
  // pierna libre con la rodilla a 90º y fija respecto a la pelvis: el muslo gira lo mismo que el tronco (47º)
  variant('hipThrustSingle', 'hipThrust', { side: 'R', A: { legs: null, legsR: P.hipThrust.A.legs, legsL: { th: 124, sh: 34, fw: 0.15 }, arms: { ik: [-0.06, 0.46], gw: 0.16, palm: 'pro', pole: [-0.3, 1, 0.5] } }, B: { legs: null, legsR: P.hipThrust.B.legs, legsL: { th: 171, sh: 81, fw: 0.15 }, arms: { ik: [-0.06, 0.77], gw: 0.16, palm: 'pro', pole: [-0.3, 1, 0.5] } } });

  // ---------------- Pantorrilla y cadera ----------------
  // Elevación de puntas (tibial): espalda contra la pared, talones en el suelo y las puntas suben
  variant('tibialisRaise', 'calf', { p: ['tibialis'], s: [], load: 'none', stack: false, scene: [], boxes: [[-0.31, 1.8, 0, 0.08, 0.9, 1.8, 1]], cam: { az: 50 },
    A: { hip: [-0.1, 0.94], torso: -6, legs: { ik: [0.25, ANK], fw: 0.12, foot: 0 }, arms: { rel: [-0.02, HANG, 0.08], palm: 'neu' } },
    B: { hip: [-0.1, 0.94], torso: -6, legs: { ik: [0.25, ANK], fw: 0.12, foot: -32 }, arms: { rel: [-0.02, HANG, 0.08], palm: 'neu' } } });
  // Elevación de talones en prensa: rodillas casi estiradas, empuja con la punta de los pies
  variant('calfPress', 'legPress', { p: ['calves'], s: ['soleus'],
    A: { legs: { ball: [0.458, 1.21], foot: -142, fw: 0.15, pole: [-0.4, 1, 0.25] } }, B: { legs: { ball: [0.508, 1.258], foot: -112, fw: 0.15, pole: [-0.4, 1, 0.25] } } });
  // Abducción y aducción en máquina: sentado, las almohadillas en las rodillas
  (function () {
    var b = { hip: [-0.08, 0.55], torso: -6, armsL: null, armsR: null, legsL: null, legsR: null, arms: { ik: [0.02, 0.52], gw: 0.27, palm: 'neu' } };
    var cl = Object.assign({ legs: { ik: [0.37, 0.15, 0.11], fw: 0.1, pole: [1, 0.25, 0.05] } }, b), op = Object.assign({ legs: { ik: [0.29, 0.15, 0.35], fw: 0.1, pole: [0.8, 0.25, 0.6] } }, b);
    variant('abductionMachine', 'abduction', { side: null, load: 'none', fixedGrips: true, stack: true, scene: ['seatBack'], machinePos: [-0.7, -0.6, 0], kneePads: 'out', A: cl, B: op, cam: { az: 60 } });
    variant('adductionMachine', 'abductionMachine', { p: ['adductors'], s: [], kneePads: 'in', A: op, B: cl });
    cam2('abductionMachine', 90, 16); cam2('legCurlSeated', 92, 14); cam2('wallSit', 2, 8); cam2('hackSquat', 95, 12); cam2('pendulumSquat', 95, 12); cam2('tibialisRaise', 80, 8); cam2('legPressHoriz', -70, 30); cam2('legPressSingle', -70, 30); cam2('calfPress', -70, 30); cam2('ballLegCurl', -55, 20); cam2('adductionMachine', 90, 16);
  })();

  // lote variants_b5.js
  // ================= Lote 5: core =================
  (function () {
    var SUP = { hip: [0, 0.145], torso: -90 };
    var SIDEA = { ua: 88, fa: 88, palm: [0, -1, 0] };
    function sup(o) { return Object.assign({}, SUP, o); }
    // Abdominales completos (sit-up): tumbado con rodillas flexionadas, el tronco sube hasta sentarse; flexores de cadera y recto abdominal
    variant('sitUp', 'crunch', { p: ['hipFlex', 'abs'], s: ['obliques', 'quads'], stack: false, machinePos: null, cam: { y: 0.4, az: 30 },
      A: { hip: [0, 0.133], torso: -90, head: 0 }, B: { hip: [0, 0.133], torso: -14, head: 6 } });
    // Abdominales en V (V-up): brazos por detrás de la cabeza y piernas estiradas; suben a la vez hasta tocar las espinillas
    variant('vUp', 'legRaise', { twP: -60, p: ['abs', 'hipFlex'], s: ['obliques', 'quads'],
      A: sup({ legs: { th: 86, sh: 87, footRel: 25 }, arms: { ua: 266, fa: 266, palm: 'neu' } }),
      B: { hip: [0, 0.145], torso: -42, head: 8, legs: { th: 134, sh: 135, footRel: 25 }, arms: { ua: 128, fa: 130, palm: 'neu' } } }); // neutra: la palma fija hacia arriba giraba de golpe al pasar el brazo por la vertical
    // Dead bug: brazos al techo y caderas/rodillas a 90º; baja brazo y pierna contrarios sin despegar la zona lumbar
    (function () {
      var TT = { th: 180, sh: 92, footRel: 10 }, EXT = { th: 102, sh: 102, footRel: 10 }, UP = { ua: 178, fa: 178, palm: [0, 0, 1] }, OV = { ua: 252, fa: 252, palm: [0, 0, 1] };
      var rest = sup({ armsL: UP, armsR: UP, legsL: TT, legsR: TT }), r = sup({ armsL: UP, armsR: OV, legsL: EXT, legsR: TT }), l = sup({ armsL: OV, armsR: UP, legsL: TT, legsR: EXT });
      variant('deadBug', 'legRaise', { twP: 30, p: ['abs'], s: ['obliques', 'hipFlex'], A: null, B: null, thumb: 0.25,
        keys: [[0, rest], [0.06, rest], [0.25, r], [0.32, r], [0.5, rest], [0.56, rest], [0.75, l], [0.82, l], [1, rest]] });
    })();
    // Hollow hold: hombros y piernas despegados del suelo, brazos estirados por detrás de la cabeza (isométrico)
    variant('hollowHold', 'legRaise', { p: ['abs'], s: ['hipFlex', 'obliques', 'quads'],
      A: { hip: [0, 0.145], torso: -77, head: 6, legs: { th: 109, sh: 110, footRel: 25 }, arms: { ua: 248, fa: 250, palm: [0, 1, 0] } },
      B: { hip: [0, 0.145], torso: -75, head: 7, legs: { th: 112, sh: 113, footRel: 25 }, arms: { ua: 247, fa: 249, palm: [0, 1, 0] } } });
    // Crunch bicicleta: hombros despegados, codo hacia la rodilla contraria mientras la otra pierna se estira
    (function () {
      var bent = { th: 206, sh: 118, footRel: 15 }, ext = { th: 116, sh: 117, footRel: 15 }, mid = { th: 160, sh: 116, footRel: 15 };
      var T = { temple: 1, pole: [0.3, 0.2, 1], palm: [0, 0, -1] };
      var lk = { hip: [0, 0.14], torso: -66, head: 10, twist: 34, legsL: bent, legsR: ext, arms: T }, rk = { hip: [0, 0.14], torso: -66, head: 10, twist: -34, legsL: ext, legsR: bent, arms: T };
      var mm = { hip: [0, 0.14], torso: -70, head: 10, twist: 0, legsL: mid, legsR: mid, arms: T };
      variant('bicycleCrunch', 'legRaise', { p: ['obliques', 'abs'], s: ['hipFlex'], A: null, B: null, thumb: 0.0, period: 2000,
        keys: [[0, lk], [0.08, lk], [0.25, mm], [0.42, rk], [0.58, rk], [0.75, mm], [0.92, lk], [1, lk]] });
    })();
    // Giros rusos: sentado con el tronco inclinado atrás y los pies despegados; el balón va de un lado a otro girando el tronco
    (function () {
      var lg = { th: 128, sh: 62, footRel: 20, fw: 0.1 };
      var ar = { relC: [0.31, -0.12], gw: 0.135, palm: 'neu', pole: [0, -1, 0.6] };
      var b = { hip: [0, 0.135], torso: -46, head: 12, legs: lg, arms: ar };
      variant('russianTwist', 'legRaise', { load: 'medball', p: ['obliques'], s: ['abs', 'hipFlex'], cam: { az: 70, y: 0.4 },
        A: Object.assign({ twist: 42 }, b), B: Object.assign({ twist: -42 }, b) });
    })();
    // Crunch inverso: caderas y rodillas a 90º; la pelvis se enrolla y las rodillas van hacia el pecho; los hombros no se mueven
    (function () {
      var sh0 = V(-SPINE, 0.145, 0), hb = V(-0.05, 0.25, 0), up = sh0.clone().sub(hb).normalize();
      variant('reverseCrunch', 'legRaise', { p: ['abs'], s: ['obliques', 'hipFlex'],
        A: sup({ legs: { th: 176, sh: 96, footRel: 15 }, arms: SIDEA }),
        B: { hip: [hb.x, hb.y], torso: Math.atan2(up.x, up.y) * 180 / Math.PI, legs: { th: 214, sh: 128, footRel: 15 }, arms: SIDEA } });
    })();
    // Colgado: rodillas al pecho (rodillas flexionadas) y toes to bar (piernas estiradas hasta la barra)
    variant('hangKnee', 'hangLeg', { s: ['forearms', 'obliques'],
      B: { hip: [0.02, 1.34], torso: -10, legs: { th: 112, sh: 14, footRel: 20 }, arms: { ik: [0.0, 2.22], gw: 0.4, straight: 1, palm: 'pro' } } });
    variant('toesToBar', 'hangLeg', { p: ['abs', 'hipFlex'], s: ['lats', 'forearms', 'obliques'], cam: { az: 40 },
      A: { hip: [-0.02, 1.32], torso: 0, legs: { th: 4, sh: 2, footRel: 20 }, arms: { ik: [0.0, 2.22], gw: 0.44, straight: 1, palm: 'pro' } },
      B: { hip: [0.13, 1.41], torso: -40, head: 14, legs: { th: 183, sh: 183, footRel: 20 }, arms: { ik: [0.0, 2.22], gw: 0.44, straight: 1, palm: 'pro' } } });

    // De rodillas (crunch en polea y rueda): la rodilla apoyada y el muslo inclinado "a" grados hacia delante
    function kneel(kx, a, torso, arms, head) { return { hip: [kx + TH * Math.sin(rad(a)), 0.1 + TH * Math.cos(rad(a))], torso: torso, head: head || 0, legs: { th: -a, sh: -90, fw: 0.12, foot: 90 }, arms: arms }; }
    // Crunch en polea: de rodillas frente a la polea alta, cuerda junto a la cabeza; la cadera quieta y la columna se flexiona (codos hacia los muslos)
    var TR = { temple: 1, pole: [1, -0.5, 0.35], palm: [0, 0, -1] };
    variant('cableCrunch', 'crunch', { p: ['abs'], s: ['obliques'], load: 'facePull', rope: true, stack: true, scene: ['towerFront'], machinePos: null, anchor: [0.72, 2.12, 0], cam: { az: 20, y: 0.6 },
      A: kneel(-0.38, 4, 22, TR, 6), B: kneel(-0.38, 10, 78, TR, 22) });
    // Rueda abdominal: de rodillas, la rueda rueda hacia delante hasta estirar el cuerpo y vuelve; abdomen firme
    (function () {
      var a1 = { ik: [0.14, 0.1], gw: 0.125, straight: 1, palm: 'pro' }, a2 = { ik: [0.86, 0.1], gw: 0.125, straight: 1, palm: 'pro' };
      variant('abWheel', 'crunch', { twP: 30, p: ['abs'], s: ['lats', 'obliques', 'hipFlex', 'deltsF'], load: 'abWheel', stack: false, machinePos: null, scene: ['mat'], cam: { az: 25, y: 0.35 },
        A: kneel(-0.45, 14, 66, a1, -14), B: kneel(-0.45, 60, 81, a2, -6) });
    })();
    // Crunch en máquina: sentado, asas junto a los hombros y almohadilla en el pecho; flexiona el tronco hacia los muslos
    (function () {
      var ar = { relC: [0.17, 0.08], gw: 0.21, palm: 'neu', pole: [0.3, -1, 0.6] }, lg = { ik: [0.42, ANK], fw: 0.14 };
      variant('machineCrunch', 'crunch', { p: ['abs'], s: ['obliques'], load: 'none', stack: true, scene: ['seatBack'], machinePos: [-0.7, -0.6, 0], frontPad: [0.41, 0.205], cam: { az: 55, y: 0.75 },
        A: { hip: [-0.08, 0.56], torso: -4, head: 0, legs: lg, arms: ar }, B: { hip: [-0.08, 0.56], torso: 36, head: 10, legs: lg, arms: ar } });
    })();

    // Plancha lateral: apoyo en el antebrazo derecho con el codo bajo el hombro y el cuerpo recto (todo el cuerpo girado de lado)
    (function () {
      function sp(th, dy) {
        var c = Math.cos(rad(th)), s = Math.sin(rad(th));
        return { hip: [0, 0.97], torso: 0, roll: [th, 0, dy, 0, -90], legs: { ik: [0, ANK], fw: 0.07, foot: -14 },
          armsR: { rel: [FA * 0.98, -c * UA * 0.98, s * UA * 0.98], pole: [0, -c, s], palm: [0, 0, 1] }, armsL: { ua: 6, fa: 6, plane: 'f', palm: 'neu' } };
      }
      variant('sidePlank', 'plank', { side: 'R', p: ['obliques'], s: ['abs', 'gluteMed', 'deltsS'], scene: [], cam: { az: 15, el: 12, y: 0.32 }, A: sp(75.5, 0.1), B: sp(76.2, 0.098) });
    })();
    // Plancha con peso: un disco sobre la parte alta de la espalda
    variant('plankWeighted', 'plank', { backPlate: [0.3, 0.014], cam: { y: 0.3, az: 10, el: 6 }, A: { shr: -0.042 }, B: { shr: -0.042 } });
    // Escaladores: plancha alta con los brazos estirados; las rodillas van al pecho alternando rápido
    (function () {
      var arms = P.pushup.A.arms, back = { ik: [-0.92, 0.207], fw: 0.1, foot: 65, pole: [0.6, -1, 0] }, fr = { ik: [-0.2, 0.23], fw: 0.1, foot: 40, pole: [1, 0.12, 0] };
      var r = { hip: [-0.08, 0.44], torso: 70, legsL: back, legsR: fr, arms: arms }, l = { hip: [-0.08, 0.44], torso: 70, legsL: fr, legsR: back, arms: arms };
      // el cambio de piernas es un pequeño salto: los dos pies despegan al cruzarse
      var sw = { ik: [-0.56, 0.32], fw: 0.1, foot: 50, pole: [1, 0.35, 0] }, m = { hip: [-0.08, 0.45], torso: 70, legsL: sw, legsR: sw, arms: arms };
      variant('mountainClimber', 'pushup', { p: ['abs', 'hipFlex'], s: ['deltsF', 'quads', 'obliques'], A: null, B: null, period: 900, thumb: 0.0,
        keys: [[0, r], [0.25, m], [0.5, l], [0.75, m], [1, r]] });
    })();
  })();
  cam2('sidePlank', 172, 16);
  cam2('machineCrunch', 92, 12);
  // Levantamiento turco: de tumbado a de pie con la pesa rusa siempre vertical sobre el hombro derecho, y vuelta
  (function () {
    var KB = { ua: 180, fa: 180, palm: 'pro' };
    function lh(x, y, z, st, dir) { return { ik: [x, y, z], hand: 'flat', flatDir: dir || [-0.8, 0, 0.6], pole: [0, -1, 0.3], straight: st ? 1 : 0, palm: 'neu' }; }
    function tg(hip, tor, tw, lL, lR, aL, head) { return { hip: hip, torso: tor, twist: tw, head: head || 0, legsL: lL, legsR: lR, armsL: aL, armsR: KB }; }
    var RB = { ik: [0.42, ANK, 0.14], fw: 0.14, foot: 0 };
    var P1 = tg([0, 0.145], -90, 0, { ik: [0.84, ANK, 0.3], fw: 0.14, foot: -88 }, RB, Object.assign(lh(-0.28, 0.095, 0.46, 1, [0.5, 0, 1]), { pole: [-0.4, -0.15, 1] })); // mismo polo que P2: al doblar el codo no baja al suelo
    var P2 = tg([0, 0.145], -58, 22, { ik: [0.84, ANK, 0.3], fw: 0.14, foot: -88 }, RB, Object.assign(lh(-0.24, 0.095, 0.42, 0, [0.4, 0, 1]), { pole: [-0.4, -0.15, 1] }), 8);
    var P3 = tg([0, 0.145], -32, 28, { ik: [0.84, ANK, 0.3], fw: 0.14, foot: -88 }, RB, lh(-0.32, 0.095, 0.4, 1, [-0.2, 0, 1]), 8);
    var P4 = tg([0.08, 0.45], -72, 26, { ik: [0.84, ANK, 0.3], fw: 0.14, foot: -70 }, RB, lh(-0.36, 0.095, 0.4, 1), 10);
    var P4b = tg([0.0, 0.43], -70, 22, { ik: [0.0, 0.13, 0.11], fw: 0.14, foot: 20, pole: [0.9, 0.3, 0.6] }, RB, lh(-0.4, 0.095, 0.4, 1), 10);
    var P6 = tg([-0.1, 0.55], 0, 0, { ik: [-0.52, 0.11, 0.13], fw: 0.14, foot: 90, pole: [0.2, -1, 0] }, RB, lh(-0.1, 0.6, 0.28, 0, [0, -1, 0.1]));
    var P6b = tg([0.14, 0.84], 6, 0, { ik: [-0.38, ANK + 0.04, 0.13], fw: 0.14, foot: 45, pole: [0.2, -1, 0] }, RB, lh(0.15, 0.74, 0.25, 0, [0, -1, 0.1]));
    var P7 = tg([0.4, 0.97], 0, 0, { ik: [0.42, ANK, 0.13], fw: 0.14, foot: 0 }, { ik: [0.42, ANK, 0.13], fw: 0.14, foot: 0 }, lh(0.42, 0.87, 0.24, 0, [0, -1, 0.1]));
    variant('turkishGetUp', 'swing', { twP: 0, load: 'kb', kbHand: ['R', 'rack'], scene: ['mat'], p: ['deltsF', 'abs', 'glutes'], s: ['obliques', 'deltsS', 'triceps', 'quads'], A: null, B: null, thumb: 0.32, period: 9000, cam: { az: 25, dist: 1.1 },
      keys: [[0, P1], [0.06, P1], [0.14, P2], [0.22, P3], [0.3, P4], [0.37, P4b], [0.45, P6], [0.52, P6b], [0.58, P7], [0.64, P7], [0.69, P6b], [0.74, P6], [0.79, P4b], [0.84, P4], [0.89, P3], [0.94, P2], [1, P1]] });
  })();

  // lote variants_b6.js
  // ================= Lote 6: cardio y cuerpo completo =================
  // Caminar: marcha natural con braceo opuesto a las piernas
  variant('walkFree', 'walk', { cyclic: 'walk2', load: 'none', p: ['quads', 'glutes', 'calves'], s: ['hams', 'tibialis'], period: 1150, gait: {}, cam: { az: 30 } });
  // Cinta inclinada: pasos algo más cortos, tronco ligeramente adelante; trabajan más glúteos, isquios y gemelos
  variant('treadmillIncline', 'walk', { cyclic: 'walk2', load: 'none', scene: ['treadmill'], p: ['glutes', 'calves', 'hams'], s: ['quads'], period: 1200, gait: { belt: true, incline: 12, lean: 3, stride: 0.9 }, cam: { az: 28 } });
  // Senderismo: mochila a la espalda, manos en las correas y tronco algo adelantado
  variant('hike', 'walk', { cyclic: 'walk2', load: 'none', backpack: true, p: ['quads', 'glutes', 'calves'], s: ['hams', 'abs'], period: 1250, gait: { lean: 6, stride: 0.95 }, cam: { az: 35 } });
  // Correr al aire libre: la misma zancada de la cinta, sobre el suelo
  variant('runOutdoor', 'run', { scene: [], belt: false, period: 720, cam: { az: 30 } });
  // Elíptica: zancada elíptica con los talones apoyados; empuja y tira de las asas al ritmo de las piernas
  variant('elliptical', 'walk', { cyclic: 'elliptical', load: 'none', scene: ['elliptical'], p: ['quads', 'glutes'], s: ['hams', 'calves', 'deltsF', 'lats'], period: 1300, cam: { az: 25 } });
  // Escaladora (stepmill): sube peldaño a peldaño con todo el pie apoyado; manos apoyadas suave en las barandillas
  variant('stairClimber', 'walk', { cyclic: 'stair', load: 'none', scene: ['stair'], p: ['glutes', 'quads'], s: ['hams', 'calves'], period: 1400, cam: { az: 20 } });
  // Bicicleta de aire: pedalea y a la vez empuja y tira de las asas (brazo contrario a la pierna que empuja)
  variant('airBike', 'bike', { scene: ['airbike'], p: ['quads', 'glutes'], s: ['deltsF', 'lats', 'triceps', 'biceps', 'calves'], period: 1100, bikeFit: { hip: [-0.3, 0.98], torso: 12, air: true, hands: [0.12, 1.15] }, cam: { az: 28 } });
  // Ciclismo en carretera: tronco inclinado unos 45°, manos en las manetas y codos algo flexionados
  variant('roadCycling', 'bike', { scene: ['roadbike'], p: ['quads', 'glutes'], s: ['hams', 'calves'], period: 1000, bikeFit: { hip: [-0.3, 0.98], torso: 48, head: -22, hands: [0.43, 1.0], gw: 0.2, palm: 'neu', pole: [-0.2, -1, 0.4] }, cam: { az: 20 } });
  // Empuje de trineo: tronco a ~50°, brazos casi estirados en los postes y zancadas de empuje con la punta del pie
  variant('sledPush', 'walk', { cyclic: 'sled', load: 'none', scene: ['sledPush'], p: ['quads', 'glutes'], s: ['calves', 'hams', 'deltsF', 'triceps', 'abs'], period: 1300, cam: { az: 25 } });
  // Natación (crol): brazada alterna con codo alto, rolido del cuerpo y patada de seis tiempos
  variant('swim', 'walk', { cyclic: 'swim', load: 'none', scene: ['pool'], p: ['lats', 'delts'], s: ['triceps', 'pecs', 'abs', 'glutes', 'quads'], period: 1800, cam: { az: 20, el: 24, y: 0.5, dist: 0.85 } });

  // ---------------- Kettlebell a una mano (derecha) ----------------
  (function () {
    var lg = { ik: [0.0, ANK], fw: 0.26 }, free = { rel: [0.1, HANG + 0.04, 0.15], palm: 'neu' }; // pies algo más abiertos: el antebrazo pasa entre los muslos sin atravesarlos
    function kp(hip, tor, hand, pole, rack, head, free2) { return { hip: hip, torso: tor, head: head || -tor * 0.35, legs: lg, armsR: { ik: hand, straight: rack < 0.3 || hand[1] > 1.6 ? 1 : 0, palm: 'neu', pole: pole }, armsL: free2 || free, kbRack: rack }; }
    // Swing a una mano: la pesa pasa alta entre las piernas, cadera atrás, y el golpe de cadera la lleva a la altura del pecho
    var H = kp([-0.27, 0.73], 60, [-0.13, 0.6, 0.0], [-1, 0.2, 0.15], 0), M = kp([-0.08, 0.92], 18, [0.25, 0.78, 0.04], [-0.3, -1, 0.3], 0), T = kp(STAND, -2, [0.52, 1.25, 0.06], [-0.3, -1, 0.3], 0);
    variant('kbSwingOne', 'swing', { side: 'R', both: ['glutes', 'hams', 'lowback'], kbHand: ['R', 'hang'], A: null, B: null, s: ['delts', 'lowback', 'abs', 'forearms'], period: 1700, thumb: 0.5,
      keys: [[0, H], [0.2, M], [0.42, T], [0.52, T], [0.72, M], [0.92, H], [1, H]] });
    // Cargada con kettlebell: desde la pasada entre las piernas, la pesa sube pegada al cuerpo y gira alrededor de la mano hasta la posición de rack
    var Mk = kp([-0.18, 0.84], 38, [0.08, 0.5, 0.0], [-0.6, -0.6, 0.3], 0); // a medio camino la pesa va por delante de los muslos, no a través
    var C1 = kp([-0.08, 0.93], 16, [0.14, 0.92, 0.06], [0.2, -1, 0.3], 0.25), C2 = kp(STAND, 0, (function () { var b = { hip: STAND, torso: 0, legs: lg }; var r = relIk(b, [0.2, 0.02]); return [r[0], r[1], 0.06]; })(), [1, -1, -0.3], 1, 0);
    variant('kbClean', 'swing', { side: 'R', both: ['glutes', 'hams', 'abs'], kbHand: ['R', 'hang'], A: null, B: null, p: ['glutes', 'hams', 'deltsF'], s: ['biceps', 'forearms', 'traps', 'abs'], period: 2200, thumb: 0.45,
      keys: [[0, H], [0.08, H], [0.16, Mk], [0.24, C1], [0.36, C2], [0.56, C2], [0.7, C1], [0.78, kp([-0.12, 0.88], 28, [0.2, 0.62, 0.03], [-0.6, -0.6, 0.3], 0)] /* bajada por delante de los muslos */, [0.88, H], [1, H]] });
    // Arrancada con kettlebell: desde la pasada, tirón alto pegado al cuerpo y bloqueo por encima de la cabeza con la pesa sobre el antebrazo
    var S0 = kp([-0.03, 0.96], 4, [0.3, 0.9, 0.05], [-0.3, -1, 0.3], 0.1);
    var S1 = kp([-0.05, 0.95], 10, [0.22, 1.12, 0.1], [0.2, -1, 0.6], 0.4), S2 = kp(STAND, -1, (function () { var b = { hip: STAND, torso: -1, legs: lg }; var r = relIk(b, [0.02, 0.52]); return [r[0], r[1], 0.17]; })(), [0.4, -1, 0.5], 1, 0); S2.armsR.palm = 'pro'; // arriba con la palma al frente: con palma neutra el antebrazo se retorcía en el codo
    variant('kbSnatch', 'swing', { side: 'R', both: ['glutes', 'hams', 'abs'], kbHand: ['R', 'hang'], A: null, B: null, p: ['glutes', 'hams', 'delts'], s: ['traps', 'triceps', 'forearms', 'abs'], period: 2300, thumb: 0.45,
      keys: [[0, H], [0.08, H], [0.125, Mk], [0.17, S0], [0.25, S1], [0.36, S2], [0.54, S2], [0.65, S1], [0.74, S0], [0.81, kp([-0.12, 0.88], 28, [0.2, 0.62, 0.03], [-0.6, -0.6, 0.3], 0)] /* bajada por delante de los muslos */, [0.88, H], [1, H]] });
  })();
  // Pull-through en polea: de espaldas a la polea baja, cuerda entre las piernas; bisagra de cadera y extensión con glúteos
  variant('pullThrough', 'swing', { load: 'facePull', rope: true, stack: true, towerPos: [-1.05, 0], anchor: [-0.97, 0.16, 0], kbHand: null, p: ['glutes', 'hams'], s: ['lowback', 'adductors'], cam: { az: 40 },
    A: { hip: [-0.29, 0.86], torso: 74, head: -18, legs: { ik: [0.0, ANK], fw: 0.21 }, arms: { ik: [-0.1, 0.52], gw: 0.035, straight: 1, palm: 'neu' } },
    B: { hip: STAND, torso: -1, head: 0, legs: { ik: [0.0, ANK], fw: 0.21 }, arms: { ik: [0.13, 0.76], gw: 0.035, straight: 1, palm: 'neu' } } });

  // ---------------- Olímpicos con barra ----------------
  (function () {
    var K = P.powerClean.keys, ft = { ik: [-0.04, ANK], fw: 0.13 };
    // las piernas se definen por separado en todas las fases para poder abrir la tijera del envión sin mezclar modos
    function sep(p, L, R) { var q = cloneP(p); delete q.legs; q.legsL = L || cloneP(ft); q.legsR = R || cloneP(ft); return q; }
    // salida desde el suelo con la espalda a ~60° (cadera por encima de las rodillas) y primer tirón manteniendo ese ángulo
    var C0 = sep({ hip: [-0.26, 0.575], torso: 63, head: -19, arms: { ik: [0.082, 0.225], gw: 0.25, palm: 'pro' } }), C1 = sep({ hip: [-0.28, 0.76], torso: 60, head: -18, arms: { ik: [0.075, 0.45], gw: 0.25, palm: 'pro' } }), C2 = sep(K[3][1]), C3 = sep(K[4][1]), C4 = sep(K[5][1]), C5 = sep(K[7][1]), C6 = sep(K[8][1]), CT = sep(K[6][1]);
    function rackAt(base, rc, pole, st) { var q = cloneP(base); q.arms = { ik: relIk(base, rc), gw: 0.25, palm: 'pro', pole: pole || [0.4, -1, 0.5], straight: st ? 1 : 0 }; return q; }
    var stand = sep({ hip: STAND, torso: 0 });
    // Cargada y press: cargada de potencia a los hombros y press estricto por encima de la cabeza
    var Pm = rackAt(stand, [0.11, 0.3]), Pt = rackAt(stand, [0.03, 0.5], null, true);
    var Md = rackAt(stand, [0.26, -0.16], [0.8,-0.8,0.6]); Object.assign(Md.arms, { wrist: -20, wristIk: 1 }); // al soltar el rack: la barra baja por delante del pecho con los codos doblados (el codo no se estira de golpe)
    variant('cleanPress', 'deadlift', { cam: { az: 68, el: 8 }, p: ['glutes', 'quads', 'delts'], s: ['traps', 'triceps', 'hams', 'abs'], bakeBar: true, thumb: 0.57, period: 6200,
      keys: [[0, C0], [0.05, C0], [0.14, C1], [0.19, C2], [0.215, C3], [0.245, mixVal(C3, C4, 0.15)], [0.275, mixVal(C3, C4, 0.45)], [0.325, C4], [0.36, CT], [0.395, C5], [0.43, C6], [0.46, C6], [0.52, Pm], [0.57, Pt], [0.63, Pt], [0.7, Pm], [0.765, C6], [0.815, Md], [0.85, mixVal(Md, C2, 0.5)], [0.88, C2], [0.92, C1], [1, C0]] });
    // Envión: cargada, flexión corta de rodillas, impulso y recepción en tijera con la barra bloqueada; junta los pies y baja
    var dip = rackAt(sep({ hip: [-0.03, 0.9], torso: 2 }), [0.1, 0.09]); Object.assign(dip.arms, { gw: 0.29, palm: 'pro', wrist: -80, wristIk: 1, pole: [1,-0.3,0] }); var drive = rackAt(sep({ hip: [0, 0.99], torso: 0 }), [0.21, 0.28]) /* la barra sube por delante de la cara */;
    var spL = { ik: [0.36, ANK], fw: 0.13 }, spR = { ik: [-0.5, 0.15], fw: 0.13, foot: 38 };
    var split = rackAt(sep({ hip: [-0.05, 0.8], torso: 0 }, spL, spR), [0.0, 0.52], null, true);
    var rec1 = rackAt(sep({ hip: [-0.1, 0.92], torso: 0 }, { ik: [0.12, ANK], fw: 0.13 }, spR), [0.0, 0.52], null, true);
    var lock = rackAt(sep({ hip: [0.0, 0.97], torso: 0 }, { ik: [0.12, ANK], fw: 0.13 }, { ik: [0.1, ANK], fw: 0.13 }), [0.02, 0.52], null, true);
    variant('cleanJerk', 'deadlift', { cam: { az: 68, el: 8 }, p: ['glutes', 'quads', 'delts'], s: ['traps', 'triceps', 'hams', 'abs'], bakeBar: true, thumb: 0.58, period: 7000,
      keys: [[0, C0], [0.05, C0], [0.13, C1], [0.172, C2], [0.19, C3], [0.215, mixVal(C3, C4, 0.15)], [0.24, mixVal(C3, C4, 0.45)], [0.275, C4], [0.312, CT], [0.34, C5], [0.365, C6], [0.4, C6], [0.46, dip], [0.5, drive], [0.527, mixVal(drive, split, 0.5)], [0.56, split], [0.6, split], [0.66, rec1], [0.72, lock], [0.75, lock], [0.815, C5], [0.86, mixVal(C5, Md, 0.8)], [0.89, mixVal(Md, C2, 0.45)], [0.935, C2], [0.965, C1], [1, C0]] });
  })();
  // Arrancada: agarre ancho, tirón desde el suelo, triple extensión, tirón por debajo y recepción en sentadilla con la barra bloqueada encima de la cabeza
  (function () {
    var GW = 0.42, lp = { ik: [-0.04, ANK], fw: 0.14 }, lc = { ik: [-0.02, ANK], fw: 0.2, toe: 15 };
    function sp(hip, tor, bar, legs, extra, st) { return Object.assign({ hip: hip, torso: tor, head: -tor * 0.3, legs: legs || lp, arms: { ik: bar, gw: GW, palm: 'pro', straight: st === false ? 0 : 1 } }, extra || {}); }
    function over(b, rc) { var q = cloneP(b); q.arms = { ik: relIk(b, rc), gw: GW, palm: 'pro', straight: 1 }; return q; }
    var S0 = sp([-0.27, 0.53], 64, [0.082, 0.225]), S1 = sp([-0.29, 0.72], 62, [0.075, 0.45]), S2 = sp([-0.12, 0.9], 18, [0.05, 0.78]);
    var S3 = sp([0.0, 1.03], -6, [0.04, 0.93], { ik: [-0.04, ANK + 0.05], fw: 0.14, foot: 30 }, { shr: 0.05 });
    var S4 = sp([-0.06, 0.8], 8, [0.03, 1.38], lc, { arms: null }, false); S4.arms = { ik: [0.03, 1.38], gw: GW, palm: 'pro', straight: 0, pole: [0, 1, 1] };
    var S5 = over({ hip: [-0.2, 0.46], torso: 24, head: -4, legs: lc }, [-0.12, 0.49]), S6 = over({ hip: STAND, torso: 0, legs: lp }, [-0.03, 0.51]);
    var D1 = sp([-0.03, 0.95], 5, [0.05, 0.8]);
    variant('snatch', 'deadlift', { p: ['glutes', 'quads', 'traps'], s: ['hams', 'delts', 'triceps', 'lowback', 'abs'], bakeBar: true, thumb: 0.5, period: 6500, cam: { az: 68, el: 8 },
      keys: [[0, S0], [0.05, S0], [0.15, S1], [0.22, S2], [0.245, S3], [0.33, S4], [0.39, S5], [0.45, S5], [0.56, S6], [0.64, S6], [0.74, D1], [0.86, S1], [0.95, S0], [1, S0]] });
  })();

  // ---------------- Peso corporal: burpee, flexión con palmada, caminata del oso ----------------
  (function () {
    function hd(x, y, gw, dir, palm) { return { ik: [x, y], gw: gw, hand: 'flat', flatDir: dir, flatPalm: palm || [0, -1, 0], pole: [-1, 0.3, 0.45] }; }
    var floor = function (x, gw) { return hd(x, 0.06, gw || 0.29, [1, 0, 0.15]); };
    var LS = { ik: [0, ANK], fw: 0.14 }, LP = { ik: [-0.92, 0.207], fw: 0.1, foot: 65, pole: [0.6, -1, 0.15] }; // boca abajo la rodilla se dobla hacia el suelo
    // Burpee: de pie, cuclillas con manos al suelo, pies atrás a plancha, pecho al suelo, plancha, pies adelante, salto con palmada arriba
    var B0 = { hip: STAND, torso: 0, legs: LS, arms: hd(0.03, 0.9, 0.22, [0, -1, 0.05], [-0.2, 0, -1]) };
    var B1 = { hip: [-0.08, 0.44], torso: 72, head: -18, legs: { ik: [0, ANK], fw: 0.15, pole: [1, -0.3, 0.25] }, arms: floor(0.31, 0.24) };
    var B2 = { hip: [-0.08, 0.4], torso: 69, head: -8, legs: LP, arms: floor(0.33) }, B3 = { hip: [-0.03, 0.25], torso: 82, head: -6, legs: LP, arms: floor(0.33) };
    var BJ = { hip: [-0.1, 0.52], torso: 82, head: -14, legs: { ik: [-0.92, 0.38], fw: 0.12, foot: 40, pole: [0, -1, 0.1] }, arms: floor(0.31, 0.26) };
    var BK = { hip: [-0.1, 0.61], torso: 92, head: -20, legs: { ik: [-0.48, 0.42], fw: 0.12, foot: 30, pole: [1, -0.5, 0.1] }, arms: floor(0.305, 0.26) }; // pies recogidos en el aire, rodillas lejos del suelo // salto de pies: los pies despegan del suelo
    var Bu0 = { hip: [-0.06, 0.72], torso: 34, head: -6, legs: { ik: [0, ANK], fw: 0.15, pole: [1, -0.1, 0.25] } }, Bu = Object.assign({ arms: at(Bu0, 0.15, -1, 0.22, [0.15, -1, 0], [-0.3, 0, -1]) }, Bu0); // se incorpora con las manos despegando del suelo
    // mano a 0,48 m del hombro en la dirección indicada (siempre alcanzable)
    function at(b, dx, dy, gw, dir, palm) { var s0 = shoAt(b), n = Math.hypot(dx, dy); return hd(s0.x + dx / n * 0.48, s0.y + dy / n * 0.48, gw, dir, palm); }
    var Bd0 = { hip: [-0.07, 0.72], torso: 40, head: -10, legs: { ik: [0, ANK], fw: 0.15, pole: [1, -0.1, 0.25] } }, Bd = Object.assign({ arms: at(Bd0, 0.25, -1, 0.23, [0.3, -1, 0], [-0.3, 0, -1]) }, Bd0); // bajando: las manos van al suelo a la vez que el cuerpo
    var Br0 = { hip: [-0.09, 0.6], torso: 56, head: -12, legs: { ik: [0, ANK], fw: 0.15, pole: [1, -0.2, 0.25] } }, Br = Object.assign({ arms: at(Br0, 0.2, -1, 0.23, [0.3, -1, 0], [-0.3, 0, -1]) }, Br0);
    var Bm0 = { hip: [-0.03, 0.92], torso: 12, head: -2, legs: { ik: [0, ANK], fw: 0.14, pole: [1, 0, 0.2] } }, Bm = Object.assign({ arms: at(Bm0, 1, 0.6, 0.2, [0.3, 1, 0], [0, -1, 0]) }, Bm0); // los brazos suben por delante, estirados (el codo no se cierra al pasar junto al hombro)
    var Ba = { hip: STAND, torso: 0, legs: LS, arms: hd(0.04, 1.42, 0.69, [0, 0.1, 1], [0, -1, 0]) }; // al bajar, los brazos estirados abren por los lados
    var B6 = { hip: [0, 1.07], torso: -2, legs: { ik: [0, ANK + 0.1], fw: 0.12, foot: 32, pole: [1, 0.1, 0.2] }, arms: hd(0.08, 1.98, 0.05, [0.15, 1, 0], [0, 0, -1]) };
    variant('burpee', 'pushup', { p: ['quads', 'pecs', 'glutes'], s: ['triceps', 'deltsF', 'abs', 'calves', 'hams'], A: null, B: null, liftAt: null, period: 3200, thumb: 0.36, cam: { az: 35, y: 1.0, dist: 1.2 },
      keys: [[0, B0], [0.07, B0], [0.115, Bd], [0.15, B1], [0.19, BK], [0.23, BJ], [0.285, B2], [0.36, B3], [0.45, B2], [0.5, BJ], [0.54, BK], [0.575, B1], [0.6, Br], [0.61, Bu], [0.64, Bm], [0.675, B6], [0.715, B6], [0.765, Ba], [0.83, B0], [1, B0]] });
    // Flexión con palmada: bajada controlada, empuje explosivo que despega las manos, palmada delante del pecho y recepción
    var CT = { hip: [-0.09, 0.48], torso: 72, legs: LP, arms: floor(0.33) }, CB = { hip: [-0.03, 0.315], torso: 85, legs: LP, arms: floor(0.33) };
    var CA = { hip: [-0.06, 0.56], torso: 69, legs: LP, arms: hd(0.24, 0.42, 0.03, [1, 0.4, 0], [0, 0, -1]) };
    variant('pushupClap', 'pushup', { p: ['pecs', 'triceps'], s: ['deltsF', 'abs'], A: null, B: null, liftAt: null, period: 2400, thumb: 0.55,
      keys: [[0, CT], [0.1, CT], [0.36, CB], [0.44, CB], [0.54, CT], [0.62, CA], [0.7, CT], [0.8, CB], [0.88, CT], [0.94, CT], [1, CT]] });
  })();
  // Caminata del oso: a cuatro apoyos con las rodillas a unos centímetros del suelo y la espalda plana; avanza mano y pie contrarios a la vez
  (function () {
    var HX = -0.2, HY = 0.56, ST = 0.09, LIFT = 0.06;
    function hand(dx, up) { return { ik: [HX + 0.48 + dx, 0.072 + up], gw: 0.22, hand: 'flat', flatDir: [1, 0, 0.1], pole: [-1, 0.3, 0.45] }; }
    function foot(dx, up) { return { ik: [HX - 0.40 + dx, 0.145 + up], fw: 0.13, foot: 60, pole: [0.6, -1, 0] }; }
    // fase a: avanza la mano derecha y el pie izquierdo; fase b: lo contrario
    function bc(sR, sL, uR, uL) { return { hip: [HX, HY], torso: 90, head: -30, armsR: hand(sR * ST, uR), armsL: hand(-sR * ST, uL), legsL: foot(sR * ST, uR), legsR: foot(-sR * ST, uL) }; }
    var A = bc(-1, 1, 0, 0), M1 = bc(0, 0, LIFT, 0), B = bc(1, -1, 0, 0), M2 = bc(0, 0, 0, LIFT);
    variant('bearCrawl', 'pushup', { p: ['quads', 'deltsF', 'abs'], s: ['triceps', 'pecs', 'glutes', 'hipFlex'], A: null, B: null, liftAt: null, period: 1500, thumb: 0.0, cam: { az: 30, y: 0.4 },
      keys: [[0, A], [0.25, M1], [0.5, B], [0.75, M2], [1, A]] });
  })();
  // ---------------- Con mancuernas desde el suelo: devil press y man maker ----------------
  (function () {
    function dh(x, y, gw, pole, st) { return { ik: [x, y], gw: gw, palm: 'neu', pole: pole || [-1, 0.3, 0.45], straight: st ? 1 : 0 }; }
    var LP = { ik: [-0.92, 0.207], fw: 0.11, foot: 65, pole: [0.6, -1, 0.15] }, LQ = { ik: [0, ANK], fw: 0.17, pole: [1, -0.3, 0.25] };
    var Dq = { hip: [-0.11, 0.5], torso: 72, head: -16, legs: LQ, arms: dh(0.3, 0.1, 0.2) };                 // cuclillas con las manos en las mancuernas
    var Dj = { hip: [-0.1, 0.56], torso: 80, head: -14, legs: { ik: [-0.93, 0.42], fw: 0.12, foot: 40, pole: [0.8, -0.8, 0.12] }, arms: dh(0.31, 0.1, 0.2) };
    var Dk = { hip: [-0.12, 0.66], torso: 96, head: -20, legs: { ik: [-0.38, 0.38], fw: 0.12, foot: 30, pole: [1, -0.5, 0.1] }, arms: dh(0.305, 0.1, 0.2) }; // pies recogidos en el aire, rodillas bajo la cadera
    var Dp = { hip: [-0.08, 0.46], torso: 68, head: -8, legs: LP, arms: dh(0.33, 0.1, 0.2) };                // plancha sobre las mancuernas
    var Dc = { hip: [-0.03, 0.24], torso: 84, head: -6, legs: LP, arms: dh(0.33, 0.1, 0.2) };                // pecho al suelo
    var Dh = { hip: [-0.25, 0.68], torso: 62, head: -18, legs: LQ, arms: dh(0.0, 0.42, 0.27, [-1, 0.2, 0.4], true) };   // bisagra: las mancuernas por fuera de las piernas, a la altura de las rodillas
    var Dt = { hip: [-0.08, 0.9], torso: 14, head: -4, legs: LQ, arms: dh(0.26, 0.86, 0.21, [-0.6, -1, 0.4]) };                 // las mancuernas pasan por delante de los muslos
    var Dd = { hip: [-0.02, 0.95], torso: 6, head: 0, legs: LQ, arms: dh(0.26, 1.17, 0.21, [0.2, -1, 0.6]) };   // impulso de cadera: suben pegadas al cuerpo
    var stand = { hip: STAND, torso: 0, legs: LQ }, Do = Object.assign({}, stand, { arms: { ik: relIk(stand, [0.02, 0.52]), gw: 0.22, palm: 'neu', pole: [0, -1, 0.5], straight: 1 } });
    variant('devilPress', 'pushup', { load: 'hands', noHang: true, p: ['glutes', 'delts', 'quads'], s: ['pecs', 'triceps', 'hams', 'abs', 'traps'], A: null, B: null, liftAt: null, period: 5200, thumb: 0.62, cam: { az: 35, y: 0.95, dist: 1.2 },
      keys: [[0, Dq], [0.04, Dk], [0.08, Dj], [0.15, Dp], [0.24, Dc], [0.33, Dp], [0.385, Dj], [0.435, Dk], [0.475, Dq], [0.54, Dh], [0.59, Dt], [0.635, Dd], [0.67, mixVal(Dd, Do, 0.5)], [0.71, Do], [0.75, Do], [0.79, mixVal(Do, Dd, 0.5)], [0.825, Dd], [0.87, Dt], [0.92, Dh], [0.96, mixVal(Dh, Dq, 0.5)], [1, Dq]] });
    // Man maker: flexión sobre las mancuernas, remo con cada brazo, pies adelante, cargada a los hombros, sentadilla frontal y press (thruster)
    var row = function (side) { var q = cloneP(Dp); q.arms = null; var up = dh(0.12, 0.36, 0.2, [-1, 0.6, 0.6]); q['arms' + side] = up; q['arms' + (side === 'R' ? 'L' : 'R')] = dh(0.33, 0.1, 0.2); q.twist = side === 'R' ? 6 : -6; return q; };
    var both = function (p) { var q = cloneP(p); if (q.twist == null) q.twist = 0; if (!q.arms) { delete q.arms; return q; } var a = q.arms; delete q.arms; q.armsL = cloneP(a); q.armsR = cloneP(a); if (q.twist == null) q.twist = 0; return q; };
    var rack = function (b) { var q = cloneP(b), r = relIk(b, [0.25, 0.03]); q.arms = dh(r[0], r[1], 0.2, [0.4, -1, 0.3]); return q; };
    var Mr = rack(stand), Mfs = rack({ hip: [-0.17, 0.52], torso: 18, head: -4, legs: LQ });
    var Mm = { hip: [0, 0.99], torso: 0, legs: LQ, arms: dh.apply(null, relIk(stand, [0.08, 0.3]).concat([0.21, [0.3, -1, 0.5]])) };
    var seq = [[0, Dp], [0.07, Dc], [0.14, Dp], [0.2, row('R')], [0.26, Dp], [0.32, row('L')], [0.38, Dp], [0.415, Dj], [0.465, Dk], [0.5, Dq], [0.522, Dh], [0.556, Dt], [0.588, Dd], [0.62, Mr], [0.665, Mfs], [0.73, Mm], [0.765, Do], [0.795, Do], [0.83, Mr], [0.87, Dh], [0.905, Dq], [0.93, Dk], [0.965, Dj], [1, Dp]];
    variant('manMaker', 'pushup', { load: 'hands', noHang: true, p: ['pecs', 'lats', 'quads', 'delts'], s: ['triceps', 'biceps', 'glutes', 'abs', 'deltsR'], A: null, B: null, liftAt: null, period: 9000, thumb: 0.2, cam: { az: 35, y: 0.95, dist: 1.2 },
      keys: seq.map(function (k) { return [k[0], both(k[1])]; }) });
  })();

  // lote variants_b7.js
  // ================= Lote 7: variantes sueltas de la biblioteca =================
  (function () {
    // Curl 21: 7 repeticiones de la mitad inferior, 7 de la superior y 7 completas (aquí una de cada)
    var dn = { ua: 15, fa: 18, palm: 'sup' }, md = { ua: 5, fa: 82, palm: 'sup' }, up = { ua: 10, fa: 150, palm: 'sup' }; // abajo la barra queda delante de los muslos (con el brazo vertical se metía 2 cm)
    function cp(a) { return { hip: STAND, torso: 0, legs: FEET, arms: a }; }
    variant('curl21', 'curl', { A: null, B: null, s: ['brachiorad', 'forearms'], period: 5600, thumb: 0.44,
      keys: [[0, cp(dn)], [0.11, cp(md)], [0.22, cp(dn)], [0.33, cp(md)], [0.44, cp(up)], [0.55, cp(md)], [0.66, cp(dn)], [0.83, cp(up)], [1, cp(dn)]] });
    // Curl con barra Z: agarre semisupino en los tramos inclinados; algo menos de tensión en las muñecas
    variant('curlEz', 'curl', { ez: true, s: ['brachiorad', 'forearms'] });
    eachArm('curlEz', function (a) { a.palm = 'semi'; a.gw = 0.18; return a; });
  })();
  // Dominadas asistidas: de rodillas sobre la plataforma de la máquina, que empuja hacia arriba
  variant('pullupAssisted', 'pullup', { kneePlatform: [0.5, 0.3], stack: true, machinePos: [0.75, -0.55, 0],
    A: { legs: { th: 2, sh: -86, fw: 0.1, foot: 75 } }, B: { legs: { th: 2, sh: -86, fw: 0.1, foot: 75 } } });
  // Fondos lastrados: disco colgado del cinturón por delante de los muslos
  variant('dipWeighted', 'dip', { beltPlate: true, B: { hip: [-0.05, 1.215], torso: 15 } }); // bajada hasta ~90° de codo: el hombro no se hiperextiende
  // Flexiones lastradas: disco sobre la parte alta de la espalda
  variant('pushupWeighted', 'pushup', { backPlate: [0.3, 0.014] });
  // Hip thrust con mancuerna: la mancuerna atravesada sobre el pliegue de la cadera, sujeta por los extremos
  variant('hipThrustDb', 'hipThrust', { load: 'hip', A: { arms: { bar: 'hip', gw: 0.13 } }, B: { arms: { bar: 'hip', gw: 0.13 } } /* manos sobre el pliegue de la cadera en todo el recorrido */ });
  // Hip thrust en máquina: almohadilla sobre la cadera unida a palancas que giran detrás del respaldo
  variant('hipThrustMachine', 'hipThrust', { load: 'none', stack: false, hipPad: [0.62, 0.3], A: { arms: { ik: [-0.02, 0.48], gw: 0.54, palm: 'pro', pole: [-0.3, 1, 0.5] } }, B: { arms: { ik: [-0.08, 0.76], gw: 0.54, palm: 'pro', pole: [-0.3, 1, 0.5] } } });
  // Patada de glúteo en máquina: pecho apoyado, manos en las asas y la almohadilla detrás de la pierna que empuja
  variant('gluteKickbackMachine', 'gluteKickback', { load: 'none', scene: [], roller: 'back', leverHip: true, stack: true, machinePos: [0.85, -0.6, 0],
    boxes: [[0.52, 0.995, 0.34, 0.05, 0.05, 0, 1], [0.52, 0.995, -0.34, 0.05, 0.05, 0, 1], [0.5, 1.012, 0, 0.03, 0.72, 0.03, 1]],
    A: { hip: [0, 0.975], arms: { ik: [0.49, 1.0], gw: 0.2, palm: 'pro' } }, B: { hip: [0, 0.975], arms: { ik: [0.49, 1.0], gw: 0.2, palm: 'pro' }, legsR: { th: -62, sh: -56 } } });
  // Curl femoral con mancuerna: tumbado boca abajo en un banco, la mancuerna sujeta entre los pies
  variant('legCurlDb', 'legCurl', { load: 'feetDb', stack: false, machinePos: null, scene: [], boxes: [[0.1, 0.43, 0, 1.0, 0.32]],
    A: { legs: { th: -90, sh: -100, footRel: 25, footFlip: true, fw: 0.06 } }, B: { legs: { th: -94, sh: -205, footRel: 25, footFlip: true, fw: 0.06 } } });
  // Elevación de talones con mancuerna (a una pierna): mancuerna en la mano del lado que trabaja, la otra mano en un apoyo
  variant('calfDbSingle', 'calf', { side: 'R', load: 'handR', boxes: [[0.44, 1.3, -0.35, 0.04, 0.04, 0, 1], [0.44, 0.02, -0.38, 0.3, 0.3, 0, 1]],
    A: { legsR: P.calf.A.legs, legsL: { th: -12, sh: -80, fw: 0.09, foot: 30 }, legs: null, armsR: { rel: [0.02, HANG, 0.06], palm: 'neu' }, armsL: { ik: [0.43, 1.28, 0.31], palm: 'neu', pole: [-0.3, -1, 0.5] }, arms: null },
    B: { legsR: P.calf.B.legs, legsL: { th: -12, sh: -80, fw: 0.09, foot: 30 }, legs: null, armsR: { rel: [0.02, HANG, 0.06], palm: 'neu' }, armsL: { ik: [0.43, 1.28, 0.31], palm: 'neu', pole: [-0.3, -1, 0.5] }, arms: null } });
  P.calfDbSingle.stack = false; P.calfDbSingle.eqOv = { machine: function (d) { return Object.assign(P.calf.eqOv.machine(d), { stack: true }); } }; // cloneP no copia funciones: sin esto la versión de máquina perdía el yugo y la de mancuerna mostraba una torre suelta
  // Abducción con banda: mini banda en los tobillos, manos en la cadera; la pierna derecha se separa sin inclinar el tronco
  variant('bandAbduction', 'abduction', { load: 'none', stack: false, scene: [], ankleBand: true, cam: { az: 80 },
    A: { armsL: null, armsR: null, arms: { ik: [0.04, 1.03], gw: 0.22, palm: 'neu', pole: [-0.2, 0, 1] } }, B: { armsL: null, armsR: null, arms: { ik: [0.04, 1.03], gw: 0.22, palm: 'neu', pole: [-0.2, 0, 1] }, legsR: { th: 38, sh: 38, plane: 'f' } } });
  // Aperturas en máquina con brazos estirados (pec deck de asas): codos apenas flexionados, las asas verticales se juntan delante del pecho
  variant('pecDeckFly', 'pecDeck', { pecPads: false, pecHandles: true,
    A: { arms: { relC: [-0.04, -0.03], gw: 0.66, pole: [-0.3, -1, 0.1], palm: [1, 0, -0.2], straight: 0.85 } }, // palma hacia delante con los brazos abiertos
    B: { arms: { relC: [0.48, -0.03], gw: 0.075, pole: [-0.3, -1, 0.1], palm: [0.2, 0, -1], straight: 0.85 } } }); // y hacia dentro al juntar las manos
  cam2('pecDeckFly', 92, 12);
  // ---------------- Dominadas diferenciadas ----------------
  (function () {
    function grip(k, gw, palm, pole, y) { eachArm(k, function (a) { a.gw = gw; a.palm = palm; a.pole = pole; if (y) a.ik = [a.ik[0], y]; return a; }); }
    // Supinas (chin-up): agarre al ancho de hombros, palmas hacia la cara y codos por delante; se ve de frente
    variant('chinup', 'pullup', { s: ['biceps', 'deltsR', 'traps'], cam: { az: 35, el: 8 }, A: { hip: [-0.03, 1.27] } }); /* agarre estrecho: los brazos van verticales y el cuerpo cuelga 5 cm más abajo para que el codo quede estirado (antes 127°) */ grip('chinup', 0.17, 'sup', [0.9, -1, 0.35]);
    // Agarre neutro: asas paralelas colgadas de la barra, palmas enfrentadas
    variant('pullupNeutral', 'pullup', { s: ['biceps', 'brachiorad', 'deltsR', 'traps'], cam: { az: 35, el: 8 },
      boxes: [[0.0, 2.133, 0.25, 0.3, 0.027, 0.027, 1], [0.0, 2.133, -0.25, 0.3, 0.027, 0.027, 1], [-0.12, 2.22, 0.25, 0.025, 0.025, 0.09, 1], [0.12, 2.22, 0.25, 0.025, 0.025, 0.09, 1], [-0.12, 2.22, -0.25, 0.025, 0.025, 0.09, 1], [0.12, 2.22, -0.25, 0.025, 0.025, 0.09, 1]] });
    grip('pullupNeutral', 0.25, 'neu', [0.6, -1, 0.5], 2.12); P.pullupNeutral.A.hip = [-0.03, 1.14]; eachArm('pullupNeutral', function (a, f) { a.gw = 0.222; a.ik = [a.ik[0], 2.11]; return a; }); // asas 10 cm bajo la barra: abajo cuelga más para estirar el brazo
    // Agarre ancho: manos bastante más abiertas que los hombros, palmas al frente
    variant('pullupWide', 'pullup', { s: ['deltsR', 'traps', 'biceps'], A: { hip: [-0.03, 1.425] } }); grip('pullupWide', 0.55, 'pro', [0, -1, 1]); // con agarre ancho la cuelga queda más alta (el grip estaba dentro del comentario y no se aplicaba)
    // Lastradas: disco colgado del cinturón (pronas y supinas)
    variant('pullupWeighted', 'pullup', { beltPlate: true });
    variant('chinupWeighted', 'chinup', { beltPlate: true });
    // Supinas asistidas: de rodillas en la plataforma, agarre supino
    variant('chinupAssisted', 'pullupAssisted', { s: ['biceps', 'deltsR', 'traps'], cam: { az: 35, el: 8 }, A: { hip: [-0.03, 1.27] } }); grip('chinupAssisted', 0.17, 'sup', [0.9, -1, 0.35]);
  })();
  // ---------------- Pedidos nuevos ----------------
  // Remo en T con pecho apoyado: pecho en el banco inclinado, agarre neutro cerrado en la palanca, codos pegados hacia atrás
  (function () {
    var C = P.chestSupportedRow, A0 = C.A.arms.ik, B0 = C.B.arms.ik;
    variant('tbarChestRow', 'chestSupportedRow', { load: 'landmine', minePivot: [-1.6, 0.07, 0], mineBoth: true, mineOver: 0.25, mineDrop: 0.24, minePlateR: 0.1, bakeBar: false, // la palanca pasa por debajo del cojín y las asas suben desde ella (antes la barra lo atravesaba)
      A: { arms: { ik: [A0[0], A0[1], 0.16], palm: 'neu', pole: [-1, 0.6, 0.3] } }, B: { arms: { ik: [B0[0] + 0.04, B0[1] - 0.1, 0.17], palm: 'neu', pole: [-1, 0.6, 0.3] } } }); // asas por fuera del cojín y el tirón termina bajo él
  })();
  // Elevación de piernas / rodillas en paralelas (silla del capitán): antebrazos en las almohadillas, espalda contra el respaldo
  (function () {
    var cc = { hip: [-0.03, 1.12], torso: -3, head: 0, arms: { ua: 0, fa: 90, palm: 'neu' } };
    var sc = { scene: [], p: ['hipFlex', 'abs'], s: ['obliques', 'quads'], cam: { az: 40, az2: 130 }, // vista 2 de frente por el otro lado: el respaldo no tapa
      boxes: [[0.1, 1.243, 0.21, 0.36, 0.09, 0.05], [0.1, 1.243, -0.21, 0.36, 0.09, 0.05], [-0.205, 1.55, 0, 0.05, 0.34, 0.52], [0.27, 1.33, 0.21, 0.03, 0.03, 0.12, 1], [0.27, 1.33, -0.21, 0.03, 0.03, 0.12, 1],
        [-0.25, 1.6, 0.3, 0.06, 0.06, 0, 1], [-0.25, 1.6, -0.3, 0.06, 0.06, 0, 1], [0.0, 1.21, 0.3, 0.5, 0.05, 0.04, 1], [0.0, 1.21, -0.3, 0.5, 0.05, 0.04, 1]] };
    variant('captainLegRaise', 'hangLeg', Object.assign({}, sc, { A: Object.assign({ legs: { th: 3, sh: 2, footRel: 20 } }, cc), B: Object.assign({ legs: { th: 90, sh: 90, footRel: 20 } }, cc) }));
    variant('captainKneeRaise', 'hangLeg', Object.assign({}, sc, { A: Object.assign({ legs: { th: 3, sh: 2, footRel: 20 } }, cc), B: Object.assign({ legs: { th: 94, sh: 24, footRel: 20 } }, cc) }));
  })();
  // Flexión lateral con mancuerna: de pie, la mancuerna en la mano derecha; el tronco se inclina hacia ella y sube hasta pasar algo del centro
  variant('sideBendDb', 'lateralRaise', { load: 'handR', side: 'L', p: ['obliques'], s: ['abs', 'lowback'], stack: false, cam: { az: 85, el: 8 },
    A: { hip: STAND, torso: 0, lean: -7, legs: { ik: [0, ANK], fw: 0.14 }, armsR: { rel: [0.02, HANG, 0.06], palm: 'neu' }, armsL: { ik: [0.02, 1.06, 0.205], palm: 'neu', pole: [-1, -0.4, 0.7] }, arms: null },
    B: { hip: STAND, torso: 0, lean: 28, legs: { ik: [0, ANK], fw: 0.14 }, armsR: { rel: [0.02, HANG + 0.07, 0.06], palm: 'neu' }, armsL: { ik: [0.02, 1.06, 0.205], palm: 'neu', pole: [-1, -0.4, 0.7] }, arms: null } });

  // lote variants_b8.js
  // ================= Lote 8 (Hevy): pecho, hombros y empujes =================
  (function () {
    function arms(k, fn) { eachArm(k, function (a) { return Object.assign(a, fn(a)); }); }
    // ---- Press de banca ----
    // Press apretando mancuernas / hexagonal: las mancuernas juntas, agarre neutro, se aprietan durante todo el recorrido
    variant('benchSqueeze', 'bench', { load: 'hands', s: ['pecsU', 'triceps', 'deltsF'] }); arms('benchSqueeze', function () { return { gw: 0.065, palm: 'neu', pole: undefined }; });
    // Agarre ancho: más pectoral, menos tríceps
    variant('benchWide', 'bench', { s: ['pecsU', 'deltsF'] }); arms('benchWide', function () { return { gw: 0.44, pole: [0.25, -1, 0.6] }; });
    // Con los pies arriba: caderas y rodillas a 90º en el aire, sin impulso de piernas
    variant('benchFeetUp', 'bench', { A: { legs: { th: 178, sh: 94, fw: 0.14, footRel: 10 } }, B: { legs: { th: 178, sh: 94, fw: 0.14, footRel: 10 } } });
    // Larsen: piernas estiradas y pies despegados del suelo
    variant('benchLarsen', 'bench', { s: ['pecsU', 'triceps', 'abs'], A: { legs: { th: 98, sh: 98, fw: 0.14, footRel: 15 } }, B: { legs: { th: 98, sh: 98, fw: 0.14, footRel: 15 } } });
    // Press de tríceps con codos abiertos (Tate): mancuernas arriba con las palmas hacia los pies; bajan al pecho abriendo los codos
    variant('tatePress', 'bench', { load: 'hands', p: ['triceps'], s: ['pecs'],
      A: { arms: { ik: [-0.3, 1.085], gw: 0.2, palm: 'pro', pole: [0, 0.2, 1] } }, B: { arms: { ik: [-0.24, 0.92], gw: 0.125, palm: 'pro', pole: [0, 1, 1] } } });
    variant('declineSmith', 'decline', { smith: true });
    // ---- Press de pie / máquina ----
    var ST = { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.15 } };
    // Press con disco (Svend): el disco apretado entre las palmas delante del pecho y empuje al frente
    variant('svendPress', 'frontRaise', { load: 'plate', plateAtHands: 'squeeze', p: ['pecs'], s: ['deltsF', 'triceps'],
      A: Object.assign({}, ST, { arms: { relC: [0.39, -0.13], gw: 0.022, palm: [0, 0, -1], pole: [-0.5, -1, 0.3] } }), B: Object.assign({}, ST, { arms: { relC: [0.62, -0.1], gw: 0.022, palm: [0, 0, -1], pole: [-0.5, -1, 0.3], straight: 1 } }) });
    // Press de pecho con banda: la banda rodea la espalda por detrás de los hombros
    variant('bandChestPress', 'frontRaise', { load: 'none', bands: [['handL', { at: 'axL', s: -0.04, u: -0.12, f: 0.08 }, { at: 'backL', f: 0.02, u: -0.06 }, { at: 'backR', f: 0.02, u: -0.06 }, { at: 'axR', s: -0.04, u: -0.12, f: 0.08 }, 'handR']], p: ['pecs'], s: ['deltsF', 'triceps'],
      A: Object.assign({}, ST, { arms: { relC: [0.15, -0.13], gw: 0.21, palm: 'neu', pole: [-1, -0.4, 0.4] } }), B: Object.assign({}, ST, { arms: { relC: [0.52, -0.1], gw: 0.17, palm: 'neu', pole: [-1, -0.4, 0.4] } }) });
    // Press declinado en máquina: los agarres bajan en diagonal hacia la parte baja del pecho
    variant('chestPressDecline', 'chestPress', { s: ['triceps', 'deltsF'], A: { arms: { ik: [0.05, 0.8], gw: 0.27, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } }, B: { arms: { ik: [0.31, 0.76], gw: 0.24, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } } });
    // Press envolvente: los agarres convergen delante del pecho
    variant('chestPressConverge', 'chestPress', { B: { arms: { ik: [0.32, 0.9], gw: 0.1, pole: [-1, -0.5, 0.45], palm: [0, 0, -1] } } });
    // ---- Aperturas ----
    // Con banda: anclada detrás a la altura de los hombros; abrir y cerrar con los codos apenas flexionados
    variant('bandFly', 'cableFly', { load: 'none', stack: false, twinPos: null, bands: [[[-0.6, 1.36, -0.8], { at: 'handL', s: 0.03 }], [[-0.6, 1.36, 0.8], { at: 'handR', s: 0.03 }]], boxes: [[-0.64, 1.6, -0.8, 0.07, 0.07, 0, 1], [-0.64, 1.6, 0.8, 0.07, 0.07, 0, 1]], /* postes donde se ata cada banda */ s: ['pecsU', 'deltsF'],
      A: Object.assign({}, ST, { legsL: null, legsR: null, arms: { relC: [0.0, -0.03], gw: 0.6, palm: [0.4, 0, -1], pole: [-0.4, -1, 0.3], straight: 0.85 } }),
      B: Object.assign({}, ST, { legsL: null, legsR: null, arms: { relC: [0.5, -0.05], gw: 0.07, palm: [0, 0, -1], pole: [-0.4, -1, 0.3], straight: 0.85 } }) });
    // Aperturas en banco declinado: manos sobre el pecho que abren en arco
    variant('flyDecline', 'decline', { load: 'hands', p: ['pecs'], s: ['deltsF'], M: Object.assign({}, P.decline.A, { arms: { relC: [0.4, -0.05], gw: 0.47, palm: [0, 0.6, -0.8], pole: [0.2, -0.3, 1] } }),
      A: { arms: { relC: [0.56, -0.05], gw: 0.1, palm: [0, 0, -1], pole: [0.2, -0.3, 1] } }, B: { arms: { relC: [0.1, -0.05], gw: 0.67, palm: [0, 1, -0.3], pole: [0.2, -0.3, 1] } } });
    // En TRX: inclinado hacia delante con el cuerpo recto; los brazos se abren y el cuerpo baja, se cierran y sube
    // cuerpo recto de los talones a los hombros, girando sobre la punta del pie; anclaje detrás y arriba: las correas tiran hacia atrás
    var TRXA = [-0.6, 2.6, 0];
    variant('trxFly', 'cableFly', { load: 'none', stack: false, twinPos: null, trx: TRXA, p: ['pecs'], s: ['deltsF', 'abs'], cam: { az: 40 },
      A: Object.assign(trxPlank(36, -0.35), { arms: { relC: [0.52, -0.02], gw: 0.24, palm: [0, 0, -1], pole: [-0.2, -0.3, 1] } }),
      M: Object.assign(trxPlank(42, -0.35), { arms: { relC: [0.42, -0.02], gw: 0.57, palm: [0, 0.2, -1], pole: [-0.2, -0.3, 1] } }),
      B: Object.assign(trxPlank(50, -0.35), { arms: { relC: [0.13, -0.02], gw: 0.72, palm: [0, 0.4, -1], pole: [-0.2, -0.3, 1] } }) });
    // Sentado en polea: sentado entre las dos poleas a media altura
    variant('cableFlySeated', 'cableFly', { scene: ['stool'], pulleyY: 1.05, s: ['pecsU', 'deltsF'],
      A: { hip: [-0.04, 0.52], torso: 2, legsL: null, legsR: null, legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ik: [0.06, 0.98, 0.7], pole: [-1, 0.35, 0.55], palm: [0.4, -0.1, -1] } },
      M: { hip: [-0.04, 0.52], torso: 2, legsL: null, legsR: null, legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ik: [0.35, 0.95, 0.58], pole: [-0.8, 0.2, 0.7], palm: [0.2, -0.05, -1] } }, // arco con el codo fijo: no es un press
      B: { hip: [-0.04, 0.52], torso: 2, legsL: null, legsR: null, legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ik: [0.5, 0.92, 0.07], pole: [-0.6, 0.1, 0.9], palm: [0, 0, -1] } } });
    // Cruce de polea a una mano: polea alta a la derecha; la mano cruza por delante del cuerpo
    variant('cableFlyOne', 'cableFly', { side: 'R', load: 'cableR', twinPos: null, towerPos: [0.05, 1.17], anchor: [0.05, 2.05, 1.1], cam: { az: 120 },
      A: null, B: null, M: null, keys: (function () { function p(h, po, pa) { return Object.assign(cloneP(P.cableFly.A), { arms: null, armsR: { ik: h, pole: po, palm: pa }, armsL: { ik: [0.04, 1.0, 0.24], palm: 'neu', pole: [-0.6, 0, 1] } }); }
        var a = p([0.2, 1.38, 0.7], [-1, 0.35, 0.55], [0.4, -0.1, -1]), m = p([0.55, 1.18, 0.36], [-0.8, 0.2, 0.75], [0.2, 0, -1]), n = p([0.55, 1.11, 0.08], [-0.7, 0.15, 0.85], [0.1, 0, -1]), b = p([0.44, 1.1, -0.15], [-0.6, 0.1, 0.9], [0, 0, -1]); return [[0, a], [0.08, a], [0.22, m], [0.33, n], [0.45, b], [0.55, b], [0.67, n], [0.78, m], [0.92, a], [1, a]]; })() }); // cruza la línea media en arco, con el codo casi fijo
    // Estiramiento de pectoral en el marco de una puerta: antebrazo derecho vertical apoyado, el tronco gira hacia el otro lado
    variant('pecStretch', 'frontRaise', { side: 'R', load: 'none', stack: false, p: ['pecs'], s: ['deltsF'], boxes: [[0.07, 2.1, 0.47, 0.06, 0.1, 0, 1]], cam: { az: 70 },
      A: Object.assign({}, ST, { twist: 6, armsR: { ik: [-0.03, 1.66, 0.45], palm: [1, 0, 0], pole: [-0.3, -1, 0.6] }, armsL: { rel: [0.03, HANG, 0.05], palm: 'neu' }, arms: null }),
      B: Object.assign({}, ST, { twist: 20, armsR: { ik: [-0.05, 1.66, 0.45], palm: [1, 0, 0], pole: [-0.3, -1, 0.6] }, armsL: { rel: [0.03, HANG, 0.05], palm: 'neu' }, arms: null }) });
    // Vuelta al mundo con mancuernas: tumbado, los brazos estirados giran en arco de la cadera a por encima de la cabeza
    (function () {
      function aw(up, fwd, gw) { return { arms: { relC: [fwd, up], gw: gw, palm: 'sup', pole: [0, 1, 0.4], straight: 0.85 } }; }
      var b0 = P.fly.A, base = { hip: b0.hip, torso: b0.torso, legs: b0.legs };
      variant('aroundWorldDb', 'fly', { twP: 90, M: null, A: null, B: null, s: ['deltsF', 'lats'], period: 4200,
        keys: [[0, Object.assign({}, base, aw(-0.44, 0.12, 0.26))], [0.25, Object.assign({}, base, aw(0.02, 0.1, 0.62))], [0.5, Object.assign({}, base, aw(0.5, 0.12, 0.2))], [0.75, Object.assign({}, base, aw(0.02, 0.1, 0.62))], [1, Object.assign({}, base, aw(-0.44, 0.12, 0.26))]] });
    })();
    // ---- Hombro ----
    variant('plateOverhead', 'frontRaise', { load: 'plate', plateAtHands: 'grip', s: ['deltsS', 'traps'], A: { arms: { ua: 24, fa: 26, palm: 'neu' } }, B: { arms: { ua: 172, fa: 174, palm: 'neu' } } });
    variant('frontRaisePlate', 'frontRaise', { load: 'plate', plateAtHands: 'grip' }); arms('frontRaisePlate', function (a) { return { palm: 'neu', ua: Math.max(a.ua, 24), fa: Math.max(a.fa, 26) }; });
    variant('frontRaiseBand', 'frontRaise', { load: 'none', bands: [[{ at: 'footL', f: 0.1 }, 'handL'], [{ at: 'footR', f: 0.1 }, 'handR']] });
    variant('lateralRaiseBand', 'lateralRaise', { load: 'none', stack: false, bands: [[{ at: 'footL', s: 0.05 }, 'handL'], [{ at: 'footR', s: 0.05 }, 'handR']] }); // cada banda en su pie: cruzadas atravesaban las pantorrillas
    variant('lateralRaiseSeated', 'lateralRaise', { scene: ['stool'], stack: false, A: { hip: [-0.04, 0.52], legs: { ik: [0.36, ANK], fw: 0.16 } }, B: { hip: [-0.04, 0.52], legs: { ik: [0.36, ANK], fw: 0.16 } } });
    // Elevaciones frontales en TRX: inclinado hacia atrás de cara al anclaje; al subir los brazos estirados el cuerpo se endereza
    variant('trxFrontRaise', 'frontRaise', { twP: 0, load: 'none', stack: false, trx: [1.25, 2.35, 0], s: ['deltsS', 'abs', 'traps'], cam: { az: 40 },
      A: { hip: [-0.24, 0.87], torso: -24, head: 8, legs: { ik: [0.12, ANK], fw: 0.12 }, arms: { relC: [0.52, 0.0], gw: 0.12, palm: 'pro', straight: 0.95 } },
      B: { hip: [-0.13, 0.94], torso: -10, head: 4, legs: { ik: [0.12, ANK], fw: 0.12 }, arms: { relC: [0.18, 0.5], gw: 0.14, palm: 'pro', straight: 0.95 } } });
    // Estiramiento de deltoides: el brazo derecho cruza por delante del pecho y la mano izquierda lo sujeta por encima del codo
    variant('deltStretch', 'frontRaise', { side: 'R', load: 'none', stack: false, p: ['deltsR'], s: ['deltsS', 'traps'], cam: { az: 50 },
      A: Object.assign({}, ST, { armsR: { ik: [0.3, 1.36, -0.22], palm: [0, 0, -1], pole: [1, -0.2, 0.3] }, armsL: { ik: [0.3, 1.33, 0.02], palm: [0, 0, 1], pole: [0.5, -1, 0.4] }, arms: null }),
      B: Object.assign({}, ST, { armsR: { ik: [0.28, 1.36, -0.25], palm: [0, 0, -1], pole: [1, -0.2, 0.3] }, armsL: { ik: [0.28, 1.33, 0], palm: [0, 0, 1], pole: [0.5, -1, 0.4] }, arms: null }) });
    // Separación de banda: brazos estirados delante a la altura de los hombros; la banda se abre hasta tocar el pecho
    variant('bandPullApart', 'frontRaise', { load: 'none', bands: [['handL', { at: 'chest', f: 0.06 }, 'handR']], p: ['deltsR'], s: ['traps', 'deltsS'],
      A: Object.assign({}, ST, { arms: { relC: [0.52, -0.06], gw: 0.15, palm: 'pro', straight: 0.95 } }), B: Object.assign({}, ST, { arms: { relC: [0.12, -0.06], gw: 0.6, palm: 'pro', straight: 0.95 } }) });
    // Estiramiento de bíceps: brazos estirados por detrás, manos juntas y palmas hacia abajo; pecho abierto
    variant('bicepStretch', 'frontRaise', { load: 'none', stack: false, p: ['biceps'], s: ['deltsF', 'pecs'], cam: { az: 60 },
      A: Object.assign({}, ST, { arms: { ik: [-0.3, 0.88], gw: 0.015, palm: 'neu', pole: [-0.3, 0, 1], straight: 0.95 } }), B: Object.assign({}, ST, { torso: 6, arms: { ik: [-0.42, 1.03], gw: 0.015, palm: 'neu', pole: [-0.3, 0, 1], straight: 0.95 } }) });
    // Flexión lateral sin peso: manos en la cadera; el tronco se inclina hacia la derecha y vuelve
    variant('sideBend', 'sideBendDb', { load: 'none',
      A: { lean: -6, armsL: null, armsR: null, arms: { ik: [0.02, 1.03], gw: 0.23, palm: 'neu', pole: [-1, -0.4, 0.7] } }, B: { lean: 30, armsL: null, armsR: null, arms: { ik: [0.02, 1.03], gw: 0.23, palm: 'neu', pole: [-1, -0.4, 0.7] } } });
    // Landmine 180: brazos estirados sujetando el extremo de la barra; arco de un lado al otro girando el tronco
    (function () {
      function lm(x, y, z, tw) { return { hip: STAND, torso: 2, twist: tw, legs: { ik: [0, ANK], fw: 0.19 }, armsR: { ik: [x, y, z + 0.035], palm: [0, -0.4, -1], straight: 0.9 }, armsL: { ik: [x, y, -(z - 0.035)], palm: [0, -0.4, -1], straight: 0.9 } }; }
      var Rr = lm(0.26, 0.98, 0.42, -50), Mm = lm(0.5, 1.32, 0, 0), Ll = lm(0.26, 0.98, -0.42, 50);
      variant('landmine180', 'lateralRaise', { load: 'landmine', minePivot: [1.55, 0.07, 0], mineBoth: true, mineOver: 0.15, minePlateR: 0.16, stack: false, bakeBar: false, p: ['obliques'], s: ['abs', 'deltsF'], A: null, B: null, period: 3200, cam: { az: 70 },
        keys: [[0, Mm], [0.25, Rr], [0.5, Mm], [0.75, Ll], [1, Mm]] });
    })();
    // Leñador de abajo arriba en polea: polea baja a la derecha; desde fuera de la rodilla derecha hasta encima del hombro izquierdo
    (function () {
      function hands(x, y, z) { return { armsR: { ik: [x, y, z + 0.035], palm: [0, -0.3, -1], straight: 0.9, pole: [0, -1, 0.3] }, armsL: { ik: [x, y, -(z - 0.035)], palm: [0, -0.3, -1], straight: 0.9, pole: [0, -1, 0.3] } }; }
      function lg(lf) { return { legsR: { ik: [0.0, ANK, 0.22], fw: 0.22, toe: 10 }, legsL: lf ? { ik: [-0.02, ANK + 0.045, 0.22], fw: 0.22, foot: 32, toe: -28 } : { ik: [0.0, ANK, 0.22], fw: 0.22, toe: 10, foot: 0 } }; }
      var lo = Object.assign({ hip: [-0.08, 0.76], torso: 42, head: 12, twist: -40 }, lg(false), hands(0.3, 0.68, 0.3));
      var md = Object.assign({ hip: [-0.02, 0.9], torso: 14, head: 0, twist: 0 }, lg(false), hands(0.42, 1.18, -0.1));
      var hi = Object.assign({ hip: [0, 0.95], torso: 0, head: -10, twist: 38 }, lg(true), hands(0.29, 1.62, -0.24));
      variant('woodchopLowHigh', 'woodchop', { towerPos: [0.1, 1.02], anchor: [0.1, 0.16, 0.9], keys: [[0, lo], [0.1, lo], [0.27, md], [0.45, hi], [0.55, hi], [0.78, md], [0.95, lo], [1, lo]] });
      cam2('woodchopLowHigh', 40, 12);
    })();
    // Rotación de tronco en máquina: sentado con las piernas fijas; gira el tronco a un lado sujetando las asas
    variant('torsoRotationMachine', 'lateralRaise', { load: 'grips', leverFrame: 'overhead', stack: true, scene: ['stool'], machinePos: [-0.75, -0.55, 0], p: ['obliques'], s: ['abs'], cam: { az: 25, y: 0.9 },
      A: { hip: [-0.06, 0.52], torso: -2, twist: -26, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.44, -0.12], gw: 0.2, palm: 'neu', pole: [-1, -0.4, 0.4] } },
      B: { hip: [-0.06, 0.52], torso: -2, twist: 26, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.44, -0.12], gw: 0.2, palm: 'neu', pole: [-1, -0.4, 0.4] } } });
    // ---- Por encima de la cabeza ----
    // Flexiones en pino (contra la pared) y pino: el cuerpo entero invertido (giro de 180º); las manos fijas en el suelo
    (function () {
      function hs(hipY, st, hx, pl) { return { hip: [0, hipY], torso: 0, head: 6, roll: [180, 0, 2.07, 0], legs: { th: 0, sh: 0, fw: 0.08, foot: 20 }, arms: { ik: [hx == null ? 0.02 : hx, 1.95], gw: 0.27, palm: [0, -1, 0], pole: pl || [0.4, -1, 0.5], straight: st, hand: 'flat', flatDir: [1, 0, 0.1] } }; }
      var W = [[-0.22, 2.6, 0, 0.08, 1.4, 2.6, 1]];
      variant('hspu', 'ohp', { load: 'none', stack: false, p: ['deltsF', 'triceps'], s: ['deltsS', 'traps', 'abs'], boxes: W, A: hs(0.97, 1, 0.05), B: hs(1.22, 0, -0.05, [-0.3, -1, 1.0]), cam: { az: 55, y: 1.0 } });
      variant('handstand', 'ohp', { load: 'none', stack: false, p: ['deltsF', 'abs'], s: ['triceps', 'traps', 'forearms'], boxes: W, A: hs(0.97, 1), B: hs(0.985, 1), cam: { az: 55, y: 1.0 } });
    })();
    // Press de hombro con kettlebell (a una mano): desde la posición de rack hasta el bloqueo arriba; la otra mano en la cadera
    (function () {
      var b = { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.14 } }, rk = relIk(b, [0.17, 0.02]), up = relIk(b, [0.02, 0.5]);
      var free = { ik: [0.04, 1.03, 0.22], palm: 'neu', pole: [-0.2, 0, 1] };
      variant('kbPress', 'ohp', { side: 'R', load: 'kb', kbHand: ['R', 'rack'], stack: false, p: ['deltsF'], s: ['triceps', 'deltsS', 'abs'],
        A: Object.assign({}, b, { armsR: { ik: [rk[0], rk[1], 0.2], palm: 'neu', pole: [0.3, -1, 0.15] }, armsL: free, arms: null, kbRack: 1 }),
        B: Object.assign({}, b, { armsR: { ik: [up[0], up[1], 0.17], palm: 'pro', pole: [0.4, -1, 0.5], straight: 1 }, armsL: free, arms: null, kbRack: 1 }) });
    })();
    // Olímpicos derivados: arrancada colgante, arrancada de potencia, envión en tijera y press bajo la barra
    (function () {
      var S = P.snatch.keys, D1 = S[10][1], S2 = S[3][1], S3 = S[4][1], S4 = S[5][1], S5 = S[6][1], S6 = S[8][1];
      variant('hangSnatch', 'snatch', { keys: [[0, D1], [0.08, D1], [0.16, S2], [0.195, S3], [0.28, S4], [0.36, S5], [0.42, S5], [0.55, S6], [0.64, S6], [0.82, D1], [1, D1]] });
      var p5 = cloneP(S5); p5.hip = [-0.12, 0.74]; p5.torso = 12; p5.legs = { ik: [-0.02, ANK], fw: 0.18, toe: 15 };
      var s0 = shoAt(p5); p5.arms = cloneP(S6.arms); p5.arms.ik = relIk(p5, [-0.06, 0.5]);
      variant('powerSnatch', 'snatch', { keys: S.map(function (k) { return [k[0], k[1] === S5 ? p5 : k[1]]; }) });
      var C = P.cleanJerk.keys, C6 = C[10][1], dip = C[12][1], drv = C[13][1], spl = C[15][1], rec = C[17][1], lck = C[18][1]; // índices de cleanJerk: al añadir claves allí, revisar estos
      variant('splitJerk', 'cleanJerk', { thumb: 0.32, period: 4200, keys: [[0, C6], [0.1, C6], [0.2, dip], [0.26, drv], [0.33, spl], [0.42, spl], [0.52, rec], [0.6, lck], [0.66, lck], [0.85, C6], [1, C6]] });
      variant('pressUnder', 'snatch', { s: ['deltsF', 'triceps', 'traps'], thumb: 0.5, period: 3600, keys: (function () { var U = Object.assign({}, S6, { hip: [S6.hip[0], S6.hip[1] - 0.035], head: 10, arms: { ik: [-0.13, 1.44], gw: 0.42, pole: [0.2, -1, 0.6], palm: 'pro' } }); /* sale con la barra sobre los trapecios (codos doblados) y se mete debajo con los brazos bloqueados */ return [[0, U], [0.1, U], [0.45, S5], [0.55, S5], [0.9, U], [0.95, U], [1, U]]; })() });
    })();
    // ---- Flexiones ----
    var PU = P.pushup;
    function pu(k, A, B, ov) { variant(k, 'pushup', Object.assign({ A: A, B: B }, ov || {})); }
    // A una mano: pies muy abiertos, la mano bajo el pecho y la otra a la espalda
    pu('pushupOneArm', { hip: [-0.08, 0.47], torso: 75, twist: 8, legs: { ik: [-0.92, 0.207], fw: 0.3, foot: 65, pole: [0, -1, 0] }, armsR: { ik: [0.33, 0.06, 0.07], pole: [-1, 0.3, 0.6], hand: 'flat', flatDir: [1, 0, 0.15] }, armsL: { relC: [-0.03, -0.41], gw: 0.12, palm: [0, 1, 0], pole: [0, 1, 0.3] }, arms: null },
      { hip: [-0.03, 0.315], torso: 85, twist: 12, legs: { ik: [-0.92, 0.207], fw: 0.3, foot: 65, pole: [0, -1, 0] }, armsR: { ik: [0.33, 0.06, 0.07], pole: [-1, 0.3, 0.6], hand: 'flat', flatDir: [1, 0, 0.15] }, armsL: { relC: [-0.03, -0.41], gw: 0.12, palm: [0, 1, 0], pole: [0, 1, 0.3] }, arms: null },
      { side: 'R', both: ['abs', 'obliques'], s: ['triceps', 'deltsF', 'abs', 'obliques'] });
    // Agarre cerrado: manos bajo los hombros y codos pegados al cuerpo
    pu('pushupClose', cloneP(PU.A), cloneP(PU.B), { p: ['triceps', 'pecs'], s: ['deltsF', 'abs'] }); arms('pushupClose', function () { return { gw: 0.17, pole: [-1, 0.15, 0.12] }; });
    // De rodillas: rodillas en el suelo y cuerpo recto de las rodillas a los hombros
    pu('pushupKnee', { hip: [-0.078, 0.332], torso: 57, legs: { th: -55, sh: -100, fw: 0.1, foot: 60 }, arms: cloneP(PU.A.arms) }, { hip: [-0.03, 0.225], torso: 75, legs: { th: -72, sh: -95, fw: 0.1, foot: 60 }, arms: cloneP(PU.A.arms) });
    // En anillas: las manos sobre las anillas a unos centímetros del suelo
    pu('pushupRings', { hip: [-0.08, 0.535], torso: 71, legs: cloneP(PU.A.legs), arms: { ik: [0.33, 0.16], gw: 0.27, pole: [-1, 0.3, 0.45], palm: [0, 0, -1] } }, { hip: [-0.03, 0.385], torso: 82, legs: cloneP(PU.A.legs), arms: { ik: [0.33, 0.16], gw: 0.27, pole: [-1, 0.3, 0.45], palm: [0, 0, -1] } }, { rings: 2.4 });
    // En pica: cadera alta en V invertida; la cabeza baja hacia el suelo entre las manos
    pu('pikePushup', { hip: [-0.19, 0.81], torso: 124, head: 20, legs: { ik: [-0.68, ANK], fw: 0.12, foot: 25, pole: [0, -1, 0.15] }, arms: { ik: [0.36, 0.06], gw: 0.27, pole: [-1, 0.3, 0.45], hand: 'flat', flatDir: [1, 0, 0.15] } },
      { hip: [-0.1, 0.75], torso: 136, head: 24, legs: { ik: [-0.68, ANK], fw: 0.12, foot: 25, pole: [0, -1, 0.15] }, arms: { ik: [0.36, 0.06], gw: 0.27, pole: [-1, 0.3, 0.45], hand: 'flat', flatDir: [1, 0, 0.15] } }, { p: ['deltsF', 'triceps'], s: ['pecsU', 'traps'], cam: { az: 30, y: 0.5 } });
    // Perro boca abajo: cadera alta, piernas y brazos estirados, talones hacia el suelo (se mantiene respirando)
    pu('downDog', { hip: [-0.22, 0.85], torso: 128, head: 30, legs: { ik: [-0.68, ANK], fw: 0.12, foot: 12, pole: [0, -1, 0.15] }, arms: { ik: [0.38, 0.06], gw: 0.27, pole: [1, 0, 1], hand: 'flat', flatDir: [1, 0, 0.15], straight: 1 } },
      { hip: [-0.24, 0.87], torso: 126, head: 30, legs: { ik: [-0.68, ANK], fw: 0.12, foot: 12, pole: [0, -1, 0.15] }, arms: { ik: [0.38, 0.06], gw: 0.27, pole: [1, 0, 1], hand: 'flat', flatDir: [1, 0, 0.15], straight: 1 } }, { p: ['hams', 'calves'], s: ['deltsF', 'lats'], cam: { az: 30, y: 0.5 } });
  })();

  // lote variants_b9.js
  // ================= Lote 9 (Hevy): brazos y fondos =================
  (function () {
    var ST = { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.14 } }, HANGR = { rel: [0.03, HANG, 0.06], palm: 'neu' };
    function st(o) { return Object.assign({}, ST, o); }
    var dn = { ua: 2, fa: 4, palm: 'sup' }, up = { ua: 10, fa: 150, palm: 'sup' };
    // Curl a una mano con mancuerna: solo el brazo derecho; el izquierdo relajado
    variant('curlOne', 'curl', { side: 'R', load: 'handR', A: st({ armsR: dn, armsL: HANGR, arms: null }), B: st({ armsR: up, armsL: HANGR, arms: null }) });
    // Curl alto en polea: entre dos poleas a la altura de los hombros, brazos en cruz; los antebrazos se doblan hacia las orejas
    variant('cableCurlHigh', 'cableFly', { p: ['biceps'], s: ['brachiorad', 'deltsS'], pulleyY: 1.48, cam: { az: 70 },
      A: st({ legsL: null, legsR: null, arms: { ua: 86, fa: 92, plane: 'f', palm: [0, 1, 0] } }), B: st({ legsL: null, legsR: null, arms: { ua: 86, fa: 205, plane: 'f', palm: [0, 1, 0] } }) });
    // Curl arrastrado: la barra sube pegada al cuerpo y los codos van hacia atrás
    variant('curlDrag', 'curl', { s: ['brachiorad', 'deltsR'], A: st({ arms: { ik: [0.06, 0.82], gw: 0.21, palm: 'sup', pole: [-1, -0.6, 0.3] } }), B: st({ arms: { ik: [0.13, 1.18], gw: 0.21, palm: 'sup', pole: [-1, -0.6, 0.3] } }) });
    // Curl camarero: una mancuerna en vertical sujeta con las dos palmas bajo el disco de arriba
    var hp = function (fw, upv, gw, palm) { return { relC: [fw, upv], gw: gw, palm: palm, pole: [0, -1, 0.25] }; };
    variant('curlWaiter', 'curl', { load: 'goblet', A: st({ arms: hp(0.24, -0.42, 0.035, 'neu') }), B: st({ arms: hp(0.3, -0.02, 0.035, 'neu') }) });
    // Curl con disco: agarrado por los lados a las 3 y a las 9
    variant('curlPlate', 'curl', { load: 'plate', plateAtHands: 'grip', A: st({ arms: hp(0.18, -0.52, 0.16, 'neu') }), B: st({ arms: hp(0.32, -0.04, 0.16, 'neu') }) });
    // Curl con kettlebell: las dos manos en el asa
    variant('curlKb', 'curl', { load: 'kb', A: st({ arms: hp(0.16, -0.5, 0.05, 'sup') }), B: st({ arms: hp(0.345, -0.06, 0.05, 'sup') }) });
    P.curl.eqOv = Object.assign({}, P.curl.eqOv, { kettlebell: function () { return { load: 'kb', A: P.curlKb.A, B: P.curlKb.B }; } }); // curl con kettlebell = las dos manos en el asa, como curlKb
    // Concentrado con agarre inverso (prono): braquiorradial
    variant('concentrationCurlRev', 'concentrationCurl', { p: ['brachiorad'], s: ['biceps', 'forearmExt'] });
    P.concentrationCurlRev.keys = concKeys('pro', -0.18); // prono: la mancuerna va atravesada, necesita más hueco entre las piernas
    // Curl cruzado (martillo): cada mancuerna sube cruzando hacia el hombro contrario, alternando
    (function () {
      var hang = { rel: [0.02, HANG, 0.09], palm: 'neu', pole: [0, -1, 0.15] }, x = { rel: [0.385, -0.04, -0.26], palm: 'neu', pole: [0, -1, 0.15] };
      var R0 = st({ armsR: hang, armsL: hang }), R1 = st({ armsR: x, armsL: hang }), L1 = st({ armsR: hang, armsL: x });
      variant('curlCross', 'curl', { p: ['brachiorad', 'biceps'], s: ['forearms'], A: null, B: null, period: 4000, keys: [[0, R0], [0.22, R1], [0.48, R0], [0.72, L1], [0.98, R0], [1, R0]] });
    })();
    // Curl de bíceps en TRX: de cara al anclaje, inclinado hacia atrás; al doblar los codos el cuerpo sube
    variant('trxCurl', 'curl', { load: 'none', stack: false, trx: [1.25, 2.35, 0], s: ['brachiorad', 'deltsR', 'abs'], cam: { az: 40 },
      A: { hip: [-0.26, 0.84], torso: -28, head: 8, legs: { ik: [0.14, ANK], fw: 0.12 }, arms: { relC: [0.52, 0.05], gw: 0.12, palm: 'sup', straight: 0.95, pole: [0, -1, 0.3] } },
      B: { hip: [-0.16, 0.91], torso: -14, head: 4, legs: { ik: [0.14, ANK], fw: 0.12 }, arms: { relC: [0.2, 0.27], gw: 0.14, palm: 'sup', pole: [0.4, -1, 0.3] } } });
    // Curl en polea a una mano: polea baja delante, solo el brazo derecho
    variant('curlCableOne', 'curl', { side: 'R', load: 'cableR', towerPos: [0.85, 0.34], anchor: [0.78, 0.14, 0.36], A: st({ armsR: { ua: 22, fa: 27, palm: 'sup' }, armsL: HANGR, arms: null }), B: st({ armsR: up, armsL: HANGR, arms: null }) });
    // Curl martillo con banda: la banda pisada con los dos pies
    variant('curlHammerBand', 'curlHammer', { load: 'none', stack: false, bands: [[{ at: 'footL', f: 0.1 }, 'handL'], [{ at: 'footR', f: 0.1 }, 'handR']] });
    // con polea: abajo las manos ~12 cm delante de los muslos (el cable/barra no cruza las piernas); el martillo con cuerda
    ['curl', 'curlHammer', 'curlReverse'].forEach(function (k) { P[k].eqOv = Object.assign({}, P[k].eqOv, { cable: function (d) { return Object.assign(k === 'curlHammer' ? { rope: true } : { handleW: 0.42 } /* barra recta que llega a las dos manos */, { A: Object.assign({}, d.A, { arms: Object.assign({}, d.A.arms, { ua: 14, fa: 17 }) }) }); } }); });
    P.curlHammerBand.A = Object.assign({}, P.curlHammerBand.A, { arms: Object.assign({}, P.curlHammerBand.A.arms, { ua: 14, fa: 17 }) }); // la banda va por delante del muslo
    // Curl Zottman: sube con las palmas arriba, gira arriba a palmas abajo y baja así; gira de nuevo abajo
    variant('curlZottman', 'curl', { load: 'hands', p: ['biceps', 'brachiorad'], s: ['forearmExt'], A: null, B: null, period: 4200,
      keys: [[0, st({ arms: { ua: 2, fa: 4, palm: 'sup' } })], [0.38, st({ arms: { ua: 10, fa: 144, palm: 'sup' } })], [0.48, st({ arms: { ua: 10, fa: 144, palm: 'pro' } })], [0.9, st({ arms: { ua: 2, fa: 4, palm: 'pro' } })], [1, st({ arms: { ua: 2, fa: 4, palm: 'sup' } })]] });
    // Curl de muñeca por detrás con barra: la barra cuelga detrás de los glúteos; solo se mueven las muñecas
    variant('wristCurlBehind', 'curl', { p: ['forearmFlex'], s: ['forearms'], cam: { az: -130, el: 10 },
      A: st({ arms: { rel: [-0.07, HANG + 0.02, 0.0], palm: 'pro', wrist: 0 } }), B: st({ arms: { rel: [-0.07, HANG + 0.02, 0.0], palm: 'pro', wrist: 48 } }) });
    // Sentadilla hack con barra: la barra cuelga detrás de las piernas con los brazos estirados; tronco casi vertical
    var HSA = { rel: [-0.09, HANG + 0.02, 0.0], palm: 'pro' };
    variant('hackSquatBar', 'deadlift', { keys: null, p: ['quads'], s: ['glutes', 'adductors', 'hams', 'forearms', 'traps'], thumb: 0.45, cam: { az: -150, el: 10 },
      A: { hip: STAND, torso: 6, legs: { ik: [0.04, ANK], fw: 0.15 }, arms: HSA }, B: { hip: [-0.2, 0.5], torso: 28, head: -10, legs: { ik: [0.04, ANK], fw: 0.15 }, arms: HSA } });
    // Rodillo de muñecas: brazos estirados al frente; las muñecas giran alternando y la cuerda se enrolla
    variant('wristRoller', 'curl', { load: 'none', stack: false, wristRoller: true, p: ['forearmFlex', 'forearmExt'], s: ['deltsF'], A: null, B: null, period: 1400, cam: { az: 60 },
      keys: [[0, st({ armsR: { relC: [0.5, 0.005], gw: 0.2, palm: 'pro', straight: 0.95, wrist: 35 }, armsL: { relC: [0.5, -0.105], gw: 0.2, palm: 'pro', straight: 0.95, wrist: -30 } })],
        [0.5, st({ armsR: { relC: [0.5, -0.105], gw: 0.2, palm: 'pro', straight: 0.95, wrist: -30 }, armsL: { relC: [0.5, 0.005], gw: 0.2, palm: 'pro', straight: 0.95, wrist: 35 } })],
        [1, st({ armsR: { relC: [0.5, 0.005], gw: 0.2, palm: 'pro', straight: 0.95, wrist: 35 }, armsL: { relC: [0.5, -0.105], gw: 0.2, palm: 'pro', straight: 0.95, wrist: -30 } })]] });
    // ---- Tríceps por encima de la cabeza ----
    // Halo con kettlebell: la pesa, cogida por el asa boca abajo, rodea la cabeza
    (function () {
      // las manos van juntas en los cuernos del asa y la pesa cuelga: rodea la cabeza a su altura (antes pasaba con los brazos estirados por encima)
      function hh(x, y, z, a, pR, pL, shr, head, tw, ln) { var c = 0.04 * Math.cos(rad(a)), s = 0.04 * Math.sin(rad(a)); return Object.assign(st({ armsR: { ik: [x - s, y, z + c], palm: [0, 0, -1], pole: pR }, armsL: { ik: [x + s, y, -(z - c)], palm: [0, 0, -1], pole: pL } }), { shr: shr, head: head, twist: tw || 0, lean: ln || 0 }); }
      var F = hh(0.27, 1.45, 0, 0, [0, -1, 0.4], [0, -1, 0.4], 0, 0),
        Q = hh(0.27, 1.7, 0.18, 40, [0.4, -0.3, 1], [1, 0.6, 0.3], 0.035, 0, -12, 8),
        S = hh(0.1, 1.78, 0.25, 20, [0.4, 0, 1], [1, 1, 0.2], 0.07, 12, -12, 12),
        T = hh(-0.13, 1.77, 0.2, 10, [0.3, 0.5, 1], [0.6, 1, 0.2], 0.07, 18, -6, 8),
        B = hh(-0.2, 1.72, 0, 0, [0.5, 1, 0.5], [0.5, 1, 0.5], 0.04, 14),
        Q2 = hh(0.27, 1.7, -0.18, -40, [1, 0.6, 0.3], [0.4, -0.3, 1], 0.035, 0, 12, -8),
        S2 = hh(0.1, 1.78, -0.25, -20, [1, 1, 0.2], [0.4, 0, 1], 0.07, 12, 12, -12),
        T2 = hh(-0.13, 1.77, -0.2, -10, [0.6, 1, 0.2], [0.3, 0.5, 1], 0.07, 18, 6, -8);
      variant('kbHalo', 'ohExt', { load: 'kb', kbDown: true, p: ['deltsF', 'triceps'], s: ['deltsS', 'traps', 'abs'], A: null, B: null, period: 3600, cam: { az: 40 },
        keys: [[0, F], [0.13, Q], [0.25, S], [0.38, T], [0.5, B], [0.62, T2], [0.75, S2], [0.87, Q2], [1, F]] });
    })();
    // Extensión de tríceps en TRX: de espaldas al anclaje, inclinado hacia delante; las manos van a la frente y se extienden
    variant('trxTriceps', 'ohExt', { load: 'none', stack: false, trx: [-0.6, 2.6, 0], cam: { az: 10 } /* de lado: las correas se ven pasar sobre la cabeza hasta las manos */,
      A: Object.assign(trxPlank(36, -0.35), { arms: { relC: [0.55, 0.12], gw: 0.27, palm: 'pro', pole: [0.8, -0.6, 0.1] } }), // manos al ancho de hombros: las correas pasan junto a la cabeza, no por ella
      B: Object.assign(trxPlank(50, -0.35), { arms: { relC: [0.17, 0.41], gw: 0.27, palm: 'pro', pole: [0.8, -0.6, 0.1] } }) }); // manos a la frente y por fuera de la cabeza: la correa pasa junto a las orejas
    // Press (extensión) de tríceps sentado con mancuerna
    variant('ohExtSeated', 'ohExt', { scene: ['stool'], stack: false, A: { hip: [-0.04, 0.52], legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ua: 172, fa: 178, uaIn: -5, faIn: 20, gw: 0.056, palm: 'pro', pin: 1 } }, B: { hip: [-0.04, 0.52], legs: { ik: [0.36, ANK], fw: 0.16 }, arms: { ua: 165, fa: 290, uaIn: -20, faIn: 35, gw: 0.056, palm: 'pro', pin: 1 } } });
    // ---- Fondos ----
    variant('dipTriceps', 'dip', { p: ['triceps'], s: ['pecs', 'deltsF'], A: { torso: 3 }, B: { hip: [-0.04, 1.21], torso: 5 } });
    variant('dipTricepsWeighted', 'dipTriceps', { beltPlate: true });
    variant('dipAssisted', 'dip', { kneePlatform: [0.55, 0.35], stack: true, machinePos: [0.8, -0.6, 0], A: { legs: { th: 2, sh: -86, fw: 0.1, foot: 75 } }, B: { legs: { th: 2, sh: -86, fw: 0.1, foot: 75 } } });
    variant('dipTricepsAssisted', 'dipAssisted', { p: ['triceps'], s: ['pecs', 'deltsF'], A: { torso: 3 }, B: { hip: [-0.04, 1.215], torso: 5 } });
    variant('dipRings', 'dip', { scene: [], rings: 2.7, s: ['triceps', 'deltsF', 'abs'] });
    // Fondos en el suelo: sentado con las manos detrás; la cadera sube un poco y los codos se doblan hacia atrás
    variant('floorDip', 'dip', { p: ['triceps'], s: ['deltsF'], scene: ['mat'], cam: { az: 45, y: 0.4 },
      A: { hip: [0.05, 0.315], torso: -18, legs: { ik: [0.5, ANK], fw: 0.13 }, arms: { ik: [-0.11, 0.092], gw: 0.22, hand: 'flat', flatDir: [0.25, 0, 0.97], pole: [-1, 0.2, 0.3] } },
      B: { hip: [0.0, 0.15], torso: -24, legs: { ik: [0.5, ANK], fw: 0.13 }, arms: { ik: [-0.11, 0.092], gw: 0.22, hand: 'flat', flatDir: [0.25, 0, 0.97], pole: [-1, 0.2, 0.3] } } });
  })();
  // Remo al mentón con mancuernas: las mancuernas suben por delante y algo separadas del cuerpo
  variant('uprightRowDb', 'uprightRow', { load: 'hands', A: { arms: { rel: [0.1, HANG, 0.0], pole: [-0.2, 0.6, 1.4], palm: 'pro' } }, B: { arms: { rel: [0.24, -0.15, 0.04], pole: [-0.2, 0.4, 1.6], palm: 'pro' } } });

  // lote variants_b10.js
  // ================= Lote 10 (Hevy): espalda =================
  (function () {
    var ST = { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.14 } };
    function st(o) { return Object.assign({}, ST, o); }
    // ---- Jalones ----
    // Estiramiento de dorsal: manos en un poste delante, cadera atrás y brazos estirados por encima
    variant('latStretch', 'pulldown', { load: 'none', stack: false, scene: [], p: ['lats'], s: ['deltsR', 'triceps'], boxes: [[0.608, 1.9, 0, 0.034, 0.034, 0, 1], [0.6, 0.03, 0, 0.4, 0.4, 0, 1]], cam: { az: 40 },
      A: { hip: [-0.3, 0.88], torso: 62, head: -20, legs: { ik: [0, ANK], fw: 0.15 }, arms: { ik: [0.475, 1.12], gw: 0.04, palm: 'neu', straight: 1 } },
      B: { hip: [-0.36, 0.84], torso: 72, head: -24, legs: { ik: [0, ANK], fw: 0.15 }, arms: { ik: [0.475, 1.08], gw: 0.04, palm: 'neu', straight: 1 } } }); // las dos manos cierran sobre el poste
    // Jalón con banda (sentado) y de rodillas: la banda anclada en alto delante; los codos bajan hacia los costados
    var BH = [[[0.0, 2.282, -0.3], 'handL'], [[0.0, 2.282, 0.3], 'handR']]; // atada al travesaño de la barra de dominadas
    variant('bandPulldown', 'pulldown', { load: 'none', stack: false, scene: ['stool', 'pullFrame'], barY: 2.3, bands: BH, A: { arms: { relC: [0.12, 0.52], gw: 0.42, pole: [0, -1, 0.6], palm: 'pro' } } }); // arriba los brazos se estiran
    variant('bandPulldownKneel', 'pulldown', { load: 'none', stack: false, scene: ['pullFrame'], barY: 2.3, bands: BH,
      A: { hip: [-0.08, 0.55], torso: -4, legs: { th: 2, sh: -88, fw: 0.12, foot: 80 }, arms: { relC: [0.12, 0.52], gw: 0.42, pole: [0, -1, 0.6], palm: 'pro' } }, B: { hip: [-0.08, 0.55], torso: -14, legs: { th: 2, sh: -88, fw: 0.12, foot: 80 } } });
    // Jalón con brazos rectos con cuerda
    variant('straightArmPulldownRope', 'straightArmPulldown', { load: 'facePull', rope: true, anchor: [0.72, 2.12, 0] });
    eachArm('straightArmPulldownRope', function (a) { a.gw = 0.07; a.palm = 'neu'; return a; });
    // Pullover en máquina: sentado, los brazos bajan en arco desde detrás de la cabeza hasta delante del tronco
    variant('pulloverMachine', 'pulldown', { load: 'grips', leverPivot: [-0.14, 0.92, 0.5], scene: ['seatBack'], machinePos: [-0.75, -0.55, 0], p: ['lats'], s: ['pecs', 'triceps'], cam: { az: 50 },
      A: { hip: [-0.06, 0.52], torso: -6, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.02, 0.5], gw: 0.22, palm: 'pro', pole: [1, -0.3, 0.12], straight: 0.92 } },
      B: { hip: [-0.06, 0.52], torso: -6, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.2, -0.46], gw: 0.22, palm: 'pro', pole: [-0.5, -1, 0.12], straight: 0.92 } } }); // los brazos bajan hasta los muslos
    // Remo alto isolateral en máquina: agarres arriba y delante; tira hacia abajo y atrás hasta el pecho
    variant('highRowMachine', 'pulldown', { load: 'grips', scene: ['chestPad'], padFwd: 0.205, machinePos: [0.8, -0.6, 0], s: ['traps', 'biceps', 'deltsR'], cam: { az: 40 },
      A: { hip: [-0.06, 0.52], torso: 6, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.42, 0.34], gw: 0.25, palm: 'neu', pole: [-1, -0.5, 0.4] } },
      B: { hip: [-0.06, 0.52], torso: 6, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.17, 0.0], gw: 0.25, palm: 'neu', pole: [-1, -0.5, 0.4] } } });
    // ---- Dominadas ----
    var PA = P.pullup.A, PB = P.pullup.B;
    // Gironda (al esternón): el cuerpo se inclina atrás y el esternón llega a la barra
    variant('pullupSternum', 'pullup', { B: { hip: [0.105, 2.04], torso: -27, head: 12, legs: { rel: [0.2, -0.8], fw: 0.06 } } }); // el esternón llega a la barra
    // Con banda: la banda cuelga de la barra y pasa bajo los pies
    variant('pullupBand', 'pullup', { bands: [[[0.03, 2.2, -0.09], { at: 'chest', f: 0.16, s: -0.04 }, { at: 'kneeL', f: 0.06 }], [[0.03, 2.2, 0.09], { at: 'chest', f: 0.16, s: 0.04 }, { at: 'kneeR', f: 0.06 }]], /* la banda cuelga por delante del pecho hasta las rodillas */ A: { legs: { th: 40, sh: -30, fw: 0.06, foot: 20 } }, B: { legs: { th: 40, sh: -30, fw: 0.06, foot: 20 } } });
    // Con kipping: balanceo arco-hueco y golpe de cadera que lleva la barbilla sobre la barra
    (function () {
      var arms = cloneP(PA.arms), arch = { hip: [-0.16, 1.35], torso: 26, head: -14, legs: { rel: [-0.46, -0.72], fw: 0.06 }, arms: arms };
      var hollow = { hip: [0.18, 1.36], torso: -28, head: 10, legs: { rel: [0.48, -0.71], fw: 0.06 }, arms: arms }, top = cloneP(PB); top.hip = [-0.11, top.hip[1]];
      var down = cloneP(top); down.hip = [-0.14, top.hip[1] - 0.08]; /* baja antes de volver al hueco: la cabeza no cruza la barra */ var rise = cloneP(top); rise.hip = [-0.14, top.hip[1] - 0.08];
      variant('kippingPullup', 'pullup', { A: null, B: null, period: 2400, thumb: 0.5, keys: [[0, PA], [0.12, arch], [0.27, hollow], [0.35, rise], [0.42, top], [0.52, top], [0.6, down], [0.68, hollow], [0.8, arch], [1, PA]] });
    })();
    variant('pullupRings', 'pullup', { rings: 2.95, B: { hip: [-0.07, 1.86] } }); eachArm('pullupRings', function (a) { a.gw = 0.24; a.palm = 'neu'; a.ik = [0, 2.31]; return a; }); // anillas a la altura de la barra: abajo el brazo queda estirado
    // Escapulares: colgado con los brazos estirados; solo bajan y se juntan las escápulas (el cuerpo sube unos centímetros)
    variant('scapPullup', 'pullup', { s: ['lats', 'deltsR'], p: ['traps'], A: { hip: PA.hip, shr: 0.04 }, B: { hip: [PA.hip[0], PA.hip[1] + 0.05], torso: -3, shr: -0.03 } });
    eachArm('scapPullup', function (a) { a.straight = 1; return a; });
    // Negativas: arriba de un salto y bajada muy lenta
    var PBh = Object.assign({}, PB, { hip: [PB.hip[0] - 0.06, PB.hip[1]], torso: -14 });
    variant('negativePullup', 'pullup', { A: null, B: null, period: 5000, thumb: 0.2, keys: [[0, PBh], [0.08, PBh], [0.82, Object.assign({}, PA, { hip: [PA.hip[0] - 0.07, PA.hip[1] + 0.01], torso: -6 })], [0.9, Object.assign({}, PA, { hip: [PA.hip[0] - 0.07, PA.hip[1] + 0.01], torso: -6 })], [1, PBh]] });
    // Muscle up: tirón explosivo, transición con el pecho por encima de la barra, fondo y extensión de brazos
    (function () {
      var arms = { ik: [0.0, 2.22], gw: 0.36, palm: 'pro', pole: [0.2, -1, 0.7] };
      var pull = { hip: [-0.17, 1.7], torso: -12, head: -6, legs: { rel: [-0.15, -0.82], fw: 0.06 }, arms: arms };
      var tr = { hip: [-0.39, 1.9], torso: 34, head: -10, legs: { rel: [-0.2, -0.82], fw: 0.06 }, arms: Object.assign({}, arms, { pole: [-1, 0.5, 0.4] }) };
      var dip = { hip: [-0.34, 1.98], torso: 26, head: -10, legs: { rel: [-0.18, -0.84], fw: 0.06 }, arms: Object.assign({}, arms, { pole: [-1, 0.5, 0.4] }) };
      var sup = { hip: [-0.14, 2.28], torso: 8, head: 0, legs: { rel: [-0.12, -0.86], fw: 0.06 }, arms: Object.assign({}, arms, { pole: [-1, 0.5, 0.4] }) };
      variant('muscleUp', 'pullup', { p: ['lats', 'triceps'], s: ['pecs', 'biceps', 'deltsF', 'abs'], A: null, B: null, period: 4200, thumb: 0.5, cam: { az: 40, y: 1.6 },
        keys: [[0, PA], [0.1, PA], [0.24, pull], [0.33, tr], [0.42, dip], [0.52, sup], [0.6, sup], [0.72, dip], [0.82, pull], [1, PA]] });
    })();
    // Escalada: de cara a la pared con presas; alterna el alcance de manos y pies
    (function () {
      var hands = [[0.13, 1.95, -0.255], [0.14, 2.108, 0.22], [0.147, 1.752, 0.25], [0.15, 2.36, -0.2]], feet = [[0.16, 0.46, -0.2], [0.16, 0.71, 0.15], [0.16, 0.31, 0.2]]; // presas donde agarra la malla (mano) y bajo la punta del pie, salen de la pared hasta el apoyo
      var bx = [[0.26, 2.8, 0, 0.06, 1.6, 2.8, 1]].concat(hands.map(function (h) { return [(h[0] + 0.23) / 2, h[1] + 0.014, h[2], 0.23 - h[0] + 0.01, 0.08, 0.028, 1]; }), feet.map(function (f) { return [(f[0] + 0.23) / 2, f[1] - 0.025, f[2], 0.23 - f[0] + 0.02, 0.09, 0.04, 1]; }));
      function cl(hipY, tor, l, r, fl, fr) { return { hip: [-0.13, hipY], torso: tor, head: -14, armsL: { ik: [l[0], l[1], -l[2]], palm: [1, 0, 0], pole: [-0.5, -1, -0.3] }, armsR: { ik: [r[0], r[1], r[2]], palm: [1, 0, 0], pole: [-0.5, -1, 0.3] }, legsL: { ik: [fl[0], fl[1], -fl[2]], fw: 0.15, foot: 0, pole: [0.5, 0, -1] }, legsR: { ik: [fr[0], fr[1], fr[2]], fw: 0.15, foot: 0, pole: [0.5, 0, 1] } }; }
      var A = cl(1.1, -4, [0.14, 1.93, -0.25], [0.17, 1.74, 0.25], [0.03, 0.52, -0.2], [0.03, 0.37, 0.2]);
      var B = cl(1.24, -4, [0.14, 1.93, -0.25], [0.14, 2.06, 0.22], [0.03, 0.52, -0.2], [0.03, 0.77, 0.15]);
      var M = cl(1.17, -4, [0.14, 1.93, -0.25], [0.08, 1.9, 0.24], [0.03, 0.52, -0.2], [-0.08, 0.76, 0.12]); // el pie sale hacia atrás para pasar por encima de la presa
      variant('climbing', 'pullup', { scene: [], boxes: bx, p: ['lats', 'forearms'], s: ['biceps', 'quads', 'calves', 'deltsR'], A: null, B: null, period: 3600, cam: { az: 35, el: 8, y: 1.3 },
        keys: [[0, A], [0.2, M], [0.4, B], [0.6, B], [0.8, M], [1, A]] });
    })();
    // ---- Remos ----
    var CS = P.chestSupportedRow;
    // Encogimiento Kelso: boca abajo en el banco inclinado, brazos estirados; solo se juntan las escápulas
    variant('kelsoShrug', 'chestSupportedRow', { p: ['trapsM'], s: ['deltsR'], load: 'bar', A: { shr: -0.01, arms: { ik: CS.A.arms.ik.slice(0, 2), gw: 0.26, palm: 'pro', straight: 1 } }, B: { shr: 0.06, arms: { ik: [CS.A.arms.ik[0] - 0.03, CS.A.arms.ik[1] + 0.05], gw: 0.26, palm: 'pro', straight: 1 } } }); // los omóplatos se juntan y suben: la barra sube ~7 cm con los brazos rectos
    // Pájaros con pecho apoyado: brazos que se abren a los lados con los codos casi rectos
    variant('reverseFlyChest', 'chestSupportedRow', { p: ['deltsR'], s: ['traps', 'deltsS'], A: { arms: { ua: 6, fa: 12, plane: 'f', palm: 'neu' } }, B: { arms: { ua: 76, fa: 88, plane: 'f', palm: [0, -1, 0] } } });
    // Remo bajo en TRX: inclinado hacia atrás de cara al anclaje; el pecho sube hasta las manos con los codos atrás
    variant('trxRow', 'row', { load: 'none', trx: [1.25, 2.35, 0], cam: { az: 40 },
      A: { hip: [-0.27, 0.83], torso: -30, head: 8, legs: { ik: [0.14, ANK], fw: 0.12 }, arms: { relC: [0.52, 0.0], gw: 0.12, palm: 'neu', straight: 0.95, pole: [-1, -0.5, 0.4] } },
      B: { hip: [-0.15, 0.91], torso: -14, head: 4, legs: { ik: [0.14, ANK], fw: 0.12 }, arms: { relC: [0.18, -0.04], gw: 0.2, palm: 'neu', pole: [-1, -0.5, 0.4] } } });
    // Remo gorila con kettlebells: bisagra con las rodillas flexionadas; rema una mientras la otra apoya en el suelo
    (function () {
      var b = { hip: [-0.2, 0.62], torso: 66, head: -24, legs: { ik: [0, ANK], fw: 0.58, toe: 18 } };
      var low = { ik: [0.13, 0.3, 0.14], palm: 'neu', pole: [-1, 0.5, 0.4] }, up = { ik: [0.0, 0.5, 0.09], palm: 'neu', pole: [-1, 0.6, 0.1] }; /* la pesa sube entre los muslos */
      variant('gorillaRow', 'row', { load: 'kb2', A: null, B: null, period: 3200, s: ['deltsR', 'biceps', 'glutes'],
        keys: [[0, Object.assign({ armsL: low, armsR: low }, b)], [0.25, Object.assign({ armsL: low, armsR: up }, b)], [0.5, Object.assign({ armsL: low, armsR: low }, b)], [0.75, Object.assign({ armsL: up, armsR: low }, b)], [1, Object.assign({ armsL: low, armsR: low }, b)]] });
    })();
    variant('bandRow', 'row', { load: 'none', bands: [[{ at: 'footL', s: 0.06 }, 'handL'], [{ at: 'footR', s: 0.06 }, 'handR']] });
    variant('rowDb', 'row', { load: 'hands' }); eachArm('rowDb', function (a) { a.gw = 0.2; a.palm = 'neu'; return a; });
    // ---- Remo sentado ----
    var SRM = P.seatedRowMachine;
    variant('lowRowMachine', 'seatedRowMachine', { A: { arms: { relC: [0.46, -0.24], gw: 0.19, palm: 'neu', pole: [-1, -0.45, 0.6] } }, B: { arms: { relC: [0.12, -0.26], gw: 0.21, palm: 'neu', pole: [-1, -0.45, 0.6] } } });
    variant('seatedRowWide', 'seatedRow', { handleW: 0.7, s: ['deltsR', 'traps', 'biceps'] }); eachArm('seatedRowWide', function (a, f) { a.gw = 0.3; a.palm = 'pro'; if (f === 'A') a.ik = [0.27, 0.8]; return a; });
    variant('seatedRowBar', 'seatedRow', { handleW: 0.5 }); eachArm('seatedRowBar', function (a, f) { a.gw = 0.2; a.palm = 'pro'; if (f === 'A') a.ik = [0.29, 0.8]; return a; });
    // Pájaro a una mano en polea: polea a la altura del hombro en el lado contrario; el brazo estirado abre hacia atrás
    variant('reverseFlyCableOne', 'reverseFlyCable', { side: 'R', load: 'cableR', twinPos: null, towerPos: [0.6, -0.95], anchor: [0.6, 1.42, -0.88], keys: null, cam: { az: 60 },
      A: { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.15 }, armsR: { ik: [0.45, 1.36, -0.12], palm: [0, 0, -1], straight: 0.9 }, armsL: { rel: [0.03, HANG, 0.06], palm: 'neu' }, arms: null },
      B: { hip: STAND, torso: 0, legs: { ik: [0, ANK], fw: 0.15 }, armsR: { ik: [0.0, 1.36, 0.62], palm: [0, 0, -1], straight: 0.9 }, armsL: { rel: [0.03, HANG, 0.06], palm: 'neu' }, arms: null } });
    // ---- Lumbar ----
    // Extensión lumbar en máquina: sentado con el respaldo en la espalda alta; el tronco se extiende hacia atrás
    variant('backExtMachine', 'hyperext', { scene: ['stool'], backPad: true, backHinge: [-0.08, 0.54, 0.26], stack: true, machinePos: [-0.75, -0.75, 0], cam: { az: 60, az2: 140, el2: 14 },
      A: { hip: [-0.06, 0.52], torso: 30, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.15, -0.07], gw: -0.07, pole: [0, -1, 0.5], palm: 'neu' } },
      B: { hip: [-0.06, 0.52], torso: -12, legs: { ik: [0.38, ANK], fw: 0.16 }, arms: { relC: [0.15, -0.07], gw: -0.07, pole: [0, -1, 0.5], palm: 'neu' } } });
  // brazos cruzados: un antebrazo delante del otro y separados del pecho (antes se atravesaban entre sí y con el tronco)
  ['hyperext'].forEach(function (k) { ['A', 'B'].forEach(function (f) { var p = P[k][f]; if (p && p.arms && p.arms.gw === -0.07) P[k][f] = Object.assign({}, p, { arms: null, armsL: { relC: [0.17, 0.0], gw: -0.15, pole: [0, -1, 0.5], palm: 'neu' }, armsR: { relC: [0.24, -0.13], gw: -0.15, pole: [0, -1, 0.5], palm: 'neu' } }); }); });
  ['A', 'B'].forEach(function (f) { P.backExtMachine[f] = Object.assign({}, P.backExtMachine[f], { arms: null, armsL: { relC: [0.26, -0.06], gw: -0.12, pole: [0, -1, 0.5], palm: 'neu' }, armsR: { relC: [0.32, -0.15], gw: -0.12, pole: [0, -1, 0.5], palm: 'neu' } }); }); // en la máquina los brazos cruzados van más separados del pecho: al echarse atrás no atraviesan el tronco
    // Peso muerto rumano a una pierna con barra
    variant('singleLegRdlBar', 'singleLegRdl', { load: 'bar' });
    eachArm('singleLegRdlBar', function (a) { return { rel: [0.04, HANG, 0.08], palm: 'pro' }; });
    // Hiperextensión inversa: tumbado boca abajo con la cadera en el borde; las piernas estiradas suben atrás
    variant('reverseHyper', 'hyperext', { scene: [], legLever: true, boxes: [[0.41, 0.86, 0, 0.62, 0.42]], fixedGrips: true /* asas fijas con poste donde cierran las manos */, p: ['glutes', 'hams'], s: ['lowback'], cam: { az: 30 },
      A: { hip: [-0.02, 1.03], torso: 90, head: -10, legs: { th: -4, sh: -4, fw: 0.1, foot: 30 }, arms: { ik: [0.8, 0.82], gw: 0.26, palm: 'neu', pole: [0, -0.3, 1] } },
      B: { hip: [-0.02, 1.03], torso: 90, head: -10, legs: { th: -88, sh: -88, fw: 0.1, foot: 70 }, arms: { ik: [0.8, 0.82], gw: 0.26, palm: 'neu', pole: [0, -0.3, 1] } } });
    ['A', 'B'].forEach(function (f) { if (P.reverseHyper[f] && P.reverseHyper[f].arms) { delete P.reverseHyper[f].armsL; delete P.reverseHyper[f].armsR; } }); // no hereda los brazos cruzados de la hiperextensión: va agarrado a las asas
    // ---- Peso muerto y tirones ----
    variant('bandDeadlift', 'deadlift', { load: 'none', bands: [['footL', 'handL'], ['footR', 'handR']] });
    variant('deadliftSmith', 'deadlift', { smith: true, cam: Object.assign({}, P.deadlift.cam, { az: 60 }) });
    var K = P.powerClean.keys, C0 = K[0][1], C1 = K[2][1], C2 = K[3][1], C3 = K[4][1], C4 = K[5][1], CT = K[6][1], C5 = K[7][1], C6 = K[8][1];
    // Cargada (en sentadilla): recepción en sentadilla frontal profunda
    var cq = { hip: [-0.15, 0.5], torso: 22, head: -8, legs: { ik: [-0.04, ANK], fw: 0.16, toe: 15 } }; cq.arms = { ik: relIk(cq, [0.1, 0.14]), gw: 0.29, palm: 'pro', wrist: -80, wristIk: 1, pole: [1,-0.3,0] };
    variant('squatClean', 'powerClean', { keys: [[0, C0], [0.06, C0], [0.16, C1], [0.22, C2], [0.25, C3], [0.272, mixVal(C3, C4, 0.15)], [0.298, mixVal(C3, C4, 0.45)], [0.335, C4], [0.36, CT], [0.42, cq], [0.48, cq], [0.6, C6], [0.68, C6], [0.735, K[10][1]], [0.78, C2], [0.9, C1], [1, C0]] });
    var Mh = cloneP(mixVal(C6, C2, 0.45)); if (Mh.arms) Mh.arms = { ik: relIk(Mh, [0.24, -0.16]), gw: 0.27, palm: 'pro', wrist: -30, wristIk: 1, pole: [0.6,-0.4,0.8] }; // al bajar del rack los codos van por delante
    variant('hangClean', 'powerClean', { keys: [[0, C2], [0.08, C2], [0.14, C3], [0.215, C4], [0.255, CT], [0.3, C5], [0.38, C6], [0.5, C6], [0.6, Mh], [0.7, C2], [1, C2]] });
    var jump = cloneP(C3); jump.hip = [0.0, 1.11]; jump.arms = cloneP(C3.arms); jump.arms.ik = [C3.arms.ik[0], C3.arms.ik[1] + 0.12]; jump.legs = { ik: [-0.04, ANK + 0.13], fw: 0.13, foot: 30 }; jump.shr = 0.06;
    variant('jumpShrug', 'powerClean', { s: ['quads', 'calves', 'glutes'], p: ['traps'], keys: (function () { var st = cloneP(C3); st.arms = cloneP(C3.arms); st.shr = 0; st.torso = 0; st.hip = [-0.02, 0.98]; return [[0, st], [0.12, st], [0.32, C2], [0.38, C2], [0.52, jump], [0.66, st], [1, st]].map(function (k) { var q = cloneP(k[1]); q.arms = Object.assign({}, q.arms, { straight: 1 }); return [k[0], q]; }); })() /* brazos rectos todo el ciclo: el encogimiento lo hacen los trapecios */, thumb: 0.52 });
    var hp = cloneP(C3); hp.arms = { ik: relIk(C3, [0.16, -0.06]), gw: 0.22, palm: 'pro', pole: [0, 1, 0.8] };
    variant('highPull', 'powerClean', { p: ['traps', 'deltsS'], s: ['glutes', 'hams', 'quads'], keys: [[0, C0], [0.06, C0], [0.18, C1], [0.26, C2], [0.32, C3], [0.4, hp], [0.5, hp], [0.62, C2], [0.8, C1], [1, C0]] });
    var cpT = cloneP(C3); cpT.hip = [0, 1.02]; cpT.torso = 0; cpT.legs = { ik: [-0.04, ANK + 0.065], fw: 0.13, foot: 24 }; cpT.arms = cloneP(C3.arms); cpT.arms.ik = [C3.arms.ik[0], C3.arms.ik[1] + 0.12]; cpT.shr = 0.065; // extensión completa: de puntillas y hombros encogidos
    variant('cleanPull', 'powerClean', { p: ['glutes', 'hams', 'traps'], s: ['quads', 'lowback'], keys: [[0, C0], [0.08, C0], [0.22, C1], [0.32, C2], [0.4, cpT], [0.5, cpT], [0.62, C2], [0.82, C1], [1, C0]] });
  })();

  // lote variants_b11.js
  // ================= Lote 11 (Hevy): piernas y glúteos =================
  (function () {
    // copia las claves de una variante y cambia los brazos de cada postura
    function kmap(k, fn) { P[k].keys = P[k].keys.map(function (kv) { var p = cloneP(kv[1]); ['arms', 'armsL', 'armsR'].forEach(function (n) { if (p[n]) p[n] = fn(cloneP(p[n]), n, p); }); return [kv[0], p]; }); }
    function mid(a, b) { return { hip: [(a.hip[0] + b.hip[0]) / 2, (a.hip[1] + b.hip[1]) / 2], torso: (a.torso + b.torso) / 2 }; }
    var SA = P.squat.A, SB = P.squat.B, BACK = { bar: 'back' };
    // ---- Sentadillas ----
    // Con pausa: abajo se queda quieta un segundo y sube
    variant('squatPause', 'squat', { A: null, B: null, period: 4200, keys: [[0, SA], [0.3, SB], [0.58, SB], [0.84, SA], [1, SA]] });
    // Con cinturón en máquina: el peso cuelga del cinturón entre las piernas; los brazos libres al frente
    var PL = { ik: [0.02, ANK], fw: 0.3, toe: 22 };
    var BSH = 0.14, PLB = { ball: [0.13, BSH], foot: 0, fw: 0.3, toe: 22 }; // de pie sobre dos plataformas: el disco cuelga por el hueco sin tocar el suelo
    variant('beltSquat', 'squatBW', { beltPlate: true, s: ['glutes', 'adductors'], boxes: [[0.06, BSH, -0.31, 0.38, 0.2], [0.06, BSH, 0.31, 0.38, 0.2]], 
      A: { hip: [STAND[0], STAND[1] - 0.03 + BSH], torso: 4, legs: PLB }, B: { hip: [-0.2, 0.6 + BSH], torso: 30, head: -14, legs: PLB } });
    // Sumo: pies muy abiertos y puntas hacia fuera, tronco más vertical
    var SUMO = { ik: [0.02, ANK], fw: 0.3, toe: 30 };
    var GOB = P.frontSquat.A.arms;
    function sumo(o) { return variant(o.k, o.base, Object.assign({ p: ['quads', 'adductors', 'glutes'], s: ['hams'] }, o.d, {
      A: { hip: [STAND[0], STAND[1] - 0.03], torso: 2, legs: SUMO, arms: o.arms }, B: { hip: [-0.13, 0.55], torso: 22, head: -10, legs: SUMO, arms: o.arms } })); }
    sumo({ k: 'sumoSquat', base: 'squatBW', d: {}, arms: GOB });
    sumo({ k: 'sumoSquatDb', base: 'squatBW', d: { load: 'goblet' }, arms: GOB });
    sumo({ k: 'sumoSquatKb', base: 'squatBW', d: { load: 'kb' }, arms: { relC: [0.12, -0.5], gw: 0.05, palm: 'pro', pole: [0, -1, 0.25] } });
    sumo({ k: 'sumoSquatBar', base: 'squat', d: {}, arms: BACK });
    // Overhead squat: barra por encima de la cabeza con agarre ancho y brazos bloqueados; tronco erguido
    variant('ohSquat', 'squat', { load: 'bar', bakeBar: true, scene: [], smith: false, p: ['quads', 'glutes'], s: ['deltsF', 'trapsU', 'abs', 'triceps'], cam: { az: 35 },
      A: { hip: STAND, torso: 2, legs: { ik: [0.02, ANK], fw: 0.17, toe: 12 }, arms: { rel: [-0.02, 0.56, 0.24], straight: 1, palm: 'pro' } },
      B: { hip: [-0.17, 0.5], torso: 22, head: -8, legs: { ik: [0.02, ANK], fw: 0.17, toe: 12 }, arms: { rel: [-0.14, 0.54, 0.24], straight: 1, palm: 'pro' } } });
    // En TRX: las asas delante, el cuerpo algo inclinado hacia atrás para ayudarse
    variant('trxSquat', 'squatBW', { trx: [1.15, 2.35, 0], cam: { az: 40 },
      A: { hip: [-0.04, 0.97], torso: -4, legs: { ik: [0.02, ANK], fw: 0.16 }, arms: { relC: [0.42, 0.06], gw: 0.2, palm: 'neu', straight: 0.9 } },
      B: { hip: [-0.3, 0.5], torso: 22, head: -10, legs: { ik: [0.02, ANK], fw: 0.16 }, arms: { relC: [0.45, 0.12], gw: 0.2, palm: 'neu', straight: 0.95 } } });
    // Con banda: la banda pisada y las manos a la altura de los hombros
    var SHO = { ua: 22, fa: 148, palm: 'neu' };
    variant('bandSquat', 'squatBW', { bands: [[{ at: 'footL', f: 0.14 }, 'handL'], [{ at: 'footR', f: 0.14 }, 'handR']], A: { arms: SHO }, B: { arms: SHO } });
    // Pistol asistida: agarrada a las asas del TRX
    variant('pistolAssisted', 'pistol', { trx: [1.05, 2.35, 0], A: { arms: { relC: [0.42, 0.06], gw: 0.18, palm: 'neu', straight: 0.9 } }, B: { arms: { relC: [0.44, 0.14], gw: 0.18, palm: 'neu', straight: 0.95 } } });
    // Sissy con peso: un disco abrazado contra el pecho
    variant('sissySquatWeighted', 'sissySquat', { load: 'plate', plateAtHands: 'grip', cam: { az: 15 }, A: { arms: { relC: [0.27, -0.04], gw: 0.17, palm: 'neu', pole: [0, -1, 0.25] } }, B: { hip: [0.18, 0.46], torso: -50, head: 16, legs: { ball: [0.13, 0.0], foot: 58, fw: 0.12 }, arms: { relC: [0.27, -0.04], gw: 0.17, palm: 'neu', pole: [0, -1, 0.25] } } });
    // Sentadilla con remo: de cara a la polea; abajo con los brazos estirados, al subir rema hacia el abdomen
    variant('squatRow', 'facePull', { pulleyY: 0.9, p: ['quads', 'lats'], s: ['glutes', 'deltsR', 'biceps'], A: null, B: null, period: 3600, cam: { az: 30 },
      keys: (function () {
        var lg = { ik: [-0.23, ANK], fw: 0.16 }, ext = { relC: [0.52, -0.25], gw: 0.08, pole: [-0.5, -1, 0.6], palm: 'neu' }, row = { relC: [0.17, -0.26], gw: 0.12, pole: [-0.5, -1, 0.6], palm: 'neu' };
        var D = { hip: [-0.49, 0.52], torso: 30, head: -12, legs: lg, legsL: null, legsR: null, arms: Object.assign({}, ext, { relC: [0.47, 0.2] }) }, U = { hip: [-0.3, 0.97], torso: 0, legs: lg, legsL: null, legsR: null, arms: ext }, R = Object.assign({}, U, { torso: -4, arms: row });
        return [[0, D], [0.1, D], [0.34, U], [0.5, R], [0.6, R], [0.76, U], [1, D]];
      })() });
    // Pasos laterales con banda en las rodillas: semisentadilla, paso a la derecha, junta, paso a la izquierda, junta
    (function () {
      var H = function (z) { return [-0.12, 0.84, z]; }, ar = { rel: [0.1, HANG + 0.06, 0.08], palm: 'neu' };
      function ps(hz, l, r) { return { hip: H(hz), torso: 12, head: -6, legsL: { ik: [0.02, l[0], l[1]], fw: 0.1 }, legsR: { ik: [0.02, r[0], r[1]], fw: 0.1 }, arms: ar }; }
      var S0 = ps(0, [ANK, 0.13], [ANK, 0.13]), RL = ps(0.04, [ANK, 0.15], [0.15, 0.2]), S1 = ps(0.085, [ANK, 0.215], [ANK, 0.215]);
      var LL = ps(0.13, [0.15, 0.11], [ANK, 0.17]), S2 = ps(0.17, [ANK, 0.04], [ANK, 0.13]);
      variant('bandLateralWalk', 'squatBW', { bands: thighLoop(), p: ['gluteMed'], s: ['glutes', 'quads'], A: null, B: null, period: 3600, cam: { az: 80 },
        keys: [[0, S0], [0.1, RL], [0.2, S1], [0.3, LL], [0.4, S2], [0.5, S2], [0.6, LL], [0.7, S1], [0.8, RL], [0.9, S0], [1, S0]] });
    })();
    // Snowboard: postura ancha y flexionada sobre la tabla; el peso pasa de canto de puntas a canto de talones
    (function () {
      var lg = { ik: [0.02, ANK + 0.025], fw: 0.27, toe: 10 }, ar = { rel: [0.12, -0.4, 0.22], palm: 'pro', straight: 0.9 };
      var arT = { rel: [0.2, -0.36, 0.24], palm: 'pro', straight: 0.9 }, arH = { rel: [0.0, -0.36, 0.3], palm: 'pro', straight: 0.9 }; var T = { hip: [-0.04, 0.78], torso: 26, head: -12, twist: 14, legs: lg, arms: arT }, Hh = { hip: [-0.26, 0.74], torso: 2, head: -2, twist: -14, legs: lg, arms: arH }; // canto de puntas (cadera y brazos delante) y de talones (cadera atrás, sentado)
      variant('snowboard', 'squatBW', { boxes: [[0.03, 0.025, 0, 0.3, 1.45]], p: ['quads', 'glutes'], s: ['calves', 'abs', 'adductors'], A: null, B: null, period: 3400, cam: { az: 50 },
        keys: [[0, T], [0.42, Hh], [0.58, Hh], [1, T]] });
    })();
    // ---- Zancadas ----
    var RK = P.reverseLunge.keys;
    variant('splitSquat', 'reverseLunge', { keys: [[0, RK[3][1]], [0.42, RK[4][1]], [0.55, RK[4][1]], [1, RK[3][1]]] });
    variant('lungeSmith', 'splitSquat', { load: 'back', smith: true, keys: P.splitSquat.keys.map(function (k) { var q = cloneP(k[1]); q.arms = { bar: 'back' }; delete q.armsL; delete q.armsR; return [k[0], q]; }) }); // en la Smith la barra solo sube y baja: zancada fija (los pies no se mueven) y la rodilla de atrás baja hasta casi el suelo
    variant('reverseLungeBW', 'reverseLunge', { load: 'none' });
    variant('reverseLungeBar', 'reverseLunge', { load: 'back' }); kmap('reverseLungeBar', function () { return { bar: 'back' }; });
    variant('lungeBW', 'lunge', { load: 'none' });
    variant('lungeOverhead', 'lunge', { load: 'hands', s: ['glutes', 'deltsF', 'abs'] }); kmap('lungeOverhead', function () { return { rel: [-0.01, 0.56, 0.1], straight: 1, palm: 'neu' }; });
    variant('walkingLungeBW', 'lungeAlt', { load: 'none' });
    variant('walkingLungeBag', 'lungeAlt', { load: 'medball', bag: true }); kmap('walkingLungeBag', function () { return { relC: [0.31, -0.28], gw: 0.17, palm: 'sup', pole: [-0.4, -1, 0.3] }; });
    variant('lateralLungeBW', 'lateralLunge', { load: 'none' });
    variant('stepUpBW', 'stepUp', { load: 'none' });
    // Zancada cruzada (reverencia): la pierna de atrás cruza por detrás de la delantera
    (function () {
      var ar = { rel: [0.02, HANG, 0.06], palm: 'neu' };
      function cp(hip, tor, l, r) { return { hip: hip, torso: tor, legsL: { ik: l.slice(0, 3), fw: 0.12, foot: l[3] || 0 }, legsR: { ik: r.slice(0, 3), fw: 0.12, foot: r[3] || 0 }, arms: ar }; }
      var S = cp([STAND[0], STAND[1], 0], 0, [0, ANK, 0.12], [0, ANK, 0.12]);
      var RU = cp([-0.03, 0.95, -0.03], 4, [0.04, ANK, 0.12], [-0.2, 0.18, 0.0, 20]), RB = cp([-0.1, 0.6, -0.05], 12, [0.1, ANK, 0.12], [-0.4, 0.1, -0.08, 45]);
      var LU = cp([-0.03, 0.95, 0.03], 4, [-0.2, 0.18, 0.0, 20], [0.04, ANK, 0.12]), LB = cp([-0.1, 0.6, 0.05], 12, [-0.4, 0.1, -0.08, 45], [0.1, ANK, 0.12]);
      variant('curtsyLunge', 'lunge', { side: null, load: 'hands', p: ['glutes', 'gluteMed', 'quads'], s: ['adductors'], A: null, B: null, period: 4400, cam: { az: 25 },
        keys: [[0, S], [0.08, S], [0.16, RU], [0.28, RB], [0.36, RB], [0.44, RU], [0.5, S], [0.58, S], [0.66, LU], [0.78, LB], [0.86, LB], [0.94, LU], [1, S]] });
    })();
    // Zancada con salto: cambio de pierna en el aire
    (function () {
      var ar = { rel: [0.06, HANG + 0.04, 0.06], palm: 'neu' };
      function jp(hip, l, r) { return { hip: hip, torso: 6, legsL: { ik: l.slice(0, 3), fw: 0.12, foot: l[3] || 0 }, legsR: { ik: r.slice(0, 3), fw: 0.12, foot: r[3] || 0 }, arms: ar }; }
      var BR = jp([-0.05, 0.56], [-0.42, 0.1, 0.11, 45], [0.33, ANK, 0.11]), BL = jp([-0.05, 0.56], [0.33, ANK, 0.11], [-0.42, 0.1, 0.11, 45]);
      var AR = jp([-0.04, 1.06], [-0.12, 0.3, 0.11, 30], [0.14, 0.34, 0.11, 10]), AL = jp([-0.04, 1.06], [0.14, 0.34, 0.11, 10], [-0.12, 0.3, 0.11, 30]);
      variant('jumpLunge', 'lunge', { side: null, load: 'none', p: ['quads', 'glutes'], s: ['calves', 'hams'], A: null, B: null, period: 2600, cam: { az: 70 },
        keys: [[0, BR], [0.12, BR], [0.27, AR], [0.42, BL], [0.56, BL], [0.71, AL], [0.86, BR], [1, BR]] });
    })();
    // ---- Gemelos ----
    variant('calfBar', 'calf', { load: 'back', A: { arms: BACK }, B: { arms: BACK } });
    variant('calfSingleBW', 'calfDbSingle', { load: 'none', A: { armsR: { rel: [0.02, HANG, 0.05], palm: 'neu' } }, B: { armsR: { rel: [0.02, HANG, 0.05], palm: 'neu' } } });
    variant('calfSingleBar', 'calfDbSingle', { load: 'back', boxes: null, A: { arms: BACK, armsR: null, armsL: null }, B: { arms: BACK, armsR: null, armsL: null } }); // la barra a la espalda solo se lee en arms
    // ---- Glúteos ----
    // sin carga: las manos apoyadas sobre la cadera (no sujetan nada en el aire)
    variant('hipThrustBW', 'hipThrust', { load: 'none', A: { arms: { ik: [-0.06, 0.42], gw: 0.25, palm: [0, -1, 0], pole: [-1, 0.2, 1] } }, B: { arms: { ik: [0.02, 0.71], gw: 0.25, palm: [0, -1, 0], pole: [-1, 0.2, 1] } } });
    variant('gluteBridgeSingle', 'gluteBridge', { side: 'L', both: ['abs'],
      A: { legs: null, legsL: P.gluteBridge.A.legs, legsR: { th: 118, sh: 118, fw: 0.15 } }, B: { legs: null, legsL: P.gluteBridge.B.legs, legsR: { th: 142, sh: 142, fw: 0.15 } } });
    variant('gluteBridgeBarPartial', 'gluteBridgeBar', { A: Object.assign({}, P.gluteBridgeBar.A, mid(P.gluteBridgeBar.A, P.gluteBridgeBar.B)) });
    // ---- Balanceos y potencia ----
    variant('dbSnatch', 'kbSnatch', { kbHand: null, load: 'handR' }); P.dbSnatch.keys = P.dbSnatch.keys.map(function (k) { var p = cloneP(k[1]); if (p.armsR && p.armsR.ik && p.armsR.ik[1] < 0.7) p.armsR = Object.assign({}, p.armsR, { ik: [p.armsR.ik[0], p.armsR.ik[1], p.armsR.ik[2] + 0.06] }); if (k[0] === 0.25 || k[0] === 0.65) p.armsR = Object.assign({}, p.armsR, { ik: [0.2, 1.2, 0.2], pole: [-0.2, 1, 0.8] }); return [k[0], p]; }); /* tirón alto: codo por encima de la mano */ // la mancuerna es más larga que la kettlebell: abajo pasa algo hacia la derecha, sin rozar la pierna izquierda
    // Lanzamiento de balón al suelo: balón arriba con los brazos estirados y golpe al suelo con flexión de cadera
    (function () {
      var lg = { ik: [0.0, ANK], fw: 0.2, toe: 12 };
      function sb(hip, tor, hd, h) { return { hip: hip, torso: tor, head: hd, legs: lg, arms: { ik: h, gw: 0.13, palm: 'neu', pole: [0, -1, 0.4] } }; }
      var UP = sb(STAND, -4, 6, [0.12, 1.86]), HI = sb([-0.02, 0.95], 4, 4, [0.4, 1.62]), MID = sb([-0.04, 0.95], 16, 0, [0.52, 1.25]), BOT = sb([-0.28, 0.52], 63, -20, [0.4, 0.235]), FOL = sb([-0.2, 0.74], 44, -8, [0.4, 0.66]), F1 = sb([-0.02, 0.96], 2, 2, [0.4, 1.76]), RISE = sb([-0.14, 0.8], 26, -6, [0.3, 0.9]);
      variant('ballSlam', 'squatBW', { load: 'medball', p: ['lats', 'abs'], s: ['deltsF', 'glutes', 'triceps'], A: null, B: null, period: 2400, thumb: 0.15, cam: { az: 60 },
        slam: [0.27, 0.34, 0.5], keys: [[0, UP], [0.14, UP], [0.2, F1], [0.27, MID], [0.36, FOL], [0.5, BOT], [0.56, BOT], [0.72, RISE], [0.87, HI], [1, UP]] });
    })();
    variant('uprightRowKb', 'uprightRow', { load: 'kb', stack: false, A: { arms: { rel: [0.16, HANG, -0.12], pole: [-0.2, 0.6, 1.4], palm: 'pro' } }, B: { arms: { rel: [0.29, -0.09, -0.12], pole: [-0.5, 0.75, 1.5], palm: 'pro' } } }); // las dos manos juntas en el asa; arriba la bola por delante del pecho
    // ---- Sentadilla + press ----
    (function () {
      var lg = { ik: [0.02, ANK], fw: 0.16 }, free = { rel: [0.05, HANG + 0.02, 0.12], palm: 'neu' };
      function tk(hip, tor, a) { return { hip: hip, torso: tor, legs: lg, armsR: a, armsL: free, kbRack: 1 }; }
      var rk = { relC: [0.15, 0.03], gw: 0.3, palm: 'neu', pole: [0.3, -1, 0.15] }, up = { relC: [0.02, 0.62], gw: 0.34, palm: 'neu', pole: [0, -1, 0.5], straight: 1 };
      var R = tk([-0.02, 0.97], 2, rk), Q = tk([-0.2, 0.52], 24, rk), U = tk([-0.02, 0.97], 0, up);
      variant('thrusterKb', 'kbPress', { p: ['quads', 'deltsF'], s: ['glutes', 'triceps', 'abs'], both: ['quads', 'glutes', 'abs'], A: null, B: null, period: 3200, thumb: 0.5,
        keys: [[0, R], [0.08, R], [0.3, Q], [0.38, Q], [0.56, R], [0.68, U], [0.78, U], [1, R]] });
    })();
    (function () {
      var lg = { ik: [0.04, ANK], fw: 0.16 }, A = P.landminePress.A, B = P.landminePress.B;
      var R = Object.assign({}, A, { legs: lg, legsL: null, legsR: null, hip: [-0.02, 0.95], torso: 12 }), Q = Object.assign({}, R, { hip: [-0.22, 0.68], torso: 14, head: -6 }), U = Object.assign({}, B, { legs: lg, legsL: null, legsR: null, hip: [-0.02, 0.95], torso: 12, armsR: Object.assign({}, B.armsR, { relC: [0.28, 0.54], straight: 1 }) });
      variant('landmineSquatPress', 'landminePress', { p: ['quads', 'deltsF'], s: ['glutes', 'triceps', 'pecs'], A: null, B: null, period: 3600, thumb: 0.5,
        keys: [[0, R], [0.08, R], [0.3, Q], [0.38, Q], [0.58, R], [0.72, U], [0.8, U], [1, R]] });
    })();
  })();

  // lote variants_b12.js
  // ================= Lote 12 (Hevy): core, cuello, cardio y actividades =================
  (function () {
    function kv(list) { return list; }
    var CA = P.crunch.A, CB = P.crunch.B;
    var PLATE = { relC: [0.26, -0.03], gw: 0.17, palm: 'neu', pole: [0, -1, 0.25] };
    // ---- Abdominales tumbado ----
    variant('crunchWeighted', 'crunch', { load: 'plate', plateAtHands: 'grip', stack: false, machinePos: null, A: { arms: PLATE }, B: { arms: PLATE } });
    var PLS = Object.assign({}, PLATE, { relC: [0.23, 0.02] }); // el disco más pegado al pecho: al subir no toca los muslos
    variant('sitUpWeighted', 'sitUp', { load: 'plate', plateAtHands: 'grip', A: { arms: PLS }, B: { arms: PLS } });
    variant('crunchOblique', 'crunch', { p: ['obliques'], s: ['abs'], stack: false, machinePos: null, A: null, B: null, period: 3600,
      keys: [[0, CA], [0.22, Object.assign({}, CB, { twist: 24, torso: -70 })], [0.42, CA], [0.5, CA], [0.72, Object.assign({}, CB, { twist: -24, torso: -70 })], [0.92, CA], [1, CA]] });
    // Toques de talón: hombros despegados; inclinación lateral para tocar un talón y luego el otro
    (function () {
      var reach = { ik: [0.22, 0.12, 0.23], palm: 'neu' }, trail = { ik: [0.02, 0.12, 0.3], palm: 'neu' }, b = { hip: CA.hip, torso: -62, head: 10, legs: { ik: [0.34, ANK], fw: 0.13 }, arms: null };
      var sR = Object.assign({ lean: 20, armsR: reach, armsL: trail }, b), sL = Object.assign({ lean: -20, armsR: trail, armsL: reach }, b);
      variant('heelTouch', 'crunch', { p: ['obliques'], s: ['abs'], stack: false, machinePos: null, A: null, B: null, period: 1800, cam: { y: 0.35, az: 60 },
        keys: [[0, sR], [0.5, sL], [1, sR]] });
    })();
    variant('russianTwistBW', 'russianTwist', { load: 'none' });
    // Rodillas al pecho tumbado: las rodillas dobladas suben hasta encima de la cadera
    variant('lyingKneeRaise', 'legRaise', { A: { legs: { th: 104, sh: 86, footRel: 20 } }, B: { legs: { th: 196, sh: 118, footRel: 20 } } });
    // Patadas de aleteo y tijeras: piernas estiradas alternando arriba y abajo cerca del suelo
    (function () {
      function fl(a, b) { return { hip: [0, 0.145], torso: -84, head: 8, legsL: { th: a, sh: a + 1, footRel: 25 }, legsR: { th: b, sh: b + 1, footRel: 25 }, legs: null, arms: P.legRaise.A.arms }; }
      variant('flutterKick', 'legRaise', { p: ['hipFlex', 'abs'], s: ['quads'], A: null, B: null, period: 900, keys: [[0, fl(100, 118)], [0.5, fl(118, 100)], [1, fl(100, 118)]] });
      variant('scissorKick', 'legRaise', { p: ['hipFlex', 'abs'], s: ['quads', 'adductors'], A: null, B: null, period: 1400, keys: [[0, fl(98, 138)], [0.5, fl(138, 98)], [1, fl(98, 138)]] });
    })();
    // Toques de pies: piernas verticales; los hombros se despegan y las manos suben a las puntas
    variant('toeTouch', 'legRaise', { p: ['abs'], s: ['hipFlex'], A: { torso: -90, head: 0, legs: { th: 176, sh: 177, footRel: 25 }, arms: { relC: [0.56, 0.12], gw: 0.17, palm: 'neu', pole: [0, -1, 0] } },
      B: { torso: -40, head: 14, legs: { th: 184, sh: 184, footRel: 25 }, arms: { relC: [0.41, 0.41], gw: 0.17, palm: 'neu', pole: [0, -1, 0] } } }); // encogimiento: suben hombros y manos hacia los pies, la zona lumbar sigue abajo
    // Balanceo hueco: posición de hollow que se mece de los hombros a la zona lumbar
    variant('hollowRock', 'hollowHold', { period: 1600,
      A: { hip: [0, 0.15], torso: -70, head: 8, legs: { th: 104, sh: 105, footRel: 25 }, arms: { ua: 236, fa: 238, palm: [0, 1, 0] } },
      B: { hip: [0, 0.15], torso: -82, head: 4, legs: { th: 122, sh: 123, footRel: 25 }, arms: { ua: 256, fa: 258, palm: [0, 1, 0] } } });
    // Pilates (el "cien"): hollow con las piernas a 45º y bombeo corto de brazos
    variant('pilates', 'legRaise', { p: ['abs'], s: ['hipFlex', 'obliques'], period: 800, cam: { y: 0.4, az: 50 },
      A: { hip: [0, 0.145], torso: -66, head: 14, legs: { th: 132, sh: 133, footRel: 25 }, arms: { ua: 98, fa: 98, palm: [0, -1, 0] } },
      B: { hip: [0, 0.145], torso: -66, head: 14, legs: { th: 132, sh: 133, footRel: 25 }, arms: { ua: 88, fa: 88, palm: [0, -1, 0] } } });
    // ---- Cuello ----
    variant('neckFlexion', 'crunch', { p: ['neck'], s: [], stack: false, machinePos: null, cam: { y: 0.3, az: 60 }, period: 2600,
      A: { torso: -90, head: 10, arms: { ua: 88, fa: 88, palm: [0, -1, 0] } }, B: { torso: -90, head: -38, arms: { ua: 88, fa: 88, palm: [0, -1, 0] } } });
    var nfA = { temple: 1, templeF: 0.22, templeW: 0.15, palm: 'neu', pole: [0, 1, 0.5] };
    variant('neckFlexionWeighted', 'neckFlexion', { load: 'plate', plateAtHands: 'forehead',
      A: { torso: -90, head: 10, arms: nfA }, B: { torso: -90, head: -28, arms: nfA } });
    variant('neckExtension', 'superman', { p: ['neck'], s: ['trapsU'], cam: { y: 0.3, az: 55 }, period: 2600,
      A: { torso: 89, head: -2, legs: P.superman.A.legs, arms: P.superman.A.arms }, B: { torso: 89, head: -32, legs: P.superman.A.legs, arms: P.superman.A.arms } });
    // ---- Barra: dragon flag, L-sit y front lever ----
    (function () {
      // cuerpo rígido apoyado en los hombros sobre el banco; las manos agarran el banco detrás de la cabeza
      var SH = [-0.45, 0.65], L = 0.36;
      function df(a) { var r = a * Math.PI / 180; return { hip: [SH[0] + L * Math.cos(r), SH[1] + L * Math.sin(r)], torso: -90 - a, head: 6 + a * 0.75, legs: { th: 90 + a, sh: 91 + a, footRel: 25, fw: 0.08 }, arms: { ik: [-0.6, 0.47], gw: 0.17, palm: [0, -0.7, -0.7], pole: [0, 1, 0.3] } }; } // puños cerrados sobre la arista del banco: el agarre queda en la esquina, no en el aire
      variant('dragonFlag', 'bench', { load: 'none', scene: [], boxes: [[-0.05, 0.45, 0, 1.25, 0.3]], p: ['abs'], s: ['hipFlex', 'obliques', 'lats'], A: null, B: null, period: 4200, thumb: 0.3, cam: { az: 70, y: 0.6 },
        keys: [[0, df(55)], [0.12, df(55)], [0.55, df(14)], [0.64, df(14)], [1, df(55)]] });
    })();
    variant('lSit', 'legRaise', { p: ['hipFlex', 'abs'], s: ['triceps', 'quads'], boxes: [[0.0, 0.26, 0.26, 0.3, 0.05, 0, 1], [0.0, 0.26, -0.26, 0.3, 0.05, 0, 1]], scene: [], cam: { az: 60, y: 0.4 },
      A: { hip: [-0.02, 0.425], torso: 0, head: 0, legs: { th: 90, sh: 91, footRel: 25, fw: 0.08 }, arms: { ik: [0.0, 0.27], gw: 0.26, hand: 'flat', flatDir: [1, 0, 0], straight: 1 } },
      B: { hip: [-0.02, 0.43], torso: -2, head: 0, legs: { th: 92, sh: 93, footRel: 25, fw: 0.08 }, arms: { ik: [0.0, 0.27], gw: 0.26, hand: 'flat', flatDir: [1, 0, 0], straight: 1 } } });
    (function () {
      var S = [0, 1.7], L = 0.36, ar = { ik: [0.0, 2.22], gw: 0.4, straight: 1, palm: 'pro' };
      function fl(t) { var r = t * Math.PI / 180; return { hip: [S[0] - L * Math.sin(r), S[1] - L * Math.cos(r)], torso: t, head: t < -45 ? 10 : 4, legs: { th: -t, sh: 1 - t, footRel: 25, fw: 0.06 }, arms: ar }; }
      variant('frontLever', 'hangLeg', { p: ['lats', 'abs'], s: ['deltsR', 'triceps', 'lowback'], cam: { az: 70 }, A: fl(-88), B: fl(-90) });
      variant('frontLeverRaise', 'hangLeg', { p: ['lats', 'abs'], s: ['deltsR', 'triceps'], A: null, B: null, period: 3600, cam: { az: 70 },
        keys: [[0, fl(-4)], [0.1, fl(-4)], [0.45, fl(-88)], [0.58, fl(-88)], [0.92, fl(-4)], [1, fl(-4)]] });
    })();
    // ---- Cuadrupedia ----
    (function () {
      var hip = [-0.3, 0.52], tor = 84, knee = { th: 0, sh: -90, fw: 0.11, footRel: 60 };
      var sup = { ik: [0.22, 0.06], gw: 0.3, hand: 'flat', flatDir: [1, 0, 0], pole: [-1, 0.3, 0.3] };
      function q(o) { return Object.assign({ hip: hip, torso: tor, head: -14, legsL: knee, legsR: knee, armsL: sup, armsR: sup }, o); }
      // Hidrante: la rodilla derecha se abre hacia el lado sin girar el tronco
      variant('fireHydrant', 'plank', { side: 'R', p: ['gluteMed'], s: ['glutes'], cam: { az: 50, y: 0.4 },
        A: q({ legsR: { ik: [-0.72, 0.1, 0.11], fw: 0.11, foot: 30, pole: [0, -1, 0] } }), B: q({ legsR: { ik: [-0.7, 0.42, 0.44], fw: 0.11, foot: 30, pole: [0, -0.2, 1] } }) });
      // Patada de glúteo (burro): la rodilla doblada a 90º sube hasta que el muslo queda horizontal
      variant('donkeyKick', 'plank', { side: 'R', p: ['glutes'], s: ['hams'], cam: { az: 20, y: 0.4 },
        A: q({}), B: q({ legsR: { th: -92, sh: -182, fw: 0.11, footRel: 60 } }) });
      // Bird dog: brazo derecho al frente y pierna izquierda atrás
      variant('birdDog', 'plank', { both: ['abs', 'lowback', 'glutes'], p: ['lowback', 'glutes'], s: ['abs', 'deltsF'], cam: { az: 30, y: 0.4 },
        A: q({ armsR: { ua: 10, fa: 30, palm: [0, 0, -1] }, legsL: knee }), B: q({ armsR: { ua: 92, fa: 92, palm: [0, 0, -1] }, legsL: { th: -90, sh: -90, fw: 0.11, footRel: 30 } }) });
    })();
    // ---- En posición de flexión ----
    (function () {
      var PA = P.pushup.A, arms = PA.arms;
      function up(o) { return Object.assign({}, PA, o); }
      // Toques de hombro: desde arriba, una mano toca el hombro contrario
      var S3 = Object.assign({}, arms, { ik: [arms.ik[0], arms.ik[1], arms.gw / 2] }); delete S3.gw;
      var tR = { armsL: S3, armsR: { ik: [0.4, 0.52, -0.12], palm: 'pro', pole: [0.6, -1, 0], hand: 'flat', flatDir: [0.3, 0, -1] }, arms: null, twist: 0 };
      var tL = { armsR: S3, armsL: { ik: [0.4, 0.52, -0.12], palm: 'pro', pole: [0.6, -1, 0], hand: 'flat', flatDir: [0.3, 0, -1] }, arms: null, twist: 0 };
      var b0 = { armsL: arms, armsR: arms, arms: null }; var t0 = null;
      t0 = { armsL: S3, armsR: S3, arms: null };
      variant('shoulderTap', 'pushup', { p: ['abs', 'deltsF'], s: ['obliques', 'triceps', 'pecs'], A: null, B: null, liftAt: null, period: 2000, thumb: 0.25, cam: { az: 50, y: 0.4 },
        keys: [[0, up(t0)], [0.2, up(tR)], [0.4, up(t0)], [0.5, up(t0)], [0.7, up(tL)], [0.9, up(t0)], [1, up(t0)]] });
      // Remo renegado: en plancha sobre mancuernas, rema con un brazo y luego con el otro
      var DA = { ik: [0.33, 0.11], gw: 0.29, palm: 'neu', pole: [-1, 0.3, 0.45] }; b0 = { armsL: DA, armsR: DA, arms: null };
      var upR = function (o) { var q = up(o); q.hip = [q.hip[0], q.hip[1] + 0.05]; return q; }; // manos sobre las mancuernas (5 cm más altas): el cuerpo sube igual y los brazos de apoyo quedan rectos
      var rR = { armsL: DA, armsR: { ik: [0.05, 0.36], gw: 0.29, palm: 'neu', pole: [-1, 0.6, 0.2] }, arms: null, twist: -6 };
      var rL = { armsR: DA, armsL: { ik: [0.05, 0.36], gw: 0.29, palm: 'neu', pole: [-1, 0.6, 0.2] }, arms: null, twist: 6 };
      variant('renegadeRow', 'pushup', { load: 'hands', noHang: true, p: ['lats', 'abs'], s: ['deltsR', 'biceps', 'obliques'], A: null, B: null, liftAt: null, period: 2800, thumb: 0.25, cam: { az: 40, y: 0.4 },
        keys: [[0, upR(b0)], [0.25, upR(rR)], [0.5, upR(b0)], [0.75, upR(rL)], [1, upR(b0)]] });
      // Spiderman: la rodilla derecha va hacia el codo derecho por fuera
      var LP = Object.assign({}, PA.legs, { ik: PA.legs.ik.slice(0, 2).concat(PA.legs.fw) }), sp = { legsL: LP, legsR: { ik: [-0.21, 0.25, 0.3], fw: 0.1, foot: 20, pole: [1, 0, 0.9] }, legs: null }, s0 = { legsL: LP, legsR: Object.assign({}, LP), legs: null };
      var spL = { legsR: LP, legsL: { ik: [-0.21, 0.25, 0.3], fw: 0.1, foot: 20, pole: [1, 0, 0.9] }, legs: null }, s0L = s0;
      variant('spiderman', 'pushup', { p: ['abs', 'obliques', 'hipFlex'], s: ['deltsF', 'pecs'], A: null, B: null, liftAt: null, period: 2400, thumb: 0.25, cam: { az: 60, y: 0.4 },
        keys: [[0, up(s0)], [0.25, up(sp)], [0.5, up(s0)], [0.75, up(spL)], [1, up(s0L)]] });
      // Navaja en TRX: pies en las correas, las rodillas van al pecho
      var fT = { ik: [-0.98, 0.45], fw: 0.1, foot: 40, pole: [0, -1, 0] }, fK = { ik: [-0.34, 0.5], fw: 0.1, foot: 40, pole: [0, -1, 0] };
      variant('trxJackknife', 'pushup', { trxFeet: [-1.15, 2.35, 0], p: ['abs', 'hipFlex'], s: ['deltsF', 'quads'], A: null, B: null, liftAt: null, period: 2400, cam: { az: 40, y: 0.5 },
        keys: [[0, up({ hip: [-0.105, 0.505], torso: 83, legs: fT })], [0.12, up({ hip: [-0.105, 0.505], torso: 83, legs: fT })], [0.45, up({ hip: [-0.06, 0.58], torso: 92, legs: fK })], [0.6, up({ hip: [-0.06, 0.58], torso: 92, legs: fK })], [1, up({ hip: [-0.105, 0.505], torso: 83, legs: fT })]] });
    })();
    // Plancha invertida: boca arriba, manos bajo los hombros, cuerpo recto apoyado en los talones
    variant('reversePlank', 'plank', { p: ['glutes', 'lowback'], s: ['hams', 'deltsR', 'triceps'], cam: { az: 30, y: 0.35 },
      A: { hip: [-0.04, 0.43], torso: -66, head: 10, legs: { ik: [0.86, 0.09], fw: 0.1, foot: -50, pole: [0, 1, 0] }, arms: { ik: [-0.36, 0.12], gw: 0.34, hand: 'flat', flatDir: [1, 0, 0], straight: 1, pole: [1, 0, 0.3] } },
      B: { hip: [-0.04, 0.435], torso: -66, head: 10, legs: { ik: [0.86, 0.09], fw: 0.1, foot: -50, pole: [0, 1, 0] }, arms: { ik: [-0.36, 0.12], gw: 0.34, hand: 'flat', flatDir: [1, 0, 0], straight: 1, pole: [1, 0, 0.3] } } });
    // ---- De pie: estiramientos, yoga, boxeo, rodillas altas, patinaje ----
    var ST = { ik: [0, ANK], fw: 0.14 };
    variant('stretching', 'squatBW', { twP: -60, p: ['hams', 'lowback'], s: ['lats', 'calves'], period: 5000, cam: { az: 60 },
      A: { hip: STAND, torso: 0, head: 6, legs: ST, arms: { ua: 176, fa: 176, palm: [0, 0, -1] } },
      B: { hip: [-0.2, 0.9], torso: 92, head: -20, legs: ST, arms: { ua: 2, fa: 2, palm: [0, 0, -1] } } });
    // Yoga: guerrero II con respiración (rodilla delantera doblada, brazos en cruz)
    variant('yoga', 'squatBW', { p: ['quads', 'glutes', 'adductors'], s: ['deltsS', 'abs'], period: 5000, cam: { az: 70 },
      A: { hip: [0, 0.86, 0], torso: 0, head: 0, legsR: { ik: [0.42, ANK, 0.13], fw: 0.12, toe: 0 }, legsL: { ik: [-0.42, ANK, 0.13], fw: 0.12, toe: 60 }, legs: null, arms: { ua: 90, fa: 90, plane: 'f', palm: [0, -1, 0] }, twist: -20 },
      B: { hip: [0.02, 0.83, 0], torso: 0, head: 0, legsR: { ik: [0.42, ANK, 0.13], fw: 0.12, toe: 0 }, legsL: { ik: [-0.42, ANK, 0.13], fw: 0.12, toe: 60 }, legs: null, arms: { ua: 92, fa: 92, plane: 'f', palm: [0, -1, 0] }, twist: -22 } });
    // Boxeo: guardia, jab de izquierda y directo de derecha con giro de cadera
    (function () {
      var lg = { L: { ik: [0.16, ANK, 0.12], fw: 0.12, toe: 10 }, R: { ik: [-0.2, ANK, 0.13], fw: 0.12, toe: 30 } };
      var gL = { ik: [0.22, 1.42, 0.1], palm: 'neu', pole: [0, -1, 0.3] }, gR = { ik: [0.18, 1.4, 0.06], palm: 'neu', pole: [0, -1, 0.3] };
      function bx(o) { return Object.assign({ hip: [-0.02, 0.92], torso: 6, head: -4, legsL: lg.L, legsR: lg.R, armsL: gL, armsR: gR, twist: -10 }, o); }
      var G = bx({}), J = bx({ armsL: { ik: [0.55, 1.38, 0.08], palm: 'pro', pole: [0, -1, 0.3] }, twist: -16 }), C = bx({ armsR: { ik: [0.55, 1.38, -0.02], palm: 'pro', pole: [0, -1, 0.3] }, twist: 14 });
      variant('boxing', 'squatBW', { p: ['deltsF', 'triceps'], s: ['obliques', 'pecs', 'calves'], A: null, B: null, period: 1800, cam: { az: 50 },
        keys: [[0, G], [0.12, J], [0.26, G], [0.42, C], [0.58, G], [1, G]] });
    })();
    // Rodillas altas: carrera en el sitio con las rodillas a la altura de la cadera
    (function () {
      var st = { ik: [0.02, ANK + 0.02], fw: 0.12, foot: 15 }, upK = { th: 92, sh: 6, fw: 0.12, foot: 20 };
      function hk(r) { return { hip: [0, 1.0], torso: -2, head: 0, legsR: r ? upK : { th: 2, sh: 2, fw: 0.12 }, legsL: r ? { th: 2, sh: 2, fw: 0.12 } : upK, armsR: { ua: r ? -30 : 50, fa: r ? 60 : 100, palm: 'neu' }, armsL: { ua: r ? 50 : -30, fa: r ? 100 : 60, palm: 'neu' } }; }
      variant('highKnees', 'squatBW', { p: ['hipFlex', 'quads'], s: ['calves', 'abs', 'glutes'], A: null, B: null, period: 700, thumb: 0.0, cam: { az: 70 },
        keys: [[0, hk(true)], [0.5, hk(false)], [1, hk(true)]] });
    })();
    // Patinaje: zancadas laterales de patinador, apoyo en una pierna y la otra cruza por detrás
    (function () {
      var SC = { rel: [0.36, -0.28, -0.14], palm: 'neu', pole: [-0.3, -1, 0.6] }, SO = { rel: [-0.12, -0.44, 0.22], palm: 'neu', pole: [-1, 0.2, 0.4] }, SM = { rel: [0.14, -0.44, 0.06], palm: 'neu', pole: [-1, -0.4, 0.5] }; // el brazo que cruza pasa por delante del pecho
      function sk(r) { var s = r ? 1 : -1; return { hip: [-0.1, 0.76, 0.34 * s], torso: 32, head: -12, twist: 10 * s,
        legsR: { ik: r ? [0.04, ANK, 0.12] : [-0.36, 0.2, -0.1], fw: 0.12, foot: r ? 0 : 40 }, legsL: { ik: r ? [-0.36, 0.2, -0.1] : [0.04, ANK, 0.12], fw: 0.12, foot: r ? 40 : 0 },
        armsR: r ? SC : SO, armsL: r ? SO : SC }; }
      var M = { hip: [-0.05, 0.92, 0], torso: 22, head: -8, legsR: { ik: [-0.1, 0.16, 0.1], fw: 0.12, foot: 20 }, legsL: { ik: [-0.1, 0.16, 0.1], fw: 0.12, foot: 20 }, armsR: SM, armsL: SM };
      variant('skating', 'squatBW', { p: ['quads', 'glutes', 'gluteMed'], s: ['adductors', 'calves'], A: null, B: null, period: 2000, thumb: 0.15, cam: { az: 80 },
        keys: [[0, sk(true)], [0.2, sk(true)], [0.35, M], [0.5, sk(false)], [0.7, sk(false)], [0.85, M], [1, sk(true)]] });
    })();
    // Arrastre de trineo: arnés con correas al trineo de detrás; marcha inclinada hacia delante
    variant('sledDrag', 'walk', { load: 'none', p: ['quads', 'glutes'], s: ['calves', 'hams', 'abs'], bands: [[[-1.5, 0.2, -0.18], 'backL', { at: 'backL', u: 0.12, f: 0.11 }, { at: 'chest', s: -0.08, u: 0.03 }], [[-1.5, 0.2, 0.18], 'backR', { at: 'backR', u: 0.12, f: 0.11 }, { at: 'chest', s: 0.08, u: 0.03 }], ['axL', { at: 'chest', u: -0.02 }, 'axR']] /* arnés: correas por encima de los hombros hasta el pecho y cincha bajo el pecho */, boxes: [[-1.65, 0.22, 0, 0.45, 0.6]], period: 1300, cam: { az: 40, dist: 1.3 } });
    // Vuelta al mundo con kettlebell: la pesa rodea la cintura pasando de una mano a otra delante y detrás
    (function () {
      var lg = { ik: [0, ANK], fw: 0.18 };
      function h(x, y, z, pole) { return { ik: [x, y, z], palm: 'neu', pole: pole || [0, -1, 0.3] }; }
      var RST = h(0.05, 0.86, 0.22), F = h(0.27, 0.97, 0.03), S = h(0.03, 0.97, 0.33, [-0.3, -1, 0.5]), Bk = h(-0.25, 1.0, 0.04, [-0.5, -1, 0.2]);
      function w(o) { return Object.assign({ hip: STAND, torso: 2, legs: lg }, o); }
      variant('kbAroundWorld', 'swing', { kbHand: ['R', 'hang'], p: ['obliques', 'abs'], s: ['deltsF', 'forearms', 'lowback'], A: null, B: null, period: 3200, thumb: 0.25, cam: { az: 40 },
        keys: [[0, w({ armsR: F, armsL: F, kbH: 'R' })], [0.25, w({ armsR: S, armsL: RST, kbH: 'R' })], [0.48, w({ armsR: Bk, armsL: Bk, kbH: 'R' })], [0.52, w({ armsR: Bk, armsL: Bk, kbH: 'L' })], [0.75, w({ armsR: RST, armsL: S, kbH: 'L' })], [0.97, w({ armsR: F, armsL: F, kbH: 'L' })], [1, w({ armsR: F, armsL: F, kbH: 'R' })]] });
    })();
    // Tumbado de lado (sobre el lado derecho): almeja y elevación lateral de pierna con la pierna de arriba (izquierda)
    (function () {
      var R0 = [90, 0, 0.17, 0, -90], hd = { rel: [0.08, 0.27, -0.07], palm: 'neu', pole: [1, 0, 0] } /* la mano sujeta la cabeza por debajo (quedaba 7 cm dentro) */, top = { rel: [0.24, -0.36, 0.08], palm: 'pro' };
      function sl(o) { return Object.assign({ hip: [0, 0.97], torso: 0, head: 0, lean: -14, roll: R0, armsR: hd, armsL: top }, o); }
      var kb = { ik: [0.02, 0.35, 0.07], fw: 0.07, pole: [1, 0, 0], foot: 10 };
      variant('clamshell', 'plank', { side: 'L', p: ['gluteMed'], s: ['glutes'], scene: ['mat'], matX: -0.92, cam: { az: 12, el: 28, y: 0.3 },
        A: sl({ legsR: kb, legsL: kb }), B: sl({ legsR: kb, legsL: { ik: [0.02, 0.35, 0.07], fw: 0.07, pole: [1, 0, 1.3], foot: 10 } }) });
      var st = { ik: [0, ANK, 0.07], fw: 0.07, foot: 0 };
      variant('sideLegRaise', 'plank', { side: 'L', p: ['gluteMed'], s: ['glutes', 'obliques'], scene: ['mat'], matX: -0.85, cam: { az: 12, el: 28, y: 0.3 },
        A: sl({ legsR: st, legsL: st }), M: sl({ legsR: st, legsL: { ik: [0, 0.12, 0.36], fw: 0.07, foot: 0 } }), B: sl({ legsR: st, legsL: { ik: [0, 0.22, 0.6], fw: 0.07, foot: 0 } }) });
    })();
    // Poleas siempre al frente o a la izquierda de la persona: los ejercicios con la torre a la derecha se reflejan
    (function () {
      function mp(f) {
        if (!f) return f; var q = cloneP(f), t;
        t = q.armsL; q.armsL = q.armsR; q.armsR = t; t = q.legsL; q.legsL = q.legsR; q.legsR = t;
        if (q.armsL === undefined) delete q.armsL; if (q.armsR === undefined) delete q.armsR; if (q.legsL === undefined) delete q.legsL; if (q.legsR === undefined) delete q.legsR;
        if (q.hip && q.hip.length > 2) q.hip[2] = -q.hip[2];
        if (q.twist) q.twist = -q.twist; if (q.lean) q.lean = -q.lean;
        return q;
      }
      ['woodchop', 'woodchopLowHigh', 'cableFlyOne'].forEach(function (k) {
        var d = P[k]; if (!d) return;
        if (d.side) d.side = d.side === 'R' ? 'L' : 'R';
        if (d.load === 'cableR') d.load = 'cableL';
        if (d.towerPos) d.towerPos = [d.towerPos[0], -d.towerPos[1]];
        if (d.anchor) d.anchor = [d.anchor[0], d.anchor[1], -d.anchor[2]];
        if (d.cam && d.cam.az != null) d.cam = Object.assign({}, d.cam, { az: 180 - d.cam.az });
        d.A = mp(d.A); d.B = mp(d.B); if (d.keys) d.keys = d.keys.map(function (kv) { return [kv[0], mp(kv[1])]; });
      });
    })();
    // Poleas genéricas: al frente (encogimientos y remo al mentón con barra desde la polea baja), detrás solo cuando la
    // técnica lo exige (elevación frontal: el cable pasa entre las piernas), y el remo a una mano con la torre al frente
    P.shrug.towerPos = [0.85, 0]; P.shrug.anchor = [0.78, 0.14, 0];
    P.uprightRow.towerPos = [0.85, 0]; P.uprightRow.anchor = [0.78, 0.14, 0];
    if (P.lateral) { P.lateral.towerPos = [1.15, 0]; P.lateral.anchor = [1.07, 0.14, 0]; P.lateral.eqOv = Object.assign({}, P.lateral.eqOv, { cable: Object.assign({}, (P.lateral.eqOv || {}).cable, { cam: { az: 28, az2: 145 } }) }); P.lateral.handleW = 0.42; /* barra que llega a las dos manos */ }
    P.seatedRowOneArm.towerPos = [1.02, 0.12];
    // Press de pecho en polea: de pie entre las dos torres, cables desde atrás a la altura del pecho; empuja al frente
    variant('cablePress', 'cableFly', { p: ['pecs'], s: ['deltsF', 'triceps', 'pecsU'], pulleyY: 1.3,
      A: { arms: { relC: [0.15, -0.06], gw: 0.42, palm: 'pro', pole: [-1, -0.3, 0.6] } },
      B: { arms: { relC: [0.62, -0.02], gw: 0.26, palm: 'pro', straight: 1, pole: [-1, -0.3, 0.6] } } });
    // Press de hombro en Smith: sentado en el banco con respaldo, la barra guiada por la Smith (sin torre de discos)
    variant('ohpSmith', 'ohpSeated', { smith: true, stack: false, A: { arms: { relC: [0.26, 0.075], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } }, B: { arms: { relC: [0.26, 0.46], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } } }); // en Smith la barra sube en vertical por delante de la cara (antes el carril quedaba a 1 cm de la nariz y las manos se iban detrás de la cabeza)
    // Patada de tríceps en polea: de cara a la máquina, polea baja al frente
    P.kickback.towerPos = [0.95, 0.15]; P.kickback.anchor = [0.88, 0.16, 0.15]; P.kickback.eqOv = Object.assign({}, P.kickback.eqOv, { cable: { load: 'cableR' } }); // el cable va a la mano que trabaja (antes terminaba en un asa suelta)
    // Escalada: las dos vistas desde la espalda del escalador (de frente lo tapa la pared)
    P.climbing.cam = Object.assign({}, P.climbing.cam, { az: -60 }); cam2('climbing', -120, 12);
    // Hip thrust en Smith: la barra guiada por la Smith sobre la cadera (sin torre de discos)
    variant('hipThrustSmith', 'hipThrust', { smith: true, stack: false, cam: Object.assign({}, P.hipThrust.cam, { az: 40 }) });
  })();

  // lote variants_b13.js
  // ================= Lote 13: ejercicios nuevos (parte A) =================
  (function () {
    function kmap(k, fn) { P[k].keys = P[k].keys.map(function (kv) { var p = cloneP(kv[1]); ['arms', 'armsL', 'armsR'].forEach(function (n) { if (p[n]) p[n] = fn(cloneP(p[n]), n, p); }); return [kv[0], p]; }); }
    // Press de banca con pausa: la barra se detiene un segundo sobre el pecho antes de subir
    var BA = P.bench.A, BB = P.bench.B;
    variant('benchPause', 'bench', { A: null, B: null, period: 4200, keys: [[0, BA], [0.32, BB], [0.58, BB], [0.86, BA], [1, BA]] });
    // Flexiones con agarre ancho: manos bien por fuera de los hombros, más pectoral; cuerpo en línea talón-cadera-hombro
    variant('pushupWide', 'pushup', { s: ['deltsF', 'pecsU'], A: { hip: [-0.08, 0.455], torso: 74 }, B: { hip: [-0.03, 0.31], torso: 84 } }); eachArm('pushupWide', function (a) { a.gw = 0.36; return a; });
    // Remo Yates: tronco más erguido (unos 45º) y agarre supino; la barra sube al abdomen bajo
    variant('rowYates', 'row', { p: ['lats', 'trapsM'], s: ['biceps', 'deltsR'],
      A: { hip: [-0.13, 0.9], torso: 42, head: -14, arms: { ik: [0.2, 0.68], gw: 0.25, pole: [-1, 0.4, 0.4], palm: 'sup' } },
      B: { hip: [-0.13, 0.9], torso: 42, head: -14, arms: { ik: [0.02, 0.88], gw: 0.25, pole: [-1, 0.4, 0.4], palm: 'sup' } } });
    // Peso muerto con agarre de arrancada: manos muy abiertas
    variant('deadliftSnatchGrip', 'deadlift', { keys: hingeKeys([[-0.3, 0.6, 72, 0.225], [-0.31, 0.7, 72, 0.34], [-0.32, 0.83, 68, 0.45], [-0.29, 0.9, 60, 0.58], [-0.24, 0.94, 48, 0.7], [-0.1, 0.97, 24, 0.82], [-0.02, 0.97, 2, 0.83]], 0.082), s: ['traps', 'hams', 'lowback', 'forearms'] }); kmap('deadliftSnatchGrip', function (a) { a.gw = 0.44; return a; }); // agarre de arrancada: manos a ~0,9 m
    P.deadliftSnatchGrip.keys = P.deadliftSnatchGrip.keys.map(function (kv) { var p = cloneP(kv[1]); if (p.hip) { var dr = 0.035; p.torso = (p.torso || 0) - 4 * Math.max(0, Math.min(1, (0.97 - p.hip[1]) / 0.35)); p.hip = [p.hip[0], p.hip[1] - dr]; } return [kv[0], p]; });
    // Curl predicador inverso: agarre prono, trabaja el braquiorradial
    variant('preacherCurlRev', 'preacherCurl', { p: ['brachiorad', 'biceps'], s: ['forearmExt'] }); eachArm('preacherCurlRev', function (a) { a.palm = 'pro'; return a; });
    // Curl martillo inclinado: tumbado en el banco inclinado, palmas enfrentadas
    variant('curlInclineHammer', 'curlIncline', { p: ['brachiorad', 'biceps'] }); eachArm('curlInclineHammer', function (a) { a.palm = 'neu'; return a; }); P.curlInclineHammer.keys = P.curlInclineHammer.keys.map(function (k) { var f = cloneP(k[1]); f.arms = Object.assign({}, f.arms, { palm: 'neu' }); return [k[0], f]; }); // las claves heredadas traían la palma supina: martillo en todo el recorrido
    // Giros rusos con disco: el disco sujeto por los lados
    variant('russianTwistPlate', 'russianTwist', { load: 'plate', plateAtHands: 'grip' });
    // Swing con mancuerna: una mancuerna en vertical sujeta con las dos manos
    variant('swingDb', 'swing', { load: 'goblet', dbAlongArms: true });
    // Pallof con banda: la banda anclada a la izquierda a la altura del pecho; las manos salen del esternón hasta estirar los codos
    variant('pallofBand', 'pallof', { load: 'none', stack: false, towerPos: null, anchor: null, bands: [['handL', [0.05, 1.2, -1.0]], ['handR', [0.05, 1.2, -1.0]]],
      A: { arms: { relC: [0.245, -0.12], gw: 0.03, palm: 'neu', pole: [-1, -0.6, 0.3] } }, B: { arms: { relC: [0.53, -0.1], gw: 0.03, palm: 'neu', pole: [-1, -0.6, 0.3] } } });
    // Leñador con banda: banda anclada en alto del lado donde empieza el tajo (como la polea), baja cruzando el cuerpo sin doblarse de más
    variant('woodchopBand', 'woodchop', { load: 'none', stack: false, towerPos: null, anchor: null, boxes: [[0.75, 2.1, -0.9, 0.05, 0.05, 0, 1], [0.75, 0.02, -0.9, 0.36, 0.36, 0, 1]], cam: Object.assign({}, P.woodchop.cam, { az2: 5, el2: 12 }), bands: [['handL', [0.75, 2.0, -0.9]], ['handR', [0.75, 2.0, -0.9]]] });
    P.woodchopBand.keys = P.woodchopBand.keys.map(function (kv) { var p = cloneP(kv[1]); if (p.torso > 30) { p.torso = 28; p.hip = [p.hip[0] + 0.03, p.hip[1] + 0.03]; } return [kv[0], p]; });
    // Con kettlebell: la pesa colgando del asa en la mano (remo y peso muerto a una pierna) o con las dos manos juntas en el asa (rumano)
    variant('dbRowKb', 'dbRow', { load: 'kb', kbHand: ['R', 'hang', 'down'] }); eachArm('dbRowKb', function (a, f, n) { if (n === 'armsR' && a.ik) a.ik = [a.ik[0], a.ik[1], 0.33]; return a; }); // la bola, más ancha que la mancuerna, pasa por fuera del muslo
    variant('singleLegRdlKb', 'singleLegRdl', { load: 'kb', kbHand: ['R', 'hang', 'down'] }); eachArm('singleLegRdlKb', function (a, f, n) { if (n === 'armsR' && a.rel) a.rel = [a.rel[0] + 0.04, a.rel[1], 0.1]; return a; });
    variant('rdlKb', 'rdl', { load: 'kb' }); kmap('rdlKb', function (a) { a.gw = 0.075; a.ik = [0.15, a.ik[1] + 0.035]; return a; }); // la pesa cuelga por delante de los muslos
    // Sentadilla frontal en Smith: la barra guiada por la Smith sobre los hombros
    variant('frontSquatSmith', 'frontSquatBar', { smith: true, stack: false }); [['A', 0.185], ['B', 0.2]].forEach(function (q) { var o = P.frontSquatSmith[q[0]] = Object.assign({}, P.frontSquatSmith[q[0]]); o.arms = Object.assign({}, o.arms, { relC: [q[1], o.arms.relC[1] - (q[0] === 'B' ? 0.03 : 0)] }); }); // el carril fija la barra: va 5 cm más adelante para no meterse en el cuello
    // Pullover con barra: la barra sujeta con agarre prono al ancho de los hombros
    variant('pulloverBar', 'pullover', { load: 'bar', bakeBar: true }); eachArm('pulloverBar', function (a) { a.palm = 'pro'; return a; });
  })();

  // lote variants_b14.js
  // ================= Lote 14: ejercicios nuevos (parte B) =================
  (function () {
    // Press guillotina: agarre ancho, codos muy abiertos y la barra baja hacia la base del cuello
    variant('benchGuillotine', 'bench', { p: ['pecsU', 'pecs'], s: ['deltsF', 'triceps'],
      A: { arms: { ik: [-0.33, 0.98], gw: 0.36, palm: 'pro', pole: [0, -1, 0.9] } }, B: { arms: { ik: [-0.33, 0.74], gw: 0.36, palm: 'pro', pole: [0, -1, 0.9] } } });
    // Rotación externa en polea: el codo pegado al costado y a 90º; el antebrazo gira hacia fuera contra la polea de la izquierda
    variant('extRotCable', 'lateralRaise', { side: 'R', load: 'cableR', stack: true, towerPos: [0.4, -0.95], anchor: [0.4, 1.15, -0.88], p: ['deltsR'], s: ['deltsS', 'traps'], cam: { az: 40 },
      A: { arms: null, armsR: { rel: [0.28, -0.22, -0.23], palm: 'neu', pole: [-0.3, -1, 0.1] }, armsL: { rel: [0.02, HANG, 0.05], palm: 'neu' } },
      M: { arms: null, armsR: { rel: [0.36, -0.22, 0.02], palm: 'neu', pole: [-0.3, -1, 0.1] }, armsL: { rel: [0.02, HANG, 0.05], palm: 'neu' } },
      B: { arms: null, armsR: { rel: [0.24, -0.22, 0.27], palm: 'neu', pole: [-0.3, -1, 0.1] }, armsL: { rel: [0.02, HANG, 0.05], palm: 'neu' } } });
    // Press Z: sentado en el suelo con las piernas estiradas al frente; press de la barra sin apoyo de espalda
    var ZL = { th: 90, sh: 90, fw: 0.15, footRel: 10 };
    variant('ohpZ', 'ohp', { stack: false, scene: ['mat'], s: ['deltsS', 'triceps', 'abs'], cam: { az: 40, y: 0.5 },
      A: { hip: [0, 0.13], torso: 0, legs: ZL, arms: { ik: [0.1, 0.6], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } },
      B: { hip: [0, 0.13], torso: -2, legs: ZL, arms: { ik: [0.0, 1.06], gw: 0.27, pole: [0.4, -1, 0.5], palm: 'pro' } } });
    // Paseo de maleta: una sola mancuerna en la mano derecha; el tronco no se inclina hacia ella
    variant('suitcaseCarry', 'walk', { load: 'handR', side: 'R', both: ['forearms'], p: ['obliques', 'forearms'], s: ['traps', 'glutes', 'abs'] });
    // Sentadilla cosaca: base muy ancha fija; baja sobre una pierna mientras la otra queda totalmente estirada, apoyada en el talón con la punta hacia arriba; alterna de lado
    (function () {
      var W = 0.5, arms = { relC: [0.3, -0.05], gw: 0.045, palm: [0, 0.6, -1], pole: [0, -1, 0.5] };
      var bent = { ik: [0.0, ANK, W], fw: 0.11, toe: 22, pole: [1, 0, 0.1] }, flat = { ik: [0.0, ANK, W], fw: 0.11, toe: 22, pole: [1, 0, 0.45] }, heel = { ik: [0.02, 0.075, W], fw: 0.11, toe: 22, foot: -38, pole: [1, 0, 0.45] };
      var stand = { hip: [0, 0.84, 0], torso: 4, legsL: flat, legsR: flat, arms: arms };
      var downR = { hip: [-0.18, 0.47, 0.25], torso: 30, head: -6, legsL: heel, legsR: bent, arms: arms };
      var downL = { hip: [-0.18, 0.47, -0.25], torso: 30, head: -6, legsL: bent, legsR: heel, arms: arms };
      variant('cossackSquat', 'lateralLungeBW', { p: ['quads', 'adductors', 'glutes'], s: ['hams'], period: 5200, cam: { az: 80 },
        keys: [[0, stand], [0.08, stand], [0.25, downR], [0.33, downR], [0.5, stand], [0.58, stand], [0.75, downL], [0.83, downL], [1, stand]] });
    })();
    // Puente de glúteos con banda: mini banda por encima de las rodillas, se empujan hacia fuera
    variant('gluteBridgeBand', 'gluteBridge', { bands: thighLoop(), p: ['glutes', 'gluteMed'], s: ['hams'] });
    // Plancha con elevación de pierna: en plancha alta, sube una pierna estirada y luego la otra
    (function () {
      // plancha alta (sobre las manos, brazos verticales): cuerpo en línea talón-cadera-hombro bien separado del suelo; la pierna sube estirada desde la cadera
      var base = Object.assign({}, P.pushup.A, { hip: [-0.08, 0.455], torso: 74, head: -8 }), dn = { ik: [-0.935, 0.207], fw: 0.1, foot: 65, pole: [0, -1, 0] }, up = { ik: [-0.972, 0.54], fw: 0.1, foot: 65, pole: [0, -1, 0] };
      function pl(l, r) { return Object.assign({}, base, { legs: null, legsL: l, legsR: r }); }
      variant('plankLegLift', 'plank', { p: ['abs', 'glutes'], s: ['lowback', 'deltsF'], A: null, B: null, period: 3600, cam: { az: 30, y: 0.35 },
        keys: [[0, pl(dn, dn)], [0.2, pl(dn, up)], [0.4, pl(dn, dn)], [0.5, pl(dn, dn)], [0.7, pl(up, dn)], [0.9, pl(dn, dn)], [1, pl(dn, dn)]] });
    })();
    // Saltos con rodillas al pecho: salto vertical explosivo llevando las rodillas al pecho en el aire
    (function () {
      var K = P.jumpSquat.keys.map(function (kv) { return [kv[0], cloneP(kv[1])]; });
      var T = Object.assign({}, K[2][1], { hip: [0.0, 1.24], torso: 12, legs: { ik: [0.2, 0.96], fw: 0.15, foot: 30 }, arms: { rel: [0.3, -0.25, 0.1], palm: 'neu' } });
      K[2] = [K[2][0], T];
      variant('tuckJump', 'jumpSquat', { p: ['quads', 'glutes', 'hipFlex'], s: ['calves', 'abs'], keys: K });
    })();
    // Lanzamiento rotacional de balón medicinal: de lado a la pared, carga el balón junto a la cadera derecha y lo lanza girando
    (function () {
      var lg = { ik: [0.0, ANK], fw: 0.22 };
      function th(tw, rc) { return { hip: [-0.05, 0.9], torso: 8, twist: tw, legs: lg, arms: { relC: rc, gw: 0.12, palm: 'neu', pole: [0, -1, 0.4] } }; }
      var W = th(40, [0.34, -0.2]), M = th(0, [0.4, -0.12]), Th = th(-38, [0.525, -0.02]);
      variant('mbRotThrow', 'swing', { load: 'medball', ballAlongArms: true, sideThrow: [0.47, 0.66, 0.85], boxes: [[1.17, 1.9, 0.98, 0.06, 1.2, 1.9, 1, -40]], /* pared frente al lanzamiento */ p: ['obliques'], s: ['abs', 'deltsF', 'glutes'], A: null, B: null, period: 2200, cam: { az: 140 },
        keys: [[0, W], [0.18, W], [0.36, M], [0.48, Th], [0.6, Th], [0.82, M], [1, W]] });
    })();
  })();

  // lote variants_b15.js
  // ================= Lote 15: ejercicios nuevos =================
  (function () {
    // Hip thrust con banda: espalda en el banco, mini banda sobre las rodillas que se empujan hacia fuera
    variant('hipThrustBand', 'hipThrustBW', { bands: thighLoop(), p: ['glutes', 'gluteMed'], s: ['hams'] });
    // Peso muerto con pausa: la barra se detiene un segundo justo por debajo de la rodilla al subir
    (function () {
      var K = P.deadlift.keys, T = [0, 0.04, 0.12, 0.26, 0.31, 0.36, 0.41, 0.46, 0.52, 0.6, 0.65, 0.7, 0.75, 0.8, 0.86, 0.93, 1];
      var src = [0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
      variant('deadliftPause', 'deadlift', { period: 5200, keys: T.map(function (t, i) { return [t, cloneP(K[src[i]][1])]; }) });
    })();
    // Sentadilla con barra de seguridad: la barra acolchada sobre los trapecios; los mangos curvos llegan por delante y las manos los sujetan
    variant('squatSafetyBar', 'squat', { ssb: true, s: ['glutes', 'adductors', 'lowback', 'abs'], A: { arms: { bar: 'ssb' }, torso: 2 }, B: { arms: { bar: 'ssb' }, torso: 32, hip: [-0.2, 0.52] } });
  })();

  // lote variants_b16.js
  // ================= Lote 16: ejercicios nuevos =================
  (function () {
    var AR = function (x, y) { return { ik: [x, y], gw: 0.3, pole: [0.2, -1, 0.6], palm: 'pro' }; };
    // Press tras nuca: la barra sale de los trapecios y sube por detrás de la cabeza, que se adelanta un poco para dejarle paso
    var TN = { hip: [0, 0.97], torso: 0, head: 12, legs: P.ohp.A.legs, arms: AR(-0.13, 1.47) }, TT = { hip: [0, 0.97], torso: -2, head: 4, legs: P.ohp.A.legs, arms: AR(-0.05, 1.96) };
    variant('pressBehindNeck', 'ohp', { p: ['deltsF', 'deltsS'], s: ['triceps', 'traps'], A: TN, B: TT });
    // Press Bradford: la barra pasa de delante a detrás de la cabeza sin bloquear arriba, siempre un poco por encima de la frente
    (function () {
      var F = { hip: [0, 0.97], torso: 0, head: 0, legs: P.ohp.A.legs, arms: AR(0.165, 1.45) };
      var U = { hip: [0, 0.97], torso: -1, head: 4, legs: P.ohp.A.legs, arms: AR(0.0, 1.86) };
      // la barra rodea la cabeza en arco, a más de 14 cm de su centro (antes la cruzaba por la cara y la coronilla)
      var A1 = { hip: [0, 0.97], torso: 0, head: -2, legs: P.ohp.A.legs, arms: AR(0.205, 1.62) }, A2 = { hip: [0, 0.97], torso: -1, head: 0, legs: P.ohp.A.legs, arms: AR(0.16, 1.78) };
      var B2 = { hip: [0, 0.97], torso: -1, head: 8, legs: P.ohp.A.legs, arms: AR(-0.13, 1.79) }, B1 = { hip: [0, 0.97], torso: 0, head: 12, legs: P.ohp.A.legs, arms: AR(-0.15, 1.6) };
      var Bk = { hip: [0, 0.97], torso: 0, head: 12, legs: P.ohp.A.legs, arms: AR(-0.13, 1.5) };
      variant('pressBradford', 'ohp', { p: ['deltsF', 'deltsS'], s: ['triceps', 'traps'], A: null, B: null, period: 4000,
        keys: [[0, F], [0.06, F], [0.13, A1], [0.19, A2], [0.25, U], [0.32, B2], [0.38, B1], [0.44, Bk], [0.56, Bk], [0.62, B1], [0.68, B2], [0.75, U], [0.81, A2], [0.87, A1], [0.94, F], [1, F]] });
    })();
  })();
  // Correcciones de cámara (supervisor, biblioteca antigua): ángulos sin aparato delante, medidos con occl.js
  [['chestPressDecline', { az2: 90 }], ['chestPressConverge', { az2: 90 }], ['pulloverMachine', { az2: 150 }], ['backExtMachine', { az2: -55 }],
   ['shrug', { az2: -90 }], ['hspu', { az2: 90 }], ['handstand', { az2: 90 }], ['highRowMachine', { az2: -125 }], ['torsoRotationMachine', { az2: 180, el2: 40 }],
   ['preacherCurl', { az2: 90 }], ['calfDbSingle', { az2: 125 }], ['skiErg', { az: -30 }], ['dragonFlag', { dist: 1.25, y: 0.8 }], ['toeTouch', { dist: 1.3, y: 0.6 }], ['concentrationCurl', { az2: 0 }], ['deadliftPause', { dist: 1.1 }]
  ].forEach(function (c) { P[c[0]].cam = Object.assign({}, P[c[0]].cam, c[1]); });

  // lote variants_b17.js
  (function () {
    // Peso muerto con déficit: de pie sobre una plataforma de 5 cm; la barra arranca en el suelo, así que abajo la cadera baja más que en el normal
    var DF = 0.035;
    var dk = hingeKeys([[-0.32, 0.665, 72, 0.225], [-0.33, 0.77, 71, 0.34], [-0.32, 0.865, 68, 0.49], [-0.29, 0.935, 60, 0.62], [-0.24, 0.975, 48, 0.735], [-0.1, 1.005, 24, 0.855], [-0.02, 1.005, 2, 0.865]], 0.082); // como el normal, 3,5 cm más arriba salvo la barra, que sale del suelo
    dk.forEach(function (k) { k[1].legs = { ik: [-0.04, ANK + DF], fw: 0.11 }; });
    variant('deadliftDeficit', 'deadlift', { cam: Object.assign({}, P.deadlift.cam, { y: 0.5 }), boxes: [[-0.02, DF, 0, 0.42, 0.62]], keys: dk });

    // Remo Kroc: de pie, mano libre en un soporte, tronco algo más alto que el remo con mancuerna; recorrido largo con un leve giro del tronco arriba
    var kLegs = { legsL: { ik: [0.18, ANK, 0.16] }, legsR: { ik: [-0.34, ANK, 0.24] }, legs: null }, kSup = { ik: [0.5, 0.72, 0.22], hand: 'flat', flatDir: [1, 0, 0] };
    variant('krocRow', 'dbRow', { scene: [], boxes: [[0.6, 0.7, -0.24, 0.3, 0.36]], s: ['deltsR', 'biceps', 'trapsM', 'forearms'],
      A: Object.assign({ hip: [-0.16, 0.86], torso: 70, head: -14, armsL: kSup, armsR: { ik: [0.28, 0.5, 0.24], pole: [-1, 0.6, 0.35], palm: 'neu' } }, kLegs),
      B: Object.assign({ hip: [-0.16, 0.86], torso: 64, twist: -8, head: -12, armsL: kSup, armsR: { ik: [0.04, 0.86, 0.31], pole: [-1, 0.6, 0.35], palm: 'neu' } }, kLegs) });

    // Elevación lateral inclinada: agarrado a un poste con la mano izquierda, el cuerpo recto se inclina hacia la derecha y el brazo derecho sube de lado
    var lnLegs = { legs: FEET }, post = { ik: [0.04, 1.18, 0.5], palm: 'neu', pole: [0, -1, -0.3] };
    variant('lateralLeanAway', 'lateralRaise', { side: 'R', load: 'handR', both: [], boxes: [[0.04, 1.7, -0.535, 0.032, 0.032, 0, 1], [0.04, 0.02, -0.6, 0.3, 0.24, 0, 1]], cam: { az: 20, dist: 1.45 },
      A: Object.assign({ hip: [0, 0.96, 0.08], torso: 0, lean: 20, arms: null, armsL: post, armsR: { ik: [-0.02, 0.79, 0.47], pole: [-1, 0, 0.3], palm: [0, 0, -1] } /* el brazo cuelga a plomo del hombro */ }, lnLegs),
      B: Object.assign({ hip: [0, 0.96, 0.08], torso: 0, lean: 20, arms: null, armsL: post, armsR: { ik: [0.02, 1.34, 0.885], pole: [-1, 0.2, 0], palm: [0, -1, -0.15] } }, lnLegs) });

    // Talones sentado con mancuerna: sentado en un banco, la punta de los pies sobre un disco y una mancuerna atravesada sobre las rodillas
    function sc(foot, ky) {
      var b = { hip: [-0.24, 0.52], torso: 2, legs: { ball: [0.3, 0.075], foot: foot, fw: 0.12, pole: [1, 0.6, 0] } };
      var k = solve(Object.assign({}, b, { arms: { ua: 0, fa: 0 } })).knee.R;
      return Object.assign(b, { arms: { ik: [k.x - 0.02, k.y + ky], gw: 0.11, palm: 'pro', pole: [0, -1, 0.5] } });
    }
    variant('seatedCalfDb', 'seatedCalf', { load: 'hip', scene: ['stool'], boxes: [[0.3, 0.05, 0, 0.16, 0.5]], A: sc(-18, 0.13), B: sc(30, 0.13) });
  })();

  // lote variants_b18.js
  (function () {
    // Zancada atrás con déficit: de pie sobre una plataforma; la izquierda baja al suelo detrás, así la rodilla delantera baja más
    var DF = 0.1;
    function st(lx, ly, lf, hip, tor) { return { hip: hip, torso: tor || 0, legsL: { ball: [lx, ly], foot: lf }, legsR: { ball: [0.13, DF], foot: 0 }, arms: { rel: [tor > 9 ? 0.12 : 0.02, HANG, tor > 9 ? 0.12 : 0.09], palm: 'neu' } }; }
    var stand = st(0.13, DF, 0, [0, 0.97 + DF]), lift = st(-0.12, DF + 0.16, 10, [-0.05, 0.95 + DF]), plant = st(-0.62, 0.02, 38, [-0.2, 0.92], 10), bot = st(-0.62, 0.035, 60, [-0.2, 0.56], 16);
    variant('reverseLungeDeficit', 'reverseLunge', { boxes: [[0.12, DF, 0, 0.42, 0.6]],
      keys: [[0, stand], [0.08, stand], [0.18, lift], [0.3, plant], [0.46, bot], [0.54, bot], [0.7, plant], [0.82, lift], [0.94, stand], [1, stand]] });
    // Subida lateral al cajón: el cajón está a la derecha; sube de lado con la derecha y la izquierda queda colgando junto al cajón
    var H = 0.32, Z = 0.42;
    function su(lp, rp, hip, tor, lean) { return { hip: hip, torso: tor || 0, lean: lean || 0, legsL: { ik: lp, fw: 0.11, foot: 0 }, legsR: { ik: rp, fw: 0.11, foot: 0 }, arms: HANGD }; }
    var S = su([0, ANK, 0.11], [0, ANK, 0.11], [0, 0.97, 0]), R1 = su([0, ANK, 0.11], [0.02, H + ANK, Z], [-0.04, 0.9, 0.08], 10, -4),
      M = su([0, ANK + 0.05, -0.02], [0.02, H + ANK, Z], [-0.03, 1.08, 0.26], 8, -6), U = su([0.04, H + ANK + 0.01, -0.21], [0.02, H + ANK, Z], [0, H + 0.96, 0.33], 2, -3), RU = su([0, ANK, 0.11], [0.02, H + ANK + 0.07, 0.14], [-0.03, 0.95, 0.02], 6, -2);
    variant('lateralStepUp', 'stepUp', { load: 'none', boxes: [[0.02, H, Z + 0.01, 0.42, 0.44]], cam: { az: 80 }, p: ['quads', 'glutes'], s: ['adductors', 'soleus'],
      keys: [[0, S], [0.05, RU], [0.12, R1], [0.28, M], [0.42, U], [0.52, U], [0.66, M], [0.8, R1], [0.88, RU], [0.95, S], [1, S]] });
  })();
  // plancha: escápulas separadas empujando el suelo (el pecho sube); va al final para que las variantes de 'plank' no lo hereden
  P.plank.A.shr = P.plank.B.shr = -0.042;
  // presses: en la postura más alta la mano llega al alcance del brazo (codo a ~10-15°; antes se quedaba a 45-60°)
  (function () {
    function armOf(p) { return p.arms || p.armsR; }
    function dist(p) { var a = armOf(p); if (!a) return 0; if (a.relC) return Math.hypot(a.relC[0], a.relC[1], (a.gw || 0) - SHO_W); if (!a.ik) return 0; var s = solve(p).sho.R; return Math.hypot(a.ik[0] - s.x, a.ik[1] - s.y, (a.gw || 0) - s.z); }
    function lockPose(p) {
      var a = armOf(p);
      if (a.relC) { var rz = (a.gw || 0) - SHO_W, rr = REACH * REACH - rz * rz, rxy = Math.hypot(a.relC[0], a.relC[1]); if (rr <= 0 || rxy < 1e-4 || Math.sqrt(rr) <= rxy) return p; var kc = Math.sqrt(rr) / rxy, qc = cloneP(p), nc = Object.assign({}, a, { relC: [a.relC[0] * kc, a.relC[1] * kc] }); if (qc.arms) qc.arms = nc; else { qc.armsR = nc; qc.armsL = Object.assign({}, qc.armsL, { relC: nc.relC }); } return qc; }
      var s = solve(p).sho.R, dx = a.ik[0] - s.x, dy = a.ik[1] - s.y, dz = (a.gw || 0) - s.z;
      var r2 = REACH * REACH - dz * dz, dxy = Math.hypot(dx, dy); if (r2 <= 0 || dxy < 1e-4) return p;
      var k = Math.sqrt(r2) / dxy; if (k <= 1) return p;
      var q = cloneP(p), na = Object.assign({}, a, { ik: [s.x + dx * k, s.y + dy * k] });
      if (q.arms) q.arms = na; else { q.armsR = na; q.armsL = Object.assign({}, q.armsL, { ik: na.ik }); }
      return q;
    }
    ['bench', 'incline', 'decline', 'chestPress', 'ohp', 'benchClose', 'floorPress', 'chestPressIncline', 'ohpSeated', 'ohpMachine', 'benchSqueeze', 'benchWide', 'benchFeetUp', 'declineSmith',
      'chestPressConverge', 'benchLarsen', 'benchPause', 'benchGuillotine', 'benchJM', 'ohpSmith', 'pushPress', 'arnoldPress'].forEach(function (k) {
      var d = P[k]; if (!d) return;
      if (d.keys) { var mx = Math.max.apply(null, d.keys.map(function (kk) { return dist(kk[1]); })); d.keys = d.keys.map(function (kk) { return mx > 0 && dist(kk[1]) > mx - 0.03 ? [kk[0], lockPose(kk[1])] : kk; }); }
      else if (d.A && d.B) { var da = dist(d.A), db = dist(d.B); if (da || db) { if (da >= db) d.A = lockPose(d.A); else d.B = lockPose(d.B); } }
    });
  })();
  // manos que no sujetan nada: sueltas y algo curvadas (antes puño cerrado en el aire o dedos en garra)
  (function () {
    function rx(p) { if (!p) return p; var q = cloneP(p); ['arms', 'armsL', 'armsR'].forEach(function (n) { if (q[n] && !q[n].hand && !q[n].bar) q[n] = Object.assign({}, q[n], { hand: 'relax' }); }); return q; }
    ['squatBW', 'jumpSquat', 'deadBug', 'vUp', 'hollowHold', 'hollowRock', 'toeTouch', 'reverseCrunch', 'legRaise', 'lyingKneeRaise', 'scissorKick', 'flutterKick', 'pilates',
      'cossackSquat', 'lateralLungeBW', 'sumoSquat', 'bicycleCrunch', 'russianTwist', 'jumpingJack', 'crunch', 'situp', 'pistol', 'sissySquat', 'wallSit', 'stepUpBW', 'walkingLungeBW', 'lungeBW', 'superman'].forEach(function (k) {
      var d = P[k]; if (!d) return;
      if (d.A) d.A = rx(d.A); if (d.B) d.B = rx(d.B);
      if (d.keys) d.keys = d.keys.map(function (kk) { return [kk[0], rx(kk[1])]; });
    });
  })();
  // máquinas de pierna: asas fijas con poste donde cierran las manos (antes las manos quedaban a 6-17 cm de cualquier pieza)
  ['legPress', 'legPressSingle', 'legPressHoriz', 'legExt', 'legExtSingle', 'legCurl', 'legCurlSeated', 'legCurlStanding', 'calfPress'].forEach(function (k) { if (P[k]) P[k].fixedGrips = true; });
  // curl concentrado en polea: asa en D en la mano que tira (antes el cable llegaba a la mano sin asa)
  // thruster con mancuernas: agarre neutro junto al hombro y codos bajo las manos (heredaba el apoyo de la barra: codos juntos y manos abiertas)
  (function () {
    var rk = { relC: [0.19, 0.02], gw: 0.2, palm: 'neu', pole: [0.5, -1, 0.3] }, md = { relC: [0.15, 0.16], gw: 0.2, palm: 'neu', pole: [0.7, -1, 0.4] }, up = { relC: [0.035, 0.55], gw: 0.2, palm: 'neu', pole: [1, 0, 0.5] };
    P.thruster.eqOv = Object.assign({}, P.thruster.eqOv, { dumbbell: Object.assign({}, (P.thruster.eqOv || {}).dumbbell, { keys: P.thruster.keys.map(function (k, i) { return [k[0], Object.assign({}, k[1], { arms: i === 4 ? md : i === 5 || i === 6 ? up : rk })]; }) }) });
  })();
  // cargadas: el codo arranca y termina de doblarse poco a poco (pasaba de recto a 104° en un cuadro de 33 ms)
  (function () {
    var K = P.powerClean.keys, H = P.hangClean.keys, Q = P.squatClean.keys, m = [0.05, 0.22];
    P.powerClean.keys = K.slice(0, 5).concat([[0.296, mixVal(K[4][1], K[5][1], m[0])], [0.33, mixVal(K[4][1], K[5][1], m[1])]], K.slice(5));
    P.hangClean.keys = [H[0], H[1], H[2], [0.155, mixVal(H[2][1], H[3][1], m[0])], [0.185, mixVal(H[2][1], H[3][1], m[1])], [0.245, H[3][1]], [0.285, H[4][1]], [0.33, H[5][1]], [0.41, H[6][1]], [0.5, H[7][1]]].concat(H.slice(8));
    P.squatClean.keys = Q.slice(0, 5).concat([[0.258, mixVal(Q[4][1], Q[7][1], 0.05)], [0.28, mixVal(Q[4][1], Q[7][1], 0.22)], [0.306, mixVal(Q[4][1], Q[7][1], 0.55)], [0.34, Q[7][1]], [0.37, Q[8][1]]], Q.slice(9, 13), [[0.725, Q[13][1]], [0.765, mixVal(Q[13][1], Q[14][1], 0.7)], [0.81, Q[14][1]]], Q.slice(15));
  })();
  // tirones con barra: la barra sube y baja pegada al cuerpo (iba dentro de él, el horneado la empujaba y quedaba a 12-25 cm)
  ['powerClean', 'hangClean', 'squatClean', 'cleanJerk', 'cleanPress', 'cleanPull', 'highPull', 'snatch', 'powerSnatch', 'hangSnatch'].forEach(function (k) {
    var sn = /snatch/i.test(k);
    function jt(p) { return solve(Object.assign({}, p, { arms: { ua: 0, fa: 0 } })); }
    function front(j, y) { // superficie delantera del cuerpo a la altura y, con el hueco de la barra
      var x = -9, h = j.sho.R; function seg(A, B, ra, rb) { var t = (y - A.y) / (B.y - A.y); if (t >= 0 && t <= 1) x = Math.max(x, A.x + (B.x - A.x) * t + ra + (rb - ra) * t); }
      seg(j.knee.R, j.hipJ.R, 0.06, 0.1); seg(j.knee.L, j.hipJ.L, 0.06, 0.1); seg(j.hipJ.R, h, 0.1, 0.13); return x + 0.035;
    }
    // mano a la distancia d del hombro, por debajo de él y con la barra pegada al cuerpo
    function cuelga(p, y, d) { var j = jt(p), h = j.sho.R, x = -9, g = p.arms.gw - h.z; for (var n = 0; n < 5; n++) { x = front(j, y); if (x < -8) return null; if (d) y = h.y - Math.sqrt(Math.max(0, d * d - g * g - Math.pow(x - h.x, 2))); } return [x, y]; }
    function con(p, ik, st) { return Object.assign({}, p, { arms: Object.assign({}, p.arms, { ik: ik }, st == null ? {} : { straight: st }) }); }
    var K = P[k].keys.map(function (q) { var a = q[1].arms; if (!a || !a.ik || a.ik[1] < 0.5 || a.ik[1] > 1.28) return q; var ik = cuelga(q[1], a.ik[1], a.straight ? REACH : 0); return ik ? [q[0], con(q[1], ik)] : q; });
    // el codo gira a ritmo parejo entre dos posturas (cerca del brazo recto se abría o cerraba de golpe)
    function dist(p) { var h = jt(p).sho.R, a = p.arms; return a.straight ? REACH * 0.995 : Math.min(REACH * 0.995, Math.hypot(a.ik[0] - h.x, a.ik[1] - h.y, a.gw - h.z)); }
    function real(x) { return Math.min(0.995 * REACH, x + (1.03 * REACH - x) * ssm(0.8, 0.99, x / REACH)); } // cerca del alcance el motor estira el brazo por su cuenta
    function pide(d) { var lo = 0.5 * REACH, hi = REACH; for (var n = 0; n < 30; n++) { var x = (lo + hi) / 2; if (real(x) < d) lo = x; else hi = x; } return lo; }
    function ang(d) { return Math.acos((UA * UA + FA * FA - d * d) / (2 * UA * FA)); }
    var K1 = [];
    K.forEach(function (q, i) {
      K1.push(q); var n = K[i + 1]; if (!n || !q[1].arms || !n[1].arms || !q[1].arms.ik || !n[1].arms.ik) return;
      var a = ang(real(dist(q[1]))), b = ang(real(dist(n[1]))), ya = q[1].arms.ik[1], yb = n[1].arms.ik[1], alto = Math.max(ya, yb) > (k === 'highPull' ? 1.4 : 1.32);
      if (Math.abs(a - b) < 0.35 || Math.min(ya, yb) > 1.2 || (alto && !sn)) return;
      (alto ? (yb > ya ? [0.15, 0.3, 0.45] : [0.5, 0.65, 0.8, 0.92]) : [0.17, 0.33, 0.5, 0.67, 0.83]).forEach(function (t) {
        var m = mixVal(q[1], n[1], t), ik = cuelga(m, Math.min(m.arms.ik[1], jt(m).sho.R.y - 0.25), pide(Math.sqrt(UA * UA + FA * FA - 2 * UA * FA * Math.cos(a + (b - a) * t)))); if (ik) K1.push([q[0] + (n[0] - q[0]) * t, con(m, ik, 0)]);
      });
    });
    // más tiempo donde el codo iba más rápido: [desde, hasta, nuevo desde, nuevo hasta]
    var W = { powerClean: [[0, 0.6, 0, 0.58], [0.6, 0.66, 0.58, 0.635], [0.66, 0.72, 0.635, 0.755], [0.72, 1, 0.755, 1]], squatClean: [[0, 0.22, 0, 0.2], [0.22, 0.306, 0.2, 0.315], [0.306, 0.36, 0.315, 0.365], [0.36, 0.42, 0.365, 0.42], [0.42, 1, 0.42, 1]],
      cleanPress: [[0, 0.7, 0, 0.68], [0.7, 0.815, 0.68, 0.785], [0.815, 0.88, 0.785, 0.905], [0.88, 1, 0.905, 1]], cleanJerk: [[0, 0.5, 0, 0.5], [0.5, 0.75, 0.5, 0.73], [0.75, 0.815, 0.73, 0.77], [0.815, 0.86, 0.77, 0.845], [0.86, 0.935, 0.845, 0.95], [0.935, 1, 0.95, 1]],
      snatch: [[0, 0.22, 0, 0.21], [0.22, 0.33, 0.21, 0.345], [0.33, 0.45, 0.345, 0.455], [0.45, 0.64, 0.455, 0.6], [0.64, 0.74, 0.6, 0.79], [0.74, 1, 0.79, 1]], powerSnatch: [[0, 0.22, 0, 0.21], [0.22, 0.33, 0.21, 0.345], [0.33, 0.45, 0.345, 0.455], [0.45, 0.64, 0.455, 0.6], [0.64, 0.74, 0.6, 0.79], [0.74, 1, 0.79, 1]],
      hangSnatch: [[0, 0.2, 0, 0.18], [0.2, 0.3, 0.18, 0.33], [0.3, 0.42, 0.33, 0.43], [0.42, 1, 0.43, 1]] }[k];
    P[k].keys = W ? K1.map(function (q) { var w = W.filter(function (o) { return q[0] <= o[1]; })[0]; return [w[2] + (q[0] - w[0]) / (w[1] - w[0]) * (w[3] - w[2]), q[1]]; }) : K1;
  });
  // arrancadas: agarre fijo en la barra (al bajar las manos resbalaban de 80 a 110-130 cm)
  ['snatch', 'powerSnatch', 'hangSnatch', 'pressUnder'].forEach(function (k) {
    function near(p) { // agarre a la distancia real del brazo: más lejos, la mano no llega y el horneado empuja la barra
      var a = Object.assign({}, p.arms, { straight: 0 }), s = solve(Object.assign({}, p, { arms: { ua: 0, fa: 0 } })).sho.R, dx = a.ik[0] - s.x, dy = a.ik[1] - s.y;
      var e = Math.sqrt(Math.pow(REACH * 0.985, 2) - Math.pow(a.gw - s.z, 2)) / Math.hypot(dx, dy);
      if (e < 1) { a.ik = [s.x + dx * e, s.y + dy * e]; near.cut = 1 - e; } else near.cut = 0;
      return Object.assign({}, p, { arms: a });
    }
    var K0 = P[k].keys.map(function (q) { return [q[0], near(q[1])]; }), K1 = [];
    K0.forEach(function (q, i) { // y entre dos posturas, si la barra baja antes que los hombros, posturas intermedias
      K1.push(q); var n = K0[i + 1]; if (!n) return;
      [0.25, 0.5, 0.75].forEach(function (t) { var m = near(mixVal(q[1], n[1], t)); if (near.cut > 0.01) K1.push([q[0] + (n[0] - q[0]) * t, m]); });
    });
    P[k].keys = K1;
  });
  P.benchSqueeze.B.arms.ik = [-0.2, 0.8]; // abajo las mancuernas se separaban 8 cm: van apretadas todo el recorrido
  P.sumoSquatKb.A.arms = Object.assign({}, P.sumoSquatKb.A.arms, { relC: [0.19, -0.48] }); P.sumoSquatKb.B.arms = Object.assign({}, P.sumoSquatKb.B.arms, { relC: [0.24, -0.46] }); // abajo la pesa baja por delante de la pelvis (el antebrazo cruzaba el muslo)
  if (P.concentrationCurl) P.concentrationCurl.eqOv = Object.assign({}, P.concentrationCurl.eqOv, { cable: Object.assign({}, (P.concentrationCurl.eqOv || {}).cable, { load: 'cableR' }) });
  // patada de glúteo en polea: las manos se apoyaban en el panel de la torre, que ya no existe; asas fijas donde cierran
  if (P.gluteKickback) P.gluteKickback.eqOv = Object.assign({}, P.gluteKickback.eqOv, { cable: Object.assign({}, (P.gluteKickback.eqOv || {}).cable, { fixedGrips: true }) });
  // VARIANTES>>
  function cam2(k, az2, el2) { if (P[k]) P[k].cam = Object.assign({}, P[k].cam, { az2: az2, el2: el2 }); }
  cam2('legPress', -48, 26); cam2('calf', 72, 10); cam2('seatedCalf', 75, 14); cam2('chestPress', 100, 12); cam2('pulldown', 2, 12); cam2('abductionMachine', 200, 14);
  // en estos el brazo casi recto sigue el plano real del codo: con el pliegue por defecto daba un tirón al empezar a doblar
  'decline,cableFly,cableFlyHigh,rowUnder,ohp,ohpSeated,ohpMachine,pushPress,reverseFlyCable,uprightRow,skullCrusher,powerClean,cleanPress,flyDecline,cableFlyOne,declineSmith,pullupSternum,negativePullup,uprightRowDb,curlPlate,curlKb,tatePress,hangClean,splitJerk,highPull,uprightRowKb,cleanPull,benchGuillotine,pressBehindNeck,pulldownUnder,curlIncline,curlInclineHammer,cableFlySeated,kbClean,rowYates'.split(',').forEach(function (k) { if (P[k]) P[k].pit = true; });
  'cleanJerk,squatClean,powerClean,hangClean,cleanPress,cleanPull,highPull,snatch,powerSnatch,hangSnatch,dbSnatch,kbSnatch,swim,manMaker,turkishGetUp,curlCross,cableFlySeated,bandPulldownKneel,bandPulldown,chestPressIncline,sumoSquatKb,sideBendDb,benchPause,curlDrag,pullup,pullupWeighted,pullupAssisted,pullupBand'.split(',').forEach(function (k) { if (P[k]) P[k].softArm = true; }); // el horneado reparte en el tiempo el giro del brazo
  cam2('pushup', 90, 8); cam2('pikePushup', 150, 12); cam2('cableFly', 92, 8); cam2('plank', -32, 12); cam2('legRaise', -42, 20);

  var BELT = 0.14;
  // Marcha: en el apoyo el pie va hacia atrás pegado al suelo; en el vuelo se levanta y avanza
  function gaitAnkle(w, stride, lift, base) {
    var c = Math.cos(w), s = Math.sin(w);
    return [stride * c + 0.02, base + (s < 0 ? lift * Math.pow(-s, 1.3) : 0)];
  }
  // Zancada de carrera (ciclo de una pierna): [fase, muslo (° desde la vertical, + delante), flexión de rodilla, pie (+ punta abajo)]
  // apoyo 0–0,38 (contacto bajo la cadera, amortiguación ~40°, despegue con la punta); vuelo; balanceo con el talón hacia el glúteo
  var RUN_KEYS = [[0, 17, 12, -4], [0.12, 6, 38, 0], [0.26, -12, 30, 12], [0.38, -20, 22, 38], [0.52, -10, 85, 30],
    [0.68, 18, 105, 18], [0.84, 40, 72, 6], [0.94, 30, 28, -4], [1, 17, 12, -4]];
  function runLeg(p) {
    p = ((p % 1) + 1) % 1;
    var n = RUN_KEYS.length, i = 0;
    while (i < n - 2 && p > RUN_KEYS[i + 1][0]) i++;
    var k0 = RUN_KEYS[(i - 1 + n - 1) % (n - 1)], k1 = RUN_KEYS[i], k2 = RUN_KEYS[i + 1], k3 = RUN_KEYS[(i + 2) % (n - 1)];
    var t = (p - k1[0]) / (k2[0] - k1[0]);
    var out = [1, 2, 3].map(function (c) { return crVal(k0[c], k1[c], k2[c], k3[c], t); });
    return { th: out[0], knee: out[1], foot: out[2], stance: p <= 0.38, p: p };
  }
  function runPose(ph, d) {
    var R = runLeg(ph), L = runLeg(ph + 0.5);
    // altura del tobillo sobre la cinta: al despegar, el pie gira sobre el metatarso y el talón se eleva
    function vlen(g) { return TH * Math.cos(rad(g.th)) + SH * Math.cos(rad(g.th - g.knee)) + 0.14 * Math.sin(rad(Math.max(0, g.foot))); }
    var base = (d && d.belt === false ? 0 : BELT) + ANK, hy;
    if (R.stance) hy = base + vlen(R);
    else if (L.stance) hy = base + vlen(L);
    else {
      // fase de vuelo: entre el despegue de una pierna y el contacto de la otra
      var fr = R.p > 0.38 && R.p < 0.5 ? R : L, nx = fr === R ? L : R;
      var s = (fr.p - 0.38) / 0.12, a = base + vlen(runLeg(fr.p - (fr.p - 0.38))), b = base + vlen(runLeg(nx.p + (1 - nx.p)));
      hy = lerp(a, b, s) + 0.022 * Math.sin(Math.PI * s);
    }
    function legOf(g) { return { th: g.th, sh: g.th - g.knee, fw: 0.09, foot: g.foot }; }
    function armOf(g) { var ua = clamp(-0.9 * (g.th - 10), -32, 34); return { ua: ua, fa: ua + 86 + Math.max(0, ua) * 0.35, palm: 'neu' }; }
    return { hip: [0, hy], torso: 8, head: -6, legsR: legOf(R), legsL: legOf(L), armsR: armOf(R), armsL: armOf(L) };
  }
  // Marcha (ciclo de una pierna, ExRx/Perry): [fase, muslo (° desde la vertical, + delante), flexión de rodilla, pie (+ punta abajo)]
  // contacto de talón 0, respuesta a la carga, apoyo medio, despegue del talón, despegue de los dedos 0,6, balanceo inicial, medio y final
  var WALK_KEYS = [[0, 22, 3, -14], [0.1, 17, 16, -2], [0.3, 2, 6, 0], [0.48, -12, 6, 8], [0.6, -14, 36, 28], [0.72, 2, 60, 14],
    [0.85, 19, 36, -4], [0.95, 23, 6, -12], [1, 22, 3, -14]];
  function keyLeg(K, p, stanceEnd) {
    p = ((p % 1) + 1) % 1;
    var n = K.length, i = 0;
    while (i < n - 2 && p > K[i + 1][0]) i++;
    var k0 = K[(i - 1 + n - 1) % (n - 1)], k1 = K[i], k2 = K[i + 1], k3 = K[(i + 2) % (n - 1)];
    var t = (p - k1[0]) / (k2[0] - k1[0]);
    var o = [1, 2, 3].map(function (c) { return crVal(k0[c], k1[c], k2[c], k3[c], t); });
    return { p: p, th: o[0], knee: o[1], foot: o[2], stance: p < stanceEnd };
  }
  // d.gait: { belt: cinta, incline: grados, lean: inclinación del tronco, arms: 'swing' | 'pack' | 'rails', stride: escala }
  function walkPose(ph, d) {
    var g = (d && d.gait) || {}, sc = g.stride || 1, inc = rad(g.incline || 0), base = (g.belt ? BELT : 0) + ANK;
    function leg(p) { var k = keyLeg(WALK_KEYS, p, 0.6); k.th = k.th * sc + (g.incline || 0) * 0.45; k.knee *= (0.85 + 0.15 * sc); return k; }
    var R = leg(ph), L = leg(ph + 0.5);
    // altura de la cadera: el pie de apoyo toca el suelo (o la cinta inclinada); en el doble apoyo manda la pierna más larga
    function hNeed(k) {
      var ax = TH * Math.sin(rad(k.th)) + SH * Math.sin(rad(k.th - k.knee));
      return base + ax * Math.tan(inc) + TH * Math.cos(rad(k.th)) + SH * Math.cos(rad(k.th - k.knee)) + 0.12 * Math.sin(rad(Math.max(0, k.foot))) * 0.5;
    }
    var hy = Math.max(R.stance ? hNeed(R) : 0, L.stance ? hNeed(L) : 0);
    function legOf(k) { return { th: k.th, sh: k.th - k.knee, fw: 0.1, foot: k.foot + (g.incline || 0) * (k.stance ? -1 : -0.5) }; }
    function armOf(k) {
      if (g.arms === 'rails') return { ik: [0.34, 1.12], gw: 0.27, palm: 'neu' };
      if (g.arms === 'pack') return { relC: [0.14, -0.2], gw: 0.11, palm: [-0.3, 0, -1], pole: [0, -1, 0.5] };
      var ua = clamp(-0.75 * (k.th - 4), -18, 20); return { ua: ua, fa: ua + 14 + Math.max(0, ua) * 0.5, palm: 'neu' };
    }
    var f = { hip: [0, hy], torso: (g.lean || 2) + (g.incline || 0) * 0.5, head: -(g.lean || 0) * 0.4, legsR: legOf(R), legsL: legOf(L) };
    if (g.arms === 'rails') f.arms = armOf(R); else { f.armsR = armOf(R); f.armsL = armOf(L); }
    return f;
  }
  function cyclicPose(kind, ph, d) {
    var w = ph * Math.PI * 2;
    if (kind === 'run') return runPose(ph, d);
    if (kind === 'walk2') return walkPose(ph, d);
    if (kind === 'sled') {
      // pierna de empuje: apoya bajo la cadera con la rodilla flexionada y extiende hacia atrás empujando con la punta
      var SK = [[0, 48, 62, 8], [0.25, 22, 40, 14], [0.5, -6, 14, 34], [0.6, -8, 40, 40], [0.78, 30, 100, 20], [0.92, 52, 82, 8], [1, 48, 62, 8]];
      var sR2 = keyLeg(SK, ph, 0.55), sL2 = keyLeg(SK, ph + 0.5, 0.55);
      var hn = function (k) { return ANK + TH * Math.cos(rad(k.th)) + SH * Math.cos(rad(k.th - k.knee)) + 0.1 * Math.sin(rad(Math.max(0, k.foot))); };
      // doble apoyo: la cadera pasa poco a poco de la altura de la pierna que se va a la de la que aterriza (sin saltos);
      // la que queda más larga dobla algo la rodilla para no hundir la punta
      var lead = sR2.p < sL2.p ? sR2 : sL2, trail = lead === sR2 ? sL2 : sR2, shy;
      if (sR2.stance && sL2.stance) { var sw = ssm(0, 0.05, lead.p); shy = hn(trail) + (hn(lead) - hn(trail)) * sw; }
      else shy = sR2.stance ? hn(sR2) : hn(sL2);
      [sR2, sL2].forEach(function (k) {
        var w = k.stance ? 1 : 1 - ssm(0.55, 0.68, k.p); // al despegar, la corrección se suelta poco a poco
        if (w <= 0 || hn(k) <= shy) return;
        var v = clamp((shy - ANK - TH * Math.cos(rad(k.th)) - 0.1 * Math.sin(rad(Math.max(0, k.foot)))) / SH, -1, 1);
        k.knee += (k.th + Math.acos(v) * 180 / Math.PI - k.knee) * w;
      });
      var lgS = function (k) { return { th: k.th, sh: k.th - k.knee, fw: 0.12, foot: k.foot }; };
      return { hip: [0, shy], torso: 52, head: -30, legsR: lgS(sR2), legsL: lgS(sL2), arms: { ik: [0.66, 0.92], gw: 0.23, palm: 'neu', pole: [-0.3, -1, 0.5] } };
    }
    if (kind === 'swim') {
      // brazada de crol (cada brazo: tracción 0–0,5 con codo alto, recobro 0,5–1 por encima del agua); el cuerpo rueda hacia el brazo que tracciona
      // trayectoria de la mano respecto al hombro (antes del rolido): x adelante, y hacia la espalda (fuera del agua), z hacia fuera
      // entrada delante, agarre y tracción bajo el cuerpo con codo alto, salida junto a la cadera y recobro bajo con el codo alto
      var SWK = [[0, 0.52, -0.08, 0.04], [0.12, 0.42, -0.3, 0.06], [0.28, 0.08, -0.42, -0.02], [0.44, -0.34, -0.26, 0.08], [0.52, -0.44, -0.08, 0.12],
        [0.68, -0.12, 0.02, 0.48], [0.84, 0.18, 0.04, 0.42], [0.95, 0.46, 0.02, 0.1], [1, 0.52, -0.08, 0.04]];
      var arm = function (p) {
        p = ((p % 1) + 1) % 1; var n = SWK.length, i = 0;
        while (i < n - 2 && p > SWK[i + 1][0]) i++;
        var k0 = SWK[(i - 1 + n - 1) % (n - 1)], k1 = SWK[i], k2 = SWK[i + 1], k3 = SWK[(i + 2) % (n - 1)], tt = (p - k1[0]) / (k2[0] - k1[0]);
        var r = [1, 2, 3].map(function (c) { return crVal(k0[c], k1[c], k2[c], k3[c], tt); });
        var rec = p > 0.5 && p < 0.97;
        return { rel: r, pole: rec ? [0, 1, 2.4] : [0, 0.35, 1], palm: rec ? [0, 0, -1] : [-0.4, -1, 0] };
      };
      var kick = function (p) { var a = Math.sin(p * Math.PI * 6); return { th: -90 + 9 * a, sh: -90 + 9 * a - 8 - 12 * Math.max(0, a), footRel: 82 }; };
      var rl = 40 * Math.sin(w);
      return { hip: [0, 0], torso: 90, head: 6, roll: [rl, 0, 0.53, 0], armsR: arm(ph), armsL: arm(ph + 0.5), legsR: kick(ph), legsL: kick(ph + 1 / 6) };
    }
    if (kind === 'stair') {
      // peldaño superior en ST0; cada medio ciclo los peldaños bajan uno (STD)
      var ST0 = [0.11, 0.44], STD = [-0.25, -0.2]; // huella 25 cm, contrahuella 20 cm: los dedos no quedan bajo el peldaño de arriba
      var sfoot = function (p) {
        p = ((p % 1) + 1) % 1;
        if (p < 0.5) { var u = p / 0.5; return { a: [ST0[0] + STD[0] * u, ST0[1] + STD[1] * u + ANK], f: 0 }; }
        var v = smooth((p - 0.5) / 0.5), lift = Math.sin(Math.PI * v);
        // el pie sube primero y avanza después; nunca por debajo del peldaño al que va, que todavía está bajando
        var vx = smooth(clamp((v - 0.25) / 0.7, 0, 1));
        var yP = lerp(ST0[1] + STD[1], ST0[1], Math.pow(v, 0.35)) + ANK + 0.1 * lift, su = (p - 0.5) / 0.5, yS = ST0[1] - STD[1] * (1 - su) + ANK + 0.03 * (1 - su); // el peldaño baja de forma lineal (su), no suavizada
        return { a: [lerp(ST0[0] + STD[0], ST0[0], vx), yP + Math.max(0, yS - yP) * ssm(0.3, 0.4, v)] /* entra suave: antes saltaba al pasar v = 0,4 */, f: 8 * Math.sin(Math.PI * v) };
      };
      var sR = sfoot(ph), sL = sfoot(ph + 0.5);
      return { hip: [-0.1, 1.2 + 0.015 * Math.cos(4 * Math.PI * ph)], torso: 7, head: -4,
        legsR: { ik: sR.a, fw: 0.11, foot: sR.f, pole: [1, 0.2, 0.12] }, legsL: { ik: sL.a, fw: 0.11, foot: sL.f, pole: [1, 0.2, 0.12] },
        arms: { ik: [0.1, 1.1], gw: 0.3, palm: 'neu', pole: [-0.2, -1, 0.4] }, stairs: (ph * 2) % 1 };
    }
    if (kind === 'elliptical') {
      // pedal derecho en la elipse; el izquierdo, en oposición. Asa del mismo lado: atrás cuando el pie va delante
      var EC = [0.1, 0.33], EA = 0.23, EB = 0.075;
      var pR = [EC[0] + EA * Math.cos(w), EC[1] + EB * Math.sin(w)], pL = [EC[0] - EA * Math.cos(w), EC[1] - EB * Math.sin(w)];
      var hR = [0.25 - 0.1 * Math.cos(w), 1.2], hL = [0.25 + 0.1 * Math.cos(w), 1.2];
      var fR = -9 * Math.sin(w), fL = 9 * Math.sin(w);
      return { hip: [0.0, 1.17 + 0.012 * Math.sin(2 * w)], torso: 4, head: -3,
        legsR: { ik: [pR[0], pR[1] + 0.03 + ANK], fw: 0.11, foot: fR, pole: [1, 0.1, 0.15] }, legsL: { ik: [pL[0], pL[1] + 0.03 + ANK], fw: 0.11, foot: fL, pole: [1, 0.1, 0.15] },
        armsR: { ik: [hR[0], hR[1]], gw: 0.27, palm: 'neu', pole: [-0.3, -1, 0.5] }, armsL: { ik: [hL[0], hL[1]], gw: 0.27, palm: 'neu', pole: [-0.3, -1, 0.5] },
        ell: { pR: pR, pL: pL, hR: hR, hL: hL, fR: fR, fL: fL, w: w } };
    }
    if (kind === 'run' || kind === 'walk') {
      var run = kind === 'run', base = (run ? BELT : 0) + ANK;
      var R = gaitAnkle(w, run ? 0.34 : 0.24, run ? 0.24 : 0.09, base), L = gaitAnkle(w + Math.PI, run ? 0.34 : 0.24, run ? 0.24 : 0.09, base);
      var bob = (run ? 0.03 : 0.015) * Math.abs(Math.cos(w));
      var hipY = (run ? BELT + 0.925 : 0.955) + bob;
      var fa = function (a) { var s = Math.sin(a); return s < 0 ? 10 * s : 0; };
      var f = { hip: [0, hipY], torso: run ? 8 : 1,
        legsR: { ik: R, fw: 0.1, foot: fa(w) }, legsL: { ik: L, fw: 0.1, foot: fa(w + Math.PI) } };
      var s1 = Math.cos(w);
      if (run) { f.armsR = { ua: 32 * s1, fa: 32 * s1 + 95, palm: 'neu' }; f.armsL = { ua: -32 * s1, fa: -32 * s1 + 95, palm: 'neu' }; }
      else { f.armsR = { ua: 5 * s1, fa: 5 * s1 + 3, palm: 'neu' }; f.armsL = { ua: -5 * s1, fa: -5 * s1 + 3, palm: 'neu' }; }
      return f;
    }
    if (kind === 'bike') {
      var cr = [0.18, 0.36], r = 0.17;
      var pr = [cr[0] + Math.cos(-w) * r, cr[1] + Math.sin(-w) * r], pl = [cr[0] - Math.cos(-w) * r, cr[1] - Math.sin(-w) * r];
      var bf = (d && d.bikeFit) || {}, bp0 = { hip: bf.hip || [-0.3, 0.98], torso: bf.torso != null ? bf.torso : 28, head: bf.head || 0,
        legsR: { ball: [pr[0], pr[1] + 0.012], foot: 0, fw: 0.11 }, legsL: { ball: [pl[0], pl[1] + 0.012], foot: 0, fw: 0.11 } /* bola del pie apoyada plana en el pedal (antes la placa cruzaba el empeine) */, pedals: [pr, pl, cr], crankW: w };
      if (bf.air) {
        // asa derecha adelante cuando empuja la pierna izquierda (movimiento contralateral)
        var ax = bf.hands[0], ay = bf.hands[1];
        bp0.armsR = { ik: [ax + 0.11 * Math.sin(w), ay], gw: 0.27, palm: 'neu', pole: [-0.3, -1, 0.6] };
        bp0.armsL = { ik: [ax - 0.11 * Math.sin(w), ay], gw: 0.27, palm: 'neu', pole: [-0.3, -1, 0.6] };
        bp0.airH = [ax + 0.11 * Math.sin(w), ax - 0.11 * Math.sin(w), ay];
      } else bp0.arms = { ik: bf.hands || [0.34, 1.18], gw: bf.gw || 0.22, palm: bf.palm || 'pro', pole: bf.pole };
      return bp0;
    }
    if (kind === 'rowErg') {
      var u;
      if (ph < 0.4) u = ph / 0.4; else if (ph < 0.48) u = 1; else u = 1 - (ph - 0.48) / 0.52;
      var legs = smooth(clamp(u / 0.55, 0, 1)), back = smooth(clamp((u - 0.35) / 0.35, 0, 1)), arms = smooth(clamp((u - 0.55) / 0.45, 0, 1));
      if (ph >= 0.48) { var v = 1 - u; arms = 1 - smooth(clamp(v / 0.35, 0, 1)); back = 1 - smooth(clamp((v - 0.2) / 0.35, 0, 1)); legs = 1 - smooth(clamp((v - 0.4) / 0.6, 0, 1)); }
      // en el agarre (catch) las rodillas quedan junto al pecho sin atravesarlo
      var hx = lerp(0.05, -0.19, legs), tor = lerp(8, -18, back); // agarre con las tibias casi verticales: cadera ~135°
      var hy = 0.36 - 0.045 * (1 - legs); /* con las rodillas flexionadas el muslo levanta la piel: baja la cadera para seguir sentado */ var tt = rad(tor), shx = hx + Math.sin(tt) * SPINE, shy = hy + Math.cos(tt) * SPINE;
      var reach = [shx + 0.5, 0.76], pull = [hx + 0.2, 0.68];
      return { hip: [hx, hy], torso: tor, head: -5, legs: { ik: [0.66, 0.36], fw: 0.12, foot: -62, pole: [0.2, 1, 0] },
        arms: { ik: [lerp(reach[0], pull[0], arms), lerp(reach[1], pull[1], arms)], gw: 0.21, pole: [-1, -0.3, 0.45], palm: 'pro' } };
    }
    if (kind === 'jumpRope') {
      var hop = 0.06 * Math.pow(Math.max(0, Math.cos(w)), 2);
      var flex = 0.03 * Math.pow(Math.max(0, -Math.cos(w)), 2);
      var circle = [-0.04 * Math.sin(w), 0.04 * Math.cos(w)]; // la cuerda baja por delante y sube por detrás
      return { hip: [0, 0.965 + hop - flex], torso: 0,
        legs: { ik: [0.0, ANK + hop * 0.9], fw: 0.1, foot: hop > 0.01 ? 22 * (hop / 0.06) : 0 },
        arms: { rel: [0.1 + circle[0], -0.42 + circle[1], 0.2], pole: [-1, -0.5, 0], palm: [0, 0.4, -1] }, rope: -w };
    }
  }

  // ---------------------------------------------------------------------------
  //  Interpolación
  // ---------------------------------------------------------------------------
  function tempo(ph) {
    if (ph < 0.36) return smooth(ph / 0.36);
    if (ph < 0.46) return 1;
    if (ph < 0.9) return 1 - smooth((ph - 0.46) / 0.44);
    return 0;
  }
  // Catmull-Rom sobre posturas completas (movimiento continuo, sin parones entre fases)
  // s1, s2: duración del tramo entre la de los tramos vecinos (0.5 si son iguales); la velocidad sale del tiempo real
  function crVal(p0, p1, p2, p3, t, s1, s2) {
    if (s1 == null) { s1 = 0.5; s2 = 0.5; }
    p0 = num(p0); p1 = num(p1); p2 = num(p2); p3 = num(p3);
    if (typeof p1 === 'number' && typeof p2 === 'number') {
      var a = typeof p0 === 'number' ? p0 : p1, d = typeof p3 === 'number' ? p3 : p2;
      // Hermite monótono: en un extremo o una pausa la velocidad es cero, así la curva no se pasa de largo (manos bajo el suelo)
      var dl = p2 - p1, m1 = (p1 - a) * dl > 0 ? (p2 - a) * s1 : 0, m2 = dl * (d - p2) > 0 ? (d - p1) * s2 : 0;
      if (Math.abs(m1) > 3 * Math.abs(dl)) m1 = 3 * dl; if (Math.abs(m2) > 3 * Math.abs(dl)) m2 = 3 * dl;
      var t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2 + (t3 - t2) * m2;
    }
    if (Array.isArray(p1) && Array.isArray(p2)) return p1.map(function (v, i) { return crVal(p0 && p0[i], v, p2[i], p3 && p3[i], t, s1, s2); });
    if (p1 && p2 && typeof p1 === 'object' && typeof p2 === 'object') {
      var r = {}, k;
      for (k in p1) { var sp = softPair(k, p1[k], p2[k], t); r[k] = sp !== undefined ? sp : (k in p2) ? crVal(p0 && p0[k], p1[k], p2[k], p3 && p3[k], t, s1, s2) : mixVal(p1[k], undefined, t); }
      for (k in p2) if (!(k in r)) { var sq = softPair(k, undefined, p2[k], t); r[k] = sq !== undefined ? sq : mixVal(undefined, p2[k], t); }
      return r;
    }
    return t < 0.5 ? p1 : p2;
  }
  // qué tramos son pausas y si la última fase repite la primera (se calcula una vez por lista de fases)
  function keyInfo(keys) {
    if (keys._k) return keys._k;
    var n = keys.length, js = keys.map(function (k) { return JSON.stringify(k[1]); }), hold = [];
    for (var i = 0; i < n - 1; i++) hold.push(keys[i][1] === keys[i + 1][1] || js[i] === js[i + 1]);
    var info = { hold: hold, cyc: n > 2 && js[0] === js[n - 1] };
    Object.defineProperty(keys, '_k', { value: info, enumerable: false });
    return info;
  }
  function keyPose(keys, ph) {
    var n = keys.length;
    for (var i = 0; i < n - 1; i++) {
      if (ph <= keys[i + 1][0]) {
        var t = (ph - keys[i][0]) / Math.max(1e-6, keys[i + 1][0] - keys[i][0]);
        var K = keyInfo(keys), p1 = keys[i][1], p2 = keys[i + 1][1];
        if (K.hold[i]) return p1; // pausa: dos fases iguales seguidas no oscilan
        // al entrar o salir de una pausa la velocidad llega a cero; si el ciclo se repite, el cierre enlaza con el principio
        var p0 = i > 0 ? (K.hold[i - 1] ? p2 : keys[i - 1][1]) : (K.cyc ? (K.hold[n - 2] ? p2 : keys[n - 2][1]) : p1);
        var p3 = i < n - 2 ? (K.hold[i + 1] ? p1 : keys[i + 2][1]) : (K.cyc ? (K.hold[0] ? p1 : keys[1][1]) : p2);
        var T = function (m) { return m < 0 ? keys[n - 1 + m][0] - 1 : m > n - 1 ? 1 + keys[m - n + 1][0] : keys[m][0]; };
        var t0 = i > 0 ? (K.hold[i - 1] ? null : T(i - 1)) : (K.cyc && !K.hold[n - 2] ? T(-1) : null), t3 = i < n - 2 ? (K.hold[i + 1] ? null : T(i + 2)) : (K.cyc && !K.hold[0] ? T(n) : null);
        var seg = keys[i + 1][0] - keys[i][0], s1 = t0 == null ? 0.5 : seg / Math.max(1e-6, keys[i + 1][0] - t0), s2 = t3 == null ? 0.5 : seg / Math.max(1e-6, t3 - keys[i][0]);
        return crVal(p0, p1, p2, p3, t, s1, s2);
      }
    }
    return keys[n - 1][1];
  }
  function poseAt(d, phase) {
    if (d.cyclic) return { f: cyclicPose(d.cyclic, phase, d), u: 0 };
    if (d.keys) return { f: keyPose(d.keys, phase), u: 0 };
    var u = tempo(phase);
    if (d.M) return { f: u < 0.5 ? mixVal(d.A, d.M, u * 2) : mixVal(d.M, d.B, u * 2 - 1), u: u }; // postura intermedia: la mano va en arco (aperturas)
    return { f: mixVal(d.A, d.B, u), u: u };
  }

  // ---------------------------------------------------------------------------
  //  Modelo humano (Mixamo): esqueleto movido por la cinemática + músculos en la piel
  // ---------------------------------------------------------------------------
  var MODEL = null, MODEL_SCALE = 0.97 / 116.5, MUSCLE_CACHE = null;
  var BAKED = {"bench:barbell":{"pads":[[2,0,-0.0382,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,2,0,0,2,0],[0,7,0,0,7,0],[0,15,0,0,15,0],[0,24,0,0,24,0],[0,32,0,0,32,0],[0,35,0,0,35,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,35,0,0,35,0],[0,32,0,0,32,0],[0,25,0,0,25,0],[0,16,0,0,16,0],[0,8,0,0,8,0],[0,3,0,0,3,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"bench:machine":{"pads":[[2,0,-0.0382,0]]},"fly:dumbbell":{"pads":[[2,0,-0.0382,0]]},"row:dumbbell":{"h":[[2,1,-5,2,1,5],[6,1,-11,6,1,12],[9,2,-17,9,3,18],[11,4,-22,11,4,23],[12,5,-26,11,5,26],[12,6,-29,12,6,28],[12,7,-30,12,7,28],[12,8,-30,12,8,28],[12,9,-31,12,8,28],[12,9,-31,11,9,28],[11,9,-31,11,9,28],[11,9,-31,11,9,28],[11,9,-31,11,9,28],[11,9,-31,11,9,28],[11,9,-31,11,9,28],[11,9,-31,11,9,28],[12,9,-31,11,9,28],[12,9,-31,12,9,28],[12,8,-30,12,8,28],[12,7,-30,12,8,28],[12,7,-29,12,7,28],[12,6,-28,12,6,27],[11,5,-25,11,5,25],[10,4,-22,10,4,22],[9,3,-18,9,3,18],[6,2,-12,6,2,12],[2,1,-5,3,1,5],[0,0,-1,0,0,1],[0,0,0,0,0,0],[0,0,-1,0,0,1],[2,1,-5,2,1,5]]},"shrug:dumbbell":{"h":[[12,13,-102,12,12,102],[12,13,-102,12,13,102],[12,13,-102,12,13,102],[13,13,-102,12,13,102],[13,13,-102,12,13,102],[13,13,-101,12,13,101],[13,13,-100,12,13,100],[12,13,-98,12,13,98],[12,13,-97,12,13,97],[11,13,-96,11,13,96],[11,12,-95,10,12,94],[10,11,-94,10,11,94],[10,11,-94,10,10,93],[10,11,-94,10,10,93],[10,11,-94,10,10,94],[10,12,-95,10,11,94],[11,12,-96,11,12,96],[12,13,-97,11,13,97],[12,13,-98,12,13,98],[13,13,-99,12,13,98],[13,13,-100,12,13,99],[13,13,-101,12,13,100],[13,13,-102,12,13,101],[13,13,-102,12,13,102],[13,13,-103,12,13,102],[12,13,-103,12,13,102],[12,13,-103,12,13,102],[12,13,-103,12,12,102],[12,13,-102,12,12,102],[12,13,-102,12,12,102],[12,13,-102,12,12,102]]},"lateral:dumbbell":{"h":[[107,0,0,106,0,0],[106,0,0,106,0,0],[104,0,0,103,0,0],[95,0,0,94,0,0],[79,0,0,79,0,0],[58,0,0,58,0,0],[36,0,0,36,0,0],[18,0,0,18,0,0],[6,0,0,6,0,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[5,0,0,5,0,0],[14,0,0,14,0,0],[28,0,0,29,0,0],[47,0,0,47,0,0],[66,0,0,66,0,0],[83,0,0,83,0,0],[96,0,0,97,0,0],[104,0,0,104,0,0],[106,0,0,106,0,0],[106,0,0,106,0,0],[107,0,0,106,0,0],[107,0,0,106,0,0],[107,0,0,106,0,0]]},"facePull:cable":{"h":[[18,1,0,18,1,0],[32,2,0,32,2,0],[51,3,0,51,3,0],[71,4,0,71,4,0],[91,5,0,91,5,0],[108,6,0,108,6,0],[123,6,0,123,6,0],[132,7,0,132,7,0],[137,7,0,137,7,0],[139,7,0,139,7,0],[140,7,0,140,7,0],[142,7,0,142,7,0],[144,8,0,144,8,0],[144,8,0,144,8,0],[144,8,0,144,8,0],[143,8,0,143,8,0],[142,7,0,142,7,0],[138,7,0,138,7,0],[132,7,0,132,7,0],[123,6,0,123,6,0],[110,6,0,110,6,0],[95,5,0,95,5,0],[77,4,0,77,4,0],[59,3,0,59,3,0],[41,2,0,41,2,0],[24,1,0,24,1,0],[13,1,0,13,1,0],[5,0,0,5,0,0],[4,0,0,4,0,0],[8,0,0,8,0,0],[18,1,0,18,1,0]]},"curl:dumbbell":{"h":[[0,0,-178,0,0,178],[0,0,-178,0,0,178],[0,0,-178,0,0,178],[0,0,-173,0,0,177],[0,0,-165,0,0,170],[0,0,-152,0,0,155],[0,0,-132,0,0,133],[0,0,-105,0,0,104],[0,0,-74,0,0,74],[0,0,-46,0,0,45],[0,0,-24,0,0,24],[0,0,-10,0,0,10],[0,0,-3,0,0,3],[0,0,-1,0,0,1],[0,0,-2,0,0,2],[0,0,-6,0,0,7],[0,0,-16,0,0,16],[0,0,-32,0,0,32],[0,0,-54,0,0,54],[0,0,-83,0,0,82],[0,0,-114,0,0,113],[0,0,-141,0,0,140],[0,0,-160,0,0,160],[0,0,-173,0,0,172],[0,0,-178,0,0,177],[0,0,-179,0,0,178],[0,0,-179,0,0,178],[0,0,-178,0,0,178],[0,0,-177,0,0,177],[0,0,-178,0,0,177],[0,0,-178,0,0,178]]},"preacherCurl:machine":{"pads":[[4,0,-0.0273,0]]},"skullCrusher:dumbbell":{"pads":[[2,0,-0.0382,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,-1,0,0,1],[-2,-1,-4,-2,-1,4],[-5,-2,-10,-4,-2,10],[-6,-3,-13,-6,-3,13],[-7,-3,-14,-6,-3,14],[-6,-3,-13,-6,-3,13],[-5,-2,-10,-4,-2,10],[-3,-1,-5,-2,-1,5],[-3,-1,-5,-2,-1,5],[-5,-2,-10,-4,-2,10],[-6,-3,-13,-6,-3,13],[-7,-3,-14,-6,-3,14],[-6,-3,-13,-6,-3,13],[-5,-2,-10,-4,-2,10],[-2,-1,-4,-2,-1,4],[0,0,-1,0,0,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"kickback:dumbbell":{"pads":[[2,0,-0.0099,0]],"h":[[0,0,0,73,10,31],[0,0,0,82,20,36],[0,0,0,86,34,39],[0,0,0,87,46,41],[0,0,0,79,51,42],[0,0,0,38,53,43],[0,0,0,-20,52,42],[0,0,0,-44,48,38],[0,0,0,-42,40,31],[0,0,0,-35,29,22],[0,0,0,-24,18,13],[0,0,0,-12,9,6],[0,0,0,-5,3,2],[0,0,0,-4,3,2],[0,0,0,-8,6,4],[0,0,0,-18,14,9],[0,0,0,-30,23,16],[0,0,0,-40,33,24],[0,0,0,-46,43,32],[0,0,0,-48,50,39],[0,0,0,-22,53,42],[0,0,0,39,54,43],[0,0,0,82,53,43],[0,0,0,91,47,42],[0,0,0,90,35,40],[0,0,0,85,21,37],[0,0,0,76,10,32],[0,0,0,66,5,28],[0,0,0,61,4,25],[0,0,0,63,5,26],[0,0,0,73,10,31]]},"walk:dumbbell":{"h":[[0,0,-98,0,0,88],[0,0,-105,0,0,82],[0,0,-109,0,0,82],[0,0,-111,0,0,88],[0,0,-111,0,0,95],[0,0,-112,0,0,101],[0,0,-112,0,0,103],[0,0,-112,0,0,103],[0,0,-112,0,0,103],[0,0,-111,0,0,103],[0,0,-110,0,0,102],[0,0,-109,0,0,100],[0,0,-108,0,0,95],[0,0,-105,0,0,89],[0,0,-98,0,0,90],[0,0,-88,0,0,97],[0,0,-82,0,0,105],[0,0,-83,0,0,109],[0,0,-88,0,0,111],[0,0,-95,0,0,111],[0,0,-100,0,0,111],[0,0,-102,0,0,111],[0,0,-102,0,0,111],[0,0,-102,0,0,111],[0,0,-102,0,0,111],[0,0,-102,0,0,111],[0,0,-100,0,0,110],[0,0,-95,0,0,109],[0,0,-89,0,0,105],[0,0,-90,0,0,98],[0,0,-98,0,0,88]]},"legCurl:dumbbell":{"pads":[[2,0,-0.0625,0]]},"crunch:none":{"pads":[[2,0,-0.01,0]]},"fly:none":{"pads":[[2,0,-0.0382,0]]},"pushdown:none":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[4,-1,0,4,-1,0],[10,-2,0,10,-2,0],[17,-3,0,17,-3,0],[23,-4,0,23,-4,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[26,-5,0,26,-5,0],[23,-4,0,23,-4,0],[17,-3,0,17,-3,0],[10,-2,0,10,-2,0],[4,-1,0,4,-1,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"legExt:none":{"pads":[[2,0,-0.0187,0],[5,0,0.022,0]]},"kickback:none":{"pads":[[2,0,-0.0099,0]]},"pushdownReverse:cable":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[4,-1,0,4,-1,0],[10,-2,0,10,-2,0],[17,-3,0,17,-3,0],[23,-4,0,23,-4,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[26,-5,0,26,-5,0],[23,-4,0,23,-4,0],[17,-3,0,17,-3,0],[10,-2,0,10,-2,0],[4,-1,0,4,-1,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"dipMachine:machine":{"pads":[[2,0,-0.0088,0]]},"curlReverse:barbell":{"h":[[97,0,0,97,0,0],[96,0,0,96,0,0],[94,0,0,94,0,0],[88,0,0,88,0,0],[78,0,0,78,0,0],[66,0,0,66,0,0],[54,0,0,54,0,0],[42,0,0,42,0,0],[30,0,0,30,0,0],[19,0,0,19,0,0],[10,0,0,10,0,0],[5,0,0,5,0,0],[2,0,0,2,0,0],[1,0,0,1,0,0],[1,0,0,1,0,0],[4,0,0,4,0,0],[8,0,0,8,0,0],[14,0,0,14,0,0],[23,0,0,23,0,0],[34,0,0,34,0,0],[46,0,0,46,0,0],[59,0,0,59,0,0],[70,0,0,70,0,0],[81,0,0,81,0,0],[89,0,0,89,0,0],[94,0,0,94,0,0],[96,0,0,96,0,0],[96,0,0,96,0,0],[96,0,0,96,0,0],[97,0,0,97,0,0],[97,0,0,97,0,0]]},"floorPress:barbell":{"pads":[[2,0,-0.01,0]]},"ohpSeated:barbell":{"pads":[[2,0,-0.018,0],[7,0,0.0145,0]],"h":[[106,7,0,106,7,0],[130,9,0,130,9,0],[148,10,0,148,10,0],[159,11,0,159,11,0],[163,11,0,163,11,0],[164,11,0,164,11,0],[162,11,0,162,11,0],[154,11,0,154,11,0],[137,10,0,137,10,0],[114,8,0,114,8,0],[88,6,0,88,6,0],[60,4,0,60,4,0],[36,3,0,36,3,0],[27,2,0,27,2,0],[40,3,0,40,3,0],[67,5,0,67,5,0],[97,7,0,97,7,0],[126,9,0,126,9,0],[147,10,0,147,10,0],[158,11,0,158,11,0],[162,11,0,162,11,0],[163,11,0,163,11,0],[162,11,0,162,11,0],[159,11,0,159,11,0],[151,11,0,151,11,0],[135,9,0,135,9,0],[115,8,0,115,8,0],[91,6,0,91,6,0],[76,5,0,76,5,0],[84,6,0,84,6,0],[106,7,0,106,7,0]]},"pushPress:barbell":{"h":[[2,0,0,2,0,0],[2,0,0,2,0,0],[8,0,0,8,0,0],[20,0,0,20,0,0],[39,0,0,39,0,0],[62,0,0,62,0,0],[81,0,0,81,0,0],[92,-1,0,92,-1,0],[96,-1,0,96,-1,0],[96,-1,0,96,-1,0],[96,-1,0,96,-1,0],[95,-1,0,95,-1,0],[91,0,0,91,0,0],[79,0,0,79,0,0],[60,0,0,60,0,0],[49,0,0,49,0,0],[63,0,0,63,0,0],[91,0,0,91,0,0],[116,0,0,116,0,0],[133,0,0,133,0,0],[140,0,0,140,0,0],[141,0,0,141,0,0],[139,0,0,139,0,0],[128,0,0,128,0,0],[109,0,0,109,0,0],[86,0,0,86,0,0],[61,0,0,61,0,0],[37,0,0,37,0,0],[18,0,0,18,0,0],[7,0,0,7,0,0],[2,0,0,2,0,0]]},"rackPull:barbell":{"pads":[[8,0,-0.025,0]]},"superman:none":{"pads":[[2,0,-0.0099,0]]},"legPressSingle:machine":{"pads":[[2,-0.0039,-0.0372,0],[5,0,-0.045,0]]},"lungeAlt:dumbbell":{"h":[[-9,0,-5,-2,0,1],[-21,0,-10,0,0,0],[-36,0,-17,0,0,0],[-52,0,-23,0,0,0],[-63,0,-28,0,0,0],[-67,-1,-29,0,0,0],[-68,-1,-30,0,0,0],[-69,-1,-30,0,0,0],[-68,-1,-29,-1,0,1],[-64,-1,-28,-5,0,3],[-54,-1,-24,-9,-1,5],[-39,-1,-18,-12,-1,7],[-25,-1,-13,-13,-1,8],[-13,-1,-8,-13,-1,8],[-6,0,-4,-13,-1,8],[-2,0,-1,-13,-1,8],[0,0,0,-18,0,10],[0,0,0,-30,0,15],[0,0,0,-46,1,21],[0,0,0,-60,1,26],[0,0,0,-68,1,29],[0,0,0,-71,1,30],[0,0,0,-72,1,30],[0,0,0,-71,1,30],[0,0,0,-69,1,29],[0,0,0,-63,1,27],[0,0,0,-51,1,22],[0,0,0,-34,0,16],[0,0,0,-19,0,10],[-3,0,-2,-8,0,5],[-9,0,-5,-2,0,1]]},"adductionMachine:machine":{"pads":[[2,0,-0.011,0]]},"devilPress:dumbbell":{"h":[[72,9,-27,71,10,25],[70,9,-23,70,9,22],[66,9,-20,65,9,20],[55,8,-16,55,9,17],[40,7,-11,39,8,12],[24,6,-7,24,6,7],[11,3,-3,11,3,3],[6,1,-2,6,1,2],[8,0,-2,8,0,2],[18,-2,-6,18,-2,6],[32,-2,-11,32,-2,11],[47,2,-16,47,2,16],[61,14,-22,61,14,22],[73,29,-28,73,29,28],[83,41,-33,83,41,33],[89,47,-37,89,47,37],[91,49,-38,92,49,38],[92,49,-38,92,49,38],[91,49,-38,92,49,38],[88,47,-36,88,47,36],[78,41,-31,78,41,31],[59,31,-23,60,31,23],[37,19,-17,37,19,16],[23,8,-19,23,8,16],[31,2,-25,32,3,21],[52,4,-30,53,6,26],[66,8,-32,66,10,30],[71,9,-33,70,11,30],[72,9,-32,71,11,30],[72,9,-30,71,10,28],[72,9,-27,71,10,25]]},"chinupWeighted:none":{"b":[[-35,-3],[-61,-6],[-87,-9],[-106,-12],[-113,-13],[-115,-13],[-115,-13],[-113,-13],[-107,-13],[-95,-12],[-77,-10],[-56,-7],[-40,-5],[-39,-5],[-54,-7],[-75,-10],[-93,-12],[-106,-13],[-113,-14],[-116,-14],[-117,-14],[-117,-14],[-114,-13],[-106,-12],[-88,-9],[-62,-6],[-37,-3],[-18,-1],[-10,-1],[-16,-1],[-35,-3]]},"ohp:kettlebell":{"h":[[101,161,18,101,161,18],[102,157,18,102,157,18],[102,153,17,102,153,17],[102,146,16,102,146,16],[102,135,13,102,135,13],[102,117,8,102,117,8],[99,97,4,99,97,4],[89,77,1,89,77,1],[69,58,0,69,58,0],[42,39,0,42,39,0],[19,21,0,19,21,0],[5,8,0,5,8,0],[1,2,0,1,2,0],[0,0,0,0,0,0],[1,2,0,1,2,0],[6,10,0,6,10,0],[19,24,0,19,24,0],[43,42,0,43,42,0],[69,58,-1,69,58,-1],[89,70,-1,89,70,-1],[99,84,-1,99,84,-1],[103,103,0,103,103,0],[106,124,3,106,124,3],[107,140,7,107,140,7],[108,149,9,108,149,9],[108,156,11,108,156,11],[107,161,13,107,161,13],[104,163,15,104,163,15],[100,164,16,100,164,16],[99,163,17,99,163,17],[101,161,18,101,161,18]]},"floorPress:dumbbell":{"pads":[[2,0,-0.01,0]]},"benchLarsen:barbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,2,0,0,2,0],[0,7,0,0,7,0],[0,15,0,0,15,0],[0,24,0,0,24,0],[0,32,0,0,32,0],[0,35,0,0,35,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,35,0,0,35,0],[0,32,0,0,32,0],[0,25,0,0,25,0],[0,16,0,0,16,0],[0,8,0,0,8,0],[0,3,0,0,3,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"uprightRow:dumbbell":{"h":[[-37,-62,-209,-37,-61,208],[-37,-69,-209,-37,-69,209],[-36,-73,-208,-37,-73,208],[-36,-74,-204,-36,-74,204],[-18,-74,-198,-19,-74,198],[17,-74,-193,16,-74,192],[35,-74,-186,35,-74,186],[37,-73,-174,36,-73,174],[38,-73,-159,38,-73,159],[39,-72,-148,38,-72,149],[39,-72,-145,38,-72,147],[39,-71,-145,38,-71,148],[38,-70,-145,39,-70,148],[37,-69,-145,40,-69,148],[37,-70,-145,40,-69,148],[37,-70,-145,40,-70,147],[37,-71,-144,40,-70,147],[37,-72,-147,40,-71,151],[37,-73,-158,40,-72,163],[37,-74,-174,39,-74,177],[37,-75,-186,38,-75,187],[19,-75,-192,20,-76,192],[-17,-75,-198,-17,-76,198],[-35,-75,-204,-37,-76,203],[-36,-74,-207,-37,-75,207],[-36,-71,-208,-37,-72,208],[-36,-64,-208,-37,-65,207],[-36,-54,-207,-37,-54,207],[-36,-46,-207,-37,-47,206],[-36,-51,-207,-37,-51,207],[-37,-62,-209,-37,-61,208]]},"concentrationCurlRev:dumbbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,-1,2],[0,0,0,1,-3,8],[0,0,0,3,-6,17],[0,0,0,4,-8,24],[0,0,0,4,-9,27],[0,0,0,4,-9,27],[0,0,0,4,-9,27],[0,0,0,4,-9,27],[0,0,0,3,-9,27],[0,0,0,3,-9,26],[0,0,0,3,-8,23],[0,0,0,2,-6,15],[0,0,0,1,-3,6],[0,0,0,0,-1,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"curlReverse:dumbbell":{"h":[[0,0,-178,0,0,178],[0,0,-178,0,0,178],[0,0,-178,0,0,178],[0,0,-173,0,0,177],[0,0,-165,0,0,170],[0,0,-152,0,0,155],[0,0,-132,0,0,133],[0,0,-105,0,0,104],[0,0,-74,0,0,74],[0,0,-46,0,0,45],[0,0,-24,0,0,24],[0,0,-10,0,0,10],[0,0,-3,0,0,3],[0,0,-1,0,0,1],[0,0,-2,0,0,2],[0,0,-6,0,0,7],[0,0,-16,0,0,16],[0,0,-32,0,0,32],[0,0,-54,0,0,54],[0,0,-83,0,0,82],[0,0,-114,0,0,113],[0,0,-141,0,0,140],[0,0,-160,0,0,160],[0,0,-173,0,0,172],[0,0,-178,0,0,177],[0,0,-179,0,0,178],[0,0,-179,0,0,178],[0,0,-178,0,0,178],[0,0,-177,0,0,177],[0,0,-178,0,0,177],[0,0,-178,0,0,178]]},"floorDip:none":{"pads":[[2,0,-0.01,0]]},"uprightRowDb:dumbbell":{"h":[[-25,-18,-168,-24,-18,169],[-10,-32,-169,-9,-32,169],[19,-34,-168,20,-34,169],[34,-35,-167,35,-35,167],[34,-35,-162,35,-35,162],[34,-35,-151,35,-35,151],[34,-35,-137,35,-35,137],[34,-34,-120,35,-34,120],[34,-33,-101,35,-33,101],[33,-30,-82,34,-30,82],[32,-25,-65,32,-25,65],[29,-20,-50,29,-20,50],[26,-16,-40,26,-16,40],[25,-15,-36,25,-15,36],[26,-17,-41,26,-17,41],[29,-21,-52,29,-21,52],[31,-26,-66,32,-26,66],[33,-30,-83,33,-30,83],[33,-33,-102,34,-32,102],[33,-34,-120,34,-33,121],[33,-34,-136,34,-34,137],[33,-35,-148,34,-34,149],[33,-35,-156,34,-34,157],[18,-34,-163,18,-34,164],[-14,-34,-166,-14,-33,167],[-29,-32,-167,-30,-32,168],[-29,-26,-167,-30,-26,168],[-29,-11,-166,-29,-11,167],[-28,7,-166,-27,7,167],[-26,4,-167,-25,4,168],[-25,-18,-168,-24,-18,169]]},"benchGuillotine:barbell":{"pads":[[2,0,-0.0382,0]]},"seatedRowWide:cable":{"pads":[[5,0.0304,-0.0099,0],[6,0.0328,-0.0106,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[2,0,0,2,0,0],[6,0,0,6,0,0],[8,1,0,8,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[8,1,0,8,1,0],[5,0,0,5,0,0],[2,0,0,2,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"curtsyLunge:dumbbell":{"h":[[-49,-2,-28,-50,-5,28],[-49,-2,-28,-49,-3,28],[-49,-3,-28,-49,-2,28],[-50,-5,-28,-49,-2,28],[-51,-6,-28,-49,-2,28],[-51,-7,-27,-47,-2,27],[-51,-7,-27,-40,-2,23],[-49,-7,-25,-30,-2,18],[-42,-7,-20,-19,-2,12],[-34,-6,-16,-14,-1,9],[-35,-6,-18,-18,-1,11],[-43,-6,-23,-29,-2,17],[-49,-6,-26,-41,-2,23],[-50,-6,-28,-47,-2,27],[-50,-6,-28,-49,-2,28],[-50,-5,-28,-49,-2,28],[-49,-3,-28,-49,-2,28],[-49,-2,-28,-49,-3,28],[-49,-2,-28,-51,-5,28],[-49,-2,-28,-52,-7,28],[-47,-2,-27,-52,-8,27],[-40,-2,-23,-52,-8,27],[-30,-2,-18,-50,-8,25],[-19,-1,-12,-43,-7,21],[-14,-1,-10,-35,-6,17],[-18,-1,-11,-35,-6,18],[-29,-2,-17,-43,-6,23],[-41,-2,-23,-49,-7,26],[-47,-2,-27,-50,-6,27],[-49,-2,-28,-50,-6,28],[-49,-2,-28,-50,-5,28]]},"nordic:machine":{"pads":[[2,0,-0.0096,0]]},"fireHydrant:none":{"pads":[[2,0,-0.01,0]]},"deadliftSmith:machine":{"pads":[[53,0,-0.015,0]]},"neckExtension:none":{"pads":[[2,0,-0.01,0]]},"jumpShrug:barbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[2,0,0,2,0,0],[6,0,0,6,0,0],[9,1,0,9,1,0],[11,1,0,11,1,0],[11,1,0,11,1,0],[11,1,0,11,1,0],[8,1,0,8,1,0],[4,0,0,4,0,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"seatedCalfDb:dumbbell":{"pads":[[3,0,-0.0087,0]]},"bench:dumbbell":{"pads":[[2,0,-0.0382,0]]},"incline:machine":{"pads":[[2,0,0.0326,0],[3,0,-0.0427,0]]},"pullup:machine":{"b":[[-53,-4],[-77,-7],[-100,-10],[-118,-12],[-127,-13],[-128,-14],[-127,-14],[-122,-13],[-112,-13],[-95,-11],[-76,-9],[-57,-7],[-41,-6],[-39,-5],[-52,-7],[-70,-9],[-88,-11],[-103,-12],[-115,-13],[-123,-13],[-127,-13],[-128,-13],[-126,-13],[-118,-12],[-101,-10],[-79,-7],[-55,-4],[-33,-2],[-23,-1],[-31,-2],[-53,-4]]},"lateral:barbell":{"h":[[28,0,0,28,0,0],[28,0,0,28,0,0],[26,0,0,26,0,0],[21,0,0,21,0,0],[14,0,0,14,0,0],[6,0,0,6,0,0],[2,0,0,2,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[3,0,0,3,0,0],[8,0,0,8,0,0],[16,0,0,16,0,0],[22,0,0,22,0,0],[26,0,0,26,0,0],[28,0,0,28,0,0],[28,0,0,28,0,0],[28,0,0,28,0,0],[28,0,0,28,0,0],[28,0,0,28,0,0]]},"uprightRow:barbell":{"h":[[32,0,0,32,0,0],[36,0,0,36,0,0],[39,0,0,39,0,0],[40,0,0,40,0,0],[42,0,0,42,0,0],[43,0,0,43,0,0],[44,0,0,44,0,0],[45,0,0,45,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[46,0,0,46,0,0],[45,0,0,45,0,0],[43,0,0,43,0,0],[41,0,0,41,0,0],[37,0,0,37,0,0],[34,0,0,34,0,0],[29,0,0,29,0,0],[26,0,0,26,0,0],[28,0,0,28,0,0],[32,0,0,32,0,0]]},"kickback:cable":{"pads":[[2,0,-0.0099,0]]},"squat:machine":{"pads":[[53,0,-0.015,0]]},"rdl:dumbbell":{"h":[[18,11,-82,18,12,82],[22,11,-82,22,12,82],[25,11,-82,25,12,82],[25,11,-80,25,12,81],[25,11,-76,25,11,76],[24,10,-66,24,11,66],[21,8,-52,21,9,53],[16,5,-37,17,6,39],[10,3,-23,12,4,26],[5,1,-11,7,2,15],[2,0,-3,3,1,6],[0,0,0,1,0,2],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,1,0,2],[1,0,-3,3,1,6],[5,1,-10,7,2,14],[10,3,-20,12,3,24],[14,5,-31,17,5,36],[18,7,-44,21,8,49],[22,10,-58,24,10,62],[24,11,-71,25,11,72],[25,12,-78,25,12,79],[25,12,-81,25,12,81],[24,12,-82,24,12,82],[21,12,-82,21,12,82],[17,12,-82,17,12,82],[18,11,-82,18,12,82]]},"legCurl:none":{"pads":[[2,0,-0.0625,0]]},"hipThrust:dumbbell":{"h":[[-16,96,-5,-16,96,-5],[-17,93,2,-17,93,2],[-17,91,6,-17,91,6],[-17,88,6,-17,88,6],[-16,85,6,-16,85,6],[-15,79,6,-15,79,6],[-12,69,6,-12,69,6],[-10,58,6,-10,58,6],[-8,47,6,-8,47,6],[-5,35,4,-5,35,4],[-3,23,3,-3,23,3],[-2,13,1,-2,13,1],[-1,5,0,-1,5,0],[0,3,0,0,3,0],[-1,6,0,-1,6,0],[-2,13,1,-2,13,1],[-3,23,3,-3,23,3],[-5,34,5,-5,34,5],[-8,45,7,-8,45,7],[-10,56,8,-10,56,8],[-13,67,9,-13,67,9],[-16,77,9,-16,77,9],[-18,84,9,-18,84,9],[-19,87,9,-19,87,9],[-19,91,9,-19,91,9],[-19,95,4,-19,95,4],[-19,98,-3,-19,98,-3],[-19,98,-8,-19,98,-8],[-17,98,-8,-17,98,-8],[-16,98,-8,-16,98,-8],[-16,96,-5,-16,96,-5]]},"calf:dumbbell":{"h":[[0,0,-35,0,0,35],[0,0,-36,0,0,36],[0,0,-37,0,0,37],[0,0,-39,0,0,39],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-39,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-40,0,0,40],[0,0,-39,0,0,39],[0,0,-38,0,0,38],[0,0,-36,0,0,36],[0,0,-36,0,0,35],[0,0,-35,0,0,35],[0,0,-35,0,0,35],[0,0,-35,0,0,35],[0,0,-35,0,0,35]]},"crunch:cable":{"pads":[[2,0,-0.01,0]]},"run:none":{"pads":[[3,0,-0.0075,0]]},"bike:machine":{"pads":[[5,0,-0.0231,0]]},"crunch:kettlebell":{"pads":[[2,0,-0.01,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[-2,-1,0,-2,-1,0],[-10,-4,0,-10,-4,0],[-23,-8,0,-23,-8,0],[-35,-11,0,-35,-11,0],[-41,-11,1,-41,-11,1],[-42,-11,1,-42,-11,1],[-43,-11,1,-43,-11,1],[-43,-10,1,-43,-10,1],[-43,-10,1,-43,-10,1],[-43,-10,1,-43,-10,1],[-43,-10,1,-43,-10,1],[-43,-11,1,-43,-11,1],[-42,-12,1,-42,-12,1],[-41,-12,0,-41,-12,0],[-36,-11,0,-36,-11,0],[-24,-8,0,-24,-8,0],[-10,-4,0,-10,-4,0],[-2,-1,0,-2,-1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"preacherCurl:none":{"pads":[[4,0,-0.0273,0]]},"rowErg:none":{"pads":[[6,0.0309,-0.0164,0],[7,0.0309,-0.0164,0]]},"curlSpider:dumbbell":{"pads":[[2,0,-0.065,0],[5,0,-0.0348,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,-2,0,0,2],[0,0,-11,0,0,11],[0,0,-25,0,0,25],[0,0,-35,0,0,36],[0,0,-39,0,0,39],[0,0,-39,0,0,39],[0,0,-38,0,0,38],[0,0,-32,0,0,33],[0,0,-21,0,0,21],[0,0,-9,0,0,9],[0,0,-9,0,0,9],[0,0,-20,0,0,20],[0,0,-33,0,0,32],[0,0,-39,0,0,39],[0,0,-41,0,0,41],[0,0,-41,0,0,42],[0,0,-40,0,0,40],[0,0,-33,0,0,32],[0,0,-19,0,0,19],[0,0,-7,0,0,6],[0,0,-1,0,0,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"benchClose:barbell":{"pads":[[2,0,-0.065,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,1,0,0,1,0],[0,3,0,0,3,0],[0,7,0,0,7,0],[0,15,0,0,15,0],[0,23,0,0,23,0],[0,30,0,0,30,0],[0,35,0,0,35,0],[0,38,0,0,38,0],[0,40,0,0,40,0],[0,40,0,0,40,0],[0,40,0,0,40,0],[0,40,0,0,40,0],[0,40,0,0,40,0],[0,40,0,0,40,0],[0,38,0,0,38,0],[0,35,0,0,35,0],[0,30,0,0,30,0],[0,23,0,0,23,0],[0,15,0,0,15,0],[0,7,0,0,7,0],[0,3,0,0,3,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"ohpSeated:dumbbell":{"pads":[[2,0,-0.018,0],[7,0,0.0035,0]]},"reverseFlyMachine:machine":{"pads":[[2,0,-0.0531,0],[4,0,-0.0096,0],[37,-0.0005,-0.0032,-0.0013]]},"chinup:none":{"b":[[-35,-3],[-61,-6],[-87,-9],[-106,-12],[-113,-13],[-115,-13],[-115,-13],[-113,-13],[-107,-13],[-95,-12],[-77,-10],[-56,-7],[-40,-5],[-39,-5],[-54,-7],[-75,-10],[-93,-12],[-106,-13],[-113,-14],[-116,-14],[-117,-14],[-117,-14],[-114,-13],[-106,-12],[-88,-9],[-62,-6],[-37,-3],[-18,-1],[-10,-1],[-16,-1],[-35,-3]]},"seatedRowOneArm:cable":{"pads":[[5,0.0304,-0.0099,0],[6,0.0328,-0.0106,0]]},"pulldownOneArm:cable":{"pads":[[2,0,-0.0321,0],[4,0,-0.0333,0],[5,0,0.0264,0],[10,0,-0.009,0]]},"legExtSingle:machine":{"pads":[[2,0,-0.0187,0],[5,0,0.022,0]]},"lateralLunge:dumbbell":{"h":[[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-19,0,21,-19,0],[21,-21,0,21,-21,0],[21,-23,0,21,-23,0],[21,-24,0,21,-24,0],[20,-26,0,20,-26,0],[18,-26,0,18,-26,0],[15,-26,0,15,-26,0],[12,-26,0,12,-26,0],[10,-26,0,10,-26,0],[11,-26,0,11,-26,0],[14,-26,0,14,-26,0],[17,-26,0,17,-26,0],[19,-26,0,19,-26,0],[21,-25,0,21,-25,0],[21,-23,0,21,-23,0],[21,-21,0,21,-21,0],[21,-19,0,21,-19,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0],[21,-18,0,21,-18,0]]},"legCurlStanding:machine":{"pads":[[35,-0.0009,-0.003,-0.0015]]},"gluteBridge:none":{"pads":[[2,0,-0.01,0]]},"frogPump:none":{"pads":[[2,0,-0.01,0]]},"abWheel:none":{"pads":[[2,0,-0.0083,0]]},"pullThrough:cable":{"h":[[97,-141,0,97,-141,0],[105,-141,0,105,-141,0],[111,-142,0,111,-142,0],[113,-141,0,113,-141,0],[113,-139,0,113,-139,0],[111,-131,0,111,-131,0],[104,-118,0,104,-118,0],[96,-105,0,96,-105,0],[89,-94,0,89,-94,0],[82,-82,0,82,-82,0],[75,-70,0,75,-70,0],[67,-58,0,67,-58,0],[60,-46,0,60,-46,0],[57,-41,0,57,-41,0],[61,-47,0,61,-47,0],[68,-57,0,68,-57,0],[75,-69,0,75,-69,0],[83,-81,0,83,-81,0],[90,-92,0,90,-92,0],[96,-104,0,96,-104,0],[103,-116,0,103,-116,0],[110,-128,0,110,-128,0],[113,-136,0,113,-136,0],[112,-138,0,112,-138,0],[111,-139,0,111,-139,0],[106,-138,0,106,-138,0],[98,-137,0,98,-137,0],[88,-137,0,88,-137,0],[82,-139,0,82,-139,0],[87,-140,0,87,-140,0],[97,-141,0,97,-141,0]]},"curlEz:barbell":{"h":[[97,0,0,97,0,0],[96,0,0,96,0,0],[94,0,0,94,0,0],[88,0,0,88,0,0],[78,0,0,78,0,0],[66,0,0,66,0,0],[54,0,0,54,0,0],[42,0,0,42,0,0],[30,0,0,30,0,0],[19,0,0,19,0,0],[10,0,0,10,0,0],[5,0,0,5,0,0],[2,0,0,2,0,0],[1,0,0,1,0,0],[1,0,0,1,0,0],[4,0,0,4,0,0],[8,0,0,8,0,0],[14,0,0,14,0,0],[23,0,0,23,0,0],[34,0,0,34,0,0],[46,0,0,46,0,0],[59,0,0,59,0,0],[70,0,0,70,0,0],[81,0,0,81,0,0],[89,0,0,89,0,0],[94,0,0,94,0,0],[96,0,0,96,0,0],[96,0,0,96,0,0],[96,0,0,96,0,0],[97,0,0,97,0,0],[97,0,0,97,0,0]]},"hipThrustDb:dumbbell":{"h":[[-19,92,3,-19,92,3],[-20,92,6,-20,92,6],[-20,92,9,-20,92,9],[-19,89,10,-19,89,10],[-18,82,10,-18,82,10],[-16,71,10,-16,71,10],[-13,59,9,-13,59,9],[-10,47,8,-10,47,8],[-7,34,5,-7,34,5],[-4,22,3,-4,22,3],[-2,11,1,-2,11,1],[-1,4,0,-1,4,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,1,0,0,1,0],[-1,4,0,-1,4,0],[-2,12,1,-2,12,1],[-4,22,2,-4,22,2],[-7,34,4,-7,34,4],[-10,46,5,-10,46,5],[-14,58,6,-14,58,6],[-18,69,7,-18,69,7],[-21,80,7,-21,80,7],[-23,87,7,-23,87,7],[-23,90,6,-23,90,6],[-23,91,6,-23,91,6],[-23,92,5,-23,92,5],[-22,92,4,-22,92,4],[-20,92,3,-20,92,3],[-19,92,2,-19,92,2],[-19,92,3,-19,92,3]]},"pecDeckFly:machine":{"pads":[[2,0,-0.0154,0]]},"chinupAssisted:machine":{"b":[[-35,-3],[-61,-6],[-87,-9],[-106,-12],[-113,-13],[-115,-13],[-115,-13],[-113,-13],[-107,-13],[-95,-12],[-77,-10],[-56,-7],[-40,-5],[-39,-5],[-54,-7],[-75,-10],[-93,-12],[-106,-13],[-113,-14],[-116,-14],[-117,-14],[-117,-14],[-114,-13],[-106,-12],[-88,-9],[-62,-6],[-37,-3],[-18,-1],[-10,-1],[-16,-1],[-35,-3]]},"row:kettlebell":{"h":[[3,2,0,3,2,0],[10,6,-1,10,6,-1],[22,16,-2,22,16,-2],[39,32,-2,39,32,-2],[56,52,-2,56,52,-2],[67,69,-2,67,69,-2],[71,80,-2,71,80,-2],[72,84,-2,72,84,-2],[73,86,-1,73,86,-1],[74,87,-1,74,87,-1],[74,87,-1,74,87,-1],[74,87,-1,74,87,-1],[74,88,-1,74,88,-1],[74,88,-1,74,88,-1],[74,88,-1,74,88,-1],[74,88,-1,74,88,-1],[74,88,0,74,88,0],[74,87,0,74,87,0],[73,85,0,73,85,0],[72,81,-1,72,81,-1],[70,74,-3,70,74,-3],[64,62,-3,64,62,-3],[53,45,-3,53,45,-3],[37,28,-3,37,28,-3],[22,14,-2,22,14,-2],[10,5,-1,10,5,-1],[3,1,0,3,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[3,2,0,3,2,0]]},"lateral:kettlebell":{"h":[[55,18,-1,55,18,-1],[54,18,-1,54,18,-1],[52,17,0,52,17,0],[43,13,0,43,13,0],[26,7,0,26,7,0],[10,2,0,10,2,0],[2,0,0,2,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[2,1,0,2,1,0],[13,3,0,13,3,0],[32,8,0,32,8,0],[47,14,0,47,14,0],[53,17,-1,53,17,-1],[54,18,-1,54,18,-1],[55,18,-1,55,18,-1],[55,18,-1,55,18,-1],[55,18,-1,55,18,-1],[55,18,-1,55,18,-1]]},"calf:barbell":{"h":[[146,0,0,146,0,0],[147,0,0,147,0,0],[149,0,0,149,0,0],[151,0,0,151,0,0],[152,0,0,152,0,0],[152,0,0,152,0,0],[152,0,0,152,0,0],[151,0,0,151,0,0],[150,0,0,150,0,0],[149,0,0,149,0,0],[148,0,0,148,0,0],[147,0,0,147,0,0],[146,0,0,146,0,0],[145,0,0,145,0,0],[145,0,0,145,0,0],[146,0,0,146,0,0],[147,0,0,147,0,0],[148,0,0,148,0,0],[149,0,0,149,0,0],[150,0,0,150,0,0],[151,0,0,151,0,0],[152,0,0,152,0,0],[151,0,0,151,0,0],[151,0,0,151,0,0],[150,0,0,150,0,0],[148,0,0,148,0,0],[146,0,0,146,0,0],[144,0,0,144,0,0],[144,0,0,144,0,0],[145,0,0,145,0,0],[146,0,0,146,0,0]]},"benchWide:barbell":{"pads":[[2,0,-0.0382,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,2,0,0,2,0],[0,7,0,0,7,0],[0,15,0,0,15,0],[0,25,0,0,25,0],[0,32,0,0,32,0],[0,35,0,0,35,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,35,0,0,35,0],[0,32,0,0,32,0],[0,25,0,0,25,0],[0,17,0,0,17,0],[0,9,0,0,9,0],[0,4,0,0,4,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"chestPressDecline:machine":{"pads":[[2,0,-0.0251,0],[5,0,0.0539,0]]},"aroundWorldDb:dumbbell":{"pads":[[2,0,-0.0382,0]],"h":[[-4,13,-39,-4,13,39],[-4,12,-38,-4,12,38],[-3,11,-33,-3,11,33],[-2,8,-22,-2,8,22],[-1,3,-9,-1,3,9],[0,1,-2,0,1,2],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,1,-2,0,1,2],[-1,3,-9,-1,3,9],[-2,8,-22,-2,8,22],[-3,11,-33,-3,11,33],[-4,12,-38,-4,12,38],[-4,13,-39,-4,13,39]]},"curlOne:dumbbell":{"h":[[0,0,0,49,28,176],[0,0,0,49,26,176],[0,0,0,47,23,176],[0,0,0,45,20,175],[0,0,0,41,18,169],[0,0,0,35,16,156],[0,0,0,26,13,136],[0,0,0,16,9,108],[0,0,0,7,5,77],[0,0,0,2,2,47],[0,0,0,0,1,25],[0,0,0,0,0,10],[0,0,0,0,0,3],[0,0,0,0,0,1],[0,0,0,1,0,3],[0,0,0,3,1,10],[0,0,0,8,2,23],[0,0,0,15,4,42],[0,0,0,24,7,67],[0,0,0,33,11,93],[0,0,0,39,16,119],[0,0,0,44,19,141],[0,0,0,48,22,158],[0,0,0,49,23,170],[0,0,0,50,25,175],[0,0,0,50,27,176],[0,0,0,50,29,176],[0,0,0,50,29,175],[0,0,0,49,29,174],[0,0,0,49,29,175],[0,0,0,49,28,176]]},"preacherCurlRev:barbell":{"pads":[[4,0,-0.0273,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[3,0,0,3,0,0],[11,-1,0,11,-1,0],[23,-2,0,23,-2,0],[36,-3,0,36,-3,0],[47,-4,0,47,-4,0],[53,-5,0,53,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[53,-5,0,53,-5,0],[46,-4,0,46,-4,0],[35,-3,0,35,-3,0],[23,-2,0,23,-2,0],[11,-1,0,11,-1,0],[3,0,0,3,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"gluteBridgeBand:none":{"pads":[[2,0,-0.01,0]]},"seatedRowBar:cable":{"pads":[[5,0.0304,-0.0099,0],[6,0.0328,-0.0106,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[2,0,0,2,0,0],[5,0,0,5,0,0],[8,1,0,8,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[9,1,0,9,1,0],[8,1,0,8,1,0],[5,0,0,5,0,0],[2,0,0,2,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"splitSquat:dumbbell":{"h":[[14,3,-11,0,0,0],[15,3,-12,0,0,0],[18,5,-15,0,0,0],[24,6,-19,0,0,0],[33,9,-25,0,0,0],[45,12,-32,0,0,0],[57,15,-37,0,0,0],[68,18,-41,0,0,0],[78,21,-45,0,0,0],[88,24,-50,0,0,0],[94,26,-53,0,0,0],[96,26,-54,0,0,0],[96,27,-54,0,0,0],[96,27,-54,0,0,0],[96,27,-54,0,0,0],[96,27,-54,0,0,0],[96,27,-54,0,0,0],[96,27,-54,0,0,0],[96,27,-54,0,0,0],[95,26,-53,0,0,0],[92,25,-52,0,0,0],[84,23,-49,0,0,0],[73,20,-44,0,0,0],[62,16,-40,0,0,0],[51,13,-35,0,0,0],[39,10,-29,0,0,0],[28,7,-21,0,0,0],[19,5,-15,0,0,0],[15,3,-12,0,0,0],[13,2,-11,0,0,0],[14,3,-11,0,0,0]]},"singleLegRdlBar:barbell":{"h":[[132,-19,0,132,-19,0],[132,-19,0,132,-19,0],[131,-19,0,131,-19,0],[127,-19,0,127,-19,0],[119,-19,0,119,-19,0],[109,-18,0,109,-18,0],[97,-18,0,97,-18,0],[85,-16,0,85,-16,0],[72,-15,0,72,-15,0],[59,-13,0,59,-13,0],[46,-11,0,46,-11,0],[34,-9,0,34,-9,0],[24,-7,0,24,-7,0],[18,-5,0,18,-5,0],[22,-6,0,22,-6,0],[31,-8,0,31,-8,0],[43,-11,0,43,-11,0],[54,-13,0,54,-13,0],[66,-15,0,66,-15,0],[78,-16,0,78,-16,0],[90,-17,0,90,-17,0],[102,-18,0,102,-18,0],[112,-19,0,112,-19,0],[121,-19,0,121,-19,0],[127,-19,0,127,-19,0],[130,-19,0,130,-19,0],[131,-19,0,131,-19,0],[132,-19,0,132,-19,0],[132,-19,0,132,-19,0],[132,-19,0,132,-19,0],[132,-19,0,132,-19,0]]},"hipThrustSingle:dumbbell":{"h":[[-21,68,118,-21,68,118],[-21,68,126,-21,68,126],[-9,68,133,-9,68,133],[16,68,138,16,68,138],[31,67,140,31,67,140],[35,65,140,35,65,140],[38,62,140,38,62,140],[40,56,140,40,56,140],[42,46,141,42,46,141],[43,33,143,43,33,143],[44,19,144,44,19,144],[44,11,144,44,11,144],[44,8,145,44,8,145],[44,7,147,44,7,147],[44,8,149,44,8,149],[44,10,149,44,10,149],[44,17,149,44,17,149],[43,30,146,43,30,146],[41,44,143,41,44,143],[39,55,141,39,55,141],[37,62,140,37,62,140],[33,64,140,33,64,140],[30,65,140,30,65,140],[16,66,139,16,66,139],[-9,67,136,-9,67,136],[-21,68,131,-21,68,131],[-21,68,123,-21,68,123],[-21,68,115,-21,68,115],[-21,68,109,-21,68,109],[-21,68,111,-21,68,111],[-21,68,118,-21,68,118]]},"gluteBridgeSingle:none":{"pads":[[2,0,-0.01,0]]},"neckFlexionWeighted:none":{"pads":[[2,0,-0.01,0]]},"reverseLungeDeficit:dumbbell":{"h":[[-5,0,-4,0,0,0],[-7,0,-4,0,0,0],[-14,-1,-8,0,0,0],[-20,-1,-12,0,0,0],[-23,-1,-13,0,0,0],[-23,-1,-13,0,0,0],[-23,-1,-13,0,0,0],[-21,-1,-13,0,0,0],[-15,0,-9,0,0,0],[-6,0,-5,0,0,0],[3,1,-3,-1,0,0],[10,2,-5,-4,-1,2],[14,3,-7,-9,-2,5],[15,3,-8,-12,-3,7],[15,4,-8,-13,-3,7],[15,4,-8,-13,-3,7],[15,4,-8,-13,-3,7],[15,3,-8,-12,-3,7],[14,3,-7,-9,-2,5],[10,2,-5,-4,-1,2],[3,1,-3,-1,0,0],[-6,0,-5,0,0,0],[-15,0,-9,0,0,0],[-21,-1,-12,0,0,0],[-23,-1,-13,0,0,0],[-23,-1,-13,0,0,0],[-23,-1,-13,0,0,0],[-21,-1,-12,0,0,0],[-17,-1,-10,0,0,0],[-11,0,-7,0,0,0],[-5,0,-4,0,0,0]]},"incline:barbell":{"pads":[[2,0,0.0326,0],[3,0,-0.0427,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[2,2,0,2,2,0],[5,6,0,5,6,0],[10,12,0,10,12,0],[15,19,0,15,19,0],[20,26,0,20,26,0],[24,30,0,24,30,0],[26,33,0,26,33,0],[26,33,0,26,33,0],[26,34,0,26,34,0],[26,34,0,26,34,0],[26,34,0,26,34,0],[26,34,0,26,34,0],[26,33,0,26,33,0],[25,33,0,25,33,0],[24,30,0,24,30,0],[20,26,0,20,26,0],[16,20,0,16,20,0],[11,14,0,11,14,0],[6,8,0,6,8,0],[3,3,0,3,3,0],[1,1,0,1,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"chestPress:machine":{"pads":[[2,0,-0.0251,0],[5,0,0.0435,0]]},"seatedRow:cable":{"pads":[[5,0.0304,-0.0099,0],[6,0.0328,-0.0106,0]]},"hyperext:none":{"pads":[[2,0,0.028,0]]},"ohp:barbell":{"h":[[103,1,0,103,1,0],[124,2,0,124,2,0],[140,2,0,140,2,0],[149,3,0,149,3,0],[153,3,0,153,3,0],[154,3,0,154,3,0],[153,3,0,153,3,0],[148,3,0,148,3,0],[135,2,0,135,2,0],[115,2,0,115,2,0],[91,2,0,91,2,0],[64,1,0,64,1,0],[40,1,0,40,1,0],[29,1,0,29,1,0],[41,1,0,41,1,0],[67,1,0,67,1,0],[97,2,0,97,2,0],[123,2,0,123,2,0],[140,3,0,140,3,0],[150,3,0,150,3,0],[153,3,0,153,3,0],[153,3,0,153,3,0],[153,3,0,153,3,0],[150,3,0,150,3,0],[142,2,0,142,2,0],[129,2,0,129,2,0],[110,2,0,110,2,0],[88,1,0,88,1,0],[74,1,0,74,1,0],[81,1,0,81,1,0],[103,1,0,103,1,0]]},"preacherCurl:dumbbell":{"pads":[[4,0,-0.0273,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,-2,1,0,2],[3,1,-9,3,1,8],[7,2,-20,7,2,20],[9,3,-29,9,3,28],[10,3,-32,10,3,31],[10,3,-33,10,3,32],[10,3,-33,9,3,32],[9,3,-33,9,3,32],[9,3,-33,9,3,32],[10,3,-33,9,3,32],[10,3,-33,10,3,32],[10,3,-32,10,3,31],[9,3,-29,9,2,28],[7,2,-20,7,2,20],[3,1,-9,3,1,8],[1,0,-2,1,0,2],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"pushdown:cable":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[4,-1,0,4,-1,0],[10,-2,0,10,-2,0],[17,-3,0,17,-3,0],[23,-4,0,23,-4,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[27,-5,0,27,-5,0],[26,-5,0,26,-5,0],[23,-4,0,23,-4,0],[17,-3,0,17,-3,0],[10,-2,0,10,-2,0],[4,-1,0,4,-1,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"legExt:machine":{"pads":[[2,0,-0.0187,0],[5,0,0.022,0]]},"crunch:machine":{"pads":[[2,0,-0.01,0]]},"run:machine":{"pads":[[3,0,-0.0075,0]]},"bike:none":{"pads":[[5,0,-0.0231,0]]},"bench:none":{"pads":[[2,0,-0.0382,0]]},"pulldown:none":{"pads":[[2,0,-0.0321,0],[4,0,-0.0333,0],[5,0,0.0264,0],[12,0,-0.009,0]],"h":[[62,14,0,62,14,0],[84,20,0,84,20,0],[99,25,0,99,25,0],[108,28,0,108,28,0],[110,29,0,110,29,0],[111,29,0,111,29,0],[110,29,0,110,29,0],[108,28,0,108,28,0],[101,27,0,101,27,0],[88,24,0,88,24,0],[71,20,0,71,20,0],[51,15,0,51,15,0],[35,11,0,35,11,0],[33,10,0,33,10,0],[46,14,0,46,14,0],[64,19,0,64,19,0],[80,23,0,80,23,0],[93,25,0,93,25,0],[102,27,0,102,27,0],[109,28,0,109,28,0],[111,28,0,111,28,0],[112,28,0,112,28,0],[111,28,0,111,28,0],[109,27,0,109,27,0],[102,25,0,102,25,0],[88,21,0,88,21,0],[69,15,0,69,15,0],[48,10,0,48,10,0],[35,7,0,35,7,0],[41,9,0,41,9,0],[62,14,0,62,14,0]]},"chestPress:none":{"pads":[[2,0,-0.0251,0],[5,0,0.0435,0]]},"skullCrusher:none":{"pads":[[2,0,-0.0382,0]]},"pullover:none":{"pads":[[2,0,-0.0382,0]]},"curlAlt:dumbbell":{"h":[[0,0,-176,0,0,175],[0,0,-175,0,0,175],[0,0,-175,0,0,173],[0,0,-175,0,0,161],[0,0,-175,0,0,135],[0,0,-175,0,0,103],[0,0,-175,0,0,77],[0,0,-175,0,0,73],[0,0,-175,0,0,98],[0,0,-175,0,0,134],[0,0,-175,0,0,161],[0,0,-175,0,0,173],[0,0,-175,0,0,175],[0,0,-175,0,0,175],[0,0,-176,0,0,175],[0,0,-176,0,0,175],[0,0,-176,0,0,175],[0,0,-174,0,0,175],[0,0,-162,0,0,175],[0,0,-137,0,0,175],[0,0,-105,0,0,175],[0,0,-78,0,0,175],[0,0,-74,0,0,175],[0,0,-100,0,0,175],[0,0,-135,0,0,175],[0,0,-162,0,0,175],[0,0,-174,0,0,175],[0,0,-176,0,0,175],[0,0,-176,0,0,175],[0,0,-176,0,0,175],[0,0,-176,0,0,175]]},"benchJM:barbell":{"pads":[[2,0,-0.0382,0]]},"decline:barbell":{"h":[[-1,4,0,-1,4,0],[-3,8,0,-3,8,0],[-5,16,0,-5,16,0],[-8,25,0,-8,25,0],[-12,36,0,-12,36,0],[-15,47,0,-15,47,0],[-19,58,0,-19,58,0],[-22,69,0,-22,69,0],[-25,77,0,-25,77,0],[-26,81,0,-26,81,0],[-26,81,0,-26,81,0],[-26,81,0,-26,81,0],[-26,81,0,-26,81,0],[-26,81,0,-26,81,0],[-26,81,0,-26,81,0],[-26,81,0,-26,81,0],[-26,80,0,-26,80,0],[-25,77,0,-25,77,0],[-23,69,0,-23,69,0],[-19,60,0,-19,60,0],[-16,49,0,-16,49,0],[-13,39,0,-13,39,0],[-10,29,0,-10,29,0],[-6,20,0,-6,20,0],[-4,12,0,-4,12,0],[-2,6,0,-2,6,0],[-1,3,0,-1,3,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,1,0,0,1,0],[-1,4,0,-1,4,0]]},"flyIncline:dumbbell":{"pads":[[3,0,-0.0425,0]]},"arnoldPress:dumbbell":{"h":[[30,34,-91,31,34,92],[30,35,-91,31,35,92],[30,38,-90,30,38,91],[28,39,-86,29,39,87],[26,39,-80,27,39,81],[25,39,-76,25,39,76],[22,38,-71,23,38,71],[18,35,-60,18,35,60],[11,28,-43,11,28,43],[6,19,-26,6,19,26],[2,11,-13,2,11,13],[1,4,-5,1,4,5],[0,1,-1,0,1,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,1,-1,0,1,1],[1,4,-5,1,4,5],[3,11,-16,3,11,16],[8,21,-34,8,22,34],[15,32,-53,15,33,53],[21,39,-67,20,40,67],[24,42,-74,24,43,74],[25,42,-77,25,43,77],[27,42,-81,27,43,81],[29,41,-86,29,41,87],[30,37,-90,30,38,91],[30,34,-91,31,34,92]]},"pullupNeutral:none":{"b":[[-38,-3],[-64,-6],[-93,-9],[-116,-11],[-127,-12],[-129,-12],[-128,-12],[-124,-12],[-112,-12],[-93,-11],[-77,-11],[-67,-11],[-65,-11],[-64,-11],[-65,-11],[-71,-11],[-83,-11],[-100,-11],[-116,-12],[-126,-12],[-129,-12],[-130,-12],[-128,-12],[-118,-11],[-97,-9],[-70,-6],[-45,-4],[-24,-2],[-14,-1],[-19,-2],[-38,-3]]},"seatedRowMachine:machine":{"pads":[[2,0,-0.0531,0],[4,0,-0.0107,0],[37,-0.0005,-0.0037,-0.0014]]},"frontSquatBar:barbell":{"h":[[62,-11,0,62,-11,0],[68,-15,0,68,-15,0],[77,-21,0,77,-21,0],[89,-27,0,89,-27,0],[100,-34,0,100,-34,0],[108,-40,0,108,-40,0],[114,-44,0,114,-44,0],[117,-47,0,117,-47,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[118,-48,0,118,-48,0],[117,-46,0,117,-46,0],[115,-44,0,115,-44,0],[111,-41,0,111,-41,0],[105,-37,0,105,-37,0],[96,-31,0,96,-31,0],[86,-25,0,86,-25,0],[75,-19,0,75,-19,0],[66,-14,0,66,-14,0],[61,-11,0,61,-11,0],[59,-8,0,59,-8,0],[58,-7,0,58,-7,0],[59,-8,0,59,-8,0],[62,-11,0,62,-11,0]]},"lungeSmith:machine":{"pads":[[53,0,-0.015,0]]},"nordic:none":{"pads":[[2,0,-0.0096,0]]},"gluteBridgeBar:barbell":{"pads":[[2,0,-0.01,0]]},"cableCrunch:cable":{"h":[[52,-26,0,52,-26,0],[52,-30,0,52,-30,0],[52,-33,0,52,-33,0],[51,-35,0,51,-35,0],[48,-36,0,48,-36,0],[44,-36,0,44,-36,0],[37,-36,0,37,-36,0],[31,-36,0,31,-36,0],[24,-35,0,24,-35,0],[19,-34,0,19,-34,0],[15,-34,0,15,-34,0],[12,-34,0,12,-34,0],[10,-34,0,10,-34,0],[9,-34,0,9,-34,0],[11,-34,0,11,-34,0],[14,-34,0,14,-34,0],[17,-34,0,17,-34,0],[20,-34,0,20,-34,0],[25,-35,0,25,-35,0],[31,-36,0,31,-36,0],[37,-36,0,37,-36,0],[43,-36,0,43,-36,0],[47,-36,0,47,-36,0],[50,-35,0,50,-35,0],[51,-33,0,51,-33,0],[52,-30,0,52,-30,0],[52,-27,0,52,-27,0],[52,-24,0,52,-24,0],[52,-23,0,52,-23,0],[52,-23,0,52,-23,0],[52,-26,0,52,-26,0]]},"sitUp:none":{"pads":[[2,0,-0.01,0]]},"treadmillIncline:machine":{"pads":[[2,0,-0.0073,0],[3,0,-0.015,0]]},"fly:cable":{"pads":[[2,0,-0.0382,0]]},"curl:kettlebell":{"h":[[30,8,-1,30,8,-1],[32,10,-1,32,10,-1],[35,11,-1,35,11,-1],[36,12,-1,36,12,-1],[36,12,0,36,12,0],[36,12,0,36,12,0],[34,10,0,34,10,0],[27,7,0,27,7,0],[16,3,0,16,3,0],[6,1,0,6,1,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[7,1,0,7,1,0],[18,3,0,18,3,0],[30,7,0,30,7,0],[36,11,0,36,11,0],[38,14,0,38,14,0],[38,15,0,38,15,0],[38,15,0,38,15,0],[37,15,-1,37,15,-1],[34,12,-1,34,12,-1],[31,9,-1,31,9,-1],[28,6,-1,28,6,-1],[28,6,-1,28,6,-1],[28,6,-1,28,6,-1],[30,8,-1,30,8,-1]]},"benchFeetUp:barbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,2,0,0,2,0],[0,7,0,0,7,0],[0,15,0,0,15,0],[0,24,0,0,24,0],[0,32,0,0,32,0],[0,35,0,0,35,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,36,0,0,36,0],[0,35,0,0,35,0],[0,32,0,0,32,0],[0,25,0,0,25,0],[0,16,0,0,16,0],[0,8,0,0,8,0],[0,3,0,0,3,0],[0,1,0,0,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"splitJerk:barbell":{"h":[[61,-2,0,61,-2,0],[61,-2,0,61,-2,0],[65,-2,0,65,-2,0],[74,-2,0,74,-2,0],[84,-2,0,84,-2,0],[91,-2,0,91,-2,0],[93,-2,0,93,-2,0],[94,-2,0,94,-2,0],[93,-2,0,93,-2,0],[91,-2,0,91,-2,0],[82,-1,0,82,-1,0],[67,-1,0,67,-1,0],[49,-1,0,49,-1,0],[31,0,0,31,0,0],[16,0,0,16,0,0],[7,0,0,7,0,0],[5,0,0,5,0,0],[10,0,0,10,0,0],[24,-1,0,24,-1,0],[45,-1,0,45,-1,0],[69,-2,0,69,-2,0],[90,-3,0,90,-3,0],[104,-3,0,104,-3,0],[110,-3,0,110,-3,0],[111,-3,0,111,-3,0],[110,-3,0,110,-3,0],[105,-3,0,105,-3,0],[93,-3,0,93,-3,0],[79,-2,0,79,-2,0],[67,-2,0,67,-2,0],[61,-2,0,61,-2,0]]},"pulloverBar:barbell":{"pads":[[2,0,-0.0382,0]]},"ohpZ:barbell":{"h":[[111,2,0,111,2,0],[131,2,0,131,2,0],[146,3,0,146,3,0],[154,3,0,154,3,0],[157,3,0,157,3,0],[157,3,0,157,3,0],[156,3,0,156,3,0],[151,3,0,151,3,0],[141,3,0,141,3,0],[123,2,0,123,2,0],[97,2,0,97,2,0],[68,1,0,68,1,0],[43,1,0,43,1,0],[34,1,0,34,1,0],[48,1,0,48,1,0],[74,1,0,74,1,0],[102,2,0,102,2,0],[128,2,0,128,2,0],[146,3,0,146,3,0],[155,3,0,155,3,0],[157,3,0,157,3,0],[157,3,0,157,3,0],[157,3,0,157,3,0],[154,3,0,154,3,0],[147,2,0,147,2,0],[135,2,0,135,2,0],[118,2,0,118,2,0],[97,1,0,97,1,0],[84,1,0,84,1,0],[91,1,0,91,1,0],[111,2,0,111,2,0]]},"plankLegLift:none":{"pads":[[2,0,-0.0059,0]]},"ohpSmith:machine":{"pads":[[2,0,-0.018,0],[60,0,-0.0149,0]]},"pullupRings:none":{"b":[[-37,-3],[-59,-6],[-81,-9],[-97,-11],[-104,-12],[-106,-13],[-107,-13],[-106,-13],[-104,-13],[-97,-12],[-83,-11],[-63,-8],[-45,-6],[-40,-6],[-53,-7],[-73,-10],[-90,-11],[-103,-13],[-110,-13],[-113,-13],[-114,-13],[-113,-13],[-108,-13],[-97,-11],[-79,-8],[-57,-5],[-36,-3],[-18,-2],[-11,-1],[-18,-2],[-37,-3]]},"rowDb:dumbbell":{"h":[[62,23,-21,63,24,21],[66,29,-22,67,30,21],[69,33,-22,70,34,22],[73,36,-22,74,36,22],[79,39,-22,78,39,22],[85,42,-23,84,42,22],[89,44,-23,88,44,22],[92,44,-24,90,44,23],[93,44,-23,91,44,22],[94,44,-23,92,43,22],[94,43,-22,92,42,22],[94,41,-22,92,40,22],[94,40,-22,92,39,22],[94,39,-22,92,39,22],[94,41,-22,92,40,22],[94,43,-22,92,42,22],[94,44,-22,92,44,22],[93,45,-23,91,45,22],[92,45,-23,90,45,23],[90,45,-23,89,45,23],[88,45,-23,87,44,23],[84,42,-22,83,42,22],[78,39,-22,78,39,22],[73,36,-21,73,36,23],[69,34,-21,70,34,23],[66,30,-21,67,30,23],[63,25,-21,64,25,22],[60,19,-21,62,20,22],[58,15,-21,60,16,21],[59,17,-21,61,18,21],[62,23,-21,63,24,21]]},"sumoSquatDb:dumbbell":{"h":[[20,-19,0,20,-19,0],[20,-19,0,20,-19,0],[20,-20,0,20,-20,0],[20,-21,0,20,-21,0],[20,-22,0,20,-22,0],[19,-23,0,19,-23,0],[18,-24,0,18,-24,0],[17,-24,0,17,-24,0],[16,-24,0,16,-24,0],[15,-24,0,15,-24,0],[14,-24,0,14,-24,0],[13,-24,0,13,-24,0],[13,-24,0,13,-24,0],[13,-24,0,13,-24,0],[13,-24,0,13,-24,0],[14,-24,0,14,-24,0],[14,-24,0,14,-24,0],[15,-24,0,15,-24,0],[16,-24,0,16,-24,0],[17,-24,0,17,-24,0],[18,-23,0,18,-23,0],[19,-23,0,19,-23,0],[20,-22,0,20,-22,0],[20,-21,0,20,-21,0],[20,-20,0,20,-20,0],[20,-20,0,20,-20,0],[20,-19,0,20,-19,0],[20,-19,0,20,-19,0],[20,-18,0,20,-18,0],[20,-19,0,20,-19,0],[20,-19,0,20,-19,0]]},"gluteBridgeBarPartial:barbell":{"pads":[[2,0,-0.01,0]]},"crunchWeighted:none":{"pads":[[2,0,-0.01,0]]},"neckFlexion:none":{"pads":[[2,0,-0.01,0]]},"uprightRowKb:kettlebell":{"h":[[43,11,0,43,11,0],[43,13,0,43,13,0],[44,15,0,44,15,0],[46,17,0,46,17,0],[48,17,0,48,17,0],[48,17,0,48,17,0],[48,17,0,48,17,0],[44,15,0,44,15,0],[39,12,0,39,12,0],[32,8,0,32,8,0],[24,6,0,24,6,0],[14,3,0,14,3,0],[7,2,0,7,2,0],[7,1,0,7,1,0],[14,3,0,14,3,0],[22,5,0,22,5,0],[29,7,0,29,7,0],[35,9,0,35,9,0],[41,12,0,41,12,0],[45,15,0,45,15,0],[47,18,0,47,18,0],[47,18,0,47,18,0],[47,18,0,47,18,0],[45,18,0,45,18,0],[43,15,0,43,15,0],[43,12,0,43,12,0],[43,11,0,43,11,0],[43,11,0,43,11,0],[43,11,0,43,11,0],[43,11,0,43,11,0],[43,11,0,43,11,0]]},"incline:dumbbell":{"pads":[[2,0,0.0326,0],[3,0,-0.0427,0]]},"chestPress:cable":{"pads":[[2,0,-0.0251,0],[5,0,0.0435,0]]},"pullover:dumbbell":{"pads":[[2,0,-0.0382,0]],"h":[[-36,190,7,-36,190,7],[-86,190,8,-86,190,8],[-115,189,9,-115,189,9],[-136,188,10,-136,188,10],[-153,186,11,-153,186,11],[-167,183,11,-167,183,11],[-176,179,10,-176,179,10],[-182,173,10,-182,173,10],[-186,164,9,-186,164,9],[-188,152,6,-188,152,6],[-188,138,5,-188,138,5],[-189,123,4,-189,123,4],[-189,108,3,-189,108,3],[-189,104,3,-189,104,3],[-189,114,4,-189,114,4],[-188,130,4,-188,130,4],[-188,144,5,-188,144,5],[-186,156,6,-186,156,6],[-183,167,8,-183,167,8],[-179,174,9,-179,174,9],[-171,180,9,-171,180,9],[-161,184,10,-161,184,10],[-148,187,11,-148,187,11],[-131,189,11,-131,189,11],[-111,190,10,-111,190,10],[-83,190,8,-83,190,8],[-35,190,7,-35,190,7],[15,190,7,15,190,7],[35,190,7,35,190,7],[15,190,7,15,190,7],[-36,190,7,-36,190,7]]},"deadlift:dumbbell":{"h":[[26,-5,-63,26,-5,64],[26,-5,-64,26,-5,65],[26,-5,-64,26,-5,65],[26,-4,-64,26,-5,65],[26,-4,-63,26,-4,64],[25,-2,-59,25,-2,61],[21,1,-50,22,1,51],[17,4,-41,17,3,42],[16,6,-46,16,6,46],[19,9,-62,19,8,62],[21,10,-76,21,10,76],[22,11,-81,22,11,82],[21,11,-82,21,11,82],[20,11,-82,20,11,82],[19,11,-82,19,11,82],[20,11,-82,20,11,82],[21,11,-81,21,11,82],[21,10,-77,21,10,77],[19,9,-65,19,9,64],[16,6,-46,16,6,46],[13,4,-33,14,4,34],[16,1,-36,16,2,37],[21,-1,-47,21,0,49],[24,-2,-57,24,-2,59],[26,-3,-62,26,-3,64],[26,-4,-63,26,-4,65],[26,-5,-63,26,-5,65],[26,-5,-63,26,-5,65],[26,-5,-63,26,-5,65],[26,-5,-63,26,-5,64],[26,-5,-63,26,-5,64]]},"dbRow:dumbbell":{"pads":[[2,0,-0.0099,0]]},"seatedRow:machine":{"pads":[[5,0.0304,-0.0099,0],[6,0.0328,-0.0106,0]]},"shrug:barbell":{"h":[[135,0,0,135,0,0],[135,0,0,135,0,0],[135,0,0,135,0,0],[135,0,0,135,0,0],[135,0,0,135,0,0],[134,0,0,134,0,0],[132,0,0,132,0,0],[130,0,0,130,0,0],[127,0,0,127,0,0],[124,0,0,124,0,0],[122,0,0,122,0,0],[121,0,0,121,0,0],[121,0,0,121,0,0],[121,0,0,121,0,0],[121,0,0,121,0,0],[122,0,0,122,0,0],[124,0,0,124,0,0],[126,0,0,126,0,0],[128,0,0,128,0,0],[130,0,0,130,0,0],[132,0,0,132,0,0],[133,0,0,133,0,0],[134,0,0,134,0,0],[134,0,0,134,0,0],[134,0,0,134,0,0],[134,0,0,134,0,0],[134,0,0,134,0,0],[134,0,0,134,0,0],[134,0,0,134,0,0],[135,0,0,135,0,0],[135,0,0,135,0,0]]},"facePull:machine":{"h":[[18,1,0,18,1,0],[32,2,0,32,2,0],[51,3,0,51,3,0],[71,4,0,71,4,0],[91,5,0,91,5,0],[108,6,0,108,6,0],[123,6,0,123,6,0],[132,7,0,132,7,0],[137,7,0,137,7,0],[139,7,0,139,7,0],[140,7,0,140,7,0],[142,7,0,142,7,0],[144,8,0,144,8,0],[144,8,0,144,8,0],[144,8,0,144,8,0],[143,8,0,143,8,0],[142,7,0,142,7,0],[138,7,0,138,7,0],[132,7,0,132,7,0],[123,6,0,123,6,0],[110,6,0,110,6,0],[95,5,0,95,5,0],[77,4,0,77,4,0],[59,3,0,59,3,0],[41,2,0,41,2,0],[24,1,0,24,1,0],[13,1,0,13,1,0],[5,0,0,5,0,0],[4,0,0,4,0,0],[8,0,0,8,0,0],[18,1,0,18,1,0]]},"curl:barbell":{"h":[[97,0,0,97,0,0],[96,0,0,96,0,0],[94,0,0,94,0,0],[88,0,0,88,0,0],[78,0,0,78,0,0],[66,0,0,66,0,0],[54,0,0,54,0,0],[42,0,0,42,0,0],[30,0,0,30,0,0],[19,0,0,19,0,0],[10,0,0,10,0,0],[5,0,0,5,0,0],[2,0,0,2,0,0],[1,0,0,1,0,0],[1,0,0,1,0,0],[4,0,0,4,0,0],[8,0,0,8,0,0],[14,0,0,14,0,0],[23,0,0,23,0,0],[34,0,0,34,0,0],[46,0,0,46,0,0],[59,0,0,59,0,0],[70,0,0,70,0,0],[81,0,0,81,0,0],[89,0,0,89,0,0],[94,0,0,94,0,0],[96,0,0,96,0,0],[96,0,0,96,0,0],[96,0,0,96,0,0],[97,0,0,97,0,0],[97,0,0,97,0,0]]},"preacherCurl:barbell":{"pads":[[4,0,-0.0273,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[3,0,0,3,0,0],[11,-1,0,11,-1,0],[23,-2,0,23,-2,0],[36,-3,0,36,-3,0],[47,-4,0,47,-4,0],[53,-5,0,53,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[55,-5,0,55,-5,0],[53,-5,0,53,-5,0],[46,-4,0,46,-4,0],[35,-3,0,35,-3,0],[23,-2,0,23,-2,0],[11,-1,0,11,-1,0],[3,0,0,3,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"skullCrusher:barbell":{"pads":[[2,0,-0.0382,0]]},"pushdown:machine":{"pads":[[4,0,-0.0273,0]]},"frontSquat:dumbbell":{"h":[[20,-19,0,20,-19,0],[20,-20,0,20,-20,0],[20,-20,0,20,-20,0],[20,-21,0,20,-21,0],[20,-22,0,20,-22,0],[19,-23,0,19,-23,0],[18,-23,0,18,-23,0],[17,-24,0,17,-24,0],[16,-24,0,16,-24,0],[15,-24,0,15,-24,0],[15,-24,0,15,-24,0],[14,-24,0,14,-24,0],[14,-24,0,14,-24,0],[14,-24,0,14,-24,0],[14,-24,0,14,-24,0],[14,-24,0,14,-24,0],[15,-24,0,15,-24,0],[16,-24,0,16,-24,0],[17,-24,0,17,-24,0],[18,-23,0,18,-23,0],[18,-23,0,18,-23,0],[19,-22,0,19,-22,0],[19,-22,0,19,-22,0],[20,-21,0,20,-21,0],[20,-20,0,20,-20,0],[20,-20,0,20,-20,0],[20,-19,0,20,-19,0],[20,-19,0,20,-19,0],[20,-19,0,20,-19,0],[20,-19,0,20,-19,0],[20,-19,0,20,-19,0]]},"lunge:dumbbell":{"h":[[0,0,-19,0,0,21],[0,0,-19,0,0,21],[0,0,-19,0,0,21],[0,0,-20,0,0,21],[0,0,-22,0,0,21],[0,0,-24,0,0,21],[0,0,-29,0,0,19],[0,0,-34,0,0,14],[0,0,-38,0,0,7],[0,0,-41,0,0,2],[0,0,-48,0,0,0],[0,0,-57,0,0,0],[0,0,-66,0,0,0],[0,0,-70,0,0,0],[0,0,-71,0,0,0],[0,0,-71,0,0,0],[0,0,-71,0,0,0],[0,0,-71,0,0,0],[0,0,-70,0,0,0],[0,0,-67,0,0,0],[0,0,-59,0,0,0],[0,0,-49,0,0,0],[0,0,-42,0,0,2],[0,0,-38,0,0,7],[0,0,-34,0,0,14],[0,0,-30,0,0,19],[0,0,-25,0,0,21],[0,0,-22,0,0,21],[0,0,-20,0,0,21],[0,0,-19,0,0,21],[0,0,-19,0,0,21]]},"legCurl:machine":{"pads":[[2,0,-0.0625,0]]},"legRaise:none":{"pads":[[2,0,-0.0083,0]]},"rowErg:machine":{"pads":[[6,0.0309,-0.0164,0],[7,0.0309,-0.0164,0]]},"incline:none":{"pads":[[2,0,0.0326,0],[3,0,-0.0427,0]]},"seatedRow:none":{"pads":[[5,0.0304,-0.0099,0],[6,0.0328,-0.0106,0]]},"facePull:none":{"h":[[18,1,0,18,1,0],[32,2,0,32,2,0],[51,3,0,51,3,0],[71,4,0,71,4,0],[91,5,0,91,5,0],[108,6,0,108,6,0],[123,6,0,123,6,0],[132,7,0,132,7,0],[137,7,0,137,7,0],[139,7,0,139,7,0],[140,7,0,140,7,0],[142,7,0,142,7,0],[144,8,0,144,8,0],[144,8,0,144,8,0],[144,8,0,144,8,0],[143,8,0,143,8,0],[142,7,0,142,7,0],[138,7,0,138,7,0],[132,7,0,132,7,0],[123,6,0,123,6,0],[110,6,0,110,6,0],[95,5,0,95,5,0],[77,4,0,77,4,0],[59,3,0,59,3,0],[41,2,0,41,2,0],[24,1,0,24,1,0],[13,1,0,13,1,0],[5,0,0,5,0,0],[4,0,0,4,0,0],[8,0,0,8,0,0],[18,1,0,18,1,0]]},"dbRow:none":{"pads":[[2,0,-0.0099,0]]},"curlHammer:dumbbell":{"h":[[0,0,-86,0,0,86],[0,0,-96,0,0,96],[0,0,-102,0,0,101],[0,0,-103,0,0,103],[0,0,-101,0,0,101],[0,0,-91,0,0,91],[0,0,-69,0,0,69],[0,0,-42,0,0,42],[0,0,-20,0,0,20],[0,0,-7,0,0,7],[0,0,-1,0,0,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,-1,0,0,1],[0,0,-7,0,0,7],[0,0,-20,0,0,20],[0,0,-41,0,0,41],[0,0,-64,0,0,64],[0,0,-84,0,0,84],[0,0,-96,0,0,96],[0,0,-102,0,0,102],[0,0,-104,0,0,103],[0,0,-102,0,0,102],[0,0,-96,0,0,95],[0,0,-84,0,0,84],[0,0,-75,0,0,75],[0,0,-76,0,0,76],[0,0,-86,0,0,86]]},"ohpMachine:machine":{"pads":[[2,0,-0.018,0]]},"lateralRaiseMachine:machine":{"pads":[[2,0,-0.0088,0]]},"yRaise:dumbbell":{"h":[[66,18,-26,66,18,26],[65,17,-26,65,17,26],[62,17,-24,62,17,25],[53,14,-21,53,14,21],[36,10,-14,36,10,14],[20,5,-8,20,5,8],[8,2,-3,8,2,3],[2,1,-1,2,1,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[3,1,-1,3,1,1],[11,3,-5,11,3,5],[24,7,-10,24,7,10],[40,11,-16,40,11,16],[54,15,-21,54,15,21],[63,17,-24,63,17,24],[65,18,-25,65,18,25],[66,18,-25,66,18,25],[66,18,-25,66,18,26],[66,18,-26,66,18,26],[66,18,-26,66,18,26]]},"pendlayRow:barbell":{"h":[[2,-19,0,2,-19,0],[2,-28,0,2,-28,0],[4,-40,0,4,-40,0],[5,-55,0,5,-55,0],[6,-72,0,6,-72,0],[8,-91,0,8,-91,0],[10,-111,0,10,-111,0],[11,-130,0,11,-130,0],[13,-146,0,13,-146,0],[13,-152,0,13,-152,0],[13,-152,0,13,-152,0],[13,-151,0,13,-151,0],[13,-151,0,13,-151,0],[13,-152,0,13,-152,0],[13,-153,0,13,-153,0],[13,-153,0,13,-153,0],[13,-146,0,13,-146,0],[11,-126,0,11,-126,0],[9,-103,0,9,-103,0],[7,-81,0,7,-81,0],[5,-62,0,5,-62,0],[4,-46,0,4,-46,0],[3,-33,0,3,-33,0],[2,-22,0,2,-22,0],[1,-14,0,1,-14,0],[1,-8,0,1,-8,0],[0,-4,0,0,-4,0],[0,-3,0,0,-3,0],[1,-6,0,1,-6,0],[1,-11,0,1,-11,0],[2,-19,0,2,-19,0]]},"pulldownClose:cable":{"pads":[[2,0,-0.0345,0],[4,0,-0.0333,0],[5,0,0.0264,0],[12,0,-0.009,0]]},"hyperextWeighted:none":{"pads":[[2,0,0.028,0]]},"singleLegRdl:dumbbell":{"h":[[0,0,0,-17,21,115],[0,0,0,-17,21,114],[0,0,0,-17,21,113],[0,0,0,-17,20,113],[0,0,0,-15,19,111],[0,0,0,-11,16,105],[0,0,0,-5,12,90],[0,0,0,0,7,67],[0,0,0,2,3,41],[0,0,0,1,1,21],[0,0,0,1,0,8],[0,0,0,0,0,2],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,1,0,2],[0,0,0,3,-1,7],[0,0,0,6,-2,17],[0,0,0,12,-3,34],[0,0,0,18,-4,54],[0,0,0,22,-2,76],[0,0,0,26,5,95],[0,0,0,27,12,107],[0,0,0,28,15,113],[0,0,0,28,17,114],[0,0,0,28,17,114],[0,0,0,26,18,115],[0,0,0,14,19,115],[0,0,0,-6,20,115],[0,0,0,-16,20,115],[0,0,0,-17,21,115]]},"squatDb:dumbbell":{"h":[[-83,6,-34,-81,6,33],[-98,7,-38,-97,7,38],[-107,7,-40,-106,7,40],[-112,2,-41,-111,2,41],[-117,-8,-41,-116,-8,41],[-126,-14,-41,-125,-14,41],[-138,-14,-41,-137,-14,41],[-147,-14,-40,-146,-14,40],[-151,-13,-39,-149,-14,38],[-152,-12,-38,-150,-12,36],[-152,-10,-37,-150,-10,36],[-152,-10,-37,-151,-9,36],[-151,-10,-37,-151,-9,36],[-151,-10,-37,-151,-9,36],[-151,-10,-37,-151,-9,36],[-151,-10,-37,-151,-10,36],[-151,-11,-36,-150,-13,36],[-151,-12,-37,-150,-15,36],[-148,-13,-38,-147,-15,38],[-140,-13,-40,-139,-16,41],[-129,-13,-41,-129,-16,42],[-120,-12,-41,-120,-15,42],[-114,-7,-41,-115,-12,42],[-111,2,-41,-111,-5,42],[-106,6,-41,-107,3,41],[-99,6,-39,-99,6,40],[-86,6,-36,-86,5,36],[-68,4,-30,-68,4,30],[-57,4,-26,-56,4,26],[-65,5,-29,-63,5,27],[-83,6,-34,-81,6,33]]},"legPressHoriz:machine":{"pads":[[8,0,-0.0128,0]]},"reverseLunge:dumbbell":{"h":[[-26,-1,-15,0,0,0],[-29,-1,-16,0,0,0],[-35,-1,-19,0,0,0],[-38,-1,-21,0,0,0],[-40,-1,-22,0,0,0],[-40,-1,-22,0,0,0],[-41,0,-22,0,0,0],[-40,4,-23,0,0,0],[-40,9,-27,0,0,0],[-11,14,-34,0,0,0],[49,19,-42,0,0,0],[86,23,-49,0,0,0],[94,25,-53,0,0,0],[96,26,-54,0,0,0],[96,26,-54,0,0,0],[96,26,-54,0,0,0],[96,26,-54,0,0,0],[96,26,-54,0,0,0],[94,25,-53,0,0,0],[86,23,-49,0,0,0],[49,19,-42,0,0,0],[-11,14,-34,0,0,0],[-40,9,-27,0,0,0],[-40,4,-23,0,0,0],[-40,0,-22,0,0,0],[-40,-1,-22,0,0,0],[-40,-1,-22,0,0,0],[-38,-1,-21,0,0,0],[-35,-1,-19,0,0,0],[-29,-1,-16,0,0,0],[-26,-1,-15,0,0,0]]},"stepUp:dumbbell":{"h":[[0,0,0,-1,0,1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,-1,0,1],[0,0,0,-5,-1,3],[0,0,0,-10,-2,6],[0,0,0,-14,-2,8],[0,0,0,-15,-2,8],[0,0,0,-14,-2,8],[0,0,0,-10,-2,6],[0,0,0,-5,-1,3],[0,0,0,-1,0,1],[0,0,0,-1,0,1],[0,0,0,-4,0,3],[0,0,0,-10,-1,6],[0,0,0,-13,-1,9],[0,0,0,-14,-1,9],[0,0,0,-13,-1,9],[0,0,0,-10,-1,6],[0,0,0,-4,0,3],[0,0,0,-1,0,1],[0,0,0,0,0,0],[0,0,0,-1,0,1],[0,0,0,-5,0,3],[0,0,0,-11,-1,6],[0,0,0,-15,-1,8],[0,0,0,-15,-1,9],[0,0,0,-15,-1,8],[0,0,0,-11,-1,6],[0,0,0,-5,0,3],[0,0,0,-1,0,1]]},"abductionMachine:machine":{"pads":[[2,0,-0.011,0]]},"thruster:barbell":{"h":[[96,-16,0,96,-16,0],[83,-23,0,83,-23,0],[89,-30,0,89,-30,0],[102,-37,0,102,-37,0],[114,-43,0,114,-43,0],[120,-46,0,120,-46,0],[124,-47,0,124,-47,0],[125,-48,0,125,-48,0],[125,-48,0,125,-48,0],[125,-48,0,125,-48,0],[125,-47,0,125,-47,0],[127,-47,0,127,-47,0],[130,-47,0,130,-47,0],[136,-46,0,136,-46,0],[140,-44,0,140,-44,0],[142,-40,0,142,-40,0],[142,-34,0,142,-34,0],[142,-28,0,142,-28,0],[141,-22,0,141,-22,0],[147,-17,0,147,-17,0],[163,-13,0,163,-13,0],[179,-9,0,179,-9,0],[186,-6,0,186,-6,0],[187,-5,0,187,-5,0],[187,-5,0,187,-5,0],[185,-5,0,185,-5,0],[178,-5,0,178,-5,0],[164,-5,0,164,-5,0],[144,-8,0,144,-8,0],[119,-11,0,119,-11,0],[96,-16,0,96,-16,0]]},"machineCrunch:machine":{"pads":[[2,0,-0.0222,0]]},"vUp:none":{"pads":[[2,0,-0.0083,0]]},"pullupWide:none":{"b":[[-82,-5],[-103,-8],[-119,-10],[-126,-11],[-128,-12],[-128,-12],[-127,-12],[-122,-12],[-111,-11],[-94,-10],[-74,-8],[-54,-6],[-37,-5],[-32,-4],[-43,-5],[-62,-7],[-82,-9],[-101,-11],[-116,-12],[-125,-13],[-128,-13],[-129,-13],[-129,-13],[-128,-12],[-122,-10],[-109,-8],[-89,-5],[-65,-3],[-51,-2],[-59,-3],[-82,-5]]},"squat:kettlebell":{"h":[[-45,92,-6,-45,92,-6],[-48,97,-5,-48,97,-5],[-54,101,-5,-54,101,-5],[-64,103,-4,-64,103,-4],[-77,103,-4,-77,103,-4],[-88,103,-2,-88,103,-2],[-94,103,2,-94,103,2],[-96,103,4,-96,103,4],[-97,103,4,-97,103,4],[-97,102,4,-97,102,4],[-97,100,-2,-97,100,-2],[-96,95,-24,-96,95,-24],[-90,87,-60,-90,87,-60],[-48,78,-87,-48,78,-87],[25,75,-97,25,75,-97],[60,82,-100,60,82,-100],[61,92,-101,61,92,-101],[59,98,-102,59,98,-102],[32,101,-101,32,101,-101],[-21,101,-97,-21,101,-97],[-47,101,-79,-47,101,-79],[-47,101,-39,-47,101,-39],[-47,101,5,-47,101,5],[-47,100,20,-47,100,20],[-47,99,15,-47,99,15],[-47,95,6,-47,95,6],[-47,90,-3,-47,90,-3],[-46,86,-6,-46,86,-6],[-45,84,-6,-45,84,-6],[-44,87,-6,-44,87,-6],[-45,92,-6,-45,92,-6]]},"chestPressConverge:machine":{"pads":[[2,0,-0.0251,0],[5,0,0.0435,0]]},"lateralRaiseSeated:dumbbell":{"pads":[[2,0,-0.0135,0]]},"tatePress:dumbbell":{"pads":[[2,0,-0.0382,0]]},"torsoRotationMachine:machine":{"pads":[[2,0,-0.0139,0]]},"curlSpider:barbell":{"pads":[[2,0,-0.065,0],[5,0,-0.0348,0]],"h":[[50,-50,0,50,-50,0],[65,-65,0,65,-65,0],[82,-82,0,82,-82,0],[101,-101,0,101,-101,0],[118,-118,0,118,-118,0],[134,-134,0,134,-134,0],[151,-151,0,151,-151,0],[166,-166,0,166,-166,0],[178,-178,0,178,-178,0],[189,-189,0,189,-189,0],[195,-195,0,195,-195,0],[195,-195,0,195,-195,0],[195,-195,0,195,-195,0],[195,-195,0,195,-195,0],[195,-195,0,195,-195,0],[193,-193,0,193,-193,0],[188,-188,0,188,-188,0],[180,-180,0,180,-180,0],[170,-170,0,170,-170,0],[157,-157,0,157,-157,0],[142,-142,0,142,-142,0],[127,-127,0,127,-127,0],[111,-111,0,111,-111,0],[94,-94,0,94,-94,0],[77,-77,0,77,-77,0],[60,-60,0,60,-60,0],[44,-44,0,44,-44,0],[31,-31,0,31,-31,0],[28,-28,0,28,-28,0],[36,-36,0,36,-36,0],[50,-50,0,50,-50,0]]},"curlKb:kettlebell":{"h":[[30,8,-1,30,8,-1],[32,10,-1,32,10,-1],[35,11,-1,35,11,-1],[36,12,-1,36,12,-1],[36,12,0,36,12,0],[36,12,0,36,12,0],[34,10,0,34,10,0],[27,7,0,27,7,0],[16,3,0,16,3,0],[6,1,0,6,1,0],[1,0,0,1,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,0,0,1,0,0],[7,1,0,7,1,0],[18,3,0,18,3,0],[30,7,0,30,7,0],[36,11,0,36,11,0],[38,14,0,38,14,0],[38,15,0,38,15,0],[38,15,0,38,15,0],[37,15,-1,37,15,-1],[34,12,-1,34,12,-1],[31,9,-1,31,9,-1],[28,6,-1,28,6,-1],[28,6,-1,28,6,-1],[28,6,-1,28,6,-1],[30,8,-1,30,8,-1]]},"curlZottman:dumbbell":{"h":[[0,0,-180,0,0,180],[0,0,-181,0,0,180],[0,0,-181,0,0,181],[0,0,-179,0,0,179],[0,0,-173,0,0,173],[0,0,-159,0,0,159],[0,0,-138,0,0,137],[0,0,-109,0,0,109],[0,0,-77,0,0,77],[0,0,-47,0,0,47],[0,0,-25,0,0,25],[0,0,-10,0,0,10],[0,0,-3,0,0,3],[0,0,-1,0,0,1],[0,0,-1,0,0,1],[0,0,-3,0,0,3],[0,0,-10,0,0,10],[0,0,-25,0,0,25],[0,0,-47,0,0,47],[0,0,-78,0,0,78],[0,0,-111,0,0,111],[0,0,-140,0,0,140],[0,0,-161,0,0,161],[0,0,-174,0,0,174],[0,0,-180,0,0,179],[0,0,-181,0,0,181],[0,0,-181,0,0,181],[0,0,-180,0,0,180],[0,0,-180,0,0,180],[0,0,-180,0,0,180],[0,0,-180,0,0,180]]},"ohExtSeated:dumbbell":{"pads":[[2,0,-0.0135,0]]},"dbRowKb:kettlebell":{"pads":[[2,0,-0.0099,0]]},"frontSquatSmith:machine":{"pads":[[53,0,-0.015,0]]},"suitcaseCarry:dumbbell":{"h":[[0,0,0,-180,-15,40],[0,0,0,-180,-13,40],[0,0,0,-180,-12,40],[0,0,0,-181,-11,39],[0,0,0,-184,-11,39],[0,0,0,-185,-10,37],[0,0,0,-186,-4,33],[0,0,0,-186,9,26],[0,0,0,-186,18,18],[0,0,0,-186,21,14],[0,0,0,-185,23,17],[0,0,0,-183,25,22],[0,0,0,-180,27,25],[0,0,0,-180,29,27],[0,0,0,-181,29,27],[0,0,0,-181,29,27],[0,0,0,-181,29,23],[0,0,0,-181,28,12],[0,0,0,-181,26,2],[0,0,0,-179,23,5],[0,0,0,-173,12,10],[0,0,0,-163,-7,12],[0,0,0,-157,-16,13],[0,0,0,-155,-17,16],[0,0,0,-156,-17,21],[0,0,0,-159,-17,27],[0,0,0,-166,-17,32],[0,0,0,-173,-17,37],[0,0,0,-178,-16,39],[0,0,0,-180,-16,40],[0,0,0,-180,-15,40]]},"pullupSternum:none":{"b":[[-136,-28],[-139,-30],[-140,-33],[-141,-37],[-143,-41],[-147,-46],[-152,-51],[-158,-55],[-163,-59],[-169,-63],[-172,-66],[-172,-67],[-169,-67],[-166,-67],[-167,-67],[-168,-67],[-167,-66],[-161,-62],[-153,-57],[-148,-53],[-144,-49],[-141,-44],[-141,-39],[-140,-35],[-140,-31],[-139,-29],[-136,-27],[-129,-25],[-124,-23],[-129,-25],[-136,-28]]},"lowRowMachine:machine":{"pads":[[2,0,-0.0531,0],[4,0,-0.0107,0],[37,-0.0005,-0.0037,-0.0014]]},"hipThrustSmith:machine":{"pads":[[58,0,-0.0134,0]]},"sitUpWeighted:none":{"pads":[[2,0,-0.01,0]]},"crunchOblique:none":{"pads":[[2,0,-0.01,0]]},"heelTouch:none":{"pads":[[2,0,-0.01,0]]},"pecDeck:machine":{"pads":[[2,0,-0.0154,0]]},"highRowMachine:machine":{"pads":[[4,0,-0.0105,0]]},"legCurlSeated:machine":{"pads":[[7,0,-0.0187,0]]},"calfDbSingle:dumbbell":{"h":[[0,0,0,-53,-2,28],[0,0,0,-55,-2,28],[0,0,0,-57,-2,28],[0,0,0,-59,-2,29],[0,0,0,-59,-2,29],[0,0,0,-59,-2,29],[0,0,0,-59,-2,29],[0,0,0,-59,-2,29],[0,0,0,-59,-2,28],[0,0,0,-58,-2,28],[0,0,0,-58,-2,28],[0,0,0,-58,-2,28],[0,0,0,-57,-2,28],[0,0,0,-57,-2,28],[0,0,0,-58,-2,28],[0,0,0,-58,-2,28],[0,0,0,-58,-2,28],[0,0,0,-59,-2,28],[0,0,0,-59,-2,28],[0,0,0,-59,-2,28],[0,0,0,-59,-2,28],[0,0,0,-59,-2,29],[0,0,0,-59,-2,29],[0,0,0,-58,-2,29],[0,0,0,-57,-2,28],[0,0,0,-55,-2,28],[0,0,0,-54,-2,28],[0,0,0,-52,-2,28],[0,0,0,-51,-2,28],[0,0,0,-52,-2,28],[0,0,0,-53,-2,28]]},"backExtMachine:machine":{"pads":[[2,0,-0.0197,0]]},"kbHalo:kettlebell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[1,1,1,1,1,1],[4,4,8,4,4,8],[8,10,19,8,10,19],[11,16,28,11,16,28],[11,18,32,11,18,32],[10,18,32,10,18,32],[5,18,32,5,18,32],[-2,16,29,-2,16,29],[-4,11,20,-4,11,20],[-2,5,9,-2,5,9],[0,1,2,0,1,2],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,1,-2,0,1,-2],[-2,5,-9,-2,5,-9],[-5,12,-21,-5,12,-21],[-2,17,-29,-2,17,-29],[5,19,-32,5,19,-32],[11,19,-32,11,19,-32],[12,19,-32,12,19,-32],[11,16,-28,11,16,-28],[8,11,-19,8,11,-19],[4,4,-8,4,4,-8],[1,1,-1,1,1,-1],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"pulldown:machine":{"pads":[[2,0,-0.0321,0],[4,0,-0.0333,0],[5,0,0.0051,0]]},"pulldown:cable":{"pads":[[2,0,-0.0321,0],[4,0,-0.0333,0],[5,0,0.0051,0],[12,0,-0.009,0]],"h":[[62,14,0,62,14,0],[84,20,0,84,20,0],[99,25,0,99,25,0],[108,28,0,108,28,0],[110,29,0,110,29,0],[111,29,0,111,29,0],[110,29,0,110,29,0],[108,28,0,108,28,0],[101,27,0,101,27,0],[88,24,0,88,24,0],[71,20,0,71,20,0],[51,15,0,51,15,0],[35,11,0,35,11,0],[33,10,0,33,10,0],[46,14,0,46,14,0],[64,19,0,64,19,0],[80,23,0,80,23,0],[93,25,0,93,25,0],[102,27,0,102,27,0],[109,28,0,109,28,0],[111,28,0,111,28,0],[112,28,0,112,28,0],[111,28,0,111,28,0],[109,27,0,109,27,0],[102,25,0,102,25,0],[88,21,0,88,21,0],[69,15,0,69,15,0],[48,10,0,48,10,0],[35,7,0,35,7,0],[41,9,0,41,9,0],[62,14,0,62,14,0]]},"pulldownUnder:cable":{"pads":[[2,0,-0.0321,0],[4,0,-0.0333,0],[5,0,0.0051,0],[12,0,-0.009,0]],"h":[[37,10,0,37,10,0],[62,16,0,62,16,0],[84,23,0,84,23,0],[99,28,0,99,28,0],[104,30,0,104,30,0],[105,30,0,105,30,0],[105,30,0,105,30,0],[105,30,0,105,30,0],[102,30,0,102,30,0],[95,28,0,95,28,0],[80,24,0,80,24,0],[60,18,0,60,18,0],[42,13,0,42,13,0],[38,12,0,38,12,0],[51,16,0,51,16,0],[70,21,0,70,21,0],[87,26,0,87,26,0],[100,29,0,100,29,0],[108,31,0,108,31,0],[112,32,0,112,32,0],[112,32,0,112,32,0],[112,31,0,112,31,0],[108,30,0,108,30,0],[98,27,0,98,27,0],[82,22,0,82,22,0],[59,15,0,59,15,0],[36,9,0,36,9,0],[18,4,0,18,4,0],[11,3,0,11,3,0],[18,5,0,18,5,0],[37,10,0,37,10,0]]},"curlIncline:dumbbell":{"pads":[[2,0,0.0135,0],[3,0,-0.0425,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,-3,0,0,3],[0,0,-10,0,0,10],[0,0,-22,0,0,22],[0,0,-37,0,0,38],[0,0,-50,0,0,50],[0,0,-56,0,0,56],[0,0,-57,0,0,57],[0,0,-56,0,0,56],[0,0,-52,0,0,52],[0,0,-43,0,0,44],[0,0,-38,0,0,39],[0,0,-43,0,0,44],[0,0,-52,0,0,52],[0,0,-56,0,0,56],[0,0,-57,0,0,57],[0,0,-56,0,0,56],[0,0,-50,0,0,50],[0,0,-37,0,0,38],[0,0,-22,0,0,22],[0,0,-10,0,0,10],[0,0,-3,0,0,3],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"curlInclineHammer:dumbbell":{"pads":[[2,0,0.0135,0],[3,0,-0.0425,0]]},"kbClean:kettlebell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,1,0,0,1],[-1,1,5,-1,1,5],[-3,2,12,-3,2,12],[-4,3,16,-4,3,16],[-4,3,17,-4,3,17],[-4,3,16,-4,3,16],[-3,2,12,-3,2,12],[-1,1,5,-1,1,5],[0,0,1,0,0,1],[0,0,0,0,0,0]]},"rowYates:barbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,-1,0,1,-1,0],[5,-4,0,5,-4,0],[10,-9,0,10,-9,0],[16,-14,0,16,-14,0],[20,-18,0,20,-18,0],[22,-20,0,22,-20,0],[23,-20,0,23,-20,0],[23,-20,0,23,-20,0],[23,-20,0,23,-20,0],[23,-20,0,23,-20,0],[23,-20,0,23,-20,0],[22,-20,0,22,-20,0],[22,-20,0,22,-20,0],[20,-18,0,20,-18,0],[16,-14,0,16,-14,0],[11,-10,0,11,-10,0],[6,-5,0,6,-5,0],[2,-2,0,2,-2,0],[1,-1,0,1,-1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"pulloverMachine:machine":{"pads":[[2,0,-0.0165,0]]},"bandPulldown:none":{"pads":[[2,0,-0.0319,0]],"g":[[-21,23],[-22,23],[-23,24],[-25,26],[-26,27],[-28,29],[-30,30],[-32,33],[-35,35],[-38,38],[-40,40],[-42,42],[-44,44],[-45,45],[-46,46],[-46,46],[-46,47],[-46,47],[-46,46],[-46,46],[-45,45],[-44,45],[-43,44],[-42,43],[-41,42],[-40,41],[-39,40],[-39,39],[-38,38],[-37,37],[-37,37],[-37,37],[-37,37],[-36,37],[-36,36],[-36,36],[-36,36],[-36,36],[-36,36],[-36,36],[-36,36],[-36,36],[-36,36],[-36,37],[-37,37],[-37,37],[-37,37],[-37,38],[-38,38],[-39,39],[-39,39],[-40,40],[-41,41],[-42,42],[-43,43],[-43,44],[-44,45],[-45,45],[-46,46],[-46,46],[-46,47],[-47,47],[-47,47],[-47,47],[-46,47],[-46,46],[-45,46],[-44,45],[-43,43],[-42,42],[-40,40],[-38,38],[-35,36],[-32,32],[-30,30],[-28,28],[-26,27],[-24,25],[-23,24],[-22,23],[-21,22],[-20,22],[-20,21],[-19,21],[-19,20],[-19,20],[-19,20],[-19,20],[-19,21],[-20,21],[-20,22],[-21,23]]},"bandPulldownKneel:none":{"g":[[-22,23],[-23,24],[-24,25],[-26,27],[-27,28],[-29,30],[-31,32],[-34,34],[-37,37],[-40,40],[-42,42],[-44,44],[-45,46],[-46,47],[-47,47],[-48,48],[-48,48],[-48,48],[-47,48],[-47,47],[-46,47],[-46,46],[-45,45],[-44,44],[-43,43],[-42,42],[-41,41],[-40,40],[-40,40],[-39,39],[-39,39],[-39,39],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,38],[-38,39],[-39,39],[-39,39],[-39,39],[-40,40],[-40,40],[-41,41],[-42,42],[-42,43],[-43,43],[-44,44],[-45,45],[-46,46],[-46,46],[-47,47],[-47,47],[-48,48],[-48,48],[-48,48],[-48,48],[-48,48],[-47,48],[-47,47],[-46,46],[-45,45],[-44,44],[-42,42],[-40,40],[-37,37],[-34,34],[-31,32],[-29,30],[-27,28],[-25,26],[-24,25],[-23,24],[-22,23],[-21,22],[-20,22],[-20,21],[-19,21],[-19,21],[-19,21],[-19,21],[-20,21],[-20,22],[-21,22],[-22,23]]},"benchPause:barbell":{"pads":[[2,0,-0.0382,0]],"g":[[5,-7],[5,-8],[6,-8],[7,-9],[8,-10],[9,-11],[10,-12],[11,-13],[13,-14],[15,-16],[17,-18],[18,-18],[17,-17],[16,-16],[16,-15],[15,-14],[14,-14],[13,-13],[12,-12],[11,-11],[11,-10],[10,-10],[9,-9],[9,-8],[8,-8],[7,-7],[7,-7],[6,-6],[6,-6],[5,-5],[5,-5],[4,-4],[4,-4],[3,-3],[3,-3],[3,-2],[2,-2],[2,-2],[2,-2],[2,-2],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[2,-2],[2,-2],[2,-2],[2,-2],[3,-3],[3,-3],[4,-4],[4,-4],[5,-5],[5,-5],[6,-6],[7,-6],[7,-7],[8,-8],[9,-8],[9,-9],[10,-10],[11,-11],[12,-12],[13,-12],[13,-13],[14,-14],[15,-15],[16,-16],[17,-17],[16,-17],[15,-17],[13,-15],[11,-13],[10,-12],[9,-11],[8,-10],[7,-9],[6,-9],[5,-8],[5,-8],[5,-7],[4,-7],[4,-6],[4,-6],[4,-6],[3,-6],[3,-6],[3,-5],[3,-5],[3,-5],[3,-6],[4,-6],[4,-6],[4,-6],[4,-7],[5,-7],[5,-7]]},"cableFlySeated:cable":{"pads":[[2,0,-0.0122,0]],"g":[[32,-31],[32,-31],[32,-32],[32,-32],[32,-32],[32,-32],[32,-32],[33,-33],[33,-33],[33,-33],[34,-34],[35,-34],[35,-35],[35,-35],[36,-36],[36,-36],[37,-37],[38,-39],[40,-40],[41,-41],[43,-42],[44,-44],[46,-46],[48,-48],[50,-50],[51,-51],[51,-51],[50,-50],[48,-48],[47,-47],[46,-46],[44,-45],[44,-44],[43,-43],[42,-43],[42,-42],[42,-42],[42,-42],[42,-42],[42,-42],[42,-42],[42,-42],[43,-43],[43,-43],[44,-44],[45,-45],[46,-46],[48,-48],[49,-49],[50,-51],[52,-52],[52,-52],[52,-51],[50,-50],[48,-48],[46,-46],[44,-44],[43,-43],[42,-42],[41,-41],[39,-40],[37,-38],[36,-37],[35,-36],[35,-36],[35,-35],[35,-35],[35,-35],[35,-35],[34,-34],[34,-34],[33,-33],[33,-33],[33,-33],[32,-32],[32,-32],[32,-32],[32,-32],[32,-32],[32,-32],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31],[32,-31]]},"chestPressIncline:machine":{"pads":[[2,0,-0.0251,0],[5,0,0.0397,0]],"g":[[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[2,-2],[2,-2],[3,-3],[3,-3],[4,-4],[5,-5],[6,-6],[7,-7],[8,-8],[9,-9],[10,-10],[12,-11],[13,-13],[14,-14],[15,-15],[16,-16],[17,-17],[18,-18],[17,-18],[14,-16],[11,-13],[9,-11],[7,-9],[6,-7],[5,-6],[4,-5],[3,-4],[2,-3],[2,-3],[2,-2],[1,-2],[1,-2],[1,-2],[1,-1],[1,-1],[1,-2],[1,-2],[2,-2],[2,-2],[2,-3],[3,-3],[4,-4],[4,-5],[6,-6],[7,-8],[9,-9],[11,-12],[13,-14],[16,-17],[18,-19],[18,-19],[18,-18],[17,-17],[16,-16],[15,-15],[14,-14],[13,-13],[12,-12],[11,-11],[10,-10],[9,-9],[8,-8],[7,-7],[6,-6],[6,-5],[5,-5],[4,-4],[3,-3],[3,-3],[2,-2],[2,-2],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[1,-1]]},"clamshell:none":{"pads":[[2,0,-0.01,0]]},"curlCross:dumbbell":{"h":[[0,0,-86,0,0,102],[0,0,-63,0,0,117],[0,0,-43,0,0,125],[0,0,-25,0,0,126],[0,0,-12,0,0,125],[0,0,-5,0,0,117],[0,0,-1,0,0,101],[0,0,0,0,0,93],[0,0,0,0,0,105],[0,0,-2,0,0,123],[0,0,-8,0,0,131],[0,0,-21,0,0,133],[0,0,-43,0,0,131],[0,0,-68,0,0,124],[0,0,-89,0,0,107],[0,0,-100,0,0,85],[0,0,-104,0,0,63],[0,0,-105,0,0,43],[0,0,-104,0,0,25],[0,0,-102,0,0,12],[0,0,-95,0,0,5],[0,0,-86,0,0,1],[0,0,-88,0,0,0],[0,0,-105,0,0,1],[0,0,-123,0,0,4],[0,0,-131,0,0,11],[0,0,-133,0,0,24],[0,0,-131,0,0,41],[0,0,-124,0,0,61],[0,0,-107,0,0,82],[0,0,-86,0,0,102]],"g":[[15,-14],[14,-15],[13,-16],[12,-18],[12,-19],[11,-22],[10,-23],[9,-24],[9,-23],[8,-21],[8,-20],[7,-19],[7,-19],[7,-19],[6,-19],[6,-20],[6,-21],[6,-21],[6,-21],[6,-21],[6,-20],[6,-20],[6,-19],[6,-19],[6,-18],[6,-18],[6,-18],[6,-18],[6,-18],[6,-18],[6,-19],[6,-19],[6,-20],[6,-20],[6,-20],[6,-21],[6,-21],[7,-21],[7,-21],[7,-20],[7,-19],[8,-18],[8,-17],[9,-16],[9,-16],[10,-16],[11,-17],[12,-18],[13,-19],[14,-21],[15,-21],[16,-21],[17,-20],[19,-18],[20,-17],[21,-15],[22,-14],[24,-13],[25,-12],[26,-12],[28,-11],[29,-11],[30,-11],[32,-10],[33,-10],[34,-10],[33,-10],[32,-10],[30,-10],[28,-10],[27,-10],[26,-10],[25,-10],[25,-10],[25,-10],[25,-10],[25,-10],[25,-10],[24,-10],[24,-10],[23,-10],[22,-10],[21,-10],[20,-10],[19,-10],[19,-10],[18,-10],[18,-10],[18,-10],[18,-10],[18,-10],[19,-10],[19,-10],[20,-10],[20,-10],[20,-10],[21,-10],[21,-10],[21,-10],[20,-10],[19,-10],[18,-10],[17,-10],[16,-10],[16,-10],[16,-10],[16,-10],[17,-10],[19,-10],[20,-10],[21,-10],[22,-10],[22,-10],[21,-10],[20,-10],[19,-11],[19,-11],[18,-11],[17,-12],[16,-12],[15,-13],[15,-14]]},"curlDrag:barbell":{"h":[[82,0,0,82,0,0],[82,0,0,82,0,0],[81,0,0,81,0,0],[79,0,0,79,0,0],[74,0,0,74,0,0],[67,0,0,67,0,0],[61,0,0,61,0,0],[56,0,0,56,0,0],[52,0,0,52,0,0],[50,0,0,50,0,0],[49,0,0,49,0,0],[48,0,0,48,0,0],[47,0,0,47,0,0],[47,0,0,47,0,0],[48,0,0,48,0,0],[50,0,0,50,0,0],[51,0,0,51,0,0],[51,0,0,51,0,0],[53,0,0,53,0,0],[55,0,0,55,0,0],[60,0,0,60,0,0],[66,0,0,66,0,0],[71,0,0,71,0,0],[77,0,0,77,0,0],[80,0,0,80,0,0],[81,0,0,81,0,0],[81,0,0,81,0,0],[81,0,0,81,0,0],[81,0,0,81,0,0],[82,0,0,82,0,0],[82,0,0,82,0,0]],"g":[[-3,4],[-2,3],[-2,2],[-1,1],[0,0],[2,-1],[3,-3],[5,-5],[7,-7],[10,-10],[13,-13],[16,-16],[18,-18],[20,-20],[21,-22],[22,-23],[23,-23],[23,-24],[24,-24],[24,-24],[24,-24],[24,-24],[24,-24],[23,-23],[23,-23],[23,-23],[22,-22],[22,-22],[22,-22],[22,-22],[21,-22],[21,-22],[21,-21],[21,-21],[21,-21],[21,-21],[21,-22],[21,-22],[21,-22],[21,-22],[21,-22],[21,-21],[21,-21],[21,-21],[21,-21],[21,-21],[21,-22],[22,-22],[22,-22],[22,-22],[22,-22],[23,-23],[23,-23],[23,-23],[24,-24],[24,-24],[24,-24],[24,-24],[24,-25],[24,-24],[24,-24],[24,-24],[23,-24],[23,-23],[22,-23],[22,-22],[20,-21],[19,-19],[17,-18],[14,-15],[10,-12],[8,-9],[5,-6],[3,-4],[2,-2],[1,-1],[-1,0],[-1,2],[-2,2],[-3,3],[-3,4],[-4,4],[-4,5],[-4,5],[-4,5],[-4,5],[-4,5],[-4,5],[-4,5],[-4,5],[-3,4],[-3,4]]},"dbSnatch:dumbbell":{"h":[[0,0,0,79,10,-18],[0,0,0,104,15,-23],[0,0,0,126,19,-31],[0,0,0,136,21,-35],[0,0,0,138,22,-35],[0,0,0,136,21,-35],[0,0,0,126,19,-31],[0,0,0,104,15,-23],[0,0,0,74,10,-14],[0,0,0,45,6,-7],[0,0,0,22,3,-3],[0,0,0,9,1,-1],[0,0,0,4,2,1],[0,0,0,5,3,2],[0,0,0,8,6,4],[0,0,0,11,8,5],[0,0,0,13,9,6],[0,0,0,16,9,6],[0,0,0,21,9,7],[0,0,0,32,9,3],[0,0,0,48,9,-8],[0,0,0,66,9,-21],[0,0,0,81,10,-29],[0,0,0,90,10,-34],[0,0,0,93,10,-35],[0,0,0,93,10,-35],[0,0,0,92,9,-35],[0,0,0,89,9,-33],[0,0,0,79,7,-29],[0,0,0,70,7,-22],[0,0,0,79,10,-18]],"g":[[0,-8],[0,-9],[0,-9],[0,-10],[0,-11],[0,-13],[0,-14],[0,-17],[0,-19],[0,-22],[0,-26],[1,-30],[1,-35],[1,-41],[1,-48],[1,-56],[1,-57],[1,-51],[1,-39],[1,-20],[1,-2],[1,12],[1,21],[1,25],[1,26],[1,25],[1,24],[1,24],[1,24],[1,23],[1,23],[1,23],[1,23],[1,23],[1,23],[1,24],[1,24],[1,24],[1,24],[1,24],[1,24],[1,21],[1,14],[1,1],[1,-18],[1,-35],[1,-45],[1,-48],[1,-47],[1,-42],[1,-36],[1,-31],[1,-27],[1,-23],[1,-20],[1,-17],[0,-15],[0,-13],[0,-12],[0,-11],[0,-10],[0,-9],[0,-8],[0,-8],[0,-7],[0,-7],[0,-7],[0,-7],[0,-7],[0,-8],[0,-8]]},"kbSnatch:kettlebell":{"g":[[0,-7],[0,-7],[0,-8],[0,-8],[0,-9],[0,-10],[0,-11],[0,-12],[0,-13],[0,-15],[0,-17],[1,-19],[1,-22],[1,-25],[1,-29],[1,-32],[1,-34],[1,-34],[1,-30],[1,-20],[1,-7],[1,8],[1,20],[1,26],[1,26],[1,25],[1,24],[1,24],[1,23],[1,23],[1,23],[1,23],[1,23],[1,23],[1,23],[1,23],[1,24],[1,24],[1,25],[1,26],[1,25],[1,19],[1,8],[1,-7],[1,-21],[1,-30],[1,-35],[1,-36],[1,-34],[1,-30],[1,-25],[1,-22],[1,-19],[1,-17],[1,-15],[1,-13],[0,-12],[0,-11],[0,-10],[0,-9],[0,-8],[0,-8],[0,-7],[0,-7],[0,-7],[0,-6],[0,-6],[0,-6],[0,-6],[0,-7],[0,-7]]},"manMaker:dumbbell":{"h":[[-45,12,-35,-44,12,34],[-36,10,-27,-35,11,27],[-25,8,-18,-25,8,18],[-14,5,-10,-14,5,10],[-7,2,-4,-7,3,4],[-2,1,-2,-2,1,2],[0,1,-1,0,1,1],[1,2,-2,1,2,2],[2,6,-5,2,6,5],[0,11,-11,0,11,11],[-8,18,-18,-8,19,19],[-18,27,-26,-19,28,26],[-28,34,-31,-29,35,32],[-37,38,-34,-39,39,35],[-43,40,-35,-45,41,36],[-45,40,-35,-47,41,36],[-46,40,-35,-47,41,36],[-45,38,-34,-47,39,35],[-45,34,-33,-47,35,34],[-44,27,-30,-46,28,31],[-44,18,-27,-45,19,27],[-50,12,-26,-50,13,25],[-59,11,-29,-59,12,28],[-64,12,-33,-64,13,32],[-66,13,-37,-66,13,37],[-66,13,-41,-66,13,40],[-66,13,-43,-66,13,42],[-65,13,-43,-65,13,43],[-60,13,-43,-60,13,42],[-53,12,-40,-52,13,40],[-45,12,-35,-44,12,34]],"g":[[5,-5],[6,-6],[7,-7],[8,-8],[8,-8],[8,-8],[9,-9],[9,-9],[9,-10],[10,-10],[10,-10],[11,-11],[11,-11],[11,-11],[11,-11],[10,-10],[10,-10],[9,-9],[9,-9],[8,-8],[8,-8],[7,-7],[7,-7],[6,-7],[5,-7],[4,-7],[4,-8],[4,-9],[3,-11],[3,-14],[3,-16],[3,-20],[3,-23],[3,-26],[3,-29],[3,-31],[3,-32],[3,-31],[3,-29],[3,-26],[3,-23],[3,-20],[4,-16],[4,-13],[4,-11],[5,-9],[5,-7],[6,-6],[8,-5],[9,-5],[12,-4],[14,-4],[17,-4],[21,-3],[24,-3],[27,-3],[30,-3],[32,-4],[32,-4],[30,-4],[28,-4],[25,-5],[21,-5],[18,-5],[15,-5],[13,-5],[10,-6],[9,-6],[7,-5],[6,-5],[5,-5],[4,-4],[3,-3],[2,-2],[2,-2],[1,-1],[0,0],[-1,1],[-2,2],[-3,3],[-4,3],[-4,4],[-4,4],[-5,4],[-4,4],[-3,3],[-2,2],[0,0],[1,-2],[3,-3],[4,-4],[5,-5],[6,-6],[7,-7],[8,-8],[9,-9],[10,-10],[12,-12],[13,-13],[13,-14],[14,-14],[15,-15],[16,-16],[16,-16],[15,-15],[12,-12],[9,-8],[4,-3],[-1,2],[-6,6],[-9,9],[-11,12],[-12,13],[-13,13],[-13,13],[-13,13],[-12,13],[-12,12],[-12,12],[-12,12],[-13,13],[-14,14],[-15,15],[-18,18],[-22,22],[-27,27],[-32,32],[-38,38],[-44,44],[-49,49],[-53,52],[-55,55],[-56,56],[-56,56],[-54,54],[-52,52],[-49,49],[-48,47],[-47,46],[-46,45],[-45,44],[-44,44],[-43,43],[-43,42],[-42,42],[-42,41],[-39,39],[-33,33],[-24,24],[-11,11],[5,-5],[26,-26],[44,-44],[50,-49],[46,-46],[38,-38],[32,-31],[26,-25],[21,-19],[16,-15],[12,-11],[9,-8],[7,-6],[5,-4],[3,-3],[1,-1],[1,0],[0,0],[0,0],[0,0],[1,0],[1,-1],[1,-1],[2,-2],[2,-2],[2,-2],[3,-3],[3,-3],[4,-4],[5,-5],[5,-5]]},"pullup:none":{"b":[[-53,-4],[-77,-7],[-100,-10],[-118,-12],[-127,-13],[-128,-14],[-127,-14],[-122,-13],[-112,-13],[-95,-11],[-76,-9],[-57,-7],[-41,-6],[-39,-5],[-52,-7],[-70,-9],[-88,-11],[-103,-12],[-115,-13],[-123,-13],[-127,-13],[-128,-13],[-126,-13],[-118,-12],[-101,-10],[-79,-7],[-55,-4],[-33,-2],[-23,-1],[-31,-2],[-53,-4]],"g":[[-22,22],[-22,22],[-23,23],[-24,24],[-25,25],[-27,27],[-29,29],[-32,32],[-35,35],[-38,38],[-39,39],[-39,39],[-39,39],[-39,39],[-38,38],[-38,38],[-37,37],[-36,36],[-35,35],[-34,34],[-33,33],[-32,32],[-31,31],[-30,30],[-30,30],[-29,29],[-29,29],[-29,29],[-29,29],[-29,29],[-30,30],[-31,31],[-31,31],[-32,32],[-33,33],[-33,34],[-34,34],[-34,34],[-35,35],[-35,35],[-34,34],[-34,34],[-33,33],[-33,33],[-32,32],[-31,31],[-31,31],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,31],[-31,31],[-31,32],[-32,32],[-33,33],[-34,34],[-34,35],[-35,35],[-36,36],[-37,37],[-38,38],[-38,38],[-39,39],[-39,39],[-40,40],[-40,40],[-40,40],[-41,41],[-40,40],[-39,39],[-36,36],[-32,32],[-29,29],[-27,27],[-25,25],[-24,23],[-23,23],[-23,22],[-23,22],[-23,23],[-24,23],[-24,24],[-25,24],[-24,24],[-24,23],[-23,22],[-22,22],[-22,22],[-22,22]]},"pullupAssisted:machine":{"b":[[-53,-4],[-77,-7],[-100,-10],[-118,-12],[-127,-13],[-128,-14],[-127,-14],[-122,-13],[-112,-13],[-95,-11],[-76,-9],[-57,-7],[-41,-6],[-39,-5],[-52,-7],[-70,-9],[-88,-11],[-103,-12],[-115,-13],[-123,-13],[-127,-13],[-128,-13],[-126,-13],[-118,-12],[-101,-10],[-79,-7],[-55,-4],[-33,-2],[-23,-1],[-31,-2],[-53,-4]],"g":[[-22,22],[-22,22],[-23,23],[-24,24],[-25,25],[-27,27],[-29,29],[-32,32],[-35,35],[-38,38],[-39,39],[-39,39],[-39,39],[-39,39],[-38,38],[-38,38],[-37,37],[-36,36],[-35,35],[-34,34],[-33,33],[-32,32],[-31,31],[-30,30],[-30,30],[-29,29],[-29,29],[-29,29],[-29,29],[-29,29],[-30,30],[-31,31],[-31,31],[-32,32],[-33,33],[-33,34],[-34,34],[-34,34],[-35,35],[-35,35],[-34,34],[-34,34],[-33,33],[-33,33],[-32,32],[-31,31],[-31,31],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,31],[-31,31],[-31,32],[-32,32],[-33,33],[-34,34],[-34,35],[-35,35],[-36,36],[-37,37],[-38,38],[-38,38],[-39,39],[-39,39],[-40,40],[-40,40],[-40,40],[-41,41],[-40,40],[-39,39],[-36,36],[-32,32],[-29,29],[-27,27],[-25,25],[-24,23],[-23,23],[-23,22],[-23,22],[-23,23],[-24,23],[-24,24],[-25,24],[-24,24],[-24,23],[-23,22],[-22,22],[-22,22],[-22,22]]},"pullupWeighted:none":{"b":[[-53,-4],[-77,-7],[-100,-10],[-118,-12],[-127,-13],[-128,-14],[-127,-14],[-122,-13],[-112,-13],[-95,-11],[-76,-9],[-57,-7],[-41,-6],[-39,-5],[-52,-7],[-70,-9],[-88,-11],[-103,-12],[-115,-13],[-123,-13],[-127,-13],[-128,-13],[-126,-13],[-118,-12],[-101,-10],[-79,-7],[-55,-4],[-33,-2],[-23,-1],[-31,-2],[-53,-4]],"g":[[-22,22],[-22,22],[-23,23],[-24,24],[-25,25],[-27,27],[-29,29],[-32,32],[-35,35],[-38,38],[-39,39],[-39,39],[-39,39],[-39,39],[-38,38],[-38,38],[-37,37],[-36,36],[-35,35],[-34,34],[-33,33],[-32,32],[-31,31],[-30,30],[-30,30],[-29,29],[-29,29],[-29,29],[-29,29],[-29,29],[-30,30],[-31,31],[-31,31],[-32,32],[-33,33],[-33,34],[-34,34],[-34,34],[-35,35],[-35,35],[-34,34],[-34,34],[-33,33],[-33,33],[-32,32],[-31,31],[-31,31],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,31],[-31,31],[-31,32],[-32,32],[-33,33],[-34,34],[-34,35],[-35,35],[-36,36],[-37,37],[-38,38],[-38,38],[-39,39],[-39,39],[-40,40],[-40,40],[-40,40],[-41,41],[-40,40],[-39,39],[-36,36],[-32,32],[-29,29],[-27,27],[-25,25],[-24,23],[-23,23],[-23,22],[-23,22],[-23,23],[-24,23],[-24,24],[-25,24],[-24,24],[-24,23],[-23,22],[-22,22],[-22,22],[-22,22]]},"sideBendDb:dumbbell":{"h":[[0,0,0,-142,7,43],[0,0,0,-140,6,44],[0,0,0,-134,6,44],[0,0,0,-127,4,44],[0,0,0,-119,2,43],[0,0,0,-108,-1,41],[0,0,0,-91,-2,36],[0,0,0,-68,-2,28],[0,0,0,-44,-2,19],[0,0,0,-24,-1,11],[0,0,0,-11,-1,6],[0,0,0,-4,0,2],[0,0,0,-1,0,1],[0,0,0,0,0,0],[0,0,0,-1,0,1],[0,0,0,-4,0,2],[0,0,0,-10,-1,6],[0,0,0,-22,-1,11],[0,0,0,-39,-1,18],[0,0,0,-60,-2,26],[0,0,0,-81,-2,33],[0,0,0,-100,-1,39],[0,0,0,-113,2,42],[0,0,0,-121,4,43],[0,0,0,-128,5,44],[0,0,0,-135,6,44],[0,0,0,-140,6,43],[0,0,0,-142,7,42],[0,0,0,-143,7,42],[0,0,0,-143,7,42],[0,0,0,-142,7,43]],"g":[[68,1],[68,1],[67,0],[67,0],[67,-1],[67,-2],[66,-3],[66,-3],[65,-4],[64,-5],[63,-6],[62,-7],[61,-8],[60,-9],[58,-10],[57,-11],[55,-12],[54,-12],[52,-13],[50,-14],[48,-15],[47,-15],[45,-14],[44,-12],[43,-10],[42,-8],[41,-6],[40,-5],[40,-4],[40,-4],[39,-3],[39,-3],[39,-3],[39,-3],[39,-3],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[39,-4],[40,-4],[40,-5],[40,-6],[41,-6],[41,-7],[42,-9],[43,-10],[44,-12],[45,-14],[46,-16],[48,-18],[49,-18],[50,-17],[52,-16],[53,-15],[55,-14],[56,-13],[57,-12],[59,-11],[60,-10],[61,-9],[62,-8],[63,-7],[64,-6],[65,-5],[65,-4],[66,-3],[66,-3],[67,-2],[67,-1],[67,-1],[67,0],[67,0],[68,1],[68,1],[68,1],[68,2],[68,2],[68,2],[68,2],[68,2],[68,2],[68,2],[68,1],[68,1]]},"sideLegRaise:none":{"pads":[[2,0,-0.01,0]]},"sumoSquatKb:kettlebell":{"g":[[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[51,-54],[50,-53],[48,-53],[46,-51],[43,-49],[40,-45],[36,-42],[32,-38],[29,-34],[26,-31],[24,-27],[22,-25],[20,-23],[19,-21],[18,-19],[17,-18],[16,-17],[16,-17],[15,-16],[15,-15],[14,-15],[14,-14],[13,-14],[13,-14],[13,-13],[13,-13],[13,-13],[13,-13],[13,-12],[13,-12],[13,-12],[13,-12],[13,-12],[13,-12],[13,-12],[13,-12],[13,-13],[13,-13],[13,-13],[13,-13],[14,-14],[14,-14],[15,-15],[15,-15],[16,-16],[16,-17],[17,-18],[18,-20],[19,-22],[21,-24],[23,-27],[25,-30],[27,-33],[31,-36],[34,-40],[37,-43],[40,-47],[43,-49],[46,-52],[48,-53],[50,-54],[51,-54],[52,-54],[52,-54],[52,-54],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53],[52,-53]]},"swim:none":{"g":[[75,26],[77,19],[78,13],[78,7],[78,3],[76,0],[73,-3],[70,-5],[65,-6],[60,-8],[52,-11],[40,-14],[17,-17],[-19,-21],[-43,-24],[-55,-28],[-61,-31],[-64,-35],[-65,-39],[-66,-43],[-66,-47],[-66,-51],[-65,-55],[-62,-60],[-58,-63],[-51,-67],[-41,-71],[-31,-74],[-23,-76],[-16,-77],[-10,-78],[-5,-78],[-1,-77],[2,-75],[4,-72],[6,-68],[7,-63],[9,-57],[12,-48],[15,-32],[19,-4],[22,30],[26,48],[30,58],[33,62],[37,64],[41,65],[45,66],[49,66],[53,66],[58,64],[62,60],[65,54],[69,46],[72,36],[75,26]]},"turkishGetUp:kettlebell":{"pads":[[2,0,-0.01,0]],"g":[[102,-45],[102,-46],[102,-46],[102,-46],[102,-46],[102,-46],[101,-46],[101,-46],[101,-46],[101,-46],[101,-46],[101,-46],[101,-46],[101,-45],[102,-45],[104,-45],[106,-44],[107,-44],[109,-44],[110,-43],[112,-43],[112,-42],[113,-42],[113,-41],[112,-41],[110,-40],[107,-40],[102,-39],[96,-38],[88,-38],[80,-37],[70,-36],[59,-36],[49,-35],[39,-35],[32,-34],[27,-34],[27,-33],[28,-33],[29,-33],[29,-33],[30,-34],[31,-34],[32,-35],[33,-36],[34,-37],[35,-38],[35,-38],[36,-39],[37,-40],[38,-41],[39,-41],[40,-42],[41,-42],[41,-42],[42,-43],[43,-43],[44,-43],[45,-42],[46,-42],[46,-42],[47,-41],[48,-40],[49,-40],[50,-38],[51,-37],[51,-36],[52,-34],[53,-32],[54,-29],[55,-27],[57,-24],[61,-21],[63,-18],[65,-14],[67,-10],[69,-6],[70,-2],[71,2],[71,5],[71,9],[71,12],[69,15],[69,17],[69,19],[70,21],[72,23],[74,24],[76,25],[78,26],[79,27],[81,27],[82,28],[82,28],[82,28],[81,28],[80,27],[79,27],[78,26],[77,26],[76,25],[75,24],[74,24],[74,23],[73,23],[73,22],[73,22],[73,22],[73,22],[73,21],[73,21],[73,21],[73,22],[73,22],[73,22],[73,22],[74,23],[74,23],[75,23],[76,24],[78,24],[79,25],[80,25],[81,25],[81,25],[81,24],[80,24],[78,23],[76,21],[73,19],[71,17],[69,15],[69,12],[70,9],[70,5],[69,1],[68,-4],[66,-9],[64,-13],[61,-17],[58,-21],[57,-24],[56,-28],[55,-30],[54,-32],[53,-34],[52,-36],[51,-37],[50,-38],[49,-38],[48,-39],[47,-39],[46,-39],[45,-39],[44,-38],[43,-38],[42,-37],[41,-36],[40,-36],[39,-35],[38,-35],[37,-35],[36,-35],[40,-36],[49,-36],[62,-37],[76,-38],[88,-38],[97,-39],[104,-40],[109,-40],[111,-41],[111,-42],[111,-42],[109,-43],[108,-43],[106,-44],[104,-44],[103,-45],[102,-45],[102,-45]]},"benchSqueeze:dumbbell":{"pads":[[2,0,-0.0382,0]],"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,1,0,1,1,0],[5,6,0,5,6,0],[12,14,-1,12,14,1],[18,20,-1,18,20,1],[21,22,-1,21,22,1],[22,23,-1,22,23,1],[22,23,-1,22,23,1],[22,23,-1,22,23,1],[22,23,-1,22,23,1],[22,23,-1,22,23,1],[22,23,-1,22,23,1],[21,22,-1,21,22,1],[18,20,-1,18,20,1],[12,13,-1,12,13,1],[5,6,0,5,6,0],[1,1,0,1,1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]},"concentrationCurl:dumbbell":{"h":[[0,0,0,0,-2,-5],[0,0,0,0,0,-1],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,-1,1],[0,0,0,1,-3,8],[0,0,0,3,-6,17],[0,0,0,4,-8,24],[0,0,0,4,-8,26],[0,0,0,4,-8,27],[0,0,0,4,-8,27],[0,0,0,4,-8,27],[0,0,0,4,-8,27],[0,0,0,4,-8,26],[0,0,0,3,-8,23],[0,0,0,2,-6,15],[0,0,0,1,-2,6],[0,0,0,0,-1,0],[0,0,0,0,-2,-5],[0,0,0,0,-3,-10],[0,0,0,0,-5,-14],[0,0,0,0,-5,-15],[0,0,0,0,-5,-14],[0,0,0,0,-3,-10],[0,0,0,0,-2,-5]]},"pullupBand:none":{"b":[[-53,-4],[-77,-7],[-100,-10],[-118,-12],[-127,-13],[-128,-14],[-127,-14],[-122,-13],[-112,-13],[-95,-11],[-76,-9],[-57,-7],[-41,-6],[-39,-5],[-52,-7],[-70,-9],[-88,-11],[-103,-12],[-115,-13],[-123,-13],[-127,-13],[-128,-13],[-126,-13],[-118,-12],[-101,-10],[-79,-7],[-55,-4],[-33,-2],[-23,-1],[-31,-2],[-53,-4]],"g":[[-22,22],[-22,22],[-23,23],[-24,24],[-25,25],[-27,27],[-29,29],[-32,32],[-35,35],[-38,38],[-39,39],[-39,39],[-39,39],[-39,39],[-38,38],[-38,38],[-37,37],[-36,36],[-35,35],[-34,34],[-33,33],[-32,32],[-31,31],[-30,30],[-30,30],[-29,29],[-29,29],[-29,29],[-29,29],[-29,29],[-30,30],[-31,31],[-31,31],[-32,32],[-33,33],[-33,34],[-34,34],[-34,34],[-35,35],[-35,35],[-34,34],[-34,34],[-33,33],[-33,33],[-32,32],[-31,31],[-31,31],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,30],[-30,31],[-31,31],[-31,32],[-32,32],[-33,33],[-34,34],[-34,35],[-35,35],[-36,36],[-37,37],[-38,38],[-38,38],[-39,39],[-39,39],[-40,40],[-40,40],[-40,40],[-41,41],[-40,40],[-39,39],[-36,36],[-32,32],[-29,29],[-27,27],[-25,25],[-24,23],[-23,23],[-23,22],[-23,22],[-23,23],[-24,23],[-24,24],[-25,24],[-24,24],[-24,23],[-23,22],[-22,22],[-22,22],[-22,22]]},"powerClean:barbell":{"h":[[1,-1,0,1,-1,0],[1,-1,0,1,-1,0],[2,-2,0,2,-2,0],[3,-4,0,3,-4,0],[6,-8,0,6,-8,0],[13,-16,0,13,-16,0],[25,-31,0,25,-31,0],[22,-16,0,22,-16,0],[11,-8,0,11,-8,0],[12,-4,0,12,-4,0],[24,-2,0,24,-2,0],[37,-3,0,37,-3,0],[40,-7,0,40,-7,0],[79,-14,0,79,-14,0],[58,-7,0,58,-7,0],[59,-3,0,59,-3,0],[59,-2,0,59,-2,0],[59,-2,0,59,-2,0],[65,-3,0,65,-3,0],[50,-5,0,50,-5,0],[31,-6,0,31,-6,0],[16,-4,0,16,-4,0],[17,-9,0,17,-9,0],[34,-18,0,34,-18,0],[41,-36,0,41,-36,0],[23,-34,0,23,-34,0],[12,-17,0,12,-17,0],[6,-8,0,6,-8,0],[3,-4,0,3,-4,0],[1,-2,0,1,-2,0],[1,-1,0,1,-1,0]],"g":[[8,-8],[9,-9],[9,-9],[10,-10],[10,-10],[11,-11],[12,-12],[13,-13],[14,-14],[15,-15],[16,-17],[18,-19],[20,-21],[23,-24],[26,-27],[29,-30],[33,-34],[37,-39],[42,-44],[48,-50],[54,-57],[61,-63],[68,-70],[75,-77],[82,-84],[87,-90],[93,-95],[97,-99],[98,-99],[96,-97],[91,-91],[80,-80],[65,-65],[47,-46],[31,-30],[21,-21],[15,-14],[7,-7],[-2,2],[-11,10],[-18,18],[-25,25],[-31,31],[-36,36],[-40,40],[-42,42],[-43,43],[-44,44],[-44,44],[-44,44],[-43,43],[-43,42],[-41,41],[-38,38],[-33,32],[-25,25],[-13,13],[1,-1],[14,-14],[26,-26],[36,-36],[43,-43],[46,-46],[45,-45],[41,-41],[35,-35],[29,-28],[23,-23],[19,-19],[19,-18],[18,-17],[18,-17],[17,-16],[16,-15],[15,-14],[15,-14],[14,-13],[13,-12],[12,-11],[11,-10],[10,-10],[9,-9],[9,-9],[9,-8],[8,-8],[8,-8],[8,-8],[8,-8],[8,-8],[8,-8],[8,-8],[8,-8]]},"hangClean:barbell":{"h":[[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[12,-5,0,12,-5,0],[6,-2,0,6,-2,0],[12,-1,0,12,-1,0],[23,-1,0,23,-1,0],[46,-2,0,46,-2,0],[25,-4,0,25,-4,0],[50,-9,0,50,-9,0],[100,-18,0,100,-18,0],[100,-11,0,100,-11,0],[59,-6,0,59,-6,0],[59,-3,0,59,-3,0],[59,-2,0,59,-2,0],[59,-3,0,59,-3,0],[69,-6,0,69,-6,0],[94,-12,0,94,-12,0],[47,-9,0,47,-9,0],[24,-6,0,24,-6,0],[12,-5,0,12,-5,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0],[24,-10,0,24,-10,0]],"g":[[29,-14],[31,-15],[34,-17],[36,-19],[40,-21],[43,-25],[47,-29],[52,-35],[59,-45],[66,-54],[73,-63],[80,-72],[86,-79],[91,-86],[95,-91],[99,-97],[99,-98],[97,-96],[92,-91],[83,-82],[69,-68],[52,-51],[36,-35],[24,-23],[18,-17],[14,-14],[10,-10],[4,-4],[-2,2],[-8,8],[-13,13],[-18,17],[-22,21],[-26,26],[-30,30],[-34,34],[-38,38],[-41,41],[-43,42],[-44,43],[-44,44],[-44,44],[-44,44],[-44,44],[-43,43],[-42,42],[-39,39],[-36,35],[-30,29],[-21,20],[-8,8],[6,-6],[22,-22],[39,-39],[55,-55],[66,-66],[72,-72],[73,-73],[69,-69],[62,-62],[52,-52],[42,-41],[32,-31],[25,-23],[24,-20],[22,-18],[21,-16],[20,-15],[20,-14],[19,-13],[18,-13],[18,-13],[17,-12],[17,-12],[17,-12],[17,-12],[17,-12],[17,-12],[17,-12],[17,-12],[17,-12],[18,-12],[18,-12],[19,-12],[20,-12],[21,-12],[21,-12],[23,-12],[24,-13],[25,-13],[27,-14],[29,-14]]},"squatClean:barbell":{"h":[[2,-2,0,2,-2,0],[2,-2,0,2,-2,0],[3,-4,0,3,-4,0],[7,-9,0,7,-9,0],[13,-18,0,13,-18,0],[26,-36,0,26,-36,0],[24,-18,0,24,-18,0],[12,-9,0,12,-9,0],[15,-4,0,15,-4,0],[30,-2,0,30,-2,0],[59,-6,0,59,-6,0],[30,-12,0,30,-12,0],[59,-24,0,59,-24,0],[119,-48,0,119,-48,0],[119,-48,0,119,-48,0],[115,-43,0,115,-43,0],[79,-23,0,79,-23,0],[56,-11,0,56,-11,0],[59,-6,0,59,-6,0],[59,-3,0,59,-3,0],[59,-2,0,59,-2,0],[74,-5,0,74,-5,0],[38,-6,0,38,-6,0],[19,-7,0,19,-7,0],[20,-14,0,20,-14,0],[39,-28,0,39,-28,0],[24,-34,0,24,-34,0],[12,-17,0,12,-17,0],[6,-9,0,6,-9,0],[3,-4,0,3,-4,0],[2,-2,0,2,-2,0]],"g":[[5,-5],[5,-6],[6,-6],[6,-7],[7,-7],[7,-8],[8,-9],[9,-10],[11,-11],[12,-13],[14,-15],[16,-17],[18,-19],[21,-22],[24,-26],[27,-30],[31,-34],[36,-39],[41,-44],[47,-50],[53,-56],[61,-64],[69,-72],[78,-81],[90,-92],[95,-96],[96,-97],[94,-94],[88,-88],[79,-78],[64,-63],[46,-45],[30,-29],[20,-19],[10,-10],[-1,1],[-14,13],[-26,26],[-37,37],[-44,44],[-48,47],[-50,50],[-51,51],[-51,51],[-52,51],[-51,51],[-51,51],[-51,50],[-50,50],[-49,49],[-48,48],[-47,47],[-47,46],[-46,46],[-46,45],[-45,45],[-45,45],[-45,44],[-44,44],[-44,43],[-42,42],[-40,40],[-37,36],[-30,30],[-21,21],[-8,8],[4,-4],[12,-12],[18,-18],[23,-23],[26,-26],[26,-27],[25,-25],[22,-23],[19,-21],[17,-19],[15,-16],[13,-15],[12,-13],[10,-11],[9,-10],[8,-9],[7,-8],[7,-7],[6,-7],[6,-6],[5,-6],[5,-5],[5,-5],[5,-5],[5,-5],[5,-5]]},"cleanJerk:barbell":{"h":[[12,-14,0,12,-14,0],[6,-8,0,6,-8,0],[9,-17,0,9,-17,0],[17,-33,0,17,-33,0],[19,-21,0,19,-21,0],[38,-20,0,38,-20,0],[19,-10,0,19,-10,0],[26,-5,0,26,-5,0],[45,-2,0,45,-2,0],[23,-3,0,23,-3,0],[36,-6,0,36,-6,0],[57,-4,0,57,-4,0],[59,-2,0,59,-2,0],[57,-2,0,57,-2,0],[101,-3,0,101,-3,0],[50,-2,0,50,-2,0],[25,-1,0,25,-1,0],[12,0,0,12,0,0],[6,-1,0,6,-1,0],[8,-1,0,8,-1,0],[15,-3,0,15,-3,0],[30,-5,0,30,-5,0],[60,-10,0,60,-10,0],[120,-21,0,120,-21,0],[60,-10,0,60,-10,0],[62,-5,0,62,-5,0],[35,-4,0,35,-4,0],[18,-7,0,18,-7,0],[17,-14,0,17,-14,0],[24,-28,0,24,-28,0],[12,-14,0,12,-14,0]],"g":[[12,-13],[11,-11],[9,-10],[9,-9],[8,-8],[7,-8],[7,-7],[6,-7],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-7],[7,-7],[7,-8],[8,-9],[9,-10],[9,-11],[11,-12],[12,-13],[13,-15],[15,-17],[17,-20],[20,-23],[22,-26],[26,-30],[29,-34],[34,-38],[38,-43],[43,-48],[49,-54],[56,-60],[63,-67],[72,-75],[81,-85],[93,-95],[99,-100],[102,-102],[103,-103],[102,-102],[100,-100],[97,-97],[91,-91],[84,-84],[73,-73],[60,-59],[46,-45],[33,-31],[23,-22],[17,-16],[15,-14],[14,-13],[13,-12],[11,-11],[8,-8],[3,-3],[-3,3],[-10,9],[-16,16],[-22,21],[-27,26],[-31,31],[-35,35],[-39,38],[-41,41],[-43,43],[-44,44],[-44,44],[-45,44],[-45,44],[-45,45],[-45,45],[-45,45],[-45,45],[-45,45],[-45,45],[-45,44],[-45,44],[-44,44],[-44,44],[-43,43],[-41,41],[-38,37],[-34,34],[-32,32],[-30,30],[-30,30],[-30,30],[-31,31],[-33,33],[-35,35],[-37,37],[-40,40],[-42,42],[-43,43],[-42,42],[-38,37],[-34,33],[-31,30],[-29,27],[-26,24],[-24,22],[-22,20],[-21,18],[-19,17],[-18,16],[-17,14],[-16,13],[-15,13],[-14,12],[-14,12],[-13,11],[-13,11],[-13,11],[-12,11],[-12,11],[-13,11],[-13,11],[-13,12],[-14,12],[-14,13],[-15,14],[-16,15],[-17,16],[-18,17],[-20,19],[-22,21],[-24,23],[-27,26],[-30,30],[-34,34],[-37,37],[-37,36],[-34,34],[-30,30],[-25,24],[-19,19],[-15,14],[-11,11],[-9,8],[-7,6],[-5,5],[-4,3],[-3,3],[-4,3],[-2,2],[0,-1],[4,-5],[9,-10],[16,-16],[24,-24],[35,-35],[42,-43],[44,-44],[39,-40],[39,-39],[41,-41],[45,-45],[49,-49],[53,-53],[56,-56],[59,-59],[60,-60],[61,-61],[60,-61],[58,-59],[56,-57],[51,-52],[44,-46],[39,-41],[34,-36],[30,-32],[26,-28],[23,-24],[20,-21],[17,-18],[15,-16],[13,-14],[12,-13]]},"cleanPress:barbell":{"h":[[7,-13,0,7,-13,0],[4,-8,0,4,-8,0],[8,-15,0,8,-15,0],[16,-30,0,16,-30,0],[30,-52,0,30,-52,0],[49,-36,0,49,-36,0],[25,-18,0,25,-18,0],[13,-9,0,13,-9,0],[27,-4,0,27,-4,0],[50,-2,0,50,-2,0],[25,-2,0,25,-2,0],[45,-5,0,45,-5,0],[90,-10,0,90,-10,0],[63,-5,0,63,-5,0],[127,-3,0,127,-3,0],[145,-2,0,145,-2,0],[73,-1,0,73,-1,0],[36,0,0,36,0,0],[27,0,0,27,0,0],[55,0,0,55,0,0],[109,-1,0,109,-1,0],[144,-2,0,144,-2,0],[109,-4,0,109,-4,0],[77,-2,0,77,-2,0],[39,-2,0,39,-2,0],[30,-4,0,30,-4,0],[15,-3,0,15,-3,0],[16,-7,0,16,-7,0],[8,-13,0,8,-13,0],[14,-26,0,14,-26,0],[7,-13,0,7,-13,0]],"g":[[15,-14],[15,-14],[15,-14],[14,-13],[14,-13],[14,-13],[14,-13],[14,-13],[14,-13],[14,-14],[14,-14],[15,-14],[15,-14],[15,-15],[16,-15],[16,-16],[17,-16],[17,-17],[18,-18],[19,-19],[20,-20],[21,-21],[23,-23],[24,-24],[26,-27],[29,-29],[31,-32],[35,-35],[38,-39],[42,-43],[46,-48],[51,-53],[57,-59],[62,-65],[69,-71],[75,-77],[82,-83],[88,-89],[93,-94],[98,-98],[101,-101],[104,-104],[106,-106],[106,-106],[106,-106],[105,-105],[104,-104],[102,-102],[99,-99],[95,-95],[91,-90],[84,-84],[75,-75],[65,-64],[54,-53],[42,-41],[31,-29],[22,-20],[16,-15],[14,-14],[13,-13],[13,-13],[11,-11],[8,-9],[5,-5],[0,0],[-5,5],[-10,10],[-15,15],[-19,19],[-22,22],[-26,26],[-30,29],[-34,33],[-38,37],[-41,41],[-43,42],[-43,43],[-44,44],[-44,43],[-43,42],[-41,41],[-38,38],[-35,35],[-33,33],[-31,31],[-30,30],[-30,30],[-30,30],[-31,30],[-32,31],[-33,33],[-35,35],[-37,37],[-39,39],[-42,42],[-45,45],[-47,47],[-49,50],[-51,51],[-52,53],[-53,54],[-54,55],[-55,55],[-55,56],[-55,56],[-55,56],[-55,56],[-55,55],[-55,55],[-54,54],[-53,53],[-52,52],[-50,50],[-48,48],[-46,46],[-44,44],[-42,42],[-40,40],[-38,38],[-36,36],[-35,35],[-33,33],[-33,33],[-32,32],[-31,31],[-31,31],[-31,31],[-32,32],[-33,33],[-34,34],[-36,36],[-38,37],[-38,38],[-37,36],[-32,32],[-26,26],[-17,17],[-7,7],[3,-3],[11,-11],[19,-19],[24,-24],[26,-26],[27,-27],[29,-29],[30,-30],[32,-32],[34,-34],[36,-36],[39,-39],[42,-42],[44,-44],[47,-47],[50,-50],[53,-53],[54,-55],[55,-55],[55,-55],[54,-54],[53,-52],[50,-50],[47,-45],[41,-38],[38,-35],[35,-32],[32,-29],[29,-27],[27,-25],[25,-23],[23,-21],[22,-20],[20,-19],[19,-18],[18,-17],[18,-16],[17,-16],[16,-15],[16,-15],[15,-14],[15,-14]]},"cleanPull:barbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,-2,0,1,-2,0],[3,-4,0,3,-4,0],[7,-8,0,7,-8,0],[14,-16,0,14,-16,0],[28,-33,0,28,-33,0],[39,-25,0,39,-25,0],[20,-12,0,20,-12,0],[10,-6,0,10,-6,0],[15,-3,0,15,-3,0],[15,-1,0,15,-1,0],[15,0,0,15,0,0],[15,-1,0,15,-1,0],[8,-2,0,8,-2,0],[8,-4,0,8,-4,0],[15,-7,0,15,-7,0],[31,-14,0,31,-14,0],[38,-26,0,38,-26,0],[40,-37,0,40,-37,0],[25,-32,0,25,-32,0],[13,-16,0,13,-16,0],[6,-8,0,6,-8,0],[3,-4,0,3,-4,0],[1,-2,0,1,-2,0],[0,-1,0,0,-1,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]],"g":[[6,-6],[6,-6],[6,-6],[6,-6],[7,-7],[7,-7],[7,-7],[7,-7],[8,-8],[8,-8],[9,-9],[9,-9],[10,-10],[10,-10],[11,-11],[12,-12],[13,-13],[15,-15],[16,-16],[18,-18],[21,-21],[23,-23],[26,-26],[29,-29],[33,-33],[37,-37],[41,-41],[46,-46],[51,-51],[56,-56],[62,-61],[69,-68],[80,-79],[88,-88],[94,-94],[98,-98],[101,-101],[103,-103],[104,-104],[105,-105],[105,-105],[105,-105],[105,-105],[104,-104],[104,-103],[102,-102],[99,-99],[94,-94],[89,-89],[83,-83],[77,-77],[71,-70],[62,-62],[53,-52],[44,-43],[38,-37],[36,-33],[34,-31],[32,-30],[30,-28],[28,-26],[27,-25],[25,-23],[23,-22],[22,-21],[21,-19],[19,-18],[18,-17],[17,-16],[15,-14],[14,-13],[13,-12],[12,-11],[11,-10],[10,-10],[9,-9],[9,-8],[8,-8],[8,-7],[7,-7],[7,-7],[7,-7],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6]]},"highPull:barbell":{"h":[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,-1,0,1,-1,0],[5,-4,0,5,-4,0],[11,-9,0,11,-9,0],[21,-17,0,21,-17,0],[42,-35,0,42,-35,0],[21,-17,0,21,-17,0],[11,-9,0,11,-9,0],[9,-4,0,9,-4,0],[17,1,0,17,1,0],[9,1,0,9,1,0],[4,0,0,4,0,0],[8,-1,0,8,-1,0],[16,-1,0,16,-1,0],[32,-2,0,32,-2,0],[20,-4,0,20,-4,0],[16,-8,0,16,-8,0],[31,-15,0,31,-15,0],[39,-28,0,39,-28,0],[40,-40,0,40,-40,0],[24,-34,0,24,-34,0],[12,-17,0,12,-17,0],[6,-9,0,6,-9,0],[3,-4,0,3,-4,0],[1,-2,0,1,-2,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]],"g":[[7,-7],[7,-7],[8,-8],[8,-8],[8,-8],[9,-9],[9,-10],[10,-10],[11,-11],[12,-12],[13,-13],[14,-14],[15,-16],[17,-18],[19,-20],[21,-22],[24,-25],[27,-28],[31,-32],[35,-36],[39,-41],[44,-46],[49,-52],[55,-58],[61,-64],[68,-70],[74,-77],[81,-83],[87,-89],[92,-94],[97,-99],[101,-102],[103,-103],[102,-103],[100,-100],[96,-96],[90,-90],[85,-85],[83,-82],[81,-81],[81,-80],[80,-80],[80,-79],[80,-79],[79,-79],[79,-79],[80,-79],[79,-79],[77,-77],[73,-73],[70,-69],[66,-65],[60,-60],[53,-52],[45,-44],[39,-38],[36,-33],[34,-31],[32,-29],[30,-28],[28,-26],[26,-24],[25,-23],[23,-21],[21,-20],[20,-18],[18,-17],[17,-16],[16,-15],[14,-13],[13,-12],[12,-11],[11,-10],[10,-10],[9,-9],[9,-8],[8,-8],[8,-7],[7,-7],[7,-7],[7,-7],[7,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[6,-6],[7,-7],[7,-7],[7,-7],[7,-7]]},"snatch:barbell":{"h":[[5,-11,0,5,-11,0],[6,-11,0,6,-11,0],[11,-22,0,11,-22,0],[23,-44,0,23,-44,0],[49,-85,0,49,-85,0],[98,-114,0,98,-114,0],[49,-57,0,49,-57,0],[23,-26,0,23,-26,0],[23,-12,0,23,-12,0],[45,-10,0,45,-10,0],[102,-26,0,102,-26,0],[205,-51,0,205,-51,0],[102,-26,0,102,-26,0],[43,-10,0,43,-10,0],[17,-4,0,17,-4,0],[6,-1,0,6,-1,0],[12,0,0,12,0,0],[28,0,0,28,0,0],[59,0,0,59,0,0],[118,0,0,118,0,0],[235,-1,0,235,-1,0],[118,-2,0,118,-2,0],[97,-5,0,97,-5,0],[48,-12,0,48,-12,0],[24,-27,0,24,-27,0],[46,-60,0,46,-60,0],[93,-120,0,93,-120,0],[46,-86,0,46,-86,0],[22,-43,0,22,-43,0],[11,-21,0,11,-21,0],[5,-11,0,5,-11,0]],"g":[[1,-1],[1,-1],[1,-1],[1,-2],[1,-2],[1,-2],[1,-2],[1,-2],[1,-2],[1,-2],[1,-3],[1,-3],[2,-3],[2,-3],[2,-3],[2,-4],[2,-4],[2,-4],[3,-5],[3,-5],[3,-5],[4,-6],[4,-6],[4,-7],[5,-7],[6,-8],[6,-9],[7,-9],[8,-10],[9,-11],[10,-12],[11,-13],[13,-14],[14,-15],[16,-16],[17,-18],[19,-19],[21,-20],[23,-21],[25,-23],[27,-24],[29,-26],[32,-28],[34,-31],[37,-34],[41,-38],[45,-43],[49,-48],[57,-56],[67,-66],[76,-76],[82,-82],[86,-86],[87,-87],[86,-86],[83,-83],[79,-79],[75,-75],[66,-66],[53,-53],[37,-37],[22,-22],[8,-8],[-4,4],[-13,13],[-17,17],[-20,20],[-23,23],[-24,24],[-23,23],[-21,21],[-19,19],[-18,18],[-16,16],[-15,15],[-14,14],[-14,13],[-13,13],[-13,12],[-13,12],[-13,12],[-13,12],[-13,12],[-14,13],[-14,13],[-15,14],[-16,15],[-16,15],[-17,15],[-16,15],[-16,15],[-15,14],[-14,14],[-14,13],[-13,13],[-13,13],[-13,13],[-13,13],[-13,13],[-13,14],[-13,14],[-13,14],[-14,15],[-14,15],[-15,16],[-15,16],[-16,17],[-17,18],[-17,18],[-18,19],[-19,20],[-21,21],[-22,23],[-24,25],[-27,27],[-29,29],[-30,30],[-31,31],[-31,32],[-31,32],[-32,32],[-33,33],[-34,34],[-35,36],[-37,37],[-37,37],[-37,37],[-36,36],[-34,34],[-31,31],[-28,28],[-25,25],[-21,21],[-18,18],[-15,15],[-12,12],[-10,10],[-8,8],[-6,6],[-5,5],[-5,5],[-5,4],[-4,4],[-4,4],[-4,3],[-4,3],[-3,3],[-3,3],[-3,2],[-2,2],[-2,2],[-2,2],[-2,2],[-1,2],[-1,2],[-1,1],[-1,1],[-1,1],[0,1],[0,1],[0,1],[0,1],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,-1],[0,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1]]},"powerSnatch:barbell":{"h":[[5,-11,0,5,-11,0],[6,-11,0,6,-11,0],[11,-22,0,11,-22,0],[23,-44,0,23,-44,0],[49,-85,0,49,-85,0],[98,-114,0,98,-114,0],[49,-57,0,49,-57,0],[23,-26,0,23,-26,0],[21,-12,0,21,-12,0],[43,-5,0,43,-5,0],[86,-9,0,86,-9,0],[111,-17,0,111,-17,0],[56,-9,0,56,-9,0],[19,-3,0,19,-3,0],[7,-1,0,7,-1,0],[5,0,0,5,0,0],[12,0,0,12,0,0],[28,0,0,28,0,0],[59,0,0,59,0,0],[118,0,0,118,0,0],[235,-1,0,235,-1,0],[118,-2,0,118,-2,0],[97,-5,0,97,-5,0],[48,-12,0,48,-12,0],[24,-27,0,24,-27,0],[46,-60,0,46,-60,0],[93,-120,0,93,-120,0],[46,-86,0,46,-86,0],[22,-43,0,22,-43,0],[11,-21,0,11,-21,0],[5,-11,0,5,-11,0]],"g":[[1,-1],[1,-1],[1,-1],[1,-2],[1,-2],[1,-2],[1,-2],[1,-2],[1,-2],[1,-2],[1,-3],[1,-3],[1,-3],[2,-3],[2,-3],[2,-4],[2,-4],[2,-4],[3,-5],[3,-5],[3,-5],[4,-6],[4,-6],[4,-7],[5,-7],[5,-8],[6,-9],[7,-9],[8,-10],[9,-11],[10,-12],[11,-13],[13,-14],[14,-15],[16,-16],[17,-18],[19,-19],[21,-20],[23,-21],[25,-23],[27,-24],[29,-26],[31,-28],[34,-31],[37,-34],[41,-38],[45,-43],[49,-48],[57,-56],[67,-66],[76,-76],[83,-83],[86,-86],[87,-87],[86,-86],[84,-84],[80,-80],[76,-76],[66,-66],[51,-51],[32,-32],[11,-11],[-8,8],[-24,25],[-35,36],[-42,42],[-45,45],[-44,44],[-39,39],[-34,34],[-30,30],[-26,26],[-23,23],[-20,21],[-18,18],[-16,16],[-15,15],[-14,14],[-13,12],[-12,11],[-11,11],[-10,10],[-10,9],[-9,9],[-9,9],[-9,8],[-8,8],[-8,8],[-8,8],[-8,8],[-8,8],[-8,8],[-8,8],[-8,8],[-8,8],[-8,9],[-8,9],[-9,10],[-9,10],[-10,11],[-10,11],[-11,12],[-11,12],[-12,13],[-13,14],[-13,15],[-14,15],[-15,16],[-16,17],[-18,18],[-19,19],[-20,21],[-22,22],[-24,24],[-27,27],[-29,29],[-30,30],[-31,31],[-31,32],[-31,32],[-32,32],[-33,33],[-34,34],[-35,36],[-37,37],[-37,37],[-37,37],[-36,36],[-34,34],[-31,31],[-28,28],[-25,25],[-21,21],[-18,18],[-15,15],[-12,12],[-10,10],[-8,8],[-6,6],[-5,5],[-5,5],[-5,4],[-4,4],[-4,4],[-4,3],[-4,3],[-3,3],[-3,3],[-3,2],[-2,2],[-2,2],[-2,2],[-2,2],[-1,2],[-1,2],[-1,1],[-1,1],[-1,1],[0,1],[0,1],[0,1],[0,1],[0,1],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,-1],[0,-1],[1,-1],[1,-1],[1,-1],[1,-1],[1,-1]]},"hangSnatch:barbell":{"h":[[7,-1,0,7,-1,0],[7,-1,0,7,-1,0],[7,-2,0,7,-2,0],[11,-4,0,11,-4,0],[23,-7,0,23,-7,0],[14,-4,0,14,-4,0],[28,-4,0,28,-4,0],[56,-7,0,56,-7,0],[111,-15,0,111,-15,0],[210,-29,0,210,-29,0],[232,-58,0,232,-58,0],[116,-29,0,116,-29,0],[50,-12,0,50,-12,0],[21,-5,0,21,-5,0],[8,-2,0,8,-2,0],[3,-1,0,3,-1,0],[4,0,0,4,0,0],[11,0,0,11,0,0],[26,0,0,26,0,0],[60,-1,0,60,-1,0],[127,-2,0,127,-2,0],[253,-5,0,253,-5,0],[137,-5,0,137,-5,0],[76,-5,0,76,-5,0],[38,-3,0,38,-3,0],[19,-1,0,19,-1,0],[10,-1,0,10,-1,0],[7,-1,0,7,-1,0],[7,-1,0,7,-1,0],[7,-1,0,7,-1,0],[7,-1,0,7,-1,0]],"g":[[11,-2],[12,-2],[12,-2],[12,-2],[13,-2],[13,-3],[14,-3],[14,-3],[15,-3],[15,-4],[16,-4],[16,-4],[17,-5],[17,-5],[18,-5],[18,-6],[19,-6],[20,-7],[20,-7],[21,-8],[21,-8],[22,-9],[22,-10],[23,-11],[23,-12],[24,-13],[25,-14],[25,-15],[26,-17],[27,-18],[28,-20],[29,-22],[30,-25],[33,-28],[35,-32],[38,-36],[45,-44],[55,-54],[65,-64],[74,-73],[80,-80],[85,-85],[86,-87],[86,-86],[85,-85],[82,-82],[78,-78],[74,-74],[72,-72],[66,-66],[57,-57],[47,-47],[37,-37],[28,-28],[20,-20],[10,-10],[2,-2],[-2,2],[-7,7],[-11,11],[-15,15],[-19,19],[-21,21],[-22,22],[-22,22],[-22,21],[-20,19],[-18,18],[-17,16],[-15,15],[-14,14],[-14,13],[-13,13],[-13,12],[-13,12],[-12,12],[-13,12],[-13,12],[-13,12],[-13,12],[-14,13],[-15,13],[-15,14],[-16,15],[-17,15],[-18,16],[-18,16],[-18,17],[-18,16],[-17,16],[-16,15],[-15,14],[-14,14],[-13,13],[-13,12],[-12,12],[-11,11],[-11,11],[-11,11],[-10,11],[-10,11],[-10,11],[-10,11],[-10,12],[-10,12],[-11,12],[-11,12],[-11,13],[-12,13],[-12,14],[-13,14],[-13,15],[-14,15],[-15,16],[-16,17],[-17,18],[-18,19],[-19,20],[-20,21],[-21,22],[-23,24],[-25,26],[-27,28],[-29,29],[-30,31],[-31,31],[-31,32],[-32,33],[-34,34],[-34,35],[-35,35],[-34,35],[-33,33],[-31,31],[-28,28],[-25,25],[-21,21],[-18,18],[-14,14],[-11,11],[-9,9],[-7,7],[-5,5],[-5,5],[-4,4],[-4,4],[-3,3],[-3,3],[-2,3],[-2,3],[-2,2],[-1,2],[-1,2],[0,2],[0,2],[0,1],[1,1],[1,1],[2,1],[2,1],[2,1],[3,1],[3,0],[4,0],[4,0],[5,0],[5,0],[5,0],[6,0],[6,0],[7,0],[7,-1],[8,-1],[8,-1],[8,-1],[9,-1],[9,-1],[10,-1],[10,-1],[11,-2],[11,-2]]}}; // se rellena con colisiones precalculadas (ver más abajo)
  var GRIP_R = 0.016, FING_R = 0.0075; // radio del agarre y grosor de un dedo (m)
  var MUSCLE_IDS = { none: 0, pecs: 1, abs: 2, lats: 3, traps: 4, lowback: 5, glutes: 6, delts: 7, biceps: 8, triceps: 9, forearms: 10, quads: 11, hams: 12, calves: 13 };
  function boneKey(name) { return name.replace(/^mixamorig[:_]?/i, ''); }

  // Mapa anatómico: cada músculo es una zona con bordes suaves definida sobre el modelo en reposo
  // (coordenadas del modelo: y arriba, z adelante, x hacia la izquierda del modelo; ~1 u = 0.83 cm).
  function ssm(e0, e1, x) { var t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function classifyMuscles(root) {
    root.updateMatrixWorld(true);
    var bonePos = {};
    root.traverse(function (o) { if (o.isBone) bonePos[boneKey(o.name)] = new T.Vector3().setFromMatrixPosition(o.matrixWorld); });
    function bp(n) { return bonePos[n] || new T.Vector3(); }
    // forma 2D (vista frontal x,y) con borde suave; e = distancia normalizada (1 = borde)
    function soft(e, edge) { return 1 - ssm(1 - (edge || 0.18), 1 + (edge || 0.18), e); }
    function ell(x, y, cx, cy, rx, ry, ang) {
      var dx = x - cx, dy = y - cy;
      if (ang) { var c = Math.cos(ang), s = Math.sin(ang), u = dx * c + dy * s, w = -dx * s + dy * c; dx = u; dy = w; }
      return Math.sqrt(dx * dx / (rx * rx) + dy * dy / (ry * ry));
    }
    function sup(x, y, cx, cy, rx, ry) { var a = Math.abs(x - cx) / rx, b = Math.abs(y - cy) / ry; return Math.pow(a * a * a * a + b * b * b * b, 0.25); }
    // segmento de extremidad: t a lo largo del hueso y ángulo alrededor (0 = delante, +90 = hacia fuera)
    function limb(v, a, b, sideSign) {
      var d = b.clone().sub(a), L = d.length(); d.divideScalar(L);
      var t = v.clone().sub(a).dot(d) / L;
      var r = v.clone().sub(a).sub(d.clone().multiplyScalar(t * L));
      var fr = V(0, 0, 1); fr.sub(d.clone().multiplyScalar(fr.dot(d))).normalize();
      var lat = d.clone().cross(fr).normalize(); if (lat.x * sideSign < 0) lat.multiplyScalar(-1);
      return { t: t, ang: Math.atan2(r.dot(lat), r.dot(fr)) * 180 / Math.PI };
    }
    function angW(ang, center, half, edge) { var d = Math.abs(((ang - center + 540) % 360) - 180); return 1 - ssm(half - edge, half + edge, d); }
    function spin(t, t0, t1, pw) { var u = clamp((t - t0) / (t1 - t0), 0, 1); return Math.pow(Math.sin(Math.PI * u), pw || 0.55); }
    function tW(t, t0, t1, e) { return ssm(t0 - e, t0 + e, t) * (1 - ssm(t1 - e, t1 + e, t)); }
    var cache = {};
    root.traverse(function (m) {
      if (!m.isSkinnedMesh) return;
      var g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      var n = pos.count, W = {}; MUSCLES.forEach(function (k) { W[k] = new Float32Array(n); });
      W.__x = new Float32Array(n);
      W.__f = new Float32Array(n);
      if (/eye|head/i.test(m.name) && !/body|layer/i.test(m.name)) { cache[m.name] = W; return; }
      var bones = m.skeleton.bones.map(function (b) { return boneKey(b.name); });
      // en reposo: hacia dónde mira la palma y hacia dónde queda el pulgar (por lado)
      var palmSide = {}, thumbSide = {};
      ['Left', 'Right'].forEach(function (S) {
        var fax = bp(S + 'Hand').clone().sub(bp(S + 'ForeArm')).normalize();
        var curl = bp(S + 'HandMiddle3').clone().sub(bp(S + 'HandMiddle1'));
        var dir = bp(S + 'HandMiddle1').clone().sub(bp(S + 'Hand')).normalize();
        var pn = curl.sub(dir.clone().multiplyScalar(curl.dot(dir)));
        if (pn.lengthSq() < 1e-6) pn = bp(S + 'HandThumb2').clone().sub(bp(S + 'Hand'));
        pn.sub(fax.clone().multiplyScalar(pn.dot(fax))).normalize(); palmSide[S] = pn;
        var th = bp(S + 'HandIndex1').clone().sub(bp(S + 'HandPinky1')); th.sub(fax.clone().multiplyScalar(th.dot(fax))).normalize(); thumbSide[S] = th;
      });
      var v = new T.Vector3(), nv = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(m.matrixWorld);
      for (var i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        W.__x[i] = v.x;
        nv.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        // peso de piel por grupo de huesos
        var grp = {};
        [[si.getX(i), sw.getX(i)], [si.getY(i), sw.getY(i)], [si.getZ(i), sw.getZ(i)], [si.getW(i), sw.getW(i)]].forEach(function (p) {
          var bn = (bones[p[0]] || '').replace(/^(Left|Right)/, ''); grp[bn] = (grp[bn] || 0) + p[1];
        });
        function gw() { var s = 0; for (var k = 0; k < arguments.length; k++) s += grp[arguments[k]] || 0; return s; }
        var torso = gw('Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Neck_1', 'Shoulder');
        var x = Math.abs(v.x), y = v.y, sg = v.x >= 0 ? 1 : -1, S = sg > 0 ? 'Left' : 'Right';
        var front = ssm(0.05, 0.4, nv.z), back = ssm(-0.05, -0.4, nv.z);
        var tm = ssm(0.25, 0.6, torso + gw('Arm') * 0.35);
        // ---- tronco
        // pectoral mayor: abanico del esternón al húmero
        W.pecs[i] = tm * front * soft(ell(x, y, 10.2, 157.5, 10.4, 10.6), 0.14) * ssm(0.6, 1.8, x)
          * (1 - ssm(166, 170, y - (x < 12 ? 0 : (x - 12) * 0.2)));
        // recto abdominal + oblicuos
        W.abs[i] = ssm(0.25, 0.6, torso) * front * soft(sup(x, y, 0, 135.5, 8.2, 12.0), 0.12);
        W.obliques[i] = ssm(0.25, 0.6, torso) * ssm(-0.35, 0.1, nv.z) * soft(ell(x, y, 12.8, 133, 4.6, 11.5), 0.2);
        // dorsal ancho: ala desde la axila hasta la zona lumbar
        W.lats[i] = tm * ssm(0.1, -0.3, nv.z) * soft(ell(x, y, 12.5, 146, 8.6, 17.5, -0.38), 0.16) * ssm(2.5, 5, x);
        // trapecio: rombo desde la nuca hasta media espalda y la parte alta de los hombros
        var dyT = y > 168 ? (y - 168) / 13 : (168 - y) / 22;
        W.traps[i] = ssm(0.3, 0.6, torso + gw('Neck', 'Head') * 0.5) * ssm(0.15, -0.15, nv.z - (y > 164 ? 0.25 + 0.55 * Math.max(0, nv.y) : 0))
          * soft(x / Math.max(1.5, 18 - Math.max(0, 168 - y) * 0.45) + dyT * 0.55, 0.14) * (1 - ssm(181, 185, y)) * ssm(138, 144, y);
        // erectores de la columna
        W.trapsU[i] = W.traps[i] * ssm(161, 166, y);
        W.trapsM[i] = W.traps[i] * (1 - ssm(161, 166, y));
        // ---- solo para el mapa muscular: cada músculo de la espalda con su forma
        // grupo escapular (infraespinoso, redondos y romboides): óvalo sobre cada omóplato
        W.scapV[i] = tm * back * soft(ell(x, y, 8.6, 152.5, 5.4, 6.6, 0.15), 0.16) * ssm(2.2, 4, x);
        // dorsal ancho: abanico desde la axila y la punta de la escápula hacia la zona lumbar y los costados
        W.latsV[i] = tm * ssm(0.15, -0.25, nv.z) * soft(ell(x, y, 11.6, 142.5, 8.8, 17.5, -0.45), 0.16) * ssm(3.2, 5.5, x) * (1 - 0.6 * ssm(0.3, 0.7, W.scapV[i]) * ssm(150, 156, y));
        // erectores de la columna: dos columnas a los lados de la columna, de media espalda al sacro
        W.lowbackV[i] = ssm(0.3, 0.6, torso) * back * soft(ell(x, y, 3.3, 129, 2.4, 13), 0.18) * ssm(0.6, 1.4, x);
        // recto abdominal: tableta central estrecha, de bajo el pecho a algo por debajo del ombligo
        W.absV[i] = ssm(0.25, 0.6, torso) * front * soft(sup(x, y, 0, 133.5, 5.6, 14.5), 0.12);
        var nkW = gw('Neck', 'Neck_1');
        W.neck[i] = ssm(0.35, 0.65, nkW + gw('Head') * 0.4) * ssm(164, 167, y) * (1 - ssm(177, 180, y)) * (1 - W.trapsU[i]) * soft(x / 6.2, 0.18);
        // pectoral superior (cabeza clavicular)
        W.pecsU[i] = W.pecs[i] * ssm(159, 163, y - (x > 12 ? (x - 12) * 0.3 : 0));
        // glúteo medio: cara lateral de la cadera, sobre el trocánter
        W.gluteMed[i] = ssm(0.3, 0.6, torso + gw('UpLeg')) * ssm(0.05, 0.4, nv.x * sg) * ssm(0.3, -0.05, nv.z) * soft(ell(x, y, 13.8, 116, 5.2, 9.5, 0.25), 0.16);
        W.lowback[i] = ssm(0.3, 0.6, torso) * back * soft(sup(x, y, 3.8, 134, 4.2, 12.5), 0.16);
        // glúteos
        W.glutes[i] = ssm(0.3, 0.6, torso + gw('UpLeg')) * ssm(0.0, -0.35, nv.z) * soft(ell(x, y, 9.6, 109.5, 9.4, 11.5), 0.14);
        // ---- brazo
        var armW = gw('Arm'), sh = gw('Shoulder');
        if (armW + sh > 0.15) {
          var ua = limb(v, bp(S + 'Arm'), bp(S + 'ForeArm'), sg);
          // deltoides: casquete que termina en punta en la inserción (V deltoidea)
          var dh = 130 * Math.pow(clamp(1 - (ua.t + 0.2) / 0.62, 0, 1), 0.7) + 8;
          W.delts[i] = ssm(0.25, 0.55, armW + sh) * tW(ua.t, -0.2, 0.43, 0.05) * angW(ua.ang, 90, dh, 16);
          // tres cabezas del deltoides: anterior, lateral y posterior
          W.deltsF[i] = W.delts[i] * angW(ua.ang, 32, 46, 12);
          W.deltsS[i] = W.delts[i] * angW(ua.ang, 95, 38, 12);
          W.deltsR[i] = W.delts[i] * angW(ua.ang, 160, 44, 12);
          W.biceps[i] = ssm(0.55, 0.8, armW) * tW(ua.t, 0.3, 0.9, 0.04) * angW(ua.ang, 12, 8 + 58 * spin(ua.t, 0.3, 0.9), 14);
          W.triceps[i] = ssm(0.55, 0.8, armW) * tW(ua.t, 0.22, 0.92, 0.04) * angW(ua.ang, 182, 10 + 74 * spin(ua.t, 0.22, 0.98, 0.45), 14);
        }
        var faW = gw('ForeArm');
        if (faW > 0.15) {
          var fa = limb(v, bp(S + 'ForeArm'), bp(S + 'Hand'), sg);
          W.forearms[i] = ssm(0.3, 0.6, faW) * tW(fa.t, 0.02, 0.72, 0.05) * angW(fa.ang, 0, 30 + 150 * spin(fa.t, -0.1, 0.8, 0.6), 18);
          // lado de la palma en reposo (los dedos se cierran hacia ahí)
          var pa = palmSide[S], rr = v.clone().sub(bp(S + 'ForeArm')); var fax = bp(S + 'Hand').clone().sub(bp(S + 'ForeArm')).normalize();
          rr.sub(fax.clone().multiplyScalar(rr.dot(fax))).normalize();
          var pd = rr.dot(pa);
          W.forearmFlex[i] = ssm(0.3, 0.6, faW) * tW(fa.t, 0.04, 0.7, 0.05) * ssm(-0.15, 0.35, pd);
          W.forearmExt[i] = ssm(0.3, 0.6, faW) * tW(fa.t, 0.04, 0.7, 0.05) * ssm(0.15, -0.35, pd);
          // braquiorradial: borde radial (lado del pulgar) de la mitad proximal
          var td = rr.dot(thumbSide[S]);
          W.brachiorad[i] = ssm(0.3, 0.6, faW) * tW(fa.t, -0.05, 0.6, 0.05) * ssm(0.2, 0.6, td) * (1 - ssm(0.45, 0.62, fa.t));
        }
        // ---- pierna
        var thW = gw('UpLeg');
        if (thW > 0.15) {
          var th = limb(v, bp(S + 'UpLeg'), bp(S + 'Leg'), sg);
          // cuádriceps fusiforme + gota del vasto interno sobre la rodilla
          var qd = tW(th.t, 0.08, 0.9, 0.04) * angW(th.ang, 28, 14 + 72 * spin(th.t, 0.02, 0.95, 0.5), 14);
          var vm = tW(th.t, 0.62, 0.93, 0.04) * angW(th.ang, -38, 34 * spin(th.t, 0.55, 0.97, 0.7), 12);
          W.quads[i] = ssm(0.3, 0.6, thW) * Math.max(qd, vm);
          // aductores: cara interna del muslo; flexores de cadera: parte alta y delantera
          W.adductors[i] = ssm(0.3, 0.6, thW) * tW(th.t, 0.04, 0.72, 0.04) * angW(th.ang, -100, 8 + 42 * spin(th.t, -0.05, 0.8, 0.5), 12);
          // aductores vistos de frente (mapa muscular): triángulo interno alto del muslo (aductor largo, pectíneo, grácil)
          W.adductorsV[i] = ssm(0.5, 0.8, thW) * ssm(4.5, 7, x) * tW(th.t, 0.04, 0.6, 0.04) * angW(th.ang, -20 - 10 * clamp(th.t / 0.6, 0, 1), 10 + 22 * Math.pow(clamp(1 - th.t / 0.62, 0, 1), 0.7), 12);
          W.quadsV[i] = W.quads[i] * (1 - ssm(0.15, 0.4, W.adductorsV[i]));
          W.hipFlex[i] = ssm(0.3, 0.6, thW) * tW(th.t, -0.05, 0.36, 0.05) * angW(th.ang, -5, 10 + 30 * spin(th.t, -0.15, 0.45, 0.5), 12);
          W.hams[i] = ssm(0.3, 0.6, thW) * tW(th.t, 0.18, 0.92, 0.04) * angW(th.ang, 182, 10 + 56 * spin(th.t, 0.15, 0.95, 0.5), 14);
        }
        var shW = gw('Leg');
        if (shW > 0.15) {
          var sk = limb(v, bp(S + 'Leg'), bp(S + 'Foot'), sg);
          // gemelos: rombo con dos cabezas (la interna baja un poco más)
          var gm = tW(sk.t, 0.04, 0.6, 0.04) * angW(sk.ang, 200, 8 + 62 * spin(sk.t, 0.0, 0.62, 0.6), 12);
          var gl = tW(sk.t, 0.04, 0.52, 0.04) * angW(sk.ang, 160, 8 + 56 * spin(sk.t, 0.0, 0.55, 0.6), 12);
          W.calves[i] = ssm(0.3, 0.6, shW) * Math.max(gm, gl);
          // sóleo: bajo los gemelos y a los costados de la pantorrilla
          W.tibialis[i] = ssm(0.3, 0.6, shW) * tW(sk.t, 0.08, 0.72, 0.05) * angW(sk.ang, 22, 8 + 26 * spin(sk.t, 0.0, 0.8, 0.5), 10);
          W.soleus[i] = ssm(0.3, 0.6, shW) * tW(sk.t, 0.4, 0.84, 0.04) * angW(sk.ang, 180, 10 + 95 * spin(sk.t, 0.3, 0.9, 0.5), 12);
        }
        // porciones: cortes de los músculos de arriba (mismas coordenadas)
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
        // coordenada transversal a las fibras (cm), para dibujarlas
        var fu = y, rolled = function (a, r) { return (a > 90 ? a - 180 : (a < -90 ? a + 180 : a)) * 0.01745 * r; };
        if (W.pecs[i] > 0.1) fu = Math.atan2(y - 158, 21 - x) * 12;
        else if (W.abs[i] > 0.1 || W.lowback[i] > 0.1) fu = x;
        else if (W.traps[i] > 0.1) fu = Math.atan2(y - 161, 19 - x) * 12;
        else if (W.lats[i] > 0.1) fu = Math.atan2(151 - y, 16 - x) * 13;
        else if (W.obliques[i] > 0.1 || W.serratus[i] > 0.1) fu = (x + y) * 0.7;
        else if (W.glutes[i] > 0.1 || W.gluteMed[i] > 0.1) fu = (x - y) * 0.7;
        else if (thW > 0.5) fu = rolled(th.ang, 8);
        else if (shW > 0.5) fu = rolled(sk.ang, 5.5);
        else if (faW > 0.5) fu = rolled(fa.ang, 4);
        else if (armW > 0.5) fu = rolled(ua.ang, 5);
        W.__f[i] = fu;
      }
      // suavizado: promedio con vecinos (2 pasadas) para bordes limpios
      var idx = g.index ? g.index.array : null;
      if (idx) {
        var nb = []; for (var a = 0; a < n; a++) nb.push([]);
        for (var f = 0; f < idx.length; f += 3) { var A = idx[f], B = idx[f + 1], Cc = idx[f + 2]; nb[A].push(B, Cc); nb[B].push(A, Cc); nb[Cc].push(A, B); }
        MUSCLES.forEach(function (k) {
          for (var pass = 0; pass < 4; pass++) {
            var src = W[k], dst = new Float32Array(n);
            for (var q = 0; q < n; q++) { var s = src[q] * 2, c = 2, L = nb[q]; for (var r = 0; r < L.length; r++) { s += src[L[r]]; c++; } dst[q] = s / c; }
            W[k] = dst;
          }
        });
      }
      cache[m.name] = W;
    });
    return cache;
  }
  // Tonifica el modelo: abulta el vientre de cada músculo y guarda la concavidad (separaciones musculares)
  var TONE = { pecs: 1.5, delts: 1.2, biceps: 0.95, triceps: 0.8, forearms: 0.5, quads: 1.4, hams: 0.9, calves: 1.2, glutes: 0.9, lats: 0.8, traps: 0.9, abs: 0.5, lowback: 0.5 };
  function toneModel(root, cache) {
    root.traverse(function (m) {
      if (!m.isSkinnedMesh || !cache[m.name]) return;
      var g = m.geometry, P = g.attributes.position, N = g.attributes.normal, n = P.count, W = cache[m.name];
      var eyes = /eye|head/i.test(m.name) && !/body|layer/i.test(m.name);
      var cav = new Float32Array(n);
      if (!eyes) {
        for (var i = 0; i < n; i++) {
          var d = 0;
          for (var k in TONE) if (W[k]) { var w = W[k][i]; d += TONE[k] * w * w * (3 - 2 * w); }
          d = Math.min(d, 2.0);
          if (d > 0.001) P.setXYZ(i, P.getX(i) + N.getX(i) * d, P.getY(i) + N.getY(i) * d, P.getZ(i) + N.getZ(i) * d);
        }
        P.needsUpdate = true; g.computeVertexNormals(); N = g.attributes.normal;
        // concavidad: >0 en surcos (sombra), <0 en relieves (brillo)
        var cnt = new Float32Array(n), idx = g.index ? g.index.array : null;
        if (idx) {
          var add = function (a, b) {
            var dx = P.getX(b) - P.getX(a), dy = P.getY(b) - P.getY(a), dz = P.getZ(b) - P.getZ(a), L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
            cav[a] += (dx * N.getX(a) + dy * N.getY(a) + dz * N.getZ(a)) / L; cnt[a]++;
          };
          for (var f = 0; f < idx.length; f += 3) { var A = idx[f], B = idx[f + 1], C = idx[f + 2]; add(A, B); add(A, C); add(B, A); add(B, C); add(C, A); add(C, B); }
          for (var q = 0; q < n; q++) cav[q] = cnt[q] ? cav[q] / cnt[q] : 0;
          var nb = []; for (var a2 = 0; a2 < n; a2++) nb.push([]);
          for (var f2 = 0; f2 < idx.length; f2 += 3) { var x0 = idx[f2], x1 = idx[f2 + 1], x2 = idx[f2 + 2]; nb[x0].push(x1, x2); nb[x1].push(x0, x2); nb[x2].push(x0, x1); }
          for (var pass = 0; pass < 2; pass++) { var o = new Float32Array(n); for (var r = 0; r < n; r++) { var sm = cav[r] * 2, c = 2, L2 = nb[r]; for (var z = 0; z < L2.length; z++) { sm += cav[L2[z]]; c++; } o[r] = sm / c; } cav = o; }
          for (var t = 0; t < n; t++) cav[t] = clamp(cav[t] * 9, -1, 1);
        }
      }
      g.setAttribute('cav', new T.BufferAttribute(cav, 1));
    });
  }
  function setModel(scene) {
    MODEL = scene;
    MODEL.traverse(function (o) {
      if (!o.isSkinnedMesh) return;
      o.frustumCulled = false;
      var g = o.geometry, idx = g.index, P = g.attributes.position, N = g.attributes.normal;
      if (!idx || !N) return;
      var A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), fn = new T.Vector3(), vn = new T.Vector3(), e1 = new T.Vector3(), e2 = new T.Vector3();
      var arr = idx.array, flipped = 0;
      for (var f = 0; f < arr.length; f += 3) {
        A.fromBufferAttribute(P, arr[f]); B.fromBufferAttribute(P, arr[f + 1]); C.fromBufferAttribute(P, arr[f + 2]);
        fn.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A));
        vn.set(0, 0, 0);
        for (var k = 0; k < 3; k++) vn.x += N.getX(arr[f + k]), vn.y += N.getY(arr[f + k]), vn.z += N.getZ(arr[f + k]);
        if (fn.dot(vn) < 0) { var t = arr[f + 1]; arr[f + 1] = arr[f + 2]; arr[f + 2] = t; flipped++; }
      }
      idx.needsUpdate = true;
    });
    MUSCLE_CACHE = classifyMuscles(MODEL);
    toneModel(MODEL, MUSCLE_CACHE);
  }

  var _q1 = new T.Quaternion(), _q2 = new T.Quaternion(), _m1 = new T.Matrix4();
  function frameQuat(d, s) {
    var a = d.clone().normalize(), b = s.clone().sub(a.clone().multiplyScalar(s.dot(a)));
    if (b.lengthSq() < 1e-8) b = Math.abs(a.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0), b.sub(a.clone().multiplyScalar(b.dot(a)));
    b.normalize(); var c = a.clone().cross(b);
    _m1.makeBasis(a, b, c); return new T.Quaternion().setFromRotationMatrix(_m1);
  }
  function perp(v, axis) { return v.clone().sub(axis.clone().multiplyScalar(v.dot(axis))); }

  // Material de piel con músculos pintados: contorno limpio y un degradado suave dentro del músculo
  function muscleMaterial(baseHex) {
    var mat = new T.MeshStandardMaterial({ color: baseHex, roughness: 0.6, metalness: 0, side: T.DoubleSide });
    mat.extensions = { derivatives: true };
    mat.onBeforeCompile = function (sh) {
      sh.vertexShader = 'attribute vec2 mw;\nattribute vec2 sf;\nattribute float cav;\nvarying vec2 vMw;\nvarying vec2 vSf;\nvarying float vCav;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMw = mw; vSf = sf; vCav = cav;');
      sh.fragmentShader = 'varying vec2 vMw;\nvarying vec2 vSf;\nvarying float vCav;\n' +sh.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        ' float TH = 0.36;',
        ' float ap = fwidth(vMw.x) * 1.4 + 0.07, as = fwidth(vMw.y) * 1.4 + 0.07;', // borde más ancho: en triángulos grandes el corte duro dibuja rectas
        ' float pa = smoothstep(TH - ap, TH + ap, vMw.x);',
        ' float sa = smoothstep(TH - as, TH + as, vMw.y);',
        ' float fk = vSf.y / 1.5;',
        ' float amp = 1.0 - smoothstep(0.25, 0.6, fwidth(fk));',
        ' float fib = 1.0 + amp * (0.13 * sin(fk * 6.2832) + 0.05 * sin(fk * 15.1 + 1.7));',
        ' vec3 pc = vec3(0.80, 0.09, 0.08) * fib;',
        ' vec3 sc = vec3(0.97, 0.50, 0.09) * fib;',
        ' vec3 tendon = vec3(0.93, 0.86, 0.80);',
        ' pc = mix(pc, tendon, 0.65 * (1.0 - smoothstep(TH, TH + 0.2, vMw.x)));',
        ' sc = mix(sc, tendon, 0.65 * (1.0 - smoothstep(TH, TH + 0.2, vMw.y)));',
        ' vec3 skin = diffuseColor.rgb;',
        ' vec3 colM = mix(skin, sc, sa);',
        ' colM = mix(colM, pc, pa);',
        ' colM = mix(colM, tendon, 0.7 * max(pa, sa) * (1.0 - smoothstep(0.05, 0.4, vSf.x)));',
        ' colM *= 1.0 - 0.5 * max(vCav, 0.0) + 0.06 * max(-vCav, 0.0);',
        ' diffuseColor.rgb = colM;'
      ].join('\n')).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n vec3 fN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));\n normal = normalize(mix(fN, normal, smoothstep(0.1, 0.6, dot(normal, fN))));'); // donde la piel se estira (axilas) la normal interpolada mira hacia dentro y sale una mancha negra: ahí manda la cara
    };
    mat.customProgramCacheKey = function () { return 'forjaMuscle'; };
    return mat;
  }

  function makeModelBody(scene, active) {
    var inst = T.SkeletonUtils.clone(MODEL);
    var wrap = new T.Group(); wrap.rotation.y = Math.PI / 2; wrap.scale.setScalar(MODEL_SCALE); wrap.add(inst); scene.add(wrap);
    var bones = {}, meshes = [];
    inst.traverse(function (o) { if (o.isBone) bones[boneKey(o.name)] = o; if (o.isSkinnedMesh) meshes.push(o); });
    // Colores por vértice: piel neutra; músculos activos en rojo / naranja
    var base = new T.Color(0xe7e8ec), red = new T.Color(0xd8262d), orange = new T.Color(0xee8a2e);
    var dbg = global.FORJA3D_DEBUG_MUSCLES, palette = {};
    if (dbg) MUSCLES.forEach(function (k, i) { palette[k] = new T.Color().setHSL(i / MUSCLES.length, 0.75, 0.5); });
    meshes.forEach(function (m) {
      var eyes = /eye|head/i.test(m.name) && !/body|layer/i.test(m.name);
      var g = m.geometry.clone(); m.geometry = g;
      var n = g.attributes.position.count, W = MUSCLE_CACHE[m.name] || {};
      if (!dbg) {
        // pesos por vértice (principal, secundario); el borde nítido se recorta en el sombreador
        var mw = new Float32Array(n * 2), sf = new Float32Array(n * 2), all = active.p.concat(active.s);
        if (!eyes) for (var q = 0; q < n; q++) {
          var a = 0, b = 0;
          var sx = W.__x ? clamp(W.__x[q] / 2.5, -1, 1) : 0, sm = active.side ? ssm(-0.25, 0.6, active.side === 'L' ? sx : -sx) : 1;
          active.p.forEach(function (k) { if (W[k]) a = Math.max(a, W[k][q] * (/^abs|^lowback/.test(k) || active.both.some(function (m) { return m === k || (FAM[m] && FAM[m].test(k)); }) ? 1 : sm)); });
          active.s.forEach(function (k) { if (W[k]) b = Math.max(b, W[k][q] * (/^abs|^lowback/.test(k) || active.both.some(function (m) { return m === k || (FAM[m] && FAM[m].test(k)); }) ? 1 : sm)); });
          mw[q * 2] = a; mw[q * 2 + 1] = b;
          var w1 = 0, w2 = 0;
          for (var z = 0; z < all.length; z++) { var wz = W[all[z]] ? W[all[z]][q] : 0; if (wz > w1) { w2 = w1; w1 = wz; } else if (wz > w2) w2 = wz; }
          sf[q * 2] = (w2 > 0.2 && w1 + w2 < 1.15 && w1 < 0.82) ? w1 - w2 : 1; sf[q * 2 + 1] = W.__f ? W.__f[q] : 0;
        }
        g.setAttribute('mw', new T.BufferAttribute(mw, 2));
        g.setAttribute('sf', new T.BufferAttribute(sf, 2));
        m.material = muscleMaterial(eyes ? 0xc9ccd3 : 0xe9eaee);
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
        return;
      }
      var col = new Float32Array(n * 3), c = new T.Color();
      for (var i = 0; i < n; i++) {
        c.copy(eyes ? new T.Color(0xc9ccd3) : base);
        if (!eyes) {
          if (dbg) { MUSCLES.forEach(function (k) { if (W[k]) c.lerp(palette[k], W[k][i]); }); }
          else {
            var ws = 0, wp = 0;
            active.s.forEach(function (k) { if (W[k]) ws = Math.max(ws, W[k][i]); });
            active.p.forEach(function (k) { if (W[k]) wp = Math.max(wp, W[k][i]); });
            c.lerp(orange, ws * 0.95); c.lerp(red, wp * 0.97);
          }
        }
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      m.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: T.DoubleSide });
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    });
    scene.updateMatrixWorld(true);
    // Datos de reposo (mundo)
    var rest = {};
    Object.keys(bones).forEach(function (n) {
      var b = bones[n];
      rest[n] = { p: new T.Vector3().setFromMatrixPosition(b.matrixWorld), q: b.getWorldQuaternion(new T.Quaternion()) };
    });
    function rp(n) { return rest[n] ? rest[n].p : V(); }
    var hipC0 = rp('LeftUpLeg').clone().add(rp('RightUpLeg')).multiplyScalar(0.5);
    var up0 = rp('Spine2').clone().sub(rp('Hips')).normalize(), fwd0 = perp(V(1, 0, 0), up0).normalize();
    var R0torso = frameQuat(up0, fwd0).invert();
    var hipsOff = rp('Hips').clone().sub(hipC0);
    // palma en reposo (normal hacia la palma) por lado
    function restPalm(side) {
      var h = rp(side + 'Hand'), mid = rp(side + 'HandMiddle1'), idx = rp(side + 'HandIndex1'), pk = rp(side + 'HandPinky1');
      var dir = mid.clone().sub(h).normalize(), across = idx.clone().sub(pk).normalize();
      var n = dir.clone().cross(across).normalize();
      // la palma apunta hacia el cuerpo/abajo en la pose A: si apunta hacia fuera, invertir
      var outward = V(0, 0, side === 'Left' ? -1 : 1);
      if (n.dot(outward) > 0) n.multiplyScalar(-1);
      return n;
    }
    var palm0 = { Left: restPalm('Left'), Right: restPalm('Right') };

    function setWorldQuat(b, qw) {
      b.parent.getWorldQuaternion(_q1);
      b.quaternion.copy(_q1.invert().multiply(qw));
      b.updateMatrixWorld(true);
    }
    function aim(name, child, d1, s0, s1) {
      var b = bones[name]; if (!b || !rest[child]) return;
      var d0 = rp(child).clone().sub(rp(name)).normalize();
      var R = frameQuat(d1, s1).multiply(frameQuat(d0, s0).invert());
      setWorldQuat(b, R.multiply(rest[name].q.clone()));
    }
    function rot(name, R) { var b = bones[name]; if (b) setWorldQuat(b, R.clone().multiply(rest[name].q.clone())); }
    // como aim(), pero con la dirección de reposo dada (para la última falange, que no tiene hueso hijo)
    function aimD(name, d0, d1, s0, s1) {
      var b = bones[name]; if (!b) return;
      setWorldQuat(b, frameQuat(d1, s1).multiply(frameQuat(d0, s0).invert()).multiply(rest[name].q.clone()));
    }
    // falanges: dirección y largo en reposo (la 3ª se prolonga desde la 2ª)
    var fingerSeg = {};
    ['Left', 'Right'].forEach(function (S) {
      ['Index', 'Middle', 'Ring', 'Pinky'].forEach(function (F) {
        var p1 = rest[S + 'Hand' + F + '1'], p2 = rest[S + 'Hand' + F + '2'], p3 = rest[S + 'Hand' + F + '3'];
        if (!p1 || !p2 || !p3) return;
        var a = p2.p.clone().sub(p1.p), b = p3.p.clone().sub(p2.p);
        fingerSeg[S + F] = { 1: { d0: a.clone().normalize(), L: a.length() }, 2: { d0: b.clone().normalize(), L: b.length() }, 3: { d0: b.clone().normalize(), L: b.length() * 0.75 } };
      });
    });
    function worldPos(name) { return new T.Vector3().setFromMatrixPosition(bones[name].matrixWorld); }

    function pose(j) {
      var Rt = frameQuat(j.up, j.fwd).multiply(R0torso);
      // cadera (raíz)
      var hips = bones.Hips;
      var hp = j.hip.clone().add(hipsOff.clone().applyQuaternion(Rt));
      hips.parent.updateMatrixWorld(true);
      hips.position.copy(hips.parent.worldToLocal(hp));
      var RtT = frameQuat(j.up, j.fwdT || j.fwd).multiply(R0torso), RtM = Rt.clone().slerp(RtT, 0.5);
      var RtP = frameQuat(j.upP || j.up, j.fwd).multiply(R0torso);
      rot('Hips', RtP); rot('Spine', RtP.clone().slerp(RtT, 0.3)); rot('Spine1', RtP.clone().slerp(RtT, 0.65)); rot('Spine2', RtT);
      var Rh = frameQuat(j.headUp, j.headFwd).multiply(R0torso);
      rot('Neck', RtT.clone().slerp(Rh, 0.5)); rot('Head', Rh);
      ['Left', 'Right'].forEach(function (S) {
        var k = S === 'Left' ? 'L' : 'R';
        // clavícula: apunta al hombro (encogimientos)
        var shB = worldPos(S + 'Shoulder');
        var upA = j.el[k].clone().sub(j.sho[k]).normalize(), elev = Math.acos(clamp(upA.dot(j.up.clone().negate()), -1, 1));
        var eu = clamp((elev - rad(70)) / rad(100), 0, 1); eu = eu * eu * (3 - 2 * eu);
        var shoT = j.sho[k].clone().add(j.up.clone().multiplyScalar(0.042 * eu)).add(j.fwd.clone().multiplyScalar(-0.012 * eu));
        aim(S + 'Shoulder', S + 'Arm', shoT.sub(shB), V(0, 1, 0), j.up);
        var a0 = worldPos(S + 'Arm'), el = j.el[k], hand = j.hand[k], FAf = 0;
        // con agarre, el codo se recalcula con las medidas del modelo (antebrazo + mano hasta la raíz de los dedos): si no, la barra queda en la muñeca
        if (j.handMode[k] !== 'flat' && j.handMode[k] !== 'relax' && !(j.autoRelax && j.autoRelax[k]) && !(j.armSup && j.armSup[k])) {
          var UAm = rp(S + 'ForeArm').distanceTo(rp(S + 'Arm')), FAf = rp(S + 'Hand').distanceTo(rp(S + 'ForeArm')), HLm = 0.86 * rp(S + 'HandMiddle1').distanceTo(rp(S + 'Hand'));
          var flex0 = 180 - deg(a0.clone().sub(el).angleTo(hand.clone().sub(el))), sgk = k === 'L' ? -1 : 1;
          var faOf = function () { // antebrazo + mano hasta el agarre (la mano puede ir doblada: el agarre no está en la línea del antebrazo)
            if (j.fdT && j.fdT[k]) return j.fdT[k].clone().multiplyScalar(FAf).add(j.handDir[k].clone().multiplyScalar(HLm)).add(j.palm[k].clone().multiplyScalar(GRIP_R + 0.011)).length(); // muñeca doblada: medidas con el antebrazo real
            var fd0 = hand.clone().sub(el).normalize(), hd0 = j.handDir[k].clone();
            var wl0 = (j.wrist && j.wrist[k]) ? 85 : 35; if (hd0.angleTo(fd0) > rad(wl0)) { var ax0 = fd0.clone().cross(hd0); if (ax0.lengthSq() > 1e-8) hd0 = fd0.clone().applyAxisAngle(ax0.normalize(), rad(wl0)); }
            return fd0.multiplyScalar(FAf).add(hd0.multiplyScalar(HLm)).add(j.palm[k].clone().multiplyScalar(GRIP_R + 0.011)).length();
          };
          // el brazo del modelo es más largo que el del esqueleto: el hombro (escápula) baja o se retrae hasta 5 cm para que el codo conserve su ángulo
          var FAm = faOf(), Lreq = Math.sqrt(UAm * UAm + FAm * FAm + 2 * UAm * FAm * Math.cos(rad(flex0))), sSh = clamp(Lreq - hand.distanceTo(a0), 0, flex0 < 30 ? 0.085 : 0.05); // brazo que debe quedar recto (bloqueo de press, colgado): el omóplato cede más
          if (sSh > 0.002) { aim(S + 'Shoulder', S + 'Arm', a0.clone().add(a0.clone().sub(hand).normalize().multiplyScalar(sSh)).sub(shB), V(0, 1, 0), j.up); a0 = worldPos(S + 'Arm'); }
          var sOv = clamp(hand.distanceTo(a0) - (UAm + FAm) + 0.003, 0, 0.05); // mano más lejos que el brazo del modelo: el omóplato se acerca a ella (encogimiento arriba, depresión al colgar)
          if (sOv > 0.002) { aim(S + 'Shoulder', S + 'Arm', a0.clone().add(hand.clone().sub(a0).normalize().multiplyScalar(sOv)).sub(shB), V(0, 1, 0), j.up); a0 = worldPos(S + 'Arm'); }
          for (var ri = 0; ri < 4; ri++) {
            if (ri) FAm = faOf();
            var dH = hand.distanceTo(a0), flexOf = function (F) { return 180 - deg(Math.acos(clamp((UAm * UAm + F * F - dH * dH) / (2 * UAm * F), -1, 1))); };
            if (flexOf(FAm) > flex0 + 8) { var fLo = Math.max(0.05, dH - UAm), fHi = FAm; for (var bi = 0; bi < 12; bi++) { var fm = (fLo + fHi) / 2; if (flexOf(fm) > flex0 + 8) fHi = fm; else fLo = fm; } FAm = fLo; } // lo que no cubre el hombro lo absorbe el agarre, no el codo
            var axh = hand.clone().sub(a0).normalize(), po = el.clone().sub(a0); po.sub(axh.clone().multiplyScalar(po.dot(axh))); // mismo plano del codo que el cálculo original: sin vueltas
            po = po.lengthSq() > 1e-8 ? po.normalize() : V(-0.2, -1, 0.7 * sgk);
            el = ik(a0, hand, UAm, FAm, po, 0, V(-0.2, -1, 0.7 * sgk))[0]; // sin suavizado: el codo ya viene suavizado del primer cálculo
          }
        }
        var fdir = hand.clone().sub(el).normalize(), udir = el.clone().sub(a0).normalize();
        if (j.fdT && j.fdT[k] && FAf) { var sumD = j.fdT[k].clone().multiplyScalar(FAf).add(j.handDir[k].clone().multiplyScalar(HLm)).add(j.palm[k].clone().multiplyScalar(GRIP_R + 0.011)).normalize(); fdir = j.fdT[k].clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(sumD, fdir)).normalize(); } // antebrazo fuera de la línea codo-agarre, como en el cálculo
        var wrist = el.clone().add(fdir.clone().multiplyScalar(FAW));
        // brazo: el plano de flexión del codo
        // giro del húmero: el pliegue del codo mira hacia donde se dobla el antebrazo;
        // con el brazo estirado mira hacia delante (como en la anatomía real), nunca sigue a la palma
        var udir0 = rp(S + 'ForeArm').clone().sub(rp(S + 'Arm')).normalize();
        var bend0 = perp(fwd0.clone().add(up0.clone().multiplyScalar(0.35)), udir0).normalize();
        // con el brazo colgando el pliegue mira al frente y gira con el brazo al subirlo: al frente mira arriba y sobre la cabeza, atrás y adentro (antes seguía al frente y el brazo daba un tirón al estirarse)
        var latS = j.fwd.clone().cross(j.up).normalize(); if (latS.dot(j.sho[k].clone().sub(j.sho[k === 'L' ? 'R' : 'L'])) < 0) latS.negate();
        var dn = j.up.clone().negate(), d0 = latS.multiplyScalar(.5).add(dn.clone().multiplyScalar(.6)).add(j.fwd.clone().multiplyScalar(.4)).normalize();
        var dflt = perp(j.fwd.clone().applyQuaternion(new T.Quaternion().setFromUnitVectors(dn, d0)).applyQuaternion(new T.Quaternion().setFromUnitVectors(d0, udir)), udir).normalize();
        var bendRaw = perp(fdir, udir), bl = bendRaw.length(), bw = j.pit ? ssm(0, 0.03, bl) : ssm(0.12, 0.4, bl);
        var bend = bw > 0 ? dflt.clone().multiplyScalar(1 - bw).add(bendRaw.normalize().multiplyScalar(bw)).normalize() : dflt.clone();
        // el antebrazo no gira más de 95° sobre el húmero (si no, la malla del codo se estrangula): el resto lo pone el húmero
        var sg2 = S === 'Left' ? 1 : -1, sAng = function (u, v, n) { return deg(Math.atan2(u.clone().cross(v).dot(n), u.dot(v))); }, pl = perp(j.palm[k], udir), pl0 = perp(palm0[S], udir0);
        if (pl.length() > 0.3 && bw < 1) {
          var tw = sg2 * (sAng(bend, pl.normalize(), udir) - sAng(bend0, pl0.normalize(), udir0)), wq = function (x, lo) { return ((x - lo) % 360 + 360) % 360 + lo; };
          if (j.twP == null) { tw = wq(tw, -215); tw = (tw - clamp(tw, -95, 95)) * ssm(0, 10, Math.min(tw + 215, 145 - tw)); } // cerca del corte no actúa, para no dar tirones
          else tw = wq(tw - j.twP, -180); // twP: giro fijo del antebrazo; el pliegue sigue a la palma
          bend.applyAxisAngle(udir, rad(sg2 * tw * (1 - (j.twP == null ? bw : bw * bw))));
        }
        // giro del húmero horneado (softArm): con el brazo recto el pliegue no tiene dirección propia y saltaba al doblar el codo; aquí el giro se reparte en el tiempo
        if (j.fold) bend = dflt.clone().applyAxisAngle(udir, rad(j.fold[k === 'L' ? 0 : 1])); else (j.foldAng = j.foldAng || {})[k] = [sAng(dflt, bend, udir), fdir.dot(udir) < 0 ? 1 : bl];
        aim(S + 'Arm', S + 'ForeArm', udir, bend0, bend);
        var relax = j.handMode[k] === 'relax' || (j.autoRelax && j.autoRelax[k] && j.handMode[k] === 'fist'), fist = j.handMode[k] !== 'flat' && !relax;
        var knuckle = j.handDir[k].clone().cross(j.palm[k]).normalize();
        // la muñeca sigue al antebrazo (sin quiebres hacia atrás): la mano se limita a ±35° respecto al antebrazo
        var hd = j.handDir[k].clone();
        var wlim = relax ? 8 : (j.wrist && j.wrist[k]) ? 85 : 35; // mano suelta: muñeca recta, sin caer
        if (hd.angleTo(fdir) > rad(wlim)) { var ax = fdir.clone().cross(hd); if (ax.lengthSq() > 1e-8) hd = fdir.clone().applyAxisAngle(ax.normalize(), rad(wlim)); }
        var palmN = j.palm[k];
        function poseBase(fd) {
          aim(S + 'ForeArm', S + 'Hand', fd, palm0[S], palmN);
          aim(S + 'Hand', S + 'HandMiddle1', hd, palm0[S], palmN);
        }
        poseBase(fdir);
        // el agarre queda en la palma, en la base de los dedos: se corrige la dirección del antebrazo
        if (fist) {
          for (var it = 0; it < 4; it++) {
            var pp = worldPos(S + 'Hand').lerp(worldPos(S + 'HandMiddle1'), 0.86).add(palmN.clone().multiplyScalar(GRIP_R + 0.011));
            var err = hand.clone().sub(pp);
            if (err.length() < 0.0002) break; // umbral fino: con uno grueso el número de pasos cambiaba entre fotogramas y el antebrazo saltaba
            fdir = worldPos(S + 'Hand').add(err).sub(el).normalize();
            poseBase(fdir);
          }
          var ppF = worldPos(S + 'Hand').lerp(worldPos(S + 'HandMiddle1'), 0.86).add(palmN.clone().multiplyScalar(GRIP_R + 0.011)), eF = hand.clone().sub(ppF); j.gripErr = j.gripErr || {}; j.gripErr[k] = [eF.length(), eF.dot(fdir)]; // pruebas: desvío final y su parte a lo largo del antebrazo
        }
        // dedos con contacto: cada falange se cierra hasta tocar el agarre (no atraviesa la barra ni a los otros dedos)
        var gAx = knuckle.clone();
        function hitsGrip(a, b) {
          for (var s = 0; s <= 4; s++) {
            var p = a.clone().lerp(b, s / 4).sub(hand);
            if (p.sub(gAx.clone().multiplyScalar(p.dot(gAx))).length() < GRIP_R + FING_R) return true;
          }
          return false;
        }
        // mano plana apoyada: dedos algo separados y relajados, con las yemas sobre el apoyo (sin atravesarlo)
        if (!fist && bones[S + 'HandIndex1'] && bones[S + 'HandPinky1']) {
          var radDir = worldPos(S + 'HandIndex1').sub(worldPos(S + 'HandPinky1')); radDir.sub(palmN.clone().multiplyScalar(radDir.dot(palmN))).normalize();
          var supN = palmN.clone().negate();
          var P0 = worldPos(S + 'Hand').lerp(worldPos(S + 'HandMiddle1'), 0.75).add(palmN.clone().multiplyScalar(0.013));
          var spreadA = relax ? { Index: -3, Middle: 0, Ring: 3, Pinky: 6 } : { Index: 9, Middle: 2, Ring: -5, Pinky: -12 }; // suelta: dedos juntos
          ['Index', 'Middle', 'Ring', 'Pinky'].forEach(function (F) {
            if (!fingerSeg[S + F]) return;
            var sp = rad(spreadA[F]), hdF = hd.clone().multiplyScalar(Math.cos(sp)).add(radDir.clone().multiplyScalar(Math.sin(sp))).normalize();
            var knF = hdF.clone().cross(palmN).normalize();
            function setF(a1) {
              var cum = 0, tip = null;
              (relax ? [a1, 40, 26] : [a1, 12, 8]).forEach(function (a, n) {
                var i = n + 1, name = S + 'Hand' + F + i, seg = fingerSeg[S + F][i];
                cum += a;
                var dirF = hdF.clone().applyAxisAngle(knF, rad(cum)), nrm = palmN.clone().applyAxisAngle(knF, rad(cum));
                aimD(name, seg.d0, dirF, palm0[S], nrm);
                if (i === 3) tip = worldPos(name).add(dirF.multiplyScalar(seg.L));
              });
              return tip.sub(P0).dot(supN);
            }
            if (relax) { setF({ Index: 30, Middle: 34, Ring: 38, Pinky: 42 }[F]); return; } // mano suelta: dedos juntos y semicerrados, sin cerrar el puño ni apoyar
            var lo = -35, hi = 40;
            for (var it2 = 0; it2 < 8; it2++) { var mid2 = (lo + hi) / 2; if (setF(mid2) > 0.006) lo = mid2; else hi = mid2; }
            setF((lo + hi) / 2);
          });
        }
        if (fist) ['Index', 'Middle', 'Ring', 'Pinky'].forEach(function (F) {
          var cum = 0;
          for (var i = 1; i <= 3; i++) {
            var name = S + 'Hand' + F + i, seg = fingerSeg[S + F][i];
            if (!bones[name] || !seg) continue;
            var setA = function (a) {
              var dirF = hd.clone().applyAxisAngle(knuckle, rad(cum + a)), nrm = palmN.clone().applyAxisAngle(knuckle, rad(cum + a));
              aimD(name, seg.d0, dirF, palm0[S], nrm);
              var p0 = worldPos(name);
              return [p0, p0.clone().add(dirF.multiplyScalar(seg.L))];
            };
            var maxA = fist ? [80, 100, 75][i - 1] : 0, a = maxA;
            if (fist) {
              var free = 0, hit = -1;
              for (var t = 10; t <= maxA + 0.1; t += 10) { var sg = setA(Math.min(t, maxA)); if (hitsGrip(sg[0], sg[1])) { hit = Math.min(t, maxA); break; } free = Math.min(t, maxA); }
              if (hit >= 0) { for (var r = 0; r < 3; r++) { var mid = (free + hit) / 2, sm = setA(mid); if (hitsGrip(sm[0], sm[1])) hit = mid; else free = mid; } a = free; }
            }
            setA(a); cum += a;
          }
        });
        // pulgar: rodea el agarre desde el otro lado y se detiene al tocarlo
        var Rhand = frameQuat(hd, palmN).multiply(frameQuat(rp(S + 'HandMiddle1').clone().sub(rp(S + 'Hand')).normalize(), palm0[S]).invert());
        function setThumb(a) {
          var pts = [];
          ['Thumb1', 'Thumb2', 'Thumb3'].forEach(function (t, n) {
            var extra = new T.Quaternion().setFromAxisAngle(hd, (S === 'Left' ? -1 : 1) * rad(a * [0.6, 1.1, 1.5][n]));
            rot(S + 'Hand' + t, extra.multiply(Rhand));
          });
          var t1 = worldPos(S + 'HandThumb1'), t2 = worldPos(S + 'HandThumb2'), t3 = worldPos(S + 'HandThumb3');
          var tip = t3.clone().add(t3.clone().sub(t2).multiplyScalar(0.75));
          return [[t2, t3], [t3, tip]];
        }
        if (bones[S + 'HandThumb3']) {
          setThumb(0);
          if (!fist && bones[S + 'HandIndex1'] && bones[S + 'HandPinky1']) {
            // mano plana apoyada: el pulgar descansa sobre la superficie, hacia delante y al costado
            var rad1 = worldPos(S + 'HandIndex1').sub(worldPos(S + 'HandPinky1')); rad1.sub(palmN.clone().multiplyScalar(rad1.dot(palmN))).normalize();
            var tdir = hd.clone().multiplyScalar(0.55).add(rad1.clone().multiplyScalar(0.8)).add(palmN.clone().multiplyScalar(-0.12)).normalize();
            var tdir2 = hd.clone().multiplyScalar(0.8).add(rad1.clone().multiplyScalar(0.5)).add(palmN.clone().multiplyScalar(-0.1)).normalize();
            if (relax) { tdir = hd.clone().multiplyScalar(0.7).add(rad1.clone().multiplyScalar(0.45)).add(palmN.clone().multiplyScalar(0.35)).normalize(); tdir2 = hd.clone().multiplyScalar(0.6).add(rad1.clone().multiplyScalar(0.1)).add(palmN.clone().multiplyScalar(0.6)).normalize(); } // suelta: el pulgar descansa junto al índice
            var trf = rest[S + 'HandThumb3'].p.clone().sub(rest[S + 'HandThumb2'].p).normalize();
            aim(S + 'HandThumb1', S + 'HandThumb2', tdir, palm0[S], palmN);
            aim(S + 'HandThumb2', S + 'HandThumb3', tdir2, palm0[S], palmN);
            aimD(S + 'HandThumb3', trf, tdir2, palm0[S], palmN);
          }
          if (fist && bones[S + 'HandIndex2']) {
            // agarre de fuerza: el pulgar rodea el agarre por el lado contrario y se apoya sobre el índice
            var e1 = palmN.clone().negate(), e2 = hd.clone();
            var Cc = hand.clone().add(gAx.clone().multiplyScalar(worldPos(S + 'HandIndex1').sub(hand).dot(gAx)));
            var R2 = GRIP_R + FING_R * 1.15;
            function onC(a, b) { return Cc.clone().add(e1.clone().multiplyScalar(a).add(e2.clone().multiplyScalar(b)).normalize().multiplyScalar(R2)); }
            // cada falange llega al contorno del agarre según su largo real, avanzando en el sentido en que el pulgar lo rodea
            function wrapPt(from, L) {
              var d = from.clone().sub(Cc), u = d.dot(e1), v = d.dot(e2), ax = d.dot(gAx), th0 = Math.atan2(v, u), best = null, bd = -1;
              for (var s = 4; s <= 300; s += 4) {
                var th = th0 - rad(s), pu = R2 * Math.cos(th), pv = R2 * Math.sin(th), dd = Math.hypot(pu - u, pv - v);
                if (dd > bd) { bd = dd; best = th; }
                if (dd >= L) { best = th; break; }
              }
              return Cc.clone().add(gAx.clone().multiplyScalar(ax)).add(e1.clone().multiplyScalar(R2 * Math.cos(best))).add(e2.clone().multiplyScalar(R2 * Math.sin(best)));
            }
            var tr = rest[S + 'HandThumb3'].p.clone().sub(rest[S + 'HandThumb2'].p).normalize();
            aim(S + 'HandThumb1', S + 'HandThumb2', onC(0.35, -1).sub(worldPos(S + 'HandThumb1')), palm0[S], palmN);
            var q1 = worldPos(S + 'HandThumb1'), q2 = worldPos(S + 'HandThumb2');
            aim(S + 'HandThumb1', S + 'HandThumb2', wrapPt(q1, q2.distanceTo(q1)).sub(q1), palm0[S], palmN);
            q2 = worldPos(S + 'HandThumb2'); var q3 = worldPos(S + 'HandThumb3');
            aim(S + 'HandThumb2', S + 'HandThumb3', wrapPt(q2, q3.distanceTo(q2)).sub(q2), palm0[S], palmN);
            q2 = worldPos(S + 'HandThumb2'); q3 = worldPos(S + 'HandThumb3');
            aimD(S + 'HandThumb3', tr, wrapPt(q3, 0.75 * q3.distanceTo(q2)).sub(q3), palm0[S], palmN);
          }
        }
        // piernas: la rodilla mira hacia la punta del pie
        var ul = worldPos(S + 'UpLeg'), kn = j.knee[k], an = j.ank[k], fd = j.footDir[k], fu = j.footUp[k];
        var foot0 = rp(S + 'ToeBase').clone().sub(rp(S + 'Foot')); foot0.y = 0; foot0.normalize();
        // giro del muslo: la rótula mira hacia el frente de la rodilla (plano real de flexión);
        // con la pierna casi estirada se usa la dirección del pie
        var thD = kn.clone().sub(ul).normalize(), shD = an.clone().sub(kn).normalize();
        var pat = perp(shD, thD).negate(), pw = ssm(0.12, 0.35, pat.length());
        var fdP = perp(fd, thD); if (fdP.lengthSq() < 1e-6) fdP = perp(j.fwd, thD);
        fdP.normalize();
        var patDir = pw > 0 ? fdP.clone().multiplyScalar(1 - pw).add(pat.normalize().multiplyScalar(pw)).normalize() : fdP;
        aim(S + 'UpLeg', S + 'Leg', kn.clone().sub(ul), foot0, patDir);
        if (j.ball && j.ball[k] && an.y < 0.3) an = an.clone().add(V(0, 0.013 * ssm(0, 0.3, -fu.y), 0)); // de rodillas, empeine en el suelo: el grosor del pie no se hunde
        aim(S + 'Leg', S + 'Foot', an.clone().sub(worldPos(S + 'Leg')), foot0, fd);
        var tb0 = rp(S + 'ToeBase').clone().sub(rp(S + 'Foot'));
        var a = tb0.dot(foot0), bcomp = tb0.y;
        var tb1 = fd.clone().multiplyScalar(a).add(fu.clone().multiplyScalar(bcomp));
        aim(S + 'Foot', S + 'ToeBase', tb1, V(0, 1, 0), fu);
        var Rf = frameQuat(fd, fu).multiply(frameQuat(foot0, V(0, 1, 0)).invert());
        // sobre la bola del pie los dedos se doblan y quedan planos sobre el apoyo
        if (j.ball && j.ball[k]) { var fdFlat = V(fd.x, 0, fd.z); if (fdFlat.lengthSq() > 1e-6 && (fu.y > 0 || an.y < 0.3)) Rf.slerp(frameQuat(fdFlat.normalize(), V(0, fu.y < 0 ? -1 : 1, 0)).multiply(frameQuat(foot0, V(0, 1, 0)).invert()), ssm(0, 0.3, Math.abs(fu.y))); }
        rot(S + 'ToeBase', Rf);
      });
    }
    return { pose: pose, wrap: wrap };
  }

  // ---------------------------------------------------------------------------
  //  Escena
  // ---------------------------------------------------------------------------
  var PAINT = {
"bench":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"floorPress":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"chestPress":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"benchFeetUp":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"benchPause":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"benchLarsen":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"chestPressConverge":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"benchSqueeze":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"bandChestPress":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"cablePress":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF","triLat","triMed"]},
"pushup":{"p":["pecsM"],"s":["pecsL","deltsF","triLat","triMed","serratus","absU","absM","absL","pecMinor"]},
"pushupWeighted":{"p":["pecsM"],"s":["pecsL","deltsF","triLat","triMed","serratus","absU","absM","absL","pecMinor"]},
"pushupKnee":{"p":["pecsM"],"s":["pecsL","deltsF","triLat","triMed","serratus","absU","absM","absL"]},
"pushupRings":{"p":["pecsM"],"s":["pecsL","deltsF","triLat","triMed","serratus","absU","absM","absL"]},
"pushupClap":{"p":["pecsM"],"s":["pecsL","deltsF","triLat","triMed","serratus","absU","absM","absL"]},
"pushupOneArm":{"p":["pecsM"],"s":["triLong","triLat","triMed","deltsF","absU","absM","absL","oblUp","oblLow","oblInt"]},
"benchWide":{"p":["pecsM","pecsL"],"s":["deltsF","triLat"]},
"pushupWide":{"p":["pecsM","pecsL"],"s":["deltsF","triLat"]},
"fly":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"cableFly":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"cableFlySeated":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"cableFlyOne":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"bandFly":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"trxFly":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"pecDeck":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"pecDeckFly":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"aroundWorldDb":{"p":["pecsM"],"s":["pecsU","pecsL","deltsF"]},
"svendPress":{"p":["pecsM"],"s":["deltsF","triMed"]},
"pecStretch":{"p":["pecsM","pecsU"],"s":["deltsF"]},
"incline":{"p":["pecsU"],"s":["pecsM","deltsF","triLat","triMed"]},
"chestPressIncline":{"p":["pecsU"],"s":["pecsM","deltsF","triLat","triMed"]},
"pushupDecline":{"p":["pecsU"],"s":["pecsM","deltsF","triLat","triMed"]},
"flyIncline":{"p":["pecsU"],"s":["pecsM","deltsF"]},
"cableFlyLow":{"p":["pecsU"],"s":["pecsM","deltsF"]},
"benchGuillotine":{"p":["pecsU","pecsM"],"s":["deltsF","triLat"]},
"decline":{"p":["pecsL"],"s":["pecsM","triLat","triMed","deltsF"]},
"declineSmith":{"p":["pecsL"],"s":["pecsM","triLat","triMed","deltsF"]},
"chestPressDecline":{"p":["pecsL"],"s":["pecsM","triLat","triMed","deltsF"]},
"pushupIncline":{"p":["pecsL","pecsM"],"s":["deltsF","triLat"]},
"flyDecline":{"p":["pecsL"],"s":["pecsM","deltsF"]},
"cableFlyHigh":{"p":["pecsL"],"s":["pecsM","deltsF"]},
"dip":{"p":["pecsL"],"s":["triLat","triLong","triMed","deltsF","pecsM","pecMinor"]},
"dipWeighted":{"p":["pecsL"],"s":["triLat","triLong","triMed","deltsF","pecsM","pecMinor"]},
"dipAssisted":{"p":["pecsL"],"s":["triLat","triLong","triMed","deltsF","pecsM","pecMinor"]},
"dipRings":{"p":["pecsL"],"s":["triLat","triLong","triMed","deltsF","pecsM","pecMinor"]},
"pushdown":{"p":["triLat","triMed"],"s":["triLong"]},
"pushdownRope":{"p":["triLat"],"s":["triLong","triMed"]},
"pushdownOneArm":{"p":["triLat"],"s":["triLong","triMed"]},
"pushdownReverse":{"p":["triMed"],"s":["triLong","triLat"]},
"skullCrusher":{"p":["triLong"],"s":["triLat","triMed"]},
"ohExt":{"p":["triLong"],"s":["triLat","triMed"]},
"ohExtSeated":{"p":["triLong"],"s":["triLat","triMed"]},
"trxTriceps":{"p":["triLong"],"s":["triLat","triMed"]},
"kickback":{"p":["triLat"],"s":["triLong","triMed"]},
"tatePress":{"p":["triLat"],"s":["triLong","triMed"]},
"benchDip":{"p":["triLat","triMed"],"s":["triLong","pecsL","deltsF","pecMinor"]},
"floorDip":{"p":["triLat","triMed"],"s":["triLong","pecsL","deltsF"]},
"dipMachine":{"p":["triLat","triMed"],"s":["triLong","pecsL","deltsF","pecMinor"]},
"dipTriceps":{"p":["triLat","triMed"],"s":["triLong","pecsL","deltsF","pecMinor"]},
"dipTricepsAssisted":{"p":["triLat","triMed"],"s":["triLong","pecsL","deltsF","pecMinor"]},
"dipTricepsWeighted":{"p":["triLat","triMed"],"s":["triLong","pecsL","deltsF","pecMinor"]},
"benchClose":{"p":["triLat","triMed"],"s":["triLong","pecsM","deltsF"]},
"benchJM":{"p":["triLat","triMed"],"s":["triLong","pecsM","deltsF"]},
"pushupClose":{"p":["triLat","triMed"],"s":["triLong","pecsM","deltsF"]},
"pushupDiamond":{"p":["triLat","triMed"],"s":["triLong","pecsM","deltsF"]},
"curl":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlAlt":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlOne":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlPlate":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlKb":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlCableOne":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlEz":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curl21":{"p":["bicLong","bicShort"],"s":["brachialis","brachiorad","flexRad","flexUln"]},
"curlIncline":{"p":["bicLong"],"s":["bicShort","brachialis"]},
"curlBayesian":{"p":["bicLong"],"s":["bicShort","brachialis"]},
"curlDrag":{"p":["bicLong"],"s":["bicShort","brachialis"]},
"preacherCurl":{"p":["bicShort"],"s":["bicLong","brachialis"]},
"concentrationCurl":{"p":["bicShort","bicLong"],"s":["brachialis"]},
"curlSpider":{"p":["bicShort"],"s":["bicLong","brachialis"]},
"curlWaiter":{"p":["bicShort"],"s":["bicLong","brachialis"]},
"cableCurlHigh":{"p":["bicShort"],"s":["bicLong","brachialis","deltsS"]},
"trxCurl":{"p":["bicShort","bicLong"],"s":["brachialis","deltsR","absU","absM","absL"]},
"curlHammer":{"p":["brachialis","brachiorad"],"s":["bicLong","extRad"]},
"curlRope":{"p":["brachialis","brachiorad"],"s":["bicLong","extRad"]},
"curlHammerBand":{"p":["brachialis","brachiorad"],"s":["bicLong","extRad"]},
"curlInclineHammer":{"p":["brachialis","brachiorad"],"s":["bicLong","extRad"]},
"curlCross":{"p":["brachialis","brachiorad"],"s":["bicLong","extRad"]},
"curlReverse":{"p":["brachiorad","brachialis"],"s":["extRad","extUln","bicLong"]},
"concentrationCurlRev":{"p":["brachiorad","brachialis"],"s":["extRad","extUln","bicLong"]},
"preacherCurlRev":{"p":["brachiorad","brachialis"],"s":["extRad","extUln","bicLong"]},
"curlZottman":{"p":["bicLong","bicShort"],"s":["brachiorad","extRad","extUln"]},
"bicepStretch":{"p":["bicLong","bicShort"],"s":["deltsF","pecsM"]},
"wristCurl":{"p":["flexRad","flexUln"],"s":[]},
"wristCurlRev":{"p":["extRad","extUln"],"s":[]},
"wristCurlBehind":{"p":["flexRad","flexUln"],"s":["brachiorad"]},
"wristRoller":{"p":["flexRad","flexUln","extRad","extUln"],"s":["deltsF"]},
"deadHang":{"p":["flexRad","flexUln"],"s":["latsUp","latsLow","deltsR"]},
"ohp":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"ohpSeated":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"ohpMachine":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"ohpSmith":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"ohpZ":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"arnoldPress":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"kbPress":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"landminePress":{"p":["deltsF"],"s":["deltsS","triLong","triLat","trapsU","serratus"]},
"pushPress":{"p":["deltsF"],"s":["deltsS","triLat","pecsU","rectFem","vastLat","vastMed","gluteUp","gluteLow","vastInt"]},
"pikePushup":{"p":["deltsF"],"s":["triLat","triLong","deltsS","trapsU"]},
"hspu":{"p":["deltsF"],"s":["triLat","triLong","deltsS","trapsU"]},
"handstand":{"p":["deltsF"],"s":["trapsU","triMed","serratus","absU","absM","absL"]},
"pressBehindNeck":{"p":["deltsF","deltsS"],"s":["triLat","trapsU"]},
"pressBradford":{"p":["deltsF","deltsS"],"s":["triLat","trapsU"]},
"kbHalo":{"p":["deltsS","deltsF"],"s":["triLong","trapsU","absU","absM","absL"]},
"frontRaisePlate":{"p":["deltsF"],"s":["pecsU","deltsS"]},
"frontRaiseBand":{"p":["deltsF"],"s":["pecsU","deltsS"]},
"plateOverhead":{"p":["deltsF"],"s":["pecsU","deltsS"]},
"trxFrontRaise":{"p":["deltsF"],"s":["pecsU","deltsS"]},
"lateral":{"p":["deltsF"],"s":["pecsU","deltsS"]},
"lateralRaise":{"p":["deltsS"],"s":["deltsF","trapsU"]},
"lateralRaiseCable":{"p":["deltsS"],"s":["deltsF","trapsU"]},
"lateralRaiseMachine":{"p":["deltsS"],"s":["deltsF","trapsU"]},
"lateralRaiseBand":{"p":["deltsS"],"s":["deltsF","trapsU"]},
"lateralRaiseSeated":{"p":["deltsS"],"s":["deltsF","trapsU"]},
"lateralLeanAway":{"p":["deltsS"],"s":["deltsF","trapsU"]},
"uprightRow":{"p":["deltsS","trapsU"],"s":["deltsF","bicLong"]},
"uprightRowDb":{"p":["deltsS","trapsU"],"s":["deltsF","bicLong"]},
"uprightRowKb":{"p":["deltsS","trapsU"],"s":["deltsF","bicLong"]},
"reverseFlyDb":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS","teresMinor"]},
"reverseFlyMachine":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS","teresMinor"]},
"reverseFlyCable":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS","teresMinor"]},
"reverseFlyCableOne":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS","teresMinor"]},
"reverseFlyChest":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS","teresMinor"]},
"bandPullApart":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS","teresMinor"]},
"deltStretch":{"p":["deltsR"],"s":["infraspinatus","rhomboids","trapsM","deltsS"]},
"facePull":{"p":["deltsR","infraspinatus"],"s":["rhomboids","trapsM","deltsS","brachialis","teresMinor"]},
"extRotCable":{"p":["infraspinatus"],"s":["deltsR","teresMinor"]},
"yRaise":{"p":["trapsL","deltsS"],"s":["deltsF"]},
"shrug":{"p":["trapsU"],"s":["flexRad","flexUln"]},
"jumpShrug":{"p":["trapsU"],"s":["flexRad","flexUln"]},
"kelsoShrug":{"p":["rhomboids","trapsM","trapsL"],"s":["deltsR","latsUp"]},
"scapPullup":{"p":["rhomboids","trapsM","trapsL"],"s":["deltsR","latsUp"]},
"highPull":{"p":["trapsU","deltsS"],"s":["deltsF","gluteUp","gluteLow","hamLat","semiTend","semiMem"]},
"pullup":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pullupWeighted":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pullupAssisted":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pullupBand":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pullupWide":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pullupRings":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"negativePullup":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"kippingPullup":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pulldown":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"bandPulldown":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"bandPulldownKneel":{"p":["latsUp","latsLow","teresMajor"],"s":["bicLong","brachialis","deltsR","trapsL","rhomboids"]},
"pulldownOneArm":{"p":["latsLow","latsUp"],"s":["teresMajor","brachialis","bicLong","trapsM","rhomboids","deltsR"]},
"pullupSternum":{"p":["latsLow","latsUp"],"s":["teresMajor","brachialis","bicLong","trapsM","rhomboids","deltsR"]},
"pulldownClose":{"p":["latsLow","latsUp"],"s":["teresMajor","brachialis","bicLong","trapsM","rhomboids","deltsR"]},
"pullupNeutral":{"p":["latsLow","latsUp"],"s":["teresMajor","brachialis","bicLong","trapsM","rhomboids","deltsR"]},
"chinup":{"p":["latsLow","latsUp"],"s":["bicLong","bicShort","teresMajor","trapsL"]},
"chinupAssisted":{"p":["latsLow","latsUp"],"s":["bicLong","bicShort","teresMajor","trapsL"]},
"chinupWeighted":{"p":["latsLow","latsUp"],"s":["bicLong","bicShort","teresMajor","trapsL"]},
"pulldownUnder":{"p":["latsLow","latsUp"],"s":["bicLong","bicShort","teresMajor","trapsL"]},
"muscleUp":{"p":["latsUp","latsLow","triLong","triLat","triMed"],"s":["pecsL","bicLong","bicShort","absU","absM","absL"]},
"latStretch":{"p":["latsUp","latsLow"],"s":["triLong","deltsR"]},
"pullover":{"p":["latsUp","latsLow","teresMajor"],"s":["pecsL","triLong","serratus"]},
"pulloverBar":{"p":["latsUp","latsLow","teresMajor"],"s":["pecsL","triLong","serratus"]},
"pulloverMachine":{"p":["latsUp","latsLow","teresMajor"],"s":["pecsL","triLong","serratus"]},
"straightArmPulldown":{"p":["latsLow","latsUp"],"s":["teresMajor","triLong","serratus"]},
"straightArmPulldownRope":{"p":["latsLow","latsUp"],"s":["teresMajor","triLong","serratus"]},
"row":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"pendlayRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"tBarRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"tbarChestRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"seatedRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"seatedRowBar":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"invertedRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"trxRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"bandRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"rowDb":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"chestSupportedRow":{"p":["trapsM","rhomboids","latsUp","latsLow"],"s":["teresMajor","infraspinatus","deltsR","bicShort","brachialis","lowback"]},
"dbRow":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"dbRowKb":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"krocRow":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"meadowsRow":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"seatedRowOneArm":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"gorillaRow":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"renegadeRow":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"seatedRowMachine":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"lowRowMachine":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"rowYates":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"rowUnder":{"p":["latsLow","latsUp"],"s":["teresMajor","rhomboids","trapsM","deltsR","bicShort","brachialis"]},
"seatedRowWide":{"p":["trapsM","rhomboids","deltsR"],"s":["latsUp","teresMajor","infraspinatus","trapsL","bicLong"]},
"highRowMachine":{"p":["trapsM","rhomboids","deltsR"],"s":["latsUp","teresMajor","infraspinatus","trapsL","bicLong"]},
"frontLever":{"p":["latsUp","latsLow","absU","absM","absL"],"s":["deltsR","triLong","lowback"]},
"frontLeverRaise":{"p":["latsUp","latsLow","absU","absM","absL"],"s":["deltsR","triLong","lowback"]},
"hyperext":{"p":["lowback"],"s":["gluteLow","hamLat","semiTend","semiMem"]},
"hyperextWeighted":{"p":["lowback"],"s":["gluteLow","hamLat","semiTend","semiMem"]},
"backExtMachine":{"p":["lowback"],"s":["gluteLow","hamLat","semiTend","semiMem"]},
"superman":{"p":["lowback"],"s":["gluteLow","hamLat","semiTend","semiMem"]},
"reversePlank":{"p":["lowback","gluteLow"],"s":["hamLat","semiTend","semiMem","deltsR","triLong"]},
"birdDog":{"p":["lowback","gluteLow"],"s":["absL","deltsF","transverse"]},
"deadlift":{"p":["gluteLow","hamLat","semiTend","semiMem","lowback"],"s":["vastLat","vastMed","addLong","gracilis","addMagnus","trapsU","flexRad","flexUln","vastInt"]},
"deadliftSmith":{"p":["gluteLow","hamLat","semiTend","semiMem","lowback"],"s":["vastLat","vastMed","addLong","gracilis","addMagnus","trapsU","flexRad","flexUln","vastInt"]},
"deadliftPause":{"p":["gluteLow","hamLat","semiTend","semiMem","lowback"],"s":["vastLat","vastMed","addLong","gracilis","addMagnus","trapsU","flexRad","flexUln","vastInt"]},
"deadliftDeficit":{"p":["gluteLow","hamLat","semiTend","semiMem","lowback"],"s":["vastLat","vastMed","addLong","gracilis","addMagnus","trapsU","flexRad","flexUln","vastInt"]},
"bandDeadlift":{"p":["gluteLow","hamLat","semiTend","semiMem","lowback"],"s":["vastLat","vastMed","addLong","gracilis","addMagnus","trapsU","flexRad","flexUln","vastInt"]},
"deadliftSnatchGrip":{"p":["gluteLow","hamLat","semiTend","semiMem","lowback"],"s":["trapsM","trapsU","flexRad","flexUln"]},
"rackPull":{"p":["lowback","gluteUp","trapsU"],"s":["hamLat","semiTend","semiMem","flexRad","flexUln"]},
"sumoDeadlift":{"p":["gluteLow","addMagnus","vastLat","vastMed","vastInt"],"s":["addLong","hamLat","semiTend","semiMem","lowback","trapsU","flexRad","flexUln"]},
"trapBarDeadlift":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["hamLat","semiTend","semiMem","lowback","trapsU","flexRad","flexUln"]},
"rdl":{"p":["hamLat","semiTend","semiMem"],"s":["gluteLow","lowback","addMagnus"]},
"stiffLeg":{"p":["hamLat","semiTend","semiMem"],"s":["gluteLow","lowback","addMagnus"]},
"rdlKb":{"p":["hamLat","semiTend","semiMem"],"s":["gluteLow","lowback","addMagnus"]},
"goodMorning":{"p":["hamLat","semiTend","semiMem"],"s":["gluteLow","lowback","addMagnus"]},
"singleLegRdl":{"p":["hamLat","semiTend","semiMem","gluteLow"],"s":["gluteMed","lowback","gluteMin"]},
"singleLegRdlBar":{"p":["hamLat","semiTend","semiMem","gluteLow"],"s":["gluteMed","lowback","gluteMin"]},
"singleLegRdlKb":{"p":["hamLat","semiTend","semiMem","gluteLow"],"s":["gluteMed","lowback","gluteMin"]},
"pullThrough":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","lowback","absU","absM","absL"]},
"swing":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","lowback","absU","absM","absL"]},
"swingDb":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","lowback","absU","absM","absL"]},
"kbSwingOne":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","lowback","absU","absM","absL"]},
"cleanPull":{"p":["gluteLow","hamLat","semiTend","semiMem","trapsU"],"s":["rectFem","vastLat","vastMed","lowback","vastInt"]},
"reverseHyper":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","lowback"]},
"hipThrust":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"hipThrustMachine":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"hipThrustSingle":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"hipThrustDb":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"hipThrustBW":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"hipThrustSmith":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"gluteBridge":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"gluteBridgeSingle":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"gluteBridgeBar":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"gluteBridgeBarPartial":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem","vastMed"]},
"hipThrustBand":{"p":["gluteUp","gluteLow","gluteMed","gluteMin"],"s":["addLong","gracilis","addMagnus","hamLat","semiTend","semiMem"]},
"gluteBridgeBand":{"p":["gluteUp","gluteLow","gluteMed","gluteMin"],"s":["addLong","gracilis","addMagnus","hamLat","semiTend","semiMem"]},
"frogPump":{"p":["gluteUp","gluteLow","gluteMed","gluteMin"],"s":["addLong","gracilis","addMagnus","hamLat","semiTend","semiMem"]},
"gluteKickback":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem"]},
"gluteKickbackMachine":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem"]},
"donkeyKick":{"p":["gluteLow","gluteUp"],"s":["hamLat","semiTend","semiMem"]},
"abductionMachine":{"p":["gluteMed","tfl","gluteMin"],"s":["gluteUp"]},
"bandAbduction":{"p":["gluteMed","tfl","gluteMin"],"s":["gluteUp"]},
"clamshell":{"p":["gluteMed","gluteMin"],"s":["gluteUp","tfl"]},
"fireHydrant":{"p":["gluteMed","gluteMin"],"s":["gluteUp","tfl"]},
"sideLegRaise":{"p":["gluteMed","tfl","gluteMin"],"s":["gluteUp"]},
"bandLateralWalk":{"p":["gluteMed","tfl","gluteMin"],"s":["gluteUp"]},
"adductionMachine":{"p":["addLong","addMagnus","gracilis"],"s":[]},
"curtsyLunge":{"p":["gluteMed","gluteLow","vastMed","gluteMin"],"s":["rectFem","vastLat","addLong","gracilis","addMagnus","vastInt"]},
"legCurl":{"p":["hamLat","semiTend","semiMem"],"s":["calfMed","calfLat","sartorius","gracilis"]},
"legCurlStanding":{"p":["hamLat","semiTend","semiMem"],"s":["calfMed","calfLat","sartorius","gracilis"]},
"legCurlDb":{"p":["hamLat","semiTend","semiMem"],"s":["calfMed","calfLat","sartorius","gracilis"]},
"legCurlSeated":{"p":["hamLat","semiTend","semiMem"],"s":["calfMed","calfLat","sartorius","gracilis"]},
"nordic":{"p":["hamLat","semiTend","semiMem"],"s":["gluteLow","calfMed","calfLat"]},
"ballLegCurl":{"p":["hamLat","semiTend","semiMem"],"s":["gluteLow","calfMed","calfLat"]},
"legExt":{"p":["rectFem","vastLat","vastMed","vastInt"],"s":[]},
"legExtSingle":{"p":["rectFem","vastLat","vastMed","vastInt"],"s":[]},
"sissySquat":{"p":["rectFem","vastMed"],"s":["vastLat","sartorius","hipFlex","absU","absM","absL","vastInt"]},
"sissySquatWeighted":{"p":["rectFem","vastMed"],"s":["vastLat","sartorius","hipFlex","absU","absM","absL","vastInt"]},
"frontSquat":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"frontSquatBar":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"frontSquatSmith":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"squatSafetyBar":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"hackSquat":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"pendulumSquat":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"beltSquat":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","addLong","gracilis","addMagnus"]},
"squat":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"squatDb":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"squatBW":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"squatPause":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"boxSquat":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"bandSquat":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"trxSquat":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"wallSit":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"legPress":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"legPressHoriz":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"legPressSingle":{"p":["vastLat","vastMed","vastInt"],"s":["rectFem","gluteLow","addLong","gracilis","addMagnus"]},
"sumoSquat":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"sumoSquatBar":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"sumoSquatKb":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"sumoSquatDb":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"cossackSquat":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"lateralLunge":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"lateralLungeBW":{"p":["addMagnus","addLong","vastMed","gluteLow"],"s":["gracilis","vastLat","hamLat","semiTend","semiMem","vastInt"]},
"lunge":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"lungeBar":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"lungeBW":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"lungeAlt":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"lungeSmith":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"reverseLunge":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"reverseLungeBar":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"reverseLungeBW":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"reverseLungeDeficit":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"walkingLungeBW":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"walkingLungeBag":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"splitSquat":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"bulgarian":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"bulgarianBar":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"stepUp":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"stepUpBW":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"lateralStepUp":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"jumpLunge":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","addLong","gracilis","addMagnus","gluteMed","gluteMin"]},
"pistol":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","gluteMed","absU","absM","absL","gluteMin"]},
"pistolAssisted":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["rectFem","gluteMed","absU","absM","absL","gluteMin"]},
"jumpSquat":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["calfMed","calfLat","hamLat","semiTend","semiMem"]},
"boxJump":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["calfMed","calfLat","hamLat","semiTend","semiMem"]},
"tuckJump":{"p":["rectFem","vastLat","vastMed","gluteLow","hipFlex","vastInt"],"s":["calfMed","calfLat","absL"]},
"lungeOverhead":{"p":["vastLat","vastMed","gluteLow","vastInt"],"s":["deltsF","absU","absL"]},
"zercher":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["absU","absM","absL","trapsU","bicShort"]},
"ohSquat":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["deltsF","trapsU","absU","absM","absL","triLat"]},
"calf":{"p":["calfMed","calfLat"],"s":["soleus"]},
"calfPress":{"p":["calfMed","calfLat"],"s":["soleus"]},
"calfBar":{"p":["calfMed","calfLat"],"s":["soleus"]},
"calfSingleBar":{"p":["calfMed","calfLat"],"s":["soleus"]},
"calfSingleBW":{"p":["calfMed","calfLat"],"s":["soleus"]},
"calfDbSingle":{"p":["calfMed","calfLat"],"s":["soleus"]},
"seatedCalf":{"p":["soleus"],"s":["calfMed","calfLat"]},
"seatedCalfDb":{"p":["soleus"],"s":["calfMed","calfLat"]},
"tibialisRaise":{"p":["tibialis"],"s":["peroneals"]},
"crunch":{"p":["absU","absM"],"s":["absL","oblUp","oblLow","oblInt"]},
"cableCrunch":{"p":["absU","absM"],"s":["absL","oblUp","oblLow","oblInt"]},
"machineCrunch":{"p":["absU","absM"],"s":["absL","oblUp","oblLow","oblInt"]},
"crunchWeighted":{"p":["absU","absM"],"s":["absL","oblUp","oblLow","oblInt"]},
"reverseCrunch":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"legRaise":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"lyingKneeRaise":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"flutterKick":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"scissorKick":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"hangKnee":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"hangLeg":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"captainKneeRaise":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"captainLegRaise":{"p":["absL","hipFlex"],"s":["absM","rectFem","sartorius","tfl"]},
"toesToBar":{"p":["absL","absU","hipFlex"],"s":["latsUp","latsLow","flexRad","flexUln"]},
"lSit":{"p":["absL","hipFlex"],"s":["rectFem","triMed","transverse"]},
"mountainClimber":{"p":["hipFlex","absL"],"s":["absM","deltsF","rectFem","tfl","sartorius"]},
"trxJackknife":{"p":["hipFlex","absL"],"s":["absM","deltsF","rectFem","tfl","sartorius"]},
"highKnees":{"p":["hipFlex","absL"],"s":["absM","deltsF","rectFem","tfl","sartorius"]},
"plank":{"p":["absU","absM","absL","transverse"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"plankWeighted":{"p":["absU","absM","absL","transverse"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"hollowHold":{"p":["absU","absM","absL","transverse"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"hollowRock":{"p":["absU","absM","absL","transverse"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"abWheel":{"p":["absU","absM","absL","transverse"],"s":["oblUp","oblLow","serratus","latsLow","hipFlex","oblInt"]},
"dragonFlag":{"p":["absU","absM","absL"],"s":["oblUp","oblLow","hipFlex","oblInt","transverse"]},
"sitUp":{"p":["absU","absM","absL"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"sitUpWeighted":{"p":["absU","absM","absL"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"vUp":{"p":["absU","absM","absL"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"deadBug":{"p":["absU","absM","absL","transverse"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"pilates":{"p":["absU","absM","absL"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"toeTouch":{"p":["absU","absM"],"s":["oblUp","oblLow","hipFlex","oblInt"]},
"shoulderTap":{"p":["absU","absM","absL","oblUp","oblLow"],"s":["deltsF","gluteUp","oblInt","transverse"]},
"spiderman":{"p":["absU","absM","absL","oblUp","oblLow"],"s":["deltsF","gluteUp","oblInt"]},
"plankLegLift":{"p":["absU","absM","absL","oblUp","oblLow"],"s":["deltsF","gluteUp","oblInt","transverse"]},
"crunchOblique":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"bicycleCrunch":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"heelTouch":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"torsoRotationMachine":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"russianTwist":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"russianTwistBW":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"russianTwistPlate":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","oblInt"]},
"sideBend":{"p":["oblLow","oblUp"],"s":["absM","serratus","oblInt"]},
"sideBendDb":{"p":["oblLow","oblUp"],"s":["absM","serratus","oblInt"]},
"sidePlank":{"p":["oblLow","oblUp"],"s":["absM","serratus","oblInt","transverse"]},
"woodchop":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt"]},
"woodchopLowHigh":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt"]},
"woodchopBand":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt"]},
"mbRotThrow":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt"]},
"landmine180":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt"]},
"pallof":{"p":["oblUp","oblLow","transverse"],"s":["absU","absM","absL","deltsF","oblInt"]},
"pallofBand":{"p":["oblUp","oblLow","transverse"],"s":["absU","absM","absL","deltsF","oblInt"]},
"kbAroundWorld":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt"]},
"suitcaseCarry":{"p":["oblUp","oblLow"],"s":["absU","absM","absL","deltsF","oblInt","transverse"]},
"neckFlexion":{"p":["neckSCM"],"s":[]},
"neckFlexionWeighted":{"p":["neckSCM"],"s":[]},
"neckExtension":{"p":["neckBack"],"s":["trapsU"]},
"snatch":{"p":["gluteLow","rectFem","vastLat","vastMed","trapsU","vastInt"],"s":["hamLat","semiTend","semiMem","deltsS","lowback","absU","absM","absL"]},
"hangSnatch":{"p":["gluteLow","rectFem","vastLat","vastMed","trapsU","vastInt"],"s":["hamLat","semiTend","semiMem","deltsS","lowback","absU","absM","absL"]},
"powerSnatch":{"p":["gluteLow","rectFem","vastLat","vastMed","trapsU","vastInt"],"s":["hamLat","semiTend","semiMem","deltsS","lowback","absU","absM","absL"]},
"powerClean":{"p":["gluteLow","rectFem","vastLat","vastMed","trapsU","vastInt"],"s":["hamLat","semiTend","semiMem","deltsF","calfMed","calfLat","lowback"]},
"squatClean":{"p":["gluteLow","rectFem","vastLat","vastMed","trapsU","vastInt"],"s":["hamLat","semiTend","semiMem","deltsF","calfMed","calfLat","lowback"]},
"hangClean":{"p":["gluteLow","rectFem","vastLat","vastMed","trapsU","vastInt"],"s":["hamLat","semiTend","semiMem","deltsF","calfMed","calfLat","lowback"]},
"cleanPress":{"p":["gluteLow","rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["trapsU","triLat","hamLat","semiTend","semiMem","absU","absM","absL"]},
"cleanJerk":{"p":["gluteLow","rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["trapsU","triLat","hamLat","semiTend","semiMem","absU","absM","absL"]},
"splitJerk":{"p":["gluteLow","rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["trapsU","triLat","hamLat","semiTend","semiMem","absU","absM","absL"]},
"pressUnder":{"p":["rectFem","vastLat","vastMed","gluteLow","trapsU","vastInt"],"s":["deltsF","triLat"]},
"kbClean":{"p":["gluteLow","hamLat","semiTend","semiMem","deltsF"],"s":["trapsU","flexRad","flexUln","absU","absM","absL"]},
"kbSnatch":{"p":["gluteLow","hamLat","semiTend","semiMem","deltsF"],"s":["trapsU","flexRad","flexUln","absU","absM","absL"]},
"dbSnatch":{"p":["gluteLow","hamLat","semiTend","semiMem","deltsF"],"s":["trapsU","flexRad","flexUln","absU","absM","absL"]},
"thruster":{"p":["rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["gluteLow","triLat","absU","absM","absL"]},
"thrusterKb":{"p":["rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["gluteLow","triLat","absU","absM","absL"]},
"landmineSquatPress":{"p":["rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["gluteLow","triLat","absU","absM","absL"]},
"wallBall":{"p":["rectFem","vastLat","vastMed","deltsF","vastInt"],"s":["gluteLow","triLat","absU","absM","absL"]},
"burpee":{"p":["rectFem","vastLat","vastMed","gluteLow","pecsM","vastInt"],"s":["triLat","deltsF","absU","absM","absL"]},
"devilPress":{"p":["rectFem","vastLat","vastMed","gluteLow","pecsM","vastInt"],"s":["triLat","deltsF","absU","absM","absL"]},
"manMaker":{"p":["rectFem","vastLat","vastMed","gluteLow","pecsM","vastInt"],"s":["triLat","deltsF","absU","absM","absL"]},
"bearCrawl":{"p":["rectFem","vastLat","vastMed","deltsF","absL","vastInt"],"s":["triLat","hipFlex"]},
"turkishGetUp":{"p":["deltsF","absU","absM","absL","gluteMed","gluteMin"],"s":["oblUp","oblLow","triLat","rectFem","vastLat","vastMed","vastInt","oblInt","transverse"]},
"squatRow":{"p":["rectFem","vastLat","vastMed","latsUp","latsLow","vastInt"],"s":["gluteLow","deltsR","bicShort"]},
"ballSlam":{"p":["latsUp","latsLow","absU","absM","absL"],"s":["deltsF","triLong","gluteLow"]},
"run":{"p":["rectFem","vastLat","vastMed","hamLat","semiTend","semiMem","calfMed","calfLat","gluteLow","vastInt"],"s":[]},
"runOutdoor":{"p":["rectFem","vastLat","vastMed","hamLat","semiTend","semiMem","calfMed","calfLat","gluteLow","vastInt"],"s":[]},
"walk":{"p":["flexRad","flexUln","trapsU"],"s":["rectFem","vastLat","vastMed","calfMed","calfLat","vastInt"]},
"walkFree":{"p":["gluteLow","calfMed","calfLat"],"s":["rectFem","vastLat","vastMed","hamLat","semiTend","semiMem","tibialis","vastInt"]},
"hike":{"p":["gluteLow","calfMed","calfLat"],"s":["rectFem","vastLat","vastMed","hamLat","semiTend","semiMem","tibialis","vastInt"]},
"treadmillIncline":{"p":["gluteLow","calfMed","calfLat"],"s":["rectFem","vastLat","vastMed","hamLat","semiTend","semiMem","tibialis","vastInt"]},
"stairClimber":{"p":["gluteLow","vastLat","vastMed","vastInt"],"s":["hamLat","semiTend","semiMem","calfMed","calfLat"]},
"bike":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","calfMed","calfLat","hamLat","semiTend","semiMem"]},
"roadCycling":{"p":["vastLat","vastMed","rectFem","vastInt"],"s":["gluteLow","calfMed","calfLat","hamLat","semiTend","semiMem"]},
"airBike":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["deltsF","latsUp","latsLow","calfMed","calfLat"]},
"elliptical":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["deltsF","latsUp","latsLow","calfMed","calfLat"]},
"rowErg":{"p":["rectFem","vastLat","vastMed","latsUp","latsLow","vastInt"],"s":["gluteLow","hamLat","semiTend","semiMem","trapsM","bicShort"]},
"skiErg":{"p":["latsUp","latsLow","triLong","absU","absM","absL"],"s":["deltsR","gluteLow"]},
"swim":{"p":["latsUp","latsLow","deltsF"],"s":["triLong","pecsM","absU","absM","absL"]},
"climbing":{"p":["latsUp","latsLow","flexRad","flexUln"],"s":["bicLong","rectFem","vastLat","vastMed","calfMed","calfLat","vastInt"]},
"boxing":{"p":["deltsF","triLat"],"s":["serratus","oblUp","oblLow","pecsM","calfMed","calfLat","oblInt"]},
"battleRopes":{"p":["deltsF","flexRad","flexUln"],"s":["bicShort","absU","absM","absL","rectFem","vastLat","vastMed","vastInt"]},
"jumpRope":{"p":["calfMed","calfLat"],"s":["soleus","peroneals","flexRad","flexUln","deltsS"]},
"jumpingJack":{"p":["deltsS","calfMed","calfLat"],"s":["rectFem","vastLat","vastMed","gluteMed","vastInt","gluteMin"]},
"skating":{"p":["gluteMed","gluteLow","rectFem","vastLat","vastMed","vastInt","gluteMin"],"s":["addLong","gracilis","addMagnus","tfl","peroneals","calfMed","calfLat"]},
"snowboard":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["hamLat","semiTend","semiMem","calfMed","calfLat","absU","absM","absL"]},
"sledDrag":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["hamLat","semiTend","semiMem","calfMed","calfLat","absU","absM","absL"]},
"sledPush":{"p":["rectFem","vastLat","vastMed","gluteLow","vastInt"],"s":["calfMed","calfLat","deltsF","triLat"]},
"yoga":{"p":["rectFem","vastLat","vastMed","gluteLow","addLong","gracilis","addMagnus","vastInt"],"s":["deltsS","absU","absM","absL"]},
"downDog":{"p":["hamLat","semiTend","semiMem","calfMed","calfLat"],"s":["deltsF","latsUp","latsLow"]},
"stretching":{"p":["hamLat","semiTend","semiMem","lowback"],"s":["calfMed","calfLat"]}
};
  // grupo -> sus porciones
  var FAM = { pecs: /^(pecs|pecMinor)/, abs: /^(abs|obl|serratus|transverse)/, lats: /^(lats|traps|teres|rhomb|infra)/, delts: /^delts/, biceps: /^(bic|brach)/, triceps: /^tri/, forearms: /^(forearm|brachiorad|flex|ext)/, quads: /^(quads|rectFem|vast|sartorius)/, hams: /^(ham|semi)/, glutes: /^(glute|tfl)/, calves: /^(calf|calves|soleus|peroneals)/ };
  function createStage(key, eq, muscleOverride, view) {
    var d = P[key] || P.curl;
    eq = eq || 'none';
    if (d.eqOv && d.eqOv[eq]) d = Object.assign({}, d, typeof d.eqOv[eq] === 'function' ? d.eqOv[eq](d) : d.eqOv[eq]); // ajustes solo para un equipo (p. ej. la versión de máquina)
    var M = mats();
    var scene = new T.Scene();
    var pt = PAINT[key] || d;
    var active = { p: (pt.p || []).slice(), s: (pt.s || []).slice(), side: d.side || null, both: d.both || [] }; // both: músculos que trabajan a los dos lados aunque el ejercicio sea a una mano
    // el glúteo mayor trabaja entero: si una de sus porciones es principal, la otra también (si no, queda un parche pequeño)
    ['p', 's'].forEach(function (g) { var a = active[g]; if (a.indexOf('gluteLow') >= 0 || a.indexOf('gluteUp') >= 0) ['gluteLow', 'gluteUp'].forEach(function (x) { if (a.indexOf(x) < 0 && active.p.indexOf(x) < 0) a.push(x); }); });
    // igual con el cuádriceps: si trabajan los vastos, el recto femoral se pinta con ellos (si no, queda un bloque amarillo arriba del muslo)
    if (['vastLat', 'vastMed', 'vastInt'].some(function (x) { return active.p.indexOf(x) >= 0; }) && active.p.indexOf('rectFem') < 0) { active.s = active.s.filter(function (x) { return x !== 'rectFem'; }); active.p.push('rectFem'); }
    if (muscleOverride && MUSCLE_MAP[muscleOverride]) {
      var mm = MUSCLE_MAP[muscleOverride];
      if (!active.p.concat(active.s).some(function (x) { return FAM[mm].test(x); })) { active.s = active.s.concat(active.p); active.p = [mm]; }
    }
    var solids = []; // superficies que el cuerpo no puede atravesar (para las pruebas)
    function solid(m) { solids.push(m); return m; }

    // Luces y suelo
    scene.add(new T.HemisphereLight(0xffffff, 0x30343e, 0.8));
    var key1 = new T.DirectionalLight(0xffffff, 1.2);
    key1.position.set(2.5, 4.6, 3.2); key1.castShadow = true;
    key1.shadow.mapSize.set(1024, 1024); key1.shadow.camera.left = -2.6; key1.shadow.camera.right = 2.6;
    key1.shadow.camera.top = 3; key1.shadow.camera.bottom = -1; key1.shadow.bias = -0.0005; key1.shadow.radius = 4;
    scene.add(key1);
    var rim = new T.DirectionalLight(0xc6d6ff, 0.5); rim.position.set(-3, 2.6, -2.6); scene.add(rim);
    var fill = new T.DirectionalLight(0xffffff, 0.25); fill.position.set(-2, 1.5, 3); scene.add(fill);
    // Suelo de estudio: un degradado radial que se funde con el fondo de la página (sin horizonte ni bordes)
    var TH = global.FORJA3D_THEME || {};
    function floorTexture(c0, c1, pat) {
      if (typeof document === 'undefined') return null; // en Node (pruebas) no hay canvas
      var S = pat ? 1024 : 256, H = S / 2;
      var cv = document.createElement('canvas'); cv.width = cv.height = S;
      var x = cv.getContext('2d'), g = x.createRadialGradient(H, H, 0, H, H, H);
      g.addColorStop(0, c0); g.addColorStop(0.55, c0); g.addColorStop(1, c1);
      x.fillStyle = g; x.fillRect(0, 0, S, S);
      // Dibujo del suelo (baldosas, tablas, arena o rejilla); 'source-atop' respeta el desvanecido del borde
      if (pat) {
        var seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        x.save(); x.globalCompositeOperation = 'source-atop';
        if (pat === 'tiles') {
          var st = S / 14;
          for (var i = 0; i <= S; i += st) for (var j = 0; j <= S; j += st) { x.fillStyle = 'rgba(255,255,255,' + (rnd() * 0.035) + ')'; x.fillRect(i, j, st, st); }
          x.strokeStyle = 'rgba(0,0,0,0.45)'; x.lineWidth = 3;
          for (var k = 0; k <= S; k += st) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k, S); x.moveTo(0, k); x.lineTo(S, k); x.stroke(); }
        } else if (pat === 'wood') {
          var ph = S / 22;
          for (var y = 0; y < S; y += ph) {
            var off = rnd() * S;
            x.fillStyle = 'rgba(' + (rnd() < 0.5 ? '0,0,0,' : '255,220,170,') + (0.05 + rnd() * 0.08) + ')'; x.fillRect(0, y, S, ph);
            for (var q = 0; q < 6; q++) { x.strokeStyle = 'rgba(60,30,10,' + (0.08 + rnd() * 0.1) + ')'; x.lineWidth = 1; var yy = y + rnd() * ph; x.beginPath(); x.moveTo(0, yy); x.bezierCurveTo(S * 0.3, yy + rnd() * 6 - 3, S * 0.7, yy + rnd() * 6 - 3, S, yy); x.stroke(); }
            x.strokeStyle = 'rgba(30,15,5,0.55)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(0, y); x.lineTo(S, y); x.stroke();
            x.beginPath(); x.moveTo(off, y); x.lineTo(off, y + ph); x.stroke();
          }
        } else if (pat === 'sand') {
          for (var n = 0; n < 9000; n++) { x.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)'; x.fillRect(rnd() * S, rnd() * S, 2, 2); }
        } else if (pat === 'grid') {
          var gs = S / 16; x.strokeStyle = 'rgba(0,230,255,0.55)'; x.lineWidth = 2; x.shadowColor = '#00e6ff'; x.shadowBlur = 8;
          for (var m = 0; m <= S; m += gs) { x.beginPath(); x.moveTo(m, 0); x.lineTo(m, S); x.moveTo(0, m); x.lineTo(S, m); x.stroke(); }
        }
        x.restore();
      }
      var tx = new T.CanvasTexture(cv); tx.encoding = T.sRGBEncoding; tx.anisotropy = 4; return tx;
    }
    var disc = new T.Mesh(new T.PlaneGeometry(7, 7), new T.MeshBasicMaterial({ map: floorTexture(TH.floor || '#2a2d35', TH.floorEdge || 'rgba(42,45,53,0)', TH.pattern), transparent: true, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.y = -0.002; scene.add(disc);
    var floor = new T.Mesh(new T.PlaneGeometry(12, 12), new T.ShadowMaterial({ opacity: 0.45 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

    var body = MODEL ? null : makeBody(scene, active);
    var model = MODEL ? makeModelBody(scene, active) : null;
    var eqp = { cables: [] };
    var smith = eq === 'machine' && d.smith;
    var barMode = eq === 'barbell' || smith;
    var cableLoads = ['pulldown', 'seatedRow', 'facePull', 'pushdown', 'twinCable', 'ankle', 'ankleSide', 'cableR', 'cableL'];
    var needsStack = eq === 'cable' || (eq === 'machine' && d.stack && !smith) || cableLoads.indexOf(d.load) >= 0;
    if ((d.load === 'ankle' || d.load === 'ankleSide') && eq !== 'cable' && eq !== 'machine') needsStack = false;

    // Postura de referencia para colocar los soportes (no se mueven)
    var p0 = poseAt(d, 0).f;
    var jR = solve(p0.arms && p0.arms.bar ? Object.assign({}, p0, { arms: { ua: 0, fa: 0 } }) : p0);
    var BACK = 0.12, SEAT = 0.1; // grosor del cuerpo: espalda y glúteos
    var sc = d.scene || [];
    var G = new T.Group(); scene.add(G);
    function legs4(x0, x1, z0, z1, y) { [[x0, z0], [x0, z1], [x1, z0], [x1, z1]].forEach(function (p) { box(G, 0.05, y, 0.05, M.frame, p[0], y / 2, p[1]); }); }
    // cojín orientado a lo largo de un eje (cara superior apoyada en el cuerpo)
    function padAlong(center, axis, len, thick, width, normalSign) {
      var g = new T.Group(); G.add(g);
      var b = solid(box(g, len, thick, width, M.pad, 0, 0, 0));
      var ang = Math.atan2(axis.y, axis.x);
      g.position.copy(center); g.rotation.z = ang;
      return g;
    }
    if (sc.indexOf('bench') >= 0) {
      var by = jR.hip.y - BACK - 0.035;
      solid(box(G, 1.25, 0.07, 0.3, M.pad, -0.05, by, 0)); legs4(-0.55, 0.45, -0.1, 0.1, by - 0.035);
    }
    if (sc.indexOf('benchRack') >= 0 && !smith && eq === 'barbell') { // con mancuernas no hay soportes de barra
      [-1, 1].forEach(function (sg) { box(G, 0.06, 1.15, 0.06, M.frame, -0.6, 0.575, sg * 0.55); box(G, 0.12, 0.04, 0.06, M.metal, -0.54, 1.02, sg * 0.55); });
      box(G, 0.3, 0.04, 1.2, M.frame, -0.6, 0.02, 0);
    }
    if (sc.indexOf('rack') >= 0 && !smith) {
      [-1, 1].forEach(function (sg) { box(G, 0.07, 1.7, 0.07, M.frame, -0.42, 0.85, sg * 0.62); box(G, 0.14, 0.05, 0.07, M.metal, -0.35, 1.38, sg * 0.62); box(G, 0.55, 0.05, 0.07, M.frame, -0.2, 0.03, sg * 0.62); });
    }
    if (sc.indexOf('inclineBench') >= 0) {
      var bc = jR.hip.clone().add(jR.up.clone().multiplyScalar(0.28)).add(jR.fwd.clone().multiplyScalar(-BACK - 0.035));
      padAlong(bc, jR.up, 0.82, 0.07, 0.3);
      var sc0 = jR.hip.clone().add(V(0.12, -SEAT - 0.035, 0));
      solid(box(G, 0.42, 0.07, 0.3, M.pad, sc0.x, sc0.y, 0)); legs4(sc0.x - 0.4, sc0.x + 0.15, -0.1, 0.1, sc0.y - 0.035);
    }
    if (sc.indexOf('rowBench') >= 0) { solid(box(G, 1.1, 0.07, 0.3, M.pad, 0.0, 0.43, -0.17)); legs4(-0.45, 0.45, -0.27, -0.07, 0.4); }
    if (sc.indexOf('thrustBench') >= 0) { var tbn = box(G, 0.24, 0.07, 1.0, M.pad, -0.64, 0.42, 0); tbn.userData.noBake = true; solid(tbn); /* el horneado subía el tablero y lo separaba de las patas */ legs4(-0.72, -0.56, -0.4, 0.4, 0.385); }
    if (sc.indexOf('mat') >= 0) box(G, 1.9, 0.015, 0.65, M.mat, d.matX != null ? d.matX : -0.05, 0.008, 0);
    // barra fija baja para el remo invertido (a la altura de las manos con los brazos estirados)
    if (sc.indexOf('lowBar') >= 0) {
      var lbh = jR.hand.L.clone().add(jR.hand.R).multiplyScalar(0.5);
      cylZ(G, 0.016, 1.2, M.metal, lbh.x, lbh.y, 0); // se agarra con las manos: no es un obstáculo
      [-1, 1].forEach(function (sg) { box(G, 0.06, lbh.y + 0.08, 0.06, M.frame, lbh.x, (lbh.y + 0.08) / 2, sg * 0.6); box(G, 0.5, 0.04, 0.06, M.frame, lbh.x, 0.02, sg * 0.6); });
    }
    // jaula con pines a la altura de las rodillas (rack pull)
    if (sc.indexOf('rackPins') >= 0) {
      [-1, 1].forEach(function (sg) { box(G, 0.06, 1.6, 0.06, M.frame, -0.1, 0.8, sg * 0.62); box(G, 0.06, 1.6, 0.06, M.frame, 0.45, 0.8, sg * 0.62); box(G, 0.62, 0.035, 0.05, M.metal, 0.17, (d.pinY || 0.48) - 0.04, sg * 0.62); });
      box(G, 0.62, 0.03, 1.3, M.frame, 0.17, 0.015, 0);
    }
    // cajas, bancos y pared colocados a mano: [x, alto de la cara superior, z, ancho x, ancho z, grosor (por defecto hasta el suelo)]
    (d.boxes || []).forEach(function (bx) {
      var h = bx[5] || bx[1], m = solid(box(G, bx[3] || 0.4, h, bx[4] || 0.4, bx[6] ? M.frame : M.pad, bx[0], bx[1] - h / 2, bx[2] || 0)); if (bx[6] === 2) m.material = M.mat; if (bx[7]) m.rotation.y = rad(bx[7]); m.userData.noBake = true;
    });
    // plataforma móvil para los pies (prensa horizontal) sobre raíles
    if (d.sled && !eqp.sled) {
      eqp.sled = new T.Group(); G.add(eqp.sled);
      box(eqp.sled, 0.05, 0.62, 0.72, M.frameLight, 0, 0, 0); box(eqp.sled, 0.02, 0.58, 0.68, M.rubber, -0.032, 0, 0);
      [-1, 1].forEach(function (sg) { box(G, 1.4, 0.05, 0.05, M.frame, 0.3, 0.3, sg * 0.42); box(G, 0.05, 0.3, 0.05, M.frame, 0.95, 0.15, sg * 0.42); });
    }
    // rodillo de curl genérico (de pie / sentado): por detrás de la pierna derecha
    if (d.roller) { eqp.roller = cylZ(G, 0.05, d.side ? 0.2 : 0.36, M.pad, 0, 0, 0); eqp.lever = box(G, 0.04, 1, 0.04, M.frame, 0, 0, 0.3); }
    // banco bajo las manos (flexiones inclinadas): las manos en el borde cercano
    if (sc.indexOf('handBench') >= 0) {
      var hh = jR.hand.L.clone().add(jR.hand.R).multiplyScalar(0.5), hy0 = hh.y - 0.05;
      solid(box(G, 0.34, 0.07, 1.0, M.pad, hh.x + 0.12, hy0 - 0.035, 0)).userData.noBake = true; legs4(hh.x - 0.0, hh.x + 0.26, -0.38, 0.38, hy0 - 0.07);
    }
    // banco bajo los pies (flexiones declinadas): las puntas apoyadas encima
    if (sc.indexOf('footBench') >= 0) {
      var fa0 = jR.ank.L.clone().add(jR.ank.R).multiplyScalar(0.5), fy0 = Math.min(jR.toe.L.y, jR.toe.R.y) - 0.024; // las puntas de los pies apoyan encima
      solid(box(G, 0.34, 0.07, 0.6, M.pad, fa0.x + 0.06, fy0 - 0.035, 0)).userData.noBake = true; legs4(fa0.x - 0.08, fa0.x + 0.2, -0.22, 0.22, fy0 - 0.07);
    }
    // banco declinado: respaldo bajo la espalda, rodillo para sujetar las piernas
    if (sc.indexOf('declineBench') >= 0) {
      var dc = jR.hip.clone().add(jR.up.clone().multiplyScalar(0.3)).add(jR.fwd.clone().multiplyScalar(-BACK - 0.035)); dc.z = 0;
      padAlong(dc, jR.up, 1.0, 0.07, 0.3);
      var kt = jR.hipJ.R.clone().sub(jR.knee.R).normalize(), ks = jR.ank.R.clone().sub(jR.knee.R).normalize(), kang = Math.acos(clamp(kt.dot(ks), -1, 1)); var kin = kt.clone().add(ks).normalize(); var lk = jR.knee.R.clone().add(kin.multiplyScalar((0.05 + 0.062) / Math.max(0.3, Math.sin(kang / 2)))), la = jR.ank.R.clone().add(jR.footDir.R.clone().multiplyScalar(0.12)).add(jR.footUp.R.clone().multiplyScalar(0.06)); // rodillo sobre el empeine
      cylZ(G, 0.045, 0.36, M.pad, la.x, la.y, 0); // los pies se enganchan bajo el rodillo
      beam(G, V(dc.x - 0.3, dc.y - 0.12, 0), V(dc.x - 0.35, 0, 0), 0.06, M.frame); // pata hasta el suelo
      beam(G, V(la.x, la.y - 0.05, 0), V(la.x + 0.05, 0, 0), 0.06, M.frame); // pata hasta el suelo
      box(G, 1.3, 0.04, 0.4, M.frame, (dc.x + lk.x) / 2 - 0.1, 0.02, 0);
    }
    // asiento con respaldo vertical (press sentado, pec deck, máquinas)
    if (sc.indexOf('seatBack') >= 0) {
      var sby = jR.hip.y - SEAT - 0.03;
      solid(box(G, 0.4, 0.06, 0.34, M.pad, jR.hip.x + 0.08, sby, 0)); legs4(jR.hip.x - 0.08, jR.hip.x + 0.22, -0.12, 0.12, sby - 0.03);
      var bb = jR.hip.clone().add(jR.up.clone().multiplyScalar(0.3)).add(jR.fwd.clone().multiplyScalar(-BACK - 0.035)); bb.z = 0;
      padAlong(bb, jR.up, 0.62, 0.07, 0.32);
      beam(G, V(bb.x - 0.04, bb.y - 0.3, 0), V(bb.x - 0.04, 0, 0), 0.06, M.frame); // pata hasta el suelo
    }
    // cojín vertical delante del pecho (pec deck inverso, remo en máquina con pecho apoyado)
    if (sc.indexOf('chestPad') >= 0) {
      var cp = jR.hip.clone().add(jR.up.clone().multiplyScalar(0.33)).add(jR.fwd.clone().multiplyScalar(d.padFwd || 0.15)); cp.z = 0;
      padAlong(cp, jR.up, 0.28, 0.07, 0.3);
      beam(G, cp.clone().addScaledVector(jR.fwd, 0.06), V(cp.x + 0.1, 0, 0), 0.06, M.frame); // pata del suelo al dorso de la almohadilla
      var sy2 = jR.hip.y - SEAT - 0.03;
      solid(box(G, 0.36, 0.06, 0.32, M.pad, jR.hip.x - 0.02, sy2, 0)); legs4(jR.hip.x - 0.16, jR.hip.x + 0.12, -0.11, 0.11, sy2 - 0.03);
    }
    // taburete / banco plano para sentarse (la cadera apoya encima)
    if (sc.indexOf('stool') >= 0) {
      var sy = jR.hip.y - SEAT - 0.03;
      solid(box(G, 0.32, 0.06, 0.32, M.pad, jR.hip.x - 0.1, sy, 0)); legs4(jR.hip.x - 0.22, jR.hip.x + 0.02, -0.11, 0.11, sy - 0.03);
    }
    // banco inclinado para tumbarse boca abajo (el pecho apoya en el respaldo)
    if (sc.indexOf('proneIncline') >= 0) {
      // el borde superior queda bajo las axilas: los brazos cuelgan libres por delante
      var pcn = jR.hip.clone().lerp(jR.shoC, 0.32).add(jR.fwd.clone().multiplyScalar(0.13)); pcn.z = 0;
      padAlong(pcn, jR.up, 0.24, 0.07, 0.32);
      beam(G, V(pcn.x + 0.02, pcn.y - 0.1, 0), V(pcn.x + 0.25, 0, 0), 0.06, M.frame); // pata hasta el suelo
      beam(G, V(pcn.x - 0.1, pcn.y - 0.25, 0), V(pcn.x - 0.25, 0, 0), 0.06, M.frame); // pata hasta el suelo
      box(G, 0.7, 0.04, 0.4, M.frame, pcn.x, 0.02, 0);
    }
    // banco inclinado estrecho bajo todo el tronco (remo con pecho apoyado): los brazos cuelgan a los lados
    if (sc.indexOf('proneBench') >= 0) {
      var pb = jR.hip.clone().lerp(jR.shoC, 0.6).add(jR.fwd.clone().multiplyScalar(0.22)); pb.z = 0;
      padAlong(pb, jR.up, 0.4, 0.07, 0.22).children[0].userData.noBake = true;
      if (d.mineDrop) { // el cojín cuelga de un poste delantero para dejar libre el paso de la palanca
        var pf = pb.x + 0.62; beam(G, V(pb.x + 0.04, pb.y + 0.0, 0), V(pf, pb.y + 0.0, 0), 0.05, M.frame); beam(G, V(pf, pb.y + 0.025, 0), V(pf, 0, 0), 0.06, M.frame);
        box(G, 0.06, 0.04, 0.6, M.frame, pf, 0.02, 0); beam(G, V(pf, 0.02, 0), V(d.minePivot[0], 0.02, 0), 0.05, M.frame); box(G, 0.06, 0.04, 0.6, M.frame, d.minePivot[0], 0.02, 0);
      } else {
      beam(G, V(pb.x + 0.03, pb.y - 0.08, 0), V(pb.x + 0.22, 0, 0), 0.06, M.frame); // pata hasta el suelo
      beam(G, V(pb.x - 0.12, pb.y - 0.2, 0), V(pb.x - 0.3, 0, 0), 0.06, M.frame); // pata hasta el suelo
      box(G, 0.7, 0.04, 0.36, M.frame, pb.x - 0.04, 0.02, 0);
      }
    }
    // banco plano detrás de la cadera para fondos (las manos apoyan en el borde)
    if (sc.indexOf('dipBench') >= 0) {
      var hb = jR.hand.L.clone().add(jR.hand.R).multiplyScalar(0.5), dy = hb.y - 0.05;
      solid(box(G, 0.34, 0.07, 1.0, M.pad, hb.x - 0.13, dy - 0.035 + 0.0, 0)); legs4(hb.x - 0.27, hb.x + 0.01, -0.38, 0.38, dy - 0.07);
    }
    if (sc.indexOf('step') >= 0) { box(G, 0.34, 0.1, 0.7, M.rubber, 0.21, 0.05, 0); box(G, 0.34, 0.006, 0.7, M.frameLight, 0.21, 0.103, 0); }
    if (sc.indexOf('pullFrame') >= 0) {
      [-1, 1].forEach(function (sg) { box(G, 0.07, (d.rings || d.barY || 2.22) + 0.08, 0.07, M.frame, -0.05, ((d.rings || d.barY || 2.22) + 0.08) / 2, sg * 0.75); box(G, 0.6, 0.04, 0.07, M.frame, -0.05, 0.02, sg * 0.75); });
      var pfBar = cylZ(G, 0.018, 1.6, M.metal, 0.0, d.rings || d.barY || 2.22, 0); if (d.barY) pfBar.userData.noBake = true; // solo ancla una banda: el horneado no debe colgar el cuerpo de ella // con anillas el travesaño sube a donde cuelgan las correas
    }
    if (sc.indexOf('dipStation') >= 0) {
      [-1, 1].forEach(function (sg) {
        cylX(G, 0.02, 0.7, M.metal, 0.05, 1.24, sg * 0.26);
        box(G, 0.06, 1.24, 0.06, M.frame, 0.38, 0.62, sg * 0.3); box(G, 0.06, 1.24, 0.06, M.frame, -0.28, 0.62, sg * 0.3);
      });
    }
    if (sc.indexOf('hyperBench') >= 0) {
      // cojín bajo la parte delantera de los muslos y rodillo detrás de los tobillos
      var th = jR.knee.R.clone().sub(jR.hipJ.R).normalize(), tf = boneFront(jR.hipJ.R, jR.knee.R, jR.fwd);
      var hpad = jR.hipJ.R.clone().add(th.clone().multiplyScalar(0.345)).add(tf.clone().multiplyScalar(0.11)); hpad.z = 0;
      padAlong(hpad, th, 0.22, 0.07, 0.42);
      var sv = jR.ank.R.clone().sub(jR.knee.R).normalize(), sb = boneFront(jR.knee.R, jR.ank.R, jR.fwd).multiplyScalar(-1);
      var fp = jR.ank.R.clone().add(sv.clone().multiplyScalar(-0.06)).add(sb.clone().multiplyScalar(0.095)); fp.z = 0;
      cylZ(G, 0.045, 0.4, M.pad, fp.x, fp.y, 0);
      var ft = jR.toe.R.clone().sub(jR.ank.R), fa2 = Math.atan2(ft.y, ft.x) + 0.382, fpc = jR.ank.R.clone().add(V(Math.cos(fa2) * 0.07 + Math.sin(fa2) * 0.104, Math.sin(fa2) * 0.07 - Math.cos(fa2) * 0.104, 0));
      var fpt = box(G, 0.28, 0.03, 0.42, M.frameLight, fpc.x, fpc.y, 0); fpt.rotation.z = fa2; fpt.userData.noBake = true; beam(G, V(fpc.x, fpc.y - 0.02, 0), V(fpc.x + 0.12, 0.02, 0), 0.05, M.frame); // plataforma bajo los pies (antes colgaban en el aire)
      beam(G, V(hpad.x - 0.05, hpad.y - 0.08, 0), V(fp.x, 0.05, 0), 0.06, M.frame);
      beam(G, V(hpad.x, hpad.y - 0.06, 0), V(hpad.x + 0.1, 0, 0), 0.06, M.frame); // pata hasta el suelo
      box(G, 1.2, 0.04, 0.5, M.frame, (hpad.x + fp.x) / 2, 0.02, 0);
    }
    if (sc.indexOf('preacher') >= 0) {
      var ua = jR.el.R.clone().sub(jR.sho.R).normalize(), uf = boneFront(jR.sho.R, jR.el.R, jR.fwd);
      // tabla inclinada más vertical que el brazo: su borde superior sostiene el brazo junto al codo
      // y el resto baja hacia el suelo, lejos del abdomen (como en los bancos Scott reales)
      var padAx = ua.clone().applyAxisAngle(V(0, 0, 1), -rad(30)); padAx.z = 0; padAx.normalize();
      var padN = V(-padAx.y, padAx.x, 0); if (padN.dot(uf) < 0) padN.multiplyScalar(-1);
      var touch = jR.sho.R.clone().lerp(jR.el.R, 0.98).add(padN.clone().multiplyScalar(-0.047));
      var PL = 0.2, pc = touch.clone().add(padN.clone().multiplyScalar(-0.025)).add(padAx.clone().multiplyScalar(PL / 2 + 0.06)); pc.z = 0;
      var prPad = padAlong(pc, padAx, PL, 0.05, 0.46); prPad.children[0].userData.noBake = true;
      solids.pop(); // el pecho se apoya en el borde del cojín (contacto real)
      box(G, 0.06, pc.y - 0.05, 0.06, M.frame, pc.x + 0.05, (pc.y - 0.05) / 2, 0);
      var ps = jR.hip.clone().add(V(0.02, -SEAT - 0.035, 0));
      solid(box(G, 0.32, 0.07, 0.32, M.pad, ps.x, ps.y, 0)); box(G, 0.06, ps.y - 0.035, 0.06, M.frame, ps.x, (ps.y - 0.035) / 2, 0);
    }
    if (sc.indexOf('legExt') >= 0 || sc.indexOf('chestPress') >= 0 || sc.indexOf('pulldown') >= 0 || sc.indexOf('seatedCalf') >= 0) {
      var seat = jR.hip.clone().add(V(0.05, -SEAT - 0.04, 0));
      solid(box(G, 0.46, 0.08, 0.44, M.pad, seat.x, seat.y, 0));
      box(G, 0.07, seat.y - 0.04, 0.07, M.frame, seat.x, (seat.y - 0.04) / 2, 0);
      box(G, 0.8, 0.04, 0.6, M.frame, seat.x - 0.05, 0.02, 0);
      if (sc.indexOf('pulldown') < 0 && sc.indexOf('seatedCalf') < 0) {
        var back = jR.hip.clone().add(jR.up.clone().multiplyScalar(0.3)).add(jR.fwd.clone().multiplyScalar(-BACK - 0.04));
        padAlong(back, jR.up, 0.62, 0.08, 0.42);
        var bkp = back.clone().add(jR.fwd.clone().multiplyScalar(-0.06)).add(jR.up.clone().multiplyScalar(-0.1)); beam(G, bkp, V(bkp.x, 0, 0), 0.06, M.frame); // poste del respaldo al suelo (antes flotaba)
      }
    }
    if (sc.indexOf('legExt') >= 0) {
      [-1, 1].forEach(function (sg) { cylX(G, 0.02, 0.18, M.metal, jR.hip.x + 0.05, jR.hip.y - 0.02, sg * 0.25); });
      eqp.lever = box(G, 0.04, 1, 0.04, M.frame, 0, 0, 0.3);
      eqp.roller = cylZ(G, 0.05, 0.42, M.pad, 0, 0, 0);
    }
    if (sc.indexOf('legCurl') >= 0) {
      var cy = jR.hip.y - 0.11 - 0.04;
      solid(box(G, 1.08, 0.08, 0.38, M.pad, 0.065, cy, 0)); legs4(-0.35, 0.5, -0.12, 0.12, cy - 0.04);
      [-1, 1].forEach(function (sg) { cylX(G, 0.018, 0.14, M.metal, 0.5, cy - 0.06, sg * 0.25); });
      eqp.roller = cylZ(G, 0.05, 0.42, M.pad, 0, 0, 0);
      eqp.lever = box(G, 0.04, 1, 0.04, M.frame, 0, 0, 0.3);
    }
    if (sc.indexOf('chestPress') >= 0) {
      // palancas desde abajo (pivote cerca del suelo, delante del asiento)
      eqp.handles = [box(G, 0.035, 0.15, 0.035, M.metal, 0, 0, -0.27), box(G, 0.035, 0.15, 0.035, M.metal, 0, 0, 0.27)];
      eqp.arms = [box(G, 0.05, 1, 0.05, M.frame, 0, 0, -0.34), box(G, 0.05, 1, 0.05, M.frame, 0, 0, 0.34)];
      eqp.pivot = V(jR.hip.x - 0.02, 0.22, 0);
      [-1, 1].forEach(function (sg) { cylZ(G, 0.04, 0.08, M.metal, eqp.pivot.x, eqp.pivot.y, sg * 0.34); box(G, 0.06, 0.22, 0.06, M.frame, eqp.pivot.x, 0.11, sg * 0.34); });
    }
    if (sc.indexOf('pulldown') >= 0) {
      var kp = jR.knee.R.clone().add(V(-0.005, 0.13, 0)); kp.z = 0; // rodillo sobre el muslo, sin hundirse en la piel
      solid(box(G, 0.12, 0.1, 0.46, M.pad, kp.x, kp.y, 0)); box(G, 0.05, kp.y - 0.03, 0.05, M.frame, kp.x + 0.03, (kp.y - 0.03) / 2, 0);
      if (d.load === 'pulldown') { // brazo y polea alta solo con cable: el jalón en máquina va con palancas
      beam(G, V(0.62, 2.45, 0), V(0.2, 2.45, 0), 0.06, M.frame);
      var tp = new T.Mesh(new T.TorusGeometry(0.045, 0.012, 10, 24), M.metal); tp.position.set(0.2, 2.42, 0); tp.rotation.y = Math.PI / 2; G.add(tp); }
    }
    if (sc.indexOf('seatedRow') >= 0) {
      box(G, 1.7, 0.06, 0.32, M.frame, 0.12, 0.2, 0);
      solid(box(G, 0.44, 0.08, 0.38, M.pad, jR.hip.x, jR.hip.y - SEAT - 0.04, 0));
      var pb = jR.hip.y - SEAT - 0.08; box(G, 0.06, pb, 0.06, M.frame, jR.hip.x, pb / 2, 0); // el poste llega justo bajo el cojín (antes lo atravesaba y rozaba el muslo)
      [-1, 1].forEach(function (sg) { var fpl = box(G, 0.05, 0.3, 0.16, M.frameLight, jR.ank.R.x + 0.1, 0.38, sg * 0.14); fpl.rotation.z = rad(-18); });
      box(G, 0.12, 0.23, 0.12, M.frame, 0.93, 0.325, 0); // soporte de la polea baja: queda por debajo de la rueda (antes la tapaba y el cable moría en el bloque)
      [-1, 1].forEach(function (sg) { box(G, 0.05, 0.12, 0.015, M.frame, 0.95, 0.48, sg * 0.035); });
    }
    if (sc.indexOf('seatedCalf') >= 0) {
      box(G, 0.2, 0.2, 0.55, M.rubber, jR.ank.R.x + 0.185, 0.1, 0);
      box(G, 0.06, 0.62, 0.06, M.frame, 0.12, 0.31, -0.32);
      eqp.kneePad = new T.Group(); G.add(eqp.kneePad);
      box(eqp.kneePad, 0.2, 0.07, 0.5, M.pad, 0, 0, 0);
      beam(eqp.kneePad, V(0, 0, -0.3), V(-0.32, -0.25, -0.32), 0.05, M.frame);
      cylZ(eqp.kneePad, 0.025, 0.25, M.metal, -0.32, -0.25, -0.45);
      [0, 1].forEach(function (i) { cylZ(eqp.kneePad, 0.16, 0.04, M.plate, -0.32, -0.25, -0.38 - i * 0.05); });
    }
    if (sc.indexOf('legPress') >= 0) {
      var lseat = jR.hip.clone().add(V(0.02, -SEAT - 0.04, 0));
      var ls = solid(box(G, 0.44, 0.08, 0.52, M.pad, lseat.x, lseat.y, 0)); ls.rotation.z = rad(-6);
      var lback = jR.hip.clone().add(jR.up.clone().multiplyScalar(0.28)).add(jR.fwd.clone().multiplyScalar(-BACK - 0.04));
      padAlong(lback, jR.up, 0.66, 0.08, 0.52);
      box(G, 0.07, lseat.y, 0.07, M.frame, lseat.x, lseat.y / 2, 0);
      box(G, 2.1, 0.05, 1.0, M.frame, 0.15, 0.025, 0);
      [-1, 1].forEach(function (sg) {
        beam(G, V(-0.05, 0.25, sg * 0.46), V(1.05, 1.35, sg * 0.46), 0.07, M.frame);
        box(G, 0.06, 1.32, 0.06, M.frame, 1.05, 0.66, sg * 0.46);
        box(G, 0.06, 0.25, 0.06, M.frame, -0.05, 0.125, sg * 0.46);
      });
      eqp.sled = new T.Group(); G.add(eqp.sled);
      box(eqp.sled, 0.05, 0.62, 0.72, M.frameLight, 0, 0, 0);
      box(eqp.sled, 0.02, 0.58, 0.68, M.rubber, -0.032, 0, 0);
      [-1, 1].forEach(function (sg) {
        box(eqp.sled, 0.14, 0.2, 0.2, M.frame, 0.08, 0.05, sg * 0.45); // el bloque une el carro y abraza la raíz del cuerno
        cylZ(eqp.sled, 0.025, 0.3, M.metal, 0.12, 0.12, sg * 0.65);
        [0, 1].forEach(function (i) { cylZ(eqp.sled, 0.2, 0.04, M.plate, 0.12, 0.12, sg * (0.58 + i * 0.05)); });
      });
    }
    if (sc.indexOf('treadmill') >= 0) {
      var TG = new T.Group(); G.add(TG); var tInc = rad((d.gait && d.gait.incline) || 0); TG.rotation.z = tInc;
      box(TG, 1.8, 0.12, 0.8, M.frame, -0.02, 0.06, 0); eqp.belt = box(TG, 1.62, 0.02, 0.62, M.belt, -0.02, 0.13, 0);
      [-1, 1].forEach(function (sg) { box(TG, 1.8, 0.03, 0.08, M.frameLight, -0.02, 0.135, sg * 0.36); var up = box(TG, 0.05, 1.2, 0.05, M.frame, 0.72, 0.68, sg * 0.36); up.rotation.z = rad(-10) - tInc; });
      box(TG, 0.25, 0.12, 0.8, M.frame, 0.83, 1.28, 0).rotation.z = -tInc;
      if (tInc) { box(G, 0.12, 0.9 * Math.sin(tInc) + 0.06, 0.7, M.frame, 0.86, 0.45 * Math.sin(tInc) + 0.03, 0); }
      eqp.beltMarks = [];
      for (var bm = 0; bm < 8; bm++) eqp.beltMarks.push(box(TG, 0.025, 0.004, 0.6, M.frameLight, 0, 0.142, 0));
    }
    if (sc.indexOf('airbike') >= 0) {
      box(G, 1.45, 0.05, 0.5, M.frame, 0.15, 0.025, 0); // la base llega bajo el poste del ventilador
      beam(G, V(-0.42, 0.05, 0), V(jR.hip.x - 0.02, jR.hip.y - SEAT - 0.08, 0), 0.06, M.frame);
      box(G, 0.13, 0.06, 0.13, M.pad, jR.hip.x - 0.08, jR.hip.y - SEAT - 0.085, 0).userData.noBake = true;
      beam(G, V(0.18, 0.36, 0), V(0.8, 0.62, 0), 0.06, M.frame); beam(G, V(0.8, 0.03, 0), V(0.8, 0.62, 0), 0.07, M.frame);
      var fan = cylZ(G, 0.36, 0.2, M.frameLight, 0.9, 0.52, 0); fan.geometry = new T.CylinderGeometry(0.36, 0.36, 0.2, 48);
      [-1, 1].forEach(function (sg) { var rim = new T.Mesh(new T.TorusGeometry(0.36, 0.015, 8, 48), M.frame); rim.position.set(0.9, 0.52, sg * 0.1); G.add(rim); });
      beam(G, V(0.78, 0.62, 0), V(0.5, 1.3, 0), 0.05, M.frame); box(G, 0.1, 0.08, 0.22, M.frameLight, 0.5, 1.34, 0);
      eqp.crank = new T.Group(); G.add(eqp.crank);
      eqp.airLev = [0, 1].map(function () { var l = beam(G, V(0, 0, 0), V(0, 1, 0), 0.045, M.metal); l.userData.noBake = true; return l; });
      eqp.airGrip = [0, 1].map(function () { var g = beam(G, V(0, 0, 0), V(0, 1, 0), 0.034, M.rubber); g.userData.noBake = true; return g; });
    }
    if (sc.indexOf('roadbike') >= 0) {
      // bicicleta de carretera: ruedas, cuadro en diamante, sillín y manillar de cuernos
      var RW = 0.335, rx = -0.58, fx = 0.6, wy = RW + 0.015, bb = V(0.18, 0.36, 0);
      eqp.wheels = [rx, fx].map(function (x) {
        var g = new T.Group(); g.position.set(x, wy, 0); G.add(g);
        var tire = new T.Mesh(new T.TorusGeometry(RW, 0.014, 10, 60), M.rubber); g.add(tire);
        var rimW = new T.Mesh(new T.TorusGeometry(RW - 0.025, 0.008, 6, 60), M.metal); g.add(rimW);
        for (var sp = 0; sp < 8; sp++) { var spk = box(g, 0.004, RW - 0.03, 0.004, M.metal, 0, 0, 0); spk.geometry.translate(0, (RW - 0.03) / 2, 0); spk.rotation.z = sp * Math.PI / 4; }
        cylZ(g, 0.025, 0.1, M.metal, 0, 0, 0); return g;
      });
      var seatT = V(jR.hip.x - 0.02, jR.hip.y - SEAT - 0.07, 0), head = V(fx - 0.12, 0.88, 0);
      [[bb, seatT], [seatT, head], [bb, head.clone().add(V(0.01, -0.12, 0))], [V(rx, wy, 0), bb], [V(rx, wy, 0), seatT.clone().add(V(0.03, -0.06, 0))], [head.clone().add(V(0, 0.08, 0)), V(fx, wy, 0)]].forEach(function (p) { beam(G, p[0], p[1], 0.035, M.frame); });
      box(G, 0.12, 0.045, 0.13, M.pad, jR.hip.x - 0.09, jR.hip.y - SEAT - 0.065, 0).userData.noBake = true; box(G, 0.13, 0.035, 0.04, M.pad, jR.hip.x + 0.03, jR.hip.y - SEAT - 0.08, 0).userData.noBake = true; // sillín: trasera ancha y punta estrecha
      var stem = head.clone().add(V(0.05, 0.12, 0)); beam(G, head.clone().add(V(0, 0.06, 0)), stem, 0.035, M.frame);
      cylZ(G, 0.014, 0.42, M.metal, stem.x, stem.y, 0);
      [-1, 1].forEach(function (sg) { beam(G, V(stem.x, stem.y, sg * 0.2), V(stem.x + 0.08, stem.y - 0.02, sg * 0.2), 0.03, M.rubber); });
      eqp.crank = new T.Group(); G.add(eqp.crank);
    }
    if (sc.indexOf('bike') >= 0 && sc.indexOf('airbike') < 0 && sc.indexOf('roadbike') < 0) {
      box(G, 1.1, 0.05, 0.45, M.frame, 0.0, 0.025, 0);
      var post = box(G, 0.06, 0.95, 0.06, M.frame, -0.3, 0.5, 0); post.rotation.z = rad(16);
      var fr = box(G, 0.06, 1.2, 0.06, M.frame, 0.3, 0.62, 0); fr.rotation.z = rad(-20);
      box(G, 0.13, 0.06, 0.16, M.pad, jR.hip.x - 0.06, jR.hip.y - SEAT - 0.045, 0); box(G, 0.07, 0.045, 0.04, M.pad, jR.hip.x + 0.04, jR.hip.y - SEAT - 0.06, 0).userData.noBake = true; // sillín: trasera ancha y punta estrecha
      cylZ(G, 0.018, 0.5, M.metal, 0.36, 1.16, 0);
      var fly = cylZ(G, 0.26, 0.06, M.plate, 0.48, 0.42, 0); fly.geometry = new T.CylinderGeometry(0.26, 0.26, 0.06, 40);
      eqp.crank = new T.Group(); G.add(eqp.crank);
    }
    if (sc.indexOf('sledPush') >= 0) {
      // trineo (prowler): patines, postes verticales con empuñaduras y discos en el centro
      var SX = 0.66;
      [-1, 1].forEach(function (sg) { box(G, 0.9, 0.04, 0.06, M.metal, SX + 0.38, 0.02, sg * 0.26); beam(G, V(SX, 0.04, sg * 0.23), V(SX, 1.08, sg * 0.23), 0.05, M.frame); });
      box(G, 0.7, 0.05, 0.58, M.frame, SX + 0.38, 0.065, 0); beam(G, V(SX, 0.55, -0.23), V(SX, 0.55, 0.23), 0.05, M.frame);
      beam(G, V(SX + 0.45, 0.07, 0), V(SX + 0.45, 0.6, 0), 0.05, M.metal);
      [0.13, 0.19, 0.25].forEach(function (y) { var pl = cyl(G, 0.225, 0.05, M.plate); pl.geometry = new T.CylinderGeometry(0.225, 0.225, 0.05, 40); pl.position.set(SX + 0.45, y, 0); });
    }
    if (sc.indexOf('pool') >= 0) {
      var wm = new T.MeshStandardMaterial({ color: 0x2f7fc4, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false });
      var wat = new T.Mesh(new T.BoxGeometry(5, 0.02, 3), wm); wat.position.set(0, 0.56, 0); wat.renderOrder = 2; wat.userData.noBake = true; wat.userData.noTest = true; G.add(wat);
      [-1, 1].forEach(function (sg) { for (var fk = -6; fk <= 6; fk++) { var fl = new T.Mesh(new T.SphereGeometry(0.035, 10, 8), new T.MeshStandardMaterial({ color: fk % 2 ? 0xd94b3a : 0xf2f2f2, roughness: 0.6 })); fl.position.set(fk * 0.2, 0.57, sg * 0.75); fl.userData.noTest = true; G.add(fl); } });
    }
    if (sc.indexOf('stair') >= 0) {
      eqp.steps = [];
      for (var sk = -1; sk < 4; sk++) { var stp = box(G, 0.245, 0.05, 0.62, M.frame, 0, 0, 0); stp.userData.noBake = true; stp.userData.k = sk; eqp.steps.push(stp); }
      // laterales inclinados, barandillas a la altura de la cadera y consola delante
      [-1, 1].forEach(function (sg) {
        beam(G, V(-0.28, 0, sg * 0.35), V(0.6, 0.715, sg * 0.35), 0.07, M.frame); // largueros por la línea de los peldaños: cada peldaño apoya sus extremos en todo el recorrido
        beam(G, V(-0.28, 1.083, sg * 0.3), V(0.55, 1.083, sg * 0.3), 0.035, M.rubber);
        beam(G, V(-0.28, 1.083, sg * 0.3), V(-0.28, 0.2, sg * 0.3), 0.035, M.metal);
      });
      box(G, 1.3, 0.05, 0.8, M.frame, -0.1, 0.025, 0);
      beam(G, V(0.55, 0.02, 0), V(0.55, 1.3, 0), 0.08, M.frame); box(G, 0.12, 0.2, 0.5, M.frameLight, 0.52, 1.38, 0);
    }
    if (sc.indexOf('elliptical') >= 0) {
      box(G, 1.7, 0.06, 0.46, M.frame, 0.18, 0.03, 0);
      var efw = cylZ(G, 0.27, 0.3, M.frame, 0.86, 0.33, 0); efw.geometry = new T.CylinderGeometry(0.27, 0.27, 0.3, 40);
      beam(G, V(0.8, 0.52, 0), V(0.66, 1.28, 0), 0.07, M.frame); box(G, 0.12, 0.1, 0.32, M.frameLight, 0.64, 1.33, 0);
      eqp.ell = { pads: [], rods: [], levs: [], grips: [] };
      [1, -1].forEach(function (sg) {
        var pad = box(G, 0.34, 0.03, 0.13, M.rubber, 0, 0, 0); pad.userData.noBake = true; eqp.ell.pads.push(pad);
        var rod = beam(G, V(0, 0, 0), V(0, 1, 0), 0.04, M.metal); rod.userData.noBake = true; eqp.ell.rods.push(rod);
        var lev = beam(G, V(0, 0, 0), V(0, 1, 0), 0.04, M.metal); lev.userData.noBake = true; eqp.ell.levs.push(lev);
        var gr = beam(G, V(0, 0, 0), V(0, 1, 0), 0.034, M.rubber); gr.userData.noBake = true; eqp.ell.grips.push(gr);
        var lk = beam(G, V(0, 0, 0), V(0, 1, 0), 0.035, M.metal); lk.userData.noBake = true; (eqp.ell.links = eqp.ell.links || []).push(lk);
      });
      beam(G, V(0.6, 0.62, -0.33), V(0.6, 0.62, 0.33), 0.04, M.metal); beam(G, V(0.6, 0.62, 0), V(0.78, 0.63, 0), 0.06, M.frame); // eje de las palancas unido al poste
    }
    if (sc.indexOf('rower') >= 0) {
      box(G, 2.2, 0.05, 0.16, M.frame, 0.05, 0.15, 0); box(G, 0.08, 0.14, 0.4, M.frame, -0.95, 0.07, 0);
      box(G, 0.12, 0.62, 0.44, M.frame, 1.05, 0.31, 0);
      var fw = cylZ(G, 0.25, 0.14, M.plate, 1.08, 0.66, 0); fw.geometry = new T.CylinderGeometry(0.25, 0.25, 0.14, 40);
      [-1, 1].forEach(function (sg) { var fpl = box(G, 0.04, 0.3, 0.14, M.frameLight, 0.765, 0.42, sg * 0.12); fpl.rotation.z = rad(-28); });
      eqp.seat = box(G, 0.22, 0.088, 0.3, M.pad, 0, 0.36 - SEAT - 0.036, 0);
      // mango del remo con la correa que entra en la carcasa del volante
      eqp.rowH = new T.Group(); scene.add(eqp.rowH); cylZ(eqp.rowH, 0.016, 0.5, M.metal, 0, 0, 0); [-1, 1].forEach(function (sg) { cylZ(eqp.rowH, 0.021, 0.12, M.rubber, 0, 0, sg * 0.17); });
      eqp.rowStrap = box(scene, 0.006, 1, 0.025, M.rubber, 0, 0, 0);
    }

    // Pilas y torres
    var tw = null, tw2 = null;
    var compactMachine = needsStack && eq === 'machine' && cableLoads.indexOf(d.load) < 0;
    if (compactMachine) {
      var mpos = d.machinePos || [-0.62, -0.55, 0];
      tw = machineStack(scene, mpos[0], mpos[1], rad(mpos[2] || 0));
      needsStack = false;
    }
    if (needsStack) {
      if (d.towerPos) tw = stackTower(scene, d.towerPos[0], d.towerPos[1], rad(d.towerPos[2] || 0));
      else if (d.load === 'twinCable') { var tp = d.twinPos || [[-0.05, -1.05], [-0.05, 1.05]]; tw = stackTower(scene, tp[0][0], tp[0][1], rad(tp[0][2] || 0)); tw2 = stackTower(scene, tp[1][0], tp[1][1], rad(tp[1][2] || 0)); }
      else if (d.load === 'ankleSide' || sc.indexOf('towerSide') >= 0) tw = stackTower(scene, 0.0, -0.95);
      else if (d.load === 'pulldown') tw = stackTower(scene, 0.68, 0);
      else if (d.load === 'seatedRow') tw = stackTower(scene, 1.02, 0);
      else if (sc.indexOf('towerFront') >= 0 || d.load === 'facePull' || d.load === 'pushdown') tw = stackTower(scene, 0.78, 0);
      else tw = stackTower(scene, -0.75, -0.66);
    }
    if (tw && !tw.compact) eqp.cables.push(cableMesh(scene), cableMesh(scene), cableMesh(scene));
    if (tw2) eqp.cables.push(cableMesh(scene), cableMesh(scene), cableMesh(scene));

    // Cargas
    var bar = null, dbs = [], kb = null, handle = null, handles2 = null, rope = null, smithM = null;
    var barLoads = ['bar', 'back', 'hip', 'handsFront', 'hands', 'overhead'];
    if (barMode && barLoads.indexOf(d.load) >= 0) bar = d.ez ? ezBar(scene) : barbell(scene);
    var smithX = null;
    if (smith && bar) {
      var f0 = poseAt(d, 0).f, j0b = solve(f0.arms && f0.arms.bar ? Object.assign({}, f0, { arms: { ua: 0, fa: 0 } }) : f0);
      smithX = d.load === 'back' ? j0b.shoC.x - 0.08 : (f0.arms && f0.arms.bar === 'hip' ? j0b.hip.x + j0b.fwd.x * 0.15 : j0b.hand.L.clone().add(j0b.hand.R).multiplyScalar(0.5).x); // barra de cadera: el carril va sobre el pliegue de la cadera
      smithM = smithMachine(scene, smithX);
    }
    if (eq === 'dumbbell') {
      if (d.load === 'goblet' || d.load === 'overhead' || d.load === 'single') dbs.push(dumbbell(scene));
      else if (d.load === 'handR' || d.load === 'handL') dbs.push(dumbbell(scene));
      else if (['hands', 'handsFront', 'bar'].indexOf(d.load) >= 0) dbs.push(dumbbell(scene), dumbbell(scene));
      else if (d.load === 'hip') dbs.push(dumbbell(scene));
    }
    if ((eq === 'kettlebell' && d.load !== 'kb2') || d.load === 'kb') kb = kettlebell(scene); // con dos pesas (kb2) no se añade una tercera
    function dHandle() { // agarre en D
      var g = new T.Group(); scene.add(g);
      cylZ(g, 0.016, 0.13, M.rubber, 0, 0, 0);
      var tor = new T.Mesh(new T.TorusGeometry(0.075, 0.01, 8, 24, Math.PI), M.metal); tor.rotation.y = Math.PI / 2; tor.rotation.z = Math.PI; tor.position.y = 0.0; g.add(tor);
      return g;
    }
    var ropeAtt = null;
    if (d.load === 'twinCable') handles2 = [dHandle(), dHandle()];
    else if ((d.load === 'facePull' || d.rope) && tw && !tw.compact) {
      // cuerda de tríceps/face pull: mosquetón, dos ramales trenzados y topes de goma
      handle = new T.Group(); scene.add(handle);
      var ropeMat = new T.MeshStandardMaterial({ color: 0x8c8270, roughness: 0.9 }); // cuerda clara y gruesa: la oscura no se veía sobre el fondo
      handle.add(new T.Mesh(new T.SphereGeometry(0.018, 12, 10), M.metal));
      ropeAtt = { strands: [0, 1, 2, 3].map(function () { var c = new T.Mesh(new T.CylinderGeometry(0.011, 0.011, 1, 8), ropeMat); c.castShadow = true; scene.add(c); return c; }),
        knobs: [0, 1].map(function () { var k = new T.Mesh(new T.SphereGeometry(0.028, 16, 12), M.rubber); scene.add(k); return k; }) };
    }
    else if (d.load !== 'cableR' && d.load !== 'cableL' && ((tw && !tw.compact) || d.load === 'pulldown')) {
      handle = new T.Group(); scene.add(handle);
      var hw = d.handleW || (d.load === 'pulldown' ? 1.1 : (d.load === 'pushdown' ? 0.5 : (d.load === 'seatedRow' ? 0.16 : 0.12)));
      cylZ(handle, 0.015, hw, M.metal, 0, 0, 0);
      if (d.load === 'pushdown' && !d.handleW) { [-1, 1].forEach(function (sg) { var e = cyl(handle, 0.02, 0.1, M.rubber); e.rotation.x = Math.PI / 2; e.position.set(0, 0, sg * 0.19); }); handle.add(new T.Mesh(new T.SphereGeometry(0.028, 12, 10), M.metal)); }
      if (d.load === 'pulldown' && !d.handleW) [-1, 1].forEach(function (sg) { var e = cyl(handle, 0.02, 0.12, M.rubber); e.rotation.x = Math.PI / 2; e.position.set(0, 0, sg * 0.48); });
    }
    var single = null, battle = null, mine = null, hexb = null, plateC = null, mball = null, sball = null, backPad = null, kpads = null;
    if (d.load === 'zercher') bar = barbell(scene);
    var ssbH = null; if (d.ssb && bar) { mats(); ssbH = [0, 1, 2, 3].map(function () { return cyl(scene, 0.022, 1, MAT.metal, 12); }); } // mangos de la barra de seguridad
    if (d.load === 'medball') { mball = new T.Mesh(d.bag ? new T.CapsuleGeometry(0.1, 0.5, 8, 24).rotateX(Math.PI / 2) : new T.SphereGeometry(0.15, 28, 20), new T.MeshStandardMaterial({ color: d.bag ? 0x6b5236 : 0x2d3038, roughness: 0.8 })); mball.castShadow = true; scene.add(mball); }
    if (d.load === 'stabBall') { sball = new T.Mesh(new T.SphereGeometry(0.31, 36, 26), new T.MeshStandardMaterial({ color: 0x3a6fc4, roughness: 0.55 })); sball.castShadow = true; scene.add(sball); }
    if (d.backPad) { backPad = new T.Group(); scene.add(backPad); var bh = d.backHinge; if (bh) box(backPad, 0.18, 0.07, 0.34, M.pad, 0.14, 0, 0); else box(backPad, 0.54, 0.07, 0.24, M.pad, 0, 0, 0); [-1, 1].forEach(function (sg) { if (!bh) cylZ(backPad, 0.045, 0.12, M.pad, 0.28, -0.07, sg * 0.14); else { cylZ(scene, 0.035, 0.07, M.metal, bh[0], bh[1], sg * bh[2]); box(scene, 0.05, bh[1], 0.05, M.frame, bh[0], bh[1] / 2, sg * bh[2]); box(scene, 0.4, 0.04, 0.06, M.frame, bh[0], 0.02, sg * bh[2]); return; } if (d.yoke) return; box(backPad, 0.035, 0.035, 0.2, M.frame, -0.25, 0.0, sg * 0.24); box(backPad, 0.034, 0.15, 0.034, M.frame, -0.25, -0.06, sg * 0.322); }); }
    // Rueda abdominal: rueda con eje y empuñaduras; el centro del eje está entre las manos
    var abW = null;
    if (d.load === 'abWheel') {
      abW = new T.Group(); scene.add(abW);
      var wh = cylZ(abW, 0.1, 0.07, M.rubber, 0, 0, 0); wh.geometry = new T.CylinderGeometry(0.1, 0.1, 0.07, 40);
      cylZ(abW, 0.06, 0.075, M.plateRim, 0, 0, 0);
      cylZ(abW, 0.012, 0.34, M.metal, 0, 0, 0);
      [-1, 1].forEach(function (sg) { cylZ(abW, 0.017, 0.1, M.rubber, 0, 0, sg * 0.125); });
    }
    var pack = null;
    if (d.backpack) {
      pack = new T.Group(); scene.add(pack);
      var pm = new T.MeshStandardMaterial({ color: 0x3b4a3f, roughness: 0.85 }), pm2 = new T.MeshStandardMaterial({ color: 0x2a3329, roughness: 0.9 });
      // cuerpo redondeado (cápsula achatada), bolsillo delantero, tapa y correas sobre los hombros
      var pb = new T.Mesh(new T.CapsuleGeometry(0.12, 0.2, 8, 16), pm); pb.rotation.z = Math.PI / 2; pb.scale.set(1, 1, 1.15); pb.castShadow = true; pack.add(pb);
      var pk = new T.Mesh(new T.CapsuleGeometry(0.06, 0.12, 6, 12), pm2); pk.rotation.z = Math.PI / 2; pk.position.set(-0.06, 0.1, 0); pk.scale.set(1, 1, 1.6); pack.add(pk);
      var lid = new T.Mesh(new T.CapsuleGeometry(0.07, 0.1, 6, 12), pm2); lid.rotation.x = Math.PI / 2; lid.position.set(0.21, 0.01, 0); pack.add(lid);
      [-1, 1].forEach(function (sg) { var st = new T.Mesh(new T.BoxGeometry(0.34, 0.012, 0.045), pm2); st.position.set(0.02, -0.115, sg * 0.1); pack.add(st); });
    }
    var hPad = null, fDb = null, belt = null, aBand = null, kPlat = null, pecP = null;
    var bandM = null, trxM = null, ringM = null, rollM = null, kb2 = null;
    if (d.load === 'kb2') kb2 = [kettlebell(scene), kettlebell(scene)]; // dos pesas rusas, una en cada mano, colgando
    if (d.bands) { var bmat = new T.MeshStandardMaterial({ color: 0x3f8fd6, roughness: 0.6 }); bandM = d.bands.map(function (bd) { return bd.slice(1).map(function () { var b = new T.Mesh(new T.CylinderGeometry(0.008, 0.008, 1, 10), bmat); scene.add(b); return b; }); }); } // cada banda es una polilínea: rodea el cuerpo en vez de atravesarlo
    if (d.trx || d.trxFeet) {
      var tmat = new T.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.8 }), ymat = new T.MeshStandardMaterial({ color: 0xd8b437, roughness: 0.6 });
      trxM = [0, 1].map(function () { var st = new T.Mesh(new T.BoxGeometry(0.035, 1, 0.006), tmat); scene.add(st); var hd = cylZ(scene, 0.016, 0.12, M.rubber, 0, 0, 0); var cl = new T.Mesh(new T.BoxGeometry(0.04, 0.06, 0.01), ymat); scene.add(cl); return { st: st, hd: hd, cl: cl }; });
      var anc = d.trx || d.trxFeet; box(scene, 0.06, 0.06, 0.06, M.metal, anc[0], anc[1] + 0.03, anc[2] || 0);
      // pórtico que sujeta el anclaje (antes era un cubo suelto en el aire)
      [-1, 1].forEach(function (sg) { box(scene, 0.06, anc[1] + 0.09, 0.06, M.frame, anc[0], (anc[1] + 0.09) / 2, (anc[2] || 0) + sg * 0.95); box(scene, 0.5, 0.03, 0.08, M.frame, anc[0], 0.015, (anc[2] || 0) + sg * 0.95); });
      box(scene, 0.06, 0.06, 1.96, M.frame, anc[0], anc[1] + 0.09, anc[2] || 0);
    }
    if (d.rings) ringM = [0, 1].map(function () { var r = new T.Mesh(new T.TorusGeometry(0.09, 0.013, 10, 32), M.frame); scene.add(r); var st = new T.Mesh(new T.BoxGeometry(0.03, 1, 0.005), new T.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.8 })); scene.add(st); return { r: r, st: st }; });
    if (d.wristRoller) { rollM = { bar: cylZ(scene, 0.016, 0.5, M.rubber, 0, 0, 0), rope: cyl(scene, 0.004, 1, M.metal), plate: cyl(scene, 0.1, 0.03, M.plate) }; rollM.plate.geometry = new T.CylinderGeometry(0.1, 0.1, 0.03, 32); }
    var pecH = null;
    if (d.pecHandles) pecH = [0, 1].map(function () { return { grip: cyl(scene, 0.017, 0.2, M.rubber, 16), arm: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.04, M.frame), drop: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.04, M.frame) }; });
    if (d.pecPads) pecP = [0, 1].map(function () { return { pad: box(scene, 0.07, 0.2, 0.05, M.pad, 0, 0, 0), grip: cyl(scene, 0.017, 0.1, M.rubber, 16), gl: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.025, M.frame), arm: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.04, M.frame), drop: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.04, M.frame) }; });
    if (d.hipPad) { hPad = { pad: cylZ(scene, 0.06, 0.62, M.pad, 0, 0, 0), lev: [0, 1].map(function () { return beam(scene, V(0, 0, 0), V(0, 1, 0), 0.05, M.frame); }), grip: [0, 1].map(function () { return beam(scene, V(0, 0, 0), V(0, 1, 0), 0.032, M.rubber); }) }; }
    if (d.load === 'feetDb') fDb = dumbbell(scene);
    var legLev = null;
    if (d.legLever) { // hiperextensión inversa: péndulo con eje a la altura de la cadera (por fuera), rodillo en los tobillos y bocín con disco abajo
      legLev = { arms: [0, 1].map(function () { return beam(scene, V(0, 0, 0), V(0, 1, 0), 0.045, M.frame); }), roll: cylZ(scene, 0.045, 0.34, M.pad, 0, 0, 0), horn: cylZ(scene, 0.025, 0.5, M.metal, 0, 0, 0), plates: [-1, 1].map(function (sg) { var p = cylZ(scene, 0.17, 0.035, M.plate, 0, 0, 0); p.geometry = new T.CylinderGeometry(0.17, 0.17, 0.035, 36); return p; }) };
      var llA = solve(poseAt(d, 0).f).hip; [-1, 1].forEach(function (sg) { box(scene, 0.06, llA.y, 0.06, M.frame, llA.x, llA.y / 2, sg * 0.28); cylZ(scene, 0.04, 0.08, M.metal, llA.x, llA.y, sg * 0.28); });
    }
    if (d.beltPlate) {
      belt = { plate: cylX(scene, 0.16, 0.035, M.plate, 0, 0, 0), ch: [0, 1].map(function () { return beam(scene, V(0, 0, 0), V(0, 1, 0), 0.008, M.metal); }) };
      belt.plate.geometry = new T.CylinderGeometry(0.16, 0.16, 0.035, 40);
      belt.ring = new T.Mesh(new T.TorusGeometry(0.16, 0.035, 8, 40), new T.MeshStandardMaterial({ color: 0x24262c, roughness: 0.9 })); belt.ring.rotation.x = Math.PI / 2; belt.ring.scale.set(0.825, 1.06, 0.5); scene.add(belt.ring); // cintura: más ancha de lado que de fondo, pegada a la espalda y por encima de los muslos
    }
    if (d.ankleBand) { var bm = new T.MeshStandardMaterial({ color: 0x3f8fd6, roughness: 0.6 }); aBand = [0, 1].map(function () { var b = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, 1, 10), bm); scene.add(b); return b; }); }
    if (d.kneePlatform) { kPlat = { pad: box(scene, 0.34, 0.06, 0.42, M.pad, 0, 0, 0), lev: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.05, M.frame) };
      // eje de la palanca sobre dos postes al suelo y larguero hasta la torre (antes la palanca acababa en el aire)
      var kp = d.kneePlatform, mp = d.machinePos; [-1, 1].forEach(function (sg) { box(scene, 0.06, kp[1] + 0.05, 0.03, M.frame, kp[0], (kp[1] + 0.05) / 2, sg * 0.05); });
      var kax = cyl(scene, 0.015, 0.16, M.metal); kax.rotation.x = Math.PI / 2; kax.position.set(kp[0], kp[1], 0); box(scene, 0.3, 0.03, 0.3, M.frame, kp[0], 0.015, 0);
      beam(scene, V(kp[0], 0.03, 0), V(mp[0], 0.03, mp[1]), 0.06, M.frame); }
    // Disco apoyado sobre la espalda (plancha con peso)
    var bPlate = null;
    if (d.backPlate) {
      bPlate = new T.Group(); scene.add(bPlate);
      var bp = cyl(bPlate, 0.225, 0.045, M.plate); bp.geometry = new T.CylinderGeometry(0.225, 0.225, 0.045, 48);
      cyl(bPlate, 0.05, 0.05, M.plateRim);
      var brim = new T.Mesh(new T.TorusGeometry(0.219, 0.011, 8, 48), M.plateRim); brim.rotation.x = Math.PI / 2; brim.position.y = 0.023; bPlate.add(brim);
    }
    // Máquina de crunch: almohadilla de pecho con asas, unida a palancas que giran a la altura de la cadera
    var fPad = null, fLev = null;
    if (d.frontPad) {
      fPad = new T.Group(); scene.add(fPad);
      box(fPad, 0.15, 0.07, 0.3, M.pad, 0, 0, 0);
      [-1, 1].forEach(function (sg) { cylX(fPad, 0.016, 0.16, M.rubber, 0.05, 0.03, sg * 0.21); box(fPad, 0.03, 0.03, 0.12, M.frame, 0.05, 0.03, sg * 0.25); });
      fLev = [0, 1, 2].map(function () { return beam(scene, V(0, 0, 0), V(0, 1, 0), 0.045, M.frame); });
    }
    // Hack de discos: el carro (respaldo) lleva el bastidor, los cuernos y los discos; los raíles y la base se colocan en cada fotograma
    var hackF = null;
    if (d.hackSled && backPad) {
      box(backPad, 0.7, 0.05, 0.3, M.frame, -0.02, 0.075, 0);
      [-1, 1].forEach(function (sg) {
        box(backPad, 0.05, 0.05, 0.3, M.frame, 0.22, 0.1, sg * 0.27);
        cylZ(backPad, 0.025, 0.22, M.metal, 0.22, 0.1, sg * 0.5);
        [0.455, 0.502].forEach(function (z) {
          cylZ(backPad, 0.225, 0.045, M.plate, 0.22, 0.1, sg * z).geometry = new T.CylinderGeometry(0.225, 0.225, 0.045, 48);
          var rim = new T.Mesh(new T.TorusGeometry(0.219, 0.011, 8, 48), M.plateRim); rim.position.set(0.22, 0.1, sg * (z + 0.023)); backPad.add(rim);
          cylZ(backPad, 0.05, 0.05, M.plateRim, 0.22, 0.1, sg * z);
        });
      });
      var pa = rad(d.hackSled.tilt || 20), pd = V(Math.cos(pa), Math.sin(pa), 0), pn = V(-Math.sin(pa), Math.cos(pa), 0), p0 = V(d.hackSled.at[0], d.hackSled.at[1], 0);
      var plat = box(scene, 0.56, 0.04, 0.66, M.frame, 0, 0, 0); plat.position.copy(p0.clone().add(pd.clone().multiplyScalar(0.07)).add(pn.clone().multiplyScalar(-0.022))); plat.rotation.z = pa; plat.userData.noBake = true;
      var pf = p0.clone().add(pd.clone().multiplyScalar(0.33)).add(pn.clone().multiplyScalar(-0.05)), pb = p0.clone().add(pd.clone().multiplyScalar(-0.19)).add(pn.clone().multiplyScalar(-0.05));
      [-1, 1].forEach(function (sg) { beam(scene, V(pf.x, pf.y, sg * 0.3), V(pf.x, 0, sg * 0.3), 0.05, M.frame).userData.noBake = true; beam(scene, V(pb.x, Math.max(pb.y, 0.03), sg * 0.3), V(pb.x, 0, sg * 0.3), 0.05, M.frame).userData.noBake = true; beam(scene, V(pb.x - 0.05, 0.03, sg * 0.3), V(pf.x + 0.05, 0.03, sg * 0.3), 0.05, M.frame).userData.noBake = true; });
      hackF = [0, 1, 2, 3, 4, 5, 6, 7].map(function () { return beam(scene, V(0, 0, 0), V(0, 1, 0), 0.06, M.frame); });
    }
    if (d.kneePads) { kpads = [0, 1].map(function () { var g = new T.Group(); scene.add(g); box(g, 0.16, 0.18, 0.05, M.pad, 0, 0, 0); return g; }); }
    if (d.load === 'hexbar') {
      hexb = new T.Group(); scene.add(hexb);
      var hx = [[0.33, 0], [0.16, 0.29], [-0.16, 0.29], [-0.33, 0], [-0.16, -0.29], [0.16, -0.29]];
      for (var hi2 = 0; hi2 < 6; hi2++) { var p1 = V(hx[hi2][0], 0, hx[hi2][1]), p2 = V(hx[(hi2 + 1) % 6][0], 0, hx[(hi2 + 1) % 6][1]); var sgm = cylZ(hexb, 0.016, 1, M.metal, 0, 0, 0); segment(sgm, p1, p2); }
      [-1, 1].forEach(function (sg) {
        var hg = cylZ(hexb, 0.016, 0.16, M.rubber, 0, 0, 0); hg.position.set(0, 0, sg * 0.29); hg.rotation.set(0, Math.PI / 2, 0);
        var sl = cylZ(hexb, 0.026, 0.32, M.metal, 0, 0, sg * 0.5);
        [0.42, 0.48].forEach(function (z) { var pl = cylZ(hexb, 0.225, 0.045, M.plate, 0, 0, sg * z); pl.geometry = new T.CylinderGeometry(0.225, 0.225, 0.045, 48); });
      });
    }
    if (d.load === 'plate') { plateC = new T.Group(); scene.add(plateC); var pc0 = cylZ(plateC, 0.16, 0.035, M.plate, 0, 0, 0); pc0.geometry = new T.CylinderGeometry(0.16, 0.16, 0.035, 40); }
    if (d.load === 'landmine') {
      // barra de landmine: un extremo en el pivote del suelo, discos junto a las manos
      mine = new T.Group(); scene.add(mine);
      cylZ(mine, 0.015, 2.0, M.metal, 0, 0, 1.0);
      var mpr = d.minePlateR || 0.16, mp = cylZ(mine, mpr, 0.045, M.plate, 0, 0, 1.78); mp.geometry = new T.CylinderGeometry(mpr, mpr, 0.045, 40);
      cylZ(mine, 0.026, 0.22, M.metal, 0, 0, 1.88);
      var mpv = d.minePivot || [1.75, 0.07, 0]; box(scene, 0.12, 0.08, 0.12, M.frame, mpv[0], 0.04, mpv[2] || 0);
    }
    if (d.load === 'grips') handles2 = [dHandle(), dHandle()];
    var levers = null, rotFrame = null, yoke = null;
    if (d.fixedGrips) { var fgH = solve(poseAt(d, 0).f).hand; ['L', 'R'].forEach(function (k) { var h = fgH[k]; cylX(scene, 0.017, 0.14, M.rubber, h.x, h.y, h.z); box(scene, 0.035, h.y - 0.02, 0.035, M.frame, h.x - 0.06, (h.y - 0.02) / 2, h.z); }); } // asas fijas donde descansan las manos (manos quietas)
    if (d.yoke) { // almohadillas sobre los hombros con agarres; se sujetan a un eje ('auto' o [x, y]), a dos guías verticales (rail: x) o al respaldo (back)
      var yk = d.yoke, mk = function (w, mat) { return box(scene, w, 1, w, mat, 0, 0, 0); };
      yoke = { pads: [box(scene, 0.12, 0.06, 0.15, M.pad, 0, 0, 0), box(scene, 0.12, 0.06, 0.15, M.pad, 0, 0, 0)], cross: mk(0.045, M.frame), arms: [mk(0.045, M.frameLight), mk(0.045, M.frameLight)], grips: yk.grips ? [mk(0.03, M.rubber), mk(0.03, M.rubber)] : null };
      if (yk.pivot) {
        var ypv = yk.pivot;
        if (ypv === 'auto') {
          var ysA = solve(poseAt(d, 0).f).sho.R, ysB = solve(poseAt(d, 0.5).f).sho.R, ym = ysB.clone().sub(ysA), yml = Math.max(ym.length(), 1e-3), yt = V(-1, 0.7, 0), yn = yt.clone().sub(ym.clone().multiplyScalar(yt.dot(ym) / (yml * yml))).normalize();
          var ypp = ysA.clone().add(ysB).multiplyScalar(0.5).add(yn.multiplyScalar(Math.max(0.55, yml)));
          ypv = [ypp.x - 0.05, ypp.y + 0.05];
        }
        yoke.piv = ypv;
        [-1, 1].forEach(function (sg) { cylZ(scene, 0.045, 0.08, M.metal, ypv[0], ypv[1], sg * 0.3); box(scene, 0.07, ypv[1], 0.07, M.frame, ypv[0], ypv[1] / 2, sg * 0.3); });
        box(scene, 0.06, 0.06, 0.6, M.frame, ypv[0], ypv[1], 0);
      }
      if (yk.rail != null) { [-1, 1].forEach(function (sg) { box(scene, 0.07, 2.2, 0.07, M.frame, yk.rail, 1.1, sg * 0.32); }); box(scene, 0.07, 0.07, 0.71, M.frame, yk.rail, 2.2, 0); }
    }
    if (d.leverFrame === 'overhead') { // marco que gira sobre un eje vertical encima de la cabeza (rotación de tronco): brazo arriba, barra que baja y travesaño entre los agarres
      var rfA = solve(poseAt(d, 0).f), rfX = rfA.hip.x, rfY = Math.max(1.42, rfA.head.y + 0.16);
      box(scene, 0.06, 2.0 - rfY, 0.06, M.frame, rfX, (2.0 + rfY) / 2, 0);
      if (tw) beam(scene, V(rfX, 2.0, 0), V(tw.group.position.x, 2.0, tw.group.position.z), 0.06, M.frame);
      if (tw) box(scene, 0.06, 2.0 - 1.46, 0.06, M.frame, tw.group.position.x, (2.0 + 1.46) / 2, tw.group.position.z);
      rotFrame = { top: V(rfX, rfY, 0), a: box(scene, 0.045, 1, 0.045, M.frameLight, 0, 0, 0), b: box(scene, 0.04, 1, 0.04, M.frameLight, 0, 0, 0), c: box(scene, 0.035, 1, 0.035, M.frameLight, 0, 0, 0) };
    } else if (d.load === 'grips' && !d.noLever) { // palanca rígida de la máquina a cada agarre (eje fijo con soporte a la torre): el agarre nunca flota
      var lvA = solve(poseAt(d, 0).f).hand, lvB = solve(poseAt(d, d.keys ? (d.thumb || 0.5) : 0.5).f).hand;
      var lvT = tw ? tw.group.position.clone().setY(1.1) : V(-0.6, 1.1, 0);
      levers = ['L', 'R'].map(function (k) {
        var a = lvA[k], b = lvB[k], mid = a.clone().add(b).multiplyScalar(0.5), m = b.clone().sub(a), ml = m.length(), piv;
        if (d.leverPivot) piv = V(d.leverPivot[0], d.leverPivot[1], (k === 'L' ? -1 : 1) * d.leverPivot[2]);
        else {
          var t = lvT.clone().setZ(mid.z).sub(mid), n = ml > 0.02 ? t.clone().sub(m.clone().multiplyScalar(t.dot(m) / (ml * ml))) : t.clone();
          if (n.length() < 1e-3) n = V(0, 1, 0);
          piv = mid.clone().add(n.normalize().multiplyScalar(Math.max(0.38, ml * 0.75)));
        }
        var arm = box(scene, 0.035, 1, 0.035, M.frameLight, 0, 0, 0);
        cylZ(scene, 0.035, 0.07, M.metal, piv.x, piv.y, piv.z);
        var lf = tw && !d.leverFloor ? V(tw.group.position.x, Math.min(1.42, Math.max(0.1, piv.y)), tw.group.position.z) : V(piv.x, 0, piv.z); // leverFloor: soporte vertical al suelo
        if (tw && tw.compact && !d.leverFloor) { tw.linked = 1; tw.group.updateMatrixWorld(true); var pl = tw.group.worldToLocal(piv.clone()); lf = tw.group.localToWorld(V(pl.x < 0 ? -0.18 : 0.18, lf.y, clamp(pl.z, -0.18, 0.18))); } // la viga acaba en el lateral de la torre, no en el hueco de las placas
        if (lf.distanceTo(piv) > 0.05) beam(scene, piv, lf, 0.05, M.frame);
        return { arm: arm, piv: piv };
      });
    }
    if (d.load === 'cableR' || d.load === 'cableL') single = dHandle();
    if (d.load === 'battle') {
      var bMat = new T.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.95 });
      battle = { mat: bMat, meshes: [null, null], anchor: V(2.4, 0.12, 0) };
      box(scene, 0.12, 0.24, 0.3, M.frame, 2.45, 0.12, 0);
    }
    if (d.load === 'rope') {
      rope = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([V(0, 1, -0.3), V(0, 0, 0), V(0, 1, 0.3)]), 24, 0.007, 6), M.accent);
      scene.add(rope);
    }

    // Colisiones precalculadas con el modelo real (cojines ajustados y desvío de las manos con pesas)
    var held = dbs.slice(); if (kb) held.push(kb);
    var meshList = []; scene.traverse(function (o) { if (o.isMesh && !o.isSkinnedMesh) meshList.push(o); });
    var bake = MODEL && !global.FORJA3D_NO_BAKE ? BAKED[key + ':' + eq] : null;
    if (bake && bake.pads) bake.pads.forEach(function (p) { var m = meshList[p[0]]; if (m) m.position.add(V(p[1], p[2], p[3])); });
    var hoff = bake && bake.h ? bake.h : null, boff = bake && bake.b ? bake.b : null, gfold = bake && bake.g ? bake.g : null;
    function foldAt(ph) { var n = gfold.length, x = clamp(ph, 0, 1) * (n - 1), i0 = Math.floor(x), i1 = Math.min(n - 1, i0 + 1), t = x - i0; return [0, 1].map(function (c) { return gfold[i0][c] * (1 - t) + gfold[i1][c] * t; }); }
    function hoffAt(ph) {
      var n = hoff.length, x = clamp(ph, 0, 1) * (n - 1), i0 = Math.floor(x), i1 = Math.min(n - 1, i0 + 1), t = x - i0, a = hoff[i0], b = hoff[i1];
      function at(o) { return [0, 1, 2].map(function (c) { return (a[o + c] * (1 - t) + b[o + c] * t) / 1000; }); }
      return { L: at(0), R: at(3) };
    }

    // Cámara
    var camera = new T.PerspectiveCamera(30, 1, 0.1, 50);
    var cam = d.cam || {};
    var az = cam.az != null ? cam.az : 32, el = cam.el != null ? cam.el : 12;
    // segunda perspectiva: la cámara gira ~100° alrededor del ejercicio para verlo desde el otro lado
    if (view === 2) {
      // otro ángulo que muestre el músculo principal: de espaldas para la cadena posterior, de frente para la anterior;
      // si la vista principal ya es esa, se usa el perfil puro
      var backM = ['lats', 'traps', 'trapsU', 'deltsR', 'lowback', 'glutes', 'gluteMed', 'hams', 'triceps', 'calves', 'soleus'];
      var isBack = (d.p || []).some(function (m) { return backM.indexOf(m) >= 0; });
      var cands = isBack ? [-125, 90, 0] : [90, -125, 0];
      function adiff(a1, a2) { var x = Math.abs(((a1 - a2) % 360 + 540) % 360 - 180); return x; }
      var az2 = cands[0]; for (var ci = 0; ci < cands.length; ci++) { if (adiff(cands[ci], az) >= 55) { az2 = cands[ci]; break; } }
      var tA = Math.abs(((d.A || {}).torso) || 0), lying = tA > 60 && tA < 125;
      az = cam.az2 != null ? cam.az2 : az2; el = cam.el2 != null ? cam.el2 : Math.max(lying ? 38 : 10, el);
      // si la torre de poleas queda entre la cámara y la persona, se gira la cámara hacia el perfil
      if (cam.az2 == null && tw && tw.top) {
        var ttp = tw.top(), taz = Math.atan2(ttp.x, ttp.z) * 180 / Math.PI;
        if (adiff(taz, az) < 40) az = adiff(taz, 0) > 60 ? 0 : (az > 0 ? az - 90 : az + 90);
      }
    }
    var samples = (d.keys || d.cyclic) ? [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9] : [0, 0.42];
    var js = samples.map(function (ph) { var pp = poseAt(d, ph).f; return solve(pp.arms && pp.arms.bar ? Object.assign({}, pp, { arms: { ua: 0, fa: 0 } }) : pp); });
    var pts = [];
    js.forEach(function (jj) { pts.push(jj.head, jj.hip, jj.hand.L, jj.hand.R, jj.ank.L, jj.ank.R, jj.toe.R, jj.knee.R); });
    var maxY = Math.max.apply(null, pts.map(function (p) { return p.y; })) + 0.18;
    var minX = Math.min.apply(null, pts.map(function (p) { return p.x; })) - 0.2, maxX = Math.max.apply(null, pts.map(function (p) { return p.x; })) + 0.2;
    if (tw && !tw.compact) maxY = Math.max(maxY, 2.35);
    if (kb) maxY += 0.14; // la pesa rusa sobresale por encima de la mano
    if (d.flight) { var jfm = solve(poseAt(d, (d.flight[0] + d.flight[1]) / 2).f); maxY = Math.max(maxY, (jfm.hand.L.y + jfm.hand.R.y) / 2 + d.flight[2] + 0.32); } // el balón lanzado no sale del cuadro
    var cx = (minX + maxX) / 2, cy = cam.y != null ? cam.y : maxY / 2;
    var ext = Math.max(maxX - minX, maxY, 1.4, 2 * (maxY - cy), 2 * cy); // con altura de cámara fija, que no se corte la cabeza ni los pies
    var dist = (ext / 2) / Math.tan(rad(15)) * 1.08 * (cam.dist || 1);
    var tgt = V(cx, cy, 0);
    if (bar && !d.ez) { // que los discos de la barra no se salgan del cuadro (con perspectiva)
      var rgt = V(Math.cos(rad(az)), 0, -Math.sin(rad(az))), bck = V(Math.cos(rad(el)) * Math.sin(rad(az)), Math.sin(rad(el)), Math.cos(rad(el)) * Math.cos(rad(az)));
      js.forEach(function (jj) { var hm2 = d.load === 'back' ? jj.shoC : jj.hand.L.clone().add(jj.hand.R).multiplyScalar(0.5); [-0.76, 0.76].forEach(function (z) { var e = V(hm2.x, hm2.y, z).sub(tgt); dist = Math.max(dist, (Math.abs(e.dot(rgt)) + 0.16) / Math.tan(rad(15)) + e.dot(bck)); }); });
    }
    camera.position.set(tgt.x + dist * Math.cos(rad(el)) * Math.sin(rad(az)), tgt.y + dist * Math.sin(rad(el)), tgt.z + dist * Math.cos(rad(el)) * Math.cos(rad(az)));
    camera.lookAt(tgt);

    var liftAt = d.liftAt == null ? 1 : d.liftAt;
    function handFrame(j, k) { var dir = j.handDir[k], n = j.palm[k]; return { dir: dir, n: n, k: dir.clone().cross(n).normalize() }; }
    function orient(mesh, pos, axis) { mesh.position.copy(pos); mesh.quaternion.setFromUnitVectors(V(0, 0, 1), axis.clone().normalize()); }

    var state = { j: null, solids: solids, held: held, meshList: meshList };
    var armSup = null;
    var autoRelax = null; // manos que no tienen nada que agarrar en todo el ciclo: sueltas, no en puño
    function update(phase) {
      var pr = poseAt(d, phase), f = pr.f, u = pr.u;
      var A = f.arms || {};
      if (A.bar) {
        var j0 = solve(Object.assign({}, f, { arms: { ua: 0, fa: 0 } }));
        var bp, gw2 = 0.42, pole = [0, -1, 0.5];
        if (A.bar === 'back' || A.bar === 'ssb') { bp = j0.shoC.clone().add(j0.up.clone().multiplyScalar(0.05)).add(j0.fwd.clone().multiplyScalar(-0.05)); pole = [0, -1, 0.35]; }
        else { bp = j0.hip.clone().add(j0.fwd.clone().multiplyScalar(0.15)); gw2 = 0.4; }
        // en la Smith la barra solo sube y baja: el cuerpo se ajusta para mantenerla en su guía
        if (smithX != null && (A.bar === 'back' || A.bar === 'ssb')) {
          var dx = smithX - bp.x;
          f = Object.assign({}, f, { hip: [f.hip[0] + dx, f.hip[1]] }); bp.x = smithX;
        }
        f = Object.assign({}, f, { arms: A.bar === 'ssb' ? { relC: [0.26, -0.01], gw: 0.19, pole: [0, -1, 0.4], palm: 'neu' } : { ik: [bp.x, bp.y], gw: A.gw || gw2, pole: A.pole || pole, palm: 'pro' } }); // ssb: barra de seguridad, manos en los mangos por delante
        f._bar = bp;
      }
      if (hoff) f = Object.assign({}, f, { _hOff: hoffAt(phase) });
      if (boff) { var bn = boff.length, bx = clamp(phase, 0, 1) * (bn - 1), b0 = Math.floor(bx), b1 = Math.min(bn - 1, b0 + 1), bt = bx - b0; f = Object.assign({}, f, { _bOff: [(boff[b0][0] * (1 - bt) + boff[b1][0] * bt) / 1000, (boff[b0][1] * (1 - bt) + boff[b1][1] * bt) / 1000] }); }
      if (!d.noHang && (f._bar || /^(hands|handR|handL|bar|kb|kb2|plate|plates|hexbar|single)$/.test(d.load || ''))) f = Object.assign({}, f, { _free: 1 }); /* noHang: manos apoyadas sobre pesas (plancha) */ // peso libre en la mano: si el brazo cuelga, se estira del todo
      var j = solve(f);
      state.j = j; j.autoRelax = autoRelax; j.armSup = armSup; j.twP = d.twP; j.pit = d.pit; if (gfold) j.fold = foldAt(phase);
      if (model) model.pose(j); else poseBody(body, j);
      var lift = d.cyclic || d.keys ? 0 : (liftAt === 1 ? u : 1 - u);
      var hm = j.hand.L.clone().add(j.hand.R).multiplyScalar(0.5);

      if (bar) {
        var bpos = f._bar ? f._bar : hm;
        if (smithX != null) bpos = V(smithX, bpos.y, 0);
        bar.position.copy(bpos);
        if (smithM) smithM.carriage.position.y = bpos.y;
        if (ssbH) ['L', 'R'].forEach(function (k, i) { var sg = k === 'L' ? -1 : 1; var s0 = bpos.clone().add(j.sideT.clone().multiplyScalar(0.19 * sg)).add(j.up.clone().multiplyScalar(0.03)), mid = s0.clone().add(j.fwd.clone().multiplyScalar(0.15)).add(j.up.clone().multiplyScalar(0.05)); segment(ssbH[i], s0, mid); segment(ssbH[i + 2], mid, j.hand[k]); }); // mango curvo: sale hacia delante por encima del hombro y baja a la mano
      }
      if (dbs.length === 2) ['L', 'R'].forEach(function (k, i) { orient(dbs[i], j.hand[k], handFrame(j, k).k); });
      else if (dbs.length === 1) {
        if (d.load === 'handR' || d.load === 'handL') { var kk = d.load === 'handR' ? 'R' : 'L'; orient(dbs[0], j.hand[kk], handFrame(j, kk).k); }
        else if (d.load === 'goblet' && d.dbAlongArms) { var ad = hm.clone().sub(j.shoC).normalize(); orient(dbs[0], hm.clone().add(ad.clone().multiplyScalar(0.1)), ad); } // swing: la mancuerna cuelga en la prolongación de los brazos
        else if (d.load === 'goblet') { orient(dbs[0], hm.clone().add(j.up.clone().multiplyScalar(-0.1)), j.up); }
        else if (d.load === 'overhead') {
          // sujetada por el disco superior con ambas manos: cuelga a lo largo de los antebrazos
          var fd = j.hand.R.clone().sub(j.el.R).add(j.hand.L.clone().sub(j.el.L)).normalize();
          orient(dbs[0], hm.clone().add(j.up.clone().multiplyScalar(-0.06 - 0.02 * (1 - Math.abs(fd.y)))), j.up); // cuelga en vertical: el disco de arriba descansa sobre las palmas
        }
        else if (d.load === 'single') { var fds = j.hand.R.clone().sub(j.el.R).add(j.hand.L.clone().sub(j.el.L)).normalize(); orient(dbs[0], hm.clone().add(fds.clone().multiplyScalar(-0.045)), fds); } // a lo largo de los antebrazos: las palmas empujan el disco de arriba y el resto cuelga entre las muñecas
        else if (d.load === 'hip') orient(dbs[0], hm.clone().add(j.fwd.clone().multiplyScalar(0.03)), V(0, 0, 1)); // mancuerna atravesada sobre la cadera
        else dbs[0].position.copy(hm.clone().add(j.fwd.clone().multiplyScalar(0.035)));
      }
      if (kb && d.kbHand) { // pesa rusa en una mano: colgando ('hang') o apoyada en el dorso del antebrazo ('rack')
        var kk = f.kbH || d.kbHand[0], kh = j.hand[kk], kw = f.kbRack != null ? clamp(f.kbRack, 0, 1) : (d.kbHand[1] === 'rack' ? 1 : 0);
        var kRack = j.el[kk].clone().sub(kh).normalize().multiplyScalar(0.4).add(j.palm[kk].clone().multiplyScalar(-1)).normalize(), kHang = d.kbHand[2] === 'down' ? V(0, -1, 0) : kh.clone().sub(j.sho[kk]).normalize(); // 'down': movimiento lento, la pesa cuelga a plomo
        var kd = kHang.multiplyScalar(1 - kw).add(kRack.multiplyScalar(kw)); if (kd.lengthSq() < 1e-6) kd = V(0, -1, 0); kd.normalize(); // f.kbRack: 0 colgando, 1 sobre el antebrazo
        kb.position.copy(kh); kb.quaternion.setFromUnitVectors(V(0, -1, 0), kd);
      } else if (kb && d.kbDown) { // asa entre las dos manos y la pesa siempre colgando; ligera, para que pase junto a la cabeza
        var ha = j.hand.R.clone().sub(j.hand.L).setY(0).normalize(); kb.scale.setScalar(0.72); kb.position.copy(hm); kb.rotation.set(0, Math.atan2(ha.x, ha.z), 0);
      } else if (kb) { var kh = d.load === 'handL' ? j.hand.L : d.load === 'handR' ? j.hand.R : hm, ks = d.load === 'handL' ? j.sho.L : d.load === 'handR' ? j.sho.R : j.shoC; var kdA = kh.clone().sub(ks), kwA = Math.max(ssm(0.04, 0.14, kh.y - ks.y), ssm(0.42, 0.56, kdA.length())), kfw = kdA.clone().setY(0); kfw = kfw.lengthSq() > 1e-6 ? kfw.normalize() : j.fwd.clone(); kb.position.copy(kh).add(kfw.multiplyScalar(0.004 * (1 - kwA))); kb.quaternion.setFromUnitVectors(V(0, -1, 0), V(0, -1, 0).multiplyScalar(1 - kwA).add(kdA.normalize().multiplyScalar(kwA)).normalize()); } // pesa rusa en una mano o entre las dos: con el brazo estirado sigue al brazo (balanceo); con el codo doblado cuelga
      if (handle) {
        if (d.load === 'ankle' || d.load === 'ankleSide') handle.position.copy(j.ank.R);
        else handle.position.copy(hm);
        if ((d.load === 'seatedRow' || d.load === 'facePull') && !d.handleW) handle.quaternion.setFromUnitVectors(V(0, 0, 1), V(0, 1, 0));
        if (d.load === 'seatedRow' && !d.handleW && !ropeAtt) { // agarre en V: un asa vertical en cada mano unida a la barra central (antes la barra quedaba entre las manos y ninguna la cerraba)
          if (!handle.vg) { var Mv = mats(); handle.vg = [0, 1].map(function () { return { g: cyl(scene, 0.016, 0.12, Mv.rubber), r: beam(scene, V(0, 0, 0), V(0, 1, 0), 0.02, Mv.metal) }; }); }
          ['L', 'R'].forEach(function (k, i) { var vg = handle.vg[i], h = j.hand[k]; vg.g.position.copy(h); vg.g.quaternion.setFromUnitVectors(V(0, 1, 0), handFrame(j, k).k.clone().normalize()); segment(vg.r, h, hm); });
        }
        if (ropeAtt) {
          var toP = (d.anchor ? V(d.anchor[0], d.anchor[1], d.anchor[2] || 0) : (d.load === 'pushdown' ? V(0.72, 2.12, 0) : V(0.72, d.pulleyY != null ? d.pulleyY : 1.52, 0))).sub(hm).normalize(), clip = hm.clone().add(toP.multiplyScalar(d.load === 'pushdown' ? 0.16 : 0.2));
          handle.position.copy(clip);
          ['L', 'R'].forEach(function (k, i) {
            var hnd = j.hand[k], dirR = hnd.clone().sub(clip).normalize(), side = V(0, 1, 0).cross(dirR).normalize().multiplyScalar(0.006);
            segment(ropeAtt.strands[i * 2], clip.clone().add(side), hnd.clone().add(side));
            segment(ropeAtt.strands[i * 2 + 1], clip.clone().sub(side), hnd.clone().sub(side));
            ropeAtt.knobs[i].position.copy(hnd.clone().add(dirR.multiplyScalar(0.035)));
          });
        }
      }
      if (handles2) ['L', 'R'].forEach(function (k, i) { orient(handles2[i], j.hand[k], handFrame(j, k).k); });
      if (yoke) {
        var yP = ['L', 'R'].map(function (k) { return j.sho[k].clone().add(j.up.clone().multiplyScalar(0.13)); }), yB = yP.map(function (p) { return p.clone().add(j.fwd.clone().multiplyScalar(-0.07)); });
        yoke.pads.forEach(function (p, i) { p.position.copy(yP[i]); p.quaternion.setFromUnitVectors(V(0, 1, 0), j.up.clone().normalize()); });
        segment(yoke.cross, yB[0], yB[1]);
        yoke.arms.forEach(function (a, i) {
          var sg = i ? 1 : -1, end = yoke.piv ? V(yoke.piv[0], yoke.piv[1], sg * 0.3) : d.yoke.rail != null ? V(d.yoke.rail, yB[i].y, sg * 0.32) : yB[i].clone().add(j.fwd.clone().multiplyScalar(-0.1));
          segment(a, yB[i], end);
        });
        if (yoke.grips) ['L', 'R'].forEach(function (k, i) { segment(yoke.grips[i], yP[i].clone().add(j.fwd.clone().multiplyScalar(0.05)), j.hand[k]); });
      }
      if (rotFrame) {
        var rfm = j.hand.L.clone().add(j.hand.R).multiplyScalar(0.5), rfc = V(rfm.x, rotFrame.top.y, rfm.z);
        segment(rotFrame.a, rotFrame.top, rfc); segment(rotFrame.b, rfc, rfm); segment(rotFrame.c, j.hand.L, j.hand.R);
      }
      if (levers) ['L', 'R'].forEach(function (k, i) { // la palanca se une al extremo del agarre más cercano al eje
        var ax = handFrame(j, k).k.clone().multiplyScalar(0.075), e1 = j.hand[k].clone().add(ax), e2 = j.hand[k].clone().sub(ax);
        segment(levers[i].arm, levers[i].piv, e1.distanceTo(levers[i].piv) < e2.distanceTo(levers[i].piv) ? e1 : e2);
      });
      if (d.load === 'zercher' && bar) { bar.position.copy(j.el.L.clone().add(j.el.R).multiplyScalar(0.5).add(j.up.clone().multiplyScalar(0.04)).add(j.fwd.clone().multiplyScalar(0.025))); /* en el pliegue, por delante del codo */ bar.quaternion.set(0, 0, 0, 1); }
      if (mball) {
        var fl = d.flight, hb = hm.clone().add((d.ballAlongArms ? hm.clone().sub(j.shoC).normalize() : j.fwdT.clone()).multiplyScalar(0.06)); // con el tronco girado, el balón sigue la dirección de los brazos
        if (fl && phase > fl[0] && phase < fl[1]) { var tq = (phase - fl[0]) / (fl[1] - fl[0]); hb = hb.clone().add(V((fl[3] || 0) * (1 - Math.abs(2 * tq - 1)), fl[2] * 4 * tq * (1 - tq), 0)); } // va a la pared, rebota y vuelve
        if (d.slam && phase > d.slam[0] && phase < d.slam[2]) { if (!state.slam) state.slam = [0, 2].map(function (q) { var js = solve(poseAt(d, d.slam[q]).f); return js.hand.L.clone().add(js.hand.R).multiplyScalar(0.5).add(js.fwdT.clone().multiplyScalar(0.06)); }); var ts = clamp((phase - d.slam[0]) / (d.slam[1] - d.slam[0]), 0, 1); hb = V(lerp(state.slam[0].x, state.slam[1].x, ts), lerp(state.slam[0].y, state.slam[1].y, ts * ts), 0); } // slam [suelta, toca el suelo, se recoge]
        if (d.sideThrow && phase > d.sideThrow[0] && phase < d.sideThrow[1]) { var tq2 = (phase - d.sideThrow[0]) / (d.sideThrow[1] - d.sideThrow[0]), dh = hm.clone().sub(j.shoC); dh.y = 0; dh.normalize(); hb = hb.clone().add(dh.multiplyScalar(d.sideThrow[2] * (1 - Math.abs(2 * tq2 - 1)))).add(V(0, 0.12 * Math.sin(Math.PI * tq2), 0)); } // lanzamiento lateral: sale en la dirección de los brazos y vuelve rebotado
        if (d.bag) hb = hm.clone().add(j.up.clone().multiplyScalar(0.135)); // saco apoyado en los antebrazos, contra el pecho
        mball.position.copy(hb);
      }
      if (sball) { var am = j.ank.L.clone().add(j.ank.R).multiplyScalar(0.5); var bdy = Math.max(0, am.y - 0.31); sball.position.set(am.x + Math.sqrt(Math.max(0, 0.385 * 0.385 - bdy * bdy)), 0.31, 0); }
      if (backPad) { backPad.position.copy(j.hip.clone().add(j.up.clone().multiplyScalar(0.24)).add(j.fwd.clone().multiplyScalar(-BACK - 0.045))); /* acaba bajo los omóplatos: no se mete en la parte trasera del hombro */ backPad.quaternion.setFromUnitVectors(V(1, 0, 0), j.up.clone()); }
      if (pack) { pack.position.copy(j.hip.clone().add(j.up.clone().multiplyScalar(0.3)).add(j.fwd.clone().multiplyScalar(-(BACK + 0.11)))); pack.quaternion.setFromUnitVectors(V(1, 0, 0), j.up.clone()); }
      if (kb2) ['L', 'R'].forEach(function (k, i) { kb2[i].position.copy(j.hand[k]); kb2[i].quaternion.setFromUnitVectors(V(0, -1, 0), V(0, -1, 0)); });
      if (bandM) {
        var bpt = function (p) {
          if (Array.isArray(p)) return V(p[0], p[1], p[2] || 0);
          if (p && typeof p === 'object' && p.th) { // alrededor del muslo: a = 0 arriba, 90 por fuera, 180 debajo (L) y al revés (R)
            var tk = j.knee[p.th], tu = j.hipJ[p.th].clone().sub(tk).normalize(), to = V(0, 0, p.th === 'L' ? j.hipJ.L.z - j.hipJ.R.z : j.hipJ.R.z - j.hipJ.L.z).normalize(); to.addScaledVector(tu, -to.dot(tu)).normalize();
            var tn = V().crossVectors(tu, to).normalize(); if (tn.dot(j.fwd.clone().add(j.up)) < 0) tn.negate();
            var ta = rad(p.th === 'L' ? p.a : 180 - p.a); return tk.clone().addScaledVector(tu, p.u).addScaledVector(tn, Math.cos(ta) * 0.09).addScaledVector(to, Math.sin(ta) * 0.088); }
          if (p && typeof p === 'object' && p.at) { var sd = /L$/.test(p.at) ? j.sho.L.clone().sub(j.sho.R).normalize() : j.sho.R.clone().sub(j.sho.L).normalize(); return bpt(p.at).add(j.fwd.clone().multiplyScalar(p.f || 0)).add(j.up.clone().multiplyScalar(p.u || 0)).add(sd.multiplyScalar(p.s || 0)).add(V(0, p.y || 0, 0)); }
          if (p === 'axL' || p === 'axR') { var k4 = p.slice(2), so = j.sho[k4].clone().sub(j.shoC).normalize(); return j.sho[k4].clone().add(so.multiplyScalar(0.06)).add(j.up.clone().multiplyScalar(-0.11)); }
          if (p === 'handL' || p === 'handR') return j.hand[p.slice(4)].clone();
          if (p === 'footL' || p === 'footR') { var k2 = p.slice(4); return j.ank[k2].clone().add(j.footDir[k2].clone().multiplyScalar(0.05)).add(V(0, -0.06, 0)); }
          if (p === 'kneeL' || p === 'kneeR') return j.knee[p.slice(4)].clone().add(j.fwd.clone().multiplyScalar(0.0));
          if (p === 'backL' || p === 'backR') { var k3 = p.slice(4); return j.sho[k3].clone().add(j.fwd.clone().multiplyScalar(-0.13)).add(j.up.clone().multiplyScalar(-0.07)); }
          if (p === 'back') return j.shoC.clone().add(j.fwd.clone().multiplyScalar(-0.16)).add(j.up.clone().multiplyScalar(-0.06));
          if (p === 'chest') return j.shoC.clone().add(j.fwd.clone().multiplyScalar(0.14)).add(j.up.clone().multiplyScalar(-0.08));
          return j.hip.clone();
        };
        d.bands.forEach(function (bd, i) { for (var bi2 = 1; bi2 < bd.length; bi2++) segment(bandM[i][bi2 - 1], bpt(bd[bi2 - 1]), bpt(bd[bi2])); });
      }
      if (trxM) {
        var anc2 = d.trx || d.trxFeet, A2 = V(anc2[0], anc2[1], anc2[2] || 0);
        ['L', 'R'].forEach(function (k, i) {
          var end = d.trxFeet ? j.ank[k].clone().add(j.footDir[k].clone().multiplyScalar(0.05)) : j.hand[k].clone(), dirT = A2.clone().sub(end).normalize();
          var top = d.trxFeet ? end.clone() : end.clone().add(dirT.clone().multiplyScalar(0.06));
          if (d.trxFeet) { if (!trxM[i].loop) { trxM[i].loop = new T.Mesh(new T.TorusGeometry(0.055, 0.008, 6, 20), trxM[i].st.material); scene.add(trxM[i].loop); } trxM[i].loop.position.copy(end); trxM[i].loop.quaternion.setFromUnitVectors(V(0, 0, 1), j.footDir[k].clone().normalize()); } // estribo: la correa abraza el empeine
          segment(trxM[i].st, top, A2); trxM[i].cl.position.copy(top.clone().lerp(A2, 0.55)); trxM[i].cl.quaternion.setFromUnitVectors(V(0, 1, 0), dirT);
          trxM[i].hd.position.copy(end); trxM[i].hd.visible = !d.trxFeet;
        });
      }
      if (ringM) ['L', 'R'].forEach(function (k, i) {
        var h = j.hand[k], rc = h.clone().add(V(0, 0.07, 0)); ringM[i].r.position.copy(rc); ringM[i].r.rotation.set(0, Math.PI / 2, 0);
        segment(ringM[i].st, rc.clone().add(V(0, 0.09, 0)), V(rc.x, d.rings, rc.z));
      });
      if (rollM) { var hmr = j.hand.L.clone().add(j.hand.R).multiplyScalar(0.5).add(j.handDir.L.clone().add(j.handDir.R).multiplyScalar(0.025)).add(j.palm.L.clone().add(j.palm.R).multiplyScalar(0.0125)); rollM.bar.position.copy(hmr); var drop = hmr.y - 0.3 - 0.25 * (0.5 + 0.5 * Math.sin(phase * Math.PI * 2)); segment(rollM.rope, hmr, V(hmr.x, drop, hmr.z)); rollM.plate.position.set(hmr.x, drop - 0.012, hmr.z); } // rodillo en el centro de la palma, no en la muñeca
      if (pecH) ['L', 'R'].forEach(function (k, i) { // asa vertical en la mano; el brazo de la máquina baja desde un eje encima del hombro
        var h = j.hand[k], piv = V(jR.sho[k].x, jR.sho[k].y + 0.42, jR.sho[k].z); pecH[i].grip.position.copy(h); var top = h.clone().add(V(0, 0.1, 0));
        segment(pecH[i].arm, piv, V(top.x, piv.y, top.z)); segment(pecH[i].drop, V(top.x, piv.y, top.z), top);
      });
      if ((pecH || pecP) && !eqp.pecFrame) { var Mp = mats(), pL = V(jR.sho.L.x, jR.sho.L.y + 0.42, jR.sho.L.z), pR = V(jR.sho.R.x, jR.sho.R.y + 0.42, jR.sho.R.z), pm = pL.clone().lerp(pR, 0.5), pb = pm.clone().add(V(-0.3, 0, 0));
        eqp.pecFrame = [beam(scene, pL, pR, 0.05, Mp.frame), beam(scene, pm, pb, 0.05, Mp.frame), beam(scene, pb, V(pb.x, 0, pb.z), 0.06, Mp.frame)]; [pL, pR].forEach(function (p) { cyl(scene, 0.035, 0.08, Mp.metal).position.copy(p); }); } // ejes de la mariposa unidos a la máquina (antes flotaban sobre la cabeza)
      if (pecP) ['L', 'R'].forEach(function (k, i) { // almohadilla vertical por dentro del antebrazo; el brazo de la máquina gira sobre un eje encima del hombro
        var sg = k === 'L' ? -1 : 1, fm = j.el[k].clone().lerp(j.hand[k], 0.5), ua = j.el[k].clone().sub(j.sho[k]), push = V(sg * ua.z, 0, -sg * ua.x).normalize(), fd = j.hand[k].clone().sub(j.el[k]).normalize(); // push: hacia donde empuja el antebrazo al cerrar
        push.addScaledVector(fd, -push.dot(fd)).normalize(); var pc = fm.clone().addScaledVector(push, 0.072); pecP[i].pad.position.copy(pc); // apoyada en la cara del antebrazo que empuja
        pecP[i].pad.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(fd.clone().cross(push), fd, push)); // plana contra el antebrazo
        var piv = V(jR.sho[k].x, jR.sho[k].y + 0.42, jR.sho[k].z), top = pc.clone().add(V(0, 0.2, 0));
        pecP[i].grip.position.copy(j.hand[k]); segment(pecP[i].gl, j.hand[k].clone().add(V(0, 0.05, 0)), top); segment(pecP[i].arm, piv, V(top.x, piv.y, top.z)); segment(pecP[i].drop, V(top.x, piv.y, top.z), pc.clone().addScaledVector(fd, 0.08)); // hasta dentro de la almohadilla
      });
      if (hPad) { // almohadilla sobre la pelvis (cara anterior) y palancas hacia el eje detrás del banco
        if (!hPad.base) { var Mh2 = mats(), hpx = d.hipPad[0], hpy = d.hipPad[1]; hPad.base = [beam(scene, V(hpx, hpy, -0.36), V(hpx, hpy, 0.36), 0.05, Mh2.metal)]; [-1, 1].forEach(function (sg) { hPad.base.push(beam(scene, V(hpx, hpy, sg * 0.42), V(hpx, 0, sg * 0.42), 0.06, Mh2.frame)); var pl = cyl(scene, 0.17, 0.04, Mh2.plate, 32); pl.rotation.x = Math.PI / 2; pl.position.set(hpx, hpy, sg * 0.4); }); } // eje de la palanca sobre dos postes al suelo y discos en el eje (antes los brazos acababan en el aire)
        var hp0 = j.hip.clone().add(j.fwd.clone().multiplyScalar(0.22)).add(j.up.clone().multiplyScalar(0.08)); hPad.pad.position.copy(hp0); // sobre la pelvis, por encima del pliegue de la cadera
        [-1, 1].forEach(function (sg, i) { segment(hPad.lev[i], V(hp0.x, hp0.y, sg * 0.33), V(d.hipPad[0], d.hipPad[1], sg * 0.33)); var hh = j.hand[sg < 0 ? 'L' : 'R']; segment(hPad.grip[i], hh, V(hh.x, hh.y, sg * 0.35)); /* asa corta de la mano a la palanca */ });
      }
      if (fDb) { // mancuerna sujeta entre los pies, a lo largo de las tibias
        var am2 = j.ank.L.clone().add(j.ank.R).multiplyScalar(0.5), shd = am2.clone().sub(j.knee.L.clone().add(j.knee.R).multiplyScalar(0.5)).normalize();
        var fdm = j.footDir.L.clone().add(j.footDir.R).normalize(), fum = j.footUp.L.clone().add(j.footUp.R).normalize(); fDb.position.copy(am2.clone().add(fdm.multiplyScalar(0.09)).add(fum.multiplyScalar(-0.05))); // el disco de arriba apoya en las plantas
        fDb.quaternion.setFromUnitVectors(V(0, 0, 1), shd);
      }
      if (legLev) {
        var lam = j.ank.L.clone().add(j.ank.R).multiplyScalar(0.5), lpv = j.hip.clone(), ldir = lam.clone().sub(lpv).normalize(), lend = lam.clone().add(ldir.clone().multiplyScalar(0.12));
        [-1, 1].forEach(function (sg, i) { segment(legLev.arms[i], V(lpv.x, lpv.y, sg * 0.28), V(lend.x, lend.y, sg * 0.28)); });
        legLev.roll.position.copy(lam.clone().sub(ldir.clone().multiplyScalar(0.1)).add(V(ldir.y, -ldir.x, 0).multiplyScalar(0.09))); // por detrás de las pantorrillas (lado hacia el que suben)
        legLev.horn.position.copy(lend); legLev.plates.forEach(function (p, i) { p.position.set(lend.x, lend.y, (i ? 1 : -1) * 0.2); p.rotation.set(Math.PI / 2, 0, 0); });
      }
      if (belt) { // disco colgando del cinturón por delante de los muslos
        var bh = j.hip.clone().add(j.fwd.clone().multiplyScalar(0.11)).add(j.up.clone().multiplyScalar(-0.02));
        var pc = V(bh.x + 0.09, bh.y - 0.44, 0); belt.plate.position.copy(pc); belt.plate.rotation.set(0, 0, Math.PI / 2);
        var fwO = j.fwd.clone().sub(j.up.clone().multiplyScalar(j.fwd.dot(j.up))).normalize(); belt.ring.position.copy(j.hip.clone().add(j.up.clone().multiplyScalar(0.12)).add(fwO.clone().multiplyScalar(0.032))); // pegado a la espalda, sin hundirse en vientre ni muslos belt.ring.quaternion.setFromUnitVectors(V(0, 1, 0), j.up.clone()); belt.ring.rotateX(Math.PI / 2);
        var rc = j.hip.clone().add(j.up.clone().multiplyScalar(0.12)).add(fwO.clone().multiplyScalar(0.032)), sdz = j.sho.R.clone().sub(j.sho.L).setY(0).normalize();
        [-1, 1].forEach(function (sg, i) { var at = rc.clone().add(fwO.clone().multiplyScalar(0.093)).add(sdz.clone().multiplyScalar(sg * 0.12)); segment(belt.ch[i], at, V(pc.x, pc.y + 0.15, sg * 0.02)); }); // la cadena sale del propio cinturón (antes quedaba a 6 cm)
      }
      if (aBand) [0.035, -0.035].forEach(function (dx, i) { segment(aBand[i], j.ank.L.clone().add(V(dx, 0.04, 0.035)), j.ank.R.clone().add(V(dx, 0.04, -0.035))); });
      if (kPlat) { var km = j.knee.L.clone().add(j.knee.R).multiplyScalar(0.5); kPlat.pad.position.set(km.x - 0.06, km.y - 0.085, 0); segment(kPlat.lev, V(km.x - 0.2, km.y - 0.1, 0), V(d.kneePlatform[0], d.kneePlatform[1], 0)); }
      if (abW) { abW.position.set(hm.x, 0.1, 0); abW.rotation.z = -hm.x / 0.1; }
      if (bPlate) { bPlate.position.copy(j.hip.clone().add(j.up.clone().multiplyScalar(d.backPlate[0])).add(j.fwd.clone().multiplyScalar(-(BACK + d.backPlate[1])))); bPlate.quaternion.setFromUnitVectors(V(0, 1, 0), j.fwd.clone().multiplyScalar(-1)); }
      if (fPad) {
        var fc = j.hip.clone().add(j.up.clone().multiplyScalar(d.frontPad[0])).add(j.fwd.clone().multiplyScalar(d.frontPad[1]));
        fPad.position.copy(fc); fPad.quaternion.setFromUnitVectors(V(1, 0, 0), j.up.clone());
        var top = fc.clone().add(j.up.clone().multiplyScalar(0.05)).add(j.fwd.clone().multiplyScalar(0.03));
        [-1, 1].forEach(function (sg, i) { segment(fLev[i], V(j.hip.x, j.hip.y, sg * 0.36), V(top.x, top.y, sg * 0.36)); });
        segment(fLev[2], V(top.x, top.y, -0.36), V(top.x, top.y, 0.36));
        if (!fPad.base) { var Mf = mats(); fPad.base = [-1, 1].map(function (sg) { var hb2 = cylZ(scene, 0.035, 0.08, Mf.metal, jR.hip.x, jR.hip.y, sg * 0.36); beam(scene, V(jR.hip.x, jR.hip.y, sg * 0.38), V(jR.hip.x - 0.05, 0, sg * 0.38), 0.05, Mf.frame); return hb2; }); } // eje de las palancas a la altura de la cadera, sobre un poste al suelo (antes acababan en el aire)
      }
      if (hackF) {
        var hb = j.fwd.clone().multiplyScalar(-0.14), ho = backPad.position.clone().add(hb);
        var hs = function (y) { return (y - ho.y) / j.up.y; };
        var rB = ho.clone().add(j.up.clone().multiplyScalar(hs(0.1))), rT = ho.clone().add(j.up.clone().multiplyScalar(hs(1.85)));
        [-1, 1].forEach(function (sg, i) {
          var zz = sg * 0.17;
          segment(hackF[i], V(rB.x, rB.y, zz), V(rT.x, rT.y, zz));
          segment(hackF[2 + i], V(rT.x, rT.y + 0.03, zz), V(rT.x, 0, zz));
          segment(hackF[4 + i], V(rT.x, 0.03, zz), V(Math.max(rB.x, 0.45), 0.03, zz));
        });
        segment(hackF[6], V(rT.x, rT.y, -0.2), V(rT.x, rT.y, 0.2));
        segment(hackF[7], V(rB.x, 0.06, -0.2), V(rB.x, 0.06, 0.2));
      }
      if (kpads) ['L', 'R'].forEach(function (k, i) { var sg = k === 'L' ? -1 : 1, td = j.knee[k].clone().sub(j.hipJ[k]); td.y = 0; td.normalize(); var nn = V(-td.z, 0, td.x), kp = j.knee[k].clone().add(td.clone().multiplyScalar(-0.03)).add(nn.multiplyScalar(sg * (d.kneePads === 'out' ? 0.105 : -0.105))); kpads[i].position.copy(kp); kpads[i].rotation.y = -Math.atan2(td.z, td.x);
        // brazo de la almohadilla hasta un pivote fijo bajo el asiento, con poste al suelo (antes la almohadilla flotaba)
        if (!kpads[i].arm) { var Mk = mats(); kpads[i].arm = beam(scene, V(0, 0, 0), V(0, 1, 0), 0.035, Mk.frame); kpads[i].post = beam(scene, V(0, 0, 0), V(0, 1, 0), 0.04, Mk.frame); }
        var kpv = V(jR.hipJ[k].x, Math.min(0.25, jR.hipJ[k].y - 0.15), jR.hipJ[k].z * 0.6);
        segment(kpads[i].arm, kp.clone().add(V(0, -0.09, 0)), kpv); segment(kpads[i].post, kpv, V(kpv.x, 0, kpv.z)); });
      if (hexb) { hexb.position.copy(V(hm.x, hm.y, 0)); }
      if (plateC && d.plateAtHands) { // disco entre las manos: 'squeeze' apretado entre las palmas, 'grip' agarrado por los lados
        if (d.plateAtHands === 'forehead') { plateC.position.copy(j.head.clone().add(j.headFwd.clone().multiplyScalar(0.235))); plateC.quaternion.setFromUnitVectors(V(0, 0, 1), j.headFwd.clone()); } else { plateC.position.copy(hm); if (d.plateAtHands === 'squeeze') plateC.quaternion.setFromUnitVectors(V(0, 0, 1), j.hand.R.clone().sub(j.hand.L).normalize()); else plateC.quaternion.setFromUnitVectors(V(0, 0, 1), j.fwdT.clone()); }
      } else if (plateC) { plateC.position.copy(j.shoC.clone().add(j.fwdT.clone().multiplyScalar(0.235)).add(j.up.clone().multiplyScalar(-0.1))); plateC.quaternion.setFromUnitVectors(V(0, 0, 1), j.fwdT.clone()); }
      if (mine) { var mpv2 = d.minePivot || [1.75, 0.07, 0], pv = V(mpv2[0], mpv2[1], mpv2[2] || 0), hk = d.mineBoth ? j.hand.L.clone().add(j.hand.R).multiplyScalar(0.5) : j.hand[d.side === 'L' ? 'L' : 'R'], dirM = (d.mineDrop ? hk.setY(hk.y - d.mineDrop) : hk).clone().sub(pv).normalize(); mine.position.copy(pv); mine.quaternion.setFromUnitVectors(V(0, 0, 1), dirM); mine.scale.z = (hk.distanceTo(pv) + (d.mineOver || 0.02)) / 2.0;
        if (d.mineDrop) { // travesaño en la palanca, dos montantes y un asa corta en cada mano
          if (!mine.hs) mine.hs = [0, 1, 2, 3, 4].map(function (n) { return beam(scene, V(0, 0, 0), V(0, 1, 0), n > 2 ? 0.028 : 0.03, mats().metal); });
          var loL = j.hand.L.clone().setY(hk.y), loR = j.hand.R.clone().setY(hk.y); segment(mine.hs[0], loL, loR); segment(mine.hs[1], loL, j.hand.L); segment(mine.hs[2], loR, j.hand.R);
          [j.hand.L, j.hand.R].forEach(function (h, n) { var ax = j.handDir[n ? 'R' : 'L'].clone().cross(j.palm[n ? 'R' : 'L']).normalize().multiplyScalar(0.06); segment(mine.hs[3 + n], h.clone().sub(ax), h.clone().add(ax)); });
        } else if (d.mineBoth) { if (!mine.tb) { var Mt = mats(); mine.tb = beam(scene, V(0, 0, 0), V(0, 1, 0), 0.03, Mt.metal); } var tbs = j.hand.R.clone().sub(j.hand.L).normalize().multiplyScalar(0.05); segment(mine.tb, j.hand.L.clone().sub(tbs), j.hand.R.clone().add(tbs)); } } // asa en T: barra transversal que llega a las dos manos
      if (single) { var sk2 = d.load === 'cableR' ? 'R' : 'L'; orient(single, j.hand[sk2], handFrame(j, sk2).k); }
      if (battle) {
        ['L', 'R'].forEach(function (k, i) {
          var h0 = j.hand[k], a0 = battle.anchor.clone().setZ(k === 'L' ? -0.12 : 0.12), pts = [];
          for (var q = 0; q <= 14; q++) {
            var tq = q / 14, p = h0.clone().lerp(a0, tq);
            var amp = 0.13 * (1 - tq) * (1 - tq) + 0.02;
            p.y += Math.sin(phase * Math.PI * 2 * 1 - tq * 9 + (k === 'L' ? Math.PI : 0)) * amp * (q === 0 ? 0 : 1) - 0.04 * Math.sin(Math.PI * tq);
            if (p.y < 0.03) p.y = 0.03; pts.push(p);
          }
          if (battle.meshes[i]) { scene.remove(battle.meshes[i]); battle.meshes[i].geometry.dispose(); }
          battle.meshes[i] = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 40, 0.018, 7), battle.mat);
          battle.meshes[i].castShadow = true; scene.add(battle.meshes[i]);
        });
      }
      // Partes móviles de máquinas
      if (eqp.roller) {
        var rp;
        if (sc.indexOf('legExt') >= 0 && d.roller !== 'back') rp = j.ank.R.clone().add(j.knee.R.clone().sub(j.ank.R).normalize().multiplyScalar(0.06)).add(boneFront(j.knee.R, j.ank.R, j.fwd).multiplyScalar(0.07));
        else rp = j.ank.R.clone().add(j.knee.R.clone().sub(j.ank.R).normalize().multiplyScalar(0.08)).add(boneFront(j.knee.R, j.ank.R, j.fwd).multiplyScalar(-0.097));
        eqp.roller.position.set(rp.x, rp.y, d.side === 'R' && d.roller === 'back' ? j.ank.R.z + 0.03 : 0);
        // palanca pegada al extremo del rodillo y eje en la rodilla sujeto al bastidor por un poste (antes flotaban sueltos)
        var zL = eqp.roller.position.z + eqp.roller.geometry.parameters.height / 2 + 0.02, pv = d.leverHip ? jR.hipJ.R : jR.knee.R; // eje fijo al bastidor (postura de referencia): en la patada de glúteo junto a la cadera
        segment(eqp.lever, V(pv.x, pv.y, zL), V(rp.x, rp.y, zL));
        if (!eqp.leverHub) { var Mh = mats(); eqp.leverHub = cylZ(G, 0.04, 0.1, Mh.metal, 0, 0, 0); eqp.leverPost = box(G, 0.05, 1, 0.05, Mh.frame, 0, 0, 0); }
        eqp.leverHub.position.set(pv.x, pv.y, zL + 0.03);
        segment(eqp.leverPost, V(pv.x, pv.y, zL + 0.07), V(pv.x, 0, zL + 0.07));
        if (!eqp.leverTie && d.roller !== 'back' && !d.leverHip) { eqp.leverTie = beam(G, V(pv.x, 0.02, zL + 0.07), V(pv.x, 0.02, 0), 0.04, mats().frame); } // travesaño por el suelo del poste a la base del banco
      }
      if (eqp.handles) {
        [j.hand.L, j.hand.R].forEach(function (h, i) {
          var sg = i ? 1 : -1, ez = h.z + sg * 0.07; eqp.handles[i].position.set(h.x, h.y, h.z); // el agarre sigue a la mano (también en las máquinas convergentes)
          segment(eqp.arms[i], V(eqp.pivot.x, eqp.pivot.y, sg * 0.34), V(h.x, h.y - 0.06, ez));
        });
      }
      if (eqp.kneePad) eqp.kneePad.position.set(j.knee.R.x - 0.02, j.knee.R.y + 0.1, 0);
      if (eqp.sled) {
        var mid2 = j.ank.R.clone().add(j.footDir.R.clone().multiplyScalar(0.07)).add(j.footUp.R.clone().multiplyScalar(-ANK - 0.005));
        var nrm = jR.footUp.R.clone().multiplyScalar(-1); // orientación fija (postura de referencia): la plataforma se desliza por los rieles sin girar con el tobillo
        var tOff = Math.max(0, j.toe.R.clone().sub(mid2).dot(nrm) + 0.035); mid2.add(nrm.clone().multiplyScalar(tOff)); // de puntillas: la plataforma no gira, se aparta lo justo para que la punta no la cruce
        eqp.sled.position.set(mid2.x + nrm.x * 0.025, mid2.y + nrm.y * 0.025, 0);
        eqp.sled.quaternion.setFromUnitVectors(V(1, 0, 0), nrm);
        if (d.sled && !eqp.sledLegs) { var Ms = mats(); eqp.sledLegs = [-1, 1].map(function () { return beam(G, V(0, 0, 0), V(0, 1, 0), 0.04, Ms.frame); }); }
        if (eqp.sledLegs) eqp.sledLegs.forEach(function (lg, i) { var sg = i ? 1 : -1; segment(lg, V(eqp.sled.position.x + 0.04, eqp.sled.position.y - 0.2, sg * 0.34), V(eqp.sled.position.x + 0.04, 0.3, sg * 0.42)); }); // carro: la plataforma unida a los rieles
      }
      if (eqp.beltMarks) eqp.beltMarks.forEach(function (bmk, i) { var x = ((i / 8 - phase) % 1 + 1) % 1; bmk.position.x = 0.76 - x * 1.56; bmk.position.y = eqp.belt.position.y + 0.012; }); // siempre sobre la banda (el horneado puede bajarla)
      if (eqp.seat) eqp.seat.position.set(j.hip.x, 0.36 - SEAT - 0.036, 0);
      if (eqp.steps && f.stairs != null) eqp.steps.forEach(function (stp) {
        var kk = stp.userData.k + f.stairs, x = 0.17 - 0.25 * kk + 0.065, y = 0.44 - 0.2 * kk - 0.025;
        stp.position.set(x, y, 0); stp.visible = y > 0.02 && y < 0.7;
      });
      if (eqp.rowH) { var rhm = j.hand.L.clone().add(j.hand.R).multiplyScalar(0.5); eqp.rowH.position.copy(rhm); segment(eqp.rowStrap, rhm, V(0.94, 0.6, 0)); }
      if (eqp.ell && f.ell) {
        var E = f.ell, cr0 = V(0.86, 0.33, 0);
        [['R', 1], ['L', -1]].forEach(function (q, i) {
          var p = E['p' + q[0]], hh = E['h' + q[0]], sg = q[1], fa = rad(E['f' + q[0]]);
          var pad = eqp.ell.pads[i]; pad.position.set(p[0] + 0.04, p[1] + 0.015, sg * 0.11); pad.rotation.z = -fa;
          var ca = E.w + (q[0] === 'L' ? Math.PI : 0), crp = cr0.clone().add(V(Math.cos(ca) * 0.12, Math.sin(ca) * 0.12, sg * 0.2));
          segment(eqp.ell.rods[i], V(p[0] - 0.12, p[1] - 0.01, sg * 0.2), crp);
          var piv = V(0.6, 0.62, sg * 0.3), gr = V(hh[0], hh[1], sg * 0.3);
          segment(eqp.ell.levs[i], piv, gr.clone().add(V(0.01, -0.09, 0)));
          var low = piv.clone().add(piv.clone().sub(gr).setZ(0).normalize().multiplyScalar(0.18)); segment(eqp.ell.links[i], piv, V(low.x, low.y, sg * 0.3)); eqp.ell.links[i].userData.lowEnd = low; // la palanca sigue bajo el eje
          if (!eqp.ell.l2) eqp.ell.l2 = []; if (!eqp.ell.l2[i]) { eqp.ell.l2[i] = beam(eqp.ell.pads[i].parent, V(0, 0, 0), V(0, 1, 0), 0.03, eqp.ell.rods[i].material); eqp.ell.l2[i].userData.noBake = true; } segment(eqp.ell.l2[i], V(low.x, low.y, sg * 0.3), V(p[0] + 0.12, p[1] + 0.02, sg * 0.2)); // biela de la palanca al pedal
          segment(eqp.ell.grips[i], gr.clone().add(V(0.01, -0.09, 0)), gr.clone().add(V(0.03, 0.17, 0))); // empuñadura casi vertical (agarre neutro)
        });
      }
      if (eqp.wheels && f.crankW != null) eqp.wheels.forEach(function (g) { g.rotation.z = -f.crankW * 2.6; });
      if (eqp.airLev && f.airH) [0, 1].forEach(function (i) {
        var sg = i ? -1 : 1, gx = f.airH[i], gy = f.airH[2], piv = V(0.6, 0.58, sg * 0.3), gp = V(gx, gy, sg * 0.3);
        segment(eqp.airLev[i], piv, gp.clone().add(V(0.01, -0.09, 0)));
        segment(eqp.airGrip[i], gp.clone().add(V(0.01, -0.1, 0)), gp.clone().add(V(0.03, 0.17, 0)));
      });
      if (eqp.crank && f.pedals) {
        while (eqp.crank.children.length) eqp.crank.remove(eqp.crank.children[0]);
        var c0 = V(f.pedals[2][0], f.pedals[2][1], 0);
        cylZ(eqp.crank, 0.028, 0.12, M.metal, c0.x, c0.y, 0); // eje del pedalier que une las bielas al cuadro
        [0, 1].forEach(function (i) {
          var pp2 = V(f.pedals[i][0], f.pedals[i][1], i ? -0.14 : 0.14);
          var az = (i ? -1 : 1) * 0.05, arm = box(eqp.crank, 0.03, 1, 0.03, M.metal, 0, 0, 0); segment(arm, V(c0.x, c0.y, az), V(pp2.x, pp2.y, az)); // bielas pegadas al cuadro; el pedal sale hacia fuera hasta el pie
          box(eqp.crank, 0.12, 0.02, 0.12, M.frame, pp2.x, pp2.y, (i ? -1 : 1) * 0.11);
        });
      }
      if (rope && f.rope != null) {
        var w = f.rope, hL = j.hand.L, hR = j.hand.R;
        var apex = hm.clone().add(V(Math.sin(w) * 0.85, -Math.cos(w) * 0.98, 0));
        if (apex.y < 0.008) apex.y = 0.008;
        rope.geometry.dispose();
        rope.geometry = new T.TubeGeometry(new T.CatmullRomCurve3([hL, apex.clone().add(V(0, 0, -0.27)), apex, apex.clone().add(V(0, 0, 0.27)), hR]), 32, 0.007, 6);
      }
      // Pilas y cables
      // la rueda queda por delante de las placas: a 7 cm de la columna se metía dentro de ellas
      function cabAnchor(top) {
        var a = cabAnchor0(top); if (a === top || a.y > 1.1) return a; // por encima de las placas no estorba
        var o = V(a.x - top.x, 0, a.z - top.z), l = o.length(); if (l > 0.15) return a;
        if (l < 0.02) { o = state.j.shoC.clone().sub(top).setY(0); l = o.length(); }
        if (Math.abs(o.dot(V(0, 0, 1).applyQuaternion(tw.group.quaternion))) > 0.7 * l) return a; // de lado está el poste
        return V(top.x, a.y, top.z).add(o.multiplyScalar(0.15 / l));
      }
      function cabAnchor0(top) {
        if (d.load === 'twinCable') return d.pulleyY != null ? V(top.x, d.pulleyY, top.z) : top;
        if (d.anchor) return V(d.anchor[0], d.anchor[1], d.anchor[2] || 0);
        if (d.load === 'pulldown') return V(0.2, 2.42, 0);
        if (d.load === 'seatedRow') return V(0.95, 0.5, 0); // polea baja, a la altura de la plataforma de los pies
        if (d.load === 'facePull') return V(0.72, d.pulleyY != null ? d.pulleyY : 1.52, 0); // squatRow baja la polea
        if (d.load === 'pushdown') return V(0.72, 2.12, 0);
        if (d.load === 'ankle') return V(0.72, 0.12, 0);
        if (d.load === 'ankleSide') return V(0.0, 0.12, -0.82);
        return top;
      }
      function cabEnd(jj) { return d.load === 'twinCable' ? jj.hand.L : single ? jj.hand[d.load === 'cableR' ? 'R' : 'L'] : jj.hand.L.clone().add(jj.hand.R).multiplyScalar(0.5); }
      if (tw && tw.compact) {
        if (kPlat && state.kR === undefined) { var kys = []; for (var kq = 0; kq < 24; kq++) kys.push(solve(poseAt(d, kq / 24).f).hip.y); state.kR = [Math.min.apply(null, kys), Math.max.apply(null, kys)]; }
        tw.stack.position.y = (kPlat ? clamp((state.kR[1] - j.hip.y) / (state.kR[1] - state.kR[0] || 1), 0, 1) : lift) * 0.3; // asistida: el contrapeso sube cuando el cuerpo baja
        if (d.backHinge && !tw.cab) { backPad.updateMatrixWorld(true); [-1, 1].forEach(function (sg) { var hz = sg * d.backHinge[2]; beam(backPad, V(0.14, 0.03, hz), backPad.worldToLocal(V(d.backHinge[0], d.backHinge[1], hz)), 0.04, mats().frame); box(backPad, 0.04, 0.04, 0.12, mats().frame, 0.14, 0.03, sg * 0.22); }); } // brazos del respaldo a su eje
        if (tw.up && !tw.cab) { tw.cab = 1; if (!tw.linked) floorCable(scene, tw.group); } // con viga a la torre el cable va por dentro de ella
        if (tw.up) { var sy0 = 0.63 + tw.stack.position.y; tw.up.position.set(0, (sy0 + 1.34) / 2, 0); tw.up.scale.y = 1.34 - sy0; }
      }
      if (tw && !tw.compact) {
        var lift2 = (d.keys || d.cyclic) ? 0 : lift;
        // la pila sigue siempre al cable (también en A/B: ohExt:cable la subía al revés): sube cuando la mano se aleja de la rueda y baja al volver (antes quedaba quieta)
        if (state.cabR === undefined) {
          var a0 = cabAnchor(tw.top()), ls = [];
          for (var q = 0; q < 24; q++) { var pq = poseAt(d, q / 24).f; if (hoff) pq = Object.assign({}, pq, { _hOff: hoffAt(q / 24) }); ls.push(cabEnd(solve(pq)).distanceTo(a0)); }
          var mn = Math.min.apply(null, ls), mx = Math.max.apply(null, ls);
          state.cabR = mx - mn > 0.015 ? [mn, mx] : null; state.cabS = mx - mn > 0.2 ? 0 : mx - mn; // recorrido corto (encogimiento): la pila sube lo mismo que el cable
        }
        if (state.cabR) lift2 = Math.max(0, Math.min(1, (cabEnd(j).distanceTo(cabAnchor(tw.top())) - state.cabR[0]) / (state.cabR[1] - state.cabR[0])));
        if (d.load === 'ankle' || d.load === 'ankleSide') lift2 = u;
        if (kPlat) { var kY = (j.knee.L.y + j.knee.R.y) / 2; if (state.kR === undefined) { var kys = []; for (var kq = 0; kq < 24; kq++) { var kj = solve(poseAt(d, kq / 24).f); kys.push((kj.knee.L.y + kj.knee.R.y) / 2); } state.kR = [Math.min.apply(null, kys), Math.max.apply(null, kys)]; } lift2 = state.kR[1] - state.kR[0] > 0.03 ? Math.max(0, Math.min(1, (state.kR[1] - kY) / (state.kR[1] - state.kR[0]))) : 0; } // asistida: el contrapeso sube cuando el cuerpo baja (la plataforma empuja hacia arriba)
        tw.stack.position.y = lift2 * (state.cabS || 0.32);
        if (tw2) tw2.stack.position.y = lift2 * 0.32;
        var top = tw.top(), st = tw.stackTop();
        var target = single ? j.hand[d.load === 'cableR' ? 'R' : 'L'].clone() : (handle ? handle.position.clone() : hm.clone());
        if (d.load === 'twinCable') {
          var t2 = tw2.top();
          if (d.pulleyY != null) { top = top.clone(); top.y = d.pulleyY; t2 = t2.clone(); t2.y = d.pulleyY; }
          segment(eqp.cables[0], top, j.hand.L); segment(eqp.cables[1], tw.stackTop(), top); eqp.cables[2].visible = false;
          segment(eqp.cables[3], t2, j.hand.R); segment(eqp.cables[4], tw2.stackTop(), t2); eqp.cables[5].visible = false;
          if (d.pulleyY != null) {
            segment(eqp.cables[1], tw.stackTop(), tw.top()); segment(eqp.cables[4], tw2.stackTop(), tw2.top());
            // polea ajustable a la altura pulleyY: tramo por la columna y rueda donde sale el cable (antes salía del aire)
            segment(eqp.cables[2], tw.top(), top); segment(eqp.cables[5], tw2.top(), t2);
            if (!eqp.twinPul) eqp.twinPul = [0, 1].map(function () { var m = new T.Mesh(new T.TorusGeometry(0.045, 0.013, 10, 24), mats().metal); scene.add(m); return m; });
            [[top, j.hand.L], [t2, j.hand.R]].forEach(function (pr, i) { var m = eqp.twinPul[i], n = V(0, 1, 0).cross(pr[1].clone().sub(pr[0]).normalize()); m.position.copy(pr[0]); if (n.lengthSq() > 1e-6) m.quaternion.setFromUnitVectors(V(0, 0, 1), n.normalize()); });
          }
        } else {
          var anchor = cabAnchor(top);
          segment(eqp.cables[0], anchor, target);
          segment(eqp.cables[1], st, top);
          if (anchor !== top) segment(eqp.cables[2], top, anchor); else eqp.cables[2].visible = false;
          // polea en el punto donde el cable cambia de dirección (antes el cable salía de la columna sin rueda)
          if (anchor !== top) {
            if (!eqp.anchorPul) { eqp.anchorPul = new T.Mesh(new T.TorusGeometry(0.045, 0.013, 10, 24), mats().metal); scene.add(eqp.anchorPul);
              if (Math.hypot(anchor.x - top.x, anchor.z - top.z) < 0.2 && (anchor.y > 0.3 || Math.hypot(anchor.x - top.x, anchor.z - top.z) > 0.12) && anchor.y < 2.1) { var cq = new T.Vector3(0, 0, 0.18).applyQuaternion(tw.group.quaternion); beam(scene, V(top.x, anchor.y, top.z).sub(cq), V(top.x, anchor.y, top.z).add(cq), 0.045, mats().frame); if (Math.hypot(anchor.x - top.x, anchor.z - top.z) > 0.03) beam(scene, V(top.x, anchor.y, top.z), anchor, 0.03, mats().frame); } // carro que une la polea media a los dos postes
              if (anchor.y > 1.9 && d.load !== 'pulldown' && Math.hypot(anchor.x - top.x, anchor.z - top.z) > 0.08) beam(scene, V(top.x, anchor.y + 0.06, top.z), V(anchor.x, anchor.y + 0.06, anchor.z), 0.05, mats().frame), beam(scene, V(top.x, 2.3, top.z), V(top.x, anchor.y + 0.085, top.z), 0.06, mats().frame); } // brazo que sujeta la polea alta (antes la rueda flotaba)
            var pn = top.clone().sub(anchor).normalize().cross(target.clone().sub(anchor).normalize());
            eqp.anchorPul.position.copy(anchor); if (pn.lengthSq() > 1e-6) eqp.anchorPul.quaternion.setFromUnitVectors(V(0, 0, 1), pn.normalize());
          }
        }
      }
    }
    (function () {
      var bodySet = new Set(body ? Object.keys(body.m).map(function (n) { return body.m[n]; }) : []); // sin modelo, el cuerpo de piezas también está en meshList
      var eqA = meshList.concat(solids.filter(function (m) { return meshList.indexOf(m) < 0; })).filter(function (m) { var s = new T.Box3().setFromObject(m).getSize(V(0, 0, 0)); return !m.isSkinnedMesh && !bodySet.has(m) && s.x < 3 && s.y < 3 && s.z < 3 && s.x * s.y * s.z < 0.6; }), bx = new T.Box3(), far = { L: true, R: true };
      [0, 0.25, 0.5, 0.75].forEach(function (ph) {
        update(ph); scene.updateMatrixWorld(true);
        ['L', 'R'].forEach(function (k) { var h = state.j.hand[k]; if (!far[k] || !h) return; if (h.y < 0.12) { far[k] = false; return; } /* apoyada en el suelo: la decide la postura */ eqA.forEach(function (m) { var o = m, vis = true; while (o) { if (!o.visible) vis = false; o = o.parent; } if (vis && bx.setFromObject(m).distanceToPoint(h) < 0.1) far[k] = false; }); });
      });
      // con carga, solo la mano libre de un ejercicio a una mano (las asas de polea y máquina no siempre están en meshList)
      if (d.load !== 'none' && far.L && far.R) far = { L: false, R: false };
      autoRelax = far;
      // codo apoyado (banco Scott, respaldo, suelo): el codo lo fija la postura y no se recalcula con las medidas del modelo
      var sup = { L: false, R: false }, eqV = eqA.filter(function (m) { return m.visible; }), snaps = [];
      [0, 0.25, 0.5, 0.75].forEach(function (ph) { update(ph); scene.updateMatrixWorld(true); var jj = state.j; snaps.push({ b: eqV.map(function (m) { return new T.Box3().setFromObject(m); }), el: { L: jj.el.L && jj.el.L.clone(), R: jj.el.R && jj.el.R.clone() }, h: { L: jj.hand.L && jj.hand.L.clone(), R: jj.hand.R && jj.hand.R.clone() }, sh: { L: jj.sho.L.clone(), R: jj.sho.R.clone() } }); });
      var fixed = eqV.map(function (m, i) { var z = snaps[0].b[i].getSize(V(0, 0, 0)); return z.x * z.y * z.z > 0.03 || !snaps.every(function (sn) { return ['L', 'R'].some(function (k) { return sn.h[k] && sn.b[i].distanceToPoint(sn.h[k]) < 0.12; }); }); }); // lo que va pegado a una mano todo el ciclo (pesas, asas) no es apoyo
      snaps.forEach(function (sn) { ['L', 'R'].forEach(function (k) { var e = sn.el[k], h = sn.h[k]; if (!e || !h) return; if (e.y < 0.12) sup[k] = true; var pts = [e, e.clone().lerp(h, 0.25), e.clone().lerp(h, 0.5)]; /* solo codo y antebrazo: un brazo junto al respaldo no está apoyado */ sn.b.forEach(function (b, i) { if (!fixed[i] || b.distanceToPoint(h) < 0.06) return; pts.forEach(function (p) { if (b.distanceToPoint(p) < 0.035) sup[k] = true; }); }); }); });
      armSup = sup;
    })();
    // encuadre final: que nada visible (cuerpo, pies, discos, máquina) se salga del cuadro en todo el ciclo; si algo se sale, recentra y aleja lo justo
    (function () {
      var bonesW = []; scene.traverse(function (o) { if (o.isBone) bonesW.push(o); });
      var eqM = meshList.filter(function (m) { var s = new T.Box3().setFromObject(m).getSize(V(0, 0, 0)); return s.x < 3 && s.y < 3 && s.z < 3 && s.y > 0.03; }); // sin suelo ni colchonetas
      camera.updateMatrixWorld();
      var rg = V(0, 0, 0).setFromMatrixColumn(camera.matrixWorld, 0), uc = V(0, 0, 0).setFromMatrixColumn(camera.matrixWorld, 1), bk = V(0, 0, 0).setFromMatrixColumn(camera.matrixWorld, 2);
      var t15 = Math.tan(rad(15)), pts = [], bx = new T.Box3();
      [0, 0.0625, 0.125, 0.1875, 0.25, 0.3125, 0.375, 0.4375, 0.5, 0.5625, 0.625, 0.6875, 0.75, 0.8125, 0.875, 0.9375].forEach(function (ph) {
        update(ph); scene.updateMatrixWorld(true);
        bonesW.forEach(function (b) { var bp = V(0, 0, 0).setFromMatrixPosition(b.matrixWorld); pts.push([bp, 0.07]); if (/Head$/.test(b.name)) pts.push([bp.clone().add(V(0, 1, 0).applyQuaternion(b.getWorldQuaternion(new T.Quaternion())).multiplyScalar(0.15)), 0.06]); }); // la coronilla está ~15 cm por encima del hueso de la cabeza
        eqM.forEach(function (m) { if (!m.visible) return; bx.setFromObject(m); [bx.min.x, bx.max.x].forEach(function (x) { [bx.min.y, bx.max.y].forEach(function (y) { [bx.min.z, bx.max.z].forEach(function (z) { pts.push([V(x, y, z), 0.02]); }); }); }); });
      });
      function needAt(t) { var n = 0; pts.forEach(function (q) { var e = q[0].clone().sub(t), dp = e.dot(bk); n = Math.max(n, (Math.abs(e.dot(rg)) + q[1]) / t15 + dp, (Math.abs(e.dot(uc)) + q[1]) / t15 + dp); }); return n * 1.03; }
      var d0 = camera.position.distanceTo(tgt);
      // siempre se ajusta: si el cuerpo queda pequeño también se acerca (sin pasar de la mitad de la distancia inicial)
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      pts.forEach(function (q) { var e = q[0].clone().sub(tgt), x = e.dot(rg), y = e.dot(uc); x0 = Math.min(x0, x - q[1]); x1 = Math.max(x1, x + q[1]); y0 = Math.min(y0, y - q[1]); y1 = Math.max(y1, y + q[1]); });
      var t2 = tgt.clone().add(rg.clone().multiplyScalar((x0 + x1) / 2)).add(uc.clone().multiplyScalar((y0 + y1) / 2));
      camera.position.copy(t2).add(bk.clone().multiplyScalar(Math.max(needAt(t2), d0 * 0.5))); camera.lookAt(t2); camera.updateMatrixWorld();
    })();
    update(d.keys ? (d.thumb || 0.5) : 0.42);
    return { scene: scene, camera: camera, update: update, label: '', state: state, def: d, _setHOff: function (a) { hoff = a; }, _setBOff: function (a) { boff = a; } };
  }

  // ---------------------------------------------------------------------------
  //  Montaje
  // ---------------------------------------------------------------------------
  function makeRenderer(canvas) {
    var r = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    r.outputEncoding = T.sRGBEncoding; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.setClearColor(0x000000, 0);
    return r;
  }
  function periodFor(key) {
    var d = P[key] || {};
    if (d.period) return d.period;
    if (d.cyclic) return key === 'run' ? 720 : (key === 'jumpRope' ? 600 : (key === 'bike' ? 1200 : (key === 'walk' ? 1200 : 2800)));
    return d.keys ? 4200 : 3200;
  }
  // ---------------------------------------------------------------------------
  //  Mapa muscular estático: músculos trabajados en un entrenamiento (0 = nada, 1 = muy trabajado)
  //  FORJA3D.bodyMap(canvas, intensities, { view: 'both' | 'front' | 'back', rotate: false })
  //  intensities: { chest, back, shoulders, biceps, triceps, forearms, quads, hamstrings, glutes, calves, core, traps?, lats? }
  // ---------------------------------------------------------------------------
  var BODYMAP_REGIONS = {
    chest: ['pecs', 'pecsU'], back: ['latsV', 'traps', 'scapV', 'lowbackV'], shoulders: ['delts'], biceps: ['biceps'],
    triceps: ['triceps'], forearms: ['forearms', 'brachiorad', 'forearmFlex', 'forearmExt'], quads: ['quadsV', 'hipFlex'], hamstrings: ['hams'],
    glutes: ['glutes'], calves: ['calves', 'soleus', 'tibialis'], core: ['abs', 'obliques', 'serratus'], obliques: ['obliques'], traps: ['traps'], lats: ['latsV'],
    upperBack: ['scapV'], lowerBack: ['lowbackV'], abductors: ['gluteMed'], adductors: ['adductors', 'adductorsV'], neck: ['neckSCM', 'neckBack']
  };
  function bodyMapMaterial(baseHex) {
    var mat = new T.MeshStandardMaterial({ color: baseHex, roughness: 0.6, metalness: 0, side: T.DoubleSide });
    mat.extensions = { derivatives: true };
    mat.onBeforeCompile = function (sh) {
      sh.vertexShader = 'attribute vec2 mw;\nattribute float cav;\nvarying vec2 vMw;\nvarying float vCav;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMw = mw; vCav = cav;');
      sh.fragmentShader = 'varying vec2 vMw;\nvarying float vCav;\n' + sh.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        ' float TH = 0.36, aw = fwidth(vMw.x) * 0.9 + 0.004;',
        ' float on = smoothstep(TH - aw, TH + aw, vMw.x) * step(0.01, vMw.y);',
        ' vec3 heat = mix(vec3(0.98, 0.72, 0.42), vec3(0.72, 0.05, 0.06), smoothstep(0.0, 1.0, vMw.y));',
        ' vec3 colM = mix(diffuseColor.rgb, heat, on);',
        ' colM *= 1.0 - 0.5 * max(vCav, 0.0) + 0.06 * max(-vCav, 0.0);',
        ' diffuseColor.rgb = colM;'
      ].join('\n'));
    };
    mat.customProgramCacheKey = function () { return 'forjaBodyMap'; };
    return mat;
  }
  function bodyMap(canvas, intensities, opts) {
    opts = opts || {};
    if (!MODEL) return null;
    var view = opts.view || 'both', rotate = !!opts.rotate, yaw0 = rad(+opts.yaw || 0), zoom = Math.max(0.3, +opts.zoom || 1), tY = opts.targetY != null ? +opts.targetY : null;
    var r = makeRenderer(canvas), scene = new T.Scene();
    scene.add(new T.HemisphereLight(0xffffff, 0x30343e, 0.85));
    var k1 = new T.DirectionalLight(0xffffff, 1.1); k1.position.set(2.5, 4, 3); scene.add(k1);
    var k2 = new T.DirectionalLight(0xffffff, 0.55); k2.position.set(-2.5, 3, -3); scene.add(k2);
    // postura neutra de pie, brazos algo separados del cuerpo para ver brazos y tronco
    var pose = solve({ hip: STAND, torso: 0, legs: { ik: [0.0, ANK], fw: 0.2 }, arms: { ua: 14, fa: 18, plane: 'f', palm: 'neu' } });
    var figs = (view === 'both' && !rotate) ? [{ x: -0.42, yaw: 0 }, { x: 0.42, yaw: Math.PI }] : [{ x: 0, yaw: view === 'back' ? Math.PI : 0 }];
    var bodies = figs.map(function (fg) {
      var holder = new T.Group(); scene.add(holder);
      var mb = makeModelBody(holder, { p: [], s: [] }); mb.pose(pose);
      // la figura mira a la cámara (+z): el modelo mira hacia +x en la escena
      holder.rotation.y = -Math.PI / 2 + fg.yaw + yaw0; holder.position.x = fg.x;
      var meshes = []; holder.traverse(function (o) { if (o.isSkinnedMesh) meshes.push(o); });
      var infl = opts.inflate || null;
      if (infl) meshes.forEach(function (m) {
        var W = MUSCLE_CACHE[m.name]; if (!W) return;
        var g = m.geometry = m.geometry.clone(), P = g.attributes.position, N = g.attributes.normal, any = false;
        Object.keys(infl).forEach(function (key) {
          var amt = (+infl[key] || 1) - 1, regs = BODYMAP_REGIONS[key]; if (!regs || Math.abs(amt) < 1e-3) return;
          for (var i = 0; i < P.count; i++) {
            var w = 0; regs.forEach(function (rg) { if (W[rg]) w = Math.max(w, W[rg][i]); });
            if (w <= 0.01) continue;
            var dd = amt * 9 * Math.pow(Math.sin(Math.PI / 2 * Math.min(1, w * 1.25)), 1.4);
            P.setXYZ(i, P.getX(i) + N.getX(i) * dd, P.getY(i) + N.getY(i) * dd, P.getZ(i) + N.getZ(i) * dd); any = true;
          }
        });
        if (any) { P.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
      });
      meshes.forEach(function (m) {
        var eyes = /eye|head/i.test(m.name) && !/body|layer/i.test(m.name);
        m.material = bodyMapMaterial(eyes ? 0xc9ccd3 : 0xe9eaee);
      });
      return { holder: holder, meshes: meshes };
    });
    function apply(intens) {
      intens = intens || {};
      bodies.forEach(function (b) {
        b.meshes.forEach(function (m) {
          var W = MUSCLE_CACHE[m.name] || {}, g = m.geometry, n = g.attributes.position.count;
          var mw = g.attributes.mw ? g.attributes.mw : new T.BufferAttribute(new Float32Array(n * 2), 2);
          for (var i = 0; i < n; i++) {
            var shape = 0, val = 0;
            Object.keys(intens).forEach(function (key) {
              var v = clamp(+intens[key] || 0, 0, 1), regs = BODYMAP_REGIONS[key]; if (!regs || v <= 0) return;
              regs.forEach(function (rg) { var w = W[rg] ? W[rg][i] : 0; if (w * (0.35 + v) > shape * (0.35 + val)) { shape = w; val = v; } });
            });
            mw.setXY(i, shape, val);
          }
          mw.needsUpdate = true; g.setAttribute('mw', mw);
        });
      });
    }
    apply(intensities);
    var camera = new T.PerspectiveCamera(28, 1, 0.1, 30);
    function size() {
      var w = canvas.clientWidth || 300, h = canvas.clientHeight || w;
      r.setPixelRatio(global.devicePixelRatio || 1); r.setSize(w, h, false);
      camera.aspect = w / h; var span = figs.length > 1 ? 1.75 : 1.0;
      var dist = Math.max(2.15 / (2 * Math.tan(rad(14))), span / camera.aspect / (2 * Math.tan(rad(14)))) * 1.06;
      dist /= zoom; var ly = tY != null ? tY : 0.92 + (zoom > 1 ? (1.3 - 0.92) * Math.min(1, (zoom - 1) / 1.5) : 0);
      camera.position.set(0, ly + 0.03, dist); camera.lookAt(0, ly, 0); camera.updateProjectionMatrix();
    }
    size();
    var raf = null, t0 = null, alive = true;
    function frame(ts) {
      if (!alive) return;
      if (t0 == null) t0 = ts;
      if (rotate) bodies[0].holder.rotation.y = -Math.PI / 2 + yaw0 + ((ts - t0) / 9000) * Math.PI * 2;
      if (canvas.clientWidth && Math.abs(canvas.width - canvas.clientWidth * (global.devicePixelRatio || 1)) > 2) size();
      r.render(scene, camera);
      raf = rotate ? requestAnimationFrame(frame) : null;
    }
    requestAnimationFrame(frame);
    return {
      update: function (intens) { apply(intens); if (!rotate) requestAnimationFrame(frame); },
      resize: function () { size(); if (!rotate) requestAnimationFrame(frame); },
      dispose: function () { alive = false; if (raf) cancelAnimationFrame(raf); r.dispose && r.dispose(); }
    };
  }

  function mount(canvas, key, eq, opts) {
    opts = opts || {};
    var r = makeRenderer(canvas), st = createStage(key, eq, opts.muscle, opts.view === 2 ? 2 : 1);
    var T0 = null, period = opts.period && !(P[key] || {}).cyclic && !(P[key] || {}).keys ? opts.period : periodFor(key);
    function size() {
      var w = canvas.clientWidth || 300, h = canvas.clientHeight || w;
      r.setPixelRatio(global.devicePixelRatio || 1); r.setSize(w, h, false);
      st.camera.aspect = w / h; st.camera.updateProjectionMatrix();
    }
    size();
    if (opts.phase != null) { st.update(opts.phase); r.render(st.scene, st.camera); return st; }
    function frame(ts) {
      if (T0 === null) T0 = ts;
      if (canvas.clientWidth && Math.abs(canvas.width - canvas.clientWidth * (global.devicePixelRatio || 1)) > 2) size();
      st.update(((ts - T0) % period) / period);
      r.render(st.scene, st.camera);
      global.requestAnimationFrame(frame);
    }
    global.requestAnimationFrame(frame);
    return st;
  }
  // Carga el modelo humano (GLB en base64 o ArrayBuffer) y luego llama a done()
  function loadModel(data, done) {
    var buf = data;
    if (typeof data === 'string') {
      var bin = global.atob(data), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      buf = arr.buffer;
    }
    new T.GLTFLoader().parse(buf, '', function (g) { setModel(g.scene); done && done(true); }, function () { done && done(false); });
  }

  global.FORJA3D = { createStage: createStage, mount: mount, bodyMap: bodyMap, makeRenderer: makeRenderer, loadModel: loadModel, setModel: setModel,
    patterns: Object.keys(P).filter(function (k) { return k !== 'lateral'; }), periodFor: periodFor,
    label: function () { return ''; },
    _test: { mc: function () { return MUSCLE_CACHE; }, P: P, solve: solve, poseAt: poseAt, mixVal: mixVal, C: { ANK: ANK, REACH: REACH, SPINE: SPINE, UA: UA, FA: FA, TH: TH, SH: SH } } };
})(typeof window !== 'undefined' ? window : globalThis);
