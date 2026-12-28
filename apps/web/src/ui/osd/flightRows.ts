// The flight data readouts as rows of text: which fields show, in the player's units, and
// which are orange (a warning). The flat OSD (OsdFlightData.vue) and the VR readouts board
// (render/xrPanels.ts) both draw these, so they always agree.
import { inUnits, osdClock } from '@f-light/core/instruments';
import type { Controls } from '@f-light/core/input';
import type { OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import type { status as liveStatus } from '../live';

/** A number and its unit, which is drawn smaller and dimmer. */
export interface RowPart { text: string; unit?: string }

export interface FlightRow {
  label: string;
  parts: RowPart[];
  /** Orange: out of the field, battery or fuel low, the rotor outside its limits. */
  warn?: boolean;
  /** The flaps row: the flat OSD draws its gauge before the value. */
  flaps?: boolean;
}

type Status = typeof liveStatus;

export function flightRows(osd: OsdSettings, status: Status, controls: Controls): FlightRow[] {
  const f = osd.flightData, convert = inUnits(osd.units), rows: FlightRow[] = [];
  const add = (label: string, text: string, unit?: string, warn = false) => rows.push({ label, parts: [{ text, unit }], warn });
  if (f.height) { const h = convert.height(status.height); add(t.osd.fields.height, String(Math.round(h.value)), h.unit); }
  if (f.speed) { const s = convert.speed(status.speed); add(t.osd.fields.speed, s.value.toFixed(0), s.unit); }
  if (f.distance) { const d = convert.distance(status.distance); add(t.osd.fields.distance, d.value.toFixed(0), d.unit, status.outside); }
  if (f.throttle) add(t.osd.fields.throttle, (controls.throttle * 100).toFixed(0), '%');
  if (f.mode && status.assist) {
    const name = t.assists[status.assist].name;
    add(t.osd.fields.mode, status.assistBySwitch ? t.osd.bySwitch(name) : name);
  }
  // A battery's volts and charge, or an engine's fuel in its place.
  if (f.battery && status.volts) {
    rows.push({
      label: t.osd.fields.battery, warn: status.charge < 0.2,
      parts: [{ text: status.volts.toFixed(1), unit: 'V' }, { text: `· ${(status.charge * 100).toFixed(0)}`, unit: '%' }],
    });
  }
  if (f.battery && status.fuel >= 0) add(t.osd.fields.fuel, (status.fuel * 100).toFixed(0), '%', status.fuel < 0.2);
  if (f.current && status.volts) add(t.osd.fields.current, status.amps.toFixed(1), 'A');
  if (f.rpm && status.power) add(t.osd.fields.rpm, status.rpm.toFixed(0), t.osd.rpmUnit);
  if (f.timer) add(t.osd.fields.timer, osdClock(status.flyTime));
  if (status.rotorRpm) {
    add(t.osd.rotor, (status.rotorRpm * 100).toFixed(0), '%', status.rotorWarning === 'lowRpm' || status.rotorWarning === 'lowRpmHold' || status.rotorWarning === 'highRpm');
  }
  if (status.flapMax) rows.push({ label: t.osd.flaps, parts: [{ text: `${(status.flap * 180 / Math.PI).toFixed(0)}°` }], flaps: true });
  return rows;
}

/** Whether two lists of rows look the same. */
export const sameRows = (a: readonly FlightRow[], b: readonly FlightRow[]) => a.length === b.length && a.every((row, i) => {
  const other = b[i];
  return row.label === other.label && !row.warn === !other.warn && row.flaps === other.flaps && row.parts.length === other.parts.length
    && row.parts.every((part, k) => part.text === other.parts[k].text && part.unit === other.parts[k].unit);
});
