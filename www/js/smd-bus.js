// ==========================================================
// SEEMYDRIVER KIDS: the 3D school bus for every Kids map.
//  kind 'bus'      = driving
//  kind 'busstop'  = stopped for a drop-off: STOP arm out, red lights, a kid stepping off
// Load after smd-city3d.js:  <script src="/js/smd-bus.js?v=1"></script>
// Then: SMD3D.vehicleMarker(map, { kind: 'bus', glide: true })
//       SMDBus.setStopped(marker, true/false)   (flashes the red lights too)
// ==========================================================
(function () {
  'use strict';
  var S3 = window.SMD3D;
  if (!S3 || !S3.KINDS) return;

  function busParts(stopped) {
    var P = [];
    var add = function (f, r, l, w, b, t, k) { P.push([f, r, l, w, b, t, k]); };
    // wheels + hubs
    [[3.25, -1.06], [3.25, 1.06], [-2.65, -1.06], [-2.65, 1.06]].forEach(function (p) {
      add(p[0], p[1], .98, .34, 0, .98, 'tire');
      add(p[0], p[1] + Math.sign(p[1]) * .19, .5, .04, .24, .74, 'hub');
    });
    // big yellow body, black skirt, black rub rails
    add(-.7, 0, 8.6, 2.4, .55, 2.72, 'body');
    add(-.7, 0, 8.64, 2.44, .55, .92, 'trim');
    add(-.7, 0, 8.66, 2.46, 1.36, 1.45, 'trim');
    add(-.7, 0, 8.66, 2.46, 1.8, 1.89, 'trim');
    // the long window band with pillars between the windows
    add(-.7, 0, 8.2, 2.47, 1.96, 2.46, 'glass');
    [2.75, 1.68, .61, -.46, -1.53, -2.6, -3.67, -4.6].forEach(function (x) { add(x, 0, .14, 2.49, 1.96, 2.46, 'body'); });
    // rounded-looking roof (two steps)
    add(-.7, 0, 8.5, 2.3, 2.72, 2.84, 'roof');
    add(-.7, 0, 8.2, 2.0, 2.84, 2.9, 'roof');
    // hood, grille, bumpers, windshield
    add(4.25, 0, 1.75, 2.2, .55, 1.62, 'body');
    add(4.25, 0, 1.77, .5, 1.62, 1.66, 'trim');
    add(5.14, 0, .06, 1.25, .72, 1.5, 'trim');
    add(5.24, 0, .3, 2.46, .42, .8, 'trim');
    add(-5.06, 0, .3, 2.46, .42, .8, 'trim');
    add(3.42, 0, .08, 2.24, 1.64, 2.6, 'glass');
    add(-5.02, -.3, .06, 1.1, 1.0, 2.5, 'glass');                 // rear emergency door window
    // lights
    add(5.15, -.86, .05, .3, 1.2, 1.42, 'lamp'); add(5.15, .86, .05, .3, 1.2, 1.42, 'lamp');
    add(-5.05, -.92, .05, .24, 1.0, 1.42, 'tail'); add(-5.05, .92, .05, .24, 1.0, 1.42, 'tail');
    [3.44, -5.03].forEach(function (x) {
      add(x, -.98, .1, .26, 2.58, 2.8, 'red'); add(x, .98, .1, .26, 2.58, 2.8, 'red');
      add(x, -.58, .1, .22, 2.6, 2.8, 'amber'); add(x, .58, .1, .22, 2.6, 2.8, 'amber');
    });
    add(-.7, 0, 3.2, 2.48, 2.0, 2.02, 'trim');                    // thin line under the windows
    if (stopped) {
      // STOP arm out on the driver's side
      add(2.55, -1.38, .08, .14, 1.9, 2.0, 'trim');
      add(2.55, -1.95, .06, .9, 1.5, 2.4, 'stop');
      add(2.55, -1.95, .07, .62, 1.88, 2.02, 'white');
      add(2.55, -1.95, .08, .16, 2.3, 2.4, 'red'); add(2.55, -1.95, .08, .16, 1.5, 1.6, 'red');
      // door open + a kid stepping off on the curb side
      add(2.95, 1.25, .8, .06, .6, 2.4, 'trim');
      add(2.9, 2.05, .3, .32, 0, .62, 'kidpants');
      add(2.9, 2.05, .36, .42, .62, 1.05, 'kidshirt');
      add(2.72, 2.05, .2, .32, .66, 1.0, 'bag');
      add(2.9, 2.05, .28, .28, 1.05, 1.35, 'skin');
      add(2.9, 2.05, .3, .3, 1.3, 1.42, 'hair');
    }
    return P;
  }

  var PAL = {
    body: '#ffc21a', roof: '#ffd24a', trim: '#151515', glass: '#22384a', tire: '#111111', hub: '#d8dde2',
    lamp: '#fff7d6', tail: '#ef4444', red: '#7a1111', amber: '#a86b00', stop: '#e01b24', white: '#ffffff',
    kidpants: '#2f3a56', kidshirt: '#ff7eb6', bag: '#9b6bff', skin: '#c68642', hair: '#2b1a10'
  };
  S3.KINDS.bus = { len: 10.6, wid: 2.6, h: 2.9, kmin: 1.35, parts: busParts(false) };
  S3.KINDS.busstop = { len: 10.6, wid: 2.6, h: 2.9, kmin: 1.35, parts: busParts(true) };
  S3.PALETTES.bus = Object.assign({}, PAL);
  S3.PALETTES.busstop = Object.assign({}, PAL);

  // flip a bus marker between driving and stopped (STOP arm + flashing reds)
  var timers = new WeakMap();
  function setStopped(m, on) {
    if (!m) return;
    var want = on ? 'busstop' : 'bus';
    if (m.kind !== want) { m.kind = want; m.moved = true; }
    var t = timers.get(m);
    if (on && !t) {
      var lit = false;
      t = setInterval(function () { lit = !lit; try { m.setColors({ red: lit ? '#ff2a2a' : '#7a1111', amber: '#a86b00' }); } catch (e) {} }, 450);
      timers.set(m, t);
    } else if (!on && t) {
      clearInterval(t); timers.delete(m);
      try { m.setColors({ red: '#7a1111', amber: '#a86b00' }); } catch (e) {}
    }
  }
  window.SMDBus = { setStopped: setStopped };
})();
