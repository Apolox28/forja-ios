import SwiftUI

/// Herramientas a mano: tira en Inicio con una sugerencia del día, accesos desde el entreno y la calculadora de RPE.
enum ToolKind: Int, CaseIterable, Identifiable {
    case plates, warmup, oneRM, rpe, intervals, pace, calories, heart, strength, progression, tempo

    var id: Int { rawValue }
    var title: String {
        ["Discos", "Calentamiento", "1RM", "RPE", "Intervalos", "Ritmo", "Calorías", "Pulso", "Nivel", "Progresión", "Tempo"][rawValue]
    }
    var icon: String {
        ["circle.grid.2x1.fill", "thermometer.sun.fill", "function", "gauge", "timer", "figure.walk", "leaf.fill", "heart.fill", "trophy.fill", "chart.line.uptrend.xyaxis", "metronome"][rawValue]
    }
    var color: Color { [Color.blue, .orange, .purple, .red, .pink, .teal, .green, .pink, .yellow, .indigo, .mint][rawValue] }
    /// Incentivo: por qué usarla hoy.
    var tip: String {
        [
            "¿Cuántos discos pongo? Escribe el peso y te dice qué poner en cada lado.",
            "Calienta como los pros: te da las series de aproximación para tu peso de trabajo.",
            "Descubre tu fuerza máxima sin jugarte la espalda: calcula tu 1RM con una serie.",
            "Entrena por sensaciones: con el RPE sabes qué peso usar hoy para cada serie.",
            "¿Poco tiempo? Un Tabata de 4 minutos y sudas como en una hora.",
            "¿A qué ritmo tienes que ir para bajar de 25 min en 5 km? Calcúlalo aquí.",
            "Calcula tus calorías y macros para ganar músculo o perder grasa.",
            "Entrena el corazón en la zona correcta: calcula tus zonas de pulso.",
            "¿Eres fuerte de verdad? Tus puntos DOTS y tu nivel en sentadilla, banca y muerto.",
            "Arma tu plan de subida de peso semana a semana, con descargas incluidas.",
            "Controla el tempo y sabe cuánto tiempo bajo tensión le das al músculo.",
        ][rawValue]
    }

    @ViewBuilder
    func view(weight: Double = 0) -> some View {
        switch self {
        case .plates: PlateCalculatorView(target: weight)
        case .warmup: WarmupCalculatorView(working: weight)
        case .oneRM: OneRMCalculatorView(weight: weight)
        case .rpe: RPECalculatorView(weight: weight)
        case .intervals: IntervalTimerView()
        case .pace: PaceToolView()
        case .calories: CaloriesToolView()
        case .heart: HeartZonesToolView()
        case .strength: StrengthLevelToolView()
        case .progression: ProgressionToolView()
        case .tempo: TempoToolView()
        }
    }

    /// Hoy toca esta (cambia cada día).
    static var ofTheDay: ToolKind {
        let day = Calendar.current.ordinality(of: .day, in: .era, for: Date()) ?? 0
        return allCases[day % allCases.count]
    }
}

/// En Inicio: sugerencia del día y accesos directos a las herramientas.
struct ToolsStrip: View {
    var body: some View {
        let today = ToolKind.ofTheDay
        VStack(alignment: .leading, spacing: 10) {
            NavigationLink(destination: today.view()) {
                HStack(spacing: 12) {
                    Image(systemName: today.icon)
                        .font(.title3)
                        .foregroundColor(.white)
                        .frame(width: 40, height: 40)
                        .background(RoundedRectangle(cornerRadius: 10).fill(today.color))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Herramienta del día · \(today.title)").font(.subheadline.bold())
                        Text(today.tip).font(.caption).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(ToolKind.allCases) { t in
                        NavigationLink(destination: t.view()) {
                            VStack(spacing: 4) {
                                Image(systemName: t.icon)
                                    .foregroundColor(.white)
                                    .frame(width: 40, height: 40)
                                    .background(Circle().fill(t.color))
                                Text(t.title).font(.caption2).foregroundColor(.primary)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                    NavigationLink(destination: ToolsView()) {
                        VStack(spacing: 4) {
                            Image(systemName: "ellipsis")
                                .frame(width: 40, height: 40)
                                .background(Circle().fill(Color(.tertiarySystemFill)))
                            Text("Todas").font(.caption2).foregroundColor(.primary)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

/// Peso, repeticiones y RPE de una serie → 1RM estimado y peso para cada serie de hoy.
struct RPECalculatorView: View {
    @EnvironmentObject var store: Store
    @State var weight: Double = 0
    @State var reps: Double = 5
    @State var rpe: Double = 8
    @State var targetRPE: Double = 8

    /// Epley con repeticiones en reserva (RIR = 10 − RPE): las que te quedaban cuentan como hechas.
    static func e1RM(weight: Double, reps: Double, rpe: Double) -> Double {
        weight * (1 + (reps + (10 - rpe)) / 30)
    }

    static func load(e1RM: Double, reps: Int, rpe: Double) -> Double {
        e1RM / (1 + (Double(reps) + (10 - rpe)) / 30)
    }

    var body: some View {
        let est = RPECalculatorView.e1RM(weight: weight, reps: reps, rpe: rpe)
        let step = store.data.settings.unit == .kg ? 2.5 : 5
        List {
            Section(header: Text("Tu serie"), footer: Text("RPE 10 = no podías hacer ni una más; RPE 8 = te quedaban 2.")) {
                HStack { Text("Peso"); Spacer(); NumberField("0", value: $weight).frame(width: 90); Text(store.unit) }
                Stepper("Repeticiones: \(Int(reps))", value: $reps, in: 1...20)
                Stepper("RPE: \(Fmt.num(rpe))", value: $rpe, in: 6...10, step: 0.5)
            }
            if weight > 0 {
                Section(header: Text("1RM estimado")) {
                    Text("\(Fmt.num((est / step).rounded() * step)) \(store.unit)").font(.title2.bold())
                }
                Section(header: Text("Peso para hoy")) {
                    Stepper("A RPE \(Fmt.num(targetRPE))", value: $targetRPE, in: 6...10, step: 0.5)
                    ForEach([1, 2, 3, 4, 5, 6, 8, 10, 12], id: \.self) { r in
                        HStack {
                            Text("\(r) reps")
                            Spacer()
                            Text("\(Fmt.num((RPECalculatorView.load(e1RM: est, reps: r, rpe: targetRPE) / step).rounded() * step)) \(store.unit)")
                                .font(.body.monospacedDigit().bold())
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Calculadora de RPE")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Fuerza relativa: puntos DOTS (los de powerlifting) y cuántas veces tu peso corporal mueves en cada básico.
struct StrengthLevelToolView: View {
    @EnvironmentObject var store: Store
    @State var body_: Double = 0
    @State var squat: Double = 0
    @State var bench: Double = 0
    @State var dead: Double = 0
    @State var female = false

    /// Coeficientes oficiales DOTS (peso en kg).
    static func dots(total: Double, bodyKg: Double, female: Bool) -> Double {
        let c: [Double] = female
            ? [-57.96288, 13.6175032, -0.1126655495, 0.0005158568, -0.0000010706]
            : [-307.75076, 24.0900756, -0.1918759221, 0.0007391293, -0.000001093]
        let b = min(max(bodyKg, 40), female ? 150 : 210)
        let den = c[0] + c[1] * b + c[2] * b * b + c[3] * pow(b, 3) + c[4] * pow(b, 4)
        return den > 0 ? total * 500 / den : 0
    }

    func level(_ ratio: Double, _ marks: [Double]) -> String {
        let names = ["Principiante", "Novato", "Intermedio", "Avanzado", "Élite"]
        return names[marks.filter { ratio >= $0 }.count]
    }

    var body: some View {
        let toKg = store.data.settings.unit == .kg ? 1 : 1 / 2.20462
        let total = squat + bench + dead
        let score = StrengthLevelToolView.dots(total: total * toKg, bodyKg: body_ * toKg, female: female)
        // Ratios aproximados (peso levantado ÷ peso corporal) de tablas de nivel habituales; las mujeres ~70 %.
        let k = female ? 0.7 : 1.0
        List {
            Section(header: Text("Tus datos"), footer: Text("Usa tu 1RM real o estimado (calculadora de 1RM).")) {
                Picker("Sexo", selection: $female) { Text("Hombre").tag(false); Text("Mujer").tag(true) }
                    .pickerStyle(.segmented)
                row("Peso corporal", $body_)
                row("Sentadilla", $squat)
                row("Press banca", $bench)
                row("Peso muerto", $dead)
            }
            if body_ > 0, total > 0 {
                Section(header: Text("Puntos DOTS")) {
                    HStack {
                        Text(Fmt.num((score * 10).rounded() / 10)).font(.largeTitle.bold()).foregroundColor(.brand)
                        Spacer()
                        Text(score >= 450 ? "Élite 🏆" : score >= 350 ? "Avanzado 💪" : score >= 250 ? "Intermedio" : "En camino 🚀")
                            .font(.headline)
                    }
                    Text("Total \(Fmt.num(total)) \(store.unit). Compara tu fuerza con cualquiera, pese lo que pese.")
                        .font(.caption).foregroundColor(.secondary)
                }
                Section(header: Text("Nivel por ejercicio")) {
                    ratioRow("Sentadilla", squat, [0.75, 1.25, 1.5, 2.25].map { $0 * k })
                    ratioRow("Press banca", bench, [0.5, 0.75, 1.25, 1.75].map { $0 * k })
                    ratioRow("Peso muerto", dead, [1, 1.5, 2, 2.75].map { $0 * k })
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Nivel de fuerza")
        .navigationBarTitleDisplayMode(.inline)
    }

    func row(_ title: String, _ v: Binding<Double>) -> some View {
        HStack { Text(title); Spacer(); NumberField("0", value: v).frame(width: 90); Text(store.unit) }
    }

    @ViewBuilder
    func ratioRow(_ title: String, _ lift: Double, _ marks: [Double]) -> some View {
        if lift > 0 {
            let r = lift / body_
            HStack {
                Text(title)
                Spacer()
                Text("×\(Fmt.num((r * 100).rounded() / 100))").font(.body.monospacedDigit().bold())
                Text(level(r, marks)).font(.caption).foregroundColor(.secondary).frame(width: 90, alignment: .trailing)
            }
        }
    }
}

/// Plan de progresión lineal: cuánto subir cada semana, con descarga cada 4.
struct ProgressionToolView: View {
    @EnvironmentObject var store: Store
    @State var start: Double = 0
    @State var increment: Double = 2.5
    @State var weeks = 8
    @State var deload = true

    var body: some View {
        let step = store.data.settings.unit == .kg ? 2.5 : 5
        List {
            Section(header: Text("Plan"), footer: Text("Sube poco y seguido: +2,5 kg/semana en básicos es un ritmo que se aguanta meses.")) {
                HStack { Text("Peso actual"); Spacer(); NumberField("0", value: $start).frame(width: 90); Text(store.unit) }
                Stepper("Subir \(Fmt.num(increment)) \(store.unit)/semana", value: $increment, in: 0.5...20, step: 0.5)
                Stepper("Semanas: \(weeks)", value: $weeks, in: 2...24)
                Toggle("Descarga cada 4.ª semana (−10 %)", isOn: $deload)
            }
            if start > 0 {
                Section(header: Text("Semana a semana")) {
                    ForEach(1...weeks, id: \.self) { w in
                        let base = start + increment * Double(w - 1 - (deload ? (w - 1) / 4 : 0))
                        let isDeload = deload && w % 4 == 0
                        let kg = ((isDeload ? base * 0.9 : base) / step).rounded() * step
                        HStack {
                            Text("Semana \(w)")
                            if isDeload { Text("descarga").font(.caption.bold()).foregroundColor(.orange) }
                            Spacer()
                            Text("\(Fmt.num(kg)) \(store.unit)").font(.body.monospacedDigit().bold())
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Progresión")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Tempo (bajada-pausa-subida-pausa) → tiempo bajo tensión por serie.
struct TempoToolView: View {
    @State var phases = [3, 1, 1, 0]
    @State var reps = 10
    let names = ["Bajada (excéntrica)", "Pausa abajo", "Subida (concéntrica)", "Pausa arriba"]

    var body: some View {
        let tut = phases.reduce(0, +) * reps
        List {
            Section(header: Text("Tempo \(phases.map(String.init).joined(separator: "-"))")) {
                ForEach(0..<4) { i in
                    Stepper("\(names[i]): \(phases[i]) s", value: $phases[i], in: 0...10)
                }
                Stepper("Repeticiones: \(reps)", value: $reps, in: 1...30)
            }
            Section(header: Text("Tiempo bajo tensión")) {
                Text("\(tut) s por serie").font(.title2.bold()).foregroundColor(.brand)
                Text(tut < 20 ? "Zona de fuerza: pocas reps, mucho peso."
                     : tut <= 70 ? "Zona de hipertrofia (≈ 20–70 s): buen estímulo para crecer."
                     : "Zona de resistencia: baja un poco el tempo o las reps si buscas músculo.")
                    .font(.callout).foregroundColor(.secondary)
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Tempo y TUT")
        .navigationBarTitleDisplayMode(.inline)
    }
}
