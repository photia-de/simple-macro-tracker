import { language, locale, t } from './i18n.js';
import { dateKey, dateLabel, entryValue, format, indexDays, metrics, metricTotal, moveDay, totals, weekStart } from './model.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const content = document.querySelector('#dialog-content');
const notice = document.querySelector('#notice');
const dialogTools = document.querySelector('#dialog-tools');
const closeDialogButton = document.querySelector('#close-dialog');
const loginForm = document.querySelector('#login-form');
const iconSprite = document.body.dataset.iconSprite;
const isoToday = () => dateKey();
const sameFood = (a, b) => a.code || b.code
  ? Boolean(a.code && a.code === b.code)
  : a.name === b.name && (a.source ?? null) === (b.source ?? null);
function sourceBadge(food) {
  if (food.source === 'bls') return '<abbr class="food-source food-source-bls" title="Bundeslebensmittelschlüssel 4.0">BLS</abbr>';
  if (food.code) return '<abbr class="food-source food-source-off" title="Open Food Facts">OFF</abbr>';
  return '';
}

const restored = history.state?.macrotrackerLanguageChange;
if (restored) {
  const { macrotrackerLanguageChange, ...otherState } = history.state;
  history.replaceState(otherState, '');
}
const state = {
  view: restored ? 'settings' : 'diary',
  date: restored?.date ?? isoToday(),
  week: restored?.week ?? weekStart(isoToday()),
  weekUnit: restored?.weekUnit === 'g' ? 'g' : 'kcal',
  weekDay: restored?.weekDay ?? null,
  data: null,
  revision: null,
};
const decimalSeparator = new Intl.NumberFormat(locale).formatToParts(1.5).find(({ type }) => type === 'decimal').value;
const localAmount = (amount) => String(amount).replace('.', decimalSeparator);
const dayIndexes = new WeakMap();
const emptyDay = { entries: [], actual: [], planned: [], imported: undefined };
let dialogController;
let returnFromDialog;
let toastTimer;
let saving = false;

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const htmlText = (key) => escape(t(key));
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="${iconSprite}#${name}"></use></svg>`;
const btn = (label, action, symbol, options = {}) => {
  const { kind = '', id, compact = false } = options;
  return `<button class="${compact ? 'icon-button' : 'button'} ${kind}" type="button" data-action="${action}"${id == null ? '' : ` data-id="${escape(id)}"`}${compact ? ` aria-label="${escape(label)}" title="${escape(label)}"` : ''}>${symbol ? icon(symbol) : ''}${compact ? '' : escape(label)}</button>`;
};

async function api(action, body, signal) {
  const options = body == null ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MacroTracker': '1' }, body: JSON.stringify(body),
  };
  const response = await fetch(`./api.php?${action}`, { ...options, signal });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message || t('server_unreachable'));
    error.status = response.status;
    throw error;
  }
  return result;
}

function inform(message) {
  clearTimeout(toastTimer);
  notice.textContent = message;
  notice.hidden = false;
  toastTimer = setTimeout(() => { notice.hidden = true; }, 4200);
}

function loginScreen(message = '') {
  state.data = null;
  dialog.close();
  root.hidden = true;
  document.querySelector('.profile').hidden = true;
  document.querySelector('.nav').hidden = true;
  document.querySelector('#login').hidden = false;
  document.querySelector('#login-status').textContent = message;
}

async function load() {
  const { name, revision, data } = await api('action=state');
  Object.assign(state, { data, revision });
  document.querySelector('#profile-name').textContent = name;
  document.querySelector('.profile').hidden = false;
  document.querySelector('.nav').hidden = false;
  document.querySelector('#login').hidden = true;
  root.hidden = false;
  render();
}

async function login(secret) {
  await api('action=login', { secret });
  await load();
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button');
  if (button.disabled) return;
  const input = loginForm.elements.access;
  const value = input.value.trim();
  let secret = value;
  if (!/^[0-9a-f]{64}$/.test(value)) {
    try {
      secret = new URLSearchParams(new URL(value).hash.slice(1)).get('zugang');
    } catch {
      secret = null;
    }
  }
  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) {
    loginScreen(t('full_access_link'));
    input.focus();
    return;
  }
  button.disabled = true;
  document.querySelector('#login-status').textContent = t('signing_in');
  try {
    await login(secret);
    loginForm.reset();
  } catch (error) {
    loginScreen(error.message);
  } finally {
    button.disabled = false;
  }
});

async function save(edit, beforeRender) {
  if (saving) return false;
  saving = true;
  try {
    const next = structuredClone(state.data);
    edit(next);
    const { revision } = await api('action=state', { revision: state.revision, data: next });
    Object.assign(state, { data: next, revision });
    beforeRender?.();
    render();
    return true;
  } catch (error) {
    if (error.status === 401) loginScreen(error.message);
    else if (error.status === 409) {
      try { await load(); } catch (loadError) { inform(loadError.message); return false; }
      if (dialog.open) dialog.close();
      inform(t('changes_loaded'));
    } else inform(error.message);
    return false;
  } finally {
    saving = false;
  }
}

function heading(title, action = '') {
  return `<header class="page-head"><h1>${escape(title)}</h1>${action}</header>`;
}
function empty(symbol, title, summary) {
  return `<div class="empty"><div class="empty-icon">${icon(symbol)}</div><strong>${escape(title)}</strong><p>${escape(summary)}</p></div>`;
}
function dateBar(date, previous, following, value, fallback) {
  const shortDate = { day: '2-digit', month: '2-digit' };
  const compact = previous === 'previous-week'
    ? `${dateLabel(date, shortDate)}–${dateLabel(moveDay(date, 6), shortDate)}`
    : dateLabel(date, { ...shortDate, year: '2-digit' });
  return `<div class="date-bar panel"><div class="date-controls">
    ${btn(t('previous'), previous, 'chevron-left', { compact: true })}
    <label class="date-field">${icon('calendar-days')}<span class="date-long">${escape(value)}</span><span class="date-short" aria-hidden="true">${escape(compact)}</span><input type="date" aria-label="${htmlText('choose_date')}" id="date-input" value="${date}"></label>
    ${btn(t('next'), following, 'chevron-right', { compact: true })}
    </div>${btn(fallback, 'today')}</div>`;
}
function journalDays() {
  // Saves and reloads replace the journal object, so each index belongs to one snapshot.
  if (!dayIndexes.has(state.data)) dayIndexes.set(state.data, indexDays(state.data));
  return dayIndexes.get(state.data);
}
const diaryMetrics = metrics.filter(({ key }) => key !== 'sugar');
const macroMetrics = metrics.filter(({ key }) => ['fat', 'protein', 'carbs'].includes(key));
const macroPercent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });

function toCalories({ value, partial }, kcalPerGram) {
  return { value: value === null ? null : value * kcalPerGram, partial };
}

function formatMacroShare(value, total) {
  return value !== null && total?.value > 0 && !total.partial ? macroPercent.format(value / total.value) : '';
}

function foodSummary(item, compute, visibleMetrics = metrics) {
  const nutrients = visibleMetrics.map(({ key, label, unit, icon: symbol, tone }) => {
    const value = compute(item, key);
    return `<span class="food-nutrient" data-tone="${tone}" title="${escape(label)}">
      ${icon(symbol)}<span class="visually-hidden">${escape(label)}</span>
      <span>${format(value)}${value == null ? '' : ' ' + unit}</span>
    </span>`;
  }).join('');
  return `<span class="food-nutrients">${nutrients}</span>`;
}
function diary() {
  const { entries, actual, planned, imported } = journalDays().get(state.date) ?? emptyDay;
  const values = totals(actual, imported);
  const macroCalories = Object.fromEntries(macroMetrics.map(({ key, kcalPerGram }) => [key, toCalories(values[key], kcalPerGram)]));
  const macroCalorieTotal = sumNutrientValues(Object.values(macroCalories));
  const plannedValues = planned.length ? totals(planned) : null;
  const eatenEnergy = values.energy;
  const plannedEnergy = plannedValues?.energy;
  const combinedEnergy = eatenEnergy.value !== null || plannedEnergy?.value != null
    ? (eatenEnergy.value ?? 0) + (plannedEnergy?.value ?? 0)
    : null;
  const combinedEnergyPartial = eatenEnergy.partial || plannedEnergy?.partial;
  const date = dateLabel(state.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const cards = diaryMetrics.map(({ key, label, unit, icon: symbol, tone, kcalPerGram }) => {
    const { value, partial } = values[key];
    const minimum = partial && value != null ? '≥ ' : '';
    const macroEnergy = macroCalories[key]?.value ?? null;
    const share = formatMacroShare(macroEnergy, macroCalorieTotal);
    return `<div class="metric panel" data-metric="${key}" data-tone="${tone}">
      <div class="metric-heading"><div class="metric-icon">${icon(symbol)}</div><p class="metric-label">${escape(label)}</p></div>
      <p class="metric-value">${minimum}${format(value)}&nbsp;<span class="unit">${unit}</span></p>
      ${kcalPerGram != null ? `<p class="metric-label metric-kcal">${minimum}${format(macroEnergy)}&nbsp;kcal</p>` : ''}
      ${share ? `<p class="metric-label">${share}</p>` : ''}
      ${plannedValues ? `<p class="metric-label metric-detail">${htmlText('planned')} ${format(plannedValues[key].value)}&nbsp;${unit}</p>` : ''}
      ${key === 'energy' && plannedEnergy ? `<p class="metric-label metric-detail">${htmlText('total_with_planned')} ${combinedEnergyPartial && combinedEnergy !== null ? '≥ ' : ''}${format(combinedEnergy)}${combinedEnergy === null ? '' : '&nbsp;' + unit}</p>` : ''}</div>`;
  }).join('');
  const rows = entries.map((entry) => `<div class="row">
    <button class="row-select" type="button" data-action="edit" data-id="${escape(entry.id)}" title="${htmlText('edit_entry')}">
      <strong>${escape(entry.name)}</strong>
      <span class="row-detail">${format(entry.amount)} ${entry.unit} ${entry.status === 'planned' ? `<span class="badge">${htmlText('planned')}</span>` : ''}</span>
      ${foodSummary(entry, entryValue, diaryMetrics)}
    </button>
    ${entry.status === 'planned' ? `<div class="actions">${btn(t('confirm_eaten'), 'confirm', 'check', { id: entry.id, compact: true })}</div>` : ''}
    </div>`).join('');
  const importRow = imported ? `<div class="row"><div><strong>Apple Health · FatSecret</strong>${foodSummary(imported, (row, key) => row.values[key])}</div>
    ${btn(t('remove_imported_day'), 'remove-import', 'trash-2', { compact: true })}</div>` : '';
  return heading(t('diary'), btn(t('add'), 'add', 'plus', { kind: 'primary' })) +
    dateBar(state.date, 'previous-day', 'next-day', date, t('today')) +
    `<section aria-labelledby="totals-label"><h2 id="totals-label">${htmlText('daily_total')}</h2><div class="metric-grid">${cards}</div></section>
    <section class="panel"><header class="panel-head"><h2>${htmlText('entries')}</h2><div class="actions">${btn(t('scan'), 'scan', 'scan-line')}${btn(t('manual'), 'manual', 'pencil')}</div></header>
    ${rows || importRow ? `<div class="list">${rows}${importRow}</div>` : empty('utensils', t('no_entries'), t('no_entries_hint'))}</section>`;
}

function sumNutrientValues(values) {
  let value = null;
  let partial = false;
  for (const result of values) {
    if (result.value !== null) value = (value ?? 0) + result.value;
    partial ||= result.partial;
  }
  return { value, partial };
}

function weekValuesTable(unit, actual, planned = null) {
  const actualTotal = unit === 'kcal' ? sumNutrientValues(actual) : null;
  const plannedTotal = unit === 'kcal' && planned ? sumNutrientValues(planned) : null;
  const cell = ({ value, partial }, total = null) => {
    if (value === null) return format(value);
    const share = formatMacroShare(value, total);
    return `${partial ? '≥ ' : ''}${format(value)}&nbsp;${unit}${share ? ` <span class="week-share">${share}</span>` : ''}`;
  };
  const row = (label, eaten, plan) => `<tr><th scope="row">${label}</th><td>${eaten}</td>${plan === null ? '' : `<td>${plan}</td>`}</tr>`;
  const rows = macroMetrics.map(({ label }, index) => row(
    escape(label), cell(actual[index], actualTotal), planned ? cell(planned[index], plannedTotal) : null,
  )).join('');
  const footer = actualTotal
    ? `<tfoot>${row(htmlText('macro_total'), cell(actualTotal), plannedTotal ? cell(plannedTotal) : null)}</tfoot>`
    : '';
  return `<table class="week-table"><thead><tr><th scope="col">${htmlText('nutrient')}</th>
    <th scope="col">${htmlText('eaten_or_imported')}</th>${planned ? `<th scope="col">${htmlText('planned')}</th>` : ''}</tr></thead>
    <tbody>${rows}</tbody>${footer}</table>`;
}

function weekScale(peak, unit) {
  if (unit === 'kcal') {
    const kcalStep = 1000;
    const maxIntervals = 8;
    const step = kcalStep * Math.max(1, Math.ceil(peak / (kcalStep * maxIntervals)));
    return { step, intervals: Math.max(1, Math.ceil(peak / step)) };
  }
  const intervals = 4;
  const roughStep = Math.max(0.1, peak / intervals);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= roughStep) * magnitude;
  return { step, intervals };
}

function week() {
  const { week: start, weekUnit: unit, weekDay } = state;
  const index = journalDays();
  const nutrientValues = (entries, imported) => macroMetrics.map(({ key, kcalPerGram }) => {
    const total = metricTotal(entries, key, imported);
    return unit === 'kcal' ? toCalories(total, kcalPerGram) : total;
  });
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = moveDay(start, offset);
    const { actual, planned, imported } = index.get(date) ?? emptyDay;
    return {
      date,
      actual: nutrientValues(actual, imported),
      planned: planned.length ? nutrientValues(planned) : null,
      logged: actual.length > 0 || imported != null,
    };
  });
  const hasPlanned = days.some(({ planned }) => planned !== null);
  const peak = Math.max(0, ...days.flatMap(({ actual, planned }) => [actual, planned ?? []].map((values) => sumNutrientValues(values).value ?? 0)));
  const { step, intervals } = weekScale(peak, unit);
  const max = step * intervals;
  const ticks = Array.from({ length: intervals + 1 }, (_, offset) => `<span>${format((intervals - offset) * step)}</span>`).join('');
  const stack = (values, x, width) => {
    let top = 160;
    return values.map(({ value }, offset) => {
      if (!(value > 0)) return '';
      const height = value * 160 / max;
      top = Math.max(0, top - height);
      return `<rect data-tone="${macroMetrics[offset].tone}" x="${x}" y="${top}" width="${width}" height="${height}"></rect>`;
    }).join('');
  };
  const dateOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
  const bars = days.map(({ date, actual, planned }) => `<button class="week-day" type="button" data-action="week-day" data-id="${date}"
    aria-pressed="${date === weekDay}" aria-controls="week-day-detail" aria-label="${escape(dateLabel(date, dateOptions))}">
    <svg class="week-bars" viewBox="0 0 36 160" preserveAspectRatio="none" aria-hidden="true">
      ${stack(actual, hasPlanned ? 3 : 7, hasPlanned ? 17 : 22)}
      ${planned ? `<g class="week-planned-bars">${stack(planned, 23, 10)}</g>` : ''}
    </svg><span>${escape(dateLabel(date, { weekday: 'short' }))}</span>
  </button>`).join('');
  const logged = days.filter((day) => day.logged);
  const average = macroMetrics.map((_, offset) => {
    const { value, partial } = sumNutrientValues(logged.map(({ actual }) => actual[offset]));
    return { value: value === null ? null : value / logged.length, partial };
  });
  const shortDate = { day: 'numeric', month: 'short' };
  const weekLabel = `${dateLabel(start, shortDate)} – ${dateLabel(days.at(-1).date, { ...shortDate, year: 'numeric' })}`;
  const selected = days.find(({ date }) => date === weekDay);
  return heading(t('weekly_overview')) + dateBar(start, 'previous-week', 'next-week', weekLabel, t('this_week')) +
    `<section class="panel"><header class="panel-head"><h2>${htmlText('macronutrients')}</h2>
    <div class="actions" role="group" aria-label="${htmlText('unit')}">
      ${['kcal', 'g'].map((choice) => `<button class="button${unit === choice ? ' active' : ''}" type="button" data-action="week-unit" data-id="${choice}" aria-pressed="${unit === choice}">${choice}</button>`).join('')}
    </div></header><div class="chart-wrap">
      <div class="week-plot"><div class="week-axis" aria-hidden="true">${ticks}</div>
        <div class="week-columns"><div class="week-grid-lines" aria-hidden="true">${'<span></span>'.repeat(intervals + 1)}</div>${bars}</div>
      </div>
      <div class="week-legend">
        ${macroMetrics.map(({ label, tone }) => `<span data-tone="${tone}">${escape(label)}</span>`).join('')}
        ${hasPlanned ? `<span class="week-planned-key">${htmlText('planned_bar_key')}</span>` : ''}
      </div>
      <div id="week-day-detail" aria-live="polite">${selected ? `<section class="week-summary">
        <h3>${escape(dateLabel(selected.date, dateOptions))}</h3>
        ${weekValuesTable(unit, selected.actual, selected.planned)}</section>` : ''}</div>
      <section class="week-summary" aria-labelledby="week-average-title"><h3 id="week-average-title">${htmlText('weekly_average')}</h3>
        <p class="hint">${logged.length ? escape(t('weekly_logged_days', { count: logged.length })) : htmlText('weekly_no_logged_days')}</p>
        ${logged.length ? weekValuesTable(unit, average) : ''}
      </section>
    </div></section>`;
}

const isOwnFood = (food) => !food.code && !food.source;

function savedFoodRows(foods, own) {
  return `<div class="list">${foods.map((item) => `<div class="row">
    <button class="row-select" type="button" data-action="reuse" data-id="${escape(item.id)}" title="${htmlText('add_to_day')}">
      <strong>${escape(item.name)}</strong><span class="row-detail">${htmlText('amount')} ${format(item.amount)} ${item.unit}</span>
    </button><div class="actions">
    ${own ? `<button class="button" type="button" data-action="edit-own-food" data-id="${escape(item.id)}" aria-label="${htmlText('edit_food')} – ${escape(item.name)}">${htmlText('edit')}</button>` : ''}
    ${own ? btn(t('delete_food'), 'delete-own-food', 'trash-2', { id: item.id, compact: true })
      : btn(t('remove_favorite'), 'unfavorite', 'trash-2', { id: item.id, compact: true })}
    </div></div>`).join('')}</div>`;
}

function favorites() {
  const own = state.data.favorites.filter(isOwnFood);
  const other = state.data.favorites.filter((item) => !isOwnFood(item));
  return heading(t('favorites'), btn(t('search_food'), 'add', 'search', { kind: 'primary' })) +
    `<div class="favorite-sections">
      <section class="panel" aria-labelledby="own-food-title"><header class="panel-head">
        <h2 id="own-food-title">${htmlText('own_foods')}</h2>${btn(t('new_own_food'), 'new-own-food', 'plus')}
      </header>${own.length ? savedFoodRows(own, true) : empty('utensils', t('no_own_foods'), t('no_own_foods_hint'))}</section>
      <section class="panel" aria-labelledby="other-favorites-title"><header class="panel-head"><h2 id="other-favorites-title">${htmlText('other_favorites')}</h2></header>
      ${other.length ? savedFoodRows(other, false) : empty('star', t('no_other_favorites'), t('no_other_favorites_hint'))}</section>
    </div>`;
}

function syncThemeColor() {
  const canvas = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
  document.querySelector('meta[name="theme-color"]').content = canvas;
}

function settingsView() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return heading(t('settings')) + `
    <section class="panel appearance">
      <h2>${htmlText('appearance')}</h2>
      <label class="language-select">${htmlText('language')}
        <select id="app-language">
          <option value="">${htmlText('browser_language')}</option>
          ${Object.entries(language.choices).map(([code, name]) =>
            `<option value="${escape(code)}"${language.preference === code ? ' selected' : ''} lang="${escape(code)}">${escape(name)}</option>`).join('')}
        </select>
      </label>
      <label class="appearance-switch">${htmlText('dark_theme')} <input type="checkbox" role="switch" id="dark-theme"${dark ? ' checked' : ''}></label>
    </section>
    <div class="cards">
    <section class="panel data-card"><div class="metric-icon">${icon('upload')}</div><h2>${htmlText('import_health')}</h2>
    <p>${htmlText('import_health_hint')}</p>${btn(t('start_import'), 'import', 'upload')}</section>
    <section class="panel data-card"><div class="metric-icon">${icon('download')}</div><h2>${htmlText('export_csv')}</h2>
    <p>${htmlText('export_csv_hint')}</p>${btn(t('download_csv'), 'export', 'download')}</section>
    </div>
    <p class="hint app-version">${escape(t('app_version', { version: document.body.dataset.appVersion }))}</p>`;
}

function render() {
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  root.innerHTML = ({ diary, week, favorites, settings: settingsView })[state.view]();
  root.querySelector('#dark-theme')?.addEventListener('change', (event) => {
    const theme = event.target.checked ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    syncThemeColor();
    try {
      localStorage.setItem('macrotracker.theme', theme);
    } catch {
      inform(t('theme_not_saved'));
    }
  });
  root.querySelector('#app-language')?.addEventListener('change', ({ target }) => {
    const choice = target.value;
    const path = new URL('./', location.href).pathname;
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${language.cookie}=${encodeURIComponent(choice)}; Max-Age=${choice ? 31536000 : 0}; Path=${path}; SameSite=Strict${secure}`;
    const { date, week, weekUnit, weekDay } = state;
    history.replaceState({ ...history.state, macrotrackerLanguageChange: { date, week, weekUnit, weekDay } }, '');
    location.reload();
  });
  root.querySelector('#date-input')?.addEventListener('change', (event) => {
    const date = event.target.value;
    if (!date) return;
    if (state.view === 'week') state.week = weekStart(date);
    else state.date = date;
    render();
  });
}

function fitDialogToViewport() {
  if (!dialog.open) return;
  const viewport = window.visualViewport;
  const keyboardOpen = viewport && viewport.scale === 1 && document.documentElement.clientHeight - viewport.height > 100;
  dialog.toggleAttribute('data-keyboard', Boolean(keyboardOpen));
  if (keyboardOpen) {
    dialog.style.setProperty('--dialog-top', viewport.offsetTop + 'px');
    dialog.style.setProperty('--dialog-height', viewport.height + 'px');
  }
}
window.visualViewport?.addEventListener('resize', fitDialogToViewport);
window.visualViewport?.addEventListener('scroll', fitDialogToViewport);

function showDialog(title, markup, onCancel = null) {
  dialogController?.abort();
  dialogController = new AbortController();
  document.querySelector('#dialog-title').textContent = title;
  returnFromDialog = onCancel;
  closeDialogButton.setAttribute('aria-label', onCancel ? t('cancel') : t('close'));
  dialogTools.replaceChildren();
  content.innerHTML = markup;
  content.scrollTop = 0;
  if (!dialog.open) dialog.showModal();
  fitDialogToViewport();
  return dialogController.signal;
}
closeDialogButton.onclick = () => {
  if (returnFromDialog) returnFromDialog();
  else dialog.close();
};
dialog.addEventListener('cancel', (event) => {
  if (!returnFromDialog) return;
  event.preventDefault();
  returnFromDialog();
});
dialog.addEventListener('close', () => {
  if (!dialog.open) {
    returnFromDialog = null;
    dialogController?.abort();
  }
});

function rememberFood(data, food) {
  const { name, code, source, unit, values, amount } = food;
  const previous = (data.recent ?? []).filter((item) => !sameFood(item, food));
  data.recent = [{ name, code, source, unit, values, amount }, ...previous].slice(0, 20);
}

function hasNutrition(food) {
  const values = metrics.map(({ key }) => food.values?.[key]);
  return values.some((value) => value > 0) || values.every((value) => value === 0);
}

function lastAmount(food) {
  const matches = (item) => item.unit === food.unit && sameFood(item, food);
  return state.data.amounts?.find(matches)?.amount ?? state.data.entries.findLast(matches)?.amount;
}

function parseAmount(value) {
  const normalized = value.trim().replace(decimalSeparator, '.').replace(',', '.');
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const amount = Number(normalized);
  return amount >= 0.01 && amount <= 100000 ? amount : null;
}

function nutritionFields(food) {
  return `<fieldset><legend>${htmlText('nutrition_per_100')} <span id="base-unit">${food.unit ?? 'g'}</span></legend><div class="fields">
    ${metrics.map(({ key, label, unit }) => `<label>${escape(label)} (${unit})<input name="${key}" type="number" inputmode="decimal" min="0" max="1000000" step="any" value="${food.values?.[key] ?? ''}"></label>`).join('')}
  </div></fieldset>`;
}

function nutritionInput(fields) {
  return Object.fromEntries(metrics.map(({ key }) => [key, fields.get(key) === '' ? null : Number(fields.get(key))]));
}

function saveButton(formId, symbol = 'check', label = t('save')) {
  return `<button class="icon-button primary" type="submit" form="${formId}" aria-label="${escape(label)}" title="${escape(label)}">${icon(symbol)}</button>`;
}

function ownFoodEditor(food = null) {
  const base = food ?? {};
  const signal = showDialog(food ? t('edit_own_food') : t('create_own_food'), `
    <form class="form" id="own-food-form">
      <label>${htmlText('food')}<input name="name" maxlength="160" required value="${escape(base.name)}"></label>
      <label>${htmlText('unit')}<select name="unit"><option value="g">g</option><option value="ml"${base.unit === 'ml' ? ' selected' : ''}>ml</option></select></label>
      ${nutritionFields(base)}
    </form>`);
  dialogTools.innerHTML = saveButton('own-food-form');
  const form = content.querySelector('form');
  const baseUnit = form.querySelector('#base-unit');
  form.elements.unit.addEventListener('change', () => { baseUnit.textContent = form.elements.unit.value; }, { signal });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const name = fields.get('name').trim();
    if (!name) {
      inform(t('food_name_required'));
      return;
    }
    const key = name.toLocaleLowerCase('de-DE');
    if (state.data.favorites.some((item) => isOwnFood(item) && item.id !== food?.id && item.name.toLocaleLowerCase('de-DE') === key)) {
      inform(t('own_food_exists'));
      return;
    }
    const unit = fields.get('unit');
    const item = {
      id: food?.id ?? crypto.randomUUID(),
      name, code: null, source: null, unit,
      values: nutritionInput(fields),
      amount: food?.unit === unit ? food.amount : 100,
    };
    const button = dialogTools.querySelector('[type=submit]');
    button.disabled = true;
    const ok = await save((next) => {
      if (food) {
        next.favorites = next.favorites.map((saved) => saved.id === food.id ? item : saved);
        next.recent = (next.recent ?? []).map((recent) => {
          if (!sameFood(recent, food)) return recent;
          return { name, code: null, source: null, unit, values: item.values, amount: recent.unit === unit ? recent.amount : item.amount };
        });
      } else {
        next.favorites.push(item);
      }
    });
    button.disabled = false;
    if (ok && !signal.aborted) {
      dialog.close();
      inform(t('food_saved'));
    }
  }, { signal });
}

function foodEditor(product = {}, entry = null, { returnTab = 'recent', onCancel, keepView = false } = {}) {
  const cancel = keepView ? null : (onCancel ?? (() => searchDialog('', returnTab)));
  const id = entry?.id;
  const base = entry ?? product;
  const favorite = state.data.favorites.find((item) => sameFood(item, base));
  const date = entry?.date ?? state.date;
  const readOnly = !entry && product.values != null;
  const badge = sourceBadge(base);
  const amount = entry?.amount ?? lastAmount(base) ?? product.amount ?? favorite?.amount ?? 100;
  const signal = showDialog(entry ? t('edit_entry') : t('add_food'), `
    <form class="form" id="food-form">
    <label>${htmlText('date')}<input name="date" type="date" required value="${date}"></label>
    ${badge || base.detail ? `<p class="hint">${badge} ${escape(base.detail)}</p>` : ''}
    <label>${htmlText('food')}<input name="name" maxlength="160" required value="${escape(base.name)}"></label>
    <div class="fields"><label>${htmlText('amount')}<input name="amount" type="text" inputmode="decimal" maxlength="16" required value="${localAmount(amount)}"></label>
    ${readOnly ? `<p class="food-unit">${htmlText('unit')} <strong>${base.unit}</strong></p>` : `<label>${htmlText('unit')}<select name="unit"><option value="g">g</option><option value="ml"${base.unit === 'ml' ? ' selected' : ''}>ml</option></select></label>`}</div>
    ${readOnly ? '' : nutritionFields(base)}
    ${entry ? '' : `<table class="nutrition-table">
      <caption>${htmlText('nutrition_for_amount')}</caption><tbody>
      ${metrics.map(({ label }) => `<tr><th scope="row">${escape(label)}</th><td>–</td></tr>`).join('')}
      </tbody></table>`}
    <label class="checkbox"><input name="planned" type="checkbox"${(entry ? entry.status === 'planned' : date > isoToday()) ? ' checked' : ''}> ${htmlText('planned')}</label>
    <label class="checkbox"><input name="favorite" type="checkbox"${favorite ? ' checked' : ''}> ${htmlText('save_favorite')}</label>
    </form>`, entry ? null : cancel);
  dialogTools.innerHTML = `${entry ? btn(t('delete_entry'), 'delete', 'trash-2', { id, kind: 'danger', compact: true }) : ''}
    ${entry ? saveButton('food-form') : saveButton('food-form', 'plus', t('add'))}`;
  const form = content.querySelector('form');
  const amountInput = form.elements.amount;
  const selectAmount = () => amountInput.select();
  amountInput.addEventListener('focus', selectAmount, { signal });
  amountInput.addEventListener('click', selectAmount, { signal });
  const baseUnit = content.querySelector('#base-unit');
  if (!entry && !readOnly) {
    const suggestAmount = () => {
      if (amountInput.dataset.edited) return;
      const suggestion = lastAmount({ name: form.elements.name.value.trim(), unit: form.elements.unit.value }) ?? amount;
      amountInput.value = localAmount(suggestion);
      if (document.activeElement === amountInput) selectAmount();
    };
    amountInput.addEventListener('input', () => { amountInput.dataset.edited = 'true'; }, { signal });
    form.elements.name.addEventListener('change', suggestAmount, { signal });
    form.elements.unit.addEventListener('change', suggestAmount, { signal });
  }
  if (!entry) {
    form.elements.date.addEventListener('change', () => {
      if (!form.elements.planned.dataset.changed) {
        form.elements.planned.checked = form.elements.date.value > isoToday();
      }
    }, { signal });
    form.elements.planned.addEventListener('change', () => { form.elements.planned.dataset.changed = 'true'; }, { signal });
  }
  form.elements.unit?.addEventListener('change', () => { baseUnit.textContent = form.elements.unit.value; }, { signal });
  if (!entry) {
    const table = form.querySelector('.nutrition-table');
    const cells = table.querySelectorAll('td');
    const updateNutrition = () => {
      const quantity = parseAmount(amountInput.value);
      const foodUnit = readOnly ? base.unit : form.elements.unit.value;
      table.caption.textContent = quantity === null
        ? t('nutrition_for_amount')
        : t('nutrition_for_quantity', { amount: localAmount(quantity), unit: foodUnit });
      const portion = { amount: quantity, values: readOnly ? base.values : nutritionInput(new FormData(form)) };
      metrics.forEach(({ key, unit }, index) => {
        const valid = quantity !== null && (readOnly || form.elements[key].validity.valid);
        const value = valid ? entryValue(portion, key) : null;
        cells[index].textContent = `${format(value)}${value === null ? '' : ' ' + unit}`;
      });
    };
    updateNutrition();
    form.addEventListener('input', ({ target }) => {
      if (target === amountInput || target.type === 'number') updateNutrition();
    }, { signal });
    if (!readOnly) form.addEventListener('change', updateNutrition, { signal });
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const quantity = parseAmount(fields.get('amount'));
    if (quantity === null) {
      inform(t('amount_range'));
      amountInput.focus();
      return;
    }
    const item = {
      id: id ?? crypto.randomUUID(), name: fields.get('name').trim(), amount: quantity,
      unit: readOnly ? base.unit : fields.get('unit'), code: base.code ?? null, source: base.source ?? null, date: fields.get('date'), status: fields.has('planned') ? 'planned' : 'actual',
      values: readOnly ? base.values : nutritionInput(fields),
    };
    if (!item.name) return inform(t('food_name_required'));
    const button = dialogTools.querySelector('[type=submit]');
    button.disabled = true;
    const ok = await save((next) => {
      const { name, code, source, unit, amount } = item;
      const previous = (next.amounts ?? []).filter((food) => food.unit !== unit || !sameFood(food, item));
      next.amounts = [{ name, code, source, unit, amount }, ...previous].slice(0, 30000);
      if (id) next.entries = next.entries.map((row) => row.id === id ? item : row);
      else {
        next.entries.push(item);
        if (readOnly && hasNutrition(item)) rememberFood(next, item);
      }
      const existing = next.favorites.find((row) => sameFood(row, item));
      if (existing && existing.unit === item.unit) existing.amount = item.amount;
      if (fields.has('favorite')) {
        const row = { id: existing?.id ?? crypto.randomUUID(), name: item.name, code: item.code, source: item.source, amount: item.amount, unit: item.unit, values: item.values };
        if (existing) Object.assign(existing, row);
        else next.favorites.push(row);
      }
    }, () => {
      if (signal.aborted) return;
      state.date = item.date;
      if (!keepView) state.view = 'diary';
    });
    button.disabled = false;
    if (ok && !signal.aborted) {
      if (entry || keepView) dialog.close();
      else searchDialog('', returnTab);
      inform(t('entry_saved'));
    }
  }, { signal });
}

function searchDialog(initial = '', initialTab = 'recent', previous = null) {
  const signal = showDialog(t('add_food'), `
    <form class="form search-form" id="search-form"><label>${htmlText('name_or_barcode')}<input name="query" type="search" value="${escape(initial)}" maxlength="100" placeholder="${htmlText('search_example')}"></label>
    <button class="button primary" type="submit">${icon('search')}${htmlText('search')}</button></form>
    <div class="actions search-tools">${btn(t('scan'), 'scan', 'scan-line')}${btn(t('enter_manually'), 'search-manual', 'pencil')}</div>
    <div class="search-tabs actions" role="group" aria-label="${htmlText('saved_foods')}">
      <button type="button" class="button" data-list="favorites">${htmlText('favorites')}</button>
      <button type="button" class="button" data-list="recent">${htmlText('recent_foods')}</button>
    </div>
    <div id="search-status" role="status"></div><div class="search-results" id="search-results"></div>`);
  const form = content.querySelector('#search-form');
  const input = form.elements.query;
  const results = content.querySelector('#search-results');
  const status = content.querySelector('#search-status');
  const tabs = content.querySelector('.search-tabs');
  const cache = previous?.cache ?? new Map();
  const details = previous?.details ?? new Map();
  let tab = initialTab;
  const goBack = () => searchDialog(input.value, tab, { cache, details });
  content.querySelector('[data-action="search-manual"]').onclick = () => foodEditor({}, null, { returnTab: tab, onCancel: goBack });
  let request;
  let activeQuery;
  let selecting = false;

  function cancelSearch() {
    request?.abort();
  }
  signal.addEventListener('abort', cancelSearch, { once: true });

  async function loadFood(food, row) {
    if (!food.needsDetails) return food;
    if (!details.has(food.code)) {
      status.textContent = t('loading_nutrition');
      const { products } = await api(`action=search&q=${encodeURIComponent(food.code)}`, undefined, signal);
      details.set(food.code, products.find(hasNutrition) ?? null);
    }
    const result = details.get(food.code);
    if (!signal.aborted && row.isConnected) {
      status.textContent = result ? '' : t('missing_nutrition');
      if (!result) row.remove();
    }
    return result;
  }

  function showFoods(foods, online = false) {
    results.replaceChildren();
    for (const food of foods) {
      const favorite = state.data.favorites.find((item) => sameFood(item, food));
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<button class="search-result-select" type="button"><strong>${escape(food.name)}</strong> ${sourceBadge(food)}${food.detail ? `<span class="search-result-detail">${escape(food.detail)}</span>` : ''}</button>
        ${online || tab === 'recent' ? btn(favorite ? t('favorite_already_saved') : t('save_favorite'), 'star-food', 'star', { compact: true, kind: favorite ? 'active' : '' }) : ''}`;
      const select = row.querySelector('.search-result-select');
      select.onclick = async () => {
        if (selecting) return;
        selecting = true;
        select.disabled = true;
        try {
          const product = await loadFood(food, row);
          if (!product || signal.aborted || !row.isConnected) return;
          const chosen = { ...product, amount: lastAmount(product) ?? food.amount ?? favorite?.amount ?? 100 };
          if (online) await save((next) => rememberFood(next, chosen));
          if (!signal.aborted && row.isConnected) foodEditor(chosen, null, { returnTab: online ? 'recent' : tab, onCancel: goBack });
        } catch (error) {
          if (!signal.aborted && row.isConnected) status.textContent = error.message;
        } finally {
          selecting = false;
          select.disabled = false;
        }
      };
      const star = row.querySelector('[data-action=star-food]');
      if (star && favorite) star.setAttribute('aria-disabled', 'true');
      if (star && !favorite) star.onclick = async () => {
        if (selecting) return;
        selecting = true;
        star.disabled = true;
        try {
          const product = await loadFood(food, row);
          if (!product || signal.aborted || !row.isConnected) return;
          const ok = await save((next) => {
            if (!next.favorites.some((item) => sameFood(item, product))) {
              next.favorites.push({ ...product, amount: lastAmount(product) ?? product.amount ?? 100, id: crypto.randomUUID() });
            }
          });
          if (ok) {
            star.classList.add('active');
            star.title = t('favorite_already_saved');
            star.setAttribute('aria-label', star.title);
            star.setAttribute('aria-disabled', 'true');
            inform(t('favorite_saved'));
          }
        } catch (error) {
          if (!signal.aborted && row.isConnected) status.textContent = error.message;
        } finally {
          selecting = false;
          star.disabled = false;
        }
      };
      results.append(row);
    }
  }

  function showSaved() {
    tabs.hidden = false;
    for (const button of tabs.querySelectorAll('button')) {
      const active = button.dataset.list === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const foods = (state.data[tab] ?? []).filter((food) => !food.code || hasNutrition(food));
    showFoods(foods);
    status.textContent = foods.length ? '' : (tab === 'favorites' ? t('no_saved_favorites') : t('recent_foods_hint'));
  }

  async function runSearch(query) {
    if (request && !request.signal.aborted && query === activeQuery) return;
    cancelSearch();
    if (!query) return showSaved();
    const controller = new AbortController();
    request = controller;
    activeQuery = query;
    tabs.hidden = true;
    results.replaceChildren();
    status.textContent = t('searching');
    try {
      if (!cache.has(query)) {
        const { products } = await api(`action=search&q=${encodeURIComponent(query)}`, undefined, controller.signal);
        if (cache.size >= 20) cache.delete(cache.keys().next().value);
        cache.set(query, products.filter((food) => food.needsDetails || hasNutrition(food)));
      }
      if (controller.signal.aborted || signal.aborted) return;
      const foods = cache.get(query).filter((food) => details.get(food.code) !== null);
      showFoods(foods, true);
      status.textContent = foods.length ? '' : t('no_results');
    } catch (error) {
      if (!controller.signal.aborted && !signal.aborted) status.textContent = error.message;
    } finally {
      if (request === controller) request = undefined;
    }
  }

  tabs.addEventListener('click', (event) => {
    if (!event.target.dataset.list) return;
    tab = event.target.dataset.list;
    showSaved();
  }, { signal });
  input.addEventListener('input', () => {
    cancelSearch();
    const query = input.value.trim();
    if (!query) return showSaved();
    tabs.hidden = true;
    results.replaceChildren();
    status.textContent = '';
  }, { signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    runSearch(input.value.trim());
  }, { signal });
  const query = initial.trim();
  if (query && (!previous || cache.has(query))) runSearch(query);
  else if (query) tabs.hidden = true;
  else showSaved();
}

async function scanner() {
  const signal = showDialog(t('scan_barcode'), `<div class="scanner-preview">
    <video muted playsinline aria-label="${htmlText('camera_preview')}"></video>
    <div class="scanner-guide" aria-hidden="true"></div>
    </div>
    <p class="hint" role="status">${htmlText('camera_hint')}</p>
    <div class="dialog-actions">${btn(t('enter_barcode'), 'add', 'barcode')}</div>`);
  const video = content.querySelector('video');
  const guide = content.querySelector('.scanner-guide');
  const feedback = content.querySelector('[role=status]');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(t('camera_failed'));
    const { scanBarcode } = await import('./scanner.js');
    if (signal.aborted) return;
    const code = await scanBarcode(video, guide, signal);
    if (code && !signal.aborted) searchDialog(code);
  } catch {
    if (!signal.aborted) feedback.textContent = t('camera_failed');
  }
}

function ask(title, explanation, change) {
  const signal = showDialog(title, `<p class="hint">${escape(explanation)}</p><div class="dialog-actions">
    <button class="button" type="button" id="cancel-change">${htmlText('cancel')}</button><button class="button danger" type="button" id="confirm-change">${htmlText('remove')}</button>
    </div>`);
  content.querySelector('#cancel-change').onclick = () => dialog.close();
  const confirm = content.querySelector('#confirm-change');
  confirm.onclick = async () => {
    confirm.disabled = true;
    if (await save(change) && !signal.aborted) {
      dialog.close();
      inform(t('removed'));
    }
    confirm.disabled = false;
  };
}

function healthImport() {
  const signal = showDialog(t('import_health'), `
    <form class="form" id="import-form">
      <label>${htmlText('health_file')}<input type="file" name="file" accept=".xml,.zip,text/xml,application/zip" required></label>
      <p class="hint">${htmlText('health_local_hint')}</p>
      <div class="dialog-actions"><button type="submit" class="button primary">${icon('upload')}${htmlText('open_preview')}</button></div>
    </form><p class="hint" id="import-status" role="status"></p>`);
  const form = content.querySelector('#import-form');
  const status = content.querySelector('#import-status');
  const button = form.querySelector('button');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = t('reading_file');
    try {
      const { readHealth } = await import('./health.js');
      const rows = await readHealth(form.elements.file.files[0]);
      if (signal.aborted) return;
      if (!rows.length) {
        status.textContent = t('no_health_records');
        return;
      }
      importPreview(rows);
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message || t('file_read_failed');
    } finally { button.disabled = false; }
  }, { signal });
}

function importPreview(rows) {
  const start = rows[0].date;
  const end = rows.at(-1).date;
  const signal = showDialog(t('review_import'), `
    <form class="form" id="import-preview">
    <div class="fields">
    <label>${htmlText('from')}<input name="from" type="date" value="${start}" min="${start}" max="${end}" required></label>
    <label>${htmlText('to')}<input name="to" type="date" value="${end}" min="${start}" max="${end}" required></label>
    </div>
    <p class="hint" id="summary" role="status"></p>
    <p class="hint">${htmlText('import_replace_hint')}</p>
    <label class="checkbox"><input type="checkbox" name="overlap"> ${htmlText('include_occupied_days')}</label>
    <div class="dialog-actions"><button class="button primary" type="submit">${icon('check')}${htmlText('import')}</button></div>
    </form>`);
  const form = content.querySelector('form');
  const selection = () => {
    const index = journalDays();
    const from = form.elements.from.value;
    const to = form.elements.to.value;
    const includeOccupied = form.elements.overlap.checked;
    const selected = [];
    let overlaps = 0;
    for (const row of rows) {
      if (row.date < from || row.date > to) continue;
      const occupied = (index.get(row.date)?.actual.length ?? 0) > 0;
      if (occupied) overlaps++;
      if (!occupied || includeOccupied) selected.push(row);
    }
    return { selected, overlaps };
  };
  const button = form.querySelector('button');
  function preview() {
    const { selected, overlaps } = selection();
    const missing = selected.filter(({ values }) => metrics.some(({ key }) => values[key] == null)).length;
    const records = metrics.filter(({ key }) => selected.some(({ values }) => values[key] != null)).map(({ label }) => label);
    content.querySelector('#summary').textContent = [
      t('import_selected', { count: selected.length }),
      t('import_overlap', { count: overlaps }),
      t('import_missing', { count: missing }),
      ...(records.length ? [t('import_nutrients', { nutrients: records.join(', ') })] : []),
    ].join(' · ');
    button.disabled = !selected.length;
  }
  form.addEventListener('change', preview, { signal });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const { selected } = selection();
    if (!selected.length) return;
    button.disabled = true;
    const ok = await save((next) => {
      next.imports = [...new Map([...next.imports, ...selected].map((row) => [row.date, row])).values()];
    });
    if (ok && !signal.aborted) { dialog.close(); inform(t('import_complete', { count: selected.length })); }
    button.disabled = false;
  }, { signal });
  preview();
}

function exportCsv() {
  const header = [t('date'), t('csv_status'), ...metrics.map(({ label, unit }) => `${label} (${unit})`)];
  const index = journalDays();
  const days = [...index.keys()].sort();
  if (!days.length) return inform(t('nothing_to_export'));
  const rows = [header];
  const csvNumber = (value) => value == null ? '' : localAmount(Math.round(value * 1000000) / 1000000);
  for (const date of days) {
    const { actual, planned, imported } = index.get(date);
    for (const [label, entries] of [[t('eaten'), actual], [t('planned'), planned]]) {
      if (entries.length) {
        const summed = totals(entries);
        rows.push([date, label, ...metrics.map(({ key }) => summed[key].partial ? '' : csvNumber(summed[key].value))]);
      }
    }
    if (imported) rows.push([date, 'Apple Health (FatSecret)', ...metrics.map(({ key }) => csvNumber(imported.values[key]))]);
  }
  const blob = new Blob(['\uFEFF', rows.map((row) => row.join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = t('csv_filename');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const actions = {
  'previous-day': () => { state.date = moveDay(state.date, -1); render(); },
  'next-day': () => { state.date = moveDay(state.date, 1); render(); },
  'previous-week': () => { state.week = moveDay(state.week, -7); render(); },
  'next-week': () => { state.week = moveDay(state.week, 7); render(); },
  today: () => { state.date = isoToday(); state.week = weekStart(state.date); render(); },
  'week-unit': (unit) => { state.weekUnit = unit; render(); },
  'week-day': (date) => { state.weekDay = date; render(); },
  add: () => searchDialog(),
  manual: () => foodEditor(),
  scan: scanner,
  edit: (id) => foodEditor({}, state.data.entries.find((entry) => entry.id === id)),
  reuse: (id) => foodEditor(state.data.favorites.find((item) => item.id === id), null, { keepView: true }),
  confirm: async (id) => {
    if (await save((next) => {
      const entry = next.entries.find((item) => item.id === id);
      if (entry) entry.status = 'actual';
    })) inform(t('marked_eaten'));
  },
  delete: (id) => ask(t('delete_entry_question'), t('delete_entry_hint'), (next) => {
    next.entries = next.entries.filter((entry) => entry.id !== id);
  }),
  'new-own-food': () => ownFoodEditor(),
  'edit-own-food': (id) => {
    const food = state.data.favorites.find((item) => item.id === id && isOwnFood(item));
    if (food) ownFoodEditor(food);
  },
  'delete-own-food': (id) => {
    const food = state.data.favorites.find((item) => item.id === id && isOwnFood(item));
    if (!food) return;
    ask(t('delete_own_food_question'), t('delete_own_food_hint'), (next) => {
      next.favorites = next.favorites.filter((item) => item.id !== id);
      next.recent = (next.recent ?? []).filter((item) => !sameFood(item, food));
    });
  },
  unfavorite: (id) => ask(t('remove_favorite_question'), t('remove_favorite_hint'), (next) => {
    next.favorites = next.favorites.filter((item) => item.id !== id);
  }),
  'remove-import': () => ask(t('remove_import_question'), t('remove_import_hint'), (next) => {
    next.imports = next.imports.filter((item) => item.date !== state.date);
  }),
  import: healthImport,
  export: exportCsv,
};
document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || !state.data) return;
  if (button.dataset.view) {
    state.view = button.dataset.view;
    render();
    root.querySelector('h1')?.scrollIntoView?.({ block: 'nearest' });
  } else if (Object.hasOwn(actions, button.dataset.action)) {
    const { action, id } = button.dataset;
    actions[action](id);
    if (action === 'week-unit' || action === 'week-day') {
      root.querySelector(`[data-action="${action}"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    }
  }
});
document.querySelector('#logout').onclick = async () => {
  try { await api('action=logout', {}); loginScreen(); }
  catch (error) { inform(error.message); }
};

async function start() {
  syncThemeColor();
  const link = new URLSearchParams(location.hash.slice(1));
  if (link.has('zugang')) history.replaceState(null, '', location.pathname + location.search);
  try {
    if (link.has('zugang')) await login(link.get('zugang'));
    else await load();
  } catch (error) {
    loginScreen(error.status === 401 && !link.has('zugang') ? '' : (error.message || t('app_load_failed')));
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./worker.js', { updateViaCache: 'none' }).catch(console.warn);
  }
}
window.addEventListener('hashchange', () => {
  if (new URLSearchParams(location.hash.slice(1)).has('zugang')) location.reload();
});
start();
