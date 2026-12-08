// Tests voor de iCal-lezer (ui/ical.js). Draaien met: node --test tests/ical.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

// i18n.js leest bij het laden de taal van de browser; Node 20 kent geen navigator.
globalThis.navigator ??= { language: 'en' };
const { parseICal } = await import('../ui/ical.js');

// Vaste "nu", zodat het venster (een jaar terug, twee vooruit) niet met de tijd meeschuift.
const NOW = Date.UTC(2026, 11, 1);
const ical = (...lines) => ['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR'].join('\r\n');
const iso = (ts) => new Date(ts).toISOString();
const MIN = 60_000;
const DAY = 86_400_000;

test('DURATION in plaats van DTEND', (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const [meeting, trip] = parseICal(ical(
    'BEGIN:VEVENT', 'UID:a', 'SUMMARY:Overleg', 'DTSTART:20261209T100000Z', 'DURATION:PT1H30M', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b', 'SUMMARY:Reis', 'DTSTART;VALUE=DATE:20261210', 'DURATION:P3D', 'END:VEVENT',
  ));
  assert.equal(meeting.end - meeting.start, 90 * MIN);
  assert.equal(trip.allDay, true);
  assert.equal(trip.end - trip.start, 3 * DAY);
});

test('wekelijkse reeks over de wintertijd, met EXDATE en een verzette afspraak', (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const events = parseICal(ical(
    'BEGIN:VEVENT', 'UID:w', 'SUMMARY:Wekelijks',
    'DTSTART;TZID=Europe/Amsterdam:20261019T090000', 'DTEND;TZID=Europe/Amsterdam:20261019T100000',
    'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE;TZID=Europe/Amsterdam:20261026T090000', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:w', 'SUMMARY:Verzet', 'RECURRENCE-ID;TZID=Europe/Amsterdam:20261102T090000',
    'DTSTART;TZID=Europe/Amsterdam:20261102T140000', 'DTEND;TZID=Europe/Amsterdam:20261102T150000', 'END:VEVENT',
  ));
  // 09:00 in Amsterdam is 07:00 UTC in de zomertijd en 08:00 UTC daarna (vanaf 25 oktober).
  assert.deepEqual(events.map((e) => [e.title, iso(e.start)]), [
    ['Wekelijks', '2026-10-19T07:00:00.000Z'],
    ['Verzet', '2026-11-02T13:00:00.000Z'],
    ['Wekelijks', '2026-11-09T08:00:00.000Z'],
  ]);
  assert.ok(events.every((e) => e.end - e.start === 60 * MIN));
});
