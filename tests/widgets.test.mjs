// Tests voor de statuswidget (ui/widgets.js). Draaien met: node --test tests/widgets.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

// i18n.js leest bij het laden de taal van de browser; Node 20 kent geen navigator.
globalThis.navigator ??= { language: 'en' };
const { parseStatus, effectiveOrder } = await import('../ui/widgets.js');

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
