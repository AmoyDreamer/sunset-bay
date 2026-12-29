// Only closed choices and elapsed milliseconds leave the recorder.
export const access = ['wifi', 'wired', '4g', '5g', 'other'] as const;
export const devices = ['phone', 'tablet', 'computer', 'other'] as const;
export const outcomes = ['unknown', 'ok', 'switch', 'identity', 'host', 'progress', 'exit', 'other'] as const;
export const seats = [1, 2, 3, 4, 5, 6];
export function stages(seat: number, host: number) {
  const all = [
    'full',
    'switch',
    'cut',
    'elected',
    'third',
    'restore',
    'identity',
    'back',
    'finish',
    'leave',
  ] as const;
  return all.filter((key) => seat !== host || (key !== 'elected' && key !== 'third'));
}

interface Entry {
  format: 1;
  version: string;
  batch: string;
  seat: number;
  host: number;
  region: number;
  carrier: number;
  access: (typeof access)[number];
  device: (typeof devices)[number];
  language: 'zh-CN' | 'en';
  direct: boolean;
  independent: boolean;
  ending: number;
  outcome: (typeof outcomes)[number];
  successor: number;
  marks: number[];
  hidden: number;
  offline: number;
  online: number;
}

export function parseSeat(input: unknown, version: string): Entry {
  const invalid = () => new Error('Invalid seat record');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const r = input as Entry;
  const keys = [
    'format',
    'version',
    'batch',
    'seat',
    'host',
    'region',
    'carrier',
    'access',
    'device',
    'language',
    'direct',
    'independent',
    'ending',
    'outcome',
    'successor',
    'marks',
    'hidden',
    'offline',
    'online',
  ] satisfies (keyof Entry)[];
  if (
    Object.keys(r).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(r, k)) ||
    r.format !== 1 ||
    r.version !== version ||
    typeof r.batch !== 'string' ||
    !/^[0-9]{4}$/.test(r.batch) ||
    ![r.seat, r.host, r.region, r.carrier].every((x) => seats.includes(x)) ||
    !access.includes(r.access) ||
    !devices.includes(r.device) ||
    !['en', 'zh-CN'].includes(r.language) ||
    typeof r.direct !== 'boolean' ||
    typeof r.independent !== 'boolean' ||
    ![0, 1, 2].includes(r.ending) ||
    !outcomes.includes(r.outcome) ||
    (r.successor !== 0 && !seats.includes(r.successor)) ||
    r.successor === r.host ||
    ![r.hidden, r.offline, r.online].every((x) => Number.isSafeInteger(x) && x >= 0 && x <= 100000) ||
    !Array.isArray(r.marks) ||
    r.marks.length > stages(r.seat, r.host).length ||
    !r.marks.every(
      (ms, i) => Number.isSafeInteger(ms) && ms <= 86400000 && (i === 0 ? ms === 0 : ms > r.marks[i - 1]!),
    )
  )
    throw invalid();
  return r;
}

export function combine(input: unknown[], version: string) {
  if (input.length !== 6) throw new Error('Select six records');
  const rows = input.map((r) => parseSeat(r, version)).sort((a, b) => a.seat - b.seat);
  const unique = (key: keyof Entry) => new Set(rows.map((r) => r[key])).size;
  if (unique('seat') !== 6 || unique('host') !== 1 || unique('batch') !== 1)
    throw new Error('Mixed or duplicate records');
  const host = rows.find((r) => r.seat === r.host)!;
  const guests = rows.filter((r) => r !== host);
  // Each interval comes from one device. Their clocks are never compared.
  type Stage = ReturnType<typeof stages>[number];
  function interval(r: Entry, from: Stage, to: Stage) {
    const order = stages(r.seat, r.host);
    const a = r.marks[order.indexOf(from)],
      b = r.marks[order.indexOf(to)];
    return a === undefined || b === undefined ? null : b - a;
  }
  function slowest(group: Entry[], from: Stage, to: Stage) {
    const values = group.map((r) => interval(r, from, to));
    return values.every((v) => v !== null) ? Math.max(...values) : null;
  }
  const isolationMs = interval(host, 'cut', 'restore');
  const electionMs = slowest(guests, 'cut', 'elected');
  const identityMs = interval(host, 'restore', 'identity');
  const recoveryMs = slowest(rows, 'restore', 'back');
  const disagree = (key: 'ending' | 'successor') => new Set(rows.map((r) => r[key]).filter(Boolean)).size > 1;
  const issue =
    disagree('ending') ||
    disagree('successor') ||
    rows.some((r) => r.outcome !== 'unknown' && r.outcome !== 'ok');
  const complete =
    unique('region') >= 2 &&
    unique('carrier') >= 2 &&
    unique('language') === 2 &&
    isolationMs !== null &&
    isolationMs >= 10000 &&
    isolationMs <= 15000 &&
    rows.every(
      (r) =>
        r.independent &&
        r.ending &&
        r.successor &&
        r.outcome === 'ok' &&
        r.marks.length === stages(r.seat, r.host).length,
    );
  return {
    result: issue ? 'issue' : complete ? 'consistent' : 'incomplete',
    regions: unique('region'),
    carriers: unique('carrier'),
    languages: unique('language'),
    isolationMs,
    electionMs,
    identityMs,
    recoveryMs,
    rows,
  };
}
