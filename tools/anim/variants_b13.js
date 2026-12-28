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
