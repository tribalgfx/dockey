import { invoke, listen, emit, el, applyLook, setAcrylicSupport, setSystemLook, trackBackdrop } from './api.js';
import { t, locale, language, setSystemLanguage, errorText } from './i18n.js';
import { glyph, wifiGlyph, batteryGlyph } from './glyphs.js';
import { renderTemplate, parseStatus, newId, inNotch, NOTCH_WIDGETS, effectiveOrder, mergeOrder } from './widgets.js';
import { describe, forecast, deg } from './weather.js';
import { CAL_COLORS, icalUrl, loadCalendar, eventsOnDay, upcoming, startOfDay, addDays, fmtTime, fmtWhen } from './agenda.js';

const panel = document.getElementById('panel');

const initial = await invoke('get_initial');
let config = initial.config;
const version = initial.version ?? '';
let pendingUpdate = initial.update ?? null; // een nieuwere release, of null
let current = null; // { id, kind, payload }
setAcrylicSupport(initial.acrylic);
setSystemLook(initial.look);
setSystemLanguage(initial.systemLanguage);
applyLook(config);
trackBackdrop(panel);

/** Meldt de gemeten grootte; de backend plaatst en toont daarna het venster.
 *  (Geen requestAnimationFrame: die loopt niet zolang het venster verborgen is.)
 *  Levert meten niets op, dan een veilige standaardmaat per soort paneel. */
const FALLBACK = { menu: [268, 320], settings: [740, 640], calendar: [292, 380], update: [340, 320], quick: [300, 280] };
function ready() {
  const [w, h] = FALLBACK[current?.kind] ?? FALLBACK.menu;
  return invoke('popup_ready', { width: (panel.offsetWidth || w) + 24, height: (panel.offsetHeight || h) + 24 });
}
const close = () => invoke('close_popup');

/** Openingsanimatie. Een verborgen venster tekent niet, dus de animatie start
 *  pas als het venster zichtbaar wordt: de backend geeft het dan de focus.
 *  Tot die tijd is het paneel onzichtbaar (.pre). Komt de focus onverhoopt
 *  niet, dan verschijnt het paneel na een halve seconde alsnog, zonder animatie. */
let enterTimer;
function prepareEnter() {
  if (document.hasFocus()) return; // al zichtbaar: alleen de inhoud wisselt
  // Met vervaging niet: het vervaagde vlak erachter beweegt niet mee.
  if (document.documentElement.hasAttribute('data-acrylic')) return;
  panel.classList.remove('enter');
  panel.classList.add('pre');
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => panel.classList.remove('pre'), 450);
}
window.addEventListener('focus', () => {
  if (!panel.classList.contains('pre')) return;
  clearTimeout(enterTimer);
  panel.classList.remove('pre');
  void panel.offsetWidth; // animatie opnieuw laten beginnen
  panel.classList.add('enter');
});
panel.addEventListener('animationend', () => panel.classList.remove('enter'));

// ------------------------------------------------------------------- menu --

async function run(item) {
  if (item.emit) return emit(item.emit);
  for (const a of item.actions ?? [item.action]) await invoke(a.cmd, a.args).catch(() => {});
  close().catch(() => {});
}

function renderMenu({ title, icon, items }) {
  panel.className = 'menu';
  panel.replaceChildren();
  if (title) {
    const head = el('div', 'menu-title', '<span></span>');
    head.querySelector('span').textContent = title;
    if (icon) {
      const img = el('img');
      img.alt = '';
      img.src = icon;
      head.prepend(img);
    }
    panel.append(head);
  }
  for (const item of items) {
    if (item.sep) {
      panel.append(el('div', 'rule'));
      continue;
    }
    const row = el('div', `item${item.danger ? ' danger' : ''}${item.bold ? ' bold' : ''}${item.active ? ' active' : ''}`);
    const go = el('button', 'go', `${glyph[item.icon] ?? ''}<span></span>`);
    go.querySelector('span').textContent = item.label;
    go.addEventListener('click', () => run(item));
    row.append(go);
    if (item.side) {
      const side = el('button', 'side', glyph[item.side.icon]);
      side.title = item.side.title;
      side.addEventListener('click', async () => {
        await invoke(item.side.action.cmd, item.side.action.args);
        row.remove();
        ready();
      });
      row.append(side);
    }
    panel.append(row);
  }
}

// ----------------------------------------------------------- instellingen --

const THEMES = ['auto', 'rookglas', 'glas', 'zwart', 'wit', 'middernacht', 'gloed', 'oceaan', 'bos', 'bloesem', 'zand', 'contrast'];
const STYLES = ['dockey', 'fluent', 'cupertino', 'adwaita', 'breeze'];
const WIDGETS = ['media', 'weather', 'system', 'network', 'tray', 'quick', 'wifi', 'volume', 'battery', 'agenda', 'clock'];

async function save(change) {
  change(config);
  await invoke('set_config', { config });
  // De balk kan verschoven zijn (boven/onder, grootte): paneel opnieuw plaatsen.
  setTimeout(ready, 150);
}

function seg(key, options) {
  const box = el('div', 'seg');
  for (const [value, label] of options) {
    const b = el('button', config[key] === value ? 'on' : '');
    b.textContent = label;
    b.addEventListener('click', () => save((c) => (c[key] = value)));
    box.append(b);
  }
  return box;
}

function toggle(get, set) {
  const b = el('button', `toggle${get() ? ' on' : ''}`);
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', String(get()));
  b.addEventListener('click', () => save((c) => set(c, !get())));
  return b;
}

/** Schuifregelaar in procenten; bewaart pas bij loslaten. */
function slider(key, min, max, step) {
  const box = el('div', 'slider');
  const range = el('input');
  range.type = 'range';
  range.min = min;
  range.max = max;
  range.step = step;
  range.value = config[key] ?? 0;
  const value = el('span', 'slider-value');
  const show = () => {
    value.textContent = `${range.value}%`;
    range.style.setProperty('--fill', `${((range.value - min) / (max - min)) * 100}%`);
  };
  show();
  range.addEventListener('input', () => {
    show();
    // Het voorbeeld van de balk volgt de transparantie al tijdens het slepen.
    if (key === 'transparency') panel.querySelector('.look-preview')?.style.setProperty('--bg-opacity', String(1 - range.value / 100));
  });
  range.addEventListener('change', () => save((c) => (c[key] = Number(range.value))));
  box.append(range, value);
  return box;
}

/** Regel met label (en eventueel uitleg) links en de bediening rechts, of
 *  met `stack` de bediening eronder. Een lege uitleg ('') geeft een lege
 *  regel die de code later kan vullen. */
function field(label, control, hint, stack) {
  const row = el('div', `field${stack ? ' stack' : ''}`);
  const text = el('div');
  text.textContent = label;
  if (hint != null) {
    const h = el('span', 'hint');
    h.textContent = hint;
    text.append(h);
  }
  row.append(text, control);
  return row;
}

/** Een kaart, met een kopje erboven als er een titel is. */
function group(title, ...children) {
  const g = el('section', 'group');
  if (title) {
    const h = el('h3');
    h.textContent = title;
    g.append(h);
  }
  const card = el('div', 'card');
  card.append(...children);
  g.append(card);
  return g;
}

/** Korte uitleg boven aan een onderdeel. */
function intro(text) {
  const p = el('p', 'intro');
  p.textContent = text;
  return p;
}

let placeNote = '';

function orderHint() {
  const row = el('div', 'order-hint');
  const text = el('span');
  text.textContent = t('order.hint');
  row.append(text);
  if (config.widgetOrder?.length) {
    const reset = el('button', 'link');
    reset.textContent = t('order.reset');
    reset.addEventListener('click', () => save((c) => (c.widgetOrder = [])));
    row.append(reset);
  }
  return row;
}

// ----------------------------------------------------- eigen widgets --

let customForm = null; // null | 'status' | 'json'
let customNote = '';
let form = {}; // invoer van het open formulier (blijft staan bij opnieuw tekenen)

const FORM_DEFAULTS = {
  status: { name: '', url: '', interval: 60, openUrl: '', insecure: false },
  json: { name: '', icon: '', url: '', template: '', interval: 60, openUrl: '', insecure: false },
};

function openForm(kind) {
  customForm = kind;
  form = { ...FORM_DEFAULTS[kind] };
  customNote = '';
  renderSettings();
  ready();
  const shown = panel.querySelector('.custom-form');
  shown?.scrollIntoView({ block: 'end' });
  shown?.querySelector('input')?.focus();
}

function input(key, placeholder, type = 'text', target = form) {
  const box = el('input', 'input');
  box.type = type;
  box.placeholder = placeholder;
  box.spellcheck = false;
  box.value = target[key] ?? '';
  box.addEventListener('input', () => (target[key] = type === 'number' ? Number(box.value) : box.value));
  return box;
}

function checkbox(key, label) {
  const row = el('label', 'check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = !!form[key];
  box.addEventListener('change', () => (form[key] = box.checked));
  row.append(box, label);
  return row;
}

function labeled(text, control) {
  const row = el('label', 'form-row');
  const span = el('span');
  span.textContent = text;
  row.append(span, control);
  return row;
}

async function testAndAdd(note) {
  try {
    if (!form.url.trim()) return void (note.textContent = t('custom.needUrl'));
    const interval = Math.max(15, Number(form.interval) || 60);
    if (customForm === 'status') {
      const url = form.url.trim();
      note.textContent = t('custom.connecting');
      const status = parseStatus(await invoke('fetch_url', { url, insecure: form.insecure }), url);
      customNote = t('status.added', status.text);
      customForm = null;
      await save((c) => c.customWidgets.push({ id: newId(), kind: 'status', name: form.name.trim(), url, template: '', icon: '', openUrl: form.openUrl.trim(), interval, insecure: form.insecure }));
    } else {
      note.textContent = t('custom.fetching');
      const text = renderTemplate(form.template, await invoke('fetch_url', { url: form.url.trim(), insecure: form.insecure }));
      customNote = t('custom.added', text);
      customForm = null;
      await save((c) => c.customWidgets.push({ id: newId(), kind: 'json', name: form.name.trim(), url: form.url.trim(), template: form.template, icon: form.icon.trim(), openUrl: form.openUrl.trim(), interval, insecure: form.insecure }));
    }
  } catch (err) {
    note.textContent = t('failed', errorText(err));
    ready();
  }
}

/** Knoppen en formulier om een eigen widget toe te voegen (de widgets zelf staan in de lijst). */
function customSection() {
  const box = el('div', 'customs');
  if (!customForm) {
    const actions = el('div', 'actions');
    for (const [kind, text] of [['status', t('status.add')], ['json', t('custom.add')]]) {
      const b = el('button', 'btn', `${glyph.plus}<span></span>`);
      b.querySelector('span').textContent = text;
      b.addEventListener('click', () => openForm(kind));
      actions.append(b);
    }
    const note = el('div', 'note');
    note.textContent = customNote;
    box.append(actions, note);
    return box;
  }

  const f = el('form', 'custom-form');
  if (customForm === 'status') {
    f.append(
      labeled(t('custom.fieldName'), input('name', t('status.namePlaceholder'))),
      labeled(t('custom.fieldUrl'), input('url', t('status.urlPlaceholder'))),
      labeled(t('custom.fieldInterval'), input('interval', '60', 'number')),
      labeled(t('custom.fieldOpen'), input('openUrl', t('status.openPlaceholder'))),
      checkbox('insecure', t('custom.insecure')),
    );
    const hint = el('div', 'note');
    hint.textContent = t('status.hint');
    f.append(hint);
  } else {
    f.append(
      labeled(t('custom.fieldName'), input('name', t('custom.namePlaceholder'))),
      labeled(t('custom.fieldIcon'), input('icon', t('custom.iconPlaceholder'))),
      labeled(t('custom.fieldUrl'), input('url', t('custom.urlPlaceholder'))),
      labeled(t('custom.fieldTemplate'), input('template', t('custom.templatePlaceholder'))),
      labeled(t('custom.fieldInterval'), input('interval', '60', 'number')),
      labeled(t('custom.fieldOpen'), input('openUrl', t('custom.openPlaceholder'))),
      checkbox('insecure', t('custom.insecure')),
    );
  }
  const note = el('div', 'note');
  const buttons = el('div', 'actions');
  const cancel = el('button', 'btn');
  cancel.type = 'button';
  cancel.textContent = t('cancel');
  cancel.addEventListener('click', () => {
    customForm = null;
    renderSettings();
    ready();
  });
  const add = el('button', 'btn primary');
  add.textContent = t('custom.testAdd');
  buttons.append(cancel, add);
  f.append(buttons, note);
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    testAndAdd(note);
  });
  box.append(f);
  return box;
}

// ----------------------------------------------------------- agenda's --

let calForm = null; // { name, url, color } zolang het formulier openstaat
let calNote = '';

const hostOf = (url) => {
  try {
    return new URL(icalUrl(url)).host;
  } catch {
    return '';
  }
};

const HELP = [['Google', 'cal.help.google'], ['Outlook.com', 'cal.help.outlook'], ['Proton', 'cal.help.proton'], ['iCloud', 'cal.help.icloud']];

function calendarSection() {
  const box = el('div', 'customs');
  for (const cal of config.calendars ?? []) {
    const row = el('div', 'custom-row');
    const label = el('div', 'cal-label');
    const dot = el('i', 'cal-dot');
    dot.style.background = cal.color;
    const text = el('div');
    text.textContent = cal.name;
    const hint = el('span', 'hint');
    hint.textContent = hostOf(cal.url); // de link zelf is geheim: niet tonen
    text.append(hint);
    label.append(dot, text);
    const del = el('button', 'icon-btn', glyph.close);
    del.title = t('cal.unlink', cal.name);
    del.addEventListener('click', () => save((c) => (c.calendars = c.calendars.filter((x) => x.id !== cal.id))));
    row.append(label, del);
    box.append(row);
  }

  if (!calForm) {
    const actions = el('div', 'actions');
    const add = el('button', 'btn', `${glyph.plus}<span></span>`);
    add.querySelector('span').textContent = t('cal.link');
    add.addEventListener('click', () => {
      calForm = { name: '', url: '', color: CAL_COLORS[(config.calendars ?? []).length % CAL_COLORS.length] };
      calNote = '';
      renderSettings();
      ready();
      const shown = panel.querySelector('.cal-form');
      shown?.scrollIntoView({ block: 'end' });
      shown?.querySelector('input')?.focus();
    });
    actions.append(add);
    const note = el('div', 'note');
    note.textContent = calNote;
    box.append(actions, note);
    return box;
  }

  const f = el('form', 'custom-form cal-form');
  const colors = el('div', 'cal-colors');
  for (const color of CAL_COLORS) {
    const b = el('button', `cal-color${calForm.color === color ? ' on' : ''}`);
    b.type = 'button';
    b.style.background = color;
    b.title = t('cal.color');
    b.addEventListener('click', () => {
      calForm.color = color;
      colors.querySelectorAll('.cal-color').forEach((x) => x.classList.toggle('on', x === b));
    });
    colors.append(b);
  }
  const help = el('details', 'cal-help', '<summary></summary>');
  help.querySelector('summary').textContent = t('cal.where');
  for (const [service, key] of HELP) {
    const p = el('p');
    const strong = el('strong');
    strong.textContent = `${service}: `;
    p.append(strong, t(key));
    help.append(p);
  }
  const secret = el('p');
  secret.textContent = t('cal.secret');
  help.append(secret);
  help.addEventListener('toggle', () => ready());

  f.append(
    labeled(t('custom.fieldName'), input('name', t('cal.namePlaceholder'), 'text', calForm)),
    labeled(t('cal.fieldUrl'), input('url', t('cal.urlPlaceholder'), 'text', calForm)),
    labeled(t('cal.color'), colors),
    help,
  );
  const note = el('div', 'note');
  const buttons = el('div', 'actions');
  const cancel = el('button', 'btn');
  cancel.type = 'button';
  cancel.textContent = t('cancel');
  cancel.addEventListener('click', () => {
    calForm = null;
    renderSettings();
    ready();
  });
  const add = el('button', 'btn primary');
  add.textContent = t('cal.testLink');
  buttons.append(cancel, add);
  f.append(buttons, note);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = calForm.url.trim();
    if (!url) return void (note.textContent = t('cal.needUrl'));
    const name = calForm.name.trim() || hostOf(url).replace(/^www\./, '') || t('cal.defaultName');
    note.textContent = t('cal.fetching');
    try {
      const events = await loadCalendar(invoke, { name, url, color: calForm.color });
      const soon = events.filter((x) => x.end > Date.now() && x.start < addDays(Date.now(), 30)).length;
      calNote = t('cal.linked', name, soon);
      const cal = { id: newId(), name, url, color: calForm.color };
      calForm = null;
      await save((c) => (c.calendars = [...(c.calendars ?? []), cal]));
    } catch (err) {
      note.textContent = t('failed', errorText(err));
      ready();
    }
  });
  box.append(f);
  return box;
}

// Onderdelen in de zijbalk: [id, icoon, titel, inhoud].
const PAGES = [
  ['look', 'palette', 'group.look', lookPage],
  ['place', 'dock', 'group.bar', barPage],
  ['widgets', 'widgets', 'group.widgets', widgetsPage],
  ['notch', 'notch', 'group.notch', notchPage],
  ['general', 'gear', 'group.general', generalPage],
];
/** Oude onderdelen die nu op een andere pagina staan (bijv. "Agenda koppelen"). */
const PAGE_ALIAS = { calendars: 'widgets', custom: 'widgets', windows: 'place' };
let settingsPage = 'look';

/** Splitst een selectorlijst op komma's die niet tussen haakjes staan. */
function splitSelectors(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

/** De kleuren en maten van thema's en stijlen staan in style.css op <html>
 *  (html[data-theme=…], html[data-style=…] …) en gelden dus voor het hele
 *  paneel. Het voorbeeld en de kleurstalen tonen een ánder thema of een
 *  andere stijl: daarom krijgen elementen met data-look dezelfde regels, met
 *  alleen de variabelen (--…). Eén keer, bij het eerste gebruik. */
let lookRulesScoped = false;
function scopeLookRules() {
  if (lookRulesScoped) return;
  lookRulesScoped = true;
  const onRoot = /^(html|:root)(\[[^\]]*\]|:not\([^)]*\)|:is\([^)]*\))*$/;
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = [...sheet.cssRules];
    } catch {
      continue;
    }
    const added = [];
    for (const rule of rules) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const parts = splitSelectors(rule.selectorText);
      if (!parts.every((p) => onRoot.test(p))) continue;
      const props = [...rule.style].filter((p) => p.startsWith('--'));
      if (!props.length) continue;
      const selector = parts.map((p) => p.replace(/^(html|:root)/, '[data-look]')).join(', ');
      added.push(`${selector} { ${props.map((p) => `${p}: ${rule.style.getPropertyValue(p)}`).join('; ')} }`);
    }
    for (const text of added) sheet.insertRule(text, sheet.cssRules.length);
  }
}

/** Zet een element op thema `theme` en stijl `style`; grootte, licht/donker en
 *  vervaging zoals de rest van het paneel. */
function setLook(node, theme, style) {
  scopeLookRules();
  const root = document.documentElement;
  node.dataset.look = '';
  node.dataset.theme = theme;
  node.dataset.style = style;
  node.dataset.size = root.dataset.size ?? 'm';
  node.toggleAttribute('data-light', root.hasAttribute('data-light'));
  node.toggleAttribute('data-acrylic', root.hasAttribute('data-acrylic'));
}

const START_GLYPHS = { dockey: 'start', fluent: 'startFluent', cupertino: 'startCupertino', adwaita: 'startAdwaita', breeze: 'startBreeze' };

/** Groot voorbeeld van de balk: stijl en kleuren via setLook, vorm, positie en
 *  transparantie zoals de echte balk (attributen en variabelen op <html>). */
function lookPreview() {
  const box = el('div', 'look-preview');
  box.setAttribute('aria-hidden', 'true');
  const bar = el('div', 'lp-bar');
  const start = el('i', 'lp-start');
  const apps = el('div', 'lp-apps');
  ['#f0a030', '#2f86e8', '#3fbf6f', '#d6336c', '#7c5ce0'].forEach((color, i) => {
    const app = el('i', `lp-app${i === 1 ? ' active' : i < 4 ? ' running' : ''}`);
    app.style.setProperty('--c', color);
    apps.append(app);
  });
  const clock = el('span', 'lp-clock');
  clock.textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: !config.clock24 });
  bar.append(start, apps, clock);
  box.append(bar);
  box.show = (theme, style) => {
    setLook(box, theme, style);
    start.innerHTML = glyph[START_GLYPHS[style]] ?? glyph.start;
  };
  box.reset = () => box.show(config.theme, config.style || 'dockey');
  box.reset();
  return box;
}

function lookPage() {
  const preview = lookPreview();
  // Aanwijzen (muis of toetsenbord) toont een keuze alvast in het voorbeeld.
  const hover = (button, show) => {
    button.addEventListener('pointerenter', show);
    button.addEventListener('focus', show);
    button.addEventListener('pointerleave', preview.reset);
    button.addEventListener('blur', preview.reset);
  };

  // Stijlen: een uitsnede van de balk in die stijl (en de eigen kleuren van
  // de stijl): de startknop, een actieve en een draaiende app. Een andere stijl
  // kiezen zet de kleuren op Automatisch; daarna kun je nog elke andere kleur
  // kiezen.
  const styles = el('div', 'styles');
  const currentStyle = config.style || 'dockey';
  for (const value of STYLES) {
    const b = el(
      'button',
      `swatch${currentStyle === value ? ' on' : ''}`,
      '<i><span class="sc-bar"><b class="sc-start"></b><b class="sc-app active"></b><b class="sc-app"></b></span></i><span></span><small></small>',
    );
    const bar = b.querySelector('.sc-bar');
    setLook(bar, 'auto', value);
    bar.querySelector('.sc-start').innerHTML = glyph[START_GLYPHS[value]];
    bar.querySelectorAll('.sc-app').forEach((app, i) => app.style.setProperty('--c', ['#2f86e8', '#3fbf6f'][i]));
    b.querySelector(':scope > span').textContent = t(`style.${value}`);
    b.querySelector('small').textContent = t(`style.${value}.like`);
    b.addEventListener('click', () => {
      if (value === currentStyle) return;
      save((c) => {
        c.style = value;
        c.theme = 'auto';
      });
    });
    hover(b, () => preview.show(value === currentStyle ? config.theme : 'auto', value));
    styles.append(b);
  }

  // Kleuren: een balkje in die kleur op een stukje bureaublad, met iconen in
  // de tekstkleur en een streepje in de accentkleur (in de huidige stijl).
  const swatches = el('div', 'swatches');
  for (const value of THEMES) {
    const b = el('button', `swatch${config.theme === value ? ' on' : ''}`, '<i><span class="chip"><em></em></span></i>');
    setLook(b.querySelector('.chip'), value, currentStyle);
    b.append(t(`theme.${value}`));
    b.addEventListener('click', () => save((c) => (c.theme = value)));
    hover(b, () => preview.show(value, currentStyle));
    swatches.append(b);
  }

  return [
    preview,
    group(null, field(t('style.label'), styles, t('style.hint'), true)),
    group(null, field(t('theme.label'), swatches, t('theme.hint'), true)),
    group(null, field(t('transparency.label'), slider('transparency', 0, 80, 5), t('transparency.hint'))),
  ];
}

/** Grijs en niet te bedienen als een instelling nu niets doet. */
function idle(node, on) {
  node.classList.toggle('off', on);
  node.inert = on;
  return node;
}

function barPage() {
  // "Apps per scherm" doet alleen iets met een balk op elk scherm.
  const perMonitor = idle(
    field(t('perMonitor.label'), toggle(() => config.appsPerMonitor !== false, (c, v) => (c.appsPerMonitor = v)), t('perMonitor.hint')),
    !config.allMonitors,
  );
  return [
    group(
      null,
      field(t('pos.label'), seg('position', ['bottom', 'left', 'right'].map((v) => [v, t(`pos.${v}`)]))),
      field(t('layout.label'), seg('layout', ['dock', 'panel', 'bar'].map((v) => [v, t(`layout.${v}`)]))),
      field(t('size.label'), seg('size', ['s', 'm', 'l'].map((v) => [v, t(`size.${v}`)]))),
      field(t('expand.label'), toggle(() => config.expandOnMaximize, (c, v) => (c.expandOnMaximize = v)), t('expand.hint')),
    ),
    group(
      t('group.monitors'),
      field(t('monitors.label'), toggle(() => config.allMonitors, (c, v) => (c.allMonitors = v)), t('monitors.hint')),
      perMonitor,
    ),
    group(
      t('group.windows'),
      field(t('taskbar.label'), seg('taskbar', ['hidden', 'autohide', 'none'].map((v) => [v, t(`taskbar.${v}`)])), t('taskbar.hint'), true),
      field(t('reserve.label'), toggle(() => config.reserveSpace, (c, v) => (c.reserveSpace = v)), t('reserve.hint')),
      field(t('previews.label'), toggle(() => config.previews !== false, (c, v) => (c.previews = v)), t('previews.hint')),
    ),
  ];
}

function checkItem(label, on, change) {
  const b = el('button', `check-item${on ? ' on' : ''}`, `<i>${glyph.check}</i><span></span>`);
  b.setAttribute('role', 'checkbox');
  b.setAttribute('aria-checked', String(on));
  b.querySelector('span').textContent = label;
  b.addEventListener('click', () => save(change));
  return b;
}

// ------------------------------------------------------------- widgets --

/** Zitten ook in Snelle instellingen; los alleen voor wie dat liever heeft. */
const LOOSE = ['wifi', 'volume', 'battery'];
/** Widgets waarvan de eigen instellingen openstaan in de lijst. */
const expanded = new Set();
let looseOpen = false;

const customOf = (key) => key.startsWith('custom:') && config.customWidgets.find((c) => `custom:${c.id}` === key);

function widgetName(key) {
  const cw = customOf(key);
  if (!cw) return t(`widget.${key}`);
  return cw.name || (cw.kind === 'status' ? t('status.name') : t('custom.name'));
}

function placeField() {
  const place = el('form', 'place', '<input type="text" spellcheck="false"><button class="btn"></button>');
  const input = place.querySelector('input');
  input.placeholder = t('place.placeholder');
  place.querySelector('button').textContent = t('place.search');
  input.value = config.weather.place;
  const placeRow = field(t('place.label'), place, placeNote || t('place.hint'));
  const note = placeRow.querySelector('.hint');
  place.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    note.textContent = t('place.searching');
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?count=1&language=${language()}&name=${encodeURIComponent(name)}`;
      const hit = (await (await fetch(url)).json()).results?.[0];
      if (!hit) return void (note.textContent = t('place.notFound', name));
      placeNote = t('place.found', [hit.name, hit.admin1, hit.country].filter(Boolean).join(', '));
      save((c) => {
        c.weather = { place: hit.name, lat: hit.latitude, lon: hit.longitude };
        c.widgets.weather = true;
      });
    } catch {
      note.textContent = t('place.failed');
    }
  });
  return placeRow;
}

/** De eigen instellingen van een widget, of null als die er niet zijn. */
function widgetDetails(key) {
  if (key === 'weather') return [placeField()];
  if (key === 'clock') {
    return [
      field(t('clock.24h'), toggle(() => config.clock24, (c, v) => (c.clock24 = v))),
      field(t('clock.seconds'), toggle(() => config.showSeconds, (c, v) => (c.showSeconds = v))),
    ];
  }
  if (key === 'agenda') return [intro(t('cal.intro')), calendarSection()];
  const cw = customOf(key);
  if (!cw) return null;
  const del = el('button', 'btn');
  del.textContent = t('custom.remove', widgetName(key));
  del.addEventListener('click', () => {
    expanded.delete(key);
    save((c) => (c.customWidgets = c.customWidgets.filter((x) => x.id !== cw.id)));
  });
  const row = field(cw.url, del);
  row.classList.add('custom-url');
  return [row];
}

function widgetRow(key) {
  const cw = customOf(key);
  const notched = inNotch(config, key);
  const details = widgetDetails(key);
  const open = Boolean(details) && expanded.has(key);
  const row = el('div', `wrow${open ? ' open' : ''}`);
  row.dataset.key = key;

  const grip = el('button', 'grip', glyph.grip);
  grip.title = t('order.drag');
  grip.setAttribute('aria-label', `${t('order.drag')}: ${widgetName(key)}`);

  const main = el(details ? 'button' : 'div', 'wrow-main', '<span class="wrow-name"></span><span class="hint"></span>');
  main.firstChild.textContent = widgetName(key);
  main.lastChild.textContent = notched ? t('wdesc.inNotch') : cw ? hostOf(cw.url) : t(`wdesc.${key}`);
  if (details) {
    main.insertAdjacentHTML('beforeend', `<i class="wrow-chev">${glyph.right}</i>`);
    main.setAttribute('aria-expanded', String(open));
    main.addEventListener('click', () => {
      if (open) expanded.delete(key);
      else expanded.add(key);
      renderSettings();
    });
  }

  const head = el('div', 'wrow-head');
  // Eigen widgets staan altijd aan; weghalen gaat in hun instellingen.
  head.append(grip, main, cw ? el('span') : idle(toggle(() => !!config.widgets[key], (c, v) => (c.widgets[key] = v)), notched));
  row.append(head);
  if (open) {
    const body = el('div', 'wrow-body');
    body.append(...details);
    row.append(body);
  }
  return row;
}

/** Volgorde van de rijen in `list` bewaren; de andere widgets blijven staan. */
function saveOrder(list) {
  const full = effectiveOrder(config);
  const order = mergeOrder(full, [...list.children].map((r) => r.dataset.key));
  if (JSON.stringify(order) !== JSON.stringify(full)) save((c) => (c.widgetOrder = order));
}

/** Slepen aan het greepje, of pijltje omhoog/omlaag als het greepje de focus heeft. */
function sortable(list) {
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip || e.button !== 0) return;
    e.preventDefault();
    const row = grip.closest('.wrow');
    row.classList.add('dragging');
    const move = (ev) => {
      const over = [...list.children].find((r) => r !== row && ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
      if ((over ?? null) !== row.nextElementSibling) list.insertBefore(row, over ?? null);
    };
    // Op het venster, niet met pointer capture: de rij verhuizen in de DOM laat die los.
    const end = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      row.classList.remove('dragging');
      saveOrder(list);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });
  list.addEventListener('keydown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const row = grip.closest('.wrow');
    const before = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling?.nextElementSibling ?? null;
    if (e.key === 'ArrowUp' ? !before : !row.nextElementSibling) return;
    list.insertBefore(row, before);
    grip.focus();
    saveOrder(list);
  });
  return list;
}

function widgetsPage() {
  const order = effectiveOrder(config);
  const list = sortable(el('div', 'wlist'));
  const loose = sortable(el('div', 'wlist'));
  for (const key of order) (LOOSE.includes(key) ? loose : list).append(widgetRow(key));

  const main = group(null, list);
  main.append(orderHint());

  const looseBox = el('details', 'group loose', '<summary></summary>');
  looseBox.firstChild.textContent = t('widgets.loose');
  looseBox.open = looseOpen || LOOSE.some((k) => config.widgets[k]);
  looseBox.addEventListener('toggle', () => (looseOpen = looseBox.open));
  const card = el('div', 'card');
  card.append(loose);
  looseBox.append(intro(t('widgets.looseHint')), card);

  const custom = group(t('group.custom'), customSection());
  custom.querySelector('h3').after(intro(t('custom.intro')));

  return [intro(t('widgets.intro')), main, looseBox, custom];
}

// --------------------------------------------------------------- notch --

function notchPage() {
  const notchChecks = el('div', 'checks');
  for (const key of [...NOTCH_WIDGETS, ...config.customWidgets.map((cw) => `custom:${cw.id}`)]) {
    const on = (config.notchWidgets ?? []).includes(key);
    notchChecks.append(
      checkItem(widgetName(key), on, (c) => (c.notchWidgets = on ? c.notchWidgets.filter((k) => k !== key) : [...(c.notchWidgets ?? []), key])),
    );
  }
  const shown = group(t('notch.widgets'), notchChecks);
  shown.querySelector('h3').after(intro(t('notch.widgetsHint')));

  // Kleur van de notch: zwart ("notch"), die van de balk, of een eigen thema.
  const notchTheme = config.notchTheme || 'notch';
  const notchSwatches = el('div', 'swatches');
  for (const value of ['notch', 'bar', ...THEMES]) {
    const b = el('button', `swatch${notchTheme === value ? ' on' : ''}`, '<i><span class="chip"><em></em></span></i>');
    setLook(b.querySelector('.chip'), value === 'bar' ? config.theme : value, config.style || 'dockey');
    b.append(value === 'notch' || value === 'bar' ? t(`notchTheme.${value}`) : t(`theme.${value}`));
    b.addEventListener('click', () => save((c) => (c.notchTheme = value)));
    notchSwatches.append(b);
  }
  const colour = group(
    t('notch.theme'),
    notchSwatches,
    // "Zoals de balk" neemt ook de transparantie van de balk over.
    idle(field(t('transparency.label'), slider('notchTransparency', 0, 80, 5)), notchTheme === 'bar'),
  );

  return [
    group(null, field(t('notch.label'), toggle(() => config.notch, (c, v) => (c.notch = v)), t('notch.hint'))),
    idle(shown, !config.notch),
    idle(
      group(null, field(t('notch.live'), toggle(() => config.notchLive !== false, (c, v) => (c.notchLive = v)), t('notch.liveHint'))),
      !config.notch,
    ),
    idle(colour, !config.notch),
  ];
}

function generalPage() {
  return [
    group(
      null,
      field(t('lang.label'), seg('language', [['auto', t('lang.auto')], ['nl', 'Nederlands'], ['en', 'English']])),
      field(t('autostart.label'), toggle(() => config.autostart, (c, v) => (c.autostart = v))),
    ),
    group(
      t('group.updates'),
      updateCheckRow(),
      field(t('update.auto'), toggle(() => config.updateCheck, (c, v) => (c.updateCheck = v)), t('update.autoHint')),
    ),
    group(t('group.backup'), backupRow()),
  ];
}

let backupNote = '';
function backupRow() {
  const row = el('div', 'actions');
  const box = field(t('backup.label'), row, backupNote || t('backup.hint'));
  const run = async (cmd, args, done) => {
    try {
      if (!(await invoke(cmd, args))) return; // geannuleerd
      backupNote = done;
    } catch (err) {
      backupNote = t('failed', errorText(err));
    }
    if (current?.kind === 'settings') {
      renderSettings();
      ready();
    }
  };
  const exp = el('button', 'btn');
  exp.textContent = t('backup.export');
  exp.addEventListener('click', () => run('export_config', { name: t('backup.fileName') }, t('backup.exported')));
  const imp = el('button', 'btn');
  imp.textContent = t('backup.import');
  imp.addEventListener('click', () => run('import_config', {}, t('backup.imported')));
  row.append(exp, imp);
  return box;
}

function showPage(id) {
  if (id === settingsPage) return;
  settingsPage = id;
  renderSettings();
}

function renderSettings() {
  const oldBody = panel.querySelector('.settings-body');
  const scroll = oldBody?.dataset.page === settingsPage ? oldBody.scrollTop : 0;
  const navFocus = Boolean(document.activeElement?.closest?.('.settings-nav'));
  // Na slepen met de pijltjes of openklappen blijft de focus op dezelfde widget.
  const focusRow = document.activeElement?.closest?.('.wrow');
  const rowFocus = focusRow && [focusRow.dataset.key, document.activeElement.classList[0]];
  const page = PAGES.find(([id]) => id === settingsPage) ?? PAGES[0];
  panel.className = 'settings';
  panel.replaceChildren();

  // Zijbalk: de onderdelen, met Afsluiten onderaan.
  const nav = el('nav', 'settings-nav', '<h1></h1>');
  nav.querySelector('h1').textContent = t('settings.title');
  for (const [id, icon, title] of PAGES) {
    const b = el('button', `nav-item${id === page[0] ? ' on' : ''}`, `${glyph[icon]}<span></span>`);
    b.dataset.page = id;
    b.querySelector('span').textContent = t(title);
    if (id === page[0]) b.setAttribute('aria-current', 'page');
    b.addEventListener('click', () => showPage(id));
    nav.append(b);
  }
  // Pijltjes omhoog/omlaag lopen door de onderdelen.
  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = PAGES.findIndex(([id]) => id === settingsPage);
    showPage(PAGES[(i + (e.key === 'ArrowDown' ? 1 : PAGES.length - 1)) % PAGES.length][0]);
  });
  const quit = el('button', 'nav-item quit', `${glyph.power}<span></span>`);
  quit.querySelector('span').textContent = t('settings.quit');
  quit.title = t('menu.quit');
  quit.addEventListener('click', () => invoke('quit'));
  nav.append(quit);

  const head = el('div', 'settings-head', '<h2></h2>');
  head.querySelector('h2').textContent = t(page[2]);
  const x = el('button', 'icon-btn', glyph.close);
  x.title = t('settings.close');
  x.addEventListener('click', close);
  head.append(x);

  const body = el('div', 'settings-body');
  body.dataset.page = page[0];
  body.addEventListener('scroll', () => body.classList.toggle('scrolled', body.scrollTop > 0));
  body.append(...page[3]());

  const main = el('div', 'settings-main');
  main.append(head, body);
  panel.append(nav, main);
  body.scrollTop = scroll;
  body.classList.toggle('scrolled', scroll > 0);
  if (navFocus) panel.querySelector('.nav-item.on')?.focus();
  if (rowFocus) panel.querySelector(`.wrow[data-key="${rowFocus[0]}"] .${rowFocus[1]}`)?.focus();
}

// --------------------------------------------------------------- kalender --

let calOffset = 0; // maanden vanaf nu
let selectedDay = startOfDay(Date.now());
let agenda = { events: [], errors: [], calendars: [] };

function eventRow(e, day, now) {
  const row = el('div', 'ev');
  const dot = el('i', 'cal-dot');
  dot.style.background = e.color;
  const when = el('span', 'ev-time');
  if (day == null) when.textContent = fmtWhen(e, now);
  else if (e.allDay || (e.start <= day && e.end >= addDays(day, 1))) when.textContent = t('cal.allDay');
  else when.textContent = `${e.start < day ? '…' : fmtTime(e.start)}–${e.end > addDays(day, 1) ? '…' : fmtTime(e.end)}`;
  const text = el('div', 'ev-text');
  const title = el('span', 'ev-title');
  title.textContent = e.title;
  text.append(title);
  if (e.location) {
    const loc = el('span', 'ev-loc');
    loc.textContent = e.location;
    text.append(loc);
  }
  row.title = [e.title, e.location, e.calendar].filter(Boolean).join(' · ');
  row.append(dot, when, text);
  return row;
}

function agendaList() {
  const box = el('div', 'ag-list');
  if (!agenda.calendars.length) {
    const link = el('button', 'link');
    link.textContent = t('cal.link');
    link.addEventListener('click', () => emit('open-settings', { page: 'calendars' }));
    const p = el('div', 'note');
    p.append(t('cal.none'), link);
    box.append(p);
    return box;
  }
  const now = Date.now();
  const today = startOfDay(now);
  const head = el('div', 'ag-head');
  head.textContent = selectedDay === today ? t('cal.today') : new Date(selectedDay).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  box.append(head);
  const dayEvents = eventsOnDay(agenda.events, selectedDay);
  if (dayEvents.length) dayEvents.forEach((e) => box.append(eventRow(e, selectedDay, now)));
  else {
    const none = el('div', 'note');
    none.textContent = t('cal.noEvents');
    box.append(none);
  }
  if (selectedDay === today) {
    const later = upcoming(agenda.events, now, 8, 12).filter((e) => e.start >= addDays(today, 1)).slice(0, 5);
    if (later.length) {
      const h = el('div', 'ag-head');
      h.textContent = t('cal.soon');
      box.append(h);
      later.forEach((e) => box.append(eventRow(e, null, now)));
    }
  }
  for (const err of agenda.errors) {
    const p = el('div', 'note warn');
    p.textContent = t('agenda.unreachableItem', err);
    box.append(p);
  }
  return box;
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}

/** Korte namen van maandag t/m zondag: "ma" in het Nederlands, "Mo" in het Engels. */
function weekdayLabels() {
  // 1 januari 2024 was een maandag.
  return Array.from({ length: 7 }, (_, i) => {
    const name = new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '');
    return language() === 'nl' ? name.slice(0, 2).toLowerCase() : name.slice(0, 2);
  });
}

function renderCalendar() {
  const today = new Date();
  const first = new Date(today.getFullYear(), today.getMonth() + calOffset, 1);
  panel.className = 'calendar';
  panel.replaceChildren();

  const head = el('div', 'cal-head');
  const title = el('strong');
  title.textContent = first.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  const nav = el('div');
  for (const [icon, label, step] of [['left', t('cal.prevMonth'), -1], ['right', t('cal.nextMonth'), 1]]) {
    const b = el('button', 'icon-btn', glyph[icon]);
    b.title = label;
    b.addEventListener('click', () => {
      calOffset += step;
      renderCalendar();
    });
    nav.append(b);
  }
  head.append(title, nav);

  const line = el('div', 'cal-today');
  line.textContent = today.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });

  const grid = el('div', 'cal-grid');
  for (const d of ['', ...weekdayLabels()]) {
    const s = el('span', 'dow');
    s.textContent = d;
    grid.append(s);
  }
  // Begin op de maandag van de week waarin de 1e valt; altijd 6 weken.
  const cursor = new Date(first);
  cursor.setDate(1 - ((first.getDay() + 6) % 7));
  for (let week = 0; week < 6; week++) {
    const wk = el('span', 'wk');
    wk.textContent = isoWeek(cursor);
    grid.append(wk);
    for (let day = 0; day < 7; day++) {
      const out = cursor.getMonth() !== first.getMonth();
      const isToday = cursor.toDateString() === today.toDateString();
      const dayStart = startOfDay(cursor.getTime());
      const s = el('button', `day${isToday ? ' today' : out ? ' out' : ''}${dayStart === selectedDay ? ' sel' : ''}`);
      s.textContent = cursor.getDate();
      const onDay = eventsOnDay(agenda.events, dayStart);
      if (onDay.length) {
        s.classList.add('has');
        s.style.setProperty('--c', onDay[0].color);
        s.title = onDay.map((e) => e.title).join('\n');
      }
      s.addEventListener('click', () => {
        selectedDay = dayStart;
        renderCalendar();
        ready();
      });
      grid.append(s);
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  const foot = el('div', 'cal-foot');
  const bell = el('button', 'btn', `${glyph.bell}<span></span>`);
  bell.querySelector('span').textContent = t('cal.notifications');
  bell.addEventListener('click', async () => {
    await close();
    invoke('send_keys', { name: 'notifications' });
  });
  foot.append(bell);

  panel.append(head, line, grid, agendaList(), foot);
}

// ---------------------------------------------------------- systeemvak --

let trayItems = [];
let trayEdit = false;
let shown = false; // staat het paneel nu open?

function renderTray() {
  panel.className = 'tray';
  panel.replaceChildren();
  const pinned = config.trayPinned ?? [];
  const items = trayEdit ? trayItems : trayItems.filter((i) => !pinned.includes(i.key));

  if (trayEdit) {
    const hint = el('div', 'note');
    hint.textContent = t('tray.editHint');
    panel.append(hint);
  }
  const grid = el('div', 'tray-grid');
  for (const item of items) {
    const b = el('button', pinned.includes(item.key) && trayEdit ? 'pinned' : '');
    b.title = item.tip;
    const img = el('img');
    img.alt = '';
    img.src = item.icon;
    b.append(img);
    const send = (right) => {
      const r = b.getBoundingClientRect();
      invoke('tray_click', { key: item.key, right, x: r.left + r.width / 2, y: r.top + r.height / 2 });
    };
    b.addEventListener('click', () => {
      if (!trayEdit) return send(false);
      save((c) => {
        const list = c.trayPinned ?? [];
        c.trayPinned = list.includes(item.key) ? list.filter((k) => k !== item.key) : [...list, item.key];
      });
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!trayEdit) send(true);
    });
    grid.append(b);
  }
  if (!items.length) {
    const none = el('div', 'note');
    none.textContent = trayItems.length ? t('tray.allPinned') : t('tray.none');
    panel.append(none);
  } else panel.append(grid);

  const foot = el('div', 'tray-foot');
  const toggle = el('button', 'link');
  toggle.textContent = trayEdit ? t('tray.done') : t('tray.choose');
  toggle.addEventListener('click', () => {
    trayEdit = !trayEdit;
    renderTray();
    ready();
  });
  foot.append(toggle);
  panel.append(foot);
}

listen('tray', (items) => {
  trayItems = items;
  if (shown && current?.kind === 'tray') {
    renderTray();
    ready();
  }
});
listen('popup:closed', () => {
  shown = false;
  trayEdit = false;
});

// ------------------------------------------------- snelle instellingen --

let quick = null; // { stats, bluetooth, layouts } uit quick_state

const launchAndClose = (target) => invoke('launch', { target }).then(close);

/** Regel: icoon, naam, waarde of bediening rechts. Met `onClick` klikbaar. */
function quickRow(icon, label, right, onClick) {
  const row = el(onClick ? 'button' : 'div', 'q-row', `<span class="q-ico">${icon}</span><span class="q-label"></span>`);
  row.querySelector('.q-label').textContent = label;
  if (typeof right === 'string') row.append(Object.assign(el('span', 'q-value'), { textContent: right }));
  else if (right) row.append(right);
  if (onClick) row.addEventListener('click', onClick);
  return row;
}

function renderQuick() {
  panel.className = 'quick';
  panel.replaceChildren();
  const { stats: s, bluetooth, layouts } = quick;
  const n = s.net;

  const netIcon = !n?.internet ? glyph.offline : n.wifi ? wifiGlyph(n.bars) : glyph.desktop;
  const netLabel = !n ? t('quick.offline') : n.wifi ? n.name || t('widget.wifi') : t('quick.wired');
  const arrow = el('span', 'q-value', glyph.right);
  const netRow = quickRow(netIcon, netLabel, n && !n.internet ? t('quick.noInternet') : arrow, () => launchAndClose('ms-availablenetworks:'));
  netRow.title = t('quick.networks');
  panel.append(netRow);

  if (bluetooth != null) {
    const sw = el('span', `toggle${bluetooth ? ' on' : ''}`);
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(bluetooth));
    panel.append(quickRow(glyph.bluetooth, 'Bluetooth', sw, () => {
      quick.bluetooth = !quick.bluetooth;
      invoke('set_bluetooth', { on: quick.bluetooth });
      renderQuick();
    }));
  }

  // Aanzetten kan alleen in Windows zelf: het meldingencentrum heeft de knop.
  const dndRow = quickRow(glyph.moon, t('quick.dnd'), s.dnd ? t('quick.on') : t('quick.off'), () => {
    invoke('send_keys', { name: 'notifications' });
    close();
  });
  dndRow.title = t('quick.dndHint');
  panel.append(dndRow);

  if (layouts.length > 1) {
    const seg = el('div', 'seg');
    for (const l of layouts) {
      const b = el('button', l.hkl === s.layout ? 'on' : '');
      b.textContent = l.short;
      b.title = l.name;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        close();
        invoke('set_layout', { hkl: l.hkl });
      });
      seg.append(b);
    }
    panel.append(quickRow(glyph.keyboard, t('quick.keyboard'), seg));
  }

  if (s.volume != null) {
    const box = el('div', 'slider q-volume');
    const mute = el('button', 'q-mute');
    const range = Object.assign(el('input'), { type: 'range', min: 0, max: 100, step: 1, value: Math.round(s.volume * 100) });
    const value = el('span', 'slider-value');
    const show = () => {
      const pct = Number(range.value);
      mute.innerHTML = s.muted || pct === 0 ? glyph.mute : pct < 40 ? glyph.volumeLow : glyph.volume;
      mute.title = s.muted ? t('quick.unmute') : t('quick.mute');
      value.textContent = s.muted ? t('volume.off') : `${pct}%`;
      range.style.setProperty('--fill', `${pct}%`);
    };
    range.addEventListener('input', () => {
      s.volume = range.value / 100;
      invoke('set_volume', { level: s.volume });
      show();
    });
    mute.addEventListener('click', () => {
      s.muted = !s.muted;
      invoke('set_mute', { muted: s.muted });
      show();
    });
    show();
    box.append(mute, range, value);
    panel.append(box);
  }

  if (s.battery != null) panel.append(quickRow(batteryGlyph(s.battery, s.charging), t('battery.tip', s.battery, s.charging)));

  const foot = el('div', 'tray-foot');
  const more = el('button', 'link');
  more.textContent = t('quick.windows');
  more.addEventListener('click', () => {
    close();
    invoke('send_keys', { name: 'quick' });
  });
  foot.append(more);
  panel.append(foot);
}

// ---------------------------------------------------------------- weer --

let wxCache = null; // { at, data } — hooguit eens per 10 minuten opnieuw ophalen

async function renderWeather() {
  panel.className = 'weather';
  const place = config.weather.place;
  if (!wxCache || Date.now() - wxCache.at > 10 * 60 * 1000 || wxCache.place !== place) {
    if (!wxCache || wxCache.place !== place) {
      panel.replaceChildren(el('div', 'note'));
      panel.firstChild.textContent = t('wx.fetching');
      ready();
    }
    try {
      wxCache = { at: Date.now(), place, data: await forecast(config.weather) };
    } catch {
      panel.replaceChildren(el('div', 'note'));
      panel.firstChild.textContent = t('wx.failed');
      return void ready();
    }
  }
  if (current?.kind !== 'weather') return;
  const { current: now, hourly, daily } = wxCache.data;
  const d = describe(now.weather_code, now.is_day);
  panel.replaceChildren();

  const head = el('div', 'wx-head');
  const name = el('strong');
  name.textContent = place;
  const time = el('span');
  time.textContent = t('wx.updated', new Date(wxCache.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }));
  head.append(name, time);

  const nowBox = el('div', 'wx-now', `<span class="big">${d.emoji}</span><span class="temp">${deg(now.temperature_2m)}</span><div class="what"><span></span><span class="wx-meta"></span></div>`);
  nowBox.querySelector('.what span').textContent = d.text;
  nowBox.querySelector('.wx-meta').textContent = t('wx.meta', deg(now.apparent_temperature), Math.round(now.wind_speed_10m), now.relative_humidity_2m);

  // De komende acht uur, vanaf het eerstvolgende hele uur.
  const hours = el('div', 'wx-hours');
  const from = hourly.time.findIndex((t) => new Date(t).getTime() > Date.now() - 30 * 60 * 1000);
  for (let i = Math.max(0, from); i < Math.min(hourly.time.length, from + 8); i++) {
    const h = describe(hourly.weather_code[i], hourly.is_day[i]);
    const rain = hourly.precipitation_probability[i];
    const cell = el('div', '', `<span class="h">${t('wx.hour', hourly.time[i].slice(11, 13))}</span><span class="e">${h.emoji}</span><span>${deg(hourly.temperature_2m[i])}</span><span class="r">${rain >= 20 ? `${rain}%` : '&nbsp;'}</span>`);
    cell.title = `${h.text}${rain ? `, ${t('wx.rainChance', rain)}` : ''}`;
    hours.append(cell);
  }

  const days = el('div', 'wx-days');
  daily.time.forEach((iso, i) => {
    const day = describe(daily.weather_code[i], true);
    const rain = daily.precipitation_probability_max[i];
    // Middag op die dag: alleen "2026-12-10" leest JavaScript als middernacht UTC, ten westen daarvan de dag ervoor.
    const label = i === 0 ? t('day.today') : i === 1 ? t('day.tomorrow') : new Date(`${iso}T12:00`).toLocaleDateString(locale(), { weekday: 'long' });
    const row = el('div', 'wx-day', `<span class="d"></span><span class="e">${day.emoji}</span><span class="r">${rain >= 20 ? `💧 ${rain}%` : ''}</span><span class="t">${deg(daily.temperature_2m_max[i])} <span>/ ${deg(daily.temperature_2m_min[i])}</span></span>`);
    row.querySelector('.d').textContent = label;
    row.title = day.text;
    days.append(row);
  });

  const sun = el('div', 'wx-sun');
  const clock = (iso) => iso.slice(11, 16);
  sun.textContent = t('wx.sun', clock(daily.sunrise[0]), clock(daily.sunset[0]));

  panel.append(head, nowBox, hours, days, sun);
  ready();
}

// -------------------------------------------------------------- updates --

let updateNote = '';
let updateBusy = false;
let checkNote = '';

/** Release-tekst (Markdown) als gewone tekst. */
const plainNotes = (text) =>
  text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

function renderUpdate() {
  panel.className = 'update';
  panel.replaceChildren();
  const u = pendingUpdate;
  const head = el('div', 'upd-head');
  const title = el('strong');
  title.textContent = u ? t('update.title', u.version) : t('update.none');
  const now = el('span');
  now.textContent = t('update.current', version);
  head.append(title, now);
  panel.append(head);
  if (!u) return;

  if (u.notes) {
    const notes = el('div', 'upd-notes');
    notes.textContent = plainNotes(u.notes);
    panel.append(notes);
  }
  const actions = el('div', 'actions');
  const go = el('button', 'btn primary');
  go.textContent = t('update.install');
  go.disabled = updateBusy;
  go.addEventListener('click', async () => {
    updateBusy = true;
    updateNote = t('update.downloading');
    renderUpdate();
    ready();
    try {
      await invoke('install_update');
      updateNote = t('update.started');
    } catch (err) {
      updateNote = t('failed', errorText(err));
      updateBusy = false;
    }
    if (current?.kind === 'update') {
      renderUpdate();
      ready();
    }
  });
  const page = el('button', 'btn');
  page.textContent = t('update.page');
  page.addEventListener('click', () => invoke('launch', { target: u.page }));
  actions.append(go, page);
  const note = el('div', 'note');
  note.textContent = updateNote;
  panel.append(actions, note);
}

/** De huidige versie met "Nu controleren" ernaast, en de uitkomst eronder. */
function updateCheckRow() {
  const row = el('div', 'actions');
  const check = el('button', 'btn');
  check.textContent = t('update.check');
  const box = field(`Dockey ${version}`, row, checkNote || (pendingUpdate ? t('update.found', pendingUpdate.version) : ''));
  const note = box.querySelector('.hint');
  check.addEventListener('click', async () => {
    note.textContent = t('update.checking');
    try {
      const result = await invoke('check_update');
      checkNote = result.update ? t('update.found', result.update.version) : t('update.latest', result.current);
    } catch (err) {
      checkNote = t('failed', errorText(err));
    }
    if (current?.kind === 'settings') {
      renderSettings();
      ready();
    }
  });
  row.append(check);
  if (pendingUpdate) {
    const show = el('button', 'btn primary');
    show.textContent = t('update.show');
    show.addEventListener('click', () => emit('open-update'));
    row.append(show);
  }
  return box;
}

listen('update', (update) => {
  pendingUpdate = update;
  if (current?.kind === 'update' || current?.kind === 'settings') {
    render();
    ready();
  }
});

// ------------------------------------------------------------------ start --

function render() {
  if (!current) return;
  if (current.kind === 'menu') renderMenu(current.payload);
  else if (current.kind === 'settings') renderSettings();
  else if (current.kind === 'calendar') renderCalendar();
  else if (current.kind === 'weather') return void renderWeather();
  else if (current.kind === 'tray') renderTray();
  else if (current.kind === 'update') renderUpdate();
  else if (current.kind === 'quick') renderQuick();
}

listen('popup:render', async (request) => {
  if (request.kind === 'calendar' && current?.kind !== 'calendar') calOffset = 0;
  if (request.kind === 'settings' && current?.kind !== 'settings') {
    placeNote = '';
    customNote = '';
    customForm = null;
    calNote = '';
    calForm = null;
  }
  // Openen op een bepaald onderdeel, bijv. "Agenda koppelen" in de kalender.
  const page = request.kind === 'settings' && request.payload?.page;
  if (page === 'calendars') expanded.add('agenda');
  if (page && PAGES.some(([id]) => id === (PAGE_ALIAS[page] ?? page))) settingsPage = PAGE_ALIAS[page] ?? page;
  if (request.kind === 'calendar' && current?.kind !== 'calendar') selectedDay = startOfDay(Date.now());
  current = request;
  shown = true;
  if (request.kind === 'tray') trayItems = await invoke('tray_icons');
  if (request.kind === 'quick') quick = await invoke('quick_state');
  document.documentElement.style.setProperty('--avail', `${request.maxHeight}px`);
  render();
  prepareEnter();
  if (request.kind !== 'weather') ready(); // het weerpaneel meldt zich zelf zodra het weer er is
});

listen('agenda', (data) => {
  agenda = data;
});
emit('agenda:request');

listen('config', (next) => {
  config = next;
  applyLook(next);
  if (current?.kind === 'settings') renderSettings();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
