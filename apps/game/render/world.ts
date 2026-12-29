import { streetInstances, type StreetView } from './streetView.ts';
import type { signal as trafficSignal } from '../gameplay/life.ts';
import type { Obstacle, Point } from '../../../modules/simulation/sim.ts';
type SignalHead = [number, number, boolean, number, number, number];
import * as T from 'three';
import { cityBounds } from '../../../modules/simulation/sim.ts';
import { t, locale, onLocaleChange } from '../ui/locale.ts';
const { west, east, north, south, verge } = cityBounds;
const cityWidth = east - west,
  cityDepth = south - north;
const blocksX = cityWidth / 90,
  blocksZ = cityDepth / 90;
const centralX = (west + east) * 0.5,
  centralZ = (north + south) * 0.5;
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const PI = Math.PI,
  tau = 2 * PI;
const sunDir = new T.Vector3(0.292, 0.162, -0.956).normalize();
export function trackSun(sun: T.DirectionalLight) {
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { near: 1, far: 305, left: -63, right: 63, top: 63, bottom: -63 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.028;
  sun.shadow.radius = 2;
  // Snap in the orthographic light plane. A step on the street grid
  // alone shifts static edges by a fraction of a shadow texel.
  const offset = new T.Vector3(36, 33, -117);
  const right = new T.Vector3().crossVectors(sun.shadow.camera.up, offset).normalize();
  const up = new T.Vector3().crossVectors(offset, right).normalize();
  const camera = sun.shadow.camera;
  const texel = (camera.right - camera.left) / sun.shadow.mapSize.x;
  const snap = (v: number) => Math.round(v / texel) * texel - v;
  let sx: number, sz: number;
  return (cameraX: number, cameraZ: number) => {
    const x = Math.round(cameraX / 3) * 3,
      z = Math.round(cameraZ / 3) * 3;
    if (x !== sx || z !== sz) {
      sx = x;
      sz = z;
      const target = sun.target.position.set(x, 0, z);
      target.addScaledVector(right, snap(target.dot(right)));
      target.addScaledVector(up, snap(target.dot(up)));
      sun.position.copy(target).add(offset);
    }
  };
}

export function horizon(scene: T.Scene, renderer: T.WebGLRenderer) {
  const skyPhoto = scene.userData.skyPhoto;
  // A small noise field lets the high cloud cover move without sliding
  // the photographic horizon, sun or the environment used for reflections.
  const random = rng(126),
    cloud = new Uint8Array(128 * 128);
  for (let i = 0; i < cloud.length; i++) cloud[i] = random() * 255;
  const cloudMap = new T.DataTexture(cloud, 128, 128, T.RedFormat);
  cloudMap.magFilter = T.LinearFilter;
  cloudMap.minFilter = T.LinearMipmapLinearFilter;
  cloudMap.wrapS = cloudMap.wrapT = T.RepeatWrapping;
  cloudMap.generateMipmaps = cloudMap.needsUpdate = true;
  const sky = new T.Mesh(
    new T.SphereGeometry(1450, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        weather: { value: 0 },
        clouds: { value: cloudMap },
        sun: { value: sunDir },
        skyPhoto: { value: skyPhoto },
        time: { value: 0 },
        night: { value: 0 },
      },
      vertexShader:
        'varying vec3 pos; void main(){pos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}',
      fragmentShader: `
        varying vec3 pos;uniform sampler2D skyPhoto,clouds;uniform vec3 sun;uniform float time,night,weather;
        float random(vec2 c){return fract(sin(dot(c,vec2(12.9898,77.233)))*47358.6);}
        void main(){
          vec3 d=normalize(pos);
          float elev=asin(clamp(d.y,-1.,1.));
          float azi=atan(d.x,-d.z)-.296;
          float v=.5+min(.499,max(elev-.063*exp(-max(elev,0.)*2.),.0)*.39);
          vec2 uv=vec2(fract(.600+azi/6.28318),v);
          vec3 plate=texture2D(skyPhoto,uv).rgb;
          float air=exp(-abs(elev)*5.);
          float distSun=distance(d,normalize(vec3(.292,.103,-.956)));
          // Two sheared cloud decks. The horizon remains fixed to the photo,
          // while wind and a thin, side-lit band resolve around the sun.
          vec3 c=plate*vec3(.935,.957,1.041);
          c*=1.-.21*exp(-distSun*2.15);
          vec2 high=d.xz/(.096+max(0.,d.y))*vec2(.015,.029)+vec2(.00017,.00004)*time;
          float coarse=texture2D(clouds,high*.746).r;
          vec2 flow=high+vec2(.017,.009)*coarse;
          float cirrus=coarse*.36+texture2D(clouds,flow*1.63).r*.312;
          cirrus+=texture2D(clouds,flow*3.94).r*.185+texture2D(clouds,flow*10.43).r*.095;
          cirrus+=.048*texture2D(clouds,flow*26.64).r;
          float fade=smoothstep(.02,.14,d.y);
          float vapor=smoothstep(.41,.685,cirrus)*fade;
          float silver=smoothstep(.43,.536,cirrus)*(1.-smoothstep(.536,.601,cirrus))*fade;
          vec3 rainShadow=c*vec3(.29,.325,.405)+vec3(.195,.079,.033)*air;
          c=mix(c,rainShadow,vapor*.83);
          c+=vec3(.157,.077,.026)*silver*(.29+.71*air);
          c+=vec3(.397,.196,.085)*air*(.33+exp(-distSun*1.81))*(1.-.63*vapor);
          c+=vec3(1.,.56,.22)*(.00152/(.00115+distSun*distSun)+.43*exp(-distSun*14.))*(1.-.39*vapor);
          c=mix(c,vec3(2.8,2.6,1.92),1.-smoothstep(.016,.019,distSun));
          float luminance=dot(plate,vec3(.27,.59,.14));
          c=mix(c,vec3(.49,.536,.58)*(.21+.92*luminance),weather*.89);
          c*=1.-vapor*weather*.41;
          vec2 star=vec2(azi*230.,elev*230.);
          float pulse=(.82+.18*sin(time*1.74+floor(star.x)))*step(.993,random(floor(star)))*smoothstep(.05,.42,d.y)*(1.-smoothstep(.0,.2,length(fract(star)-.5)));
          vec3 moon=vec3(.004,.012,.027)+plate*vec3(.031,.049,.087)+vec3(.045,.043,.036)*air;
          moon*=1.-.45*vapor;
          moon+=vec3(.48,.7,1.)*((1.-vapor)*pulse+.00014/(.0008+distSun*distSun)+.84*(1.-smoothstep(.013,.014,distSun)))*(1.-weather*.95);
          gl_FragColor=vec4(mix(c,moon,night),1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  // The panoramic plate drives both the sky and specular environment. Add a
  // ground hemisphere and the skyline for bodywork below the horizon.
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(skyPhoto.image, 0, 0, 1536, 768);
  const gradient = ctx.createLinearGradient(0, 384, 0, 768);
  gradient.addColorStop(0, '#968371');
  gradient.addColorStop(1, '#30333c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 384, 1536, 384);
  const rand = rng(463);
  for (let j = 0; j < 130; j++) {
    const x = rand() * 1536;
    if (x > 690 && x < 1080) continue;
    const w = rand() * 51 + 6,
      y = 385 - rand() ** 2 * 165;
    ctx.fillStyle = ['#33333b', '#554e44', '#77665a', '#3f5255'][j % 4]!;
    ctx.fillRect(x, y, w, 397 - y);
    ctx.fillStyle = '#dadeda';
    for (let y2 = y + 4; y2 < 380; y2 += 6) ctx.fillRect(x + 1, y2, w - 2, rand() * 2.5);
  }
  const e = new T.CanvasTexture(canvas);
  e.mapping = T.EquirectangularReflectionMapping;
  e.colorSpace = T.SRGBColorSpace;
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(e).texture;
  pmrem.dispose();
  e.dispose();
  scene.fog = new T.FogExp2(0xe6d3bf, 0.00275);
  const sun = new T.DirectionalLight(0xffd2a1, 2.18);
  const follow = trackSun(sun);
  const dome = new T.HemisphereLight(0xfff2ff, 0xe5afc7, 1.6);
  scene.add(dome, sun, sun.target);
  const c = new T.Color();
  scene.userData.aerial = null;
  return (cam: T.Camera, t: number, night = 0, rain = 0, compact = false) => {
    // The sky writes no depth and lies at the far plane. Shade only the
    // samples still visible after opaque land and water on a slow renderer.
    sky.renderOrder = compact ? 3 : -10;
    sky.material.uniforms.weather!.value = rain;
    {
      const aboveRoad = clamp((cam.position.y - 32) / 158, 0, 1);
      scene.userData.aerial = aboveRoad > 0 ? cam.position : null;
      scene.userData.viewer = cam.position;
      sky.material.uniforms.night!.value = night;
      scene.fog!.color.set(0xeacba7).lerp(c.set(0x93a5b2), rain).lerp(c.set(0x344058), night);
      (scene.fog as T.FogExp2).density = (0.00256 + 0.00144 * night + 0.0021 * rain) * (1 - 0.35 * aboveRoad);
      scene.environmentIntensity = 1.02 - 0.69 * night;
      sun.color.set(0xffd59e).lerp(c.set(0xcddbe6), rain).lerp(c.set(0xa9c5ed), night);
      sun.intensity = (3.14 - 2.2 * night) * (1 - rain * 0.73);
      dome.color.set(0xc6daf6).lerp(c.set(0x95b5eb), night);
      dome.groundColor.set(0xc9b294).lerp(c.set(0x73585b), night);
      // Lambert and Phong receive diffuse sky light from scene.environment
      // since the renderer upgrade. Keep only the remaining fill here.
      dome.intensity = 0.72 - 0.32 * night;
      scene.userData.night.value = night;
    }
    sky.position.copy(cam.position);
    sky.material.uniforms.time!.value = t;
    follow(cam.position.x, cam.position.z);
  };
}
const unit = new T.BoxGeometry(1, 1, 1);
function batches(scene: T.Scene) {
  const dummy = new T.Object3D(),
    sets = new Map<T.Material, Map<T.BufferGeometry, [T.Matrix4, T.Color][]>>();
  const base = new T.MeshLambertMaterial();
  function add(
    geo: T.BufferGeometry,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ry = 0,
    rz = 0,
    rx = 0,
    mat: T.Material = base,
  ) {
    if (!sets.has(mat)) sets.set(mat, new Map());
    const groups = sets.get(mat)!;
    if (!groups.has(geo)) groups.set(geo, []);
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(rx, ry, rz, 'YXZ');
    dummy.updateMatrix();
    groups.get(geo)!.push([dummy.matrix.clone(), new T.Color(c)]);
  }
  function flush(bulbs: T.Material, lamps: SignalHead[]) {
    const signals = [];
    const groupsByShape: { geo: T.BufferGeometry; sources: T.InstancedMesh[] }[] = [];
    for (const [mat, groups] of sets)
      for (const [geo, items] of groups) {
        // A city-wide bounding sphere made all 32,940 road markings and
        // every traffic light visible from any street. Cull by block group.
        const span = geo.attributes.position!.count > 140 ? 140 : 270;
        const sectors = new Map<string, number[]>();
        for (let i = 0; i < items.length; i++) {
          const m = items[i]![0].elements;
          const key = Math.floor(m[12] / span) + ',' + Math.floor(m[14] / span);
          if (!sectors.has(key)) sectors.set(key, []);
          sectors.get(key)!.push(i);
        }
        const sources: T.InstancedMesh[] = [];
        groupsByShape.push({ geo, sources });
        for (const group of sectors.values()) {
          const mesh = new T.InstancedMesh(geo, mat, group.length);
          group.forEach((index, i) => {
            const [m, c] = items[index]!;
            mesh.setMatrixAt(i, m);
            mesh.setColorAt(i, c);
          });
          // The three bulbs share X/Z, so they always land in one batch.
          if (mat === bulbs)
            signals.push({
              mesh,
              fixtures: group.filter((_, i) => i % 3 === 0).map((index) => lamps[index / 3]!),
            });
          mesh.receiveShadow = true;
          mesh.castShadow = mat === base;
          scene.add(mesh);
          sources.push(mesh);
        }
      }
    return { signals, groupsByShape };
  }
  return { add, flush };
}
function surface(sidewalk = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!,
    rand = rng(sidewalk ? 3 : 55);
  const a = ctx.createImageData(1024, 1024);
  for (let i = 0; i < a.data.length; i += 4) {
    const n = rand(),
      v = sidewalk ? 148 + n * 35 : 65 + n * 19 + (n > 0.98 ? 28 : n < 0.07 ? -14 : 0);
    a.data.set([v, v, v, 255], i);
  }
  ctx.putImageData(a, 0, 0);
  for (let i = 0; i < 4400; i++) {
    let x = rand() * 1024,
      y = rand() * 1024;
    ctx.fillStyle = 'rgba(25,20,30,' + rand() * 0.1 + ')';
    ctx.fillRect(x, y, rand() * 5, rand() * 11);
  }
  if (sidewalk) {
    for (let i = 0; i < 64; i++) {
      const x = (i % 8) * 128,
        y = Math.floor(i / 8) * 128;
      ctx.fillStyle = 'rgba(69,62,57,' + rand() * 0.2 + ')';
      ctx.fillRect(x, y, 128, 128);
      ctx.fillStyle = 'rgba(251,250,230,.2)';
      ctx.fillRect(x + 2, y + 2, 126, 2);
      ctx.fillRect(x + 2, y + 2, 2, 126);
    }
    for (let x = 0; x < 1024; x += 128) {
      ctx.fillStyle = '#665f58';
      ctx.fillRect(x, 0, 2, 1024);
      ctx.fillRect(0, x, 1024, 2);
    }
  } else {
    for (let i = 0; i < 40; i++) {
      let x = rand() * 1024,
        y = rand() * 1024;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let j = 0; j < 14; j++) ctx.lineTo((x += rand() * 13 - 5), (y += rand() * 14 - 6));
      ctx.lineWidth = rand() * 2;
      ctx.strokeStyle = '#201b293d';
      ctx.stroke();
    }
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}
// Close fronds fold along the central rib. The high-resolution leaflet
// mask gives both the silhouette and the projected shadow their fine edges.
function frondMaterial(scene: T.Scene) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const a = c.getContext('2d')!,
    rand = rng(98);
  const stem = a.createLinearGradient(0, 0, 1024, 0);
  stem.addColorStop(0, '#9c7b42');
  stem.addColorStop(0.3, '#c0bb70');
  stem.addColorStop(1, '#6a7733');
  a.fillStyle = stem;
  a.beginPath();
  a.moveTo(0, 119);
  a.lineTo(1024, 128);
  a.lineTo(0, 137);
  a.fill();
  for (const s of [-1, 1]) {
    for (let j = 0; j < 41; j++) {
      const t = j / 41,
        x = t * 966 + 23;
      const width = Math.sin(Math.PI * (0.071 + 0.925 * t)) ** 0.74;
      const reach = (0.58 + 0.42 * rand()) * 125 * width;
      const run = (1 - t) * (0.71 + 0.28 * rand()) * 154 + 26;
      const y = 128 + reach * s;
      const end = x + run;
      a.beginPath();
      a.moveTo(x, 128);
      a.quadraticCurveTo(x + run * 0.24, 128 + reach * s * 0.92, end, y);
      a.quadraticCurveTo(x + run * 0.38, 128 + reach * s * 0.76, x + 21 + rand() * 6, 128);
      const g = a.createLinearGradient(x, 128, end, y);
      const tones = ['#a5b764', '#b3bd6f', '#687c40', '#8a9e48', '#c7c578', '#899f54'];
      g.addColorStop(0, '#596526');
      g.addColorStop(0.65, tones[Math.floor(rand() * 6)]!);
      g.addColorStop(1, rand() < 0.15 ? '#b99346' : '#a6ae63');
      a.fillStyle = g;
      a.fill();
      a.beginPath();
      a.moveTo(x + 6, 128);
      a.quadraticCurveTo(x + run * 0.38, 128 + reach * s * 0.8, end, y);
      a.strokeStyle = '#e2dc8466';
      a.lineWidth = 1.27;
      a.stroke();
    }
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new T.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.46, side: T.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.palmTime = scene.userData.surface.time;
    shader.uniforms.nightPalm = scene.userData.night || { value: 0 };
    shader.vertexShader =
      'uniform float palmTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float wind=sin(.139*instanceMatrix[3].z+.119*instanceMatrix[3].x+1.8*palmTime+position.x*.72);
      transformed.x+=.092*wind*uv.x*uv.x;
      transformed.y+=.13*wind*uv.x*uv.x;
    `,
      );
    shader.fragmentShader =
      'uniform float nightPalm;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      // Warm backlight scatters through leaf tips, especially when sighting
      // nearly into the sunset. The crown centre stays in self-shadow.
      vec3 eye=transformDirectionByInverseViewMatrix(normalize(vViewPosition),viewMatrix);
      float edge=smoothstep(.08,.41,abs(vMapUv.y-.5));
      float lit=pow(max(.0,dot(-eye,normalize(vec3(.292,.162,-.956)))),4.);
      outgoingLight*=.61+.52*smoothstep(.04,.48,vMapUv.x);
      outgoingLight+=diffuseColor.rgb*vec3(.35,.38,.061)*(.24+lit*(.55+edge))*(1.-.95*nightPalm);
      #include <opaque_fragment>
    `,
      );
  };
  return mat;
}
function palmCrown(seed: number, n = 11, folded = true) {
  // At the horizon retain the same twenty wind-driven fronds and UVs.
  // The central crease is smaller than a pixel. Span the two edges instead.
  const sides = folded ? [-1, 0, 1] : [-1, 1];
  const stride = sides.length;
  const rand = rng(seed);
  const positions = [],
    colors = [],
    uv = [],
    indices = [];
  const count = 20;
  for (let i = 0; i < count; i++) {
    const a = 2.39996 * i + rand() * 0.2,
      age = i / (count - 1);
    const r = 3.11 + rand() * 1.18,
      tilt = 1.56 - age * 1.63 + rand() * 0.16;
    const bearing = 0.58 + 0.47 * Math.sin(age * 2.24);
    const fold = 0.28 + rand() * 0.37,
      curl = (rand() - 0.5) * 1.26;
    const color = new T.Color(age > 0.9 ? 0xb29666 : age < 0.28 ? 0xe8f28d : 0x91bd80);
    const base = positions.length / 3;
    for (let j = 0; j <= n; j++) {
      const t = j / n,
        d = r * bearing * t,
        twist = t * t * curl;
      for (const side of sides) {
        const u = side * (0.38 + 0.26 * t);
        const along = u * Math.sin(twist) + curl * t * t;
        const y = r * (tilt * t - 0.94 * t * t) - Math.abs(u) * fold + u * twist - 0.23 * age;
        positions.push(
          Math.sin(a) * d + Math.cos(a) * (u + along),
          y,
          Math.cos(a) * d - Math.sin(a) * (u + along),
        );
        const brightness = 0.49 + 0.58 * t - 0.13 * side;
        colors.push(color.r * brightness, color.g * brightness, color.b * brightness);
        uv.push(t, (side + 1) * 0.5);
      }
      if (j)
        for (let side = 0; side < stride - 1; side++) {
          const p = base + (j - 1) * stride + side;
          indices.push(p, p + stride, p + 1, p + stride, p + stride + 1, p + 1);
        }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
function barkMaterial() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1024;
  const a = c.getContext('2d')!,
    rand = rng(97);
  const patina = a.createLinearGradient(0, 0, 0, 1024);
  for (const [i, col] of ['#725331', '#aa8c6a', '#a48462', '#9b8369', '#6a5a49'].entries())
    patina.addColorStop(i * 0.25, col);
  a.fillStyle = patina;
  a.fillRect(0, 0, 256, 1024);
  for (let y = 0; y < 1030; y += 11 + rand() * 14) {
    const phase = rand() * tau;
    const height = y < 191 ? 5 : 2;
    for (let x = 0; x < 256; x++) {
      const v = y + 2 * Math.sin(x * 0.073 + phase) + 1.4 * Math.cos(x * 0.11) + rand() * 1.67;
      a.fillStyle = '#432e216f';
      a.fillRect(x, v, 1, height);
      a.fillStyle = '#e1c7a45c';
      a.fillRect(x, v + height, 1, height * 0.6);
    }
  }
  for (let j = 0; j < 14500; j++) {
    a.fillStyle = j % 2 ? '#261d181c' : '#e2d4b629';
    a.fillRect(rand() * 256, rand() * 1024, 0.7 + rand() * 1.72, 1 + rand() * 3.8);
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return new T.MeshLambertMaterial({ map });
}
function palmTrunk(sides = 10, steps = 20) {
  const pos = [],
    uv = [],
    indices = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      x = 0.44 * t + 0.95 * t * t;
    let r = 0.209 - 0.084 * t + 0.011 * Math.sin(i * 1.7);
    if (i === 0) r = 0.318;
    if (t > 0.85) r += 0.119 * Math.sin((t * 20 - 17) * 0.9);
    for (let j = 0; j <= sides; j++) {
      const a = (j * tau) / sides;
      pos.push(x + Math.sin(a) * r, t * 10.13, Math.cos(a) * r);
      uv.push(j / sides, t);
      if (i && j) {
        const p = i * (sides + 1) + j;
        indices.push(p - sides - 2, p - sides - 1, p - 1, p - 1, p - sides - 1, p);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
// Blade signs on the signal poles are indexed by intersection. Both
// approaches see the same cross street, and the whole grid is a single draw.
function streetBlades(scene: T.Scene, lamps: SignalHead[]) {
  const cross = [
    '海角路',
    '风能街',
    '北岬路',
    '潮汐街',
    '远帆街',
    '银沙西路',
    '月桂街',
    '环湾路',
    '日落大道',
    '风帆街',
    '珊瑚路',
    '港南路',
    '海燕街',
    '棕榈路',
    '白帆街',
    '流金沙路',
    '南湾大道',
  ];
  const avenues = [
    '海岸大道',
    '星光大道',
    '彩虹街',
    '电台路',
    '鹈鹕街',
    '老城西街',
    '长风大道',
    '西桥大道',
    '河畔大道',
    '货港路',
    '船坞街',
    '北堤路',
    '海峡路',
    '滨河东路',
    '飞云大道',
    '赤岩路',
    '云港大道',
    '航站路',
    '西湾大道',
  ];
  const atlas = document.createElement('canvas');
  atlas.width = 1024;
  const rows = Math.ceil((cross.length + avenues.length) / 4);
  atlas.height = rows * 128;
  const a = atlas.getContext('2d')!;
  a.textAlign = 'center';
  a.textBaseline = 'middle';
  const map = new T.CanvasTexture(atlas);
  // Repaint a single shared atlas without replacing any street geometry.
  function paintSigns() {
    const font = locale() === 'en' ? 'bold 38px Arial, sans-serif' : 'bold 54px PingFang SC,sans-serif';
    [...cross, ...avenues].forEach((name, id) => {
      const x = (id % 4) * 256,
        y = Math.floor(id / 4) * 128;
      a.fillStyle = '#0a3038';
      a.fillRect(x, y, 256, 128);
      a.fillStyle = '#e8f0da';
      a.fillRect(x + 4, y + 5, 248, 118);
      a.fillStyle = id < cross.length ? '#005a55' : '#155573';
      a.fillRect(x + 7, y + 10, 242, 108);
      a.fillStyle = '#f6f1de';
      a.font = font;
      a.fillText(t(name), x + 128, y + 49, 197);
      a.font = 'bold 28px Arial';
      a.fillText(
        (id < cross.length ? 'STREET ' : 'AVENUE ') +
          String((id < cross.length ? id : id - cross.length) + 1).padStart(2, '0'),
        x + 128,
        y + 93,
      );
      for (const dx of [19, 237]) a.fillRect(x + dx, y + 61, 4, 7);
    });
    map.needsUpdate = true;
  }
  paintSigns();
  map.addEventListener('dispose', onLocaleChange(paintSigns));
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new T.MeshLambertMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.19,
  });
  const pos = [],
    uv = [],
    index = [];
  for (const [cx, cz, across, x, z, side] of lamps) {
    const id = across ? cross.length + Math.round((east - cx) / 90) : Math.round((cz - north) / 90);
    const offset = pos.length / 3;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const w = side * (2.61 - 2.46 * u!),
        d = -side * 0.108;
      pos.push(x + (across ? -d : w), 4.767 + v! * 0.602, z + (across ? w : d));
      uv.push(((id % 4) + 0.008 + 0.984 * u!) * 0.25, 1 - (Math.floor(id / 4) + 0.984 - 0.967 * v!) / rows);
    }
    index.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const signs = new T.Mesh(g, mat);
  signs.receiveShadow = true;
  scene.add(signs);
}

export function streets(scene: T.Scene) {
  const original = rng(395),
    outer = rng(3395),
    { add, flush } = batches(scene);
  let rand = original;
  const concrete = surface(true),
    asphalt: T.Texture = scene.userData.paving || surface();
  asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping;
  asphalt.anisotropy = 12;
  asphalt.repeat.set((cityWidth + 28) / 7, (cityDepth + 28) / 7);
  const roadMat = new T.MeshPhongMaterial({
    map: asphalt,
    color: 0xa4a5ad,
    specular: 0x454953,
    shininess: 28,
    bumpMap: asphalt,
    bumpScale: 0.006,
  });
  // The same grain appears on asphalt, lane paint, façades and the coast.
  // Switch all bindings together, including already compiled programs.
  // Keep the second sampling state lazy and share the original image.
  const grain = (scene.userData.grain = { value: asphalt });
  let compactAsphalt: T.Texture | undefined;
  scene.userData.roadFilter = (compact: boolean) => {
    if (compact && !compactAsphalt) {
      compactAsphalt = asphalt.clone();
      compactAsphalt.anisotropy = 1;
    }
    grain.value = compact && compactAsphalt ? compactAsphalt : asphalt;
    roadMat.map = roadMat.bumpMap = grain.value;
  };
  scene.userData.night = { value: 0 };
  const surf = (scene.userData.surface = {
    mirrorMatrix: { value: new T.Matrix4() },
    tailLamps: { value: [new T.Vector4(0, 0, 0, 0), new T.Vector4(0, 0, 0, 0)] },
    mirrorMap: { value: null },
    wet: { value: 0 },
    reflectionStrength: { value: 0 },
    time: { value: 0 },
    rain: { value: 0 },
  });
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.night = scene.userData.night;
    Object.assign(shader.uniforms, surf);
    shader.fragmentShader =
      `uniform float night,wet,reflectionStrength,time,rain;uniform mat4 mirrorMatrix;
      uniform sampler2D mirrorMap;
      uniform vec4 tailLamps[2];
      // The low-resolution mirror clips the bright lamp cores. Reconstruct
      // their narrow specular lobes on the road from the reflected eye ray.
      float lampGlint(vec4 lamp,vec3 point,vec3 ray,vec2 rear,float pools){
        vec3 toLamp=lamp.xyz-point;
        float d2=dot(toLamp,toLamp);
        float inv=inversesqrt(max(.01,d2));
        float alignment=max(0.,dot(ray,toLamp)*inv);
        float facing=max(0.,-dot(toLamp.xz,rear)*inv);
        return lamp.w*facing*pow(alignment,22.+42.*pools)/(1.+.48*d2);
      }
      float grit(vec2 p){return fract(sin(dot(p,vec2(23.821,53.06)))*12742.1);}
      float fb(vec2 p){
        vec2 g=floor(p),b=fract(p);b=b*b*(3.-2.*b);
        return mix(mix(grit(g),grit(g+vec2(1.,0.)),b.x),mix(grit(g+vec2(0.,1.)),grit(g+vec2(1.)),b.x),b.y);
      }
      ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 dir=normalize((vec4(-vViewPosition,0.) * viewMatrix).xyz);
      float f=pow(max(0.,dot(normalize(vec3(dir.x,0.,dir.z)),normalize(vec3(.292,0.,-.956)))),16.);
      float v=pow(1.-clamp(abs(dir.y),0.,1.),5.);
      float grain=sampledDiffuseColor.r;
      outgoingLight+=mix(vec3(1.,.47,.216),vec3(.10,.15,.33),night)*v*(.017+.3*f)*(.25+grain*5.6);
      vec3 worldP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
      vec2 asphaltP=worldP.xz;
      vec2 lane=abs(mod(asphaltP+45.,90.)-45.);
      float u=min(lane.x,lane.y);
      float wheel=abs(abs(mod(u,4.47)-2.235)-.87);
      float stains=fb(asphaltP*.39)+fb(asphaltP*1.47)*.22;
      float rubber=(1.-smoothstep(.07,.34,wheel))*smoothstep(9.,12.,max(lane.x,lane.y));
      // Grime, sealant patches and cast-iron access covers follow each road.
      vec2 nearLane=lane.x<lane.y ? asphaltP : asphaltP.yx;
      vec2 offset=mod(nearLane+vec2(41.65,21.),vec2(90.,45.))-vec2(45.,22.5);
      float iron=length(offset);
      float close=1.-smoothstep(28.,70.,length(cameraPosition-worldP));
      float edge=smoothstep(7.7,8.9,u);
      outgoingLight*=.82+stains*.28-rubber*.19-edge*.16;
      if(close>0. && u>8.47){
        float gutter=1.-smoothstep(.0,.015,abs(u-8.69));
        outgoingLight*=1.-gutter*.39;
        if(u>8.69)outgoingLight=mix(outgoingLight,outgoingLight*1.42+vec3(.012,.011,.008),close);
        float grate=abs(mod(nearLane.y+9.,30.)-15.);
        if(grate<.51 && u>8.644 && max(lane.x,lane.y)>11.){
          float bars=step(.49,fract(grate*15.))*step(.034,abs(u-8.823));
          vec3 ironTone=outgoingLight*mix(.64,.22,bars);
          if(grate>.476||u<8.683||u>8.95)ironTone=outgoingLight*.73;
          outgoingLight=mix(outgoingLight,ironTone,close);
        }
      }
      if(iron<.388 && close>0.){
        vec2 diamonds=abs(fract(vec2(offset.x+offset.y,offset.x-offset.y)*12.)-.5);
        float ring=step(.31,iron)+step(.348,iron)-step(.354,iron);
        float filterWidth=smoothstep(.008,.03,fwidth(iron));
        float hatch=mix(step(.38,max(diamonds.x,diamonds.y)),.40,filterWidth);
        vec3 cover=outgoingLight*(.43+.24*hatch+.36*ring)+vec3(.006,.003,.0);
        outgoingLight=mix(outgoingLight,cover,close*(1.-smoothstep(.37,.388,iron)));
      }
      if(night>0.){
        vec2 grid=mod(worldP.xz+45.,90.)-45.;
        vec2 lights=vec2(7.48*sign(grid.x),-31.*sign(grid.x));
        float cone=max(0.,1.-distance(lights,grid)/11.);
        vec3 neon=grid.x>0.?vec3(.98,.331,.123):vec3(.564,.27,.935);
        outgoingLight+=(neon*cone*cone*.19+vec3(.235,.1,.262)*.039)*night;
      }
      if(wet>0.001){
        float pools=smoothstep(.40,.87,stains+fb(asphaltP*4.8)*.12-.09*rubber);
        float wetness=wet*(.3+.7*pools);
        outgoingLight*=1.-wetness*.51;
        if(reflectionStrength>.5){
          vec4 plane=mirrorMatrix*vec4(worldP,1.);
          vec2 st=.5+.5*plane.xy/plane.w;
          float breakup=(grain-.085)*.11+(fb(asphaltP*18.)-.5)*.0037;
          float ripples=0.;
          if(rain>.001 && close>0.){
            // Stagger impacts in world space and fade rings before they
            // reach the next cell. Distant puddles retain the broad reflection.
            vec2 cell=asphaltP*2.65;
            float seed=grit(floor(cell));
            float age=fract(time*1.43+seed);
            vec2 center=.38+.24*vec2(seed,fract(seed*19.));
            float radius=length(fract(cell)-center);
            float wave=radius-.32*age;
            ripples=sin(68.*wave)*max(0.,1.-abs(wave)*13.)*(1.-age)*rain*close*.004;
          }
          st+=vec2(breakup*.45,breakup*1.4+ripples)*(1.-pools*.42);
          vec2 blur=vec2(.0006,.0065)*(1.25-pools);
          vec3 reflection=texture2D(mirrorMap,st).rgb*.48;
          reflection+=.26*(texture2D(mirrorMap,st+blur).rgb+texture2D(mirrorMap,st-blur).rgb);
          float viewF=.077+.71*pow(1.-clamp(abs(dir.y),0.,1.),3.);
          outgoingLight=mix(outgoingLight,reflection,wetness*viewF*.83);
          vec2 delta=asphaltP-tailLamps[0].xz;
          if(tailLamps[0].w>0. && dot(delta,delta)<64.){
            vec2 axle=normalize(tailLamps[1].xz-tailLamps[0].xz);
            vec2 rear=vec2(-axle.y,axle.x);
            vec3 ray=normalize(vec3(dir.x,-dir.y+breakup*3.,dir.z));
            float glints=lampGlint(tailLamps[0],worldP,ray,rear,pools)
                        +lampGlint(tailLamps[1],worldP,ray,rear,pools);
            outgoingLight+=vec3(1.,.018,.009)*glints*wetness*(.42+night)*(0.45+5.*grain);
          }
        }
      }
      // Raised centreline reflectors and intermittent pairs at the drive lanes.
      if(close>0. && max(lane.x,lane.y)>15.){
        float stud=abs(mod(nearLane.y,9.)-4.5);
        if(stud<.078 && (u<.066||abs(u-4.45)<.07)){
          vec3 lens=u<.066?vec3(.94,.43,.024):vec3(.88,.82,.59);
          outgoingLight=mix(outgoingLight,lens*(.32+.78*step(.028,stud)+night*.5),close);
        }
      }
      #include <opaque_fragment>`,
    );
  };
  const road = new T.Mesh(new T.PlaneGeometry(cityWidth + 28, cityDepth + 28), roadMat);
  scene.userData.road = road;
  road.position.set(centralX, 0, centralZ);
  road.rotation.x = -PI / 2;
  road.receiveShadow = true;
  scene.add(road);
  const marks = new T.MeshLambertMaterial();
  marks.onBeforeCompile = (s) => {
    s.uniforms.weathering = grain;
    s.fragmentShader =
      'uniform sampler2D weathering;\n' +
      s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec2 coord=(cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz).xz;
      float speck=texture2D(weathering,coord*.137).r;
      outgoingLight*=.46+.37*smoothstep(.027,.125,speck)+.13*smoothstep(.06,.16,texture2D(weathering,coord*.32).r);
      #include <opaque_fragment>
    `,
      );
  };
  const glow = new T.MeshBasicMaterial(),
    post = new T.CylinderGeometry(0.73, 1, 1, 9);
  const leafMat = frondMaterial(scene),
    bark = barkMaterial();
  const crown = palmCrown(34),
    trunk = palmTrunk();
  const tile = new T.MeshLambertMaterial({ map: concrete });
  tile.onBeforeCompile = (s) => {
    s.uniforms.asphalt = grain;
    s.uniforms.wet = surf.wet;
    s.fragmentShader =
      'uniform sampler2D asphalt; uniform float wet;\n' +
      s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 wp=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
      vec2 lane=abs(mod(wp.xz+45.,90.)-45.);
      float distanceToCurb=min(lane.x,lane.y)-9.;
      float along=max(lane.x,lane.y);
      float dust=texture2D(asphalt,wp.xz*vec2(.027,.093)).g;
      float speck=texture2D(asphalt,wp.xz*.211).g;
      float close=1.-smoothstep(22.,74.,length(vViewPosition));
      float seam=abs(fract(along*.628)-.5);
      outgoingLight*=.869+.72*dust+.58*speck;
      if(distanceToCurb<.32 && distanceToCurb>-.02){
        float join=1.-smoothstep(.004,.018,seam);
        float lip=1.-smoothstep(.01,.027,distanceToCurb);
        float outer=1.-smoothstep(.0,.014,abs(distanceToCurb-.314));
        outgoingLight*=vec3(1.11,1.09,1.04)*(.91+speck*1.07+.25*lip-.51*(join+outer)*close);
        outgoingLight*=.45+.55*smoothstep(-.01,.12,wp.y);
      }else{
        outgoingLight*=.77+.23*smoothstep(.32,.88,distanceToCurb);
        outgoingLight*=1.-.23*smoothstep(3.45,5.25,distanceToCurb);
        if(distanceToCurb>.38&&distanceToCurb<1.04&&abs(along-12.)<1.34&&wp.x<14.){
          vec2 bump=fract(wp.xz*14.)-.5;
          float ridge=1.-smoothstep(.23,.29,length(bump));
          float plate=step(.015,fract(along*1.5));
          outgoingLight*=vec3(1.42,1.01,.37)*(.85+.18*plate+.25*ridge*close);
        }
      }
      outgoingLight*=1.-.26*wet;
      #include <opaque_fragment>
    `,
      );
  };
  const colliders: Obstacle[] = [];
  function pavementGeometry(w: number, d: number) {
    const geo = new T.BoxGeometry(w, 0.18, d);
    const { position: ps, uv, normal: n } = geo.attributes;
    for (let i = 0; i < uv!.count; i++) {
      const a = n!.getX(i) ? ps!.getZ(i) : ps!.getX(i);
      const b = n!.getY(i) ? ps!.getZ(i) : ps!.getY(i);
      uv!.setXY(i, a / 12 + 0.03, b / 12 + 0.03);
    }
    return geo;
  }
  // Pavement has no silhouette differences from parcel to parcel. One instanced
  // submission replaces a draw for each of the 288 blocks in an aerial shot.
  const blocks = new T.InstancedMesh(pavementGeometry(72, 72), tile, blocksX * blocksZ);
  const placement = new T.Matrix4();
  blocks.name = 'Pavement';
  blocks.receiveShadow = true;
  scene.add(blocks);
  function pavement(x: number, z: number, w: number, d: number) {
    const m = new T.Mesh(pavementGeometry(w, d), tile);
    m.position.set(x, 0.03, z);
    m.receiveShadow = true;
    scene.add(m);
  }
  function palm(x: number, z: number, scale?: number) {
    let s = scale ?? 0.74 + rand() * 0.51,
      a = rand() * tau;
    add(trunk, 0xffffff, x, 0.12, z, s, s, s, a, 0, 0, bark);
    add(
      crown,
      0xffffff,
      x + Math.cos(a) * 1.39 * s,
      0.12 + 10.13 * s,
      z - Math.sin(a) * 1.39 * s,
      s * 1.17,
      s,
      s * 1.17,
      a,
      0,
      0,
      leafMat,
    );
    add(unit, 0x65524a, x, 0.122, z, 1.15, 0.01, 1.15, 0, 0, 0, marks);
    colliders.push({ x, z, w: 0.44, d: 0.44, h: 9, post: true });
  }
  function light(x: number, z: number, side: number) {
    add(post, 0x394057, x, 3.62, z, 0.095, 7, 0.095);
    add(post, 0x343744, x, 0.56, z, 0.18, 0.88, 0.18);
    add(post, 0x394057, x + side * 0.86, 7.38, z, 0.085, 1.95, 0.085, 0, -side * 1.22);
    add(unit, 0x283446, x + side * 2, 7.69, z, 1.22, 0.14, 0.42);
    add(unit, 0xffedb2, x + side * 2, 7.605, z, 1.03, 0.05, 0.36, 0, 0, 0, glow);
  }
  const lamps: SignalHead[] = [],
    bulbs = new T.MeshBasicMaterial();
  function trafficLight(x: number, z: number, side: number, across = false) {
    lamps.push([Math.round(x / 90) * 90, Math.round(z / 90) * 90, across, x, z, side]);
    // Rotate the whole mast assembly to face the approach lane.
    const mast = (
      geo: T.BufferGeometry,
      color: number,
      u: number,
      y: number,
      w: number,
      h: number,
      d: number,
      mat?: T.Material,
      rx = 0,
    ) =>
      add(
        geo,
        color,
        x + (across ? 0 : u) * side,
        y,
        z + (across ? u : 0) * side,
        w,
        h,
        d,
        across ? -PI / 2 : 0,
        0,
        rx,
        mat,
      );
    mast(post, 0x354258, 0, 2.8, 0.116, 5.5, 0.116);
    mast(unit, 0x354258, 2.23, 5.49, 4.6, 0.13, 0.13);
    mast(unit, 0x415059, 1.38, 5.068, 2.49, 0.624, 0.168);
    mast(unit, 0x4f5562, 1.38, 5.41, 1.57, 0.16, 0.075);
    mast(unit, 0xd39331, 4.5, 5.04, 0.53, 1.35, 0.44);
    mast(unit, 0x312838, 4.5, 5.04, 0.452, 1.29, 0.46);
    for (let k = -1; k <= 1; k++)
      mast(post, 0x3b2939, 4.5, 5.04 + 0.399 * k, 0.157, 0.51, 0.157, bulbs, PI / 2);
  }
  const tape = new T.PlaneGeometry(1, 1).rotateX(-PI / 2);
  function strip(x: number, z: number, rotate?: boolean) {
    function line(u: number, v: number, w: number, l: number, c = 0xf7ead5, y = 0.008) {
      add(
        tape,
        c,
        x + (rotate ? v : u),
        y,
        z + (rotate ? u : v),
        rotate ? l : w,
        0.008,
        rotate ? w : l,
        0,
        0,
        0,
        marks,
      );
    }
    for (const s of [-1, 1]) {
      line(0.145 * s, 0, 0.112, 62, 0xffbb48);
      for (let i = -27; i < 30; i += 9) line(4.45 * s, i, 0.142, 3.25);
      line(s * 8.55, 0, 0.127, 67);
      line(4.21 * s, s * (rotate ? 30.3 : -30.3), 8.24, 0.42, 0xfff8ed, 0.016);
      for (let i = -8; i <= 8; i++) line(i, 33 * s, 0.57, 3.1, 0xfff4df, 0.02);
    }
  }
  for (let i = 0; i <= blocksX; i++)
    for (let j = 0; j <= blocksZ; j++) {
      const x = east - i * 90,
        z = north + j * 90;
      // Keep every original random placement and all entrance clearances
      // independent of how many parcels are added to the north and west.
      rand = x >= -1080 && z >= -540 && z < 540 ? original : outer;
      const dry = x < -1080 && Math.abs(z + 45) > 180;
      if (i < blocksX) {
        strip(x - 45, z, true);
        for (const side of [-1, 1]) trafficLight(x - (side > 0 ? 11 : 79), z + 9.55 * side, -side, true);
      }
      if (j === blocksZ) continue;
      strip(x, z + 45, false);
      if (i < blocksX) blocks.setMatrixAt(i * blocksZ + j, placement.makeTranslation(x - 45, 0.03, z + 45));
      for (const s of [-1, 1]) {
        const px = x + 10.43 * s;
        if (dry || (i === blocksX && s === -1) || (z < -540 && i > 0)) {
          trafficLight(x + 9.55 * s, z + (s === 1 ? 11 : 79), -s);
          light(x + 9.55 * s, z + (s === 1 ? 58 : 30), -s);
          continue;
        }
        if (!i && z === 0) {
          if (s === -1) {
            palm(px, 9, 0.91);
            palm(px, 38, 1.21);
            palm(px, 64);
          } else {
            palm(px, 8, 0.83);
            palm(px, 45.4, 1.13);
            palm(px, 51, 1.27);
            palm(px, 72);
          }
        } else {
          let n = i === 0 ? 4 : i < 3 ? 3 : 2;
          for (let k = 0; k < n; k++) palm(px, z + 14 + k * (61 / (n - 1)) + rand() * 3);
        }
        light(x + 9.55 * s, z + (s === 1 ? 58 : !i && z === 0 ? 48 : 30), -s);
        trafficLight(x + 9.55 * s, z + (s === 1 ? 11 : 79), -s);
        if (!i && s === 1) {
          for (let k = 0; k < 4; k++) {
            const zz = z + 7 + k * 22;
            for (let j = -1; j <= 1; j++) add(unit, 0x91533b, 12.37 + j * 0.16, 0.61, zz, 0.143, 0.09, 2.22);
            for (let j = 0; j < 2; j++) add(unit, 0x9d5d3c, 12.64, 0.844 + j * 0.193, zz, 0.07, 0.16, 2.22);
            for (let j of [-1, 1]) {
              const leg = zz + j * 0.79;
              add(unit, 0x3a3949, 12.41, 0.354, leg, 0.4, 0.51, 0.11);
              add(unit, 0x28313a, 12.71, 0.839, leg, 0.054, 0.571, 0.071, 0, -0.065);
              add(unit, 0x514a44, 12.41, 0.14, leg, 0.53, 0.042, 0.191);
              add(unit, 0x32393e, 12.18, 0.711, leg, 0.041, 0.232, 0.064);
              add(unit, 0x30333a, 12.41, 0.818, leg, 0.53, 0.038, 0.073);
            }
          }
        }
      }
      if (i < blocksX && !dry && z >= -540)
        for (let k = 0; k < 3; k++) palm(x - 63 + k * 20, z + 10.48, 0.72 + rand() * 0.22);
    }
  pavement(east + 11.5, centralZ, 5, cityDepth + 28);
  pavement(west - 11.5, centralZ, 5, cityDepth + 28);
  for (const z of [north - 11.5, south + 11.5]) pavement(centralX, z, cityWidth + 18, 5);
  // Railings are just beyond the simulation's verge clamp. Their inside face
  // visualizes the true edge without taking any space out of a travel lane.
  function rail(x: number, z: number, span: number, across: boolean) {
    const beam = (l: number, h: number, w: number, c: number, y: number) =>
      add(unit, c, x, y, z, across ? l : w, h, across ? w : l);
    beam(span, 0.29, 0.26, 0x837c73, 0.24);
    beam(span, 0.086, 0.096, 0x59646b, 0.72);
    beam(span, 0.081, 0.118, 0xa7a28f, 1.166);
    const sections = Math.ceil(span / 3.96);
    for (let i = 0; i <= sections; i++) {
      const s = span * (i / sections - 0.5);
      add(unit, 0x454f58, x + (across ? s : 0), 0.71, z + (across ? 0 : s), 0.105, 0.91, 0.105);
      if (i % 4 === 0)
        add(
          unit,
          0xe5b565,
          x + (across ? s : 0),
          1.225,
          z + (across ? 0 : s),
          0.13,
          0.083,
          0.13,
          0,
          0,
          0,
          glow,
        );
    }
  }
  rail(west - verge - 0.14, centralZ, cityDepth + 2 * verge + 0.28, false);
  const length = cityBounds.beach - west + verge + 0.14;
  for (const z of [north - verge - 0.14, south + verge + 0.14])
    rail(cityBounds.beach - length / 2, z, length, true);
  const { signals, groupsByShape } = flush(bulbs, lamps);
  const distantCrown = palmCrown(34, 3),
    distantTrunk = palmTrunk(5, 5);
  const fronds = scene.children.filter(
    (o): o is T.InstancedMesh =>
      o instanceof T.InstancedMesh && (o.geometry === trunk || o.geometry === crown),
  );
  for (const m of fronds) m.computeBoundingSphere();
  const compact = groupsByShape.map(({ geo, sources }) => {
    if (geo === crown)
      return streetInstances(scene, sources, 495, distantCrown, 42, {
        geometry: palmCrown(34, 2, false),
        from: 145,
      });
    if (geo === trunk) return streetInstances(scene, sources, 495, distantTrunk, 42);
    if (geo === post) return streetInstances(scene, sources, 300, new T.CylinderGeometry(0.73, 1, 1, 5), 46);
    return streetInstances(scene, sources, geo === tape ? 215 : 300);
  });
  let packed = false;
  scene.userData.foliage = (p: Point, quality = 1, view?: StreetView) => {
    road.renderOrder = view ? 1 : 0;
    if (view || packed) for (const update of compact) update(view);
    packed = !!view;
    if (view) return;
    p = scene.userData.aerial || p;
    for (const m of fronds) {
      const c = m.boundingSphere!.center,
        d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
      m.visible = d < 495 ** 2;
      m.castShadow = d < 195 ** 2;
      // Keep all leaves and the same instance transforms. The bound from
      // the full mesh remains conservative for the simplified silhouette.
      const distant = !quality && d > 165 ** 2;
      m.geometry = m.material === leafMat ? (distant ? distantCrown : crown) : distant ? distantTrunk : trunk;
    }
  };
  streetBlades(scene, lamps);
  const shades = [0x51ffb1, 0xffb126, 0xff3334].map((c) => new T.Color(c));
  const off = new T.Color(0x3b2939);
  let last = -1;
  scene.userData.lights = (t: number, signal: typeof trafficSignal) => {
    if (Math.floor(t * 8) === last) return;
    last = Math.floor(t * 8);
    for (const { mesh, fixtures } of signals) {
      fixtures.forEach(([x, z, across], i) => {
        const phase = signal(t, x, z, across);
        for (let k = 0; k < 3; k++) mesh.setColorAt(i * 3 + k, 1 - k === phase ? shades[k]! : off);
      });
      mesh.instanceColor!.needsUpdate = true;
    }
  };
  return colliders;
}
