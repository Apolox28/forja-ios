import SwiftUI

/// Lo que el usuario quiere de sus rutinas: se guarda y va siempre en el contexto del Coach.
enum CoachPrefs {
    static let goals = ["Hipertrofia (ganar músculo)", "Fuerza", "Fuerza e hipertrofia", "Perder grasa", "Resistencia", "Salud general"]
    static let levels = ["Principiante", "Intermedio", "Avanzado"]
    static let places = ["Gimnasio completo", "Mancuernas en casa", "Solo peso corporal"]

    static var goal: String { UserDefaults.standard.string(forKey: "coachGoal") ?? "" }
    static var avoidText: String { UserDefaults.standard.string(forKey: "coachAvoid") ?? "" }
    /// Ejercicios vetados, en minúsculas.
    static var avoidList: [String] {
        avoidText.lowercased().split(whereSeparator: { ",;\n".contains($0) })
            .map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.count >= 3 }
    }

    /// ¿Pide que le armen una rutina?
    static func asksForRoutine(_ q: String) -> Bool {
        let t = q.lowercased()
        guard t.contains("rutina") || t.contains("programa de entren") || t.contains("plan de entren") else { return false }
        return ["haz", "hazme", "crea", "créame", "creame", "arma", "ármame", "armame", "diseña", "quiero", "necesito", "dame", "prepara", "genera", "nueva"]
            .contains { t.contains($0) }
    }

    static var contextLines: String {
        var l: [String] = []
        if !goal.isEmpty { l.append("Objetivo del usuario: \(goal).") }
        if !avoidList.isEmpty { l.append("Ejercicios que el usuario NO quiere (no los pongas nunca, usa alternativas para el mismo músculo): \(avoidList.joined(separator: ", ")).") }
        l.append(routineRules)
        return l.joined(separator: "\n")
    }

    /// Guía con base científica para que las rutinas sean buenas (va en cada petición).
    static let routineRules = """
    REGLAS PARA DISEÑAR RUTINAS (basadas en la evidencia; síguelas siempre):
    - Volumen por músculo y semana: 10–20 series efectivas para hipertrofia (principiante 8–12); fuerza 6–12 series pesadas por patrón.
    - Frecuencia: cada músculo 2 veces por semana como mínimo; reparte el volumen (no más de ~10 series del mismo músculo en una sesión).
    - Rangos: fuerza 3–6 reps al 80–90 % 1RM, descanso 2–5 min; hipertrofia 6–12 (hasta 15–30 en aislamientos), descanso 1,5–3 min en básicos y 60–90 s en aislamientos; resistencia 15–25 reps, 30–60 s.
    - Intensidad: series a 1–3 reps de fallo (RIR 1–3); principiantes RIR 2–3.
    - Orden: primero multiarticulares pesados (sentadilla, peso muerto, press, remo, dominadas), después accesorios y aislamientos; core al final.
    - Equilibrio: empuje/tirón 1:1 (o más tirón), cadena anterior y posterior, unilateral incluido; nada de rutinas solo de pecho y bíceps.
    - Duración: ajusta el número de ejercicios y series al tiempo por sesión que dé el usuario (≈ 3 min por serie con su descanso).
    - Perder grasa: mantén fuerza e hipertrofia (el músculo se conserva entrenando pesado) y añade cardio o pasos; no conviertas todo en circuitos.
    - Principiantes: patrones básicos, 3–5 ejercicios por sesión, técnica antes que peso, progresión doble (reps y luego peso).
    - Usa solo ejercicios de la biblioteca del usuario, con sus nombres exactos, y solo con el material que tenga.
    - Una rutina por día de entrenamiento, cada una en su propio bloque forja-routine, con nombres claros («Día 1 · Torso»).
    - Explica en 2–3 líneas por qué la rutina encaja con su objetivo.
    """
}

struct RoutineRequestDraft: Identifiable {
    var id: String { notes }
    let notes: String
}

/// Antes de pedir una rutina: objetivo, días, tiempo, nivel, material y lo que no quiere.
struct RoutineRequestSheet: View {
    @Environment(\.dismiss) var dismiss
    @AppStorage("coachGoal") var goal = CoachPrefs.goals[0]
    @AppStorage("coachAvoid") var avoid = ""
    @AppStorage("coachDays") var days = 4
    @AppStorage("coachMinutes") var minutes = 60
    @AppStorage("coachLevel") var level = CoachPrefs.levels[1]
    @AppStorage("coachPlace") var place = CoachPrefs.places[0]
    @State var notes: String
    let onSend: (String) -> Void

    init(notes: String, onSend: @escaping (String) -> Void) {
        _notes = State(initialValue: notes)
        self.onSend = onSend
    }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text("¿Cuál es tu objetivo?")) {
                    Picker("Objetivo", selection: $goal) {
                        ForEach(CoachPrefs.goals, id: \.self) { Text($0).tag($0) }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }
                Section(header: Text("Tu semana")) {
                    Stepper("Días por semana: \(days)", value: $days, in: 2...6)
                    Picker("Minutos por sesión", selection: $minutes) {
                        ForEach([30, 45, 60, 75, 90], id: \.self) { Text("\($0) min").tag($0) }
                    }
                    Picker("Nivel", selection: $level) {
                        ForEach(CoachPrefs.levels, id: \.self) { Text($0).tag($0) }
                    }
                    Picker("Material", selection: $place) {
                        ForEach(CoachPrefs.places, id: \.self) { Text($0).tag($0) }
                    }
                }
                Section(header: Text("Ejercicios que no quieres"),
                        footer: Text("Sepáralos con comas. Se recuerdan y nunca entrarán en tus rutinas.")) {
                    TextField("Ej.: dominadas, peso muerto", text: $avoid)
                }
                Section(header: Text("Algo más (opcional)")) {
                    TextField("Lesiones, músculos a priorizar…", text: $notes)
                }
            }
            .navigationTitle("Crear rutina")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Crear") { onSend(prompt) }.font(.body.bold())
                }
            }
        }
    }

    var prompt: String {
        var p = "Hazme un plan de \(days) días por semana. Objetivo: \(goal). Nivel: \(level). Material: \(place). Unos \(minutes) minutos por sesión."
        let a = CoachPrefs.avoidList
        if !a.isEmpty { p += " No quiero estos ejercicios: \(a.joined(separator: ", "))." }
        let n = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty { p += " Además: \(n)" }
        return p
    }
}
