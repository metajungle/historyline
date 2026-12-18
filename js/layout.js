import { MONTHS, daysInMonth, dateAt, formatYear, position } from './dates.js';
import { TYPES } from './types.js';
import { isPoint, itemRange } from './items.js';

const LANE_HEADER = 30;
const LANE_GAP = 14;
const TEXT_PAD = 10;
const ROW_GAP = 14;

/**
 * Give every item a row so that nothing in a lane overlaps, labels included.
 * `groups` is what groupItems returns. Types never share a row, so a mixed lane stays readable. Depends on the
 * scale but not on the scroll position, so panning never reshuffles rows.
 */
export function packLanes(groups, pxPerYear, labelWidth) {
  const boxes = new Map();
  let top = 0;

  const lanes = groups.map(({ key, label: laneLabel, items: members }) => {
    const laneTop = top;
    top += LANE_HEADER;
    for (const [type, { rowHeight }] of Object.entries(TYPES)) {
      const rowEnds = [];
      for (const item of members) {
        if (item.type !== type) continue;
        const range = itemRange(item);
        const x0 = range[0] * pxPerYear;
        const width = (range[1] - range[0]) * pxPerYear;
        const label = labelWidth(item);
        const inside = width >= label + TEXT_PAD * 2 + (isPoint(item) ? 14 : 0);
        // Dots are drawn centred, so they need a little room on either side.
        const right = x0 + Math.max(width, 8) + (inside ? 0 : label + TEXT_PAD);
        let row = rowEnds.findIndex((end) => end + ROW_GAP <= x0);
        if (row < 0) row = rowEnds.length;
        rowEnds[row] = right;
        boxes.set(item.id, { range, label, inside, top: top + row * rowHeight });
      }
      top += rowEnds.length * rowHeight;
    }
    top += LANE_GAP;
    return { key, label: laneLabel, top: laneTop, height: top - laneTop };
  });
  return { lanes, boxes, height: top };
}

// Axis ticks, coarsest-fitting unit first chosen by available pixels.

const MIN_LABEL_PX = 100;
const MIN_MINOR_PX = 7;

function chooseStep(pxPerYear) {
  if (pxPerYear / 365 >= MIN_LABEL_PX) return { unit: 'day', step: 1 };
  if (pxPerYear / 52 >= MIN_LABEL_PX) return { unit: 'day', step: 7, minor: { unit: 'day', step: 1 } };
  if (pxPerYear / 12 >= MIN_LABEL_PX) return { unit: 'month', step: 1, minor: { unit: 'day', step: 7 } };
  if (pxPerYear / 4 >= MIN_LABEL_PX) return { unit: 'month', step: 3, minor: { unit: 'month', step: 1 } };
  for (let power = 1; ; power *= 10) {
    for (const m of [1, 2, 5]) {
      const step = m * power;
      if (step * pxPerYear < MIN_LABEL_PX) continue;
      if (step === 1) return { unit: 'year', step, minor: { unit: 'month', step: 1 } };
      const minor = step === 2 ? 1 : m === 1 ? step / 10 : m === 2 ? step / 4 : step / 5;
      return { unit: 'year', step, minor: { unit: 'year', step: minor } };
    }
  }
}

function positions({ unit, step }, from, to) {
  const out = [];
  if (unit === 'year') {
    // Count in calendar years (…, 200 BC, 100 BC, AD 1, 100, 200, …) so that
    // BC ticks land on round numbers despite there being no year zero.
    for (let k = Math.floor((from - 1) / step); ; k++) {
      const n = k * step;
      const pos = n > 0 ? n : n + 1;
      if (pos > to) break;
      // With a step of 1, n = 0 and n = 1 are both AD 1.
      if (pos >= from && !(n === 0 && step === 1)) out.push(pos);
    }
    return out;
  }
  for (let y = Math.floor(from); y <= to; y++) {
    for (let m = 1; m <= 12; m += unit === 'month' ? step : 1) {
      if (position(y, m) > to) break;
      const last = unit === 'month' ? 1 : step === 7 ? 22 : daysInMonth(y, m);
      for (let d = 1; d <= last; d += unit === 'month' ? 1 : step) {
        const pos = position(y, m, d);
        if (pos >= from && pos <= to) out.push(pos);
      }
    }
  }
  return out;
}

function tickLabel(pos, unit) {
  const { year, month, day } = dateAt(pos);
  if (unit === 'year') return formatYear(year);
  const name = MONTHS[month - 1].slice(0, 3);
  return unit === 'month' ? `${name} ${formatYear(year)}` : `${day} ${name} ${formatYear(year)}`;
}

export function ticks(from, to, pxPerYear) {
  const choice = chooseStep(pxPerYear);
  const major = positions(choice, from, to).map((pos) => ({ pos, label: tickLabel(pos, choice.unit) }));
  let minor = [];
  if (choice.minor) {
    const unitPx = { year: 1, month: 1 / 12, day: 1 / 365 }[choice.minor.unit];
    if (choice.minor.step * unitPx * pxPerYear >= MIN_MINOR_PX) {
      const taken = new Set(major.map((t) => t.pos));
      minor = positions(choice.minor, from, to).filter((pos) => !taken.has(pos));
    }
  }
  return { major, minor };
}
