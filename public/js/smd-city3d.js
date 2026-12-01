// ==========================================================
// SEEMYDRIVER 3D CITY LOOK (shared by every map in the app)
//  - same look as the demos: blue glass towers, stone buildings, green grass, sky, sun
//  - gold route line that buildings hide properly
//  - street trees planted along the route
//  - real 3D vehicles (pickup or van) that sit on the street, turn with the road,
//    and disappear behind buildings like real objects
// Works with MapLibre (loaded as "mapboxgl" by the shim in each page).
// ==========================================================
(function () {
'use strict';

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const rad = (d) => d * Math.PI / 180;
const toXY = (p, o) => [(p[0] - o[0]) * Math.cos(rad(o[1])) * 111320, (p[1] - o[1]) * 110574];
const toLL = (q, o) => [o[0] + q[0] / (Math.cos(rad(o[1])) * 111320), o[1] + q[1] / 110574];
const hav = (a, b) => Math.hypot(...toXY(b, a));
function bearing(a, b) { const q = toXY(b, a); return (Math.atan2(q[0], q[1]) * 180 / Math.PI + 360) % 360; }
function offsetLL(p, brg, fwd, right) {
    const th = rad(brg), fx = Math.sin(th), fy = Math.cos(th);
    return toLL([fx * fwd + fy * right, fy * fwd - fx * right], p);
}
function box(p, brg, len, wid) {
    const th = rad(brg), fx = Math.sin(th), fy = Math.cos(th), rx = fy, ry = -fx;
    const c = (f, r) => toLL([fx * f + rx * r, fy * f + ry * r], p);
    return [[c(len / 2, wid / 2), c(len / 2, -wid / 2), c(-len / 2, -wid / 2), c(-len / 2, wid / 2), c(len / 2, wid / 2)]];
}
function poly(p, r, n, rot) {
    const ring = [];
    for (let k = 0; k <= n; k++) { const a = rot + k * Math.PI * 2 / n; ring.push(toLL([Math.cos(a) * r, Math.sin(a) * r], p)); }
    return [ring];
}
const feat = (ring, c, b, h) => ({ type: 'Feature', properties: { c: c, b: b, h: h }, geometry: { type: 'Polygon', coordinates: ring } });
const EXTRUDE = { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 1 };

// ---------- city look ----------
const BLD_SCALE = 1.15;
const BLD_H = ['*', BLD_SCALE, ['coalesce', ['get', 'render_height'], 6]];
const BLD_B = ['*', BLD_SCALE, ['coalesce', ['get', 'render_min_height'], 0]];
const TOWER = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#efe7da', 18, '#e2d5c1', 40, '#d3d9e0', 90, '#9dbad6', 170, '#6893bf', 280, '#41709f'];

function vectorSource(map) {
    try { const s = map.getStyle().sources; return Object.keys(s).find((k) => s[k].type === 'vector') || null; } catch (e) { return null; }
}
function buildingLayers(map) { return map.__smdBLD || []; }

function dressNow(map) {
    if (map.__smdDressed) return;
    let style;
    try { style = map.getStyle(); } catch (e) { return; }
    if (!style || !style.layers) return;
    map.__smdDressed = true;
    const BLD = [];
    const src = vectorSource(map);
    style.layers.forEach((l) => {
        const id = String(l.id).toLowerCase();
        try {
            if (l.type === 'fill-extrusion') {
                BLD.push(l.id);
                map.setPaintProperty(l.id, 'fill-extrusion-color', TOWER);
                map.setPaintProperty(l.id, 'fill-extrusion-height', BLD_H);
                map.setPaintProperty(l.id, 'fill-extrusion-base', BLD_B);
                map.setPaintProperty(l.id, 'fill-extrusion-opacity', 1);
                try { map.setPaintProperty(l.id, 'fill-extrusion-vertical-gradient', true); } catch (e) {}
                map.setLayerZoomRange(l.id, 13, 24);
            } else if (l.type === 'background') {
                map.setPaintProperty(l.id, 'background-color', '#ebe6dc');
            } else if (l.type === 'fill') {
                if (/park|grass|garden|meadow|pitch|golf|recreation|village_green|cemetery/.test(id)) { map.setPaintProperty(l.id, 'fill-color', '#8fd36f'); map.setPaintProperty(l.id, 'fill-opacity', 1); }
                else if (/wood|forest|scrub|landcover/.test(id)) { map.setPaintProperty(l.id, 'fill-color', '#7cc35e'); map.setPaintProperty(l.id, 'fill-opacity', 1); }
                else if (/water/.test(id)) { map.setPaintProperty(l.id, 'fill-color', '#5fb7ea'); }
                else if (/landuse/.test(id)) { map.setPaintProperty(l.id, 'fill-color', '#e4ded2'); }
            }
        } catch (e) {}
    });
    if (!BLD.length && src) {
        try {
            map.addLayer({ id: 'smd3d-buildings', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 13,
                paint: { 'fill-extrusion-color': TOWER, 'fill-extrusion-height': BLD_H, 'fill-extrusion-base': BLD_B, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } });
            BLD.push('smd3d-buildings');
        } catch (e) {}
    }
    map.__smdBLD = BLD;
    try { map.setLight({ anchor: 'map', color: '#fff3df', intensity: 0.42, position: [1.3, 215, 38] }); } catch (e) {}
    try { map.setSky({ 'sky-color': '#6fb3f2', 'horizon-color': '#f4e6cf', 'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.6, 'fog-color': '#e6ecf3', 'fog-ground-blend': 0.75 }); } catch (e) {}
}
function dress(map) {
    if (!map) return;
    const go = () => dressNow(map);
    try { go(); } catch (e) {}
    try { map.on('load', go); map.on('style.load', () => { map.__smdDressed = false; go(); }); } catch (e) {}
}

// ---------- gold route line (under the buildings, so they hide it like real life) ----------
const ROUTE_PARTS = ['-glow', '-casing', '', '-dash'];
function routeLayers(map, sourceId, mainId) {
    dressNow(map);
    const before = buildingLayers(map).find((id) => map.getLayer(id));
    const add = (id, paint, layout) => {
        if (map.getLayer(id)) return;
        try { map.addLayer({ id: id, type: 'line', source: sourceId, layout: Object.assign({ 'line-join': 'round', 'line-cap': 'round' }, layout || {}), paint: paint }, before); } catch (e) {}
    };
    add(mainId + '-glow', { 'line-color': '#fbbf24', 'line-width': 22, 'line-opacity': 0.28, 'line-blur': 7 });
    add(mainId + '-casing', { 'line-color': '#0b0d12', 'line-width': 11 });
    add(mainId, { 'line-color': '#fbbf24', 'line-width': 6.5 });
    add(mainId + '-dash', { 'line-color': '#fff7d6', 'line-width': 1.4, 'line-dasharray': [2, 3] }, { 'line-cap': 'butt' });
}
function removeRoute(map, mainId) {
    ROUTE_PARTS.forEach((s) => { try { if (map.getLayer(mainId + s)) map.removeLayer(mainId + s); } catch (e) {} });
}

// ---------- building footprints (to keep trees out of buildings) ----------
function footprints(map, origin) {
    const src = vectorSource(map), CELL = 60, grid = new Map(), list = [];
    if (!src) return { has: () => false, n: 0 };
    let feats = [];
    try { feats = map.querySourceFeatures(src, { sourceLayer: 'building' }); } catch (e) {}
    feats.forEach((f) => {
        const g = f.geometry, rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : [];
        rings.forEach((ring) => {
            if (!ring || ring.length < 4) return;
            const r = ring.map((c) => toXY(c, origin));
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            r.forEach((q) => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
            if (x1 - x0 > 3000 || y1 - y0 > 3000) return;
            const id = list.length; list.push({ r, x0, y0, x1, y1 });
            for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
                for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
                    const k = gx + ',' + gy; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(id);
                }
        });
    });
    const inRing = (x, y, ring) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; };
    return {
        n: list.length,
        has(ll, pad) {
            const q = toXY(ll, origin), arr = grid.get(Math.floor(q[0] / CELL) + ',' + Math.floor(q[1] / CELL));
            if (!arr) return false;
            const pts = [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]];
            for (const id of arr) { const b = list[id];
                for (const d of pts) { const x = q[0] + d[0], y = q[1] + d[1];
                    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && inRing(x, y, b.r)) return true; } }
            return false;
        }
    };
}

// ---------- street trees along a route ----------
const TIERS = [[.27, .39, .55], [.36, .5, .84], [.47, .63, 1], [.6, .75, .97], [.72, .85, .8], [.83, .94, .55], [.92, 1, .28]];
const LEAF = [['#264f24', '#2f5f2b', '#386f32', '#43803a', '#4f9243', '#5ca34d', '#6cb35a'],
              ['#2a5131', '#336138', '#3d7242', '#48834c', '#559557', '#63a663', '#74b672'],
              ['#33541f', '#3d6425', '#48752c', '#548734', '#61993d', '#6faa48', '#80b958']];
function treeAt(p, rnd, out, shadows) {
    const H = 14 + rnd() * 8, R = H * (0.18 + rnd() * 0.045), pal = LEAF[Math.floor(rnd() * LEAF.length)], rot = rnd() * Math.PI;
    out.push(feat(poly(p, Math.max(0.45, R * 0.1), 8, rot), '#56392a', 0, H * 0.42));
    TIERS.forEach((t, k) => {
        const c = toLL([(rnd() - 0.5) * R * 0.2, (rnd() - 0.5) * R * 0.2], p);
        out.push(feat(poly(c, R * t[2] * (0.94 + rnd() * 0.12), 11, rot + k * 0.37), pal[k], H * t[0], H * t[1]));
    });
    shadows.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: poly(toLL([R * 0.45, R * 0.35], p), R * 0.95, 14, 0) } });
}
// Plants trees along `coords` within `radius` metres of `around` (or the start of the route).
function plantTrees(map, coords, around, radius) {
    if (!map || !coords || coords.length < 2) return;
    dressNow(map);
    radius = radius || 2200;
    const center = around || coords[0];
    const fp = footprints(map, center);
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // walk the route in local metres
    const pts = coords.map((c) => toXY(c, center)), cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    const at = (m) => { m = Math.max(0, Math.min(L, m)); let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= m) lo = mid; else hi = mid; } const s = (cum[hi] - cum[lo]) || 1, t = (m - cum[lo]) / s; return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t]; };
    const head = (m) => { const a = at(m - 3), b = at(m + 3); return Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI; };
    const straight = (m, span) => Math.abs(((head(m - span) - head(m + span) + 540) % 360) - 180) < 10;
    const trees = [], shadows = [];
    let count = 0;
    for (let m = 12; m < L && count < 900; m += 26) {
        const q = at(m);
        if (Math.hypot(q[0], q[1]) > radius) continue;
        if (!straight(m, 9)) continue;
        for (const side of [-12.5, 12.5]) {
            if (rnd() < 0.22) continue;
            const mm = m + rnd() * 8, qq = at(mm), th = rad(head(mm) + 90);
            const p = toLL([qq[0] + Math.sin(th) * side, qq[1] + Math.cos(th) * side], center);
            if (fp.has(p, 1.5)) continue;
            treeAt(p, rnd, trees, shadows); count++;
        }
    }
    const data = { type: 'FeatureCollection', features: trees }, sdata = { type: 'FeatureCollection', features: shadows };
    try {
        if (map.getSource('smd3d-trees')) { map.getSource('smd3d-trees').setData(data); map.getSource('smd3d-tree-shadows').setData(sdata); }
        else {
            const before = buildingLayers(map).find((id) => map.getLayer(id));
            map.addSource('smd3d-tree-shadows', { type: 'geojson', data: sdata });
            map.addLayer({ id: 'smd3d-tree-shadows', type: 'fill', source: 'smd3d-tree-shadows', paint: { 'fill-color': '#1d2a16', 'fill-opacity': 0.22 } }, before);
            map.addSource('smd3d-trees', { type: 'geojson', data: data });
            map.addLayer({ id: 'smd3d-trees', type: 'fill-extrusion', source: 'smd3d-trees', paint: Object.assign({ 'fill-extrusion-vertical-gradient': true }, EXTRUDE) });
        }
    } catch (e) {}
    map.__smdTrees = { center: center, coords: coords, radius: radius, at: Date.now(), retry: fp.n === 0 && ((map.__smdTrees && map.__smdTrees.coords === coords ? map.__smdTrees.tries : 0) || 0) < 3, tries: ((map.__smdTrees && map.__smdTrees.coords === coords ? map.__smdTrees.tries : 0) || 0) + 1 };
    if (map.__smdTrees.retry) { try { map.once('idle', () => { if (map.__smdTrees && map.__smdTrees.retry) plantTrees(map, coords, center, radius); }); } catch (e) {} }
}
// Call often (e.g. every frame): replants once the vehicle has moved far from where trees were planted.
function keepTrees(map, coords, pos) {
    const t = map && map.__smdTrees;
    if (!t || !pos || Date.now() - t.at < (t.retry ? 1500 : 4000)) return;
    if (t.retry || t.coords !== coords || hav(t.center, pos) > t.radius * 0.55) plantTrees(map, coords, pos, t.radius);
}

// ---------- 3D vehicles ----------
// [forward, right, length, width, base, top, colour key] in real metres
const KINDS = {
    pickup: { len: 5.9, h: 2.0, parts: [
        [1.85, -0.86, .82, .32, 0, .82, 'tire'], [1.85, 0.86, .82, .32, 0, .82, 'tire'],
        [-1.7, -0.86, .82, .32, 0, .82, 'tire'], [-1.7, 0.86, .82, .32, 0, .82, 'tire'],
        [1.85, -1.03, .5, .05, .2, .62, 'accent'], [1.85, 1.03, .5, .05, .2, .62, 'accent'],
        [-1.7, -1.03, .5, .05, .2, .62, 'accent'], [-1.7, 1.03, .5, .05, .2, .62, 'accent'],
        [0, 0, 5.7, 1.92, .42, .98, 'body'], [0, 0, 5.72, 1.94, .98, 1.12, 'accent'], [0, 0, 5.73, 1.95, 1.12, 1.15, 'pin'],
        [-1.45, -0.9, 2.6, .12, 1.15, 1.45, 'body'], [-1.45, 0.9, 2.6, .12, 1.15, 1.45, 'body'], [-2.72, 0, .12, 1.92, 1.15, 1.45, 'body'],
        [2.15, 0, 1.4, 1.88, 1.15, 1.32, 'body'], [0.45, 0, 2.2, 1.88, 1.15, 1.35, 'cab'], [0.45, 0, 2.22, 1.9, 1.35, 1.78, 'glass'],
        [0.4, 0, 2.0, 1.84, 1.78, 1.92, 'cab'], [0.4, 0, .35, 1.2, 1.92, 2.0, 'accent'], [2.86, 0, .05, .9, .6, 1.0, 'grille'],
        [2.87, -0.68, .06, .32, .82, .98, 'accent'], [2.87, 0.68, .06, .32, .82, .98, 'accent'],
        [-2.79, -0.82, .06, .2, .8, 1.1, 'tail'], [-2.79, 0.82, .06, .2, .8, 1.1, 'tail']] },
    van: { len: 5.9, h: 2.55, parts: [
        [1.85, -0.88, .74, .3, 0, .74, 'tire'], [1.85, 0.88, .74, .3, 0, .74, 'tire'],
        [-1.75, -0.88, .74, .3, 0, .74, 'tire'], [-1.75, 0.88, .74, .3, 0, .74, 'tire'],
        [1.85, -1.04, .44, .04, .17, .57, 'hub'], [1.85, 1.04, .44, .04, .17, .57, 'hub'],
        [-1.75, -1.04, .44, .04, .17, .57, 'hub'], [-1.75, 1.04, .44, .04, .17, .57, 'hub'],
        [-0.45, 0, 4.6, 1.98, .36, 2.55, 'body'], [-0.45, 0, 4.62, 2.0, 1.05, 1.42, 'accent'],
        [-0.45, 0, 4.63, 2.01, 1.42, 1.5, 'trim'], [-0.45, 0, 4.63, 2.01, .98, 1.05, 'trim'],
        [2.1, 0, .5, 1.94, .36, 1.2, 'body'], [2.1, 0, .52, 1.9, 1.2, 1.98, 'glass'], [2.0, 0, .32, 1.94, 1.98, 2.42, 'body'],
        [2.62, 0, .55, 1.86, .36, 1.05, 'body'], [2.9, 0, .05, 1.1, .42, .92, 'trim'],
        [2.91, -0.72, .05, .3, .78, .95, 'lamp'], [2.91, 0.72, .05, .3, .78, .95, 'lamp'],
        [-2.76, 0, .03, .05, .4, 2.5, 'seam'], [-2.77, -0.86, .05, .18, .9, 1.7, 'tail'], [-2.77, 0.86, .05, .18, .9, 1.7, 'tail'],
        [0.4, 0, .5, 1.2, 2.55, 2.63, 'accent']] }
};
// MONSTER TRUCK: black lifted pickup, gold outline, big monster wheels with gold rims
function monsterParts() {
    const P = [], LIFT = 0.2;
    const tire = (f, r) => {
        const s = Math.sign(r), W = 0.74;
        // big round tire side profile from stacked slabs (1.9 m tall)
        [[1.0, 0, 0.19], [1.55, 0.19, 0.49], [1.88, 0.49, 1.41], [1.55, 1.41, 1.71], [1.0, 1.71, 1.9]].forEach(([l, b, t]) => P.push([f, r, l, W, b, t, 'tire']));
        // chunky tread lugs on the running surface
        [-0.36, 0, 0.36].forEach((o) => P.push([f + o, r, 0.16, W + 0.04, 1.84, 1.94, 'tread']));
        [-1, 1].forEach((d) => P.push([f + d * 0.96, r, 0.08, W + 0.04, 0.62, 1.28, 'tread']));
        // gold rim, dark dish, gold center cap
        const o = r + s * (W / 2 + 0.02);
        P.push([f, o, 0.72, 0.05, 0.5, 1.4, 'rim'], [f, o, 1.06, 0.05, 0.66, 1.24, 'rim']);
        P.push([f, o + s * 0.02, 0.56, 0.05, 0.67, 1.23, 'hub'], [f, o + s * 0.04, 0.24, 0.05, 0.83, 1.07, 'rim']);
    };
    [[1.95, -1.22], [1.95, 1.22], [-1.95, -1.22], [-1.95, 1.22]].forEach(([f, r]) => tire(f, r));
    const B = (f, r, l, w, b, t, k) => P.push([f, r, l, w, b + LIFT, t + LIFT, k]);
    // chassis, axles, gold shocks (the lift kit)
    P.push([0, 0, 5.0, 1.2, 0.8, 1.02, 'frame'], [1.95, 0, 0.26, 2.0, 0.84, 1.06, 'frame'], [-1.95, 0, 0.26, 2.0, 0.84, 1.06, 'frame']);
    [2.35, 1.55, -1.55, -2.35].forEach((f) => [-0.62, 0.62].forEach((r) => P.push([f, r, 0.16, 0.16, 1.0, 1.62, 'accent'])));
    // body with gold outline top + bottom
    B(0, 0, 5.4, 1.96, 1.36, 1.96, 'body'); B(0, 0, 5.43, 1.99, 1.36, 1.44, 'accent'); B(0, 0, 5.45, 2.01, 1.88, 1.97, 'accent');
    // fender flares over the monster wheels
    [1.95, -1.95].forEach((f) => [-1.18, 1.18].forEach((r) => B(f, r, 2.16, 0.62, 1.66, 1.8, 'accent')));
    // hood with gold stripe, grille, headlights, bumpers
    B(2.2, 0, 1.0, 1.92, 1.96, 2.1, 'body'); B(2.2, 0, 1.02, 0.34, 2.1, 2.13, 'accent');
    B(2.73, 0, 0.05, 1.1, 1.46, 1.88, 'grille'); B(2.74, -0.7, 0.06, 0.34, 1.62, 1.84, 'lamp'); B(2.74, 0.7, 0.06, 0.34, 1.62, 1.84, 'lamp');
    B(2.88, 0, 0.32, 2.1, 1.12, 1.38, 'frame'); B(-2.86, 0, 0.3, 2.1, 1.12, 1.36, 'frame');
    // cab: black, blue glass, gold roof edge, light bar
    B(0.6, 0, 1.9, 1.9, 1.96, 2.25, 'body'); B(0.6, 0, 1.92, 1.92, 2.25, 2.7, 'glass');
    B(0.55, 0, 1.86, 1.94, 2.66, 2.72, 'accent'); B(0.55, 0, 1.8, 1.86, 2.72, 2.82, 'body');
    B(1.32, 0, 0.26, 1.7, 2.82, 2.95, 'frame'); B(1.46, 0, 0.04, 1.5, 2.84, 2.93, 'lamp');
    // bed with gold caps
    B(-1.45, 0, 2.4, 1.74, 1.96, 1.99, 'bedliner');
    B(-1.45, -0.92, 2.5, 0.12, 1.96, 2.32, 'body'); B(-1.45, 0.92, 2.5, 0.12, 1.96, 2.32, 'body'); B(-2.68, 0, 0.12, 1.9, 1.96, 2.32, 'body');
    B(-1.45, -0.92, 2.52, 0.15, 2.32, 2.38, 'accent'); B(-1.45, 0.92, 2.52, 0.15, 2.32, 2.38, 'accent'); B(-2.68, 0, 0.15, 1.92, 2.32, 2.38, 'accent');
    B(-2.76, -0.82, 0.05, 0.22, 1.86, 2.26, 'tail'); B(-2.76, 0.82, 0.05, 0.22, 1.86, 2.26, 'tail');
    return P;
}
KINDS.monster = { len: 6.0, wid: 3.2, h: 3.15, kmin: 1.9, parts: monsterParts() };

const PALETTES = {
    monster: { body: '#0b0d12', accent: '#fbbf24', rim: '#fbbf24', glass: '#38bdf8', tire: '#0d0e10', tread: '#26282d', hub: '#111827', frame: '#1f2937', grille: '#111111', lamp: '#fff4c2', tail: '#ef4444', bedliner: '#1a1d24' },
    pickup: { body: '#0b0d12', cab: '#090b10', accent: '#fbbf24', pin: '#ffffff', glass: '#38bdf8', tire: '#030712', grille: '#111827', tail: '#ef4444' },
    van: { body: '#f8fafc', accent: '#fbbf24', trim: '#111111', glass: '#0f172a', tire: '#0b0c0f', hub: '#cbd5e1', lamp: '#fff7c2', seam: '#94a3b8', tail: '#ef4444' }
};

function fleetOf(map) {
    if (map.__smdFleet) return map.__smdFleet;
    const F = map.__smdFleet = { list: new Map(), lastZoom: -1, raf: 0, last: performance.now() };
    const ensureLayers = () => {
        if (map.getSource('smd3d-vehicles')) return true;
        try {
            dressNow(map);
            const before = buildingLayers(map).find((id) => map.getLayer(id));
            const empty = { type: 'FeatureCollection', features: [] };
            if (!map.getSource('smd3d-vehicle-shadows')) map.addSource('smd3d-vehicle-shadows', { type: 'geojson', data: empty });
            if (!map.getLayer('smd3d-vehicle-shadows')) map.addLayer({ id: 'smd3d-vehicle-shadows', type: 'fill', source: 'smd3d-vehicle-shadows', paint: { 'fill-color': '#000', 'fill-opacity': 0.35 } }, before);
            map.addSource('smd3d-vehicles', { type: 'geojson', data: empty });
            if (!map.getLayer('smd3d-vehicles')) map.addLayer({ id: 'smd3d-vehicles', type: 'fill-extrusion', source: 'smd3d-vehicles', paint: EXTRUDE });
            return true;
        } catch (e) { return false; }
    };
    const tick = (now) => {
        F.raf = requestAnimationFrame(tick);
        const dt = Math.min(0.1, (now - F.last) / 1000); F.last = now;
        if (!F.list.size) return;
        // NOTE: don't wait for map.isStyleLoaded() - MapLibre reports false whenever any tile is still
        // loading, which is ALL the time while the drone camera is moving, so the truck never got added.
        if (!map.getSource('smd3d-vehicles')) {
            if (now - (F.tryAt || 0) < 250) return;
            F.tryAt = now;
            if (!ensureLayers()) return;
            F.lastZoom = -1;
            F.list.forEach((v) => { v.moved = true; });
        }
        const z = map.getZoom();
        let dirty = Math.abs(z - F.lastZoom) > 0.04;
        F.list.forEach((v) => { if (v.step(dt)) dirty = true; });
        if (!dirty) return;
        F.lastZoom = z;
        // keep vehicles visible when zoomed out: grow them as the map zooms out
        const zk = Math.pow(2, 16.8 - z);
        const fs = [], sh = [];
        F.list.forEach((v) => {
            if (!v.cur) return;
            const K = KINDS[v.kind], pal = v.pal, km = K.kmin || 2.6;
            const k = Math.min(60, Math.max(km, km * zk));
            K.parts.forEach(([f, r, l, w, b, h, c]) => fs.push(feat(box(offsetLL(v.cur, v.brg, f * k, r * k), v.brg, l * k, w * k), pal[c] || '#333', b * k, h * k)));
            sh.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: box(offsetLL(v.cur, v.brg, -0.3 * k, 0.25 * k), v.brg, K.len * k * 1.04, (K.wid || 2.2) * k) } });
            v.k = k;
        });
        try {
            map.getSource('smd3d-vehicles').setData({ type: 'FeatureCollection', features: fs });
            map.getSource('smd3d-vehicle-shadows').setData({ type: 'FeatureCollection', features: sh });
        } catch (e) {}
        F.list.forEach((v) => v.placeTag());
    };
    F.raf = requestAnimationFrame(tick);
    return F;
}

let vid = 0;
// Drop-in replacement for a map Marker: setLngLat, setRotation, getLngLat, addTo, remove.
// opts: { kind: 'monster' (default) | 'pickup' | 'van', colors: {...}, glide: true (smooth between far-apart GPS updates), tag: Marker }
function vehicleMarker(map, opts) {
    opts = opts || {};
    const F = fleetOf(map);
    const kind = KINDS[opts.kind] ? opts.kind : 'monster';
    const v = {
        id: ++vid, kind: kind, pal: Object.assign({}, PALETTES[kind], opts.colors || {}, (opts.colors && opts.colors.accent && !opts.colors.rim) ? { rim: opts.colors.accent } : {}),
        target: null, cur: null, brg: 0, fixedBrg: null, glide: !!opts.glide, tag: opts.tag || null, k: 2.6, moved: true,
        step(dt) {
            if (!this.target) return false;
            if (!this.cur) { this.cur = this.target.slice(); this.moved = true; }
            const d = hav(this.cur, this.target);
            if (this.glide && d > 0.05 && d < 400) {
                const prev = this.cur, a = 1 - Math.exp(-dt / 0.45);
                this.cur = [prev[0] + (this.target[0] - prev[0]) * a, prev[1] + (this.target[1] - prev[1]) * a];
                if (this.fixedBrg == null && d > 1.2) this.brg = bearing(prev, this.target);
                this.moved = true;
            } else if (d > 0) {
                if (this.fixedBrg == null && d > 1.2 && d < 400) this.brg = bearing(this.cur, this.target);
                this.cur = this.target.slice(); this.moved = true;
            }
            if (this.fixedBrg != null && this.brg !== this.fixedBrg) { this.brg = this.fixedBrg; this.moved = true; }
            const m = this.moved; this.moved = false; return m;
        },
        placeTag() {
            if (!this.tag || !this.cur) return;
            try {
                const K = KINDS[this.kind], th = rad(map.getBearing() + 90), q = toLL([Math.sin(th) * 10, Math.cos(th) * 10], this.cur);
                const A = map.project(this.cur), B = map.project(q), ppm = Math.hypot(B.x - A.x, B.y - A.y) / 10;
                const vf = Math.max(0.45, Math.sin(rad(map.getPitch())));
                this.tag.setLngLat(this.cur).setOffset([0, -(K.h * this.k * ppm * vf) - 6]);
            } catch (e) {}
        },
        setLngLat(ll) { this.target = Array.isArray(ll) ? [Number(ll[0]), Number(ll[1])] : [Number(ll.lng), Number(ll.lat)]; return this; },
        getLngLat() { const p = this.cur || this.target || [0, 0]; return { lng: p[0], lat: p[1], toArray: () => p.slice() }; },
        setRotation(deg) { if (isFinite(deg)) this.fixedBrg = Number(deg); return this; },
        setColors(c) { Object.assign(this.pal, c || {}); this.moved = true; return this; },
        addTo() { return this; },
        remove() { F.list.delete(this.id); F.lastZoom = -1; if (this.tag) { try { this.tag.remove(); } catch (e) {} } return this; }
    };
    F.list.set(v.id, v);
    return v;
}

// ---------- DRONE CAMERA ----------
// Rides behind the vehicle and turns with the road. While it is following:
//   one finger drag  = fly around the truck (left/right) and tilt up/down
//   pinch / wheel    = climb up high to see the route, or drop down close
//   DRONE button     = automatic fly-over: climbs, circles the truck, comes back down
// track(pos) every frame while following, release() to give the map back to normal panning.
function drone(map, opts) {
    opts = opts || {};
    const BASE_Z = opts.zoom || 18.3, BASE_P = opts.pitch == null ? 60 : opts.pitch;
    const D = { following: false, flat: false, offset: 0, pitch: BASE_P, zoom: BASE_Z, roadB: null, target: null, tour: null, raf: 0, last: performance.now(), dead: false, btn: null };
    try { map.setMaxPitch(80); } catch (e) {}
    const cont = map.getCanvasContainer ? map.getCanvasContainer() : map.getContainer();
    const ptrs = new Map();
    const interactive = (on) => {
        ['dragPan', 'dragRotate', 'touchPitch'].forEach((h) => { try { on ? map[h].enable() : map[h].disable(); } catch (e) {} });
        try { on ? map.touchZoomRotate.enableRotation() : map.touchZoomRotate.disableRotation(); } catch (e) {}
    };
    const onDown = (e) => {
        if (!D.following) return;
        ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (ptrs.size === 1) D.tour = null;
    };
    const onMove = (e) => {
        if (!D.following || !ptrs.has(e.pointerId)) return;
        const p = ptrs.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (ptrs.size !== 1 || D.flat) return; // two fingers = pinch zoom (handled by the map)
        D.offset -= dx * 0.35;
        D.pitch = Math.max(0, Math.min(80, D.pitch - dy * 0.25));
    };
    const onUp = (e) => { ptrs.delete(e.pointerId); };
    cont.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    const onZoom = (e) => { if (D.following && e && e.originalEvent) D.zoom = Math.max(12.5, Math.min(20, map.getZoom())); };
    map.on('zoom', onZoom);
    const ease = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const lerpAng = (a, b, k) => (a + (((b - a + 540) % 360) - 180) * k + 360) % 360;
    const tick = (now) => {
        if (D.dead) return;
        D.raf = requestAnimationFrame(tick);
        const dt = Math.min(0.1, (now - D.last) / 1000); D.last = now;
        if (!D.following || !D.target) return;
        const t = D.target;
        D.roadB = D.roadB == null ? t.bearing : lerpAng(D.roadB, t.bearing, 1 - Math.exp(-dt / 0.8));
        let z = D.zoom, p = D.pitch, b = D.roadB + D.offset, snap = 0.3;
        if (D.flat) { p = 0; b = 0; }
        else if (D.tour) {
            const u = (now - D.tour.t0) / D.tour.dur;
            if (u >= 1) D.tour = null;
            else {
                const up = u < 0.28 ? ease(u / 0.28) : (u > 0.72 ? 1 - ease((u - 0.72) / 0.28) : 1);
                z = D.zoom + (15.2 - D.zoom) * up;
                p = D.pitch + (40 - D.pitch) * up;
                b = D.roadB + D.offset + 360 * ease(u);
                snap = 0.12;
            }
        }
        const k = 1 - Math.exp(-dt / snap);
        const cz = Number(map.getZoom()) || z, cp = Number(map.getPitch()) || 0, cb = Number(map.getBearing()) || 0;
        const nz = cz + (z - cz) * k, np = cp + (p - cp) * k, nb = lerpAng(cb, b, k);
        // keep the truck a little below the middle of the screen so you see the road ahead
        const lead = D.flat ? 0 : 16 * Math.pow(2, BASE_Z - nz) * (np / 60);
        const th = rad(nb), latR = rad(t.lat);
        const center = [t.lng + Math.sin(th) * lead / (Math.cos(latR) * 111320), t.lat + Math.cos(th) * lead / 110574];
        try { map.jumpTo({ center: center, zoom: nz, pitch: np, bearing: nb }); } catch (e) {}
    };
    D.raf = requestAnimationFrame(tick);
    const api = {
        track(pos) {
            if (!pos || !isFinite(pos.lng) || !isFinite(pos.lat)) return api;
            D.target = { lng: Number(pos.lng), lat: Number(pos.lat), bearing: isFinite(pos.bearing) ? Number(pos.bearing) : (D.target ? D.target.bearing : 0) };
            if (!D.following) { D.following = true; interactive(false); if (api.btn) api.btn.style.opacity = '1'; }
            return api;
        },
        release() { if (D.following) { D.following = false; D.tour = null; ptrs.clear(); interactive(true); if (api.btn) api.btn.style.opacity = '.55'; } return api; },
        recenter(z) { D.offset = 0; D.pitch = BASE_P; D.zoom = z || BASE_Z; D.tour = null; return api; },
        setZoom(z) { D.zoom = z; return api; },
        tour() { if (!D.following) return api; D.tour = { t0: performance.now(), dur: 15000 }; return api; },
        touring() { return !!D.tour; },
        set flat(v) { D.flat = !!v; }, get flat() { return D.flat; },
        get following() { return D.following; },
        button(host, css) {
            host = host || map.getContainer();
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = '\u{1F681} DRONE';
            b.style.cssText = 'position:absolute;z-index:40;right:52px;bottom:14px;background:#000;color:#fbbf24;border:1.5px solid #fbbf24;border-radius:12px;padding:8px 12px;font:900 12px/1 system-ui,sans-serif;letter-spacing:.04em;box-shadow:0 6px 16px rgba(0,0,0,.5);cursor:pointer;touch-action:manipulation;' + (css || '');
            const go = (e) => { e.preventDefault(); e.stopPropagation(); if (opts.onButton) opts.onButton(); api.tour(); };
            b.addEventListener('click', go);
            host.appendChild(b);
            api.btn = b;
            return b;
        },
        destroy() {
            D.dead = true; cancelAnimationFrame(D.raf);
            cont.removeEventListener('pointerdown', onDown);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            try { map.off('zoom', onZoom); } catch (e) {}
            if (api.btn) { try { api.btn.remove(); } catch (e) {} }
        }
    };
    return api;
}

// Gold drop-off pin (HTML element for a map Marker)
function pinElement(label) {
    const el = document.createElement('div');
    el.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:none;';
    el.innerHTML = (label ? '<span style="margin-bottom:4px;font:800 11px/1 system-ui,sans-serif;background:#000;color:#fbbf24;padding:3px 8px;border-radius:6px;border:1px solid rgba(251,191,36,.45);white-space:nowrap">' + label + '</span>' : '') +
        '<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#fbbf24;border:3px solid #000;box-shadow:0 6px 14px rgba(0,0,0,.5);display:grid;place-items:center"><i style="width:10px;height:10px;border-radius:50%;background:#000;display:block"></i></div>';
    return el;
}

window.SMD3D = { STYLE, dress, routeLayers, removeRoute, plantTrees, keepTrees, vehicleMarker, pinElement, drone, KINDS, PALETTES };
})();
