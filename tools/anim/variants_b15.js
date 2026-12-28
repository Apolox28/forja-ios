  // ================= Lote 15: ejercicios nuevos =================
  (function () {
    // Hip thrust con banda: espalda en el banco, mini banda sobre las rodillas que se empujan hacia fuera
    variant('hipThrustBand', 'hipThrustBW', { bands: [[{ at: 'kneeL', s: 0.07 }, { at: 'kneeL', y: 0.07 }, { at: 'kneeR', y: 0.07 }, { at: 'kneeR', s: 0.07 }]], p: ['glutes', 'gluteMed'], s: ['hams'] });
    // Peso muerto con pausa: la barra se detiene un segundo justo por debajo de la rodilla al subir
    (function () {
      var K = P.deadlift.keys, T = [0, 0.04, 0.12, 0.26, 0.31, 0.36, 0.41, 0.46, 0.52, 0.6, 0.65, 0.7, 0.75, 0.8, 0.86, 0.93, 1];
      var src = [0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
      variant('deadliftPause', 'deadlift', { period: 5200, keys: T.map(function (t, i) { return [t, cloneP(K[src[i]][1])]; }) });
    })();
    // Sentadilla con barra de seguridad: la barra acolchada sobre los trapecios; los mangos curvos llegan por delante y las manos los sujetan
    variant('squatSafetyBar', 'squat', { ssb: true, s: ['glutes', 'adductors', 'lowback', 'abs'], A: { arms: { bar: 'ssb' }, torso: 2 }, B: { arms: { bar: 'ssb' }, torso: 32, hip: [-0.2, 0.52] } });
  })();
