import Foundation

// Artículos ampliados de la biblioteca científica (sin internet). También los usa el Coach cuando no hay conexión.
extension KnowledgeBase {
    static let extra: [KnowledgeArticle] = [
        // MARK: Fuerza e hipertrofia
        KnowledgeArticle(
            title: "Cómo crece el músculo",
            category: .training,
            keywords: ["crecer", "hipertrofia", "tension mecanica", "como crece", "musculo crece", "ganar musculo", "fibras"],
            summary: "El motor principal es la tensión mecánica: series duras, con carga suficiente y cerca del fallo.",
            body: """
            • **Tensión mecánica:** es el estímulo principal. Las fibras se activan al máximo cuando el esfuerzo es alto: con pesos pesados desde la primera rep, o con pesos ligeros en las últimas reps antes del fallo.
            • **Unidades motoras:** las fibras grandes (las que más crecen) solo se reclutan cuando el esfuerzo es alto. Por eso una serie de 20 reps lejos del fallo apenas sirve, y la misma serie llevada a 1–2 reps del fallo sí.
            • **El "bombeo" y el daño muscular** acompañan, pero no son el objetivo: unas agujetas fuertes no indican más crecimiento.
            • **Síntesis de proteína:** tras una sesión dura sube durante 24–48 h. Por eso conviene entrenar cada músculo unas 2 veces por semana y comer proteína suficiente.
            • **Ritmo realista:** un principiante puede ganar 0,5–1 kg de músculo al mes el primer año; luego se frena (ver «¿Cuánto músculo puedo ganar?»).
            • **Resumen práctico:** 10–20 series duras por músculo y semana, a 1–3 reps del fallo, con progresión de carga o reps, buena proteína y buen sueño.
            """),
        KnowledgeArticle(
            title: "Diseña tu rutina paso a paso",
            category: .training,
            keywords: ["diseñar rutina", "crear rutina", "armar rutina", "mi rutina", "plan", "programa", "como hacer una rutina"],
            summary: "Días disponibles → división → ejercicios básicos → volumen → progresión. En ese orden.",
            body: """
            **1. Días reales por semana.** Mejor 3 días que cumples que 6 que abandonas.
            **2. Elige división:**
            • 2–3 días: **cuerpo completo**.
            • 4 días: **torso / pierna** ×2.
            • 5–6 días: **empuje / tirón / pierna** (o torso/pierna + cuerpo completo).
            **3. Un básico por patrón y sesión:** sentadilla o prensa (rodilla), peso muerto rumano o hip thrust (cadera), press horizontal, press vertical, remo, jalón o dominada.
            **4. Accesorios:** 2–4 de aislamiento para lo que quieras priorizar (brazos, hombro lateral, gemelos, abdomen).
            **5. Volumen:** cuenta series por músculo y semana, apunta a 10–20 (principiante 8–12). No más de ~8–10 series duras del mismo músculo en una sesión.
            **6. Reps y descanso:** básicos 5–10 reps con 2–3 min; accesorios 10–15 reps con 60–90 s.
            **7. Progresión:** progresión doble (ver artículo). Revisa cada 4–6 semanas y haz una descarga si te notas estancado y fatigado.
            """),
        KnowledgeArticle(
            title: "Divisiones: cuerpo completo, torso/pierna o empuje/tirón/pierna",
            category: .training,
            keywords: ["division", "full body", "cuerpo completo", "torso pierna", "push pull legs", "ppl", "weider", "split"],
            summary: "Todas funcionan si el volumen semanal y la frecuencia son buenos. Elige la que encaje con tus días.",
            body: """
            • **Cuerpo completo (2–3 días):** cada músculo 2–3 veces por semana con pocas series por sesión. Ideal para principiantes y gente con poco tiempo.
            • **Torso / pierna (4 días):** frecuencia 2 por músculo, sesiones de 60–75 min. Muy equilibrada.
            • **Empuje / tirón / pierna (3 o 6 días):** con 6 días cada músculo va 2 veces; con 3 días solo 1 vez, que es menos eficaz.
            • **Rutina por grupos (Weider, un músculo por día):** frecuencia 1, demasiadas series juntas en una sesión (las últimas rinden poco). Funciona, pero suele ser peor que las anteriores con el mismo tiempo.
            • **Regla de oro:** lo que más importa es el total de series duras por músculo y semana, repartido en 2 o más sesiones.
            """),
        KnowledgeArticle(
            title: "Progresión doble: cuándo subir el peso",
            category: .training,
            keywords: ["subir peso", "cuando subir", "progresion doble", "progresar", "aumentar peso", "cuanto subir"],
            summary: "Trabaja en un rango (p. ej. 8–12). Cuando hagas el máximo en todas las series, sube el peso.",
            body: """
            • Elige un **rango de reps**, por ejemplo 3 series de 8–12.
            • Empieza con un peso con el que hagas unas 8 reps a 1–2 del fallo.
            • Cada sesión intenta sumar reps. Cuando completes **12 en todas las series**, sube el peso y vuelve a ~8.
            • **Cuánto subir:** +2,5 kg en press y remo, +5 kg en sentadilla, peso muerto y prensa, +1–2 kg (o la mancuerna siguiente) en aislamientos.
            • Si el peso nuevo te deja por debajo del rango, quédate ahí hasta volver a llegar arriba.
            • Forja te muestra en gris lo que hiciste la última vez: tu objetivo es superarlo en peso o en reps.
            """),
        KnowledgeArticle(
            title: "Técnica: sentadilla",
            category: .training,
            keywords: ["sentadilla", "squat", "tecnica sentadilla", "rodillas", "profundidad", "barra alta", "barra baja"],
            summary: "Pies firmes, abdomen apretado, rodillas en la línea de los pies y baja hasta donde mantengas la espalda neutra.",
            body: """
            • **Colocación:** barra sobre los trapecios (barra alta) o algo más abajo, en los deltoides posteriores (barra baja). Pies a la anchura de los hombros o algo más, puntas un poco abiertas (15–30°).
            • **Antes de bajar:** inspira fuerte, aprieta el abdomen como si fueran a darte un golpe (maniobra de Valsalva) y no lo sueltes hasta subir.
            • **Bajada:** cadera y rodillas a la vez. Las rodillas pueden pasar la punta de los pies: está bien, siempre que sigan la dirección de los pies y no se vayan hacia dentro.
            • **Profundidad:** como mínimo el muslo paralelo al suelo si tu movilidad lo permite; más profunda trabaja más glúteo y cuádriceps en posición estirada.
            • **Subida:** empuja el suelo con todo el pie, pecho arriba, la barra en línea vertical sobre el medio del pie.
            • **Errores típicos:** talones que se levantan, rodillas hacia dentro, perder el abdomen abajo («guiño» lumbar exagerado), subir primero la cadera.
            """),
        KnowledgeArticle(
            title: "Técnica: press de banca",
            category: .training,
            keywords: ["press banca", "banca", "bench", "tecnica press", "pecho", "hombro press"],
            summary: "Escápulas atrás y abajo, pies firmes, la barra baja al pecho medio con los codos a unos 45–70°.",
            body: """
            • **Montaje:** ojos bajo la barra, escápulas juntas y hacia abajo («guarda las escápulas en el bolsillo»), ligero arco natural, glúteos apoyados y pies firmes en el suelo.
            • **Agarre:** algo más ancho que los hombros; muñecas rectas sobre los codos.
            • **Bajada controlada (1–2 s)** hasta tocar el pecho a la altura del esternón medio o bajo. Codos ni pegados ni abiertos a 90°: entre 45 y 70°.
            • **Subida:** empuja la barra hacia arriba y un poco hacia atrás, hacia los hombros, sin despegar los glúteos.
            • **Seguridad:** usa topes de seguridad o un compañero cuando vayas cerca del fallo.
            • **Si duele el hombro:** cierra algo los codos, baja un poco menos o cambia a mancuernas o a press con agarre neutro.
            """),
        KnowledgeArticle(
            title: "Técnica: peso muerto",
            category: .training,
            keywords: ["peso muerto", "deadlift", "tecnica peso muerto", "espalda", "rumano", "sumo"],
            summary: "La barra pegada al cuerpo, espalda neutra y empuja el suelo con las piernas mientras llevas la cadera adelante.",
            body: """
            • **Posición:** barra sobre el medio del pie (a unos 2–3 cm de la espinilla), pies a la anchura de la cadera.
            • **Agarre:** justo por fuera de las piernas. Doble prono hasta donde aguantes; luego mixto o con correas.
            • **Prepara la espalda:** pecho arriba, «dobla la barra» hacia ti para activar dorsales, inspira y aprieta el abdomen.
            • **Tirón:** empuja el suelo con las piernas; la barra sube rozando las piernas. Cadera y hombros suben a la vez hasta que la barra pasa las rodillas; luego cadera adelante y glúteos apretados.
            • **Bajada:** cadera atrás primero, la barra bajando pegada a los muslos, y después rodillas.
            • **Variantes:** rumano (sin apoyar abajo, más isquios), sumo (pies anchos, más cuádriceps y aductores), con barra hexagonal (más amable con la espalda).
            • **Error grave:** espalda redonda bajo carga pesada. Baja el peso hasta mantenerla neutra.
            """),
        KnowledgeArticle(
            title: "Técnica: press militar",
            category: .training,
            keywords: ["press militar", "press hombro", "overhead", "ohp", "hombros", "press de pie"],
            summary: "Glúteos y abdomen apretados, la barra sube en línea recta y la cabeza pasa por debajo hacia delante.",
            body: """
            • **De pie:** pies a la anchura de la cadera, glúteos y abdomen apretados para no arquear la zona lumbar.
            • **Agarre:** algo más ancho que los hombros, antebrazos verticales vistos de frente.
            • **Trayectoria:** retira un poco la cabeza para que pase la barra y, cuando la barra supere la frente, mete la cabeza «por la ventana». Arriba, la barra queda sobre el medio del pie.
            • **Bloqueo:** brazos estirados junto a las orejas, encoge ligeramente los trapecios arriba.
            • **Sentado o con mancuernas** es más fácil de controlar y vale igual para ganar músculo.
            """),
        KnowledgeArticle(
            title: "Técnica: dominadas y remo",
            category: .training,
            keywords: ["dominadas", "pull up", "remo", "row", "espalda ancha", "jalon", "dorsal"],
            summary: "Inicia el movimiento con las escápulas, lleva los codos hacia las caderas y controla la bajada.",
            body: """
            • **Dominadas:** cuelga con los brazos estirados, baja las escápulas y lleva el pecho hacia la barra pensando en meter los codos en los bolsillos. Barbilla por encima de la barra sin estirar el cuello.
            • **¿No te sale ninguna?** Jalón al pecho, dominadas con banda o asistidas, y negativas (salta arriba y baja en 3–5 s).
            • **Remo:** torso firme (con barra, a unos 30–45° del suelo), tira hacia el ombligo o la parte baja del pecho, junta las escápulas y aguanta 1 s.
            • **Ancho y grosor:** jalones y dominadas trabajan más el dorsal (ancho); los remos, el centro de la espalda (grosor). Haz de los dos.
            • **Error típico:** tirar con los bíceps y balancearse. Si te balanceas, el peso es demasiado alto.
            """),
        KnowledgeArticle(
            title: "Glúteos: cómo entrenarlos bien",
            category: .training,
            keywords: ["gluteos", "gluteo", "hip thrust", "pompis", "cola", "trasero", "puente"],
            summary: "Combina un ejercicio con el glúteo estirado (sentadilla, zancada) y otro con el glúteo contraído (hip thrust).",
            body: """
            • **Glúteo mayor:** extiende la cadera. Ejercicios clave: hip thrust, sentadilla profunda, zancadas y búlgaras, peso muerto rumano, patada en polea.
            • **Glúteo medio (lateral):** abductores en máquina, abducción con banda, caminatas laterales y trabajo a una pierna.
            • **Posición estirada:** sentadillas profundas, búlgaras y zancadas largas suelen dar más crecimiento que los ejercicios cortos.
            • **Volumen:** 10–20 series semanales, 2–3 sesiones. Las sentadillas y el peso muerto ya cuentan como parte.
            • **Truco en búlgaras:** inclina el torso hacia delante y da un paso largo para cargar más glúteo; torso recto y paso corto para más cuádriceps.
            """),
        KnowledgeArticle(
            title: "Brazos: bíceps y tríceps",
            category: .training,
            keywords: ["brazos", "biceps", "triceps", "curl", "extension", "brazo grande"],
            summary: "El tríceps es 2/3 del brazo. Entrena la cabeza larga con los brazos por encima de la cabeza.",
            body: """
            • **Tríceps:** su cabeza larga se estira con el brazo por encima de la cabeza: extensiones tras nuca o en polea por encima de la cabeza son clave. Añade fondos o press cerrado y extensiones en polea.
            • **Bíceps:** curl inclinado (bíceps estirado), curl predicador (fuerte abajo) y curl martillo (braquial y antebrazo).
            • **Volumen:** los remos y jalones ya trabajan bíceps; los presses, tríceps. Suele bastar con 6–12 series directas por semana para cada uno.
            • **Técnica:** codos quietos, sin balancear, bajada controlada. Rango completo.
            • **Reps:** 8–15 funciona muy bien; terminar alguna serie de 15–20 cerca del fallo también.
            """),
        KnowledgeArticle(
            title: "Hombros: las tres cabezas",
            category: .training,
            keywords: ["hombros", "deltoides", "elevaciones laterales", "hombro lateral", "hombro posterior", "hombros anchos"],
            summary: "El frontal ya trabaja con los presses; los que más agradecen trabajo directo son el lateral y el posterior.",
            body: """
            • **Frontal:** trabaja mucho en press de banca y militar. Rara vez necesita ejercicios extra.
            • **Lateral (da la anchura):** elevaciones laterales con mancuerna o polea, 10–20 reps, 10–16 series semanales. Sube hasta la altura del hombro, con el codo algo flexionado y sin impulso.
            • **Posterior:** pájaros, face pull, aperturas invertidas en máquina. Mejora la postura y protege el hombro.
            • **Polea:** mantiene tensión abajo, donde la mancuerna no carga; alterna ambas.
            • **Salud:** compensa cada press con tirones (remos, face pull) para que el hombro no se descompense.
            """),
        KnowledgeArticle(
            title: "Piernas: cuádriceps, isquios y gemelos",
            category: .training,
            keywords: ["piernas", "cuadriceps", "isquios", "isquiotibiales", "femoral", "gemelos", "pantorrilla", "prensa"],
            summary: "Cuádriceps con flexión de rodilla profunda; isquios con dos tipos de ejercicio; gemelos con pausa abajo.",
            body: """
            • **Cuádriceps:** sentadilla, prensa, hack, búlgaras y extensión de cuádriceps. Cuanto más profunda la flexión de rodilla, más estímulo.
            • **Isquiotibiales:** necesitan **dos patrones:** bisagra de cadera (peso muerto rumano, buenos días) y flexión de rodilla (curl femoral; sentado suele dar más crecimiento que tumbado).
            • **Gemelos:** elevaciones de pie (gastrocnemio) y sentado (sóleo). Haz una pausa de 1–2 s abajo, con el gemelo estirado, y rango completo. Responden bien a 10–20 reps y a frecuencia alta.
            • **Rodilla sana:** las rodillas pueden pasar la punta del pie; lo importante es que sigan la línea de los pies.
            """),
        KnowledgeArticle(
            title: "Abdomen y core de verdad",
            category: .training,
            keywords: ["abdomen", "abdominales", "core", "six pack", "tableta", "plancha", "oblicuos", "barriga"],
            summary: "Los abdominales se ven al bajar la grasa; entrenarlos los hace más gruesos y fuertes, no quema la barriga.",
            body: """
            • **Ver la tableta** depende sobre todo del porcentaje de grasa (hombres ~10–12 %, mujeres ~16–20 %). Hacer abdominales no quema la grasa de la zona.
            • **Entrénalos como cualquier músculo:** con carga y progresión. Crunch en polea, elevaciones de piernas colgado, rueda abdominal, crunch con peso.
            • **Anti-movimiento:** plancha, pallof press y paseo del granjero a una mano fortalecen el core para que la espalda aguante cargas pesadas.
            • **Volumen:** 6–12 series semanales además de los básicos.
            • **Plancha:** más de 60 s aporta poco; mejor hacerla más difícil (con peso, con los brazos más adelantados) que hacerla más larga.
            """),
        KnowledgeArticle(
            title: "Fatiga, fallo y cuánto apretar",
            category: .training,
            keywords: ["fatiga", "fallo muscular", "cuanto apretar", "intensidad", "esfuerzo", "reps en reserva"],
            summary: "Lo ideal: la mayoría de series a 1–3 reps del fallo; el fallo total, solo en aislamientos y en la última serie.",
            body: """
            • **El fallo da poco extra y cuesta mucha fatiga,** sobre todo en ejercicios pesados (sentadilla, peso muerto): tardas más en recuperarte y empeora la técnica.
            • **Regla práctica:** básicos a 2–3 reps del fallo; aislamientos (curl, elevaciones, extensiones) pueden ir a 0–1.
            • **Aprende a calibrar:** de vez en cuando lleva una serie de un aislamiento al fallo real para saber dónde está tu límite.
            • **Señales de demasiada fatiga:** los pesos bajan varias sesiones seguidas, duermes peor, te duelen las articulaciones, sin ganas de entrenar. Toca descarga.
            """),
        KnowledgeArticle(
            title: "Poco tiempo: entrenar en 30–45 minutos",
            category: .training,
            keywords: ["poco tiempo", "rapido", "30 minutos", "45 minutos", "entreno corto", "sin tiempo"],
            summary: "Superseries de músculos opuestos, menos ejercicios con series bien duras y descansos medidos.",
            body: """
            • **Prioriza:** 3–5 ejercicios por sesión, empezando por los multiarticulares.
            • **Superseries antagonistas:** press + remo, curl + extensión de tríceps. Ahorran casi la mitad del tiempo sin perder rendimiento.
            • **Series duras:** 2–3 series cerca del fallo por ejercicio valen más que 5 cómodas.
            • **Descansos:** 2 min en básicos, 60–90 s en accesorios. Forja te avisa al terminar el descanso.
            • **Frecuencia:** 3 sesiones de 40 min de cuerpo completo dan un resultado excelente para la mayoría.
            """),
        KnowledgeArticle(
            title: "Memoria muscular: volver después de parar",
            category: .training,
            keywords: ["memoria muscular", "volver", "deje de entrenar", "parar", "vacaciones", "perder musculo", "desentrenamiento"],
            summary: "En 2–3 semanas sin entrenar no pierdes casi músculo, y lo perdido se recupera mucho más rápido que la primera vez.",
            body: """
            • **2–3 semanas de pausa:** apenas hay pérdida de músculo; lo que notas es menos glucógeno y agua (te ves "más plano").
            • **Fuerza:** baja algo antes que el músculo, sobre todo por la falta de práctica, y vuelve en pocas sesiones.
            • **Memoria muscular:** los núcleos que ganan las fibras al crecer se mantienen durante mucho tiempo, así que recuperar lo perdido es más rápido que ganarlo de cero.
            • **Al volver:** empieza con el 70–80 % de los pesos anteriores y menos series la primera semana; en 3–4 semanas sueles estar donde estabas.
            • **Para no perder:** con solo 1/3 del volumen habitual (manteniendo la intensidad) se conserva el músculo durante meses.
            """),
        // MARK: Recuperación
        KnowledgeArticle(
            title: "Sobreentrenamiento y señales de alarma",
            category: .recovery,
            keywords: ["sobreentrenamiento", "overtraining", "cansado", "agotado", "fatiga cronica", "no rindo"],
            summary: "Lo habitual es no recuperarse bien (poco sueño, poca comida, mucho estrés), no el sobreentrenamiento clínico.",
            body: """
            • **Sobreentrenamiento real** es raro y tarda meses en aparecer. Lo frecuente es la **sobrecarga no funcional:** acumular fatiga más rápido de lo que te recuperas.
            • **Señales:** rendimiento que baja 2–3 sesiones seguidas, pulso en reposo más alto de lo normal, mal sueño, irritabilidad, resfriados frecuentes, dolores articulares, sin ganas.
            • **Qué hacer:** una semana de descarga (mitad de series, pesos algo más bajos), dormir 7–9 h, comer suficiente (sobre todo hidratos y proteína) y bajar el estrés.
            • **Prevención:** sube el volumen poco a poco (no más del 10–20 % cada pocas semanas) y planifica descargas cada 4–8 semanas.
            """),
        KnowledgeArticle(
            title: "¿Cuánto tarda en recuperarse un músculo?",
            category: .recovery,
            keywords: ["recuperacion", "cuanto descansar", "dias de descanso", "48 horas", "entrenar musculo seguido", "recuperarse"],
            summary: "Normalmente de 48 a 72 h tras una sesión dura; menos si fueron pocas series y más si hubo mucho daño muscular.",
            body: """
            • **Depende de:** cuántas series hiciste, lo cerca del fallo que fueron, el ejercicio (las bajadas lentas y las posiciones estiradas dañan más) y tu experiencia.
            • **Guía:** 48 h para la mayoría de músculos; 72 h o más tras sesiones muy duras de pierna o de peso muerto.
            • **Agujetas:** puedes entrenar con agujetas leves; si son fuertes, trabaja otro grupo o haz una sesión suave.
            • **Músculos pequeños** (gemelos, antebrazos, abdomen, hombro lateral) toleran frecuencias más altas.
            • **Lo que acelera la recuperación de verdad:** dormir, comer suficiente proteína y calorías, y no pasarte de volumen. Masajes, baños de hielo o compresión ayudan poco o nada al músculo.
            """),
        KnowledgeArticle(
            title: "Dormir mejor para rendir más",
            category: .recovery,
            keywords: ["dormir mejor", "insomnio", "sueño", "descanso nocturno", "siesta", "melatonina"],
            summary: "7–9 horas, horarios fijos, habitación oscura y fresca, y nada de cafeína a partir de 8 h antes de dormir.",
            body: """
            • **Dormir menos de 6 h** reduce la fuerza, empeora la recuperación y hace que en un déficit pierdas más músculo y menos grasa.
            • **Horario fijo** para acostarte y levantarte, también el fin de semana.
            • **Habitación:** oscura, silenciosa y fresca (unos 18–20 °C).
            • **Cafeína:** su efecto dura muchas horas; evítala en las 8 h previas a dormir.
            • **Pantallas y luz:** baja la luz y las pantallas la última hora; luz natural por la mañana.
            • **Siesta:** 10–30 min mejora el rendimiento sin afectar a la noche.
            • **Entrenar por la noche** no impide dormir para la mayoría si terminas 1–2 h antes de acostarte.
            """),
        // MARK: Nutrición
        KnowledgeArticle(
            title: "Proteína: reparto en el día",
            category: .nutrition,
            keywords: ["reparto proteina", "leucina", "comidas al dia", "proteina por comida", "cuantas comidas"],
            summary: "Lo importante es el total del día (1,6–2,2 g/kg). Repartirlo en 3–5 tomas de 0,3–0,5 g/kg optimiza un poco más.",
            body: """
            • **Total diario:** 1,6–2,2 g por kg de peso corporal al día para ganar o mantener músculo. En déficit, apunta a la parte alta.
            • **Por comida:** 0,3–0,5 g/kg (unos 25–40 g para la mayoría), en 3–5 comidas.
            • **Leucina:** el aminoácido que «enciende» la síntesis. 2–3 g por toma, que se consiguen con unos 25–30 g de proteína animal o algo más de vegetal.
            • **Antes de dormir:** 30–40 g de proteína de digestión lenta (lácteos, caseína) ayudan algo durante la noche.
            • **No hay un límite de 30 g por comida:** el cuerpo usa más proteína si comes más; simplemente tarda más en absorberla.
            """),
        KnowledgeArticle(
            title: "Proteína vegetal y dietas veganas",
            category: .nutrition,
            keywords: ["vegano", "vegetariano", "proteina vegetal", "legumbres", "soja", "tofu", "sin carne"],
            summary: "Se puede ganar músculo igual de bien: come algo más de proteína y combina fuentes.",
            body: """
            • **Calidad:** las proteínas vegetales tienen menos leucina y algunas son pobres en algún aminoácido. Se compensa comiendo **un 10–20 % más** y combinando fuentes.
            • **Fuentes top:** soja (tofu, tempeh, edamame, bebida de soja), seitán, legumbres (lentejas, garbanzos, alubias), guisantes, quinoa, frutos secos.
            • **Combinar:** legumbres + cereales a lo largo del día (no hace falta en el mismo plato).
            • **Proteína en polvo** de guisante, soja o mezclas es muy práctica.
            • **Vigila:** vitamina B12 (suplemento obligatorio en veganos), hierro, omega-3, calcio, yodo y zinc.
            • **Creatina:** los vegetarianos suelen notar más su efecto porque parten de niveles más bajos.
            """),
        KnowledgeArticle(
            title: "Perder grasa sin perder músculo",
            category: .nutrition,
            keywords: ["definir", "definicion", "deficit", "perder grasa", "bajar de peso", "adelgazar", "cutting", "secar"],
            summary: "Déficit moderado (0,5–1 % del peso por semana), proteína alta y seguir entrenando pesado.",
            body: """
            • **Ritmo:** pierde un 0,5–1 % de tu peso por semana. Más rápido aumenta la pérdida de músculo.
            • **Déficit:** unas 300–500 kcal por debajo de mantenimiento.
            • **Proteína:** 2,0–2,4 g/kg; protege el músculo y quita el hambre.
            • **Entrena igual de pesado:** mantén las cargas; si hace falta, reduce algo las series, no los pesos.
            • **Cardio y pasos:** 8.000–12.000 pasos al día ayudan más y cansan menos que mucho cardio intenso.
            • **Saciedad:** verduras, frutas, legumbres, carnes magras, huevos, lácteos, patata. Bebidas sin calorías.
            • **Pésate a diario y mira la media semanal:** el peso de un solo día fluctúa 1–2 kg por agua y sal.
            • **Descansos de dieta:** 1–2 semanas a mantenimiento cada 8–12 semanas facilitan seguir.
            """),
        KnowledgeArticle(
            title: "Volumen limpio: ganar músculo sin engordar de más",
            category: .nutrition,
            keywords: ["volumen", "bulking", "ganar peso", "superavit", "engordar", "ganar masa", "volumen limpio"],
            summary: "Superávit pequeño: +200–300 kcal y subir un 0,25–0,5 % del peso por mes si ya tienes experiencia.",
            body: """
            • **Superávit:** +200–300 kcal sobre mantenimiento. Más no da más músculo, solo más grasa.
            • **Ritmo de subida:** principiante 1–1,5 % del peso al mes; intermedio 0,5–1 %; avanzado 0,25–0,5 %.
            • **Proteína:** 1,6–2,2 g/kg; los hidratos dan energía para entrenar fuerte.
            • **Si no ganas peso:** añade 150 kcal y espera 2 semanas. Líquidos (batidos, leche), frutos secos y aceite ayudan si te cuesta comer.
            • **Cuándo parar:** si la cintura crece mucho más rápido que la fuerza, o pasas de un ~18–20 % de grasa (hombres) o ~28–30 % (mujeres).
            """),
        KnowledgeArticle(
            title: "Qué comer antes y después de entrenar",
            category: .nutrition,
            keywords: ["antes de entrenar", "despues de entrenar", "pre entreno", "post entreno", "ventana anabolica", "comer entrenar"],
            summary: "Una comida con proteína e hidratos 1–3 h antes y otra en las 2 h después. La «ventana de 30 min» es un mito.",
            body: """
            • **Antes (1–3 h):** proteína + hidratos de fácil digestión (arroz, pan, avena, fruta, yogur) y poca grasa y fibra si comes justo antes.
            • **Si entrenas en ayunas por la mañana:** funciona, pero suele rendir algo menos; un plátano o un yogur 30–60 min antes ayudan.
            • **Después:** 25–40 g de proteína y algo de hidratos en las 2 h siguientes. No hace falta correr al vestuario con el batido.
            • **Ventana anabólica:** la síntesis de proteína está elevada 24–48 h; lo que cuenta es el total diario.
            • **Sesiones de más de 90 min o dos al día:** los hidratos durante y después cobran más importancia.
            """),
        KnowledgeArticle(
            title: "Ayuno intermitente: lo que dice la evidencia",
            category: .nutrition,
            keywords: ["ayuno", "ayuno intermitente", "16 8", "intermitente", "no desayunar"],
            summary: "Funciona para perder grasa porque ayuda a comer menos, no por magia. Para ganar músculo, no es lo ideal.",
            body: """
            • **Pérdida de grasa:** da los mismos resultados que cualquier dieta con las mismas calorías. Si te ayuda a comer menos, es buena herramienta.
            • **Músculo:** con ventanas cortas cuesta repartir bien la proteína; en estudios se pierde algo más de músculo si la proteína es baja.
            • **Si lo haces:** come 2–3 comidas grandes con 40–50 g de proteína cada una y entrena cerca de tu ventana de comida.
            • **No recomendado** en personas con historial de trastornos de la conducta alimentaria, ni en embarazo.
            """),
        KnowledgeArticle(
            title: "Mitos de nutrición y entrenamiento",
            category: .nutrition,
            keywords: ["mitos", "quemar grasa localizada", "metabolismo lento", "cenar engorda", "hidratos de noche", "es verdad que"],
            summary: "No se quema grasa localizada, cenar no engorda más y el metabolismo no se «rompe».",
            body: """
            • **Grasa localizada:** hacer abdominales no quema la grasa del abdomen. La grasa se pierde de todo el cuerpo con déficit calórico.
            • **Cenar hidratos engorda:** lo que importa son las calorías totales del día, no la hora.
            • **Metabolismo dañado:** al adelgazar gastas algo menos (pesas menos y te mueves menos sin darte cuenta), pero no se rompe.
            • **Las mujeres se ponen enormes con pesas:** ganar músculo cuesta años; lo normal es verse más firme y fuerte.
            • **Más sudor = más grasa quemada:** el sudor es agua.
            • **Hay que comer cada 3 horas:** el número de comidas no cambia el metabolismo; elige lo que mejor te siente.
            • **El músculo se convierte en grasa:** son tejidos distintos; uno puede bajar y el otro subir.
            """),
        KnowledgeArticle(
            title: "Sal, potasio y calambres",
            category: .nutrition,
            keywords: ["sal", "sodio", "potasio", "calambres", "electrolitos", "magnesio", "sudor"],
            summary: "Si sudas mucho necesitas reponer sodio. Los calambres suelen venir de fatiga, no solo de falta de minerales.",
            body: """
            • **Sodio:** entrenando con mucho calor y sudando mucho, pierdes sodio; un poco de sal en la comida o una bebida con electrolitos ayuda.
            • **Potasio:** frutas, verduras, legumbres, patata y lácteos. Ayuda a la tensión arterial.
            • **Calambres:** la causa más común es la fatiga del músculo; estira suavemente el músculo y sigue más suave.
            • **Magnesio:** frutos secos, legumbres, cacao y cereales integrales. Suplementar solo si hay déficit.
            """),
        // MARK: Cardio y salud
        KnowledgeArticle(
            title: "Zona 2: cardio suave que da mucho",
            category: .cardio,
            keywords: ["zona 2", "cardio suave", "aerobico", "base aerobica", "cardio lento", "mitocondrias"],
            summary: "Ritmo en el que puedes hablar con frases completas. 150–300 min por semana mejoran salud y recuperación.",
            body: """
            • **Cómo saberlo:** puedes hablar, pero no cantar; respiras por la nariz o casi. Suele ser el 60–70 % de tu frecuencia cardiaca máxima.
            • **Beneficios:** mejora el corazón, la capacidad de usar grasa como energía y la recuperación entre series y sesiones.
            • **Cuánto:** las guías de salud recomiendan 150–300 min a la semana de actividad moderada o 75–150 min de intensa.
            • **Con pesas:** caminar en cuesta, bici o elíptica no perjudican la hipertrofia si no te pasas de volumen.
            • **Forja** registra caminatas, carreras y bici con GPS para que lo sumes.
            """),
        KnowledgeArticle(
            title: "Fuerza, tensión arterial y glucosa",
            category: .cardio,
            keywords: ["tension arterial", "presion arterial", "hipertension", "diabetes", "glucosa", "azucar", "insulina", "salud"],
            summary: "Las pesas bajan la tensión arterial y mejoran el control del azúcar tanto como el cardio, y se complementan.",
            body: """
            • **Tensión arterial:** el entrenamiento de fuerza regular la baja de media unos 4–6 mmHg; los isométricos (como la sentadilla isométrica en pared) también.
            • **Glucosa:** el músculo es el mayor «almacén» de azúcar. Más músculo y más actividad = mejor sensibilidad a la insulina.
            • **Caminar 10–15 min tras comer** baja el pico de glucosa.
            • **Precaución:** con hipertensión no controlada, evita aguantar la respiración en esfuerzos máximos y consulta al médico.
            • **Longevidad:** la fuerza de agarre y la masa muscular se relacionan con menos mortalidad en todas las edades.
            """),
        // MARK: Medidas
        KnowledgeArticle(
            title: "Cómo medir tu progreso de verdad",
            category: .body,
            keywords: ["medir progreso", "progreso", "fotos", "bascula", "peso fluctua", "media semanal", "cinta metrica"],
            summary: "Media semanal del peso, cintura, fotos cada 2–4 semanas y tus marcas de fuerza. No te guíes por un solo día.",
            body: """
            • **Peso:** pésate en ayunas tras ir al baño y mira la **media semanal**. Un día puede variar 1–2 kg por agua, sal, hidratos o el ciclo menstrual.
            • **Cintura:** a la altura del ombligo, relajado, la misma hora. Si baja la cintura y la fuerza se mantiene, pierdes grasa.
            • **Fotos:** misma luz, misma ropa y posición, cada 2–4 semanas.
            • **Fuerza:** si subes pesos o reps en los básicos, estás ganando músculo o como mínimo manteniéndolo.
            • **En Forja:** registra peso y medidas en Progreso → Medidas corporales y mira las gráficas de cada ejercicio.
            """),
        // MARK: Técnica y seguridad
        KnowledgeArticle(
            title: "Dolor de hombro al entrenar",
            category: .safety,
            keywords: ["hombro", "dolor hombro", "pinzamiento", "manguito rotador", "impingement", "hombro duele press"],
            summary: "Suele mejorar ajustando la técnica y cargando con dolor tolerable (≤ 3/10), no con reposo total.",
            body: """
            • **Ajustes que suelen ayudar:** cerrar algo los codos en presses, cambiar barra por mancuernas o agarre neutro, reducir el rango un tiempo, y hacer más remos y face pulls.
            • **Ejercicios útiles:** rotaciones externas con banda o polea, face pull, Y-T-W, remos.
            • **Regla del dolor:** se puede entrenar si el dolor es leve (hasta 3 de 10), no aumenta durante la sesión y al día siguiente está igual o mejor.
            • **Ve al médico o fisio** si hay dolor nocturno intenso, pérdida de fuerza clara, hormigueos o tras un golpe o caída.
            """),
        KnowledgeArticle(
            title: "Dolor de rodilla",
            category: .safety,
            keywords: ["rodilla", "dolor rodilla", "rotula", "rodilla sentadilla", "patelar", "menisco"],
            summary: "La rodilla necesita carga progresiva, no evitar flexionarla. Ajusta profundidad y volumen, no lo dejes todo.",
            body: """
            • **Mito:** sentadillas profundas y rodillas que pasan los pies no dañan una rodilla sana.
            • **Dolor delantero (rótula, tendón):** baja el volumen de saltos y ejercicios de rodilla un tiempo, usa la profundidad que no duela y súbela poco a poco. Extensiones isométricas (30–45 s) suelen calmarlo.
            • **Refuerza:** cuádriceps, glúteo medio y gemelos.
            • **Consulta** si la rodilla se bloquea, se hincha mucho, falla («se va») o tras un giro con chasquido.
            """),
        KnowledgeArticle(
            title: "Codo de tenista y de golfista",
            category: .safety,
            keywords: ["codo", "epicondilitis", "codo de tenista", "codo de golfista", "dolor codo", "antebrazo dolor"],
            summary: "Son tendinopatías por sobrecarga. Mejoran con ejercicios de fuerza del antebrazo y bajando lo que lo irrita.",
            body: """
            • **De tenista:** dolor en la parte externa del codo, al agarrar o extender la muñeca. **De golfista:** en la parte interna.
            • **Qué hacer:** reduce un tiempo lo que más duele (curls con barra recta, dominadas con agarre prono), usa agarre neutro o barra Z.
            • **Ejercicios:** extensiones y flexiones de muñeca con mancuerna ligera y bajada lenta, isométricos de 30–45 s, ejercicios de agarre.
            • **Tiempo:** suelen tardar 6–12 semanas en mejorar con constancia. El reposo total por sí solo funciona peor.
            """),
        KnowledgeArticle(
            title: "Volver a entrenar tras una lesión",
            category: .safety,
            keywords: ["lesion", "volver lesion", "despues de lesion", "rehabilitacion", "recuperar lesion", "lesionado"],
            summary: "Entrena todo lo que no duele y reintroduce lo lesionado con cargas bajas, subiendo cada semana.",
            body: """
            • **No pares todo:** entrena el resto del cuerpo; mantiene la forma y acelera la recuperación.
            • **Reintroduce poco a poco:** empieza con el 40–60 % del peso habitual y rango cómodo, y sube un 10–20 % por semana si el dolor no empeora.
            • **Escala de dolor:** hasta 3/10 durante el ejercicio es aceptable si al día siguiente no está peor.
            • **Orden típico:** isométricos → rango parcial → rango completo ligero → carga progresiva → ejercicios explosivos.
            • **Profesional:** si es una lesión seria (rotura, luxación, cirugía), sigue el plan de tu fisioterapeuta.
            """),
        KnowledgeArticle(
            title: "Embarazo y ejercicio",
            category: .safety,
            keywords: ["embarazo", "embarazada", "posparto", "gestacion", "pesas embarazo"],
            summary: "Con el visto bueno médico, la fuerza y el cardio moderado son seguros y beneficiosos en un embarazo sin complicaciones.",
            body: """
            • **Recomendación general:** 150 min semanales de actividad moderada, incluida fuerza, si el embarazo no tiene complicaciones y el médico lo aprueba.
            • **Ajustes:** evita tumbarte boca arriba mucho tiempo a partir del 2.º trimestre, deportes con riesgo de caída o golpe, y el calor excesivo. Mantén un esfuerzo en el que puedas hablar.
            • **Fuerza:** cargas moderadas, sin llegar al fallo y sin aguantar la respiración.
            • **Para inmediatamente** y consulta si hay sangrado, mareo, dolor de pecho, contracciones o pérdida de líquido.
            • **Posparto:** empieza por suelo pélvico y caminar; vuelve a las cargas de forma progresiva con permiso médico.
            """),
    ]
}
