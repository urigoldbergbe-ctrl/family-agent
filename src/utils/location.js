const { getKnownPlaces, updateLocation, getCurrentLocation } = require('../services/supabase');
const { sendToOwner } = require('../services/twilio');

// Haversine distance in meters
function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Match lat/lng against known places
async function resolvePlace(lat, lng) {
  const places = await getKnownPlaces();
  for (const place of places) {
    const dist = distanceMeters(lat, lng, place.lat, place.lng);
    if (dist <= place.radius_meters) {
      return place;
    }
  }
  return null; // unknown location
}

// Called when a new location arrives (from WhatsApp or iOS shortcut)
async function handleLocationUpdate(lat, lng, { sendNotifications = true } = {}) {
  const prev = await getCurrentLocation();
  const prevPlace = prev?.place_name;

  const matched = await resolvePlace(lat, lng);
  const newPlace = matched?.name || null;

  await updateLocation(lat, lng, newPlace);

  // Only act if we moved to a *new* named place
  if (newPlace && newPlace !== prevPlace && sendNotifications) {
    return { arrived: true, place: matched };
  }

  return { arrived: false, place: matched };
}

module.exports = { distanceMeters, resolvePlace, handleLocationUpdate };
