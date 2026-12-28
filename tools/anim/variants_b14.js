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
