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
