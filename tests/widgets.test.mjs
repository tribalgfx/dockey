// Tests voor de statuswidget (ui/widgets.js). Draaien met: node --test tests/widgets.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

// i18n.js leest bij het laden de taal van de browser; Node 20 kent geen navigator.
globalThis.navigator ??= { language: 'en' };
const { parseStatus, effectiveOrder, playingTrack, liveItems, pickLive } = await import('../ui/widgets.js');

const BASE = 'https://server.voorbeeld/status.json';
const status = (fields) => JSON.stringify({ status: 'ok', text: 'Alles in orde', ...fields });

// Een klik opent de link via Windows (ShellExecute): alleen http en https mogen erdoor,
// anders kan een statusserver een programma of bestand op deze pc laten starten.
test('link en icoon alleen als http of https', () => {
  for (const link of ['C:\\Windows\\System32\\calc.exe', 'file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'shell:startup', 'ms-settings:']) {
    assert.equal(parseStatus(status({ link, icon: link }), BASE).link, '', link);
    assert.equal(parseStatus(status({ link, icon: link }), BASE).icon, '', link);
  }
  // Een netwerkpad wordt een gewoon webadres (de browser opent het), nooit een pad naar een share.
  assert.equal(parseStatus(status({ link: '\\\\server\\share\\x.exe' }), BASE).link, 'https://server/share/x.exe');
  assert.equal(parseStatus(status({ link: 'https://dienst.voorbeeld/' }), BASE).link, 'https://dienst.voorbeeld/');
  // Relatief: ten opzichte van het adres van de widget.
  assert.equal(parseStatus(status({ link: '/details', icon: 'logo.png' }), BASE).link, 'https://server.voorbeeld/details');
  assert.equal(parseStatus(status({ icon: 'logo.png' }), BASE).icon, 'https://server.voorbeeld/logo.png');
});

test('ander formaat wordt geweigerd', () => {
  assert.throws(() => parseStatus('geen json', BASE));
  assert.throws(() => parseStatus(JSON.stringify({ status: 'misschien', text: 'x' }), BASE));
  assert.throws(() => parseStatus(JSON.stringify({ status: 'ok' }), BASE));
});

test('nieuwe widget in een gesleepte volgorde', () => {
  // Systeemvak naar het eind gesleept, nog zonder wifi: wifi komt vóór volume, niet achter het systeemvak.
  const widgetOrder = ['media', 'custom:a', 'agenda', 'system', 'network', 'weather', 'volume', 'battery', 'clock', 'tray'];
  const order = effectiveOrder({ widgetOrder, customWidgets: [{ id: 'a' }, { id: 'b' }] });
  assert.deepEqual(order, ['media', 'custom:a', 'custom:b', 'agenda', 'system', 'network', 'weather', 'quick', 'wifi', 'volume', 'battery', 'clock', 'tray']);
  // Zonder eigen volgorde: de standaardvolgorde.
  assert.deepEqual(effectiveOrder({ customWidgets: [] }), ['media', 'weather', 'system', 'network', 'tray', 'quick', 'wifi', 'volume', 'battery', 'agenda', 'clock']);
});

test('playingTrack: alleen een ander nummer geeft een andere sleutel', () => {
  const a = { title: 'A', artist: 'X', playing: true, position: 1 };
  assert.equal(playingTrack(a), playingTrack({ ...a, position: 9, art: 'data:' }));
  assert.notEqual(playingTrack(a), playingTrack({ ...a, title: 'B' }));
  assert.equal(playingTrack({ ...a, playing: false }), '');
  assert.equal(playingTrack(null), '');
});

const NOW = 1_800_000_000_000;
const liveConfig = { notch: true, notchWidgets: ['media', 'agenda', 'custom:s'], customWidgets: [{ id: 's', kind: 'status', name: 'Server' }] };
const liveState = (status, minutes) => ({
  media: { title: 'A', artist: 'X', playing: true },
  agenda: { events: [{ title: 'Dag', start: NOW, allDay: true }, { title: 'Tandarts', start: NOW + minutes * 60000 }] },
  alerts: { 'custom:s': { status, text: 'x' } },
});
const ids = (...args) => liveItems(...args, NOW).map((i) => i.id);

test('liveItems: storing, afspraak, muziek; alleen van widgets in de notch', () => {
  assert.deepEqual(ids(liveConfig, liveState('critical', 10)), ['custom:s', 'event', 'media']);
  assert.deepEqual(ids(liveConfig, liveState('ok', 11)), ['media']);
  assert.deepEqual(ids(liveConfig, liveState('ok', -1)), ['media']); // al een minuut bezig
  assert.deepEqual(ids({ ...liveConfig, notchWidgets: ['agenda'] }, liveState('critical', 5)), ['event']);
  assert.deepEqual(ids({ ...liveConfig, notchLive: false }, liveState('critical', 5)), []);
});

test('pickLive: nieuw gaat groot, daarna de belangrijkste blijvende regel', () => {
  const items = liveItems(liveConfig, liveState('warning', 5), NOW);
  const [alert, event, media] = items;
  const pick = (seen, current) => {
    const { item, big } = pickLive(items, new Map(seen.map((i) => [i.id, i.key])), current);
    return [item.id, big];
  };
  assert.deepEqual(pick([], null), ['custom:s', true]);
  assert.deepEqual(pick([alert], alert), ['custom:s', true]); // maakt zijn tijd vol
  assert.deepEqual(pick([alert], null), ['event', true]);
  assert.deepEqual(pick([media], media), ['custom:s', true]); // belangrijker onderbreekt
  assert.deepEqual(pick([alert, event, media], null), ['event', false]); // waarschuwing blijft niet staan
});
