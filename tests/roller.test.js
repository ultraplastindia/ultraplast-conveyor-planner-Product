'use strict';
var H = require('./helpers'), test = H.test, approx = H.approx, ok = H.ok, eq = H.eq;
var C = require('../calculations.js'), P = require('../products.js'), V = require('../conveyor3d.js');
console.log('roller conveyor drawing + conveyor type cards data');

function scene(raw, roller) {
  var inp = C.normalize(raw), res = C.analyse(inp, P);
  return V.buildScene({ floorL: inp.floorLength, floorW: inp.floorWidth, path: res.path, beltWidthM: 0.5, widthNote: 'entered width', roller: roller, prod: { alongMm: 400, acrossMm: 300, heightMm: 250, pitchMm: 440, lanes: 1 } });
}
var base = { floorLength: '20', floorWidth: '6', layout: 'straight', routeLength: '6', inletHeight: '900', unitSystem: 'metric', categoryPref: 'powered_roller' };

test('typed pitch and diameter: 6 m at 75 mm pitch gives 80 rollers, flagged as entered', function () {
  var s = scene(base, { on: true, powered: true, diaMm: 50, pitchMm: 75 });
  ok(s.roller, 'roller block'); eq(s.roller.count, 80); approx(s.roller.pitchM, 0.075); approx(s.roller.diaM, 0.05); eq(s.roller.placeholder, false);
  ok(s.notes.join(' ').indexOf('as entered') >= 0);
});
test('no size typed: grey placeholders are used and said so (nothing invented as a selection)', function () {
  var s = scene(base, { on: true, powered: true });
  eq(s.roller.placeholder, true); ok(/placeholders/.test(s.notes.join(' ')) && /engineering defines/.test(s.notes.join(' ')));
});
test('roller mode draws no belt slab (no top strips) and no end drum rollers', function () {
  var s = scene(base, { on: true, powered: true, diaMm: 50, pitchMm: 75 });
  eq(s.polys.filter(function (q) { return q.top; }).length, 0); eq(s.polys.filter(function (q) { return q.tag === 'drive'; }).length > 0, true);   // motor box only
});
test('gravity roller: no motor box', function () {
  var s = scene(base, { on: true, powered: false, diaMm: 50, pitchMm: 75 });
  eq(s.motorBox, null); eq(s.roller.powered, false);
});
test('without roller option the belt scene is unchanged (belt top strips, no roller block)', function () {
  var s = scene(base, null); eq(s.roller, null); ok(s.polys.filter(function (q) { return q.top; }).length > 0);
});
test('type-card categories exist in the product catalogue', function () {
  ['food_pu_pvc', 'straight_modular', 'inclined', 'powered_roller', 'thermoplastic_slat', 'gravity_roller', 'powered_curved_roller'].forEach(function (id) { ok(P.categories.some(function (c) { return c.id === id; }), id); });
});
test('roller pitch / diameter are accepted as optional mm fields and never required', function () {
  var inp = C.normalize(Object.assign({}, base, { rollerPitch: '75', rollerDia: '50' })); eq(inp.rollerPitch, 75); eq(inp.rollerDia, 50);
  var res = C.analyse(C.normalize(base), P); ok(res.recommendation.selected.kind === 'roller');
});
process.exit(H.summary() ? 1 : 0);
