/*
 * cad.js — CAD-STYLE DRAWINGS (2-D views + 3-D model) from the entered data
 * ---------------------------------------------------------------------------
 * build(input, meta)  -> drawing model: views (plan, developed side elevation, end section),
 *                        3-D faces, title-block data.  All geometry is taken from conveyor3d.buildScene.
 * toDXF2D(model)      -> DXF R12 text, full size in millimetres (plan, side, end view laid out in model space)
 * toDXF3D(model)      -> DXF R12 text, 3DFACE solid model + 3-D centre-line + dimension annotations
 * toSVG(model)        -> A3 landscape drawing sheet (scaled views, title block, iso 3-D view)
 *
 * HONESTY: dimensions are drawn as lines + text (not associative AutoCAD DIMENSION objects).
 * Frame, guides, legs, rollers and motor are INDICATIVE (layer names end _IND); they are not
 * manufacturing details. Entered = black, calculated = red, indicative = grey (same as the 3-D view).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./conveyor3d.js'));
  else root.UCPCad = factory(root.UCP3D);
})(typeof self !== 'undefined' ? self : this, function (V3) {
  'use strict';
  var num = function (v) { return typeof v === 'number' && isFinite(v); };
  var pos = function (v) { return num(v) && v > 0; };
  var MM = 1000;
  function r1(x) { return Math.round(x * 10) / 10; }
  function mmTxt(m) { return Math.round(m * MM) + ' mm'; }
  function ang(d) { return (Math.round(d * 10) / 10) + '°'; }

  /* ----- layers: name, ACI colour, linetype, SVG colour, SVG width (paper mm) ----- */
  var LAYERS = {
    TRUCK: [4, 'CONTINUOUS', '#1f5f9f', 0.3], TRUCK_IND: [8, 'DASHED', '#777', 0.25], TRUCK3D: [4, 'CONTINUOUS', '#1f5f9f', 0.1],
    TRENCH: [3, 'CONTINUOUS', '#2e7d32', 0.2], FLOW: [7, 'CONTINUOUS', '#111', 0.3], FLOOR_IND: [8, 'DASHED', '#888', 0.25],
    OUTLINE: [7, 'CONTINUOUS', '#111', 0.5], FRAME_IND: [8, 'CONTINUOUS', '#777', 0.25], GUIDE_IND: [8, 'CONTINUOUS', '#999', 0.18],
    SUPPORT_IND: [8, 'CONTINUOUS', '#777', 0.25], ROLLER_IND: [8, 'CONTINUOUS', '#555', 0.2], DRIVE_IND: [6, 'CONTINUOUS', '#a0285a', 0.25], CENTRE: [1, 'CENTER', '#c0392b', 0.18],
    FLOOR: [8, 'CONTINUOUS', '#888', 0.35], OBSTACLE: [3, 'DASHED', '#2e7d32', 0.25], PRODUCT: [30, 'CONTINUOUS', '#b9770e', 0.25],
    DIM_ENTERED: [7, 'CONTINUOUS', '#111', 0.13], DIM_CALC: [1, 'CONTINUOUS', '#c0392b', 0.13], DIM_IND: [8, 'CONTINUOUS', '#888', 0.13],
    TEXT: [7, 'CONTINUOUS', '#111', 0.13], TITLE: [7, 'CONTINUOUS', '#111', 0.35], MODEL3D: [7, 'CONTINUOUS', '#444', 0.1], BELT3D: [5, 'CONTINUOUS', '#345', 0.1],
    EQUIP: [5, 'CONTINUOUS', '#1f5fbf', 0.3], EQUIP_IND: [8, 'DASHED', '#777', 0.25], EQUIP3D: [5, 'CONTINUOUS', '#1f5fbf', 0.1],
    HYD: [5, 'CONTINUOUS', '#1f5fbf', 0.3], HYD_IND: [8, 'DASHED', '#777', 0.25], HYD3D: [5, 'CONTINUOUS', '#1f5fbf', 0.1],
    FRAME3D_IND: [8, 'CONTINUOUS', '#777', 0.1], SUPPORT3D_IND: [8, 'CONTINUOUS', '#777', 0.1], DRIVE3D_IND: [6, 'CONTINUOUS', '#a0285a', 0.1], FLOOR3D: [9, 'CONTINUOUS', '#bbb', 0.1], OBSTACLE3D: [3, 'CONTINUOUS', '#2e7d32', 0.1]
  };
  var DIMLAYER = { entered: 'DIM_ENTERED', calc: 'DIM_CALC', ind: 'DIM_IND' };
  var ACI = [[1, 255, 0, 0], [2, 255, 255, 0], [3, 0, 255, 0], [4, 0, 255, 255], [5, 0, 0, 255], [6, 255, 0, 255], [7, 255, 255, 255], [8, 128, 128, 128], [9, 192, 192, 192], [30, 255, 127, 0], [250, 51, 51, 51]];
  function nearestAci(rgb) { var best = 7, bd = 1e9; ACI.forEach(function (c) { var d = Math.pow(c[1] - rgb[0], 2) + Math.pow(c[2] - rgb[1], 2) + Math.pow(c[3] - rgb[2], 2); if (d < bd) { bd = d; best = c[0]; } }); return best; }

  /* ----- tiny view container ----- */
  function View(name, title) { this.name = name; this.title = title; this.ents = []; this.dims = []; this.min = [1e18, 1e18]; this.max = [-1e18, -1e18]; }
  View.prototype.grow = function (p) { for (var i = 0; i < 2; i++) { this.min[i] = Math.min(this.min[i], p[i]); this.max[i] = Math.max(this.max[i], p[i]); } };
  View.prototype.line = function (a, b, layer) { this.ents.push({ t: 'line', a: a, b: b, layer: layer }); this.grow(a); this.grow(b); };
  View.prototype.poly = function (pts, closed, layer) { this.ents.push({ t: 'poly', pts: pts, closed: !!closed, layer: layer }); pts.forEach(this.grow, this); };
  View.prototype.circle = function (c, r, layer) { this.ents.push({ t: 'circle', c: c, r: r, layer: layer }); this.grow([c[0] - r, c[1] - r]); this.grow([c[0] + r, c[1] + r]); };
  View.prototype.text = function (p, s, size, layer, o) { o = o || {}; this.ents.push({ t: 'text', p: p, s: s, size: size, layer: layer || 'TEXT', rot: o.rot || 0, mid: !!o.mid, rel: !!o.rel }); this.grow(p); };
  /** aligned linear dimension: a,b measured points, off = signed offset (mm) of the dimension line, left of a->b positive */
  View.prototype.dim = function (a, b, off, text, kind) { this.dims.push({ a: a, b: b, off: off, text: text, kind: kind || 'calc' }); var n = norm2(sub2(b, a)), l = [-n[1], n[0]]; this.grow(a); this.grow(b); this.grow([a[0] + l[0] * off, a[1] + l[1] * off]); this.grow([b[0] + l[0] * off, b[1] + l[1] * off]); };
  function sub2(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
  function norm2(a) { var l = Math.sqrt(a[0] * a[0] + a[1] * a[1]) || 1; return [a[0] / l, a[1] / l]; }
  /** Expand a dimension into primitives for a given text height h (view units). */
  function expandDim(d, h) {
    var out = [], u = norm2(sub2(d.b, d.a)), l = [-u[1], u[0]], layer = DIMLAYER[d.kind] || 'DIM_CALC', gap = h * 0.5, ext = h * 0.8, ar = h * 1.0;
    var A = [d.a[0] + l[0] * d.off, d.a[1] + l[1] * d.off], B = [d.b[0] + l[0] * d.off, d.b[1] + l[1] * d.off], sg = d.off >= 0 ? 1 : -1;
    out.push({ t: 'line', a: [d.a[0] + l[0] * gap * sg, d.a[1] + l[1] * gap * sg], b: [A[0] + l[0] * ext * sg, A[1] + l[1] * ext * sg], layer: layer });
    out.push({ t: 'line', a: [d.b[0] + l[0] * gap * sg, d.b[1] + l[1] * gap * sg], b: [B[0] + l[0] * ext * sg, B[1] + l[1] * ext * sg], layer: layer });
    out.push({ t: 'line', a: A, b: B, layer: layer });
    var len = Math.sqrt(Math.pow(B[0] - A[0], 2) + Math.pow(B[1] - A[1], 2));
    if (len > ar * 2.2) {
      [[A, u], [B, [-u[0], -u[1]]]].forEach(function (e) { var P = e[0], v = e[1], n = [-v[1], v[0]]; out.push({ t: 'solid', p: [P, [P[0] + v[0] * ar + n[0] * ar * 0.17, P[1] + v[1] * ar + n[1] * ar * 0.17], [P[0] + v[0] * ar - n[0] * ar * 0.17, P[1] + v[1] * ar - n[1] * ar * 0.17]], layer: layer }); });
    }
    var rot = Math.atan2(u[1], u[0]) * 180 / Math.PI; if (rot > 90) rot -= 180; if (rot <= -90) rot += 180;
    var uu = rot === Math.atan2(u[1], u[0]) * 180 / Math.PI ? u : [-u[0], -u[1]], nn = [-uu[1], uu[0]];
    var M = [(A[0] + B[0]) / 2 + nn[0] * h * 0.35, (A[1] + B[1]) / 2 + nn[1] * h * 0.35];
    out.push({ t: 'text', p: M, s: d.text, size: h, layer: layer, rot: rot, mid: true });
    return out;
  }

  /* ----- helpers on the scene ----- */
  function shMap(sts) { var cum = [0], i; for (i = 1; i < sts.length; i++) cum.push(cum[i - 1] + Math.hypot(sts[i].p[0] - sts[i - 1].p[0], sts[i].p[1] - sts[i - 1].p[1])); return { cum: cum, at: function (s) { var k = 0; while (k < sts.length - 2 && sts[k + 1].s < s) k++; var a = sts[k], b = sts[k + 1], t = b.s > a.s ? Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s))) : 0; return cum[k] + (cum[k + 1] - cum[k]) * t; } }; }
  function offsetPts(sts, off) { return sts.map(function (st) { return [(st.p[0] + st.l[0] * off) * MM, (st.p[1] + st.l[1] * off) * MM]; }); }
  function rect(c, t, l, a0, a1, b0, b1) { function P(a, b) { return [(c[0] + t[0] * a + l[0] * b) * MM, (c[1] + t[1] * a + l[1] * b) * MM]; } return [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)]; }


  /* ----- loading truck (inclined conveyors): plan outline helper, shared by the plan, floor layout and plant layout ----- */
  function truckPlan(V, tk, o) {
    o = o || {}; var A = tk.A, B = tk.B, hb = tk.W / 2, x = tk.x, y = tk.y, tx = o.tH || 100;
    function R(a0, a1, b0, b1, layer) { V.poly(rect([x, y], A, B, a0, a1, b0, b1), true, layer || 'TRUCK'); }
    function pt2(a, b) { return [(x + A[0] * a + B[0] * b) * MM, (y + A[1] * a + B[1] * b) * MM]; }
    if (tk.open) R(tk.a0 - tk.wall, tk.a0, -hb, hb);   // lowered tail gate
    R(tk.a0, tk.a1, -hb, hb); R(tk.a0 + 0.08, tk.a1 - 0.08, -hb + 0.08, hb - 0.08, 'TRUCK_IND');   // body and inside of the walls
    R(tk.cabA0, tk.cabA0 + 1.4, -tk.cabW / 2, tk.cabW / 2); R(tk.cabA0 + 1.4, tk.cabEnd, -tk.cabW / 2 + 0.05, tk.cabW / 2 - 0.05);
    tk.axles.forEach(function (ax) { [1, -1].forEach(function (sg) { var bc = sg * (hb - 0.12); R(ax - tk.wheelR, ax + tk.wheelR, bc - tk.tyreW / 2, bc + tk.tyreW / 2, 'TRUCK_IND'); }); });
    R(-tk.hs, tk.hs, -tk.hs, tk.hs, 'TRUCK_IND');   // illustrative heap under the discharge point
    V.text(pt2((tk.a0 + tk.a1) / 2, 0), 'TRUCK (indicative)', tx * 0.8, 'TRUCK', { mid: true });
    if (o.dims) {
      var offA = function (u, toward, d) { var ln = [-u[1], u[0]]; return (ln[0] * toward[0] + ln[1] * toward[1]) >= 0 ? d : -d; };
      V.dim(pt2(tk.a0, hb), pt2(tk.a1, hb), offA(A, B, 380), 'Truck body length ' + mmTxt(tk.L) + (tk.ent.L ? '' : ' *'), tk.ent.L ? 'entered' : 'ind');
      V.dim(pt2(tk.a0, -hb), pt2(tk.a0, hb), offA(B, [-A[0], -A[1]], 380), 'Truck body width ' + mmTxt(tk.W) + (tk.ent.W ? '' : ' *'), tk.ent.W ? 'entered' : 'ind');
    }
  }

  /* ----- screw conveyors and bucket elevators: plan footprint, side view, run-splitting of the belt lines ----- */
  function bulkRunsPoly(V, pts, layer, sts, bulkR) {
    if (!bulkR.length) { V.poly(pts, false, layer); return; }
    var run = [], k;
    for (k = 0; k < pts.length - 1; k++) {
      var m = (sts[k].s + sts[k + 1].s) / 2;
      if (bulkR.some(function (r) { return m >= r[0] - 1e-9 && m <= r[1] + 1e-9; })) { if (run.length > 1) V.poly(run, false, layer); run = []; continue; }
      if (!run.length) run.push(pts[k]); run.push(pts[k + 1]);
    }
    if (run.length > 1) V.poly(run, false, layer);
  }
  function bulkPlan(V, b, o) {
    o = o || {}; var tx = o.tH || 100;
    if (b.kind === 'screw') {
      var hxy = Math.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]), th = hxy > 1e-9 ? [(b.to[0] - b.from[0]) / hxy, (b.to[1] - b.from[1]) / hxy] : [1, 0], lh = [-th[1], th[0]], o2 = [b.from[0], b.from[1]], Rt = b.Rt, Rf = b.dia / 2, ca = Math.cos(b.angle * Math.PI / 180) || 1;
      V.poly(rect(o2, th, lh, 0, hxy, -Rt, Rt), true, 'OUTLINE'); V.poly(rect(o2, th, lh, 0, hxy, -Rf, Rf), true, 'FRAME_IND');
      var ph = Math.max(0.02, b.pitch * ca), a, n = 0, pp = function (x, y) { return [(o2[0] + th[0] * x + lh[0] * y) * MM, (o2[1] + th[1] * x + lh[1] * y) * MM]; };
      for (a = 0; a < hxy - 1e-6 && n < 80; a += ph, n++) V.line(pp(a, -Rf), pp(Math.min(hxy, a + ph / 2), Rf), 'DRIVE_IND');
      V.line(pp(-0.05, 0), pp(hxy + 0.05, 0), 'CENTRE');
      V.poly(rect(o2, th, lh, 0.02, 0.02 + Math.min(b.hopperLen, hxy * 0.6), -Rt * 1.5, Rt * 1.5), true, 'SUPPORT_IND');   // inlet hopper
      V.poly(rect(o2, th, lh, hxy + 0.03, hxy + 0.25, -0.11, 0.11), true, 'DRIVE_IND');   // gearbox / drive (placeholder)
      V.text(pp(hxy / 2, Rt + 0.25), 'SCREW CONVEYOR (indicative) dia ' + mmTxt(b.dia) + (b.ent.dia ? '' : ' *'), tx * 0.8, b.ent.dia ? 'DIM_ENTERED' : 'DIM_IND', { mid: true });
    } else {
      var c = [b.x, b.y], T = b.T, Lt = b.L, W = b.W, D = b.D;
      V.poly(rect(c, T, Lt, -D / 2, D / 2, -W / 2, W / 2), true, 'OUTLINE'); V.poly(rect(c, T, Lt, -D / 2 - 0.12, D / 2 + 0.12, -W / 2 - 0.05, W / 2 + 0.05), true, 'FRAME_IND');
      V.poly(rect(c, T, Lt, -D / 2 - 0.5, -D / 2 - 0.05, -W * 0.7, W * 0.7), true, 'SUPPORT_IND');   // inlet hopper (feed side)
      V.poly(rect(c, T, Lt, D / 2 + 0.12, D / 2 + 0.52, -W * 0.4, W * 0.4), true, 'SUPPORT_IND');    // discharge chute
      V.poly(rect(c, T, Lt, -0.2, 0.2, W / 2 + 0.05, W / 2 + 0.45), true, 'DRIVE_IND');             // drive platform (placeholder)
      V.line([(c[0] - T[0] * D / 2) * MM, (c[1] - T[1] * D / 2) * MM], [(c[0] + T[0] * D / 2) * MM, (c[1] + T[1] * D / 2) * MM], 'CENTRE');
      V.text([(c[0] + Lt[0] * (W / 2 + 0.6)) * MM, (c[1] + Lt[1] * (W / 2 + 0.6)) * MM], 'BUCKET ELEVATOR (indicative) lift ' + mmTxt(b.lift), tx * 0.8, 'DIM_ENTERED', { mid: true });
      if (o.dims) {
        var pt2 = function (a, l) { return [(c[0] + T[0] * a + Lt[0] * l) * MM, (c[1] + T[1] * a + Lt[1] * l) * MM]; };
        V.dim(pt2(-D / 2, -W / 2), pt2(D / 2, -W / 2), 300, 'Casing depth ' + mmTxt(D) + (b.ent.D ? '' : ' *'), b.ent.D ? 'entered' : 'ind');
        V.dim(pt2(D / 2, -W / 2), pt2(D / 2, W / 2), 300, 'Casing width ' + mmTxt(W) + (b.ent.W ? '' : ' *'), b.ent.W ? 'entered' : 'ind');
      }
    }
  }
  function bulkSide(E, b, sh, sc) {
    var cum = sc.track.cum;
    if (b.kind === 'screw') {
      var x0 = sh.at(cum[b.p0]) * MM, x1 = sh.at(cum[b.p1]) * MM, z0 = b.from[2] * MM, z1 = b.to[2] * MM, L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz, nz = ux, Rt = b.Rt * MM, Rf = b.dia / 2 * MM;
      var Q = function (a, n) { return [x0 + ux * a + nx * n, z0 + uz * a + nz * n]; };
      E.poly([Q(0, Rt), Q(L, Rt), Q(L, -Rt), Q(0, -Rt)], true, 'OUTLINE'); E.poly([Q(0, Rf), Q(L, Rf), Q(L, -Rf), Q(0, -Rf)], true, 'FRAME_IND'); E.line(Q(-80, 0), Q(L + 80, 0), 'CENTRE');
      var pt = Math.max(30, b.pitch * MM), a, n = 0; for (a = 0; a < L - 1 && n < 80; a += pt, n++) E.line(Q(a, -Rf), Q(Math.min(L, a + pt / 2), Rf), 'DRIVE_IND');
      var hl = Math.min(b.hopperLen * MM, L * 0.6); E.poly([Q(30, Rt), Q(2 * Rt + 30, Rt), Q(hl, Rt + 350), Q(0, Rt + 350)], true, 'SUPPORT_IND');                  // inlet hopper
      E.poly([Q(L - 250, -Rt), Q(L, -Rt), Q(L - 30, -Rt - 300), Q(L - 220, -Rt - 300)], true, 'SUPPORT_IND');                                                      // discharge spout
      E.poly([Q(L + 30, 110), Q(L + 250, 110), Q(L + 250, -110), Q(L + 30, -110)], true, 'DRIVE_IND');                                                             // drive (placeholder)
      (b.legs || []).forEach(function (g) { var gx = x0 + ux * g.a * MM; E.poly([[gx - 30, 0], [gx + 30, 0], [gx + 30, g.zb * MM], [gx - 30, g.zb * MM]], true, 'SUPPORT_IND'); });
      E.dim(Q(0, -Rt), Q(L, -Rt), -380, 'Screw length ' + mmTxt(b.length) + (b.angle ? ' @ ' + (Math.round(b.angle * 10) / 10) + ' deg' : ' (level)'), 'entered');
      E.dim(Q(L * 0.5, -Rf), Q(L * 0.5, Rf), 260, 'Dia ' + mmTxt(b.dia) + (b.ent.dia ? '' : ' *'), b.ent.dia ? 'entered' : 'ind');
      E.text(Q(L / 2, Rt + 420), 'S' + b.seg + ' SCREW CONVEYOR (indicative)', 0, 'DIM_IND', { rel: true, mid: true });
    } else {
      var xm = sh.at(cum[b.p0]) * MM, D = b.D * MM, zb = b.boot0 * MM, zi = b.zIn * MM, zt = b.zTop * MM, top = zt + 350, bx = function (xa, xb, za, zc, layer) { E.poly([[xm + xa, za], [xm + xb, za], [xm + xb, zc], [xm + xa, zc]], true, layer); };
      bx(-D / 2 - 50, D / 2 + 50, zb, zi + 300, 'OUTLINE'); bx(-D / 2, D / 2, zi + 300, zt - 100, 'OUTLINE'); bx(-D / 2 - 120, D / 2 + 120, zt - 100, top, 'OUTLINE');   // boot, trunk, head
      [-0.3, 0.3].forEach(function (f) { E.line([xm + D * f, zi - 200], [xm + D * f, zt + 100], 'DRIVE_IND'); });
      var pit = Math.max(60, b.pitch * MM), zz, nb = 0; for (zz = zi - 200; zz < zt && nb < 70; zz += pit, nb++) { bx(-D * 0.3 - 110, -D * 0.3, zz, zz + 85, 'DRIVE_IND'); bx(D * 0.3, D * 0.3 + 110, zz + pit / 2 < zt ? zz + pit / 2 : zz, (zz + pit / 2 < zt ? zz + pit / 2 : zz) + 85, 'DRIVE_IND'); }
      E.circle([xm, zt + 120], 130, 'DRIVE_IND');
      E.poly([[xm - D / 2 - 50, zi + 20], [xm - D / 2 - 450, zi + 320], [xm - D / 2 - 450, zi + 20 + 300 + 20], [xm - D / 2 - 50, zi + 300]], true, 'SUPPORT_IND');                        // inlet hopper
      E.poly([[xm + D / 2 + 120, zt - 20], [xm + D / 2 + 520, zt - 380], [xm + D / 2 + 520, zt - 180], [xm + D / 2 + 120, zt + 220]], true, 'SUPPORT_IND');                          // discharge chute
      bx(-200, 200, top, top + 200, 'DRIVE_IND');
      if (zb > 50) [-1, 1].forEach(function (sg) { var lx = sg * (D / 2 + 20); E.poly([[xm + lx - 30, 0], [xm + lx + 30, 0], [xm + lx + 30, zb], [xm + lx - 30, zb]], true, 'SUPPORT_IND'); });
      E.dim([xm + D / 2 + 700, zi], [xm + D / 2 + 700, zt], -150, 'Lift height ' + mmTxt(b.lift), 'entered');
      E.dim([xm - D / 2, zb - 150], [xm + D / 2, zb - 150], -150, 'Casing depth ' + mmTxt(b.D) + (b.ent.D ? '' : ' *'), b.ent.D ? 'entered' : 'ind');
      E.text([xm, top + 330], 'S' + b.seg + ' BUCKET ELEVATOR (indicative)', 0, 'DIM_IND', { rel: true, mid: true });
    }
  }

  /* ===================================================== build */
  function build(inp, meta) {
    meta = meta || {};
    var sc = V3.buildScene(Object.assign({}, inp, { detail: true })), desc = V3.describe(inp), M = { sc: sc, desc: desc, inp: inp, meta: meta, views: [], notes: sc.notes.slice(), ok: !!(sc.stations && sc.stations.length > 1) };
    if (!M.ok) { M.notes.push('No route has been calculated yet - add the route/layout data to generate a drawing.'); return M; }
    var sts = sc.stations, hw = sc.hw, thk = sc.thk, W = hw * 2, details = (inp.path && inp.path.details) || [], prod = inp.prod || {};
    var wEntered = inp.widthNote ? inp.widthNote === 'entered width' : pos(inp.beltWidthM);
    var wKind = wEntered ? 'entered' : 'ind', wTxt = 'Belt width ' + mmTxt(W) + (wEntered ? '' : ' (not entered)');
    var fS = sts[0], fE = sts[sts.length - 1];

    /* ---------- PLAN ---------- */
    var P = new View('plan', 'PLAN VIEW'), i;
    var bulkR = details.filter(function (d) { return d.screw || d.bucket; }).map(function (d) { return [sc.track.cum[d.p0], sc.track.cum[d.p1]]; });
    var L1 = offsetPts(sts, hw), R1 = offsetPts(sts, -hw), L2 = offsetPts(sts, hw + thk), R2 = offsetPts(sts, -hw - thk);
    bulkRunsPoly(P, L1, 'OUTLINE', sts, bulkR); bulkRunsPoly(P, R1, 'OUTLINE', sts, bulkR);
    P.line(L1[0], R1[0], 'OUTLINE'); P.line(L1[L1.length - 1], R1[R1.length - 1], 'OUTLINE');
    bulkRunsPoly(P, L2, 'FRAME_IND', sts, bulkR); bulkRunsPoly(P, R2, 'FRAME_IND', sts, bulkR);
    (sc.bulk || []).forEach(function (b) { bulkPlan(P, b, { dims: true, tH: 120 }); });
    P.poly(sts.map(function (s) { return [s.p[0] * MM, s.p[1] * MM]; }), false, 'CENTRE');
    sc.legs.forEach(function (g) { [1, -1].forEach(function (sg) { var c = [g.x + g.l[0] * g.off * sg, g.y + g.l[1] * g.off * sg]; P.poly(rect(c, g.t, g.l, -g.sec, g.sec, -g.sec, g.sec), true, 'SUPPORT_IND'); }); });
    if (!sc.roller) [fS, fE].forEach(function (f) { P.poly(rect(f.p, f.t, f.l, -sc.rollerR, sc.rollerR, -hw - 0.01, hw + 0.01), true, 'DRIVE_IND'); });
    if (sc.roller) sc.roller.positions.forEach(function (rs) { var pr = sc.track.at(rs), tl = Math.hypot(pr.tx, pr.ty) || 1, tH = [pr.tx / tl, pr.ty / tl], lH = [-tH[1], tH[0]], rr = sc.roller.diaM / 2; P.poly(rect([pr.x, pr.y], tH, lH, -rr, rr, -hw + 0.004, hw - 0.004), true, 'ROLLER_IND'); });   // rollers (plan, indicative)
    var mb = sc.motorBox; if (mb) P.poly(rect(mb.p, mb.t, mb.l, mb.rt[0], mb.rt[1], mb.rl[0], mb.rl[1]), true, 'DRIVE_IND');
    var ph = (pos(prod.alongMm) && pos(prod.acrossMm)) ? { a: prod.alongMm / MM, b: prod.acrossMm / MM, h: pos(prod.heightMm) ? prod.heightMm / MM : null } : null;
    if (ph) { var s0 = Math.min(0.15 + ph.a / 2, sc.track.length / 2), pt = sc.track.at(s0), tH = [pt.tx, pt.ty], lH = [-tH[1], tH[0]]; P.poly(rect([pt.x, pt.y], tH, lH, -ph.a / 2, ph.a / 2, -ph.b / 2, ph.b / 2), true, 'PRODUCT'); P.text([pt.x * MM, (pt.y + ph.b / 2) * MM + 0], 'Product ' + Math.round(ph.a * MM) + ' x ' + Math.round(ph.b * MM) + ' mm', 0, 'PRODUCT', { rel: true }); }
    P.text([fS.p[0] * MM, fS.p[1] * MM], 'IN', 0, 'TITLE', { rel: true, mid: true }); P.text([fE.p[0] * MM, fE.p[1] * MM], 'OUT', 0, 'TITLE', { rel: true, mid: true });

    /* drive motor, sensors and other equipment entered by the user (plan) */
    function eqLayer(e) { return e.sizeEntered.len && e.sizeEntered.wid && e.sizeEntered.h ? 'EQUIP' : 'EQUIP_IND'; }
    function eqSign(e) { return e.side === 'right' ? -1 : 1; }
    function eqText(e) { return 'E' + e.n + ' ' + (e.name || e.label); }
    var p0t = sc.track.at(0);
    (sc.equip || []).forEach(function (e, i) {
      var t2 = norm2([e.t[0], e.t[1]]), l2 = [-t2[1], t2[0]], c2 = [e.c[0], e.c[1]], sgn = eqSign(e), cam = e.side === 'over belt';
      P.poly(rect(c2, t2, l2, -e.len / 2, e.len / 2, -e.wid / 2, e.wid / 2), true, eqLayer(e));
      if (e.type === 'photoeye') { var lat = sgn * (hw + thk + 0.02 + e.wid / 2), base = [c2[0] - l2[0] * lat, c2[1] - l2[1] * lat], R2 = hw + thk + 0.02; P.line([(base[0] + l2[0] * R2) * MM, (base[1] + l2[1] * R2) * MM], [(base[0] - l2[0] * R2) * MM, (base[1] - l2[1] * R2) * MM], 'EQUIP_IND'); }
      var out = cam ? 0.5 : sgn * (e.wid / 2 + 0.06), al = 0.7 * ((i % 3) - 1); P.text([(c2[0] + l2[0] * out + t2[0] * al) * MM, (c2[1] + l2[1] * out + t2[1] * al) * MM], eqText(e), 0, eqLayer(e), { rel: true, mid: true });
      if (e.posEntered && e.sM > 0.001) {   // distance from the inlet, only when the stretch up to the item is straight (dimension then equals the route distance)
        var pt = sc.track.at(e.sM), chord3 = Math.hypot(pt.x - p0t.x, pt.y - p0t.y, pt.z - p0t.z), plan = Math.hypot(pt.x - p0t.x, pt.y - p0t.y);
        if (Math.abs(chord3 - e.sM) <= 0.005 * Math.max(1, e.sM) + 0.002) P.dim([p0t.x * MM, p0t.y * MM], [pt.x * MM, pt.y * MM], -(hw * MM + 650 + 300 * (i % 4)), eqText(e) + ' ' + mmTxt(plan) + ' from inlet' + (Math.abs(plan - e.sM) > 0.001 ? ' (route ' + mmTxt(e.sM) + ')' : ''), 'entered');
      }
    });
    /* hydraulic stands (plan): base plates, cylinder bodies, pivot and hand pump */
    var HK = sc.hydK || { plate: 0.11, tubeR: 0.042, pumpHL: 0.13, pumpHW: 0.09, guide: 0.11, sleeve: 0.025, colR: 0.018 };
    (sc.hyd || []).forEach(function (h, i) {
      if (h.style === 'mobile') return;
      [1, -1].forEach(function (sg) { var c = [h.x + h.l[0] * h.offM * sg, h.y + h.l[1] * h.offM * sg]; P.poly(rect(c, h.t, h.l, -HK.plate, HK.plate, -HK.plate, HK.plate), true, 'HYD'); P.circle([c[0] * MM, c[1] * MM], HK.tubeR * MM, 'HYD'); });
      [1, -1].forEach(function (sg) { var g = [h.x + h.l[0] * (h.offM + h.guideM) * sg, h.y + h.l[1] * (h.offM + h.guideM) * sg]; P.poly(rect(g, h.t, h.l, -HK.sleeve, HK.sleeve, -HK.sleeve, HK.sleeve), true, 'HYD'); });   // guide pillars
      var al = 0.5 * ((i % 3) - 1); P.text([(h.x + h.l[0] * (h.offM + 0.4) + h.t[0] * al) * MM, (h.y + h.l[1] * (h.offM + 0.4) + h.t[1] * al) * MM], h.id, 0, 'HYD', { rel: true, mid: true });
    });
    (sc.hydMobile || []).forEach(function (m) {   // mobile castor lift stand (plan): frame outline; full detail is on the separate stand drawing
      P.poly(rect([m.ox, m.oy], m.d, m.l, m.a0, m.a1, -m.w / 2, m.w / 2), true, 'HYD'); P.poly(rect([m.ox, m.oy], m.d, m.l, m.colA - m.sleeve, m.colA + m.sleeve, -m.sleeve, m.sleeve), true, 'HYD');
      P.text([(m.ox + m.d[0] * (m.a0 + m.a1) / 2 + m.l[0] * (m.w / 2 + 0.3)) * MM, (m.oy + m.d[1] * (m.a0 + m.a1) / 2 + m.l[1] * (m.w / 2 + 0.3)) * MM], m.id + ' Mobile lift stand (see separate stand drawing)', 0, 'HYD', { rel: true, mid: true });
    });
    (sc.hydPump || []).forEach(function (pp) { P.poly(rect([pp.x, pp.y], pp.t, pp.l, -(pp.hl || HK.pumpHL), pp.hl || HK.pumpHL, -(pp.hw || HK.pumpHW), pp.hw || HK.pumpHW), true, 'HYD_IND'); P.text([pp.x * MM, (pp.y + (pp.hw || HK.pumpHW) + 0.12) * MM], (pp.type === 'electric' ? 'Electric power pack (indicative)' : 'Hand pump (indicative)'), 0, 'HYD_IND', { rel: true, mid: true }); });
    // belt width dim at the inlet end (placed behind the inlet)
    var wa = L1[0], wb = R1[0], bk = fS.t;
    var up = { a: wb, b: wa }; var sgn0 = (-bk[0] * (-(wa[1] - wb[1])) + -bk[1] * (wa[0] - wb[0])) >= 0 ? 1 : -1;
    P.dim(wb, wa, sgn0 * 380, wTxt, wKind);
    // segment dims
    details.forEach(function (d, k) {
      var a = sts.reduce(function (best, s) { return best; }, null), pa = sc.stations.filter(function () { return true; });
      var ia = null, ib = null, bi = Infinity; // find stations nearest to track positions of segment ends
      var cumS = 0, sS = 0; for (var q = 0; q < details.length; q++) { if (q === k) break; sS += details[q].length; }
      var sE = sS + d.length, tr = sc.track;
      // plan points for segment end-points (centre-line)
      var qa = tr.at(sS), qb = tr.at(sE), A = [qa.x * MM, qa.y * MM], B = [qb.x * MM, qb.y * MM];
      var label = 'S' + (k + 1) + ' ';
      if (d.bucket) { P.text([A[0], A[1] - 380 - (k % 3) * 200], label + 'Bucket elevator, lift ' + mmTxt(d.length) + ' (entered)', 0, 'DIM_ENTERED', { rel: true, mid: true }); }
      else if (d.screw) { P.dim(A, B, 480 + (k % 3) * 300, label + 'Screw conveyor ' + mmTxt(d.length) + (d.angle ? ' / ' + ang(Math.abs(d.angle)) + ' (plan run ' + mmTxt(d.horizontal) + ')' : ''), 'calc'); }
      else if (d.type === 'straight') { P.dim(A, B, 480 + (k % 3) * 300, label + 'Straight ' + mmTxt(d.length), 'calc'); }
      else if (d.spiral && d.centre) {
        var cs = [d.centre.x * MM, d.centre.y * MM], rin = Math.max(0, d.radius - hw - thk) * MM, rout = (d.radius + hw + thk) * MM, mS = tr.at((sS + sE) / 2);
        P.circle(cs, d.radius * MM, 'CENTRE'); P.circle(cs, rin, 'OUTLINE'); P.circle(cs, rout, 'OUTLINE');
        var sp0 = (sc.spirals || []).filter(function (q) { return q.seg === k + 1; })[0]; if (sp0) P.circle(cs, sp0.colR * MM, 'SUPPORT_IND');
        P.line(cs, [mS.x * MM, mS.y * MM], 'DIM_CALC'); P.circle(cs, 25, 'DIM_CALC');
        P.text([cs[0], cs[1] - 380], label + 'Spiral ' + (d.direction === 'right' ? 'R' : 'L') + ' R' + Math.round(d.radius * MM) + ' x ' + (Math.round(d.turns * 100) / 100) + ' turns, rise ' + mmTxt(Math.abs(d.rise)) + ' (entered)', 0, 'DIM_ENTERED', { rel: true, mid: true });
        P.text([cs[0], cs[1] - 640], 'Pitch ' + mmTxt(d.pitch) + ', centre line ' + mmTxt(d.length) + ', slope ' + ang(Math.abs(d.slopeDeg)) + ' (calculated)', 0, 'DIM_CALC', { rel: true, mid: true });
        P.text([cs[0], cs[1] + 300], 'Centre column and arms INDICATIVE', 0, 'DIM_IND', { rel: true, mid: true });
      } else if (d.type === 'curve') {
        var mid = tr.at((sS + sE) / 2), sgn = d.direction === 'right' ? -1 : 1, tt = [qa.tx, qa.ty], cen = [(qa.x + sgn * d.radius * -tt[1]) * MM, (qa.y + sgn * d.radius * tt[0]) * MM];
        P.line(cen, [mid.x * MM, mid.y * MM], 'DIM_CALC'); P.circle(cen, 25, 'DIM_CALC');
        P.text([cen[0] + sgn * 0, cen[1] - 380], label + 'Curve ' + (d.direction === 'right' ? 'R' : 'L') + ' R' + Math.round(d.radius * MM) + ' x ' + ang(d.angle) + ' (arc ' + mmTxt(d.length) + ')', 0, 'DIM_CALC', { rel: true, mid: true });
      } else { P.dim(A, B, 480 + (k % 3) * 300, label + 'Incline ' + mmTxt(d.horizontal) + ' run / ' + mmTxt(Math.abs(d.rise)) + ' rise / ' + ang(Math.abs(d.angle)), 'calc'); }
    });
    if (sc.truck) truckPlan(P, sc.truck, { dims: true, tH: 120 });
    M.views.push(P);
    var FV = null;
    if (sc.floor) {
      FV = new View('floor', 'FLOOR LAYOUT'); var fx = sc.floor.x1 * MM, fy = sc.floor.y1 * MM, dd0 = Math.max(300, fx * 0.08);
      FV.poly([[0, 0], [fx, 0], [fx, fy], [0, fy]], true, 'FLOOR');
      FV.dim([0, 0], [fx, 0], -dd0, 'Floor length ' + mmTxt(sc.floor.x1), 'entered'); FV.dim([fx, 0], [fx, fy], -dd0, 'Floor width ' + mmTxt(sc.floor.y1), 'entered');
      sc.obstacles.forEach(function (b) { FV.poly([[b.x * MM, b.y * MM], [(b.x + b.w) * MM, b.y * MM], [(b.x + b.w) * MM, (b.y + b.d) * MM], [b.x * MM, (b.y + b.d) * MM]], true, 'OBSTACLE'); FV.text([(b.x + b.w / 2) * MM, (b.y + b.d / 2) * MM], b.name + ' ' + mmTxt(b.w) + ' x ' + mmTxt(b.d), 0, 'OBSTACLE', { mid: true, rel: true }); });
      bulkRunsPoly(FV, L1, 'OUTLINE', sts, bulkR); bulkRunsPoly(FV, R1, 'OUTLINE', sts, bulkR); (sc.bulk || []).forEach(function (b) { bulkPlan(FV, b, { tH: 200 }); }); FV.line(L1[0], R1[0], 'OUTLINE'); FV.line(L1[L1.length - 1], R1[R1.length - 1], 'OUTLINE');
      FV.poly(sts.map(function (st) { return [st.p[0] * MM, st.p[1] * MM]; }), false, 'CENTRE');
      FV.text([fS.p[0] * MM, fS.p[1] * MM], 'IN', 0, 'TITLE', { rel: true }); FV.text([fE.p[0] * MM, fE.p[1] * MM], 'OUT', 0, 'TITLE', { rel: true });
      if (sc.truck) truckPlan(FV, sc.truck, { tH: 200 });
    } else M.notes.push('Floor size not entered - floor layout view omitted.');

    /* ---------- DEVELOPED SIDE ELEVATION (x = horizontal route distance, y = height) ---------- */
    var sh = shMap(sts), E = new View('side', 'SIDE ELEVATION (developed along route)'), fd = sc.fd, top = sts.map(function (s, k) { return [sh.cum[k] * MM, s.p[2] * MM]; });
    var totalH = sh.cum[sh.cum.length - 1] * MM;
    E.line([-300, 0], [totalH + 300, 0], 'FLOOR');
    bulkRunsPoly(E, top, 'OUTLINE', sts, bulkR); bulkRunsPoly(E, top.map(function (p) { return [p[0], p[1] - 12]; }), 'OUTLINE', sts, bulkR);
    bulkRunsPoly(E, top.map(function (p) { return [p[0], p[1] - fd * MM]; }), 'FRAME_IND', sts, bulkR);
    if (sc.guideOn !== false) bulkRunsPoly(E, top.map(function (p) { return [p[0], p[1] + 15 + sc.guideH * MM]; }), 'GUIDE_IND', sts, bulkR);
    (sc.bulk || []).forEach(function (b) { bulkSide(E, b, sh, sc); });
    (sc.spirals || []).forEach(function (q) { var d0 = M.inp.path.details[q.seg - 1], xm = sh.at((sc.track.cum[d0.p0] + sc.track.cum[d0.p1]) / 2) * MM, cw = q.colR * MM; E.poly([[xm - cw, 0], [xm + cw, 0], [xm + cw, q.colTop * MM], [xm - cw, q.colTop * MM]], true, 'SUPPORT_IND'); E.text([xm, q.colTop * MM + 120], 'S' + q.seg + ' spiral centre column (IND) - helix developed along the route', 0, 'DIM_IND', { rel: true, mid: true }); });
    if (sc.roller) sc.roller.positions.forEach(function (rs) { var pr = sc.track.at(rs); E.circle([sh.at(rs) * MM, (pr.z - sc.roller.diaM / 2) * MM], sc.roller.diaM / 2 * MM, 'ROLLER_IND'); });   // rollers (side, indicative)
    sc.legs.forEach(function (g) { var x = sh.at(g.s) * MM, s = g.sec * MM; E.poly([[x - s, 0], [x + s, 0], [x + s, g.zb * MM], [x - s, g.zb * MM]], true, 'SUPPORT_IND'); });
    (sc.hyd || []).forEach(function (h, i) {   // hydraulic stands (side)
      if (h.style === 'mobile') return;   // base plate, barrel, chrome rod, saddle, cross-beam (twin stands)
      var x = sh.at(h.s) * MM, tr = HK.tubeR * MM, rr = HK.rodR * MM, Hh = h.heightM * MM, tt = h.tubeTopM * MM, rt = Hh - 16;
      E.poly([[x - HK.plate * MM, 0], [x + HK.plate * MM, 0], [x + HK.plate * MM, 12], [x - HK.plate * MM, 12]], true, 'HYD');
      E.poly([[x - tr, 12], [x + tr, 12], [x + tr, tt], [x - tr, tt]], true, 'HYD');
      E.poly([[x - rr, tt], [x + rr, tt], [x + rr, rt], [x - rr, rt]], true, 'HYD');
      E.poly([[x - 70, rt], [x + 70, rt], [x + 70, Hh], [x - 70, Hh]], true, 'HYD');
      E.poly([[x - 50, Hh], [x + 50, Hh], [x + 50, Hh + 30], [x - 50, Hh + 30]], true, 'HYD_IND');
      var slT = h.sleeveTopM * MM, sl = HK.sleeve * MM, cr = HK.colR * MM; E.poly([[x - sl, 12], [x + sl, 12], [x + sl, slT], [x - sl, slT]], true, 'HYD_IND'); E.poly([[x - cr, slT - 120], [x + cr, slT - 120], [x + cr, Hh - 16], [x - cr, Hh - 16]], true, 'HYD_IND');   // guide pillar (behind the cylinder)
      if (h.rodM > 0.1) E.poly([[x - rr - 16, tt + 12], [x + rr + 16, tt + 12], [x + rr + 16, tt + 30], [x - rr - 16, tt + 30]], true, 'HYD');   // safety lock collar
      E.dim([x + tr + 60, 0], [x + tr + 60, Hh], -150 - 110 * (i % 2), h.id + ' height ' + Math.round(Hh) + ' mm', 'calc');
      if (h.rodM > 0.02) E.dim([x - tr - 60, tt], [x - tr - 60, tt + h.rodM * MM], 150, h.id + ' rod out ' + Math.round(h.rodM * MM) + ' mm', 'ind');
      E.text([x, Hh + 70], h.id, 0, 'HYD', { rel: true, mid: true });
    });
    (sc.hydMobile || []).forEach(function (m, i) {   // mobile castor lift stand (side): frame, castors, lift column and the calculated height
      var sg = m.lowStart ? 1 : -1, x0 = sh.at(m.sLow) * MM, X = function (a) { return x0 + sg * a * MM; }, cH = m.castorH * MM, zf = m.zf * MM, Hh = m.H * MM, cx = X(m.colA), sl = m.sleeve * MM;
      E.poly([[X(m.a0), cH], [X(m.a1), cH], [X(m.a1), zf], [X(m.a0), zf]], true, 'HYD');
      [m.a0 + 0.1, m.a1 - 0.1].forEach(function (a) { E.circle([X(a), m.wheelR * MM], m.wheelR * MM, 'HYD'); });
      E.poly([[cx - sl, zf], [cx + sl, zf], [cx + sl, m.sleeveTop * MM], [cx - sl, m.sleeveTop * MM]], true, 'HYD');
      E.poly([[cx - sl + 12, m.sleeveTop * MM - 150], [cx + sl - 12, m.sleeveTop * MM - 150], [cx + sl - 12, Hh], [cx - sl + 12, Hh]], true, 'HYD_IND');
      E.dim([cx + sl + 120, 0], [cx + sl + 120, Hh], -150 - 110 * (i % 2), m.id + ' height ' + Math.round(Hh) + ' mm', 'calc');
      E.text([cx, Hh + 120], m.id + ' mobile stand', 0, 'HYD', { rel: true, mid: true });
    });
    (sc.hydPivots || []).forEach(function (pv) { var x = sh.at(pv.s) * MM; if (pv.mobile) { E.circle([x, pv.z * MM], 14, 'HYD'); E.text([x, pv.z * MM + 60], 'Pivot S' + pv.seg, 0, 'HYD_IND', { rel: true, mid: true }); return; } E.circle([x, pv.z * MM], 14, 'HYD'); E.poly([[x - 40, 0], [x + 40, 0], [x + 40, 10], [x - 40, 10]], true, 'HYD'); E.line([x - 8, 10], [x - 8, pv.z * MM - 14], 'HYD'); E.line([x + 8, 10], [x + 8, pv.z * MM - 14], 'HYD'); E.text([x, pv.z * MM + 60], 'Pivot S' + pv.seg, 0, 'HYD_IND', { rel: true, mid: true }); });
    var R = sc.rollerR * MM; [fS, fE].forEach(function (f, k) { E.circle([(k ? totalH : 0), f.p[2] * MM - 12 - R], R, 'DRIVE_IND'); });
    if (ph && ph.h) { var xs = Math.min(0.15 + ph.a / 2, totalH / MM / 2) * MM, zs = sts[0].p[2] * MM, w = ph.a * MM; E.poly([[xs - w / 2, zs], [xs + w / 2, zs], [xs + w / 2, zs + ph.h * MM], [xs - w / 2, zs + ph.h * MM]], true, 'PRODUCT'); }

    (sc.equip || []).forEach(function (e, i) {
      var x = sh.at(Math.max(0, Math.min(sc.track.length, e.sM))) * MM, zc = (e.beltTopZ + e.mountM) * MM, hl = e.len * MM / 2, hh = e.h * MM / 2;
      E.poly([[x - hl, zc - hh], [x + hl, zc - hh], [x + hl, zc + hh], [x - hl, zc + hh]], true, eqLayer(e));
      E.text([x + 900 * ((i % 3) - 1), zc + hh + 40], eqText(e), 0, eqLayer(e), { rel: true, mid: true });
      var yb = -260 - 330 * (i % 4);   // dimensions below the floor line
      if (e.posEntered && x > 1) E.dim([0, yb], [x, yb], -120, eqText(e) + ' ' + Math.round(x) + ' mm from inlet (horizontal)' + (Math.abs(x - e.sM * MM) > 1 ? ' | route ' + Math.round(e.sM * MM) + ' mm' : ''), 'entered');
      if (e.mountEntered && Math.abs(e.mountM) > 0.02) E.dim([x + hl + 60, e.beltTopZ * MM], [x + hl + 60, zc], 90, eqText(e) + ' ' + (e.mountM >= 0 ? '+' : '') + Math.round(e.mountM * MM) + ' from belt top', 'entered');
    });

    if (sc.truck) (function () {   // loading truck beside the discharge end (side elevation, x = horizontal distance along the route direction)
      var tk = sc.truck, inl = tk.mode === 'inline', z0 = tk.deck * MM, z1 = (tk.deck + tk.wall) * MM, hb = tk.W / 2, Rw = tk.wheelR * MM, xe = totalH, X = function (a) { return xe + a * MM; }, xs0 = inl ? X(tk.a0) : X(-hb), xs1 = inl ? X(tk.a1) : X(hb);
      function Rc(xa, xb, za, zb, layer) { E.poly([[xa, za], [xb, za], [xb, zb], [xa, zb]], true, layer || 'TRUCK'); }
      if (tk.open) Rc(X(tk.a0 - tk.wall), xs0, z0 - 80, z0);   // lowered tail gate
      Rc(xs0, xs1, z0 - 120, z0); Rc(xs0, xs1, z0, z1); Rc(xs0 + 80, xs1 - 80, z0, z1, 'TRUCK_IND');
      if (inl) {
        Rc(X(tk.a1 - 0.08), X(tk.a1), z1, (tk.headTop) * MM); Rc(X(tk.a0 - 0.25), X(tk.cabEnd), z0 - 320, z0 - 120);
        Rc(X(tk.cabA0), X(tk.cabA0 + 1.4), z0 - 120, tk.cabTop * MM); Rc(X(tk.cabA0 + 1.4), X(tk.cabEnd), z0 - 120, z0 + 800);
        Rc(X(tk.cabA0 + 1.4), X(tk.cabA0 + 1.405), z0 + 800, z0 + 1550, 'TRUCK_IND');
        tk.axles.forEach(function (ax) { E.circle([X(ax), Rw], Rw, 'TRUCK'); E.circle([X(ax), Rw], Rw * 0.5, 'TRUCK_IND'); });
      } else {
        Rc(X(-tk.cabW / 2), X(tk.cabW / 2), z1, tk.cabTop * MM, 'TRUCK_IND');   // cab seen end-on behind the body
        [1, -1].forEach(function (sg) { var wx = X(sg * (hb - 0.12)); Rc(wx - tk.tyreW * MM / 2, wx + tk.tyreW * MM / 2, 0, 2 * Rw); });
      }
      var hz = tk.hk * MM, hx = tk.hs * MM; E.poly([[xe - hx, z0], [xe + hx, z0], [xe, z0 + hz]], true, 'TRUCK_IND');
      E.text([(xs0 + xs1) / 2, z1 + 200], 'TRUCK (indicative) - ' + (inl ? 'in line beyond the discharge' : 'across the discharge end, seen end-on'), 0, 'TRUCK', { rel: true, mid: true });
      var nk = tk.ent;
      E.dim([xs0, 0], [xs0, z0], 260, 'Bed height ' + Math.round(z0) + ' mm' + (nk.deck ? '' : ' *'), nk.deck ? 'entered' : 'ind');
      E.dim([xs0, z0], [xs0, z1], 260 + 440, 'Side wall ' + Math.round(z1 - z0) + ' mm' + (nk.wall ? '' : ' *'), nk.wall ? 'entered' : 'ind');
      E.dim([xs0, -300], [xs1, -300], -900, 'Truck body ' + (inl ? 'length ' + Math.round(tk.L * MM) + (nk.L ? '' : ' *') : 'width ' + Math.round(tk.W * MM) + (nk.W ? '' : ' *')) + ' (seen in this view)', (inl ? nk.L : nk.W) ? 'entered' : 'ind');
      if (tk.dropM > 0.05) E.dim([xe, z0], [xe, tk.dischargeZ * MM], -200, 'Drop to truck bed ' + Math.round(tk.dropM * MM) + ' mm', 'calc');
      if (isFinite(tk.wallClearM) && tk.wallClearM > 0.02) E.dim([X(-tk.nearM), tk.refZ * MM], [X(-tk.nearM), tk.refZ * MM + tk.wallClearM * MM], -260, (tk.open ? 'Belt frame to bed / open gate ' : 'Belt frame to wall top ') + Math.round(tk.wallClearM * MM) + ' mm', 'calc');
    })();
    var zmax = Math.max.apply(null, top.map(function (p) { return p[1]; })), dimY = Math.max(zmax, (desc.elevations.topOfProductM || 0) * MM) + 500;
    E.dim([0, 0], [0, fS.p[2] * MM], 320, 'Inlet height ' + mmTxt(fS.p[2]) + (desc.elevations.basis === 'illustrative' ? ' (illustrative)' : ''), desc.elevations.basis === 'illustrative' ? 'ind' : 'entered');
    if (Math.abs(fE.p[2] - fS.p[2]) > 0.02) E.dim([totalH, 0], [totalH, fE.p[2] * MM], -320, 'Discharge height ' + mmTxt(fE.p[2]), 'calc');
    var xa = 0, runs = [];
    details.forEach(function (d, k) {
      var x1 = xa + d.horizontal * MM, za = sts[0].p[2] * MM; var iz = (function () { var s0 = 0; for (var q = 0; q < k; q++) s0 += details[q].length; return [sc.track.at(s0).z * MM, sc.track.at(s0 + d.length).z * MM]; })();
      E.line([xa, iz[0] - fd * MM - 120], [xa, dimY + 100], 'CENTRE');
      if (d.bucket) { E.text([xa, dimY - 150 + 80], 'S' + (k + 1) + ' bucket elevator lift ' + Math.round(d.length * MM) + ' mm (vertical)', 0, 'DIM_ENTERED', { rel: true, mid: true }); xa = x1; return; }
      E.dim([xa, dimY - 150], [x1, dimY - 150], 150 + (k % 2) * 330, 'S' + (k + 1) + ' ' + (d.screw ? 'screw conveyor ' + mmTxt(d.length) + ' | run ' + mmTxt(d.horizontal) + (d.angle ? ' | rise ' + Math.round(Math.abs(d.rise) * MM) + ' | ' + ang(Math.abs(d.angle)) : ' | level') : d.type === 'incline' ? 'incline run ' + mmTxt(d.horizontal) + ' | slope ' + mmTxt(Math.hypot(d.horizontal, d.rise)) + ' | rise ' + Math.round(Math.abs(d.rise) * MM) + ' | ' + ang(Math.abs(d.angle)) : d.spiral ? 'spiral ' + mmTxt(d.length) + ' | rise ' + Math.round(Math.abs(d.rise) * MM) + ' | slope ' + ang(Math.abs(d.slopeDeg)) : d.type + ' ' + mmTxt(d.length)), 'calc');
      xa = x1;
    });
    E.line([xa, 0], [xa, dimY + 100], 'CENTRE');
    E.dim([0, dimY + 900], [totalH, dimY + 900], 150, 'Overall (horizontal) ' + mmTxt(totalH / MM) + ' - belt route length ' + mmTxt(sc.track.length), 'calc');
    M.views.push(E);

    /* ---------- END SECTION (across the belt) ---------- */
    var S = new View('end', 'END VIEW (section across belt)'), zb = fS.p[2] * MM, hwm = hw * MM, tk = thk * MM, gH = sc.guideH * MM;
    S.line([-hwm - 600, 0], [hwm + 600, 0], 'FLOOR');
    S.poly([[-hwm, zb - 12], [hwm, zb - 12], [hwm, zb], [-hwm, zb]], true, 'OUTLINE');
    [1, -1].forEach(function (sg) {
      S.poly([[sg * hwm, zb - fd * MM], [sg * (hwm + tk), zb - fd * MM], [sg * (hwm + tk), zb + 15], [sg * hwm, zb + 15]], true, 'FRAME_IND');
      S.poly([[sg * hwm, zb + 15], [sg * (hwm + 12), zb + 15], [sg * (hwm + 12), zb + 15 + gH], [sg * hwm, zb + 15 + gH]], true, 'GUIDE_IND');
      var lx = sg * (hwm + tk / 2), s = 20; S.poly([[lx - s, 0], [lx + s, 0], [lx + s, zb - fd * MM], [lx - s, zb - fd * MM]], true, 'SUPPORT_IND');
    });
    var topY = zb + 15 + gH, pTop = ph && ph.h ? zb + ph.h * MM : zb;
    if (ph) { var pw = ph.b * MM; if (ph.h) S.poly([[-pw / 2, zb], [pw / 2, zb], [pw / 2, zb + ph.h * MM], [-pw / 2, zb + ph.h * MM]], true, 'PRODUCT'); S.dim([-pw / 2, pTop], [pw / 2, pTop], 90, 'Prod. ' + Math.round(pw) + (ph.h ? ' x ' + Math.round(ph.h * MM) : '') + ' mm', 'entered'); }
    S.dim([-hwm, Math.max(topY, pTop)], [hwm, Math.max(topY, pTop)], 420, wTxt, wKind);
    S.dim([-hwm - tk, 0], [hwm + tk, 0], -300, 'Overall over frame ' + mmTxt(W + 2 * thk) + ' (indicative)', 'ind');
    S.dim([hwm + tk, 0], [hwm + tk, zb], -700, 'Belt top height ' + mmTxt(fS.p[2]), desc.elevations.basis === 'illustrative' ? 'ind' : 'entered');

    (sc.equip || []).forEach(function (e, i) {
      var sgn = eqSign(e), cam = e.side === 'over belt', lat = cam ? 0 : sgn * (hw + thk + 0.02 + e.wid / 2) * MM, zc = zb + e.mountM * MM, hwid = e.wid * MM / 2, hh = e.h * MM / 2;
      S.poly([[lat - hwid, zc - hh], [lat + hwid, zc - hh], [lat + hwid, zc + hh], [lat - hwid, zc + hh]], true, eqLayer(e));
      S.text([lat + 150 * ((i % 3) - 1), zc + hh + 30], 'E' + e.n, 0, eqLayer(e), { rel: true, mid: true });
      if (e.sizeEntered.wid) S.dim([lat - hwid, zc - hh], [lat + hwid, zc - hh], -60 - 60 * (i % 3), 'E' + e.n + ' W ' + Math.round(e.wid * MM), 'entered');
      if (e.sizeEntered.h) S.dim([lat + hwid, zc - hh], [lat + hwid, zc + hh], 60 + 60 * (i % 3), 'E' + e.n + ' H ' + Math.round(e.h * MM), 'entered');
    });
    var h1 = (sc.hyd || []).filter(function (q) { return q.style !== 'mobile'; })[0];
    if (h1) {   // typical section through the first hydraulic stand, drawn beside the end view
      var cx = hwm + tk + 1300 + hwm + tk, bz = h1.beltZ * MM, Hh1 = h1.heightM * MM, tr1 = HK.tubeR * MM, rr1 = HK.rodR * MM, tt1 = h1.tubeTopM * MM, off1 = h1.offM * MM, pl1 = HK.plate * MM;
      S.text([cx, bz + 320], 'SECTION THROUGH STAND ' + h1.id + ' (typical)', 0, 'HYD', { rel: true, mid: true });
      S.line([cx - hwm - 600, 0], [cx + hwm + 1100, 0], 'FLOOR');
      S.poly([[cx - hwm, bz - 12], [cx + hwm, bz - 12], [cx + hwm, bz], [cx - hwm, bz]], true, 'OUTLINE');
      [1, -1].forEach(function (sg) {
        S.poly([[cx + sg * hwm, bz - fd * MM], [cx + sg * (hwm + tk), bz - fd * MM], [cx + sg * (hwm + tk), bz + 15], [cx + sg * hwm, bz + 15]], true, 'FRAME_IND');
        var lx = cx + sg * off1;
        S.poly([[lx - pl1, 0], [lx + pl1, 0], [lx + pl1, 12], [lx - pl1, 12]], true, 'HYD');
        S.poly([[lx - tr1, 12], [lx + tr1, 12], [lx + tr1, tt1], [lx - tr1, tt1]], true, 'HYD');
        S.poly([[lx - rr1, tt1], [lx + rr1, tt1], [lx + rr1, Hh1 - 16], [lx - rr1, Hh1 - 16]], true, 'HYD');
        S.poly([[lx - 55, Hh1 - 16], [lx + 55, Hh1 - 16], [lx + 55, Hh1], [lx - 55, Hh1]], true, 'HYD');
      });
      S.poly([[cx - off1 - HK.guide * MM - 30, Hh1], [cx + off1 + HK.guide * MM + 30, Hh1], [cx + off1 + HK.guide * MM + 30, Hh1 + 30], [cx - off1 - HK.guide * MM - 30, Hh1 + 30]], true, 'HYD_IND');
      [1, -1].forEach(function (sg) { var gx = cx + sg * (off1 + HK.guide * MM), sl = HK.sleeve * MM, cr = HK.colR * MM, slT = h1.sleeveTopM * MM; S.poly([[gx - sl, 12], [gx + sl, 12], [gx + sl, slT], [gx - sl, slT]], true, 'HYD'); S.poly([[gx - cr, slT - 120], [gx + cr, slT - 120], [gx + cr, Hh1 - 16], [gx - cr, Hh1 - 16]], true, 'HYD'); S.poly([[gx - 60, 0], [gx + 60, 0], [gx + 60, 12], [gx - 60, 12]], true, 'HYD'); });   // guide pillars
      S.poly([[cx - off1 + tr1, tt1 * 0.45 - 12], [cx + off1 - tr1, tt1 * 0.45 - 12], [cx + off1 - tr1, tt1 * 0.45 + 12], [cx - off1 + tr1, tt1 * 0.45 + 12]], true, 'HYD_IND');
      S.poly([[cx + off1 + 550 - 90, 0], [cx + off1 + 550 + 90, 0], [cx + off1 + 550 + 90, 200], [cx + off1 + 550 - 90, 200]], true, 'HYD_IND');
      S.text([cx + off1 + 550, 260], 'Pump (indicative)', 0, 'HYD_IND', { rel: true, mid: true });
      S.dim([cx + hwm + tk, 0], [cx + hwm + tk, Hh1], -420, h1.id + ' height ' + Math.round(Hh1) + ' mm', 'calc');
      S.dim([cx - off1, Hh1 + 60], [cx + off1, Hh1 + 60], 120, h1.id + ' cylinder centres ' + Math.round(off1 * 2) + ' mm', 'ind');
    }
    M.views.push(S); if (FV) M.views.push(FV);

    /* ---------- 3-D faces ---------- */
    M.faces = sc.polys.filter(function (q) { return q.tag !== 'prod'; });
    M.notes.push('Frame, guide rails, legs, rollers and motor are INDICATIVE (not Ultraplast engineering data).');
    M.notes.push('Dimensions are drawn as lines and text (not associative AutoCAD DIMENSION objects).');
    return M;
  }

  /* ===================================================== helpers for writers */
  function viewSize(v) { return [v.max[0] - v.min[0], v.max[1] - v.min[1]]; }
  function textSize(v) { var s = viewSize(v); return Math.max(40, Math.round(Math.max(s[0], s[1]) / 95 / 10) * 10); }
  /** Resolve a view into primitives in view units, with text heights. */
  function prims(v, h) {
    var out = [];
    v.ents.forEach(function (e) {
      if (e.t === 'text') out.push({ t: 'text', p: e.p, s: e.s, size: e.rel ? h * (e.layer === 'TITLE' ? 1.3 : 1) : e.size || h, layer: e.layer, rot: e.rot, mid: e.mid, off: e.rel ? [0, h * (e.layer === 'TITLE' ? 2.0 : 0.6)] : null });
      else out.push(e);
    });
    v.dims.forEach(function (d) { expandDim(d, h).forEach(function (p) { out.push(p); }); });
    return out;
  }
  function pad(n) { return n; }

  /* ===================================================== DXF R12 */
  function DXF() { this.o = []; this.layers = {}; }
  DXF.prototype.g = function (c, v) { this.o.push(String(c)); this.o.push(String(v)); };
  function f(n) { return (Math.round(n * 1000) / 1000).toString(); }
  function ascii(s) { return String(s).replace(/°/g, '%%d').replace(/×/g, 'x').replace(/±/g, '%%p').replace(/[^\x20-\x7e]/g, '?'); }
  DXF.prototype.use = function (layer) { this.layers[layer] = 1; return layer; };
  DXF.prototype.line = function (a, b, layer, z0, z1) { this.g(0, 'LINE'); this.g(8, this.use(layer)); this.g(10, f(a[0])); this.g(20, f(a[1])); this.g(30, f(z0 || (a[2] || 0))); this.g(11, f(b[0])); this.g(21, f(b[1])); this.g(31, f(z1 || (b[2] || 0))); };
  DXF.prototype.poly = function (pts, closed, layer) { var me = this; this.g(0, 'POLYLINE'); this.g(8, this.use(layer)); this.g(66, 1); this.g(70, closed ? 1 : 0); this.g(10, 0); this.g(20, 0); this.g(30, 0); pts.forEach(function (p) { me.g(0, 'VERTEX'); me.g(8, layer); me.g(10, f(p[0])); me.g(20, f(p[1])); me.g(30, 0); }); this.g(0, 'SEQEND'); this.g(8, layer); };
  DXF.prototype.poly3 = function (pts, layer) { var me = this; this.g(0, 'POLYLINE'); this.g(8, this.use(layer)); this.g(66, 1); this.g(70, 8); this.g(10, 0); this.g(20, 0); this.g(30, 0); pts.forEach(function (p) { me.g(0, 'VERTEX'); me.g(8, layer); me.g(10, f(p[0])); me.g(20, f(p[1])); me.g(30, f(p[2])); me.g(70, 32); }); this.g(0, 'SEQEND'); this.g(8, layer); };
  DXF.prototype.circle = function (c, r, layer) { this.g(0, 'CIRCLE'); this.g(8, this.use(layer)); this.g(10, f(c[0])); this.g(20, f(c[1])); this.g(30, 0); this.g(40, f(r)); };
  DXF.prototype.text = function (p, s, h, layer, rot, mid) { this.g(0, 'TEXT'); this.g(8, this.use(layer)); this.g(10, f(p[0])); this.g(20, f(p[1])); this.g(30, 0); this.g(40, f(h)); this.g(1, ascii(s)); if (rot) this.g(50, f(rot)); if (mid) { this.g(72, 1); this.g(11, f(p[0])); this.g(21, f(p[1])); this.g(31, 0); } };
  DXF.prototype.solid = function (p, layer) { this.g(0, 'SOLID'); this.g(8, this.use(layer)); this.g(10, f(p[0][0])); this.g(20, f(p[0][1])); this.g(30, 0); this.g(11, f(p[1][0])); this.g(21, f(p[1][1])); this.g(31, 0); this.g(12, f(p[2][0])); this.g(22, f(p[2][1])); this.g(32, 0); this.g(13, f(p[2][0])); this.g(23, f(p[2][1])); this.g(33, 0); };
  DXF.prototype.face = function (q, layer, color) { var p = q.length === 3 ? [q[0], q[1], q[2], q[2]] : q; this.g(0, '3DFACE'); this.g(8, this.use(layer)); if (color) this.g(62, color); for (var i = 0; i < 4; i++) { this.g(10 + i, f(p[i][0])); this.g(20 + i, f(p[i][1])); this.g(30 + i, f(p[i][2])); } };
  DXF.prototype.finish = function (ext, title) {
    var h = [], me = this, names = Object.keys(this.layers);
    function g(c, v) { h.push(String(c)); h.push(String(v)); }
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$EXTMIN'); g(10, f(ext[0][0])); g(20, f(ext[0][1])); g(30, f(ext[0][2] || 0)); g(9, '$EXTMAX'); g(10, f(ext[1][0])); g(20, f(ext[1][1])); g(30, f(ext[1][2] || 0)); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'TABLES');
    g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 3);
    g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
    var sc = Math.max(1, ext[1][0] - ext[0][0]) / 400;
    g(0, 'LTYPE'); g(2, 'DASHED'); g(70, 0); g(3, 'Dashed'); g(72, 65); g(73, 2); g(40, f(12 * sc)); g(49, f(8 * sc)); g(49, f(-4 * sc));
    g(0, 'LTYPE'); g(2, 'CENTER'); g(70, 0); g(3, 'Centre'); g(72, 65); g(73, 4); g(40, f(30 * sc)); g(49, f(18 * sc)); g(49, f(-4 * sc)); g(49, f(4 * sc)); g(49, f(-4 * sc));
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, names.length);
    names.forEach(function (n) { var L = LAYERS[n] || [7, 'CONTINUOUS']; g(0, 'LAYER'); g(2, n); g(70, 0); g(62, L[0]); g(6, L[1]); });
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1); g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, ''); g(0, 'ENDTAB');
    g(0, 'ENDSEC'); g(0, 'SECTION'); g(2, 'ENTITIES');
    return h.join('\n') + '\n' + this.o.join('\n') + '\n0\nENDSEC\n0\nEOF\n';
  };
  function emitPrims(d, list, dx, dy) {
    list.forEach(function (e) {
      function T(p) { return [p[0] + dx, p[1] + dy]; }
      if (e.t === 'line') d.line(T(e.a), T(e.b), e.layer);
      else if (e.t === 'poly') d.poly(e.pts.map(T), e.closed, e.layer);
      else if (e.t === 'circle') d.circle(T(e.c), e.r, e.layer);
      else if (e.t === 'solid') d.solid(e.p.map(T), e.layer);
      else if (e.t === 'text') { var p = T(e.p); if (e.off) p = [p[0] + e.off[0], p[1] + e.off[1]]; d.text(p, e.s, e.size, e.layer, e.rot, e.mid); }
    });
  }
  /** Lay the 2-D views out in model space (full size, mm). Returns the extents used. */
  function layout2D(d, M) {
    var v = M.views, gap = 2500, pl = v[0], sd = v[1], en = v[2], fl = v[3], hP = textSize(pl), hS = textSize(sd), hE = textSize(en);
    var pW = viewSize(pl)[0], pH = viewSize(pl)[1], sW = viewSize(sd)[0], sH = viewSize(sd)[1];
    // plan: lower-left at (0,0). Floor layout: right of the plan, tops aligned. Side + end view: below, tops aligned.
    var topSide = -(pH + gap);
    emitPrims(d, prims(pl, hP), -pl.min[0], -pl.min[1]);
    d.text([0, pH + hP * 3], M.meta.title || 'ULTRAPLAST CONVEYOR - GA DRAWING (indicative, from entered data)', hP * 1.6, 'TITLE');
    d.text([0, pH + hP * 1.2], 'PLAN VIEW  (full size, mm)', hP * 1.1, 'TITLE');
    if (fl) { var hF = textSize(fl), fx = pW + gap; emitPrims(d, prims(fl, hF), fx - fl.min[0], pH - fl.max[1]); d.text([fx, pH + hF * 1.2], 'FLOOR LAYOUT (full size, mm)', hF * 1.1, 'TITLE'); }
    emitPrims(d, prims(sd, hS), -sd.min[0], topSide - sd.max[1]);
    d.text([0, topSide + hS * 1.5], 'SIDE ELEVATION (developed along route, mm)', hS * 1.1, 'TITLE');
    var ex = sW + gap; emitPrims(d, prims(en, hE), ex - en.min[0], topSide - en.max[1]);
    d.text([ex, topSide + hE * 1.5], 'END VIEW (mm)', hE * 1.1, 'TITLE');
    var yb = topSide - sH - 3 * hS;
    ['Entered data = black dimensions, calculated = red, indicative = grey (layers DIM_ENTERED / DIM_CALC / DIM_IND).', 'Layers ending _IND (frame, guides, legs, rollers, motor) are indicative drawing aids, NOT manufacturing details.', 'Dimensions are lines + text, not associative DIMENSION objects. Generated ' + (M.meta.date || '') + ' - for engineering review.'].concat(M.notes.filter(function (n) { return !/INDICATIVE|associative/.test(n); })).forEach(function (t, i) { d.text([0, yb - i * hS * 1.6], t, hS * 0.9, 'TEXT'); });
    var right = Math.max(pW + (fl ? gap + viewSize(fl)[0] : 0), ex + viewSize(en)[0]);
    var nNotes = 3 + M.notes.filter(function (n) { return !/INDICATIVE|associative/.test(n); }).length;
    return { gap: gap, right: right, top: pH + 6 * hP, bottom: yb - nNotes * hS * 1.6, hS: hS, hP: hP };
  }
  /** 2-D DXF: full size, millimetres. Plan at the origin, side elevation below it, end view to the right of the side view. */
  function toDXF2D(M) { var d = new DXF(), L = layout2D(d, M); return d.finish([[-L.gap, L.bottom - 8 * L.hS], [L.right, L.top]]); }

  /* ----- schedules (tables) : equipment placed by the user, and the route segments ----- */
  function mmS(m) { return String(Math.round(m * MM)); }
  function equipSchedule(M) {
    var rows = (M.sc.equip || []).map(function (e) {
      var sz = [e.len, e.wid, e.h].map(mmS).join(' x ') + (e.sizeEntered.len && e.sizeEntered.wid && e.sizeEntered.h ? '' : ' *');
      return ['E' + e.n, e.label, e.name || '-', e.rating || '-', e.side, e.posEntered ? mmS(e.sM) : 'not entered *', (e.mountEntered ? (e.mountM >= 0 ? '+' : '') + mmS(e.mountM) : 'default *'), sz, mmS(e.beltTopZ + e.mountM), e.note || ''];
    });
    return { title: 'EQUIPMENT SCHEDULE (drive motor, sensors, other) - values as entered; * = indicative placeholder, not entered', head: ['Tag', 'Type', 'Name', 'Rating / spec (as entered)', 'Side', 'From inlet (mm, along route)', 'Height above belt top (mm)', 'L x W x H (mm)', 'Centre above floor (mm)', 'Note'], rows: rows };
  }
  function hydSchedule(M) {
    var rows = (M.sc.hyd || []).map(function (h) {
      return [h.id, 'S' + h.seg + (h.decline ? ' decline' : ' incline') + (h.style === 'mobile' ? ' (mobile stand)' : ''), mmS(h.s), mmS(h.heightM) + ' (calc.)', mmS(h.rodM) + ' *', h.strokeMm ? String(Math.round(h.strokeMm)) : 'not entered *', h.rating || 'not entered', String(h.count) + ' per segment', (h.pump === 'electric' ? 'Electric power pack' : 'Hand pump') + ' *'];
    });
    return { title: 'HYDRAULIC STAND SCHEDULE - height calculated from the route; * = placeholder / not entered. Cylinder, pump and capacity are NOT selected or sized by this tool', head: ['Tag', 'Segment', 'From inlet (mm, along route)', 'Stand height to frame (mm)', 'Rod out (mm)', 'Stroke (mm, as entered)', 'Cylinder / capacity (as entered)', 'Stands', 'Pump unit'], rows: rows };
  }
  /** Every component and option drawn, with its size and where the size comes from. Nothing here is selected or sized by the tool. */
  function compSchedule(M) {
    var sc = M.sc, g = sc.geom, inp = M.inp, rows = [], E = 'entered', Cc = 'calculated', I = 'indicative *';
    function add(item, val, basis, note) { rows.push([item, val, basis, note || '']); }
    var wKind = inp.beltWidthMm ? E : Cc;
    add('Belt / chain width', mmS(g.widthM) + ' mm', wKind, wKind === E ? '' : 'Engineering confirms the width');
    add('Frame width (outside)', mmS(2 * (sc.hw + sc.thk)) + ' mm', wKind === E ? Cc : I, 'belt width + frame thickness each side');
    add('Frame depth', mmS(g.frameDepth) + ' mm', I, 'placeholder section');
    if (sc.roller) {
      add('Conveyor type', sc.roller.name + (sc.roller.powered ? '' : ' (unpowered)'), E, 'selected / recommended category; the tool does not size it');
      add('Roller diameter', mmS(sc.roller.diaM) + ' mm', sc.roller.diaEntered ? E : I, sc.roller.diaEntered ? '' : 'grey placeholder - engineering defines');
      add('Roller pitch (centre to centre)', mmS(sc.roller.pitchM) + ' mm', sc.roller.pitchEntered ? E : I, sc.roller.pitchEntered ? '' : 'grey placeholder - engineering defines');
      add('Rollers drawn', sc.roller.count + ' off', I, 'quantity from pitch; curved sections drawn straight');
    } else {
    add('Belt thickness', mmS(sc.thk) + ' mm', I, 'placeholder');
    add('End roller / sprocket diameter', mmS(2 * sc.rollerR) + ' mm', I, 'not sized from pitch / teeth here');
    }
    add('Route length', mmS(g.totalM) + ' mm', Cc, '');
    var legs = sc.legs || [], lz = legs.map(function (l) { return l.zb; });
    if (legs.length) { add('Support legs', legs.length + ' off', I, 'quantity from spacing'); add('Leg spacing', mmS(pos(inp.legSpacingMm) ? inp.legSpacingMm / 1000 : 1.5) + ' mm', pos(inp.legSpacingMm) ? E : I, ''); add('Leg height range (floor to frame)', mmS(Math.min.apply(null, lz)) + ' - ' + mmS(Math.max.apply(null, lz)) + ' mm', Cc, 'from the route heights'); add('Leg section (square)', '40 mm', I, 'placeholder'); }
    else add('Support legs', 'none drawn', I, (sc.hyd && sc.hyd.length) ? 'carried by the hydraulic / mobile stands' : (sc.spirals && sc.spirals.length ? 'carried by the spiral centre column and arms' : ''));
    if (sc.guideOn !== false) { add('Side guide rails', 'ON, both sides', E, 'option ticked or flat route'); add('Guide rail height above belt', mmS(sc.guideH) + ' mm', I, 'placeholder'); add('Guide rail thickness', '12 mm', I, 'placeholder'); add('Guide rail length (each side)', mmS(g.totalM) + ' mm', Cc, 'full route length'); }
    else add('Side guide rails / hand rails', 'NOT ADDED', E, 'option off on an incline, decline, hydraulic or spiral route');
    (sc.bulk || []).forEach(function (b) {
      var tg = (b.kind === 'bucket' ? 'Bucket elevator S' : 'Screw conveyor S') + b.seg + ' ';
      if (b.kind === 'bucket') {
        add(tg + 'lift height', mmS(b.lift) + ' mm', E, ''); add(tg + 'casing width', mmS(b.W) + ' mm', b.ent.W ? E : I, b.ent.W ? '' : 'placeholder'); add(tg + 'casing depth', mmS(b.D) + ' mm', b.ent.D ? E : I, b.ent.D ? '' : 'placeholder');
        add(tg + 'bucket pitch', mmS(b.pitch) + ' mm', b.ent.pitch ? E : I, b.ent.pitch ? '' : 'placeholder'); add(tg + 'boot, head, hopper, chute, chain / belt, buckets, drive', 'drawn', I, 'illustrative only; engineering review required');
      } else {
        add(tg + 'screw length', mmS(b.length) + ' mm', E, b.angle ? 'along the trough' : 'level'); if (b.angle) add(tg + 'angle', Math.round(b.angle * 10) / 10 + ' deg', E, '');
        add(tg + 'screw diameter', mmS(b.dia) + ' mm', b.ent.dia ? E : I, b.ent.dia ? '' : 'placeholder'); add(tg + 'flight pitch', mmS(b.pitch) + ' mm', b.ent.pitch ? E : I, b.ent.pitch ? '' : 'placeholder (= diameter)');
        add(tg + 'trough, shaft, flights, hopper, spout, drive, hangers', 'drawn', I, 'illustrative only; engineering review required'); add(tg + 'support legs', String((b.legs || []).length) + ' off', I, 'placeholder spacing');
      }
    });
    (sc.spirals || []).forEach(function (q) {
      var d = M.inp.path.details[q.seg - 1], tag = 'Spiral S' + q.seg + ' ';
      add(tag + 'centre-line radius', mmS(d.radius) + ' mm', E, ''); add(tag + 'turns', String(Math.round(d.turns * 100) / 100), E, ''); add(tag + 'total rise', mmS(Math.abs(d.rise)) + ' mm', E, d.rise < 0 ? 'descending' : 'rising');
      add(tag + 'pitch per turn', mmS(d.pitch) + ' mm', Cc, ''); add(tag + 'slope on centre line', Math.round(Math.abs(d.slopeDeg) * 10) / 10 + ' deg', Cc, 'needs engineering review');
      add(tag + 'centre-line length', mmS(d.length) + ' mm', Cc, ''); add(tag + 'inner radius of belt', mmS(Math.max(0, d.radius - sc.hw - sc.thk)) + ' mm', wKind === E ? Cc : I, wKind === E ? '' : 'uses the illustrative belt width'); add(tag + 'outer radius of belt', mmS(d.radius + sc.hw + sc.thk) + ' mm', Cc, '');
      add(tag + 'footprint diameter', mmS(2 * (d.radius + sc.hw + sc.thk)) + ' mm', Cc, 'belt + frame only; guards, drive and access extra');
      add(tag + 'centre column diameter', mmS(2 * q.colR) + ' mm', I, 'placeholder'); add(tag + 'centre column height', mmS(q.colTop) + ' mm', I, 'placeholder');
    });
    if (sc.truck) {
      var tk = sc.truck, tg = 'Loading truck ';
      add(tg + 'position', tk.mode === 'inline' ? 'in line, beyond the discharge' : 'across the discharge end', E, 'option ticked in the 3D view');
      add(tg + 'body length', mmS(tk.L) + ' mm', tk.ent.L ? E : I, tk.ent.L ? '' : 'placeholder - enter the real truck'); add(tg + 'body width', mmS(tk.W) + ' mm', tk.ent.W ? E : I, tk.ent.W ? '' : 'placeholder');
      add(tg + 'bed height above floor', mmS(tk.deck) + ' mm', tk.ent.deck ? E : I, tk.ent.deck ? '' : 'placeholder'); add(tg + 'side wall height', mmS(tk.wall) + ' mm', tk.ent.wall ? E : I, tk.ent.wall ? '' : 'placeholder');
      if (tk.mode === 'inline') add(tg + 'belt head overhang over body', mmS(tk.ov) + ' mm', tk.ent.ov ? E : I, tk.ent.ov ? '' : 'placeholder');
      add(tg + 'discharge height', mmS(tk.dischargeZ) + ' mm', Cc, ''); add(tg + 'drop to bed', mmS(tk.dropM) + ' mm', Cc, '');
      if (tk.open) add(tg + 'tail gate', 'open, lowered flat (' + mmS(tk.wall) + ' mm long)', E, 'option ticked in the 3D view');
      add(tg + (tk.open ? 'discharge above bed' : 'discharge above side wall top'), mmS(tk.aboveWallM) + ' mm', Cc, tk.aboveWallM <= 0.02 ? 'ENGINEERING REVIEW: product may not clear the ' + (tk.open ? 'bed' : 'wall') : '');
      add(tg + (tk.open ? 'belt frame to bed / open gate (' : 'belt frame to wall top (') + mmS(tk.nearM) + ' mm back)', mmS(tk.wallClearM) + ' mm', Cc, tk.wallClearM < 0 ? 'ENGINEERING REVIEW: belt may foul the truck' : '');
      add(tg + 'cab, wheels, axles, heap', 'drawn', I, 'illustrative only; no truck selected, no axle load or reach check');
    }
    (sc.hyd || []).length && add('Hydraulic / mobile stands', String(sc.hyd.length) + ' (see stand schedule)', Cc, 'cylinder, pump and capacity not selected');
    (sc.equip || []).length && add('Drive, sensors and other equipment', String(sc.equip.length) + ' (see equipment schedule)', E, 'not selected or sized by this tool');
    (sc.equip || []).length || add('Drive motor', 'not selected', I, 'Engineering review required');
    return { title: 'COMPONENT & OPTION SCHEDULE - what is drawn and where each size comes from; * = indicative placeholder, not entered', head: ['Item', 'Size / value', 'Basis', 'Note'], rows: rows };
  }
  function segSchedule(M) {
    var det = (M.inp.path && M.inp.path.details) || [], rows = det.map(function (d, k) {
      if (d.spiral) return ['S' + (k + 1), 'spiral ' + (d.direction === 'right' ? 'R' : 'L') + ' ' + (Math.round(d.turns * 100) / 100) + ' turns, pitch ' + mmS(d.pitch), mmS(d.length), mmS(d.radius), ang(d.angle) + ' sweep, slope ' + ang(Math.abs(d.slopeDeg)), mmS(d.horizontal), mmS(Math.abs(d.rise))];
      return ['S' + (k + 1), d.bucket ? 'bucket elevator' : d.screw ? 'screw conveyor' : d.type, mmS(d.length), d.type === 'curve' ? mmS(d.radius) : '-', d.type === 'curve' ? ang(d.angle) + ' ' + (d.direction === 'right' ? 'R' : 'L') : (d.type === 'incline' ? ang(Math.abs(d.angle)) : '-'), mmS(d.horizontal), d.type === 'incline' ? mmS(Math.abs(d.rise)) : '-'];
    });
    var e = M.desc.elevations;
    return { title: 'ROUTE SCHEDULE (calculated from entered data)', head: ['Seg', 'Type', 'Length (mm)', 'Radius (mm)', 'Angle', 'Horizontal run (mm)', 'Rise (mm)'], rows: rows, foot: 'Belt width ' + mmS(M.sc.geom.widthM) + ' mm | route length ' + mmS(M.sc.geom.totalM) + ' mm | inlet height ' + mmS(e.inletM) + ' mm | discharge height ' + mmS(e.dischargeM) + ' mm' };
  }
  /** Draw a table with grid lines. x0,y0 = top-left. Returns the y of the bottom. */
  function dxfTable(d, x0, y0, T, h) {
    var cols = T.head.length, w = [], i, j, rowH = h * 2.0, cw = h * 0.72;
    for (j = 0; j < cols; j++) { var m = String(T.head[j]).length; T.rows.forEach(function (r) { m = Math.max(m, String(r[j]).length); }); w.push(Math.min(60, m) * cw + h); }
    var tw = w.reduce(function (a, b) { return a + b; }, 0), y = y0;
    d.text([x0, y + h * 0.6], T.title, h * 1.1, 'TITLE');
    function row(cells, bold) { for (var j2 = 0, x = x0; j2 < cols; j2++) { d.text([x + h * 0.4, y - rowH * 0.68], String(cells[j2] === undefined ? '' : cells[j2]).slice(0, 60), h * (bold ? 0.9 : 0.85), 'TEXT'); x += w[j2]; } y -= rowH; d.line([x0, y, 0], [x0 + tw, y, 0], 'TEXT'); }
    d.line([x0, y, 0], [x0 + tw, y, 0], 'TEXT'); row(T.head, true);
    if (!T.rows.length) { d.text([x0 + h * 0.4, y - rowH * 0.68], 'None entered', h * 0.85, 'TEXT'); y -= rowH; d.line([x0, y, 0], [x0 + tw, y, 0], 'TEXT'); }
    T.rows.forEach(function (r) { row(r, false); });
    for (j = 0, i = x0; j <= cols; j++) { d.line([i, y0, 0], [i, y, 0], 'TEXT'); i += w[j] || 0; }
    if (T.foot) { d.text([x0, y - rowH * 0.9], T.foot, h * 0.9, 'TEXT'); y -= rowH * 1.4; }
    return y;
  }
  /** ONE DXF with everything: all 2-D views, floor layout, schedules, title block and the 3-D model (placed to the right). */
  function toDXFAll(M) {
    var d = new DXF(), L = layout2D(d, M), h = Math.max(40, L.hS), y = L.bottom - 4 * h;
    var mtitle = (M.meta.title || 'Conveyor general arrangement');
    // tables
    var yy = dxfTable(d, 0, y, equipSchedule(M), h); yy = dxfTable(d, 0, yy - 4 * h, segSchedule(M), h); yy = dxfTable(d, 0, yy - 4 * h, compSchedule(M), h); if ((M.sc.hyd || []).length) yy = dxfTable(d, 0, yy - 4 * h, hydSchedule(M), h);
    // title block
    var tb = yy - 5 * h, tx = 0, tw = 90 * h, lines = ['ULTRAPLAST CHAINBELTS PVT. LTD.', mtitle + (M.meta.ref ? '   Ref: ' + M.meta.ref : ''), 'Date ' + (M.meta.date || '') + '    Units: mm    Scale: 1:1 (full size, model space)', 'INDICATIVE drawing - for engineering review, not for manufacture.', 'Contents: plan, floor layout, side elevation, end view, equipment + route schedules, 3-D model (to the right).', 'Dimension colours: black = entered, red = calculated, grey = indicative.'];
    d.line([tx, tb + 2 * h, 0], [tx + tw, tb + 2 * h, 0], 'TITLE'); d.line([tx + tw, tb + 2 * h, 0], [tx + tw, tb - lines.length * h * 1.7, 0], 'TITLE'); d.line([tx + tw, tb - lines.length * h * 1.7, 0], [tx, tb - lines.length * h * 1.7, 0], 'TITLE'); d.line([tx, tb - lines.length * h * 1.7, 0], [tx, tb + 2 * h, 0], 'TITLE');
    lines.forEach(function (t, i) { d.text([tx + h, tb - i * h * 1.7 + h * 0.2], t, i === 0 ? h * 1.2 : h * 0.95, i === 3 ? 'DIM_CALC' : 'TITLE'); });
    var bottom = tb - lines.length * h * 1.7 - 2 * h;
    var PS = null; try { PS = buildPlant(M); } catch (e) { PS = null; }   // plant layout drawing, placed below the title block
    if (PS) { var pv = PS.views[0], ph = textSize(pv), psz = viewSize(pv), py = bottom - 8 * ph - psz[1]; d.text([0, py + psz[1] + 4 * ph], 'PLANT LAYOUT (room, trenches, machines, conveyor flow) - ' + mtitle, ph * 1.4, 'TITLE'); emitPrims(d, prims(pv, ph), -pv.min[0], py - pv.min[1]); bottom = py - 6 * ph; }
    // 3-D model placed to the right of the 2-D layout
    var sc = M.sc, belt = nearestAci(sc.beltRgb), lay = { belt: 'BELT3D', frame: 'FRAME3D_IND', support: 'SUPPORT3D_IND', drive: 'DRIVE3D_IND', floor: 'FLOOR3D', obst: 'OBSTACLE3D', equip: 'EQUIP3D', hyd: 'HYD3D', truck: 'TRUCK3D' };
    var lo = [1e18, 1e18, 1e18], hi = [-1e18, -1e18, -1e18], src = [1e18, 1e18, 1e18];
    sc.polys.forEach(function (q) { if (q.tag === 'prod') return; q.p.forEach(function (p) { for (var i = 0; i < 3; i++) src[i] = Math.min(src[i], p[i] * MM); }); });
    var ox = L.right + 6000 - src[0], oy = L.top - 1000 - (function () { var m = -1e18; sc.polys.forEach(function (q) { if (q.tag !== 'prod') q.p.forEach(function (p) { m = Math.max(m, p[1] * MM); }); }); return m; })();
    function P3(p) { var q = [p[0] * MM + ox, p[1] * MM + oy, p[2] * MM]; for (var i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); } return q; }
    sc.polys.forEach(function (q) { if (q.tag === 'prod') return; if (q.tag === 'floor' && q.n[2] < 0.9) return; d.face(q.p.map(P3), lay[q.tag] || 'MODEL3D', q.tag === 'belt' ? belt : (q.tag === 'equip' || q.tag === 'hyd' || q.tag === 'truck' ? nearestAci(q.c) : 0)); });
    d.poly3(sc.stations.map(function (s) { return P3(s.p); }), 'CENTRE');
    var h3 = Math.max(60, Math.round(Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 120 / 10) * 10);
    sc.dims.forEach(function (m) { var a = P3(m.a), b = P3(m.b); d.line(a, b, DIMLAYER[m.kind] || 'DIM_CALC'); var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], dx = b[0] - a[0], dy = b[1] - a[1], rot = Math.atan2(dy, dx) * 180 / Math.PI; if (rot > 90) rot -= 180; if (rot <= -90) rot += 180; d.g(0, 'TEXT'); d.g(8, d.use(DIMLAYER[m.kind] || 'DIM_CALC')); d.g(10, f(mid[0])); d.g(20, f(mid[1])); d.g(30, f(mid[2])); d.g(40, f(h3)); d.g(1, ascii(m.text)); if (Math.abs(dx) + Math.abs(dy) > 1e-6) d.g(50, f(rot)); });
    sc.tags.forEach(function (t) { if (!/^[EH]\d/.test(t.text)) return; var p = P3(t.p); d.g(0, 'TEXT'); d.g(8, d.use(/^H/.test(t.text) ? 'HYD3D' : 'EQUIP3D')); d.g(10, f(p[0])); d.g(20, f(p[1])); d.g(30, f(p[2])); d.g(40, f(h3)); d.g(1, ascii(t.text)); });
    d.text([lo[0], hi[1] + h3 * 3], '3-D MODEL (full size, mm) - ' + mtitle, h3 * 1.4, 'TITLE');
    return d.finish([[Math.min(-L.gap, lo[0]), Math.min(bottom, lo[1]), Math.min(0, lo[2])], [Math.max(L.right, hi[0]), Math.max(L.top, hi[1]), Math.max(0, hi[2])]]);
  }
  /** 3-D DXF: 3DFACE model (layers by part), centre-line, belt-colour on BELT3D, plus dimension annotations. */
  function toDXF3D(M, opt) {
    opt = opt || {}; var d = new DXF(), sc = M.sc, belt = nearestAci(sc.beltRgb), lay = { belt: 'BELT3D', frame: 'FRAME3D_IND', support: 'SUPPORT3D_IND', drive: 'DRIVE3D_IND', floor: 'FLOOR3D', obst: 'OBSTACLE3D', equip: 'EQUIP3D', hyd: 'HYD3D' };
    var lo = [1e18, 1e18, 1e18], hi = [-1e18, -1e18, -1e18];
    function P(p) { var q = [p[0] * MM, p[1] * MM, p[2] * MM]; for (var i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); } return q; }
    sc.polys.forEach(function (q) { if (q.tag === 'prod') return; if (q.tag === 'floor' && q.n[2] < 0.9) return; d.face(q.p.map(P), lay[q.tag] || 'MODEL3D', q.tag === 'belt' ? belt : (q.tag === 'equip' || q.tag === 'hyd' || q.tag === 'truck' ? nearestAci(q.c) : 0)); });
    d.poly3(sc.stations.map(function (s) { return P(s.p); }), 'CENTRE');
    var h = Math.max(60, Math.round(Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 120 / 10) * 10);
    sc.dims.forEach(function (m) { var a = P(m.a), b = P(m.b); d.line(a, b, DIMLAYER[m.kind] || 'DIM_CALC'); var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], dx = b[0] - a[0], dy = b[1] - a[1], rot = Math.atan2(dy, dx) * 180 / Math.PI; if (rot > 90) rot -= 180; if (rot <= -90) rot += 180; d.g(0, 'TEXT'); d.g(8, d.use(DIMLAYER[m.kind] || 'DIM_CALC')); d.g(10, f(mid[0])); d.g(20, f(mid[1])); d.g(30, f(mid[2])); d.g(40, f(h)); d.g(1, ascii(m.text)); if (Math.abs(dx) + Math.abs(dy) > 1e-6) d.g(50, f(rot)); });
    return d.finish([lo, hi]);
  }

  /* ===================================================== SVG sheet (A3 landscape, mm) */
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  var STD = [1, 2, 2.5, 5, 10, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
  function pickScale(w, h, bw, bh) { var need = Math.max(w / bw, h / bh); for (var i = 0; i < STD.length; i++) if (STD[i] >= need) return STD[i]; return Math.ceil(need); }
  function svgPrims(list, k, ox, oy, minx, maxy) {
    function X(x) { return r1(ox + (x - minx) * k * 1) / 1; } function Y(y) { return r1(oy + (maxy - y) * k); }
    var s = '';
    list.forEach(function (e) {
      var L = LAYERS[e.layer] || LAYERS.TEXT, st = 'stroke="' + L[2] + '" stroke-width="' + L[3] + '" fill="none"' + (L[1] === 'DASHED' ? ' stroke-dasharray="2 1.2"' : L[1] === 'CENTER' ? ' stroke-dasharray="6 1.2 1 1.2"' : '');
      if (e.t === 'line') s += '<line x1="' + X(e.a[0]) + '" y1="' + Y(e.a[1]) + '" x2="' + X(e.b[0]) + '" y2="' + Y(e.b[1]) + '" ' + st + '/>';
      else if (e.t === 'poly') s += '<polyline points="' + e.pts.concat(e.closed ? [e.pts[0]] : []).map(function (p) { return X(p[0]) + ',' + Y(p[1]); }).join(' ') + '" ' + st + '/>';
      else if (e.t === 'circle') s += '<circle cx="' + X(e.c[0]) + '" cy="' + Y(e.c[1]) + '" r="' + r1(e.r * k) + '" ' + st + '/>';
      else if (e.t === 'solid') s += '<polygon points="' + e.p.map(function (p) { return X(p[0]) + ',' + Y(p[1]); }).join(' ') + '" fill="' + L[2] + '"/>';
      else if (e.t === 'text') { var p = e.off ? [e.p[0] + e.off[0], e.p[1] + e.off[1]] : e.p, sz = e.size * k; s += '<text x="' + X(p[0]) + '" y="' + Y(p[1]) + '" font-size="' + r1(sz) + '" font-family="Arial,Helvetica,sans-serif" fill="' + L[2] + '"' + (e.mid ? ' text-anchor="middle"' : '') + (e.rot ? ' transform="rotate(' + (-e.rot) + ' ' + X(p[0]) + ' ' + Y(p[1]) + ')"' : '') + '>' + esc(e.s) + '</text>'; }
    });
    return s;
  }
  function isoFaces(M, azDeg, elDeg) {
    var az = azDeg * Math.PI / 180, el = elDeg * Math.PI / 180, fw = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), -Math.sin(el)];
    var rt = (function () { var c = [fw[1] * 1 - 0, -fw[0], 0], l = Math.hypot(c[0], c[1]) || 1; return [c[0] / l, c[1] / l, 0]; })(), up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
    var light = [-0.4, -0.5, 0.75], ll = Math.hypot(light[0], light[1], light[2]); light = light.map(function (v) { return v / ll; });
    var out = [];
    M.sc.polys.forEach(function (q) { if (q.tag === 'prod') return; if (q.tag === 'floor') return; var nd = q.n[0] * fw[0] + q.n[1] * fw[1] + q.n[2] * fw[2]; if (q.tag !== 'floor' && nd > 0.0001) return;
      var pts = q.p.map(function (p) { return [p[0] * rt[0] + p[1] * rt[1] + p[2] * rt[2], p[0] * up[0] + p[1] * up[1] + p[2] * up[2]]; }), depth = 0; q.p.forEach(function (p) { depth += (p[0] * fw[0] + p[1] * fw[1] + p[2] * fw[2]) / q.p.length; });
      var lam = Math.max(0, q.n[0] * light[0] + q.n[1] * light[1] + q.n[2] * light[2]), sh = 0.55 + 0.45 * lam, rgb = q.c.map(function (c) { return Math.round(Math.min(255, c * sh)); });
      out.push({ pts: pts, depth: q.tag === 'floor' ? 1e9 : depth, rgb: rgb, a: q.a, tag: q.tag }); });
    out.sort(function (a, b) { return b.depth - a.depth; }); return out;
  }
  /** Diagonal DOUBLE-LAYER watermark (company full name + logo) drawn under the sheet content. uid keeps pattern ids unique when two sheets share one file. */
  function wmSvg(W, H, M, uid) {
    var name = String((M.meta && M.meta.company) || 'Ultraplast Chainbelts Private Limited').toUpperCase(), logo = M.meta && M.meta.logoUrl, PW = 330, PH = 42;
    function pat(id, color, op, dx, dy) {
      return '<pattern id="' + id + '" width="' + PW + '" height="' + PH + '" patternUnits="userSpaceOnUse" patternTransform="rotate(-35) translate(' + dx + ' ' + dy + ')"><g opacity="' + op + '" fill="' + color + '">' +
        (logo ? '<image href="' + esc(logo) + '" x="0" y="8" width="26" height="9" preserveAspectRatio="xMinYMid meet"/>' : '') +
        '<text x="' + (logo ? 29 : 0) + '" y="16" font-size="6.2" font-weight="bold" font-family="Arial,Helvetica,sans-serif">' + esc(name) + '</text></g></pattern>';
    }
    return '<defs>' + pat('wm1' + uid, '#444', 0.11, 0, 0) + pat('wm2' + uid, '#c8102e', 0.1, 150, 21) + '</defs><rect width="' + W + '" height="' + H + '" fill="url(#wm1' + uid + ')"/><rect width="' + W + '" height="' + H + '" fill="url(#wm2' + uid + ')"/>';
  }
  function toSVG(M) {
    var W = 420, H = 297, s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + 'mm" height="' + H + 'mm" font-family="Arial,Helvetica,sans-serif"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' + wmSvg(W, H, M, 'a') + '';
    s += '<rect x="8" y="8" width="' + (W - 16) + '" height="' + (H - 16) + '" fill="none" stroke="#000" stroke-width="0.7"/>';
    if (!M.ok) return s + '<text x="20" y="40" font-size="5">' + esc(M.notes[M.notes.length - 1] || 'No drawing data') + '</text></svg>';
    var v = M.views, pl = v[0], sd = v[1], en = v[2];
    var boxes = { plan: [14, 14, 262, 150], side: [14, 168, 262, 116], end: [282, 168, 124, 80], iso: [282, 14, 124, 96], floor: [282, 114, 124, 50] };
    function place(view, box, label) {
      var sz = viewSize(view), ext = Math.max(sz[0], sz[1]) * 0.18, w = sz[0] + ext, h = sz[1] + ext, aw = box[2] - 6, ah = box[3] - 12, n = pickScale(w, h, aw, ah), k = 1 / n, h2 = 2.5 / k;
      var drawn = svgPrims(prims(view, h2), k, box[0] + (aw - sz[0] * k) / 2 + 3, box[1] + 9 + (ah - sz[1] * k) / 2, view.min[0], view.max[1]);
      return '<g><rect x="' + box[0] + '" y="' + box[1] + '" width="' + box[2] + '" height="' + box[3] + '" fill="none" stroke="#999" stroke-width="0.2"/><text x="' + (box[0] + 2) + '" y="' + (box[1] + 5) + '" font-size="3.6" font-weight="bold">' + esc(label) + '  -  SCALE 1:' + n + '</text>' + drawn + '</g>';
    }
    s += place(pl, boxes.plan, 'PLAN VIEW') + place(sd, boxes.side, 'SIDE ELEVATION (developed along route)') + place(en, boxes.end, 'END VIEW') + (v[3] ? place(v[3], boxes.floor, 'FLOOR LAYOUT') : '<text x="286" y="140" font-size="3" fill="#777">Floor size not entered - no floor layout</text>');
    var b = boxes.iso, faces = isoFaces(M, M.sc.axisTheta + 35, 28), lo = [1e18, 1e18], hi = [-1e18, -1e18];
    faces.forEach(function (q) { q.pts.forEach(function (p) { lo[0] = Math.min(lo[0], p[0]); lo[1] = Math.min(lo[1], p[1]); hi[0] = Math.max(hi[0], p[0]); hi[1] = Math.max(hi[1], p[1]); }); });
    var kk = Math.min((b[2] - 8) / (hi[0] - lo[0] || 1), (b[3] - 16) / (hi[1] - lo[1] || 1));
    s += '<g><rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" fill="none" stroke="#999" stroke-width="0.2"/><text x="' + (b[0] + 2) + '" y="' + (b[1] + 5) + '" font-size="3.6" font-weight="bold">3D VIEW (isometric, not to scale)</text>';
    faces.forEach(function (q) { s += '<polygon points="' + q.pts.map(function (p) { return r1(b[0] + 4 + (p[0] - lo[0]) * kk) + ',' + r1(b[1] + 10 + (hi[1] - p[1]) * kk); }).join(' ') + '" fill="rgb(' + q.rgb.join(',') + ')" fill-opacity="' + (q.tag === 'floor' ? 0.5 : q.a) + '" stroke="#333" stroke-width="0.08" stroke-linejoin="round"/>'; });
    s += '</g>';
    // title block
    var tb = [282, 251, 124, 34], m = M.meta, e = M.desc.elevations;
    s += '<rect x="' + tb[0] + '" y="' + tb[1] + '" width="' + tb[2] + '" height="' + tb[3] + '" fill="none" stroke="#000" stroke-width="0.5"/><line x1="282" y1="259" x2="406" y2="259" stroke="#000" stroke-width="0.3"/>';
    s += '<text x="285" y="257" font-size="4.2" font-weight="bold">ULTRAPLAST CHAINBELTS PVT. LTD.</text>';
    [(m.title || 'Conveyor general arrangement') + (m.ref ? '  Ref: ' + m.ref : ''), 'Belt width ' + mmTxt(M.sc.geom.widthM) + ' | route ' + mmTxt(M.sc.geom.totalM) + ' | inlet ' + mmTxt(e.inletM) + ' | discharge ' + mmTxt(e.dischargeM), 'Date ' + (m.date || '') + '  Units: mm  Layout from entered data only', 'INDICATIVE drawing - for engineering review, not for manufacture.', 'Black = entered, red = calculated, grey = indicative.' + ((M.sc.equip || []).length ? ' E1-E' + M.sc.equip.length + ': see sheet 2.' : '')].forEach(function (t, i) { s += '<text x="285" y="' + (263 + i * 4.3) + '" font-size="2.7"' + (i === 3 ? ' fill="#a33" font-weight="bold"' : '') + '>' + esc(t) + '</text>'; });
    return s + '</svg>';
  }


  /** Sheet 2 (A3): equipment schedule, route schedule and notes. Returns SVG text for one sheet, drawn at the given y offset. */
  function sheet2(M, oy) {
    var W = 420, H = 297, s = '<g transform="translate(0,' + oy + ')"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' + wmSvg(W, H, M, oy ? 'c' : 'b') + '<rect x="8" y="8" width="' + (W - 16) + '" height="' + (H - 16) + '" fill="none" stroke="#000" stroke-width="0.7"/>';
    s += '<text x="14" y="20" font-size="6" font-weight="bold">ULTRAPLAST CHAINBELTS PVT. LTD. - SCHEDULES</text><text x="14" y="27" font-size="3.2">' + esc((M.meta.title || 'Conveyor general arrangement') + '   Date ' + (M.meta.date || '')) + '</text>';
    function table(T, y, widths) {
      var x0 = 14, rowH = 6.2, x = x0, i, j;
      s += '<text x="' + x0 + '" y="' + y + '" font-size="3.8" font-weight="bold">' + esc(T.title) + '</text>'; y += 3;
      var tw = widths.reduce(function (a, b) { return a + b; }, 0), rows = [T.head].concat(T.rows.length ? T.rows : [['-', 'None entered']]);
      rows.forEach(function (r, k) {
        s += '<rect x="' + x0 + '" y="' + y + '" width="' + tw + '" height="' + rowH + '" fill="' + (k === 0 ? '#e9ecef' : 'none') + '" stroke="#555" stroke-width="0.2"/>';
        for (j = 0, x = x0; j < r.length; j++) { s += '<text x="' + (x + 1.2) + '" y="' + (y + 4.2) + '" font-size="2.7"' + (k === 0 ? ' font-weight="bold"' : '') + '>' + esc(String(r[j]).slice(0, Math.max(6, Math.floor(widths[j] / 1.55)))) + '</text>'; x += widths[j]; if (j) s += '<line x1="' + (x - widths[j]) + '" y1="' + y + '" x2="' + (x - widths[j]) + '" y2="' + (y + rowH) + '" stroke="#555" stroke-width="0.2"/>'; }
        y += rowH;
      });
      if (T.foot) { s += '<text x="' + x0 + '" y="' + (y + 5) + '" font-size="2.9">' + esc(T.foot) + '</text>'; y += 7; }
      return y + 10;
    }
    var y = table(equipSchedule(M), 38, [12, 32, 24, 52, 16, 44, 42, 38, 36, 70]);
    y = table(segSchedule(M), y, [14, 28, 34, 34, 34, 44, 34]);
    y = table(compSchedule(M), y, [78, 52, 28, 120]);
    if ((M.sc.hyd || []).length) y = table(hydSchedule(M), y, [14, 28, 42, 42, 24, 42, 70, 26, 36]);
    var notes = ['INDICATIVE drawing - for engineering review, not for manufacture.', 'Dimension colours: black = entered, red = calculated, grey = indicative (frame, legs, placeholder sizes marked *).', 'Dimensions in the DXF are lines and text, not associative AutoCAD DIMENSION objects; they were checked against the geometry they describe.', 'Motor, sensor ratings are shown exactly as typed. This tool does not select or size any motor, sensor, belt, chain or structure.'].concat(M.notes.filter(function (n) { return !/INDICATIVE|associative/.test(n); }));
    s += '<text x="14" y="' + y + '" font-size="3.8" font-weight="bold">NOTES</text>';
    notes.forEach(function (t, i) { s += '<text x="14" y="' + (y + 6 + i * 5) + '" font-size="2.9"' + (i === 0 ? ' fill="#a33" font-weight="bold"' : '') + '>' + esc(t) + '</text>'; });
    return s + '</g>';
  }
  function toSVGSheet2(M) { var W = 420, H = 297; return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + 'mm" height="' + H + 'mm" font-family="Arial,Helvetica,sans-serif">' + sheet2(M, 0) + '</svg>'; }
  /** Both sheets in one SVG file (sheet 1 above sheet 2). */
  function toSVGAll(M) {
    var one = toSVG(M); if (!M.ok) return one;
    var inner = one.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 614" width="420mm" height="614mm" font-family="Arial,Helvetica,sans-serif"><g>' + inner + '</g>' + sheet2(M, 317) + '</svg>';
  }

  /* ===================================================== SEPARATE MOBILE LIFT STAND DRAWING
     Plan, side and front view of the castor-base lift stand with every dimension. Sizes the customer did not enter are indicative
     placeholders (grey, marked *). Nothing here selects or sizes a frame, castor, cylinder, pump or motor. */
  function standList(M) { return (M.ok && M.sc.hydMobile) ? M.sc.hydMobile : []; }
  function buildStand(M, idx) {
    var m = standList(M)[idx || 0]; if (!m) return null;
    var sc = M.sc, inp = M.inp, hw = sc.hw, thk = sc.thk, fd = sc.fd, K = MM, ent = m.entered || {};
    var wEntered = inp.widthNote ? inp.widthNote === 'entered width' : pos(inp.beltWidthM), wKind = wEntered ? 'entered' : 'ind';
    var a0 = m.a0 * K, a1 = m.a1 * K, w2 = m.w * K / 2, tb = m.tube * K, tt = tb / 2, cH = m.castorH * K, zf = m.zf * K, R = m.wheelR * K, colA = m.colA * K, sl = m.sleeve * K, ci = sl - 12;
    var sTop = m.sleeveTop * K, tTop = m.tubeTop * K, rTop = m.rodTop * K, H = m.H * K, hh = m.handleH * K, off = m.off * K, Hr = m.horizontal * K, rise = (m.riseM || 0) * K, pz = (m.pivotZ || 0) * K, cl = sl + 75;
    var slope = Hr > 0 ? rise / Hr : 0, uz = function (a) { return (H + 50) + slope * (a - colA); };   // underside of the belt frame (calculated through the lift column point)
    var showRail = sc.guideOn !== false, hA = m.hA * K, hB = m.hB * K, hl = m.hl * K, rail = m.railH * K, rr = (hw + thk + 0.03) * K, pa = m.pa * K, packL = m.electric ? 170 : 130, packW = m.electric ? 110 : 90;
    var rk = function (k) { return k; }, kb = ent.baseL ? 'entered' : 'ind', kw = ent.baseW ? 'entered' : 'ind', kc = ent.castorH ? 'entered' : 'ind';
    var star = function (kind) { return kind === 'entered' ? '' : ' *'; };
    var rect2 = function (v, x0, y0, x1, y1, layer) { v.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true, layer); };
    var rows = [];
    function row(label, val, kind, note) { rows.push([label, String(Math.round(val)), kind === 'entered' ? 'entered' : kind === 'calc' ? 'calculated' : 'indicative *', note || '']); }

    /* ---------- PLAN ---------- */
    var Pn = new View('plan', 'PLAN VIEW');
    rect2(Pn, a0, -w2, a1, w2, 'HYD'); rect2(Pn, a0 + tb, -w2 + tb, a1 - tb, w2 - tb, 'HYD_IND');
    var nx = Math.max(2, Math.round((a1 - a0) / 900)); for (var q = 1; q < nx; q++) { var cx0 = a0 + tt + (a1 - a0 - tb) * q / nx; rect2(Pn, cx0 - tt, -w2 + tb, cx0 + tt, w2 - tb, 'HYD_IND'); }
    [[a0 + 100, 1], [a0 + 100, -1], [a1 - 100, 1], [a1 - 100, -1]].forEach(function (c) { var ly = c[1] * (w2 - 40); rect2(Pn, c[0] - 45, ly - 45, c[0] + 45, ly + 45, 'HYD'); rect2(Pn, c[0] - R, ly - 20, c[0] + R, ly + 20, 'HYD_IND'); });
    Pn.circle([hA, hl], 14, 'HYD'); Pn.circle([hB, hl], 14, 'HYD'); Pn.line([hA, hl], [hB, hl], 'HYD'); Pn.text([(hA + hB) / 2, hl - 90], 'Handle loop', 0, 'HYD_IND', { rel: true, mid: true });
    [1, -1].forEach(function (sg) { Pn.line([300, sg * rr], [Hr - 300, sg * rr], 'FRAME_IND'); });
    rect2(Pn, pa - packL, -packW, pa + packL, packW, 'HYD_IND'); Pn.text([pa, packW + 60], (m.electric ? 'Power pack + motor (indicative)' : 'Hand pump unit (indicative)'), 0, 'HYD_IND', { rel: true, mid: true });
    rect2(Pn, colA - sl, -sl, colA + sl, sl, 'HYD'); Pn.circle([colA, cl], 36, 'HYD');
    Pn.line([0, -hw * K], [Hr, -hw * K], 'FRAME_IND'); Pn.line([0, hw * K], [Hr, hw * K], 'FRAME_IND'); Pn.line([Hr, -hw * K], [Hr, hw * K], 'FRAME_IND'); Pn.line([0, -hw * K], [0, hw * K], 'FRAME_IND');
    Pn.circle([0, 0], 14, 'HYD'); Pn.text([0, hw * K + 60], 'Pivot (hinge)', 0, 'HYD_IND', { rel: true, mid: true });
    Pn.line([colA, -w2 - 60], [colA, w2 + 60], 'CENTRE'); Pn.text([colA, w2 + 110], 'Lift column', 0, 'HYD', { rel: true, mid: true });
    Pn.text([(a0 + a1) / 2, w2 + 300], m.id + ' MOBILE LIFT STAND - PLAN', 0, 'TITLE', { rel: true, mid: true });
    Pn.dim([a0, -w2], [a1, -w2], -200, 'Lift stand base length ' + Math.round(a1 - a0) + ' mm' + star(kb), kb);
    Pn.dim([a1, -w2], [a1, w2], -200, 'Lift stand base width ' + Math.round(2 * w2) + ' mm' + star(kw), kw);
    Pn.dim([0, -w2], [colA, -w2], -460, 'Pivot to lift column ' + Math.round(colA) + ' mm', 'calc');
    Pn.dim([a0, -w2], [0, -w2], -460, 'Frame behind pivot ' + Math.round(-a0) + ' mm *', 'ind');
    Pn.dim([0, -hw * K], [0, hw * K], 200, 'Belt width ' + Math.round(2 * hw * K) + ' mm' + (wEntered ? '' : ' (not entered)'), wKind);

    /* ---------- SIDE ---------- */
    var Sd = new View('side', 'SIDE VIEW');
    Sd.line([a0 - 300, 0], [Math.max(a1, Hr) + 300, 0], 'FLOOR');
    rect2(Sd, a0, cH, a1, zf, 'HYD'); rect2(Sd, a0, cH, a1, cH + 2, 'HYD_IND');
    [a0 + 100, a1 - 100].forEach(function (a) { Sd.circle([a, R], R, 'HYD'); Sd.circle([a, R], 12, 'HYD_IND'); rect2(Sd, a - 45, cH - 12, a + 45, cH, 'HYD_IND'); Sd.line([a - 20, R], [a - 20, cH - 12], 'HYD_IND'); Sd.line([a + 20, R], [a + 20, cH - 12], 'HYD_IND'); });
    Sd.line([hA, zf], [hA, zf + hh], 'HYD'); Sd.line([hB, zf], [hB, zf + hh], 'HYD'); Sd.line([hA, zf + hh], [hB, zf + hh], 'HYD');
    if (showRail) { Sd.line([300, uz(300) + fd * K + rail], [Hr - 300, uz(Hr - 300) + fd * K + rail], 'FRAME_IND'); Sd.line([300, uz(300) + fd * K], [300, uz(300) + fd * K + rail], 'FRAME_IND'); Sd.line([Hr - 300, uz(Hr - 300) + fd * K], [Hr - 300, uz(Hr - 300) + fd * K + rail], 'FRAME_IND'); }
    rect2(Sd, pa - packL, zf, pa + packL, zf + 200, 'HYD_IND');
    rect2(Sd, colA - sl, zf, colA + sl, sTop, 'HYD'); rect2(Sd, colA - ci, sTop - 150, colA + ci, H - 16, 'HYD_IND'); rect2(Sd, colA - 60, H - 16, colA + 60, H + 40, 'HYD');
    rect2(Sd, colA - 36, zf, colA + 36, tTop, 'HYD_IND'); Sd.line([colA - 20, tTop], [colA - 20, rTop], 'HYD_IND'); Sd.line([colA + 20, tTop], [colA + 20, rTop], 'HYD_IND');
    Sd.poly([[0, uz(0)], [Hr, uz(Hr)], [Hr, uz(Hr) + fd * K], [0, uz(0) + fd * K]], true, 'FRAME_IND');
    if (pz > 0) { Sd.circle([0, pz], 14, 'HYD'); Sd.line([0, zf], [0, pz - 14], 'HYD_IND'); }
    Sd.text([colA, H + 160], 'Lift column', 0, 'HYD', { rel: true, mid: true }); Sd.text([0, pz + 120], 'Pivot', 0, 'HYD_IND', { rel: true, mid: true });
    Sd.text([(hA + hB) / 2, zf + hh + 80], 'Handle loop', 0, 'HYD_IND', { rel: true });
    Sd.text([(a0 + a1) / 2, uz(Hr) + fd * K + 300], m.id + ' MOBILE LIFT STAND - SIDE VIEW (low end of the belt on the left)', 0, 'TITLE', { rel: true, mid: true });
    Sd.dim([a0, 0], [a1, 0], -200, 'Lift stand base length ' + Math.round(a1 - a0) + ' mm' + star(kb), kb);
    Sd.dim([0, 0], [colA, 0], -380, 'Pivot to lift column ' + Math.round(colA) + ' mm', 'calc');
    Sd.dim([0, 0], [Hr, 0], -560, 'Horizontal run of the belt ' + Math.round(Hr) + ' mm', 'calc');
    Sd.dim([colA + sl, 0], [colA + sl, H], -560, m.id + ' height to saddle ' + Math.round(H) + ' mm', 'calc');
    Sd.dim([a1, 0], [a1, cH], -240, 'Castor height ' + Math.round(cH) + ' mm' + star(kc), kc);
    Sd.dim([colA - sl, zf], [colA - sl, sTop], 200, 'Sleeve height ' + Math.round(sTop - zf) + ' mm *', 'ind');
    if (rTop - tTop > 20) Sd.dim([colA - sl, tTop], [colA - sl, rTop], 520, 'Rod out ' + Math.round(rTop - tTop) + ' mm *', 'ind');
    if (showRail) { Sd.text([Hr / 2, uz(Hr / 2) + fd * K + rail + 90], 'Yellow hand rail (indicative)', 0, 'HYD_IND', { rel: true, mid: true }); }
    if (showRail) { Sd.dim([Hr / 2, uz(Hr / 2) + fd * K], [Hr / 2, uz(Hr / 2) + fd * K + rail], 200, 'Hand rail height ' + Math.round(rail) + ' mm *', 'ind'); }
    Sd.dim([hA, zf], [hA, zf + hh], 200, 'Handle height ' + Math.round(hh) + ' mm *', 'ind');
    if (pz > 0) Sd.dim([0, 0], [0, pz], 200, 'Pivot height ' + Math.round(pz) + ' mm', 'calc');
    if (rise > 0) Sd.dim([Hr, pz], [Hr, pz + rise], -260, 'Rise of the belt ' + Math.round(rise) + ' mm', 'calc');
    if (m.stroke) Sd.dim([colA + sl, H - m.stroke], [colA + sl, H], -240, 'Lift stroke ' + Math.round(m.stroke) + ' mm (entered)', 'entered');

    /* ---------- FRONT ---------- */
    var Fr = new View('front', 'FRONT VIEW');
    Fr.line([-w2 - 300, 0], [w2 + 300, 0], 'FLOOR');
    [1, -1].forEach(function (sg) {
      var ly = sg * (w2 - 40), lo = sg * (w2 - tt);
      rect2(Fr, lo - tt, cH, lo + tt, zf, 'HYD'); rect2(Fr, ly - 20, 0, ly + 20, 2 * R, 'HYD'); rect2(Fr, ly - 45, cH - 12, ly + 45, cH, 'HYD_IND'); Fr.line([ly - 28, 2 * R], [ly - 28, cH - 12], 'HYD_IND'); Fr.line([ly + 28, 2 * R], [ly + 28, cH - 12], 'HYD_IND');
    });
    Fr.line([hl, zf], [hl, zf + hh], 'HYD');
    if (showRail) { [1, -1].forEach(function (sg) { Fr.line([sg * rr, uz(colA) + fd * K], [sg * rr, uz(colA) + fd * K + rail], 'FRAME_IND'); }); Fr.line([-rr, uz(colA) + fd * K + rail], [rr, uz(colA) + fd * K + rail], 'FRAME_IND'); }
    rect2(Fr, -w2 + tb, cH, w2 - tb, zf, 'HYD_IND');
    rect2(Fr, -sl, zf, sl, sTop, 'HYD'); rect2(Fr, -ci, sTop - 150, ci, H - 16, 'HYD_IND');
    rect2(Fr, -off - 40, H - 16, off + 40, H + 40, 'HYD');
    rect2(Fr, cl - 36, zf, cl + 36, tTop, 'HYD_IND'); rect2(Fr, cl - 20, tTop, cl + 20, rTop, 'HYD_IND');
    rect2(Fr, -(hw + thk) * K, uz(colA), (hw + thk) * K, uz(colA) + fd * K, 'FRAME_IND'); Fr.line([-hw * K, uz(colA) + fd * K], [hw * K, uz(colA) + fd * K], 'OUTLINE');
    Fr.text([0, H + 200], 'Belt frame', 0, 'HYD_IND', { rel: true, mid: true });
    Fr.text([0, H + 520], m.id + ' MOBILE LIFT STAND - FRONT VIEW (looking along the belt)', 0, 'TITLE', { rel: true, mid: true });
    Fr.dim([-w2, 0], [w2, 0], -200, 'Lift stand base width ' + Math.round(2 * w2) + ' mm' + star(kw), kw);
    Fr.dim([-(w2 - 40), 0], [w2 - 40, 0], -380, 'Castor centre to centre ' + Math.round(2 * (w2 - 40)) + ' mm *', 'ind');
    Fr.dim([w2 - 40 + 70, 0], [w2 - 40 + 70, 2 * R], -150, 'Wheel dia. ' + Math.round(2 * R) + ' mm *', 'ind');
    Fr.dim([w2, 0], [w2, H], -420, m.id + ' height to saddle ' + Math.round(H) + ' mm', 'calc');
    Fr.dim([-w2, 0], [-w2, cH], 140, 'Castor height ' + Math.round(cH) + ' mm' + star(kc), kc);
    Fr.dim([-(hw + thk) * K, uz(colA) + fd * K + 60], [(hw + thk) * K, uz(colA) + fd * K + 60], 120, 'Belt frame width ' + Math.round(2 * (hw + thk) * K) + ' mm', wKind);

    row('Lift stand base length', a1 - a0, kb); row('Lift stand base width', 2 * w2, kw); row('Castor height (floor to frame)', cH, kc); row('Castor wheel diameter', 2 * R, 'ind'); row('Castor centre to centre (width)', 2 * (w2 - 40), 'ind');
    row('Frame tube section (square)', tb, 'ind'); row('Frame top above floor', zf, kc === 'entered' ? 'calc' : 'ind', 'castor + tube'); row('Frame behind the pivot', -a0, 'ind'); row('Pivot to lift column', colA, 'calc', '60 % of the horizontal run');
    row('Lift column sleeve (square)', 2 * sl, 'ind'); row('Sleeve top above floor', sTop, 'ind'); row('Height floor to saddle (stand height)', H, 'calc', 'from the route'); row('Rod out above the barrel', rTop - tTop, 'ind');
    row('Lift stroke (as entered)', m.stroke || 0, m.stroke ? 'entered' : 'ind', m.stroke ? '' : 'not entered'); row('Handle loop height above frame', hh, 'ind'); if (showRail) row('Yellow hand rail height above belt', rail, 'ind'); row('Horizontal run of the belt', Hr, 'calc'); row('Rise of the belt', rise, 'calc');
    row('Belt width', 2 * hw * K, wKind); row('Belt frame width (outside)', 2 * (hw + thk) * K, wKind);
    var notes = ['INDICATIVE drawing - for engineering review, not for manufacture.', 'Black dimensions = entered, red = calculated, grey (marked *) = indicative placeholder. Nothing here is a product selection.',
      'This tool does not select or size the frame, castors, lift cylinder, pump, motor, column, locking or load capacity. Engineering review required.', 'Cylinder / capacity as entered: ' + (m.rating || 'not entered') + '.  Pump unit: ' + (m.electric ? 'electric power pack' : 'hand pump') + '.'];
    return { id: m.id, seg: m.seg, views: [Pn, Sd, Fr], rows: rows, notes: notes, meta: M.meta, m: m, ok: true };
  }
  function standSchedule(S) { return { title: S.id + ' MOBILE LIFT STAND - DIMENSION TABLE (mm). * = indicative placeholder, not entered', head: ['Dimension', 'mm', 'Source', 'Note'], rows: S.rows, foot: 'Cylinder / capacity (as entered): ' + (S.m.rating || 'not entered') + '. NOT selected or sized by this tool.' }; }
  function toDXFStand(S) {
    var d = new DXF(), v = S.views, gap = 1800, pl = v[0], sd = v[1], fr = v[2], hP = textSize(pl), hS = textSize(sd), hF = textSize(fr), h = Math.max(hP, hS, hF);
    var pW = viewSize(pl)[0], pH = viewSize(pl)[1], sW = viewSize(sd)[0], sH = viewSize(sd)[1], fW = viewSize(fr)[0];
    d.text([0, pH + h * 5], 'ULTRAPLAST CHAINBELTS PVT. LTD. - ' + S.id + ' MOBILE LIFT STAND (separate drawing, full size, mm)', h * 1.6, 'TITLE');
    d.text([0, pH + h * 3], (S.meta && S.meta.title) || 'Conveyor general arrangement', h, 'TEXT');
    emitPrims(d, prims(pl, h), -pl.min[0], -pl.min[1]);
    var topS = -(gap + sH * 0.1); emitPrims(d, prims(sd, h), -sd.min[0], topS - sd.max[1]);
    var fx = Math.max(pW, sW) + gap; emitPrims(d, prims(fr, h), fx - fr.min[0], topS - fr.max[1]);
    var y = topS - sH - gap * 0.8; y = dxfTable(d, 0, y, standSchedule(S), h) - 3 * h;
    S.notes.concat(['Dimensions are lines + text (not associative DIMENSION objects). Generated ' + ((S.meta && S.meta.date) || '') + '.']).forEach(function (t, i) { d.text([0, y - i * h * 1.8], t, h * 0.95, 'TEXT'); });
    return d.finish([[-gap, y - 8 * h], [fx + fW + gap, pH + h * 8]]);
  }
  function toSVGStand(S) {
    var W = 420, H = 297, M = { meta: S.meta || {} };
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + 'mm" height="' + H + 'mm" font-family="Arial,Helvetica,sans-serif"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' + wmSvg(W, H, M, 'st');
    s += '<rect x="8" y="8" width="' + (W - 16) + '" height="' + (H - 16) + '" fill="none" stroke="#000" stroke-width="0.7"/>';
    var v = S.views, boxes = [[14, 14, 262, 92], [14, 110, 262, 122], [282, 14, 124, 118]], STD2 = [10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200];
    function place(view, box, label) {
      var sz = viewSize(view), ext = Math.max(sz[0], sz[1]) * 0.05, w = sz[0] + ext, hgt = sz[1] + ext, aw = box[2] - 6, ah = box[3] - 12, need = Math.max(w / aw, hgt / ah), n = STD2.filter(function (q) { return q >= need; })[0] || Math.ceil(need), k = 1 / n, h2 = 2.4 / k;
      var drawn = svgPrims(prims(view, h2), k, box[0] + (aw - sz[0] * k) / 2 + 3, box[1] + 9 + (ah - sz[1] * k) / 2, view.min[0], view.max[1]);
      return '<g><rect x="' + box[0] + '" y="' + box[1] + '" width="' + box[2] + '" height="' + box[3] + '" fill="none" stroke="#999" stroke-width="0.2"/><text x="' + (box[0] + 2) + '" y="' + (box[1] + 5) + '" font-size="3.6" font-weight="bold">' + esc(label) + '  -  SCALE 1:' + n + '</text>' + drawn + '</g>';
    }
    s += place(v[0], boxes[0], S.id + ' PLAN') + place(v[1], boxes[1], S.id + ' SIDE VIEW') + place(v[2], boxes[2], S.id + ' FRONT VIEW');
    // dimension table
    var x0 = 282, y = 138, T = standSchedule(S), cw = [52, 12, 24, 36];
    s += '<text x="' + x0 + '" y="' + y + '" font-size="3.2" font-weight="bold">' + esc(S.id + ' DIMENSION TABLE (mm)  * = indicative') + '</text>'; y += 2;
    [T.head].concat(T.rows).forEach(function (r, k) {
      s += '<rect x="' + x0 + '" y="' + y + '" width="124" height="4.1" fill="' + (k === 0 ? '#e9ecef' : 'none') + '" stroke="#777" stroke-width="0.15"/>';
      for (var j = 0, x = x0; j < 3; j++) { s += '<text x="' + (x + 1) + '" y="' + (y + 3) + '" font-size="2.5"' + (k === 0 ? ' font-weight="bold"' : '') + '>' + esc(String(r[j]).slice(0, Math.floor(cw[j] / 1.25))) + '</text>'; x += cw[j]; }
      y += 4.1;
    });
    // title block + notes
    s += '<rect x="14" y="236" width="392" height="49" fill="none" stroke="#000" stroke-width="0.5"/><line x1="14" y1="245" x2="406" y2="245" stroke="#000" stroke-width="0.3"/>';
    s += '<text x="17" y="243" font-size="4.6" font-weight="bold">ULTRAPLAST CHAINBELTS PVT. LTD. - ' + esc(S.id) + ' MOBILE LIFT STAND (castor base, lift column)</text>';
    S.notes.concat([((S.meta && S.meta.title) || 'Conveyor general arrangement') + '   Date ' + ((S.meta && S.meta.date) || '') + '   Units: mm']).forEach(function (t, i) { s += '<text x="17" y="' + (250 + i * 5.2) + '" font-size="3"' + (i === 0 ? ' fill="#a33" font-weight="bold"' : '') + '>' + esc(t) + '</text>'; });
    return s + '</svg>';
  }


  /* ===================================================== PLANT LAYOUT DRAWING (factory-floor style)
   * Room outline and name, ceiling / working height, drain trenches and other obstacles from your entries, upstream and
   * downstream machines by name, the conveyor route as a double line with flow arrows, each straight run dimensioned in
   * mm and feet, drive position, and a schedule. Everything is drawn from entered or calculated data; sizes that
   * were not entered are grey placeholders. INDICATIVE - for engineering review, not for manufacture. */
  var FT = 304.8;
  function ftTxt(m) { var f = m * MM / FT; return (Math.round(f * 10) / 10) + ' ft'; }
  function hatch(V, x0, y0, x1, y1, gap, layer) {
    for (var c = x0 + y0 + gap; c < x1 + y1; c += gap) { var lo = Math.max(x0, c - y1), hi = Math.min(x1, c - y0); if (hi - lo > 1) V.line([lo, c - lo], [hi, c - hi], layer); }
  }
  function buildPlant(M) {
    if (!M || !M.ok) return null;
    var sc = M.sc, inp = M.inp, sts = sc.stations, hw = sc.hw, thk = sc.thk, details = (inp.path && inp.path.details) || [], tr = sc.track;
    var V = new View('plant', 'PLANT LAYOUT'), rows = [], notes = [], k;
    function add(item, val, basis, note) { rows.push([item, val, basis, note || '']); }
    var wEntered = inp.widthNote ? inp.widthNote === 'entered width' : pos(inp.beltWidthM);
    var L1 = offsetPts(sts, hw), R1 = offsetPts(sts, -hw), fS = sts[0], fE = sts[sts.length - 1];
    var bx0 = 1e18, by0 = 1e18, bx1 = -1e18, by1 = -1e18; L1.concat(R1).forEach(function (p) { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); });
    var fl = sc.floor, fx = fl ? fl.x1 * MM : 0, fy = fl ? fl.y1 * MM : 0;
    var rx0, ry0, rx1, ry1;
    if (fl) { rx0 = 0; ry0 = 0; rx1 = fx; ry1 = fy; }
    else { rx0 = bx0 - 1800; ry0 = by0 - 1800; rx1 = bx1 + 1800; ry1 = by1 + 1800; }
    var span = Math.max(rx1 - rx0, ry1 - ry0), tH = Math.max(80, Math.round(span / 90 / 10) * 10);
    /* room */
    var ro = Math.max(60, span * 0.006);
    V.poly([[rx0, ry0], [rx1, ry0], [rx1, ry1], [rx0, ry1]], true, fl ? 'FLOOR' : 'FLOOR_IND');
    if (fl) V.poly([[rx0 - ro, ry0 - ro], [rx1 + ro, ry0 - ro], [rx1 + ro, ry1 + ro], [rx0 - ro, ry1 + ro]], true, 'FLOOR');
    var dOff = Math.max(450, span * 0.05);
    if (fl) { V.dim([rx0, ry0], [rx1, ry0], -dOff, 'Room length ' + mmTxt(fl.x1) + ' (' + ftTxt(fl.x1) + ')', 'entered'); V.dim([rx1, ry0], [rx1, ry1], -dOff, 'Room width ' + mmTxt(fl.y1) + ' (' + ftTxt(fl.y1) + ')', 'entered'); add('Room length x width', mmTxt(fl.x1) + ' x ' + mmTxt(fl.y1), 'entered', ftTxt(fl.x1) + ' x ' + ftTxt(fl.y1)); }
    else { notes.push('Room size not entered: a dashed box around the route is drawn instead. It is not a measured room.'); add('Room length x width', 'not entered', 'indicative *', 'dashed box only'); }
    /* room name and ceiling / working height box (below the room) */
    var rn = String(inp.roomName || '').trim(), hasH = pos(inp.workingH), wh = hasH ? inp.workingH : null;
    var bw = Math.max(span * 0.3, 2600), bh = tH * 3.6, bxc = (rx0 + rx1) / 2 - bw / 2, byc = ry0 - ro - dOff * 2.1 - bh;
    V.poly([[bxc, byc], [bxc + bw, byc], [bxc + bw, byc + bh], [bxc, byc + bh]], true, 'TITLE');
    V.text([bxc + bw / 2, byc + bh * 0.58], (rn || String(inp.projectName || 'ROOM / AREA')).toUpperCase(), tH * 1.15, 'TITLE', { mid: true });
    V.text([bxc + bw / 2, byc + bh * 0.16], hasH && wh ? 'CEILING / WORKING HT - ' + (Math.round(wh * 100) / 100) + ' M  (' + Math.round(wh * MM) + ' mm)' : 'CEILING / WORKING HEIGHT NOT ENTERED', tH * 0.8, hasH && wh ? 'DIM_ENTERED' : 'DIM_IND', { mid: true });
    add('Room / area name', rn || '(project name used)', rn ? 'entered' : 'indicative *', '');
    add('Ceiling / working height', hasH && wh ? Math.round(wh * MM) + ' mm (' + (Math.round(wh * MM / FT * 10) / 10) + ' ft)' : 'not entered', hasH && wh ? 'entered' : 'indicative *', 'free height to the lowest ceiling, pipe or beam');
    /* trenches and other obstacles */
    var nT = 0;
    sc.obstacles.forEach(function (b, i) {
      var x0 = b.x * MM, y0 = b.y * MM, x1 = (b.x + b.w) * MM, y1 = (b.y + b.d) * MM, trench = /trench|drain|channel|sump|pit/i.test(b.name), nm = String(b.name).toUpperCase();
      V.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true, trench ? 'TRENCH' : 'OBSTACLE');
      if (trench) {
        nT++; var narrow = Math.min(b.w, b.d) * MM; hatch(V, x0, y0, x1, y1, Math.max(40, narrow / 3), 'TRENCH');
        var horiz = b.w >= b.d, tx = (x0 + x1) / 2, ty = (y0 + y1) / 2;
        V.text([tx, ty], nm + '  ' + Math.round(narrow) + 'mm WIDE', Math.max(40, Math.min(tH, narrow * 0.55)), 'TRENCH', { mid: true, rot: horiz ? 0 : 90 });
        add('Trench: ' + b.name, Math.round(narrow) + ' mm wide x ' + Math.round(Math.max(b.w, b.d) * MM) + ' mm long', 'entered', 'depth / level not entered');
      } else {
        V.text([(x0 + x1) / 2, (y0 + y1) / 2], nm + ' ' + mmTxt(b.w) + ' x ' + mmTxt(b.d), Math.max(40, Math.min(tH, Math.min(b.w, b.d) * MM * 0.18)), 'OBSTACLE', { mid: true });
        add('Obstacle: ' + b.name, mmTxt(b.w) + ' x ' + mmTxt(b.d), 'entered', 'height not entered');
      }
    });
    /* conveyor: double line + centre line */
    var bulkRP = details.filter(function (d) { return d.screw || d.bucket; }).map(function (d) { return [tr.cum[d.p0], tr.cum[d.p1]]; });
    bulkRunsPoly(V, L1, 'OUTLINE', sts, bulkRP); bulkRunsPoly(V, R1, 'OUTLINE', sts, bulkRP); (sc.bulk || []).forEach(function (b) { bulkPlan(V, b, { tH: tH, dims: true }); }); V.line(L1[0], R1[0], 'OUTLINE'); V.line(L1[L1.length - 1], R1[R1.length - 1], 'OUTLINE');
    V.poly(sts.map(function (st) { return [st.p[0] * MM, st.p[1] * MM]; }), false, 'CENTRE');
    add('Conveyor width', mmTxt(2 * hw), wEntered ? 'entered' : 'indicative *', wEntered ? '' : 'width not entered - illustrative');
    /* segments */
    var sS = 0, flowN = 0;
    function arrow(s, size) {
      var p = tr.at(s), q = tr.at(Math.min(s + 0.05, tr.length || s + 0.05)), tx = q.x - p.x, ty = q.y - p.y, l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      var cx = p.x * MM, cy = p.y * MM, nx = -ty, ny = tx;
      V.poly([[cx - tx * size * 1.2 + nx * size * 0.55, cy - ty * size * 1.2 + ny * size * 0.55], [cx + tx * size * 1.2, cy + ty * size * 1.2], [cx - tx * size * 1.2 - nx * size * 0.55, cy - ty * size * 1.2 - ny * size * 0.55]], true, 'FLOW');
      V.line([cx - tx * size * 2.4, cy - ty * size * 2.4], [cx + tx * size * 1.2, cy + ty * size * 1.2], 'FLOW');
    }
    var aS = Math.max(70, tH * 1.1);
    function freeSide(sa, sb, off) {   // put a run's dimension on the side with more free room (away from the other runs)
      var pa = tr.at(sa), pb = tr.at(sb), dx = pb.x - pa.x, dy = pb.y - pa.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, m = tr.at((sa + sb) / 2), best = 1, bd = -1;
      [1, -1].forEach(function (sg) { var cx = m.x * MM + nx * sg * off, cy = m.y * MM + ny * sg * off, md = 1e18; sts.forEach(function (st, i) { var s = tr.cum[i]; if (s >= sa - 1e-6 && s <= sb + 1e-6) return; md = Math.min(md, Math.hypot(st.p[0] * MM - cx, st.p[1] * MM - cy)); }); if (md > bd) { bd = md; best = sg; } });
      return best * off;
    }
    details.forEach(function (d, k) {
      var sE = sS + d.length, qa = tr.at(sS), qb = tr.at(sE), A = [qa.x * MM, qa.y * MM], B = [qb.x * MM, qb.y * MM], label = 'S' + (k + 1) + ' ', mid = (sS + sE) / 2, off = freeSide(sS, sE, hw * MM + 420);
      if (d.bucket) {
        add(label + 'Bucket elevator', 'lift ' + mmTxt(d.length) + ' (' + ftTxt(d.length) + ')', 'entered', 'casing ' + (d.casingW && d.casingD ? mmTxt(d.casingW / 1000) + ' x ' + mmTxt(d.casingD / 1000) : 'size not entered *') + '; custom unit - engineering review');
      } else if (d.screw) {
        V.dim(A, B, off, label + 'Screw conveyor ' + mmTxt(d.length) + ' (' + ftTxt(d.length) + ')' + (d.angle ? ' @ ' + ang(Math.abs(d.angle)) : ''), 'calc');
        add(label + 'Screw conveyor', mmTxt(d.length) + (d.angle ? ' @ ' + ang(Math.abs(d.angle)) : ', level'), 'entered', 'diameter ' + (d.unitDia ? mmTxt(d.unitDia / 1000) : 'not entered *') + '; custom unit - engineering review');
      } else if (d.spiral && d.centre) {
        var cs = [d.centre.x * MM, d.centre.y * MM];
        V.circle(cs, d.radius * MM, 'CENTRE'); V.circle(cs, Math.max(0, d.radius - hw - thk) * MM, 'OUTLINE'); V.circle(cs, (d.radius + hw + thk) * MM, 'OUTLINE');
        V.text([cs[0], cs[1] - (d.radius + hw + thk) * MM - tH * 1.6], label + 'Spiral ' + (d.direction === 'right' ? 'R' : 'L') + ' R' + Math.round(d.radius * MM) + ' x ' + (Math.round(d.turns * 100) / 100) + ' turns, rise ' + mmTxt(Math.abs(d.rise)), tH * 0.8, 'DIM_CALC', { mid: true });
        add(label + 'Spiral', 'R ' + mmTxt(d.radius) + ', ' + (Math.round(d.turns * 100) / 100) + ' turns, rise ' + mmTxt(Math.abs(d.rise)), 'entered', 'centre line ' + mmTxt(d.length) + ' (' + ftTxt(d.length) + ')');
      } else if (d.type === 'curve') {
        var sg = d.direction === 'right' ? -1 : 1, cen = [(qa.x + sg * d.radius * -qa.ty) * MM, (qa.y + sg * d.radius * qa.tx) * MM], pm = tr.at(mid);
        V.line(cen, [pm.x * MM, pm.y * MM], 'DIM_CALC'); V.circle(cen, 20, 'DIM_CALC');
        V.text([cen[0], cen[1] - tH * 1.4], label + 'R' + Math.round(d.radius * MM) + ' x ' + ang(d.angle) + ' ' + (d.direction === 'right' ? 'R' : 'L'), tH * 0.75, 'DIM_CALC', { mid: true });
        add(label + 'Curve', 'R ' + mmTxt(d.radius) + ' x ' + ang(d.angle) + ' ' + (d.direction === 'right' ? 'right' : 'left'), 'entered', 'arc ' + mmTxt(d.length) + ' (' + ftTxt(d.length) + ')');
      } else if (d.type === 'incline') {
        V.dim(A, B, off, label + mmTxt(d.horizontal) + ' (' + ftTxt(d.horizontal) + ') run, rise ' + mmTxt(Math.abs(d.rise)), 'calc');
        add(label + (d.rise < 0 ? 'Decline' : 'Incline'), mmTxt(d.horizontal) + ' run, rise ' + mmTxt(Math.abs(d.rise)) + ', ' + ang(Math.abs(d.angle)), 'entered', 'belt length ' + mmTxt(d.length) + ' (' + ftTxt(d.length) + ')');
      } else {
        V.dim(A, B, off, label + mmTxt(d.length) + ' (' + ftTxt(d.length) + ')', 'calc');
        add(label + 'Straight', mmTxt(d.length), 'entered', ftTxt(d.length));
      }
      if (d.type !== 'curve' && !d.spiral && !d.bucket && d.length * MM > aS * 8) { arrow(mid, aS); flowN++; } else if (d.type === 'curve' && d.length * MM > aS * 6) { arrow(mid, aS); flowN++; }
      sS = sE;
    });
    if (!flowN) arrow((tr.length || sS) / 2, aS);
    add('Total route length', mmTxt(sS) + ' (' + ftTxt(sS) + ')', 'calculated', '');
    /* flow labels */
    var t0 = [fS.t ? fS.t[0] : 1, fS.t ? fS.t[1] : 0];
    V.text([fS.p[0] * MM, fS.p[1] * MM - hw * MM - tH * 2.2], 'INLET', tH * 0.8, 'FLOW', { mid: true }); V.text([fE.p[0] * MM, fE.p[1] * MM - hw * MM - tH * 2.2], 'DISCHARGE', tH * 0.8, 'FLOW', { mid: true });
    /* upstream / downstream machines: named boxes at the two ends (size is a grey placeholder) */
    function machine(st, back, name, tag) {
      var p = tr.at(back ? 0 : tr.length || sS), q = tr.at(back ? 0.05 : Math.max(0, (tr.length || sS) - 0.05)), tx = back ? p.x - q.x : p.x - q.x, ty = back ? p.y - q.y : p.y - q.y, l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      var len = Math.max(900, 2 * hw * MM * 1.6), wid = Math.max(900, 2 * hw * MM * 1.8), c = [p.x * MM + tx * (len / 2 + 60), p.y * MM + ty * (len / 2 + 60)], nx = -ty, ny = tx;
      var pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (s) { return [c[0] + tx * s[0] * len / 2 + nx * s[1] * wid / 2, c[1] + ty * s[0] * len / 2 + ny * s[1] * wid / 2]; });
      V.poly(pts, true, 'EQUIP_IND'); V.text([c[0], c[1]], String(name).toUpperCase(), Math.max(50, Math.min(tH, len * 0.11)), 'EQUIP_IND', { mid: true });
      V.text([c[0], c[1] - Math.max(50, tH * 0.8) * 1.4], tag + ' machine (size * indicative)', Math.max(40, tH * 0.55), 'DIM_IND', { mid: true });
    }
    var up = String(inp.upstream || '').trim(), dn = String(inp.downstream || '').trim();
    if (up) { machine(fS, true, up, 'UPSTREAM'); add('Upstream machine', up, 'entered', 'box size is a placeholder'); }
    if (sc.truck) { truckPlan(V, sc.truck, { tH: tH, dims: true }); add('Loading truck', (sc.truck.mode === 'inline' ? 'in line' : 'across') + ', body ' + mmTxt(sc.truck.L) + ' x ' + mmTxt(sc.truck.W) + (sc.truck.ent.L && sc.truck.ent.W ? '' : ' *'), sc.truck.ent.L && sc.truck.ent.W ? 'entered' : 'indicative *', 'discharge ' + mmTxt(sc.truck.dischargeZ) + ', bed ' + mmTxt(sc.truck.deck)); if (dn) add('Downstream machine', dn + ' (replaced by the truck in this drawing)', 'entered', ''); }
    else if (dn) { machine(fE, false, dn, 'DOWNSTREAM'); add('Downstream machine', dn, 'entered', 'box size is a placeholder'); }
    /* drive: entered motors/equipment are listed; otherwise a grey gear-motor placeholder at the discharge end */
    var motors = (sc.equip || []).filter(function (e) { return e.type === 'motor'; });
    if (motors.length) {
      motors.forEach(function (e) { var t2 = norm2([e.t[0], e.t[1]]), l2 = [-t2[1], t2[0]]; V.poly(rect([e.c[0], e.c[1]], t2, l2, -e.len / 2, e.len / 2, -e.wid / 2, e.wid / 2), true, 'EQUIP'); V.text([e.c[0] * MM, e.c[1] * MM + (e.wid / 2 + 0.12) * MM], 'E' + e.n + ' ' + (e.name || e.label), Math.max(40, tH * 0.7), 'EQUIP', { mid: true }); add('Drive motor E' + e.n, (e.name || e.label) + (e.rating ? ', ' + e.rating : ''), 'entered', 'position and size as entered; not selected by this tool'); });
    } else {
      var ep = tr.at(tr.length || sS), ex = ep.x * MM, ey = ep.y * MM, tq = tr.at(Math.max(0, (tr.length || sS) - 0.05)), dx = ep.x - tq.x, dy = ep.y - tq.y, dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      var nx2 = -dy, ny2 = dx, off2 = hw * MM + 120;
      function box(cx, cy, a, b, layer) { V.poly([[cx - dx * a + nx2 * b, cy - dy * a + ny2 * b], [cx + dx * a + nx2 * b, cy + dy * a + ny2 * b], [cx + dx * a - nx2 * b, cy + dy * a - ny2 * b], [cx - dx * a - nx2 * b, cy - dy * a - ny2 * b]], true, layer); }
      box(ex + nx2 * (off2 + 110), ey + ny2 * (off2 + 110), 160, 110, 'DRIVE_IND'); box(ex + nx2 * (off2 + 110 + 260), ey + ny2 * (off2 + 110 + 260), 190, 120, 'DRIVE_IND');
      V.text([ex + nx2 * (off2 + 520), ey + ny2 * (off2 + 520)], 'DRIVE (not selected)', Math.max(40, tH * 0.6), 'DRIVE_IND', { mid: true });
      add('Drive motor and gearbox', 'not selected', 'indicative *', 'Engineering review required; grey placeholder at the discharge end');
    }
    add('Lanes (products side by side)', String(inp.lanes || 1), inp.lanes ? 'entered' : 'indicative *', '');
    var comp = compSchedule(M), legLine = comp.rows.filter(function (r) { return /Side guide|Support legs/.test(r[0]); }); legLine.forEach(function (r) { rows.push([r[0], r[1], r[2], r[3]]); });
    notes.unshift('INDICATIVE drawing - for engineering review, not for manufacture.');
    notes.push('Machine boxes, drive symbol and trench depth / levels are placeholders: only names, sizes and positions you entered are measured. Name a trench obstacle "Drain trench" (or similar) to see it hatched.');
    return { id: 'PLANT', views: [V], rows: rows, notes: notes, meta: M.meta, nTrench: nT, schedule: { title: 'PLANT LAYOUT SCHEDULE - * = indicative placeholder, not entered', head: ['Item', 'Size / value', 'Basis', 'Note'], rows: rows } };
  }
  function toSVGPlant(S) {
    var W = 420, H = 297, M = { meta: S.meta || {} }, v = S.views[0];
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + 'mm" height="' + H + 'mm" font-family="Arial,Helvetica,sans-serif"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' + wmSvg(W, H, M, 'pl');
    s += '<rect x="8" y="8" width="' + (W - 16) + '" height="' + (H - 16) + '" fill="none" stroke="#000" stroke-width="0.7"/>';
    var box = [14, 14, 262, 216], STD2 = [10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500], sz = viewSize(v), ext = Math.max(sz[0], sz[1]) * 0.04, w = sz[0] + ext, hgt = sz[1] + ext, aw = box[2] - 6, ah = box[3] - 12, need = Math.max(w / aw, hgt / ah), n = STD2.filter(function (q) { return q >= need; })[0] || Math.ceil(need), k = 1 / n, h2 = 2.4 / k;
    s += '<g><rect x="' + box[0] + '" y="' + box[1] + '" width="' + box[2] + '" height="' + box[3] + '" fill="none" stroke="#999" stroke-width="0.2"/><text x="' + (box[0] + 2) + '" y="' + (box[1] + 5) + '" font-size="3.6" font-weight="bold">PLANT LAYOUT (plan)  -  SCALE 1:' + n + '  -  flow arrows show the product direction</text>' + svgPrims(prims(v, h2), k, box[0] + (aw - sz[0] * k) / 2 + 3, box[1] + 9 + (ah - sz[1] * k) / 2, v.min[0], v.max[1]) + '</g>';
    var x0 = 282, y = 18, cw = [40, 38, 16, 30]; s += '<text x="' + x0 + '" y="' + y + '" font-size="3.2" font-weight="bold">' + esc(S.schedule.title.slice(0, 70)) + '</text>'; y += 2;
    [S.schedule.head].concat(S.rows).slice(0, 52).forEach(function (r, i) {
      s += '<rect x="' + x0 + '" y="' + y + '" width="124" height="4.1" fill="' + (i === 0 ? '#e9ecef' : 'none') + '" stroke="#777" stroke-width="0.15"/>';
      for (var j = 0, x = x0; j < 4; j++) { s += '<text x="' + (x + 1) + '" y="' + (y + 3) + '" font-size="2.4"' + (i === 0 ? ' font-weight="bold"' : '') + '>' + esc(String(r[j]).slice(0, Math.floor(cw[j] / 1.2))) + '</text>'; x += cw[j]; }
      y += 4.1;
    });
    s += '<rect x="14" y="236" width="392" height="49" fill="none" stroke="#000" stroke-width="0.5"/><line x1="14" y1="245" x2="406" y2="245" stroke="#000" stroke-width="0.3"/>';
    s += '<text x="17" y="243" font-size="4.6" font-weight="bold">ULTRAPLAST CHAINBELTS PVT. LTD. - PLANT LAYOUT (room, trenches, machines, conveyor flow)</text>';
    S.notes.concat([((S.meta && S.meta.title) || 'Conveyor general arrangement') + '   Date ' + ((S.meta && S.meta.date) || '') + '   Units: mm (feet in brackets)   Black = entered, red = calculated, grey * = indicative']).forEach(function (t, i) { s += '<text x="17" y="' + (250 + i * 5.2) + '" font-size="3"' + (i === 0 ? ' fill="#a33" font-weight="bold"' : '') + '>' + esc(t.slice(0, 190)) + '</text>'; });
    return s + '</svg>';
  }
  function toDXFPlant(S) {
    var d = new DXF(), v = S.views[0], h = textSize(v), sz = viewSize(v), gap = 1800;
    d.text([0, sz[1] + h * 5], 'ULTRAPLAST CHAINBELTS PVT. LTD. - PLANT LAYOUT (separate drawing, full size, mm)', h * 1.6, 'TITLE');
    d.text([0, sz[1] + h * 3], (S.meta && S.meta.title) || 'Conveyor general arrangement', h, 'TEXT');
    emitPrims(d, prims(v, h), -v.min[0], -v.min[1]);
    var y = -gap; y = dxfTable(d, 0, y, S.schedule, h) - 3 * h;
    S.notes.concat(['Dimensions are lines + text (not associative DIMENSION objects). Generated ' + ((S.meta && S.meta.date) || '') + '.']).forEach(function (t, i) { d.text([0, y - i * h * 1.8], t, h * 0.95, 'TEXT'); });
    return d.finish([[-gap, y - 8 * h], [sz[0] + gap, sz[1] + h * 8]]);
  }

  return { buildPlant: buildPlant, toSVGPlant: toSVGPlant, toDXFPlant: toDXFPlant, buildStand: buildStand, standList: standList, standSchedule: standSchedule, toDXFStand: toDXFStand, toSVGStand: toSVGStand, build: build, toDXF2D: toDXF2D, toDXF3D: toDXF3D, toDXFAll: toDXFAll, toSVGSheet2: toSVGSheet2, toSVGAll: toSVGAll, equipSchedule: equipSchedule, hydSchedule: hydSchedule, segSchedule: segSchedule, toSVG: toSVG, nearestAci: nearestAci, LAYERS: LAYERS, ascii: ascii };
});
