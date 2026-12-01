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
// lighter roof colour for the thin cap on top of each building, so roofs read clearly from the drone
const ROOF = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#fbf8f2', 18, '#f3ece0', 40, '#eef2f6', 90, '#cfe0ef', 170, '#a9c6e2', 280, '#86a9cc'];
// buildings rise up out of the ground as you zoom into the city (flat at z13, full height by z14.8)
const GROW = (e) => ['interpolate', ['linear'], ['zoom'], 13, 0, 14.8, e];
const BLD_H_G = GROW(BLD_H), BLD_B_G = GROW(BLD_B);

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
                map.setPaintProperty(l.id, 'fill-extrusion-height', BLD_H_G);
                map.setPaintProperty(l.id, 'fill-extrusion-base', BLD_B_G);
                map.setPaintProperty(l.id, 'fill-extrusion-opacity', 1);
                try { map.setPaintProperty(l.id, 'fill-extrusion-vertical-gradient', true); } catch (e) {}
                map.setLayerZoomRange(l.id, 13, 24);
            } else if (l.type === 'symbol' && l.layout && l.layout['icon-image'] != null && !/^smd/.test(id)) {
                map.setLayoutProperty(l.id, 'visibility', 'none');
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
                paint: { 'fill-extrusion-color': TOWER, 'fill-extrusion-height': BLD_H_G, 'fill-extrusion-base': BLD_B_G, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } });
            BLD.push('smd3d-buildings');
        } catch (e) {}
    }
    // ROOF CAPS: a thin lighter slab on top of every building (shows once you're down in the city)
    try {
        const own = style.layers.find((l) => l.id === BLD[0]);
        const capSrc = own ? own.source : (BLD[0] === 'smd3d-buildings' ? src : null);
        if (capSrc && !map.getLayer('smd3d-roofs')) {
            const cap = { id: 'smd3d-roofs', type: 'fill-extrusion', source: capSrc, 'source-layer': (own && own['source-layer']) || 'building', minzoom: 15,
                paint: { 'fill-extrusion-color': ROOF, 'fill-extrusion-base': BLD_H, 'fill-extrusion-height': ['+', BLD_H, 0.8], 'fill-extrusion-opacity': 1 } };
            if (own && own.filter) cap.filter = own.filter;
            map.addLayer(cap);
            BLD.push('smd3d-roofs');
        }
    } catch (e) {}
    map.__smdBLD = BLD;
    try { map.setLight({ anchor: 'map', color: '#fff3df', intensity: 0.42, position: [1.3, 215, 38] }); } catch (e) {}
    try { map.setSky({ 'sky-color': '#6fb3f2', 'horizon-color': '#f4e6cf', 'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.6, 'fog-color': '#e6ecf3', 'fog-ground-blend': 0.75 }); } catch (e) {}
    if (map.__smdCine) applyCine(map);
}
// MAP CREDIT: the OpenStreetMap / OpenFreeMap credit has to stay on the map (free license),
// but it can be a small "i" button that only opens when tapped. Put it up top under the +/- zoom
// buttons so it never sits under the app's own buttons.
function compactCredit(map) {
    if (!map || map.__smdCredit) return;
    try {
        const lib = window.maplibregl || window.mapboxgl;
        const AC = lib && lib.AttributionControl;
        if (!AC) return;
        const old = (map._controls || []).find((c) => c instanceof AC);
        if (old) map.removeControl(old);
        else if (map.getContainer().querySelector('.maplibregl-ctrl-attrib')) return; // can't find it safely, leave it
        map.addControl(new AC({ compact: true }), 'top-right');
        map.__smdCredit = true;
        const fold = () => {
            const a = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
            if (a) { a.removeAttribute('open'); a.classList.remove('maplibregl-compact-show'); }
        };
        fold(); setTimeout(fold, 60); setTimeout(fold, 600);
        map.once('load', fold); map.once('idle', fold);
    } catch (e) {}
}
function dress(map) {
    if (!map) return;
    const go = () => dressNow(map);
    try { go(); } catch (e) {}
    try { map.on('load', go); map.on('style.load', () => { map.__smdDressed = false; go(); }); } catch (e) {}
    compactCredit(map);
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

// ---------- map area lookups (buildings, grass/parks, roads) ----------
// Reads the map's own data so trees only go on real grass, never on buildings or roads.
const inRing = (x, y, ring) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; };
function sourceFeats(map, layers) {
    const src = vectorSource(map), out = [];
    if (!src) return out;
    layers.forEach(([sl, keep]) => {
        let f = [];
        try { f = map.querySourceFeatures(src, { sourceLayer: sl }); } catch (e) {}
        f.forEach((x) => { if (!keep || keep(x.properties || {})) out.push(x); });
    });
    return out;
}
// polygon index; clip (m) limits the grid to the area around origin so huge parks stay cheap
function polyIndex(feats, origin, maxSpan, clip) {
    const CELL = 60, grid = new Map(), list = [], lim = clip || 1e9;
    feats.forEach((f) => {
        const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        polys.forEach((rings) => {
            if (!rings || !rings[0] || rings[0].length < 4) return;
            const rr = rings.map((ring) => ring.map((c) => toXY(c, origin)));
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            rr[0].forEach((q) => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
            if (maxSpan && (x1 - x0 > maxSpan || y1 - y0 > maxSpan)) return;
            const gx0 = Math.floor(Math.max(x0, -lim) / CELL), gx1 = Math.floor(Math.min(x1, lim) / CELL);
            const gy0 = Math.floor(Math.max(y0, -lim) / CELL), gy1 = Math.floor(Math.min(y1, lim) / CELL);
            if (gx1 < gx0 || gy1 < gy0) return;
            const id = list.length; list.push({ rr, x0, y0, x1, y1 });
            for (let gx = gx0; gx <= gx1; gx++)
                for (let gy = gy0; gy <= gy1; gy++) { const k = gx + ',' + gy; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(id); }
        });
    });
    const inside = (x, y, ids) => {
        for (const id of ids) { const b = list[id];
            if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1 || !inRing(x, y, b.rr[0])) continue;
            let hole = false; for (let h = 1; h < b.rr.length; h++) if (inRing(x, y, b.rr[h])) { hole = true; break; }
            if (!hole) return true; }
        return false;
    };
    const near = (q, pad) => [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].map((d) => [q[0] + d[0], q[1] + d[1]]);
    const ids = (x, y) => grid.get(Math.floor(x / CELL) + ',' + Math.floor(y / CELL)) || [];
    return {
        n: list.length,
        // any part of the spot touches an area (used for buildings)
        has(ll, pad) { return near(toXY(ll, origin), pad || 0).some(([x, y]) => inside(x, y, ids(x, y))); },
        // the whole spot sits inside an area (used for grass: the tree's footprint must be on grass)
        all(ll, pad) { return near(toXY(ll, origin), pad || 0).every(([x, y]) => inside(x, y, ids(x, y))); }
    };
}
function footprints(map, origin, clip) { return polyIndex(sourceFeats(map, [['building']]), origin, 3000, clip); }
// grass, lawns, parks, woods, cemeteries (OpenMapTiles layers used by the OpenFreeMap style)
const GREEN_LANDCOVER = /^(grass|wood|forest|park|garden|meadow|scrub|golf_course|recreation_ground|village_green)$/;
function greenAreas(map, origin, clip) {
    return polyIndex(sourceFeats(map, [
        ['landcover', (p) => GREEN_LANDCOVER.test(String(p.class || '')) || GREEN_LANDCOVER.test(String(p.subclass || ''))],
        ['park', null],
        ['landuse', (p) => /^(cemetery|grass|park)$/.test(String(p.class || ''))]
    ]), origin, 0, clip);
}
// road centre lines with a half-width per road type, so no tree sits in a lane
const ROAD_HALF = { motorway: 16, trunk: 13, primary: 10, secondary: 9, tertiary: 8, minor: 6, service: 4.5, busway: 5, raceway: 6, rail: 3, transit: 3, track: 2.5, path: 1.8 };
function roadIndex(map, origin, clip) {
    const CELL = 40, grid = new Map(), segs = [], lim = clip || 1e9;
    sourceFeats(map, [['transportation', (p) => p.class !== 'ferry' && p.brunnel !== 'tunnel']]).forEach((f) => {
        const g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        const hw = ROAD_HALF[(f.properties || {}).class] || 5;
        lines.forEach((ln) => {
            for (let i = 1; i < ln.length; i++) {
                const a = toXY(ln[i - 1], origin), b = toXY(ln[i], origin);
                if (Math.max(Math.abs(a[0]), Math.abs(b[0])) > lim + 200 && Math.max(Math.abs(a[1]), Math.abs(b[1])) > lim + 200) continue;
                const id = segs.length; segs.push([a, b, hw]);
                const gx0 = Math.floor((Math.min(a[0], b[0]) - hw) / CELL), gx1 = Math.floor((Math.max(a[0], b[0]) + hw) / CELL);
                const gy0 = Math.floor((Math.min(a[1], b[1]) - hw) / CELL), gy1 = Math.floor((Math.max(a[1], b[1]) + hw) / CELL);
                if ((gx1 - gx0) * (gy1 - gy0) > 4000) continue;
                for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) { const k = gx + ',' + gy; let arr = grid.get(k); if (!arr) grid.set(k, arr = []); arr.push(id); }
            }
        });
    });
    return {
        n: segs.length,
        near(ll, extra) {
            const q = toXY(ll, origin), arr = grid.get(Math.floor(q[0] / CELL) + ',' + Math.floor(q[1] / CELL));
            if (!arr) return false;
            for (const id of arr) {
                const [a, b, hw] = segs[id], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
                let t = L2 > 0 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
                if (Math.hypot(q[0] - (a[0] + t * dx), q[1] - (a[1] + t * dy)) < hw + (extra || 0)) return true;
            }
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
    const fp = footprints(map, center, radius + 100);
    const green = greenAreas(map, center, radius + 100);
    const roads = roadIndex(map, center, radius + 100);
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
    // v2: trees only where the map shows grass / parks / woods, never on a building or a road,
    // and spaced out more (fewer trees). Tries a few distances back from the road on each side.
    for (let m = 12; m < L && count < 600; m += 32) {
        const q = at(m);
        if (Math.hypot(q[0], q[1]) > radius) continue;
        if (!straight(m, 9)) continue;
        for (const dir of [-1, 1]) {
            if (rnd() < 0.3) continue;
            const mm = m + rnd() * 10, qq = at(mm), th = rad(head(mm) + 90);
            for (const dist of [13, 19, 27]) {
                const side = dir * (dist + rnd() * 2);
                const p = toLL([qq[0] + Math.sin(th) * side, qq[1] + Math.cos(th) * side], center);
                if (!green.all(p, 2) || fp.has(p, 2.5) || roads.near(p, 3)) continue;
                treeAt(p, rnd, trees, shadows); count++;
                break;
            }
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
    map.__smdTrees = { center: center, coords: coords, radius: radius, at: Date.now(), retry: (fp.n === 0 || roads.n === 0) && ((map.__smdTrees && map.__smdTrees.coords === coords ? map.__smdTrees.tries : 0) || 0) < 3, tries: ((map.__smdTrees && map.__smdTrees.coords === coords ? map.__smdTrees.tries : 0) || 0) + 1 };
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
            const k = Math.min(60, Math.max(km, km * zk)) * (v.scale || 1);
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
        id: ++vid, kind: kind, scale: Number(opts.scale) || 1, pal: Object.assign({}, PALETTES[kind], opts.colors || {}, (opts.colors && opts.colors.accent && !opts.colors.rim) ? { rim: opts.colors.accent } : {}),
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
    // ZOOM FIX: the drone moves the camera every frame, and in MapLibre that cancels any pinch /
    // scroll / +- zoom in progress, so zoom never "took". While following, the drone does the zooming
    // itself (pinch, mouse wheel, double-tap, +/- buttons) and the map's own zoom handlers are off.
    const ZMIN = 11, ZMAX = 20.5;
    const setZ = (z) => { D.zoom = Math.max(ZMIN, Math.min(ZMAX, z)); };
    const interactive = (on) => {
        ['dragPan', 'dragRotate', 'touchPitch', 'touchZoomRotate', 'scrollZoom', 'doubleClickZoom'].forEach((h) => { try { on ? map[h].enable() : map[h].disable(); } catch (e) {} });
    };
    const origIn = map.zoomIn, origOut = map.zoomOut;
    map.zoomIn = function () { if (D.following) { setZ(D.zoom + 1); return map; } return origIn.apply(map, arguments); };
    map.zoomOut = function () { if (D.following) { setZ(D.zoom - 1); return map; } return origOut.apply(map, arguments); };
    const pinchDist = () => { const a = Array.from(ptrs.values()); return a.length >= 2 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0; };
    let lastTap = 0;
    const onDown = (e) => {
        if (!D.following) return;
        ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (ptrs.size === 1) {
            D.tour = null;
            const now = performance.now();
            if (now - lastTap < 300) { setZ(D.zoom + 1); lastTap = 0; } else lastTap = now; // double-tap = zoom in
        }
        if (ptrs.size === 2) { D.pinch = pinchDist(); lastTap = 0; }
    };
    const onMove = (e) => {
        if (!D.following || !ptrs.has(e.pointerId)) return;
        const p = ptrs.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (ptrs.size >= 2) { // two fingers = pinch zoom
            const d = pinchDist();
            if (D.pinch > 20 && d > 20) setZ(D.zoom + Math.log2(d / D.pinch));
            D.pinch = d;
            return;
        }
        if (D.flat) return;
        D.offset -= dx * 0.35;
        D.pitch = Math.max(0, Math.min(80, D.pitch - dy * 0.25));
    };
    const onUp = (e) => { ptrs.delete(e.pointerId); D.pinch = ptrs.size >= 2 ? pinchDist() : 0; };
    const onWheel = (e) => {
        if (!D.following) return;
        e.preventDefault();
        const px = e.deltaMode === 1 ? e.deltaY * 16 : (e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY);
        setZ(D.zoom - px / 450);
    };
    cont.addEventListener('wheel', onWheel, { passive: false });
    cont.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    // when the drone takes over again, start from whatever zoom the person left the map at
    const takeZoom = () => { const z = Number(map.getZoom()); if (isFinite(z)) setZ(z); };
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
            if (!D.following) {
                D.following = true;
                if (D.started && !D.keepZoom) takeZoom(); // after Recenter / DRONE button: keep the close-up height instead
                D.keepZoom = false; D.started = true; interactive(false);
                if (api.btn) api.btn.style.opacity = '1';
                if (D.tourPending) { D.tourPending = false; D.tour = { t0: performance.now(), dur: 15000 }; }
            }
            return api;
        },
        release() { if (D.following) { D.following = false; D.tour = null; ptrs.clear(); interactive(true); if (api.btn) api.btn.style.opacity = '.55'; } return api; },
        recenter(z) { D.offset = 0; D.pitch = BASE_P; D.zoom = z || BASE_Z; D.tour = null; D.keepZoom = true; return api; },
        setZoom(z) { setZ(z); return api; },
        zoomBy(dz) { setZ(D.zoom + dz); return api; },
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
            const go = (e) => {
                e.preventDefault(); e.stopPropagation();
                if (opts.onButton) opts.onButton();
                api.recenter();                                   // land back down behind the truck...
                if (D.following) api.tour(); else D.tourPending = true; // ...then climb, circle and come back down
            };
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
            cont.removeEventListener('wheel', onWheel);
            try { map.zoomIn = origIn; map.zoomOut = origOut; } catch (e) {}
            if (api.btn) { try { api.btn.remove(); } catch (e) {} }
        }
    };
    return api;
}


// ==========================================================
// CINEMATIC LOOK (landing page + sales demos)
//  sunset sky, low golden sun, lit windows on the buildings, street lamps + traffic lights,
//  a lit billboard, and headlight beams on the road in front of the truck
// ==========================================================
function windowImage(kind) {
    const W = 64, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    if (kind === 'glass') {
        const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#7fa9d6'); gr.addColorStop(1, '#3a6596');
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
            const lit = ((x * 7 + y * 13) % 5) === 0;
            g.fillStyle = lit ? '#ffd27a' : 'rgba(16,30,54,.82)';
            g.fillRect(x * 16 + 2, y * 16 + 3, 12, 10);
            if (!lit) { g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x * 16 + 2, y * 16 + 3, 12, 2); }
        }
        g.fillStyle = 'rgba(255,255,255,.22)'; for (let y = 0; y < 4; y++) g.fillRect(0, y * 16 + 15, W, 1);
    } else {
        g.fillStyle = '#eadfca'; g.fillRect(0, 0, W, H);
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
            const lit = ((x * 5 + y * 3) % 4) === 0;
            g.fillStyle = lit ? '#ffc96a' : '#43566d';
            g.fillRect(x * 16 + 4, y * 16 + 4, 8, 9);
            g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x * 16 + 3, y * 16 + 13, 10, 1.5);
        }
    }
    return g.getImageData(0, 0, W, H);
}
const WIN_PAT = ['case', ['>=', ['coalesce', ['get', 'render_height'], 6], 28], 'smd-win-glass', 'smd-win-stone'];
const DUSK_TOWER = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#c9b49a', 25, '#b8a58e', 60, '#8fa7c4', 150, '#6b8fbd', 280, '#4b74a6'];
function duskGround(map) {
    let style; try { style = map.getStyle(); } catch (e) { return; }
    (style.layers || []).forEach((l) => {
        const id = String(l.id).toLowerCase();
        if (/^smd/.test(id)) return;
        try {
            if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#2e2a28');
            else if (l.type === 'fill') {
                if (/water/.test(id)) map.setPaintProperty(l.id, 'fill-color', '#24435f');
                else if (/park|grass|garden|meadow|pitch|golf|recreation|wood|forest|scrub|landcover|cemetery/.test(id)) map.setPaintProperty(l.id, 'fill-color', '#3d5634');
                else map.setPaintProperty(l.id, 'fill-color', '#37322f');
            } else if (l.type === 'line' && /road|highway|street|motorway|trunk|primary|secondary|tertiary|minor|service|bridge|tunnel|path/.test(id)) {
                map.setPaintProperty(l.id, 'line-color', /casing|outline/.test(id) ? '#1e1c1d' : '#56535a');
            } else if (l.type === 'symbol') {
                try { map.setPaintProperty(l.id, 'text-color', '#e8dccb'); map.setPaintProperty(l.id, 'text-halo-color', 'rgba(0,0,0,.65)'); } catch (e) {}
            }
        } catch (e) {}
    });
}
function applyCine(map) {
    duskGround(map);
    try { buildingLayers(map).forEach((id) => { if (id !== 'smd3d-roofs' && map.getLayer(id)) map.setPaintProperty(id, 'fill-extrusion-color', DUSK_TOWER); }); } catch (e) {}
    try { map.setSky({ 'sky-color': '#34407e', 'horizon-color': '#ff9a52', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.5, 'fog-color': '#f6b47c', 'fog-ground-blend': 0.6 }); } catch (e) {}
    try { map.setLight({ anchor: 'map', color: '#ffbf80', intensity: 0.62, position: [1.3, 250, 70] }); } catch (e) {}
    try {
        if (!map.hasImage('smd-win-glass')) map.addImage('smd-win-glass', windowImage('glass'), { pixelRatio: 2 });
        if (!map.hasImage('smd-win-stone')) map.addImage('smd-win-stone', windowImage('stone'), { pixelRatio: 2 });
        buildingLayers(map).forEach((id) => { if (id !== 'smd3d-roofs' && map.getLayer(id)) map.setPaintProperty(id, 'fill-extrusion-pattern', WIN_PAT); });
    } catch (e) {}
}
function cinematic(map) {
    if (!map) return;
    map.__smdCine = true;
    const go = () => { dressNow(map); applyCine(map); };
    try { go(); } catch (e) {}
    try { map.on('load', go); map.on('styleimagemissing', () => {}); } catch (e) {}
}

// geojson + layer helper (props sit under the buildings layer so buildings hide them like real life)
function propLayer(map, id, type, paint) {
    if (map.getSource(id)) return map.getSource(id);
    const before = type === 'fill-extrusion' ? undefined : buildingLayers(map).find((x) => map.getLayer(x));
    map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: id, type: type, source: id, paint: paint }, before);
    return map.getSource(id);
}

// street lamps every ~48 m (alternating sides) + traffic lights wherever the route turns
function streetProps(map, coords, opts) {
    if (!map || !coords || coords.length < 2) return;
    opts = opts || {};
    const S = opts.scale || 1.6, side = (opts.side || 13) * 1;
    const o = coords[0];
    const pts = coords.map((c) => toXY(c, o)), cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    const at = (m) => { m = Math.max(0, Math.min(L, m)); let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= m) lo = mid; else hi = mid; } const t = (m - cum[lo]) / ((cum[hi] - cum[lo]) || 1); return toLL([pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t], o); };
    const brgAt = (m) => bearing(at(m - 4), at(m + 4));
    const solid = [], glow = [];
    let k = 0;
    for (let m = 20; m < L && k < 900; m += 48, k++) {
        const b = brgAt(m), dir = (k % 2) ? 1 : -1, base = offsetLL(at(m), b, 0, dir * side);
        solid.push(feat(box(base, b, 0.35 * S, 0.35 * S), '#2b2f38', 0, 7.5 * S));                                       // pole
        solid.push(feat(box(offsetLL(base, b, 0, -dir * 1.2 * S), b, 0.5 * S, 2.6 * S), '#2b2f38', 7.2 * S, 7.6 * S));    // arm
        solid.push(feat(box(offsetLL(base, b, 0, -dir * 2.3 * S), b, 0.9 * S, 0.7 * S), '#fff1b0', 6.9 * S, 7.3 * S));   // lamp
        glow.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: poly(offsetLL(base, b, 0, -dir * 3 * S), 5.5 * S, 16, 0) } });
    }
    // traffic lights at turns
    let lastTL = -999;
    for (let m = 30; m < L; m += 6) {
        const turn = Math.abs(((brgAt(m + 12) - brgAt(m - 12) + 540) % 360) - 180);
        if (turn < 35 || m - lastTL < 120) continue;
        lastTL = m;
        const b = brgAt(m - 14), base = offsetLL(at(m - 14), b, 0, side);
        solid.push(feat(box(base, b, 0.4 * S, 0.4 * S), '#1f2329', 0, 6.4 * S));
        solid.push(feat(box(offsetLL(base, b, 0, -2.2 * S), b, 0.4 * S, 4.4 * S), '#1f2329', 6.2 * S, 6.6 * S));
        const head = offsetLL(base, b, -0.2 * S, -4 * S);
        solid.push(feat(box(head, b, 0.7 * S, 0.8 * S), '#111317', 4.0 * S, 6.2 * S));
        solid.push(feat(box(offsetLL(head, b, -0.38 * S, 0), b, 0.08 * S, 0.5 * S), '#ef4444', 5.5 * S, 6.0 * S));
        solid.push(feat(box(offsetLL(head, b, -0.38 * S, 0), b, 0.08 * S, 0.5 * S), '#f59e0b', 4.85 * S, 5.35 * S));
        solid.push(feat(box(offsetLL(head, b, -0.38 * S, 0), b, 0.08 * S, 0.5 * S), '#22c55e', 4.2 * S, 4.7 * S));
    }
    try {
        propLayer(map, 'smd3d-lamp-glow', 'fill', { 'fill-color': '#ffd27a', 'fill-opacity': 0.22 }).setData({ type: 'FeatureCollection', features: glow });
        propLayer(map, 'smd3d-props', 'fill-extrusion', EXTRUDE).setData({ type: 'FeatureCollection', features: solid });
    } catch (e) {}
}

// headlight beams: a bright cone on the road in front of the vehicle, follows it every frame
function headlights(map, veh) {
    if (!map || !veh) return;
    let src = null;
    const draw = () => {
        try {
            if (!veh.cur) return;
            const key = veh.cur[0].toFixed(7) + ',' + veh.cur[1].toFixed(7) + ',' + Math.round(veh.brg) + ',' + (veh.k || 0).toFixed(2);
            if (key === veh.__beamKey) return; // only redraw when the truck actually moved
            veh.__beamKey = key;
            if (!src) src = propLayer(map, 'smd3d-beams', 'fill', { 'fill-color': '#fff3c4', 'fill-opacity': ['get', 'o'] });
            const K = KINDS[veh.kind], k = veh.k || 2, b = veh.brg;
            const front = offsetLL(veh.cur, b, (K.len / 2) * k, 0);
            const cone = (len, nearW, farW, o) => {
                const a = offsetLL(front, b, 0, -nearW), c = offsetLL(front, b, 0, nearW);
                const d = offsetLL(front, b, len, farW), e = offsetLL(front, b, len, -farW);
                return { type: 'Feature', properties: { o: o }, geometry: { type: 'Polygon', coordinates: [[a, c, d, e, a]] } };
            };
            src.setData({ type: 'FeatureCollection', features: [
                cone(16 * k, 0.8 * k, 4.6 * k, 0.22),
                cone(10 * k, 0.7 * k, 3.0 * k, 0.3),
                cone(5 * k, 0.6 * k, 1.7 * k, 0.42)
            ] });
        } catch (e) {}
    };
    map.on('render', draw);
}

// lit billboard on two poles; the sign itself is an HTML panel that scales with distance
function billboard(map, text, sub) {
    if (!map || typeof mapboxgl === 'undefined') return null;
    const el = document.createElement('div');
    el.style.cssText = 'pointer-events:none;transform-origin:50% 100%;';
    el.innerHTML = '<div style="width:240px;padding:14px 16px 12px;border-radius:8px;background:linear-gradient(180deg,#14161d,#090a0e);border:3px solid #fbbf24;box-shadow:0 0 24px rgba(251,191,36,.55),0 0 70px rgba(251,191,36,.25);text-align:center;font-family:system-ui,sans-serif">' +
        '<div style="display:flex;justify-content:space-between;margin:-24px 6px 8px">' + '<i style="width:10px;height:10px;border-radius:50%;background:#fff1b0;box-shadow:0 0 12px #ffd27a"></i>'.repeat(4) + '</div>' +
        '<div style="font:900 34px/1 system-ui,sans-serif;letter-spacing:.04em;color:#fff;text-shadow:0 0 14px rgba(255,255,255,.75),0 0 30px rgba(251,191,36,.6)">' + text + '</div>' +
        (sub ? '<div style="margin-top:6px;font:800 11px/1 system-ui,sans-serif;letter-spacing:.3em;color:#fbbf24">' + sub + '</div>' : '') + '</div>';
    const mk = new mapboxgl.Marker({ element: el, anchor: 'bottom' }).setLngLat([0, 0]).addTo(map);
    let pos = null, brg = 0, src = null;
    const H = 16; // metres to the bottom of the sign
    const api = {
        place(p, b) {
            pos = p; brg = b || 0;
            mk.setLngLat(p);
            try {
                if (!src) src = propLayer(map, 'smd3d-billboard', 'fill-extrusion', EXTRUDE);
                src.setData({ type: 'FeatureCollection', features: [
                    feat(box(offsetLL(p, brg, 0, -5), brg, 0.7, 0.7), '#23262e', 0, H),
                    feat(box(offsetLL(p, brg, 0, 5), brg, 0.7, 0.7), '#23262e', 0, H),
                    feat(box(p, brg, 0.5, 12), '#23262e', H - 1.2, H - 0.6)
                ] });
            } catch (e) {}
            return api;
        },
        get pos() { return pos; }
    };
    map.on('render', () => {
        if (!pos) { el.style.display = 'none'; return; }
        try {
            const th = rad(map.getBearing() + 90), q = toLL([Math.sin(th) * 10, Math.cos(th) * 10], pos);
            const A = map.project(pos), B = map.project(q), ppm = Math.hypot(B.x - A.x, B.y - A.y) / 10;
            const c = map.getCanvas(), onScreen = A.x > -300 && A.y > -300 && A.x < c.clientWidth + 300 && A.y < c.clientHeight + 300;
            const sc = Math.max(0.12, Math.min(1.6, (14 * ppm) / 240));
            el.style.display = onScreen && ppm > 0.4 ? 'block' : 'none';
            mk.setOffset([0, -(H * ppm * Math.max(0.45, Math.sin(rad(map.getPitch()))))]);
            el.firstChild.style.transform = 'scale(' + sc.toFixed(3) + ')';
            el.firstChild.style.transformOrigin = '50% 100%';
        } catch (e) {}
    });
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

window.SMD3D = { STYLE, dress, routeLayers, removeRoute, plantTrees, keepTrees, vehicleMarker, pinElement, drone, KINDS, PALETTES,
    cinematic, streetProps, headlights, billboard, offset: offsetLL, bearing };
})();
