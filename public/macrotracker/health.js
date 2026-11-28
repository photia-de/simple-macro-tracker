import { t } from './i18n.js';
import { metrics } from './model.js';

const types = {
  HKQuantityTypeIdentifierDietaryEnergyConsumed: 'energy',
  HKQuantityTypeIdentifierDietaryFatTotal: 'fat',
  HKQuantityTypeIdentifierDietaryProtein: 'protein',
  HKQuantityTypeIdentifierDietaryCarbohydrates: 'carbs',
  HKQuantityTypeIdentifierDietarySugar: 'sugar',
};
const maxSize = 128 * 1024 * 1024;
const emptyValues = Object.fromEntries(metrics.map(({ key }) => [key, null]));

function converted(value, unit, key) {
  if (key === 'energy') return { kcal: value, kJ: value / 4.184, cal: value / 1000 }[unit];
  return { g: value, mg: value / 1000, kg: value * 1000, µg: value / 1000000 }[unit];
}

async function exportText(file) {
  if (file.size > maxSize) throw new Error(t('file_too_large'));
  if (!file.name.toLowerCase().endsWith('.zip')) return file.text();

  await import('./vendor/fflate.min.js');
  const { unzipSync, strFromU8 } = globalThis.fflate;
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => /(?:^|\/)export\.xml$/i.test(entry.name) && entry.originalSize <= maxSize,
  });
  const xml = Object.values(archive)[0];
  if (!xml) throw new Error(t('zip_missing_xml'));
  return strFromU8(xml);
}

export async function readHealth(file) {
  const xml = new DOMParser().parseFromString(await exportText(file), 'application/xml');
  if (xml.documentElement.localName !== 'HealthData' || xml.querySelector('parsererror')) {
    throw new Error(t('invalid_health_export'));
  }
  const days = new Map();
  for (const record of xml.documentElement.children) {
    if (record.localName !== 'Record') continue;
    const key = types[record.getAttribute('type')];
    if (!key || !/fatsecret/i.test(record.getAttribute('sourceName') ?? '')) continue;
    const date = record.getAttribute('startDate')?.slice(0, 10);
    const rawValue = record.getAttribute('value');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !rawValue?.trim()) continue;
    const value = converted(Number(rawValue), record.getAttribute('unit'), key);
    if (!Number.isFinite(value) || value < 0) continue;
    if (!days.has(date)) days.set(date, { ...emptyValues });
    const values = days.get(date);
    values[key] = (values[key] ?? 0) + value;
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, values }));
}
