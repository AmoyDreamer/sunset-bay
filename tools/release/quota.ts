import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { git } from './candidate.ts';
import { github, type Request } from './github.ts';

export function origin() {
  const url = git('remote', 'get-url', '--push', '--all', 'origin');
  const matched =
    /^(?:https:\/\/github\.com\/|git@github\.com:)([a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+?)(?:\.git)?$/.exec(url);
  assert.ok(matched && !matched[1]!.includes('..') && !matched[1]!.endsWith('/.'), 'Use one GitHub origin');
  return matched[1]!;
}

// GitHub's user summary is usage, not an enforceable personal budget or
// remaining allowance. Require fresh dashboard evidence as well as a read.
export interface Review {
  repository: string;
  checkedAt: string;
  includedUSD: number;
  usedUSD: number;
  linuxUSDPerMinute: number;
  freeStorageMiB: number;
  zeroBudgetBlocksUsage: boolean;
}
type Usage = {
  user: string;
  timePeriod: { year: number; month: number };
  usageItems: { grossAmount: number; netAmount: number }[];
};
export async function select(repo: string, review: Review, read: Request, now = new Date()) {
  const local = (reason: string) => ({ route: 'local', reason });
  const time = new Date(review.checkedAt);
  const period = now.toISOString().slice(0, 7);
  if (
    review.repository !== repo ||
    review.zeroBudgetBlocksUsage !== true ||
    !Number.isFinite(+time) ||
    +time > +now ||
    +now - +time > 15 * 60_000 ||
    time.toISOString().slice(0, 7) !== period ||
    ![review.includedUSD, review.usedUSD, review.linuxUSDPerMinute, review.freeStorageMiB].every(
      (x) => Number.isFinite(x) && x >= 0,
    ) ||
    !review.linuxUSDPerMinute ||
    review.freeStorageMiB < 64
  )
    return local('Missing or stale account, storage or zero-budget evidence');
  // Allow a full main run, tag run and release, plus headroom for rounding.
  const needed = Math.ceil(60 * review.linuxUSDPerMinute * 100);
  const fits = (used: number) => Math.floor(100 * review.includedUSD) - Math.ceil(100 * used) >= needed;
  if (!fits(review.usedUSD)) return local('Insufficient included compute');
  try {
    const owner = repo.split('/')[0]!;
    const account = (await read('user')) as { login: string };
    if (account.login !== owner) return local('Personal account mismatch');
    const year = now.getUTCFullYear(),
      month = now.getUTCMonth() + 1;
    const usage = (await read(
      'users/' + owner + '/settings/billing/usage/summary?year=' + year + '&month=' + month,
    )) as Usage;
    if (
      usage.user !== owner ||
      usage.timePeriod.year !== year ||
      usage.timePeriod.month !== month ||
      !Array.isArray(usage.usageItems) ||
      (!usage.usageItems.length && review.usedUSD !== 0)
    )
      return local('Incomplete billing response');
    let gross = 0;
    for (const item of usage.usageItems) {
      if (!Number.isFinite(item.grossAmount) || item.grossAmount < 0 || item.netAmount !== 0)
        return local('Unknown or nonzero billable spend');
      gross += item.grossAmount;
    }
    // Count all gross usage so unrelated products can only make us more conservative.
    if (!fits(gross)) return local('Account usage leaves too little headroom');
    return { route: 'hosted', reason: 'Current personal account checks support a hosted handoff' };
  } catch {
    return local('Billing read unavailable');
  }
}

export async function plan(path?: string, billing?: string) {
  try {
    if (path && billing)
      return await select(origin(), JSON.parse(readFileSync(path, 'utf8')), github(billing));
  } catch {
    /* No reliable evidence. */
  }
  return { route: 'local', reason: 'No verified free allowance and spending block' };
}
