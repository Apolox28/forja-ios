import SwiftUI
import MapKit
import CoreLocation
import Combine

/// Punto de un recorrido guardado: posición, altitud y segundos en movimiento desde el inicio.
struct RoutePoint: Codable, Hashable {
    var lat: Double
    var lon: Double
    var alt: Double? = nil
    var t: Double? = nil
    var coordinate: CLLocationCoordinate2D { .init(latitude: lat, longitude: lon) }
}

enum GPSMode: String, CaseIterable, Identifiable {
    case run = "Correr", walk = "Caminar", bike = "Bici"
    var id: String { rawValue }
    /// Ejercicio de la biblioteca con el que se guarda (cuenta para la racha y el historial).
    var exerciseName: String { self == .bike ? "Ciclismo" : rawValue }
    var workoutName: String {
        switch self { case .run: return "Carrera"; case .walk: return "Caminata"; case .bike: return "Salida en bici" }
    }
}

// MARK: - Grabación

/// Graba el recorrido con el GPS: tiempo en movimiento, distancia, ritmo y parciales por km.
final class RouteTracker: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var points: [CLLocation] = []
    @Published var times: [Double] = []           // segundos en movimiento de cada punto
    @Published var meters: Double = 0
    @Published var splits: [TimeInterval] = []   // tiempo de cada km
    @Published var state = Phase.idle
    @Published var status: CLAuthorizationStatus
    @Published var speed: Double = 0             // m/s actual
    @Published var here: CLLocationCoordinate2D? = nil
    /// Pausa automática: 10 s sin moverse paran el cronómetro; al moverse sigue solo.
    @Published var autoPaused = false
    private var lastMoveAt = Date()
    private var idleTimer: Timer? = nil
    enum Phase { case idle, running, paused }

    private let manager = CLLocationManager()
    private(set) var startDate: Date? = nil
    private var activeBefore: TimeInterval = 0
    private var resumedAt: Date? = nil
    private var last: CLLocation? = nil
    private var anchor: CLLocation? = nil // último punto donde se detectó movimiento
    private var lastSplitAt: TimeInterval = 0
    var mode = GPSMode.walk
    private var savedAt = Date.distantPast
    /// Detenido más de 1 min: GPS en modo grueso para gastar menos batería hasta que vuelvas a moverte.
    private var lowPower = false
    /// Hay una grabación viva en este proceso (no se "recupera" la copia mientras tanto).
    static var recording = false

    override init() {
        status = manager.authorizationStatus
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters // 10 m basta para caminar o correr y gasta menos que Best
        manager.distanceFilter = 5
        manager.activityType = .fitness
    }

    func elapsed(at now: Date = Date()) -> TimeInterval {
        activeBefore + (resumedAt.map { max(0, now.timeIntervalSince($0)) } ?? 0)
    }

    func prepare() {
        if status == .notDetermined { manager.requestWhenInUseAuthorization() }
        manager.startUpdatingLocation() // para centrar el mapa antes de empezar
    }

    func start() {
        startDate = Date()
        resumedAt = Date()
        lastMoveAt = Date()
        state = .running
        RouteTracker.recording = true
        idleTimer?.invalidate()
        idleTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.checkIdle() }
        // Sigue grabando con la pantalla bloqueada (iOS muestra la píldora azul).
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
    }

    func pause() {
        activeBefore = elapsed()
        resumedAt = nil
        last = nil // al reanudar no se cuenta el tramo hecho en pausa
        state = .paused
        autoPaused = false
        checkpoint(force: true)
    }

    func resume() {
        resumedAt = Date()
        lastMoveAt = Date()
        state = .running
        autoPaused = false
    }

    /// Sin moverse 10 s: el tiempo se congela en el último movimiento (los 10 s de espera no cuentan).
    private func checkIdle() {
        if state == .running, autoPaused, Date().timeIntervalSince(lastMoveAt) >= 60 { setLowPower(true) }
        guard state == .running, !autoPaused, Date().timeIntervalSince(lastMoveAt) >= 10 else { return }
        activeBefore = elapsed(at: lastMoveAt)
        resumedAt = nil
        autoPaused = true
        checkpoint(force: true)
    }

    private func setLowPower(_ on: Bool) {
        guard on != lowPower else { return }
        lowPower = on
        manager.desiredAccuracy = on ? kCLLocationAccuracyHundredMeters : kCLLocationAccuracyNearestTenMeters
        manager.distanceFilter = on ? 25 : 5
    }

    /// Recorrido con un punto cada ~10 m (para guardar y para la copia de seguridad).
    func thinnedRoute() -> [RoutePoint] {
        var route: [RoutePoint] = []
        var lastKept: CLLocation? = nil
        for (i, p) in points.enumerated() where lastKept.map({ p.distance(from: $0) >= 10 }) ?? true || i == points.count - 1 {
            lastKept = p
            route.append(RoutePoint(lat: p.coordinate.latitude, lon: p.coordinate.longitude,
                                    alt: p.verticalAccuracy >= 0 ? p.altitude : nil, t: times[i]))
        }
        return route
    }

    /// Copia en disco cada 15 s: si el móvil se apaga, al abrir Forja se guarda hasta donde llegaste.
    func checkpoint(force: Bool = false) {
        guard let s = startDate, force || Date().timeIntervalSince(savedAt) >= 15 else { return }
        savedAt = Date()
        GPSCheckpoint(mode: mode.rawValue, start: s, end: Date(), seconds: elapsed(), meters: meters, route: thinnedRoute()).write()
    }

    private func moved(at date: Date) {
        // Con la pantalla bloqueada el temporizador puede dormir: se descuenta igual la parada.
        if !autoPaused, date.timeIntervalSince(lastMoveAt) >= 10 {
            activeBefore = elapsed(at: lastMoveAt)
            resumedAt = date
        }
        lastMoveAt = date
        if autoPaused {
            autoPaused = false
            resumedAt = date
        }
    }

    func stop() {
        idleTimer?.invalidate()
        idleTimer = nil
        checkIdle()
        if state == .running { pause() }
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        setLowPower(false)
        RouteTracker.recording = false
        GPSCheckpoint.clear()
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        status = m.authorizationStatus
        if status == .authorizedWhenInUse || status == .authorizedAlways { m.startUpdatingLocation() }
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locs: [CLLocation]) {
        for loc in locs {
            guard loc.horizontalAccuracy >= 0, abs(loc.timestamp.timeIntervalSinceNow) < 10 else { continue }
            if lowPower {
                // En ahorro basta una lectura gruesa que muestre movimiento para volver a precisión normal.
                if loc.speed >= 0.6 || (anchor.map { loc.distance(from: $0) > max(30, loc.horizontalAccuracy) } ?? true) { setLowPower(false) }
                continue
            }
            here = loc.coordinate
            // Lecturas imprecisas hacen saltos falsos: no cuentan para la distancia.
            guard loc.horizontalAccuracy <= 40 else { continue }
            speed = max(0, loc.speed)
            guard state == .running else { continue }
            // Se mueve si va a más de ~2 km/h o si se desplazó 4 m desde el último punto.
            // Se compara con el último punto de movimiento: entre lecturas seguidas caminando hay <4 m.
            if loc.speed >= 0.6 || (anchor.map { loc.distance(from: $0) >= 4 } ?? true) { anchor = loc; moved(at: loc.timestamp) }
            if autoPaused { continue }
            let t = elapsed(at: loc.timestamp)
            if let prev = last {
                meters += loc.distance(from: prev)
                if Int(meters / 1000) > splits.count {
                    splits.append(t - lastSplitAt)
                    lastSplitAt = t
                }
            }
            last = loc
            points.append(loc)
            times.append(t)
        }
        checkpoint()
    }

    /// Ritmo (s/km) a partir de metros y segundos; nil si aún no hay distancia.
    static func pace(seconds: TimeInterval, meters: Double) -> TimeInterval? {
        meters >= 50 ? seconds / (meters / 1000) : nil
    }

    static func paceText(_ secPerKm: TimeInterval?) -> String {
        guard let p = secPerKm, p.isFinite, p < 3600 else { return "–:––" }
        return Fmt.clock(p.rounded())
    }
}

// MARK: - Análisis del recorrido

/// Cálculos sobre un recorrido guardado: distancias, pendientes, velocidades, desnivel y parciales.
struct RouteStats {
    let points: [RoutePoint]
    let cum: [Double]          // metros acumulados en cada punto
    let grade: [Double]        // pendiente (%) suavizada en cada punto
    let speed: [Double]        // m/s en cada punto
    let hasTime: Bool
    let hasAlt: Bool

    init(_ points: [RoutePoint]) {
        self.points = points
        var c: [Double] = [0]
        for i in 1..<max(points.count, 1) {
            let a = CLLocation(latitude: points[i - 1].lat, longitude: points[i - 1].lon)
            let b = CLLocation(latitude: points[i].lat, longitude: points[i].lon)
            c.append(c[i - 1] + b.distance(from: a))
        }
        let cum = points.isEmpty ? [] : c
        let hasTime = points.count > 1 && points.allSatisfy { $0.t != nil }
        let hasAlt = points.count > 1 && points.allSatisfy { $0.alt != nil }
        self.cum = cum
        self.hasTime = hasTime
        self.hasAlt = hasAlt
        let n = points.count
        // Pendiente con ventana de ±25 m: la altitud del GPS es ruidosa punto a punto.
        var g = [Double](repeating: 0, count: n)
        if hasAlt {
            var lo = 0, hi = 0
            for i in 0..<n {
                while lo < i && cum[i] - cum[lo] > 25 { lo += 1 }
                if hi < i { hi = i }
                while hi < n - 1 && cum[hi] - cum[i] < 25 { hi += 1 }
                let d = cum[hi] - cum[lo]
                g[i] = d > 8 ? ((points[hi].alt ?? 0) - (points[lo].alt ?? 0)) / d * 100 : 0
            }
        }
        grade = g
        var s = [Double](repeating: 0, count: n)
        if hasTime {
            for i in 0..<n {
                let a = max(0, i - 3), b = min(n - 1, i + 3)
                let dt = (points[b].t ?? 0) - (points[a].t ?? 0)
                s[i] = dt > 0 ? (cum[b] - cum[a]) / dt : 0
            }
        }
        speed = s
    }

    var meters: Double { cum.last ?? 0 }
    var duration: Double { points.last?.t ?? 0 }
    var maxSpeed: Double { speed.max() ?? 0 }
    var maxGrade: Double { grade.max() ?? 0 }
    var minGrade: Double { grade.min() ?? 0 }

    /// Desnivel positivo y negativo (ignora subidas y bajadas de menos de 3 m: ruido del GPS).
    var elevation: (gain: Double, loss: Double) {
        guard hasAlt, var ref = points.first?.alt else { return (0, 0) }
        var gain = 0.0, loss = 0.0
        for p in points {
            guard let a = p.alt else { continue }
            if a - ref >= 3 { gain += a - ref; ref = a } else if ref - a >= 3 { loss += ref - a; ref = a }
        }
        return (gain, loss)
    }

    var altRange: (min: Double, max: Double)? {
        let alts = points.compactMap(\.alt)
        guard let lo = alts.min(), let hi = alts.max() else { return nil }
        return (lo, hi)
    }

    /// Tiempo de cada km completo (interpolando el instante en que se cruza cada km).
    var splits: [Double] {
        guard hasTime else { return [] }
        var out: [Double] = [], prevT = 0.0, km = 1
        for i in 1..<max(points.count, 1) where cum[i] >= Double(km) * 1000 {
            let d0 = cum[i - 1], d1 = cum[i], t0 = points[i - 1].t ?? 0, t1 = points[i].t ?? 0
            let tk = t0 + (t1 - t0) * (Double(km) * 1000 - d0) / max(d1 - d0, 0.001)
            out.append(tk - prevT)
            prevT = tk
            km += 1
        }
        return out
    }

    /// Índice del punto en el instante `t` (o en la fracción de distancia si no hay tiempos).
    func index(atFraction f: Double) -> Int {
        guard points.count > 1 else { return 0 }
        if hasTime {
            let target = f * duration
            var lo = 0, hi = points.count - 1
            while lo < hi { let m = (lo + hi) / 2; if (points[m].t ?? 0) < target { lo = m + 1 } else { hi = m } }
            return lo
        }
        return min(points.count - 1, Int(f * Double(points.count - 1)))
    }

    /// Punto exacto entre dos lecturas del GPS: la repetición avanza suave, sin saltos de punto en punto.
    func coordinate(atFraction f: Double) -> CLLocationCoordinate2D {
        guard points.count > 1 else { return points.first?.coordinate ?? CLLocationCoordinate2D() }
        var a = 0, b = 1, k = 0.0
        if hasTime {
            b = max(1, index(atFraction: f)); a = b - 1
            let ta = points[a].t ?? 0, tb = points[b].t ?? 0
            k = tb > ta ? (f * duration - ta) / (tb - ta) : 1
        } else {
            let x = f * Double(points.count - 1)
            a = min(points.count - 2, Int(x)); b = a + 1; k = x - Double(a)
        }
        k = min(1, max(0, k))
        let p = points[a].coordinate, q = points[b].coordinate
        return CLLocationCoordinate2D(latitude: p.latitude + (q.latitude - p.latitude) * k,
                                      longitude: p.longitude + (q.longitude - p.longitude) * k)
    }

    /// 0 = llano (claro), 1 = normal, 2 = mucha pendiente (oscuro). Sube o baja: cuenta la inclinación real.
    static func band(_ grade: Double) -> Int { abs(grade) < 2 ? 0 : (abs(grade) < 6 ? 1 : 2) }

    /// Ritmo de cada punto comparado con tu propio recorrido: 0 = rápido (tercio más veloz), 1 = normal, 2 = lento.
    var paceBands: [Int] {
        let moving = speed.filter { $0 > 0.3 }.sorted()
        guard hasTime, moving.count > 5 else { return [] }
        let lo = moving[moving.count / 3], hi = moving[moving.count * 2 / 3]
        return speed.map { $0 >= hi ? 0 : ($0 >= lo ? 1 : 2) }
    }

    static func paceColors(_ base: UIColor) -> [UIColor] { [.systemGreen, base, .systemOrange] }

    /// Tramos del recorrido coloreados por pendiente (tonos del color de acento) o por ritmo (verde rápido, naranja lento).
    func segments(base: UIColor, byPace: Bool = false) -> [(coords: [CLLocationCoordinate2D], color: UIColor)] {
        guard points.count > 1 else { return [] }
        let colors = byPace ? RouteStats.paceColors(base)
            : [RouteStats.shade(base, by: 0), RouteStats.shade(base, by: 1), RouteStats.shade(base, by: 2)]
        let bands = byPace ? paceBands : (hasAlt ? grade.map(RouteStats.band) : [])
        guard bands.count == points.count else { return [(points.map(\.coordinate), colors[1])] }
        var out: [(coords: [CLLocationCoordinate2D], color: UIColor)] = []
        var cur = [points[0].coordinate], band = bands[0]
        for i in 1..<points.count {
            cur.append(points[i].coordinate)
            let b = bands[i]
            if b != band { out.append((cur, colors[band])); cur = [points[i].coordinate]; band = b }
        }
        if cur.count > 1 { out.append((cur, colors[band])) }
        return out
    }

    static func shade(_ c: UIColor, by band: Int) -> UIColor {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        c.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
        switch band {
        case 0: return UIColor(hue: h, saturation: s * 0.45, brightness: min(1, b * 1.15 + 0.1), alpha: 1)
        case 2: return UIColor(hue: h, saturation: min(1, s * 1.1), brightness: b * 0.55, alpha: 1)
        default: return UIColor(hue: h, saturation: s, brightness: b, alpha: 1)
        }
    }
}

// MARK: - Resumen corto y récords (para el historial)

/// Lo esencial de una salida con GPS, calculado una sola vez por entrenamiento.
struct RouteDigest {
    let meters: Double
    let seconds: Double
    let gain: Double
    let maxAlt: Double?
    let maxGrade: Double
    var pace: Double? { RouteTracker.pace(seconds: seconds, meters: meters) }

    private static var cache: [UUID: RouteDigest] = [:]

    static func of(_ w: Workout) -> RouteDigest? {
        guard let route = w.route else { return nil }
        if let hit = cache[w.id] { return hit }
        let st = RouteStats(route)
        let set = w.exercises.first?.sets.first
        let d = RouteDigest(meters: st.meters > 0 ? st.meters : (set?.distance ?? 0) * 1000,
                            seconds: st.duration > 0 ? st.duration : Double(set?.seconds ?? 0),
                            gain: st.elevation.gain,
                            maxAlt: st.altRange?.max,
                            maxGrade: st.hasAlt ? st.maxGrade : 0)
        cache[w.id] = d
        return d
    }

    /// Récords que bate esta salida frente a las anteriores del mismo tipo (la primera no cuenta).
    static func records(for w: Workout, in all: [Workout]) -> [String] {
        guard let d = of(w) else { return [] }
        let kind = w.exercises.first?.exerciseID
        let prior = all.filter { $0.id != w.id && $0.start < w.start && $0.route != nil && $0.exercises.first?.exerciseID == kind }
            .compactMap(of)
        guard !prior.isEmpty else { return [] }
        var out: [String] = []
        if d.meters > 0, d.meters > prior.map(\.meters).max() ?? 0 { out.append("📏 Mayor distancia") }
        if d.seconds > prior.map(\.seconds).max() ?? 0 { out.append("⏱ Más tiempo") }
        if let a = d.maxAlt, a > prior.compactMap(\.maxAlt).max() ?? -.infinity { out.append("🏔 Mayor altitud") }
        if d.maxGrade > (prior.map(\.maxGrade).max() ?? 0) + 0.5 { out.append("📐 Mayor inclinación") }
        if d.gain > 0, d.gain > prior.map(\.gain).max() ?? 0 { out.append("⛰ Más desnivel") }
        let paces = prior.filter { $0.meters >= 1000 }.compactMap(\.pace)
        if d.meters >= 1000, let p = d.pace, let best = paces.min(), p < best { out.append("⚡ Mejor ritmo") }
        return out
    }
}

/// Tarjeta del historial para correr, caminar o bici: mapa con colores, datos y récords.
struct RouteWorkoutCard: View {
    @EnvironmentObject var store: Store
    let workout: Workout

    var isBike: Bool {
        guard let id = workout.exercises.first?.exerciseID, let ex = store.exercise(id) else { return false }
        return ExerciseSeed.pattern(for: ex) == .bike
    }

    var body: some View {
        let d = RouteDigest.of(workout)
        let recs = RouteDigest.records(for: workout, in: store.data.workouts)
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(workout.name).font(.headline).lineLimit(1)
                Text(Fmt.shortDate(workout.start)).font(.caption).foregroundColor(.secondary)
            }
            if let route = workout.route, !route.isEmpty {
                RouteMap(segments: RouteStats(route).segments(base: UIColor(Color.brand)), follow: false,
                         marker: route.count == 1 ? route[0].coordinate : nil)
                    .frame(height: 160)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .allowsHitTesting(false)
            }
            HStack(alignment: .top, spacing: 0) {
                stat("Distancia", String(format: "%.2f km", (d?.meters ?? 0) / 1000))
                stat("Tiempo", Fmt.clock(d?.seconds ?? 0))
                if isBike {
                    let s = d.map { $0.seconds > 0 ? $0.meters / $0.seconds * 3.6 : 0 } ?? 0
                    stat("Velocidad", String(format: "%.1f km/h", s))
                } else {
                    stat("Ritmo", "\(RouteTracker.paceText(d?.pace))/km")
                }
                if let g = d?.gain, g > 0 { stat("Desnivel", "+\(Int(g.rounded())) m") }
            }
            if !recs.isEmpty {
                Text(recs.joined(separator: "  ·  "))
                    .font(.caption.bold())
                    .foregroundColor(.orange)
            }
        }
        .padding(.vertical, 8)
    }

    func stat(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundColor(.secondary)
            Text(value).font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Pantalla de grabación

struct GPSActivityView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @StateObject var tracker = RouteTracker()
    @State var mode = GPSMode.run
    @State var confirmEnd = false
    @State var finishedID: UUID? = nil
    /// Recorrido anterior que se muestra en gris para volver a hacerlo.
    @State var guide: Workout? = nil
    @State var showRoutes = false
    @State var showChecklist = false
    @AppStorage("gpsChecklistHidden") var checklistHidden = false

    var savedRoutes: [Workout] { store.data.workouts.filter { ($0.route?.count ?? 0) > 1 } }

    var body: some View {
        NavigationView {
            Group {
                if let id = finishedID, let w = store.data.workouts.first(where: { $0.id == id }) {
                    RouteSummaryView(workout: w)
                        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } } }
                } else {
                    recorder
                }
            }
        }
        .navigationViewStyle(.stack)
    }

    var recorder: some View {
        VStack(spacing: 0) {
            RouteMap(segments: (guide?.route.map { [($0.map(\.coordinate), UIColor.systemGray.withAlphaComponent(0.7))] } ?? [])
                        + (tracker.points.count > 1 ? [(tracker.points.map(\.coordinate), UIColor(Color.brand))] : []),
                     follow: true, center: tracker.here, marker: tracker.here, dog: true,
                     heading: liveHeading)
                .frame(maxHeight: .infinity)
                .overlay(alignment: .top) {
                    if let g = guide, tracker.status != .denied {
                        HStack {
                            Image(systemName: "point.topleft.down.curvedto.point.bottomright.up")
                            Text("Siguiendo: \(g.name) · \(Fmt.shortDate(g.start)) · \(String(format: "%.2f", (RouteDigest.of(g)?.meters ?? 0) / 1000)) km")
                                .lineLimit(1)
                            if tracker.state == .idle {
                                Button { guide = nil } label: { Image(systemName: "xmark.circle.fill") }
                            }
                        }
                        .font(.footnote.bold())
                        .padding(10)
                        .background(.regularMaterial, in: Capsule())
                        .padding()
                    }
                    if tracker.status == .denied || tracker.status == .restricted {
                        Text("Activa la ubicación para Forja en Ajustes → Privacidad → Localización.")
                            .font(.footnote).padding(10)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                            .padding()
                    }
                }
            panel
        }
        .navigationTitle(tracker.state == .idle ? "Actividad con GPS" : mode.workoutName)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                if tracker.state == .idle { Button("Cerrar") { tracker.stop(); dismiss() } }
            }
        }
        .onAppear { tracker.prepare() }
        .sheet(isPresented: $showRoutes) { routesSheet.environmentObject(store) }
        .background(Color.clear.sheet(isPresented: $showChecklist) {
            GPSChecklistSheet(mode: mode, onStart: { showChecklist = false; begin() },
                              onNeverShow: { checklistHidden = true; showChecklist = false; begin() })
        })
        .confirmationDialog("¿Terminar la actividad?", isPresented: $confirmEnd, titleVisibility: .visible) {
            Button("Terminar y guardar") { save() }
            Button("Descartar", role: .destructive) { tracker.stop(); dismiss() }
            Button("Seguir", role: .cancel) {}
        }
    }

    var panel: some View {
        VStack(spacing: 14) {
            if tracker.state == .idle {
                Picker("Actividad", selection: $mode) {
                    ForEach(GPSMode.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                if !savedRoutes.isEmpty {
                    HStack(spacing: 10) {
                        Button {
                            if let w = savedRoutes.first(where: { $0.name == mode.workoutName }) ?? savedRoutes.first { follow(w) }
                        } label: {
                            Label("Repetir el último", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity)
                        }
                        Button { showRoutes = true } label: {
                            Label("Recorridos guardados", systemImage: "map").frame(maxWidth: .infinity)
                        }
                    }
                    .font(.subheadline.bold())
                    .buttonStyle(.bordered)
                }
            }
            TimelineView(.periodic(from: Date(), by: 1)) { ctx in
                let t = tracker.elapsed(at: ctx.date)
                HStack {
                    StatTile(title: "Tiempo", value: Fmt.clock(t))
                    StatTile(title: "Distancia", value: "\(String(format: "%.2f", tracker.meters / 1000)) km")
                    if mode == .bike {
                        StatTile(title: "Velocidad", value: "\(String(format: "%.1f", tracker.speed * 3.6)) km/h")
                    } else {
                        StatTile(title: "Ritmo medio", value: "\(RouteTracker.paceText(RouteTracker.pace(seconds: t, meters: tracker.meters)))/km")
                    }
                }
            }
            if !tracker.splits.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(Array(tracker.splits.enumerated()), id: \.offset) { s in
                            Text("km \(s.offset + 1): \(Fmt.clock(s.element.rounded()))")
                                .font(.caption.monospacedDigit())
                                .padding(.horizontal, 10).padding(.vertical, 6)
                                .background(Capsule().fill(Color(.tertiarySystemFill)))
                        }
                    }
                }
            }
            HStack(spacing: 12) {
                switch tracker.state {
                case .idle:
                    bigButton("Empezar", "play.fill", .brand) { if checklistHidden { begin() } else { showChecklist = true } }
                        .disabled(tracker.status == .denied || tracker.status == .restricted)
                case .running:
                    if tracker.autoPaused {
                        Label("Pausa automática: muévete para seguir", systemImage: "pause.circle")
                            .font(.subheadline.bold())
                            .foregroundColor(.orange)
                            .frame(maxWidth: .infinity)
                    }
                    bigButton("Pausar", "pause.fill", .orange) { tracker.pause() }
                case .paused:
                    bigButton("Seguir", "play.fill", .brand) { tracker.resume() }
                    bigButton("Terminar", "stop.fill", .red) { confirmEnd = true }
                }
            }
        }
        .padding()
        .background(.bar)
    }

    /// Rumbo de los últimos metros (para que el perrito mire hacia donde vas).
    var liveHeading: Double {
        let p = tracker.points
        guard p.count > 1 else { return 90 }
        return RouteMap.heading(p[max(0, p.count - 4)].coordinate, p[p.count - 1].coordinate)
    }

    func begin() { tracker.mode = mode; tracker.start() }

    func follow(_ w: Workout) {
        guide = w
        if let m = GPSMode.allCases.first(where: { $0.workoutName == w.name }) { mode = m }
    }

    var routesSheet: some View {
        NavigationView {
            List(savedRoutes) { w in
                Button { follow(w); showRoutes = false } label: { RouteWorkoutCard(workout: w) }
                    .buttonStyle(.plain)
            }
            .navigationTitle("Recorridos guardados")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cerrar") { showRoutes = false } } }
        }
    }

    func bigButton(_ title: String, _ icon: String, _ color: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.headline)
                .foregroundColor(.white)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(RoundedRectangle(cornerRadius: 16).fill(color))
        }
        .buttonStyle(.plain)
    }

    /// Se guarda como un entrenamiento normal: aparece en el historial y cuenta para la racha.
    func save() {
        tracker.stop()
        let seconds = tracker.elapsed()
        guard seconds >= 5, let start = tracker.startDate else { dismiss(); return }
        guard let w = store.saveRoute(mode: mode, start: start, end: Date(), seconds: seconds,
                                      meters: tracker.meters, route: tracker.thinnedRoute()) else { dismiss(); return }
        finishedID = w.id
    }
}

/// Recordatorio antes de salir; se puede ocultar para siempre.
struct GPSChecklistSheet: View {
    let mode: GPSMode
    let onStart: () -> Void
    let onNeverShow: () -> Void
    @State var checked = Set<String>()

    var items: [(String, String)] {
        var list = [("drop.fill", "Agua"), ("key.fill", "Llaves"), ("battery.100", "Teléfono con batería"),
                    ("person.text.rectangle", "Documento o dinero"), ("headphones", "Auriculares"),
                    ("sun.max.fill", "Protector solar o gorra")]
        if mode == .bike { list += [("bicycle", "Casco"), ("lightbulb.fill", "Luces"), ("wrench.fill", "Inflador o parche")] }
        if mode == .run { list += [("shoe.fill", "Cordones bien atados")] }
        return list
    }

    var body: some View {
        NavigationView {
            List {
                Section(footer: Text("Toca lo que ya llevas.")) {
                    ForEach(items, id: \.1) { item in
                        Button {
                            if checked.contains(item.1) { checked.remove(item.1) } else { checked.insert(item.1) }
                        } label: {
                            HStack {
                                Image(systemName: item.0).foregroundColor(.brand).frame(width: 28)
                                Text(item.1).foregroundColor(.primary)
                                Spacer()
                                Image(systemName: checked.contains(item.1) ? "checkmark.circle.fill" : "circle")
                                    .foregroundColor(checked.contains(item.1) ? .green : .secondary)
                                    .font(.title3)
                            }
                        }
                    }
                }
                Section {
                    Button(action: onStart) {
                        Label("Empezar", systemImage: "play.fill").font(.headline).frame(maxWidth: .infinity)
                    }
                    Button(action: onNeverShow) {
                        Text("Empezar y no volver a mostrar").frame(maxWidth: .infinity)
                    }
                    .foregroundColor(.secondary)
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("¿Llevas todo?")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

// MARK: - Resumen y repetición

struct RouteSummaryView: View {
    @EnvironmentObject var store: Store
    let workout: Workout
    @State var progress = 0.0
    @State var playing = false
    @State var speedX = 1
    /// Récords y tramos de color se calculan una vez: la repetición redibuja 30 veces por segundo.
    @State var recs: [String] = []
    @State var segs: [(coords: [CLLocationCoordinate2D], color: UIColor)] = []
    /// Colorear el mapa por ritmo (dónde vas más lento o rápido) en vez de por pendiente.
    @State var byPace = false
    let ticker = Timer.publish(every: 1.0 / 30, on: .main, in: .common).autoconnect()

    /// Se calcula una vez por recorrido: la repetición redibuja 30 veces por segundo.
    var stats: RouteStats {
        let n = workout.route?.count ?? 0
        if let c = RouteSummaryView.statsCache, c.id == workout.id, c.count == n { return c.stats }
        let st = RouteStats(workout.route ?? [])
        RouteSummaryView.statsCache = (workout.id, n, st)
        return st
    }
    private static var statsCache: (id: UUID, count: Int, stats: RouteStats)? = nil
    var set: WorkoutSet? { workout.exercises.first?.sets.first }
    var isBike: Bool {
        guard let id = workout.exercises.first?.exerciseID, let ex = store.exercise(id) else { return false }
        return ExerciseSeed.pattern(for: ex) == .bike
    }
    var gpsMode: GPSMode { isBike ? .bike : (GPSMode.allCases.first { $0.workoutName == workout.name } ?? .walk) }

    /// MET según velocidad (Compendio de actividades físicas) × peso × horas.
    static func kcal(mode: GPSMode, meters: Double, seconds: Double, gain: Double, kg: Double) -> Double {
        guard seconds > 0 else { return 0 }
        let kmh = meters / seconds * 3.6
        let met: Double
        switch mode {
        case .walk: met = kmh < 3.2 ? 2.0 : kmh < 4.8 ? 3.0 : kmh < 5.6 ? 3.8 : kmh < 6.4 ? 4.8 : 6.0
        case .run: met = max(6.0, kmh * 1.0)
        case .bike: met = kmh < 16 ? 4.0 : kmh < 19 ? 6.8 : kmh < 22 ? 8.0 : kmh < 25 ? 10.0 : 12.0
        }
        // Subir cuesta cuesta: ~1 kcal extra por kg y por 100 m de desnivel positivo (aprox.).
        return met * kg * seconds / 3600 + kg * gain / 100
    }

    @ViewBuilder
    func moreData(_ st: RouteStats) -> some View {
        let meters = st.meters > 0 ? st.meters : (set?.distance ?? 0) * 1000
        let secs = st.duration > 0 ? st.duration : Double(set?.seconds ?? 0)
        let kg = store.lastBodyWeightKg > 0 ? store.lastBodyWeightKg : 70
        let gain = st.hasAlt ? st.elevation.gain : 0
        let kcal = RouteSummaryView.kcal(mode: gpsMode, meters: meters, seconds: secs, gain: gain, kg: kg)
        let stopped = max(0, (workout.end ?? workout.start).timeIntervalSince(workout.start) - secs)
        Section(header: Text("Más datos"),
                footer: Text(store.lastBodyWeightKg > 0 ? "Calorías estimadas con tu último peso (\(Int(kg)) kg)."
                             : "Calorías estimadas para 70 kg: registra tu peso en Medidas corporales para afinarlas.")) {
            HStack {
                StatTile(title: "Calorías", value: "\(Int(kcal.rounded())) kcal")
                if gpsMode == .bike {
                    StatTile(title: "Pedaladas aprox.", value: Fmt.int(secs / 60 * 75))
                } else {
                    StatTile(title: "Pasos aprox.", value: Fmt.int(meters / (gpsMode == .run ? 1.1 : 0.75)))
                }
            }
            HStack {
                StatTile(title: "Tiempo detenido", value: Fmt.clock(stopped))
                StatTile(title: "Pisos subidos", value: "\(Int((gain / 3).rounded()))")
            }
            if kcal >= 60 {
                Text("Equivale a \(Fmt.num((kcal / 250 * 10).rounded() / 10)) donas 🍩 o \(Fmt.num((kcal / 90 * 10).rounded() / 10)) plátanos 🍌")
                    .font(.subheadline).foregroundColor(.secondary)
            }
        }
    }

    /// Segundos que dura la repetición entera: x1 50 s, x2 15 s, x3 7 s.
    var replaySeconds: Double { speedX == 1 ? 50 : speedX == 2 ? 15 : 7 }

    var body: some View {
        let st = stats
        let i = st.index(atFraction: progress)
        List {
            Section {
                RouteMap(segments: segs, follow: false,
                         marker: st.points.isEmpty ? nil : st.coordinate(atFraction: progress), dog: true,
                         // rumbo con varios puntos a cada lado: no gira de golpe por el ruido del GPS
                         heading: st.points.count < 2 ? 90 : RouteMap.heading(st.points[max(0, i - 6)].coordinate, st.points[min(st.points.count - 1, i + 6)].coordinate))
                    .frame(height: 300)
                    .listRowInsets(EdgeInsets())
                if st.points.count > 1 { replayControls(st, i) }
                if st.hasTime && st.hasAlt {
                    Picker("Colorear por", selection: $byPace) {
                        Text("Pendiente").tag(false); Text("Ritmo").tag(true)
                    }
                    .pickerStyle(.segmented)
                }
                legend(st)
            }
            RouteSceneSection(workout: workout, mode: gpsMode)
            if !recs.isEmpty {
                Section(header: Text("Récords 🏅")) {
                    ForEach(recs, id: \.self) { Text($0).font(.headline) }
                }
            }
            Section(header: Text("Resumen")) {
                let meters = st.meters > 0 ? st.meters : (set?.distance ?? 0) * 1000
                let secs = st.duration > 0 ? st.duration : Double(set?.seconds ?? 0)
                HStack {
                    StatTile(title: "Distancia", value: String(format: "%.2f km", meters / 1000))
                    StatTile(title: "Tiempo", value: Fmt.clock(secs))
                }
                HStack {
                    if isBike {
                        StatTile(title: "Vel. media", value: String(format: "%.1f km/h", secs > 0 ? meters / secs * 3.6 : 0))
                    } else {
                        StatTile(title: "Ritmo medio", value: "\(RouteTracker.paceText(RouteTracker.pace(seconds: secs, meters: meters)))/km")
                    }
                    StatTile(title: "Vel. máxima", value: String(format: "%.1f km/h", st.maxSpeed * 3.6))
                }
                if st.hasAlt {
                    let e = st.elevation
                    HStack {
                        StatTile(title: "Desnivel +", value: "\(Int(e.gain.rounded())) m")
                        StatTile(title: "Desnivel −", value: "\(Int(e.loss.rounded())) m")
                    }
                    HStack {
                        StatTile(title: "Subida máx.", value: String(format: "%.0f %%", max(0, st.maxGrade)))
                        StatTile(title: "Bajada máx.", value: String(format: "%.0f %%", max(0, -st.minGrade)))
                    }
                    if let r = st.altRange {
                        Text("Altitud entre \(Int(r.min)) y \(Int(r.max)) m").font(.subheadline).foregroundColor(.secondary)
                    }
                }
            }
            moreData(st)
            let splits = st.splits
            if !splits.isEmpty {
                Section(header: Text("Parciales por km")) {
                    let fast = splits.min() ?? 1, slow = splits.max() ?? 1
                    ForEach(Array(splits.enumerated()), id: \.offset) { s in
                        HStack {
                            Text("km \(s.offset + 1)").frame(width: 50, alignment: .leading)
                            GeometryReader { g in
                                Capsule().fill(s.element == fast ? Color.green : (s.element == slow ? Color.orange : Color.brand))
                                    .frame(width: max(8, g.size.width * CGFloat(fast / s.element)))
                            }
                            .frame(height: 10)
                            Text(Fmt.clock(s.element.rounded())).font(.subheadline.monospacedDigit())
                        }
                    }
                    Text("Verde: tu km más rápido · Naranja: el más lento").font(.caption).foregroundColor(.secondary)
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(workout.name)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            // Sin altitud, el mapa muestra directamente el ritmo.
            if !st.hasAlt && st.hasTime { byPace = true }
            if segs.isEmpty { segs = st.segments(base: UIColor(Color.brand), byPace: byPace) }
            recs = RouteDigest.records(for: workout, in: store.data.workouts)
        }
        .onChange(of: byPace) { segs = st.segments(base: UIColor(Color.brand), byPace: $0) }
        .onReceive(ticker) { _ in
            guard playing else { return }
            progress = min(1, progress + 1 / (30 * replaySeconds))
            if progress >= 1 { playing = false }
        }
    }

    func replayControls(_ st: RouteStats, _ i: Int) -> some View {
        VStack(spacing: 10) {
            HStack {
                StatTile(title: "Tiempo", value: Fmt.clock(st.points[i].t ?? 0))
                StatTile(title: "Distancia", value: String(format: "%.2f km", st.cum[i] / 1000))
                if st.hasTime {
                    if isBike {
                        StatTile(title: "Velocidad", value: String(format: "%.1f km/h", st.speed[i] * 3.6))
                    } else {
                        StatTile(title: "Ritmo", value: RouteTracker.paceText(st.speed[i] > 0.3 ? 1000 / st.speed[i] : nil))
                    }
                }
                if st.hasAlt { StatTile(title: "Pendiente", value: String(format: "%.0f %%", st.grade[i])) }
            }
            if st.hasAlt { ElevationProfile(stats: st, marker: i).frame(height: 60) }
            HStack(spacing: 12) {
                Button {
                    if progress >= 1 { progress = 0 }
                    playing.toggle()
                } label: {
                    Image(systemName: playing ? "pause.circle.fill" : "play.circle.fill").font(.system(size: 34))
                }
                .buttonStyle(.borderless)
                Slider(value: $progress, in: 0...1)
                Picker("Velocidad", selection: $speedX) {
                    Text("x1").tag(1); Text("x2").tag(2); Text("x3").tag(3)
                }
                .pickerStyle(.segmented)
                .frame(width: 120)
            }
        }
        .padding(.vertical, 6)
    }

    func legend(_ st: RouteStats) -> some View {
        let base = UIColor(Color.brand)
        let pace = byPace && st.hasTime
        let colors = pace ? RouteStats.paceColors(base) : (0..<3).map { RouteStats.shade(base, by: $0) }
        let names = pace ? ["Más rápido", "Normal", "Más lento"] : ["Llano", "Pendiente media", "Mucha pendiente"]
        return HStack(spacing: 14) {
            ForEach(0..<3) { b in
                HStack(spacing: 5) {
                    Capsule().fill(Color(colors[b])).frame(width: 18, height: 6)
                    Text(names[b]).font(.caption).foregroundColor(.secondary)
                }
            }
        }
    }
}

/// Perfil de altitud del recorrido con la posición de la repetición.
struct ElevationProfile: View {
    let stats: RouteStats
    let marker: Int

    var body: some View {
        GeometryReader { g in
            let alts = stats.points.map { $0.alt ?? 0 }
            let lo = alts.min() ?? 0, hi = max((alts.max() ?? 1), lo + 5)
            let total = max(stats.meters, 1)
            let pt = { (i: Int) -> CGPoint in
                CGPoint(x: g.size.width * CGFloat(stats.cum[i] / total),
                        y: g.size.height * CGFloat(1 - (alts[i] - lo) / (hi - lo)))
            }
            ZStack(alignment: .topLeading) {
                Path { p in
                    p.move(to: CGPoint(x: 0, y: g.size.height))
                    for i in alts.indices { p.addLine(to: pt(i)) }
                    p.addLine(to: CGPoint(x: g.size.width, y: g.size.height))
                }
                .fill(Color.brand.opacity(0.25))
                if alts.indices.contains(marker) {
                    Circle().fill(Color.brand).frame(width: 10, height: 10)
                        .position(pt(marker))
                }
            }
        }
    }
}

// MARK: - Mapa

/// Mapa con el recorrido por tramos de color. `follow`: en vivo (se acerca a tu posición); si no, encuadra la ruta.
struct RouteMap: UIViewRepresentable {
    var segments: [(coords: [CLLocationCoordinate2D], color: UIColor)]
    var follow: Bool
    var center: CLLocationCoordinate2D? = nil
    var marker: CLLocationCoordinate2D? = nil
    /// El marcador es el perrito 3D caminando junto a la línea; heading = rumbo en grados (0 norte, 90 este).
    var dog = false
    var heading = 90.0

    static func heading(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) -> Double {
        let dx = (b.longitude - a.longitude) * cos(a.latitude * .pi / 180), dy = b.latitude - a.latitude
        guard dx != 0 || dy != 0 else { return 90 }
        let deg = atan2(dx, dy) * 180 / .pi
        return deg < 0 ? deg + 360 : deg
    }

    final class ColoredLine: MKPolyline { var color = UIColor.systemRed }

    func makeUIView(context: Context) -> FitMap {
        let m = FitMap()
        m.delegate = context.coordinator
        m.showsUserLocation = follow && !dog
        m.isRotateEnabled = !dog // el perrito se dibuja con el norte arriba
        return m
    }

    /// Encuadrar con tamaño cero (recién creado dentro de una lista) deja el mapa en blanco:
    /// se guarda el encuadre y se aplica cuando ya tiene tamaño.
    final class FitMap: MKMapView {
        var pendingFit: MKMapRect? { didSet { setNeedsLayout() } }
        override func layoutSubviews() {
            super.layoutSubviews()
            guard let r = pendingFit, bounds.width > 0, bounds.height > 0 else { return }
            pendingFit = nil
            setVisibleMapRect(r, edgePadding: .init(top: 30, left: 30, bottom: 30, right: 30), animated: false)
        }
    }

    func updateUIView(_ m: FitMap, context: Context) {
        let c = context.coordinator
        // Se acerca la primera vez que hay posición (antes salía el mapa del país entero).
        if follow, !c.centered, let here = center {
            c.centered = true
            m.setRegion(MKCoordinateRegion(center: here, latitudinalMeters: 450, longitudinalMeters: 450), animated: false)
            if !dog { m.setUserTrackingMode(.follow, animated: false) } // follow activa el punto azul
        }
        // Por componentes (no por instancia): el color se crea de nuevo en cada redibujado.
        let key = segments.reduce(segments.count) { acc, s in
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            s.color.getRed(&r, green: &g, blue: &b, alpha: &a)
            return acc &* 31 &+ s.coords.count &+ Int(r * 255) &* 65536 &+ Int(g * 255) &* 256 &+ Int(b * 255)
        }
        if key != c.drawn {
            c.drawn = key
            m.removeOverlays(m.overlays)
            var rect = MKMapRect.null
            for s in segments where s.coords.count > 1 {
                let line = ColoredLine(coordinates: s.coords, count: s.coords.count)
                line.color = s.color
                m.addOverlay(line)
                rect = rect.union(line.boundingMapRect)
            }
            // Con un solo punto no hay línea: se encuadra ~300 m alrededor de él.
            if rect.isNull, let p = marker ?? segments.first?.coords.first {
                let pt = MKMapPoint(p), d = 300 * MKMapPointsPerMeterAtLatitude(p.latitude)
                rect = MKMapRect(x: pt.x - d / 2, y: pt.y - d / 2, width: d, height: d)
            }
            if !follow, !rect.isNull { m.pendingFit = rect }
        }
        if let mk = marker {
            if c.pin == nil { let p = MKPointAnnotation(); c.pin = p; m.addAnnotation(p) }
            c.pin?.coordinate = mk
            if follow, dog { m.setCenter(mk, animated: true) }
        }
        c.dog = dog
        c.heading = heading
        if let mk = marker, let p = c.pin { (m.view(for: p) as? DogMarkerView)?.walk(to: mk, heading: heading) }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var drawn = -1
        var centered = false
        var pin: MKPointAnnotation? = nil
        var dog = false
        var heading = 90.0

        func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
            let r = MKPolylineRenderer(overlay: overlay)
            r.strokeColor = (overlay as? ColoredLine)?.color ?? UIColor(Color.brand)
            r.lineWidth = 5
            r.lineCap = .round
            return r
        }

        func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
            guard annotation is MKPointAnnotation else { return nil }
            if dog {
                let v = DogMarkerView(annotation: annotation, reuseIdentifier: "dog")
                v.walk(to: annotation.coordinate, heading: heading)
                return v
            }
            let v = mapView.dequeueReusableAnnotationView(withIdentifier: "pin") ?? MKAnnotationView(annotation: annotation, reuseIdentifier: "pin")
            v.annotation = annotation
            let size: CGFloat = 16
            v.image = UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { ctx in
                UIColor.white.setFill(); ctx.cgContext.fillEllipse(in: CGRect(x: 0, y: 0, width: size, height: size))
                UIColor(Color.brand).setFill(); ctx.cgContext.fillEllipse(in: CGRect(x: 3, y: 3, width: size - 6, height: size - 6))
            }
            return v
        }
    }
}

// MARK: - Progreso de cardio

/// Kilómetros por semana (últimas 8) de correr, caminar y bici, en la pestaña Progreso.
struct CardioProgressSection: View {
    @EnvironmentObject var store: Store
    @State var mode: GPSMode? = nil
    @State var selected: Int? = nil
    @State var byDay = true

    func kind(_ e: WorkoutExercise) -> GPSMode? {
        guard let ex = store.exercise(e.exerciseID), ex.kind == .distanceTime else { return nil }
        switch ExerciseSeed.pattern(for: ex) {
        case .run: return .run
        case .walk: return .walk
        case .bike: return .bike
        default: return nil
        }
    }

    /// Km de cada una de las últimas 8 semanas (la última es la actual).
    var weeks: [Double] {
        (0..<8).reversed().map { back in
            let day = store.calendar.date(byAdding: .weekOfYear, value: -back, to: Date()) ?? Date()
            return store.workouts(inWeekOf: day).reduce(0) { sum, w in
                sum + w.exercises.filter { k in kind(k).map { mode == nil || $0 == mode } ?? false }
                    .flatMap(\.sets).filter(\.done).reduce(0) { $0 + $1.distance }
            }
        }
    }

    func km(_ ws: [Workout]) -> Double {
        ws.reduce(0) { sum, w in
            sum + w.exercises.filter { k in kind(k).map { mode == nil || $0 == mode } ?? false }
                .flatMap(\.sets).filter(\.done).reduce(0) { $0 + $1.distance }
        }
    }

    /// Km de cada uno de los últimos 14 días (el último es hoy).
    var days: [(Date, Double)] {
        let cal = store.calendar, today = cal.startOfDay(for: Date())
        return (0..<14).reversed().map { back in
            let d = cal.date(byAdding: .day, value: -back, to: today) ?? today
            return (d, km(store.data.workouts.filter { cal.isDate($0.start, inSameDayAs: d) }))
        }
    }

    var body: some View {
        let w = weeks
        if w.contains(where: { $0 > 0 }) || mode != nil {
            Section(header: Text("Correr, caminar y bici")) {
                Picker("Actividad", selection: $mode) {
                    Text("Todo").tag(GPSMode?.none)
                    ForEach(GPSMode.allCases) { Text($0.rawValue).tag(GPSMode?.some($0)) }
                }
                .pickerStyle(.segmented)
                HStack {
                    StatTile(title: "Esta semana", value: String(format: "%.1f km", w.last ?? 0))
                    StatTile(title: "8 semanas", value: String(format: "%.1f km", w.reduce(0, +)))
                }
                Picker("Periodo", selection: $byDay) {
                    Text("Últimos 14 días").tag(true)
                    Text("8 semanas").tag(false)
                }
                .pickerStyle(.segmented)
                if byDay {
                    let d = days
                    InteractiveBarChart(values: d.map(\.1),
                                        labels: d.indices.map { $0 == d.count - 1 ? "Hoy" : Fmt.dayMonth(d[$0].0) },
                                        valueText: { String(format: "%.1f km", $0) }, selected: $selected, height: 130)
                        .frame(height: 150)
                } else {
                    // Cada barra lleva la fecha del lunes de esa semana.
                    InteractiveBarChart(values: w, labels: (0..<8).map { i in
                        i == 7 ? "Esta" : Fmt.dayMonth(store.weekStart(store.calendar.date(byAdding: .weekOfYear, value: i - 7, to: Date()) ?? Date()))
                    }, valueText: { String(format: "%.1f km", $0) }, selected: $selected, height: 130)
                        .frame(height: 150)
                }
            }
        }
    }
}

/// Copia del recorrido en curso (Documents/gps-en-curso.json).
struct GPSCheckpoint: Codable {
    var mode: String
    var start: Date
    var end: Date
    var seconds: Double
    var meters: Double
    var route: [RoutePoint]

    static var url: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("gps-en-curso.json")
    }
    func write() { try? JSONEncoder().encode(self).write(to: GPSCheckpoint.url, options: .atomic) }
    static func clear() { try? FileManager.default.removeItem(at: url) }
    static func load() -> GPSCheckpoint? {
        (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(GPSCheckpoint.self, from: $0) }
    }
}

extension Store {
    /// Guarda un recorrido como entrenamiento normal: aparece en el historial y cuenta para la racha.
    func saveRoute(mode: GPSMode, start: Date, end: Date, seconds: Double, meters: Double, route: [RoutePoint]) -> Workout? {
        let ex = data.exercises.first(where: { $0.name == mode.exerciseName && !$0.isCustom })
            ?? data.exercises.first(where: { $0.name == mode.exerciseName })
            ?? ExerciseSeed.make().first(where: { $0.name == mode.exerciseName })
        guard let ex = ex else { return nil }
        if exercise(ex.id) == nil { data.exercises.append(ex) }
        var entry = makeEntry(for: ex.id, setCount: 1)
        entry.sets[0].distance = (meters / 10).rounded() / 100 // km con 2 decimales
        entry.sets[0].seconds = Int(seconds.rounded())
        entry.sets[0].done = true
        var w = Workout(name: mode.workoutName)
        w.start = start
        w.end = end
        w.exercises = [entry]
        w.route = route
        data.workouts.insert(w, at: 0)
        data.workouts.sort { $0.start > $1.start }
        autoBackupToGoogle()
        return w
    }

    /// Al abrir la app: si quedó un recorrido a medias (móvil apagado o app cerrada), se guarda hasta donde llegó.
    func recoverGPSRun() -> Workout? {
        guard !RouteTracker.recording, let c = GPSCheckpoint.load() else { return nil }
        GPSCheckpoint.clear()
        guard c.seconds >= 5, let mode = GPSMode(rawValue: c.mode) else { return nil }
        let w = saveRoute(mode: mode, start: c.start, end: c.end, seconds: c.seconds, meters: c.meters, route: c.route)
        saveNow()
        return w
    }
}
