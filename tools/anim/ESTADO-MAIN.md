# Estado de Main (animaciones) — 13-12

## Tanda 6 (en curso, sin commit hasta que pase la batería)
- Motor: GRIP 0.104 (agarre en la raíz de los dedos), bloqueo de codo cerca del alcance (ssm 0.8-0.99; colgando con peso libre 0.8-0.9),
  codo máx. 150°, omóplato cede hacia la mano (sOv ≤5 cm), apoyo de brazo solo si codo/antebrazo a <3,5 cm del equipo,
  polo de rodilla arriba-afuera con pierna casi horizontal (rodillas cruzadas en tumbados), respaldo del IK sin normalizar vectores ~0.
- Rack frontal: relC [0.3, 0.16], wrist -55, pole [1,-0.5,0.1]; giro de codos PT pole [0.3,0.1,1].
- splitJerk: índices de cleanJerk corregidos (C[10],C[12],C[13],C[14],C[16],C[17]).
- trxTriceps: manos a la frente, gw 0.27, pole [0.2,1,0.15].
- Colgando con peso libre: banda 0.8-0.9 solo si mano >46-55 cm bajo el hombro, cerca de su vertical y no a ras de suelo (transición continua).
- Cargadas: P2 [0.125,0.83]; bajada del rack con Md polo [0.25,-1,0.6] y clave intermedia; cleanJerk tiene 25 claves (splitJerk usa C[10],C[12],C[13],C[15],C[17],C[18]).
- Recorrido: pulldownClose B relC [0.25,-0.07]; pendlayRow ch [0.16,-0.08]; negativePullup baja a colgado; facePull B a las sienes; lungeSmith = splitSquat con barra; incline B [-0.125,0.885].
- Respaldo de hackSquat/pendulum: 0.54 x 0.24, más bajo y 1 cm atrás.

## Pruebas nuevas (tools/anim)
- anchortest.js (agarre ≤1,5 cm), amptest.js (recorrido), selftest.js (cuerpo contra cuerpo, cápsulas).

## Pendiente
- Anclaje: ohpSeated:dumbbell (brazo marcado como apoyado), sideBendDb / lateralLeanAway (5-6 cm), wristCurl x3 (~2 cm), heelTouch.
- preacherCurl:dumbbell antebrazo/almohadilla 2,5 cm (la almohadilla se coloca desde la pose).
- selftest: kbHalo, pulldownClose, hackSquatBar, kb swings (contacto antebrazo-muslo, revisar si es real).
- Recorrido corto real: shrugs, kelsoShrug, floorDip, clamshell, tibialisRaise, calfPress.
- Nota: cableFlyLow sin polea baja visible.

## Tanda 7 (tras 241b097, sin subir hasta que pase la batería)
- Motor: mano plana apoyada (hand:'flat') no entra en la banda de bloqueo; noHang en devilPress/manMaker/renegadeRow (apoyo sobre mancuernas).
- shrug shr -0.02→0.072 (9 cm); kelsoShrug shr -0.01→0.06.
- benchDip B hip [0.0,0.5] torso -3 (codo ~91°); floorDip A [0.05,0.27] B [0.0,0.15] torso -24, manos ik x -0.11.
- preacherCurl core B fa 155 (había quedado en 76 por error → curl quieto).
- pendlayRow despegue 0.1→0.23; devilPress claves intermedias.
- amptest: mínimos propios (shrug 7, gemelo 4, muñeca 6, cuello 6, scap 4, tibialis 0), rodillas contadas, estáticos (pino, front lever, downDog) excluidos.

## Tanda 8 (tras decc2ba)
- Motor: con `wrist` el IK usa la longitud real codo-agarre (antebrazo + mano doblada) y la malla mantiene el antebrazo fuera de la línea codo-agarre (j.fdT). Arregla wristCurl x3 (manos 2 cm → ancladas). Opción `flexMax` por brazo.
- Rack (RACK relC [0.2,0.18], wrist -65, pole [1,-0.2,0.1]): brazo ~47° en malla. LÍMITE: con las proporciones del modelo no cabe codo al frente con la barra sobre la clavícula (probado en rejilla: el codo solo va abajo, al lado o arriba). No reintentar sin cambiar el modelo de agarre del rack.
- kbPress/kbSnatch arriba con palma prona (codo ya no se estrangula). pullupRings ik y 2.31 + B hip 1.86; pullupSternum B hip [0.2,1.92]; pulloverMachine B relC [0.17,-0.46]; landmineSquatPress U straight 0.85.
- jumpShrug brazos rectos y salto 13 cm; mountainClimber cruce con pie levantado (sw [-0.56,0.32] polo [1,0.35,0]); shoulderTap mano al hombro contrario.
- powerClean: claves P2..P5 re-temporizadas (misma cantidad: K[i] lo usan squatClean/hangClean/etc.).
- La compensación de muñeca del IK es opcional (`wristIk: 1`, solo en RACK): activa para todos dejaba quietos los curls de muñeca. La corrección de malla (j.fdT) sí es general.
- Manos: ohpSeated:dumbbell eqOv (armSup falso por el respaldo), sideBendDb B HANG+0.07, heelTouch reach [0.22,0.12,0.23], wristCurlBehind wrist 48. lateralLeanAway sigue 2,8 cm a fase 0.19 (brazo en ángulos, la malla no llega).
- kickback:cable: eqOv load 'cableR' (el cable iba a la mano de apoyo).
- (Pausa 13-12 levantada el 14-12 19:23.) Antes: tanda 8 sin subir, en el árbol de trabajo sobre decc2ba. Batería b0bn2u8vw parada a medias: al retomar, hornear completo + batería (`batt4.sh`) antes de commit/push. Pendiente: lateralLeanAway (2,8 cm), rack (límite del modelo), resto de pendientes-t7-causas.txt.
- Tanda 9: squatSafetyBar asas curvas (2 tramos, sin hombro), reverseHyper asideros, toeTouch relC [0.43,0.41] tronco -30, sissySquatWeighted B propio (tronco 55°/muslo 59°, cam az 15), kbClean rack codo bajo (relIk [0.2,0.02] z 0.06 pole [1,-1,-0.3]), pullupBand banda barra→pecho→rodillas (th 40 sh -30), deltStretch brazo más adelante y mano izq. sobre el antebrazo.
- kbClean: clave extra 0.78 (bajada por delante de los muslos, sin roce de la pesa). toeTouch A también relC (coherencia).
- pullupSternum: con el pecho más alto, la malla siempre roza la barra 1,7 cm (>1,5) aunque cambie la ruta; el horneado parece empujar contra la barra. Pendiente (sigue como en tanda 8).
- Tanda 10: lateralLunge (paso 1.0, cadera [-0.2,0.6,0.7]: pierna izq. recta 2°, der. 93°), landminePress/SquatPress arriba relC [0.26-0.28,0.54] straight 1, cleanJerk drive [0.21,0.28] (barra 13-18 cm delante de la cara), trxTriceps cam az 10, bandFly postes, gorillaRow pesas separadas ±14 cm + pies fw 0.58 + sin 3ª pesa (motor: kb no se crea con load kb2), calfDbSingle eqOv máquina propia (cloneP perdía la función) y stack false.
- manMaker: la flexión (0.07) y los remos (0.2/0.32) existen; alargar la plancha comprime el resto en fases y motion.js (por fase, sin periodo) marca tirones. Sin cambio.
- Tanda 11: reverseHyper fixedGrips + manos a [0.82,0.8] gw 0.24 (asas con poste delante de la cabecera); deltStretch codo doblado: R ik [0.3,1.36,-0.22] pole [1,-0.2,0.3], L en el antebrazo [0.24,1.3,0.06] (codo 19 cm delante del hombro).
- hyperextWeighted: el disco por defecto mira con la normal al suelo y desde las dos cámaras se ve de canto; necesitaría otra orientación en el motor. pullupNeutral ya tiene agarres paralelos (dudoso).
- Tanda 12: hyperextWeighted disco en la nuca (plateAtHands grip); lateralLeanAway brazo dcho por objetivo de mano a 0,54 m del hombro (agarre ≤0,7 cm); mbRotThrow lanzamiento lateral (sideThrow en el motor); snowboard canto puntas/talones con cadera y brazos; climbing presas en las manos y bajo las puntas de los pies.
- pullupSternum sin cerrar: toda pose con el pecho a la barra deja 1,7-1,8 cm de roce (meshtest satura); el horneado bakeBar aparta el cuerpo 7-15 cm, demasiado. manMaker queda con la secuencia original (retimes dan tirones de codo ≥31°).
- Tanda 12b: hyperextWeighted relC [-0.05,0.15] gw 0.15: manos al canto del disco (29 cm entre centros), disco apoyado tras la cabeza (centro a 14 cm de la base del cuello); a -0.04 ya roza Spine2.

## 26-12 tanda A (orden: mejorar biomecánica)
Hecho: banca (codos ~60°, close 37°, JM bloquea, sin rack con mancuernas), benchDip (codos atrás), peso muerto/deficit/snatch (despegue sin plegarse, extensión progresiva), RDL (rodilla ~157°), remo sentado (polea baja dibujada, codos cerrados, poste bajo el cojín), polea en todo cable con anclaje, Bradford (libra la cabeza ≥15 cm), ohpSmith (vertical delante de la cara), chin-ups estiradas abajo (165°), curlIncline (cuelga estirado, codo sin irse atrás), curl21 (barra delante de muslos), seatedRowMachine.
Batería 460 = base (costuras 3 viejas, tirón swim, malla 6 viejas, self 19 viejas).
Siguiente: grupos 7-8 del Supervisor por causa común: recepción de cargadas, caminar rodilla 90°, máquinas que faltan (beltSquat, nordic), poleas de cable sueltas, front rack, pullupSternum, manMaker.

## 26-12 tanda B
Banca, benchClose y peso muerto vuelven a los valores de la tanda A: con medir.js cumplen la tabla común.
Hecho: codotest.js en la batería (codo en todo el ciclo: jalón máx ≥140, curl máx ≥135 y mín ≤90, press máx ≥150). Arreglados: pulldownUnder/OneArm/Close, pullupWide (grip dentro de un comentario), pullupNeutral, ohpSeated:dumbbell, preacherCurl (todos), curlSpider, curlPlate, tatePress, palma de curlInclineHammer (claves heredadas), curl21 delante de los muslos, curl con polea (manos delante y polea más lejos).
Batería 460 = base + CODOS OK.
Siguiente: cruce de cara en pulldownClose/facePull, poleas que faltan (squatRow, cablePress, reverseFlyCable, cableFlySeated, cableCurlHigh), cuerda de curlHammer:cable, máquinas que son torre de polea (pushdown:machine, pulldown:machine), pila de chinupAssisted, grupos 7-8.

## 26-12 tanda C
Motor: `pin: 1` en brazos ua/fa = codo apoyado; el desvío del horneado solo gira el antebrazo y no se estira el brazo (antes el codo saltaba 8-19 cm). Usado en preacherCurl (barra, mancuernas, Rev).
Hecho: preacherCurl db con codo fijo como la barra (desaparece el choque viejo de 2,5 cm); curl/curlHammer/curlReverse:cable con manos 13 cm delante (eqOv cable) y cuerda en el martillo; curlHammerBand delante del muslo; pulldownClose: mano ≥17 cm delante del centro de la cabeza y tronco -26.
Batería 460 = base (malla 5 viejas). Pendiente: pullupNeutral manos en las asas, poleas que faltan, máquinas torre, chinupAssisted pila, grupos 7-8.

## 27-12 tanda D (después de la 1.7.1, que lleva hasta 965855d)
Motor: en las poleas dobles con pulleyY se dibuja el tramo por la columna y la rueda de salida (antes el cable salía del aire); facePull respeta pulleyY (squatRow tira desde 0,9).
Máquinas: pulldown:machine = jalón con palancas (eje delante a la altura del pecho, sin pila); pushdown:machine = extensión de tríceps sentado en el banco del predicador, con palanca en el eje del codo y pin.
facePull medido: la cuerda queda a 23 cm del centro de la cabeza, no atraviesa.
Batería 460 = base. Pendiente: pullupNeutral manos en asas, chinupAssisted pila, grupos 7-8.
