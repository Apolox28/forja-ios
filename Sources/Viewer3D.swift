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
            try engine.write(to: dir.appendingPathComponent("engine.js"), atomically: true, encoding: .utf8)
            let model = "window.FORJA_MODEL='" + (try Data(contentsOf: glbURL)).base64EncodedString() + "';"
            try model.write(to: dir.appendingPathComponent("model.js"), atomically: true, encoding: .utf8)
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
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        pendingJS = containers.allObjects.last(where: { $0.window != nil })?.lastJS ?? pendingJS
        load()
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        ready = true
        if let js = pendingJS {
            pendingJS = nil
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    /// Pausa el dibujo cuando el visor no está en pantalla.
    func setVisible(_ visible: Bool) {
        guard ready else { return }
        webView.evaluateJavaScript("window.forjaPause && forjaPause(\(visible ? "false" : "true"));", completionHandler: nil)
    }

    func run(_ js: String) {
        if ready {
            webView.evaluateJavaScript(js, completionHandler: nil)
        } else {
            pendingJS = js
        }
    }

    /// Cuando un contenedor deja la pantalla, el visor vuelve al último que siga visible.
    func reassign() {
        guard webView.superview == nil || webView.window == nil else { return }
        for c in containers.allObjects.reversed() where c.window != nil {
            c.take()
            return
        }
    }

    // MARK: Página

    static func page(_ mode: Mode) -> String {
        let script: String
        switch mode {
        case .exercise:
            script = """
            var canvas = document.getElementById('c'), hint = document.getElementById('h');
            var R = FORJA3D.makeRenderer(canvas), ST = null, PERIOD = 2600, T0 = null, dogReady = false, dogOpts = {};
            var DPR = Math.min(window.devicePixelRatio || 1, 2), paused = false, running = true, wantDog = null;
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
                if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { if (m && m.dispose) m.dispose(); });
              });
            }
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
              if (dogReady && !dogOpts.hidden) { try { FORJA_DOG.attach(ST, FORJA_DOG.behaviorFor(k, eq)); } catch (e) {} }
              T0 = null; yaw = 0; vel = 0; homing = false;
              base = { c: ST.camera.position.clone(), t: ST.target ? ST.target.clone() : guessTarget() };
              size();
              // Dibuja ya la escena nueva para reutilizar los shaders antes de liberar la anterior.
              ST.update(0); R.render(ST.scene, ST.camera);
              // El perrito comparte geometría y materiales entre escenas: se saca antes de liberar la anterior.
              if (old) { if (old.dog) old.scene.remove(old.dog.group); disposeScene(old.scene); }
            }
            window.forjaShow = show;
            // Aspecto del perrito (Apariencia): se aplica antes de crear la escena
            window.forjaDog = function (o) { dogOpts = o || {}; if (window.FORJA_DOG && FORJA_DOG.setLook) FORJA_DOG.setLook(dogOpts); };
            // Fondo 3D (Apariencia): el fondo de la página y el suelo de estudio a juego, sin línea de horizonte
            // Siluetas en SVG para los paisajes (se repiten en horizontal y pueden desplazarse)
            function svgURL(w, h, body) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + body + '</svg>') + '")'; }
            function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
            function city(c, win, seed) {
              var r = rng(seed), b = '', x = 0;
              while (x < 358) {
                var bw = Math.min(20 + r() * 34, 360 - x), bh = 38 + r() * 76;
                b += '<rect x="' + x + '" y="' + (120 - bh) + '" width="' + bw + '" height="' + bh + '" fill="' + c + '"/>';
                if (win) for (var yy = 126 - bh; yy < 112; yy += 10) for (var xx = x + 4; xx < x + bw - 6; xx += 8) if (r() > 0.5) b += '<rect x="' + xx + '" y="' + yy + '" width="3" height="4" fill="' + win + '"/>';
                x += bw + 2 + r() * 5;
              }
              return svgURL(360, 120, b);
            }
            function trees(c, seed) {
              var r = rng(seed), b = '', x = 0;
              while (x < 290) {
                var t = 18 + r() * 22;
                if (r() > 0.4) b += '<polygon points="' + x + ',140 ' + (x + t / 2) + ',' + (140 - t * 2.4) + ' ' + (x + t) + ',140" fill="' + c + '"/>';
                else b += '<rect x="' + (x + t / 2 - 2) + '" y="' + (140 - t) + '" width="4" height="' + t + '" fill="' + c + '"/><circle cx="' + (x + t / 2) + '" cy="' + (140 - t * 1.4) + '" r="' + (t * 0.75) + '" fill="' + c + '"/>';
                x += t * 0.8 + r() * 10;
              }
              return svgURL(300, 140, b);
            }
            function palms(c, seed) {
              var r = rng(seed), b = '';
              for (var i = 0; i < 3; i++) {
                var x = 40 + i * 140 + r() * 40, h = 90 + r() * 40, top = 160 - h;
                b += '<path d="M' + x + ' 160 Q' + (x + 12) + ' ' + (160 - h / 2) + ' ' + (x + 6) + ' ' + top + '" stroke="#7a5a3a" stroke-width="6" fill="none"/>';
                for (var a = 0; a < 5; a++) { var ang = -2.6 + a * 0.55, lx = x + 6 + Math.cos(ang) * 42, ly = top + Math.sin(ang) * 22 + 14; b += '<path d="M' + (x + 6) + ' ' + top + ' Q' + ((x + 6 + lx) / 2) + ' ' + (top - 14) + ' ' + lx + ' ' + ly + '" stroke="' + c + '" stroke-width="7" fill="none" stroke-linecap="round"/>'; }
              }
              return svgURL(420, 160, b);
            }
            function mountains(c, snow, seed) {
              var r = rng(seed), pts = '0,160 0,110', x = 0, b = '';
              while (x < 520) { x += 60 + r() * 60; var y = 20 + r() * 80; pts += ' ' + x + ',' + y; if (snow) b += '<polygon points="' + (x - 14) + ',' + (y + 16) + ' ' + x + ',' + y + ' ' + (x + 14) + ',' + (y + 16) + '" fill="' + snow + '"/>'; }
              pts += ' 600,110 600,160';
              return svgURL(600, 160, '<polygon points="' + pts + '" fill="' + c + '"/>' + b);
            }
            function clouds() {
              var r = rng(17), b = '';
              for (var i = 0; i < 4; i++) { var x = 30 + i * 100 + r() * 30, y = 25 + r() * 50, s = 14 + r() * 10; b += '<g fill="#ffffff" opacity="0.85"><ellipse cx="' + x + '" cy="' + y + '" rx="' + (s * 1.8) + '" ry="' + s + '"/><ellipse cx="' + (x + s) + '" cy="' + (y - s * 0.6) + '" rx="' + (s * 1.2) + '" ry="' + s + '"/></g>'; }
              return svgURL(400, 120, b);
            }
            var L_CLOUDS = { img: clouds(), w: 400, sh: 120, y: 0.02, h: 0.22, n: 1 };
            var THEMES = {
              grafito: { bg: 'radial-gradient(120% 95% at 50% 30%,#363a44 0%,#22252c 55%,#16181d 100%)', floor: '#262930', floorEdge: 'rgba(38,41,48,0)' },
              claro: { bg: 'radial-gradient(120% 95% at 50% 25%,#ffffff 0%,#eceef1 50%,#d6d9df 100%)', floor: '#e2e5ea', floorEdge: 'rgba(226,229,234,0)' },
              noche: { bg: 'radial-gradient(120% 95% at 50% 25%,#2b3a5c 0%,#18213a 55%,#0c1222 100%)', floor: '#1c2742', floorEdge: 'rgba(28,39,66,0)' },
              gimnasio: { bg: 'radial-gradient(45% 55% at 50% -5%,rgba(255,236,200,.28) 0%,transparent 70%),linear-gradient(180deg,#2a2d33 0%,#1b1d22 60%,#121317 100%)', floor: '#24262b', floorEdge: 'rgba(36,38,43,0)', pattern: 'tiles' },
              madera: { bg: 'radial-gradient(80% 70% at 50% 20%,#6b4a33 0%,#3e2a1d 55%,#21160f 100%)', floor: '#8a5d3b', floorEdge: 'rgba(138,93,59,0)', pattern: 'wood' },
              atardecer: { bg: 'radial-gradient(60% 45% at 50% 62%,rgba(255,214,140,.55) 0%,transparent 70%),linear-gradient(180deg,#3b2a5c 0%,#a5487a 45%,#f08a5d 78%,#f6c26b 100%)', floor: '#d98c66', floorEdge: 'rgba(217,140,102,0)', pattern: 'sand' },
              bosque: { bg: 'radial-gradient(22% 18% at 20% 30%,rgba(190,255,190,.18) 0%,transparent 100%),radial-gradient(16% 14% at 78% 22%,rgba(255,255,200,.16) 0%,transparent 100%),radial-gradient(26% 20% at 70% 60%,rgba(140,220,170,.12) 0%,transparent 100%),radial-gradient(120% 95% at 50% 30%,#2f5a45 0%,#1b3a2c 55%,#0d1f17 100%)', floor: '#2c4a36', floorEdge: 'rgba(44,74,54,0)', pattern: 'sand' },
              neon: { bg: 'radial-gradient(40% 35% at 18% 20%,rgba(255,60,200,.35) 0%,transparent 100%),radial-gradient(40% 35% at 82% 25%,rgba(0,220,255,.3) 0%,transparent 100%),radial-gradient(120% 95% at 50% 40%,#1d1338 0%,#120b26 60%,#08051a 100%)', floor: '#140d2c', floorEdge: 'rgba(20,13,44,0)', pattern: 'grid' },
              // Claros
              cielo: { bg: 'linear-gradient(180deg,#8ec9f5 0%,#c4e4fb 45%,#eef7ff 100%)', floor: '#dfe9f2', floorEdge: 'rgba(223,233,242,0)', layers: [L_CLOUDS] },
              menta: { bg: 'radial-gradient(120% 95% at 50% 25%,#f4fffa 0%,#d9f3e8 55%,#bfe6d5 100%)', floor: '#d3efe2', floorEdge: 'rgba(211,239,226,0)' },
              arena: { bg: 'radial-gradient(120% 95% at 50% 25%,#fffaf0 0%,#f5e8cf 55%,#e8d3ad 100%)', floor: '#ecdcbc', floorEdge: 'rgba(236,220,188,0)', pattern: 'sand' },
              lavanda: { bg: 'radial-gradient(120% 95% at 50% 25%,#fbf8ff 0%,#e9e1fa 55%,#d4c8f0 100%)', floor: '#e2d9f6', floorEdge: 'rgba(226,217,246,0)' },
              // Paisajes (también los usa la escena del GPS, que los hace desplazarse)
              ciudad: { bg: 'linear-gradient(180deg,#9fd0f7 0%,#d8ecfb 55%,#eef3f7 100%)', floor: '#a7afb8', floorEdge: 'rgba(167,175,184,0)', pattern: 'tiles',
                        layers: [L_CLOUDS, { img: city('#b9c7d6', '', 11), w: 360, sh: 120, y: 0.30, h: 0.30, n: 1 }, { img: city('#7a8ca3', '#fff3b0', 5), w: 360, sh: 120, y: 0.36, h: 0.30, n: 2 }] },
              sendero: { bg: 'linear-gradient(180deg,#a9dcf5 0%,#e2f4e4 55%,#d8ecc9 100%)', floor: '#a68a5e', floorEdge: 'rgba(166,138,94,0)', pattern: 'sand',
                         layers: [L_CLOUDS, { img: trees('#8cbf95', 3), w: 300, sh: 140, y: 0.28, h: 0.30, n: 1 }, { img: trees('#3f7d52', 9), w: 300, sh: 140, y: 0.36, h: 0.32, n: 2 }] },
              playa: { bg: 'linear-gradient(180deg,#7cc6f2 0%,#cdeafb 44%,#3fa9d6 44.5%,#6cc2df 55%,#f3e2b8 55.5%,#ecd6a6 100%)', floor: '#ecd6a6', floorEdge: 'rgba(236,214,166,0)', pattern: 'sand',
                       layers: [L_CLOUDS, { img: palms('#2f6f4a', 4), w: 420, sh: 160, y: 0.24, h: 0.34, n: 2 }] },
              montana: { bg: 'linear-gradient(180deg,#8fc3ec 0%,#d6ebf8 55%,#e6efe0 100%)', floor: '#8f9d78', floorEdge: 'rgba(143,157,120,0)', pattern: 'sand',
                         layers: [L_CLOUDS, { img: mountains('#c2cfdf', '#ffffff', 2), w: 600, sh: 160, y: 0.22, h: 0.34, n: 1 }, { img: mountains('#7d95ad', '', 6), w: 600, sh: 160, y: 0.32, h: 0.30, n: 2 }] }
            };
            // moving: 0 quieto; 1 caminar, 2 correr, 3 bici (el paisaje se desplaza detrás de la persona)
            window.forjaTheme = function (k, moving) {
              var th = THEMES[k] || THEMES.grafito, w = document.getElementById('w');
              window.FORJA3D_THEME = th; w.style.background = th.bg;
              var s = document.getElementById('s');
              if (!s) {
                s = document.createElement('div'); s.id = 's';
                s.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;background-repeat:repeat-x';
                w.insertBefore(s, w.firstChild); canvas.style.position = 'relative';
              }
              var L = th.layers || [], H = w.clientHeight || 400, imgs = [], sizes = [], pos = [], end = [];
              L.forEach(function (l) {
                var hp = l.h * H, tw = l.w * hp / l.sh, y = Math.round(l.y * H);
                imgs.push(l.img); sizes.push('auto ' + Math.round(hp) + 'px'); pos.push('0px ' + y + 'px'); end.push(Math.round(-tw * (l.n || 1)) + 'px ' + y + 'px');
              });
              s.style.backgroundImage = imgs.length ? imgs.join(',') : 'none';
              s.style.backgroundSize = sizes.join(',');
              s.style.backgroundPosition = pos.join(',');
              var st = document.getElementById('mv');
              if (!st) { st = document.createElement('style'); st.id = 'mv'; document.head.appendChild(st); }
              if (moving && L.length) {
                st.textContent = '@keyframes fjmv{from{background-position:' + pos.join(',') + '}to{background-position:' + end.join(',') + '}}';
                s.style.animation = 'fjmv ' + (18 / moving) + 's linear infinite';
              } else { st.textContent = ''; s.style.animation = 'none'; }
            };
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
              disc.rotation.x = -Math.PI / 2; disc.position.y = -0.002; scene.add(disc);
              var dog = FORJA_DOG.create(b, { x: 0, z: 0, face: 28 });
              scene.add(dog.group);
              var cam = new THREE.PerspectiveCamera(30, 1, 0.05, 30), tgt = new THREE.Vector3(0, 0.26, 0);
              cam.position.set(0.6, 0.6, 1.85); cam.lookAt(tgt);
              return { scene: scene, camera: cam, target: tgt, dog: dog, key: null, update: function () { dog.update(performance.now()); } };
            }
            window.forjaDogOnly = function (b) {
              if (!dogReady) { wantDog = b; return; }
              var old = ST;
              ST = dogStage(b); PERIOD = 2400; T0 = null; yaw = 0; vel = 0; homing = false;
              base = { c: ST.camera.position.clone(), t: ST.target.clone() };
              size(); ST.update(0); R.render(ST.scene, ST.camera);
              if (old) { if (old.dog) old.scene.remove(old.dog.group); disposeScene(old.scene); }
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
            ? "<script src=\"dog.js\"></script>\n<script src=\"dogmodel.js\"></script>"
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
        let web = host.webView
        if web.superview !== self {
            web.removeFromSuperview()
            web.frame = bounds
            web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            addSubview(web)
        }
        host.setVisible(true)
        if let js = lastJS { host.run(js) }
    }

    func show(_ js: String) {
        lastJS = js
        take()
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
    let exercise: Exercise
    /// ciudad, sendero, playa o montana (claves de THEMES en la página)
    let scene: String
    /// 1 caminar, 2 correr, 3 bici: velocidad del paisaje
    let speed: Int

    var js: String {
        DogLook.js + "forjaTheme('\(scene)',\(speed));forjaShow('\(ExerciseSeed.animationKey(for: exercise))','\(ExerciseSeed.animationEquipment(exercise.equipment))','',1);"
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

    var json: String {
        let pairs = intensities.sorted { $0.key < $1.key }.map { "\"\($0.key)\":\(String(format: "%.3f", $0.value))" }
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
