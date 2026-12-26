import SwiftUI

/// Minijuegos sin internet (Perfil → Minijuegos). Récords guardados en el teléfono.
struct MiniGamesView: View {
    @AppStorage("gameMuscleBest") var muscleBest = 0
    @AppStorage("gamePlatesBest") var platesBest = 0.0
    @AppStorage("gameRepBest") var repBest = 0

    var body: some View {
        List {
            Section(footer: Text("Funcionan sin internet. Tus récords se guardan en el teléfono.")) {
                NavigationLink(destination: RepPerfectGame()) {
                    ProfileRow(icon: "bolt.fill", color: .red, title: "Rep perfecta",
                               detail: repBest > 0 ? "Récord: \(repBest) reps" : nil)
                }
                NavigationLink(destination: LoadBarGame()) {
                    ProfileRow(icon: "circle.grid.2x1.fill", color: .blue, title: "Carga la barra",
                               detail: platesBest > 0 ? "Récord: \(String(format: "%.1f", platesBest)) s" : nil)
                }
                NavigationLink(destination: MuscleQuizGame()) {
                    ProfileRow(icon: "figure.stand", color: .orange, title: "¿Qué músculo trabaja?",
                               detail: muscleBest > 0 ? "Récord: \(muscleBest) seguidas" : nil)
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Minijuegos")
    }
}

/// Pantalla de reglas: sale al entrar en cada juego y con el botón «?».
struct GameIntro: View {
    let icon: String
    let goal: String
    let rules: [String]
    let onPlay: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image(systemName: icon).font(.system(size: 52)).foregroundColor(.brand)
                    .accessibilityHidden(true)
                Text(goal).font(.title3.bold()).multilineTextAlignment(.center)
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(Array(rules.enumerated()), id: \.offset) { i, rule in
                        HStack(alignment: .top, spacing: 12) {
                            Text("\(i + 1)").font(.headline).foregroundColor(.brand).frame(width: 22)
                            Text(rule).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
                .background(RoundedRectangle(cornerRadius: 14).fill(Color(.secondarySystemBackground)))
                Button(action: onPlay) {
                    Text("Jugar").font(.title2.bold()).frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.borderedProminent)
            }
            .padding()
        }
    }
}

private struct RulesButton: ToolbarContent {
    let action: () -> Void
    var body: some ToolbarContent {
        ToolbarItem(placement: .navigationBarTrailing) {
            Button(action: action) { Image(systemName: "questionmark.circle") }
                .accessibilityLabel("Cómo se juega")
        }
    }
}

// MARK: - Rep perfecta

/// La barra sube y baja: toca «¡Rep!» cuando esté en la zona verde. Cada acierto acelera y estrecha un poco la zona; hay tres vidas.
struct RepPerfectGame: View {
    @AppStorage("gameRepBest") var best = 0
    @State var intro = true
    @State var reps = 0
    @State var lives = 3
    @State var start = Date()
    @State var phase = 0.0 // punto del recorrido en `start`: así la barra no salta al cambiar la velocidad
    @State var zone: ClosedRange<Double> = 0.36...0.64
    @State var flash: Color? = nil

    let barHeight: CGFloat = 14
    var over: Bool { lives == 0 }
    var speed: Double { min(1.4, 0.55 + Double(reps) * 0.035) }

    func angle(at d: Date) -> Double { phase + d.timeIntervalSince(start) * speed * .pi }
    func position(at d: Date) -> Double { over ? 0 : (sin(angle(at: d) - .pi / 2) + 1) / 2 }

    var body: some View {
        Group {
            if intro {
                GameIntro(icon: "bolt.fill", goal: "Toca «¡Rep!» justo cuando la barra pase por la zona verde.", rules: [
                    "La barra sube y baja sola.",
                    "Cada acierto suma una rep; la zona verde cambia de sitio.",
                    "Poco a poco la barra va más rápido y la zona se hace más pequeña.",
                    "Tienes 3 vidas: pierdes una si tocas fuera de la zona verde.",
                ]) { restart() }
            } else {
                game
            }
        }
        .navigationTitle("Rep perfecta")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { RulesButton { intro = true } }
    }

    var game: some View {
        VStack(spacing: 16) {
            Text(over ? "Serie terminada: \(reps) reps" : "\(reps) reps").font(.title.bold())
            HStack(spacing: 6) {
                ForEach(0..<3, id: \.self) { i in
                    Image(systemName: i < lives ? "heart.fill" : "heart").foregroundColor(.red)
                }
                Text("Récord: \(best)").foregroundColor(.secondary).padding(.leading, 8)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(lives) vidas. Récord: \(best) reps")
            TimelineView(.animation) { ctx in
                let p = CGFloat(position(at: ctx.date))
                GeometryReader { g in
                    // La barra se mueve entre los dos bordes sin salirse; la zona usa la misma escala.
                    let travel = g.size.height - barHeight
                    ZStack(alignment: .bottom) {
                        RoundedRectangle(cornerRadius: 14).fill(Color(.tertiarySystemFill))
                        Rectangle().fill(Color.green.opacity(0.55))
                            .frame(height: travel * CGFloat(zone.upperBound - zone.lowerBound))
                            .offset(y: -(barHeight / 2 + travel * CGFloat(zone.lowerBound)))
                        Capsule().fill(flash ?? Color.brand)
                            .frame(width: g.size.width - 16, height: barHeight)
                            .offset(y: -travel * p)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                }
            }
            .frame(width: 130)
            .frame(maxHeight: 340)
            Button {
                if over { restart() } else { tap() }
            } label: {
                Text(over ? "Otra vez" : "¡Rep!").font(.title2.bold()).frame(maxWidth: .infinity, minHeight: 60)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding()
    }

    func restart() {
        intro = false
        reps = 0; lives = 3; phase = 0; start = Date(); zone = 0.36...0.64
    }

    func tap() {
        let now = Date()
        let p = position(at: now)
        phase = angle(at: now)
        start = now
        if zone.contains(p) {
            reps += 1
            if reps > best { best = reps }
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            flash = .green
            let width = max(0.12, 0.28 - Double(reps) * 0.008)
            let low = Double.random(in: 0.08...(0.92 - width))
            zone = low...(low + width)
        } else {
            lives -= 1
            flash = .red
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { flash = nil }
    }
}

// MARK: - Carga la barra

/// Se pide un peso: carga la barra de 20 kg con discos (van por parejas) lo más rápido posible.
struct LoadBarGame: View {
    @AppStorage("gamePlatesBest") var best = 0.0
    @State var intro = true
    @State var target = 60.0
    @State var plates: [Double] = []
    @State var started = Date()
    @State var result: Double? = nil
    @State var round = 0

    let options: [Double] = [25, 20, 15, 10, 5, 2.5, 1.25]
    let rounds = 5
    let maxPlates = 8 // los que caben en la barra de la pantalla
    var loaded: Double { 20 + plates.reduce(0, +) * 2 }

    func color(_ p: Double) -> Color {
        switch p {
        case 25: return .red
        case 20: return .blue
        case 15: return .yellow
        case 10: return .green
        case 5: return .white
        default: return .gray
        }
    }

    /// Dice qué falta, en discos por lado, para no tener que hacer la cuenta entera.
    var hint: String {
        if loaded == target { return "¡Clavado!" }
        let side = Fmt.num(abs(target - loaded) / 2)
        return loaded < target ? "Faltan \(side) kg por lado" : "Te pasaste \(side) kg por lado: quita un disco"
    }

    var body: some View {
        Group {
            if intro {
                GameIntro(icon: "circle.grid.2x1.fill", goal: "Pon en la barra el peso exacto que se pide, lo más rápido que puedas.", rules: [
                    "La barra vacía ya pesa 20 kg.",
                    "Cada disco que tocas se pone en los dos lados: uno de 10 suma 20 kg.",
                    "Ejemplo: para 60 kg faltan 40, o sea 20 por lado. Toca el disco de 20 y listo.",
                    "Si te pasas, quita el último disco con la flecha.",
                    "Son \(rounds) barras, de fácil a difícil. Cuenta el tiempo total.",
                ]) { restart() }
            } else {
                game
            }
        }
        .navigationTitle("Carga la barra")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { RulesButton { intro = true } }
    }

    var game: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let r = result {
                    Text("¡Listo! \(String(format: "%.1f", r)) s").font(.largeTitle.bold())
                    Text("Récord: \(String(format: "%.1f", best)) s").foregroundColor(.secondary)
                } else {
                    Text("Carga \(Fmt.num(target)) kg").font(.largeTitle.bold())
                    Text("Barra \(round + 1) de \(rounds)").foregroundColor(.secondary)
                }
                // Media barra con los discos de un lado
                HStack(spacing: 2) {
                    Rectangle().fill(Color.gray).frame(width: 44, height: 10)
                    ForEach(Array(plates.enumerated()), id: \.offset) { _, p in
                        RoundedRectangle(cornerRadius: 3).fill(color(p))
                            .overlay(RoundedRectangle(cornerRadius: 3).stroke(Color.black.opacity(0.3)))
                            .frame(width: p >= 10 ? 16 : 11, height: 40 + CGFloat(p) * 3.2)
                    }
                    Rectangle().fill(Color.gray).frame(width: 24, height: 10)
                    Spacer(minLength: 0)
                }
                .frame(height: 124)
                Text("En la barra: \(Fmt.num(loaded)) kg").font(.title3.bold())
                Text(hint)
                    .foregroundColor(loaded > target ? .red : (loaded == target ? .green : .secondary))
                if result == nil {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 10) {
                        ForEach(options, id: \.self) { p in
                            Button { add(p) } label: {
                                Text(Fmt.num(p)).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                            }
                            .buttonStyle(.bordered)
                            .tint(color(p) == .white ? .primary : color(p))
                        }
                        Button { if loaded != target, !plates.isEmpty { plates.removeLast() } } label: {
                            Image(systemName: "arrow.uturn.backward").frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.bordered)
                        .accessibilityLabel("Quitar el último disco")
                    }
                }
                Button(result == nil ? "Reiniciar" : "Otra vez") { restart() }
                    .buttonStyle(.borderedProminent)
            }
            .padding()
        }
    }

    /// De fácil a difícil: 1 disco por lado al principio, 3 al final (el de 1,25 solo en la última).
    func newTarget() {
        let count = [1, 2, 2, 3, 3][min(round, 4)]
        let pool: [Double] = round < 2 ? [20, 15, 10, 5] : (round < 4 ? [25, 20, 15, 10, 5, 2.5] : options)
        target = 20 + pool.shuffled().prefix(count).reduce(0, +) * 2
        plates = []
    }

    func restart() {
        intro = false
        round = 0; result = nil; started = Date(); newTarget()
    }

    func add(_ p: Double) {
        guard result == nil, loaded != target, plates.count < maxPlates else { return }
        plates.append(p)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        guard loaded == target else { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        if round + 1 >= rounds {
            let t = Date().timeIntervalSince(started)
            result = t
            if best == 0 || t < best { best = t }
        } else {
            let game = started
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                guard started == game else { return } // se reinició mientras tanto
                round += 1
                newTarget()
            }
        }
    }
}

// MARK: - ¿Qué músculo trabaja?

/// Sale un ejercicio de tu biblioteca: elige el músculo principal. Cuenta los aciertos seguidos.
struct MuscleQuizGame: View {
    @EnvironmentObject var store: Store
    @AppStorage("gameMuscleBest") var best = 0
    @State var intro = true
    @State var question: Exercise? = nil
    @State var options: [MuscleGroup] = []
    @State var streak = 0
    @State var picked: MuscleGroup? = nil

    var body: some View {
        Group {
            if intro {
                GameIntro(icon: "figure.stand", goal: "Mira el ejercicio y elige el músculo que más trabaja.", rules: [
                    "Sale un ejercicio de tu biblioteca con cuatro músculos.",
                    "Solo uno es el principal, aunque ayuden otros.",
                    "Cada acierto suma a tu racha. Si fallas, vuelve a cero y ves la respuesta.",
                    "No hay tiempo límite: piensa tranquilo.",
                ]) {
                    intro = false
                    if question == nil { next() }
                }
            } else {
                game
            }
        }
        .navigationTitle("¿Qué músculo trabaja?")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { RulesButton { intro = true } }
    }

    var game: some View {
        ScrollView {
            VStack(spacing: 14) {
                Text("Seguidas: \(streak)  ·  Récord: \(best)").font(.headline).foregroundColor(.secondary)
                if let q = question {
                    ExerciseThumbnail(exercise: q, size: 120)
                    Text(q.name).font(.title2.bold()).multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                        ForEach(options) { m in
                            Button { answer(m) } label: {
                                Text(m.rawValue).font(.headline).lineLimit(2).minimumScaleFactor(0.7)
                                    .frame(maxWidth: .infinity, minHeight: 50)
                            }
                            .buttonStyle(.bordered)
                            .tint(tint(m, correct: q.muscle))
                            .disabled(picked != nil)
                        }
                    }
                    if let p = picked {
                        Text(p == q.muscle ? "¡Correcto! 💪" : "Era \(q.muscle.rawValue). La racha vuelve a cero.")
                            .font(.headline)
                            .foregroundColor(p == q.muscle ? .green : .red)
                            .multilineTextAlignment(.center)
                        Button { next() } label: {
                            Text("Siguiente").font(.headline).frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.borderedProminent)
                    }
                }
            }
            .padding()
        }
    }

    func tint(_ m: MuscleGroup, correct: MuscleGroup) -> Color {
        guard let p = picked else { return .brand }
        if m == correct { return .green }
        return m == p ? .red : .gray
    }

    func next() {
        picked = nil
        let pool = store.data.exercises.filter { $0.muscle.mapKey != nil }
        guard let q = pool.randomElement() else { return }
        question = q
        let others = MuscleGroup.allCases.filter { $0 != q.muscle && $0.mapKey != nil }.shuffled().prefix(3)
        options = ([q.muscle] + others).shuffled()
    }

    func answer(_ m: MuscleGroup) {
        picked = m
        if m == question?.muscle {
            streak += 1
            if streak > best { best = streak }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } else {
            streak = 0
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
    }
}
