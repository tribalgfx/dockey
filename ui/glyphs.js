// Kleine lijniconen (16×16). Kleur volgt de tekstkleur.
const svg = (body, extra = '') =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;
const solid = (body) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">${body}</svg>`;

export const glyph = {
  // Raster van 3×3 punten, zoals de knop "Toon apps" in Ubuntu en GNOME.
  start: `<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor">${[3.5, 10, 16.5]
    .flatMap((y) => [3.5, 10, 16.5].map((x) => `<circle cx="${x}" cy="${y}" r="2"/>`))
    .join('')}</svg>`,
  // Startknoppen per stijl (zie startGlyphs); bewust geen logo's van bedrijven of projecten.
  // Fluent: vier stippen in de accentkleur. Geen vier vierkantjes: dat is het
  // Windows-logo.
  startFluent: `<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor">${[[5, 5], [15, 5], [5, 15], [15, 15]]
    .map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="3.9"/>`)
    .join('')}</svg>`,
  // Cupertino: zelf een app-icoon, zoals de rest van de dock: een witte afgeronde
  // tegel met een raster gekleurde stippen. Vaste kleuren, dus op elk thema gelijk.
  startCupertino: `<svg viewBox="0 0 20 20" width="20" height="20"><rect x="1" y="1" width="18" height="18" rx="4.6" fill="#fbfbfd" stroke="rgba(0,0,0,.14)" stroke-width=".5"/>${[
    '#ff5a52', '#ff9d1c', '#ffd21f', '#34cc5a', '#2ec5e8', '#2f7dff', '#6a5cf0', '#b45cf0', '#ff3f7a',
  ]
    .map((c, i) => `<circle cx="${5.8 + (i % 3) * 4.2}" cy="${5.8 + Math.floor(i / 3) * 4.2}" r="1.75" fill="${c}"/>`)
    .join('')}</svg>`,
  // Adwaita: de werkbladaanwijzer van GNOME (een langwerpig pilletje en twee stipjes).
  startAdwaita: `<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><rect x="0.5" y="7.5" width="9" height="5" rx="2.5"/><circle cx="13.2" cy="10" r="2"/><circle cx="18" cy="10" r="2"/></svg>`,
  // Breeze: een ring met een stip, in de tekstkleur.
  startBreeze: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="7.5"/><circle cx="10" cy="10" r="2.5" fill="currentColor" stroke="none"/></svg>`,
  prev: solid('<path d="M4 3.5v9M12.5 3.6v8.8L5.8 8z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>'),
  next: solid('<path d="M12 3.5v9M3.5 3.6v8.8L10.2 8z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>'),
  play: solid('<path d="M4.5 2.8v10.4L13 8z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>'),
  pause: solid('<rect x="3.6" y="2.8" width="3.2" height="10.4" rx="1"/><rect x="9.2" y="2.8" width="3.2" height="10.4" rx="1"/>'),
  shuffle: svg('<path d="M2 4.5h2.2c1.4 0 2.2.7 3 2l1.6 3c.8 1.3 1.6 2 3 2H14M2 11.5h2.2c1 0 1.7-.4 2.3-1.1M9.5 5.6c.6-.7 1.3-1.1 2.3-1.1H14M12.3 2.8 14 4.5l-1.7 1.7M12.3 9.8 14 11.5l-1.7 1.7"/>'),
  repeat: svg('<path d="M3 7.5V6.3A1.8 1.8 0 0 1 4.8 4.5H13M11.3 2.8 13 4.5l-1.7 1.7M13 8.5v1.2a1.8 1.8 0 0 1-1.8 1.8H3M4.7 13.2 3 11.5l1.7-1.7"/>'),
  repeatOne: svg('<path d="M3 7.5V6.3A1.8 1.8 0 0 1 4.8 4.5H13M11.3 2.8 13 4.5l-1.7 1.7M13 8.5v1.2a1.8 1.8 0 0 1-1.8 1.8H3M4.7 13.2 3 11.5l1.7-1.7"/><path d="M7.4 6.9 8.3 6.4v3.4" stroke-width="1.2"/>'),
  volume: svg('<path d="M2.5 6.2h2.3L8 3.4v9.2L4.8 9.8H2.5z"/><path d="M10.6 5.8a3 3 0 0 1 0 4.4M12.4 4a5.5 5.5 0 0 1 0 8"/>'),
  volumeLow: svg('<path d="M2.5 6.2h2.3L8 3.4v9.2L4.8 9.8H2.5z"/><path d="M10.6 5.8a3 3 0 0 1 0 4.4"/>'),
  mute: svg('<path d="M2.5 6.2h2.3L8 3.4v9.2L4.8 9.8H2.5z"/><path d="M10.8 6l3 4M13.8 6l-3 4"/>'),
  down: svg('<path d="M8 3v9M4.5 8.8 8 12.3l3.5-3.5"/>'),
  up: svg('<path d="M8 13V4M4.5 7.2 8 3.7l3.5 3.5"/>'),
  gear: svg('<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>'),
  close: svg('<path d="M4 4l8 8M12 4l-8 8"/>'),
  pin: svg('<path d="M9.8 2.2 13.8 6.2 11.6 7 9.4 9.2 9.6 11.8 4.2 6.4 6.8 6.6 9 4.4z"/><path d="M6.8 9.2 2.8 13.2"/>'),
  check: svg('<path d="M3.4 8.4 6.5 11.4 12.6 5"/>'),
  plus: svg('<path d="M8 3.2v9.6M3.2 8h9.6"/>'),
  power: svg('<path d="M8 2.2v5.2"/><path d="M4.6 4.4a5 5 0 1 0 6.8 0"/>'),
  desktop: svg('<rect x="2" y="3" width="12" height="8" rx="1.5"/><path d="M6 13.5h4"/>'),
  chart: svg('<path d="M2.5 11.5 5.5 8l2.5 2 5-6"/>'),
  left: svg('<path d="M10 3.5 5.5 8l4.5 4.5"/>'),
  right: svg('<path d="M6 3.5 10.5 8 6 12.5"/>'),
  grip: solid('<circle cx="6" cy="4" r="1.2"/><circle cx="10" cy="4" r="1.2"/><circle cx="6" cy="8" r="1.2"/><circle cx="10" cy="8" r="1.2"/><circle cx="6" cy="12" r="1.2"/><circle cx="10" cy="12" r="1.2"/>'),
  notch: svg('<rect x="1.8" y="2.5" width="12.4" height="11" rx="2"/><path d="M5.5 2.5h5v1.3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1z"/>'),
  bell: svg('<path d="M4 11V7.4a4 4 0 0 1 8 0V11l1 1.3H3z"/><path d="M6.8 14h2.4"/>'),
  windows: svg('<rect x="2.5" y="3" width="8" height="6.5" rx="1.2"/><path d="M5.5 12.5h6.8a1.2 1.2 0 0 0 1.2-1.2V6"/>'),
  chevron: svg('<path d="M4 10l4-4 4 4"/>'),
  calendar: svg('<rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.8h11M5.5 2v3M10.5 2v3"/>'),
  // Zijbalk van de instellingen.
  palette: svg('<path d="M8 2.2a5.8 5.8 0 1 0 0 11.6c.8 0 1.2-.5 1.2-1.1 0-.7-.6-.9-.6-1.6 0-.6.5-1.1 1.2-1.1h1.5a2.5 2.5 0 0 0 2.5-2.5c0-2.9-2.6-5.3-5.8-5.3z"/><circle cx="5.1" cy="7.4" r=".85" fill="currentColor" stroke="none"/><circle cx="7.4" cy="5" r=".85" fill="currentColor" stroke="none"/><circle cx="10.4" cy="5.6" r=".85" fill="currentColor" stroke="none"/>'),
  dock: svg('<rect x="1.8" y="2.5" width="12.4" height="11" rx="2"/><path d="M5 10.6h6" stroke-width="2"/>'),
  widgets: svg('<rect x="2.2" y="2.2" width="4.8" height="4.8" rx="1.2"/><rect x="2.2" y="9" width="4.8" height="4.8" rx="1.2"/><rect x="9" y="9" width="4.8" height="4.8" rx="1.2"/><path d="M11.4 1.7 14.3 4.6 11.4 7.5 8.5 4.6z"/>'),
  code: svg('<path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/>'),
  bluetooth: svg('<path d="M4.5 5.2 11 10.8 7.9 13.6V2.4L11 5.2 4.5 10.8"/>'),
  moon: svg('<path d="M13 9.6A5.4 5.4 0 1 1 6.4 3a4.4 4.4 0 0 0 6.6 6.6z"/>'),
  keyboard: svg('<rect x="1.8" y="4" width="12.4" height="8" rx="1.6"/><path d="M4.4 6.6h.1M6.8 6.6h.1M9.2 6.6h.1M11.6 6.6h.1M5.2 9.4h5.6"/>'),
  // Wereldbol met streep: geen verbinding of geen internet.
  offline: svg('<circle cx="8" cy="8" r="5.6"/><path d="M2.4 8h11.2M8 2.4c-2.2 3-2.2 8.2 0 11.2M8 2.4c2.2 3 2.2 8.2 0 11.2M2.6 13.4 13.4 2.6"/>'),
};

/** Wifi-icoon: stip en drie bogen; hoeveel bogen vol zijn volgt het signaal (0–5 streepjes).
 *  Middelpunt op y=12, zodat het icoon even hoog staat als volume en accu. */
export function wifiGlyph(bars) {
  const lit = Math.round((bars * 3) / 5);
  const arcs = [3.4, 6.4, 9.4].map((r, i) => {
    const k = r * Math.SQRT1_2;
    return `<path d="M${(8 - k).toFixed(2)} ${(12 - k).toFixed(2)}A${r} ${r} 0 0 1 ${(8 + k).toFixed(2)} ${(12 - k).toFixed(2)}"${i < lit ? '' : ' opacity=".3"'}/>`;
  });
  return svg(`<circle cx="8" cy="12" r="1.1" fill="currentColor" stroke="none"/>${arcs.join('')}`);
}

/** Accu-icoon met gevuld niveau (0–100). */
export function batteryGlyph(percent, charging) {
  const w = Math.max(1, Math.round((percent / 100) * 8.6));
  return `<svg viewBox="0 0 18 16" width="18" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><rect x="1.2" y="4" width="13" height="8" rx="2.2"/><path d="M16 6.8v2.4" stroke-linecap="round"/><rect x="3.4" y="6.2" width="${w}" height="3.6" rx="1" fill="currentColor" stroke="none"/>${
    charging ? '<path d="M8.4 2.4 5.6 8.3h2.6l-.9 5.3 3.3-6.4H8z" fill="currentColor" stroke="var(--bg-solid)" stroke-width=".9"/>' : ''
  }</svg>`;
}
