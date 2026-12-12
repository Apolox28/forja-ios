import SwiftUI
import UIKit

func hideKeyboard() {
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
}

extension Binding where Value == Int {
    var asDouble: Binding<Double> {
        Binding<Double>(
            get: { Double(self.wrappedValue) },
            set: { newValue in
                let clamped = Swift.min(Swift.max(newValue, 0), 1_000_000)
                self.wrappedValue = Int(clamped)
            }
        )
    }
}

/// Campo numérico que actualiza el valor mientras se escribe (acepta coma o punto).
struct NumberField: View {
    let placeholder: String
    @Binding var value: Double
    let allowsDecimal: Bool
    /// En el entrenamiento: guarda al dejar de escribir (no en cada tecla), para no redibujar toda la app.
    let deferred: Bool
    @State var text: String = ""
    @State private var pending: DispatchWorkItem?
    @State private var dirty = false
    @FocusState private var focused: Bool

    /// Botones − y + del teclado: cambian el campo en el que se está escribiendo.
    static let step = Notification.Name("ForjaStepNumberField")

    /// Pide a los campos diferidos que guarden ya lo escrito (antes de marcar una serie o terminar).
    static let commitAll = Notification.Name("ForjaCommitNumberFields")
    /// `toStore`: además el entreno pasa su borrador al Store (al terminar, descartar o salir de la app).
    static func flush(toStore: Bool = false) {
        isFlushing = toStore
        NotificationCenter.default.post(name: commitAll, object: nil)
        isFlushing = false
    }
    static var isFlushing = false

    init(_ placeholder: String, value: Binding<Double>, allowsDecimal: Bool = true, deferred: Bool = false) {
        self.placeholder = placeholder
        self._value = value
        self.allowsDecimal = allowsDecimal
        self.deferred = deferred
    }

    // Solo toca el dato si quedó algo sin guardar: tras descartar un entrenamiento, la serie ya no
    // existe y leer o escribir su valor cerraría la app.
    func commit() {
        pending?.cancel()
        guard dirty else { return }
        dirty = false
        let parsed = NumberField.parse(text)
        if parsed != value { value = parsed }
    }

    var body: some View {
        TextField(placeholder, text: $text)
            .keyboardType(allowsDecimal ? .decimalPad : .numberPad)
            .multilineTextAlignment(.center)
            .padding(.vertical, 6)
            .padding(.horizontal, 4)
            .background(Color(.tertiarySystemFill))
            .cornerRadius(8)
            .focused($focused)
            .onAppear { text = NumberField.format(value) }
            .onReceive(NotificationCenter.default.publisher(for: NumberField.step)) { note in
                guard focused, let direction = note.object as? Double else { return }
                // Con el campo vacío se parte del valor en gris (lo de la última vez).
                let base = text.isEmpty ? NumberField.parse(placeholder) : NumberField.parse(text)
                text = NumberField.format(max(0, base + direction * (allowsDecimal ? 2.5 : 1)))
            }
            .onChange(of: text) { newText in
                guard deferred else {
                    let parsed = NumberField.parse(newText)
                    if parsed != value { value = parsed }
                    return
                }
                dirty = true
                pending?.cancel()
                let work = DispatchWorkItem { commit() }
                pending = work
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: work)
            }
            .onReceive(NotificationCenter.default.publisher(for: NumberField.commitAll)) { _ in if deferred { commit() } }
            .onDisappear { if deferred { commit() } }
            .onChange(of: value) { newValue in
                if !dirty, NumberField.parse(text) != newValue { text = NumberField.format(newValue) }
            }
    }

    static func parse(_ s: String) -> Double {
        let clean = s.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces)
        guard let v = Double(clean), v.isFinite, v >= 0 else { return 0 }
        return v
    }

    static func format(_ v: Double) -> String {
        v == 0 ? "" : Fmt.num(v)
    }
}

/// Texto que se guarda al dejar de escribir (no en cada tecla), para no redibujar toda la lista.
struct DraftTextField: View {
    let placeholder: String
    @Binding var text: String
    @State private var local = ""
    @State private var pending: DispatchWorkItem?
    @State private var dirty = false

    init(_ placeholder: String, text: Binding<String>) {
        self.placeholder = placeholder
        self._text = text
    }

    func commit() {
        pending?.cancel()
        guard dirty else { return }
        dirty = false
        if local != text { text = local }
    }

    var body: some View {
        TextField(placeholder, text: Binding(get: { local }, set: { new in
            guard new != local else { return }
            local = new
            dirty = true
            pending?.cancel()
            let work = DispatchWorkItem { commit() }
            pending = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: work)
        }))
        .onAppear { if !dirty { local = text } }
        .onChange(of: text) { new in if !dirty { local = new } }
        .onReceive(NotificationCenter.default.publisher(for: NumberField.commitAll)) { _ in commit() }
    }
}

/// Botones sobre el teclado: − y + del campo, y «Listo».
struct KeyboardButtons: View {
    var body: some View {
        HStack(spacing: 18) {
            Button { NotificationCenter.default.post(name: NumberField.step, object: -1.0) } label: {
                Image(systemName: "minus.circle.fill").font(.title2)
            }
            .accessibilityLabel("Restar")
            Button { NotificationCenter.default.post(name: NumberField.step, object: 1.0) } label: {
                Image(systemName: "plus.circle.fill").font(.title2)
            }
            .accessibilityLabel("Sumar")
            Spacer()
            Button("Listo") { hideKeyboard() }.font(.headline)
        }
    }
}

/// Lo que había antes de quitar o cambiar algo, por si fue sin querer.
struct UndoSnapshot: Identifiable {
    let id = UUID()
    let text: String
    let exercises: [WorkoutExercise]
}

struct UndoBar: View {
    @Binding var undo: UndoSnapshot?
    let restore: ([WorkoutExercise]) -> Void

    var body: some View {
        Group {
            if let u = undo {
                HStack {
                    Text(u.text).font(.subheadline)
                    Spacer()
                    Button("Deshacer") {
                        NumberField.flush()
                        withAnimation { restore(u.exercises); undo = nil }
                    }
                    .font(.subheadline.bold())
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(.regularMaterial))
                .padding(.horizontal, 12)
                .padding(.bottom, 6)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: u.id) {
                    try? await Task.sleep(nanoseconds: 7_000_000_000)
                    if !Task.isCancelled { withAnimation { undo = nil } }
                }
            }
        }
    }
}

/// Mensajes al terminar el descanso (aviso del sistema y barra del entreno).
enum RestMessages {
    static let all = [
        "Se acabó el descanso. Levántate.",
        "Esa barra no se va a levantar sola.",
        "Las excusas no levantan peso.",
        "El dolor es temporal. Rendirse es para siempre.",
        "Nadie va a venir a hacer esta serie por ti.",
        "Suelta el teléfono y agarra el hierro.",
        "Ya descansaste. Ahora sufre.",
        "El sofá puede esperar. El hierro no.",
        "Tu récord tiene miedo. Ve por él.",
        "Controla la bajada, explota la subida.",
        "Esta serie es la que te separa del resto.",
        "Si fuera fácil, todos estarían así.",
        "Nadie se arrepiente de la serie que sí hizo.",
        "La comodidad no construye nada.",
        "Cállate y empuja.",
        "Cansado no es lo mismo que terminado.",
        "Tu cuerpo aguanta más. Tu cabeza se rinde antes.",
        "Hazla como si fuera la última.",
        "Mientras descansas, alguien está entrenando.",
        "No viniste a pasear. Viniste a ganar.",
        "La disciplina le gana al talento cuando el talento descansa.",
        "Duele porque está funcionando.",
        "Hoy no se negocia. Siguiente serie.",
        "Querías resultados. Esto es lo que cuestan.",
        "Menos pensar, más levantar.",
        "Aprieta los dientes y termina lo que empezaste.",
        "Cada rep es un voto por quien quieres ser.",
        "El peso no sabe que estás cansado.",
        "Fuerte no se nace. Se forja.",
        "Vamos. Sin piedad.",
        "Lo que hoy duele, mañana es fuerza.",
        "Tú contra el hierro. Que gane el que aguanta.",
        "Ni una rep regalada.",
        "La última rep es la que te cambia.",
        "Si no te reta, no te cambia.",
        "Respira, aprieta el abdomen y destrózala.",
        "Mente fría, músculo en llamas.",
        "Nadie recuerda las series fáciles.",
        "No pares cuando duela. Para cuando termines.",
        "El campeón se hace en la serie que nadie ve.",
    ]

    static func random(after last: String? = nil) -> String {
        all.filter { $0 != last }.randomElement() ?? all[0]
    }
}

struct StatTile: View {
    let title: String
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption)
                .foregroundColor(.secondary)
            Text(value)
                .font(.headline.monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ExerciseRow: View {
    let exercise: Exercise
    let selected: Bool

    var body: some View {
        HStack(spacing: 12) {
            ExerciseThumbnail(exercise: exercise, size: 48)
            VStack(alignment: .leading, spacing: 2) {
                Text(exercise.name)
                    .font(.body)
                    .foregroundColor(.primary)
                Text("\(exercise.muscle.rawValue) · \(exercise.equipment.rawValue)")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
            Spacer()
            if selected {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundColor(.brand)
                    .font(.title3)
            }
        }
        .contentShape(Rectangle())
    }
}

struct LineChart: View {
    let values: [Double]
    var color: Color = .brand

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Path { path in
                    for i in values.indices {
                        let p = point(i, in: geo.size)
                        if i == 0 { path.move(to: p) } else { path.addLine(to: p) }
                    }
                }
                .stroke(color, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                ForEach(values.indices, id: \.self) { i in
                    Circle()
                        .fill(color)
                        .frame(width: 7, height: 7)
                        .position(point(i, in: geo.size))
                }
            }
        }
        .frame(height: 160)
        .padding(.vertical, 8)
    }

    func point(_ i: Int, in size: CGSize) -> CGPoint {
        let maxV = values.max() ?? 1
        let minV = values.min() ?? 0
        let range = max(maxV - minV, 0.0001)
        let x: CGFloat = values.count <= 1 ? size.width / 2 : size.width * CGFloat(i) / CGFloat(values.count - 1)
        let normalized = maxV == minV ? 0.5 : (values[i] - minV) / range
        let y = size.height - CGFloat(normalized) * (size.height - 10) - 5
        return CGPoint(x: x, y: y)
    }
}

struct BarChart: View {
    let values: [Double]
    let labels: [String]
    var color: Color = .brand

    var body: some View {
        let maxV = max(values.max() ?? 0, 1)
        return HStack(alignment: .bottom, spacing: 6) {
            ForEach(values.indices, id: \.self) { i in
                VStack(spacing: 4) {
                    RoundedRectangle(cornerRadius: 4)
                        .fill(i == values.count - 1 ? color : color.opacity(0.55))
                        .frame(height: max(3, CGFloat(values[i] / maxV) * 120))
                    Text(i < labels.count ? labels[i] : "")
                        .font(.system(size: 9))
                        .foregroundColor(.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .frame(height: 145, alignment: .bottom)
        .padding(.vertical, 8)
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

/// Barra inferior para volver al entrenamiento en curso.
struct ActiveWorkoutBanner: ViewModifier {
    @EnvironmentObject var store: Store

    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .bottom) {
            if let w = store.data.activeWorkout, !store.showActiveWorkout {
                Button {
                    store.showActiveWorkout = true
                } label: {
                    HStack {
                        Image(systemName: "flame.fill")
                        VStack(alignment: .leading, spacing: 1) {
                            Text(w.name).font(.subheadline.bold()).lineLimit(1)
                            TimelineView(.periodic(from: Date(), by: 1)) { ctx in
                                Text("En curso · \(Fmt.clock(ctx.date.timeIntervalSince(w.start)))")
                                    .font(.caption.monospacedDigit())
                            }
                        }
                        Spacer()
                        Text("Reanudar").font(.subheadline.bold())
                        Image(systemName: "chevron.up")
                    }
                    .foregroundColor(.white)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(Color.brand)
                    .cornerRadius(14)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 6)
                }
                .buttonStyle(.plain)
            }
        }
    }
}

extension View {
    func activeWorkoutBanner() -> some View {
        modifier(ActiveWorkoutBanner())
    }
}
