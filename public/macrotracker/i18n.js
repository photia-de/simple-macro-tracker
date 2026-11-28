export const language = JSON.parse(document.querySelector('#language-data').textContent);
export const locale = document.documentElement.lang;

export function t(key, values = {}) {
  return (language.strings[key] ?? key).replace(/\{(\w+)\}/g, (placeholder, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder);
}
