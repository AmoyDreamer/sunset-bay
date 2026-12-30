import { build } from 'vite';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import config, { gamePage } from '../../vite.config.ts';

const field = process.argv[2] === '--field';
const marker = 'BAY_FIELD_SIGNATURE';
const result = await build({
  ...config,
  configFile: false,
  ...(field ? { define: { ...config.define, BAY_FIELD_BUILD: JSON.stringify(marker) } } : {}),
});
const files = (Array.isArray(result) ? result : [result]).flatMap((bundle) => {
  if (!('output' in bundle)) throw new Error('Watch mode is unavailable when packaging');
  return bundle.output;
});
if (
  files.length !== 1 ||
  files[0]?.type !== 'chunk' ||
  files[0].imports.length ||
  files[0].dynamicImports.length
)
  throw new Error('Offline game must contain exactly one self-contained entry');
const script = files[0].code;
if (
  !script.includes('Review shader provenance before enabling') ||
  /dither_shift_RGB|getIBLVolumeRefraction|getVolumeTransmissionRay|agxDefaultContrastApprox|RRTAndODTFit|vec3 NeutralToneMapping/.test(
    script,
  )
)
  throw new Error('Unexpected Three.js shader distribution');
const html = gamePage(script);
if (/BUILD_VERSION|BAY_SKY_TEXTURE|BAY_ROAD_TEXTURE|FONT0|BAY_PRESENCE_WORKER|sourceMappingURL=/.test(html))
  throw new Error('Unresolved offline dependency');
if (field) {
  if (!html.includes(marker) || !html.includes('fieldArm')) throw new Error('Missing field meter');
  const id = createHash('sha256').update(html).digest('hex').slice(0, 16);
  mkdirSync('artifacts/field', { recursive: true });
  writeFileSync('artifacts/field/SunsetBay.html', html.replaceAll(marker, id));
  copyFileSync('artifacts/field-check.html', 'artifacts/field/field-check.html');
} else {
  if (html.includes('fieldArm') || html.includes(marker) || html.includes('Driving test · 8 s'))
    throw new Error('Field meter leaked into game');
  writeFileSync(process.argv[2] || 'SunsetBay.html', html);
}
