import { coastalStrips, type StreetView } from './streetView.ts';
import type { Obstacle } from '../../../modules/simulation/sim.ts';
type CoastMaterials = {
  lit: T.MeshLambertMaterial;
  paint: T.MeshLambertMaterial;
  soft: T.MeshBasicMaterial;
  neon: T.MeshBasicMaterial;
  spill: ReturnType<typeof nightLights>;
};
import * as T from 'three';
import { cityBounds } from '../../../modules/simulation/sim.ts';

const leftShore = cityBounds.west - 14;
const northShore = cityBounds.north - 14;
const southShore = cityBounds.south + 14;
const span = southShore - northShore;

const TAU = Math.PI * 2;
const { cos, sin } = Math;
const snow = 0xffefe2,
  iron = 0x52435a,
  rose = 0xf03f6d,
  aqua = 0x3ad7c7,
  gold = 0xffb33c;
const palette = new Map();
function rgb(c: T.ColorRepresentation) {
  if (c instanceof T.Color) return c;
  if (!palette.has(c)) palette.set(c, new T.Color(c));
  return palette.get(c);
}

// Assemble small details into local chunks. Normals are deliberately faceted.
class Batch {
  positions: number[] = [];
  private readonly trim: number[] = [];
  fine(draw: () => void) {
    this.trim.push(this.positions.length / 3);
    draw();
    this.trim.push(this.positions.length / 3);
  }
  // Build the distant index once. Keep full-detail positions, normals,
  // colors and the original triangle order intact for close-ups.
  outline() {
    const indices: number[] = [];
    const count = this.positions.length / 3;
    for (let i = 0, j = 0; i < count;) {
      if (i === this.trim[j]) {
        i = this.trim[j + 1]!;
        j += 2;
      } else indices.push(i++);
    }
    return count >= 65535 ? new T.Uint32BufferAttribute(indices, 1) : new T.Uint16BufferAttribute(indices, 1);
  }
  colors: number[] = [];
  alphas: number[] = [];
  point(p: number[], c: T.ColorRepresentation, a?: number) {
    const color = rgb(c);
    this.positions.push(...p);
    this.colors.push(color.r, color.g, color.b);
    if (a !== undefined) this.alphas.push(a);
  }
  tri(a: number[], b: number[], c: number[], col: T.ColorRepresentation) {
    this.point(a, col);
    this.point(b, col);
    this.point(c, col);
  }
  quad(a: number[], b: number[], c: number[], d: number[], col: T.ColorRepresentation) {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: number) {
    const l = x - w / 2,
      r = x + w / 2,
      t = y + h / 2,
      b = y - h / 2,
      f = z + d / 2,
      k = z - d / 2;
    this.quad([l, t, k], [l, t, f], [r, t, f], [r, t, k], c);
    this.quad([l, b, k], [r, b, k], [r, b, f], [l, b, f], c);
    this.quad([l, b, f], [r, b, f], [r, t, f], [l, t, f], c);
    this.quad([r, b, k], [l, b, k], [l, t, k], [r, t, k], c);
    this.quad([l, b, k], [l, b, f], [l, t, f], [l, t, k], c);
    this.quad([r, b, f], [r, b, k], [r, t, k], [r, t, f], c);
  }
  // An uncapped tapered tube between two arbitrary points
  tube(a: number[], b: number[], r: number, c: number, n = 5, r2 = r) {
    const v = new T.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!).normalize();
    const u = (Math.abs(v.y) < 0.93 ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1)).cross(v).normalize();
    const w = new T.Vector3().crossVectors(u, v);
    let prevA, prevB;
    for (let i = 0; i <= n; i++) {
      const angle = (TAU * i) / n;
      const dx = u.x * cos(angle) + w.x * sin(angle),
        dy = u.y * cos(angle) + w.y * sin(angle),
        dz = u.z * cos(angle) + w.z * sin(angle);
      const A = [a[0]! + r * dx, a[1]! + r * dy, a[2]! + r * dz],
        B = [b[0]! + r2 * dx, b[1]! + r2 * dy, b[2]! + r2 * dz];
      if (i) this.quad(prevA!, prevB!, B, A, c);
      prevA = A;
      prevB = B;
    }
  }
  shadow(x: number, z: number, w: number, d: number, a = 0.4, y = 0.012) {
    for (let i = 0; i < 12; i++) {
      const p = (j: number) => [x + w * cos((TAU * j) / 12), y, z + d * sin((TAU * j) / 12)];
      this.point([x, y, z], 0x4a2337, a);
      this.point(p(i + 1), 0x4a2337, 0);
      this.point(p(i), 0x4a2337, 0);
    }
  }
  geometry() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    if (this.alphas.length) {
      const rgba = new Float32Array(this.alphas.length * 4);
      for (let i = 0; i < this.alphas.length; i++) {
        rgba[i * 4] = this.colors[i * 3]!;
        rgba[i * 4 + 1] = this.colors[i * 3 + 1]!;
        rgba[i * 4 + 2] = this.colors[i * 3 + 2]!;
        rgba[i * 4 + 3] = this.alphas[i]!;
      }
      geo.setAttribute('color', new T.BufferAttribute(rgba, 4));
    } else geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geo.computeVertexNormals();
    return geo;
  }
  add(parent: T.Object3D, mat: T.Material, cast = false, receive = cast) {
    const mesh = new T.Mesh(this.geometry(), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }
}

function shore(scene: T.Scene, rand: () => number, nightMix: { value: number }) {
  // Slightly sloped foreshore below the wash, keeping the driveable area level.
  const noise = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < noise.length; i++) noise[i] = rand() * 255;
  const waves = new T.DataTexture(noise, 256, 256, T.RGBAFormat);
  waves.wrapS = waves.wrapT = T.RepeatWrapping;
  waves.magFilter = T.LinearFilter;
  waves.minFilter = T.LinearMipmapLinearFilter;
  waves.generateMipmaps = waves.needsUpdate = true;
  const sand = new T.MeshLambertMaterial({ color: 0xd4bc99 });
  sand.onBeforeCompile = (shader) => {
    shader.uniforms.grains = { value: waves };
    shader.vertexShader =
      'varying vec2 beachCoord;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n beachCoord=position.xz;',
      );
    shader.fragmentShader =
      'uniform sampler2D grains; varying vec2 beachCoord;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      vec2 st = beachCoord * vec2(.75,1.);
      float grit = texture2D(grains,st*.16).x;
      float broad = texture2D(grains,st*.0013).g;
      float flecks = texture2D(grains,st*vec2(.031,.042)).b;
      float wet=smoothstep(40.2,44.42,beachCoord.x+broad*1.31);
      // Raked wind ripples and the edge of the previous high tide, with a
      // distance fade to keep fine detail stable at grazing angles.
      float d=distance(cameraPosition.xz,beachCoord);
      float small=texture2D(grains,st*vec2(.022,.005)).b;
      float drift=texture2D(grains,st*vec2(.0036,.00054)).r;
      float detail=1.-smoothstep(10.,62.,d);
      // A combination of short dispersed ripples and broad deposits is
      // visible from both a walking height and the distant promenade.
      float bars=texture2D(grains,st*vec2(.0032,.000931)+.107).g;
      float ridge=sin(st.x*29.+st.y*4.+8.*drift+3.*small+bars*9.);
      float dune=sin(6.*bars+2.2*drift+1.7*st.x+.23*st.y);
      float shells=texture2D(grains,st*.0817+.141).g;
      float etch=sin(3.5*ridge+5.*shells)*detail;
      float tideMark=abs(beachCoord.x-41.42+1.21*drift+.19*flecks+.3*sin(beachCoord.y*.38));
      float chips=smoothstep(.76,.91,flecks)*(1.-smoothstep(.05,.62,tideMark));
      vec3 sandMix=mix(vec3(1.),vec3(.50,.55,.62),wet);
      sandMix*=.473+.294*broad+.31*grit+.222*flecks+.158*drift;
      sandMix*=.947+.087*dune+.033*etch+.099*bars;
      // The groomer's paired wheel marks curve gently along the tideline.
      float path=beachCoord.x-(20.6+.94*sin(beachCoord.y*.044)+.12*drift);
      float rut=abs(abs(path)-.76);
      float track=(1.-smoothstep(.079,.159,rut))*(.55+.45*drift);
      sandMix*=1.-(.21+.043*sin(st.y*41.+path*14.))*track;
      sandMix*=1.-.22*(1.-smoothstep(.0,.86,beachCoord.x-14.));
      sandMix*=1.+detail*(.051*ridge-.5*chips-.17*smoothstep(.81,.963,small));
      diffuseColor.rgb*=sandMix;
      `,
      );
  };
  const terrain = new Batch();
  const strip: [number, number][] = [
    [14, 0],
    [43.85, 0],
    [44.7, -0.35],
    [53, -0.55],
  ];
  for (let i = 1; i < strip.length; i++) {
    const [a, y] = strip[i - 1]!,
      [b, h] = strip[i]!;
    terrain.quad([a, y, northShore], [a, y, southShore], [b, h, southShore], [b, h, northShore], snow);
  }
  terrain.add(scene, sand, false, true).name = 'Beach';
  const ocean = new T.ShaderMaterial({
    uniforms: {
      phase: { value: 0 },
      edges: { value: new T.Vector3(leftShore, northShore, southShore) },
      swells: { value: waves },
      nightMix,
      skyReflection: { value: scene.userData.skyPhoto || waves },
      rain: scene.userData.surface?.rain || { value: 0 },
    },
    vertexShader: `
      uniform float phase;
      uniform vec3 edges;
      varying vec3 p;
      void main(){
        vec4 q = modelMatrix * vec4(position,1.);
        float coastMask=smoothstep(46.,51.,q.x)*(1.-smoothstep(124.,209.,q.x))*(1.-smoothstep(edges.z-42.,edges.z,abs(q.z)));
        q.y+=coastMask*(.074*sin(q.x*1.04+q.z*.114+phase*1.51)+.051*sin(q.x*.51-q.z*.31+phase*1.28)+.028*sin(q.x*1.39+q.z*.21+phase*2.));

        p=q.xyz; gl_Position=projectionMatrix * viewMatrix * q;
      }`,
    fragmentShader: `
      uniform float phase, nightMix;
      uniform vec3 edges;
      uniform sampler2D swells,skyReflection;
      uniform float rain;
      varying vec3 p;
      void main(){
        vec2 q = p.xz;
        float t = phase;
        vec3 ray = normalize(p-cameraPosition);
        float dist = length(p-cameraPosition);
        vec2 dir = normalize(ray.xz + vec2(.00001));
        vec2 sun = vec2(.29237,-.95630);
        vec3 s1 = texture2D(swells,q*vec2(.0015,.0006)+vec2(.0013*t,.0)).rgb;
        vec3 s2 = texture2D(swells,q*vec2(.013,.004)+vec2(.007*t,.001*t)).rgb;
        vec3 s3 = texture2D(swells,q*vec2(.033,.013)+vec2(.011*t,-.004*t)).rgb;
        float w = s1.y*.42 + s2.x*.33 + s3.g*.25;
        float ripples = (s2.r-.5)*.16+(s3.b-.5)*.24;
        float key = dot(sun,dir);
        float shore=max(max(q.x-45.,edges.x-q.x),max(edges.y-q.y,q.y-edges.z));
        float ocean = smoothstep(0.,30.,shore);
        float crestHeight=sin(q.x*1.04+q.y*.114+t*1.51);
        vec2 slope=.077*vec2(1.,.11)*cos(q.x*1.04+q.y*.114+t*1.51)
                 +.038*vec2(1.,-.58)*cos(q.x*.51-q.y*.31+t*1.28);
        slope+=(s2.rg-.5)*.17+(s3.gb-.5)*.22;
        vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
        vec3 refl=reflect(ray,n);
        float fresnel=pow(1.-clamp(abs(dot(-ray,n)),0.,1.),5.);
        float detail=1.-smoothstep(115.,370.,dist);
        float spec=clamp(dot(refl,normalize(vec3(.29237,.103,-.9563))),0.,1.);
        vec2 skyUV=vec2(fract(.553+atan(refl.x,-refl.z)/6.283),.52+asin(abs(clamp(refl.y,-1.,1.)))*.318);
        vec3 reflected=texture2D(skyReflection,skyUV).rgb;
        vec3 water=mix(vec3(.026,.225,.191),vec3(.008,.065,.098),ocean);
        water=mix(water,mix(vec3(.004,.071,.097),vec3(.003,.013,.05),ocean),nightMix);
        water*=.52+.73*w+.09*crestHeight*detail;
        vec3 horizon=mix(vec3(.19,.273,.39),vec3(.94,.56,.29),smoothstep(.60,1.,key));
        horizon=mix(horizon,mix(vec3(.025,.032,.083),vec3(.075,.135,.24),smoothstep(.75,1.,key)),nightMix);
        horizon=mix(horizon,vec3(.21,.276,.32)*(1.-.82*nightMix),rain*.78);
        vec3 skyTone=mix(.59*reflected+.43*horizon,horizon,clamp(nightMix+.68*rain,0.,1.));
        vec3 col=mix(water,skyTone,clamp((.33+.42*ocean)*fresnel+.08+ripples*.57,0.,1.));
        float scatter=max(0.,dot(sun,normalize(dir+(s1.xz-.5)*.06+(s2.xz-.5)*.14+(s3.xz-.5)*.2)));
        float glint=pow(spec,530.)*4.6+pow(spec,65.)*.34+pow(scatter,370.)*smoothstep(.39,.67,w+ripples);
        col+=mix(vec3(1.,.63,.31),vec3(.15,.34,.56),nightMix)*glint*(1.-rain*.88);
        float d=q.x-45.35+.54*sin(t*1.42+s1.z*2.+q.y*.14)+.3*sin(q.y*.53+t*.67)+.36*(s2.y-.5);
        if(q.y>edges.y && q.y<edges.z && q.x>43.){
          if(d<0.)discard;
          float cycle=fract((d+t*1.44+.44*sin(q.y*.83)+.56*w)*.171);
          float surf=(1.-smoothstep(.0,.261,cycle))*(1.-smoothstep(1.,14.,d));
          float lace=texture2D(swells,q*vec2(.03,.024)+vec2(.0053*t,.002*t)).b;
          float froth=surf*(.56+.7*s2.y)+(1.-smoothstep(.0,1.72,d))+(lace-.48)*.71;
          // Refracted light concentrates where two ripple trains cross.
          float streak=1.-smoothstep(.014,.161,abs(s2.r-.51+.14*(s3.g-.5)));
          float shoal=(1.-smoothstep(1.,21.,d))*(1.-nightMix)*(1.-rain);
          col+=vec3(.079,.156,.134)*shoal*(.43+.6*streak+.4*lace);
          col+=vec3(.15,.13,.07)*max(0.,.75-d*.116)*shoal;
          vec3 whitewater=mix(vec3(.93,.87,.77),vec3(.089,.223,.26),nightMix);
          col=mix(col,whitewater,.86*smoothstep(.37,.89,froth));
          col=mix(col,whitewater,.16*smoothstep(.58,.91,lace)*surf);
        }
        // The boardwalk casts cool shade over the shallows.
        float pier = max(abs(q.y+40.)-13.,abs(q.x-62.)-20.);
        col *= .43+.57*smoothstep(-2.,1.,pier+w*2.);
        if(nightMix > .001 && pier < 31.) {
          // Broken traces of the pier lamps on the shifting waves.
          float band = smoothstep(.42,.74,w+ripples)*(1.-smoothstep(-1.,29.,pier));
          vec3 signs=mix(vec3(.54,.018,.168),vec3(.012,.35,.45),.5+.5*sin(.43*q.y+.62*q.x+3.*w));
          col += signs*band*nightMix;
        }
        col = mix(col,horizon,smoothstep(135.,650.,dist)*.85);
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // Keep distant water to a few triangles. Concentrate moving vertices along
  // the playable surf strip, with the original -0.24 m waterline at its edges.
  const grid = new T.BufferGeometry(),
    position = [];
  // With the eye over the opaque island, all rays to the sea below
  // its flat surface meet land first. Keep an inset on the west side
  // and stop before the sloping beach starts at x=43.85.
  const xs = [leftShore - 2100, leftShore + 1, 43, 44, 46];
  for (let x = 47; x < 100; x += 1.25) xs.push(x);
  for (let x = 101; x < 212; x += 3.4) xs.push(x);
  xs.push(220, 3100);
  const zs = [-3100];
  for (let j = 0, n = Math.ceil(span / 5); j <= n; j++) zs.push(northShore + (j * span) / n);
  zs.push(3100);
  for (const z of zs) for (const x of xs) position.push(x, 0, z);
  // Use identical vertices at the waterline and at both ends of the wave
  // strip. Only skip interior samples when the waves are small on screen.
  function topology(step: number, inland = false) {
    const indices: number[] = [];
    const last = xs.length - 1;
    for (let z = 0; z < zs.length - 1;) {
      const nextZ = z === 0 ? 1 : z === zs.length - 2 ? z + 1 : Math.min(z + step, zs.length - 2);
      for (let x = 0; x < last;) {
        const nextX = x === 0 && !inland ? 3 : x < 4 || x === last - 1 ? x + 1 : Math.min(x + step, last - 1);
        const a = z * xs.length,
          b = nextZ * xs.length;
        if (x !== 1 || z === 0 || nextZ === zs.length - 1)
          indices.push(a + x, b + x, a + nextX, a + nextX, b + x, b + nextX);
        x = nextX;
      }
      z = nextZ;
    }
    return new T.Uint16BufferAttribute(indices, 1);
  }
  grid.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  const full = topology(1),
    compact = topology(3),
    inland = topology(3, true);
  grid.setIndex(full);
  // The road's reflection pass skips extra-large surfaces by their extents.
  Object.assign(grid, { parameters: { width: 5200 - leftShore, height: 6200 } });
  const sea = new T.Mesh(grid, ocean);
  sea.position.y = -0.24;
  // The water vertices move by up to 0.074 + 0.051 + 0.028 metres.
  // Include both the mesh translation and every phase of the waves.
  const inlandStrips = coastalStrips(grid, inland, Math.abs(sea.position.y) + 0.16);
  scene.add(sea);
  return (time: number, view?: StreetView) => {
    sea.renderOrder = view ? 2 : 0;
    let index = full;
    if (view && view.eye.x < 46 - 26 * view.scale) {
      const { x, y, z } = view.eye;
      index = x > leftShore && y > 0 && z > northShore && z < southShore ? inland : compact;
    }
    if (view?.software && index === inland) inlandStrips(view);
    else {
      grid.setDrawRange(0, Infinity);
      grid.setIndex(index);
    }
    ocean.uniforms.phase!.value = time;
  };
}

// Soft light spills are drawn in two additive batches, both hidden during daylight.
function nightLights(scene: T.Scene) {
  const material = new T.MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    fog: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vColor.a *= 1. - smoothstep(55.,360.,length(mvPosition.xyz));`,
    );
  };
  const beach = new Batch(),
    wheel = new Batch();
  const pool = (x: number, y: number, z: number, r: number, c: number, a: number, onDeck = false) => {
    const edge = (i: number) => {
      const u = x + r * cos((i * TAU) / 24),
        v = z + r * sin((i * TAU) / 24);
      return onDeck ? [T.MathUtils.clamp(u, 42, 82), y, T.MathUtils.clamp(v, -53.5, -26.5)] : [u, y, v];
    };
    for (let i = 0; i < 24; i++) {
      beach.point([x, y, z], c, a);
      beach.point(edge(i), c, 0);
      beach.point(edge(i + 1), c, 0);
    }
  };
  function tower(x: number, z: number) {
    // Warm rectangular panes, inset between the existing frame and sill.
    for (const s of [-1, 1])
      for (const axis of [0, 1]) {
        const corner = (d: number, y: number) =>
          axis ? [x + s * 1.363, y, z + d * 1.52] : [x + d * 1.27, y, z + s * 1.582];
        const a = corner(-1, 3.61),
          b = corner(1, 3.61),
          c = corner(1, 4.51),
          d = corner(-1, 4.51);
        for (const p of [a, b, c, a, c, d]) {
          beach.point(p, 0xffba76, p[1]! > 4 ? 0.89 : 0.5);
        }
      }
    pool(x, 0.026, z, 6.2, 0xff7368, 0.33);
    pool(x - 3.6, 0.026, z, 2.68, 0xffb753, 0.225);
  }
  function trusses(stand: T.Object3D) {
    const ring = (r: number, z: number, c: number, width: number, strength: number) => {
      for (const sign of [-1, 1])
        for (let j = 0; j < 80; j++) {
          const vertex = (i: number, k: number, a: number) => {
            const angle = (TAU * i) / 80,
              d = r + sign * k * width;
            wheel.point([d * cos(angle), d * sin(angle), z], c, a * strength);
          };
          for (const [ka, kb, a, b] of [
            [0, 0.25, 1, 0.39],
            [0.25, 1, 0.39, 0],
          ]) {
            vertex(j, ka!, a!);
            vertex(j + 1, ka!, a!);
            vertex(j + 1, kb!, b!);
            vertex(j, ka!, a!);
            vertex(j + 1, kb!, b!);
            vertex(j, kb!, b!);
          }
        }
    };
    for (const s of [-1, 1]) {
      ring(15.03, s * 1.88, 0xff1766, 1.28, 0.55);
      ring(12.85, s * 1.88, 0x0cf4ff, 1.04, 0.36);
      ring(2.2, s * 3.81, 0xff4c3d, 2.1, 0.43);
    }
    wheel.add(stand, material);
    for (const z of [-53, -27])
      for (let i = 0; i <= 5; i++) {
        pool(42.5 + i * 7.8, 1.794, z, 4.2, 0xffb142, 0.43, true);
      }
  }
  return {
    tower,
    trusses,
    finish: () => beach.add(scene, material),
    update: (night: number) => {
      material.visible = night > 0.001;
      material.opacity = night;
    },
  };
}

// Concentric trusses rotate as a unit. The twenty cabins hang upright and share geometry.
function skywheel(scene: T.Scene, materials: CoastMaterials, colliders: Obstacle[]) {
  const { lit, neon } = materials,
    centerY = 20,
    radius = 15,
    count = 20;
  const stand = new T.Group(),
    wheel = new T.Group();
  stand.position.set(57, centerY, -40);
  stand.rotation.y = -0.53;
  stand.add(wheel);
  scene.add(stand);
  materials.spill.trusses(stand);
  const copper = 0xb23943,
    berry = 0x632c37,
    vanilla = 0xffefb0,
    mint = 0x78fff3;
  const steel = new Batch(),
    bulbs = new Batch(),
    bases = new Batch(),
    lights = new Batch();
  const polar = (r: number, a: number, z: number) => [r * cos(a), r * sin(a), z];
  const ring = (
    batch: Batch,
    r: number,
    width: number,
    z: number,
    c: number,
    n = 80,
    upto = TAU,
    start = 0,
  ) => {
    for (let i = 0; i < n; i++) {
      const a = start + (upto * i) / n,
        b = start + (upto * (i + 1)) / n;
      batch.quad(polar(r, a, z), polar(r + width, a, z), polar(r + width, b, z), polar(r, b, z), c);
    }
  };
  for (const side of [-1, 1]) {
    const z = side * 1.65;
    for (const sign of [-1, 1]) {
      const tip = [sign * 0.45, 0, side * 2.85],
        foot = [sign * 7, 1.72 - centerY, side * 6.1];
      bases.tube(foot, tip, 0.87, copper, 12, 0.47);
      // Gusset collars, paired bracing rods and anchor bolts. These stay
      // attached to the fixed legs as the wheel rotates about the hub.
      const at = (t: number, dx = 0, dz = 0) => [
        foot[0]! + (tip[0]! - foot[0]!) * t + dx,
        foot[1]! + (tip[1]! - foot[1]!) * t,
        foot[2]! + (tip[2]! - foot[2]!) * t + dz,
      ];
      bases.fine(() => {
        for (const t of [0.076, 0.286, 0.5, 0.72, 0.891]) {
          const r = 0.934 - 0.395 * t;
          bases.tube(at(t - 0.015), at(t + 0.015), r, berry, 10);
          bases.tube(at(t - 0.004), at(t + 0.004), r + 0.014, 0xe2c69f, 10);
        }
        bases.tube(at(0.056, sign * 0.56, side * 0.48), at(0.91, sign * 0.32, side * 0.29), 0.061, snow);
      });
      bases.tube(at(0.067), at(0.146), 0.919, iron, 10, 0.799);
      bases.box(foot[0]!, 2.64 - centerY, foot[2]!, 2.52, 0.19, 2.23, berry);
      bases.fine(() => {
        for (const dx of [-0.976, 0.976])
          for (const dz of [-0.88, 0.88])
            bases.box(foot[0]! + dx, 2.84 - centerY, foot[2]! + dz, 0.175, 0.19, 0.175, snow);
      });
      if (sign > 0) {
        bases.tube(at(0.152), at(0.152, -12.03), 0.178, berry, 8);
        bases.tube(at(0.152), at(0.358, -9.31), 0.064, iron);
        bases.tube(at(0.152, -12.03), at(0.358), 0.064, iron);
      }
      bases.box(foot[0]!, 2.1 - centerY, foot[2]!, 2.8, 0.9, 2.5, iron);
      bases.tube([sign * 6, 4.85 - centerY, side * 5.55], [sign * 0.5, -15, side * 5.55], 0.22, berry);
      lights.tube([sign * 7, -17, side * 6.95], [sign * 0.52, -0.27, side * 3.28], 0.12, vanilla, 4);
    }
    for (const [r, w, c] of [
      [12.8, 0.18, berry],
      [15.1, 0.32, copper],
      [3.8, 0.28, copper],
      [2.55, 0.22, berry],
    ]) {
      ring(steel, r!, w!, z, c!);
    }
    ring(bulbs, 15.12, 0.14, z + side * 0.05, 0xfff9c4);
    ring(bulbs, 12.75, 0.13, z + side * 0.05, mint);
    ring(bulbs, 3.86, 0.18, z + side * 0.05, 0xffb840);
    for (let j = 0; j < count; j++) {
      const a = (j * TAU) / count,
        b = a + TAU / count,
        mid = (a + b) / 2;
      steel.tube(polar(1.7, a, z), polar(15.3, a, z), 0.105, copper, 4);
      steel.fine(() => {
        steel.tube(polar(2.6, a, z), polar(13, mid, z), 0.053, snow, 4);
        steel.tube(polar(2.6, b, z), polar(13, mid, z), 0.053, snow, 4);
        steel.tube(polar(15.15, a, z), polar(12.86, mid, z), 0.085, berry, 4);
        steel.tube(polar(15.15, b, z), polar(12.86, mid, z), 0.085, berry, 4);
      });
      bulbs.tube(
        polar(4.2, a, z + side * 0.12),
        polar(12.6, a, z + side * 0.12),
        0.064,
        j % 2 === 0 ? vanilla : mint,
        4,
      );
      const sky = j % 2 === 0 ? 0xff4379 : 0x3ef1ed;
      ring(bulbs, 14.68, 0.22, z + side * 0.15, sky, 4, b - a - 0.08, a + 0.04);
      for (let k = 0; k < 4; k++) {
        const [x, y] = polar(13.3, a + ((k + 0.5) * TAU) / (count * 4), 0);
        bulbs.fine(() => bulbs.box(x!, y!, z + side * 0.09, 0.17, 0.17, 0.1, vanilla));
      }
    }
    // Starburst hub and contrasting medallion
    for (let j = 0; j < 10; j++) {
      const angle = (j * TAU) / 10;
      bulbs.tri(
        polar(2.08, angle - 0.27, side * 3.66),
        polar(3.42, angle, side * 3.66),
        polar(2.08, angle + 0.27, side * 3.66),
        0xffb625,
      );
    }
    bases.tube([0, 0, z], [0, 0, side * 3.56], 2.43, copper, 32);
    ring(lights, 0, 2.43, side * 3.57, 0xd82065, 40);
    ring(lights, 1.97, 0.19, side * 3.59, 0xfff9d7, 40);
    ring(lights, 0, 1.58, side * 3.62, 0xffd655, 32, Math.PI);
    for (let row = 0; row < 3; row++)
      lights.box(0, -0.29 - 0.42 * row, side * 3.62, 3.1 - row * 0.52, 0.19, 0.05, mint);
  }
  bases.tube([0, 0, -2.62], [0, 0, 2.62], 1.3, iron, 18);
  for (let j = 0; j < count; j++) {
    const angle = (j * TAU) / count;
    steel.tube(polar(radius, angle, -1.7), polar(radius, angle, 1.7), 0.14, berry, 6);
    steel.tube(polar(12.9, angle, -1.65), polar(12.9, angle, 1.65), 0.1, iron, 5);
  }
  const legs = bases.add(stand, lit, true);
  const supports = bases.outline();
  lights.add(stand, neon);
  const frame = steel.add(wheel, lit, true);
  const spokes = steel.outline();
  // Leave the continuous luminous rings and spokes in both views.
  const rings = bulbs.outline();
  const lamps = bulbs.add(wheel, neon);
  const cabin = new Batch(),
    detail = new Batch(),
    seat = new Batch();
  cabin.box(0, -1.35, 0, 1.75, 1.44, 2.1, 0x282d4d);
  const shellVertices = cabin.positions.length / 3;
  for (const x of [-0.87, 0.87])
    for (const z of [-1.05, 1.05]) {
      cabin.box(x, -1.39, z, 0.09, 1.4, 0.09, snow);
      cabin.tube([x, -0.72, z], [0, 0, z], 0.071, iron, 4);
    }
  cabin.box(0, -1.52, 0, 1.91, 0.13, 2.23, snow);
  cabin.box(0, -2.1, 0, 1.8, 0.2, 2.13, iron);
  seat.box(0, -1.85, 0, 1.87, 0.54, 2.21, 0xffffff);
  seat.box(0, -0.61, 0, 2.11, 0.31, 2.4, 0xffffff);
  detail.box(0, -0.78, 0, 2.09, 0.1, 2.39, vanilla);
  detail.box(0, -1.76, 1.114, 1.02, 0.09, 0.04, vanilla);
  const hanging = [cabin, detail, seat].map((batch, k) => {
    const inst = new T.InstancedMesh(batch.geometry(), k === 1 ? neon : lit, count);
    inst.instanceMatrix.setUsage(T.DynamicDrawUsage);
    inst.castShadow = k !== 1;
    inst.boundingSphere = new T.Sphere(new T.Vector3(), radius + 4);
    stand.add(inst);
    return inst;
  });
  for (let i = 0; i < count; i++)
    hanging[2]!.setColorAt(i, rgb([rose, gold, aqua, 0xff6343, 0xa361e7][i % 5]!));
  const mat = new T.Matrix4();
  function rotate(time: number, view?: StreetView) {
    // Once individual studs and struts are subpixel,
    // retain the cabin bodies, both colored belts and all their motion.
    const distant = view && view.eye.distanceToSquared(stand.position) > (20 + 163 * view.scale) ** 2;
    const proxy = distant && view.software;
    legs.geometry.setIndex(proxy ? supports : null);
    frame.geometry.setIndex(proxy ? spokes : null);
    legs.material = frame.material = proxy ? materials.paint : lit;
    lamps.geometry.setIndex(distant ? rings : null);
    hanging[0]!.geometry.setDrawRange(0, distant ? shellVertices : Infinity);
    wheel.rotation.z = time * 0.085;
    for (let i = 0; i < count; i++) {
      const a = wheel.rotation.z + (i * TAU) / count;
      mat.makeTranslation(radius * cos(a), radius * sin(a), 0);
      for (const m of hanging) m.setMatrixAt(i, mat);
    }
    for (const m of hanging) m.instanceMatrix.needsUpdate = true;
  }
  rotate(0);

  const deck = new Batch(),
    fair = new Batch();
  deck.box(62, 1.49, -40, 40, 0.47, 27, 0x8b4646);
  deck.box(62, 1.71, -40, 40.2, 0.14, 27.2, 0xe9a169);
  deck.box(62, 1.44, -40, 40.45, 0.12, 27.3, 0x2ca898);
  fair.box(62, 1.25, -40, 40.38, 0.115, 27.1, vanilla);
  colliders.push({ x: 62, z: -40, w: 40.2, d: 27.2, h: 3.15 });
  for (let i = 0; i <= 10; i++)
    for (const z of [-53, -27]) {
      const x = 42.5 + i * 3.9;
      deck.tube([x, -1, z], [x, 1.34, z], 0.32, iron, 7);
      deck.box(x, 2.42, z, 0.22, 1.34, 0.22, 0xf3be98);
      if (i % 2 === 0) {
        deck.box(x, 3.45, z, 0.16, 3.5, 0.16, aqua);
        fair.box(x, 5.2, z, 0.32, 0.55, 0.32, vanilla);
      }
      if (i < 10) deck.tube([x, 1.16, z], [x + 3.9, -0.21, z], 0.13, iron, 4);
    }
  for (let j = 0; j <= 6; j++)
    for (const x of [42.5, 81.5]) {
      const z = -53 + (j * 26) / 6;
      deck.tube([x, -1, z], [x, 1.34, z], 0.3, iron, 6);
      deck.box(x, 2.42, z, 0.24, 1.35, 0.24, 0xf3be98);
    }
  for (const y of [2.45, 3]) {
    for (const z of [-53, -27]) deck.box(62, y, z, 39.2, 0.11, 0.12, snow);
    for (const x of [42.5, 81.5]) deck.box(x, y, -40, 0.11, 0.11, 26, snow);
  }
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 10; j++) {
      const point = (n: number) => [42.5 + (i + n * 0.1) * 7.8, 5.12 - 0.84 * sin((n * Math.PI) / 10), -27];
      deck.tube(point(j), point(j + 1), 0.025, iron, 3);
      const [x, y, z] = point(j);
      fair.tri(
        [x!, y!, z!],
        [x! + 0.65, y!, z!],
        [x! + 0.37, y! - 0.93, z! + 0.1],
        [rose, aqua, gold, snow][j % 4]!,
      );
    }
  // Striped carousel canopies on the end of the jetty
  for (const z of [-46, -34]) {
    deck.box(75, 3.44, z, 7, 3.3, 7, 0xff9659);
    deck.box(75, 3.75, z, 7.08, 1.5, 7.08, 0x333656);
    for (let j = 0; j < 12; j++) {
      const edge = (k: number) => [75 + 5.63 * cos((k * TAU) / 12), 5, z + 5.63 * sin((k * TAU) / 12)];
      deck.tri([75, 9.3, z], edge(j), edge(j + 1), j % 2 ? rose : snow);
      fair.tube(edge(j), edge(j + 1), 0.12, vanilla, 5);
    }
    deck.box(75, 10, z, 0.12, 2, 0.12, iron);
    fair.tri([75, 11, z], [75, 10, z], [77.5, 10.4, z + 0.3], rose);
  }
  deck.add(scene, lit, true);
  fair.add(scene, neon);
  return rotate;
}

function lifeguard(
  b: Batch,
  ao: Batch,
  colliders: Obstacle[],
  x: number,
  z: number,
  color: number,
  trim: number,
) {
  const timber = 0xb27f68;
  colliders.push({ x: x - 0.8, z, w: 5.96, d: 4.6, h: 5.21 });
  ao.shadow(x, z, 4.8, 4, 0.62);
  for (const s of [-1, 1]) {
    for (const k of [-1, 1]) {
      b.box(x + s * 1.49, 0.85, z + k * 1.74, 0.19, 1.8, 0.19, timber);
      b.box(x + s * 1.83, 2.33, z + k * 2.05, 0.09, 0.98, 0.09, trim);
      b.tube([x + s * 1.47, 0.1, z + k * 1.65], [x - s * 1.47, 1.74, z + k * 1.65], 0.084, trim, 4);
    }
    b.box(x, 2.76, z + s * 2.05, 3.74, 0.12, 0.1, snow);
    b.box(x, 2.3, z + s * 2.05, 3.74, 0.075, 0.075, snow);
    if (s === 1) {
      b.box(x + s * 1.84, 2.78, z, 0.1, 0.13, 4.18, snow);
      b.box(x + s * 1.84, 2.3, z, 0.075, 0.075, 4.18, snow);
    } else
      for (const k of [-1, 1]) {
        b.box(x - 1.84, 2.78, z + k * 1.32, 0.1, 0.13, 1.53, snow);
        b.box(x - 1.84, 2.3, z + k * 1.32, 0.075, 0.075, 1.53, snow);
        b.box(x - 1.84, 2.33, z + k * 0.56, 0.09, 0.98, 0.09, trim);
      }
  }
  b.box(x, 1.75, z, 4.08, 0.25, 4.5, trim);
  b.box(x, 1.88, z, 4.17, 0.09, 4.55, snow);
  b.box(x, 2.71, z, 2.76, 1.6, 3.18, color);
  for (let j = 0; j < 7; j++)
    b.box(x, 2.1 + 0.19 * j, z, 2.8, 0.025, 3.22, rgb(color).clone().multiplyScalar(0.66));
  b.box(x, 3.53, z, 2.96, 0.13, 3.33, trim);
  b.box(x, 4.08, z, 2.7, 1.02, 3.14, 0x25445f);
  for (const k of [-1, 1]) {
    for (const j of [-1, 0, 1]) {
      b.box(x + k * 1.37, 4.04, z + j * 1.55, 0.12, 1.12, 0.13, snow);
      b.box(x + j * 1.3, 4.04, z + k * 1.57, 0.12, 1.12, 0.12, snow);
    }
    if (k < 0) {
      b.box(x - 1.43, 2.98, z, 0.11, 2.08, 1.1, trim);
      b.box(x - 1.49, 3.64, z, 0.05, 0.63, 0.82, 0x25445f);
      b.box(x - 1.51, 2.85, z + 0.4, 0.11, 0.06, 0.15, snow);
    }
    const badgeX = k < 0 ? x - 1.51 : x + 1.42;
    b.box(badgeX, 2.65, z, 0.04, 0.7, 0.7, snow);
    b.box(badgeX + 0.03 * k, 2.65, z, 0.03, 0.54, 0.16, 0xeb1343);
    b.box(badgeX + 0.03 * k, 2.65, z, 0.03, 0.16, 0.54, 0xeb1343);
    b.box(x, 2.89, z + 1.64 * k, 0.99, 0.99, 0.06, snow);
    b.box(x, 2.89, z + 1.68 * k, 0.74, 0.21, 0.05, 0xeb1343);
    b.box(x, 2.89, z + 1.68 * k, 0.21, 0.74, 0.05, 0xeb1343);
  }
  // A rolled rescue buoy hangs on the boardwalk side of the rail.
  for (const side of [-1, 1]) {
    const a = (j: number, r: number, zOff: number) => [
      x - 0.94 + r * cos((j * TAU) / 24),
      2.577 + r * sin((j * TAU) / 24),
      z + side * zOff,
    ];
    b.fine(() => {
      for (let j = 0; j < 24; j++) {
        b.tube(a(j, 0.381, 2.179), a(j + 1, 0.381, 2.179), 0.104, j % 6 < 2 ? snow : 0xe55527, 6);
        b.tube(a(j, 0.505, 2.182), a(j + 1, 0.505, 2.182), 0.018, snow, 4);
      }
      for (let j = -2; j <= 2; j++) {
        b.box(x + 0.66 * j, 4.496, z + 1.795 * side, 0.079, 0.102, 0.395, timber);
        b.box(x + 0.66 * j, 4.048, z + 1.58 * side, 0.026, 0.94, 0.033, 0x273132);
      }
    });
    b.box(x + 0.51, 2.34, z + side * 2.05, 0.07, 0.99, 0.11, trim);
    b.box(x, 4.37, z + side * 1.589, 2.612, 0.071, 0.027, 0x3f5966);
  }
  b.tube([x + 0.71, 4.86, z - 0.84], [x + 0.71, 6.114, z - 0.84], 0.058, iron, 6, 0.032);
  b.tube([x + 0.71, 6.114, z - 0.84], [x + 0.71, 6.834, z - 0.84], 0.025, snow);
  b.box(x + 0.71, 5.994, z - 0.84, 0.118, 0.242, 0.11, 0xec5725);
  b.box(x, 4.63, z, 3.94, 0.22, 4.04, trim);
  b.box(x, 4.79, z, 4.15, 0.12, 4.26, snow);
  b.box(x, 4.9, z, 3.65, 0.13, 3.85, color);
  b.tube([x - 0.87, 4.9, z - 0.65], [x - 0.87, 7.16, z - 0.65], 0.04, snow, 6);
  // Folded cloth, with highlights along the raised ripples.
  const flag = (j: number, h: number) => {
    const t = j / 14;
    return [
      x - 0.87 - 0.27 * t + 0.18 * sin(t * 10) * t,
      h - 0.15 * t + 0.088 * sin(t * 8) * t,
      z - 0.65 + t * 1.949,
    ];
  };
  for (let j = 0; j < 14; j++)
    for (const [lo, hi, c] of [
      [5.58, 6.17, gold],
      [6.17, 7.13, rose],
    ]) {
      b.quad(flag(j, hi!), flag(j + 1, hi!), flag(j + 1, lo!), flag(j, lo!), c!);
    }
  for (let j = 0; j < 7; j++) b.box(x - 2.08 - j * 0.25, 1.74 - j * 0.255, z, 0.32, 0.09, 1.12, timber);
  for (const s of [-1, 1]) {
    b.tube([x - 2, 1.82, z + s * 0.52], [x - 3.76, 0, z + s * 0.52], 0.09, trim, 4);
    b.tube([x - 2, 2.65, z + s * 0.52], [x - 3.76, 0.83, z + s * 0.52], 0.05, snow, 5);
    b.box(x - 3.76, 0.42, z + s * 0.52, 0.1, 0.85, 0.1, snow);
  }
}

function shade(
  b: Batch,
  ao: Batch,
  colliders: Obstacle[],
  x: number,
  z: number,
  color: number,
  r: number,
  tilt: number,
) {
  const h = 1.42 * r;
  b.tube([x, 0, z], [x, h, z], 0.044, snow, 7);
  colliders.push({ x, z, w: 0.16, d: 0.16, h });
  ao.shadow(x, z, 2.1 * r, 1.9 * r, 0.36);
  const edge = (j: number, k: number) => {
    const a = (j * TAU) / 10;
    return [x + r * cos(a) * k, h - r * (k * k * 0.38 + tilt * cos(a)), z + r * sin(a) * k];
  };
  for (let j = 0; j < 10; j++) {
    const c = j % 2 ? snow : color,
      a = edge(j, 1),
      e = edge(j + 1, 1);
    b.tri([x, h, z], edge(j, 0.48), edge(j + 1, 0.48), c);
    b.quad(edge(j, 0.48), a, e, edge(j + 1, 0.48), c);
    b.tri(a, e, [(a[0]! + e[0]!) / 2, (a[1]! + e[1]!) / 2 - 0.18, (a[2]! + e[2]!) / 2], c);
    b.fine(() => b.tube([x, h - 0.51, z], edge(j, 0.9), 0.014, iron, 3));
  }
  b.box(x, h + 0.05, z, 0.125, 0.14, 0.125, snow);
  // Pair of reclining canvas chairs facing the ocean.
  for (const side of [-1, 1]) {
    const cx = x + 0.15,
      cz = z + side * 0.91;
    ao.shadow(cx, cz, 1.36, 0.73, 0.51);
    for (const k of [-1, 1]) {
      const p = cz + k * 0.34;
      b.fine(() => {
        b.tube([cx - 0.86, 1.09, p], [cx + 0.55, 0.01, p], 0.033, snow, 4);
        b.tube([cx - 0.62, 0.02, p], [cx + 0.96, 0.39, p], 0.034, snow, 4);
      });
    }
    for (let j = 0; j < 5; j++) {
      const p = cz - 0.34 + 0.136 * j,
        c = j % 2 ? snow : color;
      b.quad(
        [cx - 0.86, 1.08, p],
        [cx - 0.22, 0.42, p],
        [cx - 0.22, 0.42, p + 0.136],
        [cx - 0.86, 1.08, p + 0.136],
        c,
      );
      b.quad(
        [cx - 0.22, 0.42, p],
        [cx + 0.96, 0.4, p],
        [cx + 0.96, 0.4, p + 0.136],
        [cx - 0.22, 0.42, p + 0.136],
        c,
      );
    }
  }
}

// The short sea oats are cosmetic. Keep them below the player's knees and
// leave wide openings at the beach paths, wheel entrance and intersections.
function seaOats(scene: T.Scene, lit: T.Material, soft: T.Material, details: T.Mesh[]) {
  let seed = 20300;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const greens = [0x757144, 0x999355, 0x5d683c, 0xb2a75b, 0x686333];
  for (const region of [-3, -2, -1, 0, 1, 2, 3, -4]) {
    const grass = new Batch(),
      shadow = new Batch();
    for (let n = 0; n < 27; n++) {
      const x = 14.16 + rand() * 2.34,
        z = region * 176 + rand() * 176;
      if (Math.abs(z % 90) < 12 || Math.abs(z + 40) < 15) continue;
      const size = 0.56 + rand() * 0.54;
      shadow.shadow(x, z, size * 0.66, size * 1.38, 0.32);
      for (let j = 0; j < 7; j++) {
        const px = x + rand() * 0.53 - 0.26,
          pz = z + rand() * 1.96 - 0.98;
        const color = greens[Math.floor(5 * rand())];
        for (let b = 0; b < 9; b++) {
          const a = 2.4 * b + rand(),
            r = rand() * 0.31;
          const h = (0.22 + 0.32 * rand() - r * 0.56) * size;
          grass.tri(
            [px - 0.027, 0.003, pz - 0.012],
            [px + 0.027, 0.003, pz + 0.012],
            [px + cos(a) * r, h, pz + sin(a) * r],
            color!,
          );
        }
      }
    }
    details.push(grass.add(scene, lit, false, true), shadow.add(scene, soft));
  }
}

function beach(
  scene: T.Scene,
  details: T.Mesh[],
  { lit, soft, spill, paint }: CoastMaterials,
  colliders: Obstacle[],
  rand: () => number,
) {
  const strips: ReturnType<typeof coastalStrips>[] = [];
  const colors = [0x37948d, 0xbf4f60, 0xcc542d, 0xe7ab4b, 0x477e9d, 0x8c4356];
  for (const j of [0, 1, 2, 3, 4, 5, -2, -1, 6, 7]) {
    const b = new Batch(),
      ao = new Batch(),
      z0 = -372 + 124 * j;
    const x = j === 3 ? 31 : 23 + rand() * 7;
    const z = z0 + (j === 3 ? 22 : 62 + rand() * 34);
    lifeguard(b, ao, colliders, x, j === 0 ? z - 5 : z, colors[(j + 3) % 6]!, colors[(j + 2) % 6]!);
    spill.tower(x, j === 0 ? z - 5 : z);
    // Leave space along the promenade and open gaps for a drive down the sand.
    for (let group = 0; group < 5; group++) {
      const row = z0 + 9 + group * 24 + rand() * 4;
      if (Math.abs(row - z) < 10) continue;
      const count = 2 + Math.floor(rand() * 3),
        baseX = 24 + rand() * 14;
      for (let k = 0; k < count; k++) {
        const px = baseX + rand() * 3,
          pz = row + k * 4.6 - 5;
        if (Math.abs(pz - z) < 5) continue;
        shade(
          b,
          ao,
          colliders,
          px,
          pz,
          colors[Math.floor(rand() * 6)]!,
          1.6 + rand() * 0.52,
          rand() * 0.22 - 0.11,
        );
      }
      for (let k = 0; k < 3; k++) {
        const px = 37.5 + rand() * 4.3,
          pz = row + rand() * 16 - 6;
        const c = colors[Math.floor(rand() * 6)];
        b.box(px, 0.014, pz, 1.79, 0.023, 0.86, c!);
        b.box(px - 0.68, 0.029, pz, 0.08, 0.012, 0.86, snow);
        b.box(px + 0.68, 0.029, pz, 0.08, 0.012, 0.86, snow);
      }
    }
    // Keep the fabric, poles, chairs and shadows. At long range the thin
    // internal ribs and chair tubes would repeatedly shade the same pixels.
    const shelter = b.add(scene, lit, true);
    const shadow = ao.add(scene, soft);
    details.push(shelter, shadow);
    const g = shelter.geometry;
    const all = coastalStrips(g);
    const surface = coastalStrips(g, b.outline());
    g.computeBoundingSphere();
    const bounds = g.boundingSphere!;
    strips.push((view?: StreetView) => {
      const distant =
        view && view.eye.distanceToSquared(bounds.center) > (100 * view.scale + bounds.radius) ** 2;
      shelter.material = distant && view.software ? paint : lit;
      if (distant) surface(view);
      else all(view);
    }, coastalStrips(shadow.geometry));
  }
  return strips;
}

// Staggered island ridges use separate atmospheric perspective from the city fog.
function islands(scene: T.Scene, rand: () => number, nightMix: { value: number }) {
  const peaks = new Batch();
  const outline: number[] = [];
  const mist = new T.Color(0xb09389);
  let seed = 27;
  const jagged = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function ridge(
    cx: number,
    cz: number,
    width: number,
    depth: number,
    height: number,
    angle: number,
    near: boolean,
  ) {
    const count = Math.min(near ? 254 : 190, Math.ceil(width / 4));
    const col = rgb(near ? 0x384054 : 0x70677a);
    const base = col.clone().lerp(mist, 0.24);
    const top = col.clone().lerp(mist, 0.06);
    // Multi-scale relief avoids regular creases at the skyline.
    const noise = Array.from({ length: 513 }, jagged);
    function relief(t: number) {
      let result = 0;
      for (let k = 4; k <= 512; k *= 2) {
        const u = t * (k - 0.001),
          j = Math.floor(u),
          v = u - j;
        result += (((1 - v) * noise[j]! + v * noise[j + 1]! - 0.5) * 1.1) / k ** 0.66;
      }
      return result;
    }
    const point = (x: number, y: number, z: number) => [
      cx + x * cos(angle) - z * sin(angle),
      y,
      cz + x * sin(angle) + z * cos(angle),
    ];
    let prev;
    for (let i = 0; i <= count; i++) {
      const f = i / count;
      const x = (f - 0.5) * width,
        v = sin(f * Math.PI);
      const h =
        height * v * (0.768 + 0.11 * sin(f * 13) + 0.097 * cos(f * 29) + relief(f) + 0.021 * jagged());
      // Offset intermediate contours along the slope, keeping both shore
      // edges submerged. Shared vertices keep the sky line watertight.
      const row = [],
        cols = [],
        n = near ? 6 : 4;
      const crest = (sin(f * 31) * 0.09 + 0.028 * jagged()) * depth;
      const tint = top.clone().lerp(base, 0.22 + 0.16 * cos(f * 47));
      for (let j = -n; j <= n; j++) {
        const t = Math.abs(j) / n;
        const fold =
          (0.62 * sin(f * 49 + j * 0.76) + 0.26 * sin(f * 113 - j * 1.72) + 0.12 * sin(f * 247 + j * 0.23)) *
          Math.sin(t * Math.PI);
        const lift = (1 - t) * (1 - 0.41 * t) + 0.122 * fold;
        const u = x + fold * width * 0.009;
        row.push(point(u, h * lift - 3.7 * t - 0.56, crest * (1 - t) + depth * v * (j / n + 0.075 * fold)));
        cols.push(tint.clone().lerp(base, 1 - lift));
      }
      // Reuse the exact crest and both submerged edges of every column.
      // The far silhouette needs no intermediate folds on the slopes.
      if (i) {
        const k = peaks.positions.length / 3;
        for (const first of [k, k + n * 6]) {
          const last = first + (n - 1) * 6;
          outline.push(first, first + 1, last + 2, first, last + 2, last + 5);
        }
        for (let j = 0; j < row.length - 1; j++) {
          peaks.point(prev![j]!, cols[j]);
          peaks.point(row[j]!, cols[j]);
          peaks.point(row[j + 1]!, cols[j + 1]);
          peaks.point(prev![j]!, cols[j]);
          peaks.point(row[j + 1]!, cols[j + 1]);
          peaks.point(prev![j + 1]!, cols[j + 1]);
        }
      }
      prev = row;
    }
  }
  for (const side of [-1, 1]) {
    ridge(-723, side * (southShore + 448), 2430, 228, 83 + rand() * 39, 0.106, false);
    ridge(-188, side * (southShore + 228), 526, 109, 27 + rand() * 29, -0.04, true);
    ridge(-771, side * (southShore + 219), 825, 87, 74 + rand() * 63, 0, true);
    ridge(-1433, side * (southShore + 268), 712, 112, 93 + rand() * 58, 0.07, true);
  }
  ridge(leftShore - 421, -72, 2280, 170, 271, 1.57, false);
  ridge(leftShore - 189, 21, 1058, 77, 118, 1.57, true);
  ridge(leftShore - 241, 576, 680, 121, 147, 1.53, true);
  ridge(378, 488, 352, 61, 44, -0.28, false);
  ridge(522, -455, 387, 79, 47, 0.3, false);
  ridge(253, -435, 184, 42, 28, 0.23, true);
  ridge(381, -484, 411, 28, 35, 0.43, true);
  ridge(661, -631, 1118, 53, 83, 0.11, false);
  ridge(521, 552, 771, 52, 94, 0.6, false);
  ridge(555, 284, 223, 27, 27, 0.9, true);
  ridge(812, 332, 562, 93, 74, 0.9, false);
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float haze; varying vec3 rockP;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n rockP=position; haze = smoothstep(146.,1270.,length(mvPosition.xyz));',
      );
    shader.uniforms.nightMix = nightMix;
    shader.uniforms.rain = scene.userData.surface?.rain || { value: 0 };
    shader.fragmentShader =
      `uniform float nightMix,rain; varying float haze; varying vec3 rockP;
       float ridgeHash(vec2 p){
         vec3 v=fract(vec3(p.xyx)*.1031);
         v+=dot(v,v.yzx+33.33);
         return fract((v.x+v.y)*v.z);
       }
       float ridgeNoise(vec2 p){
         vec2 a=floor(p),f=fract(p); f=f*f*(3.-2.*f);
         return mix(mix(ridgeHash(a),ridgeHash(a+vec2(1,0)),f.x),
                    mix(ridgeHash(a+vec2(0,1)),ridgeHash(a+vec2(1,1)),f.x),f.y);
       }
       ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec3 f=cross(dFdx(rockP),dFdy(rockP));
      vec3 normalRidge=f*inversesqrt(max(.000001,dot(f,f)));
      float key=dot(normalRidge,normalize(vec3(.29,.17,-.956)));
      vec2 q=vec2(rockP.x*.85+rockP.z*.76,rockP.y);
      float coarse=ridgeNoise(q*.061);
      float scree=ridgeNoise(q*.173+coarse*2.4);
      float flecks=ridgeNoise(q*.59+scree);
      float slope=mix(.62,1.29,smoothstep(-.64,.74,key+.44*(coarse-.5)));
      slope*=.58+coarse*.38+scree*.28+flecks*.15;
      vec3 ridgeDay=mix(diffuseColor.rgb*slope,vec3(.523,.394,.347),.071+.642*haze);
      ridgeDay*=.74+.26*smoothstep(-1.,11.,rockP.y);
      ridgeDay=mix(ridgeDay,vec3(.247,.309,.39),rain*.72);
      vec3 ridgeNight=vec3(.004,.006,.021)+vec3(.025,.026,.083)*diffuseColor.r;
      ridgeNight=mix(ridgeNight,vec3(.0395,.0409,.1301),.91*haze);
      diffuseColor.rgb=mix(ridgeDay,ridgeNight,nightMix);`,
      );
  };
  const peaksMesh = peaks.add(scene, mat);
  peaksMesh.name = 'Offshore ridges';
  const compact = new T.Uint32BufferAttribute(outline, 1);
  return coastalStrips(peaksMesh.geometry, compact);
}

function rocks(scene: T.Scene, { lit }: CoastMaterials, rand: () => number) {
  const b = new Batch();
  function rock(x: number, z: number, r: number, h: number) {
    const c = rgb([0x785862, 0x625165, 0x957369, 0x715a6b][Math.floor(rand() * 4)]!);
    const angle = rand() * TAU,
      n = 5 + Math.floor(rand() * 3),
      tilt = rand() * 0.31;
    const point = (j: number, k: number) => [
      x + r * k * cos(angle + (j * TAU) / n),
      -0.83 + (1.36 - k) * (h + 0.81) + sin((j * TAU) / n) * tilt,
      z + r * k * sin(angle + (j * TAU) / n),
    ];
    for (let j = 0; j < n; j++) {
      b.quad(point(j, 1.36), point(j, 0.43), point(j + 1, 0.43), point(j + 1, 1.36), c);
      b.tri(point(j, 0.43), [x, h, z], point(j + 1, 0.43), c);
    }
  }
  for (let i = 0; i < 177; i++) {
    const edge = i % 3;
    if (edge === 0)
      rock(leftShore - 7 - rand() * 2, northShore + rand() * span, 1.3 + rand() * 3.4, rand() * 2.9);
    else
      rock(
        leftShore + rand() * (40 - leftShore),
        (edge === 1 ? 1 : -1) * (southShore + 7 + rand() * 4),
        1.1 + rand() * 3.3,
        rand() * 2.7,
      );
  }
  for (const z of [-344, -212, 148, 266, 359]) {
    for (let i = 0; i < 14; i++) rock(50 + rand() * 17, z + rand() * 5, 1.4 + rand() * 2.2, rand() * 1.82);
  }
  b.box(leftShore, -0.52, 0, 0.2, 1, span, iron);
  for (const z of [northShore, southShore])
    b.box((leftShore + 44) / 2, -0.52, z, 44 - leftShore, 1, 0.19, iron);
  return coastalStrips(b.add(scene, lit, false, true).geometry);
}

function fleet(scene: T.Scene, { lit, soft }: CoastMaterials, rand: () => number) {
  const boats: T.Mesh[] = [],
    shade = new Batch();
  function vessel(x: number, z: number, scale: number, color: number, sail: boolean) {
    const b = new Batch();
    // Chine and two-tone hull
    const ring = [
      [0, -6],
      [1.31, -3.4],
      [1.53, -0.99],
      [1.51, 2.8],
      [1.22, 4.6],
      [-1.22, 4.6],
      [-1.51, 2.8],
      [-1.53, -0.99],
      [-1.31, -3.4],
    ];
    const point = (j: number, y: number, k: number) => [ring[j]![0]! * k, y, ring[j]![1]! * k];
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      b.quad(point(i, -0.5, 0.72), point(j, -0.5, 0.72), point(j, 0.58, 0.95), point(i, 0.58, 0.95), color);
      b.quad(point(i, 0.58, 0.95), point(j, 0.58, 0.95), point(j, 0.97, 1), point(i, 0.97, 1), snow);
      b.tri(point(i, 0.97, 1), point(j, 0.97, 1), [0, 0.97, 0], 0xe8a879);
    }
    b.box(0, 1.19, 0.32, 2.25, 0.54, 4.8, snow);
    b.box(0, 1.61, 0.42, 2.14, 0.31, 4.44, iron);
    b.box(0, 1.82, 0.42, 2.21, 0.14, 4.51, snow);
    if (sail) {
      b.tube([0, 1.8, -0.33], [0, 14, -0.33], 0.09, iron, 6);
      b.tube([0, 2.24, -0.33], [0, 2.24, 4.97], 0.06, iron, 5);
      b.tri([0, 13.8, -0.41], [0, 2.36, -0.41], [0, 2, -5.6], snow);
      b.tri([0, 13.9, -0.23], [0, 8.84, -0.23], [0, 8.84, 2.05], color);
      b.quad([0, 8.84, -0.23], [0, 8.84, 2.05], [0, 7.44, 2.66], [0, 7.44, -0.23], snow);
      b.quad([0, 7.44, -0.23], [0, 7.44, 2.66], [0, 6.44, 3.12], [0, 6.44, -0.23], color);
      b.quad([0, 6.44, -0.23], [0, 6.44, 3.12], [0, 2.37, 4.96], [0, 2.37, -0.23], snow);
    } else {
      b.box(0, 2.12, 1.1, 1.83, 0.63, 2.22, snow);
      b.box(0, 2.5, 1.23, 1.7, 0.33, 1.86, iron);
      b.box(0, 2.77, 1.21, 2.31, 0.22, 2.56, snow);
      b.tube([0, 2.77, 1.34], [0, 4.73, 1.87], 0.09, iron);
    }
    const boat = b.add(scene, lit);
    boat.name = 'Offshore vessel';
    boat.position.set(x, -0.24, z);
    boat.scale.setScalar(scale);
    boat.rotation.y = rand() * 0.93 - 0.46;
    boats.push(boat);
    shade.shadow(x, z, 3 * scale, 7 * scale, 0.41, -0.215);
  }
  for (let i = 0; i < 10; i++)
    vessel(90 + rand() * 127, -318 + 72 * i, 1 + rand() * 0.92, [rose, aqua, gold][i % 3]!, i % 3 !== 1);
  vessel(91, 23, 2.4, 0x286799, false);
  vessel(-276, northShore - 84, 1.76, rose, true);
  vessel(-173, southShore + 73, 2.1, 0x286799, false);
  vessel(leftShore - 93, -92, 1.62, gold, true);
  for (const s of [-1, 1]) {
    vessel(108, 641 * s, 1.42, rose, true);
    vessel(169, 542 * s, 1.83, aqua, true);
    vessel(-1118, s * (southShore + 77), 1.73, 0x27596e, false);
  }
  shade.add(scene, soft);
  return (time: number) =>
    boats.forEach((boat, i) => {
      boat.position.y = -0.28 + 0.12 * sin(time * 1.37 + i);
      boat.rotation.z = sin(time * 0.91 + i * 7.9) * 0.043;
      boat.rotation.x = cos(time * 0.93 + i * 2.3) * 0.024;
    });
}

function gulls(scene: T.Scene, material: T.Material) {
  const shape = new Batch();
  for (const side of [-1, 1]) {
    const elbow = [0.63 * side, 0.27, 0],
      root = [0, 0, -0.26];
    shape.tri(root, elbow, [0, 0, 0.35], snow);
    shape.tri([0, 0, 0.35], elbow, [0.75 * side, 0.2, 0.32], 0xb9afc8);
    shape.tri(elbow, [0.75 * side, 0.2, 0.32], [1.13 * side, 0.23, 0.19], snow);
    shape.tri([1.13 * side, 0.23, 0.19], [0.75 * side, 0.2, 0.32], [1.44 * side, -0.04, 0.53], iron);
  }
  shape.tri([0, 0.04, -0.5], [0.19, 0, 0.61], [-0.19, 0, 0.61], 0x665264);
  const birds = new T.InstancedMesh(shape.geometry(), material, 13);
  birds.frustumCulled = false;
  scene.add(birds);
  const m = new T.Object3D();
  return (time: number) => {
    for (let i = 0; i < birds.count; i++) {
      const a = time * 0.097 + i * 0.23,
        x = i < 5 ? 41 : 74,
        z = i < 5 ? -39 : 160;
      m.position.set(x + cos(a) * 30, 22 + sin(a * 2 + i) * 2.75 + i * 0.61, z + sin(a) * 37);
      m.rotation.set(0.04 * sin(time * 2.1 + i), a + Math.PI, 0.3 * sin(a * 3.3 - i));
      m.scale.setScalar(0.54 + 0.053 * (i % 5));
      m.updateMatrix();
      birds.setMatrixAt(i, m.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
  };
}

export function buildCoast(scene: T.Scene) {
  let seed = 4561;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const common = { vertexColors: true, side: T.DoubleSide };
  const nightMix = { value: 0 };
  const materials = {
    lit: new T.MeshLambertMaterial(common),
    // Keep vertex colors, lighting and fog without sampling the weathering
    // texture three times per fragment on distant painted metal and wood.
    paint: new T.MeshLambertMaterial(common),
    neon: new T.MeshBasicMaterial(common),
    spill: nightLights(scene),
    soft: new T.MeshBasicMaterial({ ...common, transparent: true, depthWrite: false, forceSinglePass: true }),
  };
  // Weathered painted surfaces. The orientation follows the actual geometry
  // so piers, truss columns and lifeguard huts all retain a consistent scale.
  materials.lit.onBeforeCompile = (shader) => {
    shader.uniforms.coating = scene.userData.grain ?? {
      value: scene.userData.paving || scene.userData.skyPhoto || null,
    };
    shader.fragmentShader =
      'uniform sampler2D coating;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 wp=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
      vec3 wn=transformNormalByInverseViewMatrix(normal,viewMatrix);
      vec2 uv=vec2(wp.x-wp.z,wp.y+wp.z*abs(wn.y));
      float wear=texture2D(coating,uv*vec2(.051,.074)).r;
      float mineral=texture2D(coating,uv*vec2(.332,.104)).r;
      float salt=texture2D(coating,uv*vec2(.181,.016)).r;
      float exposure=clamp(.692+1.28*mineral+wear*1.22+salt*.78,.68,1.38);
      outgoingLight*=exposure*(.67+.33*smoothstep(.0,.69,wp.y));
      if(wp.x<41.8 && wp.y>3.48 && wp.y<4.63) {
        // A dark high band beneath the hut's eaves, bright skyline on glass.
        outgoingLight*=1.-.57*smoothstep(4.12,4.55,wp.y);
        if(diffuseColor.b>diffuseColor.r*2.7){
          vec3 r=reflect(normalize(wp-cameraPosition),wn);
          outgoingLight+=vec3(.196,.16,.117)*(.37+salt*1.6)*exp(-abs(r.y-.05)*6.);
        }
      }
      if(wp.x>41.8 && wp.x<82.3 && abs(wp.z+40.)<13.64 && wp.y>1.77 && wp.y<1.84 && wn.y>.72){
        vec2 local=wp.xz*vec2(.29,3.);
        vec2 plank=vec2(local.x+floor(local.y)*.434,local.y);
        vec2 margin=abs(fract(plank)-.5);
        float seams=1.-smoothstep(.47,.497,max(margin.x,margin.y));
        float bolts=1.-smoothstep(.003,.006,length((margin-vec2(.476,.241))*vec2(1.,.097)));
        float timber=texture2D(coating,wp.xz*vec2(.012,.33)).r;
        float variation=fract(123.45*sin(dot(floor(plank),vec2(34.1,71.1))));
        outgoingLight*=.6+variation*.104+seams*.12+timber*1.64-.37*bolts;
      }
      #include <opaque_fragment>
    `,
      );
  };
  const colliders: Obstacle[] = [];
  const tide = shore(scene, rand, nightMix);
  const rotate = skywheel(scene, materials, colliders);
  const shelters: T.Mesh[] = [],
    grasses: T.Mesh[] = [];
  const beachStrips = beach(scene, shelters, materials, colliders, rand);
  seaOats(scene, materials.lit, materials.soft, grasses);
  materials.spill.finish();
  const ridges = islands(scene, rand, nightMix);
  const shoreRocks = rocks(scene, materials, rand);

  const bob = fleet(scene, materials, rand);
  const glide = gulls(scene, materials.lit);
  const update = (_dt: number, time: number, night = 0, view?: StreetView) => {
    nightMix.value = night;
    materials.spill.update(night);
    materials.neon.color.setScalar(1 + 0.35 * night);
    tide(time, view);
    ridges(view);
    shoreRocks(view);
    for (let i = 0; i < shelters.length; i++) {
      const m = shelters[i]!;
      if (!view || view.frustum.intersectsObject(m)) beachStrips[i]!(view);
    }
    for (const group of [grasses, shelters])
      for (const item of group) {
        if (!view) {
          item.visible = true;
          continue;
        }
        if (!item.geometry.boundingSphere) item.geometry.computeBoundingSphere();
        const bounds = item.geometry.boundingSphere!;
        const limit = group === grasses ? 105 : 380;
        item.visible = view.eye.distanceToSquared(bounds.center) < (limit * view.scale + bounds.radius) ** 2;
      }
    rotate(time, view);
    bob(time);
    glide(time);
  };
  update(0, 0);
  return { update, colliders };
}
