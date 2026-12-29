import type { Vehicle } from '../../../modules/simulation/sim.ts';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// The car origin is the midpoint between axles at street level. Units are metres.
const V = T.Vector3;
const shellCache = new Map(),
  paints = new Map<string, T.MeshStandardMaterial>();
const regular = { vertexColors: true, side: T.DoubleSide };
const trim = new T.MeshStandardMaterial({ ...regular, roughness: 0.57, metalness: 0.18 });
const glass = new T.MeshPhysicalMaterial({
  ...regular,
  roughness: 0.105,
  metalness: 0.28,
  clearcoat: 0.91,
  clearcoatRoughness: 0.08,
  envMapIntensity: 1.68,
});
// A small object-space height field breaks up the clear coat in the rain.
// The derivative filter suppresses sub-pixel drops on distant body panels.
const beading = `
  uniform float rainFilm;
  float dropHeight(vec2 p) {
    vec2 cell=floor(p);
    vec3 rnd=fract(cell.xyx*vec3(.0931,.103,.0973));
    rnd+=dot(rnd,rnd.yzx+32.87);
    rnd=fract((rnd.xxy+rnd.yzz)*rnd.zyx);
    vec2 d=fract(p)-.21-.58*rnd.xy;
    float r=.047+.14*rnd.z*rnd.z;
    return (1.-smoothstep(.0,r*r,dot(d,d)))*smoothstep(.12,.73,rnd.z);
  }
  vec3 beads(vec3 surfaceN,vec3 local,vec3 eye) {
    if(rainFilm<.01) return surfaceN;
    vec2 tex=vec2(local.x+.58*local.y,local.z-.82*local.y);
    float mask=rainFilm*(1.-smoothstep(.002,.009,length(fwidth(tex))));
    float bump=dropHeight(tex*36.)+.37*dropHeight(tex*79.+.31);
    vec3 ax=dFdx(eye),ay=dFdy(eye);
    vec3 a=cross(ay,surfaceN),b=cross(surfaceN,ax);
    float area=dot(ax,a);
    vec3 slope=(a*dFdx(bump)+b*dFdy(bump))*sign(area)/max(1e-9,abs(area));
    return normalize(surfaceN-mask*.00083*slope);
  }
`;
function makeGlazing(weather: { value: number } | null) {
  const material = glass.clone();
  material.transparent = true;
  material.depthWrite = false;
  material.forceSinglePass = true;
  material.opacity = 0.76;
  material.roughness = 0.078;
  material.metalness = 0.14;
  material.clearcoat = 0.96;
  material.clearcoatRoughness = 0.047;
  material.envMapIntensity = 1.56;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rainFilm = weather!;
    const vary = 'varying vec3 pane;\n';
    shader.vertexShader =
      vary +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n pane = position;');
    shader.fragmentShader =
      vary +
      beading +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_begin>',
          `
        #include <normal_fragment_begin>
        normal=beads(normal,pane,-vViewPosition);
        nonPerturbedNormal=normal;
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
        diffuseColor.a=mix(diffuseColor.a*.89,.978,edge);
        outgoingLight*=vec3(.88,.98,1.05);
        #include <opaque_fragment>
      `,
        );
  };
  return material;
}
const metal = new T.MeshStandardMaterial({
  ...regular,
  roughness: 0.218,
  metalness: 0.81,
  envMapIntensity: 1.54,
});
// Brushed brake discs and heat-tinted stainless rims on the exhaust tips
// use object coordinates so the finish follows the part as it turns.
metal.onBeforeCompile = (shader) => {
  const varying = 'varying vec3 machined;\n';
  shader.vertexShader =
    varying +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n machined = position;');
  shader.fragmentShader =
    varying +
    shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
    #include <roughnessmap_fragment>
    float radius=length(machined.yz);
    float disc=smoothstep(.038,.068,radius)*(1.-smoothstep(.176,.195,radius));
    float fade=1.-smoothstep(.0007,.0045,fwidth(radius));
    float grooves=.5+.5*cos(radius*1940.);
    roughnessFactor+=disc*(.052+.106*grooves*fade);
    float hot=smoothstep(2.313,2.36,machined.z)*smoothstep(.51,.575,abs(machined.x))*(1.-smoothstep(.29,.377,machined.y));
    diffuseColor.rgb*=mix(vec3(1.),vec3(.84,.88,1.03),hot);
    roughnessFactor=mix(roughnessFactor,.139,hot);
  `,
    );
};

// Traffic shares a single buffer for rubber, spokes, glass and underbody.
// Rotate only the machined discs. The shader program is common to the fleet,
// with the phase kept per vehicle so stopped wheels do not keep turning.
function trafficTrim(phase: { value: T.Vector3 } | null) {
  const mat = trim.clone();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wheelPhase = phase!;
    shader.vertexShader =
      'uniform vec3 wheelPhase; attribute float wheelFace;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        if (wheelFace>0.5) {
          vec2 hub=vec2(.345,sign(position.z)*1.36);
          vec2 xy=position.yz-hub;
          transformed.yz=hub+mat2(wheelPhase.x,wheelPhase.y,-wheelPhase.y,wheelPhase.x)*xy;
          vColor.rgb=mix(vColor.rgb,vec3(.188,.18,.202),wheelPhase.z);
        }
      `,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      float windowMask=step(.024,diffuseColor.b-diffuseColor.r);
      roughnessFactor=mix(roughnessFactor,.135,windowMask);
    `,
    );
  };
  return mat;
}
const lit = new T.MeshBasicMaterial({ ...regular, toneMapped: false });
// Remote cars can first hit the brakes mid-frame, while several software
// draws are still ahead of us. Both states use the same program so this
// transition never needs another shader link or synchronous diagnostics.
function rearLights(gain: number) {
  const material = lit.clone();
  material.color.setScalar(0.78);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rearGain = { value: gain };
    shader.vertexShader =
      'uniform float rearGain;\n' +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nif(position.z>2.22)vColor.rgb*=rearGain;',
      );
  };
  return material;
}
const trafficLamp = rearLights(1);
const trafficBrake = rearLights(4.44);
const white = 0xffffff,
  tire = 0x28282b,
  night = 0x10101a,
  ink = 0x07070e;
const axle = 1.36,
  wheelR = 0.345,
  archR = 0.384;
const lerp = T.MathUtils.lerp;
function bodyFinish(color: T.ColorRepresentation, detail: boolean) {
  const key = new T.Color(color).getHexString() + detail;
  if (!paints.has(key)) {
    paints.set(
      key,
      detail
        ? new T.MeshPhysicalMaterial({
            ...regular,
            color,
            roughness: 0.176,
            metalness: 0.301,
            clearcoat: 0.78,
            clearcoatRoughness: 0.105,
            envMapIntensity: 1.31,
          })
        : new T.MeshStandardMaterial({ ...regular, color, roughness: 0.32, metalness: 0.22 }),
    );
    if (detail)
      paints.get(key)!.onBeforeCompile = (shader) => {
        const varyings = 'varying vec3 lacquer, coatRight, coatUp;\n';
        shader.vertexShader =
          varyings +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n lacquer = position; coatRight=normalMatrix[0]; coatUp=normalMatrix[1];',
          );
        shader.fragmentShader =
          varyings +
          beading +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `
          #include <color_fragment>
          // Fine metallic flecks in object space, suppressed beyond their resolving distance.
          vec3 grain = fract(floor(lacquer * 517.) * vec3(.1031,.1099,.1073));
          grain += dot(grain,grain.yzx+33.33);
          float flake = fract((grain.x+grain.y)*grain.z)-.5;
          float detailFade = 1.-smoothstep(.001,.013,length(fwidth(lacquer)));
          diffuseColor.rgb *= 1. + flake * detailFade * .105;
          float rear = smoothstep(2.13,2.27,lacquer.z);
          float contour = smoothstep(.325,.54, lacquer.y);
          // Under-cut sill and wheel arches receive less sky light.
          float arch=length(vec2(lacquer.y-.345,abs(lacquer.z)-1.36));
          float archAO=smoothstep(.365,.49,arch);
          float shadow=smoothstep(.14,.75,lacquer.y);
          diffuseColor.rgb*=mix(.79,1.,archAO);
          diffuseColor.rgb *= mix(.73,1.15,shadow) * mix(1.,.8+.6*contour,rear);
          float sill = smoothstep(.91,1.,abs(lacquer.x));
          diffuseColor.rgb *= 1.-.16*sill*exp(-abs(lacquer.y-.39)*17.);
        `,
            )
            .replace(
              '#include <normal_fragment_begin>',
              `
          #include <normal_fragment_begin>
          // A shallow crown across the rear fascia bends the reflected skyline.
          vec3 camber = coatRight*(.09*lacquer.x)+coatUp*(.069*sin(lacquer.y*25.+.31)+.038);
          normal=beads(normalize(normal+rear*camber),lacquer,-vViewPosition);
          nonPerturbedNormal=normal;
        `,
            )
            .replace(
              '#include <opaque_fragment>',
              `
              // Under the clearcoat the metallic base is deeper at oblique
              // angles, with a thin glancing reflection along each shoulder.
              float face=clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.);
              vec3 ray=transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition),normal),viewMatrix);
              float sky=smoothstep(-.23,.24,ray.y);
              float rim=pow(1.-face,3.);
              outgoingLight*=mix(.89,1.04,sky)*(1.-.123*rim);
              outgoingLight+=vec3(.054,.064,.083)*rim*(.29+.71*sky);
              #include <opaque_fragment>
            `,
            );
      };
  }
  return paints.get(key)!;
}

// Bake each finish as one buffer. Different cars share the tooling and have their own lacquer.
class Parts {
  pieces: T.BufferGeometry[] = [];
  add(geometry: T.BufferGeometry, color: T.ColorRepresentation = white) {
    // Keep loft, lathe and cylinder vertices shared. Give unindexed
    // primitives explicit indices so every finish still merges in one draw.
    const g = geometry;
    if (!g.index) {
      const ids = new Uint16Array(g.attributes.position!.count);
      for (let i = 0; i < ids.length; i++) ids[i] = i;
      g.setIndex(new T.BufferAttribute(ids, 1));
    }
    g.deleteAttribute('uv');
    const c = new T.Color(color),
      colors = new Float32Array(3 * g.attributes.position!.count);
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = c.r;
      colors[i + 1] = c.g;
      colors[i + 2] = c.b;
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    this.pieces.push(g);
  }
  box(
    color: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    r = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const g = r ? new RoundedBoxGeometry(w, h, l, 1, r) : new T.BoxGeometry(w, h, l);
    this.add(g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z), color);
  }
  panel(color: T.ColorRepresentation, ...points: number[][]) {
    const g = new T.BufferGeometry().setFromPoints(points.map((p) => new V(...p)));
    const index = [];
    for (let i = 2; i < points.length; i++) index.push(0, i - 1, i);
    g.setIndex(index);
    g.computeVertexNormals();
    this.add(g, color);
  }
  loft(color: T.ColorRepresentation, rows: number[][][]) {
    const n = rows[0]!.length,
      g = new T.BufferGeometry().setFromPoints(rows.flat().map((p) => new V(...p)));
    const index = [];
    for (let j = 1; j < rows.length; j++)
      for (let i = 1; i < n; i++) {
        const a = (j - 1) * n + i - 1;
        index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    g.setIndex(index);
    g.computeVertexNormals();
    this.add(g, color);
  }
  line(color: T.ColorRepresentation, r: number, ...points: number[][]) {
    for (let i = 1; i < points.length; i++) {
      const v = new V(...points[i - 1]!),
        w = new V(...points[i]!);
      const g = new T.CylinderGeometry(r, r, v.distanceTo(w), r < 0.014 ? 4 : 6, 1, true);
      g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), w.clone().sub(v).normalize()));
      this.add(g.translate(...v.lerp(w, 0.5).toArray()), color);
    }
  }
  bake() {
    return this.pieces.length ? mergeGeometries(this.pieces) : null;
  }
}
function symmetry(half: number[][]) {
  return [
    ...half
      .slice(1)
      .reverse()
      .map(([x, y, z]) => [-x!, y!, z!]),
    ...half,
  ];
}

// A stamped rear panel with a rolled upper edge. The lights, grille, painted
// return and trim all follow the same crown, including around the corners.
function sportTail(paint: Parts, dark: Parts, chrome: Parts, glass: Parts, lamps: Parts, brakes: Parts) {
  const crown = (x: number) => 2.309 - 0.037 * x * x - 0.031 * x ** 8;
  const pt = (x: number, y: number, d = 0) => [x, y, crown(x) + d];
  const samples = (n: number, fn: (v: number) => number[][]) =>
    Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  const shell = (mat: Parts, c: number, fn: (v: number) => number[][], n = 42) =>
    mat.loft(
      c,
      samples(n, (t) => fn((t - 0.5) * 1.986)),
    );
  shell(paint, white, (x) => {
    const lip = 0.022 * x * x - 0.059 * x ** 14;
    return [
      [x, 0.812, 2.134],
      [x, 0.846 + lip * 0.32, 2.192],
      pt(x, 0.865 + lip, -0.052),
      pt(x, 0.871 + lip, -0.031),
      pt(x, 0.867 + lip, -0.016),
      pt(x, 0.853 + lip, -0.004),
      pt(x, 0.828 + lip, 0.002),
      pt(x, 0.793 + lip),
      pt(x, 0.782 + lip, -0.016),
      pt(x, 0.766 + lip, -0.06),
    ];
  });
  shell(glass, 0x100f18, (x) => [
    pt(x * 0.968, 0.795 + 0.02 * x * x, -0.023),
    pt(x * 0.968, 0.769, -0.013),
    pt(x * 0.968, 0.636, -0.016),
    pt(x * 0.968, 0.521, -0.024),
  ]);
  shell(paint, white, (x) => {
    const kick = 0.047 * x * x;
    return [
      pt(x, 0.49 + kick, -0.045),
      pt(x, 0.531 + kick),
      pt(x, 0.527 + kick, 0.015),
      pt(x, 0.511 + kick, 0.026),
      pt(x, 0.456 + kick, 0.028),
      pt(x, 0.408 + kick, 0.019),
      pt(x, 0.379 + kick, 0.004),
      pt(x, 0.358 + kick, -0.012),
      pt(x, 0.337 + kick, -0.077),
    ];
  });
  shell(dark, 0x17181f, (x) => [
    pt(x, 0.4 + 0.027 * x * x, -0.04),
    pt(x, 0.36, -0.017),
    pt(x, 0.277, -0.016),
    pt(x, 0.164, -0.045),
    pt(x, 0.134, -0.091),
    pt(x, 0.125, -0.27),
  ]);
  // The outer sail rises from the bumper and returns around the tail lamp.
  for (const s of [-1, 1]) {
    const f = (x: number, y: number, d = 0) => pt(s * x, y, d);
    paint.loft(
      white,
      samples(14, (t) => {
        const x = 0.898 + 0.056 * t,
          y = 0.565 + 0.236 * t;
        return [
          f(x, y, -0.049),
          f(x + 0.008, y, 0.002),
          f(x + 0.022, y, 0.017),
          f(0.974, y, 0.013),
          f(0.991, y, -0.005),
          f(0.998, y, -0.041),
          [s * 1.005, y, 2.112],
        ];
      }),
    );
    paint.box(white, s * 0.974, 0.612, 2.21, 0.048, 0.411, 0.081, 0.017);
    dark.box(ink, s * 0.94, 0.268, 2.228, 0.101, 0.254, 0.095, 0.012);
    paint.loft(
      white,
      [
        [s * 0.954, 0.407, 2.217],
        [s * 0.966, 0.521, 2.225],
        [s * 0.966, 0.798, 2.225],
        [s * 0.962, 0.836, 2.218],
      ].map(([x, y, z]) => [
        [s * 0.902, y!, 2.204],
        [x!, y!, z!],
        [s * 0.991, y!, 2.229],
        [s * 1.003, y!, 2.166],
      ]),
    );
    // Return vents in the bumper, edge-lit reflectors, and the reverse lamps.
    const lower = (x: number, y: number, d = 0.034) => f(x, y + 0.047 * x * x, d);
    dark.loft(
      ink,
      samples(18, (t) => [lower(0.297 + 0.644 * t, 0.486), lower(0.362 + 0.55 * t, 0.393)]),
    );
    for (let i = 0; i < 15; i++) {
      const x = 0.355 + i * 0.026;
      dark.panel(
        0x49404a,
        lower(x, 0.475, 0.037),
        lower(x + 0.006, 0.475, 0.037),
        lower(x + 0.038, 0.401, 0.037),
        lower(x + 0.032, 0.401, 0.037),
      );
    }
    dark.loft(
      0x302932,
      samples(10, (t) => [lower(0.371 + 0.37 * t, 0.451, 0.038), lower(0.371 + 0.37 * t, 0.445, 0.038)]),
    );
    glass.panel(
      0x64091c,
      lower(0.731, 0.474, 0.039),
      lower(0.924, 0.474, 0.039),
      lower(0.897, 0.409, 0.039),
      lower(0.756, 0.409, 0.039),
    );
    lamps.panel(
      0xd01a26,
      lower(0.735, 0.471, 0.04),
      lower(0.92, 0.471, 0.04),
      lower(0.907, 0.452, 0.04),
      lower(0.745, 0.452, 0.04),
    );
    chrome.panel(
      0x908d91,
      lower(0.759, 0.441, 0.04),
      lower(0.902, 0.441, 0.04),
      lower(0.894, 0.417, 0.04),
      lower(0.765, 0.417, 0.04),
    );
    // Two tapered, continuous light guides with a prism array behind them.
    // The running lights are red, the brake filaments are a hotter colour.
    function lens(a: number, b: number, d: number) {
      const u = 0.119 + 0.798 * a + (0.038 - 0.074 * a) * b;
      return f(
        u,
        0.727 + 0.031 * a + 0.011 * Math.sin(a * Math.PI) - b * (0.144 - 0.017 * a),
        d + 0.007 * Math.sin(b * Math.PI),
      );
    }
    const strip = (m: Parts, c: number, a: number, b: number, u: number, v: number, d: number) =>
      m.loft(
        c,
        samples(20, (i) => [lens(lerp(u, v, i), a, d), lens(lerp(u, v, i), b, d)]),
      );
    strip(chrome, 0x5c4049, -0.09, 1.09, -0.011, 1.011, -0.004);
    strip(glass, 0x730819, -0.063, 1.06, -0.006, 1.006, 0);
    strip(glass, 0x210c14, 0.15, 0.86, 0, 1, 0.002);
    strip(chrome, 0xad433d, -0.035, -0.009, 0.009, 0.987, 0.005);
    for (const y of [0.055, 0.826]) {
      strip(brakes, 0xe5001a, y - 0.031, y + 0.157, 0.009, 0.993, 0.007);
      strip(brakes, 0xff553e, y + 0.011, y + 0.092, 0.016, 0.984, 0.009);
      strip(brakes, 0xffad83, y + 0.024, y + 0.054, 0.02, 0.978, 0.01);
    }
    for (const a of [0.01, 0.958]) {
      brakes.panel(
        0xff1723,
        lens(a, 0.098, 0.009),
        lens(a + 0.03, 0.098, 0.009),
        lens(a + 0.03, 0.884, 0.009),
        lens(a, 0.884, 0.009),
      );
    }
    for (let i = 0; i < 3; i++) {
      const a = 0.053 + i * 0.308;
      const top = a + 0.28;
      glass.panel(
        0x850b1c,
        lens(a, 0.29, 0.007),
        lens(top, 0.29, 0.007),
        lens(top - 0.026, 0.738, 0.007),
        lens(a + 0.027, 0.738, 0.007),
      );
      for (let j = 0; j < 9; j++) {
        const u = a + 0.019 + j * 0.028;
        brakes.panel(
          0xd41022,
          lens(u, 0.36, 0.012),
          lens(u + 0.017, 0.36, 0.012),
          lens(u + 0.024, 0.655, 0.012),
          lens(u + 0.011, 0.655, 0.012),
        );
      }
      brakes.panel(
        0xff372d,
        lens(a + 0.02, 0.437, 0.014),
        lens(top - 0.03, 0.437, 0.014),
        lens(top - 0.034, 0.489, 0.014),
        lens(a + 0.024, 0.489, 0.014),
      );
    }
    strip(dark, 0x362f36, 1.19, 1.24, 0.037, 0.954, -0.005);
    // Cut-back diffuser cheeks, rolled double-wall exhaust tips and heat tint.
    dark.box(ink, s * 0.713, 0.254, 2.277, 0.385, 0.196, 0.094, 0.03);
    for (const x of [0.633, 0.793]) {
      const tip = (r: number, z: number, a: number) => [
        s * x + r * Math.cos(a),
        0.244 + r * Math.sin(a),
        z + 0.013 * Math.sin(a),
      ];
      const roll = (m: Parts, c: number, points: number[][]) =>
        m.loft(
          c,
          samples(32, (q) => points.map(([r, z]) => tip(r!, z!, q * 2 * Math.PI))),
        );
      roll(chrome, 0x8b7967, [
        [0.068, 2.277],
        [0.072, 2.323],
        [0.072, 2.351],
      ]);
      roll(chrome, 0x746784, [
        [0.073, 2.325],
        [0.073, 2.335],
      ]);
      roll(chrome, 0xdbc9bd, [
        [0.074, 2.343],
        [0.0745, 2.354],
        [0.071, 2.362],
        [0.065, 2.364],
        [0.061, 2.361],
      ]);
      roll(chrome, 0x756353, [
        [0.061, 2.361],
        [0.0575, 2.352],
        [0.0575, 2.342],
      ]);
      roll(dark, 0x110e13, [
        [0.0575, 2.342],
        [0.054, 2.307],
        [0, 2.307],
      ]);
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12;
        dark.panel(
          ink,
          tip(0.057, 2.346, a),
          tip(0.057, 2.346, a + 0.134),
          tip(0.057, 2.355, a + 0.134),
          tip(0.057, 2.355, a),
        );
      }
    }
    for (const u of [0.072, 0.219, 0.374, 0.484]) {
      const z = 2.345 - 0.053 * u;
      dark.loft(
        0x23242d,
        [-0.009, 0.009].map((d) => [
          [s * u + d, 0.122, z],
          [s * u + d, 0.226, z + 0.009],
          [s * u + d, 0.34, z - 0.018],
          [s * u + d, 0.355, z - 0.17],
          [s * u + d, 0.121, z - 0.26],
          [s * u + d, 0.122, z],
        ]),
      );
      chrome.line(
        0x706e73,
        0.0038,
        [s * u, 0.13, z + 0.009],
        [s * u, 0.226, z + 0.02],
        [s * u, 0.324, z - 0.006],
      );
    }
    dark.line(0x342127, 0.0045, [s * 0.911, 0.181, 2.291], [s * 0.5, 0.158, 2.313], [0, 0.156, 2.316]);
    dark.box(0x08090e, s * 0.935, 0.252, 2.263, 0.048, 0.192, 0.115, 0.019);
    // Recessed quarter vents feed the mid-mounted engine.
    dark.box(ink, s * 0.603, 0.854, 1.829, 0.258, 0.035, 0.402, 0.012, -0.063);
    for (let i = 0; i < 7; i++) {
      const z = 1.668 + i * 0.054;
      paint.box(0xe0dada, s * 0.603, 0.87 + i * 0.0034, z, 0.267, 0.017, 0.026, 0.007, -0.24);
    }
    // Twin milled wing stanchions.
    dark.box(0x18171b, s * 0.534, 0.921, 2.114, 0.047, 0.134, 0.087, 0.008, 0.425);
    for (const x of [0.512, 0.557]) {
      chrome.loft(
        0x39323b,
        [-0.006, 0.006].map((d) => [
          [s * x + d, 0.848, 2],
          [s * x + d, 0.85, 2.129],
          [s * x + d, 0.991, 2.181],
          [s * x + d, 0.989, 2.109],
          [s * x + d, 0.848, 2],
        ]),
      );
    }
    dark.box(night, s * 0.534, 0.866, 2.068, 0.121, 0.034, 0.18, 0.01);
    paint.loft(
      white,
      [0.972, 0.988].map((x) => [
        [s * x, 0.952, 2.058],
        [s * x, 1.025, 2.051],
        [s * x, 1.077, 2.245],
        [s * x, 1.042, 2.292],
        [s * x, 0.975, 2.267],
        [s * x, 0.952, 2.058],
      ]),
    );
    paint.panel(
      white,
      [s * 0.988, 0.952, 2.058],
      [s * 0.988, 1.025, 2.051],
      [s * 0.988, 1.077, 2.245],
      [s * 0.988, 1.042, 2.292],
      [s * 0.988, 0.975, 2.267],
    );
  }
  // Swept airfoil: dark composite lower skin, painted overhanging upper skin.
  const wing = (part: Parts, c: number, section: number[][]) =>
    part.loft(
      c,
      samples(28, (i) => {
        const x = 1.948 * (i - 0.5);
        return section.map(([height, z]) => [x, height! + 0.037 * x ** 4, z! + 0.067 * x * x]);
      }),
    );
  wing(chrome, 0x22232b, [
    [1.003, 1.996],
    [0.983, 2.051],
    [0.974, 2.16],
    [0.984, 2.224],
    [0.998, 2.225],
  ]);
  wing(paint, white, [
    [0.99, 2.004],
    [1.004, 1.997],
    [1.013, 2.047],
    [1.013, 2.116],
    [1.01, 2.186],
    [1.018, 2.226],
    [1.007, 2.233],
    [0.994, 2.225],
  ]);
  brakes.box(0xff1c31, 0, 0.984, 2.227, 0.463, 0.014, 0.012);
  // Three inset chrome chevrons, plate recess and fasteners.
  dark.box(ink, 0, 0.662, 2.301, 0.177, 0.101, 0.017, 0.01);
  for (let i = -1; i <= 1; i++) {
    chrome.box(0xe6e4d9, i * 0.042, 0.661, 2.318, 0.022, 0.068, 0.019, 0.004, 0, 0, -0.417);
    chrome.box(white, i * 0.042, 0.662, 2.329, 0.008, 0.067, 0.003, 0, 0, 0, -0.417);
  }
  dark.box(ink, 0, 0.428, 2.321, 0.458, 0.205, 0.048, 0.016);
  chrome.box(0xada6a0, 0, 0.428, 2.34, 0.424, 0.179, 0.009, 0.004);
  for (const s of [-1, 1]) {
    lamps.box(0xffefcf, s * 0.131, 0.521, 2.346, 0.055, 0.008, 0.01);
    chrome.box(0x646362, s * 0.201, 0.422, 2.346, 0.007, 0.133, 0.006, 0.002);
  }
}

// Interior surfaces live in the opaque trim batch. Seats, windscreen pillars
// and dashboard remain visible through the separately tinted curved glass.
function cockpit(
  dark: Parts,
  chrome: Parts,
  type: string,
  H: number,
  front: number,
  rear: number,
  y: number,
  belt: number,
) {
  const sport = type === 'sport';
  const raised = type === 'suv';
  const top = H - 0.143;
  const dash = y + 0.073;
  const rail = raised ? 1.345 : 0.48;
  const seatZ = raised ? 0.15 : 0.218;
  dark.loft(ink, [
    [
      [-0.76, y + 0.03, front + 0.095],
      [0.76, y + 0.03, front + 0.095],
    ],
    [
      [-0.76, dash, front + 0.31],
      [0.76, dash, front + 0.31],
    ],
    [
      [-0.76, dash - 0.016, -0.381],
      [0.76, dash - 0.016, -0.381],
    ],
    [
      [-0.76, y + 0.075, -0.16],
      [0.76, y + 0.075, -0.16],
    ],
    [
      [-0.8, belt + 0.035, rail],
      [0.8, belt + 0.035, rail],
    ],
  ]);
  dark.box(0x17171a, -0.353, dash + 0.01, -0.556, 0.443, 0.082, 0.221, 0.034);
  dark.add(
    new T.TorusGeometry(0.149, 0.015, 5, 24).rotateX(-0.32).translate(-0.369, dash + 0.087, -0.359),
    ink,
  );
  dark.box(0x262324, -0.369, dash + 0.076, -0.361, 0.253, 0.045, 0.04);
  dark.box(ink, 0, H - 0.099, raised ? -0.521 : -0.338, 0.255, 0.064, 0.045, 0.016);
  dark.line(ink, 0.011, [0, H - 0.084, raised ? -0.521 : -0.338], [0, H - 0.014, raised ? -0.471 : -0.259]);
  for (const s of [-1, 1]) {
    const x = 0.378 * s;
    const jacket = raised ? 0x322620 : 0x201c20;
    const piping = sport ? 0x8d392b : 0x706562;
    // Bolstered seats with a shoulder cut-out and twin-stitched inserts.
    const seat: [number, number, number][] = [
      [y - 0.013, 0.229, -0.067],
      [y + 0.068, 0.249, -0.085],
      [top - 0.161, 0.207, -0.028],
      [top - 0.128, 0.175, -0.003],
      [top - 0.116, 0.108, 0.015],
      [top + 0.016, 0.113, 0.035],
      [top + 0.052, 0.086, 0.047],
    ];
    dark.loft(
      jacket,
      seat.map(([h, w, d]) => {
        const z = seatZ + d;
        return [
          [x - w, h, z],
          [x - w * 0.8, h, z - 0.016],
          [x - w * 0.64, h, z + 0.025],
          [x, h, z + 0.038],
          [x + w * 0.64, h, z + 0.025],
          [x + w * 0.8, h, z - 0.016],
          [x + w, h, z],
          [x + w, h, z + 0.112],
          [x - w, h, z + 0.112],
          [x - w, h, z],
        ];
      }),
    );
    for (const edge of [-1, 1])
      dark.line(
        piping,
        0.004,
        ...seat.slice(0, 4).map(([h, w, d]) => [x + edge * w * 0.78, h, seatZ + d - 0.015]),
      );
    dark.box(0x17181e, x, top - 0.034, seatZ + 0.11, 0.212, 0.191, 0.13, 0.035);
    dark.panel(
      ink,
      [0.755 * s, y, front + 0.117],
      [0.727 * s, dash, front + 0.374],
      [0.738 * s, belt + 0.075, rail],
      [0.8 * s, belt - 0.021, rail],
    );
    dark.line(
      0x37323a,
      0.022,
      [s * 0.595, H - 0.034, raised ? -0.286 : -0.094],
      [s * 0.626, H - 0.029, 0.312],
    );
  }
  if (sport) {
    // Glimpses of the two intake plenums between the rear deck slats.
    dark.box(ink, 0, belt + 0.024, 0.992, 1.37, 0.051, 1.113);
    dark.box(0x731e1a, 0, belt + 0.081, 0.882, 0.376, 0.112, 0.72, 0.029);
    for (const side of [-1, 1]) {
      chrome.box(0xb6b6ad, side * 0.219, belt + 0.132, 0.914, 0.09, 0.044, 0.667, 0.012);
      for (let i = 0; i < 6; i++) {
        const z = 0.6 + i * 0.111;
        chrome.line(
          0x786e67,
          0.031,
          [side * 0.47, belt + 0.061, z],
          [side * 0.391, belt + 0.113, z],
          [side * 0.265, belt + 0.119, z],
        );
      }
    }
  } else {
    const shelf = rear - (raised ? 0.15 : 0.257);
    dark.box(0x191821, 0, belt + 0.012, (shelf + rail) * 0.5, 1.412, 0.057, shelf - rail);
    for (const s of [-1, 1])
      dark.box(0x1a1a20, s * 0.395, belt + 0.147, raised ? 1.266 : 0.69, 0.24, 0.202, 0.113, 0.024);
  }
}

function makeShell(type: string, high: boolean) {
  const suv = type === 'suv',
    sport = type === 'sport',
    police = type === 'police';
  const coupe = type === 'coupe';
  const paint = new Parts(),
    dark = new Parts(),
    chrome = new Parts(),
    lamps = new Parts();
  const windows = high ? new Parts() : dark;
  const greenhouse = high ? new Parts() : dark;
  const tailLights = high ? new Parts() : lamps;
  const rise = suv ? 0.245 : sport ? 0 : 0.12,
    tail = 0.848 + rise,
    nose = 0.566 + rise;
  const roofHeight = suv ? 1.728 : sport ? 1.237 : 1.414;
  // stations along the body: half-width, deck height, shoulder height
  const profile: [number, number, number, number][] =
    sport && high
      ? [
          [-2.254, 0.92, 0.566, 0.56],
          [-2.15, 0.962, 0.588, 0.614],
          [-2.02, 0.992, 0.606, 0.683],
          [-1.82, 1.016, 0.631, 0.761],
          [-1.37, 1.029, 0.682, 0.843],
          [-1.08, 1.001, 0.689, 0.778],
          [-0.73, 0.976, 0.718, 0.747],
          [0.03, 0.952, 0.742, 0.75],
          [0.56, 0.984, 0.767, 0.808],
          [0.98, 1.047, 0.786, 0.866],
          [1.36, 1.069, 0.817, 0.94],
          [1.74, 1.055, 0.822, 0.913],
          [2.08, 1.016, 0.846, 0.862],
          [2.247, 0.963, 0.848, 0.835],
        ]
      : [
          [-2.254, 0.918, 0.566, 0.557],
          [-2.13, 0.982, 0.594, 0.608],
          [-1.82, 0.998, 0.631, 0.756],
          [-1.36, 1.008, 0.673, 0.8],
          [-1, 0.984, 0.696, 0.73],
          [-0.73, 0.968, 0.709, 0.706],
          [0.03, 0.955, 0.738, 0.734],
          [0.56, 0.981, 0.769, 0.769],
          [0.98, 1.024, 0.786, 0.807],
          [1.36, 1.038, 0.808, 0.844],
          [1.81, 1.026, 0.823, 0.846],
          [2.1, 1.011, 0.853, 0.854],
          [2.247, 0.957, 0.848, 0.831],
        ];
  function cross(z: number): [number, number, number] {
    const j = Math.max(
      1,
      profile.findIndex((x) => x[0] >= z - 0.00001),
    );
    const a = profile[j - 1],
      b = profile[j],
      t = (z - a![0]) / (b![0] - a![0]);
    if (!high) return [lerp(a![1], b![1], t), lerp(a![2], b![2], t) + rise, lerp(a![3], b![3], t) + rise];
    // Hermite tangents are measured along the actual station spacing, so
    // the sharp taper at the ends never produces a hump over a wheel arch.
    const prev = profile[j - 2] || a,
      next = profile[j + 1] || b;
    function spline(k: number) {
      const slopeA = (b![k]! - prev![k]!) / (b![0] - prev![0]);
      const slopeB = (next![k]! - a![k]!) / (next![0] - a![0]);
      return (
        lerp(a![k]!, b![k]!, t * t * (3 - 2 * t)) +
        t * (1 - t) * (b![0] - a![0]) * (slopeA * (1 - t) - slopeB * t)
      );
    }
    return [spline(1), spline(2) + rise, spline(3) + rise];
  }
  const stations: [number, number][] = profile
    .filter(([z]) => Math.abs(Math.abs(z) - axle) > archR)
    .map(([z]) => [z, 0.18]);
  if (high) {
    for (let j = 1; j < profile.length; j++)
      for (const t of [0.25, 0.5, 0.75]) {
        const z = lerp(profile[j - 1]![0], profile[j]![0], t);
        if (Math.abs(Math.abs(z) - axle) > archR + 0.01) stations.push([z, 0.18]);
      }
  }
  for (const z of [-axle, axle]) {
    const steps = high ? 25 : 7;
    stations.push([z - archR - 0.002, 0.18]);
    for (let n = 0; n <= steps; n++) {
      const theta = (Math.PI * n) / steps;
      stations.push([z - archR * Math.cos(theta), wheelR + archR * Math.sin(theta)]);
    }
    stations.push([z + archR + 0.002, 0.18]);
  }
  stations.sort((a, b) => a[0] - b[0]);
  paint.loft(
    white,
    stations.map(([z, floor]) => {
      const [w, d, h] = cross(z);
      const belt = Math.max(floor + 0.025, 0.442 + rise * 0.47 + z * 0.022);
      const baseWidth = floor > 0.2 ? w - 0.001 : w - 0.039;
      const section = [
        [0, d + 0.007, z],
        [w * 0.59, d, z],
        [w * 0.816, h - 0.012, z],
        [w * 0.93, h, z],
        [w * 0.982, h - 0.018, z],
        [w, h - 0.05, z],
        [w, belt, z],
        [baseWidth, floor, z],
      ];
      if (sport && high) {
        const inset = floor < 0.2 ? 0.032 + 0.017 * Math.max(0, 1 - z * z) : 0.005;
        const fold = Math.min(belt, h - 0.059);
        return symmetry([
          [0, d + 0.013, z],
          [w * 0.42, d + 0.007, z],
          [w * 0.617, d - 0.006, z],
          [w * 0.717, lerp(d, h, 0.21), z],
          [w * 0.802, lerp(d, h, 0.68), z],
          [w * 0.876, h - 0.011, z],
          [w * 0.927, h, z],
          [w * 0.968, h - 0.009, z],
          [w * 0.992, h - 0.026, z],
          [w, h - 0.057, z],
          [w - 0.004, lerp(h - 0.057, fold, 0.31), z],
          [w - inset * 0.38, fold + 0.009, z],
          [w - inset * 0.25, fold, z],
          [w - inset * 0.81, lerp(floor, fold, 0.86), z],
          [w - inset, lerp(floor, fold, 0.47), z],
          [baseWidth, floor, z],
        ]);
      }
      if (!high) {
        section.splice(4, 1);
        section.splice(1, 1);
      }
      return symmetry(section);
    }),
  );
  // Enclose the wheel wells independently from the flared edges.
  dark.box(ink, 0, 0.317, 0, 1.42, 0.327, 4.41);
  for (const s of [-1, 1]) {
    dark.loft(
      ink,
      stations.map(([z, y]) => {
        const [w, deck, h] = cross(z);
        return [
          [s * (w - (y > 0.2 ? 0.001 : 0.039)), y, z],
          [s * 0.69, Math.min(y + 0.05, h - 0.076, deck - 0.051), z],
        ];
      }),
    );
    for (const n of [-1, 1]) {
      // Matte wheel well liner covers the painted return inside the lip.
      if (high) {
        dark.loft(
          ink,
          Array.from({ length: 26 }, (_, i) => {
            const a = (i * Math.PI) / 25,
              z = n * axle - (archR - 0.008) * Math.cos(a);
            const [w, deck] = cross(z);
            const y = wheelR + (archR - 0.008) * Math.sin(a);
            return [
              [s * (w - 0.001), y + 0.006, z],
              [s * (w - 0.028), y, z],
              [s * 0.8, Math.min(y + 0.011, deck - 0.011), z],
              [s * 0.698, Math.min(y + 0.018, deck - 0.022), z],
            ];
          }),
        );
      }
      const backing = new T.CircleGeometry(archR, high ? 28 : 10, -0.43, Math.PI + 0.86);
      if (n < 0 && sport) backing.scale(1, 0.734, 1);
      if (n > 0 && sport && high) backing.scale(1.06, 1.122, 1);
      dark.add(backing.rotateY((s * Math.PI) / 2).translate(0.704 * s, wheelR, n * axle), ink);
    }
    paint.box(white, 0.95 * s, 0.2, 0, 0.097, 0.079, 1.938, high ? 0.019 : 0);
    dark.box(night, 0.946 * s, 0.151, 0, 0.133, 0.046, 1.944);
    if (high) {
      if (sport)
        for (const n of [-1, 1]) {
          const contour = Array.from({ length: 26 }, (_, i) => {
            const a = (i * Math.PI) / 25,
              z = n * axle - archR * Math.cos(a),
              y = wheelR + archR * Math.sin(a);
            const w = cross(z)[0];
            return [
              [s * (w - 0.026), y - 0.006, z],
              [s * (w + 0.003), y, z],
              [s * (w + 0.005), y + 0.016 * Math.sin(a), z - 0.016 * Math.cos(a)],
              [s * (w - 0.011), y + 0.027 * Math.sin(a), z - 0.027 * Math.cos(a)],
            ];
          });
          paint.loft(white, contour);
          dark.loft(
            0x111019,
            contour.map(([a, b]) => [a!, b!]),
          );
        }
      if (!sport)
        for (const segment of [
          [-2.23, -2.13, -1.827],
          [-0.91, -0.73, 0.03, 0.56, 0.88],
          [1.842, 2.1, 2.24],
        ]) {
          dark.line(
            0x221827,
            0.008,
            ...segment.map((z) => [s * (cross(z)[0] + 0.002), 0.45 + rise * 0.47 + 0.022 * z, z]),
          );
        }
      // Door gaps, recessed handle, black intake with a painted leading edge.
      if (!suv) {
        dark.line(
          0x25141d,
          0.005,
          [s * 0.981, 0.679 + rise, -0.862],
          [s * 0.97, 0.459 + rise * 0.47, -0.768],
          [s * 0.944, 0.265, -0.682],
          [s * 0.947, 0.258, 0.379],
          [s * 0.984, 0.475 + rise * 0.47, 0.562],
          [s * 0.997, 0.74 + rise, 0.674],
        );
        dark.box(
          night,
          s * (sport ? 0.97 : 0.981),
          0.656 + rise,
          sport ? 0.317 : 0.484,
          0.022,
          0.037,
          0.176,
          0.008,
          0,
          -s * 0.05,
        );
        chrome.box(
          0xa1a3a7,
          s * (sport ? 0.982 : 0.993),
          0.662 + rise,
          sport ? 0.317 : 0.474,
          0.008,
          0.008,
          0.109,
        );
      }
      if (sport) {
        const vent = (u: number, v: number, out = 0) => {
          const z = lerp(0.467 + 0.182 * v, 0.928 - 0.03 * v, u);
          return [s * (cross(z)[0] + 0.015 + out), lerp(0.307, 0.728, v) + u * 0.014, z];
        };
        const opening = Array.from({ length: 9 }, (_, k) => [vent(k / 8, 0), vent(k / 8, 1)]);
        dark.loft(0x12141b, opening);
        for (let k = 0; k < 5; k++) {
          const v = 0.109 + k * 0.184;
          const fins = Array.from({ length: 9 }, (_, i) => [
            vent(i / 8, v, 0.001),
            vent(i / 8, v + 0.017, 0.019),
            vent(i / 8, v + 0.048, 0.003),
          ]);
          chrome.loft(0x504e54, fins);
        }
        paint.line(0xf9f9f9, 0.015, vent(1, 0, 0.009), vent(1, 0.52, 0.026), vent(1, 1));
        paint.line(white, 0.013, vent(0, 0), vent(0, 0.5), vent(0, 1));
        dark.line(
          0x43232a,
          0.003,
          ...Array.from({ length: 12 }, (_, k) => {
            const z = lerp(-0.74, 0.47, k / 11);
            return [s * (cross(z)[0] - 0.006), 0.442 + z * 0.022, z];
          }),
        );
        chrome.line(0x514d50, 0.005, [s * 1.007, 0.185, -0.86], [s * 1.01, 0.185, 0.962]);
      }
      lamps.box(
        0xffab38,
        s * (cross(-1.976)[0] + 0.001),
        0.5 + rise * 0.56,
        -1.976,
        0.012,
        0.029,
        0.138,
        0.004,
      );
      lamps.box(
        0xff4238,
        s * (cross(1.973)[0] + 0.001),
        0.571 + rise * 0.53,
        1.973,
        0.011,
        0.022,
        0.123,
        0.004,
      );
    }
  }

  // Greenhouse, including curved windscreen and tapered rear hatch.
  const frontBase = suv ? -1.037 : sport ? -1.086 : -1.195;
  const roofF = suv ? -0.591 : sport ? -0.269 : -0.47;
  const roofB = suv ? 1.685 : sport ? 0.507 : 0.861;
  const rearBase = suv ? 2.083 : sport ? 1.59 : 1.648;
  const fY = cross(frontBase)[1] + 0.011,
    bY = cross(rearBase)[1] + 0.012;
  const roofWidth = suv ? 0.812 : sport ? 0.692 : 0.725;
  const H = roofHeight,
    R = roofWidth;
  const F = [frontBase, fY, 0.777],
    A = [roofF, H - 0.028, R],
    B = [roofB, H - 0.028, R],
    C = [rearBase, bY, 0.839];
  const row = ([z, h, w]: number[], v: number, dy = 0) =>
    symmetry([
      [0, h! + 0.025 + dy, z!],
      [w! * 0.73, h! + 0.016 + dy, z! + v * 0.017],
      [w!, h! + dy, z! + v * 0.051],
    ]);
  const tint = high ? 0x10242d : 0x192339;
  if (high) cockpit(dark, chrome, type, H, frontBase, rearBase, fY, bY);
  function windshield(front: boolean, u: number, t: number): [number, number, number] {
    const a = front ? F : B,
      b = front ? A : C;
    const h = lerp(a[1]!, b[1]!, t);
    const w = lerp(a[2]!, b[2]!, t);
    const arch = (1 - u * u) * Math.sin(t * Math.PI);
    const z = lerp(a[0]!, b[0]!, t);
    return [
      u * w,
      h + 0.025 * (1 - u * u) + 0.031 * arch,
      z + (front ? 1 : -1) * (0.051 * u * u - 0.016 * arch),
    ];
  }
  if (high) {
    for (const front of [true, false]) {
      const sheets = Array.from({ length: 11 }, (_, i) =>
        Array.from({ length: 17 }, (_, j) => windshield(front, j / 8 - 1, i / 10)),
      );
      greenhouse.loft(tint, sheets);
      for (const j of [0, 10]) dark.line(ink, 0.009, ...sheets[j]!);
      if (front) {
        // Black frit band on the inside of the upper windscreen.
        dark.loft(
          0x0d131c,
          sheets[10]!.map((p, i) => [
            p,
            [sheets[9]![i]![0], sheets[9]![i]![1] - 0.008, sheets[9]![i]![2] + 0.009],
          ]),
        );
      }
      if (!front)
        for (let j = 1; j <= 6; j++) {
          const p = Array.from({ length: 13 }, (_, k) => windshield(false, (k - 6) * 0.156, j * 0.062));
          dark.line(0x544942, 0.00135, ...p.map(([x, y, z]) => [x, y + 0.002, z]));
        }
    }
    for (const u of [-0.07, 0.85]) {
      const point = (x: number, t: number) => {
        const [a, b, c] = windshield(true, x, t);
        return [a, b + 0.006, c - 0.013];
      };
      dark.line(0x13131a, 0.009, point(u, 0.049), point(u - 0.395, 0.1));
      dark.line(ink, 0.011, ...[-0.713, -0.51, -0.34, -0.08].map((d) => point(u + d, 0.108)));
    }
  } else {
    windows.loft(tint, [row(F, 1), row(A, 1)]);
    windows.loft(tint, [row(B, -1), row(C, -1)]);
  }
  if (high && !coupe) {
    const roofStation = (z: number, height: number, width: number, bend: number) =>
      Array.from({ length: 19 }, (_, i) => {
        const u = i / 9 - 1;
        return [width * u, height + 0.025 * (1 - u * u) - 0.011 * u ** 8, z + bend * 0.051 * u * u];
      });
    paint.loft(white, [
      roofStation(roofF - 0.006, H - 0.032, R, 1),
      roofStation(roofF + 0.043, H - 0.015, R + 0.009, 0.88),
      roofStation(roofF + 0.14, H - 0.008, R + 0.015, 0.53),
      roofStation(lerp(roofF, roofB, 0.54), H - 0.006, R + 0.021, 0),
      roofStation(roofB - 0.134, H - 0.008, R + 0.015, -0.58),
      roofStation(roofB - 0.048, H - 0.016, R + 0.006, -0.87),
      roofStation(roofB + 0.007, H - 0.031, R, -1),
    ]);
  } else
    paint.loft(white, [
      row(A, 1, -0.004),
      row([roofF + 0.096, H - 0.009, R + 0.01], 1),
      row([roofB - 0.085, H - 0.009, R + 0.01], -1),
      row(B, -1, -0.004),
    ]);
  for (const s of [-1, 1]) {
    const p0 = [s * 0.777, fY, frontBase + 0.051],
      p1 = [s * R, H - 0.028, roofF + 0.051],
      p2 = [s * R, H - 0.028, roofB - 0.051],
      p3 = [s * 0.839, bY, rearBase - 0.051];
    const knee = [s * 0.801, lerp(fY, bY, 0.5) + 0.012, suv ? 0.503 : 0.215];
    const corner = [s * 0.816, bY + 0.016, suv ? 1.74 : sport ? 0.767 : 1.282];
    if (high) {
      const base = [p0, knee, corner];
      const peak = [p1, [s * R, H - 0.023, lerp(p1[2]!, p2[2]!, 0.69)], p2];
      const rows = Array.from({ length: 7 }, (_, i) => {
        const t = i / 6;
        return base.map((a, index) =>
          a.map((x, k) => lerp(x, peak[index]![k]!, t) + (k === 0 ? s * 0.02 * Math.sin(t * Math.PI) : 0)),
        );
      });
      greenhouse.loft(tint, rows);
      dark.line(0x17141b, 0.013, ...rows.map((r) => r[1]!));
    } else {
      windows.panel(tint, p0, p1, knee);
      windows.panel(tint, p1, p2, corner, knee);
      dark.line(
        night,
        0.023,
        [s * 0.826, knee[1]!, knee[2]!],
        [s * (0.427 + 0.5 * R), lerp(H - 0.028, knee[1]!, 0.5), 0.212],
        [s * (R + 0.008), H - 0.027, 0.18],
      );
      dark.box(night, s * 1.018, 0.845 + rise, -0.621, 0.181, 0.093, 0.132, 0, 0, -s * 0.24);
      paint.box(white, s * 1.018, 0.856 + rise, -0.65, 0.188, 0.087, 0.109, 0, 0, -s * 0.24);
      dark.box(0x33323b, s * 0.98, 0.681 + rise, 0.392, 0.025, 0.029, 0.141);
    }
    paint.panel(white, corner, p2, p3);
    paint.panel(
      white,
      p0,
      knee,
      corner,
      p3,
      [s * 0.833, bY - 0.082, rearBase - 0.054],
      [s * 0.795, fY - 0.055, frontBase + 0.052],
    );
    paint.line(white, high ? 0.031 : 0.027, p0, p1, p2, p3);
    if (high) {
      dark.line(night, 0.014, p0, knee, corner);
      dark.line(
        night,
        0.017,
        [p1[0]! + s * 0.009, p1[1]! - 0.027, p1[2]! - 0.014],
        [p2[0]! + s * 0.008, p2[1]! - 0.026, p2[2]!],
        corner,
      );
      dark.line(
        ink,
        0.012,
        [s * 0.761, fY + 0.014, frontBase + 0.07],
        [s * (R + 0.004), H - 0.058, roofF + 0.025],
      );
      dark.line(ink, 0.021, [s * 0.813, 0.744 + rise, -0.621], [s * 1.025, 0.837 + rise, -0.599]);
      paint.box(white, s * 1.032, 0.867 + rise, -0.623, 0.207, 0.102, 0.144, 0.047, 0, -s * 0.241);
      dark.box(night, s * 1.035, 0.864 + rise, -0.572, 0.205, 0.09, 0.046, 0.021, 0, -s * 0.241);
      chrome.box(0x7490a1, s * 1.035, 0.87 + rise, -0.55, 0.163, 0.058, 0.012, 0.006, 0, -s * 0.241);
      if (sport) {
        // Flying buttresses on either side of the slatted engine deck.
        paint.panel(white, p2, p3, [s * 0.915, 0.819, 1.649], [s * 0.75, 1.17, 0.499]);
        paint.panel(white, p2, [s * 0.75, 1.17, 0.499], [s * 0.915, 0.819, 1.649], corner);
        dark.panel(ink, [s * 0.829, 0.81, 0.821], [s * 0.789, 1.071, 0.594], [s * 0.892, 0.832, 1.329]);
      }
    }
  }
  if (sport) {
    // Expose the upper curved glass. The vanes below have a rolled metal
    // leading edge and a central relief rather than lying flat on the glass.
    if (high) {
      for (let i = 0; i < 5; i++) {
        const t = 0.446 + i * 0.117;
        const vane = Array.from({ length: 17 }, (_, k) => {
          const u = (k - 8) * 0.12;
          return [
            [-0.065, 0.04],
            [-0.044, 0.055],
            [0.021, 0.046],
            [0.034, 0.037],
            [0.033, 0.021],
            [-0.04, 0.023],
            [-0.065, 0.04],
          ].map(([a, b]) => {
            const [x, y, z] = windshield(false, u, t);
            return [x, y + b! + 0.008 * u * u, z + a! + 0.03 * u * u];
          });
        });
        chrome.loft(0x262932, vane);
        chrome.loft(
          0x625f63,
          vane.map((r) => [r[2]!, r[3]!]),
        );
      }
      for (const side of [-1, 1]) {
        const rail = Array.from({ length: 13 }, (_, i) => {
          const f = i / 12,
            [x, y, z] = windshield(false, side, f);
          return [
            [x, y - 0.008, z],
            [x + side * 0.03, y + 0.023, z],
            [x + side * 0.058, y + 0.019, z],
            [x + side * (0.074 + 0.057 * f), y - 0.023, z],
            [x + side * (0.08 + 0.041 * f), y - 0.108, z],
          ];
        });
        paint.loft(white, rail);
        dark.line(ink, 0.008, ...rail.map((r) => r[0]!));
      }
    } else
      for (let i = 0; i < 4; i++) {
        const t = 0.38 + i * 0.155;
        dark.box(
          0x1c1c26,
          0,
          lerp(H - 0.028, bY, t) + 0.061,
          lerp(roofB, rearBase, t),
          2 * lerp(R, 0.839, t) - 0.04,
          0.027,
          0.14,
          0,
          0.135,
        );
      }
  } else if (high && suv) {
    // Runner boards, fender protection and the expedition rack.
    for (const s of [-1, 1]) {
      dark.box(night, s * 0.948, 0.206, 0, 0.246, 0.115, 1.99, 0.031);
      chrome.box(0x8d888a, s * 1.069, 0.202, 0, 0.017, 0.04, 1.893, 0.007);
      for (const n of [-1, 1]) {
        const edge = stations.filter(([z]) => Math.abs(z - axle * n) < 0.396);
        dark.loft(
          0x272631,
          edge.map(([z, y], i) => {
            const theta = ((i - 1) * Math.PI) / 16;
            const w = cross(z)[0];
            return [
              [s * (w - 0.004), y, z],
              [s * (w + 0.026), y, z],
              [s * (w + 0.026), y + 0.061 * Math.sin(theta), z - 0.061 * Math.cos(theta)],
              [s * (w - 0.046), y + 0.061 * Math.sin(theta), z - 0.061 * Math.cos(theta)],
            ];
          }),
        );
      }
      dark.box(night, s * 0.697, H + 0.087, 0.588, 0.047, 0.048, 1.972, 0.02);
      for (const z of [-0.252, 0.591, 1.417])
        dark.box(ink, s * 0.692, H + 0.033, z, 0.092, 0.096, 0.18, 0.022);
      dark.line(ink, 0.025, [s * 0.831, 1.049, 1.271], [s * 0.844, H - 0.03, 1.153]);
      dark.line(ink, 0.018, [s * 0.871, 1.123, 2.046], [s * 0.851, 1.644, 1.717]);
      dark.line(
        night,
        0.005,
        [s * 0.974, 0.923, -0.833],
        [s * 0.973, 0.548, -0.813],
        [s * 0.944, 0.272, -0.738],
      );
      dark.line(
        night,
        0.005,
        [s * 0.979, 0.973, 0.461],
        [s * 0.982, 0.559, 0.413],
        [s * 0.948, 0.272, 0.381],
      );
      dark.line(night, 0.005, [s * 1.036, 1.026, 1.292], [s * 1.03, 0.809, 1.206]);
      dark.box(ink, s * 0.969, 0.865, 0.242, 0.036, 0.036, 0.184, 0.01);
      dark.box(ink, s * 1.027, 0.92, 1.14, 0.03, 0.036, 0.172, 0.01);
    }
    for (const z of [-0.265, 1.431]) dark.box(night, 0, H + 0.119, z, 1.534, 0.049, 0.09, 0.017);
    dark.box(night, 0, H - 0.012, 1.772, 1.67, 0.061, 0.204, 0.027);
    tailLights.box(0xff2141, 0, H - 0.015, 1.874, 0.576, 0.026, 0.011);
    dark.line(night, 0.015, [0, 1.124, 2.089], [0.238, 1.171, 2.067], [0.612, 1.203, 2.033]);
    dark.line(ink, 0.011, [0.139, 1.177, 2.068], [0.696, 1.209, 2.027]);
  } else if (high && coupe) {
    // Contrasting centre stripes and a short carbon-fibre ducktail.
    for (const s of [-1, 1]) {
      for (const [a, b] of [
        [0.023, 0.177],
        [0.192, 0.211],
      ]) {
        for (const zs of [
          [-2.247, -2.13, -1.82, -1.36, -1.157],
          [1.592, 1.81, 2.1, 2.211],
        ]) {
          dark.loft(
            0x181a23,
            zs.map((z) => [
              [s * a!, cross(z)[1] + 0.014, z],
              [s * b!, cross(z)[1] + 0.014, z],
            ]),
          );
        }
        dark.box(0x181a23, (s * (a! + b!)) / 2, H + 0.018, 0.202, b! - a!, 0.007, 1.148);
      }
      for (let i = 0; i < 3; i++) {
        const z = -0.839 + i * 0.084;
        dark.box(night, s * (cross(z)[0] + 0.002), 0.676, z, 0.015, 0.181, 0.046, 0.006, -0.36);
      }
    }
    dark.box(night, 0, tail + 0.022, 2.152, 1.903, 0.067, 0.192, 0.026, -0.213);
    tailLights.box(0xff1631, 0, tail + 0.043, 2.253, 0.493, 0.019, 0.011);
  }

  // Front brow, inset driving lamps and split chin intake.
  paint.box(white, 0, nose - 0.091, -2.235, 1.843, 0.177, 0.089, high ? 0.024 : 0);
  dark.box(night, 0, 0.283 + rise * 0.42, -2.207, 1.803, 0.222 + rise, 0.141, high ? 0.035 : 0);
  paint.box(white, 0, 0.188, -2.212, 1.889, 0.068, 0.204, high ? 0.025 : 0);
  dark.box(ink, 0, 0.138, -2.184, 1.921, 0.04, 0.272, high ? 0.012 : 0);
  for (const s of [-1, 1]) {
    dark.box(ink, s * 0.642, nose - 0.091, -2.277, 0.471, 0.125, 0.023, high ? 0.011 : 0);
    if (high) {
      // Sealed projector barrels with a bright annular guide and a blue
      // anti-reflective coating, set into the recessed black headlamp tub.
      for (const u of [0.467, 0.567, 0.667, 0.767]) {
        const x = s * u,
          y = nose - 0.087;
        chrome.add(new T.RingGeometry(0.039, 0.047, 18).translate(x, y, -2.293), 0xb1aaa6);
        windows.add(new T.CircleGeometry(0.039, 18).translate(x, y, -2.294), 0x30404f);
        lamps.add(new T.RingGeometry(0.031, 0.037, 18).translate(x, y, -2.296), 0xffefd3);
        lamps.add(new T.CircleGeometry(0.024, 16).translate(x, y, -2.3), 0xfffff1);
        lamps.add(new T.CircleGeometry(0.006, 8).translate(x + 0.013, y + 0.015, -2.303), 0xe0feff);
      }
      lamps.box(0xfff4db, s * 0.62, nose - 0.142, -2.298, 0.395, 0.009, 0.01);
      dark.box(0x11121a, s * 0.711, 0.293 + rise * 0.42, -2.286, 0.317, 0.103, 0.011, 0.006);
      for (const x of [0.564, 0.867])
        chrome.box(0x77787e, s * x, 0.292 + rise * 0.42, -2.291, 0.011, 0.107, 0.012);
      for (const y of [0.249, 0.328])
        dark.box(0x423d44, s * 0.704, y + rise * 0.42, -2.293, 0.298, 0.007, 0.022);
    } else lamps.box(0xfff7dc, s * 0.631, nose - 0.083, -2.292, 0.386, 0.068, 0.012);
    lamps.box(0xff9c33, s * 0.856, nose - 0.084, -2.292, 0.037, 0.063, 0.012);
    paint.box(white, s * 0.476, 0.289 + rise * 0.42, -2.274, 0.052, 0.212 + rise, 0.059, 0, 0, 0, s * 0.23);
    if (!high) {
      dark.box(0x343441, s * 0.657, nose - 0.087, -2.302, 0.012, 0.073, 0.008);
      lamps.box(0xffd69a, s * 0.678, 0.288 + rise * 0.42, -2.292, 0.197, 0.035, 0.012);
      for (const y of [0.268, 0.329]) dark.box(0x474149, 0, y + rise * 0.51, -2.282, 0.785, 0.012, 0.018);
    }
    if (high) {
      lamps.box(0xffe8c8, s * 0.716, 0.287 + rise * 0.42, -2.301, 0.209, 0.019, 0.013, 0.005);
      dark.line(
        0x321924,
        0.005,
        [s * 0.402, nose + 0.003, -2.211],
        [s * 0.491, 0.643 + rise, -1.788],
        [s * 0.531, 0.704 + rise, -1.097],
      );
    }
  }
  if (high) {
    for (let i = 0; i < 4; i++)
      dark.box(0x32313c, 0, 0.221 + rise * 0.41 + i * 0.041, -2.284, 0.856, 0.006, 0.012);
    for (let i = -1; i <= 1; i++)
      chrome.box(0xf5c892, i * 0.028, nose - 0.068, -2.282, 0.016, 0.053, 0.014, 0.003, 0, 0, 0.42);
    for (let j = -6; j <= 6; j++)
      dark.box(0x38313b, j * 0.062, 0.291 + rise * 0.41, -2.281, 0.007, 0.169, 0.009);
    if (sport) {
      for (const side of [-1, 1]) {
        const opening = (x: number, z: number) => [side * x, cross(z)[1] + 0.019, z];
        const inlet = Array.from({ length: 9 }, (_, i) => {
          const t = i / 8,
            z = -1.715 + t * 0.518;
          return [opening(0.176 - 0.012 * t, z), opening(0.394 + 0.057 * t, z)];
        });
        dark.loft(0x101017, inlet);
        for (let i = 0; i < 7; i++) {
          const t = i / 7,
            z = -1.677 + t * 0.483;
          const row = (u: number, h: number) => [side * u, cross(z)[1] + h, z];
          chrome.loft(
            0x292932,
            [0.174 - 0.011 * t, 0.397 + 0.059 * t].map((x) => [
              row(x, 0.023),
              [side * x, cross(z)[1] + 0.029, z + 0.019],
              [side * x, cross(z)[1] + 0.023, z + 0.033],
            ]),
          );
        }
      }
    }
  }

  // Rear quarters wrap around a deeply recessed, full-width smoked panel.
  const t = tail;
  if (sport && high) {
    sportTail(paint, dark, chrome, windows, lamps, tailLights);
  } else {
    paint.box(white, 0, t - 0.043, 2.224, 1.924, 0.098, 0.106, high ? 0.021 : 0);
    dark.box(ink, 0, t - 0.19, 2.218, 1.914, 0.242, 0.116, high ? 0.025 : 0);
    paint.box(white, 0, t - 0.394, 2.222, 1.928, 0.209, 0.189, high ? 0.033 : 0);
    dark.box(night, 0, 0.243 + rise * 0.49, 2.198, 1.846, 0.214 + rise, 0.157, high ? 0.021 : 0);
    dark.box(ink, 0, 0.146, 2.14, 1.881, 0.052, 0.26, high ? 0.016 : 0);
    for (const s of [-1, 1]) {
      paint.box(white, s * 0.946, t - 0.192, 2.204, 0.048, 0.23, 0.17, high ? 0.018 : 0);
      const X = (u: number, v: number, z = 2.285): [number, number, number] => [s * u, t - v, z];
      if (high) {
        if (coupe) {
          for (const u of [0.525, 0.785]) {
            chrome.add(new T.RingGeometry(0.095, 0.109, 32).translate(...X(u, 0.188, 2.284)), 0x807778);
            tailLights.add(new T.RingGeometry(0.044, 0.096, 32).translate(...X(u, 0.188, 2.29)), 0xff1834);
            tailLights.add(new T.RingGeometry(0.06, 0.079, 32).translate(...X(u, 0.188, 2.292)), 0xff8064);
            dark.add(new T.CircleGeometry(0.039, 24).translate(...X(u, 0.188, 2.293)), 0x781425);
          }
          for (let i = 0; i < 5; i++)
            dark.box(0x3d3640, s * 0.239, t - 0.121 - i * 0.034, 2.281, 0.301, 0.012, 0.009);
        } else {
          windows.panel(0x54101b, X(0.099, 0.114), X(0.913, 0.114), X(0.862, 0.262), X(0.144, 0.262));
          chrome.line(0x8d5c69, 0.003, X(0.097, 0.112), X(0.911, 0.112));
          windows.panel(
            0xbd5758,
            X(0.11, 0.114, 2.287),
            X(0.91, 0.114, 2.287),
            X(0.9, 0.124, 2.29),
            X(0.115, 0.124, 2.29),
          );
          // Each lens is a prism with dark gaps and a hot filament.
          for (let j = 0; j < 4; j++) {
            const x = 0.113 + 0.198 * j;
            const inset = (1.5 - j) * 0.009;
            tailLights.panel(
              0xe5112c,
              X(x, 0.126, 2.29),
              X(x + 0.182, 0.126, 2.29),
              X(x + 0.174 + inset, 0.25, 2.29),
              X(x + 0.012 + inset, 0.25, 2.29),
            );
            for (let m = 0; m < 2; m++) {
              const y = 0.135 + m * 0.059;
              tailLights.panel(
                0xff7350,
                X(x + 0.01, y, 2.293),
                X(x + 0.172, y, 2.293),
                X(x + 0.167, y + 0.024, 2.293),
                X(x + 0.019, y + 0.024, 2.293),
              );
              // Repeating bright diode cores under the moulded red lens.
              for (let k = 0; k < 7; k++) {
                const u = x + 0.021 + k * 0.02;
                tailLights.panel(
                  0xffb481,
                  X(u, y + 0.005, 2.295),
                  X(u + 0.012, y + 0.005, 2.295),
                  X(u + 0.012, y + 0.014, 2.295),
                  X(u, y + 0.014, 2.295),
                );
              }
            }
            windows.panel(
              0x621125,
              X(x + 0.008, 0.168, 2.295),
              X(x + 0.175, 0.168, 2.295),
              X(x + 0.173, 0.18, 2.295),
              X(x + 0.009, 0.18, 2.295),
            );
          }
        }
        dark.box(0x3d3640, s * 0.514, t - 0.282, 2.28, 0.762, 0.006, 0.007);
        dark.panel(
          ink,
          X(0.321, 0.342, 2.32),
          X(0.918, 0.342, 2.32),
          X(0.891, 0.417, 2.32),
          X(0.364, 0.417, 2.32),
        );
        dark.box(0x40323d, s * 0.538, t - 0.375, 2.322, 0.365, 0.008, 0.007);
        for (let j = 0; j < 6; j++) {
          dark.box(0x2f2832, s * (0.375 + j * 0.058), t - 0.38, 2.323, 0.009, 0.071, 0.007, 0, 0, s * 0.42);
        }
        lamps.panel(
          0xf33239,
          X(0.729, 0.354, 2.326),
          X(0.898, 0.354, 2.326),
          X(0.88, 0.402, 2.326),
          X(0.744, 0.402, 2.326),
        );
        lamps.box(0xff7152, s * 0.813, t - 0.369, 2.328, 0.138, 0.009, 0.006);
        paint.box(0xd4c6c4, s * 0.609, t - 0.477, 2.315, 0.612, 0.012, 0.011, 0.004);
        dark.box(ink, s * 0.713, 0.255, 2.264, 0.387, 0.19, 0.093, 0.024);
        // Twin stainless exhaust tips on each bank.
        for (const x of [0.633, 0.793]) {
          const pipe = (r: number, d: number, z: number) =>
            new T.CylinderGeometry(r, r, d, 24, 1, true).rotateX(Math.PI / 2).translate(s * x, 0.244, z);
          chrome.add(pipe(0.074, 0.118, 2.302), 0xc0b5a6);
          chrome.add(new T.TorusGeometry(0.068, 0.0064, 6, 32).translate(s * x, 0.244, 2.36), 0xe3dece);
          chrome.add(new T.RingGeometry(0.058, 0.068, 32).translate(s * x, 0.244, 2.36), 0x72625c);
          chrome.add(pipe(0.059, 0.023, 2.347), 0x726454);
          dark.add(pipe(0.057, 0.046, 2.319), 0x18161c);
          dark.add(new T.CircleGeometry(0.057, 32).translate(s * x, 0.244, 2.297), 0x020205);
          chrome.add(new T.TorusGeometry(0.074, 0.0027, 4, 24).translate(s * x, 0.244, 2.334), 0x9d7f62);
        }
        for (const x of [0.095, 0.239, 0.386]) {
          dark.box(0x25232c, s * x, 0.222, 2.275, 0.018, 0.184, 0.161, 0.006, -0.29);
        }
      } else {
        const count = suv ? 2 : 3;
        for (let i = 0; i < count; i++) {
          const a = 0.13 + (0.765 * i) / count,
            b = a + 0.765 / count - 0.017;
          tailLights.panel(0xd41124, X(a, 0.118), X(b, 0.118), X(b - 0.023, 0.251), X(a + 0.023, 0.251));
          for (const y of [0.13, 0.205])
            tailLights.panel(
              0xff6856,
              X(a + 0.016, y, 2.291),
              X(b - 0.016, y, 2.291),
              X(b - 0.021, y + 0.023, 2.291),
              X(a + 0.021, y + 0.023, 2.291),
            );
        }
        dark.box(0x282529, s * 0.642, t - 0.39, 2.32, 0.486, 0.056, 0.011);
        tailLights.box(0xe52739, s * 0.792, t - 0.388, 2.329, 0.154, 0.028, 0.011);
      }
      if (sport) dark.box(night, s * 0.551, t + 0.057, 2.059, 0.053, 0.141, 0.157, 0, -0.242);
    }
    if (sport) {
      dark.box(night, 0, t + 0.114, 2.107, 1.835, 0.026, 0.205, high ? 0.012 : 0, -0.061);
      paint.box(white, 0, t + 0.135, 2.107, 1.85, 0.025, 0.217, high ? 0.012 : 0, -0.064);
    }
    if (high) {
      if (suv) {
        dark.box(0x242737, 0, 0.47, 2.276, 1.945, 0.211, 0.157, 0.059);
        chrome.box(0x989997, 0, 0.459, 2.346, 1.642, 0.093, 0.063, 0.022);
        for (const x of [-0.689, 0.689]) dark.box(night, x, 0.469, 2.361, 0.095, 0.179, 0.076, 0.019);
      }
      for (let i = -1; i < 2; i++)
        chrome.box(0xe6e4d9, i * 0.039, t - 0.182, 2.286, 0.021, 0.075, 0.016, 0.004, 0, 0, -0.412);
      dark.box(ink, 0, t - 0.42, 2.319, 0.442, 0.199, 0.043, 0.014);
      chrome.box(0xaca8a3, 0, t - 0.42, 2.337, 0.416, 0.173, 0.015, 0.007);
    } else {
      dark.box(0x13101c, 0, t - 0.416, 2.323, 0.437, 0.189, 0.021);
      dark.box(0xf8f2d8, 0, t - 0.416, 2.339, 0.392, 0.155, 0.012);
      for (let i = -2; i <= 2; i++) dark.box(0x342f34, i * 0.055, t - 0.42, 2.346, 0.034, 0.071, 0.004);
      for (const s of [-1, 1]) {
        dark.box(0x4c5058, s * 0.683, 0.228, 2.281, 0.242, 0.105, 0.044);
        dark.box(ink, s * 0.683, 0.228, 2.307, 0.204, 0.071, 0.012);
      }
      if (suv) paint.box(white, 0, 0.451, 2.269, 1.885, 0.203, 0.084);
      dark.pieces.push(lowWheels);
    }
  }
  if (police) {
    for (const s of [-1, 1]) {
      dark.box(0xecece6, s * 0.977, 0.535, 0, 0.031, 0.356, 1.372);
      dark.box(0x21395b, s * 0.996, 0.548, 0, 0.028, 0.125, 1.403);
      dark.box(0xe6b057, s * 1.014, 0.535, -0.125, 0.027, 0.177, 0.177, 0, Math.PI / 4);
    }
    dark.box(ink, 0, H + 0.06, 0.07, 1.219, 0.087, 0.256);
  }
  const trimGeometry = dark.bake()!;
  if (!high) {
    const positions = trimGeometry.attributes.position!;
    const wheelFace = new Uint8Array(positions.count);
    for (let i = positions.count - lowWheels.attributes.position!.count; i < positions.count; i++) {
      const r = Math.hypot(positions.getY(i) - wheelR, Math.abs(positions.getZ(i)) - axle);
      wheelFace[i] = r < 0.231 ? 1 : 0;
    }
    trimGeometry.setAttribute('wheelFace', new T.BufferAttribute(wheelFace, 1));
  }
  return {
    paint: paint.bake(),
    dark: trimGeometry,
    lit: lamps.bake(),
    chrome: chrome.bake(),
    tail,
    roofHeight,
    glass: high ? windows.bake() : null,
    panes: high ? greenhouse.bake() : null,
    brakes: high ? tailLights.bake() : null,
  };
}

const mesh = <M extends T.Material>(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: M,
  shadow = true,
) => {
  const m = new T.Mesh(geometry, material);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  parent.add(m);
  return m;
};
// One reusable height/colour map. Top band: radial ribs and embossed
// sidewall lettering. Lower band: chevron sipes and drainage channels.
let treadMap: T.Texture;
function rubberFinish(weather: { value: number } | null, motion: { value: number }) {
  if (!treadMap) {
    treadMap = texture(1536, 384, (ctx) => {
      const rect = (x: number, y: number, w: number, h: number, c: string) => {
        ctx.fillStyle = c;
        ctx.fillRect(x, y, w, h);
      };
      rect(0, 0, 1536, 384, '#8c8c8c');
      for (const y of [11, 18, 119, 126, 132]) {
        rect(0, y, 1536, 2, '#505050');
        rect(0, y + 2, 1536, 2, '#b8b8b8');
      }
      for (let j = 0; j < 192; j++) {
        rect(j * 8, 23, 3, 13, '#777777');
        rect(j * 8, 104, 3, 12, '#777777');
      }
      ctx.textAlign = 'center';
      for (let j = 0; j < 2; j++) {
        for (const d of [2, 0]) {
          ctx.fillStyle = d ? '#353535' : '#c3c3c3';
          ctx.font = 'italic 900 42px Arial, sans-serif';
          ctx.fillText('S T R A T A', 218 + j * 768 + d, 86 + d);
          ctx.font = '700 25px Arial, sans-serif';
          ctx.fillText('RADIAL   •   XR   88', 594 + j * 768 + d, 79 + d);
        }
      }
      rect(0, 150, 1536, 234, '#a1a1a1');
      for (let i = -2; i < 51; i++)
        for (const s of [-1, 1]) {
          const x = i * 32 + (s < 0 ? 10 : 0);
          ctx.beginPath();
          ctx.moveTo(x, 267);
          ctx.lineTo(x + 9, 267 + s * 38);
          ctx.lineTo(x + 46, 267 + s * 94);
          ctx.lineTo(x + 51, 267 + s * 120);
          ctx.lineWidth = 7;
          ctx.strokeStyle = '#353535';
          ctx.stroke();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#141414';
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x + 23, 267 + s * 8);
          ctx.lineTo(x + 33, 267 + s * 44);
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#444';
          ctx.stroke();
        }
      for (const y of [213, 267, 321]) {
        rect(0, y - 6, 1536, 1, '#d3d3d3');
        rect(0, y - 5, 1536, 10, '#1d1d1d');
        rect(0, y + 5, 1536, 1, '#c8c8c8');
      }
    });
    treadMap.flipY = false;
    treadMap.wrapS = T.RepeatWrapping;
    treadMap.colorSpace = T.NoColorSpace;
    treadMap.anisotropy = 4;
  }
  const rubber = trim.clone();
  rubber.roughness = 0.68;
  rubber.metalness = 0.01;
  rubber.onBeforeCompile = (shader) => {
    shader.uniforms.tread = { value: treadMap };
    shader.uniforms.tireWet = weather!;
    shader.uniforms.tireBlur = motion;
    const v = 'varying vec3 tirePoint;\n';
    shader.vertexShader =
      v +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      tirePoint = position;
      // The mirrored left and right sidewalls must both read upright.
      tirePoint.y *= sign(determinant(mat3(modelMatrix)));
      // Use the hub's local vertical, including steering and mirrored wheels.
      // This compresses only the contact patch as the tread rotates through it.
      vec3 up=vec3(modelMatrix[0].y,modelMatrix[1].y,modelMatrix[2].y);
      float h=dot(transformed,normalize(up));
      float contact=1.-smoothstep(-.347,-.263,h);
      transformed.x*=1.+.056*contact;
      transformed+=normalize(up)*max(.0,-h-.343);
    `,
      );
    shader.fragmentShader =
      v +
      'uniform sampler2D tread; uniform float tireWet,tireBlur;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        float radial=length(tirePoint.yz);
        float shoulder=smoothstep(.321,.344,radial);
        float angle=atan(tirePoint.y,tirePoint.z)/6.2831853+.5;
        float side=texture2D(tread,vec2(angle,.359-clamp((radial-.244)*3.76,.0,.337))).r;
        float rubber=texture2D(tread,vec2(angle,.6953+tirePoint.x*2.42)).r;
        float detail=mix(side,rubber,shoulder);
        float slow=1.-tireBlur*(1.-shoulder*.42);
        // Eye-facing embossing has a soft rim, the channels stay dark.
        detail = mix(detail,detail*detail*1.6,1.-shoulder);
        float onTire=smoothstep(.235,.246,radial);
        diffuseColor.rgb*=mix(1.,.38+detail*1.23,slow*onTire)*(1.-tireWet*.19);
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.68-.39*tireWet+.115*(.58-detail),onTire);
      `,
        );
  };
  return rubber;
}

let rotorGeometry: T.BufferGeometry,
  rubberGeometry: T.BufferGeometry,
  caliperGeometry: T.BufferGeometry,
  lowWheels: T.BufferGeometry;
function wheelTooling() {
  if (rotorGeometry) return;
  const caliper = new Parts();
  caliper.box(0xc42d16, 0.071, 0.027, 0.155, 0.044, 0.142, 0.063, 0.014, -0.16);
  caliper.box(0xf1371b, 0.092, 0.027, 0.156, 0.007, 0.105, 0.043, 0.003, -0.16);
  for (const y of [-0.001, 0.022, 0.045])
    caliper.box(0xffdac2, 0.096, y, 0.157, 0.004, 0.01, 0.025, 0, -0.16);
  caliperGeometry = caliper.bake()!;
  const rubber = new Parts(),
    rim = new Parts(),
    low = new Parts();
  const lathe = (profile: number[][]) =>
    new T.LatheGeometry(
      profile.map(([x, y]) => new T.Vector2(y, x)),
      36,
    ).rotateZ(-Math.PI / 2);
  rubber.add(
    lathe([
      [-0.14, 0.223],
      [-0.145, 0.275],
      [-0.14, 0.329],
      [-0.118, 0.349],
      [-0.085, 0.352],
      [0.085, 0.352],
      [0.118, 0.349],
      [0.14, 0.329],
      [0.145, 0.275],
      [0.14, 0.223],
    ]),
    tire,
  );
  rubber.add(
    lathe([
      [-0.125, 0.239],
      [0.13, 0.239],
      [0.135, 0.212],
      [0.012, 0.214],
      [0.008, 0.001],
    ]),
    ink,
  );
  rim.add(
    lathe([
      [0.115, 0.234],
      [0.14, 0.244],
      [0.147, 0.24],
      [0.146, 0.221],
      [0.134, 0.216],
      [0.095, 0.214],
    ]),
    0xc7c7ca,
  );
  rim.add(
    lathe([
      [0.051, 0.001],
      [0.051, 0.19],
      [0.06, 0.19],
      [0.06, 0.001],
    ]),
    0x55535a,
  );
  rim.add(
    lathe([
      [0.079, 0.066],
      [0.137, 0.066],
      [0.145, 0.059],
      [0.145, 0.001],
    ]),
    0x8a8582,
  );
  rubber.add(
    lathe([
      [0.147, 0.041],
      [0.147, 0.001],
    ]),
    night,
  );
  // Diamond-cut wheel lips with a ventilated brake rotor behind the spokes.
  rim.add(
    lathe([
      [0.146, 0.213],
      [0.152, 0.219],
      [0.152, 0.225],
      [0.147, 0.23],
    ]),
    0xe6dac7,
  );
  rim.add(
    lathe([
      [0.062, 0.136],
      [0.063, 0.173],
      [0.061, 0.178],
    ]),
    0x9a8f83,
  );
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    rubber.add(
      new T.CircleGeometry(0.0048, 5)
        .rotateY(Math.PI / 2)
        .translate(0.064, 0.161 * Math.sin(a), 0.161 * Math.cos(a)),
      ink,
    );
    const rib = (r: number, u: number) => [0.145, r * Math.cos(u), r * Math.sin(u)];
    rubber.panel(0x23212a, rib(0.271, a), rib(0.281, a + 0.021), rib(0.281, a + 0.151), rib(0.271, a + 0.13));
  }
  for (let i = 0; i < 5; i++) {
    const w = (i * 2 * Math.PI) / 5;
    const point = (r: number, a: number, x: number): [number, number, number] => [
      x,
      r * Math.cos(w + a),
      r * Math.sin(w + a),
    ];
    // Five forged Y-spokes. Each branch has a recessed back and a
    // polished machined edge, with a clear sightline to the red caliper.
    for (const s of [-1, 1]) {
      const blade = (r: number, a: number, spread: number, depth: number) => [
        point(r, a - spread, depth - 0.033),
        point(r, a - spread, depth - 0.004),
        point(r, a - spread * 0.73, depth),
        point(r, a + spread * 0.73, depth),
        point(r, a + spread, depth - 0.004),
        point(r, a + spread, depth - 0.033),
      ];
      const rows = [
        blade(0.048, s * 0.169, 0.174, 0.137),
        blade(0.093, s * 0.108 - 0.04, 0.106, 0.152),
        blade(0.145, s * 0.149 - 0.062, 0.064, 0.154),
        blade(0.221, s * 0.248 - 0.027, 0.052, 0.142),
      ];
      rim.loft(0x706e6c, rows);
      rim.loft(
        0xe8e4db,
        rows.map((row) => [row[2]!, row[3]!]),
      );
      rim.loft(
        0x242730,
        rows.map((row) => [row[0]!, row[1]!]),
      );
    }
    rim.panel(
      0xc4b796,
      point(0.014, -0.135, 0.149),
      point(0.035, -0.16, 0.149),
      point(0.035, 0.111, 0.149),
      point(0.014, 0.17, 0.149),
    );
    rubber.add(
      new T.CylinderGeometry(0.008, 0.008, 0.013, 6)
        .rotateZ(-Math.PI / 2)
        .translate(...point(0.054, 0, 0.147)),
      ink,
    );
  }
  for (let i = -1; i <= 1; i++) {
    rim.box(0xffd695, 0.154, 0.012 * i, 0, 0.004, 0.0065, 0.029, 0, 0.025, 0, -0.054);
  }
  for (const s of [-1, 1])
    for (const z of [-axle, axle]) {
      low.add(
        new T.CylinderGeometry(wheelR, wheelR, 0.282, 12)
          .rotateZ(Math.PI / 2)
          .translate(s * (z < 0 ? 0.834 : 0.865), wheelR, z),
        tire,
      );
      low.add(
        new T.CircleGeometry(0.226, 10)
          .rotateY((s * Math.PI) / 2)
          .translate(s * (z < 0 ? 0.978 : 1.009), wheelR, z),
        0x75747f,
      );
      low.add(
        new T.CircleGeometry(0.148, 6)
          .rotateY((s * Math.PI) / 2)
          .translate(s * (z < 0 ? 0.981 : 1.012), wheelR, z),
        0x35323e,
      );
      const x = s * (z < 0 ? 0.984 : 1.015);
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5;
        const spoke = (r: number, theta: number) => [
          x,
          wheelR + r * Math.cos(a + theta),
          z + r * Math.sin(a + theta),
        ];
        low.panel(0xb4b2ad, spoke(0.033, -0.46), spoke(0.173, -0.18), spoke(0.173, 0.09), spoke(0.033, 0.46));
        low.panel(0x423b40, spoke(0.019, -0.6), spoke(0.043, -0.63), spoke(0.043, 0.63), spoke(0.019, 0.6));
      }
    }
  rotorGeometry = rim.bake()!;
  rubberGeometry = rubber.bake()!;
  lowWheels = low.bake()!;
}

function texture(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  paint(c.getContext('2d')!);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
let shadowMat: T.MeshBasicMaterial, halo: T.Texture;
const plates = new Map();
const badgeGeometry = new Map();
const quad = new T.PlaneGeometry(1, 1);
const shadowPlane = new T.PlaneGeometry(2.98, 5.84).rotateX(-Math.PI / 2);
function finishes() {
  if (!shadowMat) {
    const width = 128,
      height = 256;
    const pixels = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width; col++) {
        const x = Math.abs((col + 0.5) / width - 0.5) * 2.98;
        const z = (0.5 - (row + 0.5) / height) * 5.84;
        const u = x - 0.69,
          v = Math.abs(z) - 1.92;
        const edge = Math.hypot(Math.max(0, u), Math.max(0, v)) + Math.min(Math.max(u, v), 0) - 0.23;
        const underbody = 1 - T.MathUtils.smoothstep(edge, -0.29, 0.37);
        const skirt = 1 - T.MathUtils.smoothstep(edge, -0.12, 0.136);
        const tireDistance = Math.hypot((x - 0.852) / 0.203, (Math.abs(z) - axle) / 0.229);
        const contact = 1 - T.MathUtils.smoothstep(tireDistance, 0.33, 1.34);
        const opacity = Math.max(0.67 * underbody + 0.31 * skirt, contact);
        const i = (row * width + col) * 4;
        pixels[i] = 8;
        pixels[i + 1] = 7;
        pixels[i + 2] = 17;
        pixels[i + 3] = Math.round(255 * opacity);
      }
    const shadow = new T.DataTexture(pixels, width, height);
    shadow.colorSpace = T.SRGBColorSpace;
    shadow.generateMipmaps = true;
    shadow.minFilter = T.LinearMipmapLinearFilter;
    shadow.magFilter = T.LinearFilter;
    shadow.needsUpdate = true;
    shadowMat = new T.MeshBasicMaterial({
      map: shadow,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    halo = texture(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,.96)');
      g.addColorStop(0.28, 'rgba(255,255,255,.55)');
      g.addColorStop(0.5, 'rgba(255,255,255,.19)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
  }
}
function licensePlate(type: string) {
  if (!plates.has(type)) {
    const map = texture(512, 320, (ctx) => {
      ctx.fillStyle = '#faf5db';
      ctx.fillRect(0, 0, 512, 208);
      ctx.fillStyle = '#c4e6da';
      for (let i = 0; i < 19; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 181 + i * 0.86);
        for (let j = 0; j <= 64; j++) ctx.lineTo(j * 8, 174 + i * 1.61 + 7 * Math.sin(j * 0.47 + i * 0.11));
        ctx.strokeStyle = '#c3dad1';
        ctx.stroke();
      }
      ctx.fillStyle = '#f26733';
      ctx.fillRect(0, 0, 512, 9);
      ctx.fillStyle = '#153342';
      ctx.textAlign = 'center';
      ctx.font = '1000 107px Arial, sans-serif';
      ctx.fillText(type === 'suv' ? 'RIDGE GT' : type === 'coupe' ? 'COMET S' : 'BAY 808', 256, 146, 472);
      ctx.fillStyle = '#17777b';
      ctx.font = '900 30px sans-serif';
      ctx.fillText('落　日　湾', 256, 43);
      ctx.fillStyle = '#113048';
      ctx.font = 'bold 22px Arial';
      ctx.fillText('S U N S E T   C O A S T', 256, 186);
      for (const x of [79, 433]) {
        ctx.beginPath();
        ctx.arc(x, 29, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      const label =
        type === 'suv' ? 'RIDGE' : type === 'coupe' ? 'COMET' : type === 'police' ? 'PATROL' : 'VELOCE';
      ctx.font = '900 italic 65px Arial, sans-serif';
      for (let i = 0; i < label.length; i++) {
        const x = 256 + (i - (label.length - 1) / 2) * 78;
        ctx.fillStyle = '#4c2924';
        ctx.fillText(label[i]!, x + 2, 294);
        ctx.fillStyle = '#efdec0';
        ctx.fillText(label[i]!, x, 288);
      }
    });
    map.anisotropy = 4;
    const plate = new T.PlaneGeometry(0.396, 0.155);
    const badge = new T.PlaneGeometry(0.526, 0.086);
    const tail = type === 'suv' ? 1.093 : type === 'sport' ? 0.848 : 0.968;
    plate.translate(0, tail - 0.42, 2.346);
    badge.translate(0, tail - (type === 'sport' ? 0.012 : 0.042), type === 'sport' ? 2.322 : 2.28);
    const plateUV = plate.attributes.uv!;
    const badgeUV = badge.attributes.uv!;
    for (let i = 0; i < 4; i++) {
      plateUV.setY(i, (113 + plateUV.getY(i) * 206) / 320);
      badgeUV.setY(i, (badgeUV.getY(i) * 106) / 320);
    }
    badgeGeometry.set(type, mergeGeometries([plate, badge]));
    plates.set(type, new T.MeshBasicMaterial({ map, alphaTest: 0.48 }));
  }
  return plates.get(type);
}
const glowMaterial = (color: T.ColorRepresentation, opacity: number) =>
  new T.MeshBasicMaterial({
    map: halo,
    color,
    transparent: true,
    blending: T.AdditiveBlending,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
const strobeBox = new T.BoxGeometry(0.562, 0.119, 0.204);
const brakeSpill = mergeGeometries(
  [-1, 1].map((s) => new T.PlaneGeometry(1.09, 2.64).rotateX(-Math.PI / 2).translate(s * 0.605, 0.042, 2.62)),
);
const plume = mergeGeometries(
  [-0.793, -0.633, 0.633, 0.793].map((x) =>
    new T.CylinderGeometry(0.016, 0.055, 1, 10, 4, true).rotateX(Math.PI / 2).translate(x, 0, 0.5),
  ),
);
function boostFX(parent: T.Object3D) {
  const g = new T.Group();
  parent.add(g);
  const material = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float clock;
      varying vec2 coord;
      void main(){
        coord=uv;
        vec3 p=position;
        float phase=(p.x>0.?1.:-1.)*clock*37.+p.x*9.;
        p.y+=sin(p.z*13.+phase)*.016*p.z;
        p.x+=cos(p.z*10.+phase)*.009*p.z;
        p.z*=.93+.14*cos(phase);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec2 coord;
      uniform float clock;
      void main(){
        float t=coord.y;
        float wave=.73+.24*sin(t*31.-clock*48.);
        float opacity=(1.-smoothstep(.08,.998,t))*wave;
        vec3 tint=mix(vec3(.71,.91,1.),vec3(.046,.19,.91),smoothstep(.0,.55,t));
        gl_FragColor=vec4(tint,opacity);
        #include <colorspace_fragment>
      }`,
  });
  mesh(g, plume, material, false);
  const jetGlow = glowMaterial(0x47caff, 0.89);
  for (const s of [-1, 1]) {
    const light = mesh(g, quad, jetGlow, false);
    light.position.set(s * 0.713, 0, 0.16);
    light.scale.set(0.826, 0.513, 1);
  }
  g.position.set(0, 0.244, 2.364);
  g.visible = false;
  g.userData.pulse = material.uniforms.clock;
  return g;
}

export function makeCar(color = '#ef4331', type = 'sport', detail = true) {
  finishes();
  wheelTooling();
  const key = type + detail;
  if (!shellCache.has(key)) shellCache.set(key, makeShell(type, detail));
  const shell = shellCache.get(key)!;
  const car = new T.Group(),
    body = new T.Group();
  car.name = type;
  // Set the unladen track and overall width per body shell. Wheelbase and
  // world collision lengths continue to match the driving model.
  car.scale.x = type === 'sport' ? 0.948 : type === 'suv' ? 0.985 : 0.957;
  car.add(body);
  const weather = detail ? { value: 0 } : null;
  const finish = bodyFinish(type === 'police' ? 0x142136 : color, detail);
  // Garage and player cars can share geometry but not a wetness setting.
  const paint = mesh(body, shell.paint, detail ? finish.clone() : finish);
  if (detail)
    paint.material.onBeforeCompile = (shader, renderer) => {
      shader.uniforms.rainFilm = weather!;
      finish.onBeforeCompile(shader, renderer);
    };
  paint.name = 'bodywork';
  let spinAngle = 0;
  const phase = detail ? null : { value: new T.Vector3(1, 0, 0) };
  const movingTrim = detail ? null : trafficTrim(phase);
  mesh(body, shell.dark, movingTrim ?? trim).name = 'trim';
  const lights = mesh(body, shell.lit, detail ? lit : trafficLamp, false);
  mesh(car, shadowPlane, shadowMat, false).position.y = 0.031;
  const tails: T.Object3D[] = [];
  let brake: T.MeshBasicMaterial,
    flare: T.MeshBasicMaterial,
    jet: ReturnType<typeof boostFX>,
    left: T.MeshBasicMaterial,
    right: T.MeshBasicMaterial,
    calipers: T.InstancedMesh,
    spill: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  const frontMotion = { value: 0 },
    rearMotion = { value: 0 };
  const wheels: {
      turn: T.Group;
      roll: T.Group;
      alloy: T.Mesh;
      front: boolean;
      side: number;
      track: number;
      radius: number;
    }[] = [],
    reverse: T.Object3D[] = [];
  if (detail) {
    mesh(body, shell.chrome, metal);
    if (shell.glass) mesh(body, shell.glass, glass).name = 'lenses';
    mesh(body, shell.panes, makeGlazing(weather), false).name = 'glazing';
    brake = lit.clone();
    brake.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec3 lensLocal;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n lensLocal=position;',
        );
      shader.fragmentShader =
        'varying vec3 lensLocal;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        float u=abs(lensLocal.x),v=lensLocal.y;
        float ridge=(.5+.5*cos(u*610.))*(1.-smoothstep(.004,.010,fwidth(u)));
        float glint=smoothstep(.9,1.,sin((v+.017*u)*111.));
        diffuseColor.rgb *= 1.18-.52*ridge;
        diffuseColor.rgb += vec3(.15,.033,.022)*glint;
      `,
        );
    };
    mesh(body, shell.brakes, brake, false).name = 'brake lamps';
    const plateMaterial = licensePlate(type);
    mesh(body, badgeGeometry.get(type), plateMaterial, false).name = 'registration';
    const frontTires = rubberFinish(weather, frontMotion);
    const rearTires = rubberFinish(weather, rearMotion);
    flare = glowMaterial(0xff1723, 0.57);
    spill = mesh(car, brakeSpill, glowMaterial(0xf42121, 0.15), false);
    spill.name = 'brake reflection';
    for (const s of [-1, 1]) {
      const backup = mesh(body, quad, new T.MeshBasicMaterial({ color: 0xfff7d5 }), false);
      backup.visible = false;
      backup.position.set(s * 0.816, shell.tail - (type === 'sport' ? 0.389 : 0.381), 2.333);
      backup.scale.set(0.129, type === 'sport' ? 0.024 : 0.041, 1);
      reverse.push(backup);
      const glow = mesh(body, quad, flare, false);
      tails.push(glow);
      glow.position.set(s * 0.518, shell.tail - 0.181, type === 'sport' ? 2.348 : 2.306);
      glow.scale.set(1.48, 0.64, 1);
      for (const z of [-axle, axle]) {
        const turn = new T.Group(),
          roll = new T.Group();
        const track = type === 'sport' ? (z < 0 ? 0.856 : 0.89) : z < 0 ? 0.835 : 0.864;
        const radius = type === 'suv' ? 0.358 : wheelR;
        turn.position.set(s * track, radius, z);
        turn.scale.y = turn.scale.z = radius / wheelR;
        turn.scale.x = s;
        turn.add(roll);
        car.add(turn);
        const alloy = mesh(roll, rotorGeometry, metal);
        alloy.name = 'alloy wheel';
        const tireMesh = mesh(roll, rubberGeometry, z < 0 ? frontTires : rearTires);
        tireMesh.name = z < 0 ? 'front tire' : 'rear tire';
        tireMesh.scale.x = z > 0 && type === 'sport' ? 1.057 : 1;
        wheels.push({ turn, roll, alloy, front: z < 0, side: s, track, radius });
      }
    }
    // The opaque tire and inner disc hide the spokes from behind. Test
    // the steered, mirrored wheel plane and retain grazing views.
    const localEye = new T.Vector3();
    car.userData.wheelView = (eye?: T.Vector3) => {
      for (const { turn, alloy } of wheels)
        alloy.visible = !eye || turn.worldToLocal(localEye.copy(eye)).x > -0.35;
    };
    // One instanced draw. Calipers follow the steering knuckle without
    // rotating with the brake disc. Mirror with a rotation, not negative scale.
    calipers = new T.InstancedMesh(caliperGeometry, trim, 4);
    calipers.name = 'calipers';
    calipers.frustumCulled = false;
    calipers.instanceMatrix.setUsage(T.DynamicDrawUsage);
    car.add(calipers);
    jet = boostFX(body);
  }
  if (type === 'police') {
    left = new T.MeshBasicMaterial({ color: 0x289aff, toneMapped: false });
    right = new T.MeshBasicMaterial({ color: 0xff173a, toneMapped: false });
    mesh(body, strobeBox, left, false).position.set(-0.288, shell.roofHeight + 0.142, 0.07);
    mesh(body, strobeBox, right, false).position.set(0.288, shell.roofHeight + 0.142, 0.07);
  }
  const knuckle = detail ? new T.Object3D() : null;
  car.userData.update = (
    dt: number,
    speed = 0,
    steer = 0,
    braking = false,
    time = 0,
    boost = false,
    state: Partial<Vehicle> | null = null,
  ) => {
    if (detail && paint.material instanceof T.MeshPhysicalMaterial) {
      const wet = state?.wet || 0;
      weather!.value = wet;
      frontMotion.value = T.MathUtils.smoothstep(Math.abs(speed), 2, 17);
      rearMotion.value = frontMotion.value * (1 - (state?.lock || 0));
      paint.material.clearcoatRoughness = 0.105 - 0.064 * wet;
      paint.material.clearcoat = 0.78 + 0.22 * wet;
      const moving = Math.min(1, Math.abs(speed) * 0.83);
      const rack = state?.rack ?? steer * 0.45;
      for (const backup of reverse) backup.visible = speed < -0.25;
      let index = 0;
      for (const w of wheels) {
        // The inner front tire turns further and rolls less distance.
        const spin = speed - w.side * (state?.yawRate || 0) * w.track * car.scale.x;
        const lock = state?.lock ?? (state?.handbrake ? 1 : 0);
        const traction = w.front ? 1 : (1 - 0.964 * lock) * (1 + 0.39 * (state?.rearSpin || 0));
        w.roll.rotation.x -= (spin * dt * traction) / w.radius;
        if (w.front) {
          const curve = Math.tan(rack);
          w.turn.rotation.y = -Math.atan(curve / (1 - (w.side * w.track * car.scale.x * curve) / (2 * axle)));
        }
        knuckle!.scale.set(1, w.turn.scale.y, w.turn.scale.z);
        knuckle!.position.copy(w.turn.position);
        knuckle!.rotation.y = w.turn.rotation.y + (w.side === -1 ? Math.PI : 0);
        knuckle!.updateMatrix();
        calipers.setMatrixAt(index++, knuckle!.matrix);
      }
      calipers.instanceMatrix.needsUpdate = true;
      body.rotation.z = T.MathUtils.damp(
        body.rotation.z,
        state?.roll != null ? state.roll * moving : steer * Math.min(1, Math.abs(speed) * 0.064) * 0.027,
        17,
        dt,
      );
      const dive =
        state?.pitch != null ? state.pitch * moving : braking && speed > 1 ? -0.016 : boost ? 0.011 : 0;
      body.rotation.x = T.MathUtils.damp(body.rotation.x, dive, 19, dt);
      const pressure = braking ? 0.5 + 0.5 * (state?.brakePressure ?? 1) : 0;
      brake.color.setScalar(1.56 + pressure * 3.3);
      flare.opacity = 0.45 + pressure * 0.85;
      spill.visible = !!braking;
      spill.material.opacity = pressure * (0.158 + 0.276 * wet);
      jet.visible = !!boost;
      jet.userData.pulse.value = time;
      if (boost) jet.scale.z = 0.31 + Math.sin(time * 55) * 0.061 + Math.sin(time * 32) * 0.043;
    } else {
      spinAngle = (spinAngle - (dt * speed) / wheelR) % (2 * Math.PI);
      phase!.value.set(
        Math.cos(spinAngle),
        Math.sin(spinAngle),
        T.MathUtils.smoothstep(Math.abs(speed), 4, 18),
      );
      const weight = braking && speed > 1 ? -0.008 : 0;
      body.rotation.x = T.MathUtils.damp(body.rotation.x, weight, 12, dt);
      body.rotation.z = T.MathUtils.damp(
        body.rotation.z,
        steer * Math.min(0.019, Math.abs(speed) * 0.002),
        9,
        dt,
      );
      lights.material = braking ? trafficBrake : trafficLamp;
    }
    if (left) {
      const pulse = Math.sin(time * 23) > 0.12;
      left.color.setHex(pulse ? 0x9feaff : 0x1547af);
      right.color.setHex(pulse ? 0x9c102a : 0xff9492);
    }
  };
  car.userData.update(0);
  // Remote cars share the shell, paint and lamps. Only the wheel phase
  // needs its own material and a matching release on replacement.
  return Object.assign(car, {
    disposeTrafficTrim: () => movingTrim?.dispose(),
    // Read after the shared world update, including suspension and body roll.
    readTailLights(pair: readonly [T.Vector4, T.Vector4]) {
      for (let i = 0; i < 2; i++) {
        const target = pair[i]!,
          lamp = tails[i];
        if (lamp) target.set(0, 0, 0, 1).applyMatrix4(lamp.matrixWorld).setW(flare.opacity);
        else target.set(0, 0, 0, 0);
      }
    },
  });
}
