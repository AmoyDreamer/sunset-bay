const unit = (n: number) => Math.max(0, Math.min(n, 1));
function smooth(low: number, high: number, n: number) {
  const t = unit((n - low) / (high - low));
  return t * t * (3 - 2 * t);
}

// The physics step already filters slip on both axles. Using it directly keeps
// the release tail independent of render rate and of the current key state.
export function tireFeedback(
  car: { speed: number; wet?: number; x?: number; slip?: number },
  wet = car.wet || 0,
  driving = true,
) {
  const speed = driving ? Math.abs(car.speed) : 0;
  const roll = unit(speed / 26);
  const road = driving && (car.x ?? 0) <= 14;
  const skid = road ? smooth(3, 7, speed) * unit(((car.slip || 0) - 0.08) / 0.74) : 0;
  // Both the post-rain preset (0.68) and showers (1) suppress dry squeal.
  // Rolling through water still makes a lighter wake even at full grip.
  const water = road ? smooth(0.06, 0.68, wet) : 0;
  const smoke = skid * (1 - water);
  const mist = skid * water;
  const wake = water * smooth(5, 30, speed) * (0.25 + 0.31 * unit(wet));
  const spray = wake + mist * (1 - wake);
  return { roll, water, smoke, spray, tracks: smoke > 0.12 };
}
