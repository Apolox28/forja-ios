/* Forja · fondos de los modelos 3D y del paseo con GPS.
 *
 * Cada fondo es un color de base (bg), el suelo del estudio (floor…, lo lee el motor) y capas de dibujos SVG que se
 * repiten en horizontal. Las capas lejanas se mueven menos que las cercanas al girar el modelo con el dedo (n = cuántas
 * piezas pasan en una vuelta entera), las nubes van solas (v = px por segundo) y en el GPS todo se desplaza.
 *   window.forjaTheme(clave, moving)   // moving: 0 quieto; 1 caminar, 2 correr, 3 bici
 *   window.forjaFondoFrame(ms, yaw)    // en cada fotograma
 */
(function () {
  'use strict';
  var EL = [], MOVING = 0, LAST = null;

  // ------------------------------------------------------------ dibujo
  function svg(w, h, body) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + body + '</svg>') + '")'; }
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function n1(v) { return Math.round(v * 10) / 10; }
  function R(x, y, w, h, f, rx) { return '<rect x="' + n1(x) + '" y="' + n1(y) + '" width="' + n1(w) + '" height="' + n1(h) + '"' + (rx ? ' rx="' + rx + '"' : '') + ' fill="' + f + '"/>'; }
  function C(x, y, r, f, o) { return '<circle cx="' + n1(x) + '" cy="' + n1(y) + '" r="' + n1(r) + '" fill="' + f + '"' + (o ? ' opacity="' + o + '"' : '') + '/>'; }
  function E(x, y, rx, ry, f, o) { return '<ellipse cx="' + n1(x) + '" cy="' + n1(y) + '" rx="' + n1(rx) + '" ry="' + n1(ry) + '" fill="' + f + '"' + (o ? ' opacity="' + o + '"' : '') + '/>'; }
  function P(pts, f, o) { return '<polygon points="' + pts + '" fill="' + f + '"' + (o ? ' opacity="' + o + '"' : '') + '/>'; }
  function S(d, c, w, o) { return '<path d="' + d + '" stroke="' + c + '" stroke-width="' + w + '" fill="none" stroke-linecap="round" stroke-linejoin="round"' + (o ? ' opacity="' + o + '"' : '') + '/>'; }
  function F(d, c, o) { return '<path d="' + d + '" fill="' + c + '"' + (o ? ' opacity="' + o + '"' : '') + '/>'; }
  function layer(img, w, sh, y, h, n, v) { return { img: img, w: w, sh: sh, y: y, h: h, n: n, v: v || 0 }; }

  // ------------------------------------------------------------ paisajes
  function city(c, win, seed) {
    var r = rng(seed), b = '', x = 0;
    while (x < 350) {
      var bw = Math.min(22 + r() * 32, 358 - x), bh = 36 + r() * 74, top = 120 - bh, k = r();
      b += R(x, top, bw, bh, c);
      if (k < 0.25) b += S('M' + n1(x + bw / 2) + ' ' + n1(top) + 'v-9', c, 1.6);           // antena
      else if (k < 0.45) b += P(n1(x) + ',' + n1(top) + ' ' + n1(x + bw / 2) + ',' + n1(top - 9) + ' ' + n1(x + bw) + ',' + n1(top), c); // tejado
      else if (k < 0.6) b += R(x + bw * 0.25, top - 5, bw * 0.4, 6, c);                       // caseta
      if (win) for (var yy = top + 6; yy < 112; yy += 9) for (var xx = x + 4; xx < x + bw - 6; xx += 8) if (r() > 0.42) b += R(xx, yy, 3.4, 4.4, win);
      x += bw + 1 + r() * 4;
    }
    return svg(360, 120, b);
  }
  function street() { // primer plano de la ciudad: faroles, árboles, banca, coches
    var b = R(0, 92, 420, 8, '#8d96a1');
    [20, 230].forEach(function (x) { b += R(x, 18, 3, 76, '#4b5663') + S('M' + (x + 1.5) + ' 20q2 -10 16 -8', '#4b5663', 3) + E(x + 19, 14, 6, 3, '#fff3b0'); });
    [[70, 1], [300, 1.2], [390, 0.9]].forEach(function (t) { b += R(t[0] - 2, 62, 4, 32, '#6d5842') + C(t[0], 52, 17 * t[1], '#5f9d62') + C(t[0] - 10, 60, 11 * t[1], '#6dae6f') + C(t[0] + 10, 59, 11 * t[1], '#548f58'); });
    b += R(106, 76, 34, 3, '#7c5b3c') + R(106, 69, 34, 3, '#7c5b3c') + R(109, 79, 3, 14, '#4b5663') + R(134, 79, 3, 14, '#4b5663');
    [[160, '#d5584f'], [326, '#4a7fc1']].forEach(function (k) { var x = k[0]; b += F('M' + x + ' 90v-10q0-3 4-4l8-1 7-9q2-2 5-2h14q3 0 5 3l6 8 6 2q3 1 3 4v9z', k[1]) + F('M' + (x + 15) + ' 75l5-7h7v7zM' + (x + 30) + ' 75v-7h7l5 7z', '#d8ecfb') + C(x + 13, 91, 5.5, '#2b3038') + C(x + 45, 91, 5.5, '#2b3038') + C(x + 13, 91, 2.2, '#aab3bd') + C(x + 45, 91, 2.2, '#aab3bd'); });
    return svg(420, 100, b);
  }
  function trees(c, seed, trunk) {
    var r = rng(seed), b = '', x = 4;
    while (x < 268) {
      var t = 20 + r() * 20, cx = x + t / 2;
      if (r() > 0.4) { b += R(cx - 2, 128, 4, 12, trunk); for (var k = 0; k < 3; k++) { var w = t * (1 - k * 0.22) / 1.7, y = 132 - k * t * 0.62; b += P(n1(cx - w) + ',' + n1(y) + ' ' + n1(cx) + ',' + n1(y - t) + ' ' + n1(cx + w) + ',' + n1(y), c); } }
      else b += R(cx - 2, 140 - t, 4, t, trunk) + C(cx, 140 - t * 1.45, t * 0.62, c) + C(cx - t * 0.4, 140 - t * 1.1, t * 0.42, c) + C(cx + t * 0.4, 140 - t * 1.15, t * 0.45, c);
      x += t * 0.85 + r() * 8;
    }
    return svg(300, 140, b);
  }
  function bushes(c1, c2, fl, fence) { // primer plano: arbustos, flores, hierba y cerca
    var r = rng(23), b = '', i, x;
    if (fence) { b += R(0, 34, 400, 4, fence) + R(0, 46, 400, 4, fence); for (x = 10; x < 400; x += 40) b += R(x, 26, 6, 36, fence, 2); }
    for (i = 0; i < 9; i++) { x = 20 + i * 42 + r() * 14; var s = 10 + r() * 9; b += E(x, 62, s * 1.6, s, i % 2 ? c1 : c2) + E(x + s, 62, s, s * 0.8, i % 2 ? c2 : c1); }
    for (i = 0; i < 46; i++) { x = 4 + r() * 390; b += S('M' + n1(x) + ' 66q-1 -7 ' + n1(-3 + r() * 6) + ' -11', i % 2 ? c1 : c2, 1.6); }
    if (fl) for (i = 0; i < 22; i++) { x = 8 + r() * 384; var y = 44 + r() * 18, f = fl[i % fl.length]; b += S('M' + n1(x) + ' 66V' + n1(y), c1, 1.2) + C(x - 2, y, 2, f) + C(x + 2, y, 2, f) + C(x, y - 2, 2, f) + C(x, y + 2, 2, f) + C(x, y, 1.4, '#ffe27a'); }
    return svg(400, 66, b);
  }
  function palms(c, c2) {
    var r = rng(4), b = '';
    for (var i = 0; i < 3; i++) {
      var x = 50 + i * 145 + r() * 30, h = 92 + r() * 36, top = 160 - h;
      b += S('M' + n1(x) + ' 160Q' + n1(x + 14) + ' ' + n1(160 - h / 2) + ' ' + n1(x + 6) + ' ' + n1(top), '#8a6842', 6);
      for (var a = 0; a < 7; a++) { var an = -3 + a * 0.48, lx = x + 6 + Math.cos(an) * 44, ly = top + Math.sin(an) * 22 + 15; b += S('M' + n1(x + 6) + ' ' + n1(top) + 'Q' + n1((x + 6 + lx) / 2) + ' ' + n1(top - 15) + ' ' + n1(lx) + ' ' + n1(ly), a % 2 ? c : c2, 6); }
      b += C(x + 3, top + 5, 4, '#6b4a2b') + C(x + 10, top + 6, 4, '#5a3d22');
    }
    return svg(460, 160, b);
  }
  function sea() { // veleros y olas
    var b = '';
    [[60, 1], [280, 0.7]].forEach(function (k) { var x = k[0], s = k[1]; b += P(x + ',' + n1(48 - 34 * s) + ' ' + n1(x + 20 * s) + ',46 ' + x + ',46', '#ffffff') + P(n1(x - 3) + ',' + n1(48 - 28 * s) + ' ' + n1(x - 16 * s) + ',46 ' + n1(x - 3) + ',46', '#f2695c') + F('M' + n1(x - 20 * s) + ' 48h' + n1(44 * s) + 'l-6 7h-' + n1(30 * s) + 'z', '#5a4632'); });
    for (var i = 0; i < 16; i++) { var wx = (i * 47) % 390, wy = 56 + (i * 29) % 40; b += S('M' + wx + ' ' + wy + 'q6 -4 12 0q6 4 12 0', '#ffffff', 1.5, 0.55); }
    return svg(420, 100, b);
  }
  function beachFront() { // sombrillas, toallas, balón, estrella
    var b = '';
    [[60, '#f2695c'], [330, '#f5b83d']].forEach(function (k) { var x = k[0]; b += S('M' + x + ' 88L' + (x + 10) + ' 24', '#e9e2d0', 3) + F('M' + (x - 34) + ' 40Q' + (x - 4) + ' 4 ' + (x + 46) + ' 26Q' + (x + 6) + ' 26 ' + (x - 34) + ' 40z', k[1]) + F('M' + (x - 10) + ' 32Q' + x + ' 14 ' + (x + 10) + ' 22Q' + (x + 18) + ' 22 ' + (x + 22) + ' 26Q' + (x + 4) + ' 26 ' + (x - 10) + ' 32z', '#ffffff', 0.85); });
    b += F('M100 86l34-6 12 6-36 6z', '#58b5c9') + F('M108 85l6-1 12 6-6 1z', '#ffffff', 0.7);
    b += C(210, 80, 9, '#ffffff') + F('M210 71a9 9 0 0 1 8 5l-8 4zM202 84a9 9 0 0 0 8 5v-9z', '#f2695c') + F('M218 76a9 9 0 0 1-4 12l-4-8z', '#4a9fd1');
    b += P('262,84 265,78 268,84 274,85 269,89 270,95 265,91 260,95 261,89 256,85', '#ef8f5b');
    return svg(420, 100, b);
  }
  function mountains(c, sh, snow, seed) {
    var r = rng(seed), b = '', peaks = [];
    for (var i = 0; i < 5; i++) peaks.push([50 + i * 125 + r() * 20, 10 + r() * 62]);
    peaks.forEach(function (p) {
      var x = p[0], y = p[1], w = 108;
      [0, 625, -625].forEach(function (off) {
        var q = x + off;
        b += P(n1(q - w) + ',160 ' + n1(q) + ',' + n1(y) + ' ' + n1(q + w) + ',160', c) + P(n1(q) + ',' + n1(y) + ' ' + n1(q + w) + ',160 ' + n1(q + 18) + ',160 ' + n1(q + 10) + ',' + n1(y + 50), sh);
        if (snow) { var k = 30, d = w * k / (160 - y); b += P(n1(q - d) + ',' + n1(y + k) + ' ' + n1(q) + ',' + n1(y) + ' ' + n1(q + d) + ',' + n1(y + k) + ' ' + n1(q + d * 0.4) + ',' + n1(y + k * 0.75) + ' ' + n1(q) + ',' + n1(y + k * 1.1) + ' ' + n1(q - d * 0.45) + ',' + n1(y + k * 0.75), snow); }
      });
    });
    return svg(625, 160, b);
  }
  function hills(c, c2, stripe) {
    var b = F('M0 60Q100 10 200 46T400 34Q460 30 500 60V120H0z', c) + F('M0 84Q80 60 180 78T360 72Q440 60 500 84V120H0z', c2);
    if (stripe) for (var i = 0; i < 7; i++) b += S('M0 ' + (90 + i * 5) + 'Q90 ' + (70 + i * 6) + ' 190 ' + (86 + i * 5) + 'T500 ' + (90 + i * 5), stripe[i % stripe.length], 2.6, 0.8);
    return svg(500, 120, b);
  }
  function clouds(o, seed, c) {
    var r = rng(seed || 17), b = '';
    for (var i = 0; i < 4; i++) { var x = 45 + i * 100 + r() * 20, y = 30 + r() * 50, s = 11 + r() * 8; b += '<g fill="' + (c || '#ffffff') + '" opacity="' + o + '">' + '<ellipse cx="' + n1(x) + '" cy="' + n1(y) + '" rx="' + n1(s * 2) + '" ry="' + n1(s * 0.8) + '"/><circle cx="' + n1(x - s * 0.5) + '" cy="' + n1(y - s * 0.6) + '" r="' + n1(s * 0.9) + '"/><circle cx="' + n1(x + s * 0.6) + '" cy="' + n1(y - s * 0.4) + '" r="' + n1(s * 0.7) + '"/></g>'; }
    return svg(440, 120, b);
  }
  function birds(c) { var b = ''; [[40, 30], [58, 22], [76, 34], [250, 50], [266, 42]].forEach(function (p) { b += S('M' + p[0] + ' ' + p[1] + 'q4 -6 8 0q4 -6 8 0', c, 1.8); }); return svg(400, 80, b); }
  function balloons() {
    var b = '';
    [[70, 46, 22, '#ef6f6c', '#ffd166'], [230, 70, 16, '#5b8def', '#ffffff'], [350, 36, 19, '#57b894', '#fff3c4']].forEach(function (k) {
      var x = k[0], y = k[1], s = k[2];
      b += C(x, y, s, k[3]) + P(n1(x - s * 0.86) + ',' + n1(y + s * 0.5) + ' ' + n1(x + s * 0.86) + ',' + n1(y + s * 0.5) + ' ' + x + ',' + n1(y + s * 1.6), k[3]) + E(x, y, s * 0.4, s, k[4]) + S('M' + n1(x - 3) + ' ' + n1(y + s * 1.4) + 'v7M' + n1(x + 3) + ' ' + n1(y + s * 1.4) + 'v7', '#6b4a2b', 0.8) + R(x - 4, y + s * 1.4 + 6, 8, 6, '#8a6842', 1.5);
    });
    return svg(440, 140, b);
  }
  function stars(c) { var r = rng(31), b = ''; for (var i = 0; i < 60; i++) b += C(r() * 400, r() * 150, 0.5 + r() * 1.1, c, n1(0.4 + r() * 0.6)); return svg(400, 150, b); }
  function cactus() {
    var b = '', g = '#6f9a66', g2 = '#5d8656';
    [[60, 1], [250, 0.75], [390, 0.9]].forEach(function (k) { var x = k[0], s = k[1]; b += S('M' + x + ' 78V' + n1(78 - 52 * s), g, 11 * s) + S('M' + x + ' ' + n1(78 - 22 * s) + 'h' + n1(15 * s) + 'v' + n1(-16 * s), g, 7 * s) + S('M' + x + ' ' + n1(78 - 14 * s) + 'h' + n1(-14 * s) + 'v' + n1(-14 * s), g2, 7 * s) + C(x, 78 - 58 * s, 3 * s, '#e8718c'); });
    [[130, 10], [160, 6], [310, 12], [334, 7]].forEach(function (k) { b += E(k[0], 78, k[1] * 1.5, k[1], '#c2a679') + E(k[0] + 3, 76, k[1], k[1] * 0.6, '#d3b98d'); });
    return svg(450, 80, b);
  }
  function pyramids() { var b = ''; [[110, 100], [210, 66], [400, 84]].forEach(function (k) { var x = k[0], h = k[1]; b += P((x - h) + ',110 ' + x + ',' + (110 - h) + ' ' + (x + h) + ',110', '#e0c79a') + P(x + ',' + (110 - h) + ' ' + (x + h) + ',110 ' + n1(x + h * 0.25) + ',110', '#cdb080'); }); return svg(520, 110, b); }
  function neonCity() {
    var r = rng(8), b = '', x = 0, cs = ['#ff3cc8', '#00dcff', '#a35bff'];
    for (var i = 0; x < 340; i++) { var w = 26 + r() * 26, h = 40 + r() * 70, c = cs[i % 3]; b += '<rect x="' + n1(x + 1) + '" y="' + n1(130 - h) + '" width="' + n1(w) + '" height="' + n1(h + 8) + '" fill="#140c2c" stroke="' + c + '" stroke-width="1.4"/>'; for (var yy = 138 - h; yy < 122; yy += 10) for (var xx = x + 6; xx < x + w - 4; xx += 8) if (r() > 0.5) b += R(xx, yy, 3.5, 4, cs[Math.floor(r() * 3)]); x += w + 3; }
    return svg(Math.round(x), 130, b);
  }
  function neonSigns() {
    var t = function (x, y, s, c, txt) { return '<text x="' + x + '" y="' + y + '" font-family="Arial,sans-serif" font-weight="800" font-size="' + s + '" fill="none" stroke="' + c + '" stroke-width="5" opacity=".22">' + txt + '</text><text x="' + x + '" y="' + y + '" font-family="Arial,sans-serif" font-weight="800" font-size="' + s + '" fill="' + c + '">' + txt + '</text>'; };
    var b = t(30, 40, 22, '#ff5fd2', 'FORJA') + t(250, 70, 16, '#39e6ff', 'GYM 24H');
    b += S('M150 30h30M146 22v16M152 18v24M178 18v24M184 22v16', '#ffe45e', 3) + S('M330 20l-9 16h9l-6 14', '#ffe45e', 2.5);
    return svg(400, 90, b);
  }
  function retroSun() { var b = C(90, 90, 78, '#ff8a5c') + F('M12 90a78 78 0 0 1 156 0z', '#ffd25e', 0.65); for (var i = 0; i < 6; i++) b += R(0, 92 + i * 13, 180, 2 + i * 1.4, '#3a1550'); return svg(180, 180, b); }

  // ------------------------------------------------------------ interiores
  // Sala de gimnasio: espejos, jaula con barra, mancuernero, poleas, caja, balones, cuerdas y planta. Base en y = 240.
  function gym(o) {
    var b = '', i, c = o.c, m = o.m, a = o.a, x;
    // pared: zócalo, paneles y espejos
    b += R(0, 232, 720, 8, o.base);
    for (i = 0; i < 5; i++) b += '<rect x="' + (14 + i * 142) + '" y="66" width="118" height="120" rx="4" fill="' + o.glass + '" stroke="' + o.frame + '" stroke-width="3"/>' + P((34 + i * 142) + ',183 ' + (84 + i * 142) + ',69 ' + (100 + i * 142) + ',69 ' + (50 + i * 142) + ',183', '#ffffff', o.shine);
    // jaula de sentadillas con barra
    x = 40;
    b += R(x, 84, 7, 150, c) + R(x + 96, 84, 7, 150, c) + R(x, 84, 103, 8, c) + R(x - 8, 230, 24, 6, c) + R(x + 87, 230, 24, 6, c) + R(x + 5, 190, 93, 5, c);
    b += R(x - 30, 130, 163, 4, m);
    [[-24, 22, '#c8463f'], [-16, 17, '#3f74c8'], [120, 22, '#c8463f'], [113, 17, '#3f74c8']].forEach(function (p) { b += R(x + p[0], 132 - p[1], 7, p[1] * 2, o.color ? p[2] : a, 3); });
    // mancuernero de tres pisos
    x = 205;
    b += P(x + ',236 ' + (x + 8) + ',140 ' + (x + 15) + ',140 ' + (x + 9) + ',236', c) + P((x + 128) + ',236 ' + (x + 120) + ',140 ' + (x + 113) + ',140 ' + (x + 119) + ',236', c);
    for (i = 0; i < 3; i++) { var y = 150 + i * 30; b += R(x + 6, y + 10, 116, 5, c); for (var k = 0; k < 5; k++) { var s = 5.5 + i * 1.2, dx = x + 20 + k * 22; b += R(dx - 8, y + 3, 16, 4, m) + R(dx - 9, y + 5 - s, 5, s * 2, a, 2) + R(dx + 4, y + 5 - s, 5, s * 2, a, 2); } }
    // cajón de saltos, kettlebells y balón medicinal
    x = 356;
    b += R(x, 192, 46, 44, o.wood, 2) + S('M' + (x + 8) + ' 206h30M' + (x + 8) + ' 222h30', o.base, 2, 0.5) + C(x + 23, 180, 13, a) + S('M' + (x + 11) + ' 178q12 6 24 0', c, 1.6);
    [62, 84, 108].forEach(function (d, j) { var kr = 8 + j * 1.6; b += C(x + d, 236 - kr, kr, c) + S('M' + (x + d - kr * 0.6) + ' ' + n1(236 - kr * 1.7) + 'q0 -' + n1(kr) + ' ' + n1(kr * 0.6) + ' -' + n1(kr) + 't' + n1(kr * 0.6) + ' ' + n1(kr), c, 3) + R(x + d - 4, 236 - kr - 2, 8, 4, a); });
    // torre de poleas
    x = 500;
    b += R(x, 72, 8, 164, c) + R(x + 62, 72, 8, 164, c) + R(x, 72, 70, 9, c) + R(x + 24, 90, 22, 140, o.frame) + S('M' + (x + 35) + ' 81v64', m, 2) + S('M' + (x + 22) + ' 145h26l5 8M' + (x + 22) + ' 145l-5 8', m, 4);
    for (i = 0; i < 9; i++) b += R(x + 26, 160 + i * 8, 18, 6, i < 3 ? a : c);
    // planta y reloj
    x = 640;
    b += P((x - 14) + ',206 ' + (x + 14) + ',206 ' + (x + 10) + ',236 ' + (x - 10) + ',236', o.pot);
    for (i = 0; i < 7; i++) { var an = -2.75 + i * 0.4; b += F('M' + x + ' 206Q' + n1(x + Math.cos(an) * 18 - 6) + ' ' + n1(206 + Math.sin(an) * 34) + ' ' + n1(x + Math.cos(an) * 34) + ' ' + n1(206 + Math.sin(an) * 52) + 'Q' + n1(x + Math.cos(an) * 18 + 8) + ' ' + n1(206 + Math.sin(an) * 26) + ' ' + x + ' 206z', i % 2 ? o.leaf : o.leaf2); }
    b += C(640, 40, 17, o.frame) + C(640, 40, 14, o.glass2) + S('M640 40v-9M640 40l6 3', o.base, 2);
    // cartel
    b += '<text x="268" y="46" font-family="Arial,sans-serif" font-weight="800" font-size="26" letter-spacing="8" fill="' + o.sign + '">FORJA</text>';
    // lámparas colgantes con su luz
    [110, 350, 590].forEach(function (lx) { b += P((lx - 14) + ',26 ' + (lx + 14) + ',26 ' + (lx + 70) + ',150 ' + (lx - 70) + ',150', o.light, o.beam) + R(lx - 1, 0, 2, 16, c) + P((lx - 7) + ',14 ' + (lx + 7) + ',14 ' + (lx + 16) + ',27 ' + (lx - 16) + ',27', c) + E(lx, 27, 13, 3, o.light); });
    return svg(720, 240, b);
  }
  // Dojo de madera: tablones, espaldera, saco, cuadros y ventana con sol.
  function dojo() {
    var b = '', i, x;
    for (x = 0; x < 720; x += 40) b += R(x, 0, 39, 240, (x / 40) % 2 ? '#7d5538' : '#744e33') + S('M' + (x + 12) + ' 20q4 60 0 120t2 90', '#5f3f28', 1, 0.6);
    b += R(0, 0, 720, 10, '#4c301d') + R(0, 226, 720, 14, '#4c301d');
    [60, 480].forEach(function (wx) { b += R(wx, 50, 110, 96, '#4c301d', 3) + R(wx + 7, 57, 96, 82, '#ffe3ac') + C(wx + 70, 84, 16, '#fff6d8') + P((wx + 7) + ',139 ' + (wx + 40) + ',100 ' + (wx + 72) + ',139', '#d9a767') + P((wx + 45) + ',139 ' + (wx + 80) + ',108 ' + (wx + 103) + ',132 ' + (wx + 103) + ',139', '#c48f52') + R(wx + 53, 57, 4, 82, '#4c301d') + R(wx + 7, 96, 96, 4, '#4c301d') + P((wx + 7) + ',146 ' + (wx + 103) + ',146 ' + (wx + 150) + ',240 ' + (wx + 30) + ',240', '#ffdf9e', 0.14); });
    // espaldera
    b += R(230, 40, 8, 188, '#4c301d') + R(316, 40, 8, 188, '#4c301d'); for (i = 0; i < 12; i++) b += R(234, 50 + i * 15, 86, 5, '#c99a63', 2);
    // saco de boxeo
    b += S('M400 10v38M392 48l8-10 8 10', '#2b1b10', 2.4) + R(384, 48, 32, 112, '#b23a31', 10) + R(384, 70, 32, 6, '#2b1b10') + R(384, 136, 32, 6, '#2b1b10') + R(388, 54, 5, 98, '#ffffff', 2).replace('/>', ' opacity=".15"/>');
    // estante con mancuernas, trofeo y farol
    b += R(624, 120, 78, 6, '#4c301d') + R(632, 108, 22, 5, '#b8c0cc') + R(630, 103, 6, 15, '#2b2f36', 2) + R(650, 103, 6, 15, '#2b2f36', 2) + F('M674 96h18v8a9 9 0 0 1-18 0z', '#f2c14e') + R(681, 112, 4, 6, '#f2c14e') + R(676, 117, 14, 3, '#f2c14e');
    b += R(640, 190, 46, 36, '#5f3f28', 2) + C(652, 180, 11, '#c96f3a') + C(674, 179, 12, '#3c6f8f');
    [[200, 30], [356, 30], [600, 30]].forEach(function (l) { b += C(l[0], 40, 34, '#ffd98a', 0.16) + S('M' + l[0] + ' 10v14', '#2b1b10', 2) + R(l[0] - 9, 24, 18, 26, '#ffd98a', 6) + R(l[0] - 10, 24, 20, 3, '#2b1b10') + R(l[0] - 10, 47, 20, 3, '#2b1b10'); });
    return svg(720, 240, b);
  }
  // Sala de yoga clara con plantas, ventanal y estantes
  function studio(o) {
    var b = '', i, x;
    b += R(0, 230, 720, 10, o.base);
    [30, 400].forEach(function (wx) { b += R(wx, 40, 190, 130, o.frame, 70) + '<clipPath id="k' + wx + '"><rect x="' + (wx + 7) + '" y="47" width="176" height="116" rx="64"/></clipPath><g clip-path="url(#k' + wx + ')">' + R(wx, 40, 190, 130, o.sky) + C(wx + 140, 78, 18, '#fff6d0') + E(wx + 50, 170, 80, 44, o.h1) + E(wx + 150, 176, 90, 46, o.h2) + E(wx + 60, 70, 24, 7, '#ffffff', 0.9) + '</g>' + R(wx + 93, 42, 4, 126, o.frame); });
    // estante con plantas y velas
    b += R(240, 112, 130, 6, o.wood, 2) + R(252, 88, 18, 24, o.pot, 3) + R(330, 96, 10, 16, '#fff3dd', 2) + E(335, 92, 2.5, 5, '#ffc46b') + R(344, 100, 10, 12, '#fff3dd', 2) + E(349, 96, 2.5, 5, '#ffc46b') + R(286, 94, 30, 18, o.a, 3);
    for (i = 0; i < 5; i++) b += S('M261 90q' + n1(-14 + i * 7) + ' -18 ' + n1(-18 + i * 9) + ' -26', i % 2 ? o.leaf : o.leaf2, 4);
    // enredaderas colgantes
    [300, 660].forEach(function (vx) { b += P((vx - 14) + ',22 ' + (vx + 14) + ',22 ' + (vx + 9) + ',42 ' + (vx - 9) + ',42', o.pot) + S('M' + (vx - 12) + ' 22L' + vx + ' 0L' + (vx + 12) + ' 22', o.wood, 1.4); for (i = 0; i < 5; i++) { var l = 24 + (i * 13) % 34, sx = vx - 12 + i * 6; b += S('M' + sx + ' 24q-4 ' + l / 2 + ' 0 ' + l, o.leaf2, 2) ; for (var k = 0; k < 4; k++) b += E(sx + (k % 2 ? 4 : -4), 30 + k * l / 4, 4, 2.6, o.leaf); } });
    // planta grande, esterillas enrolladas, pelota y pesas
    [[250, 1], [636, 1.15]].forEach(function (k) { x = k[0]; var s = k[1]; b += P(n1(x - 17 * s) + ',200 ' + n1(x + 17 * s) + ',200 ' + n1(x + 12 * s) + ',234 ' + n1(x - 12 * s) + ',234', o.pot); for (i = 0; i < 9; i++) { var an = -2.9 + i * 0.335; b += F('M' + x + ' 201Q' + n1(x + Math.cos(an) * 22 * s - 8) + ' ' + n1(200 + Math.sin(an) * 40 * s) + ' ' + n1(x + Math.cos(an) * 42 * s) + ' ' + n1(200 + Math.sin(an) * 62 * s) + 'Q' + n1(x + Math.cos(an) * 22 * s + 9) + ' ' + n1(200 + Math.sin(an) * 30 * s) + ' ' + x + ' 201z', i % 2 ? o.leaf : o.leaf2); } });
    b += C(330, 208, 26, o.a) + C(322, 199, 8, '#ffffff', 0.4);
    [[390, o.a], [414, o.leaf], [402, o.pot]].forEach(function (k, j) { b += C(k[0], j === 2 ? 203 : 223, 11, k[1]) + C(k[0], j === 2 ? 203 : 223, 5, '#ffffff', 0.5); });
    b += R(100, 222, 46, 5, '#9aa3ad') + R(96, 214, 10, 20, o.a, 3) + R(140, 214, 10, 20, o.a, 3);
    return svg(720, 240, b);
  }

  // ------------------------------------------------------------ catálogo
  var CL = layer(clouds(0.9), 440, 120, 0.01, 0.22, 2, 5), CL2 = layer(clouds(0.5, 41), 440, 120, 0.1, 0.16, 1, 2.5);
  var dark = { c: '#14161b', m: '#8f99a6', a: '#778196', base: '#15171c', glass: '#434a59', glass2: '#d9dee6', frame: '#1b1e25', shine: '0.05', wood: '#4d3d30', pot: '#3a3f4a', leaf: '#3f5f4a', leaf2: '#335040', sign: '#8a93a5', light: '#ffe9bd', beam: '0.07' };
  function mix(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  var THEMES = {
    grafito: { bg: 'linear-gradient(180deg,#2c3039 0%,#3a3f4a 60%,#22252c 66.5%,#17191e 100%)', floor: '#2a2d35', floorEdge: 'rgba(42,45,53,0)',
               layers: [layer(gym(dark), 720, 240, 0.08, 0.58, 2)], bits: { c: '#ffe9bd', n: 12, k: 'dust' } },
    claro: { bg: 'linear-gradient(180deg,#f4f5f7 0%,#ffffff 60%,#dfe3e8 66.5%,#cfd4db 100%)', floor: '#dde1e7', floorEdge: 'rgba(221,225,231,0)',
             layers: [layer(gym(mix(dark, { c: '#aab2bd', m: '#8e98a5', a: '#ff9a56', base: '#c3cad3', glass: '#e3eef7', glass2: '#ffffff', frame: '#cfd6de', shine: '0.7', wood: '#e0c39c', pot: '#f0e6da', leaf: '#8fc79a', leaf2: '#79b487', sign: '#d5dae1', light: '#fff4d6', beam: '0.5' })), 720, 240, 0.08, 0.58, 2)] },
    noche: { bg: 'radial-gradient(40% 34% at 76% 16%,rgba(190,210,255,.28) 0%,transparent 100%),linear-gradient(180deg,#0e1730 0%,#25355f 58%,#131c36 66%,#0b1122 100%)', floor: '#1c2742', floorEdge: 'rgba(28,39,66,0)',
             layers: [layer(stars('#dfe8ff'), 400, 150, 0, 0.46, 1), layer(svg(500, 100, C(380, 45, 20, '#f3efd8') + C(373, 40, 4, '#d8d3b6') + C(387, 52, 3, '#d8d3b6')), 500, 100, 0.03, 0.26, 1), layer(city('#2a3a63', '#7f8fc0', 3), 360, 120, 0.26, 0.36, 2), layer(city('#131c38', '#ffd97a', 7), 360, 120, 0.36, 0.3, 4)], bits: { c: '#ffffff', n: 8, k: 'glow' } },
    gimnasio: { bg: 'linear-gradient(180deg,#3d3a37 0%,#57504a 60%,#26282d 66.5%,#17181c 100%)', floor: '#2a2c32', floorEdge: 'rgba(42,44,50,0)', pattern: 'tiles',
                layers: [layer(gym(mix(dark, { c: '#1a1b1f', m: '#c3cad3', a: '#ff8a3d', base: '#201f1e', glass: '#6c7884', frame: '#2b2a29', shine: '0.12', wood: '#a9794b', pot: '#c9744a', leaf: '#5fa067', leaf2: '#4a8654', sign: '#ff9d57', light: '#ffe6b0', beam: '0.16', color: true })), 720, 240, 0.08, 0.58, 2)], bits: { c: '#ffe6b0', n: 14, k: 'dust' } },
    madera: { bg: 'linear-gradient(180deg,#6b472f 0%,#7a5338 64%,#4a2f1d 66.5%,#2a1a10 100%)', floor: '#8a5d3b', floorEdge: 'rgba(138,93,59,0)', pattern: 'wood',
              layers: [layer(dojo(), 720, 240, 0.0, 0.665, 2)], bits: { c: '#ffe3ac', n: 14, k: 'dust' } },
    atardecer: { bg: 'radial-gradient(60% 45% at 50% 60%,rgba(255,226,150,.75) 0%,transparent 70%),linear-gradient(180deg,#3b2a5c 0%,#a5487a 40%,#f08a5d 62%,#d98c66 68%,#b86a52 100%)', floor: '#d08461', floorEdge: 'rgba(208,132,97,0)', pattern: 'sand',
                 layers: [layer(clouds(0.4, 17, '#ffc7a0'), 440, 120, 0.06, 0.2, 1, 3), layer(svg(400, 160, C(200, 80, 46, '#fff0b8') + C(200, 80, 62, '#ffe08a', 0.35)), 400, 160, 0.26, 0.36, 1), layer(birds('#4a2342'), 400, 80, 0.12, 0.18, 3, 10), layer(mountains('#a8527a', '#95446f', '', 2), 625, 160, 0.4, 0.26, 2), layer(mountains('#6d2f5d', '#5d2650', '', 6), 625, 160, 0.5, 0.16, 3), layer(palms('#3b1c3f', '#4a2449').split('%238a6842').join('%233b1c3f').split('%236b4a2b').join('%233b1c3f'), 460, 160, 0.3, 0.36, 4)], bits: { c: '#ffe6a8', n: 12, k: 'glow' } },
    bosque: { bg: 'radial-gradient(50% 40% at 70% 10%,rgba(230,255,190,.35) 0%,transparent 100%),linear-gradient(180deg,#4f8467 0%,#86b48c 58%,#2c4a36 66%,#1a2f22 100%)', floor: '#2f4f39', floorEdge: 'rgba(47,79,57,0)', pattern: 'sand',
              layers: [layer(trees('#6da17e', 3, '#5e8a6c'), 300, 140, 0.1, 0.56, 2), layer(trees('#3f7351', 9, '#4a4a35'), 300, 140, 0.16, 0.5, 4), layer(trees('#255038', 14, '#3a3226'), 300, 140, 0.24, 0.42, 6), layer(bushes('#1d4430', '#2a5a3e', ['#f5f0ff', '#ffb3c8', '#ffd97a']), 400, 66, 0.56, 0.12, 8)], bits: { c: '#f3ff9e', n: 18, k: 'glow' } },
    neon: { bg: 'radial-gradient(40% 35% at 18% 20%,rgba(255,60,200,.35) 0%,transparent 100%),radial-gradient(40% 35% at 82% 25%,rgba(0,220,255,.3) 0%,transparent 100%),linear-gradient(180deg,#160b33 0%,#3a1550 62%,#140d2c 66%,#08051a 100%)', floor: '#140d2c', floorEdge: 'rgba(20,13,44,0)', pattern: 'grid',
            layers: [layer(stars('#ffd9ff'), 400, 150, 0, 0.4, 1), layer(svg(420, 180, '<g transform="translate(120 0)">' + decodeURIComponent(retroSun().slice(24, -2)).replace(/<\/?svg[^>]*>/g, '') + '</g>'), 420, 180, 0.2, 0.46, 1), layer(neonCity(), 0, 130, 0.36, 0.3, 4), layer(neonSigns(), 400, 90, 0.06, 0.22, 3)], bits: { c: '#ff8ae2', n: 14, k: 'rise' } },
    cielo: { bg: 'linear-gradient(180deg,#6fb8f0 0%,#b9defb 50%,#eef7ff 66%,#dcebf7 100%)', floor: '#e4edf5', floorEdge: 'rgba(228,237,245,0)',
             layers: [CL2, CL, layer(balloons(), 440, 140, 0.04, 0.4, 2, 1.5), layer(birds('#5b7f9e'), 400, 80, 0.3, 0.16, 3, 9), layer(hills('#a9d3c0', '#8cc3a6'), 500, 120, 0.42, 0.25, 3), layer(clouds(0.95, 77), 440, 120, 0.5, 0.2, 5, 7)] },
    menta: { bg: 'linear-gradient(180deg,#e6f8f0 0%,#f4fffa 60%,#c2e4d5 66.5%,#b3dac9 100%)', floor: '#cdeadd', floorEdge: 'rgba(205,234,221,0)',
             layers: [layer(studio({ base: '#a9d3c1', frame: '#ffffff', sky: '#c8ecf7', h1: '#8fcfa9', h2: '#75bd95', wood: '#d9b88c', pot: '#f3efe6', leaf: '#4fa27a', leaf2: '#6fbe95', a: '#ff9f80' }), 720, 240, 0.07, 0.59, 2)], bits: { c: '#8fd3b2', n: 10, k: 'leaf' } },
    arena: { bg: 'radial-gradient(34% 26% at 74% 16%,rgba(255,244,196,.95) 0%,transparent 100%),linear-gradient(180deg,#f9d9a6 0%,#fdf0d6 58%,#e6cf9f 66%,#dcc08a 100%)', floor: '#e8d3a6', floorEdge: 'rgba(232,211,166,0)', pattern: 'sand',
             layers: [layer(birds('#b08a5a'), 400, 80, 0.06, 0.18, 2, 6), layer(pyramids(), 520, 110, 0.3, 0.34, 2), layer(hills('#ecd5a6', '#e2c58d'), 500, 120, 0.46, 0.21, 4), layer(cactus(), 450, 80, 0.45, 0.21, 7)], bits: { c: '#d9b877', n: 12, k: 'wind' } },
    lavanda: { bg: 'linear-gradient(180deg,#e3d4fb 0%,#fdeffa 56%,#b79be0 66%,#a98bd6 100%)', floor: '#c9b6ea', floorEdge: 'rgba(201,182,234,0)',
               layers: [layer(clouds(0.85, 9, '#fffaff'), 440, 120, 0.02, 0.22, 2, 4), layer(hills('#cdb8ec', '#b59be0'), 500, 120, 0.32, 0.34, 2), layer(hills('#b79fe2', '#9d82d2', ['#8465c2', '#b79fe8']), 500, 120, 0.42, 0.25, 4), layer(bushes('#7d63b8', '#9a80d4', ['#e9ddff', '#c9a8ff', '#ffc4ea']), 400, 66, 0.55, 0.12, 8)], bits: { c: '#c9a8ff', n: 12, k: 'leaf' } },
    ciudad: { bg: 'linear-gradient(180deg,#8ec9f7 0%,#d8ecfb 55%,#c3cad2 66%,#b3bbc4 100%)', floor: '#a7afb8', floorEdge: 'rgba(167,175,184,0)', pattern: 'tiles',
              layers: [CL, layer(birds('#6f8aa3'), 400, 80, 0.14, 0.14, 3, 9), layer(city('#b9c7d6', '', 11), 360, 120, 0.24, 0.36, 2), layer(city('#7f91a8', '#fff3b0', 5), 360, 120, 0.3, 0.34, 4), layer(street(), 420, 100, 0.42, 0.24, 7)] },
    sendero: { bg: 'radial-gradient(34% 26% at 76% 12%,rgba(255,250,200,.9) 0%,transparent 100%),linear-gradient(180deg,#8fd0f2 0%,#e2f4e4 55%,#9fbf7c 66%,#8aa968 100%)', floor: '#a68a5e', floorEdge: 'rgba(166,138,94,0)', pattern: 'sand',
               layers: [CL, layer(birds('#5d7f6a'), 400, 80, 0.1, 0.14, 3, 8), layer(hills('#b5d9ae', '#9fcb9a'), 500, 120, 0.34, 0.32, 2), layer(trees('#7cb487', 3, '#8a7355'), 300, 140, 0.26, 0.38, 4), layer(trees('#3f7d52', 9, '#5d4a35'), 300, 140, 0.32, 0.34, 6), layer(bushes('#3c7a45', '#569b58', ['#ff8fa8', '#ffffff', '#b79bff'], '#9a7a50'), 400, 66, 0.54, 0.13, 9)], bits: { c: '#8fbf5f', n: 10, k: 'leaf' } },
    playa: { bg: 'radial-gradient(34% 26% at 24% 12%,rgba(255,250,200,.95) 0%,transparent 100%),linear-gradient(180deg,#63bdf2 0%,#cdeafb 44%,#2f9fd0 44.5%,#7fd0e2 58%,#ffffff 58.6%,#f3e2b8 60%,#ecd6a6 100%)', floor: '#ecd6a6', floorEdge: 'rgba(236,214,166,0)', pattern: 'sand',
             layers: [CL, layer(birds('#5d7f9a'), 400, 80, 0.12, 0.14, 3, 9), layer(sea(), 420, 100, 0.36, 0.22, 3, 4), layer(palms('#2f6f4a', '#3d8a5c'), 460, 160, 0.2, 0.44, 5), layer(beachFront(), 420, 100, 0.46, 0.2, 8)] },
    montana: { bg: 'linear-gradient(180deg,#7dbaea 0%,#d6ebf8 55%,#9db889 66%,#8aa576 100%)', floor: '#8f9d78', floorEdge: 'rgba(143,157,120,0)', pattern: 'sand',
               layers: [CL, layer(birds('#5f7a94'), 400, 80, 0.1, 0.14, 3, 8), layer(mountains('#c2cfdf', '#adbccf', '#ffffff', 2), 625, 160, 0.2, 0.42, 2), layer(mountains('#8298b0', '#70869e', '#f4f8fc', 6), 625, 160, 0.32, 0.32, 3), layer(trees('#4a7a5e', 21, '#5d4a35'), 300, 140, 0.4, 0.26, 6), layer(bushes('#4f7d4a', '#6a9a5c', ['#ffffff', '#ffe27a', '#9ec5ff']), 400, 66, 0.55, 0.12, 9)], bits: { c: '#ffffff', n: 12, k: 'snow' } }
  };
  window.FORJA_FONDOS = Object.keys(THEMES);

  // ------------------------------------------------------------ montaje
  var CSS = '#s{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;overflow:hidden}#s div{position:absolute;background-repeat:repeat-x;will-change:transform}' +
    '#s i{position:absolute;border-radius:50%;opacity:0}' +
    '@keyframes fb-dust{0%{opacity:0;transform:translate(0,0)}50%{opacity:.55}100%{opacity:0;transform:translate(26px,-46px)}}' +
    '@keyframes fb-glow{0%,100%{opacity:0;transform:translate(0,0) scale(.6)}50%{opacity:.95;transform:translate(14px,-16px) scale(1.2)}}' +
    '@keyframes fb-rise{0%{opacity:0;transform:translate(0,0)}20%{opacity:.9}100%{opacity:0;transform:translate(8px,-150px)}}' +
    '@keyframes fb-leaf{0%{opacity:0;transform:translate(0,0) rotate(0)}15%{opacity:.9}100%{opacity:0;transform:translate(-80px,170px) rotate(300deg)}}' +
    '@keyframes fb-snow{0%{opacity:0;transform:translate(0,0)}15%{opacity:.9}100%{opacity:0;transform:translate(30px,190px)}}' +
    '@keyframes fb-wind{0%{opacity:0;transform:translate(0,0)}30%{opacity:.8}100%{opacity:0;transform:translate(200px,-14px)}}';
  var SHAPE = { dust: [2, 4, 7], glow: [3, 5, 5], rise: [2, 4, 5], leaf: [5, 8, 8], snow: [3, 5, 8], wind: [2, 3, 5] };

  function build(th, H, W) {
    var w = document.getElementById('w'), s = document.getElementById('s');
    if (!s) {
      var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      s = document.createElement('div'); s.id = 's'; w.insertBefore(s, w.firstChild);
      document.getElementById('c').style.position = 'relative';
    }
    s.innerHTML = ''; EL = [];
    (th.layers || []).forEach(function (l) {
      var hp = Math.round(l.h * H), ar = l.w || 360;
      if (!l.w) { var m = /width%3D%22(\d+)/.exec(l.img); ar = l.w = m ? +m[1] : 360; }
      var tw = Math.max(1, Math.round(ar * hp / l.sh)), d = document.createElement('div');
      d.style.left = -tw + 'px'; d.style.width = (W + 2 * tw) + 'px'; d.style.top = Math.round(l.y * H) + 'px'; d.style.height = hp + 'px';
      d.style.backgroundImage = l.img; d.style.backgroundSize = tw + 'px ' + hp + 'px';
      s.appendChild(d); EL.push({ d: d, tw: tw, n: l.n || 1, v: l.v || 0, off: 0 });
    });
    var b = th.bits;
    if (b) {
      var r = rng(99), k = SHAPE[b.k];
      for (var i = 0; i < b.n; i++) {
        var p = document.createElement('i'), z = k[0] + r() * (k[1] - k[0]);
        p.style.cssText = 'left:' + Math.round(r() * 100) + '%;top:' + Math.round((b.k === 'leaf' || b.k === 'snow' ? 0 : 12) + r() * 46) + '%;width:' + z.toFixed(1) + 'px;height:' + (b.k === 'leaf' ? z * 0.6 : z).toFixed(1) + 'px;background:' + b.c +
          (b.k === 'glow' || b.k === 'rise' ? ';box-shadow:0 0 8px ' + b.c : '') + ';animation:fb-' + b.k + ' ' + (k[2] * (0.8 + r() * 0.8)).toFixed(1) + 's linear ' + (-r() * 9).toFixed(1) + 's infinite';
        s.appendChild(p);
      }
    }
  }

  var CUR = null;
  window.forjaTheme = function (k, moving) {
    if (!THEMES[k]) k = 'grafito';
    var th = THEMES[k], w = document.getElementById('w');
    window.FORJA3D_THEME = th; w.style.background = th.bg; MOVING = moving || 0;
    var key = k + '|' + w.clientWidth + 'x' + w.clientHeight;
    if (key !== CUR) { CUR = key; build(th, w.clientHeight || 360, w.clientWidth || 360); }
    place(0, 0);
    THEME = k;
  };
  var THEME = null;
  function place(dt, yaw) {
    EL.forEach(function (e) {
      e.off += dt * (e.v + e.tw * e.n * MOVING / 30);
      var x = (yaw / (2 * Math.PI) * e.tw * e.n - e.off) % e.tw;
      var t = Math.round(x * 2) / 2;
      if (t !== e.t) { e.t = t; e.d.style.transform = 'translate3d(' + t + 'px,0,0)'; }
    });
  }
  window.forjaFondoFrame = function (ts, yaw) {
    var dt = LAST === null ? 0 : Math.min(0.1, (ts - LAST) / 1000);
    LAST = ts; place(dt, yaw);
  };
  // El visor cambia de tamaño al pasar de una pantalla a otra: se vuelve a montar a su medida.
  window.addEventListener('resize', function () { if (THEME) window.forjaTheme(THEME, MOVING); });
})();
