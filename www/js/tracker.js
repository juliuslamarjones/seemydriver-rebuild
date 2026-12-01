// ==========================================================
// SEEMYDRIVER - 3D GPS ENGINE (arc-length snapped, 60fps glide)
// ==========================================================
(function () {
'use strict';

const LS = window.SafeStorage || {
    getItem: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} },
    removeItem: (k) => { try { localStorage.removeItem(k); } catch (e) {} }
};

const MPS_TO_MPH = 2.23694;
const ENGINE_VERSION = 'v78-lockon';
const HEADING_UP = false;

const MAPBOX_TOKEN = 'pk.eyJ1Ijoic29ubnlqb25lczIwMTQiLCJhIjoiY212NHExMmxjMTBmODJ3cHh5cmcxbmZyZSJ9.wq8EANp8vooYz3gE2o4Krg';
try { mapboxgl.accessToken = MAPBOX_TOKEN; } catch (e) {}
const S3D = () => window.SMD3D || null;
const CHASE_PITCH = 60, CHASE_ZOOM = 18.3;

const LIGHT_STREETS_STYLE = window.SMD3D ? window.SMD3D.STYLE : 'mapbox://styles/mapbox/streets-v12';

const $ = (id) => document.getElementById(id);
const getDb = () => window.db || (typeof db !== 'undefined' ? db : null);

// Invisible anonymous sign-in: every phone gets its own Firebase ID so the
// database rules can say "only the phone that started a trip can update it".
window.smdEnsureAuth = function () {
    if (!window.firebase || typeof window.firebase.auth !== 'function') return Promise.reject(new Error('Firebase auth not loaded'));
    const a = window.firebase.auth();
    if (a.currentUser) return Promise.resolve(a.currentUser);
    if (window.__smdAuthPromise) return window.__smdAuthPromise;
    window.__smdAuthPromise = new Promise((res, rej) => {
        const un = a.onAuthStateChanged((u) => {
            un();
            if (u) res(u);
            else a.signInAnonymously().then((c) => res(c.user)).catch(rej);
        });
    }).catch((e) => { window.__smdAuthPromise = null; throw e; });
    return window.__smdAuthPromise;
};
try { window.smdEnsureAuth().catch(() => {}); } catch (e) {}

const M_PER_DEG = 111194.9;
const toRad = (d) => d * Math.PI / 180;
const toDeg = (r) => r * 180 / Math.PI;
const normDeg = (d) => ((d % 360) + 360) % 360;
const angleDiff = (from, to) => ((to - from + 540) % 360) - 180;

function distM(lng1, lat1, lng2, lat2) {
    const dx = (lng2 - lng1) * Math.cos(toRad((lat1 + lat2) / 2)) * M_PER_DEG;
    const dy = (lat2 - lat1) * M_PER_DEG;
    return Math.hypot(dx, dy);
}

function bearingBetween(lng1, lat1, lng2, lat2) {
    const dx = (lng2 - lng1) * Math.cos(toRad((lat1 + lat2) / 2));
    const dy = lat2 - lat1;
    return normDeg(toDeg(Math.atan2(dx, dy)));
}

function makeProjector(lat0, lng0) {
    const kx = Math.cos(toRad(lat0)) * M_PER_DEG, ky = M_PER_DEG;
    return {
        toXY: (lng, lat) => [(lng - lng0) * kx, (lat - lat0) * ky],
        toLngLat: (x, y) => [lng0 + x / kx, lat0 + y / ky]
    };
}

function buildRoute(coords, durationSec) {
    const proj = makeProjector(coords[0][1], coords[0][0]);
    const pts = coords.map((c) => proj.toXY(c[0], c[1]));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    return { coords, proj, pts, cum, length: cum[cum.length - 1], duration: durationSec || 0 };
}

function snapToRoute(route, lng, lat, hintS, backM, fwdM) {
    const p = route.proj.toXY(lng, lat);
    const pts = route.pts, cum = route.cum;
    let bestD = Infinity, bestS = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        if (hintS !== null && (cum[i + 1] < hintS - backM || cum[i] > hintS + fwdM)) continue;
        const ax = pts[i][0], ay = pts[i][1];
        const dx = pts[i + 1][0] - ax, dy = pts[i + 1][1] - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2 : 0;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        const d = Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy));
        if (d < bestD) { bestD = d; bestS = cum[i] + t * Math.sqrt(len2); }
    }
    return { dist: bestD, s: bestS };
}

function pointAtS(route, s) {
    const cum = route.cum, pts = route.pts;
    s = s < 0 ? 0 : (s > route.length ? route.length : s);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const segLen = cum[hi] - cum[lo];
    const t = segLen > 0 ? (s - cum[lo]) / segLen : 0;
    const x = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t;
    const y = pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t;
    const ll = route.proj.toLngLat(x, y);
    return { lng: ll[0], lat: ll[1], x, y };
}

function bearingAtS(route, s) {
    const s0 = Math.max(0, Math.min(s, route.length - 14));
    const a = pointAtS(route, s0), b = pointAtS(route, s0 + 14);
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) return null;
    return normDeg(toDeg(Math.atan2(b.x - a.x, b.y - a.y)));
}

// ==========================================================
// ROUTE FOLLOWER (v66): truck locked to the polyline
//  - raw GPS only sets HOW FAR along the route we are, never where to draw
//  - progress never goes backwards on screen (no flip / jump back at stops)
//  - heading = direction of the road, never GPS heading
//  - dead zones: junk fixes ignored, truck keeps gliding at last real speed
// ==========================================================
function RouteLine(coords) {
    this.lng0 = coords[0][0];
    this.lat0 = coords[0][1];
    this.kx = 111320 * Math.cos(toRad(this.lat0));
    this.ky = 110540;
    const pts = [];
    for (let i = 0; i < coords.length; i++) {
        const p = this.toXY(coords[i][0], coords[i][1]);
        const last = pts[pts.length - 1];
        if (!last || Math.abs(p[0] - last[0]) > 0.01 || Math.abs(p[1] - last[1]) > 0.01) pts.push(p);
    }
    if (pts.length < 2) pts.push([pts[0][0] + 0.01, pts[0][1]]);
    this.pts = pts;
    this.cum = [0];
    for (let j = 1; j < pts.length; j++) {
        this.cum.push(this.cum[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
    }
    this.total = this.cum[this.cum.length - 1];
}
RouteLine.prototype.toXY = function (lng, lat) { return [(lng - this.lng0) * this.kx, (lat - this.lat0) * this.ky]; };
RouteLine.prototype.toLngLat = function (p) { return [this.lng0 + p[0] / this.kx, this.lat0 + p[1] / this.ky]; };
RouteLine.prototype.segIndex = function (s) {
    const cum = this.cum;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    return [lo, hi];
};
RouteLine.prototype.pointAt = function (s) {
    const pts = this.pts;
    if (s <= 0) return pts[0].slice();
    if (s >= this.total) return pts[pts.length - 1].slice();
    const [lo, hi] = this.segIndex(s);
    const segLen = this.cum[hi] - this.cum[lo];
    const t = segLen > 0 ? (s - this.cum[lo]) / segLen : 0;
    return [pts[lo][0] + t * (pts[hi][0] - pts[lo][0]), pts[lo][1] + t * (pts[hi][1] - pts[lo][1])];
};
RouteLine.prototype.project = function (lng, lat, sMin, sMax) {
    const q = this.toXY(lng, lat), pts = this.pts, cum = this.cum;
    if (sMin == null) sMin = 0;
    if (sMax == null) sMax = this.total;
    let best = { s: 0, d: Infinity };
    for (let i = 0; i < pts.length - 1; i++) {
        if (cum[i + 1] < sMin || cum[i] > sMax) continue;
        const a = pts[i], b = pts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        let s = cum[i] + t * (cum[i + 1] - cum[i]);
        let px, py;
        if (s < sMin || s > sMax) {
            s = Math.max(sMin, Math.min(sMax, s));
            const pp = this.pointAt(s); px = pp[0]; py = pp[1];
        } else { px = a[0] + t * dx; py = a[1] + t * dy; }
        const d = Math.hypot(q[0] - px, q[1] - py);
        if (d < best.d) best = { s: s, d: d };
    }
    return best;
};
RouteLine.prototype.bearingAt = function (s, look) {
    let a = this.pointAt(Math.max(0, s - look * 0.3));
    let b = this.pointAt(Math.min(this.total, s + look));
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) {
        const n = this.pts.length; a = this.pts[n - 2]; b = this.pts[n - 1];
    }
    return normDeg(toDeg(Math.atan2(b[0] - a[0], b[1] - a[1])));
};
// [lng,lat] list from progress s to the end (for trimming the blue line behind the truck)
RouteLine.prototype.coordsAfter = function (s) {
    const out = [this.toLngLat(this.pointAt(s))];
    const hi = this.segIndex(Math.max(0, Math.min(s, this.total)))[1];
    for (let i = hi; i < this.pts.length; i++) out.push(this.toLngLat(this.pts[i]));
    return out;
};

// ==========================================================
// ROUTE FOLLOWER v75 "dead-zone proof"
//  - the truck is ALWAYS drawn on the yellow line; raw GPS only says how far along it we are
//  - junk fixes are thrown out: bad accuracy, impossible jumps (teleports), points far off the road
//  - a big jump along the route is only believed when a 2nd fix confirms it
//  - signal lost (overpasses, tunnels): truck keeps rolling at its last speed, then eases off,
//    and never runs more than MAX_LEAD metres past the last real fix
//  - signal back: truck speeds up / slows down over a few seconds to meet the real spot (no snapping)
//  - re-route only after several clean, consistent fixes off the line (not from overpass junk)
// ==========================================================
const FOLLOW_CFG = {
    goodAccuracy: 30,     // m: fully trusted
    weakAccuracy: 80,     // m: worse than this = 'rough' fix (only used to adjust speed)
    junkAccuracy: 150,    // m: worse than this = ignored completely
    stopSpeed: 0.9,       // m/s (~2 mph)
    maxSpeed: 38,         // m/s (~85 mph)
    holdSec: 75,          // dead zone: keep full last speed this long
    decaySec: 150,        // ...then ease the speed off slowly
    maxDeadSec: 300,      // ...and stop after this long with no signal
    maxLead: 6000,        // m: never roll further than this past the last real fix
    catchUpSec: 4,        // close any gap over about this many seconds
    accel: 4.5,           // m/s^2 max speed-up (smooth, car-like)
    brake: 8,             // m/s^2 max slow-down
    gate: 45,             // m: a fix this close to where we expect is accepted right away
    confirm: 40,          // m: a far-away fix must be confirmed by the next one within this
    headingLookAhead: 15,
    headingRate: 160,     // deg/s
    offRouteDistance: 50,
    offRouteCount: 3,
    offRouteMinSec: 5,
    offRouteMaxAcc: 40,    // v78: 60 let wobbly fixes at stops build routes down side streets; the watchdog covers the rest
    rerouteMinSpeed: 2.5,  // v78: m/s - only re-route while actually moving (never from GPS drift at a red light)
    resumeTrustAcc: 50,    // v78: after coming back to the screen, the first fix this accurate is believed right away
    stuckSec: 15,          // v77 watchdog: phone keeps sending fixes but none move the truck for this long...
    stuckDist: 150,        // ...and the real spot is this far from the truck -> re-route from where the phone really is
    junkHoldMs: 15000,    // after a teleport-style fix, treat the area as a dead zone this long
    coastMinSpeed: 6.7,   // m/s (~15 mph): only keep rolling through silence if we were really driving
    silentSec: 3,         // no fixes at all for this long = the phone went quiet
    stopTrustAcc: 50      // m: a fix this accurate that says "speed 0" is believed (stopped / red light)
};

function RouteFollower(onOffRoute) {
    this.o = FOLLOW_CFG;
    this.onOffRoute = onOffRoute;
    this.route = null;
    this.s = null; this.targetS = null;
    this.v = 0; this.vEst = 0; this.bearing = null;
    this.lastGoodTime = null; this.lastGoodS = null; this.lastGoodFixTime = null;
    this.lastRaw = null; this.pending = null; this.junkUntil = 0;
    this.offPts = []; this.jumpCount = 0; this.lastFix = null;
}

RouteFollower.prototype.setRoute = function (coords, hint) {
    this.route = new RouteLine(coords);
    this.offPts = []; this.jumpCount = 0; this.pending = null;
    this.routeSetAt = Date.now(); this.stillSince = 0;
    const h = hint || this.lastFix;
    if (h) {
        const p = this.route.project(h.lng, h.lat);
        this.s = this.targetS = p.s;
        this.lastGoodS = p.s;
        this.lastGoodFixTime = null;
    } else {
        this.s = this.targetS = null;
    }
};

RouteFollower.prototype.inDeadZone = function (now) {
    now = now || Date.now();
    const gap = this.lastGoodTime ? (now - this.lastGoodTime) / 1000 : 0;
    return now < this.junkUntil || gap > 6;
};

RouteFollower.prototype.pushFix = function (fix, now) {
    if (!fix || !isFinite(fix.lat) || !isFinite(fix.lng)) return;
    now = now || Date.now();
    const o = this.o;
    const acc = isFinite(fix.accuracy) ? fix.accuracy : 50;

    // 1) teleport filter: a jump no car could make is junk (overpass / multipath bounce)
    if (this.lastRaw) {
        const dt = Math.max(0.2, (now - this.lastRaw.time) / 1000);
        const d = distM(this.lastRaw.lng, this.lastRaw.lat, fix.lng, fix.lat);
        if (d > 60 && d / dt > o.maxSpeed * 1.6) {
            // v78: maybe the OLD point was the bad one (phones often start with a rough wifi/cell guess).
            // Believe the jump if this fix is much more accurate, or if two new fixes in a row agree with each other.
            const better = acc < (this.lastRaw.acc || 999) * 0.6;
            const c = this.tpCand;
            const agrees = c && distM(c.lng, c.lat, fix.lng, fix.lat) / Math.max(0.3, (now - c.time) / 1000) < o.maxSpeed * 1.3;
            if (!better && !agrees) {
                this.tpCand = { lng: fix.lng, lat: fix.lat, time: now };
                this.junkUntil = now + o.junkHoldMs;
                return;
            }
            this.junkUntil = 0; this.pending = null;  // the new spot is real: stop treating it as a dead zone
        }
    }
    this.tpCand = null;
    this.lastRaw = { lng: fix.lng, lat: fix.lat, time: now, acc: acc };
    this.lastFix = { lat: fix.lat, lng: fix.lng, accuracy: acc, time: now };
    const R = this.route;
    if (!R) return;

    if (this.s == null) {
        const p0 = R.project(fix.lng, fix.lat);
        this.s = this.targetS = p0.s;
        this.bearing = R.bearingAt(p0.s, o.headingLookAhead);
        if (acc <= o.weakAccuracy) { this.lastGoodTime = now; this.lastGoodS = p0.s; }
        return;
    }
    if (acc > o.junkAccuracy) return; // junk: keep rolling
    this.lastHeard = now; // the phone is still talking to us (this is NOT a dead zone)

    // v77 LEAVE-FIX: if the phone is clearly away from where the truck is drawn, we are NOT parked anymore
    // (Chrome often sends no speed at all, so the old "parked" flag could stick forever and freeze the truck)
    const tp = R.toLngLat(R.pointAt(this.s));
    const away = distM(tp[0], tp[1], fix.lng, fix.lat);
    if (this.stillSince && away > 40 + acc) this.stillSince = 0;
    // WATCHDOG: fixes keep coming but nothing has moved the truck for a while, and the phone is far away
    // (left by a different street than the route, weak-accuracy fixes, etc). Re-route from the real spot.
    const lastMoved = Math.max(this.lastGoodTime || 0, this.routeSetAt || 0);
    if (acc <= 100 && away > o.stuckDist && (now - lastMoved) / 1000 > o.stuckSec && now >= this.junkUntil) {
        this.routeSetAt = now; // don't fire again right away
        if (typeof this.onOffRoute === 'function') this.onOffRoute({ lat: fix.lat, lng: fix.lng, accuracy: acc });
    }

    const gap = this.lastGoodTime ? (now - this.lastGoodTime) / 1000 : 0;
    const reach = (now < this.junkUntil || gap > 6) ? Math.max(300, o.maxSpeed * gap + 250) : Math.max(300, (this.vEst || 15) * gap * 1.6 + 250);
    // search AHEAD only: can't snap across a U-turn loop or onto the frontage road going the other way
    // (back to the last CONFIRMED spot, so we can tell when the rolling estimate ran ahead of reality)
    const lo = Math.max(0, Math.min(this.targetS - 60, this.lastGoodS != null ? this.lastGoodS - 100 : this.targetS - 60));
    const p = R.project(fix.lng, fix.lat, lo, this.targetS + reach);
    const junky = now < this.junkUntil;

    // 1b) STOPPED / TRAFFIC (v76): a decent fix saying "speed 0" that is still near the last real spot
    // means we're parked, at a light, or stuck in traffic. Kill the rolling speed right now so the
    // truck stops where it is instead of driving on ahead of the driver.
    const sp = (fix.speed != null && isFinite(fix.speed) && fix.speed >= 0) ? fix.speed : null;
    const nearLastReal = this.lastGoodS == null || (p.s - this.lastGoodS) < 25 + acc;
    if (sp !== null && sp < o.stopSpeed && acc <= o.stopTrustAcc && nearLastReal && !junky) {
        this.vEst = 0;
        if (!this.stillSince) this.stillSince = now;
        // stop where the truck is now, or roll up to the real spot if the truck is behind it
        this.targetS = (p.d <= o.offRouteDistance) ? Math.min(this.targetS, Math.max(this.s, p.s)) : Math.min(this.targetS, this.s);
    } else if (sp !== null && sp >= o.stopSpeed) {
        this.stillSince = 0;
    }

    // 2) off-route watch: only clean, consistent fixes can trigger a re-route
    if (p.d > o.offRouteDistance) {
        if (acc <= o.offRouteMaxAcc && !junky) {
            const prev = this.offPts[this.offPts.length - 1];
            const ok = !prev || (distM(prev.lng, prev.lat, fix.lng, fix.lat) / Math.max(0.5, (now - prev.t) / 1000)) < o.maxSpeed * 1.2;
            if (ok) this.offPts.push({ lng: fix.lng, lat: fix.lat, t: now }); else this.offPts = [];
            this.noteMove(fix, now);
            // the whole route (not just ahead): maybe the route loops back, then just jump along it (confirmed twice)
            const g = R.project(fix.lng, fix.lat);
            if (g.d < 20 && Math.abs(g.s - this.targetS) > 150) {
                if (++this.jumpCount >= 2) {
                    this.targetS = g.s; this.jumpCount = 0; this.offPts = [];
                    this.lastGoodTime = this.lastGoodFixTime = now; this.lastGoodS = g.s;
                }
                return;
            }
            const span = this.offPts.length ? (now - this.offPts[0].t) / 1000 : 0;
            const first = this.offPts[0];
            const moved = first ? distM(first.lng, first.lat, fix.lng, fix.lat) : 0;
            const movingNow = (sp !== null && sp >= o.rerouteMinSpeed) || (span > 0 && moved / span >= o.rerouteMinSpeed);
            if (this.offPts.length >= o.offRouteCount && span >= o.offRouteMinSec && movingNow && moved > 25) {
                this.offPts = [];
                if (typeof this.onOffRoute === 'function') this.onOffRoute({ lat: fix.lat, lng: fix.lng, accuracy: acc });
            }
        }
        return; // never move the truck from an off-road point
    }
    this.offPts = []; this.jumpCount = 0;

    if (acc > o.goodAccuracy || p.d > Math.max(35, acc * 1.5)) {
        // rough fix (dead zone): can't trust the exact spot, but it still tells us roughly how fast we're going
        const w = { s: p.s, t: now, acc: acc };
        const prevW = this.lastWeak;
        this.lastWeak = w;
        if (prevW) {
            const dtw = (now - prevW.t) / 1000, dsw = p.s - prevW.s;
            const noise = (acc + prevW.acc) * 0.7;
            if (dtw >= 3 && dtw <= 20 && Math.abs(dsw) > noise * 0.5) {
                const vw = Math.max(0, Math.min(o.maxSpeed, dsw / dtw));
                this.vEst = this.vEst * 0.6 + vw * 0.4;
            } else if (dtw >= 3 && dtw <= 20 && Math.abs(dsw) <= noise * 0.5 && dtw > 6) {
                // looks like we're barely moving (traffic): slow the rolling truck right down
                this.vEst = this.vEst < o.coastMinSpeed ? 0 : this.vEst * 0.5;
            }
        }
        // rolling estimate clearly ahead of / behind the rough fixes (two in a row agree): ease it toward them
        const behind = this.targetS - p.s, sign = Math.sign(behind);
        if (behind < 0 && acc <= o.weakAccuracy) {
            // v77: truck is behind the real spot -> roll it forward toward it (never backwards)
            this.targetS += (-behind) * 0.3; this.weakSign = 0;
            if (-behind > 40 + acc) this.stillSince = 0;
        } else if (Math.abs(behind) > 120 + acc) {
            if (this.weakSign === sign) this.targetS -= (behind - sign * acc) * 0.3;
            this.weakSign = sign;
        } else {
            this.weakSign = 0;
            if (-behind > 0 && acc <= o.weakAccuracy) this.targetS += (-behind) * 0.3;
        }
        return;
    }

    // 3) speed
    let vMeas = null;
    if (fix.speed != null && isFinite(fix.speed) && fix.speed >= 0) vMeas = fix.speed;
    else if (this.lastGoodS != null && this.lastGoodFixTime != null) {
        const dt = (now - this.lastGoodFixTime) / 1000;
        if (dt > 0.5) vMeas = Math.max(0, (p.s - this.lastGoodS) / dt);
    }

    // 4) gate: is this fix where we expect the truck to be?
    const err = p.s - this.targetS;
    const deadZone = junky || gap > 6;
    const resumed = this.resumeAt && now - this.resumeAt < 30000 && acc <= o.resumeTrustAcc;
    if (resumed) {
        this.resumeAt = 0; this.pending = null; this.junkUntil = 0; // v78: lock straight back on
    } else if (deadZone || Math.abs(err) > Math.max(o.gate, acc * 2.5)) {
        // coming out of a dead zone, or far from where we expected: believe it only when a 2nd clean fix
        // agrees with it (moving forward along the line at a speed a real car can do)
        const pd = this.pending, dtp = pd ? (now - pd.t) / 1000 : 0;
        const ds = pd ? p.s - pd.s : 0;
        const agrees = pd && dtp >= 0.5 && dtp <= 12 && ds >= -o.confirm && ds / dtp <= o.maxSpeed * 1.15;
        if (!agrees) { this.pending = { s: p.s, t: now }; return; }
        this.pending = null;
        vMeas = Math.max(0, ds / dtp); // speed from the two agreeing fixes (more honest than a bounced Doppler speed)
        this.junkUntil = 0;
    } else {
        this.pending = null;
    }

    if (vMeas != null) {
        vMeas = Math.min(vMeas, o.maxSpeed);
        if (vMeas >= o.stopSpeed) this.stillSince = 0; // v77: moving again, even if the phone sent no speed
        this.vEst = vMeas < o.stopSpeed ? 0 : (this.vEst ? this.vEst * 0.4 + vMeas * 0.6 : vMeas);
    }
    const stopped = vMeas != null && vMeas < o.stopSpeed;
    if (stopped && Math.abs(err) < Math.max(10, acc * 0.6)) {
        // parked / red light: ignore jitter
    } else {
        this.targetS = p.s; // if behind the drawn truck, the truck waits (never reverses)
    }
    this.lastGoodTime = now;
    this.lastGoodFixTime = now;
    this.lastGoodS = p.s;
    this.noteMove(fix, now);
};

// direction of travel from real movement (fixes at least 15 m apart)
RouteFollower.prototype.noteMove = function (fix, now) {
    const a = this.moveAnchor;
    if (!a) { this.moveAnchor = { lng: fix.lng, lat: fix.lat, t: now }; return; }
    const d = distM(a.lng, a.lat, fix.lng, fix.lat);
    if (d >= 15) {
        this.travelBearing = bearingBetween(a.lng, a.lat, fix.lng, fix.lat);
        this.travelAt = now;
        this.moveAnchor = { lng: fix.lng, lat: fix.lat, t: now };
    } else if (now - a.t > 20000) {
        this.moveAnchor = { lng: fix.lng, lat: fix.lat, t: now };  // sat still a while: start fresh
    }
};

// back on screen after being minimised / screen off: forget the stale state and lock on to the next fix
RouteFollower.prototype.resume = function () {
    this.resumeAt = Date.now();
    this.pending = null; this.junkUntil = 0; this.lastRaw = null; this.tpCand = null;
    this.stillSince = 0; this.offPts = []; this.jumpCount = 0;
};

RouteFollower.prototype.freeze = function () {
    this.vEst = 0; this.v = 0;
    if (this.s != null) this.targetS = this.s;
};

RouteFollower.prototype.predictedSpeed = function (now) {
    const o = this.o;
    now = now || Date.now();
    const gap = this.lastGoodTime ? (now - this.lastGoodTime) / 1000 : 0;
    if (this.stillSince) return 0; // phone says we're stopped: truck stays put
    // phone went quiet: only keep rolling if we were really driving (overpass on the highway).
    // Slow before the silence = stopped or crawling in traffic, so the truck waits for the next fix.
    const silent = this.lastHeard ? (now - this.lastHeard) / 1000 : gap;
    if (silent > o.silentSec && this.vEst < o.coastMinSpeed) return 0;
    if (gap > o.maxDeadSec) return 0;
    if (this.lastGoodS != null && this.targetS != null && this.targetS - this.lastGoodS > o.maxLead) return 0;
    if (gap > o.holdSec) return this.vEst * Math.exp(-(gap - o.holdSec) / o.decaySec);
    return this.vEst;
};

RouteFollower.prototype.step = function (dt, now) {
    const R = this.route;
    if (!R || this.s == null) return null;
    const o = this.o;
    now = now || Date.now();
    dt = Math.max(0, Math.min(dt, 0.25));
    const vPred = this.predictedSpeed(now);
    this.targetS = Math.min(R.total, this.targetS + vPred * dt);

    // drive toward the target like a car: close the gap over a few seconds, smooth gas and brake
    const err = this.targetS - this.s;
    let desired = vPred + err / o.catchUpSec;
    const cap = err > 60 ? vPred + err / 2.5 : Math.max(vPred * 1.8, vPred + 12, 8);
    desired = Math.max(0, Math.min(desired, cap));
    const dv = desired - this.v;
    // normal driving: gentle gas; catching up after a dead zone: fast-forward along the line in a few seconds
    const accel = err > 60 ? Math.max(o.accel, err / o.catchUpSec) : o.accel;
    const brake = (this.v - desired) > 8 ? Math.max(o.brake, (this.v - desired) * 2) : o.brake;
    this.v += Math.max(-brake * dt, Math.min(accel * dt, dv));
    if (err <= 0.3 && vPred < 0.05) this.v = Math.max(0, this.v - o.brake * dt);
    if (this.v < 0.05 && err <= 0) this.v = 0;
    this.s = Math.min(R.total, this.s + this.v * dt);

    const target = R.bearingAt(this.s, o.headingLookAhead);
    if (this.bearing == null) this.bearing = target;
    const diff = angleDiff(this.bearing, target);
    const maxTurn = o.headingRate * dt;
    this.bearing = normDeg(this.bearing + Math.max(-maxTurn, Math.min(maxTurn, diff)));

    const ll = R.toLngLat(R.pointAt(this.s));
    const gap = this.lastGoodTime ? (now - this.lastGoodTime) / 1000 : 0;
    return { lng: ll[0], lat: ll[1], bearing: this.bearing, progress: this.s, remaining: R.total - this.s, speed: this.v, deadReckoning: gap > 3 || now < this.junkUntil };
};

function apply3DBuildingsLayer(map) {
    if (S3D()) { try { S3D().dress(map); } catch (e) {} return; }
    try {
        if (!map || typeof map.getStyle !== 'function' || typeof map.addLayer !== 'function') return;
        if (map.getLayer('smd-3d-buildings')) return;
        const style = map.getStyle();
        const layers = (style && style.layers) || [];
        const labelLayer = layers.find((l) => l.type === 'symbol' && l.layout && l.layout['text-field']);
        const sourceId = (style && style.sources && style.sources.composite) ? 'composite' : null;
        if (!sourceId) return;
        map.addLayer({
            id: 'smd-3d-buildings',
            source: sourceId,
            'source-layer': 'building',
            filter: ['==', 'extrude', 'true'],
            type: 'fill-extrusion',
            minzoom: 14,
            paint: {
                'fill-extrusion-color': '#94a3b8',
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 14],
                'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
                'fill-extrusion-opacity': 0.65
            }
        }, labelLayer ? labelLayer.id : undefined);
    } catch (e) {}
}

function formatEta(seconds) {
    const mins = Math.max(1, Math.round(seconds / 60));
    if (mins < 60) return mins + ' mins';
    const h = Math.floor(mins / 60), m = mins % 60;
    return m > 0 ? h + ' hr ' + m + ' mins' : h + ' hr';
}

function toast(msg) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#fbbf24;color:#000;font:700 12px sans-serif;padding:10px 16px;border-radius:12px;z-index:99999';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
}

const broadcasting = () => LS.getItem('smd_active_broadcast') === 'true';
const sessionId = () => window.activeSessionId || LS.getItem('smd_session_id');

function getDest() {
    const lat = parseFloat(LS.getItem('smd_dest_lat')), lng = parseFloat(LS.getItem('smd_dest_lng'));
    return (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)) ? null : { lat, lng };
}

window.launchLiveBroadcast = function() {
    const authUser = window.firebase && window.firebase.auth ? window.firebase.auth().currentUser : null;

    const driverName = $('job-driver-name').value.trim();
    const driverPhone = $('job-driver-phone').value.trim();
    const custName = $('job-cust-name').value.trim();
    const custPhone = $('job-cust-phone').value.trim();
    const companyName = $('job-company-name') ? $('job-company-name').value.trim() : '';
    const address = $('job-cust-address').value.trim();

    const destLat = parseFloat(LS.getItem('smd_dest_lat'));
    const destLng = parseFloat(LS.getItem('smd_dest_lng'));

    if (!driverName || !address) {
        alert('Please enter a driver name and destination address.');
        return;
    }

    if (isNaN(destLat) || isNaN(destLng) || (destLat === 0 && destLng === 0)) {
        alert('Please select a valid destination address from autocomplete.');
        return;
    }

    LS.setItem('smd_driver_name', driverName);
    LS.setItem('smd_driver_phone', driverPhone);
    LS.setItem('smd_cust_name', custName);
    LS.setItem('smd_cust_phone', custPhone);
    LS.setItem('smd_company_name', companyName);
    LS.setItem('smd_cust_address', address);
    LS.setItem('smd_active_broadcast', 'true');
    LS.setItem('smd_started_at', String(Date.now()));

    const buffer = new Uint8Array(8);
    window.crypto.getRandomValues(buffer);
    window.activeSessionId = 'smd_' + Array.from(buffer, b => b.toString(16).padStart(2, '0')).join('');
    LS.setItem('smd_session_id', window.activeSessionId);

    const sid = sessionId();
    const database = getDb();

    if (database) {
        window.smdEnsureAuth().then((user) => database.ref('broadcasts/' + sid).set({
            ownerUid: user.uid,
            ownerEmail: (authUser && authUser.email ? String(authUser.email).toLowerCase() : (LS.getItem('smd_user_email') || '').toLowerCase()),
            driverName: driverName,
            driverPhone: driverPhone,
            companyName: companyName,
            destLat: destLat,
            destLng: destLng,
            destAddress: address,
            speed: 0,
            heading: 0,
            timestamp: Date.now()
        })).catch((e) => console.error('Broadcast start failed:', e));
    }

    window.switchView('active-broadcast');
    if (typeof window.startRealTimeTracking === 'function') {
        window.startRealTimeTracking();
    }
};

let geocodeTimer = null;
window.handleAddressInput = async function(value) {
    window.cachedDestLat = null;
    window.cachedDestLng = null;
    LS.removeItem('smd_dest_lat');
    LS.removeItem('smd_dest_lng');

    const suggestions = document.getElementById('address-suggestions');
    if (!suggestions) return;

    clearTimeout(geocodeTimer);
    const query = (value || '').trim();
    if (query.length < 3) {
        suggestions.classList.add('hidden');
        suggestions.style.display = 'none';
        suggestions.innerHTML = '';
        return;
    }

    geocodeTimer = setTimeout(async () => {
        try {
            let items = [];
            const pRes = await fetch('https://photon.komoot.io/api/?q=' + encodeURIComponent(query) + '&limit=5');
            if (pRes.ok) {
                const pData = await pRes.json();
                const feats = (pData && Array.isArray(pData.features)) ? pData.features : [];
                items = feats
                    .filter(f => f && f.geometry && Array.isArray(f.geometry.coordinates) && f.geometry.coordinates.length >= 2)
                    .map(f => {
                        const p = f.properties || {};
                        const label = [p.housenumber, p.street || p.name, p.city || p.district, p.state, p.postcode]
                            .filter(Boolean)
                            .join(', ') || p.name || query;
                        return { name: label, coords: [parseFloat(f.geometry.coordinates[0]), parseFloat(f.geometry.coordinates[1])] };
                    });
            }

            if (items.length === 0 && typeof MAPBOX_TOKEN !== 'undefined' && MAPBOX_TOKEN) {
                const mRes = await fetch('https://api.mapbox.com/geocoding/v5/mapbox.places/' + encodeURIComponent(query) + '.json?access_token=' + MAPBOX_TOKEN + '&autocomplete=true&types=address,poi&limit=5');
                if (mRes.ok) {
                    const mData = await mRes.json();
                    const mFeats = (mData && Array.isArray(mData.features)) ? mData.features : [];
                    items = mFeats
                        .filter(f => f && Array.isArray(f.center) && f.center.length >= 2)
                        .map(f => ({ name: f.place_name || f.text || query, coords: [parseFloat(f.center[0]), parseFloat(f.center[1])] }));
                }
            }

            suggestions.innerHTML = '';
            if (!items || items.length === 0) {
                suggestions.classList.add('hidden');
                suggestions.style.display = 'none';
                return;
            }

            items.forEach(item => {
                const div = document.createElement('div');
                div.className = 'px-3.5 py-2.5 text-xs text-neutral-200 hover:bg-neutral-800 hover:text-amber-400 cursor-pointer border-b border-neutral-800/80 transition font-medium';
                div.textContent = item.name;
                div.onpointerdown = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const addrInput = document.getElementById('job-cust-address');
                    if (addrInput) addrInput.value = item.name;
                    window.cachedDestLng = item.coords[0];
                    window.cachedDestLat = item.coords[1];
                    LS.setItem('smd_dest_lat', window.cachedDestLat);
                    LS.setItem('smd_dest_lng', window.cachedDestLng);
                    suggestions.classList.add('hidden');
                    suggestions.style.display = 'none';
                };
                suggestions.appendChild(div);
            });

            suggestions.classList.remove('hidden');
            suggestions.style.display = 'block';
        } catch (e) {
            console.error('Geocoder lookup error:', e);
        }
    }, 250);
};

const gps = { running: false, last: null, handle: null, lastSend: 0 };
let D = null;
window.__smdDrv = () => D;   // v91: lets the Solo broadcast page's Zoom / Drone buttons reach the live map

function ingest(pos) {
    try { if (typeof window.initDriverActiveMap === 'function' && (!D || !D.map)) window.initDriverActiveMap(); } catch (e) {}
    const c = pos.coords;
    const fix = {
        lat: c.latitude,
        lng: c.longitude,
        speedMs: (c.speed !== null && isFinite(c.speed)) ? c.speed : null,
        heading: (c.heading !== null && isFinite(c.heading)) ? c.heading : null,
        acc: c.accuracy || 0,
        t: pos.timestamp || Date.now()
    };
    fix.speedMph = Math.round((fix.speedMs || 0) * MPS_TO_MPH);
    gps.last = fix;

    let out = { lat: fix.lat, lng: fix.lng, heading: Math.round(fix.heading || 0), speedMph: fix.speedMph };
    if (D && typeof D.handleFix === 'function') {
        out = D.handleFix(fix);
        if (!out) return;
    }
    sendFirebase(out);
}

// Heartbeat: in a dead zone the phone gets no GPS fixes, so nothing would be sent and the customer's
// truck would freeze. Keep sending the truck's rolling spot on the line every 2 s until GPS comes back.
setInterval(() => {
    try {
        if (!broadcasting() || !D || !D.engine || !D.engine.pose || typeof D.engine.output !== 'function') return;
        if (gps.last && Date.now() - gps.last.t < 2500) return;
        if (Date.now() - gps.lastSend < 1900) return;
        sendFirebase(D.engine.output());
    } catch (e) {}
}, 1000);

function sendFirebase(out) {
    const database = getDb();
    if (!out || !broadcasting() || !database) return;
    const sid = sessionId();
    if (!sid) return;
    const now = Date.now();
    if (now - gps.lastSend < 1500) return;
    const lat = Number(out.lat);
    const lng = Number(out.lng);
    if (!isFinite(lat) || !isFinite(lng)) return;
    const speed = (typeof out.speedMph === "number" && isFinite(out.speedMph)) ? Math.round(out.speedMph) : 0;
    const heading = (typeof out.heading === "number" && isFinite(out.heading))
        ? Math.round(out.heading)
        : ((gps && gps.last && typeof gps.last.heading === "number" && isFinite(gps.last.heading)) ? Math.round(gps.last.heading) : 0);
    gps.lastSend = now;

    database.ref("broadcasts/" + sid).update({
        lat: lat,
        lng: lng,
        speed: speed,
        heading: heading,
        acc: (typeof out.acc === "number" && isFinite(out.acc)) ? Math.round(out.acc) : 10,
        paused: false,
        timestamp: now
    }).catch(() => {});
}
function smdSetPaused(hidden) {
    // Native app with background GPS running: the phone keeps sending, so never show "paused".
    if (gps.bgActive) return;
    try {
        const q = new URLSearchParams(window.location.search);
        if (q.get('view') === 'customer' || q.has('session')) return;
        if (!broadcasting()) return;
        const database = getDb();
        const sid = sessionId();
        if (!database || !sid) return;
        if (hidden && D && D.engine && typeof D.engine.freeze === 'function') D.engine.freeze();
        if (!hidden) gps.lastSend = 0;
        database.ref('broadcasts/' + sid).update({ paused: !!hidden, timestamp: Date.now() }).catch(() => {});
    } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    smdSetPaused(hidden);
    if (!hidden) smdLockBackOn();
});
window.addEventListener('pageshow', (e) => { if (e.persisted) smdLockBackOn(); });
window.addEventListener('focus', () => { if (document.visibilityState === 'visible') smdLockBackOn(); });

// v78: the phone pauses (and sometimes kills) the browser's GPS while the screen is off or another app is open.
// When the broadcast screen comes back: restart GPS, ask for a fresh fix NOW, and let the truck lock straight on.
let smdLastLock = 0;
function smdLockBackOn() {
    try {
        const q = new URLSearchParams(window.location.search);
        if (q.get('view') === 'customer' || q.has('session')) return;
        if (!broadcasting() || !gps.running) return;
        const now = Date.now();
        if (now - smdLastLock < 1500) return;  // visibility + focus fire together
        smdLastLock = now;
        if (D && D.engine && typeof D.engine.resume === 'function') D.engine.resume();
        gps.lastSend = 0;
        if (!gps.bgActive) {
            watchBrowserGps(); // fresh watch: the old one may have died while hidden
            if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(ingest, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
            }
        }
        if (D && D.map) setTimeout(() => { try { D.map.resize(); } catch (e) {} }, 150);
    } catch (e) {}
}
window.addEventListener('pagehide', () => smdSetPaused(true));

function setBadge(text, ok) {
    const targets = Array.from(document.querySelectorAll('.smd-gps-badge'));
    const activeView = $('active-broadcast-view');
    if (activeView) {
        const pill = activeView.querySelector('[class*="top-3"][class*="left-3"]');
        if (pill && targets.indexOf(pill) === -1) targets.push(pill);
    }
    targets.forEach((b) => {
        const mode = gps.mode === 'bg' ? ' \u00b7 BG ON' : (gps.mode === 'fg' ? ' \u00b7 BG OFF' : '');
        b.textContent = text + ' \u00b7 ' + ENGINE_VERSION + mode;
        b.style.color = ok ? '#fbbf24' : '#f87171';
    });
}

// ---- Background GPS (installed Android/iPhone app only) ----
// Keeps sending location with the screen off or the app in the background, with a small
// "SeeMyDriver is sharing your location" notification. Works with either plugin:
//   @capgo/background-geolocation (Capacitor 8: start/stop)
//   @capacitor-community/background-geolocation (older: addWatcher/removeWatcher)
function smdBgPlugin() {
    try {
        const C = window.Capacitor;
        if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return null;
        if (C.isPluginAvailable && !C.isPluginAvailable('BackgroundGeolocation')) return null;
        if (typeof C.registerPlugin === 'function') return C.registerPlugin('BackgroundGeolocation');
        return (C.Plugins && C.Plugins.BackgroundGeolocation) || null;
    } catch (e) { return null; }
}

function smdBgFix(loc, err) {
    if (err) {
        console.warn('Background GPS error:', err);
        if (err.code === 'NOT_AUTHORIZED') {
            try { setBadge('Allow location in Settings', false); } catch (e) {}
        }
        return;
    }
    if (!loc || !isFinite(loc.latitude) || !isFinite(loc.longitude)) return;
    ingest({
        coords: {
            latitude: loc.latitude,
            longitude: loc.longitude,
            speed: (loc.speed != null && isFinite(loc.speed)) ? loc.speed : null,
            heading: (loc.bearing != null && isFinite(loc.bearing)) ? loc.bearing : null,
            accuracy: loc.accuracy || 0
        },
        timestamp: loc.time || Date.now()
    });
}

const BG_OPTS = {
    backgroundTitle: 'SeeMyDriver is sharing your location',
    backgroundMessage: 'Your customer can see you on the way. Tap to open.',
    requestPermissions: true,
    stale: false,
    distanceFilter: 0     // keep sending fixes while stopped, so the app knows you're stopped (not a dead zone)
};

// Always clear any leftover tracker first (from an ended trip or a crashed app), then start fresh.
// If it still fails, try once more, and only then fall back to normal GPS.
function watchGps() {
    const BG = smdBgPlugin();
    const kind = BG ? (typeof BG.start === 'function' ? 'start' : (typeof BG.addWatcher === 'function' ? 'watcher' : null)) : null;
    if (!kind) { gps.mode = 'fg'; watchBrowserGps(); return; }
    gps.bgPlugin = BG;
    gps.bgKind = kind;          // set right away so End Broadcast can always stop it
    gps.bgActive = true;        // minimizing during start-up must not mark the trip paused
    gps.mode = 'bg-starting';
    const clear = () => {
        try {
            if (kind === 'start' && typeof BG.stop === 'function') return Promise.resolve(BG.stop()).catch(() => {});
            if (kind === 'watcher' && gps.bgId != null) return Promise.resolve(BG.removeWatcher({ id: gps.bgId })).catch(() => {});
        } catch (e) {}
        return Promise.resolve();
    };
    const begin = () => kind === 'start'
        ? Promise.resolve(BG.start(BG_OPTS, smdBgFix))
        : Promise.resolve(BG.addWatcher(BG_OPTS, smdBgFix)).then((id) => { gps.bgId = id; });
    clear().then(begin)
        .catch((e) => {
            console.warn('Background GPS start failed, retrying:', e);
            return new Promise((r) => setTimeout(r, 1500)).then(clear).then(begin);
        })
        .then(() => { if (gps.running) gps.mode = 'bg'; })
        .catch((e) => {
            console.warn('Background GPS unavailable, using normal GPS:', e);
            gps.bgActive = false;
            gps.mode = 'fg';
            if (gps.running) watchBrowserGps();
        });
}

function stopBackgroundGps() {
    const BG = gps.bgPlugin, kind = gps.bgKind;
    gps.bgActive = false;
    gps.mode = null;
    if (BG) {
        try {
            if (kind === 'start' && typeof BG.stop === 'function') Promise.resolve(BG.stop()).catch(() => {});
            else if (kind === 'watcher' && gps.bgId != null) Promise.resolve(BG.removeWatcher({ id: gps.bgId })).catch(() => {});
        } catch (e) {}
    }
    gps.bgId = null;
}

function watchBrowserGps() {
    if (!navigator.geolocation) return;
    if (gps.handle !== null) { try { navigator.geolocation.clearWatch(gps.handle); } catch (e) {} }
    gps.handle = navigator.geolocation.watchPosition(ingest, (geoErr) => { const msg = (geoErr && geoErr.code === 1) ? 'GPS permission denied' : ((geoErr && geoErr.code === 3) ? 'GPS timeout' : 'GPS unavailable'); console.warn('Geolocation error:', geoErr); try { setBadge(msg, false); } catch (e) {} }, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
    });
}

window.startRealTimeTracking = function () {
    try { if (typeof window.initDriverActiveMap === 'function' && (!D || !D.map)) window.initDriverActiveMap(); } catch (e) {}
    [150, 500, 1000].forEach((ms) => {
        setTimeout(() => { try { if (D && D.map && typeof D.map.resize === 'function') D.map.resize(); } catch (e) {} }, ms);
    });
    if (gps.running) return;
    gps.running = true;
    watchGps();
};

window.stopRealTimeTracking = function () {
    gps.running = false;
    stopBackgroundGps();
    if (gps.handle !== null) {
        try { navigator.geolocation.clearWatch(gps.handle); } catch (e) {}
        gps.handle = null;
    }
    LS.removeItem('smd_active_broadcast');
};

function createTruckElement() {
    const el = document.createElement('div');
    el.className = 'pro-vehicle-marker';
    el.style.cssText = 'width:38px;height:56px;filter:drop-shadow(0px 8px 12px rgba(0,0,0,0.55));pointer-events:none;';
    el.innerHTML = `<svg viewBox="0 0 24 36" width="38" height="56" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="8" width="4" height="8" rx="1.5" fill="#030712" stroke="#fbbf24" stroke-width="0.75"/>
  <rect x="19" y="8" width="4" height="8" rx="1.5" fill="#030712" stroke="#fbbf24" stroke-width="0.75"/>
  <rect x="1" y="24" width="4" height="8" rx="1.5" fill="#030712" stroke="#fbbf24" stroke-width="0.75"/>
  <rect x="19" y="24" width="4" height="8" rx="1.5" fill="#030712" stroke="#fbbf24" stroke-width="0.75"/>
  <rect x="3.5" y="11" width="17" height="22" rx="3" fill="#1f2937" stroke="#fbbf24" stroke-width="1.25"/>
  <rect x="3.5" y="20" width="17" height="4" fill="#f59e0b"/>
  <line x1="3.5" y1="22" x2="20.5" y2="22" stroke="#ffffff" stroke-width="1" opacity="0.9"/>
  <path d="M5.5 11H18.5V5C18.5 3.34315 17.1569 2 15.5 2H8.5C6.84315 2 5.5 3.34315 5.5 5V11Z" fill="#111827" stroke="#374151" stroke-width="1.25"/>
  <path d="M7 7.5H17L16 4H8L7 7.5Z" fill="#38bdf8" fill-opacity="0.95" stroke="#bae6fd" stroke-width="0.75"/>
  <circle cx="6.5" cy="3" r="1.25" fill="#fbbf24"/>
  <circle cx="17.5" cy="3" r="1.25" fill="#fbbf24"/>
</svg>`;
    return el;
}

function createPinElement() {
    if (S3D()) return S3D().pinElement('DROP-OFF');
    const el = document.createElement('div');
    el.textContent = '📍';
    el.style.cssText = 'font-size:28px;line-height:28px;';
    return el;
}

// Route lookup: Mapbox Directions first (built for business use), free OSRM demo server as a backup.
async function getDirections(fromLng, fromLat, toLng, toLat, heading, accuracy) {
    const pair = fromLng + ',' + fromLat + ';' + toLng + ',' + toLat;
    const token = window.MAPBOX_TOKEN || MAPBOX_TOKEN;
    // v78: tell the router which way we're driving, so it starts us on our own road (not a side street next to it)
    const hasHeading = typeof heading === 'number' && isFinite(heading);
    const extra = hasHeading
        ? '&bearings=' + Math.round(normDeg(heading)) + ',45;&radiuses=' + Math.round(Math.max(20, Math.min(60, accuracy || 25))) + ';unlimited'
        : '';
    if (token) {
        try {
            const res = await fetch('https://api.mapbox.com/directions/v5/mapbox/driving/' + pair + '?geometries=geojson&overview=full' + extra + '&access_token=' + encodeURIComponent(token));
            if (res.ok) {
                const data = await res.json();
                if (data && data.code === 'Ok' && data.routes && data.routes[0] && data.routes[0].geometry && Array.isArray(data.routes[0].geometry.coordinates) && data.routes[0].geometry.coordinates.length > 1) return data;
            }
        } catch (e) {}
    }
    try {
        const res = await fetch('https://router.project-osrm.org/route/v1/driving/' + pair + '?overview=full&geometries=geojson' + extra);
        return await res.json();
    } catch (e) {
        return null;
    }
}

function createTripEngine(map, opts) {
    const dest = (opts && opts.dest) || null;
    const E = {
        running: true, follow: true, raf: 0,
        route: null, routeLoading: false, routeRetryAt: 0, lastRerouteAt: 0,
        marker: null, hasFix: false, snapped: false,
        speedMs: 0, lastFrame: 0, lastLine: 0,
        arrived: false, arriveCount: 0,
        pose: null,
        rawLng: 0, rawLat: 0, rawAcc: 999,
        preLng: null, preLat: null, preBearing: 0,
        drawLng: 0, drawLat: 0
    };

    const F = new RouteFollower(function (fix) { requestReroute(fix.lng, fix.lat); });
    E.follower = F;

    let currentDest = (dest && isFinite(Number(dest.lat)) && isFinite(Number(dest.lng)) && !(Number(dest.lat) === 0 && Number(dest.lng) === 0))
        ? { lat: Number(dest.lat), lng: Number(dest.lng) }
        : null;

    function getActiveDest() {
        if (currentDest && isFinite(currentDest.lat) && isFinite(currentDest.lng)) return currentDest;
        if (typeof getDest === 'function') {
            const gd = getDest();
            if (gd && isFinite(Number(gd.lat)) && isFinite(Number(gd.lng)) && !(Number(gd.lat) === 0 && Number(gd.lng) === 0)) {
                currentDest = { lat: Number(gd.lat), lng: Number(gd.lng) };
                return currentDest;
            }
        }
        if (typeof C !== 'undefined' && C && C.destMarker && typeof C.destMarker.getLngLat === 'function') {
            const ll = C.destMarker.getLngLat();
            if (ll && isFinite(ll.lat) && isFinite(ll.lng)) {
                currentDest = { lat: Number(ll.lat), lng: Number(ll.lng) };
                return currentDest;
            }
        }
        return null;
    }

    function drawRoute(coords, attempt) {
        if (!E.running || !map) return;
        const data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } };
        try {
            const src = map.getSource('smd-route-src');
            if (src) {
                src.setData(data);
            } else if (typeof map.addSource === 'function' && typeof map.addLayer === 'function') {
                map.addSource('smd-route-src', { type: 'geojson', data: data });
                if (S3D()) S3D().routeLayers(map, 'smd-route-src', 'smd-route-line');
                else map.addLayer({
                    id: 'smd-route-line', type: 'line', source: 'smd-route-src',
                    layout: { 'line-join': 'round', 'line-cap': 'round' },
                    paint: { 'line-color': '#2563eb', 'line-width': 6, 'line-opacity': 0.94 }
                });
            }
        } catch (e) {
            if ((attempt || 0) < 25) setTimeout(() => drawRoute(coords, (attempt || 0) + 1), 300);
        }
    }

    async function fetchRoute(fromLng, fromLat) {
        const dPt = getActiveDest();
        if (!dPt || E.routeLoading || !E.running) return;
        E.routeLoading = true;
        try {
            const recentHeading = (F.travelAt && Date.now() - F.travelAt < 20000) ? F.travelBearing : null;
            const data = await getDirections(fromLng, fromLat, dPt.lng, dPt.lat, recentHeading, E.rawAcc);
            if (!E.running) return;
            if (data && data.code === 'Ok' && data.routes && data.routes[0] && data.routes[0].geometry && Array.isArray(data.routes[0].geometry.coordinates) && data.routes[0].geometry.coordinates.length > 1) {
                const r = data.routes[0];
                const coords = r.geometry.coordinates;
                // place the truck on the new line from the best position we have
                const hint = (E.rawAcc <= 60) ? { lng: E.rawLng, lat: E.rawLat } : (E.pose ? { lng: E.pose.lng, lat: E.pose.lat } : null);
                F.setRoute(coords, hint);
                E.route = { length: F.route.total, duration: r.duration || 0 };
                E.snapped = true;
                E.lastLine = 0;
                drawRoute(coords, 0);
                E.routeCoords = coords;
                if (S3D()) { try { S3D().plantTrees(map, coords, hint ? [hint.lng, hint.lat] : coords[0]); } catch (e) {} }
            } else {
                E.routeRetryAt = performance.now() + 4000;
            }
        } catch (e) {
            E.routeRetryAt = performance.now() + 4000;
        } finally {
            E.routeLoading = false;
        }
    }

    function requestReroute(lng, lat) {
        const now = performance.now();
        if (E.arrived || !getActiveDest() || now - E.lastRerouteAt < 10000) return;
        E.lastRerouteAt = now;
        fetchRoute(lng, lat);
    }

    function updateLine(now) {
        if (!F.route || F.s == null || !map || now - E.lastLine < 200) return;
        E.lastLine = now;
        try {
            const src = map.getSource('smd-route-src');
            if (!src) return;
            if (E.arrived || F.route.total - F.s < 25) {
                src.setData({ type: 'FeatureCollection', features: [] });
                return;
            }
            src.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: F.route.coordsAfter(F.s) } });
        } catch (e) {}
    }

    function applyCameraFollow(lng, lat, bearing) {
        if (E.drone) {
            // drone camera owns the view while following; Fit Both / user release hands the map back
            E.drone.flat = window.is3DMode === false;
            if (E.follow && Date.now() >= (window.__smdFitLockUntil || 0)) E.drone.track({ lng: lng, lat: lat, bearing: bearing });
            else E.drone.release();
            return;
        }
        if (!E.follow || !map) return;
        if (Date.now() < (window.__smdFitLockUntil || 0)) return;
        try {
            const flat = window.is3DMode === false;
            const targetPitch = flat ? 0 : ((opts && opts.camera && typeof opts.camera.pitch === 'number') ? opts.camera.pitch : CHASE_PITCH);
            // drone-style chase camera: sits behind the vehicle and turns with the road (smoothly)
            const now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - (E.camT || now)) / 1000));
            E.camT = now;
            if (flat) E.camBrg = 0;
            else if (E.camBrg == null) E.camBrg = bearing;
            else E.camBrg = normDeg(E.camBrg + angleDiff(E.camBrg, bearing) * (1 - Math.exp(-dt / 0.9)));
            const curPitch = map.getPitch ? map.getPitch() : targetPitch;
            const pitchNow = curPitch + (targetPitch - curPitch) * (1 - Math.exp(-dt / 0.5));
            // look a little ahead of the vehicle so the road in front is on screen
            const lead = flat ? 0 : 22 * Math.pow(2, 17 - (map.getZoom ? map.getZoom() : 17));
            const th = E.camBrg * Math.PI / 180;
            const cLat = lat + Math.cos(th) * lead / 110574;
            const cLng = lng + Math.sin(th) * lead / (Math.cos(lat * Math.PI / 180) * 111320);
            if (typeof map.jumpTo === 'function') map.jumpTo({ center: [cLng, cLat], pitch: pitchNow, bearing: E.camBrg });
            else if (typeof map.setCenter === 'function') map.setCenter([lng, lat]);
        } catch (e) {}
    }

    function ensureMarker(pose) {
        if (E.marker || typeof mapboxgl === 'undefined' || !map) return;
        if (S3D() && !E.drone) {
            E.drone = S3D().drone(map, { zoom: CHASE_ZOOM, pitch: CHASE_PITCH, onButton: () => { E.follow = true; window.__smdFitLockUntil = 0; } });
            E.drone.button();
        }
        E.marker = S3D()
            ? S3D().vehicleMarker(map, { kind: window.SMD_VEHICLE_KIND || 'monster', colors: window.SMD_VEHICLE_COLORS || null }).setLngLat([pose.lng, pose.lat])
            : new mapboxgl.Marker({ element: createTruckElement(), rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([pose.lng, pose.lat]);
        if (typeof E.marker.setRotation === 'function') E.marker.setRotation(pose.bearing);
        E.marker.addTo(map);
        const cam = Object.assign({ center: [pose.lng, pose.lat], zoom: CHASE_ZOOM }, (opts && opts.camera) || {});
        cam.bearing = pose.bearing; E.camBrg = pose.bearing;
        try { if (typeof map.jumpTo === 'function') map.jumpTo(cam); } catch (e) {}
    }

    function frame(now) {
        if (!E.running) return;
        E.raf = requestAnimationFrame(frame);
        const dt = Math.min(0.1, Math.max(0.001, (now - E.lastFrame) / 1000));
        E.lastFrame = now;
        if (!E.hasFix) return;

        let pose = null;
        if (F.route && F.s != null) {
            pose = F.step(dt);
        } else if (E.preLng != null) {
            // no route yet (still loading): ease toward the last decent GPS point
            const k = 1 - Math.exp(-dt / 0.6);
            E.drawLng += (E.preLng - E.drawLng) * k;
            E.drawLat += (E.preLat - E.drawLat) * k;
            pose = { lng: E.drawLng, lat: E.drawLat, bearing: E.preBearing, speed: E.speedMs };
        }
        if (!pose) return;
        // on-screen glide: if the truck's spot ever jumps (re-route, confirmed jump), slide there instead of teleporting
        if (E.vis) {
            const jump = distM(E.vis[0], E.vis[1], pose.lng, pose.lat);
            if (jump > 10 && jump < 3000) {
                const k = 1 - Math.exp(-dt / 0.3);
                E.vis = [E.vis[0] + (pose.lng - E.vis[0]) * k, E.vis[1] + (pose.lat - E.vis[1]) * k];
            } else E.vis = [pose.lng, pose.lat];
        } else E.vis = [pose.lng, pose.lat];
        pose = Object.assign({}, pose, { lng: E.vis[0], lat: E.vis[1] });
        E.pose = pose;
        E.drawLng = pose.lng; E.drawLat = pose.lat;

        ensureMarker(pose);
        if (E.marker) {
            E.marker.setLngLat([pose.lng, pose.lat]);
            if (typeof E.marker.setRotation === 'function') E.marker.setRotation(pose.bearing);
        }
        updateLine(now);
        if (S3D() && E.routeCoords) { try { S3D().keepTrees(map, E.routeCoords, [pose.lng, pose.lat]); } catch (e) {} }
        applyCameraFollow(pose.lng, pose.lat, pose.bearing);
    }

    function reportedSpeedMs() {
        if (F.route && F.s != null) return F.predictedSpeed(Date.now());
        return E.speedMs;
    }

    function output() {
        const p = E.pose;
        if (!p) {
            return { lat: E.rawLat, lng: E.rawLng, heading: Math.round(E.preBearing), speedMph: Math.round(E.speedMs * MPS_TO_MPH), snapped: false, acc: Math.round(E.rawAcc) };
        }
        return {
            lat: p.lat,
            lng: p.lng,
            heading: Math.round(normDeg(p.bearing)),
            speedMph: Math.round(reportedSpeedMs() * MPS_TO_MPH),
            snapped: !!F.route,
            acc: F.route ? 10 : Math.round(E.rawAcc)
        };
    }

    E.output = function () { return output(); };
    E.inDeadZone = function () { return !!(F.route && F.inDeadZone()); };

    E.feed = function (fix) {
        if (!E.running || !fix || !isFinite(fix.lat) || !isFinite(fix.lng)) return null;
        const now = performance.now();
        const fixLat = Number(fix.lat), fixLng = Number(fix.lng);
        const acc = (typeof fix.acc === 'number' && isFinite(fix.acc) && fix.acc >= 0) ? fix.acc : 10;

        let spRaw = (fix.speedMs !== null && fix.speedMs !== undefined && isFinite(fix.speedMs) && fix.speedMs >= 0)
            ? fix.speedMs
            : ((typeof fix.speed === 'number' && isFinite(fix.speed) && fix.speed >= 0) ? fix.speed : null);
        if (acc <= FOLLOW_CFG.weakAccuracy && spRaw !== null) {
            const sp = E.hasFix ? E.speedMs * 0.4 + spRaw * 0.6 : spRaw;
            E.speedMs = sp < 0.8 ? 0 : sp;
        }

        E.rawLng = fixLng; E.rawLat = fixLat; E.rawAcc = acc;
        const dPt = getActiveDest();

        if (!E.hasFix) {
            E.hasFix = true;
            E.drawLng = E.preLng = fixLng;
            E.drawLat = E.preLat = fixLat;
            E.preBearing = dPt ? bearingBetween(fixLng, fixLat, dPt.lng, dPt.lat) : 0;
            E.lastFrame = now;
            E.raf = requestAnimationFrame(frame);
            F.pushFix({ lat: fixLat, lng: fixLng, accuracy: acc, speed: spRaw });
            E.firstFixAt = now;
            if (dPt && acc <= 50) fetchRoute(fixLng, fixLat);   // v78: rough first guess? wait a moment for a real GPS fix
            return output();
        }

        if (acc <= FOLLOW_CFG.weakAccuracy) { E.preLng = fixLng; E.preLat = fixLat; }

        if (dPt && !F.route && !E.routeLoading && now >= (E.routeRetryAt || 0) && (acc <= 50 || (now - (E.firstFixAt || now) > 6000 && acc <= 150))) {
            fetchRoute(fixLng, fixLat);
        }

        F.pushFix({ lat: fixLat, lng: fixLng, accuracy: acc, speed: spRaw });

        if (dPt && acc <= 60) {
            const dd = distM(fixLng, fixLat, dPt.lng, dPt.lat);
            if (dd < 40 && E.speedMs < 3) { if (++E.arriveCount >= 2) E.arrived = true; }
            else if (dd > 120) { E.arrived = false; E.arriveCount = 0; }
            else if (dd >= 40) { E.arriveCount = 0; }
        }

        return output();
    };

    E.position = function () {
        if (E.pose && isFinite(E.pose.lat) && isFinite(E.pose.lng)) return { lat: E.pose.lat, lng: E.pose.lng };
        if (E.hasFix && isFinite(E.rawLat) && isFinite(E.rawLng)) return { lat: E.rawLat, lng: E.rawLng };
        return null;
    };

    E.freeze = function () { F.freeze(); E.speedMs = 0; };
    E.resume = function () { F.resume(); E.follow = true; };

    E.setDest = function (d) {
        if (d && isFinite(Number(d.lat)) && isFinite(Number(d.lng)) && !(Number(d.lat) === 0 && Number(d.lng) === 0)) {
            currentDest = { lat: Number(d.lat), lng: Number(d.lng) };
        }
    };

    E.remaining = function () {
        const pos = E.position();
        const activeDest = getActiveDest();
        if (!pos || !activeDest) return null;
        if (E.arrived) return { meters: 0, seconds: 0 };
        if (F.route && F.s != null && E.route) {
            const meters = Math.max(0, F.route.total - F.s);
            const seconds = E.route.duration > 0 ? Math.max(1, Math.round(E.route.duration * (meters / Math.max(1, F.route.total)))) : Math.max(1, Math.round(meters / 12));
            return { meters: meters, seconds: seconds };
        }
        const rawMeters = Math.max(0, distM(pos.lng, pos.lat, activeDest.lng, activeDest.lat));
        if (rawMeters <= 50) return { meters: 0, seconds: 0 };
        const effSpeedMs = (E.speedMs > 1.5) ? E.speedMs : (30 / MPS_TO_MPH);
        return { meters: rawMeters, seconds: Math.max(1, Math.round(rawMeters / effSpeedMs)) };
    };

    E.destroy = function () {
        E.running = false;
        if (E.drone) { try { E.drone.destroy(); } catch (e) {} E.drone = null; }
        if (E.raf) { try { cancelAnimationFrame(E.raf); } catch (e) {} E.raf = 0; }
        if (E.marker) { try { E.marker.remove(); } catch (e) {} E.marker = null; }
        try {
            if (map) {
                if (S3D()) S3D().removeRoute(map, 'smd-route-line');
                if (map.getLayer && map.getLayer('smd-route-line')) map.removeLayer('smd-route-line');
                if (map.getSource && map.getSource('smd-route-src')) map.removeSource('smd-route-src');
            }
        } catch (e) {}
    };

    return E;
}

function teardownDriver() {
    if (D) {
        try { if (D.engine) D.engine.destroy(); } catch (e) {}
        try { clearInterval(D.timer); } catch (e) {}
        try { if (D.map) D.map.remove(); } catch (e) {}
    }
    try { const box = $('driver-map-container'); if (box) box.innerHTML = ''; } catch (e) {}
    D = null;
}

window.initDriverActiveMap = function () {
    const box = $('driver-map-container');
    if (!box) return;
    teardownDriver();
    box.style.width = '100%';
    box.style.height = '100%';
    window.is3DMode = true;

    const dest = getDest();
    let map;
    try {
        if (typeof mapboxgl !== 'undefined' && !mapboxgl.accessToken) { mapboxgl.accessToken = window.MAPBOX_TOKEN || 'pk.eyJ1Ijoic29ubnlqb25lczIwMTQiLCJhIjoiY212NHExMmxjMTBmODJ3cHh5cmcxbmZyZSJ9.wq8EANp8vooYz3gE2o4Krg'; }
        map = new mapboxgl.Map({
            container: box,
            style: LIGHT_STREETS_STYLE,
            center: dest ? [dest.lng, dest.lat] : [-95.3698, 29.7604],
            zoom: CHASE_ZOOM, pitch: CHASE_PITCH, bearing: 0, maxPitch: 70, antialias: true
        });
        try { window.soloMap = map; window.map = map; if (box) box._mapboxMap = map; } catch (e) {}
        if (S3D()) S3D().dress(map);
} catch (err) {
        console.error('initDriverActiveMap failed:', err);
        try { setBadge('Map error: ' + (err && err.message ? err.message : 'init failed'), false); } catch (e) {}
        D = { map: null, engine: null, timer: null };
        return;
    }

    map.addControl(new mapboxgl.NavigationControl(), 'top-right');

    ['dragstart', 'zoomstart', 'touchstart', 'wheel'].forEach(evt => {
        map.on(evt, () => {
            if (D && D.engine && !D.engine.drone) D.engine.follow = false;
        });
    });

    if (dest) new mapboxgl.Marker({ element: createPinElement() }).setLngLat([dest.lng, dest.lat]).addTo(map);

    const engine = createTripEngine(map, { dest: dest, camera: { pitch: CHASE_PITCH } });
    D = {
        map: map,
        engine: engine,
        timer: setInterval(() => {
            if (!gps.last || Date.now() - gps.last.t > 8000) setBadge(!engine.pose ? 'GPS: waiting for signal\u2026' : (engine.pose.speed > 0.5 ? 'No signal \u00b7 truck rolling on route' : 'Stopped \u00b7 holding position'), !!engine.pose);
        }, 2000),
        handleFix(fix) {
            const out = engine.feed(fix);
            const accVal = Math.round((fix && fix.acc) || 0);
            if (out || (fix && isFinite(fix.lat) && isFinite(fix.lng))) {
                const spd = $('driver-map-speed');
                if (spd && out) spd.textContent = out.speedMph + ' mph';
                setBadge(engine.inDeadZone() ? 'Weak signal \u00b7 holding the line' : (accVal > 0 ? ('GPS \u00b1' + accVal + ' m') : 'GPS LOCK'), true);
            }
            return out;
        }
    };

    map.on('load', () => {
        map.resize();
        apply3DBuildingsLayer(map);
    });
    setTimeout(() => { try { map.resize(); } catch (e) {} }, 150);
    setTimeout(() => { try { map.resize(); apply3DBuildingsLayer(map); } catch (e) {} }, 450);
    if (gps.last && Date.now() - gps.last.t < 30000) D.handleFix(gps.last);
};


window.toggleDriver3D = function () {
        const m = (typeof resolveMobileMap === 'function' && resolveMobileMap()) ||
            (D && D.map) || window.soloMap || window.__smdSoloMap || window.map;
        if (!m || typeof m.easeTo !== 'function') return;
        window.is3DMode = (window.is3DMode === false) ? true : false;
        const btn = $('driver-3d-btn');
        if (btn) btn.textContent = window.is3DMode ? '\u{1F310} 3D: ON' : '\u{1F310} 3D: OFF';
        if (window.is3DMode) {
            try { if (typeof apply3DBuildingsLayer === 'function') apply3DBuildingsLayer(m); } catch (e) {}
            m.easeTo({ pitch: CHASE_PITCH, duration: 400 });
        } else {
            m.easeTo({ pitch: 0, bearing: 0, duration: 400 });
        }
    };

function resolveMobileMap() {
    if (typeof D !== "undefined" && D && D.map && typeof D.map.easeTo === "function") return D.map;
    if (window.soloMap && typeof window.soloMap.easeTo === "function") return window.soloMap;
    if (window.__smdSoloMap && typeof window.__smdSoloMap.easeTo === "function") return window.__smdSoloMap;
    if (window.map && typeof window.map.easeTo === "function") return window.map;
    const box = $("driver-map-container");
    if (box && box._mapboxMap && typeof box._mapboxMap.easeTo === "function") return box._mapboxMap;
    return null;
}

function resolveDriverPos(m) {
    if (typeof D !== "undefined" && D && D.engine && typeof D.engine.position === "function") {
        const p = D.engine.position();
        if (p && isFinite(p.lng) && isFinite(p.lat)) return p;
    }
    if (typeof gps !== "undefined" && gps && gps.last && isFinite(gps.last.lng) && isFinite(gps.last.lat)) {
        return { lng: Number(gps.last.lng), lat: Number(gps.last.lat) };
    }
    const lat = parseFloat(LS.getItem("smd_lat") || LS.getItem("smd_driver_lat"));
    const lng = parseFloat(LS.getItem("smd_lng") || LS.getItem("smd_driver_lng"));
    if (isFinite(lat) && isFinite(lng)) return { lng, lat };
    if (m && typeof m.getCenter === "function") {
        const c = m.getCenter();
        if (c && isFinite(c.lng) && isFinite(c.lat)) return { lng: c.lng, lat: c.lat };
    }
    return null;
}

window.recenterDriverMap = function () {
    const m = resolveMobileMap();
    if (!m) return;
    if (typeof D !== "undefined" && D && D.engine) { D.engine.follow = true; if (D.engine.drone) D.engine.drone.recenter(); }
    const pos = resolveDriverPos(m);
    if (typeof m.stop === "function") m.stop();
    if (pos) {
        m.easeTo({ center: [pos.lng, pos.lat], zoom: CHASE_ZOOM, pitch: (window.is3DMode === false) ? 0 : CHASE_PITCH, duration: 450 });
    }
};

window.fitDriverMap = function () {
    const m = resolveMobileMap();
    if (!m || typeof mapboxgl === "undefined") return;
    const pos = resolveDriverPos(m);
    const dest = typeof getDest === "function" ? getDest() : null;
    if (typeof D !== "undefined" && D && D.engine) D.engine.follow = false;
    if (typeof m.stop === "function") m.stop();
    if (pos && dest && typeof m.fitBounds === "function") {
        const bounds = new mapboxgl.LngLatBounds();
        bounds.extend([pos.lng, pos.lat]);
        bounds.extend([dest.lng, dest.lat]);
        m.fitBounds(bounds, { padding: { top: 70, bottom: 85, left: 55, right: 55 }, maxZoom: 15.5, bearing: 0, pitch: 0, duration: 500 });
    } else if (pos) {
        m.easeTo({ center: [pos.lng, pos.lat], zoom: CHASE_ZOOM, pitch: (window.is3DMode === false) ? 0 : CHASE_PITCH, duration: 450 });
    } else if (dest) {
        m.easeTo({ center: [dest.lng, dest.lat], zoom: 15, bearing: 0, pitch: 0, duration: 450 });
    }
};
window.openDriverDirections = function () {
    const dest = getDest();
    if (dest) window.open('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + dest.lat + ',' + dest.lng, '_blank');
};

window.copyTrackingLink = async function () {
    const u = 'https://www.seemydriver.com/?view=customer&session=' + sessionId();
    try { await navigator.clipboard.writeText(u); } catch (e) {}
    toast('Tracking link copied');
};

window.textTrackingLink = function () {
    const u = 'https://www.seemydriver.com/?view=customer&session=' + sessionId();
    const phone = (LS.getItem('smd_cust_phone') || '').replace(/[^\d+]/g, '');
    const name = LS.getItem('smd_driver_name') || 'Your driver';
    const a = document.createElement('a');
    a.href = 'sms:' + phone + '?body=' + encodeURIComponent(name + ' is on the way. Track live: ' + u);
    document.body.appendChild(a);
    a.click();
    a.remove();
};

window.endBroadcastAndHome = function () {
    try {
        if (typeof confirm === "function" && !confirm("End this broadcast?")) return;
    } catch (e) {}
    const sid = typeof sessionId === "function" ? sessionId() : null;
    const database = typeof getDb === "function" ? getDb() : null;
    if (sid && database) {
        try { database.ref("broadcasts/" + sid).update({ ended: true, timestamp: Date.now() }).catch(() => {}); } catch (e) {}
    }
    try { if (typeof window.stopRealTimeTracking === "function") window.stopRealTimeTracking(); } catch (e) {}
    try { if (typeof teardownDriver === "function") teardownDriver(); } catch (e) {}
    try { gps.last = null; } catch (e) {}
    try {
        LS.removeItem("smd_active_broadcast");
        LS.removeItem("smd_dest_lat");
        LS.removeItem("smd_dest_lng");
        LS.removeItem("smd_session_id");
    } catch (e) {}
    window.activeSessionId = undefined;
    try { if (typeof window.switchView === "function") window.switchView("job-setup-view"); } catch (e) {}
};

let C = null;
window.__smdCust = () => C;   // v91: lets the customer page's Zoom / Drone buttons reach the live map
function teardownCustomer() {
    if (!C) return;
    try { C.ref.off('value', C.cb); } catch (e) {}
    try { clearInterval(C.timer); } catch (e) {}
    try { if (C.engine) C.engine.destroy(); } catch (e) {}
    try { C.map.remove(); } catch (e) {}
    C = null;
}

window.playCustomerAudio = function () {
    if (!window.speechSynthesis) return;
    const etaText = (document.getElementById('cust-eta-sub') && document.getElementById('cust-eta-sub').textContent.trim()) || '';
    const distText = (document.getElementById('cust-distance') && document.getElementById('cust-distance').textContent.trim()) || '';

    const hasEta = etaText && etaText !== '--';
    const hasDist = distText && distText !== '--';

    let text = '';
    if (hasEta && hasDist) {
        text = `Estimated arrival in ${etaText}, ${distText} away.`;
    } else if (hasEta) {
        text = `Estimated arrival in ${etaText}.`;
    } else if (hasDist) {
        text = `${distText} away.`;
    } else {
        text = 'Estimated arrival is not available yet.';
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(v => v.lang && v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha') || v.name.includes('English')));
    if (preferredVoice) utterance.voice = preferredVoice;

    window.speechSynthesis.speak(utterance);
};

window.initCustomerMapLive = function () {
    const box = $('customer-map-container');
    if (!box) return;
    teardownCustomer();

    const q = new URLSearchParams(window.location.search);
    const sid = q.get('session') || q.get('sid') || q.get('s');
    const head = $('cust-driver-header'), etaEl = $('cust-eta-sub'), distEl = $('cust-distance');
    const speedEl = $('cust-speed'), pill = $('cust-status-pill');
    const callBtn = $('cust-call-btn'), msgBtn = $('cust-msg-btn');
    if (!sid) { if (head) head.textContent = 'Invalid tracking link'; return; }

    const database = getDb();
    if (!database) return;

    let map;
    try {
        if (typeof mapboxgl !== 'undefined' && !mapboxgl.accessToken) { mapboxgl.accessToken = window.MAPBOX_TOKEN || 'pk.eyJ1Ijoic29ubnlqb25lczIwMTQiLCJhIjoiY212NHExMmxjMTBmODJ3cHh5cmcxbmZyZSJ9.wq8EANp8vooYz3gE2o4Krg'; }
        map = new mapboxgl.Map({ container: box, style: LIGHT_STREETS_STYLE, center: [-95.3698, 29.7604], zoom: 14, pitch: CHASE_PITCH, bearing: 0, maxPitch: 70, antialias: true });
        if (S3D()) S3D().dress(map);
    } catch (err) {
        return;
    }
    map.addControl(new mapboxgl.NavigationControl(), 'top-right');

    ['dragstart', 'zoomstart', 'touchstart', 'wheel'].forEach(evt => {
        map.on(evt, () => {
            if (C && C.engine && !C.engine.drone) C.engine.follow = false;
        });
    });

    map.on('load', () => {
        apply3DBuildingsLayer(map);
        map.resize();
    });

    const me = C = { map: map, engine: null, destMarker: null, ref: null, cb: null, timer: null, lastTs: null, lastChange: Date.now(), ended: false };

    function setPill(text, tone) {
        if (!pill) return;
        const tones = {
            ok: 'inline-flex items-center gap-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-bold px-3 py-1 rounded-full mt-2',
            warn: 'inline-flex items-center gap-1.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-bold px-3 py-1 rounded-full mt-2'
        };
        pill.className = tones[tone];
        pill.textContent = text;
    }

    function handleData(data) {
        if (C !== me || !data) return;

        if (data.companyName) {
            window.activeCompanyName = data.companyName;
            LS.setItem('smd_company_name', data.companyName);
        } else {
            window.activeCompanyName = '';
            LS.removeItem('smd_company_name');
        }

        const resolvedName = resolveDriverName(data.driverName, urlDriver);
        data.driverName = resolvedName;
        if (head) head.textContent = resolvedName;
        if (data.driverPhone) {
            const tel = String(data.driverPhone).replace(/[^\d+]/g, '');
            if (callBtn) callBtn.href = 'tel:' + tel;
            if (msgBtn) msgBtn.href = 'sms:' + tel;
        }

        const dLat = parseFloat(data.destLat), dLng = parseFloat(data.destLng);
        const rawDest = (isFinite(dLat) && isFinite(dLng) && !(dLat === 0 && dLng === 0)) ? { lat: dLat, lng: dLng } : null;
        const dest = rawDest || ((typeof getDest === 'function') ? getDest() : null);
        if (dest && !me.destMarker) {
            me.destMarker = new mapboxgl.Marker({ element: createPinElement() }).setLngLat([dest.lng, dest.lat]).addTo(map);
        }

        if (data.ended) {
            me.ended = true;
            if (head) head.textContent = resolveDriverName(data.driverName, urlDriver) + ' \u2014 trip ended';
            setPill('Trip ended', 'warn');
            return;
        }

        const lat = parseFloat(data.lat), lng = parseFloat(data.lng);
        if (!isFinite(lat) || !isFinite(lng)) {
            setPill('Waiting for the driver\u2019s location\u2026', 'warn');
            return;
        }

        if (data.timestamp !== me.lastTs) { me.lastTs = data.timestamp; me.lastChange = Date.now(); }
        if (!me.engine) me.engine = createTripEngine(map, { dest: dest, camera: { pitch: CHASE_PITCH } });
        if (dest && typeof me.engine.setDest === 'function') me.engine.setDest(dest);

        me.paused = data.paused === true;
        if (me.paused) {
            if (typeof me.engine.freeze === 'function') me.engine.freeze();
            setPill('Driver\u2019s location paused', 'warn');
            if (speedEl) speedEl.textContent = '0 mph';
            return;
        }
        const mph = Number(data.speed) || 0;
        const fbAcc = Number(data.acc);
        me.engine.feed({ lat: lat, lng: lng, speedMs: mph / MPS_TO_MPH, acc: (isFinite(fbAcc) && fbAcc > 0) ? fbAcc : 10 });
        if (speedEl) speedEl.textContent = Math.round(mph) + ' mph';

        let rem = null;
        try { rem = me.engine && typeof me.engine.remaining === 'function' ? me.engine.remaining() : null; } catch (e) { rem = null; }
        if (!rem) {
            const fbDest = dest || ((typeof getDest === 'function') ? getDest() : null) || (() => {
                try {
                    const ll = me.destMarker && typeof me.destMarker.getLngLat === 'function' ? me.destMarker.getLngLat() : null;
                    return (ll && isFinite(ll.lat) && isFinite(ll.lng)) ? { lat: ll.lat, lng: ll.lng } : null;
                } catch (e) { return null; }
            })();
            if (fbDest && isFinite(Number(fbDest.lat)) && isFinite(Number(fbDest.lng))) {
                const R = 6371000;
                const toRad = (d) => d * Math.PI / 180;
                const dLat = toRad(Number(fbDest.lat) - lat);
                const dLng = toRad(Number(fbDest.lng) - lng);
                const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(Number(fbDest.lat))) * Math.sin(dLng / 2) ** 2;
                const m = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                if (m <= 50) {
                    rem = { meters: 0, seconds: 0 };
                } else {
                    const speedMs = mph > 3.35 ? (mph / MPS_TO_MPH) : (30 / MPS_TO_MPH);
                    rem = { meters: m, seconds: Math.max(1, Math.round(m / speedMs)) };
                }
            }
        }
        if (rem) {
            if (etaEl) etaEl.textContent = (rem.meters === 0 && rem.seconds === 0) ? 'Arrived' : formatEta(rem.seconds);
            if (distEl) distEl.textContent = (rem.meters / 1609.34).toFixed(1) + ' mi';
        }
    }

    const compParam = q.get('comp') || '';
    const primaryPath = compParam ? ('companies/' + compParam + '/broadcasts/' + sid) : ('broadcasts/' + sid);
    const fallbackPath = 'broadcasts/' + sid;
    const urlDriver = q.get('driver') || '';
    const urlLat = parseFloat(q.get('lat'));
    const urlLng = parseFloat(q.get('lng'));
    const urlDest = q.get('dest') || '';

    let lockedDriverName = '';
    function resolveDriverName(candidate, fallback) {
        const cleanCand = (typeof candidate === 'string') ? candidate.trim() : '';
        const cleanFb = (typeof fallback === 'string') ? fallback.trim() : '';
        const isGenericCand = !cleanCand || /^driver$/i.test(cleanCand);
        const isGenericFb = !cleanFb || /^driver$/i.test(cleanFb);
        if (!isGenericCand) {
            lockedDriverName = cleanCand;
            return cleanCand;
        }
        if (!isGenericFb) {
            lockedDriverName = cleanFb;
            return cleanFb;
        }
        if (lockedDriverName && !/^driver$/i.test(lockedDriverName)) {
            return lockedDriverName;
        }
        return cleanCand || cleanFb || 'Driver';
    }

    function mergeUrlFallback(raw) {
        const base = (raw && typeof raw === 'object') ? Object.assign({}, raw) : {};
        base.driverName = resolveDriverName(base.driverName, urlDriver);
        if (!base.destAddress && urlDest) base.destAddress = urlDest;
        if ((!isFinite(parseFloat(base.destLat)) || !isFinite(parseFloat(base.destLng))) && isFinite(urlLat) && isFinite(urlLng)) {
            base.destLat = urlLat;
            base.destLng = urlLng;
        }
        const hasLiveLat = isFinite(parseFloat(base.lat));
        const hasLiveLng = isFinite(parseFloat(base.lng));
        if (!hasLiveLat || !hasLiveLng) {
            const oLat = parseFloat(q.get('olat'));
            const oLng = parseFloat(q.get('olng'));
            const dLatF = parseFloat(base.destLat);
            const dLngF = parseFloat(base.destLng);
            if (isFinite(oLat) && isFinite(oLng)) {
                base.lat = oLat;
                base.lng = oLng;
            } else if (isFinite(dLatF) && isFinite(dLngF) && !(dLatF === 0 && dLngF === 0)) {
                base.lat = dLatF;
                base.lng = dLngF;
            }
            if (!isFinite(Number(base.speed))) base.speed = 0;
        }
        return Object.keys(base).length ? base : null;
    }

    me.ref = database.ref(primaryPath);
    const rootFallbackRef = (primaryPath !== fallbackPath) ? database.ref(fallbackPath) : null;

    me.ref.once('value').then((snap) => {
        const data = mergeUrlFallback(snap.val());
        if (data && data.companyName) {
            window.activeCompanyName = data.companyName;
            LS.setItem('smd_company_name', data.companyName);
        }
        if (data) handleData(data);
    }).catch(() => {});

    me.cb = me.ref.on('value', (snap) => {
        const val = snap.val();
        if (val) {
            const merged = mergeUrlFallback(val);
            writeCustomerCard(merged);
            handleData(merged);
        } else if (rootFallbackRef) {
            rootFallbackRef.once('value').then((rSnap) => {
                if (rSnap && rSnap.val()) handleData(mergeUrlFallback(rSnap.val()));
                else {
                    const fb = mergeUrlFallback(null);
                    if (fb) handleData(fb);
                }
            }).catch(() => {});
        } else {
            const fb = mergeUrlFallback(null);
            if (fb) handleData(fb);
        }
    });

    if (rootFallbackRef) {
        rootFallbackRef.on('value', (snap) => {
            const rVal = snap.val();
            if (!rVal) return;
            me.ref.once('value').then((cSnap) => {
                if (!cSnap || !cSnap.val()) handleData(mergeUrlFallback(rVal));
            }).catch(() => {});
        });
    }

    function writeCustomerCard(d) {
        if (!d) return;
        const hEl = $('cust-driver-header');
        const pEl = $('cust-status-pill');
        const eEl = $('cust-eta-sub');
        const dEl = $('cust-distance');
        const sEl = $('cust-speed');

        if (hEl) hEl.textContent = resolveDriverName(d.driverName, urlDriver);

        const dLat = parseFloat(d.destLat), dLng = parseFloat(d.destLng);
        const destPt = (isFinite(dLat) && isFinite(dLng) && !(dLat === 0 && dLng === 0))
            ? { lat: dLat, lng: dLng }
            : ((typeof getDest === 'function') ? getDest() : null);

        const lat = parseFloat(d.lat), lng = parseFloat(d.lng);
        const mph = Number(d.speed) || 0;
        if (sEl && isFinite(mph)) sEl.textContent = Math.round(mph) + ' mph';

        if (isFinite(lat) && isFinite(lng)) {
            if (pEl) {
                pEl.className = 'shrink-0 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-bold px-3 py-1 rounded-full';
                pEl.textContent = 'Live';
            }
            if (destPt && isFinite(destPt.lat) && isFinite(destPt.lng)) {
                const R = 6371000;
                const toRad = (deg) => deg * Math.PI / 180;
                const dLatRad = toRad(destPt.lat - lat);
                const dLngRad = toRad(destPt.lng - lng);
                const a = Math.sin(dLatRad / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(destPt.lat)) * Math.sin(dLngRad / 2) ** 2;
                const meters = Math.max(0, 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
                if (dEl) dEl.textContent = (meters / 1609.344).toFixed(1) + ' mi';
                if (eEl) {
                    if (meters <= 50) {
                        eEl.textContent = 'Arrived';
                    } else {
                        const effMps = mph > 3.35 ? (mph / MPS_TO_MPH) : (30 / MPS_TO_MPH);
                        const secs = Math.max(60, Math.round(meters / effMps));
                        eEl.textContent = (typeof formatEta === 'function') ? formatEta(secs) : (Math.round(secs / 60) + ' mins');
                    }
                }
            }
        } else if (pEl) {
            pEl.className = 'shrink-0 bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-bold px-3 py-1 rounded-full';
            pEl.textContent = 'Connecting';
        }
    }

    function runUrlParamBootstrap() {
        const seed = mergeUrlFallback(null);
        if (!seed) return;
        const applySeed = () => {
            if (!C || C !== me) return;
            try { writeCustomerCard(seed); handleData(seed); } catch (e) {}
        };
        applySeed();
        if (map && typeof map.once === 'function') {
            map.once('load', applySeed);
        }
        setTimeout(applySeed, 300);
        setTimeout(applySeed, 1000);
    }

    runUrlParamBootstrap();

    me.resync = () => {
        me.ref.once('value').then((snap) => {
            const v = snap.val();
            if (v) return handleData(mergeUrlFallback(v));
            if (rootFallbackRef) return rootFallbackRef.once('value').then((rSnap) => handleData(mergeUrlFallback(rSnap.val())));
        }).catch(() => {});
    };

    me.timer = setInterval(() => {
        if (C !== me || me.ended || !me.lastTs) return;
        if (me.paused) { setPill('Driver\u2019s location paused', 'warn'); return; }
        const secs = Math.round((Date.now() - me.lastChange) / 1000);
        if (secs > 20) setPill('Driver\u2019s location paused \u00b7 last update ' + (secs >= 90 ? Math.round(secs / 60) + ' min' : secs + ' s') + ' ago', 'warn');
        else setPill('\u25cf Live', 'ok');
    }, 2000);
};

function getCustomerMapAndPoints() {
    const m = (C && C.map) || window.soloMap || window.map || null;
    const qp = new URLSearchParams(window.location.search);
    const qLat = parseFloat(qp.get('lat'));
    const qLng = parseFloat(qp.get('lng'));
    const qOLat = parseFloat(qp.get('olat'));
    const qOLng = parseFloat(qp.get('olng'));

    let drv = null;
    try {
        if (C && C.engine && typeof C.engine.position === 'function') {
            const p = C.engine.position();
            if (p && isFinite(Number(p.lat)) && isFinite(Number(p.lng))) {
                drv = { lat: Number(p.lat), lng: Number(p.lng) };
            }
        }
    } catch (e) {}
    if (!drv && isFinite(qOLat) && isFinite(qOLng)) {
        drv = { lat: qOLat, lng: qOLng };
    }

    let dst = null;
    try {
        if (C && C.destMarker && typeof C.destMarker.getLngLat === 'function') {
            const ll = C.destMarker.getLngLat();
            if (ll && isFinite(Number(ll.lat)) && isFinite(Number(ll.lng))) {
                dst = { lat: Number(ll.lat), lng: Number(ll.lng) };
            }
        }
    } catch (e) {}
    if (!dst && typeof getDest === 'function') {
        const gd = getDest();
        if (gd && isFinite(Number(gd.lat)) && isFinite(Number(gd.lng))) {
            dst = { lat: Number(gd.lat), lng: Number(gd.lng) };
        }
    }
    if (!dst && isFinite(qLat) && isFinite(qLng)) {
        dst = { lat: qLat, lng: qLng };
    }

    return { map: m, drv, dst };
}

window.recenterCustomerMap = function () {
    const { map: m, drv, dst } = getCustomerMapAndPoints();
    if (!m || typeof m.easeTo !== 'function') return;
    window.__smdFitLockUntil = 0;
    if (C && C.engine) { C.engine.follow = true; if (C.engine.drone) C.engine.drone.recenter(); }
    if (typeof m.stop === 'function') m.stop();
    const target = drv || dst;
    if (target) {
        m.easeTo({
            center: [target.lng, target.lat],
            zoom: CHASE_ZOOM,
            pitch: CHASE_PITCH,
            duration: 450,
            essential: true
        });
    } else {
        m.easeTo({ zoom: CHASE_ZOOM, pitch: CHASE_PITCH, duration: 450, essential: true });
    }
};

window.fitCustomerMap = function () {
    const { map: m, drv, dst } = getCustomerMapAndPoints();
    if (!m) return;
    if (C && C.engine) C.engine.follow = false;
    window.__smdFitLockUntil = Date.now() + 20000;
    if (typeof m.stop === 'function') m.stop();
    if (drv && dst && typeof mapboxgl !== 'undefined' && typeof m.fitBounds === 'function') {
        const bounds = new mapboxgl.LngLatBounds();
        bounds.extend([drv.lng, drv.lat]);
        bounds.extend([dst.lng, dst.lat]);
        m.fitBounds(bounds, {
            padding: { top: 70, bottom: 85, left: 55, right: 55 },
            maxZoom: 15.5,
            bearing: 0,
            pitch: 0,
            duration: 500,
            essential: true
        });
    } else if (drv || dst) {
        const only = drv || dst;
        m.easeTo({
            center: [only.lng, only.lat],
            zoom: 15.5,
            bearing: 0,
            pitch: 0,
            duration: 450,
            essential: true
        });
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const q = new URLSearchParams(window.location.search);
    const hasSession = q.has('session') || q.has('sid') || q.has('s') || q.get('view') === 'customer';

    if (hasSession) {
        document.querySelectorAll('.app-view').forEach(v => {
            v.style.display = 'none';
            v.classList.add('hidden');
        });
        const custView = $('customer-view');
        if (custView) {
            custView.style.display = 'flex';
            custView.classList.remove('hidden');
        }
        if (typeof window.initCustomerMapLive === 'function') {
            window.initCustomerMapLive();
        }
        return;
    }

    if (typeof window.__smdRestoreActiveBroadcast === 'function' && window.__smdRestoreActiveBroadcast()) return;
    if (!broadcasting()) return;
    const storedSessionId = sessionId();
    if (!storedSessionId) { LS.removeItem('smd_active_broadcast'); return; }
    window.activeSessionId = storedSessionId;
    if (typeof window.switchView === 'function') window.switchView('active-broadcast');
    if (typeof window.startRealTimeTracking === 'function') window.startRealTimeTracking();
});



    window.toggleDriver3D = function () {
        const m = (typeof resolveMobileMap === 'function' && resolveMobileMap()) ||
            (D && D.map) || window.soloMap || window.__smdSoloMap || window.map;
        if (!m || typeof m.easeTo !== 'function') return;
        window.is3DMode = (window.is3DMode === false) ? true : false;
        const btn = $('driver-3d-btn');
        if (btn) btn.textContent = window.is3DMode ? '\u{1F310} 3D: ON' : '\u{1F310} 3D: OFF';
        if (window.is3DMode) {
            try { if (typeof apply3DBuildingsLayer === 'function') apply3DBuildingsLayer(m); } catch (e) {}
            m.easeTo({ pitch: CHASE_PITCH, duration: 400 });
        } else {
            m.easeTo({ pitch: 0, bearing: 0, duration: 400 });
        }
    };

    let userPanUntil = 0;
let lastFollowCamAt = 0;
window.__smdFitLockUntil = window.__smdFitLockUntil || 0;

function getActiveDriverMap() {
    if (typeof resolveMobileMap === "function") {
        const rm = resolveMobileMap();
        if (rm) return rm;
    }
    if (typeof D !== "undefined" && D && D.map && typeof D.map.easeTo === "function") return D.map;
    if (window.soloMap && typeof window.soloMap.easeTo === "function") return window.soloMap;
    if (window.__smdSoloMap && typeof window.__smdSoloMap.easeTo === "function") return window.__smdSoloMap;
    if (window.map && typeof window.map.easeTo === "function") return window.map;
    const box = (typeof $ === "function") ? $("driver-map-container") : document.getElementById("driver-map-container");
    if (box && box._mapboxMap && typeof box._mapboxMap.easeTo === "function") return box._mapboxMap;
    return null;
}

function getActiveDriverPos(m) {
    if (typeof resolveDriverPos === "function") {
        const p = resolveDriverPos(m);
        if (p && isFinite(Number(p.lng)) && isFinite(Number(p.lat))) {
            return { lng: Number(p.lng), lat: Number(p.lat) };
        }
    }
    if (typeof gps !== "undefined" && gps && gps.last && isFinite(Number(gps.last.lng)) && isFinite(Number(gps.last.lat))) {
        return { lng: Number(gps.last.lng), lat: Number(gps.last.lat) };
    }
    if (m && typeof m.getCenter === "function") {
        const c = m.getCenter();
        if (c && isFinite(Number(c.lng)) && isFinite(Number(c.lat))) {
            return { lng: Number(c.lng), lat: Number(c.lat) };
        }
    }
    return null;
}

window.recenterDriverMap = function () {
    window.__smdFitLockUntil = 0;
    userPanUntil = 0;
    const m = getActiveDriverMap();
    if (!m || typeof m.easeTo !== "function") return;
    if (typeof D !== "undefined" && D && D.engine) { D.engine.follow = true; if (D.engine.drone) D.engine.drone.recenter(); }
    const pos = getActiveDriverPos(m);
    if (typeof m.stop === "function") m.stop();
    if (pos) {
        m.easeTo({
            center: [pos.lng, pos.lat],
            zoom: CHASE_ZOOM,
            pitch: (window.is3DMode === false) ? 0 : CHASE_PITCH,
            duration: 450,
            essential: true
        });
    }
};

window.fitDriverMap = function () {
    window.__smdFitLockUntil = Date.now() + 5000;
    const m = getActiveDriverMap();
    if (!m || typeof mapboxgl === "undefined") return;
    const pos = getActiveDriverPos(m);
    const dest = (typeof getDest === "function") ? getDest() : null;
    if (typeof D !== "undefined" && D && D.engine) D.engine.follow = false;
    if (typeof m.stop === "function") m.stop();
    if (pos && dest && isFinite(Number(dest.lng)) && isFinite(Number(dest.lat)) && typeof m.fitBounds === "function") {
        const bounds = new mapboxgl.LngLatBounds();
        bounds.extend([pos.lng, pos.lat]);
        bounds.extend([Number(dest.lng), Number(dest.lat)]);
        m.fitBounds(bounds, {
            padding: { top: 70, bottom: 85, left: 55, right: 55 },
            maxZoom: 15.5,
            pitch: (window.is3DMode === false) ? 0 : 40,
            duration: 500,
            essential: true
        });
    } else if (pos && typeof m.easeTo === "function") {
        m.easeTo({ center: [pos.lng, pos.lat], zoom: CHASE_ZOOM, pitch: (window.is3DMode === false) ? 0 : CHASE_PITCH, duration: 450, essential: true });
    } else if (dest && isFinite(Number(dest.lng)) && isFinite(Number(dest.lat)) && typeof m.easeTo === "function") {
        m.easeTo({ center: [Number(dest.lng), Number(dest.lat)], zoom: 15, pitch: 0, duration: 450, essential: true });
    }
};

setInterval(function smdKeepTruckInView() {
    try {
        const now = Date.now();
        if (now < (window.__smdFitLockUntil || 0)) return;
        const m = getActiveDriverMap();
        if (!m || typeof m.getBounds !== "function" || typeof m.easeTo !== "function") return;
        if (!m._smdPanGuardBound && typeof m.on === "function") {
            m._smdPanGuardBound = true;
            ["dragstart", "touchstart"].forEach(function(ev) { m.on(ev, function() { userPanUntil = Date.now() + 4500; }); });
            m.on("zoomstart", function() { userPanUntil = Date.now() + 3000; });
        }
        if (typeof D !== "undefined" && D && D.engine && D.engine.drone && D.engine.follow) return; // drone has it
        const following = !(typeof D !== "undefined" && D && D.engine && D.engine.follow === false);
        if (!following || now < userPanUntil) return;
        const pos = getActiveDriverPos(m);
        if (!pos) return;
        const b = m.getBounds();
        if (!b) return;
        const sw = b.getSouthWest(), ne = b.getNorthEast();
        const spanLng = Math.max(1e-6, ne.lng - sw.lng);
        const spanLat = Math.max(1e-6, ne.lat - sw.lat);
        const marginX = spanLng * 0.22;
        const marginY = spanLat * 0.22;
        const outsideSafeBox =
            pos.lng < sw.lng + marginX || pos.lng > ne.lng - marginX ||
            pos.lat < sw.lat + marginY || pos.lat > ne.lat - marginY;
        if (!outsideSafeBox) return;
        if (now - lastFollowCamAt < 500) return;
        lastFollowCamAt = now;
        const curZoom = typeof m.getZoom === "function" ? m.getZoom() : 15.8;
        const targetZoom = curZoom < 14.5 ? CHASE_ZOOM : curZoom;
        m.easeTo({
            center: [pos.lng, pos.lat],
            zoom: targetZoom,
            pitch: (window.is3DMode === false) ? 0 : CHASE_PITCH,
            duration: 400,
            essential: true
        });
    } catch (e) {}
}, 400);
})();
