import { locale, t } from './i18n.js';

export const metrics = [
  { key: 'energy', label: t('energy'), unit: 'kcal', icon: 'flame', tone: 'amber' },
  { key: 'fat', label: t('fat'), unit: 'g', icon: 'droplet', tone: 'blue', kcalPerGram: 9 },
  { key: 'protein', label: t('protein'), unit: 'g', icon: 'beef', tone: 'violet', kcalPerGram: 4 },
  { key: 'carbs', label: t('carbs'), unit: 'g', icon: 'wheat', tone: 'green', kcalPerGram: 4 },
  { key: 'sugar', label: t('sugar'), unit: 'g', icon: 'candy', tone: 'rose', kcalPerGram: 4 },
];

const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
export const format = (value) => value == null ? '–' : number.format(value);
const parts = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()];
export const dateKey = (date = new Date()) => parts(date).map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
const parseDay = (key) => new Date(key + 'T12:00:00');
export function moveDay(key, offset) {
  const date = parseDay(key);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}
export function weekStart(key) {
  return moveDay(key, -((parseDay(key).getDay() + 6) % 7));
}
export const dateLabel = (key, options) => parseDay(key).toLocaleDateString(locale, options);
export const entryValue = (entry, key) => entry.values[key] == null ? null : entry.values[key] * entry.amount / 100;

export function indexDays({ entries, imports }) {
  const days = new Map();
  function dayFor(date) {
    if (!days.has(date)) days.set(date, { entries: [], actual: [], planned: [], imported: undefined });
    return days.get(date);
  }
  for (const entry of entries) {
    const day = dayFor(entry.date);
    day.entries.push(entry);
    if (entry.status === 'actual') day.actual.push(entry);
    if (entry.status === 'planned') day.planned.push(entry);
  }
  for (const imported of imports) {
    dayFor(imported.date).imported ??= imported;
  }
  return days;
}

export function metricTotal(entries, key, imported) {
  let value = null;
  let partial = false;
  for (const entry of entries) {
    const known = entryValue(entry, key);
    if (known == null) partial = true;
    else value = (value ?? 0) + known;
  }
  if (imported) {
    const known = imported.values[key];
    if (known == null) partial = true;
    else value = (value ?? 0) + known;
  }
  return { value, partial };
}

export function totals(entries, imported) {
  return Object.fromEntries(metrics.map(({ key }) => [key, metricTotal(entries, key, imported)]));
}
