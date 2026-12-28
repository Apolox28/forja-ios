
## Tanda E (27-12)
- Motor: sin panel de fondo en stackTower (el cable a la rueda lo cruzaba en ~25 poleas); pila que sigue al cable en claves/cíclicos (cabAnchor/cabEnd); palanca de rodillo con geometría de altura 1 (medía el 44 %), pegada al rodillo, con buje y poste al suelo.
- Autochoques: kbSwingOne, kbClean, kbSnatch (pies más abiertos, bajada por delante), hyperext y backExtMachine (brazos cruzados separados), reverseHyper y dbSnatch sin regresión.
- Pruebas nuevas en tools/anim: cabletest.js (cable cruza panel), stacktest.js (pila quieta). Batería: CABLES OK, PILAS OK, autochoques 19→14.
- Pendiente: graves-r2.md del Supervisor (169), legCurlSeated manos sin agarre, wallBall/mbRotThrow pieza suelta.

## Tanda F (27-12)
- ohExt:cable rehecho: de espaldas a la polea alta, tronco 20°, húmero fijo junto a la cabeza (ua 150 + pin), solo se mueve el antebrazo; el cable se alarga al estirar y la pila sube (codo 39-172).
- La pila sigue siempre a la longitud del cable (también en A/B): cableCrunch:cable estaba al revés.
- Eje de palanca de rodillo fijo en la postura de referencia (gluteKickbackMachine: junto a la cadera; antes el poste se deslizaba 45 cm).
- Pruebas: stacktest.js añade pila al revés y polea mal colocada (cable más corto en el esfuerzo); levertest.js (eje que se desliza).

## Tanda G (27-12)
- Causa agarre: anchortest.js mide ahora también la palma contra la pieza más cercana (≤4 cm) en todo el ciclo; lista de manos libres a propósito en LIBRES.
- Motor: uaIn/faIn (húmero y antebrazo hacia el centro en modo ua); agarre en V en seatedRow (asa vertical en cada mano).
- Arreglados: ohExt:cable (manos juntas en la cuerda, codo 41-165), curl/curlReverse/lateral:cable (barra que llega a las dos manos), legPress, legPressSingle, legPressHoriz, legExt, legExtSingle, legCurl, legCurlSeated, legCurlStanding, calfPress (asas fijas), concentrationCurl:cable (asa en D), gluteKickback:cable (asas fijas: el panel de la torre ya no está), seatedRow y variantes.
- Almohadillas de abducción y aducción con brazo hasta un pivote fijo bajo el asiento y poste al suelo.
- Quedan de agarre: tbarChestRow (rediseño: palanca entre las piernas y sin asas), legCurlDb, uprightRowKb, pecDeck, ohExt db (4,7 cm).

## Tanda H (en curso, sin empujar)
- Plataformas de prensa: orientación fija (no giran con el tobillo), en calfPress se apartan lo justo para que la punta no las cruce; en legPressHoriz carro con dos patas a los rieles.
- tbarChestRow: asa en T que llega a las dos manos (pivote trasero: la palanca pasa entre los pies, como en la máquina real).
- pecDeck: la almohadilla nunca se colocaba (su línea estaba dentro de un comentario); ahora pegada al antebrazo con asa en la mano. pecDeck/pecDeckFly: ejes fijos unidos por travesaño y poste a la máquina.
- hipThrustMachine: eje de la palanca sobre dos postes con discos.
- Aperturas con codo fijo (arco con punto medio): reverseFlyMachine 172-179, flyIncline 156-176, cableFlySeated 133-177.
- Pendiente: kickback con ua fijo choca la mancuerna con el muslo (revertido); malla de brazo por encima de la cabeza parece pesado de piel, sin arreglo de motor aún.
- Codo que se extiende: flexión base y palmada (CT) hip 0.505 torso 74 (136->174), pike 135->169, benchDip 132->159, floorDip 137->171. reverseFlyMachine: la mano no llegaba al agarre (4,9 cm), arco acortado.
- Asistidas (pullup, chinup, dip, dipTriceps): contrapeso ligado a la altura de rodillas, invertido (cuerpo abajo = pila arriba).
- Bandas como polilínea con puntos {at,f,u,s,y} y axila (axL/axR): bandChestPress rodea espalda y axilas, pullupBand por delante hasta rodillas, hipThrustBand/gluteBridgeBand lazo en muslos, curlHammerBand anclada en la punta del pie, bandPullApart toca el pecho por delante, bandFly por fuera del hombro. (Ojo: String.prototype.at existe: comprobar typeof object.)
- bulgarian/bulgarianBar: pie delantero al alcance (ik 0.32, cadera arriba 0.88): tobillo máx 9,4 cm.
- machineCrunch: eje de palancas a la altura de la cadera con postes al suelo. elliptical: eje de palancas unido al poste y biela de cada palanca al pedal.
- trxJackknife: la correa llega al empeine con estribo (toro) alrededor del pie.
- nordic: taco de tobillos sobre dos postes y base al suelo.
- beltSquat: cadenas salen del cinturón.
- wristRoller: rodillo en el centro de la palma (mano + 2,5 cm hacia los dedos + 1,25 cm de palma).
- bike/roadCycling: tobillo 8 cm detrás y 6,5 cm encima del pedal (la planta sobre el pedal, no el empeine bajo él).
- Codo que se extiende: ohExt:barbell en modo ua (43-167), pressBehindNeck arriba 1.96 (33-168), bandPulldown(+Kneel) arriba relC 0.52 (57-167).
- toesToBar: cadera arriba en B (1.41): la mano baja como mucho 3,6 cm de la barra (antes 14).
- skullCrusher (barra y mancuerna): abajo codo 70 (antes 90).
- dbRow (+Kb, kroc): mano arriba a la cadera (0.25,0.78): codo 4 cm sobre el hombro (antes 18).
- pushdownRope: modo ua con codo fijo (recorre 1 cm, antes 19); cuerda de 7 a 35 cm.
- curlSpider: pin (codo recorre 1-3 cm, antes 19), arriba fa 182 (codo 58-171), cabeza arriba.
- Pesa rusa a dos manos: con el codo doblado cuelga (y 5 cm por delante del cuerpo); con el brazo estirado o las manos sobre el hombro sigue al brazo (swing, halo). uprightRowKb: manos juntas en el asa y bola por delante.
- Nueva prueba floattest.js (grupos de piezas que se tocan <=1 cm deben llegar a suelo, mano o cuerpo en todo el ciclo): 45 -> 0. Torre de polea y pila de máquina con guías de base a techo y tope bajo los discos; cremallera de ganchos en la Smith; bloque del cuerno en la prensa; patas de asientos al suelo; poste del respaldo; base del air bike bajo el ventilador; eje del pedalier; largueros de la escaladora por la línea de peldaños; marcas de la cinta sobre la banda; disco del rodillo de muñeca colgando de la cuerda.
- curlSpider arriba fa 176 (romtest OK). Parches del Supervisor 1-motor-codo y 2-motor-pie aplicados. Horneado completo en 4 copias en paralelo (4,6 min).
- Bicis (bike, roadCycling, airBike): bola del pie plana sobre el pedal; bielas a z 0,05 con eje corto y pedal hacia fuera.
- wristRoller: altura de cada muñeca compensada; las dos manos a 1,3 cm del eje (antes 11).
- bandPulldown y Kneel: banda atada al travesaño de un pullFrame (barY 2.3); el horneado ya no cuelga el cuerpo de esa barra.
- beltSquat: aro ajustado a la sección real de la cintura (centro 3,2 cm por delante de la cadera, a 12 cm de altura, radios 13 x 17 cm): ni separado de la espalda ni hundido en los muslos (distancia a la piel medida 0,4-3,4 cm en el eje del tubo).
- wristCurl y wristCurlRev: modo ua con pin, tronco 45 y antebrazo sobre el muslo: el codo queda fijo (90-93 y 78-84; antes 130-179), solo se mueve la muñeca.
- pressUnder: sale con la barra sobre los trapecios (codo 52) y se mete debajo con los brazos bloqueados (antes codo 167-169 todo el ciclo).
- PENDIENTE tatePress: con la mancuerna en el pecho el húmero queda horizontal por geometría (mano 0,30 sobre el hombro); hay que subir el punto bajo o pasar a ua/fa con ejes de tumbado (probé pole y ua sin efecto).
- landminePress: abajo mano delante del pecho (relC 0.3,-0.08) y codo bajo el hombro: 21 cm debajo y 3 cm fuera (antes 13 y 12, abierto al lado).
- gorillaRow: mano arriba (0,0.5): codo 4 cm sobre el hombro (antes 9), codo 70-155.
- PENDIENTE calfDbSingle: el horneado lleva la mano al poste y los dedos lo atraviesan 3 cm; hace falta cerrar los dedos alrededor del poste (motor).
- incline:machine: eqOv que pone la mano de arriba sobre el pecho (x de B): la barra Smith sube recta y las manos ya no se separan (antes 8,6 cm).
- bench:machine: igual, barra vertical sobre el pecho (antes mano a 4,4 cm).
- pullover: mancuerna vertical a lo largo de los antebrazos y manos juntas (11 cm) abrazando el disco (antes manos por fuera de los discos).
- sledDrag: arnés (correas del trineo por encima de los hombros hasta el pecho y cincha bajo el pecho) en vez de cuerdas acabando en el aire.
- zercher: manos delante del pecho (relC 0.26,0.04, pole abajo-delante): húmero 12-38 (antes 66-107) y barra en el pliegue del codo; roza el antebrazo 1,4 cm (la barra apretada en el pliegue).
- Parches 3-trx, 4-piernas, 5-brazos, 6-barra, 7-cosas y 9-lazo del Supervisor aplicados y horneados. Fallan: wallBall (balón atraviesa la cabeza 4,4 cm), ballSlam (antebrazo-muslo 3,4 cm) y ohExt/ohExtSeated con mancuerna (mano a 5,9 cm). Devuelto al Supervisor.
- Parches 20-29 del Supervisor aplicados y horneados (85 claves). Rangos, coherencia, física y tirones OK. Siguen mal: calfDbSingle 2,9 cm y latStretch 2,0 cm (dedos en el poste), reverseFlyCable 4,7 cm, extRotCable 2,6 cm y hipThrustSingle 2,6 cm (cuerpo atravesado), ohExt mancuerna 5,4 cm. Devuelto al Supervisor.
- Parches 30-halo, 31-agarres2 y 32-unapierna horneados (11 claves): sin autochoques y manos en el equipo; calfDbSingle 1,8 y latStretch 1,7 cm son los dedos cerrados en el poste (leve). kbHalo sigue grave de técnica (pasa alto).
- kickback: brazo fijo paralelo al tronco (ua -75, uaIn -14, pin) y solo se extiende el antebrazo (fa 5 -> -72); antes hum 13-150.
- frogPump: pies a 0.27 (antes 0.2) y pole de rodilla 0.75 (antes 1) para no flexionar y abrir a la vez; sin choques ni rangos. POR REVISAR con zoom (sombra oscura en el pliegue de la cadera, vista 1).
- uprightRowDb: B rel [0.24,-0.15,0.04], pole [-0.2,0.4,1.6]: codo 5 cm sobre el hombro (antes 12), elevación 100° (antes 112), codo 57° (antes 52°); sin membrana en v2.
- kbHalo: puntos laterales y de detrás bajados (1.93/1.97 -> 1.82/1.84) y más abiertos (z 0.15/0.12); sin choques. PENDIENTE: la bola sigue por encima de la cabeza en f0.25-0.75 porque va boca arriba sobre las manos; falta orientar la pesa para que cuelgue a la altura de la oreja.
- captainKneeRaise: muslo a 94 (antes 104) y tibia 24: sin la forma de dedos bajo el glúteo (zoom f0.5 v1 limpio); rodillas a la altura de la cadera.
- kbHalo: laterales x 0.24 y 1.79 z 0.17, detrás x -0.2 y 1.79 z 0.1 (antes 1.93/1.97, más cerca de la cabeza): la bola rodea la cabeza a su altura y pasa tras la nuca; los antebrazos pasan por delante y por detrás de la cabeza sin tocarla.
- Máquinas con pila compacta (81 combos :machine): cable de la pila a la polea alta (se estira con la pila), por el frente de la torre al suelo y por el suelo hasta la base de la máquina, con 3 poleas y soportes. Nada flota, cables y rangos OK. stacktest abduction:machine ya fallaba antes.
- hipThrustDb: arms bar:hip con gw 0.13 (el motor ya acepta gw y pole con bar): mancuerna en el pliegue de la cadera en f0.25-0.5 (0-1 cm, antes 2.5 cm hacia el abdomen).
- hipThrustMachine: almohadilla 8 cm tronco arriba desde la cadera (antes 12) y 22 delante (antes 20): más cerca del pliegue sin aplastar los muslos abajo (palanca roza la tibia 0,8 cm en f0).
- Leves revisados sin cambio (ya bien medidos): hyperext (plataforma de pies existe), seatedCalf (tobillo 8,5 cm tras el borde del bloque, talón baja), TRX pies (planos como row:barbell), legPressSingle (plataforma centrada en el pie derecho por código).
- Parches 35-brazo, 36-halo, 37-poleas y 38-remoT aplicados; horneado completo en paralelo. motion.js exime el codo en cargadas y wallBall (tirón explosivo real, medido por el Supervisor).
- floattest: nueva comprobación CABLES SUELTOS (cada extremo de un cable debe tocar otra pieza o el cuerpo, a 2 cm). Da 82: el cable sale 2,1 cm por encima de la placa alta en la pila compacta (0.659 frente a 0.638) y 2,5 cm en las torres (stackTop 0.734 frente a 0.709).
- 28-12: empujado a0e2ba9 (parches 33-41, máquinas compactas, leves de hip thrust y floattest con cables sueltos). Batería de 20f4734 con 0 regresiones; el halo de a0e2ba9 pasa sus pruebas sueltas. Pendiente: parche 42 del Supervisor (giro brusco del brazo en 7 ejercicios) y leves.
- pulldown: rodillo de muslos 1,5 cm más alto y 1,5 cm hacia la rodilla: apoyado sobre el muslo sin hundirse (zoom f0.5).
- legCurl/legExt/legCurlSeated: travesaño por el suelo del poste de la palanca a la base del banco (no en los de pie: chocaba con el pie).
- abductionMachine: segunda vista a 200° (desde atrás y de lado), se ve el glúteo medio.
