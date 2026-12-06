import axios from 'axios';
import { Console } from 'console';
import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Ensure root .env is loaded if not already loaded by process
if (!process.env.OLA_MAPS_API_KEY && !process.env.GOOGLE_MAPS_API_KEY) {
    dotenv.config({ path: resolve(__dirname, '../../.env') });
}

// console.log('OLA_MAPS_API_KEY', process.env.OLA_MAPS_API_KEY);

// Store location (geocode / reverse geocode) ab Google Maps se hota hai
const GOOGLE_GEOCODE_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const OLA_AUTOCOMPLETE_URL = 'https://api.olamaps.io/places/v1/autocomplete';
const REQUEST_TIMEOUT_MS = 10000;
const AUTOCOMPLETE_MIN_CHARS = 2;

// OLA Maps sirf India cover karta hai — iske bahar ke coordinates ya to
// galat picker (e.g. Photon/OSM) se aaye hai ya lat/lng ulte bheje gaye hai.
const INDIA_BOUNDS = { minLat: 6, maxLat: 37.5, minLng: 68, maxLng: 97.5 };

export function isWithinIndia(lat, lng) {
    return lat >= INDIA_BOUNDS.minLat && lat <= INDIA_BOUNDS.maxLat
        && lng >= INDIA_BOUNDS.minLng && lng <= INDIA_BOUNDS.maxLng;
}

// null = coordinates theek hai, warna clear error message
export function indiaBoundsError(lat, lng) {
    if (isWithinIndia(lat, lng)) return null;
    if (isWithinIndia(lng, lat)) {
        return `Latitude and longitude appear to be swapped (got latitude ${lat}, longitude ${lng}). Send latitude first, e.g. latitude ${lng}, longitude ${lat}`;
    }
    return `Location (${lat}, ${lng}) is outside India. Please select a location within India`;
}

// Do points ke beech approx distance (meters)
function distanceMeters(lat1, lng1, lat2, lng2) {
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Env/secret se key — k8s secret ya Windows .env se aksar key ke saath
// quotes, spaces ya carriage-return chipak jaate hai jo dikhte nahi par OLA key reject
// kar deta hai. Isliye saaf karke hi use karo.
function getOlaApiKey() {
    return String(process.env.OLA_MAPS_API_KEY || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function getGoogleApiKey() {
    return String(process.env.GOOGLE_MAPS_API_KEY || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
}

const isBlankValue = (v) => v === undefined || v === null || String(v).trim() === '';

function readLatLng(location) {
    const loc = location || {};
    const lat = loc.lat !== undefined ? loc.lat : loc.latitude;
    const lng = loc.lng !== undefined ? loc.lng : loc.longitude;
    if (lat === undefined || lng === undefined || isNaN(Number(lat)) || isNaN(Number(lng))) {
        return { latitude: null, longitude: null };
    }
    return { latitude: Number(lat), longitude: Number(lng) };
}

export class OlaMapsService {

    /**
     * Search-as-you-type address suggestions (OLA Places Autocomplete).
     * @param {string} input - Search text (e.g. 'ens enterprises noida').
     * @param {{ latitude?: number|string, longitude?: number|string }} [bias] - Optional point to rank nearby results higher.
     * @returns {Promise<{ data?: Array<{ description: string, mainText: string, secondaryText: string, placeId: string|null, latitude: number|null, longitude: number|null, types: string[] }>, error?: string, status?: number }>}
     */
    static async placesAutocomplete(input, bias = {}) {
        if (!input || typeof input !== 'string' || !input.trim()) {
            return { error: 'Search input is required for autocomplete', status: 400 };
        }
        // Bahut chhota text — OLA call (paid) mat karo, khali list do
        if (input.trim().length < AUTOCOMPLETE_MIN_CHARS) return { data: [] };

        const apiKey = getOlaApiKey();

        // FOR TEST
        // console.log("TEST apiKey", apiKey)

        if (!apiKey) {
            console.error('[OlaMapsService] Missing OLA_MAPS_API_KEY in environment variables');
            return { error: 'OLA Maps API key is not configured on the server', status: 500 };
        }

        const params = { input: input.trim(), api_key: apiKey };
        const biasLat = Number(bias.latitude);
        const biasLng = Number(bias.longitude);
        if (!isBlankValue(bias.latitude) && !isBlankValue(bias.longitude) && !isNaN(biasLat) && !isNaN(biasLng)) {
            params.location = `${biasLat},${biasLng}`;
        }

        try {
            const response = await axios.get(OLA_AUTOCOMPLETE_URL, { params, timeout: REQUEST_TIMEOUT_MS });

            const predictions = response.data?.predictions || [];
            const results = predictions.map((p) => {
                const { latitude, longitude } = readLatLng(p.geometry?.location);
                return {
                    description: p.description || '',
                    mainText: p.structured_formatting?.main_text || p.description || '',
                    secondaryText: p.structured_formatting?.secondary_text || '',
                    placeId: p.place_id || p.placeId || null,
                    latitude,
                    longitude,
                    types: Array.isArray(p.types) ? p.types : [],
                };
            });

            return { data: results };
        } catch (err) {
            return OlaMapsService._handleAxiosError(err, 'places autocomplete');
        }
    }

    /**
     * Geocode an address to geographic coordinates (latitude & longitude).
     * @param {string} address - Plain text address.
     * @returns {Promise<{ data?: { latitude: number, longitude: number, formattedAddress: string, placeId: string|null, raw: object }, error?: string, status?: number }>}
     */
    static async geocodeAddress(address) {
        if (!address || typeof address !== 'string' || !address.trim()) {
            return { error: 'Address is required for geocoding', status: 400 };
        }

        const apiKey = getGoogleApiKey();
        if (!apiKey) {
            console.error('[GoogleMaps] Missing GOOGLE_MAPS_API_KEY in environment variables');
            return { error: 'Google Maps API key is not configured on the server', status: 500 };
        }

        const text = address.trim();
        try {
            const response = await axios.get(GOOGLE_GEOCODE_URL, {
                params: { address: text, region: 'in', components: 'country:IN', key: apiKey },
                timeout: REQUEST_TIMEOUT_MS,
            });

            const status = response.data?.status;
            if (status === 'ZERO_RESULTS') {
                return { error: `No geocoding results found for address: '${text}'`, status: 404 };
            }
            if (status !== 'OK') {
                return { error: response.data?.error_message || `Google geocoding failed: ${status}`, status: 502 };
            }

            // Sirf India ke andar ke results
            const inIndia = (response.data.results || []).filter((r) => {
                const l = r.geometry?.location || {};
                return isWithinIndia(l.lat, l.lng);
            });
            if (inIndia.length === 0) {
                return { error: `Could not find an exact location for address: '${text}' within India`, status: 404 };
            }

            const first = inIndia[0];
            const loc = first.geometry.location;
            return {
                data: {
                    latitude: loc.lat,
                    longitude: loc.lng,
                    formattedAddress: first.formatted_address || text,
                    placeId: first.place_id || null,
                    raw: first,
                },
            };
        } catch (err) {
            return OlaMapsService._handleAxiosError(err, 'geocoding');
        }
    }

    /**
     * Reverse-geocode geographic coordinates (latitude & longitude) to a readable address.
     * @param {number|string} latitude - Latitude (-90 to 90).
     * @param {number|string} longitude - Longitude (-180 to 180).
     * @returns {Promise<{ data?: { address: string, latitude: number, longitude: number, placeId: string|null, raw: object }, error?: string, status?: number }>}
     */
    static async reverseGeocode(latitude, longitude) {
        if (latitude === undefined || latitude === null || String(latitude).trim() === '') {
            return { error: 'Latitude is required for reverse geocoding', status: 400 };
        }
        if (longitude === undefined || longitude === null || String(longitude).trim() === '') {
            return { error: 'Longitude is required for reverse geocoding', status: 400 };
        }

        const lat = Number(latitude);
        const lng = Number(longitude);

        if (isNaN(lat)) {
            return { error: `Invalid latitude value '${latitude}'. Must be a valid number between -90 and 90`, status: 400 };
        }
        if (isNaN(lng)) {
            return { error: `Invalid longitude value '${longitude}'. Must be a valid number between -180 and 180`, status: 400 };
        }

        if (lat < -90 || lat > 90) {
            return { error: `Latitude must be between -90 and 90, got: ${lat}`, status: 400 };
        }
        if (lng < -180 || lng > 180) {
            return { error: `Longitude must be between -180 and 180, got: ${lng}`, status: 400 };
        }

        const boundsError = indiaBoundsError(lat, lng);
        if (boundsError) return { error: boundsError, status: 400 };

        const apiKey = getGoogleApiKey();
        if (!apiKey) {
            console.error('[GoogleMaps] Missing GOOGLE_MAPS_API_KEY in environment variables');
            return { error: 'Google Maps API key is not configured on the server', status: 500 };
        }

        try {
            const response = await axios.get(GOOGLE_GEOCODE_URL, {
                params: { latlng: `${lat},${lng}`, region: 'in', key: apiKey },
                timeout: REQUEST_TIMEOUT_MS,
            });

            const status = response.data?.status;
            if (status === 'ZERO_RESULTS') {
                return { error: `No address found for coordinates: (${lat}, ${lng})`, status: 404 };
            }
            if (status !== 'OK') {
                return { error: response.data?.error_message || `Google reverse geocoding failed: ${status}`, status: 502 };
            }

            const results = response.data.results || [];
            const firstResult = OlaMapsService._pickNearestResult(results, lat, lng);
            const address = firstResult.formatted_address;
            if (!address) {
                return { error: 'Google did not return a formatted address for the coordinates', status: 502 };
            }

            return {
                data: {
                    address,
                    latitude: lat,
                    longitude: lng,
                    placeId: firstResult.place_id || null,
                    raw: firstResult,
                },
            };
        } catch (err) {
            return OlaMapsService._handleAxiosError(err, 'reverse geocoding');
        }
    }

    static _pickNearestResult(results, lat, lng) {
        // Barabar doori pe saaf address wale types pehle (order = priority)
        const PREFERRED_TYPES = ['street_address', 'premise'];
        const TIE_METERS = 15;

        const scored = results
            .filter((r) => r.formatted_address || r.formattedAddress)
            .map((r) => {
                const point = readLatLng(r.geometry?.location);
                const distance = point.latitude === null ? Infinity : distanceMeters(lat, lng, point.latitude, point.longitude);
                const rank = PREFERRED_TYPES.findIndex((t) => (r.types || []).includes(t));
                return { r, distance, rank: rank === -1 ? PREFERRED_TYPES.length : rank };
            });
        if (!scored.length) return results[0];

        const minDistance = Math.min(...scored.map((s) => s.distance));
        const closest = scored.filter((s) => s.distance - minDistance <= TIE_METERS);
        closest.sort((a, b) => a.rank - b.rank || a.distance - b.distance);
        return closest[0].r;
    }

    /**
     * Map Axios HTTP & network errors to consistent service error responses.
     */
    static _handleAxiosError(err, operation) {
        if (err.response) {
            const httpStatus = err.response.status;
            const respData = err.response.data;
            const errorMsg = respData?.message || respData?.error || respData?.errorMessage;

            if (httpStatus === 400) {
                return { error: `Invalid ${operation} request: ${errorMsg || 'Bad Request'}`, status: 400 };
            }
            if (httpStatus === 401 || httpStatus === 403) {
                // OLA ka asli reason bhi bhejo (e.g. "Domain  is not allowed.",
                // firewall "Access Denied") taaki bina server logs ke pata chale
                const isHtml = typeof respData === 'string' && /<html/i.test(respData);
                const reason = errorMsg || (isHtml ? 'Access Denied by OLA firewall' : (typeof respData === 'string' ? respData.slice(0, 100) : 'no reason given'));
                const keyLength = getOlaApiKey().length;
                console.error(`[OlaMapsService] Authentication failed (${httpStatus}): ${reason} | server key length: ${keyLength}`);
                return { error: `OLA Maps API authentication failed (${httpStatus}: ${reason}; server key length: ${keyLength}). Please verify API key configuration.`, status: 502 };
            }
            if (httpStatus === 404) {
                return { error: `No ${operation} results found`, status: 404 };
            }
            if (httpStatus >= 500) {
                console.error(`[OlaMapsService] Provider returned 5xx error (${httpStatus}):`, errorMsg);
                return { error: 'OLA Maps service is temporarily unavailable. Please try again later.', status: 502 };
            }

            return { error: errorMsg || `OLA Maps API request failed with status ${httpStatus}`, status: httpStatus };
        }

        if (err.code === 'ECONNABORTED' || err.message?.toLowerCase().includes('timeout')) {
            console.error(`[OlaMapsService] Request timed out during ${operation}`);
            return { error: 'OLA Maps API request timed out. Please try again.', status: 504 };
        }

        console.error(`[OlaMapsService] Network/system error during ${operation}:`, err.message);
        return { error: `Failed to connect to OLA Maps service: ${err.message}`, status: 502 };
    }
}

export default OlaMapsService;