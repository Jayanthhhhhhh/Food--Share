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

// uses coordinates if the address contains them, otherwise searches by name
async function locate(place) {
  const xy = place.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (xy) return L.latLng(+xy[1], +xy[2]);
  const found = await getJson('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='
    + encodeURIComponent(place));
  if (!found.length) throw new Error('Could not find that address. Add coordinates after the name.');
  return L.latLng(+found[0].lat, +found[0].lon);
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
    L.marker(end, { icon: emoji('🏁') }).addTo(layer);
    rider = L.marker(start, { icon: emoji(role === 'donor' ? '🛵' : '🏃', 'rider') }).addTo(layer);
    map.fitBounds(line.getBounds(), { padding: [40, 40] });

    let last = start, covered = 0;
    const update = now => {
      // distance still to go along the route
      let near = 0;
      points.forEach((p, i) => { if (now.distanceTo(p) < now.distanceTo(points[near])) near = i; });
      let left = 0;
      for (let i = near + 1; i < points.length; i++) left += points[i - 1].distanceTo(points[i]);
      $('routeMsg').textContent = `Covered ${(covered / 1000).toFixed(2)} km · ${(left / 1000).toFixed(2)} km to go`;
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

$('start').onclick = startTrip;
$('cancel').onclick = () => stopTrip('Trip cancelled.');
$('closeMap').onclick = () => $('mapView').close();
$('mapView').onclose = () => stopTrip();
