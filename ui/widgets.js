// Gedeelde logica voor eigen widgets (balk én instellingen).
import { t, locale } from './i18n.js';

const valueAt = (data, path) => path.split('.').reduce((v, key) => (v == null ? undefined : v[key]), data);

function fmtValue(v) {
  if (typeof v === 'number') return v.toLocaleString(locale(), { maximumFractionDigits: 1 });
  if (v == null) return '–';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Vult {pad.naar.waarde} in met waarden uit de JSON. Zonder sjabloon: de tekst zelf. */
export function renderTemplate(template, text) {
  const data = parse(text);
  if (!template?.trim()) return (typeof data === 'string' ? data : fmtValue(data)).trim().slice(0, 40);
  return template.replace(/\{([^}]*)\}/g, (_, path) => fmtValue(path.trim() ? valueAt(data, path.trim()) : data));
}

// --------------------------------------------------------- statuswidget --
//
// Een statuswidget leest een klein JSON-formaat dat elke dienst kan leveren
// (zie "Statuswidget" in de README):
//   { "status": "ok" | "warning" | "critical", "text": "Alles in orde",
//     "short": "✓", "detail": "• …", "icon": "/logo.png", "link": "https://…" }
// Alleen status en text zijn verplicht. icon en link mogen relatief zijn
// (ten opzichte van het adres van de widget).

const STATUSES = ['ok', 'warning', 'critical'];

const absolute = (value, base) => {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};

const line = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Leest het antwoord van een statuswidget; gooit een fout bij een ander formaat. */
export function parseStatus(text, url) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const status = typeof data?.status === 'string' ? data.status.toLowerCase() : '';
  if (!STATUSES.includes(status) || !line(data.text, 80)) throw new Error(t('status.invalid'));
  const shown = line(data.text, 80);
  return {
    status,
    text: shown,
    short: line(data.short, 6) || (status === 'ok' ? '✓' : '!'),
    detail: line(data.detail, 600),
    icon: absolute(data.icon, url),
    link: absolute(data.link, url),
  };
}

// ------------------------------------------------------------- volgorde --

const BUILTIN = ['media', 'weather', 'system', 'network', 'tray', 'quick', 'wifi', 'volume', 'battery', 'agenda', 'clock'];

/** Standaardvolgorde: eigen widgets tussen de systeemwidgets en systeemvak/volume/klok. */
function defaultOrder(config) {
  const customs = (config.customWidgets ?? []).map((c) => `custom:${c.id}`);
  const at = BUILTIN.indexOf('tray');
  return [...BUILTIN.slice(0, at), ...customs, ...BUILTIN.slice(at)];
}

/** De volgorde zoals de gebruiker die sleepte. Een nieuwe ingebouwde widget komt
 *  direct vóór zijn opvolger uit de standaardvolgorde (wifi vóór volume, ook als
 *  het systeemvak naar het eind is gesleept); een nieuwe eigen widget direct na
 *  zijn voorganger. Bevat alle widgets, ook uitgezette. */
export function effectiveOrder(config) {
  const known = defaultOrder(config);
  const order = (config.widgetOrder ?? []).filter((key, i, all) => known.includes(key) && all.indexOf(key) === i);
  known.forEach((key, i) => {
    if (order.includes(key)) return;
    const next = key.startsWith('custom:') ? null : known.slice(i + 1).find((n) => order.includes(n));
    const prev = known.slice(0, i).reverse().find((p) => order.includes(p));
    order.splice(next ? order.indexOf(next) : prev ? order.indexOf(prev) + 1 : 0, 0, key);
  });
  return order;
}

/** Nieuwe volgorde van de zichtbare widgets inpassen in de volledige lijst: de
 *  zichtbare plekken krijgen de nieuwe volgorde, verborgen widgets blijven staan. */
export function mergeOrder(full, visible) {
  const queue = [...visible];
  return full.map((key) => (visible.includes(key) ? queue.shift() : key));
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Het nummer dat nu speelt als sleutel; leeg als er niets speelt. */
export const playingTrack = (media) => (media?.playing ? JSON.stringify([media.title, media.artist]) : '');

/** Widgets die in de notch kunnen (plus alle eigen widgets). */
export const NOTCH_WIDGETS = ['media', 'agenda', 'weather'];
export const canNotch = (key) => NOTCH_WIDGETS.includes(key) || key.startsWith('custom:');

/** Staat deze widget in de notch (en dus niet in de balk)? */
export const inNotch = (config, key) => Boolean(config.notch) && canNotch(key) && (config.notchWidgets ?? []).includes(key);

// --------------------------------------------- meldingen in de dichte notch --

const EVENT_AHEAD = 10 * 60 * 1000;

/** Wat de dichte notch kan melden, belangrijkste eerst: storing, waarschuwing,
 *  naderende afspraak, muziek. Alleen van widgets die in de notch staan. `id` en
 *  `key`: een andere sleutel bij hetzelfde id is een nieuwe melding. `stay`:
 *  blijft daarna als smalle regel staan. */
export function liveItems(config, { media, agenda, alerts }, now) {
  if (config.notchLive === false) return [];
  const items = [];
  for (const status of ['critical', 'warning']) {
    for (const cw of config.customWidgets ?? []) {
      const id = `custom:${cw.id}`;
      if (cw.kind !== 'status' || alerts[id]?.status !== status || !inNotch(config, id)) continue;
      const critical = status === 'critical';
      items.push({ id, key: status, kind: 'status', stay: critical, title: cw.name || t('custom.widget'), sub: alerts[id].text, color: critical ? 'var(--danger)' : 'var(--warn)' });
    }
  }
  // Tot een minuut na het begin ("nu").
  const event = inNotch(config, 'agenda') && agenda.events.find((e) => !e.allDay && e.start - now <= EVENT_AHEAD && now < e.start + 60000);
  if (event) {
    const minutes = Math.ceil((event.start - now) / 60000);
    items.push({ id: 'event', key: `${event.start} ${event.title}`, kind: 'event', stay: true, title: event.title, sub: minutes > 0 ? t('notch.inMinutes', minutes) : t('notch.now'), color: event.color });
  }
  const track = inNotch(config, 'media') && playingTrack(media);
  if (track) items.push({ id: 'media', key: track, kind: 'media', stay: true, title: media.title, sub: media.artist, img: media.art });
  return items;
}

/** Kiest uit `liveItems` wat er staat: groot (`big`) wat nieuw is, anders de
 *  belangrijkste smalle regel. Wat nu groot staat (`current`) wijkt alleen voor
 *  iets belangrijkers. `seen`: id → sleutel die al getoond is. */
export function pickLive(items, seen, current) {
  const busy = items.findIndex((i) => i.id === current?.id && i.key === current.key);
  const fresh = items.findIndex((i) => seen.get(i.id) !== i.key);
  const at = busy >= 0 && (fresh < 0 || busy < fresh) ? busy : fresh;
  return at >= 0 ? { item: items[at], big: true } : { item: items.find((i) => i.stay), big: false };
}
