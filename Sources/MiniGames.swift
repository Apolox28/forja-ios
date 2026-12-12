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

// MARK: - Rep perfecta

/// La barra sube y baja: toca «¡Rep!» cuando esté en la zona verde. Cada acierto acelera y estrecha la zona; un fallo termina la serie.
struct RepPerfectGame: View {
    @AppStorage("gameRepBest") var best = 0
    @State var reps = 0
    @State var start = Date()
    @State var zone: ClosedRange<Double> = 0.55...0.75
    @State var over = false
    @State var playing = false
    @State var flash: Color? = nil

    var speed: Double { 1.1 + Double(reps) * 0.12 } // ciclos por segundo de ida y vuelta (× π)

    func position(at d: Date) -> Double {
        guard playing else { return 0 }
        return (sin(d.timeIntervalSince(start) * speed * .pi - .pi / 2) + 1) / 2
    }

    var body: some View {
        VStack(spacing: 20) {
            Text(over ? "¡Fallo! Serie de \(reps) reps" : (playing ? "\(reps) reps" : "Toca «¡Rep!» con la barra en la zona verde"))
                .font(.title2.bold())
                .multilineTextAlignment(.center)
            Text("Récord: \(best) reps").foregroundColor(.secondary)
            TimelineView(.animation) { ctx in
                let p = position(at: ctx.date)
                GeometryReader { g in
                    let h = g.size.height
                    ZStack(alignment: .bottom) {
                        RoundedRectangle(cornerRadius: 14).fill(Color(.tertiarySystemFill))
                        Rectangle().fill(Color.green.opacity(0.55))
                            .frame(height: h * (zone.upperBound - zone.lowerBound))
                            .offset(y: -h * zone.lowerBound)
                        Capsule().fill(flash ?? Color.brand)
                            .frame(width: g.size.width * 0.9, height: 14)
                            .offset(y: -h * p + 7)
                    }
                }
            }
            .frame(width: 110, height: 320)
            Button {
                if !playing || over { restart(); return }
                tap()
            } label: {
                Text(!playing || over ? "Empezar" : "¡Rep!")
                    .font(.title2.bold())
                    .frame(maxWidth: .infinity, minHeight: 60)
            }
            .buttonStyle(.borderedProminent)
            .padding(.horizontal)
        }
        .padding()
        .navigationTitle("Rep perfecta")
        .navigationBarTitleDisplayMode(.inline)
    }

    func restart() {
        reps = 0; over = false; playing = true; start = Date(); zone = 0.55...0.75
    }

    func tap() {
        let p = position(at: Date())
        if zone.contains(p) {
            reps += 1
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            flash = .green
            // Zona nueva, más estrecha cada vez (mínimo 6 % del recorrido).
            let width = max(0.06, 0.2 - Double(reps) * 0.012)
            let low = Double.random(in: 0.1...(0.9 - width))
            zone = low...(low + width)
        } else {
            over = true
            flash = .red
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            if reps > best { best = reps }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { flash = nil }
    }
}

// MARK: - Carga la barra

/// Se pide un peso: carga la barra de 20 kg con discos (van por parejas) lo más rápido posible.
struct LoadBarGame: View {
    @AppStorage("gamePlatesBest") var best = 0.0
    @State var target = 60.0
    @State var plates: [Double] = []
    @State var started: Date? = nil
    @State var result: Double? = nil
    @State var round = 0
    @State var total = 0.0

    let options: [Double] = [25, 20, 15, 10, 5, 2.5, 1.25]
    let rounds = 5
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

    var body: some View {
        VStack(spacing: 18) {
            if let r = result {
                Text("¡Listo! \(String(format: "%.1f", r)) s para \(rounds) barras").font(.title2.bold())
                Text(best > 0 ? "Récord: \(String(format: "%.1f", best)) s" : "").foregroundColor(.secondary)
            } else {
                Text("Carga \(Fmt.num(target)) kg").font(.largeTitle.bold())
                Text("Barra de 20 kg · barra \(round + 1) de \(rounds)").foregroundColor(.secondary)
            }
            // Media barra con los discos de un lado
            HStack(spacing: 2) {
                Rectangle().fill(Color.gray).frame(width: 60, height: 10)
                ForEach(Array(plates.enumerated()), id: \.offset) { _, p in
                    RoundedRectangle(cornerRadius: 3).fill(color(p))
                        .overlay(RoundedRectangle(cornerRadius: 3).stroke(Color.black.opacity(0.3)))
                        .frame(width: p >= 10 ? 16 : 11, height: 40 + CGFloat(p) * 3.2)
                }
                Rectangle().fill(Color.gray).frame(width: 24, height: 10)
                Spacer()
            }
            .frame(height: 130)
            Text("En la barra: \(Fmt.num(loaded)) kg")
                .font(.title3.bold())
                .foregroundColor(loaded > target ? .red : (loaded == target ? .green : .primary))
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 10) {
                ForEach(options, id: \.self) { p in
                    Button { add(p) } label: {
                        Text(Fmt.num(p)).font(.headline).frame(maxWidth: .infinity, minHeight: 50)
                    }
                    .buttonStyle(.bordered)
                    .tint(color(p) == .white ? .primary : color(p))
                }
                Button { if !plates.isEmpty { plates.removeLast() } } label: {
                    Image(systemName: "arrow.uturn.backward").frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.bordered)
            }
            Button(result == nil && started != nil ? "Reiniciar" : "Empezar") { restart() }
                .buttonStyle(.borderedProminent)
        }
        .padding()
        .navigationTitle("Carga la barra")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if started == nil { newTarget() } }
    }

    func newTarget() {
        target = 20 + Double(Int.random(in: 4...72)) * 2.5 // 30–200 kg en pasos de 2,5
        plates = []
    }

    func restart() {
        round = 0; result = nil; started = Date(); newTarget()
    }

    func add(_ p: Double) {
        guard result == nil else { return }
        if started == nil { started = Date() }
        plates.append(p)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        if loaded == target {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            round += 1
            if round >= rounds, let s = started {
                let t = Date().timeIntervalSince(s)
                result = t
                if best == 0 || t < best { best = t }
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { newTarget() }
            }
        }
    }
}

// MARK: - ¿Qué músculo trabaja?

/// Sale un ejercicio de tu biblioteca: elige el músculo principal. Cuenta los aciertos seguidos.
struct MuscleQuizGame: View {
    @EnvironmentObject var store: Store
    @AppStorage("gameMuscleBest") var best = 0
    @State var question: Exercise? = nil
    @State var options: [MuscleGroup] = []
    @State var streak = 0
    @State var picked: MuscleGroup? = nil

    var body: some View {
        VStack(spacing: 16) {
            Text("Seguidas: \(streak)  ·  Récord: \(best)").font(.headline).foregroundColor(.secondary)
            if let q = question {
                ExerciseThumbnail(exercise: q, size: 120)
                Text(q.name).font(.title2.bold()).multilineTextAlignment(.center)
                Text("¿Qué músculo trabaja sobre todo?").foregroundColor(.secondary)
                ForEach(options) { m in
                    Button { answer(m) } label: {
                        Text(m.rawValue).font(.headline).frame(maxWidth: .infinity, minHeight: 50)
                    }
                    .buttonStyle(.bordered)
                    .tint(tint(m, correct: q.muscle))
                    .disabled(picked != nil)
                }
                if let p = picked {
                    Text(p == q.muscle ? "¡Correcto! 💪" : "Era \(q.muscle.rawValue). Racha a cero.")
                        .font(.headline)
                        .foregroundColor(p == q.muscle ? .green : .red)
                }
            }
        }
        .padding()
        .navigationTitle("¿Qué músculo trabaja?")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if question == nil { next() } }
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
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.1) { next() }
    }
}
