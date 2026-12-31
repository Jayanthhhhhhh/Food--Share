// live trip map: uses $, role, Leaflet
let map, layer, rider, watch = null, trip = 0;
const GREEN = '#2b8a3e';

function openTrip(place) {
  stopTrip();
  $('mapTitle').textContent = '📍 ' + place;
  $('mapView').dataset.place = place;
  $('mapView').showModal();
  if (!map) {
    map = L.map('liveMap').setView([12.97, 77.59], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  map.invalidateSize();
}

function stopTrip(message = '') {
  trip++;
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  rider = null;
  $('start').hidden = false;
  $('cancel').hidden = true;
  $('routeMsg').textContent = message;
  if (layer && message !== 'arrived') layer.clearLayers();
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Map service is busy. Try again.');
  return res.json();
}
const here = () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(
  ok, () => no(new Error('Allow location access and try again.')),
  { enableHighAccuracy: true, timeout: 15000 }));

// finds the typed place: coordinates, then two searches, then a simpler address
let matched = '';
async function locate(place) {
  matched = '';
  const xy = place.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (xy) return L.latLng(+xy[1], +xy[2]);
  const parts = place.split(',').map(x => x.trim()).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    let text = parts.slice(i).join(', ');
    if (/^(bangalore|bengaluru|karnataka|india)\b/i.test(text)) break; // too broad to be useful
    if (!/bangalore|bengaluru/i.test(text)) text += ', Bengaluru'; // our demo city
    const q = encodeURIComponent(text);
    const a = await getJson('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=' + q);
    if (a.length) {
      matched = a[0].display_name;
      return L.latLng(+a[0].lat, +a[0].lon);
    }
    const b = await getJson('https://photon.komoot.io/api/?limit=1&lat=12.97&lon=77.59&q=' + q);
    const hit = b.features?.[0];
    if (hit && hit.properties.countrycode === 'IN') {
      matched = [hit.properties.name, hit.properties.district, hit.properties.city].filter(Boolean).join(', ');
      return L.latLng(hit.geometry.coordinates[1], hit.geometry.coordinates[0]);
    }
  }
  throw new Error('Could not find that place. Add the area name, like "Name, Indiranagar".');
}

async function startTrip() {
  stopTrip();
  const id = trip;
  $('start').hidden = true;
  $('cancel').hidden = false;
  $('routeMsg').textContent = 'Finding your route...';
  try {
    const pos = await here();
    const end = await locate($('mapView').dataset.place);
    const start = L.latLng(pos.coords.latitude, pos.coords.longitude);
    const data = await getJson('https://router.project-osrm.org/route/v1/driving/'
      + `${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`);
    if (id !== trip) return; // cancelled while loading
    if (!data.routes?.length) throw new Error('No road route found.');

    const points = data.routes[0].geometry.coordinates.map(c => L.latLng(c[1], c[0]));
    const line = L.polyline(points, { color: GREEN, weight: 6 }).addTo(layer);
    L.marker(end, { icon: emoji('🏁') }).bindTooltip(role === 'donor' ? 'Drop-off' : 'Pickup', { permanent: true, direction: 'top', offset: [0, -34] }).addTo(layer);
    rider = L.marker(start, { icon: riderIcon(role === 'donor') })
      .bindTooltip('You', { permanent: true, direction: 'bottom', offset: [0, 10] }).addTo(layer);
    map.fitBounds(line.getBounds(), { padding: [40, 40] });

    let last = start, covered = 0;
    const update = now => {
      // distance still to go along the route
      let near = 0;
      points.forEach((p, i) => { if (now.distanceTo(p) < now.distanceTo(points[near])) near = i; });
      let left = 0;
      for (let i = near + 1; i < points.length; i++) left += points[i - 1].distanceTo(points[i]);
      $('routeMsg').textContent = `Covered ${(covered / 1000).toFixed(2)} km · ${(left / 1000).toFixed(2)} km to go` + (matched ? ` · Matched: ${matched.split(',').slice(0, 3).join(',')}` : '');
    };
    update(start);
    watch = navigator.geolocation.watchPosition(p => {
      const now = L.latLng(p.coords.latitude, p.coords.longitude);
      rider.setLatLng(now);
      map.panTo(now);
      // ignore small GPS jitter and very rough readings
      if (p.coords.accuracy < 100 && now.distanceTo(last) > 10) {
        covered += now.distanceTo(last);
        last = now;
      }
      update(now);
      if (p.coords.accuracy < 100 && now.distanceTo(end) < 60) {
        stopTrip('arrived');
        $('routeMsg').textContent = '🎉 You have arrived! Check the pickup code.';
        $('start').hidden = true;
      }
    }, () => $('routeMsg').textContent = 'Lost your location. Keep GPS on.',
      { enableHighAccuracy: true });
  } catch (e) {
    if (id === trip) stopTrip(e.message);
  }
}

function emoji(icon, kind = '') {
  return L.divIcon({ className: kind, html: `<span>${icon}</span>`, iconSize: [40, 40], iconAnchor: [20, 36] });
}

// drawn vehicles with spinning wheels
const wheel = x => `<g transform="translate(${x} 48)"><circle r="8" fill="#222"/><g>
  <path d="M-5 0H5M0-5V5" stroke="#ddd" stroke-width="2"/>
  <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur=".6s" repeatCount="indefinite"/>
  </g></g>`;

const scooter = `
  <rect x="6" y="18" width="18" height="17" rx="3" fill="#d9480f" stroke="#fff" stroke-width="2"/>
  <path d="M30 40L44 42L50 33" fill="none" stroke="#1c3d5a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M30 39L36 22L50 28" fill="none" stroke="#2b8a3e" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="39" cy="13" r="6" fill="#c98d5f"/>
  <path d="M32 13a7 7 0 0 1 14 0z" fill="#d9480f"/>
  <path d="M12 46Q14 36 26 38L34 46H50L54 26H50" fill="none" stroke="#e03131" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  ${wheel(16)}${wheel(56)}`;

const van = `
  <path d="M6 14H46V46H6Z M46 24H59L68 35V46H46Z" fill="#2b8a3e" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
  <path d="M49 27H57L63 35H49Z" fill="#cdeeff"/>
  <circle cx="54" cy="31" r="3" fill="#c98d5f"/>
  <text x="26" y="34" text-anchor="middle" font-size="14" font-weight="700" fill="#fff">NGO</text>
  ${wheel(18)}${wheel(56)}`;

function riderIcon(delivery) {
  const svg = `<svg width="72" height="58" viewBox="0 0 72 58" style="filter:drop-shadow(0 3px 3px #0006)">${delivery ? scooter : van}</svg>`;
  return L.divIcon({ className: 'rider', html: `<span>${svg}</span>`, iconSize: [72, 58], iconAnchor: [36, 52] });
}

document.head.insertAdjacentHTML('beforeend',
  '<style>@keyframes ride{to{transform:translateY(-2px)}}.rider span{animation:ride .35s ease-in-out infinite alternate!important}</style>');
$('start').onclick = startTrip;
$('cancel').onclick = () => stopTrip('Trip cancelled.');
$('closeMap').onclick = () => $('mapView').close();
$('mapView').onclose = () => stopTrip();
