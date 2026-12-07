import SwiftUI

/// Reporte de una animación con fallos, para el supervisor de animaciones.
struct AnimationReport: Codable, Identifiable, Hashable {
    var id = UUID()
    var date = Date()
    var exercise: String
    var equipment: String
    var key: String
    var view: Int
    var problems: [String]
    var note: String
}

enum AnimationReports {
    static let problems = ["Hombros", "Codos", "Rodillas", "Caderas / espalda", "Manos o agarre", "Atraviesa el cuerpo o el equipo", "Pies bajo el suelo o flotando", "Técnica incorrecta", "Músculos mal pintados", "Otro"]
    private static let key = "animationReports"

    static func all() -> [AnimationReport] {
        guard let d = UserDefaults.standard.data(forKey: key) else { return [] }
        return (try? JSONDecoder().decode([AnimationReport].self, from: d)) ?? []
    }

    static func save(_ list: [AnimationReport]) {
        UserDefaults.standard.set(try? JSONEncoder().encode(list), forKey: key)
    }

    static func add(_ r: AnimationReport) { save(all() + [r]) }

    /// Texto para pegarle al supervisor: una línea por reporte con la clave que usan las pruebas.
    static func exportText(_ list: [AnimationReport]) -> String {
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
        return "Reportes de animación Forja (\(list.count))\n" + list.map {
            "- \($0.key) ·\($0.exercise) (\($0.equipment)) · vista \($0.view) · \($0.problems.joined(separator: ", "))" + ($0.note.isEmpty ? "" : " · \($0.note)") + " · \(f.string(from: $0.date))"
        }.joined(separator: "\n")
    }
}

struct ReportAnimationSheet: View {
    @Environment(\.dismiss) var dismiss
    let exercise: Exercise
    let view: Int
    @State var picked: Set<String> = []
    @State var note = ""

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text("¿Qué está mal?")) {
                    ForEach(AnimationReports.problems, id: \.self) { p in
                        Button { if picked.contains(p) { picked.remove(p) } else { picked.insert(p) } } label: {
                            HStack {
                                Text(p).foregroundColor(.primary)
                                Spacer()
                                if picked.contains(p) { Image(systemName: "checkmark").foregroundColor(.brand) }
                            }
                        }
                    }
                }
                Section(header: Text("Detalle (opcional)")) {
                    TextField("Ej.: el codo derecho se dobla al revés al bajar", text: $note)
                }
            }
            .navigationTitle("Reportar animación")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Enviar") {
                        AnimationReports.add(AnimationReport(exercise: exercise.name, equipment: exercise.equipment.rawValue,
                                                             key: ExerciseSeed.animationKey(for: exercise) + ":" + ExerciseSeed.animationEquipment(exercise.equipment), view: view,
                                                             problems: AnimationReports.problems.filter(picked.contains), note: note))
                        dismiss()
                    }
                    .disabled(picked.isEmpty && note.isEmpty)
                }
            }
        }
    }
}

struct AnimationReportsView: View {
    @State var reports = AnimationReports.all()
    @State var sharing = false

    var body: some View {
        List {
            if reports.isEmpty {
                Text("Sin reportes. Abre un ejercicio y toca «Reportar animación» bajo el personaje.")
                    .foregroundColor(.secondary)
            }
            ForEach(reports.reversed()) { r in
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(r.exercise) · \(r.equipment)").font(.headline)
                    Text(r.problems.joined(separator: ", ")).font(.subheadline)
                    if !r.note.isEmpty { Text(r.note).font(.subheadline).foregroundColor(.secondary) }
                    Text("Vista \(r.view) · \(r.date, style: .date)").font(.caption).foregroundColor(.secondary)
                }
            }
            .onDelete { idx in
                let ids = idx.map { reports.reversed()[$0].id }
                reports.removeAll { ids.contains($0.id) }
                AnimationReports.save(reports)
            }
        }
        .navigationTitle("Reportes de animación")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { sharing = true } label: { Image(systemName: "square.and.arrow.up") }
                    .disabled(reports.isEmpty)
            }
        }
        .sheet(isPresented: $sharing) { ShareSheet(items: [AnimationReports.exportText(reports)]) }
    }
}
