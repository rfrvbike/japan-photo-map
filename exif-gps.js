// Pure-JS EXIF (Date + GPS) parser & offline Japan 47-prefecture polygon resolver
(function (root) {
  'use strict';

  function readAscii(view, offset, length) {
    let out = '';
    const end = Math.min(view.byteLength, offset + length);
    for (let i = offset; i < end; i++) {
      const code = view.getUint8(i);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out.trim();
  }

  function readRational(view, offset, littleEndian) {
    if (offset + 8 > view.byteLength) return NaN;
    const num = view.getUint32(offset, littleEndian);
    const den = view.getUint32(offset + 4, littleEndian);
    if (!den) return NaN;
    return num / den;
  }

  function readGpsTriple(view, offset, littleEndian) {
    const d = readRational(view, offset, littleEndian);
    const m = readRational(view, offset + 8, littleEndian);
    const s = readRational(view, offset + 16, littleEndian);
    if ([d, m, s].some((v) => !Number.isFinite(v))) return NaN;
    return d + m / 60 + s / 3600;
  }

  function parseExifDate(raw) {
    // Format: "YYYY:MM:DD HH:MM:SS"
    const m = String(raw || '').match(/(\d{4})[:\-/](\d{2})[:\-/](\d{2})(?:\s+(\d{2}):(\d{2}))?/);
    if (!m) return { date: '', timeStr: '' };
    return {
      date: `${m[1]}-${m[2]}-${m[3]}`,
      timeStr: m[4] && m[5] ? `${m[4]}:${m[5]}` : ''
    };
  }

  function parseTiff(view, tiffStart) {
    if (tiffStart + 8 > view.byteLength) return {};
    const endianMark = view.getUint16(tiffStart, false);
    const littleEndian = endianMark === 0x4949;
    if (!littleEndian && endianMark !== 0x4d4d) return {};
    if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return {};

    const ifd0Offset = tiffStart + view.getUint32(tiffStart + 4, littleEndian);
    let exifIfdOffset = 0;
    let gpsIfdOffset = 0;
    let dateRaw = '';

    function walkIfd(offset, handler) {
      if (!offset || offset + 2 > view.byteLength) return;
      const count = view.getUint16(offset, littleEndian);
      for (let i = 0; i < count; i++) {
        const entry = offset + 2 + i * 12;
        if (entry + 12 > view.byteLength) break;
        const tag = view.getUint16(entry, littleEndian);
        const type = view.getUint16(entry + 2, littleEndian);
        const numValues = view.getUint32(entry + 4, littleEndian);
        const valueField = entry + 8;
        handler(tag, type, numValues, valueField);
      }
    }

    function getValueOffset(type, numValues, valueField) {
      const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
      const totalBytes = (typeSizes[type] || 1) * numValues;
      if (totalBytes <= 4) return valueField;
      return tiffStart + view.getUint32(valueField, littleEndian);
    }

    walkIfd(ifd0Offset, (tag, type, numValues, valueField) => {
      if (tag === 0x8769) {
        exifIfdOffset = tiffStart + view.getUint32(valueField, littleEndian);
      } else if (tag === 0x8825) {
        gpsIfdOffset = tiffStart + view.getUint32(valueField, littleEndian);
      } else if (tag === 0x0132 && type === 2 && !dateRaw) {
        dateRaw = readAscii(view, getValueOffset(type, numValues, valueField), numValues);
      }
    });

    if (exifIfdOffset) {
      walkIfd(exifIfdOffset, (tag, type, numValues, valueField) => {
        if ((tag === 0x9003 || tag === 0x9004) && type === 2) {
          const val = readAscii(view, getValueOffset(type, numValues, valueField), numValues);
          if (val && (tag === 0x9003 || !dateRaw)) dateRaw = val;
        }
      });
    }

    let lat = NaN;
    let lon = NaN;
    let latRef = 'N';
    let lonRef = 'E';

    if (gpsIfdOffset) {
      walkIfd(gpsIfdOffset, (tag, type, numValues, valueField) => {
        if (tag === 0x0001 && type === 2) {
          latRef = readAscii(view, getValueOffset(type, numValues, valueField), numValues) || 'N';
        } else if (tag === 0x0002 && type === 5 && numValues >= 3) {
          lat = readGpsTriple(view, getValueOffset(type, numValues, valueField), littleEndian);
        } else if (tag === 0x0003 && type === 2) {
          lonRef = readAscii(view, getValueOffset(type, numValues, valueField), numValues) || 'E';
        } else if (tag === 0x0004 && type === 5 && numValues >= 3) {
          lon = readGpsTriple(view, getValueOffset(type, numValues, valueField), littleEndian);
        }
      });
    }

    if (Number.isFinite(lat) && latRef.toUpperCase() === 'S') lat = -Math.abs(lat);
    if (Number.isFinite(lon) && lonRef.toUpperCase() === 'W') lon = -Math.abs(lon);

    const parsedDate = parseExifDate(dateRaw);
    return {
      date: parsedDate.date,
      timeStr: parsedDate.timeStr,
      lat: Number.isFinite(lat) ? Number(lat.toFixed(6)) : null,
      lon: Number.isFinite(lon) ? Number(lon.toFixed(6)) : null
    };
  }

  function extractExifFromArrayBuffer(buffer) {
    try {
      const view = new DataView(buffer);
      if (view.byteLength < 12) return { date: '', timeStr: '', lat: null, lon: null };

      // Standard JPEG SOI (0xFFD8)
      if (view.getUint16(0, false) === 0xffd8) {
        let offset = 2;
        while (offset + 4 <= view.byteLength) {
          if (view.getUint8(offset) !== 0xff) break;
          const marker = view.getUint8(offset + 1);
          if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
          const segLen = view.getUint16(offset + 2, false);
          if (segLen < 2) break;
          if (marker === 0xe1 && offset + 10 <= view.byteLength) {
            const header = readAscii(view, offset + 4, 6);
            if (header === 'Exif') {
              return parseTiff(view, offset + 10);
            }
          }
          offset += 2 + segLen;
        }
      }
    } catch (e) {
      // Ignore malformed headers
    }
    return { date: '', timeStr: '', lat: null, lon: null };
  }

  // 2D ray-casting point-in-ring (independent of GeoJSON polygon winding order)
  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > lat) !== (yj > lat)) &&
        (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInPolygon(lon, lat, rings) {
    if (!rings || !rings.length || !pointInRing(lon, lat, rings[0])) return false;
    for (let i = 1; i < rings.length; i++) {
      if (pointInRing(lon, lat, rings[i])) return false;
    }
    return true;
  }

  function pointInGeometry(lon, lat, geom) {
    if (!geom) return false;
    if (geom.type === 'Polygon') return pointInPolygon(lon, lat, geom.coordinates);
    if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        if (pointInPolygon(lon, lat, poly)) return true;
      }
    }
    return false;
  }

  function minDistSqToGeometry(lon, lat, geom) {
    let best = Infinity;
    function scanRing(ring) {
      for (const pt of ring) {
        const dx = pt[0] - lon;
        const dy = pt[1] - lat;
        const d2 = dx * dx + dy * dy;
        if (d2 < best) best = d2;
      }
    }
    if (!geom) return best;
    if (geom.type === 'Polygon') {
      if (geom.coordinates[0]) scanRing(geom.coordinates[0]);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        if (poly[0]) scanRing(poly[0]);
      }
    }
    return best;
  }

  function findPrefectureFromCoords(lat, lon, geoJson) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !geoJson || !Array.isArray(geoJson.features)) {
      return '場所不明';
    }
    // Quick bounding box for Japan (including Yonaguni & Etorofu & Ogasawara)
    if (lat < 20 || lat > 46.5 || lon < 122 || lon > 154.5) {
      return '場所不明';
    }
    for (const f of geoJson.features) {
      if (pointInGeometry(lon, lat, f.geometry)) {
        return f.properties && f.properties.nam_ja ? f.properties.nam_ja : '場所不明';
      }
    }
    // Coastal/bridge fallback: within ~0.18 degrees (~18km) of simplified polygon boundary
    let bestPref = '場所不明';
    let bestDistSq = 0.18 * 0.18;
    for (const f of geoJson.features) {
      const d2 = minDistSqToGeometry(lon, lat, f.geometry);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestPref = f.properties && f.properties.nam_ja ? f.properties.nam_ja : '場所不明';
      }
    }
    return bestPref;
  }

  async function reverseGeocodeJapan(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { city: '', spot: '' };
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    try {
      const url = `https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
      const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res.ok) return { city: '', spot: '' };
      const data = await res.json();
      const lv01 = data && data.results && data.results.lv01Nm ? String(data.results.lv01Nm).trim() : '';
      return { city: lv01 && lv01 !== '−' ? lv01 : '', spot: '' };
    } catch (e) {
      return { city: '', spot: '' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const api = {
    extractExifFromArrayBuffer,
    findPrefectureFromCoords,
    reverseGeocodeJapan
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.PhotoExifGeo = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
