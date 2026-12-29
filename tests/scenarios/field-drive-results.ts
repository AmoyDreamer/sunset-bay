import type { DriveRecord } from '../../apps/game/fieldTiming.ts';
import { seats } from './field-results.ts';

const fields = [
  'build',
  'batch',
  'seat',
  'language',
  'chapter',
  'independent',
  'full',
  'stable',
  'host',
  'mode',
  'frames',
  'dialMs',
  'submitMs',
  'firstMs',
  'maxDrawMs',
  'worstMs',
  'silenceMs',
] satisfies (keyof DriveRecord)[];
const integer = (n: unknown, max: number) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;

function validGap(r: DriveRecord, d: NonNullable<DriveRecord['details']>) {
  // The two earlier formats remain readable in separate runs.
  if (!Object.hasOwn(d, 'gap')) return Object.keys(d).length === 4;
  if (Object.keys(d).length !== 5) return false;
  const gap = d.gap;
  if (r.worstMs === null) return gap === null;
  return (
    !!gap &&
    typeof gap === 'object' &&
    !Array.isArray(gap) &&
    Object.keys(gap).length === 3 &&
    integer(gap.endMs, 7999) &&
    gap.endMs >= r.worstMs &&
    integer(gap.betweenMs, r.worstMs) &&
    integer(gap.submissions, d.submissions)
  );
}

function validDetails(r: DriveRecord) {
  const d = r.details;
  return (
    !!d &&
    typeof d === 'object' &&
    !Array.isArray(d) &&
    validGap(r, d) &&
    ['hardware', 'software', 'unknown'].includes(d.backend) &&
    integer(d.submissions, 16000) &&
    d.submissions >= r.frames &&
    (r.mode !== 'submit' || d.submissions === r.frames) &&
    (d.submissions > 0 || r.submitMs === null) &&
    (d.submissions < 2 ? d.p95Ms === null : integer(d.p95Ms, 7999)) &&
    (r.maxDrawMs === null ? d.quality === null : d.quality === 'mixed' || integer(d.quality, 2))
  );
}

function parse(input: unknown) {
  const r = input as DriveRecord;
  if (
    !r ||
    typeof r !== 'object' ||
    Array.isArray(r) ||
    (Object.hasOwn(r, 'details')
      ? Object.keys(r).length !== fields.length + 1 || !validDetails(r)
      : Object.keys(r).length !== fields.length) ||
    !fields.every((k) => Object.hasOwn(r, k)) ||
    typeof r.build !== 'string' ||
    !/^[\da-f]{16}$/.test(r.build) ||
    typeof r.batch !== 'string' ||
    !/^\d{4}$/.test(r.batch) ||
    !seats.includes(r.seat) ||
    !integer(r.chapter, 99) ||
    !['zh-CN', 'en'].includes(r.language) ||
    !['fence', 'submit'].includes(r.mode) ||
    ![r.independent, r.full, r.stable, r.host].every((x) => typeof x === 'boolean') ||
    !integer(r.frames, 16000) ||
    !integer(r.silenceMs, 8000) ||
    ![r.dialMs, r.submitMs, r.firstMs, r.worstMs].every((x) => x === null || integer(x, 7999)) ||
    (r.maxDrawMs !== null && !integer(r.maxDrawMs, 86400000)) ||
    (r.firstMs !== null &&
      (r.mode !== 'fence' || r.submitMs === null || r.firstMs < r.submitMs || !r.frames)) ||
    (r.worstMs !== null) !== r.frames > 1 ||
    (r.worstMs ?? 0) > r.silenceMs ||
    (!r.frames && (r.silenceMs !== 8000 || (r.mode === 'submit' && r.submitMs !== null))) ||
    (r.maxDrawMs === null && (r.frames || r.submitMs !== null))
  )
    throw new Error('Invalid driving record');
  return r;
}

export function combineDrives(input: unknown[]) {
  const rows = input.map(parse).sort((a, b) => a.seat - b.seat);
  if (
    rows.length !== 6 ||
    rows.some(
      (r, i) =>
        r.seat !== i + 1 ||
        r.batch !== rows[0]!.batch ||
        r.build !== rows[0]!.build ||
        !!r.details !== !!rows[0]!.details ||
        (r.details?.gap === undefined) !== (rows[0]!.details?.gap === undefined) ||
        r.chapter !== rows[0]!.chapter,
    )
  )
    throw new Error('Mixed or duplicate drives');
  const eligible =
    rows.filter((r) => r.host).length === 1 &&
    rows.every(
      (r) =>
        r.full &&
        r.stable &&
        r.frames >= 2 &&
        r.dialMs !== null &&
        r.submitMs !== null &&
        (r.mode === 'submit' || r.firstMs !== null),
    );
  return {
    declaredIndependent: rows.every((r) => r.independent),
    eligible,
    hardware: eligible && rows.every((r) => r.details?.backend === 'hardware' && r.mode === 'fence'),
    rows,
  };
}
