import SwiftUI
import UIKit
import AudioToolbox

struct ActiveWorkoutView: View {
    @EnvironmentObject var store: Store
    @State var showPicker = false
    @State var reordering = false
    @State var undo: UndoSnapshot? = nil
    @State var confirmFinish = false
    @State var confirmDiscard = false
    @State var nothingDoneAlert = false
    @State var recordName: String? = nil
    @State var recordToken = 0

    /// Muestra unos segundos el aviso de récord (con el perrito celebrando si está activado).
    func celebrate(_ name: String) {
        recordToken += 1
        let token = recordToken
        withAnimation(.spring()) { recordName = name }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4.5) {
            if recordToken == token { withAnimation(.easeOut) { recordName = nil } }
        }
    }

    @StateObject var draft = WorkoutDraft()

    /// Se edita el borrador y se pasa al Store al dejar de tocar (o cuando alguien lo necesita ya).
    var workout: Binding<Workout> {
        Binding(
            get: {
                if let d = draft.workout, d.id == store.data.activeWorkout?.id { return d }
                return store.data.activeWorkout ?? Workout(name: "")
            },
            set: { newValue in
                guard store.data.activeWorkout?.id == newValue.id else { return }
                draft.workout = newValue
                if NumberField.isFlushing { store.data.activeWorkout = newValue } else { scheduleSync() }
            }
        )
    }

    func scheduleSync() {
        draft.pendingSync?.cancel()
        let item = DispatchWorkItem { [draft, store] in
            if let d = draft.workout, store.data.activeWorkout?.id == d.id { store.syncActive(d) }
        }
        draft.pendingSync = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5, execute: item)
    }

    func syncNow() {
        draft.pendingSync?.cancel()
        if let d = draft.workout, store.data.activeWorkout?.id == d.id, store.data.activeWorkout != d { store.syncActive(d) }
    }

    var body: some View {
        NavigationView {
            List {
                Section {
                    DraftTextField("Nombre del entrenamiento", text: workout.name)
                        .font(.title3.weight(.semibold))
                    HStack {
                        TimelineView(.periodic(from: Date(), by: 1)) { ctx in
                            StatTile(title: "Duración",
                                     value: Fmt.clock(ctx.date.timeIntervalSince(workout.wrappedValue.start)))
                        }
                        StatTile(title: "Volumen", value: "\(Fmt.int(workout.wrappedValue.volume)) \(store.unit)")
                        StatTile(title: "Series", value: "\(workout.wrappedValue.setCount)")
                    }
                    DraftTextField("Notas del entrenamiento", text: workout.notes)
                        .font(.subheadline)
                }

                if workout.wrappedValue.exercises.isEmpty {
                    Section {
                        VStack(spacing: 8) {
                            Image(systemName: "figure.walk")
                                .font(.largeTitle)
                                .foregroundColor(.secondary)
                            Text("Empieza añadiendo un ejercicio")
                                .foregroundColor(.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 20)
                    }
                }

                ForEach(workout.exercises) { $entry in
                    ExerciseSection(entry: $entry,
                                    snapshot: entry,
                                    isActive: true,
                                    siblings: workout.wrappedValue.exercises,
                                    onAction: { action in
                                        if case .reorder = action { reordering = true; return }
                                        let before = workout.wrappedValue.exercises
                                    withAnimation {
                                        workout.wrappedValue.exercises.apply(action, to: entry.id)
                                        if let text = action.undoText { undo = UndoSnapshot(text: text, exercises: before) }
                                    }
                                    },
                                    onSetCompleted: { seconds in store.startRest(seconds) },
                                    onRecord: { name in celebrate(name) })
                        .equatable()
                }
                RedundancyNote(exerciseIDs: workout.wrappedValue.exercises.map { $0.exerciseID }).equatable()

                Section {
                    Button {
                        showPicker = true
                    } label: {
                        Label("Añadir ejercicio", systemImage: "plus.circle.fill")
                            .font(.headline)
                    }
                    Button(role: .destructive) {
                        confirmDiscard = true
                    } label: {
                        Label("Descartar entrenamiento", systemImage: "trash")
                    }
                    .confirmationDialog("¿Descartar este entrenamiento?",
                                        isPresented: $confirmDiscard,
                                        titleVisibility: .visible) {
                        Button("Descartar", role: .destructive) { store.discardWorkout() }
                        Button("Cancelar", role: .cancel) {}
                    } message: {
                        Text("Se perderán todas las series registradas.")
                    }
                }
            }
            .listStyle(.insetGrouped)
            .overlay(alignment: .top) {
                if let name = recordName {
                    RecordToast(exercise: name)
                        .padding(.horizontal, 16)
                        .padding(.top, 8)
                        .transition(.move(edge: .top).combined(with: .opacity))
                        .onTapGesture { withAnimation { recordName = nil } }
                }
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 0) {
                    UndoBar(undo: $undo) { workout.wrappedValue.exercises = $0 }
                    RestTimerBar(rest: store.rest)
                }
            }
            .navigationTitle("Entrenamiento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button {
                        hideKeyboard()
                        store.showActiveWorkout = false
                    } label: {
                        Image(systemName: "chevron.down")
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Terminar") {
                        NumberField.flush()
                        hideKeyboard()
                        confirmFinish = true
                    }
                    .font(.headline)
                }
                ToolbarItemGroup(placement: .keyboard) {
                    KeyboardButtons()
                }
            }
            .confirmationDialog("¿Terminar el entrenamiento?",
                                isPresented: $confirmFinish,
                                titleVisibility: .visible) {
                Button("Terminar y guardar") {
                    NumberField.flush()
                    if !store.finishWorkout() {
                        nothingDoneAlert = true
                    }
                }
                Button("Cancelar", role: .cancel) {}
            } message: {
                Text("Solo se guardarán las series marcadas como completadas.")
            }
            .sheet(isPresented: $reordering) {
                ReorderExercisesSheet(exercises: workout.exercises).environmentObject(store)
            }
            .sheet(isPresented: $showPicker) {
                ExercisePickerView { ids in
                    workout.wrappedValue.exercises.append(contentsOf: ids.map { store.makeEntry(for: $0) })
                }
                .environmentObject(store)
            }
        }
        .navigationViewStyle(.stack)
        .onReceive(NotificationCenter.default.publisher(for: NumberField.commitAll)) { _ in if NumberField.isFlushing { syncNow() } }
        .onDisappear { syncNow() }
        .alert("No hay series completadas", isPresented: $nothingDoneAlert) {
            Button("Entendido", role: .cancel) {}
        } message: {
            Text("Marca al menos una serie con ✓ para guardar el entrenamiento, o descártalo.")
        }
    }
}

// MARK: - Sección de ejercicio (usada en entrenamiento y en editor de rutinas)

/// Solo se redibuja cuando cambia su ejercicio: con muchos ejercicios, marcar una serie rehacía toda la lista.
struct ExerciseSection: View, Equatable {
    @EnvironmentObject var store: Store
    @Binding var entry: WorkoutExercise
    /// Copia del ejercicio al crear la vista (el binding siempre da el valor de ahora y no sirve para comparar).
    let snapshot: WorkoutExercise
    let isActive: Bool
    var siblings: [WorkoutExercise] = []
    var onAction: (ExerciseAction) -> Void
    var onSetCompleted: (Int) -> Void = { _ in }
    var onRecord: (String) -> Void = { _ in }
    @State var showInfo = false
    @State var tool: ToolKind? = nil
    @State var replacing = false
    @State var inserting = false

    static func == (a: ExerciseSection, b: ExerciseSection) -> Bool {
        a.snapshot == b.snapshot && a.isActive == b.isActive && a.siblings.count == b.siblings.count
            && zip(a.siblings, b.siblings).allSatisfy { $0.id == $1.id && $0.exerciseID == $1.exerciseID && $0.supersetID == $1.supersetID }
    }

    var exercise: Exercise? { store.exercise(entry.exerciseID) }
    var kind: ExerciseKind { exercise?.kind ?? .weightReps }
    var previous: [WorkoutSet] { store.previousSets(for: entry.exerciseID) }

    /// Mejor marca guardada antes de este entrenamiento (0 si nunca se hizo: la primera vez no cuenta como récord).
    var recordToBeat: RecordBests { store.bests(for: entry.exerciseID) }

    var body: some View {
        Section(header: header) {
            // También en las rutinas: la nota queda guardada para la próxima vez.
            DraftTextField("Notas del ejercicio", text: $entry.notes)
                .font(.subheadline)
            columnHeader
            let prev = previous, record = recordToBeat
            ForEach($entry.sets) { $set in
                SetEditorRow(set: $set,
                             label: label(for: set),
                             kind: kind,
                             previous: entry.sets.firstIndex(where: { $0.id == set.id }).flatMap { $0 < prev.count ? prev[$0] : nil },
                             unit: store.unit,
                             showCheck: isActive,
                             recordToBeat: record,
                             onCompleted: { onSetCompleted(entry.restSeconds) },
                             onRecord: { onRecord(exercise?.name ?? "") })
                    .swipeActions(edge: .trailing) {
                        Button(role: .destructive) { NumberField.flush(); onAction(.removeSet(set.id)) } label: {
                            Label("Quitar", systemImage: "trash")
                        }
                    }
                    .swipeActions(edge: .leading) {
                        Button { duplicate(set.id) } label: { Label("Duplicar", systemImage: "plus.square.on.square") }
                            .tint(.blue)
                        Button { copyDown(from: set.id) } label: { Label("Igualar", systemImage: "arrow.down.to.line") }
                            .tint(.orange)
                    }
            }
            quickBar
        }
    }

    var position: Int { siblings.firstIndex { $0.id == entry.id } ?? 0 }

    /// Lo que más se usa, siempre a la vista: añadir serie, cambiar de ejercicio y moverlo.
    var quickBar: some View {
        HStack(spacing: 8) {
            chip("Serie", "plus") { withAnimation { addSet() } }
            // Quitar la última serie a la vista (además de deslizarla), con «Deshacer».
            arrow("minus", "Quitar última serie", off: entry.sets.isEmpty) {
                if let last = entry.sets.last { onAction(.removeSet(last.id)) }
            }
            chip("Cambiar", "arrow.triangle.2.circlepath") { replacing = true }
            Spacer(minLength: 0)
            if siblings.count > 1 {
                arrow("chevron.up", "Subir ejercicio", off: position == 0) { onAction(.move(-1)) }
                arrow("chevron.down", "Bajar ejercicio", off: position >= siblings.count - 1) { onAction(.move(1)) }
            }
        }
        .sheet(isPresented: $inserting) {
            ExercisePickerView { ids in onAction(.insertAfter(ids.map { store.makeEntry(for: $0) })) }
                .environmentObject(store)
        }
    }

    func chip(_ title: String, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.subheadline.weight(.semibold))
                .foregroundColor(.brand)
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(Capsule().fill(Color.brand.opacity(0.14)))
        }
        .buttonStyle(.borderless)
    }

    func arrow(_ icon: String, _ title: String, off: Bool, action: @escaping () -> Void) -> some View {
        Button {
            NumberField.flush()
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            Image(systemName: icon)
                .font(.subheadline.bold())
                .foregroundColor(off ? Color(.quaternaryLabel) : .primary)
                .frame(width: 40, height: 36)
                .background(Capsule().fill(Color(.tertiarySystemFill)))
        }
        .buttonStyle(.borderless)
        .disabled(off)
        .accessibilityLabel(title)
    }

    /// Una serie igual, justo debajo.
    func duplicate(_ id: UUID) {
        NumberField.flush()
        guard let i = entry.sets.firstIndex(where: { $0.id == id }) else { return }
        var s = entry.sets[i]
        s.id = UUID()
        s.done = false
        withAnimation { entry.sets.insert(s, at: i + 1) }
    }

    /// Copia el peso y las repeticiones de esta serie a las que quedan por hacer debajo.
    func copyDown(from id: UUID) {
        NumberField.flush()
        var sets = entry.sets
        guard let i = sets.firstIndex(where: { $0.id == id }) else { return }
        for j in sets.indices where j > i && !sets[j].done {
            sets[j].weight = sets[i].weight
            sets[j].reps = sets[i].reps
            sets[j].seconds = sets[i].seconds
            sets[j].distance = sets[i].distance
        }
        entry.sets = sets
    }

    var others: [WorkoutExercise] { siblings.filter { $0.id != entry.id } }

    var header: some View {
        HStack {
            if let g = entry.supersetID {
                RoundedRectangle(cornerRadius: 2)
                    .fill(supersetColor(g))
                    .frame(width: 4, height: 30)
            }
            if let ex = exercise {
                Button {
                    showInfo = true
                } label: {
                    ExerciseThumbnail(exercise: ex, size: 36)
                }
                .buttonStyle(.borderless)
            }
            VStack(alignment: .leading, spacing: 1) {
                Button {
                    showInfo = true
                } label: {
                    Text(exercise?.name ?? "Ejercicio eliminado")
                        .font(.headline)
                        .foregroundColor(.brand)
                        .multilineTextAlignment(.leading)
                }
                .buttonStyle(.borderless)
                .sheet(isPresented: $showInfo) {
                    if let ex = exercise {
                        ExerciseInfoSheet(exercise: ex)
                            .environmentObject(store)
                    }
                }
                .sheet(item: $tool) { t in
                    // Herramienta con el peso de este ejercicio ya puesto (el de hoy o el de la última vez).
                    let w = entry.sets.last(where: { $0.weight > 0 })?.weight ?? previous.first(where: { $0.weight > 0 })?.weight ?? 0
                    NavigationView {
                        t.view(weight: w)
                            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Cerrar") { tool = nil } } }
                    }
                    .environmentObject(store)
                }
                .sheet(isPresented: $replacing) {
                    ReplaceExerciseSheet(current: exercise, used: Set(siblings.map { $0.exerciseID })) { id in
                        NumberField.flush()
                        onAction(.replace(id, rest: store.restFor(id)))
                    }
                    .environmentObject(store)
                }
                if let g = entry.supersetID {
                    Text("Superserie")
                        .font(.caption2.bold())
                        .foregroundColor(supersetColor(g))
                }
            }
            Spacer()
            RestTimeButton(seconds: entry.restSeconds) { s in
                entry.restSeconds = s
                store.rememberRest(s, for: entry.exerciseID)
            }
            Menu {
                Button { showInfo = true } label: { Label("Ver animación", systemImage: "play.circle") }
                Button { replacing = true } label: { Label("Cambiar de ejercicio", systemImage: "arrow.triangle.2.circlepath") }
                Button { inserting = true } label: { Label("Añadir ejercicio debajo", systemImage: "text.insert") }
                if !others.isEmpty {
                    Menu("Superserie con…") {
                        ForEach(others) { o in
                            Button(store.exerciseName(o.exerciseID)) { onAction(.supersetWith(o.id)) }
                        }
                    }
                }
                if entry.supersetID != nil {
                    Button("Quitar de la superserie") { onAction(.leaveSuperset) }
                }
                Button { onAction(.reorder) } label: { Label("Ordenar ejercicios", systemImage: "arrow.up.arrow.down") }
                if kind == .weightReps {
                    Section {
                        ForEach([ToolKind.plates, .warmup, .rpe, .oneRM]) { t in
                            Button { tool = t } label: { Label(t.title, systemImage: t.icon) }
                        }
                    }
                }
                Button(role: .destructive) { NumberField.flush(); onAction(.remove) } label: {
                    Label("Quitar ejercicio", systemImage: "trash")
                }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.title3)
                    .foregroundColor(.secondary)
                    .padding(.leading, 6)
            }
        }
        .textCase(nil)
    }

    var columnHeader: some View {
        HStack(spacing: 8) {
            Text("SERIE").frame(width: 30)
            Text("ANTERIOR").frame(maxWidth: .infinity)
            switch kind {
            case .weightReps:
                Text(store.unit.uppercased()).frame(width: 64)
                Text("REPS").frame(width: 52)
            case .repsOnly:
                Text("REPS").frame(width: 64)
            case .duration:
                Text("SEG").frame(width: 64)
            case .distanceTime:
                Text("KM").frame(width: 56)
                Text("SEG").frame(width: 60)
            }
            if isActive {
                Image(systemName: "checkmark").frame(width: 30)
            }
        }
        .font(.caption2.bold())
        .foregroundColor(.secondary)
    }

    func label(for set: WorkoutSet) -> String {
        if set.type != .normal { return set.type.letter }
        var n = 0
        for s in entry.sets {
            if s.type != .warmup { n += 1 }
            if s.id == set.id { break }
        }
        return "\(n)"
    }

    func previousSet(for set: WorkoutSet) -> WorkoutSet? {
        guard let idx = entry.sets.firstIndex(where: { $0.id == set.id }) else { return nil }
        let prev = previous
        return idx < prev.count ? prev[idx] : nil
    }

    func addSet() {
        NumberField.flush() // la serie nueva copia los valores de la anterior
        var s = WorkoutSet()
        if let last = entry.sets.last {
            s.weight = last.weight
            s.reps = last.reps
            s.seconds = last.seconds
            s.distance = last.distance
        }
        entry.sets.append(s)
    }
}

struct SetEditorRow: View {
    @Binding var set: WorkoutSet
    let label: String
    let kind: ExerciseKind
    let previous: WorkoutSet?
    let unit: String
    let showCheck: Bool
    var recordToBeat = RecordBests()
    var onCompleted: () -> Void = {}
    var onRecord: () -> Void = {}
    /// Temporizador de la serie isométrica (plancha…): se para con ■ y marca la serie.
    @State private var timerStart: Date? = nil

    var isRecord: Bool { self.set.done && recordToBeat.isBeaten(by: self.set, kind: kind) }

    var body: some View {
        HStack(spacing: 8) {
            Menu {
                Section {
                    ForEach(SetType.allCases) { t in
                        Button(t.title) { set.type = t }
                    }
                }
                Menu("RPE: \(set.rpe > 0 ? Fmt.num(set.rpe) : "—")") {
                    Button("Sin RPE") { set.rpe = 0 }
                    ForEach([6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0], id: \.self) { v in
                        Button("RPE \(Fmt.num(v))") { set.rpe = v }
                    }
                }
            } label: {
                VStack(spacing: 0) {
                    Text(label)
                        .font(.subheadline.bold())
                        .foregroundColor(set.type.color)
                    if set.rpe > 0 {
                        Text("@\(Fmt.num(set.rpe))")
                            .font(.system(size: 8).bold())
                            .foregroundColor(.secondary)
                    }
                }
                .frame(width: 30, height: 30)
                .background(Color(.tertiarySystemFill))
                .cornerRadius(6)
            }
            Text(previousText)
                .font(.caption)
                .foregroundColor(.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity)
            fields
            if showCheck {
                Button(action: toggle) {
                    if isRecord {
                        RecordMedal()
                    } else {
                        Image(systemName: set.done ? "checkmark.circle.fill" : "circle")
                            .font(.title2)
                            .foregroundColor(set.done ? .green : .secondary)
                            .frame(width: 30)
                    }
                }
                .buttonStyle(.borderless)
            }
        }
        .listRowBackground(isRecord ? AnyView(RecordGlow())
                           : AnyView(set.done ? Color.green.opacity(0.15) : Color(.secondarySystemGroupedBackground)))
    }

    @ViewBuilder
    var fields: some View {
        switch kind {
        case .weightReps:
            NumberField(hint.map { Fmt.num($0.weight) } ?? "0", value: $set.weight, deferred: true)
                .frame(width: 64)
            NumberField(hint.map { "\($0.reps)" } ?? "0", value: $set.reps.asDouble, allowsDecimal: false, deferred: true)
                .frame(width: 52)
        case .repsOnly:
            NumberField(hint.map { "\($0.reps)" } ?? "0", value: $set.reps.asDouble, allowsDecimal: false, deferred: true)
                .frame(width: 64)
        case .duration:
            if let start = timerStart {
                // Cuenta en vivo; vibra al llegar al tiempo de la vez anterior (o de la rutina).
                TimelineView(.periodic(from: start, by: 1)) { ctx in
                    let s = Int(ctx.date.timeIntervalSince(start))
                    let goal = hint?.seconds ?? 0
                    Text(Fmt.clock(TimeInterval(s)))
                        .font(.body.monospacedDigit().bold())
                        .foregroundColor(goal > 0 && s >= goal ? .green : .brand)
                        .frame(width: 64)
                        .onChange(of: goal > 0 && s >= goal) { reached in
                            if reached { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
                        }
                }
            } else {
                NumberField(hint.map { "\($0.seconds)" } ?? "0", value: $set.seconds.asDouble, allowsDecimal: false, deferred: true)
                    .frame(width: 64)
            }
            if showCheck && !set.done {
                Button {
                    if let start = timerStart {
                        set.seconds = max(1, Int(Date().timeIntervalSince(start)))
                        timerStart = nil
                        toggle()
                    } else {
                        NumberField.flush()
                        hideKeyboard()
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        timerStart = Date()
                    }
                } label: {
                    Image(systemName: timerStart == nil ? "play.circle.fill" : "stop.circle.fill")
                        .font(.title2)
                        .foregroundColor(timerStart == nil ? .brand : .red)
                }
                .buttonStyle(.borderless)
            }
        case .distanceTime:
            NumberField(hint.map { Fmt.num($0.distance) } ?? "0", value: $set.distance, deferred: true)
                .frame(width: 56)
            NumberField(hint.map { "\($0.seconds)" } ?? "0", value: $set.seconds.asDouble, allowsDecimal: false, deferred: true)
                .frame(width: 60)
        }
    }

    /// Lo que se ve en gris y se acepta al marcar: lo de la última vez o, si no hay historial, el objetivo de la rutina.
    var hint: WorkoutSet? {
        if let p = previous { return p }
        guard let t = set.target else { return nil }
        var s = WorkoutSet()
        s.weight = t.weight; s.reps = t.reps; s.seconds = t.seconds; s.distance = t.distance
        return s
    }

    var previousText: String {
        guard let p = previous else { return "—" }
        switch kind {
        case .weightReps: return "\(Fmt.num(p.weight)) \(unit) × \(p.reps)" + (p.seconds > 0 ? " · \(Fmt.clock(TimeInterval(p.seconds)))" : "")
        case .repsOnly: return "\(p.reps) reps" + (p.seconds > 0 ? " · \(Fmt.clock(TimeInterval(p.seconds)))" : "")
        case .duration: return Fmt.clock(TimeInterval(p.seconds))
        case .distanceTime: return "\(Fmt.num(p.distance)) km · \(Fmt.clock(TimeInterval(p.seconds)))"
        }
    }

    func toggle() {
        if !set.done, let p = hint {
            if set.weight == 0 { set.weight = p.weight }
            if set.reps == 0 { set.reps = p.reps }
            if set.seconds == 0 { set.seconds = p.seconds }
            if set.distance == 0 { set.distance = p.distance }
        }
        NumberField.flush()
        withAnimation(.spring()) { set.done.toggle() }
        if set.done {
            hideKeyboard()
            if isRecord {
                AudioServicesPlaySystemSound(1025) // fanfarria del sistema
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                onRecord()
            } else {
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            }
            onCompleted()
        }
    }
}

// MARK: - Temporizador de descanso

struct RestTimerBar: View {
    @ObservedObject var rest: RestState

    var body: some View {
        ZStack {
            if let end = rest.end {
                // Una vez por segundo (antes a 60-120 por segundo: gastaba y trababa la lista).
                TimelineView(.periodic(from: end.addingTimeInterval(-7200), by: 1)) { ctx in
                    RestTimerContent(end: end, now: ctx.date)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            } else if let message = rest.doneMessage {
                HStack(spacing: 12) {
                    Image(systemName: "bolt.fill").font(.title3).foregroundColor(.brand)
                    Text(message)
                        .font(.subheadline.weight(.semibold))
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(.regularMaterial))
                .padding(.horizontal, 12)
                .padding(.bottom, 6)
                .onTapGesture { withAnimation { rest.doneMessage = nil } }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.45, dampingFraction: 0.85), value: rest.end != nil)
    }
}

struct RestTimerContent: View {
    @EnvironmentObject var store: Store
    let end: Date
    let now: Date

    var remaining: Double { max(0, end.timeIntervalSince(now)) }
    var total: Double { Double(max(store.restTotal, 1)) }
    var progress: Double { min(1, max(0, remaining / total)) }

    var body: some View {
        HStack(spacing: 16) {
            ZStack {
                Circle()
                    .stroke(Color.brand.opacity(0.18), lineWidth: 6)
                Circle()
                    .trim(from: 0, to: progress)
                    .stroke(AngularGradient(gradient: Gradient(colors: [Color.brand.opacity(0.7), Color.brand]),
                                            center: .center),
                            style: StrokeStyle(lineWidth: 6, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Image(systemName: "timer")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundColor(.brand)
            }
            .frame(width: 48, height: 48)

            VStack(alignment: .leading, spacing: 0) {
                Text("Descanso")
                    .font(.caption)
                    .foregroundColor(.secondary)
                Text(Fmt.clock(remaining.rounded(.up)))
                    .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
            }

            Spacer(minLength: 4)

            HStack(spacing: 8) {
                RestPill(title: "−15") { store.adjustRest(-15) }
                RestPill(title: "+15") { store.adjustRest(15) }
                Button {
                    withAnimation(.easeInOut(duration: 0.25)) { store.skipRest() }
                } label: {
                    Image(systemName: "forward.end.fill")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(.white)
                        .frame(width: 42, height: 42)
                        .background(Circle().fill(Color.brand))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: 22, style: .continuous)
                .fill(.regularMaterial)
        )
        .padding(.horizontal, 12)
        .padding(.bottom, 6)
        .onChange(of: remaining <= 0) { finished in
            if finished {
                withAnimation(.easeInOut(duration: 0.3)) { store.endRest() }
            }
        }
    }
}

struct RestPill: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .semibold, design: .rounded))
                .foregroundColor(.primary)
                .frame(width: 46, height: 42)
                .background(Capsule().fill(Color(.tertiarySystemFill)))
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Resumen al terminar

struct WorkoutSummaryView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let workout: Workout
    @State private var ratings: [String: Double] = [:]

    func saveRatings() {
        guard let i = store.data.workouts.firstIndex(where: { $0.id == workout.id }) else { return }
        let answered = ratings.filter { $0.value > 0 }
        store.data.workouts[i].ratings = answered.isEmpty ? nil : answered
    }

    var prs: [WorkoutExercise] {
        workout.exercises.filter { store.isPR($0, in: workout) }
    }

    var body: some View {
        NavigationView {
            List {
                Section {
                    VStack(spacing: 10) {
                        Image(systemName: "checkmark.seal.fill")
                            .font(.system(size: 54))
                            .foregroundColor(.brand)
                        Text("¡Buen trabajo!")
                            .font(.title.bold())
                        Text("Has completado tu entrenamiento nº \(store.data.workouts.count)")
                            .font(.subheadline)
                            .foregroundColor(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                    HStack {
                        StatTile(title: "Duración", value: Fmt.duration(workout.duration))
                        StatTile(title: "Volumen", value: "\(Fmt.int(workout.volume)) \(store.unit)")
                        StatTile(title: "Series", value: "\(workout.setCount)")
                    }
                }
                Section(header: Text("¿Cómo te fue? (opcional)")) {
                    ForEach(WorkoutRating.questions, id: \.key) { q in
                        HStack {
                            Text(LocalizedStringKey(q.title)).font(.subheadline)
                            Spacer()
                            StarRating(value: Binding(
                                get: { ratings[q.key] ?? 0 },
                                set: { ratings[q.key] = $0; saveRatings() }))
                        }
                    }
                }
                .onAppear { ratings = workout.ratings ?? [:] }
                if !prs.isEmpty && DogLook.isShown {
                    Section {
                        DogSceneView(behavior: "celebrate")
                            .frame(height: 230)
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                    }
                }
                if !prs.isEmpty {
                    Section(header: Text("Récords personales")) {
                        ForEach(prs) { e in
                            HStack {
                                Image(systemName: "trophy.fill").foregroundColor(.yellow)
                                Text(store.exerciseName(e.exerciseID))
                                Spacer()
                                Text("1RM ≈ \(Fmt.num(e.bestE1RM.rounded())) \(store.unit)")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                    }
                }
                Section(header: Text("Ejercicios")) {
                    ForEach(workout.exercises) { e in
                        HStack {
                            Text(store.exerciseName(e.exerciseID))
                            Spacer()
                            Text("\(e.sets.count) series").foregroundColor(.secondary)
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Resumen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Cerrar") { dismiss() }
                }
            }
        }
    }
}

// MARK: - Récord personal

private let gold = LinearGradient(colors: [Color(red: 1, green: 0.88, blue: 0.4), Color(red: 0.93, green: 0.66, blue: 0.13)],
                                  startPoint: .top, endPoint: .bottom)

/// Medalla de oro que sustituye al check: entra girando, rebota y suelta un destello.
struct RecordMedal: View {
    @State private var shown = false
    @State private var burst = false

    var body: some View {
        ZStack {
            Circle()
                .stroke(Color.yellow.opacity(burst ? 0 : 0.8), lineWidth: 3)
                .scaleEffect(burst ? 1.9 : 0.6)
            Image(systemName: "rosette")
                .font(.title2)
                .foregroundStyle(gold)
                .shadow(color: .orange.opacity(0.6), radius: 3)
                .scaleEffect(shown ? 1 : 0.1)
                .rotationEffect(.degrees(shown ? 0 : -200))
        }
        .frame(width: 30, height: 30)
        .onAppear {
            withAnimation(.spring(response: 0.45, dampingFraction: 0.5)) { shown = true }
            withAnimation(.easeOut(duration: 0.7).delay(0.15)) { burst = true }
        }
        .accessibilityLabel("Récord personal")
    }
}

/// Fondo dorado de toda la serie, con un brillo que la recorre una vez.
struct RecordGlow: View {
    @State private var sweep = false

    var body: some View {
        GeometryReader { g in
            ZStack {
                gold.opacity(0.45)
                LinearGradient(colors: [.clear, .white.opacity(0.55), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: g.size.width * 0.35)
                    .offset(x: sweep ? g.size.width * 1.2 : -g.size.width * 0.6)
            }
            .clipped()
        }
        .onAppear { withAnimation(.easeInOut(duration: 0.9).delay(0.2)) { sweep = true } }
    }
}

/// Aviso de récord personal: el perrito saltando con su medalla y el nombre del ejercicio.
struct RecordToast: View {
    let exercise: String

    var body: some View {
        HStack(spacing: 12) {
            if DogLook.isShown {
                DogSceneView(behavior: "celebrate")
                    .frame(width: 96, height: 96)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            } else {
                Image(systemName: "rosette")
                    .font(.system(size: 40))
                    .foregroundColor(.yellow)
                    .frame(width: 64, height: 64)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("¡Récord personal!").font(.headline)
                Text(exercise).font(.subheadline).foregroundColor(.secondary).lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .padding(10)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .shadow(color: .black.opacity(0.25), radius: 10, y: 4)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Ordenar ejercicios

/// Menú ⋯ → «Ordenar ejercicios»: la lista entera para arrastrar cada ejercicio a su sitio.
struct ReorderExercisesSheet: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @Binding var exercises: [WorkoutExercise]

    var body: some View {
        NavigationView {
            List {
                ForEach(exercises) { e in
                    HStack(spacing: 10) {
                        if let ss = e.supersetID {
                            Circle().fill(supersetColor(ss)).frame(width: 8, height: 8)
                        }
                        Text(store.exerciseName(e.exerciseID))
                        Spacer()
                        Text("\(e.sets.count) series")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
                .onMove { exercises.move(fromOffsets: $0, toOffset: $1) }
            }
            .environment(\.editMode, .constant(.active))
            .navigationTitle("Ordenar ejercicios")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } }
            }
        }
    }
}

// MARK: - Cambiar de ejercicio

/// Elegir otro ejercicio: primero los parecidos (mismo movimiento y músculo); al buscar, todos.
struct ReplaceExerciseSheet: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let current: Exercise?
    let used: Set<UUID>
    let onPick: (UUID) -> Void
    @State var search = ""
    @State var equipment: Equipment? = nil
    @State var showAll = false

    var items: [Exercise] {
        let q = KnowledgeBase.normalize(search.trimmingCharacters(in: .whitespaces))
        let list = store.data.exercises.filter { !used.contains($0.id) && (equipment == nil || $0.equipment == equipment) }
        if !q.isEmpty {
            return list.filter { KnowledgeBase.normalize($0.name + " " + $0.muscle.rawValue).contains(q) }.sorted(by: ExerciseSeed.popularFirst)
        }
        guard let c = current, !showAll else { return list.sorted(by: ExerciseSeed.popularFirst) }
        let pattern = ExerciseSeed.pattern(for: c)
        let same = list.filter { $0.muscle == c.muscle }.sorted(by: ExerciseSeed.popularFirst)
        return same.filter { ExerciseSeed.pattern(for: $0) == pattern } + same.filter { ExerciseSeed.pattern(for: $0) != pattern }
    }

    var body: some View {
        NavigationView {
            let found = items
            List {
                Section {
                    EquipmentFilterBar(equipment: $equipment)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                    if current != nil {
                        Picker("Mostrar", selection: $showAll) {
                            Text("Parecidos").tag(false)
                            Text("Todos").tag(true)
                        }
                        .pickerStyle(.segmented)
                    }
                }
                Section(header: Text("\(found.count) ejercicios"),
                        footer: Text("Toca uno para cambiarlo. Mantenlo presionado para ver su animación.")) {
                    if found.isEmpty { Text("No hay ejercicios así.").foregroundColor(.secondary) }
                    ForEach(found) { ex in
                        PickableExerciseRow(exercise: ex, selected: false) {
                            onPick(ex.id)
                            dismiss()
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Buscar ejercicio")
            .navigationTitle("Cambiar \(current?.name ?? "ejercicio")")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
            }
        }
        .navigationViewStyle(.stack)
    }
}
