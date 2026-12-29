import type { Vehicle } from '../../modules/simulation/sim.ts';
import type { Save } from '../../modules/simulation/sim.ts';
declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
type AudioScene = {
  p: { x: number; z: number; speed?: number };
  inside: number | null;
  foot: boolean;
  ride: unknown;
  paused: boolean;
};
import { tireFeedback } from './tireFeedback.ts';

// All sounds, including the two local stations, are synthesized at runtime.
export function sound(save: Save) {
  let ctx: AudioContext,
    noiseBuffer: AudioBuffer,
    main: GainNode,
    gameplay: GainNode,
    environment: ReturnType<typeof soundscape>,
    engine: [OscillatorNode, OscillatorNode, OscillatorNode],
    filter: BiquadFilterNode,
    vol: GainNode,
    siren: GainNode,
    wail: OscillatorNode,
    hiss: GainNode,
    wind: GainNode,
    road: GainNode,
    air: BiquadFilterNode,
    tread: BiquadFilterNode,
    squeal: OscillatorNode,
    skidFilter: BiquadFilterNode,
    exhaust: GainNode,
    lastGear = 0,
    radioBus: GainNode,
    beat = 0,
    next = 0;
  const gain = (to: AudioNode, v = 0) => {
    let g = ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  };
  function osc(type: OscillatorType, hz: number, to: AudioNode, when = ctx.currentTime) {
    let o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    o.connect(to);
    o.start(when);
    return o;
  }
  function start() {
    if (!save.audio) return;
    if (ctx) {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      return;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      ctx = new Context();
    } catch {
      return;
    }
    main = gain(ctx.destination, 0.32);
    // Game loops fade out on pause. A deliberately triggered dialogue or
    // result chime still has its own short path through the master volume.
    gameplay = gain(main, 0);
    radioBus = gain(gameplay, 0.65);
    vol = gain(gameplay);
    siren = gain(gameplay);
    filter = ctx.createBiquadFilter();
    filter.frequency.value = 240;
    filter.connect(vol);
    // A combustion pulse train plus a detuned second bank, with an independent
    // intake harmonic. Pitch follows crankshaft speed across shifts.
    const pulse = ctx.createPeriodicWave(
      new Float32Array(11),
      new Float32Array([0, 0.41, 0.71, 0.24, 0.93, 0.18, 0.38, 0.14, 0.27, 0.12, 0.06]),
    );
    engine = [osc('sine', 28, filter), osc('sine', 28, filter), osc('triangle', 56, gain(filter, 0.39))];
    engine[0].setPeriodicWave(pulse);
    engine[1].setPeriodicWave(pulse);
    exhaust = gain(filter);
    wail = osc('sine', 520, siren);
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    noiseBuffer = buf;
    const a = buf.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    function band(type: BiquadFilterType, hz: number, q: number, out: AudioNode) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      noise.connect(f);
      f.connect(out);
      return f;
    }
    hiss = gain(gameplay);
    skidFilter = band('bandpass', 1160, 2.4, hiss);
    squeal = osc('sine', 902, gain(hiss, 0.109));
    band('bandpass', 165, 0.89, exhaust);
    noise.start();
    wind = gain(gameplay);
    air = band('lowpass', 760, 0.17, wind);
    road = gain(gameplay);
    tread = band('bandpass', 790, 0.42, road);
    environment = soundscape(buf);
    next = ctx.currentTime;
    ctx.resume().catch(() => {});
  }
  function tone(
    hz: number,
    t: number,
    duration: number,
    level = 0.27,
    type: OscillatorType = 'sine',
    to = main,
    end = 0,
  ) {
    const env = gain(to),
      n = osc(type, hz, env, t);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    if (end) n.frequency.exponentialRampToValueAtTime(end, t + duration);
    n.stop(t + duration + 0.01);
    n.onended = () => {
      n.disconnect();
      env.disconnect();
    };
    return n;
  }
  function tune(error: number) {
    if (!ctx || !save.audio) return;
    const t = ctx.currentTime;
    tone(620 - error * 21, t, 0.075, 0.09, 'triangle', main, 362);
    if (!error) {
      tone(880, t, 0.19, 0.14);
      tone(1320, t + 0.071, 0.28, 0.113);
    } else tone(95 + error * 11, t, 0.08, 0.047, 'sawtooth', main, 240);
  }
  // A single, replaceable recording. Stop scheduled pulses too, including
  // those whose start time has not arrived when a player skips ahead.
  const signal = new Set<AudioScheduledSourceNode>();
  function stopSignal() {
    for (const node of signal) {
      node.disconnect();
      node.stop();
    }
    signal.clear();
  }
  function track(node: AudioScheduledSourceNode) {
    signal.add(node);
    node.addEventListener('ended', () => signal.delete(node), { once: true });
  }
  function cue(type: string, strength = 1) {
    if (!ctx || !save.audio) return;
    const t = ctx.currentTime;
    if (type === 'pulse' || type === 'rain' || type === 'hoist' || type === 'bird' || type === 'recorder') {
      stopSignal();
      if (type === 'recorder') {
        // The cassette latch and return spring. Both stop with the dialog.
        track(tone(510, t, 0.045, 0.14, 'triangle', main, 86));
        track(tone(285, t + 0.105, 0.072, 0.12, 'triangle', main, 62));
        return;
      }
      if (type === 'bird') {
        track(tone(1780, t, 0.17, 0.092, 'sine', main, 2710));
        track(tone(1780, t + 0.42, 0.26, 0.035, 'sine', main, 2710));
        return;
      }
      if (type === 'rain') {
        const rain = ctx.createBufferSource(),
          band = ctx.createBiquadFilter(),
          level = gain(main);
        rain.buffer = noiseBuffer;
        band.type = 'bandpass';
        band.frequency.value = 2600;
        rain.connect(band).connect(level);
        level.gain.linearRampToValueAtTime(0.14, t + 0.06);
        level.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
        rain.start(t);
        rain.stop(t + 1.62);
        track(rain);
      } else if (type === 'hoist') {
        track(tone(126, t, 0.87, 0.11, 'triangle', main, 273));
        for (const dt of [0.1, 0.23, 0.34]) track(tone(2140, t + dt, 0.13, 0.057, 'sine', main, 1530));
      }
      const start = t + (type === 'pulse' ? 0 : 0.44);
      for (const dt of [0, 0.32, 0.64])
        track(tone(730, start + dt, dt === 0.64 ? 0.73 : 0.15, 0.14, 'triangle'));
      return;
    }
    if (type === 'hit') {
      tone(136, t, 0.1 + strength * 0.17, 0.54 * strength, 'triangle', main, 25);
      tone(384, t, 0.084, 0.147 * Math.sqrt(strength), 'sawtooth', main, 29);
      return;
    }
    let notes = {
      passed: [660, 988],
      won: [440, 554, 659, 880, 1109],
      failed: [330, 247, 165],
      tape: [783, 988, 1175],
      switch: [523, 784],
    }[type] || [660];
    notes.forEach((n, i) => tone(n, t + i * 0.085, 0.31, 0.22));
  }
  function music(t: number) {
    const b = save.radio === 1,
      l = b ? 0.145 : 0.18;
    if (t - next > 0.4) next = t + 0.02;
    while (next < t + 0.13) {
      let step = beat % 16,
        bar = (beat >> 4) % 4,
        n = (b ? [45, 41, 48, 43] : [43, 47, 40, 45])[bar]!;
      const play = (m: number, t: number, d: number, v: number, type: OscillatorType) =>
        tone(440 * Math.pow(2, (m - 69) / 12), t, d, v, type, radioBus);
      if (step % 4 === 0) tone(128, next, 0.21, 0.39, 'sine', radioBus, 32);
      if (step % 4 === 2) play(n - 12, next, 0.3, 0.28, 'triangle');
      if (step % 8 === 0)
        [0, 7, 12, bar === 0 ? 15 : 16].forEach((a, i) =>
          play(n + a, next + i * 0.016, l * 10, 0.082, 'triangle'),
        );
      if (step % 2 === (b ? 1 : 0))
        play(
          n + 12 + (b ? [0, 7, 12, 15, 19, 12, 7, 3] : [7, 14, 10, 7, 12, 7, 10, 14])[step >> 1]!,
          next,
          l * 2.2,
          0.086,
          'sine',
        );
      next += l;
      beat++;
    }
  }
  const set = (p: AudioParam, v: number, t: number) => p.setTargetAtTime(v, t, 0.05);

  function soundscape(grains: AudioBuffer) {
    // One decorrelated stereo noise bed, filtered in parallel. Slow changes
    // in bandwidth give breakers a receding tail without tonal oscillators.
    const bed = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 3.23), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const channel = bed.getChannelData(c);
      for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = bed;
    noise.loop = true;
    const layer = (type: BiquadFilterType, hz: number, q: number) => {
      const volume = gain(gameplay);
      const band = ctx.createBiquadFilter();
      band.type = type;
      band.frequency.value = hz;
      band.Q.value = q;
      noise.connect(band);
      band.connect(volume);
      let previous = 0,
        cutoff = hz;
      return (amount: number, freq: number) => {
        const t = ctx.currentTime;
        if (amount !== previous) set(volume.gain, amount, t);
        previous = amount;
        if (amount > 0 && Math.abs(freq - cutoff) > 1) {
          set(band.frequency, freq, t);
          cutoff = freq;
        }
      };
    };
    const swell = layer('lowpass', 460, 0.1);
    const foam = layer('bandpass', 1240, 0.47);
    const shower = layer('bandpass', 2200, 0.4);
    const room = layer('bandpass', 370, 0.72);
    noise.start();

    // All one-shots share the engine's existing mono noise sample. Play
    // different slices through short envelopes, then release their nodes.
    function brush(
      t: number,
      hz: number,
      level: number,
      duration: number,
      q = 0.7,
      type: BiquadFilterType = 'bandpass',
    ) {
      const source = ctx.createBufferSource();
      const band = ctx.createBiquadFilter();
      const out = gain(gameplay);
      source.buffer = grains;
      band.type = type;
      band.frequency.value = hz;
      band.Q.value = q;
      source.connect(band);
      band.connect(out);
      const rise = Math.min(0.028, duration * 0.085);
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(level, t + rise);
      out.gain.exponentialRampToValueAtTime(0.00001, t + duration);
      source.start(t, Math.random() * (grains.duration - duration), duration);
      source.onended = () => {
        source.disconnect();
        band.disconnect();
        out.disconnect();
      };
    }

    let before: number | undefined,
      x: number,
      z: number,
      previousRoom: number | null,
      steps = 0.45,
      side = 1,
      nextDrop = 0,
      nextSpray = 0,
      nextRoom = 0;
    const stop = () => {
      before = undefined;
      steps = 0.45;
    };
    const unit = (v: number) => Math.min(1, Math.max(0, v));
    function mix(g: AudioScene, wet: number, rain: number) {
      const t = ctx.currentTime,
        p = g.p;
      const interior = g.inside,
        outside = interior == null;
      if (interior !== previousRoom) {
        previousRoom = interior;
        nextRoom = t + 0.24;
        stop();
      }
      const speed = Math.abs(p.speed || 0);
      const walk = g.foot && !g.ride;
      const shore = outside ? unit((p.x + 37) / 77) : 0;
      const breaker = 0.5 + 0.5 * Math.sin(t * 1.02 + 0.74 * Math.sin(t * 0.39));
      const tide = shore * shore * (g.ride ? 0.7 : walk ? 1 : 0.67);
      const coastal = tide * (0.48 + 0.52 * breaker);
      swell(0.154 * coastal, 292 + 620 * breaker);
      foam(0.039 * coastal * breaker, 939 + 930 * breaker);
      shower(rain * (outside ? (walk ? 0.078 : 0.054) : 0.019), outside ? 2460 : 776);

      const hum = 0.86 + 0.14 * Math.sin(t * 0.77);
      if (interior === 0) {
        // Distant voices and soft reflections in the tiled lobby.
        room(0.058 * hum, 406 + 96 * Math.sin(t * 1.7));
      } else if (interior === 1) {
        // Workshop ventilation and irregular pneumatic tool releases.
        room(0.106 * hum, 156 + 21 * Math.sin(t * 3.5));
        if (t > nextRoom) {
          brush(t, 1240, 0.092, 0.36);
          brush(t + 0.27, 528, 0.16, 0.084, 1.45);
          nextRoom = t + 4.1 + Math.random() * 4;
        }
      } else if (interior === 2) {
        // Soft tape hiss and a muffled, off-mic rhythm in the booth.
        room(0.013 * hum, 1830);
        if (t > nextRoom) {
          brush(t, 137, 0.29, 0.27, 1.38);
          brush(t + 0.31, 871, 0.039, 0.105);
          nextRoom = t + 0.625;
        }
      } else {
        room(g.ride ? 0.063 * hum : 0.036 * (1 - shore), g.ride ? 293 : 196);
      }
      if (outside && rain > 0.08 && t > nextDrop) {
        brush(t, 1140 + Math.random() * 2650, rain * (0.019 + Math.random() * 0.038), 0.067);
        nextDrop = t + (0.055 + Math.random() * 0.24) / rain;
      }
      // Distance, rather than key state, keeps footsteps silent at a wall.
      const delta = before === undefined ? 0 : t - before;
      const travel = delta > 0 ? Math.hypot(x - p.x, z - p.z) : 0;
      before = t;
      x = p.x;
      z = p.z;
      if (!walk || speed < 0.35 || delta > 0.22 || travel > 1.55) {
        steps = 0.45;
        return;
      }
      const run = unit((speed - 3) / 3.9);
      steps += travel / (0.989 + run * 0.606);
      if (steps < 1) return;
      steps %= 1;
      side = -side;
      const sand = outside && x > 14;
      const carpet = interior === 0 && Math.abs(x) < 1.82 && z > -1;
      const soft = sand || carpet;
      const stride = (0.9 + 0.18 * run + 0.052 * side) * (0.9 + Math.random() * 0.18);
      const surface = sand ? 765 : carpet ? 492 : interior === 2 ? 578 : 1130;
      brush(t, soft ? 144 : 192, (soft ? 0.25 : 0.42) * stride, 0.131, 0.51, 'lowpass');
      brush(t + 0.013, surface * stride, (soft ? 0.073 : 0.137) * stride, soft ? 0.2 : 0.126, 0.57);
      if (outside && !sand && wet > 0.12) brush(t + 0.022, 2150, 0.078 * wet, 0.157);
    }
    function splash(amount: number) {
      const t = ctx.currentTime;
      if (ctx.state !== 'running' || amount <= 0.05 || t <= nextSpray) return;
      brush(t, 646 + amount * 1360, amount * 0.16, 0.26 + Math.random() * 0.2, 0.49);
      nextSpray = t + (0.34 + Math.random() * 0.54) / (0.61 + amount);
    }
    return { mix, stop, splash };
  }

  function ambience(g: AudioScene, wet = 0, rain = 0) {
    // Never create or wake an audio context from the animation loop.
    if (!environment) return;
    if (!save.audio || g.paused || ctx.state !== 'running') {
      environment.stop();
      return;
    }
    environment.mix(g, wet, rain);
  }

  function update(
    car: Vehicle,
    onFoot: boolean,
    distance: number,
    paused: boolean,
    tires?: ReturnType<typeof tireFeedback>,
  ) {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (!save.audio && signal.size) stopSignal();
    main.gain.setTargetAtTime(save.audio ? (paused ? 0.18 : 0.34) : 0, t, 0.014);
    gameplay.gain.setTargetAtTime(paused || !save.audio ? 0 : 1, t, 0.022);
    if (paused || !save.audio) {
      set(hiss.gain, 0, t);
      set(road.gain, 0, t);
      environment.stop();
      return;
    }
    const v = Math.abs(car.speed),
      throttle = car.throttle || 0;
    const crank = (car.rpm || 850) / 60;
    const base = crank * [1, 0.87, 1.12][save.selected || 0]!;
    const unloaded = car.shifting > 0;
    tires ??= tireFeedback(car, car.wet, !onFoot);
    if (!onFoot && lastGear > 0 && car.gear > lastGear) tone(128, t, 0.115, 0.095, 'triangle', gameplay, 54);
    lastGear = car.gear;
    set(engine[0].frequency, base, t);
    set(engine[1].frequency, base * 1.007 + 0.43, t);
    set(engine[2].frequency, base * (car.boost ? 4.01 : 2.01), t);
    set(filter.frequency, 123 + base * 2.65 + 244 * throttle + (car.boost ? 341 : 0), t);
    set(exhaust.gain, 0.19 + throttle * 0.51, t);
    set(vol.gain, onFoot ? 0 : (0.057 + 0.072 * throttle + base * 0.0004) * (unloaded ? 0.53 : 1), t);
    set(skidFilter.frequency, 805 + v * 21 + 86 * Math.sin(t * 19), t);
    set(squeal.frequency, 763 + v * 10.6 + 29 * Math.sin(t * 31), t);
    set(hiss.gain, onFoot ? 0 : tires.smoke * 0.33, t);
    set(air.frequency, 423 + v * 21, t);
    set(wind.gain, onFoot ? 0 : v * 0.0041 + (car.boost ? 0.112 : 0), t);
    set(tread.frequency, 645 + v * 22 + tires.water * 1120, t);
    set(road.gain, onFoot ? 0 : tires.roll * 0.041 + tires.spray * 0.2, t);
    if (!onFoot) environment.splash(tires.spray);
    set(siren.gain, Math.max(0, 1 - distance / 95) * 0.136, t);
    set(wail.frequency, 690 + 200 * Math.sin(t * 5), t);
    set(radioBus.gain, save.radio ? 0.74 : 0, t);
    if (save.radio) music(t);
  }
  return {
    start,
    cue,
    stopSignal,
    tune,
    ambience,
    update,
    silence: () => {
      stopSignal();
      if (ctx) ctx.suspend().catch(() => {});
    },
  };
}
