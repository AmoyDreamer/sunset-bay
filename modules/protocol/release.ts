export type Release = { version: string; sha256: string };

export function validVersion(value: unknown): value is string {
  return typeof value === 'string' && /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(value);
}

export function isRelease(value: unknown): value is Release {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).length === 2 &&
    'version' in value &&
    validVersion(value.version) &&
    'sha256' in value &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(value.sha256)
  );
}

export function matchesBuild(headers: { get(key: string): string | null }, build: Release) {
  return (
    headers.get('x-bay-version') === build.version &&
    headers.get('x-bay-sha256') === build.sha256 &&
    headers.get('cache-control')?.trim().toLowerCase() === 'no-store'
  );
}
