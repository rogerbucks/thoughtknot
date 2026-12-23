/* ---------- Map, where a note is (spec/62) ----------
   A note says where it is with "latitude" and "longitude". With none, a country named in its "place", "country",
   "jurisdiction" or "region" puts it in the middle of that country. All of it is worked out inside the app. */
var MP_KEYS = {
    lat: ['latitude', 'lat'],
    lon: ['longitude', 'lon', 'lng', 'long'],
    place: ['place', 'country', 'jurisdiction', 'region', 'location'],
  },
  MP_ALSO = {
    'united states of america': 'US',
    usa: 'US',
    america: 'US',
    uk: 'GB',
    'great britain': 'GB',
    britain: 'GB',
    england: 'GB',
    scotland: 'GB',
    wales: 'GB',
    uae: 'AE',
    'czech republic': 'CZ',
    holland: 'NL',
    burma: 'MM',
    'ivory coast': 'CI',
    'cape verde': 'CV',
    swaziland: 'SZ',
    'east timor': 'TL',
    'south korea': 'KR',
    'north korea': 'KP',
    turkey: 'TR',
    macedonia: 'MK',
    palestine: 'PS',
    'hong kong': 'HK',
    macau: 'MO',
    vatican: 'VA',
    congo: 'CG',
  },
  MP_WIDE = { eu: 'European Union', 'european union': 'European Union', europe: 'Europe', africa: 'Africa', asia: 'Asia', 'north america': 'North America', 'south america': 'South America' }, // prettier-ignore
  MP_WIDE_AT = { 'European Union': [10, 50], Europe: [15, 52], Africa: [20, 5], Asia: [90, 45], 'North America': [-100, 45], 'South America': [-60, -15] }, // prettier-ignore
  MP_BOOK = null;
function mpPlain(t) {
  return String(t)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z]+/g, ' ')
    .replace(/^the /, '')
    .trim();
}
/* every country by its name, its two-letter code and its other names */
function mpBook() {
  if (MP_BOOK) return MP_BOOK;
  var by = {},
    all = MP_NAMES.split('|').map(function (t) {
      var m = /^(..) (.+) (-?[\d.]+) (-?[\d.]+)$/.exec(t),
        c = { name: m[2], lon: Number(m[3]), lat: Number(m[4]) };
      by[mpPlain(m[1])] = by[mpPlain(m[2])] = c;
      return c;
    });
  Object.keys(MP_ALSO).forEach(function (k) {
    by[k] = by[MP_ALSO[k].toLowerCase()] || by[k];
  });
  Object.keys(MP_WIDE).forEach(function (k) {
    var at = MP_WIDE_AT[MP_WIDE[k]];
    by[k] = { name: MP_WIDE[k], lon: at[0], lat: at[1] };
  });
  return (MP_BOOK = { by: by, all: all });
}
/* the first place named that the map knows: "Sydney, Australia" finds Australia */
function mpFind(text) {
  var by = mpBook().by,
    whole = by[mpPlain(text)];
  if (whole) return whole;
  return (
    String(text)
      .split(/[,;/()]| and /)
      .map(function (t) {
        return by[mpPlain(t)];
      })
      .filter(Boolean)[0] || null
  );
}
/* a number of degrees, or null: "33.9 S" and "-33.9" are the same */
function mpDeg(v, most) {
  var m = /^\s*([+-]?\d+(?:\.\d+)?)\s*\u00b0?\s*([nsew])?\s*$/i.exec(String(v == null ? '' : v));
  if (!m) return null;
  var n = Number(m[1]) * (/[sw]/i.test(m[2] || '') ? -1 : 1);
  return Math.abs(n) <= most ? n : null;
}
/* {lat, lon, by} for a row: by is 'point' or the country; null when it is nowhere yet */
function mpAt(r) {
  var a = propOf(r.rec, MP_KEYS.lat),
    o = propOf(r.rec, MP_KEYS.lon),
    lat = a ? mpDeg(a.v, 90) : null,
    lon = o ? mpDeg(o.v, 180) : null;
  if (lat != null && lon != null) return { lat: lat, lon: lon, by: 'point' };
  var c = mpFind(mpPlace(r));
  return c ? { lat: c.lat, lon: c.lon, by: c.name } : null;
}
function mpPlace(r) {
  var p = propOf(r.rec, MP_KEYS.place);
  return p ? String(p.v) : '';
}
function mpSaid(r) {
  var at = mpAt(r),
    place = mpPlace(r);
  if (!at) return place ? place + ', which the map does not know' : 'no place';
  return (place ? place + (at.by === 'point' ? ', ' : '') : '') + (at.by === 'point' ? mpDegs(at.lat, at.lon) : '');
}
function mpDegs(lat, lon) {
  return Math.abs(lat) + '\u00b0 ' + (lat < 0 ? 'S' : 'N') + ', ' + Math.abs(lon) + '\u00b0 ' + (lon < 0 ? 'W' : 'E');
}
/* saves where a note is. set: {place, lat, lon}, each only when it changes */
function mpSave(r, set) {
  var ch = Object.keys(set).map(function (k) {
    var p = propOf(r.rec, MP_KEYS[k]);
    return { row: r, role: k, src: p ? p.src : 'p:' + MP_KEYS[k][0], value: set[k] };
  });
  S.pvFocus = r.ref.id;
  var after =
    'place' in set && set.place ? set.place : set.lat != null && set.lat !== '' ? mpDegs(set.lat, set.lon) : '';
  return plSet(ch, wfTitle(r) + (after ? ' is at ' + after : ' has no place'));
}
/* typing a place takes an old point away, because the point would win */
function mpSetPlace(r, text) {
  text = text.trim();
  if (text && !mpFind(text)) throw new Error('The map does not know "' + trunc(text, 40) + '". Type a country, or a latitude and longitude.'); // prettier-ignore
  var set = { place: text };
  if (propOf(r.rec, MP_KEYS.lat)) set.lat = '';
  if (propOf(r.rec, MP_KEYS.lon)) set.lon = '';
  return mpSave(r, set);
}
function mpForm(r) {
  var a = propOf(r.rec, MP_KEYS.lat),
    o = propOf(r.rec, MP_KEYS.lon),
    was = { place: mpPlace(r), lat: a ? String(a.v) : '', lon: o ? String(o.v) : '' };
  openForm(
    'Where is ' + trunc(r.title, 40) + '?',
    [
      {
        id: 'place',
        label: 'Country',
        value: was.place,
        placeholder: 'Australia',
        hint: 'A name or a two-letter code.',
      },
      { id: 'lat', label: 'Latitude', value: was.lat, placeholder: '-33.9', hint: 'Optional, for an exact point.' },
      { id: 'lon', label: 'Longitude', value: was.lon, placeholder: '151.2' },
    ],
    'Save',
    function (v) {
      if (v.lat === was.lat && v.lon === was.lon) {
        if (v.place !== was.place) return mpSetPlace(r, v.place);
        return;
      }
      if (!v.lat && !v.lon) return v.place ? mpSetPlace(r, v.place) : mpSave(r, { place: '', lat: '', lon: '' });
      var lat = mpDeg(v.lat, 90),
        lon = mpDeg(v.lon, 180);
      if (lat == null) throw new Error('A latitude is a number from -90 to 90.');
      if (lon == null) throw new Error('A longitude is a number from -180 to 180.');
      var set = { lat: lat, lon: lon };
      if (v.place !== was.place) set.place = v.place;
      return mpSave(r, set);
    },
  );
}
