import SwiftUI

/// Herramientas a mano: tira en Inicio con una sugerencia del día, accesos desde el entreno y la calculadora de RPE.
enum ToolKind: Int, CaseIterable, Identifiable {
    case plates, warmup, oneRM, rpe, intervals, pace, calories, heart

    var id: Int { rawValue }
    var title: String {
        ["Discos", "Calentamiento", "1RM", "RPE", "Intervalos", "Ritmo", "Calorías", "Pulso"][rawValue]
    }
    var icon: String {
        ["circle.grid.2x1.fill", "thermometer.sun.fill", "function", "gauge", "timer", "figure.walk", "leaf.fill", "heart.fill"][rawValue]
    }
    var color: Color { [Color.blue, .orange, .purple, .red, .pink, .teal, .green, .pink][rawValue] }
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
