// De notch: een zwart paneel midden bovenaan het scherm, naast de balk. Dicht
// is het een smal lipje (of een regel met een storing, een afspraak of het
// nummer); komt de muis daarop, dan meten we de inhoud en zet de
// backend het venster op die maat (open_notch). Dichtklappen doet de backend
// als de muis weg is. Welke widgets erin staan, kies je bij Instellingen →
// Widgets; die staan dan niet in de balk.
import { invoke, listen, emit, el, applyLook, setAcrylicSupport, setSystemLook, isMock } from './api.js';
import { t, locale, setSystemLanguage, errorText } from './i18n.js';
import { glyph } from './glyphs.js';
import { renderTemplate, parseStatus, effectiveOrder, inNotch, liveItems, pickLive, playingTrack } from './widgets.js';
import { eventsOnDay, startOfDay, addDays, fmtTime, fmtWhen, upcoming } from './agenda.js';
import { currentWeather } from './weather.js';

const root = document.documentElement;
const panel = document.getElementById('notch');
const state = { config: null, media: null, agenda: { events: [], errors: [], calendars: [] }, weather: null, alerts: {} };
const cards = {}; // sleutel → { root, update() }
let timers = [];

async function openPopup(id, kind, node) {
  const r = node.getBoundingClientRect();
  await invoke('open_popup', { id, kind, payload: {}, anchorX: r.left + r.width / 2, anchorY: r.top + r.height / 2 });
}

// ---------------------------------------------------------------- kaarten --

const builders = {
  // Een speler: albumhoes (klik: de speler naar voren), titel en artiest, een
  // voortgangsbalk om te spoelen, en shuffle, vorige, afspelen, volgende en
  // herhalen. Shuffle, herhalen en spoelen alleen als de speler het kan.
  media() {
    const node = el('div', 'card n-media', `<button class="art-btn" title="${t('media.open')}"><img class="art" alt="" draggable="false"></button>
      <div class="info"><span class="title"></span><span class="sub"></span></div>
      <div class="time"><span class="at"></span><input class="seek" type="range" min="0" step="1" aria-label="${t('media.seek')}"><span class="end"></span></div>
      <div class="ctl"><button data-cmd="shuffle" class="mode" title="${t('media.shuffle')}">${glyph.shuffle}</button><button data-cmd="prev" title="${t('media.prev')}">${glyph.prev}</button><button data-cmd="toggle" class="play"></button><button data-cmd="next" title="${t('media.next')}">${glyph.next}</button><button data-cmd="repeat" class="mode" title="${t('media.repeat')}"></button></div>`);
    const q = (s) => node.querySelector(s);
    const [art, title, artist, time, at, seek, end, toggle, shuffle, repeat, prev, next] =
      ['.art', '.title', '.sub', '.time', '.at', '.seek', '.end', '.play', '[data-cmd="shuffle"]', '[data-cmd="repeat"]', '[data-cmd="prev"]', '[data-cmd="next"]'].map(q);
    const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    // De speler meldt de positie af en toe; tussendoor tellen we zelf door.
    const position = (m) => Math.min(m.duration, m.position + (m.playing ? Math.max(0, Date.now() - m.at) / 1000 : 0));
    let dragging = false;
    const showTime = () => {
      const m = state.media;
      if (!m?.duration || node.hidden) return;
      const p = dragging ? Number(seek.value) : position(m);
      if (!dragging) seek.value = p;
      seek.style.setProperty('--fill', `${(p / m.duration) * 100}%`);
      at.textContent = mmss(p);
    };
    seek.addEventListener('input', () => {
      dragging = true;
      showTime();
    });
    seek.addEventListener('change', () => {
      dragging = false;
      const p = Number(seek.value);
      Object.assign(state.media, { position: p, at: Date.now() }); // meteen tonen; de echte stand volgt
      invoke('media_cmd', { cmd: 'seek', position: p });
      showTime();
    });
    q('.art-btn').addEventListener('click', () => invoke('media_show'));
    q('.ctl').addEventListener('click', (e) => {
      const cmd = e.target.closest('button')?.dataset.cmd;
      if (!cmd) return;
      invoke('media_cmd', { cmd });
      if (cmd === 'toggle' && state.media) {
        Object.assign(state.media, { position: position(state.media), at: Date.now(), playing: !state.media.playing });
        update('media');
      }
    });
    timers.push(setInterval(showTime, 500));
    return {
      root: node,
      update() {
        const m = state.media;
        node.hidden = !m;
        if (!m) return;
        title.textContent = m.title;
        artist.textContent = m.artist;
        art.hidden = !m.art;
        if (m.art && art.src !== m.art) art.src = m.art;
        toggle.innerHTML = m.playing ? glyph.pause : glyph.play;
        toggle.title = m.playing ? t('media.pause') : t('media.play');
        prev.hidden = m.prev === false; // radiostream: geen vorige/volgende
        next.hidden = m.next === false;
        time.hidden = !m.duration;
        seek.max = Math.round(m.duration || 0);
        seek.disabled = !m.seek;
        end.textContent = mmss(m.duration || 0);
        shuffle.hidden = m.shuffle == null;
        shuffle.classList.toggle('on', Boolean(m.shuffle));
        repeat.hidden = m.repeat == null;
        repeat.classList.toggle('on', Boolean(m.repeat) && m.repeat !== 'none');
        repeat.innerHTML = m.repeat === 'track' ? glyph.repeatOne : glyph.repeat;
        showTime();
      },
    };
  },

  // Een week vanaf vandaag (stipje bij afspraken) en de eerstvolgende afspraken.
  // Een klik opent de kalender.
  agenda() {
    const node = el('button', 'card n-agenda', '<span class="head"></span><div class="week"></div><div class="list"></div>');
    const [head, week, list] = ['.head', '.week', '.list'].map((s) => node.querySelector(s));
    node.addEventListener('click', () => openPopup('agenda', 'calendar', node));
    return {
      root: node,
      update() {
        const now = Date.now();
        const today = startOfDay(now);
        head.textContent = new Date(now).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
        week.replaceChildren(
          ...[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const day = addDays(today, i);
            const events = eventsOnDay(state.agenda.events, day);
            const cell = el('span', `day${i === 0 ? ' today' : ''}`, '<small></small><b></b><i></i>');
            cell.querySelector('small').textContent = new Date(day).toLocaleDateString(locale(), { weekday: 'short' });
            cell.querySelector('b').textContent = new Date(day).getDate();
            const dot = cell.querySelector('i');
            dot.hidden = !events.length;
            if (events.length) dot.style.background = events[0].color;
            return cell;
          }),
        );
        const next = upcoming(state.agenda.events, now, 7, 2);
        if (!next.length) {
          list.replaceChildren(el('span', 'none'));
          list.firstChild.textContent = state.agenda.errors.length ? t('agenda.unreachable') : t('agenda.noneToday');
          return;
        }
        list.replaceChildren(
          ...next.map((e) => {
            const row = el('span', 'event', '<i></i><span class="when"></span><span class="what"></span>');
            row.querySelector('i').style.background = e.color;
            row.querySelector('.when').textContent =
              e.start <= now ? (e.allDay ? t('agenda.allDay') : `${fmtTime(e.start)}–${fmtTime(e.end)}`) : fmtWhen(e, now);
            row.querySelector('.what').textContent = e.title;
            return row;
          }),
        );
      },
    };
  },

  // Groot icoon en temperatuur; een klik toont de komende dagen.
  weather() {
    const node = el('button', 'card n-weather', '<span class="emoji"></span><span class="temp"></span><span class="sub"></span>');
    const [emoji, temp, sub] = ['.emoji', '.temp', '.sub'].map((s) => node.querySelector(s));
    node.addEventListener('click', () => openPopup('weather', 'weather', node));
    const refresh = async () => {
      if (!state.config.weather.place) return;
      try {
        state.weather = await currentWeather(state.config.weather);
      } catch {
        // Geen verbinding: laat de vorige waarde staan.
      }
      update('weather');
    };
    refresh();
    timers.push(setInterval(refresh, 15 * 60 * 1000));
    return {
      root: node,
      update() {
        const w = state.weather;
        node.hidden = !w || !state.config.weather.place;
        if (node.hidden) return;
        emoji.textContent = w.emoji;
        temp.textContent = `${Math.round(w.temp)}°`;
        sub.textContent = `${w.text} · ${state.config.weather.place}`;
      },
    };
  },
};

/** Een eigen widget (zoals de status van een server): icoon, naam en tekst. */
function buildCustom(cw) {
  if (!cw || !['json', 'status'].includes(cw.kind)) return null;
  const node = el('button', 'card n-custom', '<span class="ico"></span><span class="sub"></span><span class="text">…</span>');
  const [ico, name, text] = ['.ico', '.sub', '.text'].map((s) => node.querySelector(s));
  name.textContent = cw.name || t('custom.widget');
  ico.textContent = cw.kind === 'json' ? cw.icon || '' : '';
  let link = '';
  node.addEventListener('click', () => (cw.openUrl || link) && invoke('launch', { target: cw.openUrl || link }));
  let iconUrl = '';
  async function refresh() {
    try {
      const body = await invoke('fetch_url', { url: cw.url, insecure: cw.insecure });
      if (cw.kind === 'status') {
        const s = parseStatus(body, cw.url);
        // Onbereikbaar telt niet als storing: dan blijft de laatste stand staan.
        state.alerts[`custom:${cw.id}`] = s;
        if (s.status === 'ok') seen.delete(`custom:${cw.id}`); // een volgende storing weer melden
        updateLive();
        node.dataset.status = s.status;
        text.textContent = s.text;
        node.title = s.detail || '';
        link = s.link;
        if (s.icon && s.icon !== iconUrl) {
          iconUrl = s.icon;
          invoke('fetch_image', { url: s.icon, insecure: cw.insecure })
            .then((src) => {
              const img = el('img');
              img.alt = '';
              img.src = src;
              ico.replaceChildren(img);
            })
            .catch(() => {});
        }
      } else {
        node.dataset.status = '';
        text.textContent = renderTemplate(cw.template, body);
      }
    } catch (err) {
      node.dataset.status = 'error';
      text.textContent = t('custom.noConnection');
      node.title = errorText(err);
    }
  }
  refresh();
  timers.push(setInterval(refresh, Math.max(15, Number(cw.interval) || 60) * 1000));
  return { root: node, update() {} };
}

/** Niets in de notch (of niets te tonen): dan de tijd en een wegwijzer. */
function emptyCard() {
  const node = el('div', 'card n-empty', '<span class="temp"></span><span class="sub"></span>');
  return {
    root: node,
    update() {
      node.hidden = Object.entries(cards).some(([key, c]) => key !== 'empty' && !c.root.hidden);
      node.querySelector('.temp').textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
      node.querySelector('.sub').textContent = t('notch.empty');
    },
  };
}

function update(...keys) {
  for (const key of keys) cards[key]?.update();
  cards.empty?.update();
}

function build() {
  timers.forEach(clearInterval);
  timers = [];
  for (const key of Object.keys(cards)) delete cards[key];
  for (const key of effectiveOrder(state.config)) {
    if (!inNotch(state.config, key)) continue;
    const card = key.startsWith('custom:') ? buildCustom(state.config.customWidgets.find((c) => `custom:${c.id}` === key)) : builders[key]?.();
    if (card) cards[key] = card;
  }
  cards.empty = emptyCard();
  panel.replaceChildren(...Object.values(cards).map((c) => c.root));
  update(...Object.keys(cards));
}

/** Het eigen thema van de notch, of dat van de balk ("bar"). */
function notchLook(config) {
  const bar = config.notchTheme === 'bar';
  return { ...config, theme: bar ? config.theme : config.notchTheme || 'notch', transparency: bar ? config.transparency : config.notchTransparency };
}

/** Bij glas: vervaging achter het hele venster (dat is precies de notch). Een
 *  stuk boven het scherm uit, zodat Windows alleen de onderhoeken rond maakt. */
let backdropKey = '';
function syncBackdrop() {
  if (isMock) return;
  const radius = root.hasAttribute('data-open') || root.dataset.live ? 8 : 0;
  const rect = root.hasAttribute('data-acrylic') ? { x: 0, y: -radius, width: innerWidth, height: innerHeight + radius } : null;
  const key = JSON.stringify([rect, radius]);
  if (key === backdropKey) return;
  backdropKey = key;
  invoke('set_backdrop', { rect, radius }).catch(() => {});
}
addEventListener('resize', syncBackdrop);

// --------------------------------------------- meldingen in de dichte notch --

const live = document.getElementById('live');
const seen = new Map(); // id → sleutel die al groot getoond is
let current = null; // wat nu groot staat
let currentTimer = 0;
let liveSize = 'null';
let resizedAt = 0;

/** Zet `data-live`: "new" (net gebeurd, groot), "on" (smalle regel) of niets
 *  (het lipje), en meldt de maat aan de backend. */
function updateLive() {
  if (!state.config) return;
  const items = liveItems(state.config, state, Date.now());
  const { item, big } = pickLive(items, seen, current);
  if (!big) {
    clearTimeout(currentTimer);
    current = null;
  } else if (item.id !== current?.id || item.key !== current.key) {
    current = item;
    seen.set(item.id, item.key);
    clearTimeout(currentTimer);
    currentTimer = setTimeout(() => {
      current = null;
      updateLive();
    }, item.kind === 'media' ? 4000 : 8000);
  }
  if (item) {
    const [img, dot, title, sub] = live.children;
    root.dataset.live = big ? 'new' : 'on';
    live.dataset.kind = item.kind;
    title.textContent = item.title;
    sub.textContent = item.sub;
    img.hidden = !item.img;
    if (item.img && img.src !== item.img) img.src = item.img;
    dot.hidden = !item.color;
    dot.style.background = item.color ?? '';
  } else delete root.dataset.live;
  sendLive();
}

function sendLive() {
  const size = root.dataset.live ? [Math.ceil(live.offsetWidth), Math.ceil(live.offsetHeight)] : null;
  if (JSON.stringify(size) === liveSize) return;
  liveSize = JSON.stringify(size);
  resizedAt = Date.now();
  invoke('notch_live', { size });
}

let builtFor = '';
function setConfig(config) {
  state.config = config;
  applyLook(notchLook(config));
  syncBackdrop();
  const key = JSON.stringify([config.notch, config.notchWidgets, config.widgetOrder, config.customWidgets, config.weather, config.language]);
  if (key !== builtFor) {
    builtFor = key;
    build();
  }
  updateLive();
}

// ------------------------------------------------------------ open/dicht --

const size = () => ({ width: Math.ceil(panel.offsetWidth), height: Math.ceil(panel.offsetHeight) });
// Groeit de dichte notch onder een stilstaande muis, dan meldt de webweergave
// dat ook als beweging; daar klapt hij niet van uit.
const hover = () => !root.hasAttribute('data-open') && Date.now() - resizedAt > 300 && invoke('open_notch', size());
root.addEventListener('mouseenter', hover);
root.addEventListener('mousemove', hover);
// Verandert de inhoud terwijl hij open is (er gaat muziek spelen), dan de maat mee.
new ResizeObserver(() => root.hasAttribute('data-open') && invoke('open_notch', size())).observe(panel);
document.addEventListener('contextmenu', (e) => e.preventDefault()); // geen menu van de webweergave

await Promise.all([
  listen('notch', (open) => root.toggleAttribute('data-open', open)),
  listen('config', setConfig),
  listen('media', (media) => {
    state.media = media;
    update('media');
    updateLive();
  }),
  listen('agenda', (agenda) => {
    state.agenda = agenda;
    update('agenda');
    updateLive();
  }),
]);

const initial = await invoke('get_initial');
setAcrylicSupport(initial.acrylic);
setSystemLook(initial.look);
setSystemLanguage(initial.systemLanguage);
state.media = initial.media;
seen.set('media', playingTrack(state.media)); // speelde al: meteen de smalle regel
setConfig(initial.config);
emit('agenda:request');
setInterval(() => update('agenda'), 60 * 1000); // vandaag schuift door
setInterval(updateLive, 10 * 1000); // aftellen naar een afspraak
if (isMock && !new URLSearchParams(location.search).has('dicht')) root.setAttribute('data-open', ''); // in de browser altijd open
