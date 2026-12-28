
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
