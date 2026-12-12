import SwiftUI

struct ExercisesView: View {
    @EnvironmentObject var store: Store
    @State var search = ""
    @State var showNew = false
    @State var equipment: Equipment? = nil
    @State var noSelection: [UUID] = []

    var body: some View {
        NavigationView {
            ExerciseBrowser(mode: .library, selected: $noSelection, search: $search, equipment: $equipment)
                .searchable(text: $search, prompt: "Buscar ejercicio")
                .navigationTitle("Ejercicios")
                .toolbar {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button {
                            showNew = true
                        } label: {
                            Image(systemName: "plus")
                        }
                    }
                }
                .sheet(isPresented: $showNew) {
                    NewExerciseView()
                        .environmentObject(store)
                }
                .activeWorkoutBanner()
        }
        .navigationViewStyle(.stack)
    }
}

/// Resultados de «Buscar ejercicio» (Entrenar e Inicio): abre la ficha con técnica, historial y progreso.
struct ExerciseSearchSection: View {
    @EnvironmentObject var store: Store
    let query: String

    var body: some View {
        let q = KnowledgeBase.normalize(query.trimmingCharacters(in: .whitespaces))
        if !q.isEmpty {
            let hits = store.data.exercises
                .filter { KnowledgeBase.normalize($0.name + " " + $0.muscle.rawValue + " " + $0.equipment.rawValue).contains(q) }
                .sorted(by: ExerciseSeed.popularFirst)
            Section(header: Text("Ejercicios (\(hits.count))")) {
                if hits.isEmpty { Text("No hay ejercicios con ese nombre.").foregroundColor(.secondary) }
                ForEach(hits.prefix(40)) { ex in
                    NavigationLink(destination: ExerciseDetailView(exerciseID: ex.id)) {
                        HStack(spacing: 12) {
                            ExerciseThumbnail(exercise: ex, size: 40)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(ex.name).lineLimit(1)
                                Text("\(ex.muscle.rawValue) · \(ex.equipment.rawValue)").font(.caption).foregroundColor(.secondary)
                            }
                        }
                    }
                }
            }
        }
    }
}

enum ChartMetric: String, CaseIterable, Identifiable {
    case oneRM = "1RM est."
    case weight = "Peso máx."
    case volume = "Volumen"
    case reps = "Reps máx."
    var id: String { rawValue }
}

struct ExerciseDetailView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let exerciseID: UUID
    /// Dentro de un entreno (ficha del ejercicio): solo récords, progreso e historial.
    var inWorkout = false
    @State var metric: ChartMetric = .oneRM
    @State var editing = false
    @State var confirmDelete = false

    var exercise: Exercise? { store.exercise(exerciseID) }
    var history: [ExerciseHistoryItem] { store.history(for: exerciseID) }
    var allSets: [WorkoutSet] { history.flatMap { $0.entry.sets }.filter { $0.type != .warmup } }

    func value(_ e: WorkoutExercise) -> Double {
        switch metric {
        case .oneRM: return e.bestE1RM
        case .weight: return e.maxWeight
        case .volume: return e.sets.reduce(0) { $0 + $1.volume }
        case .reps: return Double(e.maxReps)
        }
    }

    /// Para los rangos típicos: lo mejor hecho con al menos esas reps y lo que da tu 1RM (Epley al revés, redondeado a 2,5).
    var repRecords: [(reps: Int, best: Double, estimate: Double)] {
        let orm = allSets.map { $0.estimated1RM }.max() ?? 0
        guard orm > 0 else { return [] }
        return [1, 3, 5, 8, 10, 12, 15].map { r in
            let best = allSets.filter { $0.reps >= r }.map { $0.weight }.max() ?? 0
            let est = r == 1 ? orm : orm / (1 + Double(r) / 30)
            return (r, best, (est / 2.5).rounded(.down) * 2.5)
        }
    }

    var isUsedInRoutines: Bool {
        store.data.routines.contains { r in r.exercises.contains { $0.exerciseID == exerciseID } }
    }

    var body: some View {
        List {
            if let ex = exercise {
                if !inWorkout { ExerciseHowToSections(exercise: ex) }

                Section(header: Text("Récords personales")) {
                    HStack {
                        StatTile(title: "1RM estimado", value: "\(Fmt.num((allSets.map { $0.estimated1RM }.max() ?? 0).rounded())) \(store.unit)")
                        StatTile(title: "Peso máximo", value: "\(Fmt.num(allSets.map { $0.weight }.max() ?? 0)) \(store.unit)")
                    }
                    HStack {
                        StatTile(title: "Mejor serie (vol.)", value: bestSetText)
                        StatTile(title: "Reps máximas", value: "\(allSets.map { $0.reps }.max() ?? 0)")
                    }
                    HStack {
                        StatTile(title: "Veces realizado", value: "\(history.count)")
                        StatTile(title: "Volumen total", value: "\(Fmt.int(allSets.reduce(0) { $0 + $1.volume })) \(store.unit)")
                    }
                }

                if history.count >= 2 {
                    Section(header: Text("Progreso")) {
                        Picker("Métrica", selection: $metric) {
                            ForEach(ChartMetric.allCases) { m in Text(m.rawValue).tag(m) }
                        }
                        .pickerStyle(.segmented)
                        let pts = history.reversed().suffix(25).map { (date: $0.workout.start, value: value($0.entry)) }
                        let unit = metric == .reps ? "reps" : store.unit
                        ProgressSummary(points: pts, unit: unit)
                        NumberedLineChart(points: pts, unit: unit)
                        ForEach(Array(pts.suffix(8).enumerated().reversed()), id: \.offset) { k, p in
                            let all = Array(pts.suffix(8)), prev = k > 0 ? all[k - 1].value : nil
                            HStack {
                                Text(Fmt.shortDate(p.date)).font(.subheadline).foregroundColor(.secondary)
                                Spacer()
                                Text("\(Fmt.num((p.value * 10).rounded() / 10)) \(unit)").font(.subheadline.bold().monospacedDigit())
                                if let prev = prev {
                                    let d = p.value - prev
                                    Text(abs(d) < 0.05 ? "=" : (d > 0 ? "▲ +" : "▼ ") + Fmt.num((d * 10).rounded() / 10))
                                        .font(.caption.bold().monospacedDigit())
                                        .foregroundColor(abs(d) < 0.05 ? .secondary : (d > 0 ? .green : .orange))
                                        .frame(width: 64, alignment: .trailing)
                                } else {
                                    Text("").frame(width: 64)
                                }
                            }
                        }
                    }
                }

                if ex.kind == .weightReps && !repRecords.isEmpty {
                    Section(header: Text("Qué peso usar según las reps"),
                            footer: Text("«Tu mejor»: el máximo que has hecho con al menos esas reps. «Hoy podrías»: estimado con tu 1RM, útil para elegir el peso de cada serie.")) {
                        HStack {
                            Text("Reps").frame(width: 50, alignment: .leading)
                            Spacer()
                            Text("Tu mejor").frame(width: 90, alignment: .trailing)
                            Text("Hoy podrías").frame(width: 100, alignment: .trailing)
                        }
                        .font(.caption.bold()).foregroundColor(.secondary)
                        ForEach(repRecords, id: \.reps) { r in
                            HStack {
                                Text("\(r.reps)").font(.subheadline.bold()).frame(width: 50, alignment: .leading)
                                Spacer()
                                Text(r.best > 0 ? "\(Fmt.num(r.best)) \(store.unit)" : "—").font(.subheadline.monospacedDigit()).frame(width: 90, alignment: .trailing)
                                Text("\(Fmt.num(r.estimate)) \(store.unit)").font(.subheadline.bold().monospacedDigit()).foregroundColor(.brand).frame(width: 100, alignment: .trailing)
                            }
                        }
                    }
                }

                Section(header: Text("Historial")) {
                    if history.isEmpty {
                        Text("Todavía no has hecho este ejercicio.").foregroundColor(.secondary)
                    }
                    ForEach(history) { item in
                        NavigationLink(destination: WorkoutDetailView(workoutID: item.workout.id)) {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(item.workout.name).font(.subheadline.bold())
                                    Spacer()
                                    Text(Fmt.shortDate(item.workout.start)).font(.caption).foregroundColor(.secondary)
                                }
                                Text(item.entry.sets.map { setText($0, kind: ex.kind) }.joined(separator: "  ·  "))
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                    }
                }

                if ex.isCustom && !inWorkout {
                    Section {
                        Button {
                            editing = true
                        } label: {
                            Label("Editar ejercicio", systemImage: "pencil")
                        }
                        Button(role: .destructive) {
                            confirmDelete = true
                        } label: {
                            Label("Eliminar ejercicio", systemImage: "trash")
                        }
                        .disabled(!history.isEmpty || isUsedInRoutines)
                        if !history.isEmpty || isUsedInRoutines {
                            Text("No se puede eliminar porque se usa en tu historial o en rutinas.")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                }
            } else {
                Text("Ejercicio eliminado").foregroundColor(.secondary)
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(exercise?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $editing) {
            if let ex = exercise {
                EditExerciseView(exercise: ex)
                    .environmentObject(store)
            }
        }
        .confirmationDialog("¿Eliminar este ejercicio?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Eliminar", role: .destructive) {
                store.data.exercises.removeAll { $0.id == exerciseID }
                dismiss()
            }
            Button("Cancelar", role: .cancel) {}
        }
    }

    var bestSetText: String {
        guard let best = allSets.max(by: { $0.volume < $1.volume }), best.volume > 0 else { return "—" }
        return "\(Fmt.num(best.weight)) × \(best.reps)"
    }

    func setText(_ s: WorkoutSet, kind: ExerciseKind) -> String {
        switch kind {
        case .weightReps: return "\(Fmt.num(s.weight))×\(s.reps)" + (s.seconds > 0 ? " · \(Fmt.clock(TimeInterval(s.seconds)))" : "")
        case .repsOnly: return "\(s.reps)" + (s.seconds > 0 ? " · \(Fmt.clock(TimeInterval(s.seconds)))" : "")
        case .duration: return Fmt.clock(TimeInterval(s.seconds))
        case .distanceTime: return "\(Fmt.num(s.distance)) km"
        }
    }
}

struct EditExerciseView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @State var exercise: Exercise

    init(exercise: Exercise) {
        _exercise = State(initialValue: exercise)
    }

    var body: some View {
        NavigationView {
            Form {
                TextField("Nombre", text: $exercise.name)
                Picker("Músculo principal", selection: $exercise.muscle) {
                    ForEach(MuscleGroup.allCases) { m in Text(m.rawValue).tag(m) }
                }
                Picker("Equipamiento", selection: $exercise.equipment) {
                    ForEach(Equipment.allCases) { e in Text(e.rawValue).tag(e) }
                }
                Picker("Tipo de registro", selection: $exercise.kind) {
                    ForEach(ExerciseKind.allCases) { k in Text(k.rawValue).tag(k) }
                }
            }
            .navigationTitle("Editar ejercicio")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        if let i = store.data.exercises.firstIndex(where: { $0.id == exercise.id }) {
                            store.data.exercises[i] = exercise
                        }
                        dismiss()
                    }
                    .disabled(exercise.name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

/// Primera vez, ahora, mejor marca y cuánto has cambiado, en números.
struct ProgressSummary: View {
    let points: [(date: Date, value: Double)]
    let unit: String

    var body: some View {
        let first = points.first?.value ?? 0, last = points.last?.value ?? 0
        let best = points.map(\.value).max() ?? 0
        let pct = first > 0 ? (last - first) / first * 100 : 0
        HStack {
            StatTile(title: "Al empezar", value: "\(Fmt.num((first * 10).rounded() / 10)) \(unit)")
            StatTile(title: "Ahora", value: "\(Fmt.num((last * 10).rounded() / 10)) \(unit)")
            StatTile(title: "Mejor", value: "\(Fmt.num((best * 10).rounded() / 10)) \(unit)")
        }
        Text(abs(pct) < 0.5 ? "Te mantienes igual que al principio."
             : (pct > 0 ? "Has subido un \(Int(pct.rounded())) % desde el \(Fmt.shortDate(points[0].date)) 💪"
                : "Has bajado un \(Int((-pct).rounded())) % desde el \(Fmt.shortDate(points[0].date))."))
            .font(.subheadline.bold())
            .foregroundColor(pct > 0.5 ? .green : (pct < -0.5 ? .orange : .secondary))
    }
}

/// Línea con su escala (mín. y máx.), el valor de cada punto y las fechas de los extremos.
struct NumberedLineChart: View {
    let points: [(date: Date, value: Double)]
    let unit: String

    var body: some View {
        let vals = points.map(\.value)
        let lo = vals.min() ?? 0, hi = vals.max() ?? 1
        VStack(spacing: 4) {
            HStack(alignment: .top, spacing: 6) {
                VStack {
                    Text(Fmt.num((hi * 10).rounded() / 10)).font(.caption2.monospacedDigit())
                    Spacer()
                    Text(Fmt.num((lo * 10).rounded() / 10)).font(.caption2.monospacedDigit())
                }
                .foregroundColor(.secondary)
                .frame(height: 170)
                GeometryReader { g in
                    let pt = { (i: Int) -> CGPoint in
                        let x = vals.count <= 1 ? g.size.width / 2 : g.size.width * CGFloat(i) / CGFloat(vals.count - 1)
                        let n = hi == lo ? 0.5 : (vals[i] - lo) / (hi - lo)
                        return CGPoint(x: x, y: g.size.height - CGFloat(n) * (g.size.height - 30) - 8)
                    }
                    ZStack {
                        ForEach(0..<3) { k in
                            Path { p in let y = g.size.height * CGFloat(k) / 2; p.move(to: CGPoint(x: 0, y: y)); p.addLine(to: CGPoint(x: g.size.width, y: y)) }
                                .stroke(Color.secondary.opacity(0.15), style: StrokeStyle(lineWidth: 1, dash: [3]))
                        }
                        Path { p in for i in vals.indices { i == 0 ? p.move(to: pt(i)) : p.addLine(to: pt(i)) } }
                            .stroke(Color.brand, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                        ForEach(vals.indices, id: \.self) { i in
                            Circle().fill(vals[i] == hi ? Color.yellow : Color.brand).frame(width: 7, height: 7).position(pt(i))
                            // Número en cada punto si caben; si no, solo en primero, último y mejor.
                            if vals.count <= 8 || i == 0 || i == vals.count - 1 || vals[i] == hi {
                                Text(Fmt.num((vals[i] * 10).rounded() / 10))
                                    .font(.system(size: 10, weight: .bold).monospacedDigit())
                                    .position(x: min(max(pt(i).x, 14), g.size.width - 14), y: pt(i).y - 13)
                            }
                        }
                    }
                }
                .frame(height: 170)
            }
            HStack {
                Text(points.first.map { Fmt.shortDate($0.date) } ?? "")
                Spacer()
                Text("\(unit) por sesión").foregroundColor(.secondary)
                Spacer()
                Text(points.last.map { Fmt.shortDate($0.date) } ?? "")
            }
            .font(.caption2)
            .foregroundColor(.secondary)
        }
        .padding(.vertical, 6)
    }
}
