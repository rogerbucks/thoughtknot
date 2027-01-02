// Dates, numbers, money and sorting as the user writes them (#3466). Only what is shown goes through here. What is
// stored keeps one form everywhere: ISO dates, a full stop for decimals. Rules: docs/design/language-and-region.md.

/** What the user can set alone. `auto` follows the language and region, and those follow the device. */
export const REGION_CHOICES = Object.freeze({
  dateOrder: ['dmy', 'mdy', 'ymd'],
  clock: ['12', '24'],
  firstDay: ['1', '6', '7'],
  numbers: ['1,234.5', '1.234,5', '1 234,5', '1’234.5'],
  digits: ['latn', 'arab', 'arabext', 'deva', 'beng', 'thai'],
  calendar: ['gregory', 'buddhist', 'islamic-umalqura', 'persian', 'hebrew', 'japanese', 'roc'],
  units: ['metric', 'us', 'uk'],
});

const EURO = 'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');
/** The money of a region, for a new money field only. An amount keeps its own currency and is never converted. */
const MONEY = Object.freeze({
  ...Object.fromEntries(EURO.map((code) => [code, 'EUR'])),
  ...Object.fromEntries(
    (
      'AE:AED AR:ARS AU:AUD BD:BDT BR:BRL CA:CAD CH:CHF CL:CLP CN:CNY CO:COP CZ:CZK DK:DKK EG:EGP GB:GBP HK:HKD ' +
      'HU:HUF ID:IDR IL:ILS IN:INR IR:IRR JP:JPY KE:KES KR:KRW KW:KWD LK:LKR MA:MAD MX:MXN MY:MYR NG:NGN NO:NOK ' +
      'NZ:NZD PH:PHP PK:PKR PL:PLN QA:QAR RO:RON RU:RUB SA:SAR SE:SEK SG:SGD TH:THB TR:TRY TW:TWD UA:UAH US:USD ' +
      'VN:VND ZA:ZAR'
    )
      .split(' ')
      .map((pair) => pair.split(':')),
  ),
});

/** The regions that the settings offer, which are the ones with a known currency. */
export const REGIONS = Object.freeze(Object.keys(MONEY).sort());
export const CURRENCIES = Object.freeze([...new Set(Object.values(MONEY))].sort());

/** The first sign of what was typed, which can be made of several parts, such as an emoji. Null when there is none. */
export const oneSign = (text) =>
  [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.trim())][0]?.segment ?? null;

export const timeZones = () => Intl.supportedValuesOf('timeZone');

// eslint-disable-next-line thoughtknot/words-in-a-list -- codes of scripts
const RIGHT_TO_LEFT = new Set(['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo', 'Adlm', 'Rohg']);

function localeOf(tag) {
  try {
    const locale = new Intl.Locale(tag);
    return Intl.DateTimeFormat.supportedLocalesOf([locale.toString()]).length || locale.region?.startsWith('X')
      ? locale
      : null;
  } catch {
    return null;
  }
}

export const isZone = (zone) => {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: zone }));
  } catch {
    return false;
  }
};

const clocks = new Map();
/** The day and the time on the clock in a time zone, for working with: `2027-01-05` and `18:00`. Never shown. */
export function clockAt(instant, zone) {
  if (!clocks.has(zone)) {
    const two = '2-digit';
    const shape = { year: 'numeric', month: two, day: two, hour: two, minute: two, hourCycle: 'h23' };
    clocks.set(zone, new Intl.DateTimeFormat('en-CA', { ...shape, ...(zone && { timeZone: zone }) }));
  }
  const parts = clocks.get(zone).formatToParts(instant);
  const get = (type) => parts.find((one) => one.type === type).value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

const steps = new Map();
/**
 * A language and the ones it can borrow words from, nearest first: `zh-CN` is `zh-Hans`, and never `zh-Hant`. Every word on
 * a screen asks for it, so it is worked out once for each language (#3942).
 */
export function languageSteps(language) {
  if (!steps.has(language)) steps.set(language, Object.freeze(stepsOf(language)));
  return steps.get(language);
}

function stepsOf(language) {
  const locale = localeOf(language);
  if (!locale) return [];
  const { baseName } = locale;
  const parts = baseName.split('-');
  const all = parts.map((_part, i) => parts.slice(0, parts.length - i).join('-'));
  const { script } = locale.maximize();
  if (script && !locale.script) all.splice(-1, 0, `${locale.language}-${script}`);
  return [...new Set(all)];
}

/** The saved settings with everything that is not a real choice left out, so an old or damaged file still opens. */
export function cleanRegion(saved) {
  const from = saved && typeof saved === 'object' ? saved : {};
  const out = {};
  if (typeof from.language === 'string' && localeOf(from.language)) out.language = localeOf(from.language).toString();
  if (typeof from.region === 'string' && /^([A-Z]{2}|\d{3})$/.test(from.region)) out.region = from.region;
  if (typeof from.currency === 'string' && /^[A-Z]{3}$/.test(from.currency)) out.currency = from.currency;
  if (typeof from.financeCurrency === 'string' && /^[A-Z]{3}$/.test(from.financeCurrency)) {
    out.financeCurrency = from.financeCurrency;
  }
  if (typeof from.timeZone === 'string' && from.timeZone && isZone(from.timeZone)) out.timeZone = from.timeZone;
  for (const [key, choices] of Object.entries(REGION_CHOICES)) if (choices.includes(from[key])) out[key] = from[key];
  return out;
}

/** What the device says. Outside a browser there is no `navigator.languages`, so the system's own locale is used. */
const deviceNow = () => ({
  languages: globalThis.navigator?.languages?.length
    ? globalThis.navigator.languages
    : [new Intl.DateTimeFormat().resolvedOptions().locale],
});

const weekStart = (locale) => (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
const unitsOf = (region) => (['US', 'LR', 'MM'].includes(region) ? 'us' : region === 'GB' ? 'uk' : 'metric');

/** A day kept as `2026-12-31` has no time in it, so it is read and shown in UTC and no time zone can move it. */
function dayAt(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(typeof iso === 'string' ? iso.trim() : '');
  if (!m) return null;
  const at = new Date(`${m[0]}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === m[0] ? at : null;
}

const instantOf = (at) => {
  const date = at instanceof Date ? at : new Date(at);
  return at === null || at === undefined || at === '' || Number.isNaN(date.getTime()) ? null : date;
};

/** The words in a date, small and without the full stop of a short one. Thai has some with a stop inside. */
export const wordsIn = (text) =>
  (text.toLowerCase().match(/\p{L}[\p{L}\p{M}’'.]*/gu) ?? []).map((word) => word.replace(/\.+$/, ''));

const decimalsIn = (value) => Math.min(/^-?\d*\.(\d+)$/.exec(String(value))?.[1].length ?? 0, 100);

/** The user's language and formats, with the functions that write them. */
export function makeRegion(saved = {}, device = deviceNow()) {
  const set = cleanRegion(saved);
  const own = device.languages.map(localeOf).find(Boolean) ?? new Intl.Locale('en-GB');
  const spoken = set.language ? new Intl.Locale(set.language) : own;
  // The two test languages (words.js) have made-up regions, and are shown with the formats of a real one.
  const real = { XA: 'GB', XB: 'EG' }[spoken.region];
  const country = real ?? set.region ?? spoken.region ?? own.region ?? spoken.maximize().region;
  const locale = new Intl.Locale(spoken.toString(), {
    region: country,
    ...(set.digits && { numberingSystem: set.digits }),
    // Burmese with another calendar stops the whole of Node 24, which can't take such a date apart.
    ...(set.calendar && spoken.language !== 'my' && { calendar: set.calendar }),
  });
  const tag = locale.toString();
  const [group, point] = set.numbers ? [set.numbers[1], set.numbers[5]] : [];
  const clock = set.clock && { hourCycle: set.clock === '24' ? 'h23' : 'h12' };
  const zone = set.timeZone && { timeZone: set.timeZone };

  // Making a formatter is slow, and a table asks for the same one in every cell.
  const made = new Map();
  // Sorting asks for this one millions of times.
  let collator = null;
  const kept = (Kind, options, name = tag) => {
    const key = `${Kind.name}|${name}|${JSON.stringify(options)}`;
    if (!made.has(key)) made.set(key, new Kind(name, options));
    return made.get(key);
  };

  const signsIn = (options) => {
    const parts = kept(Intl.NumberFormat, options).formatToParts(1234567.5);
    const own = (type) => parts.find((p) => p.type === type)?.value;
    return { group: group ?? own('group') ?? ',', point: point ?? own('decimal') };
  };

  const inPlainFigures = (at) => {
    const name = new Intl.Locale(tag, { numberingSystem: 'latn' }).toString();
    const shape = { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' };
    const parts = kept(Intl.DateTimeFormat, shape, name).formatToParts(at);
    return Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  };

  /** Which of day, month and year comes first where this user writes a date in figures. */
  const orderOf = () => {
    const parts = kept(Intl.DateTimeFormat, { day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(0);
    const first = parts.find((p) => ['day', 'month', 'year', 'relatedYear'].includes(p.type))?.type;
    return { day: 'dmy', month: 'mdy' }[first] ?? 'ymd';
  };

  const written = (value, options) =>
    kept(Intl.NumberFormat, options)
      .formatToParts(value)
      .map(({ type, value: text }) => (group && type === 'group' ? group : point && type === 'decimal' ? point : text))
      .join('');

  /** A number, or its exact digits as text such as `0.335`. All of its digits are shown unless `digits` is given. */
  const number = (value, { digits, ...more } = {}) => {
    if (!Number.isFinite(Number(value)) || String(value).trim() === '') return String(value ?? '');
    const shown = digits ?? decimalsIn(value);
    const least = typeof value === 'string' || digits !== undefined ? shown : 0;
    return written(value, { ...more, minimumFractionDigits: least, maximumFractionDigits: digits ?? 100 });
  };

  /** An amount in its own currency. `whole` leaves out the cents. Exact digits as text are all shown, and no more. */
  const money = (value, currency, { whole = false } = {}) => {
    if (!Number.isFinite(Number(value)) || String(value).trim() === '') return String(value ?? '');
    if (!/^[A-Z]{3}$/.test(currency || '')) return number(value, whole ? { digits: 0 } : {});
    const decimals = whole ? 0 : typeof value === 'string' ? decimalsIn(value) : undefined;
    const digits = decimals === undefined ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
    // Without `negative`, 20 cents owed would read as minus zero dollars.
    return written(value, { style: 'currency', currency, signDisplay: 'negative', ...digits });
  };

  const inWords = (style) => {
    // English writes a day in words both ways round. Other languages have one way, so the setting leaves them alone.
    const name =
      locale.language === 'en' && set.dateOrder && set.dateOrder !== 'ymd'
        ? new Intl.Locale(tag, { region: set.dateOrder === 'mdy' ? 'US' : 'GB' }).toString()
        : tag;
    return (at, options) => kept(Intl.DateTimeFormat, { dateStyle: style, ...options }, name).format(at);
  };

  const inFigures = (at, options) => {
    const parts = kept(Intl.DateTimeFormat, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...options,
    }).formatToParts(at);
    const get = (type) => parts.find((p) => p.type === type)?.value;
    const [d, m, y] = [get('day'), get('month'), get('year')];
    if (!set.dateOrder || !d || !m || !y || get('era')) return parts.map((p) => p.value).join('');
    if (set.dateOrder === 'ymd') return `${y}-${m}-${d}`;
    const between = parts.find((p) => p.type === 'literal' && /^[./-]$/.test(p.value))?.value ?? '/';
    return (set.dateOrder === 'dmy' ? [d, m, y] : [m, d, y]).join(between);
  };

  const dayText = (at, style, options) => (style === 'figures' ? inFigures(at, options) : inWords(style)(at, options));

  /** A day kept as `2026-12-31`. Anything else comes back as it was. Styles: figures, medium, long, full. */
  const day = (iso, style = 'medium') => {
    const at = dayAt(iso);
    return at ? dayText(at, style, { timeZone: 'UTC' }) : String(iso ?? '');
  };

  /** The day of an instant, in the user's time zone. */
  const dayOfInstant = (instant, style = 'medium') => {
    const at = instantOf(instant);
    return at ? dayText(at, style, { ...zone }) : '';
  };

  /** A text cut into words, spaces and signs, also in a language without spaces. Null where the browser can't. */
  const splitWords = (text) =>
    typeof Intl.Segmenter === 'function'
      ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].map((one) => one.segment)
      : null;

  /** Today in the user's time zone, as `2026-12-31`. */
  const today = (now = new Date()) => {
    const parts = kept(
      Intl.DateTimeFormat,
      { year: 'numeric', month: '2-digit', day: '2-digit', calendar: 'gregory', numberingSystem: 'latn', ...zone },
      'en-CA',
    ).formatToParts(now);
    return ['year', 'month', 'day'].map((type) => parts.find((p) => p.type === type).value).join('-');
  };

  const time = (instant) => {
    const at = instantOf(instant);
    return at ? kept(Intl.DateTimeFormat, { timeStyle: 'short', ...clock, ...zone }).format(at) : '';
  };

  const moment = (instant) => {
    const at = instantOf(instant);
    return at ? inWords('medium')(at, { timeStyle: 'short', ...clock, ...zone }) : '';
  };

  /** Relative time from `now` in the user's locale, falling back to `dayOfInstant` if `RelativeTimeFormat` is absent. */
  const relative = (instant, now = new Date()) => {
    const at = instantOf(instant);
    const ref = instantOf(now);
    if (!at || !ref) return '';
    if (typeof Intl.RelativeTimeFormat !== 'function') return dayOfInstant(instant);
    const diffSec = Math.round((at.getTime() - ref.getTime()) / 1000);
    const abs = Math.abs(diffSec);
    const rtf = kept(Intl.RelativeTimeFormat, { numeric: 'auto', style: 'long' });
    if (abs < 60) return rtf.format(0, 'second');
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
    if (abs < 86400 * 7) return rtf.format(Math.round(diffSec / 86400), 'day');
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / (86400 * 7)), 'week');
    if (abs < 86400 * 365) return rtf.format(Math.round(diffSec / (86400 * 30)), 'month');
    return rtf.format(Math.round(diffSec / (86400 * 365)), 'year');
  };

  const firstDay = Number(set.firstDay ?? weekStart(locale));

  return Object.freeze({
    set: Object.freeze(set),
    language: spoken.toString(),
    locale: tag,
    region: country,
    calendar: kept(Intl.DateTimeFormat, {}).resolvedOptions().calendar,
    direction: RIGHT_TO_LEFT.has(spoken.maximize().script) ? 'rtl' : 'ltr',
    firstDay,
    dateOrder: set.dateOrder ?? orderOf(),
    /** The signs between thousands and before decimals. Austria, for one, writes money with other ones. */
    signs: Object.freeze(signsIn({})),
    // Yen have no decimals, so one is asked for, to see its sign.
    moneySigns: (currency) => signsIn({ style: 'currency', currency, minimumFractionDigits: 1 }),
    /** The numbers of a stored day in the user's calendar, in plain digits. */
    dateNumbers: (iso) => inPlainFigures(dayAt(iso)),
    /** The words in the dates that this app writes: each month with its number, and small words such as `de`. */
    dateWords: () => {
      const [months, others] = [new Map(), new Set()];
      for (let i = 0; i < 38; i += 1) {
        const at = new Date(Date.UTC(2027, 0, 5 + i * 10));
        const { month: number } = inPlainFigures(at);
        for (const month of ['long', 'short']) {
          const shape = { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' };
          for (const { type, value } of kept(Intl.DateTimeFormat, shape).formatToParts(at)) {
            const words = wordsIn(value);
            const isName = type === 'month' && words.length === 1 && !/\p{Nd}/u.test(value);
            if (isName) months.set(words[0], number);
            else for (const word of words) others.add(word);
          }
        }
      }
      return { months, others };
    },
    units: set.units ?? unitsOf(country),
    currency: set.currency ?? MONEY[country] ?? '',
    timeZone: set.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
    number,
    money,
    /** Percentages kept as `25.5` and not as a part of one. All of the digits are shown. */
    percentOf100: (value) => {
      const decimals = decimalsIn(value);
      const digits = { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
      return written(`${value}e-2`, { style: 'percent', ...digits });
    },
    /** The sign that stands beside an amount, such as `$`, or `USD` where that could be another dollar. */
    currencySign: (currency) =>
      /^[A-Z]{3}$/.test(currency || '')
        ? kept(Intl.NumberFormat, { style: 'currency', currency })
            .formatToParts(1)
            .find((p) => p.type === 'currency').value
        : currency || '',
    percent: (value, options) =>
      written(value, {
        style: 'percent',
        maximumFractionDigits: 2,
        ...(options?.whole && { maximumFractionDigits: 0 }),
      }),
    day,
    dayOfInstant,
    splitWords,
    today,
    time,
    moment,
    relative,
    /** The twelve months of the ordinary calendar, January first. Styles: short, long, narrow. */
    months: (style = 'long') =>
      Array.from({ length: 12 }, (_, i) =>
        kept(Intl.DateTimeFormat, { month: style, timeZone: 'UTC', calendar: 'gregory' }).format(Date.UTC(2027, i, 1)),
      ),
    /** The seven days, from the user's first day of the week. */
    weekdays: (style = 'long') =>
      Array.from({ length: 7 }, (_, i) =>
        // 4 January 2027 is a Monday, which is day 1.
        kept(Intl.DateTimeFormat, { weekday: style, timeZone: 'UTC' }).format(Date.UTC(2027, 0, 3 + firstDay + i)),
      ),
    /** The name of a language, region, currency or calendar, in the language that the words around it are in. */
    nameOf: (type, code, language = tag) => kept(Intl.DisplayNames, { type }, language).of(code),
    list: (texts, type = 'conjunction') => kept(Intl.ListFormat, { style: 'long', type }).format(texts),
    /** For a list that is read. An order that is stored, or that a test compares, never uses this. */
    compare: (a, b) => {
      collator ??= new Intl.Collator(tag, { numeric: true, sensitivity: 'base' });
      return collator.compare(String(a ?? ''), String(b ?? ''));
    },
  });
}

// The Antigravity app has older scripts beside its modules, and both must see one setting, so it is held in one place.
const held = ((globalThis.window ?? globalThis).__TK_REGION__ ??= { now: null });

/** The user's language and formats now. Ask each time something is drawn, and don't keep it, because it can change. */
export const region = () => (held.now ??= makeRegion());

/** Sets what the user chose. Returns the region that is now in use. */
export const useRegion = (saved, device) => (held.now = makeRegion(saved, device));

/** Runs something for a user whose settings came with their request, and then goes back. It must not wait for anything. */
export function inRegion(saved, fn) {
  const was = held.now;
  held.now = makeRegion(saved);
  try {
    return fn();
  } finally {
    held.now = was;
  }
}

held.region ??= region;
