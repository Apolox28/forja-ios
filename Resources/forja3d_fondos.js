/* Forja · mundos 3D alrededor de la persona (visor de ejercicios y paseo con GPS).
 *
 * Cada fondo es UNA sola malla (un draw call): cielo, suelo y objetos fusionados, con la luz ya pintada en el color de
 * cada vértice. Se guarda en caché y se reutiliza entre ejercicios; al cambiar de fondo se libera la anterior.
 * La persona está en el origen y mira hacia +x. Nada con altura a menos de 6 m: la cámara gira a 2,6-5,2 m.
 *   forjaTheme(clave, moving)   moving: 0 quieto; 1 caminar, 2 correr, 3 bici (el mundo pasa hacia atrás, -x)
 *   forjaFondoAttach(stage)     mete el mundo en la escena (y lo saca de la anterior); llamar ANTES de liberar la vieja
 *   forjaFondoFrame(ms)         en cada fotograma
 */
(function () {
  'use strict';
  var L = 96, SPEED = [0, 1.4, 3, 6];
  var P, C, W, RND, F, MODE, AX, G = null, E = null;

  // ------------------------------------------------------------ constructor de geometría
  function rng(s) { return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
  function r(a, b) { return a + RND() * (b - a); }
  function pick(a) { return a[Math.floor(RND() * a.length)]; }
  function unit() {
    if (G) return G;
    var T = THREE;
    function n(g) { var x = g.index ? g.toNonIndexed() : g; return x.attributes.position.array; }
    E = new T.Euler();
    G = { box: n(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), cyl: n(new T.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0)),
      cone: n(new T.ConeGeometry(0.5, 1, 8).translate(0, 0.5, 0)), pyr: n(new T.ConeGeometry(0.7071, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0)),
      ball: n(new T.IcosahedronGeometry(0.5, 2)), gem: n(new T.IcosahedronGeometry(0.5, 0)), spk: n(new T.ConeGeometry(0.5, 1, 4, 1, true).translate(0, 0.5, 0)), rock: n(new T.IcosahedronGeometry(0.5, 1)), dome: n(new T.SphereGeometry(0.5, 12, 6, 0, 6.2832, 0, 1.5708)),
      flat: n(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), disk: n(new T.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2)),
      tor: n(new T.TorusGeometry(0.5, 0.06, 6, 20)), sky: n(new T.SphereGeometry(100, 32, 20)), sea: n(new T.PlaneGeometry(1, 1, 60, 14).rotateX(-Math.PI / 2)) };
    return G;
  }
  function rgb(h) { return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }
  function mix(a, b, t) { a = rgb(a); b = rgb(b); return (Math.round(a[0] + (b[0] - a[0]) * t) << 16) | (Math.round(a[1] + (b[1] - a[1]) * t) << 8) | Math.round(a[2] + (b[2] - a[2]) * t); }
  // g: forma; tamaño; posición (y = base); color. o: ry/rx/rz giros, c2 color de arriba, u sin luz, f 0..1 niebla, m modo
  function put(g, sx, sy, sz, x, y, z, c, o) {
    o = o || {};
    var a = unit()[g], m = new THREE.Matrix4().makeRotationFromEuler(E.set(o.rx || 0, o.ry || 0, o.rz || 0, o.ro ? 'YXZ' : 'XYZ')), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    m.scale(new THREE.Vector3(sx, sy, sz)).setPosition(x, y, z).premultiply(F);
    var k1 = rgb(c), k2 = o.c2 != null ? rgb(o.c2) : k1, e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), ju = o.u ? 1 : 1 + (RND() - 0.5) * 0.07;
    var mode = o.m != null ? o.m : MODE, fog = Math.round((o.f != null ? o.f : 1) * 255);
    for (var i = 0; i < a.length; i += 9) {
      for (var j = 0; j < 3; j++) v[j].set(a[i + j * 3], a[i + j * 3 + 1], a[i + j * 3 + 2]).applyMatrix4(m);
      var s = 1;
      e1.subVectors(v[1], v[0]); e2.subVectors(v[2], v[0]); e1.cross(e2);
      if (e1.lengthSq() < 1e-12) continue; // la punta de los conos trae triángulos vacíos
      if (!o.u) {
        e1.normalize();
        s = (0.66 + 0.3 * Math.max(0, e1.x * 0.45 + e1.y * 0.72 + e1.z * 0.53) + 0.08 * e1.y) * ju;
      }
      for (j = 0; j < 3; j++) {
        var t = a[i + j * 3 + 1]; t = Math.max(0, Math.min(1, g === 'ball' || g === 'rock' ? t + 0.5 : t));
        var ao = o.u ? 1 : s * (0.84 + 0.16 * Math.min(1, Math.max(0, v[j].y) / 1.2));
        P.push(v[j].x, v[j].y, v[j].z);
        for (var q = 0; q < 3; q++) C.push(Math.max(0, Math.min(255, (k1[q] + (k2[q] - k1[q]) * t) * ao)));
        C.push(fog); W.push(AX || 0, mode);
      }
    }
  }
  function at(x, z, ry, fn, y, s) { // dibuja fn con el origen en (x, z); en los paseos ese punto da la vuelta al mundo
    var of = F, oa = AX; F = new THREE.Matrix4().makeRotationY(ry || 0).scale(new THREE.Vector3(s || 1, s || 1, s || 1)).setPosition(x, y || 0, z).premultiply(of);
    if (oa === null) AX = x; // un objeto hecho de partes da la vuelta entero
    fn(); F = of; AX = oa;
  }
  function ring(n, r0, r1, fn) { for (var i = 0; i < n; i++) { var a = (i + r(-0.35, 0.35)) / n * 6.2832, d = r(r0, r1); at(Math.sin(a) * d, Math.cos(a) * d, a + Math.PI, fn); } }
  // a lo largo del camino: n objetos repartidos en todo el recorrido, entre z0 y z1
  function row(n, z0, z1, fn, jit, turn) { for (var i = 0; i < n; i++) at((i + (jit ? r(-0.4, 0.4) : 0)) / n * L - L / 2 + 0.5, r(z0, z1), turn || 0, fn); }
  function flat(x0, x1, z0, z1, y, c, o) { put('flat', x1 - x0, 1, z1 - z0, (x0 + x1) / 2, y, (z0 + z1) / 2, c, mixo(o, { u: 1 })); }
  function mixo(a, b) { var o = {}, k; for (k in b) o[k] = b[k]; for (k in a || {}) o[k] = a[k]; return o; }
  function shade(d, c, dz) { put('disk', d, 1, dz || d, 0, -0.005, 0, c, { u: 1 }); } // sombra en el suelo
  function quiet(fn) { var m = MODE; MODE = 0; fn(); MODE = m; } // quieto aunque se camine (lo lejano)

  // ------------------------------------------------------------ cielo y lejanía
  var SKY = null;
  function sky(top, mid, hor) {
    SKY = hor; var a = unit().sky;
    for (var i = 0; i < a.length; i += 3) {
      var h = a[i + 1] / 100, c = rgb(h < 0.02 ? hor : h < 0.28 ? mix(hor, mid, (h - 0.02) / 0.26) : mix(mid, top, Math.min(1, (h - 0.28) / 0.5)));
      P.push(a[i], a[i + 1], a[i + 2]); C.push(c[0], c[1], c[2], 0); W.push(0, 0);
    }
  }
  function ground(c) { put('disk', 198, 1, 198, 0, -0.02, 0, c, { u: 1, m: 0 }); }
  function far(az, d, y) { return [Math.sin(az) * d, y, Math.cos(az) * d]; }
  function disc(az, el, d, c, o) { var h = Math.cos(el) * 94, f = far(az, h, Math.sin(el) * 94); put('ball', d, d, d, f[0], f[1], f[2], c, mixo(o, { u: 1, f: 0, m: 0 })); }
  function sun(az, el, d, c, halo) { if (halo != null) disc(az, el, d * 1.5, halo); var h = Math.cos(el) * 91, f = far(az, h, Math.sin(el) * 91); put('ball', d, d, d, f[0], f[1], f[2], c, { u: 1, f: 0, m: 0 }); }
  function clouds(n, c, c2, y0, y1) {
    for (var i = 0; i < n; i++) {
      var a = (i + r(-0.3, 0.3)) / n * 6.2832, f = far(a, r(60, 80), r(y0 || 16, y1 || 34)), w = r(4, 8);
      AX = f[0];
      for (var k = -2; k <= 2; k++) put('ball', w * r(0.7, 1.1), w * (0.55 - Math.abs(k) * 0.1), w * 0.8, f[0] + k * w * 0.42, f[1] + r(-0.2, 0.3), f[2] + r(-1, 1), c2, { c2: c, u: 1, f: 0, m: 2 });
      AX = null;
    }
  }
  function stars(n, c) { for (var i = 0; i < n; i++) { var el = Math.asin(r(0.08, 1)), a = r(0, 6.2832), h = Math.cos(el) * 96, s = r(0.18, 0.5); put('gem', s, s, s, Math.sin(a) * h, Math.sin(el) * 96, Math.cos(a) * h, c, { u: 1, f: 0, m: 0 }); } }
  function peaks(n, d0, d1, h0, h1, c, snow) {
    quiet(function () {
      for (var i = 0; i < n; i++) {
        var a = (i + r(-0.35, 0.35)) / n * 6.2832, f = far(a, r(d0, d1), -0.5), h = r(h0, h1), w = h * r(1.5, 2.1), ry = r(0, 3);
        put('cone', w, h, w, f[0], f[1], f[2], c, { ry: ry, f: 0, c2: mix(c, 0xffffff, 0.12) });
        if (snow != null) put('cone', w * 0.36, h * 0.36, w * 0.36, f[0], f[1] + h * 0.645, f[2], snow, { ry: ry, f: 0 });
      }
    });
  }
  function hills(n, d0, d1, c, c2, k) { quiet(function () { for (var i = 0; i < n; i++) { var a = (i + r(-0.3, 0.3)) / n * 6.2832, f = far(a, r(d0, d1), -2), w = r(30, 48); put('dome', w, r(9, 17) * (k || 1), w, f[0], f[1], f[2], RND() < 0.5 ? c : c2, { f: 0 }); } }); }
  function skyline(n, d0, d1, h0, h1, c, win, wc) {
    quiet(function () {
      ring(n, d0, d1, function () {
        var w = r(4, 7), h = r(h0, h1), dd = r(4, 6);
        put('box', w, h, dd, 0, -0.1, 0, c, { f: 0 });
        if (RND() < 0.3) put('cyl', 0.25, r(2, 4), 0.25, 0, h, 0, c, { f: 0 });
        if (win) for (var y = 1.5; y < h - 1; y += 1.6) for (var x = -w / 2 + 0.8; x < w / 2 - 0.4; x += 1.2) if (RND() < win) put('box', 0.5, 0.75, 0.06, x, y, dd / 2, pick(wc), { u: 1, f: 0 });
      });
    });
  }

  // ------------------------------------------------------------ objetos
  function tree(c, c2, trunk, sh) { var h = r(1.3, 2.1), w = r(1.9, 2.7); shade(w * 1.1, sh); put('cyl', 0.28, h + 0.6, 0.28, 0, 0, 0, trunk); put('rock', w, w * 0.9, w, 0, h + w * 0.35, 0, c, { c2: c2, ry: r(0, 6) }); put('rock', w * 0.7, w * 0.62, w * 0.7, w * 0.36, h + w * 0.2, w * 0.1, c, { c2: c2, ry: r(0, 6) }); put('rock', w * 0.62, w * 0.6, w * 0.62, -w * 0.35, h + w * 0.28, -w * 0.12, c, { c2: c2, ry: r(0, 6) }); }
  function pine(c, c2, trunk, sh, snow) { var h = r(3.2, 5.6), w = h * 0.46; shade(w * 1.1, sh); put('cyl', 0.26, 0.9, 0.26, 0, 0, 0, trunk); for (var i = 0; i < 4; i++) { var k = 1 - i * 0.22; put('cone', w * k, h * 0.36, w * k, 0, 0.55 + i * h * 0.19, 0, c, { c2: snow != null && i > 1 ? snow : c2, ry: i }); } }
  function bush(c, c2, sh, fl) { var w = r(0.8, 1.3); shade(w * 1.3, sh); put('rock', w, w * 0.8, w, 0, w * 0.3, 0, c, { c2: c2 }); put('rock', w * 0.8, w * 0.6, w * 0.8, w * 0.5, w * 0.24, w * 0.1, c, { c2: c2 }); if (fl) for (var i = 0; i < 6; i++) { var a = r(0, 6.2832); put('gem', 0.12, 0.12, 0.12, Math.cos(a) * w * 0.42, w * r(0.4, 0.62), Math.sin(a) * w * 0.42, pick(fl), { u: 1 }); } }
  function rock(c, sh) { var w = r(0.5, 1.5); shade(w * 1.3, sh); put('rock', w, w * 0.7, w * 0.85, 0, w * 0.2, 0, c, { ry: r(0, 6) }); if (RND() < 0.6) put('rock', w * 0.5, w * 0.4, w * 0.5, w * 0.6, w * 0.1, 0.2, c, { ry: r(0, 6) }); }
  function palm(sh) {
    var h = r(3.8, 5.2), lean = r(0.5, 1.1), n = 6, px = 0, i; shade(2.2, sh);
    for (i = 0; i < n; i++) { var t = i / n, x = lean * t * t; put('cyl', 0.3 - t * 0.1, h / n + 0.05, 0.3 - t * 0.1, x, h * t, 0, i % 2 ? 0x9a7449 : 0x8a663f); px = x; }
    for (i = 0; i < 9; i++) { var a = i / 9 * 6.2832, ca = Math.cos(a), sa = Math.sin(a); for (var k = 0, d = 0, y = h + 0.1; k < 4; k++) { var t2 = 0.45 - k * 0.38, dx = 0.52 * Math.cos(t2), dy = 0.52 * Math.sin(t2); put('box', 0.6, 0.05, [0.3, 0.46, 0.38, 0.2][k], px + ca * (d + dx / 2), y + dy / 2, sa * (d + dx / 2), k % 2 ? 0x3f8f52 : 0x4ca35f, { ry: -a, rz: t2, ro: 1 }); d += dx; y += dy; } }
    for (i = 0; i < 3; i++) put('ball', 0.24, 0.24, 0.24, px + Math.cos(i * 2) * 0.2, h + 0.08, Math.sin(i * 2) * 0.2, 0x5a3d24);
  }
  function lamp(c, l) { put('cyl', 0.12, 4.2, 0.12, 0, 0, 0, c); put('cyl', 0.34, 0.25, 0.34, 0, 0, 0, c); put('box', 0.08, 0.08, 1, 0, 4.1, 0.45, c); put('box', 0.22, 0.12, 0.5, 0, 4.0, 0.95, c); put('box', 0.18, 0.04, 0.42, 0, 3.97, 0.95, l, { u: 1 }); }
  function bench(w, m) { for (var i = 0; i < 3; i++) { put('box', 1.7, 0.05, 0.13, 0, 0.44, -0.16 + i * 0.16, w); put('box', 1.7, 0.12, 0.04, 0, 0.6 + i * 0.15, -0.26 - i * 0.03, w); } [-0.7, 0.7].forEach(function (x) { put('box', 0.07, 0.44, 0.46, x, 0, 0, m); put('box', 0.07, 0.62, 0.06, x, 0.4, -0.3, m); }); }
  function car(c) {
    put('flat', 4.2, 1, 1.9, 0, -0.004, 0, 0x4a4f57, { u: 1 }); put('box', 4, 0.5, 1.65, 0, 0.32, 0, c); put('box', 3.7, 0.16, 1.55, 0, 0.8, 0, c); put('box', 2.1, 0.52, 1.45, -0.2, 0.9, 0, 0x2c3844); put('box', 1.8, 0.06, 1.36, -0.2, 1.4, 0, c);
    [-1.2, 1.25].forEach(function (x) { [-0.8, 0.8].forEach(function (z) { put('cyl', 0.66, 0.2, 0.66, x, 0.34, z - 0.1, 0x1f2226, { rx: Math.PI / 2 }); put('cyl', 0.34, 0.24, 0.34, x, 0.34, z - 0.12, 0xb9c0c8, { rx: Math.PI / 2 }); }); });
    [-0.55, 0.55].forEach(function (z) { put('box', 0.06, 0.16, 0.32, 2, 0.58, z, 0xfff3c4, { u: 1 }); put('box', 0.06, 0.14, 0.3, -2, 0.6, z, 0xd8433b, { u: 1 }); });
  }
  function building(w, h, d, c, g, shop) {
    put('box', w, h, d, 0, 0, 0, c); put('box', w + 0.3, 0.35, d + 0.3, 0, h, 0, mix(c, 0xffffff, 0.35)); put('box', 1.6, 1, 1.4, w * 0.2, h + 0.3, 0, mix(c, 0x000000, 0.2));
    var nx = Math.max(2, Math.floor(w / 1.7));
    for (var y = 4.1; y < h - 1.4; y += 2.2) for (var i = 0; i < nx; i++) { var x = (i + 0.5) / nx * w - w / 2; put('box', 1.06, 1.46, 0.1, x, y - 0.03, d / 2, mix(c, 0xffffff, 0.5)); put('box', 0.86, 1.25, 0.14, x, y + 0.07, d / 2, pick(g), { u: 1 }); if (RND() < 0.2) { put('box', 1.2, 0.3, 0.4, x, y - 0.3, d / 2 + 0.2, 0x8a5a3c); put('ball', 1.1, 0.35, 0.4, x, y + 0.02, d / 2 + 0.2, 0x5c9b57); } }
    put('box', w * 0.86, 2.2, 0.12, 0, 0.4, d / 2, 0x3c4a57, { c2: 0x6f8799 }); put('box', 1, 2.3, 0.2, w * 0.28, 0, d / 2, mix(c, 0x000000, 0.5));
    for (i = 0; i < 8; i++) put('box', w * 0.9 / 8, 0.08, 1, (i + 0.5) / 8 * w * 0.9 - w * 0.45, 2.75, d / 2 + 0.5, i % 2 ? 0xfafafa : shop, { rx: 0.35 });
  }
  function umbrella(a, b) { shade(2.3, 0xd9c08a); put('cyl', 0.07, 2.2, 0.07, 0, 0, 0, 0xf4f1ea); for (var i = 0; i < 8; i++) { var t = i / 8 * 6.2832; put('box', 1.12, 0.05, 0.86, Math.cos(t) * 0.56, 2, Math.sin(t) * 0.56, i % 2 ? a : b, { ry: -t, rz: -0.42 }); } put('ball', 0.13, 0.13, 0.13, 0, 2.3, 0, a); }
  function boat(c) { put('box', 4, 0.8, 1.4, 0, -0.1, 0, c); put('box', 1.2, 0.8, 0.9, 2.2, -0.1, 0, c, { ry: 0.785 }); put('cyl', 0.12, 5.4, 0.12, 0, 0.6, 0, 0x8a6a48); put('pyr', 2.8, 4.6, 0.06, 1, 1.1, 0, 0xffffff, { u: 1 }); put('pyr', 1.8, 3.4, 0.06, -0.9, 1.1, 0, 0xffe1d2, { u: 1 }); }
  function cactus() { var h = r(1.5, 2.6); shade(1, 0xcdb07a); put('cyl', 0.42, h, 0.42, 0, 0, 0, 0x5e9460); put('ball', 0.42, 0.42, 0.42, 0, h, 0, 0x5e9460); [1, -1].forEach(function (s) { var y = h * r(0.4, 0.6); put('cyl', 0.24, 0.5, 0.24, s * 0.2, y, 0, 0x568a59, { rz: -s * Math.PI / 2 }); put('cyl', 0.24, 0.7, 0.24, s * 0.62, y - 0.1, 0, 0x62996a); put('ball', 0.24, 0.24, 0.24, s * 0.62, y + 0.6, 0, 0x62996a); }); put('ball', 0.18, 0.14, 0.18, 0, h + 0.2, 0, 0xff8fb0, { u: 1 }); }
  function balloon(c, c2) { for (var i = 0; i < 10; i++) { var a = i / 10 * 6.2832; put('ball', 3, 5.4, 3, Math.cos(a) * 1.05, 4, Math.sin(a) * 1.05, i % 2 ? c : c2); } put('cone', 2.6, 2.4, 2.6, 0, 2.4, 0, c, { rx: Math.PI }); put('box', 0.9, 0.7, 0.9, 0, -1, 0, 0x9a6b3f); [-0.4, 0.4].forEach(function (x) { [-0.4, 0.4].forEach(function (z) { put('cyl', 0.04, 1.8, 0.04, x, -0.4, z, 0x6a4a2c); }); }); }
  function plant(pot, c, c2) { put('cyl', 0.6, 0.55, 0.6, 0, 0, 0, pot); for (var i = 0; i < 9; i++) { var a = i * 2.4, d = 0.1 + i * 0.03; put('ball', 0.26, 1, 0.12, Math.cos(a) * d, 0.95 + i * 0.07, Math.sin(a) * d, c, { c2: c2, ry: -a, rz: -0.5 + i * 0.03 }); } }
  function island() { put('rock', 9, 7, 9, 0, -4.2, 0, 0x9c8f86); put('cyl', 8, 0.7, 8, 0, -0.8, 0, 0x8fd08a); for (var i = 0; i < 4; i++) at(r(-2.4, 2.4), r(-2.4, 2.4), 0, function () { tree(0x57a866, 0x8fd58e, 0x8a6a48, 0x78ba74); }); }
  function cabin() { shade(6, 0x6f8a58); put('box', 4, 2.3, 3.2, 0, 0, 0, 0x8a5f3c); for (var i = 0; i < 6; i++) put('box', 4.08, 0.06, 3.28, 0, 0.3 + i * 0.36, 0, 0x6d492d); put('box', 4.6, 0.16, 2.5, 0, 2.75, 0.95, 0x5a4a44, { rx: 0.7 }); put('box', 4.6, 0.16, 2.5, 0, 2.75, -0.95, 0x5a4a44, { rx: -0.7 }); put('box', 3.8, 1, 0.9, 0, 2.2, 0, 0x8a5f3c); put('box', 0.9, 1.8, 0.1, 0.9, 0, 1.6, 0x4c3220); put('box', 0.9, 0.8, 0.1, -0.9, 0.9, 1.6, 0xffe3a0, { u: 1 }); put('box', 0.5, 1.6, 0.5, -1.2, 2.8, -0.5, 0x8c8580); }

  // ---- sala: paredes a 8 m, techo y lámparas
  var H = 8, TOP = 4.6;
  function room(o) {
    SKY = o.wall; var i, k;
    flat(-H, H, -H, H, -0.02, o.floor);
    if (o.plank) for (i = 0; i < 40; i++) { var z = -H + i * 0.4; for (k = 0; k < 5; k++) { var x0 = -H + k * 3.2; flat(x0, x0 + 3.18, z, z + 0.385, -0.012, mix(o.floor, o.plank, r(0.1, 0.9))); } }
    if (o.tile) for (i = 0; i < 16; i++) for (k = 0; k < 16; k++) flat(-H + i + 0.02, -H + i + 0.98, -H + k + 0.02, -H + k + 0.98, -0.012, mix(o.floor, o.tile, r(0.6, 1)));
    [0, 1, 2, 3].forEach(function (n) {
      side(n, function () {
        put('box', 2 * H, TOP, 0.2, 0, 0, -0.1, o.wall, { c2: o.wall2 || o.wall }); put('box', 2 * H, 0.18, 0.08, 0, 0, 0.04, o.base);
        if (o.led != null) { put('box', 2 * H, 0.07, 0.07, 0, TOP - 0.35, 0.06, o.led, { u: 1 }); put('box', 2 * H, 0.04, 0.05, 0, 0.2, 0.06, o.led, { u: 1 }); }
        if (o.brick) for (i = 0; i < 150; i++) put('box', 0.42, 0.16, 0.05, Math.floor(r(-17, 17)) * 0.45 + 0.1, 0.4 + Math.floor(r(0, 20)) * 0.2, 0.01, mix(o.wall, o.brick, r(0.2, 1)));
      });
    });
    put('box', 2 * H, 0.1, 2 * H, 0, TOP, 0, o.ceil, { u: 1 });
    for (i = -2; i <= 2; i++) { if (o.beam != null) put('box', 2 * H, 0.22, 0.26, 0, TOP - 0.2, i * 3, o.beam); if (o.light != null) for (k = -1; k <= 1; k += 2) { put('box', 3, 0.06, 0.24, k * 3.6, TOP - 0.45, i * 3 + 1.5, o.light, { u: 1 }); } }
  }
  function side(n, fn) { var a = n * Math.PI / 2; at(-Math.sin(a) * H, -Math.cos(a) * H, a, fn); } // origen al pie de la pared n, mirando al centro
  function windowBig(w, h, y, fr, s1, s2, land) { put('box', w + 0.24, h + 0.24, 0.1, 0, y - 0.12, 0.03, fr); put('box', w, h, 0.08, 0, y, 0.06, s2, { c2: s1, u: 1 }); if (land != null) for (var k = 0; k < 4; k++) put('box', w / 4, h * r(0.16, 0.34), 0.05, (k - 1.5) * w / 4, y, 0.1, mix(land, 0xffffff, k * 0.06), { u: 1 }); put('box', 0.07, h, 0.07, 0, y, 0.12, fr); put('box', w, 0.07, 0.07, 0, y + h / 2, 0.12, fr); }
  function mirror(w, h, y, fr) { put('box', w + 0.12, h + 0.12, 0.08, 0, y - 0.06, 0.03, fr); put('box', w, h, 0.06, 0, y, 0.06, 0x6f7b88, { c2: 0xa9b6c2, u: 1 }); [-0.28, -0.1].forEach(function (x, i) { put('box', i ? 0.1 : 0.3, h * 1.02, 0.02, x * w, y - 0.01, 0.1, 0xc3ced8, { u: 1, rz: 0 }); }); }
  function dumbRack(m, cs) { for (var t = 0; t < 3; t++) { var y = 0.3 + t * 0.42; put('box', 4.4, 0.06, 0.5, 0, y, 0.45 - t * 0.12, m); for (var i = 0; i < 9; i++) { var x = -1.95 + i * 0.49, d = 0.17 + i * 0.012, c = pick(cs); put('cyl', 0.05, 0.36, 0.05, x - 0.18, y + 0.18, 0.45 - t * 0.12, 0xb8bec6, { rz: -Math.PI / 2 }); [-0.14, 0.14].forEach(function (q) { put('cyl', d, 0.12, d, x + q - 0.06, y + 0.18, 0.45 - t * 0.12, c, { rz: -Math.PI / 2 }); }); } } [-2.1, 2.1].forEach(function (x) { put('box', 0.09, 1.4, 0.6, x, 0, 0.35, m); }); }
  function disk(x, y, z, d, c) { put('cyl', d, 0.07, d, x, y, z, c, { rz: -Math.PI / 2 }); put('cyl', d * 0.3, 0.09, d * 0.3, x - 0.01, y, z, 0xc9ced4, { rz: -Math.PI / 2 }); }
  function rack(m, a) { [-0.65, 0.65].forEach(function (x) { [0.15, 0.95].forEach(function (z) { put('box', 0.09, 2.5, 0.09, x, 0, z, m); }); put('box', 0.09, 0.09, 0.9, x, 2.42, 0.55, m); put('box', 0.09, 0.09, 0.9, x, 0, 0.55, m); put('box', 0.1, 0.1, 0.2, x, 1.3, 1.04, a); }); put('box', 1.3, 0.09, 0.09, 0, 2.42, 0.95, m); put('box', 1.3, 0.09, 0.09, 0, 2.42, 0.15, m); put('cyl', 0.04, 2.2, 0.04, -1.1, 1.42, 1.05, 0xc9ced4, { rz: -Math.PI / 2 }); [-0.95, -0.87, 0.85, 0.93].forEach(function (x, i) { disk(x, 1.42, 1.05, i % 3 ? 0.44 : 0.36, i % 3 ? 0x22252a : a); }); }
  function treadmill(m, a) { put('box', 0.8, 0.18, 1.7, 0, 0, 0.95, m); put('box', 0.56, 0.02, 1.5, 0, 0.18, 1, 0x17181b); [-0.38, 0.38].forEach(function (x) { put('box', 0.07, 1.2, 0.1, x, 0.1, 0.3, m, { rx: -0.15 }); put('box', 0.06, 0.06, 0.7, x, 1.0, 0.5, m); }); put('box', 0.84, 0.5, 0.08, 0, 1.2, 0.2, 0x202329, { rx: -0.3 }); put('box', 0.6, 0.3, 0.03, 0, 1.3, 0.27, a, { u: 1, rx: -0.3 }); }
  function balls(cs) { for (var i = 0; i < 4; i++) put('ball', 0.65, 0.65, 0.65, (i - 1.5) * 0.8, 0.33, 0.5, cs[i % cs.length]); }
  function pendant(x, z, c, l) { put('cyl', 0.03, 1, 0.03, x, TOP - 1, z, 0x222222); put('cone', 0.8, 0.4, 0.8, x, TOP - 1.35, z, c); put('ball', 0.3, 0.22, 0.3, x, TOP - 1.36, z, l, { u: 1 }); }
  function shelfWall(w) { put('box', 1.8, 2.2, 0.36, 0, 0, 0.2, w); for (var t = 0; t < 4; t++) { put('box', 1.64, 0.44, 0.1, 0, 0.12 + t * 0.52, 0.36, mix(w, 0x000000, 0.35)); for (var i = 0; i < 4; i++) put('cyl', 0.24, 0.3, 0.24, -0.6 + i * 0.4, 0.14 + t * 0.52, 0.42, pick([0xf4efe6, 0xd5c3a3, 0x9ec7b4, 0xe2a98c])); } }
  function gym(o) {
    side(0, function () { mirror(6.5, 2.3, 0.7, o.m); at(-1.2, 0.1, 0, function () { dumbRack(o.m, o.plates); }); at(4.6, 0.1, 0, function () { rack(o.m, o.a); }); at(-5.4, 0.1, 0, function () { rack(o.m, o.a); }); });
    side(1, function () { [-4.8, -1.6, 1.6, 4.8].forEach(function (x) { at(x, 0, 0, function () { treadmill(o.m, o.a); }); }); [-3.2, 3.2].forEach(function (x) { at(x, 0, 0, function () { windowBig(4.6, 1.9, 1.95, o.frame, o.s1, o.s2, o.land); }); }); });
    side(2, function () { [-4.8, 0, 4.8].forEach(function (x) { at(x, 0.1, 0, function () { rack(o.m, o.a); }); }); [-2.4, 2.4].forEach(function (x) { at(x, 0.2, 0, function () { for (var i = 0; i < 5; i++) disk(-0.6 + i * 0.3, 0.3, 0.2, 0.56 - i * 0.05, pick(o.plates)); }); at(x, 0, 0, function () { put('box', 2.2, 1.1, 0.06, 0, 2.6, 0.05, o.poster); put('box', 1.7, 0.16, 0.08, 0, 3.1, 0.05, o.a, { u: 1 }); put('box', 1.2, 0.1, 0.08, 0, 2.85, 0.05, 0xf1f1f1, { u: 1 }); }); }); });
    side(3, function () { mirror(5.4, 2.3, 0.7, o.m); at(4.4, 0, 0, function () { balls(o.ballc); }); at(-5.4, 0.8, 0, function () { plant(o.pot, 0x3f7d52, 0x7fbf86); }); at(0, 0.5, 0, function () { for (var i = 0; i < 6; i++) { var x = -1.5 + i * 0.6; put('ball', 0.3, 0.28, 0.3, x, 0.16, 0, 0x26292e); put('tor', 0.22, 0.26, 0.3, x, 0.34, 0, 0x3a3e45); } }); at(-2.6, 0, 0, function () { put('cyl', 0.06, 1.3, 0.06, 0, 3.2, 1, 0x555a61); put('cyl', 0.5, 1.4, 0.5, 0, 1.6, 1, o.a); put('cyl', 0.52, 0.16, 0.52, 0, 2.4, 1, 0xf2f2f2); }); });
  }

  // ---- caminos (los cuatro paisajes del paseo)
  function both(fn) { [1, -1].forEach(function (s) { fn(s); }); }
  function path(w, c, peb) { flat(-100, 100, -w, w, -0.014, c, { m: 0 }); row(150, -w * 0.95, w * 0.95, function () { var d = r(0.06, 0.24); put('disk', d, 1, d * 0.7, 0, -0.006, 0, pick(peb), { u: 1 }); }, 1); }
  function grassBits(n, z0, z1, cs) { both(function (s) { row(n, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, function () { var q = pick(cs); for (var i = -1; i <= 1; i++) put('spk', 0.08, r(0.1, 0.22), 0.08, i * 0.08, -0.02, r(-0.06, 0.06), q); }, 1); }); }
  function flowers(n, z0, z1, cs) { both(function (s) { row(n, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, function () { for (var i = 0; i < 4; i++) { var x = r(-0.4, 0.4), z = r(-0.4, 0.4); put('box', 0.02, 0.2, 0.02, x, -0.02, z, 0x4f8a4c); put('gem', 0.1, 0.08, 0.1, x, 0.2, z, pick(cs), { u: 1 }); } }, 1); }); }
  function trail(n, z0, z1, fn) { both(function (s) { row(n, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, fn, 1, r(0, 6)); }); }
  function fence(z, c) { row(48, z, z, function () { put('box', 0.14, 1.05, 0.14, 0, 0, 0, c); put('box', 2, 0.1, 0.06, 0, 0.75, 0, c); put('box', 2, 0.1, 0.06, 0, 0.38, 0, c); }); }

  var THEMES = {
    grafito: { fog: 0, make: function () {
      room({ wall: 0x3a3f4a, wall2: 0x2c3039, floor: 0x2e323a, tile: 0x353a44, base: 0x1c1f25, ceil: 0x1d2026, beam: 0x272b33, light: 0xeaf1ff, led: 0xff8a3d });
      gym({ m: 0x23262d, a: 0xff8a3d, frame: 0x1c1f25, s1: 0x4b5a70, s2: 0x8494ab, land: 0x2c3542, plates: [0x1b1d22, 0x30343c, 0x4a505b], poster: 0x23262d, ballc: [0x5a6170, 0xff8a3d, 0x434956], pot: 0x50565f });
    } },
    claro: { fog: 0, make: function () {
      room({ wall: 0xdfe3e8, wall2: 0xeef0f3, floor: 0xc9ced5, tile: 0xd6dae0, base: 0xb7bec8, ceil: 0xf2f4f6, light: 0xffffff });
      gym({ m: 0x8e98a5, a: 0xff9a56, frame: 0xffffff, s1: 0x8ecbf5, s2: 0xdff1fd, land: 0x9ac9a3, plates: [0x7c8794, 0xff9a56, 0x9fc3e6], poster: 0xcdd4dc, ballc: [0xff9a56, 0x9fc3e6, 0x9fd3b4], pot: 0xf7f3ee });
    } },
    gimnasio: { fog: 0, make: function () {
      room({ wall: 0x8a5745, wall2: 0x6d4739, brick: 0xa8705a, floor: 0x2c2e33, tile: 0x34363c, base: 0x1a1b1f, ceil: 0x1f1d1c, beam: 0x3a2c22 });
      gym({ m: 0x1e2025, a: 0xff5b35, frame: 0x201f1e, s1: 0x6fb2e2, s2: 0xcfe7f7, land: 0x7f93a8, plates: [0xd0413a, 0x2f6fc4, 0xe0b52f, 0x3f9a57, 0x22252a], poster: 0x221f1e, ballc: [0xd0413a, 0x2f6fc4, 0xe0b52f], pot: 0xc9744a });
      [-4, 0, 4].forEach(function (x) { [-6.6, 6.6].forEach(function (z) { pendant(x, z, 0x24262b, 0xffe2a0); }); });
    } },
    madera: { fog: 0, make: function () {
      room({ wall: 0xcaa274, wall2: 0xb58a5d, floor: 0x8e5f3a, plank: 0xa67347, base: 0x4a2f1d, ceil: 0x5a3a24, beam: 0x3c2516 });
      [0, 1, 2, 3].forEach(function (n) { side(n, function () { for (var k = -2; k <= 2; k++) at(k * 3, 0, 0, function () { if (n % 2 && k === 0) { shelfWall(0x7a4f30); return; } put('box', 2.5, 3.1, 0.1, 0, 0.2, 0.05, 0x4a2f1d); put('box', 2.3, 2.9, 0.1, 0, 0.3, 0.08, 0xf3e6c8, { c2: 0xfff6de, u: 1 }); for (var i = -1; i <= 1; i++) { put('box', 0.05, 2.9, 0.04, i * 0.58, 0.3, 0.15, 0x6b472f); put('box', 2.3, 0.05, 0.04, 0, 1 + (i + 1) * 0.72, 0.15, 0x6b472f); } }); for (k = -2; k <= 3; k++) put('box', 0.26, TOP, 0.26, k * 3 - 1.5, 0, 0.1, 0x3c2516); }); });
      ring(8, 6.9, 7.1, function () { put('cyl', 0.04, 0.8, 0.04, 0, TOP - 1, 0, 0x2a1a10); put('ball', 0.7, 0.85, 0.7, 0, TOP - 1.4, 0, 0xffd98a, { c2: 0xfff0c0, u: 1 }); });
      [[6.8, 6.8], [-6.8, 6.8], [6.8, -6.8], [-6.8, -6.8]].forEach(function (q) { at(q[0], q[1], 0, function () { put('box', 0.9, 0.5, 0.9, 0, 0, 0, 0x4a2f1d); at(0, 0, 0, function () { plant(0x8c4b33, 0x4f7d4a, 0x86b56f); }, 0.5); }); });
    } },
    menta: { fog: 0, make: function () {
      room({ wall: 0xa9d9c4, wall2: 0xc9ecdd, floor: 0xd9b98f, plank: 0xe6cba5, base: 0xf4fffa, ceil: 0xeefaf4, light: 0xffffff });
      [0, 2].forEach(function (n) { side(n, function () { [-4.8, 0, 4.8].forEach(function (x) { at(x, 0, 0, function () { windowBig(3.4, 3, 0.7, 0xffffff, 0x8fd3f2, 0xe4f6fb, 0x86c79b); }); }); [-2.4, 2.4].forEach(function (x) { at(x, 0.7, 0, function () { plant(0xf3efe6, 0x3f9a6c, 0x7fcfa2); }); }); }); });
      [1, 3].forEach(function (n) { side(n, function () { mirror(5, 2.4, 0.6, 0xffffff); [-4.6, 4.6].forEach(function (x) { at(x, 0.1, 0, function () { shelfWall(0xd2a878); }); }); at(0, 0.3, 0, function () { balls([0xff9f80, 0x7fcfa2, 0xf6d27a, 0x9fc9ee]); }); for (var i = 0; i < 5; i++) put('cyl', 0.2, 0.9, 0.2, -6.6 + i * 0.28, 0, 0.5, pick([0xff9f80, 0x8f7fd0, 0x7fcfa2])); }); });
      ring(9, 6.2, 6.6, function () { put('cyl', 0.03, 0.9, 0.03, 0, TOP - 0.9, 0, 0xffffff); put('dome', 0.8, 0.8, 0.8, 0, TOP - 1.3, 0, 0xfffaf0); put('ball', 0.26, 0.2, 0.26, 0, TOP - 1.28, 0, 0xfff1c4, { u: 1 }); });
    } },

    noche: { fog: [30, 80], make: function () { // azotea de noche
      sky(0x060b1d, 0x16244a, 0x33457a); stars(170, 0xdfe8ff); sun(2.6, 0.5, 8, 0xf7f0d4, 0x24325a); ground(0x1a2340);
      skyline(44, 52, 78, 8, 26, 0x1b2748, 0.5, [0xffd97a, 0xffe9b0, 0x9fc0ff]); skyline(22, 30, 42, 3, 10, 0x131c38, 0.5, [0xffd97a, 0xffc46b, 0x8fb4ff]);
      put('cyl', 22, 0.02, 22, 0, -0.03, 0, 0x2b3763, { u: 1 }); for (var i = 0; i < 14; i++) for (var k = 0; k < 14; k++) if (Math.hypot(i - 6.5, k - 6.5) < 7) flat((i - 7) * 1.5 + 0.02, (i - 6) * 1.5 - 0.02, (k - 7) * 1.5 + 0.02, (k - 6) * 1.5 - 0.02, -0.006, mix(0x2b3763, 0x35437a, RND()));
      for (i = 0; i < 40; i++) (function (a) { at(Math.sin(a) * 9.6, Math.cos(a) * 9.6, a, function () { put('box', 1.56, 0.25, 0.25, 0, 0, 0, 0x3d4a7c); put('cyl', 0.07, 1, 0.07, 0.7, 0.2, 0, 0x55659c); put('box', 1.56, 0.07, 0.1, 0, 1.15, 0, 0x6d7fba); put('box', 1.5, 0.6, 0.03, 0, 0.4, 0, 0x4a5c98); }); })(i / 40 * 6.2832);
      for (i = 0; i < 8; i++) (function (a) { at(Math.sin(a) * 9.2, Math.cos(a) * 9.2, a, function () { put('cyl', 0.1, 3.6, 0.1, 0, 0, 0, 0x55659c); if (i % 2) at(1.6, -0.6, 0, function () { plant(0x55659c, 0x2f6b5a, 0x4f9a7c); }); }); for (var q = 0; q < 12; q++) { var t = q / 12, b = a + t * 0.7854, y = 3.5 - Math.sin(t * Math.PI) * 0.7; put('gem', 0.16, 0.16, 0.16, Math.sin(b) * 9.2, y, Math.cos(b) * 9.2, 0xffe2a0, { u: 1 }); } })(i / 8 * 6.2832);
    } },
    atardecer: { fog: [25, 85], make: function () {
      sky(0x3b2a5c, 0xa5487a, 0xf6a56a); sun(3.5, 0.1, 22, 0xfff0b8, 0xffc27a); clouds(9, 0xffc7a0, 0xd9688a, 12, 30); ground(0xc07a58);
      peaks(16, 66, 80, 10, 18, 0x8a4672); peaks(12, 46, 60, 5, 9, 0x6d3460);
      quiet(function () { ring(6, 34, 50, function () { var h = r(5, 9), w = r(6, 10); put('cyl', w, h, w * 0.8, 0, -0.1, 0, 0x8f4a52); put('cyl', w * 0.9, h * 0.25, w * 0.72, 0, h * 0.85, 0, 0xa85c58); }); });
      ring(14, 9, 24, function () { shade(3.4, 0x9c5f4c); var h = r(2, 2.8); put('cyl', 0.24, h, 0.24, 0, 0, 0, 0x4a2a38); put('cyl', 0.16, 1.1, 0.16, 0.1, h - 0.4, 0, 0x4a2a38, { rz: -0.7 }); put('ball', 3.4, 0.7, 2.8, 0, h + 0.2, 0, 0x5c3148, { c2: 0xc0603f }); put('ball', 2, 0.6, 1.8, 0.9, h + 0.55, 0.3, 0x5c3148, { c2: 0xd07045 }); });
      ring(18, 7.4, 20, function () { rock(0x8a4f58, 0x9c5f4c); }); ring(60, 6.5, 22, function () { for (var i = -2; i <= 2; i++) put('spk', 0.09, r(0.3, 0.7), 0.09, i * 0.09, 0, r(-0.1, 0.1), 0xd9965a, { rz: i * 0.15, c2: 0xffc98a }); });
      quiet(function () { for (var i = 0; i < 9; i++) { var f = far(3 + i * 0.09, 70, 24 + (i % 3) * 1.6); [-1, 1].forEach(function (s) { put('box', 1.1, 0.08, 0.3, f[0] + s * 0.45, f[1], f[2], 0x4a2342, { rz: s * 0.4, u: 1, f: 0 }); }); } });
    } },
    bosque: { fog: [12, 46], make: function () {
      sky(0x5b9a86, 0x9cc7a4, 0xc4ddb4); ground(0x4d7a4e); sun(0.9, 0.55, 12, 0xfffbd8, 0xdcecb8);
      ring(34, 9, 17, function () { if (RND() < 0.5) pine(0x2f6a48, 0x57986a, 0x5a4632, 0x3c633f); else tree(0x3d7d4b, 0x7cba6e, 0x5d4836, 0x3c633f); }); ring(60, 17, 36, function () { pine(0x35704f, 0x5f9d72, 0x5a4632, 0x426c45); });
      ring(26, 6.6, 12, function () { bush(0x3c7a45, 0x6bab5f, 0x3c633f, RND() < 0.5 ? [0xf5f0ff, 0xffb3c8, 0xffd97a] : null); }); ring(12, 6.8, 14, function () { rock(0x8d968c, 0x3c633f); });
      ring(9, 6.4, 8.5, function () { for (var i = 0; i < 3; i++) { var x = i * 0.25; put('cyl', 0.1, 0.24, 0.1, x, 0, i * 0.1, 0xf4ead9); put('dome', 0.34, 0.34, 0.34, x, 0.2, i * 0.1, 0xd4483f); put('ball', 0.06, 0.04, 0.06, x + 0.07, 0.35, i * 0.1 + 0.05, 0xffffff, { u: 1 }); } });
      ring(5, 7.4, 9, function () { shade(1.6, 0x3c633f, 3); put('cyl', 0.55, 2.6, 0.55, 0, 0.27, -1.3, 0x6a4f38, { rx: Math.PI / 2 }); put('cyl', 0.5, 0.06, 0.5, 0, 0.27, 1.28, 0xc9a67a, { rx: Math.PI / 2 }); });
      ring(150, 2, 16, function () { for (var i = -1; i <= 1; i++) put('spk', 0.08, r(0.1, 0.24), 0.08, i * 0.08, -0.02, 0, pick([0x5f9a56, 0x73ae62, 0x487a48])); }); ring(50, 2.4, 14, function () { put('disk', 0.14, 1, 0.1, 0, -0.008, 0, pick([0xc08a4c, 0xa8713e, 0xd3a860]), { u: 1 }); });
    } },
    neon: { fog: [20, 80], make: function () {
      sky(0x0a0522, 0x2a0f4e, 0x7a1f72); stars(120, 0xffd9ff); ground(0x120930); var i, f, k;
      for (i = -40; i <= 40; i++) { var q = i * 2; flat(q - 0.025, q + 0.025, -80, 80, -0.008, 0x18b7d8); flat(-80, 80, q - 0.025, q + 0.025, -0.008, 0xc22fb0); }
      for (k = 0; k < 2; k++) { var az = 3.4 + k * Math.PI; f = far(az, 88, 2); quiet(function () { for (i = 0; i < 14; i++) { var y = i / 14, h = 30 * Math.sqrt(1 - Math.pow(y * 2 - 1, 2)); if (i < 7 && i % 2) continue; put('box', Math.max(1, h), 2.1, 0.4, f[0], f[1] + y * 30 - 6, f[2], mix(0xff3d9a, 0xffd25e, y), { ry: az, u: 1, f: 0 }); } }); }
      quiet(function () { ring(34, 26, 46, function () { var w = r(3, 5), h = r(5, 16), c = pick([0x00e6ff, 0xff3dcb, 0x9a5cff, 0xffd25e]); put('box', w, h, w, 0, 0, 0, 0x1a0d3c, { c2: 0x35175e, f: 0.5 }); [-1, 1].forEach(function (s) { put('box', 0.1, h, 0.1, s * w / 2, 0, w / 2, c, { u: 1, f: 0.3 }); }); put('box', w, 0.12, 0.12, 0, h, w / 2, c, { u: 1, f: 0.3 }); for (var y = 1; y < h - 1; y += 1.1) for (var x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 0.8) if (RND() < 0.4) put('box', 0.4, 0.5, 0.05, x, y, w / 2 + 0.02, c, { u: 1, f: 0.5 }); }); });
      peaks(14, 62, 80, 8, 15, 0x3a1560);
      ring(12, 8, 11, function () { var c = pick([0x00e6ff, 0xff3dcb]), h = r(3.4, 4.6); put('cyl', 0.12, h, 0.12, 0, 0, 0, c, { u: 1 }); for (var i = 0; i < 8; i++) { var a = i / 8 * 6.2832; put('box', 1.3, 0.05, 0.2, Math.cos(a) * 0.6, h, Math.sin(a) * 0.6, pick([0x2bff9d, 0x00e6ff]), { ry: -a, rz: -0.35, u: 1 }); } });
      ring(8, 12, 15, function () { var c = pick([0xff3dcb, 0xffd25e, 0x00e6ff]); put('tor', 2.6, 2.6, 2, 0, 2.2, 0, c, { u: 1 }); put('box', 0.12, 1, 0.12, 0, 0, 0, 0x35175e); put('pyr', 1.2, 1.1, 0.1, 0, 1.7, 0, 0xffffff, { u: 1 }); });
    } },
    cielo: { fog: [40, 95], make: function () { // terraza entre nubes
      sky(0x3f9ae6, 0x8ec8f5, 0xd9eefb); sun(0.8, 0.6, 10, 0xfffbe0, 0xd2ebfb); clouds(16, 0xffffff, 0xcfe4f6, 10, 34);
      quiet(function () { put('disk', 198, 1, 198, 0, -7, 0, 0xdcecf8, { u: 1 }); });
      put('cyl', 13.4, 0.8, 13.4, 0, -0.84, 0, 0xc2d0de); put('cyl', 12.8, 0.03, 12.8, 0, -0.05, 0, 0xd5dfe9, { u: 1 }); for (var i = 0; i < 24; i++) (function (a) { for (var k = 1; k < 6; k++) put('box', 0.02, 0.005, 1.04, Math.sin(a + (k % 2) * 0.13) * (k + 0.5), -0.012, Math.cos(a + (k % 2) * 0.13) * (k + 0.5), 0xbccad8, { ry: a + (k % 2) * 0.13, u: 1 }); if (i % 2) put('cyl', 0.16, 0.7, 0.16, Math.sin(a) * 6.45, 0, Math.cos(a) * 6.45, 0xf4f8fb); at(Math.sin(a) * 6.45, Math.cos(a) * 6.45, a, function () { put('box', 1.72, 0.12, 0.24, 0, 0.7, 0, 0xffffff); }); })(i / 24 * 6.2832);
      ring(34, 9, 26, function () { at(0, 0, 0, function () { var w = r(2.6, 5); for (var k = -1; k <= 1; k++) put('ball', w * r(0.8, 1.1), w * 0.55, w * 0.8, k * w * 0.5, 0, r(-0.4, 0.4), 0xd3e5f4, { c2: 0xffffff, u: 1 }); }, r(-4.5, -2)); });
      quiet(function () { ring(5, 22, 32, function () { at(0, 0, 0, island, r(0, 5)); }); var cs = [[0xff7a6b, 0xfff0d8], [0x5fb0ee, 0xffe08a], [0xff9ec4, 0xffffff], [0x7fcf9a, 0xfff0b8], [0xb596ea, 0xffd9a0]], n = 0; ring(7, 24, 40, function () { var c = cs[n++ % 5]; at(0, 0, 0, function () { balloon(c[0], c[1]); }, r(3, 13)); }); });
    } },
    arena: { fog: [30, 90], make: function () {
      sky(0x66b1e0, 0xbfdde6, 0xf6e2b4); sun(0.7, 0.6, 10, 0xfff6d0, 0xf4e8c4); ground(0xe2c48c); hills(16, 58, 80, 0xdfbd80, 0xe9cb94); quiet(function () { ring(7, 26, 44, function () { put('dome', r(14, 22), r(1.6, 3.4), r(9, 13), 0, -0.2, 0, 0xe4c68d); }); });
      quiet(function () { [[2.6, 44, 20], [3.3, 56, 26], [3.9, 48, 15], [0.3, 60, 22], [5.6, 58, 18]].forEach(function (q) { var f = far(q[0], q[1], -0.2); for (var i = 0; i < 8; i++) { var k = 1 - i / 8; put('box', q[2] * k, q[2] * 0.08, q[2] * k, f[0], f[1] + i * q[2] * 0.08, f[2], i % 2 ? 0xd3ab68 : 0xdcb676, { f: 0.5 }); } put('pyr', q[2] * 0.12, q[2] * 0.1, q[2] * 0.12, f[0], f[1] + q[2] * 0.64, f[2], 0xf0d490, { f: 0.5 }); }); });
      ring(16, 7.5, 20, cactus); ring(22, 7, 24, function () { rock(0xc79a63, 0xcdb07a); }); ring(4, 10, 14, function () { palm(0xcdb07a); }); ring(60, 2, 20, function () { put('disk', r(0.5, 1.6), 1, 0.1, 0, -0.008, 0, 0xd6b67c, { u: 1, ry: 0.5 }); });
    } },
    lavanda: { fog: [26, 85], make: function () {
      sky(0x8f86dd, 0xd3b8f0, 0xfbdcea); sun(3.6, 0.28, 13, 0xfff3d8, 0xfbd8d0); clouds(8, 0xffffff, 0xe6c8ee, 14, 30); ground(0x9bb07c); hills(18, 60, 82, 0xb49fdd, 0xa58fd0); peaks(8, 80, 88, 10, 16, 0xa79bd6);
      for (var z = -26; z <= 26; z += 1.5) for (var x = -26; x <= 26; x += 0.85) { var d = Math.hypot(x, z); if (d > 6.4 && d < 26) at(x + r(-0.1, 0.1), z, 0, function () { put('gem', 0.9, 0.55, 0.8, 0, 0.14, 0, 0x6f8a58); for (var i = 0; i < (d < 14 ? 4 : 2); i++) put('spk', 0.2, r(0.4, 0.65), 0.2, r(-0.25, 0.25), 0.2, r(-0.2, 0.2), pick([0x8a63c9, 0x9b76d6, 0x7a56b8]), { c2: 0xc9a8f2 }); }); }
      ring(9, 12, 24, function () { var h = r(4, 6); shade(1.4, 0x7f9464); put('cone', 1.2, h, 1.2, 0, 0.3, 0, 0x4a7a56, { c2: 0x74a274 }); });
      quiet(function () { at(-14, -18, 0.6, function () { put('cyl', 3.2, 5.4, 3.2, 0, 0, 0, 0xf3ead9); put('cone', 3.8, 2, 3.8, 0, 5.4, 0, 0xb56a5a); put('box', 0.9, 1.9, 0.2, 0, 0, 1.6, 0x8a5f3c); for (var i = 0; i < 4; i++) put('box', 0.6, 3.6, 0.08, 0, 5, 2, 0xe7d9c2, { rz: i * Math.PI / 2 + 0.4 }); }, 0); at(16, -15, -0.6, cabin); });
      ring(90, 1.8, 6, function () { for (var i = -1; i <= 1; i++) put('spk', 0.06, r(0.06, 0.14), 0.06, i * 0.07, -0.02, 0, pick([0x86a568, 0xa9bf86])); });
    } },

    ciudad: { fog: [26, 46], walk: 1, make: function () {
      sky(0x4f9fe6, 0x9fd0f4, 0xdbe9f3); sun(0.7, 0.62, 9, 0xfffbe0, 0xcfe6f8); clouds(10, 0xffffff, 0xd6e6f3); ground(0xb9c0c6); skyline(40, 62, 84, 10, 34, 0xb4c6d6);
      flat(-100, 100, -5, 5, -0.016, 0xc9ced3, { m: 0 }); row(96, 0, 0, function () { flat(-0.015, 0.015, -5, 5, -0.01, 0xaab1b8); }); [-4, -2.6, -1.3, 0, 1.3, 2.6, 4].forEach(function (z) { flat(-100, 100, z - 0.012, z + 0.012, -0.01, 0xaab1b8, { m: 0 }); });
      both(function (s) { flat(-100, 100, s * 5 - 0.12, s * 5 + 0.12, 0, 0xe4e7ea, { m: 0 }); flat(-100, 100, s > 0 ? 5.12 : -11.6, s > 0 ? 11.6 : -5.12, -0.016, 0x5a6068, { m: 0 }); row(24, s * 8.4, s * 8.4, function () { flat(-1, 1, -0.07, 0.07, -0.008, 0xf3f0dc); });
        flat(-100, 100, s > 0 ? 11.6 : -13.4, s > 0 ? 13.4 : -11.6, 0.02, 0xc2c8cd, { m: 0 }); var tn = s > 0 ? Math.PI : 0;
        row(9, s * 7, s * 7, function () { at(0, 0, RND() < 0.5 ? 0 : Math.PI, function () { car(pick([0xd9483f, 0x3f7fd0, 0xf2c23c, 0xf2f4f6, 0x4ba37a, 0x3a3f47])); }); }, 1); row(12, s * 12.1, s * 12.1, function () { lamp(0x3f464e, 0xfff3c4); }, 0, tn); row(16, s * 12.4, s * 12.4, function () { tree(0x4f9a58, 0x86c878, 0x7a5d42, 0xa7afb5); }, 1); row(8, s * 12.9, s * 12.9, function () { bench(0xa9764a, 0x3f464e); }, 1, tn);
        row(12, s * 17, s * 17, function () { building(7.6, r(8, 17), 6, pick([0xd98d6a, 0xe6c79a, 0x9db4c8, 0xc9796b, 0xb9cbb0, 0xe9d9c0, 0x8f9db0]), [0x5d7f9c, 0x7fa4c2, 0x9fc3dd, 0xffe9ae], pick([0xd9483f, 0x3f8fd0, 0x3f9a6c, 0xf0a63c])); }, 0, tn); });
      row(3, -13.1, -13.1, function () { put('cyl', 0.12, 3.2, 0.12, 0, 0, 0, 0x3f464e); put('box', 0.34, 0.95, 0.3, 0, 2.6, 0, 0x2b2f35); [0xe04a3f, 0xf2c23c, 0x4fbf6a].forEach(function (c, i) { put('ball', 0.2, 0.2, 0.2, 0, 3.35 - i * 0.28, 0.14, c, { u: 1 }); }); });
    } },
    sendero: { fog: [22, 46], walk: 1, make: function () {
      sky(0x57ace8, 0xa9d8f2, 0xe0f0dc); sun(0.8, 0.6, 10, 0xfffbd8, 0xd6ecd8); clouds(10, 0xffffff, 0xd9ebf0); ground(0x86b065); hills(18, 62, 82, 0x9cc792, 0x8bbb84); path(1.7, 0xb5936a, [0x9a7a54, 0xcaa981, 0xa88a63]);
      grassBits(170, 1.8, 12, [0x6f9d50, 0x9cc274, 0x7dab5c]); flowers(40, 2.2, 10, [0xff8fa8, 0xffffff, 0xffd95e, 0xb79cf0]);
      fence(-6.6, 0x9a7148); trail(22, 8, 13, function () { tree(pick([0x4b9450, 0x5fa657]), pick([0x8fcb75, 0xa5d582]), 0x7a5d42, 0x6d9450); }); trail(40, 13, 32, function () { if (RND() < 0.4) pine(0x3f7d52, 0x6cab74, 0x5d4a35, 0x6d9450); else tree(0x4f9455, 0x8cc578, 0x7a5d42, 0x6d9450); }); trail(18, 6.8, 10, function () { bush(0x4c8f4c, 0x83bd68, 0x6d9450, [0xff8fa8, 0xffffff, 0xffd95e]); }); trail(9, 6.6, 12, function () { rock(0x9da39a, 0x6d9450); });
      row(3, 7, 7, function () { bench(0x9a6b3f, 0x5a4632); }, 1, Math.PI); row(2, -7.6, -7.6, function () { put('box', 0.14, 1.7, 0.14, 0, 0, 0, 0x7a5535); put('box', 1.1, 0.3, 0.07, 0.3, 1.3, 0.08, 0xb5824f); put('box', 0.9, 0.26, 0.07, -0.2, 0.95, 0.08, 0xb5824f); }); row(1, -22, -22, cabin);
    } },
    playa: { fog: [40, 48], walk: 1, make: function () {
      sky(0x3f9fe8, 0x93d0f5, 0xd9f1f8); sun(2.3, 0.5, 10, 0xfffbd8, 0xc4e8f8); clouds(9, 0xffffff, 0xd6ebf5); ground(0xeed9a8);
      quiet(function () { put('sea', 198, 1, 88, 0, 0.0, -55.5, 0x2f9fcb, { u: 1, f: 0 }); flat(-100, 100, -20, -10.6, 0.03, 0x4fb8d6, { f: 0 }); flat(-100, 100, -13.6, -10.2, 0.05, 0x8ad7e0, { f: 0 }); flat(-100, 100, -9.6, -7.6, -0.014, 0xd8bd88, { f: 0 }); });
      for (var i = 0; i < 64; i++) { var x = i * 1.5 - 48; at(x, 0, 0, function () { put('ball', 2, 0.1, 0.5, 0, 0.04, -10 + r(-0.2, 0.2), 0xffffff, { u: 1 }); if (RND() < 0.4) put('ball', r(1.6, 3), 0.14, 0.3, 0, 0.08, r(-30, -12), 0xe6f8fb, { u: 1, m: 1 }); }); }
      quiet(function () { [[-34, -58], [10, -48], [40, -66]].forEach(function (q) { at(q[0], q[1], 0.3, function () { boat(pick([0xd9483f, 0x3f7fd0, 0xffffff])); }); }); [[-0.4, 0x6fae8e], [0.35, 0x7db89a]].forEach(function (q) { var f = far(Math.PI + q[0], 84, -1); put('dome', 34, 12, 18, f[0], f[1], f[2], q[1], { f: 0 }); }); });
      quiet(function () { for (var k = 0; k < 9; k++) { var f = far(-1 + k * 0.25, 70, -2); put('dome', 40, r(9, 14), 24, f[0], f[1], f[2], pick([0x8cc08a, 0x7ab383]), { f: 0 }); } });
      row(9, -8, -6.6, function () { umbrella(pick([0xe8574c, 0x3f8fd0, 0xf2b43c, 0x4bb38a]), 0xffffff); at(1.3, 0.2, 0, function () { flat(-0.45, 0.45, -0.9, 0.9, 0, pick([0xff9fb5, 0x8fd0f0, 0xffe08a])); for (var i = -2; i <= 2; i++) flat(-0.45, 0.45, i * 0.36 - 0.06, i * 0.36 + 0.06, 0.005, 0xffffff); }); }, 1); row(16, 7.5, 14, function () { palm(0xd9c08a); }, 1); row(18, 14, 26, function () { palm(0xd9c08a); }, 1); row(16, 7, 16, function () { bush(0x6ea35c, 0xa5cc7c, 0xd9c08a); }, 1); row(10, -9, -6.6, function () { rock(0xb5a58c, 0xd9c08a); }, 1);
      row(2, 8, 8, function () { [-0.8, 0.8].forEach(function (x) { [-0.6, 0.6].forEach(function (z) { put('box', 0.12, 1.8, 0.12, x, 0, z, 0xe9e2d2); }); }); put('box', 2, 0.12, 1.6, 0, 1.8, 0, 0xe9e2d2); put('box', 1.7, 1.2, 1.3, 0, 1.9, 0, 0xe8574c); put('pyr', 2.4, 0.8, 2, 0, 3.1, 0, 0xffffff); });
      row(70, -6, 6, function () { var d = r(0.06, 0.16); put('disk', d, 1, d * 0.7, 0, -0.008, 0, pick([0xf8efe0, 0xd9bf8c, 0xf2c8b0]), { u: 1 }); }, 1); row(60, -6, 6, function () { put('disk', r(0.5, 1.4), 1, 0.12, 0, -0.012, 0, 0xe3cb96, { u: 1 }); }, 1); row(5, -6.6, -6.2, function () { put('ball', 0.5, 0.5, 0.5, 0, 0.25, 0, 0xffffff); put('tor', 0.5, 0.5, 0.5, 0, 0.25, 0, 0xe8574c); }, 1);
    } },
    montana: { fog: [24, 46], walk: 1, make: function () {
      sky(0x3f8fdc, 0x8fc6f0, 0xd3e6ee); sun(0.8, 0.6, 9, 0xfffbe4, 0xc4e2f2); clouds(9, 0xffffff, 0xd6e6f2, 22, 40); ground(0x88a069); peaks(14, 74, 88, 24, 38, 0x8fa5bb, 0xf6fafd); peaks(13, 60, 70, 10, 17, 0x6f8ea8, 0xe9f1f6); hills(16, 52, 60, 0x7f9f78, 0x719370, 0.55); path(1.6, 0xa8967a, [0x8d7d64, 0xc2b398, 0x968670]);
      grassBits(140, 1.8, 12, [0x74935a, 0x9ab078, 0x84a266]); flowers(22, 2.4, 10, [0xffffff, 0xb79cf0, 0xffd95e]); trail(30, 8, 15, function () { pine(0x3d7358, 0x6a9f80, 0x5d4a35, 0x6f8757); }); trail(46, 15, 34, function () { pine(0x42785d, 0x709f86, 0x5d4a35, 0x6f8757, RND() < 0.3 ? 0xeaf2f5 : null); }); trail(18, 6.6, 14, function () { rock(0x98a0a3, 0x6f8757); }); trail(8, 7, 11, function () { bush(0x5d8f58, 0x8fb878, 0x6f8757); });
      fence(6.7, 0x8a6a48); row(2, -14, -14, cabin); row(2, -7.4, -7.4, function () { put('box', 0.14, 1.8, 0.14, 0, 0, 0, 0x7a5535); put('box', 1.1, 0.3, 0.07, 0.3, 1.4, 0.08, 0xc08a55); });
    } }
  };
  window.FORJA_FONDOS = Object.keys(THEMES);

  // ------------------------------------------------------------ montaje
  var MESH = null, MAT = null, KEY = null, MOVING = 0, LAST = null, OFF = 0, TIME = 0;
  var VS = 'attribute vec4 col;attribute vec2 wrap;uniform float off,time;varying vec4 vC;varying vec2 vP;' +
    'void main(){vec3 p=position;vC=col;' +
    'if(wrap.y>1.5)p.x+=mod(wrap.x+time*0.5+90.,180.)-90.-wrap.x;' +
    'else if(wrap.y>0.5)p.x+=mod(wrap.x-off+48.,96.)-48.-wrap.x;' +
    'vP=p.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}';
  var FS = 'precision mediump float;uniform vec3 fogC;uniform vec2 fogR;varying vec4 vC;varying vec2 vP;' +
    'void main(){gl_FragColor=vec4(mix(vC.rgb,fogC,smoothstep(fogR.x,fogR.y,length(vP))*vC.a),1.);}';
  function build(k) {
    var th = THEMES[k], g = new THREE.BufferGeometry();
    P = []; C = []; W = []; RND = rng(4711); F = new THREE.Matrix4(); AX = null; MODE = th.walk ? 1 : 0;
    th.make();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('col', new THREE.BufferAttribute(new Uint8Array(C), 4, true));
    g.setAttribute('wrap', new THREE.BufferAttribute(new Float32Array(W), 2));
    P = C = W = null;
    if (!MAT) MAT = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide, uniforms: { off: { value: 0 }, time: { value: 0 }, fogC: { value: new THREE.Vector3() }, fogR: { value: new THREE.Vector2() } } });
    var c = rgb(SKY); MAT.uniforms.fogC.value.set(c[0] / 255, c[1] / 255, c[2] / 255); MAT.uniforms.fogR.value.set(th.fog ? th.fog[0] : 900, th.fog ? th.fog[1] : 901);
    var m = new THREE.Mesh(g, MAT); m.frustumCulled = false; m.renderOrder = -5; m.name = 'fondo';
    return m;
  }
  window.forjaTheme = function (k, moving) {
    if (!THEMES[k]) k = 'grafito';
    MOVING = window.FORJA_PASEO = moving || 0; // FORJA_PASEO: el perrito acompaña andando
    // El suelo lo pone el mundo: el disco del motor queda transparente.
    window.FORJA3D_THEME = { floor: 'rgba(0,0,0,0)', floorEdge: 'rgba(0,0,0,0)' };
    if (k === KEY) return;
    var old = MESH, scene = old && old.parent;
    MESH = build(k); KEY = k;
    document.getElementById('w').style.background = '#' + ('00000' + SKY.toString(16)).slice(-6);
    if (old) { if (scene) { scene.remove(old); scene.add(MESH); } old.geometry.dispose(); }
  };
  window.forjaFondoAttach = function (st) {
    if (!MESH) return;
    st.scene.add(MESH); // al añadirlo aquí sale solo de la escena anterior
    // En los paseos se abre el plano: cabe el perrito y se ve más paisaje.
    if (MOVING && st.target) { st.camera.position.sub(st.target).multiplyScalar(1.22).add(st.target); st.target.y -= 0.1; }
    st.camera.near = 0.3; st.camera.far = 220; st.camera.updateProjectionMatrix();
  };
  window.forjaFondoFrame = function (ts) {
    var dt = LAST === null ? 0 : Math.min(0.1, (ts - LAST) / 1000);
    LAST = ts; TIME = (TIME + dt) % 360; OFF = (OFF + dt * SPEED[MOVING]) % L;
    if (MAT) { MAT.uniforms.off.value = OFF; MAT.uniforms.time.value = TIME; }
  };
})();
