  // ================= Lote 16: ejercicios nuevos =================
  (function () {
    var AR = function (x, y) { return { ik: [x, y], gw: 0.3, pole: [0.2, -1, 0.6], palm: 'pro' }; };
    // Press tras nuca: la barra sale de los trapecios y sube por detrás de la cabeza, que se adelanta un poco para dejarle paso
    var TN = { hip: [0, 0.97], torso: 0, head: 12, legs: P.ohp.A.legs, arms: AR(-0.13, 1.47) }, TT = { hip: [0, 0.97], torso: -2, head: 4, legs: P.ohp.A.legs, arms: AR(-0.05, 1.88) };
    variant('pressBehindNeck', 'ohp', { p: ['deltsF', 'deltsS'], s: ['triceps', 'traps'], A: TN, B: TT });
    // Press Bradford: la barra pasa de delante a detrás de la cabeza sin bloquear arriba, siempre un poco por encima de la frente
    (function () {
      var F = { hip: [0, 0.97], torso: 0, head: 0, legs: P.ohp.A.legs, arms: AR(0.1, 1.45) };
      var U = { hip: [0, 0.97], torso: -1, head: 4, legs: P.ohp.A.legs, arms: AR(-0.01, 1.76) };
      var Bk = { hip: [0, 0.97], torso: 0, head: 12, legs: P.ohp.A.legs, arms: AR(-0.13, 1.5) };
      variant('pressBradford', 'ohp', { p: ['deltsF', 'deltsS'], s: ['triceps', 'traps'], A: null, B: null, period: 4000,
        keys: [[0, F], [0.06, F], [0.25, U], [0.44, Bk], [0.56, Bk], [0.75, U], [0.94, F], [1, F]] });
    })();
  })();
