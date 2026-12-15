import { invoke, listen, emit, el, applyLook, setAcrylicSupport, setSystemLook, trackBackdrop } from './api.js';
import { t, locale, setSystemLanguage, errorText } from './i18n.js';
import { glyph, batteryGlyph, wifiGlyph } from './glyphs.js';
import { renderTemplate, parseStatus, effectiveOrder, mergeOrder, inNotch } from './widgets.js';
import { loadCalendar, upcoming, eventsOnDay, startOfDay, addDays, fmtTime, fmtWhen } from './agenda.js';
import { currentWeather } from './weather.js';

const $ = (sel) => document.querySelector(sel);

const vertical = () => document.documentElement.dataset.orient === 'v';
// monitor: het scherm van deze balk; mainDock: de balk op het primaire scherm
// (met widgets en systeemvak). Andere schermen krijgen een balk met apps en klok.
const state = { monitor: null, mainDock: true, config: null, groups: [], maximized: false, stats: null, media: null, weather: null, cpu: [], events: [], calErrors: [], tray: [], update: null };

// Een pictogram uit het systeemvak; klikken gaan door naar de app.
function trayButton(item) {
  const b = el('button', 'tray-icon');
  b.title = item.tip;
  const img = el('img');
  img.alt = '';
  img.draggable = false;
  img.src = item.icon;
  b.append(img);
  const send = (right) => {
    const r = b.getBoundingClientRect();
    invoke('tray_click', { key: item.key, right, x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };
  b.addEventListener('click', () => send(false));
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    send(true);
  });
  return b;
}
let openId = null; // id van het paneel dat nu openstaat

// ----------------------------------------------------------------- paneel --

async function openPopup(id, kind, payload, anchorEl) {
  const r = anchorEl.getBoundingClientRect();
  const opened = await invoke('open_popup', { id, kind, payload, anchorX: r.left + r.width / 2, anchorY: r.top + r.height / 2 });
  markOpen(opened ? id : null);
}

function markOpen(id) {
  openId = id;
  for (const node of document.querySelectorAll('[data-popup]')) node.classList.toggle('open', node.dataset.popup === id);
}

const dockMenu = () => ({
  items: [
    ...(state.update ? [{ label: t('update.menu', state.update.version), icon: 'down', bold: true, emit: 'open-update' }, { sep: true }] : []),
    // Eerst Windows, dan Dockey zelf (zoals "Taakbalkinstellingen" onderaan in Windows).
    { label: t('menu.taskManager'), icon: 'chart', action: { cmd: 'launch', args: { target: 'taskmgr.exe' } } },
    { label: t('menu.taskView'), icon: 'windows', action: { cmd: 'send_keys', args: { name: 'taskview' } } },
    { label: t('menu.showDesktop'), icon: 'desktop', action: { cmd: 'send_keys', args: { name: 'desktop' } } },
    { label: t('menu.windowsSettings'), icon: 'gear', action: { cmd: 'launch', args: { target: 'ms-settings:' } } },
    { sep: true },
    { label: t('menu.settings'), icon: 'dock', emit: 'open-settings' },
    { label: t('menu.quit'), icon: 'power', danger: true, action: { cmd: 'quit' } },
  ],
});

/** Vensternaam zonder de appnaam erachter ("Recepten — Browser" → "Recepten"):
 *  de kop van het menu noemt de app al. */
function windowLabel(title, name) {
  if (!title) return name;
  const m = title.match(/^(.+?)\s+[—–\-|·]\s+([^—–|·]+)$/);
  if (m && name && m[2].toLowerCase().includes(name.trim().toLowerCase())) return m[1];
  return title;
}

function appMenu(g, icon) {
  const items = [];
  const act = (hwnd, action) => ({ cmd: 'window_action', args: { hwnd, action } });
  for (const w of g.windows) {
    items.push({
      label: windowLabel(w.title, g.name), icon: 'windows', active: w.active,
      action: act(w.hwnd, 'focus'),
      side: { icon: 'close', title: t('app.closeWindow'), action: act(w.hwnd, 'close') },
    });
  }
  if (g.windows.length) items.push({ sep: true });
  if (g.launch) items.push({ label: g.windows.length ? t('app.newWindow') : t('app.open'), icon: 'plus', action: { cmd: 'launch', args: { target: g.launch } } });
  if (g.pinned) {
    items.push({ label: t('app.unpin'), icon: 'pin', action: { cmd: 'unpin', args: { key: g.key } } });
    items.push({ label: t('app.moveLeft'), icon: 'left', action: { cmd: 'move_pin', args: { key: g.key, delta: -1 } } });
    items.push({ label: t('app.moveRight'), icon: 'right', action: { cmd: 'move_pin', args: { key: g.key, delta: 1 } } });
  } else if (g.launch) {
    items.push({ label: t('app.pin'), icon: 'pin', action: { cmd: 'pin', args: { key: g.key } } });
  }
  if (g.windows.length) {
    items.push({ sep: true });
    items.push({
      label: g.windows.length > 1 ? t('app.closeAll', g.windows.length) : t('app.closeWindow'),
      icon: 'close', danger: true, actions: g.windows.map((w) => act(w.hwnd, 'close')),
    });
  }
  return { title: g.name, icon, items };
}

// ------------------------------------------------------------------- apps --

const tiles = new Map(); // groepssleutel → knop

// Iconen. Een gelukte opvraging blijft bewaard. Mislukt het, dan proberen we
// het opnieuw zodra er een venster van de app open is (de backend kan dan het
// vensterpictogram gebruiken), en verder hooguit eens per halve minuut.
const icons = new Map(); // groepssleutel → { url, pending, failedAt, triedWithWindow }

function showIcon(tile, url) {
  const img = tile.querySelector('img.icon');
  if (img) {
    if (img.src !== url) img.src = url;
    return;
  }
  const fresh = el('img', 'icon');
  fresh.alt = '';
  fresh.draggable = false;
  fresh.src = url;
  tile.querySelector('.letter')?.replaceWith(fresh);
}

function ensureIcon(tile, g) {
  let entry = icons.get(g.key);
  if (!entry) icons.set(g.key, (entry = {}));
  if (entry.url) return showIcon(tile, entry.url);
  if (entry.pending) return;
  const hwnd = g.windows[0]?.hwnd ?? null;
  const newChance = hwnd != null && !entry.triedWithWindow;
  if (entry.failedAt && !newChance && Date.now() - entry.failedAt < 30000) return;
  entry.pending = true;
  invoke('get_icon', { key: g.key, hwnd })
    .then((url) => {
      entry.url = url;
      const current = tiles.get(g.key);
      if (current) showIcon(current, url);
    })
    .catch(() => {
      entry.failedAt = Date.now();
      if (hwnd != null) entry.triedWithWindow = true;
    })
    .finally(() => (entry.pending = false));
}

const tileIcon = (tile) => tile.querySelector('img.icon')?.src;

// ------------------------------------------------------------ voorbeelden --
//
// Blijft de muis even boven een app met open vensters, dan toont een apart
// venster live voorbeelden ervan (zie preview.js en preview.rs). Gaat de muis
// naar een ander icoon terwijl het voorbeeld openstaat, dan wisselt het
// meteen. Van het icoon naar het voorbeeld is er wat speling; een klik of
// rechtsklik sluit het, en dan komt het pas terug na opnieuw hoveren.

const PREVIEW_DELAY = 400;
const PREVIEW_GRACE = 300;
const preview = {
  key: null, // groep waarvoor een voorbeeld openstaat (of gevraagd is)
  sig: '', // wat er getoond wordt; verandert het, dan opnieuw tekenen
  serial: 0, // nummer van de laatste aanvraag bij de backend
  over: false, // muis boven het voorbeeldvenster
  muted: null, // groep waarop net geklikt is: geen voorbeeld tot de muis weggaat
  showTimer: 0,
  hideTimer: 0,
};

const previewsOn = () => state.config?.previews !== false;
const previewSig = (g) => JSON.stringify(g.windows.map((w) => [w.hwnd, w.title, w.active, w.min]));

function showPreview(tile) {
  const g = tile.group;
  if (!previewsOn() || !g?.windows.length || openId) return hidePreview();
  const r = tile.getBoundingClientRect();
  preview.key = g.key;
  preview.sig = previewSig(g);
  const req = ++preview.serial;
  invoke('open_preview', {
    key: g.key,
    name: g.name,
    icon: tileIcon(tile) ?? null,
    windows: g.windows.map((w) => ({ hwnd: w.hwnd, title: w.title, active: w.active })),
    anchorX: r.left + r.width / 2,
    anchorY: r.top + r.height / 2,
  }).then((ok) => {
    if (!ok && req === preview.serial) preview.key = null;
  });
}

function hidePreview() {
  clearTimeout(preview.showTimer);
  clearTimeout(preview.hideTimer);
  if (preview.key == null) return;
  preview.key = null;
  preview.serial++;
  invoke('close_preview');
}

function scheduleHide() {
  clearTimeout(preview.hideTimer);
  preview.hideTimer = setTimeout(() => {
    if (!preview.over) hidePreview();
  }, PREVIEW_GRACE);
}

function previewEnter(tile) {
  clearTimeout(preview.hideTimer);
  clearTimeout(preview.showTimer);
  if (preview.muted === tile.group.key) return;
  if (preview.key != null) {
    if (preview.key !== tile.group.key) showPreview(tile);
    return;
  }
  preview.showTimer = setTimeout(() => showPreview(tile), PREVIEW_DELAY);
}

function previewLeave(tile) {
  clearTimeout(preview.showTimer);
  if (preview.muted === tile.group.key) preview.muted = null;
  scheduleHide();
}

/** Na een klik op een icoon: voorbeeld weg, en niet meteen terug. */
function mutePreview(tile) {
  preview.muted = tile.group.key;
  hidePreview();
}

/** Nieuwe stand van de vensters: een open voorbeeld volgt mee. */
function refreshPreview() {
  if (preview.key == null) return;
  const tile = tiles.get(preview.key);
  if (!tile || !tile.group.windows.length) return hidePreview();
  if (previewSig(tile.group) !== preview.sig) showPreview(tile);
}

function createTile(g) {
  const tile = el('button', 'tile app');
  tile.dataset.popup = `menu:${g.key}`;
  const letter = el('span', 'letter');
  letter.textContent = (g.name || '?').trim().charAt(0);
  tile.append(letter);

  tile.addEventListener('mouseenter', () => previewEnter(tile));
  tile.addEventListener('mouseleave', () => previewLeave(tile));
  tile.addEventListener('pointerdown', () => mutePreview(tile));

  tile.addEventListener('click', (e) => {
    const group = tile.group;
    if (e.shiftKey || group.windows.length === 0) return void invoke('launch', { target: group.launch });
    if (group.windows.length === 1) {
      const w = group.windows[0];
      return void invoke('window_action', { hwnd: w.hwnd, action: w.active ? 'minimize' : 'focus' });
    }
    openPopup(tile.dataset.popup, 'menu', appMenu(group, tileIcon(tile)), tile);
  });
  // Middelste muisknop: nieuw venster.
  tile.addEventListener('auxclick', (e) => {
    if (e.button === 1 && tile.group.launch) invoke('launch', { target: tile.group.launch });
  });
  tile.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openPopup(tile.dataset.popup, 'menu', appMenu(tile.group, tileIcon(tile)), tile);
  });
  return tile;
}

// Volgorde van de niet-vastgemaakte apps na slepen (alleen deze sessie).
let appOrder = [];

/** Toont deze balk alleen de vensters op zijn eigen scherm? */
const perMonitor = () => Boolean(state.config?.allMonitors && state.config?.appsPerMonitor && state.monitor);

/** De groepen voor deze balk, in volgorde: vastgemaakt (zoals in de
 *  instellingen), dan de rest (eerst wat versleept is). */
function shownGroups() {
  let groups = state.groups;
  if (perMonitor()) {
    const mine = (w) => (w.monitor ? w.monitor === state.monitor : state.mainDock);
    groups = groups.map((g) => ({ ...g, windows: g.windows.filter(mine) })).filter((g) => g.pinned || g.windows.length);
  }
  const pinRank = new Map((state.config?.pinned ?? []).map((p, i) => [p.key, i]));
  const byPin = (g) => pinRank.get(g.key) ?? Infinity;
  const byDrag = (g) => (appOrder.includes(g.key) ? appOrder.indexOf(g.key) : Infinity);
  const pinned = groups.filter((g) => g.pinned).sort((a, b) => byPin(a) - byPin(b));
  const rest = groups.filter((g) => !g.pinned).sort((a, b) => byDrag(a) - byDrag(b));
  return [...pinned, ...rest];
}

/** Wat de vensters aan hun knop doorgeven: knipperen (aandacht), een
 *  voortgangsbalk en een badge (zie taskband.rs). */
function applyBadges(tile, g) {
  const ws = g.windows;
  tile.classList.toggle('attention', ws.some((w) => w.flash) && !ws.some((w) => w.active));
  const busy = ws.find((w) => w.progress);
  let bar = tile.querySelector('.progress');
  if (busy) {
    if (!bar) tile.append((bar = el('span', 'progress', '<i></i>')));
    bar.dataset.state = busy.progress;
    bar.firstChild.style.width = busy.progress === 'busy' ? '' : `${Math.round((busy.value ?? 0) * 100)}%`;
  } else bar?.remove();
  const overlay = ws.find((w) => w.overlay)?.overlay;
  let badge = tile.querySelector('img.overlay');
  if (overlay) {
    if (!badge) {
      tile.append((badge = el('img', 'overlay')));
      badge.alt = '';
      badge.draggable = false;
    }
    if (badge.src !== overlay) badge.src = overlay;
  } else badge?.remove();
}

function renderApps() {
  if (drag?.active && drag.sortable === appSort) return void (drag.rerender = true); // na het slepen
  const container = $('#apps');
  const alive = new Set();
  let cursor = container.firstChild;
  for (const g of shownGroups()) {
    alive.add(g.key);
    let tile = tiles.get(g.key);
    if (!tile) {
      tile = createTile(g);
      tiles.set(g.key, tile);
    }
    tile.group = g;
    tile.dataset.zone = g.pinned ? 'pinned' : 'open';
    ensureIcon(tile, g);
    const n = g.windows.length;
    tile.classList.toggle('running', n > 0);
    tile.classList.toggle('multi', n > 1);
    tile.classList.toggle('active', g.windows.some((w) => w.active));
    applyBadges(tile, g);
    // Met voorbeelden staat de titel al in het voorbeeld; geen tooltip erbovenop.
    tile.title = n && previewsOn() ? '' : n === 1 ? g.windows[0].title || g.name : n > 1 ? t('app.windows', g.name, n) : g.name;
    if (tile !== cursor) container.insertBefore(tile, cursor);
    else cursor = cursor.nextSibling;
  }
  for (const [key, tile] of tiles) {
    if (!alive.has(key)) {
      tile.remove();
      tiles.delete(key);
    }
  }
  refreshPreview();
}

// ---------------------------------------------------------------- widgets --

const widgets = {}; // naam → { root, update() }

function fmtRate(bytesPerSec, short = false) {
  const kb = bytesPerSec / 1024;
  if (short) return kb < 1000 ? `${Math.round(kb)}k` : `${(kb / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })}M`;
  if (kb < 1000) return `${Math.round(kb)} kB/s`;
  return `${(kb / 1024).toLocaleString(locale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB/s`;
}

const netGlyph = (n) => (!n?.internet ? glyph.offline : n.wifi ? wifiGlyph(n.bars) : glyph.desktop);
const volumeGlyph = (s) => {
  const pct = Math.round(s.volume * 100);
  return s.muted || pct === 0 ? glyph.mute : pct < 40 ? glyph.volumeLow : glyph.volume;
};

/** Scrollen: harder/zachter in stappen van 2%; middelste knop: dempen. */
function volumeControls(root, name) {
  root.addEventListener('auxclick', (e) => {
    if (e.button !== 1 || !state.stats) return;
    state.stats.muted = !state.stats.muted;
    invoke('set_mute', { muted: state.stats.muted });
    widgets[name].update();
  });
  root.addEventListener('wheel', (e) => {
    const s = state.stats;
    if (!s || s.volume == null) return;
    e.preventDefault();
    s.volume = Math.min(1, Math.max(0, Math.round(s.volume * 50 + (e.deltaY < 0 ? 1 : -1)) / 50));
    invoke('set_volume', { level: s.volume });
    widgets[name].update();
  }, { passive: false });
}

const builders = {
  media() {
    const root = el('div', 'w media', `<img class="art" alt="" draggable="false" hidden><div class="two"><span class="main"></span><span class="sub"></span></div>
      <div class="ctl"><button data-cmd="prev" title="${t('media.prev')}">${glyph.prev}</button><button data-cmd="toggle"></button><button data-cmd="next" title="${t('media.next')}">${glyph.next}</button></div>`);
    const [art, title, artist, toggle, prev, next] = ['.art', '.main', '.sub', '[data-cmd=toggle]', '[data-cmd=prev]', '[data-cmd=next]'].map((s) => root.querySelector(s));
    root.querySelector('.ctl').addEventListener('click', (e) => {
      const cmd = e.target.closest('button')?.dataset.cmd;
      if (!cmd) return;
      invoke('media_cmd', { cmd });
      if (cmd === 'toggle' && state.media) {
        state.media.playing = !state.media.playing; // meteen tonen; de echte stand volgt
        widgets.media.update();
      }
    });
    return {
      root,
      update() {
        const m = state.media;
        root.hidden = !m;
        if (!m) return;
        title.textContent = m.title;
        artist.textContent = m.artist;
        artist.hidden = !m.artist;
        root.title = m.artist ? `${m.title} — ${m.artist}` : m.title;
        art.hidden = !m.art;
        if (m.art && art.src !== m.art) art.src = m.art;
        toggle.innerHTML = m.playing ? glyph.pause : glyph.play;
        toggle.title = m.playing ? t('media.pause') : t('media.play');
        prev.hidden = m.prev === false; // radiostream: geen vorige/volgende
        next.hidden = m.next === false;
      },
    };
  },

  // Compact: icoon en temperatuur. Een klik toont de rest en de komende dagen.
  weather() {
    const root = el('button', 'w click weather', '<span class="emoji"></span><span class="main"></span>');
    root.dataset.popup = 'weather';
    const [emoji, temp] = [root.querySelector('.emoji'), root.querySelector('.main')];
    root.addEventListener('click', () => openPopup('weather', 'weather', {}, root));
    return {
      root,
      update() {
        const w = state.weather;
        root.hidden = !w;
        if (!w) return;
        emoji.textContent = w.emoji;
        temp.textContent = `${Math.round(w.temp)}°`;
        root.title = t('weather.tip', state.config.weather.place, w.text, w.temp.toLocaleString(locale(), { maximumFractionDigits: 1 }));
      },
    };
  },

  system() {
    const root = el('button', 'w click system', `<svg class="spark" viewBox="0 0 30 20" preserveAspectRatio="none" aria-hidden="true"><polygon/><polyline/></svg>
      <div class="two"><span class="main"></span><span class="sub"></span></div>`);
    const [area, line, cpu, ram] = [root.querySelector('polygon'), root.querySelector('polyline'), root.querySelector('.main'), root.querySelector('.sub')];
    root.addEventListener('click', () => invoke('launch', { target: 'taskmgr.exe' }));
    return {
      root,
      update() {
        const s = state.stats;
        if (!s) return;
        // Vaste schaal 0–100 %, laatste 30 metingen (± 45 s).
        const pts = state.cpu.map((v, i) => `${i + (30 - state.cpu.length)},${(19 - (v / 100) * 18).toFixed(1)}`);
        line.setAttribute('points', pts.join(' '));
        area.setAttribute('points', pts.length ? `${30 - state.cpu.length},20 ${pts.join(' ')} 29,20` : '');
        cpu.textContent = vertical() ? `${Math.round(s.cpu)}%` : `CPU ${Math.round(s.cpu)}%`;
        ram.textContent = `RAM ${Math.round(s.ram)}%`;
        const gb = (v) => v.toLocaleString(locale(), { maximumFractionDigits: 1 });
        root.title = t('system.tip', Math.round(s.cpu), gb(s.ramUsedGb), gb(s.ramTotalGb));
      },
    };
  },

  network() {
    const root = el('div', 'w network', `<div class="two"><span class="row main">${glyph.down}<span class="d"></span></span><span class="row sub">${glyph.up}<span class="u"></span></span></div>`);
    const [d, u] = [root.querySelector('.d'), root.querySelector('.u')];
    return {
      root,
      update() {
        const s = state.stats;
        if (!s) return;
        d.textContent = fmtRate(s.down, vertical());
        u.textContent = fmtRate(s.up, vertical());
        root.title = t('network.tip', fmtRate(s.down), fmtRate(s.up));
      },
    };
  },

  // Zoals in de Windows-taakbalk: klik = netwerken kiezen.
  wifi() {
    const root = el('button', 'w click wifi', '<span class="ico"></span>');
    const ico = root.querySelector('.ico');
    root.addEventListener('click', () => invoke('launch', { target: 'ms-availablenetworks:' }));
    return {
      root,
      update() {
        const s = state.stats;
        if (!s) return;
        ico.innerHTML = netGlyph(s.net);
        root.title = t('wifi.tip', s.net);
      },
    };
  },

  // Eén knop met wifi, volume en accu (en een maantje bij Niet storen); klik:
  // het paneel met snelle instellingen.
  quick() {
    const root = el('button', 'w click quick', '<span class="ico net"></span><span class="ico vol"></span><span class="ico bat"></span><span class="main"></span><span class="ico dnd"></span>');
    const [net, vol, bat, pct, dnd] = ['.net', '.vol', '.bat', '.main', '.dnd'].map((s) => root.querySelector(s));
    root.dataset.popup = 'quick';
    dnd.innerHTML = glyph.moon;
    root.addEventListener('click', () => openPopup('quick', 'quick', {}, root));
    volumeControls(root, 'quick');
    return {
      root,
      update() {
        const s = state.stats;
        if (!s) return;
        net.innerHTML = netGlyph(s.net);
        dnd.hidden = !s.dnd;
        vol.hidden = s.volume == null;
        if (s.volume != null) vol.innerHTML = volumeGlyph(s);
        bat.hidden = pct.hidden = s.battery == null;
        if (s.battery != null) {
          bat.innerHTML = batteryGlyph(s.battery, s.charging);
          pct.textContent = `${s.battery}%`;
        }
        root.title = [
          t('wifi.tip', s.net).split('\n')[0],
          s.volume != null && t('volume.tip', Math.round(s.volume * 100), s.muted).split('\n')[0],
          s.battery != null && t('battery.tip', s.battery, s.charging),
          s.dnd && t('quick.dnd'),
          t('quick.tip'),
        ].filter(Boolean).join('\n');
      },
    };
  },

  volume() {
    const root = el('button', 'w click volume', '<span class="ico"></span><span class="main"></span>');
    const [ico, val] = [root.querySelector('.ico'), root.querySelector('.main')];
    root.addEventListener('click', () => invoke('send_keys', { name: 'quick' }));
    volumeControls(root, 'volume');
    return {
      root,
      update() {
        const s = state.stats;
        root.hidden = !s || s.volume == null;
        if (root.hidden) return;
        const pct = Math.round(s.volume * 100);
        ico.innerHTML = volumeGlyph(s);
        val.textContent = s.muted ? t('volume.off') : `${pct}%`;
        root.title = t('volume.tip', pct, s.muted);
      },
    };
  },

  battery() {
    const root = el('button', 'w click battery', '<span class="ico"></span><span class="main"></span>');
    const [ico, val] = [root.querySelector('.ico'), root.querySelector('.main')];
    root.addEventListener('click', () => invoke('send_keys', { name: 'quick' }));
    return {
      root,
      update() {
        const s = state.stats;
        root.hidden = !s || s.battery == null;
        if (root.hidden) return;
        ico.innerHTML = batteryGlyph(s.battery, s.charging);
        val.textContent = `${s.battery}%`;
        root.title = t('battery.tip', s.battery, s.charging);
      },
    };
  },

  // Systeemvak: vastgezette pictogrammen, de rest achter ^.
  tray() {
    const root = el('div', 'w tray', `<div class="tray-icons"></div><button class="tray-more" title="${t('tray.more')}">${glyph.chevron}</button>`);
    const [icons, more] = [root.querySelector('.tray-icons'), root.querySelector('.tray-more')];
    more.dataset.popup = 'tray';
    more.addEventListener('click', () => openPopup('tray', 'tray', {}, more));
    let lastRect = '';
    return {
      root,
      update() {
        const items = state.tray ?? [];
        root.hidden = !items.length;
        if (root.hidden) return;
        const pinned = (state.config.trayPinned ?? []).map((k) => items.find((i) => i.key === k)).filter(Boolean);
        more.hidden = pinned.length === items.length;
        icons.replaceChildren(...pinned.map(trayButton));
        // Apps vragen soms waar hun pictogram staat (om een venster ernaast te openen).
        requestAnimationFrame(() => {
          const r = root.getBoundingClientRect();
          const rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          if (JSON.stringify(rect) !== lastRect) {
            lastRect = JSON.stringify(rect);
            invoke('tray_rect', rect);
          }
        });
      },
    };
  },

  // Altijd alleen het icoon. Muis erop: de afspraken van vandaag; klik: de kalender.
  // Een stipje in de kleur van de agenda zolang er vandaag nog iets komt.
  agenda() {
    const root = el('button', 'w click agenda', `<span class="ico">${glyph.calendar}<i class="dot"></i></span>`);
    root.dataset.popup = 'agenda';
    const dot = root.querySelector('.dot');
    root.addEventListener('click', () => openPopup('agenda', 'calendar', {}, root));
    return {
      root,
      update() {
        root.hidden = !(state.config.calendars ?? []).length;
        if (root.hidden) return;
        const now = Date.now();
        const today = eventsOnDay(state.events, startOfDay(now));
        const coming = today.filter((e) => e.end > now);
        dot.hidden = !coming.length;
        if (coming.length) dot.style.background = coming[0].color;
        const unreachable = state.calErrors.length && !state.events.length;
        root.dataset.status = unreachable ? 'error' : '';

        const line = (e) => {
          const when = e.allDay || (e.start <= startOfDay(now) && e.end >= addDays(startOfDay(now), 1)) ? t('agenda.allDay') : `${fmtTime(e.start)}–${fmtTime(e.end)}`;
          return `• ${when}  ${e.title}${e.end <= now ? t('agenda.past') : ''}`;
        };
        const tip = [];
        if (unreachable) tip.push(t('agenda.unreachable'));
        else if (today.length) tip.push(t('agenda.today'), ...today.map(line));
        else {
          tip.push(t('agenda.noneToday'));
          const next = upcoming(state.events, now, 8, 1)[0];
          if (next) tip.push(t('agenda.next', fmtWhen(next, now), next.title));
        }
        tip.push(...state.calErrors.map((x) => t('agenda.unreachableItem', x)), t('agenda.click'));
        root.title = tip.join('\n');
      },
    };
  },

  clock() {
    const root = el('button', 'w click clock', '<div class="two end"><span class="main"></span><span class="sub"></span></div>');
    root.dataset.popup = 'calendar';
    const [time, date] = [root.querySelector('.main'), root.querySelector('.sub')];
    root.addEventListener('click', () => openPopup('calendar', 'calendar', {}, root));
    return {
      root,
      update() {
        const now = new Date();
        const c = state.config;
        time.textContent = now.toLocaleTimeString(locale(), {
          hour: c.clock24 ? '2-digit' : 'numeric', minute: '2-digit', second: c.showSeconds ? '2-digit' : undefined, hour12: !c.clock24,
        });
        date.textContent = now.toLocaleDateString(locale(), vertical() ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short' });
        root.title = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      },
    };
  },
};

// --------------------------------------------------------- eigen widgets --

const customTimers = [];

const CUSTOM_KINDS = ['json', 'status'];

/** Een eigen widget: "json" (tekst of waarde van een adres, met sjabloon) of
 *  "status" (het statusformaat, zie widgets.js). Onbekende soorten (bijv. uit
 *  een oudere versie) slaan we over. */
function buildCustom(cw) {
  if (!cw || !CUSTOM_KINDS.includes(cw.kind)) return null;
  const root = el('button', 'w custom', '<span class="ico"></span><div class="two"><span class="main">…</span><span class="sub"></span></div>');
  const [ico, main, sub] = [root.querySelector('.ico'), root.querySelector('.main'), root.querySelector('.sub')];
  const isStatus = cw.kind === 'status';
  sub.textContent = cw.name || '';
  ico.textContent = isStatus ? '' : cw.icon || '';
  ico.hidden = isStatus || !cw.icon;

  // Klikken opent het adres uit de instellingen, of anders de link uit het antwoord.
  let link = '';
  root.addEventListener('click', () => {
    const target = cw.openUrl || link;
    if (target) invoke('launch', { target });
  });
  root.classList.toggle('click', Boolean(cw.openUrl));

  // Het icoon uit het antwoord: dan alleen het icoon, met de status als rand.
  let iconUrl = '';
  const showIcon = (url) => {
    if (!url || url === iconUrl) return;
    iconUrl = url;
    invoke('fetch_image', { url, insecure: cw.insecure })
      .then((src) => {
        const img = el('img');
        img.alt = '';
        img.draggable = false;
        img.src = src;
        ico.replaceChildren(img);
        ico.hidden = false;
        root.classList.add('status-icon');
      })
      .catch(() => {});
  };

  let result = null; // { status, text, short, tip }
  const render = () => {
    if (!result) return;
    root.dataset.status = result.status;
    main.textContent = vertical() ? result.short : result.text;
    root.title = result.tip;
  };

  async function refresh() {
    try {
      const body = await invoke('fetch_url', { url: cw.url, insecure: cw.insecure });
      if (isStatus) {
        const s = parseStatus(body, cw.url);
        result = { status: s.status, text: s.text, short: s.short, tip: [cw.name ? `${cw.name}: ${s.text}` : s.text, s.detail].filter(Boolean).join('\n') };
        link = s.link;
        root.classList.toggle('click', Boolean(cw.openUrl || link));
        showIcon(s.icon);
      } else {
        const text = renderTemplate(cw.template, body);
        result = { status: '', text, short: text.length > 5 ? text.slice(0, 5) : text, tip: cw.name ? `${cw.name}: ${text}` : text };
      }
    } catch (err) {
      result = { status: 'error', text: t('custom.noConnection'), short: '!', tip: `${cw.name || t('custom.widget')}: ${errorText(err)}` };
    }
    render();
  }

  refresh();
  customTimers.push(setInterval(refresh, Math.max(15, Number(cw.interval) || 60) * 1000));
  return { root, update: render };
}

function buildWidgets() {
  const container = $('#widgets');
  container.replaceChildren();
  for (const name of Object.keys(widgets)) delete widgets[name];
  customTimers.splice(0).forEach(clearInterval);
  for (const key of effectiveOrder(state.config)) {
    // De balken op andere schermen hebben alleen de klok (zoals bij Windows).
    if (!state.mainDock && key !== 'clock') continue;
    if (inNotch(state.config, key)) continue; // die staat in de notch
    if (key.startsWith('custom:')) {
      const built = buildCustom(state.config.customWidgets.find((c) => `custom:${c.id}` === key));
      if (!built) continue;
      widgets[key] = built;
    } else if (state.config.widgets[key]) {
      widgets[key] = builders[key]();
      widgets[key].update();
    } else continue;
    widgets[key].root.dataset.key = key;
    container.append(widgets[key].root);
  }
  $('#sep').hidden = container.children.length === 0;
}

/** Zet de bestaande widgets in de bewaarde volgorde, zonder ze opnieuw te bouwen. */
function arrangeWidgets() {
  const container = $('#widgets');
  for (const key of effectiveOrder(state.config)) if (widgets[key]) container.append(widgets[key].root);
}

// ------------------------------------------------- slepen = volgorde --
//
// Een widget of app vastpakken en minstens 6 px bewegen begint met slepen;
// daaronder blijft het een gewone klik. De rest schuift soepel opzij. Apps
// blijven in hun eigen deel: vastgemaakt (de volgorde wordt bewaard) of open
// (alleen deze sessie).

let drag = null;

const widgetSort = {
  container: $('#widgets'),
  pick: (target) => (state.mainDock && !target.closest('.ctl') ? target.closest('#widgets > [data-key]') : null), // mediaknoppen blijven knoppen
  // Verborgen widgets (zoals de agenda zonder gekoppelde agenda) tellen niet mee.
  peers: (item) => [...item.parentNode.children].filter((el) => !el.hidden),
  done(container) {
    const visible = [...container.children].map((el) => el.dataset.key);
    const widgetOrder = mergeOrder(effectiveOrder(state.config), visible);
    if (JSON.stringify(widgetOrder) !== JSON.stringify(effectiveOrder(state.config))) {
      invoke('set_config', { config: { ...state.config, widgetOrder } });
    }
  },
};

const appSort = {
  container: $('#apps'),
  pick: (target) => target.closest('#apps > .tile'),
  peers: (item) => [...item.parentNode.children].filter((el) => el.dataset.zone === item.dataset.zone),
  start: () => hidePreview(),
  done(container, item) {
    const keys = [...container.children].filter((el) => el.dataset.zone === item.dataset.zone).map((el) => el.group.key);
    if (item.dataset.zone === 'pinned') {
      // Meteen zo tonen; de bewaarde instellingen volgen.
      const rank = (p) => (keys.includes(p.key) ? keys.indexOf(p.key) : Infinity);
      state.config = { ...state.config, pinned: [...state.config.pinned].sort((a, b) => rank(a) - rank(b)) };
      invoke('reorder_pins', { keys });
    } else {
      appOrder = keys;
    }
  },
};

function flip(container, move) {
  const before = new Map([...container.children].map((el) => [el, el.getBoundingClientRect()]));
  move();
  for (const [el, r] of before) {
    if (el === drag?.item) continue;
    const now = el.getBoundingClientRect();
    const dx = r.left - now.left;
    const dy = r.top - now.top;
    if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
  }
}

function startDrag(e, sortable) {
  if (e.button !== 0) return;
  const item = sortable.pick(e.target);
  if (!item) return;
  drag = { sortable, item, x: e.clientX, y: e.clientY, pointer: e.pointerId, active: false, before: [...item.parentNode.children] };
}

function moveDrag(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  const container = drag.item.parentNode;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (drag.sortable.peers(drag.item).length < 2) return;
    drag.active = true;
    container.setPointerCapture(e.pointerId);
    drag.item.classList.add('dragging');
    document.documentElement.classList.add('sorting');
    drag.sortable.start?.();
  }
  const v = vertical();
  const pos = v ? e.clientY : e.clientX;
  const items = drag.sortable.peers(drag.item);
  const own = items.indexOf(drag.item);
  const mids = items.map((el) => {
    const r = el.getBoundingClientRect();
    return v ? r.top + r.height / 2 : r.left + r.width / 2;
  });
  let target = own;
  for (let i = own + 1; i < items.length; i++) if (pos > mids[i]) target = i;
  for (let i = own - 1; i >= 0; i--) if (pos < mids[i]) target = i;
  if (target !== own) flip(container, () => (target > own ? items[target].after(drag.item) : items[target].before(drag.item)));
}

function endDrag(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  const done = drag;
  drag = null;
  if (!done.active) return;
  done.item.classList.remove('dragging');
  document.documentElement.classList.remove('sorting');
  const container = done.item.parentNode;
  if (e.type === 'pointercancel') {
    container.append(...done.before);
  } else {
    // De klik die op het loslaten volgt, mag niets openen.
    const swallow = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, true);
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    done.sortable.done(container, done.item);
  }
  if (done.rerender) renderApps();
}

for (const sortable of [widgetSort, appSort]) {
  sortable.container.addEventListener('pointerdown', (e) => startDrag(e, sortable));
  sortable.container.addEventListener('pointermove', moveDrag);
  sortable.container.addEventListener('pointerup', endDrag);
  sortable.container.addEventListener('pointercancel', endDrag);
}

const update = (...names) => names.forEach((n) => widgets[n]?.update());

// ------------------------------------------------------------- agenda's --

let calendarKey = '';
let calendarRun = 0; // alleen de laatst gestarte ronde mag de afspraken neerzetten

async function refreshCalendars() {
  const run = ++calendarRun;
  const cals = state.config.calendars ?? [];
  const results = await Promise.all(
    cals.map((cal) => loadCalendar(invoke, cal).then((events) => ({ events }), (err) => ({ err: `${cal.name}: ${errorText(err)}` }))),
  );
  if (run !== calendarRun) return; // ingehaald, bijv. omdat er net een agenda bij kwam of weg ging
  state.events = results.flatMap((r) => r.events ?? []).sort((a, b) => a.start - b.start);
  state.calErrors = results.filter((r) => r.err).map((r) => r.err);
  shareAgenda();
  update('agenda');
}

/** Het paneel (kalender) krijgt dezelfde afspraken. */
const shareAgenda = () => emit('agenda', { events: state.events, errors: state.calErrors, calendars: state.config.calendars ?? [] });

// ------------------------------------------------------------------- weer --

let weatherKey = '';
async function refreshWeather() {
  const { widgets: on, weather } = state.config;
  if (!on.weather || !weather.place) {
    state.weather = null;
    return update('weather');
  }
  try {
    state.weather = await currentWeather(weather);
  } catch {
    // Geen verbinding: laat de vorige waarde staan.
  }
  update('weather');
}

// ------------------------------------------------------------------ start --

/** Volle breedte zodra een venster tegen de balk aan staat (zie style.css). */
function applyMaximized() {
  document.documentElement.toggleAttribute('data-max', state.maximized && !!state.config?.expandOnMaximize);
}

function setShell(snapshot) {
  state.groups = snapshot.groups;
  // Staat er op het scherm van déze balk een venster tegen de balk aan?
  state.maximized = state.monitor ? snapshot.maximized.includes(state.monitor) : snapshot.maximized.length > 0;
  renderApps();
  applyMaximized();
}

function setConfig(config) {
  const first = !state.config;
  const orderChanged = !first && JSON.stringify(config.widgetOrder) !== JSON.stringify(state.config.widgetOrder);
  const widgetsChanged =
    first ||
    JSON.stringify(config.widgets) !== JSON.stringify(state.config.widgets) ||
    JSON.stringify(config.customWidgets) !== JSON.stringify(state.config.customWidgets) ||
    config.notch !== state.config.notch ||
    JSON.stringify(config.notchWidgets) !== JSON.stringify(state.config.notchWidgets);
  state.config = config;
  const languageChanged = applyLook(config) && !first;
  markUpdate();
  applyMaximized();
  if (!previewsOn()) hidePreview();
  if (!first) renderApps(); // titels van de apps (taal, voorbeelden aan/uit)
  if (widgetsChanged || languageChanged) buildWidgets();
  else {
    if (orderChanged) arrangeWidgets();
    update(...Object.keys(widgets)); // teksten kunnen per stand (horizontaal/verticaal) verschillen
  }
  if (!state.mainDock) return; // agenda's en weer haalt de hoofdbalk op
  const calKey = JSON.stringify(config.calendars ?? []);
  if (calKey !== calendarKey) {
    calendarKey = calKey;
    refreshCalendars();
  }
  const key = `${config.widgets.weather}|${config.weather.lat}|${config.weather.lon}`;
  if (key !== weatherKey) {
    weatherKey = key;
    refreshWeather();
  }
}

function setStats(stats) {
  if (!stats) return;
  state.stats = stats;
  state.cpu.push(stats.cpu);
  if (state.cpu.length > 30) state.cpu.shift();
  update('system', 'network', 'quick', 'wifi', 'volume', 'battery');
}

const start = $('#start');
// Een icoon per stijl; style.css toont het icoon van de gekozen stijl.
start.innerHTML = [
  ['dockey', glyph.start],
  ['fluent', glyph.startFluent],
  ['cupertino', glyph.startCupertino],
  ['adwaita', glyph.startAdwaita],
  ['breeze', glyph.startBreeze],
]
  .map(([style, svg]) => `<span class="start-glyph" data-for="${style}">${svg}</span>`)
  .join('');
start.dataset.popup = 'start-menu';
start.addEventListener('click', () => invoke('send_keys', { name: 'start' }));

// Rechtsklik op Start: de onderdelen van het Win+X-menu, als eigen menu. Het
// echte Win+X-menu staat op een vaste plek linksonder, over de balk heen.
const winxOpen = (label, target) => ({ label: t(label), action: { cmd: 'launch', args: { target } } });
const winxKeys = (label, name) => ({ label: t(label), action: { cmd: 'send_keys', args: { name } } });
const startMenu = () => ({
  items: [
    winxOpen('winx.apps', 'ms-settings:appsfeatures'),
    winxOpen('winx.power', 'ms-settings:powersleep'),
    winxOpen('winx.events', 'eventvwr.msc'),
    winxOpen('winx.system', 'ms-settings:about'),
    winxOpen('winx.devices', 'devmgmt.msc'),
    winxOpen('winx.network', 'ms-settings:network'),
    winxOpen('winx.disks', 'diskmgmt.msc'),
    winxOpen('winx.computer', 'compmgmt.msc'),
    winxOpen('winx.terminal', 'wt.exe'),
    { sep: true },
    winxOpen('menu.taskManager', 'taskmgr.exe'),
    winxOpen('menu.windowsSettings', 'ms-settings:'),
    winxOpen('winx.explorer', 'explorer.exe'),
    winxKeys('winx.search', 'search'),
    winxKeys('winx.run', 'run'),
    { sep: true },
    winxKeys('winx.shutdown', 'shutdown'),
    winxKeys('menu.showDesktop', 'desktop'),
  ],
});
start.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  e.stopPropagation();
  openPopup('start-menu', 'menu', startMenu(), start);
});

/** `page` = onderdeel om mee te openen (zie PAGES in popup.js); anders het vorige. */
const openSettings = (page) => openPopup('settings', 'settings', page ? { page } : {}, start);
const openUpdate = () => openPopup('update', 'update', {}, start);

/** Staat er een nieuwe versie klaar? Dan een stipje op de startknop. */
function markUpdate() {
  start.classList.toggle('has-update', Boolean(state.update));
  start.title = state.update ? t('update.available', state.update.version) : t('start');
}
// Klik op een lege plek van de balk: een open paneel gaat dicht. (De balk pakt
// zelf geen focus, dus het paneel merkt die klik niet vanzelf.)
document.addEventListener('pointerdown', (e) => {
  if (e.button === 0 && !e.target.closest('button, .w')) invoke('close_popup');
  if (!e.target.closest('.tile.app')) hidePreview();
});

// Rechtsklik op een lege plek: het balkmenu.
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  openPopup('dock-menu', 'menu', dockMenu(), start);
});

// Eerst luisteren, dan pas de beginstand ophalen: zo gaat er geen wijziging
// verloren die precies tijdens het opstarten binnenkomt.
await Promise.all([
  listen('config', setConfig),
  listen('shell', setShell),
  listen('stats', setStats),
  listen('media', (media) => {
    state.media = media;
    update('media');
  }),
  listen('popup:closed', () => markOpen(null)),  listen('preview:closed', () => {
    preview.key = null;
    preview.over = false;
  }),
  listen('preview:hover', (over) => {
    preview.over = over;
    if (over) clearTimeout(preview.hideTimer);
    else scheduleHide();
  }),
  // Instellingen en updates opent de hoofdbalk (ook als het menu van een andere balk kwam).
  listen('open-settings', (request) => state.mainDock && openSettings(request?.page)),
  listen('open-update', () => state.mainDock && openUpdate()),
  listen('update', (update) => {
    state.update = update;
    markUpdate();
  }),
  listen('agenda:request', () => state.mainDock && shareAgenda()),
  listen('tray', (items) => {
    state.tray = items;
    update('tray');
  }),
]);

const initial = await invoke('get_initial');
state.monitor = initial.monitor ?? null;
state.mainDock = initial.mainDock !== false;
document.documentElement.toggleAttribute('data-extra', !state.mainDock);
setAcrylicSupport(initial.acrylic);
setSystemLook(initial.look);
state.update = initial.update ?? null;
setSystemLanguage(initial.systemLanguage);
state.config = null; // alles opnieuw opbouwen, nu bekend is welke balk dit is
setConfig(initial.config);
trackBackdrop($('#dock'));
state.media = initial.media;
setShell(initial.shell);
invoke('tray_icons').then((items) => {
  state.tray = items;
  update('tray');
});
setStats(initial.stats);
update('media');

setInterval(() => update('clock'), 1000);
setInterval(() => update('agenda'), 30 * 1000);
setInterval(() => state.mainDock && refreshCalendars(), 15 * 60 * 1000);
setInterval(renderApps, 30 * 1000); // o.a. mislukte iconen opnieuw proberen
setInterval(() => state.mainDock && refreshWeather(), 15 * 60 * 1000);
