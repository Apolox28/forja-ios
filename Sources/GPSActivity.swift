import SwiftUI
import MapKit
import CoreLocation

/// Punto de un recorrido guardado (compacto para no inflar la copia de datos).
struct RoutePoint: Codable, Hashable {
    var lat: Double
    var lon: Double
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

/// Graba el recorrido con el GPS: tiempo en movimiento, distancia, ritmo y parciales por km.
final class RouteTracker: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var points: [CLLocation] = []
    @Published var meters: Double = 0
    @Published var splits: [TimeInterval] = []   // tiempo de cada km
    @Published var state = Phase.idle
    @Published var status: CLAuthorizationStatus
    @Published var speed: Double = 0             // m/s actual
    enum Phase { case idle, running, paused }

    private let manager = CLLocationManager()
    private(set) var startDate: Date? = nil
    private var activeBefore: TimeInterval = 0   // tiempo acumulado antes de la última pausa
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
        activeBefore + (resumedAt.map { now.timeIntervalSince($0) } ?? 0)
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
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locs: [CLLocation]) {
        for loc in locs {
            // Lecturas viejas o imprecisas hacen saltos falsos.
            guard loc.horizontalAccuracy >= 0, loc.horizontalAccuracy <= 25, abs(loc.timestamp.timeIntervalSinceNow) < 10 else { continue }
            speed = max(0, loc.speed)
            guard state == .running else { continue }
            if let prev = last {
                meters += loc.distance(from: prev)
                let km = Int(meters / 1000)
                if km > splits.count {
                    let t = elapsed(at: loc.timestamp)
                    splits.append(t - lastSplitAt)
                    lastSplitAt = t
                }
            }
            last = loc
            points.append(loc)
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

struct GPSActivityView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @StateObject var tracker = RouteTracker()
    @State var mode = GPSMode.run
    @State var confirmEnd = false

    var body: some View {
        NavigationView {
            VStack(spacing: 0) {
                RouteMap(coords: tracker.points.map(\.coordinate), follow: true)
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
        .navigationViewStyle(.stack)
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
        guard tracker.meters > 0 || seconds >= 60, let start = tracker.startDate,
              let ex = store.data.exercises.first(where: { $0.name == mode.exerciseName && !$0.isCustom })
                ?? store.data.exercises.first(where: { $0.name == mode.exerciseName }) else { dismiss(); return }
        var entry = store.makeEntry(for: ex.id, setCount: 1)
        entry.sets[0].distance = (tracker.meters / 10).rounded() / 100 // km con 2 decimales
        entry.sets[0].seconds = Int(seconds.rounded())
        entry.sets[0].done = true
        var w = Workout(name: mode.workoutName)
        w.start = start
        w.end = Date()
        w.exercises = [entry]
        // shortcut: un punto cada ~10 m basta para dibujar el mapa; guardar todos inflaría la copia.
        var kept: [CLLocation] = []
        for p in tracker.points where kept.last.map({ p.distance(from: $0) >= 10 }) ?? true { kept.append(p) }
        w.route = kept.map { RoutePoint(lat: $0.coordinate.latitude, lon: $0.coordinate.longitude) }
        store.data.workouts.insert(w, at: 0)
        store.data.workouts.sort { $0.start > $1.start }
        store.autoBackupToGoogle()
        dismiss()
    }
}

/// Mapa con el recorrido dibujado. `follow`: sigue al usuario (en vivo); si no, encuadra la ruta.
struct RouteMap: UIViewRepresentable {
    var coords: [CLLocationCoordinate2D]
    var follow: Bool

    func makeUIView(context: Context) -> MKMapView {
        let m = MKMapView()
        m.delegate = context.coordinator
        m.showsUserLocation = follow
        if follow { m.userTrackingMode = .follow }
        m.isUserInteractionEnabled = follow
        return m
    }

    func updateUIView(_ m: MKMapView, context: Context) {
        guard coords.count != context.coordinator.drawn else { return }
        context.coordinator.drawn = coords.count
        m.removeOverlays(m.overlays)
        guard coords.count > 1 else { return }
        let line = MKPolyline(coordinates: coords, count: coords.count)
        m.addOverlay(line)
        if !follow {
            m.setVisibleMapRect(line.boundingMapRect, edgePadding: .init(top: 24, left: 24, bottom: 24, right: 24), animated: false)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var drawn = 0
        func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
            let r = MKPolylineRenderer(overlay: overlay)
            r.strokeColor = UIColor(Color.brand)
            r.lineWidth = 5
            return r
        }
    }
}
