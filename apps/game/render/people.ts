interface Joint {
  name: string;
  id: number;
  base: T.Vector3;
  offset: [number, number, number];
  parent: number | undefined;
}
import * as T from 'three';

// One shared skinned surface per outfit, with local material variation.
const templates = new Map<number, ReturnType<typeof design>>();
const fabric = new T.MeshStandardMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  roughness: 0.82,
  metalness: 0,
  envMapIntensity: 0.4,
});
fabric.onBeforeCompile = (shader) => {
  shader.vertexShader =
    'attribute float finish; varying float sheen; varying vec3 sewn;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      sewn=position;
      sheen=finish;
    `,
    );
  shader.fragmentShader =
    'varying float sheen; varying vec3 sewn;\n' +
    shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      // Hide the woven detail beyond the resolution of the display.
      float scale=length(fwidth(sewn));
      float fibre=sin((sewn.x+sewn.z*.84)*1700.)*sin(sewn.y*1950.);
      float cloth=1.-smoothstep(.001,.005,scale);
      diffuseColor.rgb *= 1. + (1.-smoothstep(.06,.25,sheen))*cloth*fibre*.083;
      // Fine skin grain and directional highlights on brushed hair.
      float dermis = smoothstep(.24,.267,sheen)*(1.-smoothstep(.326,.34,sheen));
      float beard = dermis*clamp((sheen-.27)*18.,0.,1.);
      float locks = 1.-smoothstep(.001,.007,abs(sheen-.36));
      vec3 st=fract(floor(sewn*vec3(1580.,740.,1390.))*.1031);
      st+=dot(st,st.zyx+33.33);
      float grain=fract((st.x+st.y)*st.z)-.5;
      diffuseColor.rgb *= 1.+cloth*((dermis*.051+beard*.58)*grain
          +locks*.18*sin(1570.*sewn.x+680.*sewn.y+9.*sin(31.*sewn.z)));
      roughnessFactor = mix(roughnessFactor,.16,sheen);
    `,
    );
};
const cream = 0xfff3d9,
  navy = 0x132337,
  charcoal = 0x1e1821,
  gold = 0xffbe54;
const looks: [number, number, number, number, number, number, number, number][] = [
  // skin, hair, shirt, trousers, shoe, trim, build, height
  [0xb97654, 0x281c20, 0x146966, 0x32425b, 0xf0e7d3, 0xc54834, 0.973, 1],
  [0xde9065, 0x382124, 0xbc4250, 0x355579, 0xffebbb, 0xffd15b, 0.86, 0.943],
  [0x79432f, 0x211920, 0xe5e5dc, 0x31486d, 0xd64542, 0xec5a34, 1.04, 1.044],
  [0xf1b58f, 0xc57a3e, 0xcb8c38, 0xfaf1d9, 0xf8e4c6, 0xfff4e0, 0.84, 0.933],
  [0xab6041, 0x321d20, 0x4e3586, 0x222337, 0xfff3e9, 0x78d9df, 0.98, 1.01],
  [0xc87a51, 0x291c22, 0x55ada8, 0x252039, 0xc4f6fa, 0xf67862, 0.87, 0.966],
  [0xf5b180, 0x75503c, 0xbd6231, 0x345481, 0x1b202b, 0xfee7b5, 1.16, 1.003],
  [0x693226, 0x19111a, 0xb6879d, 0x277993, 0xeee1d8, 0xffda77, 0.91, 0.971],
  [0xd88b63, 0x29222d, 0x2a3e5e, 0xceb990, 0x2d1d28, 0xf6efdb, 1.03, 0.992],
];
const { sin, cos, PI, sqrt, acos, atan2, max, min } = Math;
const TAU = PI * 2,
  mix = T.MathUtils.lerp,
  clamp = T.MathUtils.clamp;
const smooth = (t: number) => t * t * (3 - 2 * t);
const leg = 0.423;
export function jumpHeight(t: number) {
  const flight = clamp(t - 0.108, 0, 0.7);
  return 4.905 * flight * (0.7 - flight);
}

function design(index: number) {
  const [skin, hair, shirt, pants, shoe, accent, build, height] = looks[index]!;
  const hero = index === 0,
    slim = index % 2 === 1;
  const tank = [2, 3, 5].includes(index),
    shorts = [1, 2, 3, 6, 8].includes(index);
  const positions: number[] = [],
    triangles: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    finishes: number[] = [],
    bones: number[] = [],
    weights: number[] = [],
    joints: Joint[] = [];
  const sides = hero ? 24 : 9;
  let current: Joint,
    complexion = false;
  const joint = (name: string, parent: Joint | null, x: number, y: number, z: number) => {
    const base = new T.Vector3(x, y, z);
    if (parent) base.add(parent.base);
    current = { name, parent: parent?.id, offset: [x, y, z], base, id: joints.length };
    joints.push(current);
    return current;
  };
  function add(g: T.BufferGeometry, color: T.ColorRepresentation) {
    // Preserve the index of every garment section when merging. Shared
    // vertices then need only one skinning pass per bone transform.
    const first = positions.length / 3;
    if (g.index) for (const i of g.index.array) triangles.push(first + i);
    else for (let i = 0; i < g.attributes.position!.count; i++) triangles.push(first + i);
    const c = new T.Color(color);
    g.translate(...current.base.toArray());
    positions.push(...g.attributes.position!.array);
    normals.push(...g.attributes.normal!.array);
    const isHead = current.name === 'head',
      isShirt = current.name === 'torso';
    const hinge = /^(knee|elbow|wrist)/.test(current.name);
    const sheen =
      color === gold || color === 0x518090 || (isHead && color === navy)
        ? 0.92
        : color === hair
          ? 0.36
          : color === skin
            ? 0.27
            : 0;
    for (let i = 0; i < g.attributes.position!.count; i++) {
      const { position, normal } = g.attributes;
      const x = position!.getX(i) - current.base.x,
        y = position!.getY(i) - current.base.y,
        z = position!.getZ(i) - current.base.z;
      let ao = 1 - 0.09 * max(0, -normal!.getY(i));
      if (isShirt) ao *= 1 - 0.27 * smooth(clamp((y - 0.33) / 0.15, 0, 1));
      if (isHead && color === skin) ao *= 0.76 + 0.24 * smooth(clamp(y / 0.092, 0, 1));
      if (current.name.startsWith('hip')) ao *= 1 - 0.24 * smooth(clamp((y + 0.175) / 0.16, 0, 1));
      let warmth = 0;
      if (color === skin) {
        const cheek = clamp(1 - Math.abs(y - 0.081) * 32, 0, 1) * clamp(-z * 14, 0, 1);
        if (isHead) {
          warmth = 0.14 * cheek + 0.09 * clamp((Math.abs(x) - 0.078) * 60, 0, 1);
          ao *= 1 - 0.25 * clamp(1 - Math.abs(y - 0.111) * 46, 0, 1) * clamp(-z * 10, 0, 1);
        } else if (isShirt) ao *= 0.86 + 0.12 * clamp(-z * 9, 0, 1);
        else if (current.name.startsWith('arm') && !tank) ao *= 0.69 + 0.31 * clamp((-y - 0.19) * 15, 0, 1);
      }
      if (color === hair) ao *= 0.69 + 0.48 * clamp((y - 0.112) * 8, 0, 1);
      if (color === navy && isHead) ao *= 0.55 + 1.22 * clamp((y - 0.085) * 26, 0, 1);
      if (color === pants && !shorts) {
        const faded = clamp(1 - Math.abs(z + 0.09) * 12, 0, 1);
        ao *= 0.86 + 0.32 * faded + 0.054 * sin(66 * x + 43 * y);
      }
      let beard = 0;
      if (complexion && z < 0.027) {
        const u = Math.abs(x);
        const face = clamp((-z + 0.02) * 16, 0, 1);
        const hollow = Math.exp(-(((y - 0.11) / 0.014) ** 2 + ((u - 0.036) / 0.024) ** 2));
        const nose = Math.exp(-(((y - 0.075) / 0.011) ** 2 + (x / 0.019) ** 2));
        ao *= 1 - 0.19 * face * hollow - 0.19 * nose * clamp((0.077 - y) * 182, 0, 1);
        warmth += 0.095 * nose;
        if (hero || index === 4 || index === 8) {
          const jaw = 0.032 + 0.051 * smooth(clamp((u - 0.005) / 0.085, 0, 1));
          const moustache =
            clamp(1.4 - Math.abs(y - 0.058 + u * 0.22) / 0.008, 0, 1) * clamp(1.65 - (u - 0.012) * 79, 0, 1);
          const beardLine = smooth(clamp(0.48 + (jaw - y) * 46, 0, 1));
          beard =
            max(beardLine, moustache) *
            clamp((0.026 - z) * 21, 0, 1) *
            (hero ? 0.81 : index === 4 ? 0.9 : 0.49);
        }
      }
      colors.push(
        mix(c.r * ao * (1 + warmth), 0.028, beard),
        mix(c.g * ao * (1 - 0.41 * warmth), 0.019, beard),
        mix(c.b * ao * (1 - 0.33 * warmth), 0.017, beard),
      );
      finishes.push(sheen + beard * 0.054);
      const shoulder = current.name.startsWith('arm');
      const pivot = current.name.startsWith('knee') ? 0.092 : 0.074;
      const blend = hinge
        ? current.name.startsWith('wrist')
          ? 0.52 * smooth(clamp((y + 0.037) / 0.05, 0, 1))
          : smooth(clamp(0.5 + y / (pivot * 2), 0, 1))
        : shoulder
          ? 0.72 *
            smooth(clamp((y + 0.086) / 0.139, 0, 1)) *
            clamp(0.72 - x * Math.sign(current.base.x) * 6, 0, 1)
          : 0;
      bones.push(current.id, current.parent || 0, 0, 0);
      weights.push(1 - blend, blend, 0, 0);
    }
  }
  function face(color: T.ColorRepresentation, ...pts: number[][]) {
    const g = new T.BufferGeometry().setFromPoints(pts.map((p) => new T.Vector3(...p)));
    const idx = [];
    for (let i = 2; i < pts.length; i++) idx.push(0, i - 1, i);
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, color);
  }
  // Each section is [height, horizontal radius, depth, forward offset, lateral offset].
  function shape(
    color: T.ColorRepresentation,
    rows: number[][],
    count = sides,
    sculpt?: ((x: number, y: number, z: number, a: number) => number[]) | null,
  ) {
    const v = [],
      idx = [];
    for (const [y, w, d, z = 0, x = 0] of rows) {
      for (let i = 0; i < count; i++) {
        const a = (TAU * i) / count;
        const px = x + sin(a) * w!,
          pz = z + cos(a) * d!;
        if (sculpt) v.push(...sculpt(px, y!, pz, a));
        else v.push(px, y!, pz);
      }
    }
    for (let j = 0; j < rows.length - 1; j++) {
      for (let i = 0; i < count; i++) {
        const a = j * count + i,
          b = j * count + ((i + 1) % count);
        idx.push(a, b, a + count, b, b + count, a + count);
      }
    }
    const last = (rows.length - 1) * count;
    for (let i = 1; i < count - 1; i++) idx.push(0, i + 1, i, last, last + i, last + i + 1);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, color);
  }
  function oval(
    color: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0,
  ) {
    const g = new T.SphereGeometry(1, hero ? 12 : 7, hero ? 7 : 4);
    add(g.scale(w, h, d).rotateZ(angle).translate(x, y, z), color);
  }
  function block(
    color: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rz = 0,
  ) {
    add(new T.BoxGeometry(w, h, d).rotateZ(rz).translate(x, y, z), color);
  }
  function thread(color: T.ColorRepresentation, a: number[], b: number[], r = 0.004) {
    const A = new T.Vector3(...a),
      B = new T.Vector3(...b);
    const g = new T.CylinderGeometry(r, r, A.distanceTo(B), 5, 1, true);
    g.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize()),
    );
    add(g.translate(...A.lerp(B, 0.5).toArray()), color);
  }

  const hips = joint('hips', null, 0, 0.93, 0);
  shape(pants, [
    [-0.073, 0.116, 0.093, 0.013],
    [-0.016, 0.178, 0.122, 0.012],
    [0.087, 0.158, 0.103],
  ]);
  shape(0x332537, [
    [0.064, 0.164, 0.11],
    [0.105, 0.158, 0.105],
  ]);
  if (hero) {
    block(0xb9976b, 0, 0.084, -0.111, 0.063, 0.03, 0.012);
    for (const s of [-1, 1]) block(0x1a2a40, 0.121 * s, 0.086, 0.065, 0.024, 0.05, 0.027);
  }
  const torso = joint('torso', hips, 0, 0.075, 0);
  const w = slim ? 0.9 : 1;
  const coat = [
    [hero ? -0.058 : -0.033, 0.194, 0.145],
    [0.022, 0.185, 0.131],
    [0.121, slim ? 0.142 : 0.169, 0.115],
    [0.235, 0.187 * w, 0.13, -0.006],
    [0.33, 0.218 * w, 0.14, -0.009],
    [0.409, 0.218 * w, 0.115],
    [0.449, 0.184 * w, 0.093],
    [0.483, 0.101, 0.076],
    [0.483, 0.061, 0.048],
  ];
  // Tailor the whole shirt, including its artwork, to one continuous
  // surface. Tension folds fan out from the waist and armpits.
  function drape(x: number, y: number, z: number) {
    const side = Math.abs(x),
      outer = smooth(clamp((side - 0.068) * 9, 0, 1));
    const waist = 1 - smooth(clamp((y - 0.053) * 6, 0, 1));
    const tuck = sin(77 * y + 42 * side + sin(18 * x)) * outer * (0.0046 + 0.0017 * sin(y * 36));
    const crinkle = waist * (0.0037 * sin(x * 95 + 10 * y) + 0.0027 * sin(86 * y - 24 * side));
    const fold = (crinkle + tuck) * (1 - smooth(clamp((y - 0.342) * 10, 0, 1)));
    return [x * (1 + fold * 3.7), y + 0.006 * waist * sin(24 * x + 3 * z), z + fold * clamp(z * 14, -1, 1)];
  }
  function sections(rows: number[][], interval: number) {
    const fitted = [];
    for (let n = 0; n < rows.length - 1; n++) {
      const a = rows[n],
        b = rows[n + 1],
        steps = Math.max(1, Math.ceil((b![0]! - a![0]!) / interval));
      for (let i = 0; i < steps; i++)
        fitted.push([0, 1, 2, 3, 4].map((k) => mix(a![k] || 0, b![k] || 0, i / steps)));
    }
    fitted.push(rows.at(-1)!);
    return fitted;
  }
  shape(shirt, sections(coat, hero ? 0.016 : 0.054), hero ? 36 : 12, drape);
  shape(
    skin,
    [
      [0.433, 0.078, 0.068],
      [0.467, 0.083, 0.079, -0.01],
      [0.482, 0.075, 0.076, -0.011],
      [0.495, 0.063, 0.065, -0.012],
      [0.515, 0.058, 0.061, -0.009],
      [0.551, 0.062, 0.063, -0.019],
      [0.581, 0.061, 0.057, -0.022],
      [0.608, 0.045, 0.046, -0.026],
    ],
    hero ? 36 : 10,
  );
  if (hero) {
    // Fit the pocket, embroidered sunset, and lapels to the actual shell of the shirt.
    function textile(x: number, y: number, side = 1, bias = 0.005) {
      let n = 1;
      while (coat[n]![0]! < y && n < coat.length - 2) n++;
      const a = coat[n - 1],
        b = coat[n],
        f = (y - a![0]!) / (b![0]! - a![0]!);
      const rad = mix(a![1]!, b![1]!, f),
        depth = mix(a![2]!, b![2]!, f),
        center = mix(a![3] || 0, b![3] || 0, f);
      return drape(x, y, center + side * (bias + depth * sqrt(max(0, 1 - (x / rad) ** 2))));
    }
    const patch = (c: number, side: number, bias: number, ...points: number[][]) =>
      face(c, ...points.map(([x, y]) => textile(x!, y!, side, bias)));
    const print = [0xff8566, 0xff9365, 0xffaa5d, 0xffbc5d, 0xffd15e, 0xffdf73, 0xffe580];
    for (let j = 0; j < 7; j++) {
      const y0 = -0.107 + j * 0.032,
        y1 = y0 + 0.027;
      const radius = (y: number) => sqrt(max(0, 0.117 ** 2 - y * y));
      for (let k = -4; k < 4; k++) {
        patch(
          print[j]!,
          1,
          0.005,
          [(radius(y0) * k) / 4, 0.277 + y0],
          [(radius(y0) * (k + 1)) / 4, 0.277 + y0],
          [(radius(y1) * (k + 1)) / 4, 0.277 + y1],
          [(radius(y1) * k) / 4, 0.277 + y1],
        );
      }
    }
    for (const [x, y, r, s] of [
      [-0.047, 0.351, 0.067, 1],
      [0.067, 0.299, 0.053, -1],
    ]) {
      const p = (dx: number, dy: number) => [x! + dx * s! * r!, y! + dy * r!];
      patch(navy, 1, 0.012, p(-0.18, -2.56), p(0.06, -2.56), p(0.06, -1), p(0.03, -0.01), p(-0.026, -0.01));
      for (const [dx, dy] of [
        [-1.1, -0.31],
        [-0.82, 0.28],
        [-0.26, 0.54],
        [0.68, 0.42],
        [1.02, -0.12],
        [0.67, -0.6],
        [-0.57, -0.66],
      ]) {
        const mid = dx! * 0.47;
        patch(navy, 1, 0.012, p(0, 0), p(mid, dy! * 0.52 + 0.245), p(dx!, dy!), p(mid, dy! * 0.52 + 0.041));
      }
    }
    const inset = new T.BufferGeometry(),
      opening = [],
      seams = [];
    const panel = sections(coat.slice(0, 7), 0.016);
    const widthAt = (y: number) =>
      0.029 + 0.011 * smooth(clamp((0.14 - y) * 5, 0, 1)) + 0.043 * smooth(clamp((y - 0.28) * 5.5, 0, 1));
    for (let row = 0; row < panel.length; row++) {
      const y = panel[row]![0],
        width = widthAt(y!);
      for (let i = 0; i < 5; i++) {
        const x = width * (i / 2 - 1);
        opening.push(
          ...textile(x, y! + 0.012 * (x / width) ** 2 * smooth(clamp((y! - 0.386) * 15, 0, 1)), -1, 0.005),
        );
        const v = 5 * row + i;
        if (row > 0 && i < 4) seams.push(v - 5, v, v - 4, v - 4, v, v + 1);
      }
    }
    inset.setAttribute('position', new T.Float32BufferAttribute(opening, 3));
    inset.setIndex(seams);
    inset.computeVertexNormals();
    add(inset, 0xe2decd);
    // Round the neckline into the throat and tuck the top edge into the skin.
    const chest = (t: number, h: number) => {
      const a = 2 * t - 1;
      const x = a * 0.073;
      const [, , z] = textile(x, 0.449 + 0.012 * a * a, -1, 0.006);
      const y = mix(0.449 + 0.012 * a * a, 0.516, h);
      return [
        mix(x, 0.053 * a, h),
        y,
        mix(z!, -0.009 - 0.058 * sqrt(1 - 0.8 * a * a), h) - 0.006 * sin(h * PI),
      ];
    };
    strip(skin, 26, chest, 6);
    strip(0xe2decd, 26, (t, h) => {
      const [x, y, z] = chest(t, 0.04 * h);
      return [x!, y!, z! - 0.0016];
    });
    strip(0x216c64, 32, (t, h) => {
      const a = (t - 0.5) * 4.72;
      const rear = cos(a);
      return [
        sin(a) * mix(0.117, 0.083, h),
        mix(0.44 - 0.011 * rear, 0.493 + 0.008 * rear, h),
        rear * mix(0.11, 0.074, h) - 0.005,
      ];
    });
    for (const s of [-1, 1]) {
      strip(0x104949, 20, (t, h) => {
        const y = mix(-0.054, 0.422, t);
        return textile(s * (widthAt(y) + 0.008 * h), y, -1, 0.007);
      });
      strip(0x287773, 20, (t, h) => {
        const y = mix(-0.054, 0.422, t);
        return textile(s * (widthAt(y) + 0.002 + 0.012 * h), y, -1, 0.009);
      });
    }
    for (const s of [-1, 1]) {
      patch(
        0x0d656d,
        -1,
        0.009,
        [s * 0.074, 0.466],
        [s * 0.143, 0.4],
        [s * 0.068, 0.357],
        [s * 0.035, 0.257],
      );
      patch(
        0x267d74,
        -1,
        0.013,
        [s * 0.073, 0.474],
        [s * 0.139, 0.41],
        [s * 0.063, 0.376],
        [s * 0.035, 0.271],
      );
      thread(gold, textile(s * 0.067, 0.459, -1, 0.014), textile(0, 0.311, -1, 0.017), 0.003);
      for (let i = 0; i < 4; i++) {
        const x = s * (0.089 + (i % 2) * 0.034),
          y = 0.024 + i * 0.086;
        for (const side of [-1, 1])
          for (let n = 0; n < 5; n++) {
            const a = (TAU * n) / 5;
            const point = (angle: number, r: number) => [x + cos(angle) * r, y + sin(angle) * r];
            patch(
              i % 2 ? 0x80af9d : 0x47968b,
              side,
              0.008,
              [x, y],
              point(a - 0.43, 0.015),
              point(a, 0.027),
              point(a + 0.43, 0.015),
            );
          }
      }
    }
    block(gold, 0, 0.306, -0.172, 0.016, 0.019, 0.005, 0.7);
    for (let j = 0; j < 5; j++) {
      const y0 = 0.013 + j * 0.061;
      const [x, y, z] = textile(widthAt(y0) + 0.011, y0, -1, 0.013);
      oval(0xe9d6b8, x!, y!, z!, 0.0055, 0.0055, 0.0025);
    }
    // Curved stitched hems, a separate folded collar, and subtle pressure folds.
    for (const s of [-1, 1]) {
      for (let j = 0; j < 8; j++) {
        const x = s * j * 0.024;
        thread(0x16595d, textile(x, -0.044, 1, 0.002), textile(x + s * 0.024, -0.044, 1, 0.002), 0.0018);
        thread(0x2e9b96, textile(x, 0.393, 1, 0.003), textile(x + s * 0.024, 0.393, 1, 0.003), 0.0013);
      }
      patch(
        0x054d57,
        1,
        0.008,
        [s * 0.001, 0.457],
        [s * 0.099, 0.438],
        [s * 0.151, 0.425],
        [s * 0.087, 0.467],
        [0, 0.481],
      );
      for (let j = 0; j < 3; j++) {
        const y = 0.022 + j * 0.038;
        patch(0x0b797c, 1, 0.004, [s * 0.143, y], [s * 0.061, y + 0.009], [s * 0.144, y + 0.006]);
      }
    }
  } else {
    if (index === 6 || index === 8)
      shape(accent, [
        [0.207, 0.187, 0.137, -0.006],
        [0.258, 0.201, 0.145, -0.009],
      ]);
    if (index === 4) {
      shape(
        navy,
        [
          [0.048, 0.108, 0.063, 0.152],
          [0.117, 0.157, 0.097, 0.149],
          [0.307, 0.141, 0.087, 0.14],
          [0.382, 0.126, 0.072, 0.13],
          [0.41, 0.077, 0.047, 0.121],
        ],
        11,
      );
      shape(
        accent,
        [
          [0.092, 0.093, 0.032, 0.237],
          [0.113, 0.118, 0.047, 0.22],
          [0.196, 0.112, 0.043, 0.22],
          [0.208, 0.109, 0.035, 0.218],
        ],
        10,
      );
      thread(charcoal, [-0.085, 0.184, 0.25], [0.085, 0.184, 0.25], 0.004);
      block(gold, -0.071, 0.174, 0.254, 0.008, 0.018, 0.005);
      for (const s of [-1, 1]) thread(navy, [s * 0.12, 0.421, -0.102], [s * 0.116, 0.068, -0.09], 0.022);
    }
    shape(
      accent,
      [
        [0.451, 0.124, 0.094],
        [0.467, 0.113, 0.088],
        [0.484, 0.087, 0.08],
      ],
      12,
    );
    if (slim) {
      // Thin chain and pendant above a fitted hem.
      for (const s of [-1, 1]) thread(gold, [s * 0.073, 0.456, -0.084], [0, 0.333, -0.159], 0.0026);
      block(gold, 0, 0.329, -0.158, 0.014, 0.021, 0.008, 0.67);
      shape(
        accent,
        [
          [-0.034, 0.198, 0.15],
          [-0.018, 0.196, 0.148],
        ],
        12,
        drape,
      );
    } else if (index !== 4) {
      for (const s of [-1, 1]) {
        thread(accent, [s * 0.098, 0.455, 0.074], [s * 0.17, 0.402, 0.079], 0.005);
        thread(accent, [s * 0.098, 0.455, -0.074], [s * 0.17, 0.402, -0.079], 0.005);
      }
      face(
        accent,
        [0.043, 0.334, -0.151],
        [0.114, 0.334, -0.136],
        [0.114, 0.272, -0.131],
        [0.072, 0.251, -0.139],
        [0.043, 0.269, -0.143],
      );
    }
  }

  // The skin is a single continuous shell. Facial landmarks, brows, eyelids
  // and the mouth all sample its local depth instead of floating in front.
  const head = joint('head', torso, 0, 0.522, -0.029);
  const jaw = slim ? 0.93 : 1;
  const profile = [
    [0.002, 0.018, 0.022, -0.072],
    [0.008, 0.039, 0.039, -0.063],
    [0.016, 0.055 * jaw, 0.059, -0.046],
    [0.024, 0.064 * jaw, 0.072, -0.031],
    [0.032, 0.071 * jaw, 0.075, -0.027],
    [0.041, 0.074 * jaw, 0.081, -0.025],
    [0.048, 0.076 * jaw, 0.084, -0.023],
    [0.055, 0.078 * jaw, 0.086, -0.021],
    [0.063, 0.08, 0.089, -0.016],
    [0.069, 0.082, 0.091, -0.013],
    [0.073, 0.083, 0.092, -0.012],
    [0.077, 0.084, 0.094, -0.011],
    [0.082, 0.085, 0.095, -0.01],
    [0.09, 0.087, 0.098, -0.008],
    [0.097, 0.087, 0.099, -0.006],
    [0.103, 0.087, 0.099, -0.004],
    [0.109, 0.087, 0.099, -0.003],
    [0.115, 0.087, 0.1, -0.003],
    [0.121, 0.088, 0.103, -0.003],
    [0.128, 0.089, 0.105, -0.002],
    [0.138, 0.09, 0.106, 0],
    [0.153, 0.09, 0.106, 0.001],
    [0.17, 0.089, 0.103, 0.003],
    [0.184, 0.086, 0.099, 0.005],
    [0.2, 0.076, 0.09, 0.008],
    [0.215, 0.06, 0.068, 0.01],
    [0.225, 0.038, 0.045, 0.01],
    [0.23, 0.001, 0.001, 0.011],
  ];
  const sectionsAt = (y: number): [number, number, number] => {
    let n = 1;
    while (n < profile.length - 1 && profile[n]![0]! < y) n++;
    const a = profile[n - 1],
      b = profile[n],
      t = clamp((y - a![0]!) / (b![0]! - a![0]!), 0, 1);
    return [mix(a![1]!, b![1]!, t), mix(a![2]!, b![2]!, t), mix(a![3]!, b![3]!, t)];
  };
  const bell = (t: number) => Math.exp(-t * t);
  const relief = (x: number, y: number) => {
    const u = Math.abs(x);
    const bridge = 0.014 * bell((y - 0.098) / 0.03) * bell(u / 0.0115);
    const tip = 0.017 * bell((y - 0.079) / 0.0081) * bell(u / 0.012);
    const ala = 0.009 * bell((y - 0.074) / 0.0056) * bell((u - 0.012) / 0.0068);
    const cheek = 0.008 * bell((y - 0.089) / 0.019) * bell((u - 0.051) / 0.024);
    const socket = 0.0054 * bell((y - 0.111) / 0.01) * bell((u - 0.034) / 0.021);
    const brow = 0.005 * bell((y - 0.126) / 0.008) * bell((u - 0.034) / 0.021);
    const lip = 0.0042 * bell((y - 0.046) / 0.013) * bell((u - 0.013) / 0.017);
    return bridge + tip + ala + cheek + brow + lip - socket;
  };
  const front = (x: number, y: number, bias = 0) => {
    const [width, depth, z] = sectionsAt(y);
    return z - depth * sqrt(max(0, 1 - (x / width) ** 2)) - relief(x, y) - bias;
  };
  complexion = true;
  shape(
    skin,
    hero
      ? profile
      : profile.filter((_, i) => [0, 2, 4, 6, 8, 10, 11, 13, 16, 18, 19, 21, 23, 26, 27].includes(i)),
    hero ? 60 : 20,
    (x, y, z, a) => {
      // Concentrate rings around the eyes, lips and nose bridge.
      const [w, d, cz] = sectionsAt(y);
      const az = a + 0.46 * sin(a),
        u = sin(az) * w;
      return [u, y, cz + cos(az) * d - clamp(-cos(az) * 3, 0, 1) * relief(u, y)];
    },
  );
  complexion = false;
  // Shared vertices give curved collars, eyelids and lips continuous normals.
  function strip(
    color: T.ColorRepresentation,
    steps: number,
    point: (t: number, h: number) => number[],
    rows = 1,
  ) {
    const v = [],
      tri = [],
      stride = rows + 1;
    for (let j = 0; j <= steps; j++)
      for (let h = 0; h <= rows; h++) {
        const i = stride * j + h;
        v.push(...point(j / steps, h / rows));
        if (j && h) tri.push(i - stride - 1, i - stride, i - 1, i - 1, i - stride, i);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    g.setIndex(tri);
    g.computeVertexNormals();
    add(g, color);
  }
  const eyes = joint('eyes', head, 0, 0.11, 0);
  const shades = index === 3 || index === 6;
  const iris = index === 3 || index === 5 ? 0x495449 : 0x53382a;
  for (const s of [-1, 1]) {
    current = head;
    oval(skin, s * 0.087, 0.094, 0.002, 0.014, 0.031, 0.017, s * 0.135);
    if (hero) {
      oval(0xab624a, s * 0.098, 0.094, -0.003, 0.004, 0.018, 0.011);
      oval(skin, s * 0.098, 0.089, -0.012, 0.004, 0.007, 0.006);
      oval(skin, s * 0.1, 0.101, -0.003, 0.003, 0.008, 0.007);
    }
    if (slim) oval(gold, s * 0.094, 0.064, -0.003, 0.005, 0.009, 0.005);
    // Upper orbital ridge and tapered eyebrow.
    const brow = (t: number, h: number) => {
      const x = s * (0.013 + 0.05 * t);
      const y =
        0.121 +
        0.0041 * sin(t * PI * 0.95) -
        0.002 * t +
        (slim ? 0.002 : 0) +
        h * (0.0029 + 0.0027 * sin(t * PI)) * sqrt(1 - t * t) * (0.67 + 0.33 * clamp(t * 8, 0, 1));
      return [x, y, front(x, y, hero ? 0.0011 : 0.0023)];
    };
    strip(hair, hero ? 16 : 5, brow);
    if (hero)
      for (let j = 1; j < 21; j++) {
        const t = j / 22;
        face(0x452f24, brow(t, 0.12), brow(t + 0.023, 0.46), brow(t + 0.038, 1.08 + sin(j * 41) * 0.137));
      }
    // Eye surfaces contract vertically behind the rims during a blink.
    if (!shades) {
      current = eyes;
      const eyePoint = (x: number, y: number, lift = 0) => {
        const t = clamp((Math.abs(x) - 0.034) / 0.016, -1, 1);
        return [x, y - 0.11, front(x, 0.11, 0.0042 + 0.0016 * (1 - t * t) + lift)];
      };
      const lid = (t: number, h: number) => {
        const x = s * (0.018 + 0.032 * t),
          arch = sin(t * PI) ** 0.77;
        const y = 0.109 + 0.0017 * t + arch * (h ? 0.0041 : -0.0032);
        return eyePoint(x, y);
      };
      strip(0xb5a497, hero ? 14 : 6, lid);
      strip(0x3d2724, hero ? 14 : 6, (t, h) => {
        const [x, y] = lid(t, 1);
        return eyePoint(x!, y! + 0.11 + h * 0.0015, 0.00073);
      });
      strip(new T.Color(skin).multiplyScalar(0.62), hero ? 12 : 5, (t, h) => {
        const [x, y] = lid(t, 0);
        return eyePoint(x!, y! + 0.11 - h * 0.001, 0.00062);
      });
      const disk = (r: number, material: number, lift: number) => {
        const center = eyePoint(s * 0.034, 0.1104, lift);
        const rim = [];
        const n = hero ? 18 : 8;
        for (let k = 0; k < n; k++) {
          const a = (k * TAU) / n;
          rim.push(eyePoint(s * 0.034 + r * cos(a), 0.1104 + clamp(r * sin(a), -0.00376, 0.0033), lift));
        }
        for (let k = 0; k < n; k++) face(material, center, rim[k]!, rim[(k + 1) % n]!);
      };
      disk(0.0056, 0x25181a, 0.0014);
      disk(0.0049, iris, 0.00185);
      disk(0.0032, 0x140f14, 0.00225);
      if (hero) {
        const [x, y, z] = eyePoint(s * 0.034 + 0.00135, 0.112, 0.0028);
        oval(0xf8e6c8, x!, y!, z!, 0.0008, 0.00078, 0.00045);
      }
      current = head;
      strip(new T.Color(skin).multiplyScalar(0.6), hero ? 12 : 5, (t, h) => {
        const [x, y] = lid(t, 1);
        const k = y! + 0.11 + 0.0031 * sin(PI * t) + h * 0.00081;
        return [x!, k, front(x!, k, hero ? 0.0005 : 0.0015)];
      });
    } else {
      const lens = (color: T.ColorRepresentation, bias: number, scale: number) =>
        shape(
          color,
          [
            [-0.023, 0.015],
            [-0.013, 0.032],
            [0.009, 0.037],
            [0.018, 0.033],
            [0.019, 0.015],
          ].map(([h, w]) => [0.106 + h! * scale, w! * scale, 0.005, -0.109 + bias, s * 0.044]),
          9,
          (x, y, z) => [x, y, z + 0.29 * (x - s * 0.044) * s],
        );
      lens(charcoal, 0, 1.12);
      lens(navy, -0.004, 1);
      thread(charcoal, [s * 0.083, 0.118, -0.099], [s * 0.094, 0.114, 0.01], 0.004);
      thread(gold, [0, 0.117, -0.12], [s * 0.012, 0.115, -0.118], 0.0021);
    }
    const nx = s * 0.0105,
      ny = 0.071;
    oval(0x68372a, nx, ny, front(nx, ny, 0.0012), 0.0038, 0.0014, 0.0026, -s * 0.32);
    if (hero) {
      const fx = s * 0.0147;
      strip(0x985139, 8, (t, h) => {
        const x = fx + s * (0.0031 * sin(t * PI) + 0.0006 * h);
        const y = 0.07 + 0.007 * t;
        return [x, y, front(x, y, 0.00055)];
      });
    }
  }
  const lip = (above: boolean, t: number, edge: number) => {
    const q = t * 2 - 1,
      x = q * 0.0265;
    const crease = 0.046 + 0.0018 * q * q + 0.00091 * bell((Math.abs(q) - 0.37) / 0.23);
    const arc = above ? 0.0049 + 0.0021 * bell((Math.abs(q) - 0.28) / 0.15) : -0.0061;
    const y = crease + arc * edge * (1 - q * q);
    return [x, y, front(x, y, 0.0016 + (1 - q * q) * (0.0039 - 0.0019 * edge))];
  };
  const lipColor = new T.Color(skin).lerp(new T.Color(0xb14f47), slim ? 0.82 : 0.84);
  strip(lipColor.clone().multiplyScalar(0.54), hero ? 20 : 8, (t, e) => lip(true, t, e));
  strip(lipColor, hero ? 20 : 8, (t, e) => lip(false, t, e));
  strip(0x4f2822, hero ? 20 : 8, (t, e) => {
    const [x, y, z] = lip(true, t, 0);
    return [x!, y! - e * 0.0011, z! - 0.00055];
  });

  // A close-cut nape, recessed temples and a soft swept part. Each lock is
  // rooted on the same scalp as the hair mass, with an uneven silhouette.
  const scalp = (t: number, a: number, extra = 0) => {
    const f = (1 - cos(a)) * 0.5,
      temple = sin(a);
    const base =
      0.054 +
      0.097 * f +
      0.023 * f ** 4 +
      0.017 * temple * temple +
      0.003 * sin(a * 11 + index) +
      0.008 * temple * f;
    const y = mix(base, 0.237, sin(t * PI * 0.5));
    const [w, d, z] = sectionsAt(min(0.228, y - 0.007 * t));
    const az = a - 0.26 * t + 0.031 * sin(7 * t + index);
    const lift = (hero ? 0.0036 : 0.0026) * sin(31 * a + 0.6 * sin(t * 10) + 0.9 * t) * sin(t * PI);
    const puff = hero ? 0.007 + 0.011 * f * f : index === 2 || index === 8 ? 0.002 : 0.011;
    const taper = t > 0.88 ? 1 - smooth((t - 0.88) / 0.12) : 1;
    const radius = lift + puff * (0.38 + 0.62 * sin(t * PI)) + extra;
    return [
      (w + radius) * sin(az) * taper - 0.008 * t,
      y + 0.004 * sin(a * 3 + index) * sin(t * PI) + 0.002 * cos(az) * sin(t * PI),
      z + (d + radius) * cos(az) * taper,
    ];
  };
  const n = hero ? 64 : 18,
    k = hero ? 13 : 7;
  const vv = [],
    ii = [];
  for (let j = 0; j <= k; j++)
    for (let i = 0; i < n; i++) {
      const u = j * n + i,
        v = j * n + ((i + 1) % n);
      vv.push(...scalp(j / k, (TAU * i) / n));
      if (j) ii.push(u - n, v - n, u, v - n, v, u);
    }
  const cap = new T.BufferGeometry();
  cap.setAttribute('position', new T.Float32BufferAttribute(vv, 3));
  cap.setIndex(ii);
  cap.computeVertexNormals();
  add(cap, hair);
  if (hero) {
    for (let i = 0; i < 74; i++) {
      const a = (TAU * (i + 0.19 * sin(i * 41))) / 74,
        f = (1 - cos(a)) * 0.5;
      const tint = [0x32231f, 0x463029, 0x261d1b, 0x372a25][i % 4];
      strip(tint!, 7, (t, h) =>
        scalp(
          0.01 + t * (0.58 + 0.158 * sin(i * 41)),
          a + h * 0.019 * sin(PI * t) + t * 0.061,
          0.00084 + f * 0.001 * sin(t * PI),
        ),
      );
      const p = scalp(0.01, a, 0.0012);
      const length = (0.0017 + 0.0014 * sin(i)) * (1 + f * f * 1.6);
      face(
        hair,
        [p[0]! + length * f * 0.75, p[1]! - length, p[2]!],
        scalp(0.11, a, 0.002),
        scalp(0.062, a + 0.035, 0.0022),
      );
    }
  }
  for (const s of [-1, 1]) {
    shape(
      hair,
      [
        [0.083, 0.002, 0.003, -0.027, s * 0.083],
        [0.111, 0.005, 0.009, -0.031, s * 0.083],
        [0.138, 0.005, 0.017, -0.039, s * 0.081],
        [0.162, 0.009, 0.024, -0.038, s * 0.077],
      ],
      hero ? 8 : 5,
    );
  }
  if (index === 2 || index === 8) {
    shape(
      accent,
      [
        [0.15, 0.101, 0.119],
        [0.187, 0.102, 0.119],
        [0.218, 0.095, 0.107],
        [0.245, 0.063, 0.069],
        [0.253, 0.018, 0.021],
      ],
      16,
    );
    oval(accent, 0, 0.155, -0.106, 0.099, 0.008, 0.076);
  } else if (index === 3 || index === 5) {
    oval(hair, 0, 0.165, 0.105, 0.061, 0.064, 0.069);
    if (index === 5)
      shape(
        hair,
        [
          [-0.084, 0.025, 0.023, 0.151],
          [-0.045, 0.048, 0.045, 0.149],
          [0.03, 0.061, 0.053, 0.131],
          [0.115, 0.04, 0.039, 0.142],
          [0.157, 0.041, 0.041, 0.119],
        ],
        9,
      );
  } else if (index === 1 || index === 7) {
    shape(
      hair,
      [
        [-0.009, 0.089, 0.045, 0.069],
        [0.056, 0.103, 0.061, 0.068],
        [0.099, 0.102, 0.074, 0.05],
        [0.162, 0.096, 0.085, 0.032],
        [0.208, 0.081, 0.063, 0.035],
      ],
      12,
    );
  }

  for (const s of [-1, 1]) {
    const side = s < 0 ? 'L' : 'R';
    const arm = joint('arm' + side, torso, s * (slim ? 0.171 : 0.191), 0.398, 0);
    const armWidth = slim ? 0.054 : 0.064;
    if (!tank) {
      shape(
        shirt,
        sections(
          [
            [-0.204, 0.077, 0.074],
            [-0.101, 0.082, 0.081],
            [-0.023, 0.086, 0.083],
            [0.035, 0.062, 0.065],
            [0.051, 0.028, 0.037, 0, -s * 0.023],
          ],
          hero ? 0.019 : 0.065,
        ),
        hero ? 18 : 9,
        (x, y, z, a) => {
          const crease =
            1 + 0.061 * sin(y * 96 + s * 2 * sin(a)) * sin(a * 2) ** 2 * clamp((-y + 0.026) * 11, 0, 1);
          return [x * crease, y, z * crease];
        },
      );
      shape(hero ? 0x164e4d : accent, [
        [-0.206, 0.078, 0.076],
        [-0.188, 0.079, 0.078],
      ]);
      if (hero)
        for (let n = 0; n < 5; n++) {
          const a = (n * TAU) / 5;
          face(
            0x93b39b,
            [s * 0.08, -0.113, 0],
            [s * 0.083, -0.113 + 0.021 * sin(a - 0.5), 0.021 * cos(a - 0.5)],
            [s * 0.081, -0.113 + 0.036 * sin(a), 0.036 * cos(a)],
            [s * 0.082, -0.113 + 0.021 * sin(a + 0.49), 0.021 * cos(a + 0.49)],
          );
        }
    }
    const elbow = joint('elbow' + side, arm, 0, -0.296, 0);
    // A continuous surface crosses the elbow. Skin weights span both
    // bones, so the crease follows the arm without exposing a jagged cap.
    shape(
      skin,
      [
        [-0.266, 0.025, 0.026],
        [-0.242, 0.032, 0.031],
        [-0.208, 0.038, 0.036],
        [-0.142, 0.044, 0.048, -0.004],
        [-0.086, 0.052, 0.054, -0.007],
        [-0.038, 0.052, 0.052],
        [0.002, 0.042, 0.047, 0.006],
        [0.038, 0.046, 0.049, 0.006],
        [0.074, 0.051, 0.057],
        [0.108, armWidth * 0.95, 0.06, -0.002],
        [0.164, armWidth, 0.061],
        ...(tank
          ? [
              [0.214, armWidth * 0.87, 0.056, 0.002],
              [0.272, armWidth, 0.065],
              [0.31, armWidth * 0.91, 0.06],
              [0.344, 0.029, 0.036, 0, -s * 0.019],
            ]
          : []),
      ],
      hero ? 16 : 10,
    );
    if (hero) {
      if (s < 0) {
        shape(gold, [
          [-0.239, 0.041, 0.038],
          [-0.202, 0.043, 0.04],
        ]);
        block(charcoal, s * 0.041, -0.22, 0, 0.011, 0.035, 0.036);
        block(0x3c6781, s * 0.048, -0.22, 0, 0.003, 0.027, 0.027);
        thread(cream, [s * 0.051, -0.22, 0], [s * 0.051, -0.21, -0.005], 0.0017);
      }
    }
    joint('wrist' + side, elbow, 0, -0.251, 0);
    if (hero) {
      shape(
        skin,
        [
          [-0.098, 0.019, 0.033, -0.009],
          [-0.078, 0.025, 0.044, -0.007],
          [-0.031, 0.028, 0.04, -0.006],
          [0.013, 0.032, 0.03],
        ],
        11,
      );
      oval(skin, -s * 0.014, -0.054, -0.045, 0.013, 0.04, 0.015, -s * 0.22);
      for (let i = 0; i < 4; i++) {
        const z = -0.04 + i * 0.021;
        const tip = -0.152 + [0.009, 0, 0.008, 0.026][i]!;
        shape(
          skin,
          [
            [tip, 0.006, 0.006, z, -s * 0.019],
            [tip + 0.013, 0.009, 0.009, z, -s * 0.013],
            [-0.111, 0.01, 0.01, z, -s * 0.004],
            [-0.081, 0.012, 0.011, z, 0],
          ],
          7,
        );
      }
    } else {
      // A curved palm, thumb and finger groups hold up in conversation shots.
      shape(
        skin,
        [
          [-0.128, 0.012, 0.022, -0.011, -s * 0.014],
          [-0.094, 0.019, 0.036, -0.009, -s * 0.005],
          [-0.046, 0.026, 0.042, -0.006],
          [0.008, 0.029, 0.028],
        ],
        7,
      );
      oval(skin, -s * 0.013, -0.059, -0.042, 0.013, 0.033, 0.013, -s * 0.26);
    }

    const upper = joint('hip' + side, hips, s * 0.095, 0, 0);
    const hem = -0.306;
    const crease = (x: number, y: number, z: number, a: number) => {
      const knee = 1 - smooth(clamp((Math.abs(y + 0.026) - 0.09) * 9, 0, 1));
      const bunch = 1 - smooth(clamp((Math.abs(y + 0.355) - 0.041) * 15, 0, 1));
      const scale =
        1 + (knee + bunch) * (0.029 * sin(108 * y + s * 3.6 * sin(a)) + 0.027 * sin(137 * y + 4.8 * cos(a)));
      return [x * scale, y + 0.004 * sin(a * 3.1) * knee, z * scale];
    };
    if (shorts)
      shape(
        pants,
        [
          [hem, 0.087, 0.094],
          [hem + 0.021, 0.086, 0.093],
          [hem + 0.123, 0.091, 0.101],
          [-0.094, 0.095, 0.111],
          [0.015, 0.091, 0.114],
          [0.06, 0.077, 0.088],
        ],
        10,
      );
    if (hero) {
      const pocket = (j: number, top: boolean) => {
        const a = j * 0.146;
        return [
          (top ? 0.098 : 0.095) * sin(a),
          top ? -0.028 : -0.158 + 0.05 * Math.abs(a),
          (top ? 0.117 : 0.11) * cos(a),
        ];
      };
      for (let j = -4; j < 4; j++) {
        face(0x304361, pocket(j, true), pocket(j + 1, true), pocket(j + 1, false), pocket(j, false));
        for (const row of [true, false]) thread(0xbc9a76, pocket(j, row), pocket(j + 1, row), 0.0014);
      }
      for (const k of [-1, 1]) {
        thread(0xbc9a76, pocket(k * 4, false), pocket(k * 4, true), 0.0014);
        oval(0xbd8455, k * 0.052, -0.034, 0.106, 0.004, 0.004, 0.002);
      }
    }
    const shank = joint('knee' + side, upper, 0, -leg, 0);
    const thigh = shorts
      ? [
          [0.09, 0.067, 0.075],
          [0.162, 0.076, 0.083],
        ]
      : [
          [0.084, 0.068, 0.079, -0.004],
          [0.162, 0.077, 0.089, -0.002],
          [0.216, 0.083, 0.098],
          [0.28, 0.091, 0.11],
          [0.34, 0.096, 0.116],
          [0.423, 0.093, 0.115],
          [0.48, 0.076, 0.093],
        ];
    // Bind a single trouser panel over the knee. Thigh and calf share
    // their central ring and the kneecap projects slightly forward.
    shape(
      shorts ? skin : pants,
      sections(
        [
          ...(shorts ? [[-0.443, 0.041, 0.044]] : []),
          [-0.388, 0.048, 0.052],
          [-0.31, 0.05, 0.051, 0.009],
          [-0.215, 0.061, 0.069, 0.015],
          [-0.146, 0.069, 0.078, 0.018],
          [-0.103, 0.068, 0.077, 0.016],
          [-0.058, 0.06, 0.068, 0.006],
          [-0.026, 0.062, 0.067],
          [0.002, 0.065, 0.069, -0.005],
          [0.033, 0.064, 0.074, -0.003],
          ...thigh,
        ],
        hero ? 0.017 : 0.085,
      ),
      hero ? 16 : 10,
      shorts ? null : crease,
    );
    if (!shorts)
      shape(cream, [
        [-0.443, 0.041, 0.044],
        [-0.334, 0.046, 0.047],
      ]);
    if (!shorts)
      shape(hero ? 0x405771 : pants, [
        [-0.385, 0.058, 0.057],
        [-0.337, 0.058, 0.06],
      ]);
    joint('foot' + side, shank, 0, -leg, 0);
    shape(cream, [
      [-0.084, 0.061, 0.132, -0.061],
      [-0.067, 0.066, 0.143, -0.063],
      [-0.055, 0.068, 0.144, -0.062],
    ]);
    shape(shoe, [
      [-0.055, 0.067, 0.144, -0.062],
      [-0.024, 0.068, 0.14, -0.057],
      [0.007, 0.061, 0.094, -0.014],
      [0.027, 0.057, 0.063, 0.006],
    ]);
    if (hero) {
      block(accent, 0, -0.021, 0.076, 0.074, 0.04, 0.013);
      for (const side of [-1, 1])
        thread(navy, [side * 0.066, -0.038, -0.102], [side * 0.059, 0.002, 0.02], 0.007);
      for (let n = 0; n < 3; n++) block(cream, 0, 0.005 - n * 0.009, -0.071 - n * 0.023, 0.076, 0.008, 0.011);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(triangles);
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('finish', new T.Float32BufferAttribute(finishes, 1));
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  return { geometry, joints, build, height };
}

// Three soft occlusion lobes in one draw. Two follow the animated soles,
// including lift, yaw and stride. The wider one follows the pelvis and
// spreads as the body leaves the ground. No shadow maps are required.
const shade = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  toneMapped: false,
});
shade.onBeforeCompile = (shader) => {
  shader.vertexShader =
    'varying vec2 lobe;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlobe=uv*2.-1.;');
  shader.fragmentShader =
    'varying vec2 lobe;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\nfloat penumbra=max(0.,1.-dot(lobe,lobe)); diffuseColor.a*=penumbra*penumbra*penumbra;',
    );
};
function contact(person: T.Object3D, geometry: T.BufferGeometry) {
  const indices = [],
    uv = [];
  const pos = new T.BufferAttribute(new Float32Array(36), 3).setUsage(T.DynamicDrawUsage);
  const tint = new T.BufferAttribute(new Float32Array(48), 4).setUsage(T.DynamicDrawUsage);
  for (let i = 0; i < 12; i += 4) {
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    uv.push(0, 0, 0, 1, 1, 1, 1, 0);
  }
  geometry.setAttribute('position', pos);
  geometry.setAttribute('color', tint);
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 1.7);
  person.add(new T.Mesh(geometry, shade));
  return (offset: number, x: number, z: number, w: number, d: number, alpha: number, angle = 0) => {
    const cs = cos(angle),
      sn = sin(angle);
    for (let i = 0; i < 4; i++) {
      const a = i < 2 ? -w : w,
        b = i === 1 || i === 2 ? d : -d;
      pos.setXYZ(offset + i, x + cs * a + sn * b, 0.016, z + cs * b - sn * a);
      tint.setXYZW(offset + i, 0.012, 0.008, 0.022, alpha);
    }
    if (offset === 8) pos.needsUpdate = tint.needsUpdate = true;
  };
}

export function makePerson(index = 0) {
  index = Math.abs(Math.trunc(index)) % looks.length;
  if (!templates.has(index)) templates.set(index, design(index));
  const { geometry, joints, build, height } = templates.get(index)!;
  const person = new T.Group();
  const skin = new T.SkinnedMesh(geometry, fabric);
  const rig: Record<string, T.Bone> = {};
  const bones = joints.map(({ name, offset }) => {
    const b = (rig[name] = new T.Bone());
    b.name = name;
    b.position.set(...offset);
    return b;
  });
  joints.forEach(({ parent }, i) => (parent === undefined ? skin : bones[parent]!).add(bones[i]!));
  skin.bind(new T.Skeleton(bones));
  skin.castShadow = true;
  skin.receiveShadow = true;
  skin.boundingSphere = new T.Sphere(new T.Vector3(0, 1.19, 0), 1.51);
  person.add(skin);
  person.scale.set(build, height, height);
  const contactGeometry = new T.BufferGeometry();
  const shadow = contact(person, contactGeometry);
  const sides = ['L', 'R'].map((s, i) => ({
    hip: rig['hip' + s],
    knee: rig['knee' + s],
    foot: rig['foot' + s],
    arm: rig['arm' + s],
    elbow: rig['elbow' + s],
    wrist: rig['wrist' + s],
    dx: 0,
    heading: 0,
    path: 0,
    ankle: 0,
    z: 0,
    floor: 0,
    footprint: i ? 4 : 0,
    sign: i ? 1 : -1,
  }));
  let phase = (0.371 * index) % 1;
  let motion = 0,
    run = 0,
    crouch = 0,
    sit = 0,
    wave = 0,
    dance = 0,
    cheer = 0,
    point = 0,
    alarm = 0;
  const damp = T.MathUtils.damp;
  const inverseHip = new T.Quaternion(),
    shoeOrientation = new T.Quaternion(),
    shoeAngles = new T.Euler();
  let previousYaw = 0,
    turn = 0,
    lastSpeed = 0,
    effort = 0;
  person.userData.update = (dt: number, speed = 0, time = 0, pose?: { action: string; t: number }) => {
    rig.head!.scale.set(0.876 / Math.sqrt(build), 0.982, 0.968);
    const blinkTime = (time + index * 0.83) % 4.73;
    const blink = sin(PI * clamp((blinkTime - 3.02) / 0.174, 0, 1)) ** 2;
    rig.eyes!.scale.y = 1 - 0.975 * blink;
    const action = pose?.action,
      t = pose?.t || 0;
    const v = Math.abs(speed) / height;
    // Turning and stopping start at the shoulders before the hips settle.
    const delta = person.rotation.y - previousYaw;
    previousYaw = person.rotation.y;
    turn = damp(turn, clamp(atan2(sin(delta), cos(delta)) / max(0.001, dt), -4, 4), 9, dt);
    effort = damp(effort, clamp(((v - lastSpeed) / max(0.001, dt)) * 0.043, -1, 1), 11, dt);
    lastSpeed = v;
    alarm = damp(alarm, +!!person.userData.alarmed, 11, dt);
    const look = clamp(person.userData.look || 0, -0.95, 0.95);
    const jumping = action === 'jump';
    const air = jumping ? jumpHeight(t) : 0;
    const inAir = sqrt(air / 0.601);
    // Counter-movement before take-off and knee compression on landing.
    const preload = jumping && t < 0.16 ? sin((PI * t) / 0.16) ** 2 : 0;
    const landing = jumping && t > 0.77 && t < 1.034 ? sin((PI * (t - 0.77)) / 0.264) ** 2 : 0;
    const brace = preload + 0.91 * landing;
    const boost = jumping ? sin(PI * clamp((t - 0.071) / 0.79, 0, 1)) : 0;
    const neutral = !jumping && action !== 'rest' && action !== 'dance';
    crouch = damp(crouch, +(action === 'crouch'), jumping ? 28 : 12, dt);
    sit = damp(sit, +(action === 'rest'), jumping ? 22 : action === 'rest' ? 5.5 : 8, dt);
    wave = damp(wave, +(action === 'wave' && t < 1.62), 12, dt);
    dance = damp(dance, +(action === 'dance'), 8, dt);
    cheer = damp(cheer, +(action === 'cheer' && t < 1.98), 10, dt);
    point = damp(point, +(action === 'point' && t < 1.3), 11, dt);
    const weight = neutral ? 1 : jumping ? 0.48 : 0;
    motion = damp(motion, clamp(v / 0.78, 0, 1) * weight, 13, dt);
    run = damp(run, smooth(clamp((v - 2.63) / 1.68, 0, 1)), 9, dt);
    const freq = mix(clamp(0.42 + v * 0.36, 0.63, 1.49), clamp(1.18 + v * 0.119, 1.52, 2.18), run);
    const support = min(mix(0.592, 0.253, run) + 0.031 * crouch, (0.724 * freq) / max(v, 0.01));
    phase = (phase + dt * freq * smooth(clamp(motion * 2, 0, 1))) % 1;
    const stride = phase * TAU,
      yaw = cos(stride) * motion,
      bob = -cos(stride * 2 - 1.53 * run);
    const breath = sin(time * 2.71 + index * 2.443);
    const shift = sin(0.754 * time + index * 2.01);
    const beat = TAU * t,
      groove = sin(beat),
      bounce = sin(2 * beat);
    const relaxed = (1 - motion) * (1 - sit) * (1 - dance) * (1 - inAir);
    const stance = motion * (1 - inAir * 0.91);
    let hipHeight = 0.918 + motion * (-0.029 + 0.021 * bob + run * (-0.008 + 0.044 * bob)) + 0.003 * breath;
    hipHeight -= 0.022 * Math.abs(effort);
    hipHeight -=
      0.322 * crouch + 0.169 * brace + dance * (0.066 - 0.05 * bounce) + 0.045 * cheer * (1 - bounce);
    hipHeight = mix(hipHeight, 0.113, sit);
    const back = 0.148 * crouch + 0.072 * brace + 0.032 * sit;
    const sway =
      0.029 * shift * relaxed + (0.032 - 0.019 * run) * stance * sin(stride) + 0.083 * groove * dance;
    const hipYaw = 0.078 * yaw - 0.117 * dance * groove;
    const torsoTwist = 0.23 * dance * cos(beat);
    // Solve the foot paths first. On the ground, lower the pelvis just enough
    // to keep every supporting leg within its actual reach.
    for (const side of sides) {
      const { sign } = side;
      const f = (phase + (sign < 0 ? 0.5 : 0)) % 1;
      // Stance length is derived from the actual ground speed. At a
      // sprint support shortens and both feet can leave the ground.
      const ground = clamp(f / support, 0, 1),
        swing = clamp((f - support) / (1 - support), 0, 1);
      const lift = sin(PI * swing);
      const length = clamp((v * support) / freq, 0.34, 0.724);
      const travel =
        stance *
        (length * (f < support ? ground - 0.5 : 0.5 - smooth(swing)) +
          (0.036 + 0.126 * run) * sin(TAU * swing) * lift);
      const step = max(0, groove * sign) * dance;
      const shuffle = 0.105 * step * cos(beat * 2 - sign);
      const footZ = travel + shuffle + 0.037 * sign * relaxed - 0.065 * sign * crouch;
      const rollIn = (0.182 - 0.113 * run) * (1 - smooth(clamp(ground / 0.25, 0, 1)));
      const toeOff = (0.38 + 0.26 * run) * smooth(clamp((ground - 0.64) / 0.36, 0, 1));
      let ankle =
        stance *
          (f < support
            ? rollIn - toeOff
            : mix(-0.38 - 0.26 * run, 0.182 - 0.113 * run, smooth(swing)) - (0.16 + 0.31 * run) * lift) -
        step * 0.213;
      ankle -= inAir * (sign < 0 ? 0.39 : 0.54);
      ankle = mix(ankle, sign < 0 ? 0.08 : 0.54, sit);
      const wz = mix(footZ + inAir * (sign < 0 ? -0.276 : 0.119), sign < 0 ? -0.352 : -0.736, sit);
      const wx =
        sign * (0.095 + 0.018 * relaxed - 0.035 * stance - 0.029 * stance * run + 0.022 * crouch) +
        0.053 * groove * dance;
      // Inverse yaw cancels pelvic rotation for a planted sole. Its lateral
      // displacement becomes hip abduction in the three-dimensional IK.
      const dx = (wx - sway) * cos(hipYaw) - (wz - back) * sin(hipYaw) - sign * 0.095;
      const z = (wz - back) * cos(hipYaw) + (wx - sway) * sin(hipYaw);
      const rise =
        lift * stance * (0.067 + 0.22 * run) * (1 - 0.36 * run * (swing - 0.46)) +
        step * 0.085 +
        inAir * (sign < 0 ? 0.218 : 0.094);
      const floor = 0.084 * cos(ankle) + max(0.071 * sin(ankle), -0.193 * sin(ankle)) + rise;
      hipHeight = min(hipHeight, sqrt(max(0.001, 4 * leg * leg - z * z - dx * dx)) + floor);
      side.dx = dx;
      side.heading = -sign * (0.114 - 0.078 * stance) + 0.083 * turn * lift;
      side.path = f;
      side.ankle = ankle;
      side.z = z;
      side.floor = floor;
      const opacity = clamp(1 - 3.6 * (air + rise), 0, 1);
      shadow(
        side.footprint,
        wx - 0.061 * sin(side.heading),
        wz - 0.061 * cos(side.heading),
        0.163 + 0.21 * rise,
        0.292 + 0.18 * rise,
        0.64 * opacity,
        side.heading,
      );
    }
    shadow(
      8,
      sway,
      -0.29 * sit,
      0.47 + 0.15 * sit + 0.17 * air,
      0.59 + 0.51 * sit + 0.27 * motion + 0.22 * air,
      0.39 + 0.21 * sit + 0.09 * crouch - 0.45 * air,
    );
    rig.hips!.position.set(sway, hipHeight + air, back);
    rig.hips!.rotation.y = hipYaw;
    const ease = relaxed * (1 - wave) * (1 - point) * (1 - cheer);
    const scan = sin(0.41 * time + 1.829 * index);
    rig.torso!.rotation.set(
      -0.015 +
        breath * 0.011 -
        motion * (0.058 + 0.181 * run) -
        0.093 * effort -
        0.437 * crouch -
        0.345 * brace -
        0.11 * inAir +
        0.14 * sit -
        0.081 * dance * (0.8 + bounce) +
        0.136 * cheer,
      -0.187 * yaw +
        0.031 * turn * motion +
        torsoTwist -
        0.188 * wave -
        0.175 * point +
        0.052 * scan * ease +
        0.14 * look,
      0.031 * motion * sin(stride) +
        0.039 * turn * motion +
        0.013 * relaxed * shift -
        0.147 * dance * groove +
        0.043 * wave +
        0.08 * sit,
    );
    rig.head!.rotation.set(
      0.017 +
        motion * (0.034 + 0.188 * run) +
        0.249 * crouch +
        0.143 * brace -
        0.174 * sit +
        0.062 * bounce * dance +
        0.12 * cheer +
        0.023 * ease * sin(1.63 * time + index) -
        0.092 * alarm,
      0.079 * yaw +
        0.062 * turn * motion +
        look * 0.86 +
        ease * sin(0.85 * time + index) * 0.159 * (1 - Math.abs(look)) +
        0.18 * wave +
        0.15 * point -
        torsoTwist * 0.84,
      0.018 * breath - 0.141 * wave + 0.084 * dance * groove - 0.024 * sit,
    );
    for (const { hip, knee, foot, arm, elbow, wrist, sign, ankle, z, floor, path, dx, heading } of sides) {
      const dy = hipHeight - floor,
        planar = Math.hypot(dx, dy);
      const bend = acos(clamp(Math.hypot(planar, z) / (2 * leg), 0, 1));
      hip!.rotation.set(atan2(-z, planar) + bend, 0, atan2(dx, dy), 'ZXY');
      knee!.rotation.x = -2 * bend;
      shoeOrientation.setFromEuler(shoeAngles.set(ankle, heading - hipYaw, 0, 'YXZ'));
      foot!.quaternion
        .copy(knee!.quaternion)
        .invert()
        .multiply(inverseHip.copy(hip!.quaternion).invert())
        .multiply(shoeOrientation);
      const sweep = TAU * path;
      const right = sign > 0;
      const raised = right ? wave : 0,
        indicate = right ? point : 0;
      const pump = sin(beat * 2 + sign * 1.6);
      const settle = ease * sin(1.03 * time + sign * 0.86 + index);
      let shoulderX =
        -0.143 +
        0.044 * settle -
        motion * (0.034 + run * 0.046 + cos(sweep + 0.32 * run) * (0.307 + run * 0.36)) +
        0.24 * crouch -
        0.57 * brace +
        0.14 * boost +
        sign * boost * 0.72;
      let shoulderZ =
        sign *
        (0.132 +
          0.008 * breath +
          0.017 * settle +
          0.163 * alarm +
          0.043 * run +
          0.12 * crouch +
          0.266 * boost);
      let twist = sign * (0.039 + 0.154 * motion + 0.21 * run);
      let elbowX =
        0.299 -
        0.041 * settle +
        0.289 * alarm +
        motion * (0.124 + run * 0.923 + 0.176 * sin(sweep)) +
        0.589 * crouch +
        0.347 * boost;
      let elbowZ = -0.062 * sign * motion;
      // Relaxing on the ground: one hand braces behind, the other rests over the knee.
      shoulderX = mix(shoulderX, right ? -0.716 : 0.889, sit);
      shoulderZ = mix(shoulderZ, sign * (right ? 0.235 : 0.072), sit);
      elbowX = mix(elbowX, right ? 0.105 : 0.62, sit);
      // Side step, body roll and alternating arms on a common two-beat cycle.
      shoulderX = mix(shoulderX, 0.418 + 0.381 * pump, dance);
      shoulderZ = mix(shoulderZ, sign * (0.67 + 0.52 * sign * groove), dance);
      twist = mix(twist, sign * (0.26 + 0.19 * pump), dance);
      elbowX = mix(elbowX, 1.05 + 0.47 * sign * cos(beat), dance);
      elbowZ += 0.3 * sign * dance;
      shoulderZ = mix(shoulderZ, sign * (2.37 + 0.16 * pump), cheer);
      elbowZ += 0.431 * sign * cheer;
      twist += 0.23 * sign * cheer;
      shoulderX = mix(shoulderX, 1.144, indicate);
      elbowX = mix(elbowX, 0.306, indicate);
      shoulderZ = mix(shoulderZ, 1.78 + 0.044 * sin(t * 11), raised);
      shoulderX = mix(shoulderX, -0.38, raised);
      twist = mix(twist, 0.66, raised);
      elbowX = mix(elbowX, 0.17, raised);
      elbowZ = mix(elbowZ, 1.16 + 0.238 * sin(t * 13.8), raised);
      arm!.rotation.set(shoulderX, twist, shoulderZ, 'YXZ');
      elbow!.rotation.set(elbowX, 0, elbowZ);
      wrist!.rotation.set(
        -0.097 + 0.11 * motion * cos(sweep) + 0.14 * sign * dance,
        -sign * 0.18 + raised * 0.96 + 0.081 * settle,
        raised * 0.385 * sin(t * 13.8 - 0.76) + 0.15 * pump * dance + 0.056 * sign,
      );
    }
  };
  person.userData.update(0);
  // Outfits and both materials are shared. A skeleton and the moving
  // contact patches belong to this person, even when changing scenes.
  return Object.assign(person, {
    dispose() {
      skin.skeleton.dispose();
      contactGeometry.dispose();
    },
  });
}
