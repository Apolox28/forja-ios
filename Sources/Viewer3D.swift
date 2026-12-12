import SwiftUI
import UIKit
import WebKit

// MARK: - Visor 3D compartido
//
// Antes cada animación creaba su propia vista web y cargaba de nuevo el motor 3D (≈1 MB)
// y el modelo humano (≈1,4 MB). Ahora hay un único visor que se carga una vez al abrir la app
// y solo cambia de escena. Además se puede girar con el dedo.

final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}

final class Viewer3DHost: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    enum Mode { case exercise, muscleMap }

    static let exercise = Viewer3DHost(mode: .exercise)
    static let muscleMap = Viewer3DHost(mode: .muscleMap)

    /// Prepara las páginas fuera del hilo principal y luego crea los visores de uno en uno,
    /// para no dar tirones mientras la app termina de abrirse.
    static func warmUp() {
        DispatchQueue.global(qos: .utility).async {
            _ = pagesDir
            DispatchQueue.main.async {
                _ = exercise
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { _ = muscleMap }
            }
        }
    }

    /// Los dos visores comparten proceso web: el motor 3D se compila una sola vez.
    private static let processPool = WKProcessPool()

    /// Carpeta en Caches con las páginas y scripts del visor (se genera una vez por versión).
    /// El modelo va en su propio .js para no convertirlo a base64 en cada arranque.
    static let pagesDir: URL? = {
        let fm = FileManager.default
        let bundle = Bundle.main
        guard let engineURL = bundle.url(forResource: "forja3d", withExtension: "js"),
              let glbURL = bundle.url(forResource: "body", withExtension: "glb") else { return nil }
        let dogJS = bundle.url(forResource: "forja3d_dog", withExtension: "js")
        let dogGLB = bundle.url(forResource: "dog", withExtension: "glb")
        let build = bundle.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        let engineSize = (try? fm.attributesOfItem(atPath: engineURL.path)[.size] as? Int) ?? 0
        let dogSize = [dogGLB, dogJS].compactMap { $0 }.reduce(0) { $0 + ((try? fm.attributesOfItem(atPath: $1.path)[.size] as? Int) ?? 0) }
        let caches = fm.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let name = "forja3d-\(build)-\(engineSize)-\(dogSize)"
        let dir = caches.appendingPathComponent(name)
        let marker = dir.appendingPathComponent("ok")
        if fm.fileExists(atPath: marker.path) { return dir }
        // Borra versiones anteriores.
        for old in (try? fm.contentsOfDirectory(at: caches, includingPropertiesForKeys: nil)) ?? []
        where old.lastPathComponent.hasPrefix("forja3d-") && old.lastPathComponent != name {
            try? fm.removeItem(at: old)
        }
        do {
            try? fm.removeItem(at: dir)
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            for lib in ["three.min", "GLTFLoader", "SkeletonUtils"] {
                guard let src = bundle.url(forResource: lib, withExtension: "js") else { return nil }
                try fm.copyItem(at: src, to: dir.appendingPathComponent(lib + ".js"))
            }
            // El motor se usa tal cual; solo se expone el punto al que mira la cámara para poder girarla.
            let engine = try String(contentsOf: engineURL, encoding: .utf8).replacingOccurrences(
                of: "return { scene: scene, camera: camera, update: update,",
                with: "return { target: tgt, scene: scene, camera: camera, update: update,")
                // Mapa muscular: la zona elegida («_sel») se pinta en verde claro para encontrarla.
                .replacingOccurrences(of: "var v = clamp(+intens[key] || 0, 0, 1), regs = BODYMAP_REGIONS[key];",
                                      with: "var v = key === intens._sel ? 2 : clamp(+intens[key] || 0, 0, 1), regs = BODYMAP_REGIONS[key];")
                .replacingOccurrences(of: "' vec3 colM = mix(diffuseColor.rgb, heat, on);',",
                                      with: "' if (vMw.y > 1.5) heat = vec3(0.45, 0.9, 0.52);', ' vec3 colM = mix(diffuseColor.rgb, heat, on);',")
            try engine.write(to: dir.appendingPathComponent("engine.js"), atomically: true, encoding: .utf8)
            let model = "window.FORJA_MODEL='" + (try Data(contentsOf: glbURL)).base64EncodedString() + "';"
            try model.write(to: dir.appendingPathComponent("model.js"), atomically: true, encoding: .utf8)
            // Fondos (paisajes y salas) en su propio archivo.
            if let bg = bundle.url(forResource: "forja3d_fondos", withExtension: "js") {
                try fm.copyItem(at: bg, to: dir.appendingPathComponent("fondos.js"))
            }
            // Mascota en archivos aparte: si faltan, el visor funciona igual sin perrito.
            if let dogJS = dogJS, let dogGLB = dogGLB {
                try fm.copyItem(at: dogJS, to: dir.appendingPathComponent("dog.js"))
                let dogModel = "window.FORJA_DOG_GLB='" + (try Data(contentsOf: dogGLB)).base64EncodedString() + "';"
                try dogModel.write(to: dir.appendingPathComponent("dogmodel.js"), atomically: true, encoding: .utf8)
            }
            try page(.exercise).write(to: dir.appendingPathComponent("exercise.html"), atomically: true, encoding: .utf8)
            try page(.muscleMap).write(to: dir.appendingPathComponent("map.html"), atomically: true, encoding: .utf8)
            try Data().write(to: marker)
            return dir
        } catch {
            return nil
        }
    }()

    let webView: WKWebView
    let mode: Mode
    private var ready = false
    private var pendingJS: String?
    private var pendingDone: (() -> Void)?
    /// Lo último que se dibujó: si se pide otra cosa, el visor se oculta hasta tenerla (sin destellos del anterior).
    private(set) var shownJS: String?
    private var lastReload = Date.distantPast
    /// Contenedores que muestran este visor (el más reciente en pantalla se queda con él).
    let containers = NSHashTable<Viewer3DContainer>.weakObjects()

    private init(mode: Mode) {
        self.mode = mode
        let config = WKWebViewConfiguration()
        config.processPool = Viewer3DHost.processPool
        let controller = WKUserContentController()
        config.userContentController = controller
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 320), configuration: config)
        super.init()
        controller.add(WeakScriptHandler(self), name: "forjaReady")
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.isUserInteractionEnabled = (mode == .exercise)
        webView.navigationDelegate = self
        load()
    }

    private func load() {
        guard let dir = Viewer3DHost.pagesDir else { return }
        let file = dir.appendingPathComponent(mode == .exercise ? "exercise.html" : "map.html")
        webView.loadFileURL(file, allowingReadAccessTo: dir)
    }

    /// iOS puede cerrar el proceso web en segundo plano: se recarga y se vuelve a mostrar lo último.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { reload(force: true) }

    /// Vuelve a cargar la página y a mostrar el último ejercicio (si se quedó sin gráfica o falló).
    private func reload(force: Bool = false) {
        guard force || Date().timeIntervalSince(lastReload) > 5 else { return }
        lastReload = Date()
        ready = false
        pendingJS = (webView.superview as? Viewer3DContainer)?.lastJS ?? pendingJS
        load()
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.body as? String == "lost" { reload(); return }
        ready = true
        if let js = pendingJS {
            pendingJS = nil
            let done = pendingDone; pendingDone = nil
            webView.evaluateJavaScript(js) { [weak self] _, _ in self?.shownJS = js; done?() }
        }
    }

    /// Pausa el dibujo cuando el visor no está en pantalla.
    func setVisible(_ visible: Bool) {
        guard ready else { return }
        webView.evaluateJavaScript("window.forjaPause && forjaPause(\(visible ? "false" : "true"));", completionHandler: nil)
    }

    func run(_ js: String, done: (() -> Void)? = nil) {
        if ready {
            // Si la página falla o perdió la gráfica, se recarga en vez de quedarse con el ejercicio anterior.
            webView.evaluateJavaScript(js + ";(window.R && R.getContext().isContextLost()) ? 'lost' : 'ok'") { [weak self] result, error in
                if error != nil || (result as? String) == "lost" { self?.pendingDone = done; self?.reload(force: true); return }
                self?.shownJS = js
                done?()
            }
        } else {
            pendingJS = js
            pendingDone = done
        }
    }

    /// Fotogramas del perrito caminando (nil si el visor aún no está listo).
    func dogFrames(_ done: @escaping ([String]?) -> Void) {
        guard ready else { done(nil); return }
        webView.evaluateJavaScript(DogLook.dogJS + "forjaDogFrames(144)") { result, _ in done(result as? [String]) }
    }

    /// Cuando un contenedor deja la pantalla, el visor vuelve al último que siga visible.
    func reassign() {
        guard webView.superview == nil || webView.window == nil else { return }
        let visible = containers.allObjects.filter { $0.window != nil }
        visible.max { $0.takenAt < $1.takenAt }?.take()
    }

    // MARK: Página

    static func page(_ mode: Mode) -> String {
        let script: String
        switch mode {
        case .exercise:
            script = """
            var canvas = document.getElementById('c'), hint = document.getElementById('h');
            var R = FORJA3D.makeRenderer(canvas), ST = null, PERIOD = 2600, T0 = null, dogReady = false, dogOpts = {};
            var DPR = Math.min(window.devicePixelRatio || 1, 1.5), paused = false, running = true, wantDog = null;
            var yaw = 0, vel = 0, dragging = false, lastX = 0, base = null, loaded = false, want = null, homing = false, lastTap = 0, hinted = false;
            function size() {
              var w = canvas.clientWidth || 300, h = canvas.clientHeight || w;
              R.setPixelRatio(DPR); R.setSize(w, h, false);
              if (ST) { ST.camera.aspect = w / h; ST.camera.updateProjectionMatrix(); }
            }
            function disposeScene(s) {
              if (!s) return;
              s.traverse(function (o) {
                if (o.geometry && o.geometry.dispose) o.geometry.dispose();
                if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
                  if (!m || !m.dispose) return;
                  for (var k in m) if (m[k] && m[k].isTexture) m[k].dispose();
                  m.dispose();
                });
                if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose();
                if (o.isLight && o.dispose) o.dispose();
              });
            }
            // El perrito comparte cuerpo y materiales entre escenas: de él solo se libera lo que es de cada copia.
            function disposeOld(old) {
              if (!old) return;
              if (old.dog) {
                old.scene.remove(old.dog.group);
                old.dog.group.traverse(function (o) {
                  if (o.isSkinnedMesh) { if (o.skeleton) o.skeleton.dispose(); }
                  else if (o.geometry) o.geometry.dispose();
                });
              }
              disposeScene(old.scene);
            }
            // iOS puede quitarle la gráfica a la página: la imagen se quedaba congelada en el último ejercicio.
            canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); window.webkit.messageHandlers.forjaReady.postMessage('lost'); });
            function guessTarget() {
              var d = new THREE.Vector3(); ST.camera.getWorldDirection(d);
              var D = Math.abs(d.z) > 0.15 ? -ST.camera.position.z / d.z : 4;
              return ST.camera.position.clone().add(d.multiplyScalar(D));
            }
            function show(k, eq, m, v) {
              if (!loaded) { want = [k, eq, m, v]; return; }
              var old = ST;
              ST = FORJA3D.createStage(k, eq, m, v); ST.key = [k, eq, m, v];
              PERIOD = FORJA3D.periodFor ? FORJA3D.periodFor(k) : 2600;
              if (window.forjaFondoAttach) forjaFondoAttach(ST);
              if (dogReady && !dogOpts.hidden) { try { FORJA_DOG.attach(ST, FORJA_DOG.behaviorFor(k, eq)); } catch (e) {} }
              T0 = null; yaw = 0; vel = 0; homing = false;
              base = { c: ST.camera.position.clone(), t: ST.target ? ST.target.clone() : guessTarget() };
              size();
              // Dibuja ya la escena nueva para reutilizar los shaders antes de liberar la anterior.
              ST.update(0); R.render(ST.scene, ST.camera);
              disposeOld(old);
            }
            window.forjaShow = show;
            // Aspecto del perrito (Apariencia): se aplica antes de crear la escena
            window.forjaDog = function (o) { dogOpts = o || {}; if (window.FORJA_DOG && FORJA_DOG.setLook) FORJA_DOG.setLook(dogOpts); };
            function applyYaw() {
              var c = base.c, t = base.t, dx = c.x - t.x, dz = c.z - t.z, cs = Math.cos(yaw), sn = Math.sin(yaw);
              ST.camera.position.set(t.x + dx * cs + dz * sn, c.y, t.z - dx * sn + dz * cs);
              ST.camera.lookAt(t);
            }
            window.forjaPause = function (p) {
              paused = p;
              if (!p && !running) { running = true; requestAnimationFrame(frame); }
            };
            function frame(ts) {
              if (paused) { running = false; return; }
              requestAnimationFrame(frame);
              if (!ST) return;
              if (T0 === null) T0 = ts;
              if (homing) { yaw *= 0.85; if (Math.abs(yaw) < 0.002) { yaw = 0; homing = false; } }
              else if (!dragging && Math.abs(vel) > 0.0003) { yaw += vel; vel *= 0.93; }
              applyYaw();
              if (window.forjaFondoFrame) forjaFondoFrame(ts);
              if (Math.abs(canvas.width - canvas.clientWidth * DPR) > 2) size();
              ST.update(((ts - T0) % PERIOD) / PERIOD);
              R.render(ST.scene, ST.camera);
            }
            canvas.addEventListener('pointerdown', function (e) {
              var now = Date.now();
              if (now - lastTap < 300) { homing = true; vel = 0; }
              lastTap = now;
              dragging = true; lastX = e.clientX; vel = 0; homing = homing && true;
              if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
            });
            canvas.addEventListener('pointermove', function (e) {
              if (!dragging) return;
              var d = (e.clientX - lastX) * 0.011; lastX = e.clientX;
              yaw += d; vel = d; homing = false;
              if (!hinted) { hinted = true; hint.style.opacity = 0; }
            });
            function endDrag() { dragging = false; }
            canvas.addEventListener('pointerup', endDrag);
            canvas.addEventListener('pointercancel', endDrag);
            setTimeout(function () { hint.style.opacity = 0; }, 3500);
            requestAnimationFrame(frame);
            var data = window.FORJA_MODEL || '';
            // Si nadie ha pedido aún una animación, se prepara una de calentamiento:
            // así la primera que abra el usuario no espera a compilar los gráficos.
            function ready() { loaded = true; show.apply(null, want || ['bench', 'barbell', '', 1]); }
            // El perrito se carga después del cuerpo; al estar listo se añade a la animación que se esté viendo.
            function loadDog() {
              if (!window.FORJA_DOG || !window.FORJA_DOG_GLB) return;
              FORJA_DOG.setModel(window.FORJA_DOG_GLB, function (e) {
                if (e) return;
                dogReady = true;
                if (wantDog) { var w = wantDog; wantDog = null; window.forjaDogOnly(w); }
                else if (ST && !ST.dog && ST.key) show.apply(null, ST.key);
              });
            }
            // Escena solo con el perrito (celebraciones de récord y resumen del entrenamiento)
            function dogStage(b) {
              var scene = new THREE.Scene();
              scene.add(new THREE.HemisphereLight(0xffffff, 0x30343e, 0.8));
              var k = new THREE.DirectionalLight(0xffffff, 1.2); k.position.set(2.5, 4.6, 3.2); k.castShadow = true;
              k.shadow.mapSize.set(1024, 1024); k.shadow.camera.left = k.shadow.camera.bottom = -1.2; k.shadow.camera.right = k.shadow.camera.top = 1.2; k.shadow.radius = 4; scene.add(k);
              var rim = new THREE.DirectionalLight(0xc6d6ff, 0.5); rim.position.set(-3, 2.6, -2.6); scene.add(rim);
              var fill = new THREE.DirectionalLight(0xffffff, 0.25); fill.position.set(-2, 1.5, 3); scene.add(fill);
              var floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.45 }));
              floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
              var disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), new THREE.MeshBasicMaterial({ color: 0x1c1e24 }));
              disc.rotation.x = -Math.PI / 2; disc.position.y = -0.025; scene.add(disc); // bajo el suelo del fondo 3D
              var dog = FORJA_DOG.create(b, { x: 0, z: 0, face: 28 });
              scene.add(dog.group);
              var cam = new THREE.PerspectiveCamera(30, 1, 0.05, 30), tgt = new THREE.Vector3(0, 0.26, 0);
              cam.position.set(0.6, 0.6, 1.85); cam.lookAt(tgt);
              return { scene: scene, camera: cam, target: tgt, dog: dog, key: null, update: function () { dog.update(performance.now()); } };
            }
            window.forjaDogOnly = function (b) {
              if (!dogReady) { wantDog = b; return; }
              var old = ST;
              ST = dogStage(b); if (window.forjaFondoAttach) forjaFondoAttach(ST); PERIOD = 2400; T0 = null; yaw = 0; vel = 0; homing = false;
              base = { c: ST.camera.position.clone(), t: ST.target.clone() };
              size(); ST.update(0); R.render(ST.scene, ST.camera);
              disposeOld(old);
            };
            // Perrito caminando visto desde arriba, en 8 direcciones x 8 pasos (PNG): va en el mapa del recorrido.
            window.forjaDogFrames = function (px) {
              if (!dogReady) return null;
              var sc = new THREE.Scene(), out = [];
              sc.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1));
              var k = new THREE.DirectionalLight(0xffffff, 1.4); k.position.set(1.5, 4, 2.5); sc.add(k);
              var sh = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 }));
              sh.rotation.x = -Math.PI / 2; sh.scale.set(0.62, 1.5, 1);
              var dog = FORJA_DOG.create('treadmill', { x: 0, z: 0, face: 0 }), g = dog.group;
              while (g.children.length > 1) g.remove(g.children[1]); // sin la caminadora
              g.position.y = -0.04;
              var piv = new THREE.Group(); piv.add(sh); piv.add(g); sc.add(piv);
              var cam = new THREE.OrthographicCamera(-0.42, 0.42, 0.42, -0.42, 0.1, 10);
              cam.position.set(0, 1.9, 1.6); cam.lookAt(0, 0.13, 0);
              R.setPixelRatio(1); R.setSize(px, px, false);
              for (var h = 0; h < 8; h++) {
                piv.rotation.y = Math.PI - h * Math.PI / 4;
                for (var i = 0; i < 8; i++) { dog.update(i * 420 / 8); R.render(sc, cam); out.push(canvas.toDataURL('image/png')); }
              }
              piv.remove(g); sc.add(g); disposeOld({ scene: sc, dog: dog });
              sh.geometry.dispose(); sh.material.dispose();
              size(); if (ST) R.render(ST.scene, ST.camera);
              return out;
            };
            if (data.length > 0) FORJA3D.loadModel(data, function () { ready(); setTimeout(loadDog, 0); }); else ready();
            window.webkit.messageHandlers.forjaReady.postMessage(1);
            """
        case .muscleMap:
            script = """
            var canvas = document.getElementById('c'), M = null, loaded = false, want = null;
            function showMap(intens) {
              if (!loaded) { want = intens; return; }
              if (M && M.update) { M.update(intens); return; }
              M = FORJA3D.bodyMap(canvas, intens, { view: 'both', rotate: false });
            }
            window.forjaMap = showMap;
            var data = window.FORJA_MODEL || '';
            function ready() { loaded = true; if (want) showMap(want); }
            if (data.length > 0) FORJA3D.loadModel(data, ready); else ready();
            window.webkit.messageHandlers.forjaReady.postMessage(1);
            """
        }
        let dogScripts = mode == .exercise
            ? "<script src=\"fondos.js\"></script>\n<script src=\"dog.js\"></script>\n<script src=\"dogmodel.js\"></script>"
            : ""
        let hint = mode == .exercise
            ? "<div id=\"h\">↔ Desliza para girar · doble toque para centrar</div>"
            : ""
        return """
        <!doctype html><html><head>
        <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
        <style>
        html,body{margin:0;padding:0;background:transparent;overflow:hidden;-webkit-user-select:none;-webkit-touch-callout:none}
        #w{position:relative;width:100vw;height:100vh;border-radius:18px;overflow:hidden;
           background:radial-gradient(120% 90% at 50% 25%,#30333c 0%,#1b1d23 55%,#121317 100%)}
        canvas{display:block;width:100%;height:100%;touch-action:pan-y}
        #h{position:absolute;left:0;right:0;bottom:10px;text-align:center;font:600 12px -apple-system,system-ui,sans-serif;
           color:rgba(255,255,255,.75);transition:opacity .6s;pointer-events:none}
        </style>
        </head><body><div id="w"><canvas id="c"></canvas>\(hint)</div>
        <script src="three.min.js"></script>
        <script src="GLTFLoader.js"></script>
        <script src="SkeletonUtils.js"></script>
        <script src="engine.js"></script>
        <script src="model.js"></script>
        \(dogScripts)
        <script>\(script)</script>
        </body></html>
        """
    }
}

/// Vista que «presta» el visor compartido mientras está en pantalla.
final class Viewer3DContainer: UIView {
    let host: Viewer3DHost
    var lastJS: String?
    private(set) var takenAt = Date.distantPast

    init(host: Viewer3DHost) {
        self.host = host
        super.init(frame: .zero)
        backgroundColor = .clear
        clipsToBounds = true
        layer.cornerRadius = 18
        host.containers.add(self)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func take() {
        takenAt = Date()
        let web = host.webView
        if web.superview !== self {
            web.removeFromSuperview()
            web.frame = bounds
            web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            addSubview(web)
        }
        host.setVisible(true)
        guard let js = lastJS else { return }
        // Oculto hasta que esté dibujado lo pedido: antes asomaba un instante el press de banca o el ejercicio anterior.
        if host.shownJS != js {
            web.alpha = 0
            // Por si la página tarda demasiado en cargar: mejor verla que dejar el hueco vacío.
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak web] in if web?.alpha == 0 { web?.alpha = 1 } }
        }
        host.run(js) { [weak web] in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                UIView.animate(withDuration: 0.15) { web?.alpha = 1 }
            }
        }
    }

    func show(_ js: String) {
        lastJS = js
        // Fuera de pantalla no se queda con el visor: lo toma al aparecer (didMoveToWindow).
        if window != nil { take() }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if host.webView.superview === self { host.webView.frame = bounds }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            take()
        } else {
            DispatchQueue.main.async { [host] in
                host.reassign()
                if host.webView.window == nil { host.setVisible(false) }
            }
        }
    }
}

// MARK: - Animación del ejercicio

/// Animación 3D en bucle del ejercicio (maniquí + equipamiento), girable con el dedo.
struct ExerciseAnimationView: UIViewRepresentable {
    let exercise: Exercise
    /// 1 = vista principal, 2 = otra perspectiva
    var view: Int = 1

    var patternKey: String { ExerciseSeed.animationKey(for: exercise) }
    var equipmentKey: String { ExerciseSeed.animationEquipment(exercise.equipment) }

    /// Para ejercicios personalizados, resalta el músculo elegido por el usuario.
    var muscleKey: String {
        guard exercise.isCustom else { return "" }
        return exercise.muscle.mapKey ?? ""
    }

    var js: String { DogLook.js + "forjaShow('\(patternKey)','\(equipmentKey)','\(muscleKey)',\(view == 2 ? 2 : 1));" }

    func makeUIView(context: Context) -> Viewer3DContainer {
        let v = Viewer3DContainer(host: .exercise)
        v.show(js)
        return v
    }

    func updateUIView(_ v: Viewer3DContainer, context: Context) {
        if v.lastJS != js { v.show(js) }
    }
}

// MARK: - Perrito celebrando

/// El perrito solo (sin persona), por ejemplo celebrando un récord. Usa el mismo visor compartido.
struct DogSceneView: UIViewRepresentable {
    var behavior = "celebrate"
    var js: String { DogLook.js + "forjaDogOnly('\(behavior)');" }

    func makeUIView(context: Context) -> Viewer3DContainer {
        let v = Viewer3DContainer(host: .exercise)
        v.show(js)
        return v
    }

    func updateUIView(_ v: Viewer3DContainer, context: Context) {
        if v.lastJS != js { v.show(js) }
    }
}

// MARK: - Paseo con GPS

/// La persona caminando (o corriendo / en bici) con el perrito, y el paisaje desplazándose detrás.
struct GPSSceneView: UIViewRepresentable {
    /// ciudad, sendero, playa o montana (claves de THEMES en la página)
    let scene: String
    /// 1 caminar, 2 correr, 3 bici: velocidad del paisaje
    let speed: Int

    var js: String {
        // Al aire libre: nunca la cinta ni la bici estática.
        let key = speed == 1 ? "walkFree" : speed == 2 ? "runOutdoor" : "roadCycling"
        return DogLook.js + "forjaTheme('\(scene)',\(speed));forjaShow('\(key)','none','',1);"
    }

    func makeUIView(context: Context) -> Viewer3DContainer {
        let v = Viewer3DContainer(host: .exercise)
        v.show(js)
        return v
    }

    func updateUIView(_ v: Viewer3DContainer, context: Context) {
        if v.lastJS != js { v.show(js) }
    }
}

// MARK: - Mapa muscular

/// Cuerpo 3D con los músculos trabajados pintados según su intensidad.
struct MuscleMapView: UIViewRepresentable {
    let intensities: [String: Double]
    var view: String = "both"
    /// Músculo a resaltar en verde (clave de mapKey).
    var selected: String? = nil

    var json: String {
        var pairs = intensities.sorted { $0.key < $1.key }.map { "\"\($0.key)\":\(String(format: "%.3f", $0.value))" }
        if let s = selected {
            if intensities[s] == nil { pairs.append("\"\(s)\":0.001") }
            pairs.append("\"_sel\":\"\(s)\"")
        }
        return "{" + pairs.joined(separator: ",") + "}"
    }

    var js: String { "forjaMap(\(json));" }

    func makeUIView(context: Context) -> Viewer3DContainer {
        let v = Viewer3DContainer(host: .muscleMap)
        v.show(js)
        return v
    }

    func updateUIView(_ v: Viewer3DContainer, context: Context) {
        if v.lastJS != js { v.show(js) }
    }
}
