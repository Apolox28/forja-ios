import SwiftUI
import WebKit

// MARK: - Intensidad por músculo

extension MuscleGroup {
    /// Clave que entiende el modelo 3D (FORJA3D.bodyMap).
    var mapKey: String? {
        switch self {
        case .chest: return "chest"
        case .back: return "back"
        case .shoulders: return "shoulders"
        case .biceps: return "biceps"
        case .triceps: return "triceps"
        case .forearms: return "forearms"
        case .quads: return "quads"
        case .hamstrings: return "hamstrings"
        case .glutes: return "glutes"
        case .calves: return "calves"
        case .core: return "core"
        case .lats: return "lats"
        case .upperBack: return "upperBack"
        case .lowerBack: return "lowerBack"
        case .traps: return "traps"
        case .obliques: return "obliques"
        case .abductors: return "abductors"
        case .adductors: return "adductors"
        case .neck: return "neck"
        case .cardio, .fullBody: return nil
        }
    }

    /// Músculos que también trabajan como ayudantes (fracción del trabajo).
    var helpers: [(MuscleGroup, Double)] {
        switch self {
        case .chest: return [(.triceps, 0.5), (.shoulders, 0.4)]
        case .back: return [(.biceps, 0.5), (.forearms, 0.3), (.shoulders, 0.2)]
        case .shoulders: return [(.triceps, 0.3)]
        case .biceps: return [(.forearms, 0.4)]
        case .triceps: return [(.chest, 0.15)]
        case .quads: return [(.glutes, 0.5), (.hamstrings, 0.2), (.core, 0.2)]
        case .hamstrings: return [(.glutes, 0.5), (.back, 0.2)]
        case .glutes: return [(.hamstrings, 0.4), (.quads, 0.2)]
        case .calves: return []
        case .core: return []
        case .forearms: return []
        case .fullBody: return [(.quads, 0.5), (.glutes, 0.5), (.back, 0.5), (.shoulders, 0.4), (.core, 0.4), (.hamstrings, 0.3)]
        case .cardio: return [(.quads, 0.3), (.calves, 0.3), (.hamstrings, 0.2), (.glutes, 0.2)]
        case .lats: return [(.biceps, 0.5), (.upperBack, 0.3), (.forearms, 0.2)]
        case .upperBack: return [(.biceps, 0.4), (.lats, 0.3), (.shoulders, 0.3), (.traps, 0.2)]
        case .lowerBack: return [(.glutes, 0.4), (.hamstrings, 0.3)]
        case .traps: return [(.forearms, 0.3), (.upperBack, 0.2)]
        case .obliques: return [(.core, 0.5)]
        case .abductors: return [(.glutes, 0.4)]
        case .adductors: return [(.quads, 0.2)]
        case .neck: return []
        }
    }
}

extension Store {
    /// Intensidad (0…1) de cada músculo según las series efectivas de unos entrenamientos.
    func muscleIntensities(for workouts: [Workout]) -> [String: Double] {
        var raw: [MuscleGroup: Double] = [:]
        for w in workouts {
            for e in w.exercises {
                guard let ex = exercise(e.exerciseID) else { continue }
                let sets = Double(e.sets.filter { $0.type != .warmup }.count)
                guard sets > 0 else { continue }
                if ex.muscle.mapKey != nil { raw[ex.muscle, default: 0] += sets }
                for (helper, share) in ex.muscle.helpers {
                    raw[helper, default: 0] += sets * share
                }
            }
        }
        let maxV = raw.values.max() ?? 0
        guard maxV > 0 else { return [:] }
        var out: [String: Double] = [:]
        for (m, v) in raw {
            if let key = m.mapKey { out[key] = min(1, v / maxV) }
        }
        return out
    }
}

/// Tarjeta con el mapa muscular y la lista de músculos más trabajados.
struct MuscleMapCard: View {
    @EnvironmentObject var store: Store
    let workouts: [Workout]
    @State var selected: MuscleGroup? = nil

    var stats: [MuscleStat] { store.muscleSets(in: workouts) }
    var intensities: [String: Double] { store.muscleIntensities(for: workouts) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if intensities.isEmpty {
                Text("Aún no hay series para pintar.").foregroundColor(.secondary)
            } else {
                MuscleMapView(intensities: intensities, selected: selected?.mapKey)
                    .aspectRatio(1.5, contentMode: .fit)
                    .frame(maxWidth: .infinity)
                // Mismos colores que la figura: de naranja claro (poco) a rojo oscuro (mucho).
                HStack(spacing: 6) {
                    Text("Poco").font(.caption2).foregroundColor(.secondary)
                    LinearGradient(colors: [Color(red: 0.98, green: 0.72, blue: 0.42), Color(red: 0.72, green: 0.05, blue: 0.06)],
                                   startPoint: .leading, endPoint: .trailing)
                        .frame(height: 6)
                        .clipShape(Capsule())
                    Text("Mucho").font(.caption2).foregroundColor(.secondary)
                }
                Text(selected == nil ? "Toca un músculo para verlo en verde en la figura." : "En verde: \(selected!.rawValue). Tócalo otra vez para quitarlo.")
                    .font(.caption2).foregroundColor(.secondary)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 6)], alignment: .leading, spacing: 6) {
                    ForEach(stats.prefix(10)) { s in
                        let on = selected == s.muscle
                        Button { selected = on ? nil : s.muscle } label: {
                            Text("\(s.muscle.rawValue) · \(s.sets)")
                                .font(.caption.weight(.semibold))
                                .lineLimit(1)
                                .padding(.horizontal, 10).padding(.vertical, 5)
                                .background(Capsule().fill(on ? Color.green.opacity(0.8) : Color.brand.opacity(0.14)))
                                .foregroundColor(on ? .white : .brand)
                        }
                        .buttonStyle(.borderless)
                    }
                }
            }
        }
        .padding(.vertical, 6)
    }
}

/// Etiquetas en varias líneas.
struct FlowChips: View {
    let items: [String]

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 6)], alignment: .leading, spacing: 6) {
            ForEach(items, id: \.self) { t in
                Text(t)
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Capsule().fill(Color.brand.opacity(0.14)))
                    .foregroundColor(.brand)
                    .lineLimit(1)
            }
        }
    }
}

/// Lo que hiciste de un músculo en unos entrenamientos: cada ejercicio con sus series.
struct MuscleWorkDetail: View {
    @EnvironmentObject var store: Store
    let muscle: MuscleGroup
    let workouts: [Workout]
    var title = ""

    var body: some View {
        let rows = workouts.sorted { $0.start > $1.start }.flatMap { w in
            w.exercises.compactMap { e -> (w: Workout, e: WorkoutExercise, ex: Exercise)? in
                guard let ex = store.exercise(e.exerciseID), ex.muscle == muscle else { return nil }
                return (w, e, ex)
            }
        }
        let sets = rows.reduce(0) { $0 + $1.e.sets.filter { $0.type != .warmup }.count }
        List {
            Section {
                HStack {
                    StatTile(title: "Series", value: "\(sets)")
                    StatTile(title: "Ejercicios", value: "\(Set(rows.map { $0.ex.id }).count)")
                    StatTile(title: "Volumen", value: "\(Fmt.int(rows.reduce(0) { $0 + $1.e.sets.reduce(0) { $0 + $1.volume } })) \(store.unit)")
                }
                Text(sets < 10 ? "Menos de 10 series a la semana: para crecer, apunta a 10–20 por músculo."
                     : sets <= 20 ? "Entre 10 y 20 series: buen rango para ganar músculo." : "Más de 20 series: vigila la recuperación.")
                    .font(.caption).foregroundColor(.secondary)
            }
            Section(header: Text("Ejercicios")) {
                if rows.isEmpty { Text("Nada de \(muscle.rawValue) en este periodo.").foregroundColor(.secondary) }
                ForEach(Array(rows.enumerated()), id: \.offset) { _, r in
                    NavigationLink(destination: ExerciseDetailView(exerciseID: r.ex.id)) {
                        VStack(alignment: .leading, spacing: 3) {
                            HStack {
                                Text(r.ex.name).font(.subheadline.bold())
                                Spacer()
                                Text(Fmt.shortDate(r.w.start)).font(.caption).foregroundColor(.secondary)
                            }
                            Text(r.e.sets.filter { $0.type != .warmup }.map { s in
                                s.weight > 0 ? "\(Fmt.num(s.weight))×\(s.reps)" : (s.reps > 0 ? "\(s.reps) reps" : Fmt.clock(TimeInterval(s.seconds)))
                            }.joined(separator: " · "))
                            .font(.caption).foregroundColor(.secondary)
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("\(muscle.rawValue)\(title.isEmpty ? "" : " · " + title)")
        .navigationBarTitleDisplayMode(.inline)
    }
}
