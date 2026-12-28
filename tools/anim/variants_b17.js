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
