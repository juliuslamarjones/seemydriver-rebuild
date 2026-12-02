(function () {
    'use strict';

    const FULL_MAPBOX_TOKEN = 'pk.eyJ1Ijoic29ubnlqb25lczIwMTQiLCJhIjoiY212NHExMmxjMTBmODJ3cHh5cmcxbmZyZSJ9.wq8EANp8vooYz3gE2o4Krg';
    if (window.mapboxgl) {
        window.mapboxgl.accessToken = FULL_MAPBOX_TOKEN;
    }

    const S3 = window.SMD3D || null;

    const DEFAULT_DEMO_STUDENTS = {
        stu_101: { id: 'stu_101', name: 'Maya L.', nfcId: 'NFC-101', parentPhone: '', status: 'waiting', boardedAt: null, droppedAt: null },
        stu_102: { id: 'stu_102', name: 'Jayden T.', nfcId: 'NFC-102', parentPhone: '', status: 'waiting', boardedAt: null, droppedAt: null },
        stu_103: { id: 'stu_103', name: 'Sofia R.', nfcId: 'NFC-103', parentPhone: '', status: 'waiting', boardedAt: null, droppedAt: null }
    };

    let driverMap = null;
    let driverMarker = null;
    let destMarker = null;
    let watchId = null;
    let isDriver3D = true;

    let currentDestLat = 29.9988; // Humble, TX default
    let currentDestLng = -95.2622;
    let activeCompUuid = 'kids_demo_center';
    let activeSessionId = null;
    let activeDriverName = 'Van #1 Driver';
    let activeDestAddress = 'Daycare Center';
    let lastRouteFetchTime = 0;
    let routeClosed = false;
    let studentsMap = {};

    let routeCoords = null;
    let follow = true;
    let camB = null;
    let chaseAfter = 0;
    let drone = null;

    function formatClock(ts) {
        if (!ts) return '';
        return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    function showScanBanner(msg, tone) {
        const el = document.getElementById('scan-banner');
        if (!el) return;
        el.className = 'kd-banner kd-' + (tone || 'amber');
        el.textContent = msg;
        el.classList.remove('hidden');
        clearTimeout(showScanBanner.t);
        showScanBanner.t = setTimeout(() => el.classList.add('hidden'), 7000);
    }

    function buildParentTrackUrl(studentId) {
        const base = `${window.location.origin}/kids-track.html`;
        const q = new URLSearchParams({
            comp: activeCompUuid,
            session: activeSessionId,
            driver: activeDriverName,
            dest: activeDestAddress,
            lat: String(currentDestLat),
            lng: String(currentDestLng)
        });
        if (studentId) q.set('student', studentId);
        return `${base}?${q.toString()}`;
    }

    function syncStudentToFirebase(stu, eventLabel) {
        if (!window.db || !activeSessionId || !activeCompUuid) return;
        const ensureAuth = typeof window.smdEnsureAuth === 'function'
            ? window.smdEnsureAuth()
            : Promise.resolve({ uid: 'local_driver' });

        ensureAuth.then(() => {
            const baseRef = window.db.ref(`companies/${activeCompUuid}/broadcasts/${activeSessionId}`);
            baseRef.child(`students/${stu.id}`).set(stu);
            baseRef.child('auditLog').push({
                studentId: stu.id,
                studentName: stu.name,
                nfcId: stu.nfcId || '',
                action: eventLabel,
                driverName: activeDriverName,
                timestamp: Date.now()
            });
        }).catch((err) => console.error('Student Firebase sync error:', err));
    }

    function renderStudentRoster() {
        const listEl = document.getElementById('student-roster-list');
        if (!listEl) return;

        const entries = Object.values(studentsMap);
        listEl.innerHTML = '';

        if (entries.length === 0) {
            listEl.innerHTML = `<div class="kd-empty"><b>No riders yet</b>Tap <strong>+ Add child</strong> to put kids on this bus.</div>`;
        }

        entries.forEach((stu) => {
            const isOnboard = stu.status === 'onboard';
            const isOff = stu.status === 'off';
            const state = isOnboard ? 'on' : isOff ? 'off' : 'wait';
            const statusTxt = isOnboard ? `On the bus · ${formatClock(stu.boardedAt)}` : isOff ? `Tapped off · ${formatClock(stu.droppedAt)}` : 'Waiting for pickup';
            const btnTxt = isOnboard ? 'Tap OFF' : isOff ? 'Done ✓' : 'Tap ON';
            const row = document.createElement('div');
            row.className = 'kd-row kd-' + state;
            row.innerHTML = `
                <div class="kd-av">${esc((stu.name || '?').charAt(0).toUpperCase())}</div>
                <div class="kd-who"><b>${esc(stu.name)}</b><span>${statusTxt}</span><i>${esc(stu.nfcId || 'No card')}</i></div>
                <button type="button" class="kd-sms" onclick="window.textSingleParent('${esc(stu.id)}')" title="Text this child's live link to their parent">💬</button>
                <button type="button" class="kd-tap" onclick="window.cycleStudentScan('${esc(stu.id)}')" ${isOff || routeClosed ? 'disabled' : ''}>${btnTxt}</button>`;
            listEl.appendChild(row);
        });

        const onboardCount = entries.filter(s => s.status === 'onboard').length;
        const totalScanned = entries.filter(s => s.status !== 'waiting').length;

        const counterEl = document.getElementById('onboard-counter');
        if (counterEl) {
            counterEl.textContent = `${onboardCount} on board`;
            counterEl.className = 'kd-count' + (onboardCount > 0 ? ' on' : '');
        }

        const endBtn = document.getElementById('btn-end-route');
        const endLbl = document.getElementById('btn-end-route-label');
        if (!endBtn || !endLbl) return;

        if (routeClosed) {
            endBtn.className = 'kd-end done';
            endLbl.textContent = '✓ Route checked & closed';
        } else if (onboardCount > 0) {
            endBtn.className = 'kd-end locked';
            endLbl.textContent = `🔒 ${onboardCount} child${onboardCount === 1 ? '' : 'ren'} still on the bus`;
        } else if (totalScanned > 0 && onboardCount === 0) {
            endBtn.className = 'kd-end ready';
            endLbl.textContent = '✅ Everyone is off · End route';
        } else {
            endBtn.className = 'kd-end';
            endLbl.textContent = 'End route (nobody tapped yet)';
        }
    }

    window.cycleStudentScan = function (studentId) {
        if (routeClosed) return;
        const stu = studentsMap[studentId];
        if (!stu) return;

        const now = Date.now();
        if (stu.status === 'waiting') {
            stu.status = 'onboard';
            stu.boardedAt = now;
            renderStudentRoster();
            syncStudentToFirebase(stu, 'SCANNED_ON');
            showScanBanner(`✅ ${stu.name} scanned ON board at ${formatClock(now)}. Tap 💬 SMS to send parent live link.`, 'amber');
        } else if (stu.status === 'onboard') {
            stu.status = 'off';
            stu.droppedAt = now;
            renderStudentRoster();
            syncStudentToFirebase(stu, 'SCANNED_OFF');
            setStopArm(now + 20000);
            showScanBanner(`🏁 ${stu.name} scanned OFF at ${formatClock(now)}.`, 'emerald');
        }
    };

    // STOP arm out on the parents' map (and here) for 20 seconds after a child taps off
    function setStopArm(until) {
        try { if (driverMarker && window.SMDBus) { window.SMDBus.setStopped(driverMarker, true); setTimeout(() => window.SMDBus.setStopped(driverMarker, false), until - Date.now()); } } catch (e) {}
        if (!window.db || !activeSessionId || typeof window.smdEnsureAuth !== 'function') return;
        window.smdEnsureAuth().then(() => window.db.ref(`companies/${activeCompUuid}/broadcasts/${activeSessionId}`).update({ stopArmUntil: until })).catch(() => {});
    }

    // RUNNING LATE: one tap tells every parent on this route
    let runningLate = false;
    window.toggleRunningLate = function () {
        runningLate = !runningLate;
        const b = document.getElementById('btn-late');
        if (b) { b.classList.toggle('on', runningLate); b.textContent = runningLate ? '✓ Parents told you\'re late · tap to clear' : '⏰ Running late'; }
        showScanBanner(runningLate ? 'Every parent on this route now sees "running a little late".' : 'Running late cleared.', runningLate ? 'amber' : 'emerald');
        if (!window.db || !activeSessionId || typeof window.smdEnsureAuth !== 'function') return;
        window.smdEnsureAuth().then(() => window.db.ref(`companies/${activeCompUuid}/broadcasts/${activeSessionId}`).update({ runningLate: runningLate, lateAt: Date.now() })).catch(() => {});
    };

    // map buttons on the new console
    window.kdZoom = function (d) {
        if (!driverMap) return;
        if (drone && drone.following) drone.zoomBy(d); else driverMap.easeTo({ zoom: driverMap.getZoom() + d, duration: 250 });
    };
    window.kdDrone = function () {
        if (!drone || !driverMarker) { showScanBanner('Drone is ready once your GPS shows the bus.', 'amber'); return; }
        follow = true; chaseAfter = 0; setTimeout(() => drone.tour(), 120);
    };

    window.enableWebNFC = async function () {
        const lbl = document.getElementById('nfc-btn-label');
        if (!('NDEFReader' in window)) {
            showScanBanner('Web NFC requires Android Chrome over HTTPS. Use the 1-tap Scan On/Off buttons on each row.', 'amber');
            return;
        }
        try {
            const ndef = new window.NDEFReader();
            await ndef.scan();
            if (lbl) lbl.textContent = 'NFC Active ✓';
            showScanBanner('📡 NFC Reader Ready — Hold any student tag to the back of this phone.', 'emerald');

            ndef.onreading = ({ serialNumber, message }) => {
                let scannedCode = (serialNumber || '').trim().toUpperCase();
                if (message && message.records) {
                    for (const record of message.records) {
                        if (record.recordType === 'text') {
                            const decoder = new TextDecoder(record.encoding || 'utf-8');
                            const txt = decoder.decode(record.data).trim().toUpperCase();
                            if (txt) scannedCode = txt;
                        }
                    }
                }

                const matched = Object.values(studentsMap).find(s =>
                    (s.nfcId && s.nfcId.toUpperCase() === scannedCode) ||
                    (s.id && s.id.toUpperCase() === scannedCode)
                );

                if (matched) {
                    window.cycleStudentScan(matched.id);
                } else {
                    showScanBanner(`Unknown tag (${scannedCode || 'blank'}). Tap "+ Student" to assign this tag ID.`, 'rose');
                }
            };
        } catch (err) {
            console.error('Web NFC error:', err);
            showScanBanner('Could not start NFC reader. Check phone NFC settings or tap student buttons directly.', 'rose');
        }
    };

    window.attemptCloseKidsRoute = function () {
        if (routeClosed) return;
        const entries = Object.values(studentsMap);
        const onboard = entries.filter(s => s.status === 'onboard');
        const totalScanned = entries.filter(s => s.status !== 'waiting');

        if (onboard.length > 0) {
            const names = onboard.map(s => s.name).join(', ');
            showScanBanner(`🔒 BLOCKED: ${names} still marked On Board. Scan every child off before closing the route.`, 'rose');
            return;
        }

        if (totalScanned.length === 0) {
            showScanBanner('Scan at least one student on and off before verifying route completion.', 'amber');
            return;
        }

        routeClosed = true;
        const phasePill = document.getElementById('route-phase-pill');
        if (phasePill) {
            phasePill.textContent = 'Verified Closed';
            phasePill.className = 'shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
        }
        renderStudentRoster();
        showScanBanner('✅ All boarded students scanned off. Timestamped route verification saved to Firebase.', 'emerald');

        if (window.db && activeSessionId && activeCompUuid && typeof window.smdEnsureAuth === 'function') {
            window.smdEnsureAuth().then(() => {
                window.db.ref(`companies/${activeCompUuid}/broadcasts/${activeSessionId}`).update({
                    routeStatus: 'completed',
                    completedAt: Date.now()
                });
            }).catch(() => {});
        }
    };

    window.textSingleParent = function (studentId) {
        const stu = studentsMap[studentId];
        if (!stu) return;
        const trackUrl = buildParentTrackUrl(stu.id);
        const phone = (stu.parentPhone || '').replace(/[^\d+]/g, '');
        const msg = `${stu.name}'s bus is live! Watch the bus and get an alert when ${stu.name} taps off (no app needed): ${trackUrl}`;
        window.open(`sms:${phone}?body=${encodeURIComponent(msg)}`);
    };

    window.copyGeneralParentLink = async function () {
        const url = buildParentTrackUrl('');
        try {
            await navigator.clipboard.writeText(url);
            showScanBanner('📋 Live van tracking link copied to clipboard!', 'emerald');
        } catch (e) {}
    };

    window.openAddStudentModal = function () {
        document.getElementById('add-student-modal').classList.remove('hidden');
    };
    window.closeAddStudentModal = function () {
        document.getElementById('add-student-modal').classList.add('hidden');
    };

    window.saveNewStudent = function (e) {
        e.preventDefault();
        const name = document.getElementById('new-stu-name').value.trim();
        const nfcId = document.getElementById('new-stu-nfc').value.trim().toUpperCase() || `NFC-${Math.floor(200 + Math.random() * 700)}`;
        const parentPhone = document.getElementById('new-stu-phone').value.trim();
        if (!name) return;

        const id = 'stu_' + Date.now();
        const newStu = { id, name, nfcId, parentPhone, status: 'waiting', boardedAt: null, droppedAt: null };
        studentsMap[id] = newStu;
        renderStudentRoster();
        syncStudentToFirebase(newStu, 'ADDED_TO_ROSTER');

        e.target.reset();
        window.closeAddStudentModal();
        showScanBanner(`Added ${name} (${nfcId}) to this van route.`, 'emerald');
    };

    function initDriverMap() {
        if (!window.mapboxgl) return;
        driverMap = new window.mapboxgl.Map({
            container: 'driver-map-container',
            maxPitch: 70,
            style: S3 ? S3.STYLE : {
                version: 8,
                sources: { 'osm': { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256 } },
                layers: [{ id: 'osm-raster', type: 'raster', source: 'osm' }]
            },
            center: [currentDestLng, currentDestLat],
            zoom: S3 ? 17 : 15,
            pitch: S3 ? 60 : 55,
            bearing: -17,
            antialias: true
        });
        if (S3) S3.dress(driverMap);

        if (S3) {
            drone = S3.drone(driverMap, { zoom: 18.3, pitch: 60, onButton: () => { follow = true; chaseAfter = 0; } });
            const chase = () => {
                requestAnimationFrame(chase);
                if (!driverMarker || !follow || Date.now() < chaseAfter) { drone.release(); return; }
                const p = driverMarker.getLngLat();
                drone.flat = !isDriver3D;
                if (routeCoords) S3.keepTrees(driverMap, routeCoords, [p.lng, p.lat]);
                drone.track({ lng: p.lng, lat: p.lat, bearing: driverMarker.brg || 0 });
            };
            requestAnimationFrame(chase);
        }

        driverMap.on('load', () => {
            const destEl = S3 ? S3.pinElement('DROP-OFF') : document.createElement('div');
            if (!S3) destEl.innerHTML = `<div style="width: 24px; height: 24px; background: #10b981; border: 3px solid #fff; border-radius: 50%; box-shadow: 0 0 15px rgba(16,185,129,0.8);"></div>`;
            destMarker = new window.mapboxgl.Marker({ element: destEl }).setLngLat([currentDestLng, currentDestLat]).addTo(driverMap);

            driverMap.addSource('route-line', {
                type: 'geojson',
                data: {
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'LineString', coordinates: [[currentDestLng, currentDestLat], [currentDestLng, currentDestLat]] }
                }
            });

            if (S3) S3.routeLayers(driverMap, 'route-line', 'route-line-layer');
            else driverMap.addLayer({
                id: 'route-line-layer',
                type: 'line',
                source: 'route-line',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': '#f59e0b', 'line-width': 5, 'line-opacity': 0.95 }
            });
        });
    }

    async function updateRouteGeometry(originLng, originLat) {
        const now = Date.now();
        if (now - lastRouteFetchTime < 10000) return;
        lastRouteFetchTime = now;

        try {
            const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${originLng},${originLat};${currentDestLng},${currentDestLat}?geometries=geojson&access_token=${FULL_MAPBOX_TOKEN}`;
            const res = await fetch(url);
            const data = await res.json();

            if (data && data.routes && data.routes.length > 0) {
                const coords = data.routes[0].geometry.coordinates;
                if (S3 && !routeCoords) { try { S3.plantTrees(driverMap, coords, [originLng, originLat]); } catch (e) {} }
                routeCoords = coords;
                if (driverMap && driverMap.getSource('route-line')) {
                    driverMap.getSource('route-line').setData({
                        type: 'Feature',
                        properties: {},
                        geometry: { type: 'LineString', coordinates: coords }
                    });
                }
            }
        } catch (err) {
            console.error('Directions API error:', err);
        }
    }

    window.toggleDriver3D = function () {
        if (!driverMap) return;
        isDriver3D = !isDriver3D;
        driverMap.easeTo({
            pitch: isDriver3D ? (S3 ? 60 : 55) : 0,
            bearing: isDriver3D ? (S3 && camB != null ? camB : -17) : 0,
            duration: 1000
        });
        const btn = document.getElementById('driver-3d-btn');
        if (btn) btn.textContent = isDriver3D ? '🌐 3D: ON' : '🌐 2D: ON';
    };

    window.fitDriverMap = function () {
        if (!driverMap || !driverMarker) return;
        const driverPos = driverMarker.getLngLat();
        const bounds = new window.mapboxgl.LngLatBounds();
        bounds.extend([driverPos.lng, driverPos.lat]);
        bounds.extend([currentDestLng, currentDestLat]);
        follow = false;
        driverMap.fitBounds(bounds, { padding: 80, maxZoom: 16, duration: 1000 });
    };

    window.recenterDriverMap = function () {
        if (!driverMap || !driverMarker) return;
        const pos = driverMarker.getLngLat();
        follow = true; chaseAfter = Date.now() + 1100; if (drone) drone.recenter();
        driverMap.flyTo({ center: [pos.lng, pos.lat], zoom: 17, pitch: S3 ? 60 : 55, duration: 1000 });
    };

    window.openDriverDirections = function () {
        const url = `https://www.google.com/maps/dir/?api=1&destination=${currentDestLat},${currentDestLng}&travelmode=driving`;
        window.open(url, '_blank');
    };

    function createVanElement() {
        const el = document.createElement('div');
        el.innerHTML = `
            <div style="width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; filter: drop-shadow(0px 10px 14px rgba(0,0,0,0.8));">
                <svg viewBox="0 0 24 36" width="38" height="56" fill="none" xmlns="http://www.w3.org/2000/svg">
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
                </svg>
            </div>
        `;
        return el;
    }

    document.addEventListener('DOMContentLoaded', () => {
        const params = new URLSearchParams(window.location.search);
        activeCompUuid = params.get('comp') || 'kids_demo_center';
        activeSessionId = params.get('session') || ('kids_' + Date.now());
        activeDriverName = params.get('driver') || 'Van #1 Driver';
        activeDestAddress = params.get('dest') || 'Daycare Center';
        currentDestLat = parseFloat(params.get('lat')) || 29.9988;
        currentDestLng = parseFloat(params.get('lng')) || -95.2622;

        if (!params.get('session')) {
            params.set('comp', activeCompUuid);
            params.set('session', activeSessionId);
            window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
        }

        const tagEl = document.getElementById('driver-company-tag');
        if (tagEl) tagEl.textContent = (params.get('center') || 'Bus route') + ' · live';
        const drvEl = document.getElementById('lbl-driver-name');
        if (drvEl) drvEl.textContent = activeDriverName;
        const dstEl = document.getElementById('lbl-dest-address');
        if (dstEl) dstEl.textContent = activeDestAddress;

        studentsMap = activeCompUuid === 'kids_demo_center' ? JSON.parse(JSON.stringify(DEFAULT_DEMO_STUDENTS)) : {};
        const centerName = params.get('center') || '';
        renderStudentRoster();

        // Load the kids for this route: the live record if this phone already started it,
        // otherwise the list the daycare picked on the dashboard. Then claim the live record for this phone.
        if (window.db && activeSessionId && activeCompUuid && typeof window.smdEnsureAuth === 'function') {
            window.smdEnsureAuth().then((user) => {
                const liveRef = window.db.ref(`companies/${activeCompUuid}/broadcasts/${activeSessionId}`);
                return liveRef.child('students').once('value').then((snap) => {
                    if (snap.exists()) { studentsMap = snap.val(); renderStudentRoster(); return; }
                    return window.db.ref(`broadcasts/${activeSessionId}/students`).once('value').then((s2) => {
                        if (s2.exists()) studentsMap = s2.val();
                        renderStudentRoster();
                        return liveRef.update({
                            vertical: 'kids', driverUid: user.uid, timestamp: Date.now(),
                            driverName: activeDriverName, destAddress: activeDestAddress, destLat: currentDestLat, destLng: currentDestLng,
                            centerName: centerName || null, students: studentsMap
                        });
                    });
                });
            }).catch((err) => {
                console.error('Route load error:', err);
                if (err && /permission/i.test(String(err.message || err))) showScanBanner('This route is already open on another phone, or the link is old. Ask the daycare for a new link.', 'rose');
            });
        }

        initDriverMap();

        if (navigator.geolocation) {
            watchId = navigator.geolocation.watchPosition((position) => {
                const lat = position.coords.latitude;
                const lng = position.coords.longitude;
                const speedMps = position.coords.speed || 0;
                const speedMph = Math.round(speedMps * 2.23694);
                const heading = position.coords.heading || 0;
                const accuracy = Math.round(position.coords.accuracy || 0);

                const spdEl = document.getElementById('driver-map-speed');
                if (spdEl) spdEl.textContent = `${speedMph} mph`;
                const badgeEl = document.getElementById('gps-badge');
                if (badgeEl) badgeEl.textContent = `GPS: active ±${accuracy} m · Kids v1`;

                const lngLat = [lng, lat];
                if (!driverMarker && driverMap) {
                    if (S3) {
                        driverMarker = S3.vehicleMarker(driverMap, { kind: S3.KINDS.bus ? 'bus' : 'van', glide: true }).setLngLat(lngLat);
                        chaseAfter = Date.now() + 1100;
                        driverMap.flyTo({ center: lngLat, zoom: 18.3, pitch: 60, duration: 1000 });
                    } else {
                        const el = createVanElement();
                        driverMarker = new window.mapboxgl.Marker({ element: el }).setLngLat(lngLat).addTo(driverMap);
                        driverMap.flyTo({ center: lngLat, zoom: 16 });
                    }
                } else if (driverMarker) {
                    driverMarker.setLngLat(lngLat);
                }

                updateRouteGeometry(lng, lat);

                if (window.db && activeSessionId && activeCompUuid && typeof window.smdEnsureAuth === 'function') {
                    window.smdEnsureAuth().then((user) => window.db.ref(`companies/${activeCompUuid}/broadcasts/${activeSessionId}`).update({
                        vertical: 'kids',
                        centerName: centerName || null,
                        lat: lat,
                        lng: lng,
                        speed: speedMph,
                        heading: heading,
                        driverName: activeDriverName,
                        destAddress: activeDestAddress,
                        destLat: currentDestLat,
                        destLng: currentDestLng,
                        driverUid: user.uid,
                        timestamp: Date.now()
                    })).catch(err => {
                        console.error('Firebase sync error:', err);
                        if (err && /permission/i.test(String(err.message || err)) && badgeEl) {
                            badgeEl.textContent = 'Trip claimed on another device';
                        }
                    });
                }
            }, (error) => {
                console.error('Geolocation error:', error);
                const badgeEl = document.getElementById('gps-badge');
                if (badgeEl) badgeEl.textContent = 'GPS: signal error';
            }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 });
        }
    });
})();