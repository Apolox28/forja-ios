import SwiftUI
import UIKit
import MapKit
import CoreLocation

// MARK: - Perrito 3D en el mapa

/// Fotogramas del perrito caminando (8 rumbos × 8 pasos), sacados del mismo modelo 3D con el aspecto elegido.
enum DogSprites {
    private(set) static var frames: [[UIImage]] = []
    private static var loadedKey = ""
    private static var waiting: [() -> Void] = []

    private static var key: String {
        (Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0") + DogLook.dogJS
    }

    private static var fileURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("perrito-mapa.json")
    }

    /// Llama a `done` en el hilo principal cuando los fotogramas están listos.
    static func load(_ done: @escaping () -> Void) {
        let k = key
        if loadedKey == k, !frames.isEmpty { done(); return }
        waiting.append(done)
        guard waiting.count == 1 else { return }
        let url = fileURL
        DispatchQueue.global(qos: .userInitiated).async {
            let saved = (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode([String].self, from: $0) } ?? []
            let images = saved.first == k ? decode(Array(saved.dropFirst())) : []
            DispatchQueue.main.async {
                if images.isEmpty { ask(k, tries: 40) } else { finish(k, images) }
            }
        }
    }

    /// El visor puede tardar unos segundos en cargar el modelo: se insiste.
    private static func ask(_ k: String, tries: Int) {
        Viewer3DHost.exercise.dogFrames { list in
            if let list = list, list.count == 64 {
                let url = fileURL
                DispatchQueue.global(qos: .userInitiated).async {
                    let images = decode(list)
                    if let raw = try? JSONEncoder().encode([k] + list) { try? raw.write(to: url, options: .atomic) }
                    DispatchQueue.main.async { finish(k, images) }
                }
            } else if tries > 0 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { ask(k, tries: tries - 1) }
            } else {
                waiting = []
            }
        }
    }

    private static func finish(_ k: String, _ images: [[UIImage]]) {
        guard !images.isEmpty else { waiting = []; return }
        frames = images
        loadedKey = k
        let list = waiting
        waiting = []
        list.forEach { $0() }
    }

    private static func decode(_ list: [String]) -> [[UIImage]] {
        let images: [UIImage] = list.compactMap { text in
            guard let comma = text.firstIndex(of: ","),
                  let raw = Data(base64Encoded: String(text[text.index(after: comma)...])),
                  let img = UIImage(data: raw) else { return nil }
            return img.preparingForDisplay() ?? img
        }
        guard images.count == 64 else { return [] }
        return (0..<8).map { Array(images[($0 * 8)..<($0 * 8 + 8)]) }
    }
}

/// Punto del recorrido con el perrito 3D caminando al lado de la línea (no encima).
final class DogMarkerView: MKAnnotationView {
    private let dogView = UIImageView()
    private var direction = -1
    private var last: CLLocationCoordinate2D?
    private var stopWork: DispatchWorkItem?

    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        let d: CGFloat = 14
        image = UIGraphicsImageRenderer(size: CGSize(width: d, height: d)).image { ctx in
            UIColor.white.setFill(); ctx.cgContext.fillEllipse(in: CGRect(x: 0, y: 0, width: d, height: d))
            UIColor(Color.brand).setFill(); ctx.cgContext.fillEllipse(in: CGRect(x: 2.5, y: 2.5, width: d - 5, height: d - 5))
        }
        clipsToBounds = false
        dogView.bounds = CGRect(x: 0, y: 0, width: 72, height: 72)
        dogView.contentMode = .scaleAspectFit
        dogView.animationDuration = 0.6
        addSubview(dogView)
        DogSprites.load { [weak self] in
            guard let self = self else { return }
            let dir = max(self.direction, 0)
            self.direction = -1
            self.turn(dir)
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func walk(to coordinate: CLLocationCoordinate2D, heading: Double) {
        turn(Int((heading / 45).rounded()) % 8)
        guard last?.latitude != coordinate.latitude || last?.longitude != coordinate.longitude else { return }
        last = coordinate
        if !dogView.isAnimating { dogView.startAnimating() }
        // Si dejas de avanzar, el perrito se para.
        stopWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.dogView.stopAnimating() }
        stopWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5, execute: work)
    }

    private func turn(_ dir: Int) {
        guard dir != direction else { return }
        direction = dir
        // A la derecha de la marcha, separado de la línea.
        let a = Double(dir) * .pi / 4, side = 32.0
        dogView.center = CGPoint(x: bounds.midX + CGFloat(cos(a) * side), y: bounds.midY + CGFloat(sin(a) * side))
        guard DogSprites.frames.count == 8 else { return }
        let walking = dogView.isAnimating
        let set = DogSprites.frames[dir]
        dogView.image = set[0]
        dogView.animationImages = set
        if walking { dogView.startAnimating() }
    }
}

// MARK: - Escenario del paseo

/// Adivina por dónde pasó el recorrido: ciudad, bosque (sendero), playa o montaña.
enum SceneGuess {
    struct Signals {
        /// Negocios y lugares alrededor de cada punto del recorrido (media).
        var places = 0.0
        var beach = false
        var nature = false
        var street = false
        /// Parte del mapa que es zona verde / agua (0–1).
        var green = 0.0
        var water = 0.0
        var gain = 0.0
        var km = 0.0
    }

    static func pick(_ s: Signals) -> String {
        if s.beach || s.water > 0.3 { return "playa" }
        if s.places < 5, s.gain >= 120, s.gain / max(s.km, 0.5) >= 30 { return "montana" }
        if s.places >= 3, s.green < 0.45 { return "ciudad" }
        if s.green > 0.25 || s.nature { return "sendero" }
        return s.street ? "ciudad" : "sendero"
    }

    /// Mira el mapa del recorrido. Devuelve `sure: false` si no hubo internet (se reintenta otro día).
    static func look(route: [RoutePoint], gain: Double, meters: Double) async -> (scene: String, sure: Bool) {
        var s = Signals()
        s.gain = gain
        s.km = meters / 1000
        guard !route.isEmpty else { return ("ciudad", false) }
        let spots = [1, 3, 5, 7].map { route[min(route.count - 1, route.count * $0 / 8)].coordinate }
        var online = false

        // Lugares alrededor: muchos negocios = ciudad; playa o parque lo dicen directamente.
        var total = 0
        for c in spots {
            let search = MKLocalSearch(request: MKLocalPointsOfInterestRequest(center: c, radius: 300))
            guard let items = try? await search.start().mapItems else { continue }
            online = true
            for item in items {
                switch item.pointOfInterestCategory {
                case .some(.beach): s.beach = true
                case .some(.park), .some(.nationalPark), .some(.campground): s.nature = true
                default: total += 1
                }
            }
        }
        s.places = Double(total) / Double(spots.count)

        if let m = try? await CLGeocoder().reverseGeocodeLocation(CLLocation(latitude: spots[1].latitude, longitude: spots[1].longitude)).first {
            online = true
            s.street = m.thoroughfare != nil && m.locality != nil
            if m.ocean != nil { s.beach = true }
            let words = ["parque", "park", "bosque", "reserva", "cerro", "sendero", "forest"]
            if (m.areasOfInterest ?? []).contains(where: { a in words.contains { a.lowercased().contains($0) } }) { s.nature = true }
        }

        if let shares = await mapColors(route) {
            online = true
            s.green = shares.green
            s.water = shares.water
        }
        return (pick(s), online)
    }

    /// Dibuja el mapa de la zona y cuenta cuánto es verde y cuánto es agua.
    private static func mapColors(_ route: [RoutePoint]) async -> (green: Double, water: Double)? {
        var rect = MKMapRect.null
        for p in route { rect = rect.union(MKMapRect(origin: MKMapPoint(p.coordinate), size: MKMapSize(width: 0, height: 0))) }
        let pad = 200 * MKMapPointsPerMeterAtLatitude(route[0].lat)
        let options = MKMapSnapshotter.Options()
        options.mapRect = rect.insetBy(dx: -pad, dy: -pad)
        options.size = CGSize(width: 240, height: 240)
        options.mapType = .standard
        options.showsBuildings = false
        options.pointOfInterestFilter = .excludingAll
        options.traitCollection = UITraitCollection(userInterfaceStyle: .light)
        guard let cg = try? await MKMapSnapshotter(options: options).start().image.cgImage else { return nil }
        let n = 64
        guard let ctx = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                                  space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: n, height: n))
        guard let px = ctx.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
        guard let px = ctx.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
        var green = 0, water = 0
        for i in 0..<(n * n) {
            let r = Int(px[i * 4]), g = Int(px[i * 4 + 1]), b = Int(px[i * 4 + 2])
            if g > r + 12, g > b + 12 { green += 1 } else if b > r + 30, g > r + 8 { water += 1 }
        }
        return (Double(green) / Double(n * n), Double(water) / Double(n * n))
    }
}

/// Escena del paseo: la persona y el perrito con el paisaje que pasa detrás. El escenario lo elige la app.
struct RouteSceneSection: View {
    @EnvironmentObject var store: Store
    let workout: Workout
    let mode: GPSMode
    @State var scene = ""
    static let names = ["ciudad": "ciudad", "sendero": "bosque", "playa": "playa", "montana": "montaña"]

    var key: String { "routeAutoScene." + workout.id.uuidString }

    var body: some View {
        Section(header: Text("Tu paseo"),
                footer: Text("Escenario de \(RouteSceneSection.names[scene] ?? "ciudad"), según el lugar por donde pasaste.")) {
            if !scene.isEmpty, let ex = workout.exercises.first.flatMap({ store.exercise($0.exerciseID) }) {
                GPSSceneView(exercise: ex, scene: scene, speed: mode == .walk ? 1 : mode == .run ? 2 : 3)
                    .frame(height: 260)
                    .listRowInsets(EdgeInsets())
            }
        }
        .task { await load() }
    }

    @MainActor
    @MainActor
    func load() async {
        guard scene.isEmpty else { return }
        if let saved = UserDefaults.standard.string(forKey: key) { scene = saved; return }
        let d = RouteDigest.of(workout)
        let gain = d?.gain ?? 0
        scene = gain > 150 ? "montana" : "ciudad"
        let found = await SceneGuess.look(route: workout.route ?? [], gain: gain, meters: d?.meters ?? 0)
        guard found.sure else { return } // sin internet: se vuelve a mirar la próxima vez
        scene = found.scene
        UserDefaults.standard.set(found.scene, forKey: key)
    }
}
