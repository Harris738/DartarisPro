// Zuletzt geladene Daten auf dem Gerät, für die Anzeige ohne Internet
const NAMES = ["profile", "matches", "events", "friends"];
const cacheKey = (uid, name) => `fc_cache_${name}_${uid}`;

export function readCache(uid, name) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(uid, name)));
  } catch {
    return null;
  }
}

export function writeCache(uid, name, value) {
  try {
    localStorage.setItem(cacheKey(uid, name), JSON.stringify(value));
  } catch (error) {
    console.warn("Letzter Stand konnte nicht gespeichert werden:", error);
  }
}

export function clearCache(uid) {
  NAMES.forEach((name) => localStorage.removeItem(cacheKey(uid, name)));
}

// Hochgeladene Bilder sind direkt gespeichert, Links brauchen Internet
export function cachedPhoto(uid) {
  const photo = readCache(uid, "profile")?.photo;
  return photo?.startsWith("data:") ? photo : null;
}
