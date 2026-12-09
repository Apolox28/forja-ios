import Foundation
import SwiftUI
import UserNotifications
import AudioToolbox

final class NotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}

struct PendingStart {
    let name: String?
    let template: [WorkoutExercise]
    var routineID: UUID? = nil
}

final class RestState: ObservableObject {
    @Published var end: Date? = nil
    @Published var total = 0
    /// Mensaje que se enseña unos segundos al acabar el descanso.
    @Published var doneMessage: String? = nil
    var nextMessage = RestMessages.random()
}

/// Borrador del entrenamiento en curso: escribir o marcar series solo redibuja la pantalla del entreno.
final class WorkoutDraft: ObservableObject {
    @Published var workout: Workout? = nil
    var pendingSync: DispatchWorkItem?
}

final class Store: ObservableObject {
    /// Publica los cambios a mano: así el entreno en curso se guarda sin redibujar toda la app (syncActive).
    var data: AppData {
        willSet { if !silent { objectWillChange.send() } }
        didSet {
            // Comparar el historial es casi gratis si no cambió (mismo almacenamiento).
            if oldValue.workouts != data.workouts { prCache = nil; bestScoreCache = [:]; previousCache = [:] }
            if oldValue.exercises != data.exercises { exerciseIndex = nil }
            scheduleSave()
        }
    }
    private var prCache: [UUID: Set<UUID>]? = nil
    private var bestScoreCache: [UUID: RecordBests] = [:]
    private var previousCache: [UUID: [WorkoutSet]] = [:]
    private var exerciseIndex: [UUID: Exercise]? = nil
    private var silent = false

    /// Pasa el borrador del entrenamiento a los datos (y al disco) sin redibujar las pantallas de debajo.
    func syncActive(_ w: Workout) {
        silent = true
        data.activeWorkout = w
        silent = false
    }
    @Published var showActiveWorkout = false
    /// El descanso va aparte: su cambio solo redibuja la barra del temporizador, no toda la app.
    let rest = RestState()
    var restEnd: Date? { get { rest.end } set { rest.end = newValue } }
    private var restBuzz: DispatchWorkItem?
    var restTotal: Int { get { rest.total } set { rest.total = newValue } }
    @Published var lastFinished: Workout? = nil
    @Published var pendingStart: PendingStart? = nil

    let fileURL: URL
    var pendingSave: DispatchWorkItem?
    let notificationDelegate = NotificationDelegate()

    init() {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        fileURL = docs.appendingPathComponent("forja-datos.json")

        var loaded = AppData()
        if let raw = try? Data(contentsOf: fileURL) {
            if let decoded = try? JSONDecoder().decode(AppData.self, from: raw) {
                loaded = decoded
            } else {
                // Guardamos una copia del archivo dañado para no perder nada.
                let backup = docs.appendingPathComponent("forja-datos-danado-\(Int(Date().timeIntervalSince1970)).json")
                try? raw.write(to: backup)
            }
        }
        if loaded.exercises.isEmpty {
            loaded.exercises = ExerciseSeed.make()
        } else {
            // Añade los ejercicios nuevos de la biblioteca sin tocar los existentes.
            let existing = Set(loaded.exercises.map { $0.name.lowercased() })
            for ex in ExerciseSeed.make() where !existing.contains(ex.name.lowercased()) {
                loaded.exercises.append(ex)
            }
            // Repara (una sola vez) los ejercicios importados de Hevy que quedaron como personalizados.
            if !UserDefaults.standard.bool(forKey: "importRepairV2") {
                Store.repairImported(&loaded)
                UserDefaults.standard.set(true, forKey: "importRepairV2")
            }
            // Mantiene al día el grupo muscular de los ejercicios incluidos (no toca los personalizados).
            let catalog = Dictionary(ExerciseSeed.make().map { ($0.name.lowercased(), $0.muscle) }, uniquingKeysWith: { a, _ in a })
            for i in loaded.exercises.indices where !loaded.exercises[i].isCustom {
                if let m = catalog[loaded.exercises[i].name.lowercased()], m != loaded.exercises[i].muscle {
                    loaded.exercises[i].muscle = m
                }
            }
        }
        data = loaded
        UNUserNotificationCenter.current().delegate = notificationDelegate
        saveInBackground()
        if data.activeWorkout != nil {
            showActiveWorkout = false
        }
    }

    /// Une los ejercicios importados (personalizados) con su equivalente de la biblioteca,
    /// conservando el historial y las rutinas. Los que no parecen importados solo corrigen su músculo.
    static func repairImported(_ data: inout AppData) {
        var byName: [String: Exercise] = [:]
        for ex in data.exercises where !ex.isCustom { byName[ex.name.lowercased()] = ex }
        var remap: [UUID: UUID] = [:]
        for i in data.exercises.indices where data.exercises[i].isCustom {
            let ex = data.exercises[i]
            let lower = ex.name.lowercased()
            guard let target = HevyImporter.nameMap[lower] ?? ExerciseMatcher.catalogName(for: ex.name),
                  let cat = byName[target.lowercased()] else { continue }
            let looksImported = ex.name.contains("(") || HevyImporter.nameMap[lower] != nil
            if looksImported {
                remap[ex.id] = cat.id
            } else {
                data.exercises[i].muscle = cat.muscle
            }
        }
        guard !remap.isEmpty else { return }
        func fix(_ list: inout [WorkoutExercise]) {
            for j in list.indices {
                if let n = remap[list[j].exerciseID] { list[j].exerciseID = n }
            }
        }
        for w in data.workouts.indices { fix(&data.workouts[w].exercises) }
        for r in data.routines.indices { fix(&data.routines[r].exercises) }
        if data.activeWorkout != nil { fix(&data.activeWorkout!.exercises) }
        data.exercises.removeAll { remap[$0.id] != nil }
    }

    // MARK: - Persistencia

    var unit: String { data.settings.unit.rawValue }

    func scheduleSave() {
        pendingSave?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.saveInBackground() }
        pendingSave = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: work)
    }

    /// Una sola cola en orden: el último guardado siempre es el que queda en disco.
    private static let saveQueue = DispatchQueue(label: "forja.save", qos: .utility)

    /// Guarda una copia de los datos sin bloquear la interfaz.
    func saveInBackground() {
        let snapshot = data, url = fileURL
        Store.saveQueue.async { Store.write(snapshot, to: url) }
    }

    /// Guarda y espera a que termine (para cuando la app va a cerrarse).
    func saveNow() {
        pendingSave?.cancel()
        let snapshot = data, url = fileURL
        Store.saveQueue.sync { Store.write(snapshot, to: url) }
    }

    private static func write(_ data: AppData, to url: URL) {
        do {
            try JSONEncoder().encode(data).write(to: url, options: .atomic)
        } catch {
            print("Error al guardar: \(error)")
        }
    }

    func exportFile() -> URL? {
        let f = DateFormatter()
        f.dateFormat = "yyyyMMdd-HHmm"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("forja-copia-\(f.string(from: Date())).json")
        do {
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted]
            try encoder.encode(data).write(to: url, options: .atomic)
            return url
        } catch {
            return nil
        }
    }

    func importFile(_ url: URL) -> Bool {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let raw = try? Data(contentsOf: url),
              var decoded = try? JSONDecoder().decode(AppData.self, from: raw) else { return false }
        if decoded.exercises.isEmpty { decoded.exercises = ExerciseSeed.make() }
        data = decoded
        return true
    }

    /// Ajustes guardados fuera de AppData (apariencia, perfil, descansos) que también viajan en la copia.
    static let backedUpPrefs = ["themeAccent", "themeBackground", "themeCardStrength", "themeCardTint", "themeIcon",
                                "profileName", "bioAge", "bioHeight", "bioSex", "autoRest", "restByExercise",
                                "stageTheme", "dogShown", "dogHat", "dogExtra", "dogCoat", "animationReports", "coachHistory", "coachConversations"]

    func encodedData() -> Data? {
        guard let raw = try? JSONEncoder().encode(data),
              var json = try? JSONSerialization.jsonObject(with: raw) as? [String: Any] else { return nil }
        var prefs: [String: Any] = [:]
        for key in Store.backedUpPrefs {
            guard let v = UserDefaults.standard.object(forKey: key) else { continue }
            // Los ajustes guardados como Data (dibujo del perrito, reportes, Coach) viajan en base64.
            if let d = v as? Data { prefs[key] = ["__data": d.base64EncodedString()] }
            else if JSONSerialization.isValidJSONObject([v]) { prefs[key] = v }
        }
        json["forjaPrefs"] = prefs
        return try? JSONSerialization.data(withJSONObject: json)
    }

    func restore(from raw: Data) -> String {
        guard var decoded = try? JSONDecoder().decode(AppData.self, from: raw) else {
            return "La copia no es válida."
        }
        if let json = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
           let prefs = json["forjaPrefs"] as? [String: Any] {
            for (key, value) in prefs where Store.backedUpPrefs.contains(key) {
                if let b = (value as? [String: String])?["__data"] {
                    if let d = Data(base64Encoded: b) { UserDefaults.standard.set(d, forKey: key) }
                } else {
                    UserDefaults.standard.set(value, forKey: key)
                }
            }
        }
        let existing = Set(decoded.exercises.map { $0.name.lowercased() })
        for ex in ExerciseSeed.make() where !existing.contains(ex.name.lowercased()) {
            decoded.exercises.append(ex)
        }
        data = decoded
        return "Datos restaurados: \(decoded.workouts.count) entrenamientos y \(decoded.routines.count) rutinas."
    }

    /// Copia en Drive tras cada entreno. Si falla (sin internet), queda pendiente y se reintenta al volver a la app.
    func autoBackupToGoogle() {
        guard let payload = encodedData() else { return }
        UserDefaults.standard.set(true, forKey: "googleBackupPending")
        Task { @MainActor in
            let sync = GoogleSync.shared
            guard sync.autoBackup, sync.isSignedIn else { return }
            // Si cierras la app justo al terminar, iOS deja unos segundos para acabar de subir.
            let bg = UIApplication.shared.beginBackgroundTask(expirationHandler: nil)
            defer { UIApplication.shared.endBackgroundTask(bg) }
            if (try? await sync.backup(payload)) != nil {
                UserDefaults.standard.set(false, forKey: "googleBackupPending")
            }
        }
    }

    func retryPendingBackup() {
        if UserDefaults.standard.bool(forKey: "googleBackupPending") { autoBackupToGoogle() }
    }

    /// Importa un CSV (Hevy/Forja) o una copia JSON. Devuelve el mensaje para el usuario.
    func importAny(_ url: URL, mode: ImportMode? = nil) -> String {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let raw = try? Data(contentsOf: url), !raw.isEmpty else {
            return "No se pudo leer el archivo."
        }
        let ext = url.pathExtension.lowercased()
        let looksJSON = ext == "json" || raw.first == UInt8(ascii: "{")
        if mode == .backupJSON || (mode == nil && looksJSON) {
            guard var decoded = try? JSONDecoder().decode(AppData.self, from: raw) else {
                return "El archivo no es una copia de seguridad válida de Forja."
            }
            if decoded.exercises.isEmpty { decoded.exercises = ExerciseSeed.make() }
            data = decoded
            return "Copia de seguridad restaurada."
        }
        let text = String(data: raw, encoding: .utf8)
            ?? String(data: raw, encoding: .utf16)
            ?? String(data: raw, encoding: .isoLatin1)
            ?? ""
        let r = HevyImporter.importCSV(text, into: self)
        if let err = r.error { return err }
        if r.workouts == 0 && r.skippedDuplicates == 0 {
            return "No se encontraron entrenamientos en el archivo. Comprueba que es el CSV de «Exportar entrenamientos» de Hevy."
        }
        return "Importados \(r.workouts) entrenamientos y \(r.sets) series. Ejercicios nuevos: \(r.newExercises). Duplicados omitidos: \(r.skippedDuplicates)."
    }

    func resetAll() {
        var fresh = AppData()
        fresh.exercises = ExerciseSeed.make()
        fresh.settings = data.settings
        data = fresh
        showActiveWorkout = false
        skipRest()
    }

    // MARK: - Ejercicios

    func exercise(_ id: UUID) -> Exercise? {
        if let index = exerciseIndex { return index[id] }
        let index = Dictionary(data.exercises.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        exerciseIndex = index
        return index[id]
    }

    func exerciseName(_ id: UUID) -> String {
        exercise(id)?.name ?? "Ejercicio eliminado"
    }

    func makeEntry(for exerciseID: UUID, setCount: Int? = nil) -> WorkoutExercise {
        let count = setCount ?? max(1, previousSets(for: exerciseID).count)
        return WorkoutExercise(exerciseID: exerciseID,
                               sets: (0..<count).map { _ in WorkoutSet() },
                               restSeconds: restFor(exerciseID))
    }

    // MARK: - Descanso recordado por ejercicio

    private static let restKey = "restByExercise"

    /// Descanso que el usuario eligió la última vez para este ejercicio (o el general).
    func restFor(_ exerciseID: UUID) -> Int {
        let dict = UserDefaults.standard.dictionary(forKey: Store.restKey) as? [String: Int] ?? [:]
        if let remembered = dict[exerciseID.uuidString] { return remembered }
        // Por defecto, descanso según el tipo de ejercicio (compuesto/aislado), salvo que se desactive.
        if UserDefaults.standard.object(forKey: "autoRest") as? Bool ?? true, let ex = exercise(exerciseID) {
            return ExerciseFocus.suggestedRest(for: ex)
        }
        return data.settings.defaultRest
    }

    func rememberRest(_ seconds: Int, for exerciseID: UUID) {
        var dict = UserDefaults.standard.dictionary(forKey: Store.restKey) as? [String: Int] ?? [:]
        dict[exerciseID.uuidString] = seconds
        UserDefaults.standard.set(dict, forKey: Store.restKey)
        objectWillChange.send()
    }

    func hasRememberedRest(_ exerciseID: UUID) -> Bool {
        let dict = UserDefaults.standard.dictionary(forKey: Store.restKey) as? [String: Int] ?? [:]
        return dict[exerciseID.uuidString] != nil
    }

    /// Series de la última vez que se hizo este ejercicio.
    func previousSets(for exerciseID: UUID) -> [WorkoutSet] {
        if let hit = previousCache[exerciseID] { return hit }
        var found: [WorkoutSet] = []
        for w in data.workouts {
            if let e = w.exercises.first(where: { $0.exerciseID == exerciseID }) { found = e.sets; break }
        }
        previousCache[exerciseID] = found
        return found
    }

    func history(for exerciseID: UUID) -> [ExerciseHistoryItem] {
        var items: [ExerciseHistoryItem] = []
        for w in data.workouts {
            for e in w.exercises where e.exerciseID == exerciseID {
                items.append(ExerciseHistoryItem(workout: w, entry: e))
            }
        }
        return items
    }

    /// Récords de todo el historial calculados de una pasada (antes se recorría todo por cada ejercicio).
    private func prTable() -> [UUID: Set<UUID>] {
        if let t = prCache { return t }
        var table: [UUID: Set<UUID>] = [:]
        var prior: [UUID: Double] = [:]
        let byDate = Dictionary(grouping: data.workouts, by: { $0.start }).sorted { $0.key < $1.key }
        for (_, group) in byDate {
            for w in group {
                for e in w.exercises {
                    let best = e.bestE1RM
                    if best > 0, let p = prior[e.exerciseID], best > p { table[w.id, default: []].insert(e.exerciseID) }
                }
            }
            // Solo cuentan los entrenamientos anteriores, así que se actualiza tras cada fecha.
            for w in group { for e in w.exercises { prior[e.exerciseID] = max(prior[e.exerciseID] ?? 0, e.bestE1RM) } }
        }
        prCache = table
        return table
    }

    /// Mejor marca guardada de un ejercicio (para la medalla de récord durante el entrenamiento).
    /// Mejores marcas guardadas de un ejercicio (para la medalla de récord durante el entrenamiento).
    func bests(for exerciseID: UUID) -> RecordBests {
        if let v = bestScoreCache[exerciseID] { return v }
        var b = RecordBests()
        for w in data.workouts {
            for e in w.exercises where e.exerciseID == exerciseID {
                for s in e.sets where s.type != .warmup { b.absorb(s) }
            }
        }
        bestScoreCache[exerciseID] = b
        return b
    }

    func isPR(_ entry: WorkoutExercise, in workout: Workout) -> Bool {
        if data.workouts.contains(where: { $0.id == workout.id && $0.exercises == workout.exercises }) {
            return prTable()[workout.id]?.contains(entry.exerciseID) ?? false
        }
        let best = entry.bestE1RM
        guard best > 0 else { return false }
        var prior = 0.0
        var hadPrior = false
        for w in data.workouts where w.start < workout.start {
            for e in w.exercises where e.exerciseID == entry.exerciseID {
                hadPrior = true
                prior = max(prior, e.bestE1RM)
            }
        }
        return hadPrior && best > prior
    }

    // MARK: - Entrenamiento activo

    func requestStart(name: String?, template: [WorkoutExercise], routineID: UUID? = nil) {
        if data.activeWorkout != nil {
            pendingStart = PendingStart(name: name, template: template, routineID: routineID)
        } else {
            startWorkout(name: name, template: template, routineID: routineID)
        }
    }

    func startWorkout(name: String?, template: [WorkoutExercise], routineID: UUID? = nil) {
        NumberField.flush(toStore: true)
        var w = Workout(name: (name?.isEmpty == false ? name! : Workout.defaultName()))
        w.routineID = routineID
        w.exercises = template.map { ex in
            var copy = ex
            copy.id = UUID()
            // Si el usuario fijó un descanso para este ejercicio, se usa ese.
            if hasRememberedRest(ex.exerciseID) { copy.restSeconds = restFor(ex.exerciseID) }
            copy.sets = ex.sets.map { s in
                var n = s
                n.id = UUID()
                n.done = false
                // Como en Hevy: los valores de la rutina quedan en gris (objetivo) y se aceptan al marcar la serie.
                if n.weight != 0 || n.reps != 0 || n.seconds != 0 || n.distance != 0 {
                    n.target = SetTarget(weight: n.weight, reps: n.reps, seconds: n.seconds, distance: n.distance)
                    n.weight = 0; n.reps = 0; n.seconds = 0; n.distance = 0
                }
                return n
            }
            return copy
        }
        skipRest()
        data.activeWorkout = w
        showActiveWorkout = true
    }

    func discardWorkout() {
        NumberField.flush(toStore: true) // guarda lo escrito mientras el entrenamiento aún existe
        data.activeWorkout = nil
        showActiveWorkout = false
        skipRest()
    }

    /// La rutina pasa a ser exactamente lo del entreno: ejercicios, orden, series, peso, reps, notas y descanso.
    /// Una serie sin valores escritos lleva lo que proponía la rutina.
    static func updatedRoutine(with kept: [WorkoutExercise]) -> [WorkoutExercise] {
        kept.map { e in
            var n = e
            n.id = UUID()
            n.sets = e.sets.map { s in
                var c = s
                c.id = UUID()
                c.done = false
                if c.weight == 0, c.reps == 0, c.seconds == 0, c.distance == 0, let t = s.target {
                    c.weight = t.weight; c.reps = t.reps; c.seconds = t.seconds; c.distance = t.distance
                }
                c.target = nil
                return c
            }
            return n
        }
    }

    /// Igual salvo los ids (cada copia los regenera).
    static func sameRoutine(_ a: [WorkoutExercise], _ b: [WorkoutExercise]) -> Bool {
        let zero = UUID(uuidString: "00000000-0000-0000-0000-000000000000")!
        func strip(_ x: [WorkoutExercise]) -> [WorkoutExercise] {
            x.map { e in
                var n = e; n.id = zero
                n.sets = e.sets.map { s in var c = s; c.id = zero; c.done = false; c.target = nil; return c }
                return n
            }
        }
        return strip(a) == strip(b)
    }

    /// Guarda el entrenamiento en el historial. Devuelve false si no hay series completadas.
    func finishWorkout() -> Bool {
        NumberField.flush(toStore: true)
        guard var w = data.activeWorkout else { return false }
        let kept = w.exercises
        w.exercises = w.exercises.compactMap { ex in
            var e = ex
            e.sets = ex.sets.filter { $0.done }
            return e.sets.isEmpty ? nil : e
        }
        guard !w.exercises.isEmpty else { return false }
        w.end = Date()

        var newData = data
        newData.workouts.insert(w, at: 0)
        newData.workouts.sort { $0.start > $1.start }
        newData.activeWorkout = nil
        // Si cambió algo (ejercicios, series, pesos, reps, notas, descanso), la rutina queda así para la próxima vez.
        // Sin routineID (entrenos viejos o "Repetir") se busca la rutina por nombre.
        let ri = w.routineID.flatMap { rid in newData.routines.firstIndex(where: { $0.id == rid }) }
            ?? newData.routines.firstIndex(where: { $0.name == w.name })
        if let ri = ri {
            let updated = Store.updatedRoutine(with: kept)
            if !Store.sameRoutine(newData.routines[ri].exercises, updated) {
                newData.routines[ri].exercises = updated
            }
        }
        data = newData

        showActiveWorkout = false
        skipRest()
        autoBackupToGoogle()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in
            self?.lastFinished = w
        }
        return true
    }

    func saveAsRoutine(_ workout: Workout) {
        let exercises = workout.exercises.map { ex -> WorkoutExercise in
            var e = ex
            e.id = UUID()
            e.sets = ex.sets.map { s in
                var n = s
                n.id = UUID()
                n.done = false
                return n
            }
            return e
        }
        data.routines.append(Routine(name: workout.name, notes: workout.notes, exercises: exercises))
    }

    // MARK: - Temporizador de descanso

    func requestNotifications() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    func startRest(_ seconds: Int) {
        guard seconds > 0 else { return }
        restTotal = seconds
        rest.doneMessage = nil
        rest.nextMessage = RestMessages.random(after: rest.nextMessage)
        restEnd = Date().addingTimeInterval(TimeInterval(seconds))
        scheduleRestNotification()
    }

    func adjustRest(_ delta: Int) {
        guard let end = restEnd else { return }
        let newEnd = end.addingTimeInterval(TimeInterval(delta))
        if newEnd <= Date() {
            skipRest()
            return
        }
        restEnd = newEnd
        restTotal = max(1, restTotal + delta)
        scheduleRestNotification()
    }

    /// El usuario salta el descanso: sin vibración ni aviso.
    func skipRest() {
        restBuzz?.cancel()
        endRest()
    }

    /// El descanso llegó a cero: se cierra la barra y la vibración programada sigue su curso.
    func endRest() {
        if let end = restEnd, end.timeIntervalSinceNow < 0.5 {
            let m = rest.nextMessage
            withAnimation(.spring()) { rest.doneMessage = m }
            DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [rest] in
                if rest.doneMessage == m { withAnimation(.easeOut) { rest.doneMessage = nil } }
            }
        }
        restEnd = nil
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["forja.rest"])
    }

    /// Con la app abierta (en cualquier pantalla) el móvil vibra de verdad al acabar el descanso;
    /// en segundo plano avisa la notificación.
    private func scheduleRestBuzz() {
        restBuzz?.cancel()
        guard let end = restEnd else { return }
        let item = DispatchWorkItem {
            guard Date().timeIntervalSince(end) < 3 else { return } // la app estuvo dormida: ya avisó la notificación
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
        }
        restBuzz = item
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, end.timeIntervalSinceNow), execute: item)
    }

    func scheduleRestNotification() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: ["forja.rest"])
        scheduleRestBuzz()
        guard let end = restEnd else { return }
        let interval = end.timeIntervalSinceNow
        guard interval > 1 else { return }
        let content = UNMutableNotificationContent()
        content.title = "Descanso terminado"
        content.body = rest.nextMessage
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false)
        center.add(UNNotificationRequest(identifier: "forja.rest", content: content, trigger: trigger))
    }

    // MARK: - Estadísticas

    var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.firstWeekday = 2
        c.locale = Locale(identifier: "es_ES")
        return c
    }

    func weekStart(_ d: Date) -> Date {
        calendar.dateInterval(of: .weekOfYear, for: d)?.start ?? calendar.startOfDay(for: d)
    }

    func workouts(inWeekOf d: Date) -> [Workout] {
        let start = weekStart(d)
        guard let end = calendar.date(byAdding: .day, value: 7, to: start) else { return [] }
        return data.workouts.filter { $0.start >= start && $0.start < end }
    }

    func trainedDays(inWeekOf d: Date) -> [Bool] {
        let start = weekStart(d)
        var days = Array(repeating: false, count: 7)
        for w in workouts(inWeekOf: d) {
            let diff = calendar.dateComponents([.day], from: start, to: calendar.startOfDay(for: w.start)).day ?? -1
            if diff >= 0 && diff < 7 { days[diff] = true }
        }
        return days
    }

    func weekStreak() -> Int {
        var streak = 0
        var cursor = weekStart(Date())
        if workouts(inWeekOf: cursor).isEmpty {
            guard let prev = calendar.date(byAdding: .weekOfYear, value: -1, to: cursor) else { return 0 }
            cursor = prev
        }
        while !workouts(inWeekOf: cursor).isEmpty {
            streak += 1
            guard let prev = calendar.date(byAdding: .weekOfYear, value: -1, to: cursor) else { break }
            cursor = prev
        }
        return streak
    }

    func weeklyStats(weeks: Int = 8) -> [WeekStat] {
        let current = weekStart(Date())
        return (0..<weeks).reversed().compactMap { i in
            guard let start = calendar.date(byAdding: .weekOfYear, value: -i, to: current) else { return nil }
            let ws = workouts(inWeekOf: start)
            return WeekStat(start: start, volume: ws.reduce(0) { $0 + $1.volume }, count: ws.count)
        }
    }

    func muscleStats(days: Int = 30) -> [MuscleStat] {
        let since = Date().addingTimeInterval(-Double(days) * 86400)
        var counts: [MuscleGroup: Int] = [:]
        for w in data.workouts where w.start >= since {
            for e in w.exercises {
                guard let ex = exercise(e.exerciseID) else { continue }
                counts[ex.muscle, default: 0] += e.sets.filter { $0.type != .warmup }.count
            }
        }
        return MuscleGroup.allCases
            .compactMap { m in counts[m].map { MuscleStat(muscle: m, sets: $0) } }
            .sorted { $0.sets > $1.sets }
    }
}
