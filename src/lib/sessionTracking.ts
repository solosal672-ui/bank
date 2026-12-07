import { initializeFirebase } from '@/firebase';
import { collection, addDoc, serverTimestamp, getDocs, query, orderBy, limit, doc, updateDoc, deleteDoc } from 'firebase/firestore';

/** Known fake/placeholder locations that indicate stale mock data from early seeds */
const STALE_LOCATIONS = ['Madrid, ES', 'Madrid, Spain'];

/**
 * Multi-provider geolocation service that falls back gracefully if any provider is rate-limited or fails.
 */
export async function fetchCurrentLocation(): Promise<string> {
  // 1. Primary provider: ipwho.is (Fast, HTTPS, CORS open, no API key)
  try {
    const res = await fetch('https://ipwho.is/', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success !== false && data.city) {
        const country = data.country_code || data.country || '';
        return country ? `${data.city}, ${country}` : data.city;
      }
    }
  } catch (e) {
    // Continue to fallback
  }

  // 2. Secondary provider: geojs.io (Free & reliable)
  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.city) {
        const country = data.country_code || data.country || '';
        return country ? `${data.city}, ${country}` : data.city;
      }
    }
  } catch (e) {
    // Continue to fallback
  }

  // 3. Third provider: freeipapi.com
  try {
    const res = await fetch('https://freeipapi.com/api/json', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.cityName) {
        const country = data.countryCode || data.countryName || '';
        return country ? `${data.cityName}, ${country}` : data.cityName;
      }
    }
  } catch (e) {
    // Continue to fallback
  }

  // 4. Last resort provider: ipapi.co
  try {
    const res = await fetch('https://ipapi.co/json/', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.city && !data.error) {
        const country = data.country_code || data.country_name || '';
        return country ? `${data.city}, ${country}` : data.city;
      }
    }
  } catch (e) {
    // Geolocation unavailable
  }

  return 'Ubicación Desconocida';
}

/**
 * Accurately parses user agent to detect OS, device, and browser.
 */
export function getDeviceInfo(): string {
  if (typeof window === 'undefined') return 'Dispositivo Desconocido';
  const ua = window.navigator.userAgent;
  let device = 'Dispositivo';

  if (ua.includes('iPhone')) {
    device = 'iPhone';
  } else if (ua.includes('iPad')) {
    device = 'iPad';
  } else if (ua.includes('Macintosh') || ua.includes('Mac OS')) {
    device = 'MacBook / Mac';
  } else if (ua.includes('Windows NT 10.0')) {
    device = 'PC Windows 10/11';
  } else if (ua.includes('Windows')) {
    device = 'PC Windows';
  } else if (ua.includes('Android')) {
    device = 'Android';
  } else if (ua.includes('Linux')) {
    device = 'Linux';
  }

  let browser = '';
  if (ua.includes('Chrome') && !ua.includes('Edg') && !ua.includes('OPR')) {
    browser = 'Chrome';
  } else if (ua.includes('Safari') && !ua.includes('Chrome')) {
    browser = 'Safari';
  } else if (ua.includes('Firefox')) {
    browser = 'Firefox';
  } else if (ua.includes('Edg')) {
    browser = 'Edge';
  } else if (ua.includes('OPR') || ua.includes('Opera')) {
    browser = 'Opera';
  }

  return browser ? `${device} (${browser})` : device;
}

/**
 * Deletes all existing login sessions for a user (used to purge stale/mock data).
 */
export async function deleteAllSessions(userId: string): Promise<void> {
  try {
    const { db } = initializeFirebase();
    const sessionsRef = collection(db, 'users', userId, 'login_sessions');
    const snapshot = await getDocs(sessionsRef);
    const deletions = snapshot.docs.map(d => deleteDoc(doc(db, 'users', userId, 'login_sessions', d.id)));
    await Promise.all(deletions);
  } catch (error) {
    console.error('Error deleting sessions:', error);
  }
}

/**
 * Checks if existing sessions contain stale/fake legacy mock data and purges them.
 * If no sessions exist or remaining is empty, auto-tracks current session so the user never sees an empty state.
 */
export async function cleanAndRefreshSessions(userId: string): Promise<any[]> {
  try {
    const existing = await getLoginSessions(userId);

    if (existing.length === 0) {
      await trackLoginSession(userId, true);
      return getLoginSessions(userId);
    }

    const staleDocs = existing.filter(s =>
      STALE_LOCATIONS.some(fake => typeof s.location === 'string' && s.location.includes(fake)) ||
      (typeof s.device === 'string' && (s.device.includes('iPhone 15 Pro') || s.device.includes('MacBook Pro 16"')))
    );

    if (staleDocs.length > 0) {
      const { db } = initializeFirebase();
      const deletions = staleDocs.map(d => deleteDoc(doc(db, 'users', userId, 'login_sessions', d.id)));
      await Promise.all(deletions);
      const remaining = await getLoginSessions(userId);
      if (remaining.length === 0) {
        await trackLoginSession(userId, true);
        return getLoginSessions(userId);
      }
      return remaining;
    }

    return existing;
  } catch (error) {
    console.error('Error in cleanAndRefreshSessions:', error);
    return [];
  }
}

export async function trackLoginSession(userId: string, isSuccess: boolean = true) {
  try {
    const { db } = initializeFirebase();
    const device = getDeviceInfo();
    const location = await fetchCurrentLocation();
    const userAgent = typeof window !== 'undefined' ? window.navigator.userAgent : '';

    const sessionsRef = collection(db, 'users', userId, 'login_sessions');
    await addDoc(sessionsRef, {
      device,
      location,
      status: isSuccess ? 'Success' : 'Failed',
      timestamp: serverTimestamp(),
      userAgent
    });

    // Update user document with current active location & device
    try {
      await updateDoc(doc(db, 'users', userId), {
        lastLocation: location,
        lastDevice: device
      });
    } catch (_) {}
  } catch (error) {
    console.error('Error tracking login session:', error);
  }
}

export async function getLoginSessions(userId: string) {
  try {
    const { db } = initializeFirebase();
    const sessionsRef = collection(db, 'users', userId, 'login_sessions');
    const q = query(sessionsRef, orderBy('timestamp', 'desc'), limit(5));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (error) {
    console.error('Error fetching login sessions:', error);
    return [];
  }
}

