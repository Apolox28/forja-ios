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
  [['chestPressDecline', { az2: 90 }], ['chestPressConverge', { az2: 90 }], ['pulloverMachine', { az2: 150 }], ['backExtMachine', { az2: 150 }],
   ['shrug', { az2: -90 }], ['hspu', { az2: 90 }], ['handstand', { az2: 90 }], ['highRowMachine', { az2: -125 }], ['torsoRotationMachine', { az2: 180, el2: 40 }],
   ['preacherCurl', { az2: 90 }], ['calfDbSingle', { az2: 125 }], ['skiErg', { az: -30 }], ['dragonFlag', { dist: 1.25, y: 0.8 }], ['toeTouch', { dist: 1.3, y: 0.6 }], ['concentrationCurl', { az2: 0 }], ['deadliftPause', { dist: 1.1 }]
  ].forEach(function (c) { P[c[0]].cam = Object.assign({}, P[c[0]].cam, c[1]); });
