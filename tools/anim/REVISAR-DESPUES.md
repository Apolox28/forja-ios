# Animaciones publicadas que hay que revisar (detectadas con romtest.js y a ojo)

- ~~**seatedRowMachine**~~ (arreglado el 11-11): el brazo se dobla por detrás de la cabeza al tirar (fase 0,2–0,4). Grave.
- ~~**curlIncline**~~ (arreglado el 14-11): el brazo cuelga demasiado por detrás del cuerpo (extensión del hombro ≈ 97°).
- ~~**ballLegCurl**~~ (rodillas arregladas el 11-11): rodillas con flexión rara en la fase 0,23 y muñecas > 80°.
- ~~**benchDip / dip / dipMachine**~~ (arreglado el 14-11): extensión del hombro excesiva en la bajada (90–97°).
- ~~**cableFlyHigh, chestSupportedRow, pendlayRow**~~ (sin avisos el 14-11): hombro por detrás del cuerpo y codo > 155° al final del tirón.
- ~~**rowErg**~~: flexión de cadera de 156° en el agarre; debería estar en torno a 135°.
- ~~**deadlift / sumoDeadlift / powerClean**~~ (arreglado el 14-11): flexión de cadera de 145–149° al inicio, algo profunda.
- ~~**turkishGetUp**~~ (arreglado el 14-11): abducción de la cadera izquierda de 82° al barrer la pierna y muñeca izquierda a 114°.
- ~~**gluteKickback**~~: extensión de cadera de 48°, que debería ser ≤ 35°.
- **Agarre en la espalda (squat, boxSquat, lungeBar, goodMorning, hipThrust…)**: muñeca a 90°. Vale, pero se puede suavizar.

# Pedidos del usuario (pasados por la sesión de la app el 10-11)

1. **Leñador en polea (woodchop), PRIORIDAD.** El usuario dice que está «pésimo». Cómo debe quedar:
   - polea alta a un lado y pies fijos, algo más abiertos que la cadera;
   - brazos casi rectos, las dos manos en el asa;
   - diagonal desde encima del hombro hasta por debajo de la rodilla contraria;
   - la rotación sale del tronco y la cadera, con el pie de atrás pivotando;
   - cable siempre tenso;
   - pintado: oblicuos como principal; abdomen y deltoides como secundarios.
2. **Peck deck («Aperturas en máquina»).** Ahora parece un cruce de poleas. Debe ser una mariposa: sentado con la espalda apoyada, codos o antebrazos en almohadillas, sin poleas.
3. **Dominadas diferenciadas:**
   - lastradas: disco colgando del cinturón;
   - supinas: palmas hacia la cara y agarre más cerrado;
   - agarre neutro: asas paralelas;
   - asistidas: ya hecho (`pullupAssisted`);
   - nuevas: agarre ancho, supinas lastradas y supinas asistidas.
4. **Nuevos ejercicios:**
   - remo en T con pecho apoyado;
   - elevación de piernas y de rodillas en paralelas (silla del capitán);
   - flexión lateral con mancuerna.
5. **Los 219 de Hevy** están en `release-1.5`, `Resources/hevy_extra.json`. La clave es el nombre en minúsculas.

- Arreglados el 11-11: puente de glúteo, frog pump y puente con fitball (brazos bajo el suelo), superman (cara en el suelo), press en el suelo (codo) y patada de glúteo (pie y extensión de cadera).
- Arreglados el 11-11: fondos y fondos en máquina (bajada hasta unos 90° de codo), curl inclinado (codos abajo, brazos algo abiertos). Fondos en banco: el hombro llega a unos 90° de extensión abajo, que es propio del ejercicio.
- Arreglado el 11-11: remo ergómetro (agarre con las tibias casi verticales, cadera ~135°).
- Arreglados el 11-11: remo Pendlay (la barra toca la parte baja del pecho) y remo con pecho apoyado (codo menos atrás).

- 14-11: prueba completa de las 504 combinaciones sin ningún aviso (choques, suelo, alcance de manos, rangos humanos y coherencia).

# Revisión del 15-11 (fondo, poleas, perrito y flotación)

Ya hecho:
- Revisión visual de los 424 ejercicios de la biblioteca, en hojas de 40 y en el punto medio del movimiento.
- Arreglados:
  - press de hombro en Smith (ahora tiene animación propia);
  - patada de tríceps en polea (de cara a la máquina);
  - poleas a la izquierda o al frente;
  - escalada (se veía solo la pared).
- Nueva prueba `floattest.js` en el scratchpad: comprueba que algún punto de apoyo toca el suelo o un equipo fijo.
- Arreglado lo que flotaba: sentadillas sumo, peso muerto sumo, sentadilla con cinturón, prensa pendular y press bajo la barra. En todos, los pies se despegaban arriba.

Pendiente:
- Pasada estética «obra de arte» con dos vistas y varias fases por ejercicio. La revisión de hoy fue de un solo fotograma, a tamaño pequeño.
- Gemelos de pie en máquina: faltan las almohadillas de los hombros. Ahora sale una torre de discos.
- ~~Hip thrust en Smith~~ (arreglado el 15-11 con hipThrustSmith).
- `floattest.js` da falsos positivos que hay que afinar:
  - asiento móvil del remo ergómetro;
  - barriga en el superman;
  - anillas;
  - manos en el suelo en el pino y el HSPU;
  - toes to bar.
- Saltos con fase de vuelo, revisados aparte: remo alto, devil press, man maker.

- **Escaladores (mountainClimber:none)**: la rodilla de la pierna que avanza roza el suelo (−1 cm, fases 0.15/0.85) y en el cambio las rodillas apuntan arriba-atrás; la cadera va en pica (0,44). Rediseñar trayectorias (polo de rodilla adelante, pies en el aire en el cambio). Después, añadir "escaladores cruzados" (variante con giro de tronco ±8º y z explícita en TODAS las claves: si una clave no tiene z, al interpolar el pie se va al centro).

## Supervisor, biblioteca antigua (grupos 1 y 2, 7-12)
- Cámara vista 2 (la máquina tapa): chestPressDecline, chestPressConverge, pulloverMachine, backExtMachine, shrug:machine, hspu, handstand, highRowMachine. Vista 1: skiErg:machine y skiErg:none.
- pallof:cable: codos a 90° y manos detrás del pecho → brazos al frente como pallofBand.
- benchDip: recorrido mínimo → de brazos casi rectos a codo ~90°.
- pushup, pushupDiamond (+ revisar pushupWeighted, pushupClap): cadera hundida → línea como pushupWide.
- pushupIncline: cadera hundida en 0.25-0.5.
- devilPress: rodillas apoyadas al ir/volver de plancha (arreglo de burpee).
- rackPull: la barra baja a la espinilla → que salga a la altura de la rodilla.
- powerClean, hangClean, squatClean: recepción con codos abiertos → RACK de frontSquatBar.
- jumpShrug: sin salto ni encogimiento → cadera extendida, de puntillas, hombros arriba.
- seatedRowBar, seatedRowWide: la barra del agarre sale vertical → horizontal en las manos.
- woodchop:cable: el cable cruza el torso en 0.375-0.5 → anclaje como woodchopBand.
- meadowsRow: mano libre flotando → antebrazo apoyado en el muslo.
- pullupRings: quitar la barra fija.
## Supervisor, biblioteca antigua (grupos 3 y 4)
- Cámara vista 2 (torre tapa): torsoRotationMachine (además no se ve la rotación), preacherCurl:machine, calfDbSingle:machine. Vista 1 corta pies: dragonFlag, toeTouch.
- bulgarian:dumbbell, bulgarianBar: pie trasero flota sobre el cajón.
- hipThrustSmith: barra sobre las costillas en 0.5 → en el pliegue de la cadera.
- plank, plankWeighted: tumbado → cadera y muslos arriba (como plankLegLift).
- concentrationCurl:dumbbell, concentrationCurlRev: el codo se despega del muslo en 0.25-0.5.
- wristCurl, wristCurlRev: mancuernas se cruzan en vista 2.
- lSit: manos flotan al lado de los apoyos → encima.
- pushupClose, pushupOneArm: cadera hundida (como pushup).
- walkingLungeBag: balón flota entre las manos.

## Supervisor 8-12: poleas, kettlebell y peso corporal (MAL)
- woodchopLowHigh:cable: el cable se dobla en V; polea abajo y cable recto.
- facePull, pushdownRope, straightArmPulldownRope: falta la cuerda.
- pushdown:cable: falta la barra. shrug:cable, uprightRow:cable: el cable no llega, sin barra.
- gluteKickback:cable: las manos no agarran el apoyo. cablePress: recorrido corto.
- turkishGetUp:kettlebell (leve): la pesa sale del cuadro arriba.
- svendPress: no se mueve. heelTouch: no llega a los talones. fireHydrant: rodilla debe subir a la cadera.
- burpee 0.25-0.5: rodillas apoyadas. wallBall 0.5: el balón desaparece.
- captainKneeRaise/captainLegRaise vista 2: el respaldo tapa. calfSingleBW: mano sin poste.
- neckFlexionWeighted: disco no apoya en la frente. pikePushup (dudoso) v1 0: malla oscura en el hombro.
- Pendientes de re-revisar: plank, plankWeighted, mountainClimber, dragonFlag, encuadre benchDip y lSit.
