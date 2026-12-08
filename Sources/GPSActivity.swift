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
    enum Phase { case idle, running, paused }

    private let manager = CLLocationManager()
    private(set) var startDate: Date? = nil
    private var activeBefore: TimeInterval = 0
    private var resumedAt: Date? = nil
    private var last: CLLocation? = nil
    private var lastSplitAt: TimeInterval = 0

    override init() {
        status = manager.authorizationStatus
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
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
        state = .running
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
    }

    func resume() {
        resumedAt = Date()
        state = .running
    }

    func stop() {
        if state == .running { pause() }
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        status = m.authorizationStatus
        if status == .authorizedWhenInUse || status == .authorizedAlways { m.startUpdatingLocation() }
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locs: [CLLocation]) {
        for loc in locs {
            guard loc.horizontalAccuracy >= 0, abs(loc.timestamp.timeIntervalSinceNow) < 10 else { continue }
            here = loc.coordinate
            // Lecturas imprecisas hacen saltos falsos: no cuentan para la distancia.
            guard loc.horizontalAccuracy <= 25 else { continue }
            speed = max(0, loc.speed)
            guard state == .running else { continue }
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

    /// 0 = llano (claro), 1 = normal, 2 = mucha pendiente (oscuro). Sube o baja: cuenta la inclinación real.
    static func band(_ grade: Double) -> Int { abs(grade) < 2 ? 0 : (abs(grade) < 6 ? 1 : 2) }

    /// Tramos del recorrido coloreados por pendiente, con el color de acento elegido en Apariencia.
    func segments(base: UIColor) -> [(coords: [CLLocationCoordinate2D], color: UIColor)] {
        guard points.count > 1 else { return [] }
        let shades = [RouteStats.shade(base, by: 0), RouteStats.shade(base, by: 1), RouteStats.shade(base, by: 2)]
        guard hasAlt else { return [(points.map(\.coordinate), shades[1])] }
        var out: [(coords: [CLLocationCoordinate2D], color: UIColor)] = []
        var cur = [points[0].coordinate], band = RouteStats.band(grade[0])
        for i in 1..<points.count {
            cur.append(points[i].coordinate)
            let b = RouteStats.band(grade[i])
            if b != band { out.append((cur, shades[band])); cur = [points[i].coordinate]; band = b }
        }
        if cur.count > 1 { out.append((cur, shades[band])) }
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

// MARK: - Pantalla de grabación

struct GPSActivityView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @StateObject var tracker = RouteTracker()
    @State var mode = GPSMode.run
    @State var confirmEnd = false
    @State var finishedID: UUID? = nil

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
            RouteMap(segments: tracker.points.count > 1 ? [(tracker.points.map(\.coordinate), UIColor(Color.brand))] : [],
                     follow: true, center: tracker.here)
                .frame(maxHeight: .infinity)
                .overlay(alignment: .top) {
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
                    bigButton("Empezar", "play.fill", .brand) { tracker.start() }
                        .disabled(tracker.status == .denied || tracker.status == .restricted)
                case .running:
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
        let ex = store.data.exercises.first(where: { $0.name == mode.exerciseName && !$0.isCustom })
            ?? store.data.exercises.first(where: { $0.name == mode.exerciseName })
            ?? ExerciseSeed.make().first(where: { $0.name == mode.exerciseName })
        guard let ex = ex else { dismiss(); return }
        if store.exercise(ex.id) == nil { store.data.exercises.append(ex) }
        var entry = store.makeEntry(for: ex.id, setCount: 1)
        entry.sets[0].distance = (tracker.meters / 10).rounded() / 100 // km con 2 decimales
        entry.sets[0].seconds = Int(seconds.rounded())
        entry.sets[0].done = true
        var w = Workout(name: mode.workoutName)
        w.start = start
        w.end = Date()
        w.exercises = [entry]
        // shortcut: un punto cada ~10 m basta para el mapa y la repetición; guardar todos inflaría la copia.
        var route: [RoutePoint] = []
        var lastKept: CLLocation? = nil
        for (i, p) in tracker.points.enumerated() where lastKept.map({ p.distance(from: $0) >= 10 }) ?? true || i == tracker.points.count - 1 {
            lastKept = p
            route.append(RoutePoint(lat: p.coordinate.latitude, lon: p.coordinate.longitude,
                                    alt: p.verticalAccuracy >= 0 ? p.altitude : nil, t: tracker.times[i]))
        }
        w.route = route
        store.data.workouts.insert(w, at: 0)
        store.data.workouts.sort { $0.start > $1.start }
        store.autoBackupToGoogle()
        finishedID = w.id
    }
}

// MARK: - Resumen y repetición

struct RouteSummaryView: View {
    @EnvironmentObject var store: Store
    let workout: Workout
    @State var progress = 0.0
    @State var playing = false
    @State var speedX = 1
    let ticker = Timer.publish(every: 1.0 / 30, on: .main, in: .common).autoconnect()

    var stats: RouteStats { RouteStats(workout.route ?? []) }
    var set: WorkoutSet? { workout.exercises.first?.sets.first }
    var isBike: Bool {
        guard let id = workout.exercises.first?.exerciseID, let ex = store.exercise(id) else { return false }
        return ExerciseSeed.pattern(for: ex) == .bike
    }
    /// Duración de la repetición a velocidad normal (x2 y x3 la acortan).
    let replaySeconds = 30.0

    var body: some View {
        let st = stats
        let i = st.index(atFraction: progress)
        List {
            Section {
                RouteMap(segments: st.segments(base: UIColor(Color.brand)), follow: false,
                         marker: st.points.isEmpty ? nil : st.points[i].coordinate)
                    .frame(height: 300)
                    .listRowInsets(EdgeInsets())
                if st.points.count > 1 { replayControls(st, i) }
                legend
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
        .onReceive(ticker) { _ in
            guard playing else { return }
            progress = min(1, progress + Double(speedX) / (30 * replaySeconds))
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

    var legend: some View {
        let base = UIColor(Color.brand)
        return HStack(spacing: 14) {
            ForEach(0..<3) { b in
                HStack(spacing: 5) {
                    Capsule().fill(Color(RouteStats.shade(base, by: b))).frame(width: 18, height: 6)
                    Text(["Llano", "Pendiente media", "Mucha pendiente"][b]).font(.caption).foregroundColor(.secondary)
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

    final class ColoredLine: MKPolyline { var color = UIColor.systemRed }

    func makeUIView(context: Context) -> MKMapView {
        let m = MKMapView()
        m.delegate = context.coordinator
        m.showsUserLocation = follow
        return m
    }

    func updateUIView(_ m: MKMapView, context: Context) {
        let c = context.coordinator
        // Se acerca la primera vez que hay posición (antes salía el mapa del país entero).
        if follow, !c.centered, let here = center {
            c.centered = true
            m.setRegion(MKCoordinateRegion(center: here, latitudinalMeters: 450, longitudinalMeters: 450), animated: false)
            m.setUserTrackingMode(.follow, animated: false)
        }
        let key = segments.reduce(0) { $0 + $1.coords.count } * 31 + segments.count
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
            if !follow, !rect.isNull {
                m.setVisibleMapRect(rect, edgePadding: .init(top: 30, left: 30, bottom: 30, right: 30), animated: false)
            }
        }
        if let mk = marker {
            if c.pin == nil { let p = MKPointAnnotation(); c.pin = p; m.addAnnotation(p) }
            c.pin?.coordinate = mk
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var drawn = -1
        var centered = false
        var pin: MKPointAnnotation? = nil

        func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
            let r = MKPolylineRenderer(overlay: overlay)
            r.strokeColor = (overlay as? ColoredLine)?.color ?? UIColor(Color.brand)
            r.lineWidth = 5
            r.lineCap = .round
            return r
        }

        func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
            guard annotation is MKPointAnnotation else { return nil }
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
                InteractiveBarChart(values: w, labels: (0..<8).map { $0 == 7 ? "Hoy" : "-\(7 - $0)" },
                                    valueText: { String(format: "%.1f km", $0) }, selected: $selected, height: 130)
                    .frame(height: 150)
            }
        }
    }
}
