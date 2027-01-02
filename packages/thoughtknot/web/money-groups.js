// Mixed-currency grouping and warning helpers for Money fields whose currency comes from each record.
import { isCurrency, isCurrencyFromItem } from './field-values.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('moneyGroups', {
  warnGrouped:
    'Mixed currencies in {name} ({list}): totals are shown separately per currency and never added together.',
  warnExcluded: 'Mixed currencies in {name} ({list}): showing {primary} only here. Other currencies are left out.',
  warnPresent: 'Mixed currencies in {name} ({list}): amounts keep their own currency and are never added together.',
});

const MODE_KEY = { grouped: 'warnGrouped', excluded: 'warnExcluded', present: 'warnPresent' };

const clean = (code) => {
  const s = typeof code === 'string' ? code.trim().toUpperCase() : '';
  return isCurrency(s) ? s : '';
};

const asObj = (raw) => {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export function primaryCurrency() {
  const r = region();
  return clean(r.set?.financeCurrency) || clean(r.currency) || 'AUD';
}

export function rawCurrencyOnNode(node) {
  if (!node || typeof node !== 'object') return '';
  const content = asObj(node.content_json);
  const props = asObj(node.properties_json);
  for (const raw of [content.currency, content.properties?.reference?.currency, props.currency]) {
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return '';
}

export function currencyOnNode(node) {
  return clean(rawCurrencyOnNode(node));
}

export function currencyOfItem(field, node = null, fallback = primaryCurrency()) {
  if (!isCurrencyFromItem(field)) return clean(field?.settings?.currency);
  const raw = rawCurrencyOnNode(node);
  if (raw) return clean(raw);
  return clean(field?.settings?.currency) || clean(fallback) || 'AUD';
}

export const hasDifferentCurrency = (nodes, currency) =>
  (nodes ?? []).some((node) => {
    const cur = currencyOnNode(node);
    return Boolean(cur && cur !== currency);
  });

export function fieldForItem(field, node = null, fallback = primaryCurrency()) {
  if (!isCurrencyFromItem(field)) return field;
  return { ...field, settings: { ...field.settings, currency: currencyOfItem(field, node, fallback) } };
}

export function orderCurrencies(codes, primary = primaryCurrency()) {
  const lead = clean(primary);
  const unique = [...new Set((codes ?? []).map(clean).filter(Boolean))];
  return unique.sort((a, b) => (a === lead ? -1 : b === lead ? 1 : a.localeCompare(b, 'en')));
}

export function currenciesIn(field, nodes, primary = primaryCurrency(), hasValue = null) {
  if (!isCurrencyFromItem(field)) return [];
  const found = [];
  let hasInvalid = false;
  for (const node of nodes ?? []) {
    if (hasValue && !hasValue(node, field)) continue;
    const cur = currencyOfItem(field, node, primary);
    if (cur) found.push(cur);
    else hasInvalid = true;
  }
  const ordered = orderCurrencies(found, primary);
  if (hasInvalid) ordered.push('unknown');
  return ordered;
}

export const activeChartCurrency = (currencies, primary = primaryCurrency()) => {
  const valid = (currencies ?? []).filter((c) => c && c !== 'unknown');
  return valid.includes(primary) ? primary : (valid[0] ?? '');
};

export function mixedCurrencyNote(
  field,
  nodes,
  { primary = primaryCurrency(), mode = 'grouped', hasValue = null } = {},
) {
  const currencies = currenciesIn(field, nodes, primary, hasValue);
  if (currencies.length <= 1) return '';
  const key = MODE_KEY[mode] ?? MODE_KEY.grouped;
  return say(key, {
    name: field?.name || field?.key || '',
    list: region().list(currencies),
    primary: activeChartCurrency(currencies, primary),
  });
}

export function mixedCurrencyNotesIn(fields, nodes, opts = {}) {
  return [...new Set((fields ?? []).map((field) => mixedCurrencyNote(field, nodes, opts)).filter(Boolean))];
}

export function mixedCurrencyBanner(doc, text) {
  const el = doc.createElement('p');
  el.className = 'tk-mixed-currency-warning';
  el.setAttribute('role', 'status');
  el.textContent = text;
  return el;
}

export function scopeToPrimaryCurrency(field, nodes, { primary = primaryCurrency(), hasValue = null } = {}) {
  if (!isCurrencyFromItem(field)) return { nodes: nodes ?? [], currencies: [], active: '', warning: '' };
  const currencies = currenciesIn(field, nodes, primary, hasValue);
  const active = activeChartCurrency(currencies, primary);
  if (currencies.length <= 1) {
    return { nodes: nodes ?? [], currencies, active, warning: '' };
  }
  return {
    nodes: (nodes ?? []).filter((node) => currencyOfItem(field, node, primary) === active),
    currencies,
    active,
    warning: mixedCurrencyNote(field, nodes, { primary, mode: 'excluded', hasValue }),
  };
}
