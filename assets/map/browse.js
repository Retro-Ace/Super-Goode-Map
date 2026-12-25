'use strict';

function normalizeName(name) {
  return name
    .replace(/\s+/g, ' ')
    .replace(/[’']/g, "'")
    .trim();
}

function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, "'")
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9']+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function buildSearchText(item) {
  return normalizeSearchText([
    item.name,
    item.city,
    item.subtitle,
  ].filter(Boolean).join(' '));
}

function hasUsableCoordinates(value) {
  if (!value) return false;
  if (value.lat === null || value.lat === undefined || value.lat === '') return false;
  if (value.lng === null || value.lng === undefined || value.lng === '') return false;
  const lat = Number(value.lat);
  const lng = Number(value.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  return true;
}

function normalizeReviewUrl(rawUrl) {
  if (!rawUrl) return '';

  const trimmed = String(rawUrl).trim();
  if (!trimmed) return '';

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const keepParams = new Set();

  if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    ['v', 'list', 'index', 't', 'start', 'end'].forEach((key) => keepParams.add(key));
  } else if (host === 'youtu.be') {
    ['t', 'start', 'end'].forEach((key) => keepParams.add(key));
  }

  const nextParams = new URLSearchParams();
  for (const [key, value] of parsed.searchParams.entries()) {
    if (keepParams.has(key)) {
      nextParams.append(key, value);
    }
  }

  parsed.search = nextParams.toString();
  parsed.hash = '';

  return parsed.toString();
}

function hasUsableHttpUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(String(rawUrl));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function googleMapsPlaceUrl(item) {
  if (hasUsableHttpUrl(item.googlePlaceUrl)) return item.googlePlaceUrl;
  if (hasUsableHttpUrl(item.loc?.googlePlaceUrl)) return item.loc.googlePlaceUrl;
  return '';
}

function fullAddressForDirections(item) {
  const address = item.address || item.loc?.address || '';
  const city = item.city || item.loc?.city || '';
  const state = item.state || item.loc?.state || '';
  return [address, city, state].filter(Boolean).join(', ');
}

function directionsTargetInfo(item) {
  const special = visitLink(item);
  if (special) return special;
  const placeUrl = googleMapsPlaceUrl(item);
  if (placeUrl) {
    return { href: placeUrl, type: 'googlePlaceUrl' };
  }
  if (hasUsableHttpUrl(item.directionsUrl)) {
    return { href: item.directionsUrl, type: 'directionsUrl' };
  }
  if (hasUsableHttpUrl(item.loc?.directionsUrl)) {
    return { href: item.loc.directionsUrl, type: 'directionsUrl' };
  }
  const destination = fullAddressForDirections(item);
  if (destination) {
    return {
      href: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`,
      type: 'generated_fallback',
    };
  }
  return {
    href: `https://www.google.com/maps/search/${encodeURIComponent(normalizeName(item.name) + ', Chicago, IL')}`,
    type: 'generated_fallback',
  };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'", '&#39;');
}

function trackAnalyticsEvent(eventName, params = {}) {
  try {
    if (typeof window.gtag !== 'function') return;
    const safeParams = Object.fromEntries(
      Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
    );
    window.gtag('event', eventName, safeParams);
  } catch (_) {
    // No-op if analytics is unavailable or blocked.
  }
}

function analyticsItemParams(item, extras = {}) {
  return {
    restaurant_name: item?.name || '',
    score: Number(item?.score),
    city: item?.city || '',
    ...extras,
  };
}

function trackReviewClick(item, sourceSurface, url = item?.reviewUrl) {
  const reviewUrl = normalizeReviewUrl(url);
  trackAnalyticsEvent('watch_review_click', analyticsItemParams(item, {
    source_surface: sourceSurface,
    review_url: reviewUrl,
  }));
}

function trackDirectionsClick(item, sourceSurface) {
  const directionTarget = directionsTargetInfo(item);
  trackAnalyticsEvent('directions_click', analyticsItemParams(item, {
    source_surface: sourceSurface,
    directions_type: directionTarget.type,
  }));
}

function trackLocateClick(surface) {
  trackAnalyticsEvent('locate_click', { surface });
}

function trackFitPinsClick(surface) {
  trackAnalyticsEvent('fit_pins_click', {
    surface,
    results_count: getFilteredItems().length,
  });
}

function shouldTrackPopupOpen(item) {
  const now = Date.now();
  if (
    state.analytics.lastPopupOpenId === item.id &&
    now - state.analytics.lastPopupOpenAt < 800
  ) {
    return false;
  }
  state.analytics.lastPopupOpenId = item.id;
  state.analytics.lastPopupOpenAt = now;
  return true;
}

function trackRestaurantPinOpen(item) {
  if (!shouldTrackPopupOpen(item)) return;
  trackAnalyticsEvent('restaurant_pin_open', analyticsItemParams(item));
}

function trackRestaurantCardOpen(item) {
  trackAnalyticsEvent('restaurant_card_open', analyticsItemParams(item, {
    source_surface: 'card',
  }));
}

function scheduleSearchUsedEvent() {
  window.clearTimeout(state.analytics.searchDebounce);
  state.analytics.searchDebounce = window.setTimeout(() => {
    const rawQuery = els.searchInput.value.trim();
    const normalizedQuery = normalizeSearchText(rawQuery);
    if (!normalizedQuery) {
      state.analytics.lastTrackedSearchQuery = '';
      return;
    }
    if (state.analytics.lastTrackedSearchQuery === normalizedQuery) {
      return;
    }
    state.analytics.lastTrackedSearchQuery = normalizedQuery;
    trackAnalyticsEvent('search_used', {
      query: rawQuery,
      query_length: rawQuery.length,
      results_count: getFilteredItems().length,
    });
  }, 450);
}

function trackScoreFilterChanged() {
  trackAnalyticsEvent('score_filter_changed', {
    score_filter_value: els.scoreFilter.value,
    results_count: getFilteredItems().length,
  });
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const toRad = (value) => value * Math.PI / 180;
  const earthRadius = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function distanceMiles(item) {
  if (!state.userLocation || !item.mapped) return null;
  if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) return null;
  return haversineMiles(state.userLocation.lat, state.userLocation.lng, item.lat, item.lng);
}

function loadSavedLocations() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    let changed = false;
    for (const item of state.items) {
      const s = saved[item.name];
      if (!s) continue;

      const sharedHasCoords = hasUsableCoordinates(item);
      const savedHasCoords = hasUsableCoordinates(s);

      if (sharedHasCoords) {
        if (savedHasCoords || s.address) {
          delete saved[item.name];
          changed = true;
        }
        item.mapped = true;
        continue;
      }

      if (!savedHasCoords) {
        delete saved[item.name];
        changed = true;
        continue;
      }

      item.lat = Number(s.lat);
      item.lng = Number(s.lng);
      item.address = s.address || item.address || '';
      item.mapped = true;
    }

    if (changed) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    }
  } catch (err) {
    console.warn('Could not load saved locations', err);
  }
}

function loadUserLocation() {
  try {
    const raw = localStorage.getItem(USER_LOCATION_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    return hasUsableCoordinates(saved) ? saved : null;
  } catch (err) {
    console.warn('Could not load user location', err);
    return null;
  }
}

function saveUserLocation(loc) {
  try { localStorage.setItem(USER_LOCATION_KEY, JSON.stringify(loc)); } catch { /* Session only. */ }
}

function persistItem(item) {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  saved[item.name] = { lat:item.lat, lng:item.lng, address:item.address || '' };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
}

async function geocodeItem(item) {
  if (item.locating) return false;
  item.locating = true;
  item.failed = false;

  const shared = state.sharedIndex.get(normalizeName(item.name).toLowerCase());
  if (shared && Number.isFinite(shared.lat) && Number.isFinite(shared.lng)) {
    item.lat = shared.lat;
    item.lng = shared.lng;
    item.address = shared.address || '';
    item.googlePlaceUrl = shared.googlePlaceUrl || item.googlePlaceUrl || '';
    item.reviewUrl = normalizeReviewUrl(shared.reviewUrl || item.reviewUrl || '');
    item.directionsUrl = shared.directionsUrl || item.directionsUrl || '';
    item.mapped = true;
    item.locating = false;
    persistItem(item);
    // The next render reconciles visible map markers.
    render();
    return true;
  }

  item.locating = false;
  item.failed = true;
  render();
  return false;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function buildQueue() {
  const filtered = getFilteredItems();
  const remaining = filtered.filter(item => !item.mapped);
  const rest = state.items.filter(item => !item.mapped && !remaining.includes(item));
  return [...remaining, ...rest];
}

function startAutoLocation(force = false) {
  if (state.autoStarted && !force) return;
  state.autoStarted = true;
  state.locatingQueue = buildQueue();
  state.queueIndex = 0;
  runLocateQueue();
}

async function runLocateQueue() {
  if (state.locateTimer) return;
  state.locateTimer = true;
  while (state.queueIndex < state.locatingQueue.length) {
    const item = state.locatingQueue[state.queueIndex++];
    if (!item || item.mapped) continue;
    await geocodeItem(item);
    await sleep(1200);
  }
  state.locateTimer = null;
}

function refreshQueue() {
  if (!state.autoStarted || state.items.every(item=>item.mapped)) return;
  state.locatingQueue = buildQueue();
  state.queueIndex = 0;
  state.locateTimer = null;
  runLocateQueue();
}

async function loadSharedData() {
  if (location.protocol === 'file:') return useData(DATA);
  let lastError = null;
  for (const url of SHARED_DATA_URLS) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Failed to load ${url}: ${response.status}`);
      }
      const data = await response.json();
      useData(data);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Failed to load shared data');
}

// Review covers and dates are optional web assets. Never match media by restaurant name.
const media = window.reviewMedia || { dates:{}, history:{} };
const els = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id, el]));
const mobile = matchMedia('(max-width: 768px)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const SAVED_KEY = 'supergoode-saved-places-v1';
const scoreTier = score => score >= 9 ? 'gold' : score >= 8 ? 'purple' : 'gray';
const postKey = url => url.match(/\/(?:reels?|p|tv|video)\/([\w-]+)/)?.[1];
const dateFormat = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const dateLabel = date => dateFormat.format(new Date(date + 'T12:00:00Z'));
const state = {
  items: [], sharedIndex: new Map(), userLocation:loadUserLocation(), userMarker:null, selectedItemId:null,
  nearbyOnly:false, area:null, savedOnly:false, saved:readSaved(), filtered:[], displayCount:0,
  map:null, markers:new Map(), popup:null, cities:[], autoStarted:false, locateTimer:null, locatingQueue:[],
  analytics:{lastTrackedSearchQuery:''}
};

const icons = {
  search:'M20.5 20.5l-5-5 M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  heart:'M12 20.5 4.2 13C-2 6.5 6.5-.6 12 6c5.5-6.6 14 .5 7.8 7z',
  share:'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3',
  expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  fit:'M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4M8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0',
  locate:'M12 2v3m0 14v3M2 12h3m14 0h3m-17 0a7 7 0 1 0 14 0 7 7 0 1 0-14 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  shuffle:'M3 6h2c6 0 7 12 13 12h3l-3-3m3 3-3 3M3 18h2c2 0 3.6-1.7 5-3.5M14 9c1-1.6 2.2-3 4-3h3l-3-3m3 3-3 3',
  star:'m12 2 3.1 6.5 7.1 1-5.1 5 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5.1-5 7.1-1z',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M9 10a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
  down:'m6 9 6 6 6-6', up:'m6 15 6-6 6 6', close:'M6 6l12 12M6 18 18 6',
  map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15',
  directions:'m12 2 10 10-10 10L2 12zM9 15v-4h7l-2.5-2.5M16 11l-2.5 2.5',
  play:'M7 4v16l13-8z', list:'M8 5h13M8 12h13M8 19h13M3 5h1m-1 7h1m-1 7h1'
};
function icon(name) {
  return `<svg class="icon i-${name}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${icons[name]}"/></svg>`;
}
for (const i of document.querySelectorAll('[data-icon]')) i.outerHTML = icon(i.dataset.icon);

const foodTypes = {
  'Pizza':/pizz|pinsa|calzone|tavern style/,
  'Burgers':/burger|smash patt|patty melt/,
  'Italian beef':/italian beef|beef and sausage|beef combo|cheesy beef|italian juicy beef/,
  'Tacos':/taco|quesabirria/,
  'BBQ':/\bbbq|barbe[cq]ue|brisket|smokehouse|pulled pork|burnt ends|\bribs?\b/,
  'Sandwiches':/sandwich|sando|sandy|\bsubs?\b|hoagie|grinder|italian beef|cheese ?steak|panini|po boy|deli\b/,
  'Chicken':/chicken|\bwings?\b|pollo|tenders|nashville hot/,
  'Hot dogs':/hot ?dogs?|char ?dogs?|corn ?dog|chicago dog|vienna beef|red hots|frankfurter/,
  'Seafood':/shrimp|lobster|oyster|crab|fish|salmon|sushi|seafood|calamari|tuna/,
  'Breakfast':/breakfast|brunch|pancake|waffle|omelet|french toast|bagel|benedict/,
  'Noodles':/noodle|ramen|\bpho\b|pasta|spaghetti|rigatoni|ravioli|linguine|lo mein|pad thai/,
  'Sweets':/ice cream|italian ice|custard|dessert|donut|doughnut|cookie|cake\b|cannoli|gelato|bakery|milkshake|sundae/
};
for (const food of Object.keys(foodTypes)) els.foodFilter.add(new Option(food,food));

function readSaved() {
  try {
    const keys = JSON.parse(localStorage.getItem(SAVED_KEY));
    return new Set(Array.isArray(keys) ? keys : []);
  } catch { return new Set(); }
}

function useData(data) {
  if (!Array.isArray(data)) throw new TypeError('Expected a restaurant list');
  state.items = data.map((row, idx) => {
    const reviewUrl = hasUsableHttpUrl(row.reviewUrl) ? normalizeReviewUrl(row.reviewUrl) : '';
    const key = postKey(reviewUrl);
    const cityText = normalizeSearchText(row.city);
    const foodText = normalizeSearchText([row.name,row.subtitle].join(' '));
    const label = [row.name,row.address,row.city,row.state].join(' ');
    // Stable across feed reordering and repeat reviews. Distinguish separate branches.
    const slug = normalizeSearchText(label).replaceAll("'",'').replaceAll(' ','-');
    const mapped = hasUsableCoordinates(row);
    return { ...row, id:idx+1, key, slug, reviewUrl, date:media.dates[key] || '', previous:media.history[key],
      searchText:buildSearchText(row), cityText, foodText, mapped, address:row.address || '',
      lat:mapped ? Number(row.lat) : null, lng:mapped ? Number(row.lng) : null };
  });
  state.sharedIndex = new Map(state.items.map(item => [normalizeName(item.name).toLowerCase(),{...item}]));
  state.cities = [...new Set(state.items.map(i => i.cityText).filter(Boolean))].sort((a,b)=>b.length-a.length);
}

function getFilteredItems() {
  const q = normalizeSearchText(els.searchInput.value);
  const city = q && state.cities.find(c => q===c || q.startsWith(c+' ') || q.endsWith(' '+c));
  const terms = (city ? q.replace(city,'') : q).trim().split(' ').filter(Boolean);
  const min = Number(els.scoreFilter.value) || 0;
  const food = foodTypes[els.foodFilter.value];
  const arr = state.items.filter(item => {
    if (city && item.cityText!==city && (q===city || !item.foodText.includes(q))) return false;
    if (!terms.every(t => (city ? item.foodText : item.searchText).includes(t))) return false;
    if (item.score < min || (food && !food.test(item.foodText))) return false;
    if (state.savedOnly && !state.saved.has(item.slug)) return false;
    if (state.area && (!item.mapped || !state.area.contains([item.lat,item.lng]))) return false;
    if (state.nearbyOnly && (distanceMiles(item) ?? Infinity) > 10) return false;
    return true;
  });
  const sort = els.sortFilter.value;
  return arr.sort((a,b) => {
    const byName = () => a.name.localeCompare(b.name);
    if (sort==='nameAsc') return byName();
    if (sort==='scoreAsc') return a.score-b.score || byName();
    if (sort==='latest' && a.date!==b.date) return b.date.localeCompare(a.date);
    if (sort==='near' && state.userLocation) {
      const d = (distanceMiles(a) ?? Infinity) - (distanceMiles(b) ?? Infinity);
      if (d) return d;
    }
    return b.score-a.score || byName();
  });
}

// Web-only visit actions. A pop-up's area or seasonal stop is not a pickup address.
const visitDetails = {
  Dd1JRF_hwTE:['Pickup info','https://www.hotplate.com/casazzahousepizza','Area only · Confirm pickup when ordering'],
  DgPytQQhSmR:['Pickup info','https://linktr.ee/DearPhal','Area only · Confirm pickup when ordering'],
  'DhNob-ThHBD':['Schedule','https://linktr.ee/sonoradogz','Seasonal truck · Check the current stop'],
  'DOa-rY6EYV7':['Truck info','https://linktr.ee/limonibelli','Food truck · Check today’s stop']
};
function visitLink(item) {
  const special = visitDetails[item.key];
  if (special) return { label:special[0], href:special[1], note:special[2], type:'visit_info' };
  const place = googleMapsPlaceUrl(item);
  if (!place) return null;
  const url = new URL(place);
  if (/^(?:www\.)?(?:instagram\.com|linktr\.ee|tacoslasmanitas\.com)$/.test(url.hostname)) {
    return {label:'Visit info', href:place, note:'Pop-up · Confirm location before visiting', type:'visit_info'};
  }
  // Legacy Maps searches can reference a different street than the reviewed branch.
  const street = item.address.match(/^\s*(\d+)\b/)?.[1];
  const queryStreet = url.searchParams.get('query')?.match(/,\s*(\d+)\s+\S/)?.[1];
  if (street && queryStreet && street!==queryStreet && url.hostname==='www.google.com' && reviewedStreets.has(item.key)) {
    const dest = fullAddressForDirections(item);
    return {href:'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(dest),type:'street_address'};
  }
  return null;
}

// Confirmed against business and city listings. Do not silently rewrite future imports.
const reviewedStreets = new Set([
  'DE2OGw5vXBK','DE7XgoBOFv-','DFNZHf3RXwm','DFsWvyXOSuB','DG0Y7CNx8b_','DItaoZyRbkM',
  'DIyi8WKve7S','DK9gXDXu84w','DMppYPeuJp5','DQB9ZNhjXqQ','DQT9eFKDb7t','DQrPfbnDb7D'
]);

function addressText(item) {
  if (item.key==='DOa-rY6EYV7') return 'Chicago, IL';
  if (item.key==='Dd1JRF_hwTE') return 'Wrigleyville area · Chicago, IL';
  if (item.key==='DgPytQQhSmR') return 'Lansing area, IL';
  if (/,\s*[A-Z]{2}(\s+\d+)?$/.test(item.address)) return item.address;
  return fullAddressForDirections(item);
}

function visitNote(item) {
  return visitLink(item)?.note || (/pop.up|food truck/.test(item.foodText) || item.key==='DghzfO3vkUI'
    ? 'Check availability before visiting' : '');
}

let messageTimer;
function notifyUser(message, timeout=3800) {
  clearTimeout(messageTimer);
  els.notice.textContent = message;
  els.notice.hidden = !message;
  if (timeout) messageTimer = setTimeout(()=>{els.notice.hidden=true;}, timeout);
}
function setPressed(el,on) { el.setAttribute('aria-pressed',String(on)); }
function scoreBadge(item) {
  return `<span class="score ${scoreTier(item.score)}" aria-label="Score ${item.score.toFixed(1)} out of 10">${item.score.toFixed(1)}</span>`;
}
function cover(item, prior=false) {
  const r = prior ? item.previous : item;
  if (!(prior ? hasUsableHttpUrl(r.url) : item.reviewUrl)) return '';
  const image = r.date && r.key ? `<img width="88" height="128" loading="lazy" decoding="async" src="./assets/map/covers/${r.key}.webp" alt="">` : '';
  return `<a class="cover" href="${escapeHtml(prior ? r.url : item.reviewUrl)}" target="_blank" rel="noopener noreferrer"
    data-action="${prior ? 'prior' : 'video'}" aria-label="Watch ${prior ? 'earlier ' : ''}review of ${escapeHtml(r.name)}" title="Watch review">${image}<span>${icon('play')}</span></a>`;
}
function historyHtml(item) {
  const r=item.previous;
  if (!r) return '';
  return `<details class="history"><summary>Earlier review · ${dateLabel(r.date)} ${icon('down')}</summary>
    <div>${cover(item,true)}<div><strong>${escapeHtml(r.name)}</strong><p>${escapeHtml(r.dish)}</p></div>${scoreBadge(r)}</div></details>`;
}
function directionsLink(item) {
  const target = directionsTargetInfo(item);
  return `<a data-action="directions" href="${escapeHtml(target.href)}" target="_blank" rel="noopener noreferrer">${icon('directions')}${target.label || 'Directions'}</a>`;
}
function saveButton(item) {
  const saved=state.saved.has(item.slug);
  return `<button data-action="save" aria-label="Save ${escapeHtml(item.name)}" title="${saved ? 'Remove from saved' : 'Save this place'}" aria-pressed="${saved}">${icon('heart')}</button>`;
}
function shareButton(item) {
  return `<button data-action="share" aria-label="Share ${escapeHtml(item.name)}" title="Share this place">${icon('share')}</button>`;
}
function cardHtml(item) {
  const name=escapeHtml(item.name);
  const dist=distanceMiles(item);
  const note=visitNote(item);
  return `<article class="card${state.selectedItemId===item.id?' is-selected':''}" data-id="${item.id}" aria-labelledby="name-${item.id}">
    <div class="card-top">${cover(item)}
      <div class="copy">
        <div class="title"><h2 id="name-${item.id}" class="name">${name}</h2>${scoreBadge(item)}</div>
        ${item.subtitle ? `<p class="dish">${escapeHtml(item.subtitle)}</p>` : ''}
        <p class="address">${escapeHtml(addressText(item))}</p>
        ${note ? `<p class="visit-note">${escapeHtml(note)}</p>` : ''}
        <p class="meta">${item.date ? `<time datetime="${item.date}">${dateLabel(item.date)}</time>` : ''}
          ${dist!==null ? `<strong class="dist">${dist.toFixed(1)} mi away</strong>` : ''}</p>
      </div>
    </div>
    ${historyHtml(item)}
    <div class="card-actions">
      <button data-action="show" ${item.mapped&&state.map?'':'disabled'}>${icon('map')}Show on map</button>
      ${directionsLink(item)}${saveButton(item)}${shareButton(item)}
    </div>
  </article>`;
}

// Only mount the first group until the reader scrolls or picks a specific pin.
const batchSize = 24;
const nextPage = document.createElement('button');
nextPage.className='more';
nextPage.textContent='Show more places';
nextPage.addEventListener('click',()=>appendCards(undefined,true));
const moreObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries=>{
  if (entries.some(entry=>entry.isIntersecting) && nextPage.isConnected) appendCards();
},{root:els.list,rootMargin:'360px'}) : null;
function appendCards(end=state.displayCount+batchSize, focus=false) {
  moreObserver?.disconnect();
  nextPage.remove();
  const pending=state.listOrder.slice(state.displayCount,end);
  els.list.insertAdjacentHTML('beforeend',pending.map(cardHtml).join(''));
  state.displayCount+=pending.length;
  if (state.displayCount<state.filtered.length) {
    els.list.append(nextPage);
    moreObserver?.observe(nextPage);
  }
  if (focus && pending.length) cardNode(pending[0])?.querySelector('a,button')?.focus();
}

function cardNode(item) { return els.list.querySelector(`article[data-id="${item.id}"]`); }
function syncControls() {
  const n=state.filtered.length;
  const top=state.filtered.reduce((v,r)=>Math.max(v,r.score),0);
  els.statShowing.textContent=`${n} ${state.savedOnly?'saved':(n===1?'place':'places')}`;
  els.statTop.textContent=n?`Top ${top.toFixed(1)}`:'';
  els.pickBtn.disabled=!n;
  els.savedCount.textContent=state.items.filter(r=>state.saved.has(r.slug)).length;
  setPressed(els.savedBtn,state.savedOnly);
  setPressed(els.showNearbyBtn,state.nearbyOnly);
  els.showNearbyBtn.querySelector('span').textContent=state.nearbyOnly?'Within 10 mi':'Near me';
  setPressed(els.topBtn,els.scoreFilter.value==='9');
  setPressed(els.latestBtn,els.sortFilter.value==='latest');
  els.removeArea.hidden=!state.area;
  els.clearBtn.hidden=!(state.area||state.savedOnly||state.nearbyOnly||els.foodFilter.value||
      els.searchInput.value||els.scoreFilter.value!=='all'||els.sortFilter.value!=='scoreDesc');
}
function render() {
  state.filtered=getFilteredItems();
  state.listOrder=state.filtered;
  if (state.selectedItemId && !state.filtered.some(item => item.id===state.selectedItemId)) closeSelection();
  syncControls();
  updateMarkers();
  state.displayCount=0;
  moreObserver?.disconnect();
  els.list.replaceChildren();
  els.list.scrollTop=0;
  if (!state.filtered.length) {
    const emptySaved=state.savedOnly && !Number(els.savedCount.textContent);
    els.list.innerHTML=`<div class="empty">${icon(emptySaved?'heart':'search')}
      <h2>${emptySaved?'No saved places yet':'No places match this view'}</h2>
      <p>${emptySaved?'Tap the heart on a place to save it on this device.':'Try another dish, widen your map area or reset the filters.'}</p>
      <button data-action="reset">${emptySaved?'Explore all places':'Reset filters'}</button></div>`;
  } else appendCards();
}

function toggleSave(item) {
  const saved=!state.saved.has(item.slug);
  if (saved) state.saved.add(item.slug);
  else state.saved.delete(item.slug);
  let durable=true;
  try { localStorage.setItem(SAVED_KEY,JSON.stringify([...state.saved])); }
  catch {durable=false;}
  for (const btn of document.querySelectorAll(`[data-id="${item.id}"] [data-action="save"]`)) {
    setPressed(btn,saved);
    btn.title=saved?'Remove from saved':'Save this place';
  }
  if (state.savedOnly && !saved) {
    const idx=state.filtered.indexOf(item);
    render();
    const neighbor=state.filtered[Math.min(idx,state.filtered.length-1)];
    if (neighbor && !cardNode(neighbor)) appendCards(idx+1);
    (neighbor?cardNode(neighbor).querySelector('[data-action="save"]'):els.savedBtn).focus();
  } else syncControls();
  notifyUser(durable ? (saved?'Saved to this device':'Removed from saved') :
    (saved?'Saved for this session only':'Removed for this session only'),1900);
}
function placeLink(item) {
  const url=new URL(location.href);
  url.search='';
  url.hash='place='+item.slug;
  return url.href;
}
async function shareItem(item) {
  const url=placeLink(item);
  const preview=location.protocol==='file:' || ['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  if (!preview && navigator.share) {
    try {
      await navigator.share({title:item.name+' | Super Goode Map',url});
      return;
    } catch (error) {
      if (error.name==='AbortError') return;
    }
  }
  els.shareTitle.textContent=item.name;
  els.shareHint.textContent=preview?'Local preview link · Opens on this Mac only.':'This link opens the restaurant on the map.';
  els.shareUrl.value=url;
  els.shareDialog.showModal();
  els.shareUrl.select();
}
els.copyBtn.onclick=async()=>{
  try {
    await navigator.clipboard.writeText(els.shareUrl.value);
    els.shareDialog.close();
    notifyUser('Link copied');
  } catch {
    els.shareUrl.focus();
    els.shareUrl.select();
    els.shareHint.textContent='Copy the selected link using your browser’s Copy command.';
  }
};
function handleActions(event) {
  const el=event.target.closest('[data-action]');
  if (!el) return;
  if (el.dataset.action==='reset') { resetFilters(); els.searchInput.focus(); return; }
  const item=state.items[Number(el.closest('[data-id]')?.dataset.id)-1];
  if (!item) return;
  const surface=el.closest('article')?'card':'popup';
  switch (el.dataset.action) {
    case 'save': toggleSave(item); break;
    case 'share': shareItem(item); break;
    case 'directions': trackDirectionsClick(item,surface); break;
    case 'video': trackReviewClick(item,surface); break;
    case 'prior': trackReviewClick(item,'history',item.previous.url); break;
    case 'show': trackRestaurantCardOpen(item); showPlace(item,{fromCard:true}); break;
  }
}
function writeSelection(item) {
  const url = new URL(location.href);
  if (!item && !url.hash.startsWith('#place=')) return;
  url.hash=item?'place='+item.slug:'';
  try { history.replaceState(null,'',url); } catch { /* File previews can still use Share. */ }
}
function closeSelection() {
  if (state.popup) state.popup.remove();
  if (state.selectedItemId) {
    els.list.querySelector('.is-selected')?.classList.remove('is-selected');
    state.selectedItemId=null;
    writeSelection(null);
  }
}
function popupHtml(item) {
  const note=visitNote(item);
  return `<div class="popup-info" data-id="${item.id}">
    <div class="title"><strong>${escapeHtml(item.name)}</strong>${scoreBadge(item)}</div>
    ${item.subtitle ? `<p class="popup-dish">${escapeHtml(item.subtitle)}</p>` : ''}
    <p class="popup-address">${escapeHtml(addressText(item))}</p>
    ${note?`<p class="popup-note">${escapeHtml(note)}</p>`:''}
    <div class="popup-actions">
      ${item.reviewUrl ? `<a href="${escapeHtml(item.reviewUrl)}" target="_blank" rel="noopener noreferrer" data-action="video">${icon('play')}Review</a>`:''}
      ${directionsLink(item)}${saveButton(item)}${shareButton(item)}
    </div></div>`;
}
function showPlace(item,{fromCard=false,keyboard=false}={}) {
  const map=state.map;
  closeSelection();
  state.selectedItemId=item.id;
  // Bring an unmounted result to the front without creating hundreds of offscreen cards.
  if (!cardNode(item)) {
    state.listOrder=[item,...state.filtered.filter(r=>r.id!==item.id)];
    state.displayCount=0;
    els.list.replaceChildren();
    appendCards();
  }
  const card=cardNode(item);
  card?.classList.add('is-selected');
  if (!fromCard && card) {
    const rect=card.getBoundingClientRect(),list=els.list.getBoundingClientRect();
    if (rect.top<list.top||rect.bottom>list.bottom) els.list.scrollTop+=rect.top-list.top-4;
  }
  writeSelection(item);
  if (!map || !item.mapped) return;
  if (mobile.matches && document.body.classList.contains('expanded')) expandPanel(false);
  document.body.classList.add('has-popup');
  map.invalidateSize({pan:false});
  const pos=[item.lat,item.lng];
  const zoom=Math.max(15,map.getZoom());
  // Leave room above the pin so the popup doesn't cover the selected place.
  const center=map.unproject(map.project(pos,zoom).subtract([0,Math.min(70,map.getSize().y*0.30)]),zoom);
  map.setView(center,zoom,{animate:false});
  updateMarkers();
  const popup=L.popup({maxWidth:300,minWidth:Math.max(200,Math.min(260,map.getSize().x-86)),
    autoPanPadding:[12,10],offset:[0,-12],className:'place-popup'}).setLatLng(pos).setContent(popupHtml(item));
  state.popup=popup;
  popup.on('remove',()=>{
    if (state.popup!==popup) return;
    state.popup=null;
    state.selectedItemId=null;
    document.body.classList.remove('has-popup');
    cardNode(item)?.classList.remove('is-selected');
    writeSelection(null);
    updateMarkers();
  });
  popup.openOn(map);
  trackRestaurantPinOpen(item);
  const root=popup.getElement();
  root.addEventListener('click',handleActions);
  if (keyboard) root.querySelector('a,button')?.focus({preventScroll:true});
  els.areaBtn.hidden=true;
}
function openSharedPlace() {
  if (!location.hash.startsWith('#place=')) {
    if (state.popup) closeSelection();
    return;
  }
  const slug=location.hash.slice(7);
  const item=state.items.find(i=>i.slug===slug);
  if (!item) { notifyUser('This place is no longer on the map. Try a search.'); return; }
  if (!state.filtered.includes(item)) resetFilters();
  showPlace(item);
}

function centerMapOnCoords(coords,zoom) {
  if (!state.map) return;
  const pos=[coords.lat,coords.lng];
  state.map.setView(pos,zoom,{animate:false});
  if (state.userMarker) state.userMarker.remove();
  state.userMarker=L.circleMarker(pos,{radius:8,weight:3,color:'#fff',fillColor:'#1476e0',fillOpacity:1})
    .bindPopup('Your location').addTo(state.map);
  els.areaBtn.hidden=true;
}
let pendingGPS=0;
function requestPosition(mode) {
  const request=++pendingGPS;
  const mapOnly=mode==='map';
  const fail=()=>{
    if (request!==pendingGPS) return;
    if (!mapOnly) {
      if (els.sortFilter.value==='near') els.sortFilter.value='scoreDesc';
      state.nearbyOnly=false;
      render();
    }
    notifyUser('Location unavailable. Allow location access or search by city.',5600);
  };
  if (!navigator.geolocation) { fail(); return; }
  notifyUser('Finding your location…',0);
  navigator.geolocation.getCurrentPosition(({coords})=>{
    if (request!==pendingGPS) return;
    const pos={lat:coords.latitude,lng:coords.longitude};
    closeSelection();
    if (!mapOnly) {
      state.userLocation=pos;
      saveUserLocation(pos);
      if (mode==='nearby') state.nearbyOnly=true;
      els.sortFilter.value='near';
      render();
    }
    centerMapOnCoords(pos,mapOnly?13:11);
    notifyUser(mapOnly?'Map centered on your location':state.nearbyOnly?'Within 10 miles':'Sorted by distance',2000);
  },fail,{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
function cancelPosition() { pendingGPS++; notifyUser(''); }

function expandPanel(on) {
  document.body.classList.toggle('expanded',on);
  els.panelToggle.setAttribute('aria-expanded',String(on));
  els.panelToggle.setAttribute('aria-label',on?'Restore map':'Expand results');
  state.map?.invalidateSize({pan:false});
}
function setFullMap(on) {
  expandPanel(false);
  document.body.classList.toggle('full-map-active',on);
  els.mobileMapToggle.setAttribute('aria-expanded',String(on));
  els.mobileMapToggle.innerHTML=on?icon('list')+'Show list':icon('expand')+'Full map';
  state.map?.invalidateSize({pan:false});
  if (state.popup) state.popup.update();
}
function resetFilters() {
  cancelPosition();
  closeSelection();
  els.searchInput.value='';
  els.foodFilter.value='';
  els.scoreFilter.value='all';
  els.sortFilter.value='scoreDesc';
  state.nearbyOnly=state.savedOnly=false;
  state.area=null;
  els.areaBtn.hidden=true;
  render();
  if (state.map) {
    if (state.userLocation) centerMapOnCoords(state.userLocation,11);
    else state.map.setView(DEFAULT_CENTER,initialZoom(),{animate:false});
    els.areaBtn.hidden=true;
  }
}

// Group visible pins in screen pixels. A gold edge signals at least one 9+ inside.
const DEFAULT_CENTER=[41.933,-87.825];
const initialZoom=()=>mobile.matches ? 8 : 9;
function groupPins() {
  const map=state.map;
  const zoom=map.getZoom();
  const viewport=map.getBounds().pad(0.4);
  const radius=zoom>=17?32:mobile.matches?43:48;
  const groups=[];
  const points=state.filtered.filter(i=>i.mapped && viewport.contains([i.lat,i.lng])).sort((a,b)=>a.id-b.id);
  for (const item of points) {
    const pt=map.project([item.lat,item.lng],zoom);
    const selected=state.selectedItemId===item.id;
    const group=!selected && zoom<20 && groups.find(g=>!g.selected && g.pt.distanceTo(pt)<radius);
    if (group) {
      group.pt=group.pt.multiplyBy(group.items.length).add(pt).divideBy(group.items.length+1);
      group.items.push(item);
      group.high=Math.max(group.high,item.score);
    } else groups.push({items:[item],pt,selected,high:item.score});
  }
  // A moving centroid can bring adjacent groups together, so merge any remaining overlap.
  for (let i=0; i<groups.length && zoom<20; i++) {
    const a=groups[i];
    if (a.selected) continue;
    for (let j=i+1; j<groups.length;j++) {
      const b=groups[j];
      if (b.selected || a.pt.distanceTo(b.pt)>=radius-3) continue;
      a.pt=a.pt.multiplyBy(a.items.length).add(b.pt.multiplyBy(b.items.length)).divideBy(a.items.length+b.items.length);
      a.items.push(...b.items);
      a.high=Math.max(a.high,b.high);
      groups.splice(j,1);
      j=i;
    }
  }
  return groups;
}
function activateMarker(group,keyboard) {
  if (group.items.length===1) {showPlace(group.items[0],{keyboard});return;}
  closeSelection();
  const bounds=L.latLngBounds(group.items.map(i=>[i.lat,i.lng]));
  const map=state.map;
  const zoom=Math.min(20,Math.max(map.getZoom()+1,map.getBoundsZoom(bounds,false,[85,85])));
  map.setView(bounds.getCenter(),zoom,{animate:false});
  if (keyboard) focusMarker(0);
}
function focusMarker(index) {
  const elements=visibleMarkers();
  if (!elements.length) { els.map.focus(); return; }
  const next=elements[(index+elements.length)%elements.length];
  elements.forEach(el=>el.tabIndex=el===next?0:-1);
  next.focus({preventScroll:true});
}
function visibleMarkers() {
  return Array.from(state.markers.values()).filter(m=>state.map.getBounds().contains(m.getLatLng()))
    .map(m=>m.getElement()).filter(Boolean);
}
function updateMarkers() {
  const map=state.map;
  if (!map) return;
  const keep=new Set();
  for (const group of groupPins()) {
    const item=group.items[0], n=group.items.length;
    const tag=group.items.map(i=>i.id).join('-')+(group.selected?':active':'');
    keep.add(tag);
    if (state.markers.has(tag)) continue;
    const tier=scoreTier(group.high);
    const label=n>1?`${n} places, best score ${group.high.toFixed(1)}. Zoom in`:
      `${item.name}, ${item.city}, score ${item.score.toFixed(1)}`;
    const type=n>1?'cluster':'pin';
    const content=n>1?n:item.score.toFixed(1);
    const mark=L.divIcon({className:'map-marker',iconSize:[42,42],iconAnchor:[21,21],
      html:`<span class="${type} ${tier}${group.selected?' active':''}">${content}</span>`});
    const marker=L.marker(map.unproject(group.pt),{icon:mark,title:label,keyboard:false,
      zIndexOffset:group.selected?500:0,riseOnHover:true,autoPanOnFocus:false});
    marker.addTo(map).on('click',()=>activateMarker(group,false));
    const el=marker.getElement();
    el.setAttribute('role','button');
    el.setAttribute('aria-label',label);
    el.tabIndex=-1;
    el.addEventListener('keydown',event=>{
      if (event.key==='Enter'||event.key===' ') {
        event.preventDefault();event.stopPropagation();activateMarker(group,true);
      } else if (event.key.startsWith('Arrow')) {
        event.preventDefault();event.stopPropagation();
        const delta=['ArrowLeft','ArrowUp'].includes(event.key)?-1:1;
        focusMarker(visibleMarkers().indexOf(el)+delta);
      }
    });
    state.markers.set(tag,marker);
  }
  for (const [tag,m] of state.markers) {
    if (!keep.has(tag)) {m.remove();state.markers.delete(tag);}
    else m.getElement().tabIndex=-1;
  }
  const markers=visibleMarkers();
  if (markers.length) (markers.includes(document.activeElement)?document.activeElement:markers[0]).tabIndex=0;
}
function fitMappedPins() {
  if (!state.map) return;
  const points=state.filtered.filter(i=>i.mapped).map(i=>[i.lat,i.lng]);
  if (!points.length) return;
  closeSelection();
  const compact=state.map.getSize().y<235;
  state.map.fitBounds(points,{paddingTopLeft:[42,compact?25:46],paddingBottomRight:[45,compact?40:62],
    maxZoom:15,animate:false});
  els.areaBtn.hidden=true;
}
function initMap() {
  if (!window.L) {
    document.body.classList.add('no-map');
    els.map.textContent='The map couldn’t load. You can still explore the list and open directions.';
    return;
  }
  const map=state.map=window.map=L.map('map',{preferCanvas:true,zoomAnimation:!reduceMotion.matches,
    fadeAnimation:!reduceMotion.matches,markerZoomAnimation:!reduceMotion.matches}).setView(DEFAULT_CENTER,initialZoom());
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxNativeZoom:19,maxZoom:20
  }).addTo(map);
  if (state.userLocation) centerMapOnCoords(state.userLocation,11);
  map.on('moveend resize',updateMarkers);
  const offerArea=()=>{els.areaBtn.hidden=false;};
  map.on('dragend',offerArea);
  map.on('zoomend',offerArea);
  els.map.addEventListener('keydown',event=>{
    if (event.target===els.map && event.key.startsWith('Arrow')) offerArea();
  });
  new ResizeObserver(()=>map.invalidateSize({pan:false})).observe(els.map);
}

function bindEvents() {
  const filter=()=>{
    closeSelection();
    render();
    refreshQueue();
    if (state.map && !state.area && state.filtered.length &&
        !state.filtered.some(r=>r.mapped && state.map.getBounds().contains([r.lat,r.lng]))) fitMappedPins();
  };
  els.searchInput.addEventListener('input',()=>{filter();scheduleSearchUsedEvent();});
  els.searchInput.addEventListener('keydown',event=>{if (event.key==='Enter') els.searchInput.blur();});
  els.foodFilter.onchange=filter;
  els.scoreFilter.onchange=()=>{filter();trackScoreFilterChanged();};
  els.topBtn.onclick=()=>{
    els.scoreFilter.value=els.scoreFilter.value==='9'?'all':'9';
    els.scoreFilter.onchange();
  };
  els.sortFilter.onchange=()=>{
    cancelPosition();
    if (els.sortFilter.value==='near' && !state.userLocation) { requestPosition('sort');return; }
    render();
  };
  els.latestBtn.onclick=()=>{
    els.sortFilter.value=els.sortFilter.value==='latest'?'scoreDesc':'latest';
    els.sortFilter.onchange();
  };
  els.savedBtn.onclick=()=>{state.savedOnly=!state.savedOnly; filter();};
  els.pickBtn.onclick=()=>{
    const pool=state.filtered.length>1?state.filtered.filter(i=>i.id!==state.selectedItemId):state.filtered;
    const item=pool[Math.floor(Math.random()*pool.length)];
    if (!item) return;
    showPlace(item);
    notifyUser(`Your pick · ${item.name}`,2300);
  };
  els.showNearbyBtn.onclick=()=>{
    cancelPosition();
    if (state.nearbyOnly) {state.nearbyOnly=false;filter();return;}
    if (!state.userLocation) { requestPosition('nearby');return; }
    state.nearbyOnly=true;
    els.sortFilter.value='near';
    filter();
    centerMapOnCoords(state.userLocation,11);
  };
  els.locateMeBtn.onclick=()=>{
    trackLocateClick(mobile.matches?'mobile_map_overlay':'desktop_controls');
    requestPosition(mobile.matches?'map':'nearby');
  };
  els.fitMappedBtn.onclick=()=>{
    trackFitPinsClick(mobile.matches?'mobile_map_overlay':'desktop_controls');
    fitMappedPins();
  };
  els.areaBtn.onclick=()=>{
    state.area=state.map.getBounds();
    els.areaBtn.hidden=true;
    filter();
    if (document.body.classList.contains('full-map-active')) setFullMap(false);
  };
  els.removeArea.onclick=()=>{state.area=null;els.areaBtn.hidden=true;filter();};
  els.clearBtn.onclick=resetFilters;
  els.mobileMapToggle.onclick=()=>setFullMap(!document.body.classList.contains('full-map-active'));
  els.panelToggle.onclick=()=>expandPanel(!document.body.classList.contains('expanded'));
  const bar=document.querySelector('.summary');
  let dragStart;
  bar.addEventListener('touchstart',e=>{dragStart=e.touches[0].clientY;},{passive:true});
  bar.addEventListener('touchend',e=>{
    const delta=e.changedTouches[0].clientY-dragStart;
    if (mobile.matches && Math.abs(delta)>30) expandPanel(delta<0);
  });
  els.list.addEventListener('click',handleActions);
  els.list.addEventListener('error',event=>{
    if (event.target.matches('img')) event.target.hidden=true;
  },true);
  mobile.addEventListener('change',()=>setFullMap(false));
  window.addEventListener('hashchange',openSharedPlace);
  window.addEventListener('storage',event=>{
    if (event.key===SAVED_KEY) {state.saved=readSaved();render();}
  });
  document.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || els.shareDialog.open) return;
    if (state.popup) {
      const inPopup=state.popup.getElement()?.contains(document.activeElement);
      closeSelection();
      if (inPopup) els.map.focus({preventScroll:true});
      event.stopPropagation();
    } else if (document.body.classList.contains('full-map-active')) setFullMap(false);
  },true);
}
async function bootstrap() {
  try { await loadSharedData(); }
  catch (error) { console.warn('Falling back to embedded data', error);useData(DATA); }
  loadSavedLocations();
  initMap();
  bindEvents();
  render();
  startAutoLocation();
  openSharedPlace();
}
bootstrap();
