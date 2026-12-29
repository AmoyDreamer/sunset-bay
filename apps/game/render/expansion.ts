import type { Obstacle, Point } from '../../../modules/simulation/sim.ts';
import * as T from 'three';
import { berths, booth } from '../../../modules/simulation/lantern.ts';
import { cityBounds, district, landmarks } from '../../../modules/simulation/sim.ts';
import { t, onLocaleChange } from '../ui/locale.ts';
import { updatePrefix, type StreetView } from './streetView.ts';
import { shopAtlas, shopShader } from './buildings.ts';

const { cos, sin, PI, floor } = Math;
const tau = 2 * PI;
const both = [-1, 1];
const ivory = 0xdedacf,
  steel = 0x495662,
  dark = 0x29333c,
  clay = 0xb65c41;
const aqua = 0x6bbcc2,
  white = 0xffffff,
  lamp = 0xffda94;
function seeded(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}

// Types shared by the world and both maps. The central 6 x 8 blocks belong
// to the original downtown builder. All new parcels measure 72 m curb to curb.
export function parcel(x: number, z: number) {
  if (x > -540 && Math.abs(z) < 360) return 'core';
  if (x === -855 && z === -405) return 'aquarium';
  if (x === -675 && z === 45) return 'museum';
  if (x === -405 && z === 405) return 'glasshouse';
  if (x === -765 && z === -135) return 'stadium';
  if (x === -45 && z === -495) return 'lighthouse';
  if (x === -1035 && z === -45) return 'reservoir';
  if (x === -45 && z === 495) return 'pool';
  const area = district({ x, z });
  const i = floor(-x / 90),
    j = floor((z + 540) / 90);
  // Keep the historical seed origin for the old shoreline. The belt outside
  // it follows the same 90 m grid while using its own land-use patterns.
  if (area === '云港机场') {
    if (x === -1395 && z === -495) return 'terminal';
    if (x === -1305 && z === -585) return 'control';
    if (x === -1305 && z === -495) return 'apron';
    if (x === -1485) return 'runway';
    if ((x === -1395 && z >= -585 && z <= -315) || (x === -1575 && z === -495)) return 'apron';
    if (x === -1575 || x === -1395) return 'hangar';
    return ['warehouse', 'depot', 'cargoBay', 'tanks', 'apron', 'hangar'][(i * 3 + j + 13) % 6];
  }
  if (area === '赤岩峡谷') {
    if (x === -1395 && z === 495) return 'arch';
    if ((x === -1125 && z === 405) || (x === -1305 && z === 315) || (x === -1485 && z === 585))
      return 'lodge';
    if ((i * 31 + j * 7) % 5 === 0) return 'scrub';
    return (i + j) % 4 === 0 ? 'butte' : 'mesa';
  }
  if (area === '滨河新城') {
    if (x === -1305 && z === -45) return 'twins';
    if (z === -45) return 'canal';
    return ['tower', 'plaza', 'garden', 'resort', 'tower', 'mall', 'park', 'villas'][(i * 3 + j) % 8];
  }
  if (area === '海角工业区') {
    if ((z === -675 && i >= 5 && i < 10) || (x === -225 && z === -585)) return 'wind';
    return ['solar', 'tanks', 'warehouse', 'crane', 'depot', 'industrialStacks'][(i * 5 + j + 12) % 6];
  }
  if (area === '南湾度假区') {
    if (x === -405 && z === 675) return 'hotel';
    return ['resort', 'villas', 'pool', 'garden', 'tennis', 'bungalow', 'pool', 'resort'][
      (i * 5 + j * 3) % 8
    ];
  }
  const kind = (i * 13 + j * 7 + i * j) % 11;
  if (area === '北岬货港') {
    if (x === -1035 && z === -495) return 'crane';
    if (z === -495 && i % 3 === 0) return 'crane';
    return [
      'depot',
      'tanks',
      'crane',
      'warehouse',
      'depot',
      'tanks',
      'warehouse',
      'depot',
      'warehouse',
      'crane',
      'depot',
    ][kind];
  }
  if (area === '西桥广场') {
    if (x === -675 && z === -135) return 'spire';
    return ['tower', 'plaza', 'mall', 'tower', 'mall', 'garden', 'tower', 'park', 'plaza', 'mall', 'tower'][
      kind
    ];
  }
  if (area === '白帆南湾' || area === '灯塔海岸') return (i + j) % 3 === 0 ? 'tennis' : 'resort';
  if (area === '长风公园')
    return [
      'forest',
      'park',
      'tennis',
      'garden',
      'park',
      'forest',
      'orchard',
      'forest',
      'tennis',
      'park',
      'forest',
    ][kind];
  return [
    'villas',
    'orchard',
    'garden',
    'market',
    'villas',
    'villas',
    'park',
    'orchard',
    'villas',
    'market',
    'villas',
  ][kind];
}

// 2048² canvas atlas. One UV rectangle per instance, including sign panels.
// The white utility tile leaves the per-instance paint untouched.
function atlas() {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const a = c.getContext('2d', { alpha: false });
  const rng = seeded(1724),
    coords: Record<string, [number, number, number, number]> = {};
  const fill = (x: number, y: number, w: number, h: number, color: string | CanvasGradient) => {
    a!.fillStyle = color;
    a!.fillRect(x, y, w, h);
  };
  function gradient(x: number, y: number, w: number, h: number, colors: string[]) {
    const g = a!.createLinearGradient(x, y, x, y + h);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    fill(x, y, w, h, g);
  }
  function tile(name: string, col: number, row: number, fn: () => void, h = 512) {
    const x = col * 512,
      y = row * 512;
    coords[name] = [(x + 3) / 2048, 1 - (y + h - 3) / 2048, 506 / 2048, (h - 6) / 2048];
    a!.save();
    a!.translate(x, y);
    a!.beginPath();
    a!.rect(0, 0, 512, h);
    a!.clip();
    fn();
    a!.restore();
  }
  const text = (label: string, x: number, y: number, font: string, color: string, max = 486) => {
    a!.font = font;
    a!.textAlign = 'center';
    a!.textBaseline = 'middle';
    a!.fillStyle = color;
    a!.fillText(label, x, y, max);
  };
  const grain = (n: number, alpha: number) => {
    for (let i = 0; i < n; i++)
      fill(512 * rng(), 512 * rng(), 1 + 6 * rng(), 1 + 2 * rng(), 'rgba(15,18,21,' + alpha * rng() + ')');
  };
  tile('flat', 0, 0, () => fill(0, 0, 512, 512, '#fff'));
  tile('render', 1, 0, () => {
    gradient(0, 0, 512, 512, ['#acaeb4', '#eeeae5', '#fff', '#f1eeed', '#d0ccca']);
    for (let j = 0; j < 5; j++) {
      fill(0, j * 102, 512, 2, '#b2aaa4');
      for (let k = 0; k < 5; k++) fill(k * 102, j * 102, 1.5, 102, '#a89e94');
    }
    grain(24000, 0.11);
  });
  tile('brick', 2, 0, () => {
    fill(0, 0, 512, 512, '#8c7c71');
    for (let j = 0; j < 44; j++)
      for (let k = -1; k < 13; k++) {
        const x = k * 44 + (j % 2) * 22,
          y = j * 12;
        fill(x, y, 43, 11, ['#c38d73', '#b9795f', '#d39981', '#ae775f', '#be8263'][floor(5 * rng())]!);
        fill(x, y, 43, 1, '#ebbc994d');
      }
    grain(24000, 0.14);
  });
  tile('steel', 3, 0, () => {
    for (let j = 0; j < 32; j++) gradient(0, j * 16, 512, 16, ['#94979b', '#e4e6e7', '#eee', '#c7c7cd']);
    for (let k = 0; k < 5; k++) {
      fill(k * 127, 0, 3, 512, '#797c81');
      for (let j = 0; j < 32; j++) fill(k * 127 + 5, j * 16 + 4, 2, 2, '#696869');
    }
    grain(6000, 0.08);
  });
  for (let i = 0; i < 2; i++)
    tile('glass' + i, i, 1, () => {
      fill(0, 0, 512, 512, '#293942');
      for (let y = 0; y < 512; y += 64)
        for (let x = 0; x < 512; x += 64) {
          const lit = rng() < 0.18;
          const colors = lit
            ? ['#684835', '#d3a571', '#ad7953', '#695448']
            : i
              ? ['#436269', '#8d9a98', '#5c7478', '#384452']
              : ['#283d4f', '#748a97', '#666b7c', '#3f526a'];
          gradient(x + 2, y + 1, 61, 56, colors);
          fill(x + 2, y + 2, 61, 55, 'rgba(24,34,41,' + rng() * 0.29 + ')');
          if (lit) fill(x + 13, y + 11, 37, 2, '#ffecbf');
          if (rng() > 0.6) {
            const h = 12 + rng() * 34;
            for (let k = 0; k < h; k += 4) fill(x + 3, y + 3 + k, 59, 1, '#e5ddd458');
          }
          fill(x + 2, y, 61, 3, '#19212966');
          fill(x + 6, y + 5, 1, 52, '#fff4cf39');
          fill(x, y + 58, 64, 2, '#a09c8e');
          fill(x, y + 61, 64, 3, '#484746');
        }
    });
  tile('shop', 2, 1, () => {
    gradient(0, 0, 512, 512, ['#283038', '#a0987e', '#71635b', '#352d29', '#504e49']);
    for (let y = 235; y < 404; y += 76) {
      fill(0, y, 512, 6, '#1c2122');
      for (let j = 0; j < 49; j++) {
        const h = 11 + rng() * 38;
        fill(j * 11, y - h, 7, h, ['#dac2a2', '#666b62', '#383e3e', '#a48367'][floor(rng() * 4)]!);
      }
    }
    for (let k = 0; k < 3; k++) {
      const x = 78 + k * 161,
        y = 97 + 35 * rng();
      fill(x, 0, 3, y, '#282623');
      a!.shadowBlur = 21;
      a!.shadowColor = '#ffce87';
      fill(x - 24, y, 53, 9, '#ffdeb1');
      a!.shadowBlur = 0;
    }
    gradient(0, 0, 512, 512, ['#21263788', '#6dabb32d', '#15263866']);
    for (let i = 0; i <= 4; i++) {
      fill(i * 126, 0, 9, 512, '#2a3239');
      fill(i * 126 + 9, 0, 2, 512, '#c2b69f');
    }
    fill(0, 72, 512, 10, '#222831');
    fill(0, 463, 512, 49, '#3c4349');
  });
  tile('garage', 3, 1, () => {
    for (let k = 0; k < 19; k++) gradient(0, k * 27, 512, 27, ['#38454c', '#9aa3a4', '#91908a', '#80888c']);
    for (let k = 0; k < 5; k++) {
      fill(22 + k * 97, 183, 80, 40, '#22292d');
      fill(26 + k * 97, 186, 72, 32, '#48575c');
    }
    for (let k of [0, 488])
      for (let y = 0; y < 512; y += 52) {
        fill(k, y, 24, 52, '#242933');
        fill(k, y, 24, 26, '#edb650');
      }
    grain(7000, 0.13);
  });
  tile('cargo', 0, 2, () => {
    fill(0, 0, 512, 512, '#bcbabe');
    for (let i = 0; i < 29; i++) {
      fill(13 + 17 * i, 17, 13, 477, '#e7e4e0');
      fill(24 + 17 * i, 17, 3, 477, '#9d9b9d');
    }
    for (let y of [0, 488]) fill(0, y, 512, 24, '#737782');
    text('H B   3 6', 156, 221, 'bold 101px Arial', '#fff', 211);
    fill(370, 54, 104, 42, '#fff');
    fill(392, 113, 82, 11, '#eee');
  });
  tile('roof', 1, 2, () => {
    fill(0, 0, 512, 512, '#8c6755');
    for (let i = 0; i < 17; i++)
      for (let j = 0; j < 13; j++) {
        const x = i * 31,
          y = j * 42;
        gradient(x, y, 30, 40, ['#98928e', '#e6dcd4', '#b19b8b']);
        fill(x + 1, y, 2, 40, '#eee6d78d');
      }
  });
  tile('turf', 2, 2, () => {
    for (let i = 0; i < 8; i++) fill(0, i * 64, 512, 64, i % 2 ? '#758665' : '#657e59');
    grain(13000, 0.14);
    a!.strokeStyle = '#faf5df';
    a!.lineWidth = 3;
    a!.strokeRect(23, 20, 466, 472);
    for (let z of [20, 427]) a!.strokeRect(126, z, 260, 65);
    fill(24, 255, 464, 3, '#faf5df');
    a!.beginPath();
    a!.ellipse(256, 256, 72, 49, 0, 0, tau);
    a!.stroke();
  });
  tile('grass', 3, 2, () => {
    gradient(0, 0, 512, 512, ['#c8cabe', '#fbf9ef', '#cecabd']);
    grain(53000, 0.31);
  });
  const words = [
    ['BLUE   DEPTHS', '#1f3841', '#9ce5df'],
    ['B A Y   A R T', '#ad6749', '#f0dabc'],
    ['P I N E   G R O V E', '#304e42', '#ebca7c'],
    ['W E S T   /   A R E N A', '#223e52', '#dedac9'],
    ['NORTH   TERMINAL', '#303b41', '#f7c457'],
    ['C A R G O    ０３', '#23313b', '#e2d7c0'],
    ['MARINE   WORKS', '#2c4650', '#8bcecf'],
    ['COAST   SUPPLY', '#4c615f', '#ebedd2'],
    ['DUNE    HOTEL', '#41443e', '#fff0c8'],
    ['BAY    MARKET', '#464d39', '#dfdbba'],
    ['G R A I N', '#69503b', '#ffe7b1'],
    ['R I V E T', '#773b31', '#f4d982'],
    ['C E N T R A L', '#26333a', '#d7e9e1'],
    ['E A S T   W I N D', '#223f42', '#efdec2'],
    ['WEST   TOWER', '#253444', '#cbdad9'],
    ['A Q U A   C L U B', '#39575e', '#ecd9b9'],
    ['云港国际机场   YUN', '#113656', '#fbf7e9'],
    ['GATE   A  /  登机口', '#15404b', '#f7d88d'],
    null, // Unused runway placard. Keep the other signs and solid tile in place.
    ['云港机务   HANGAR', '#3d4a57', '#e0ece6'],
    ['滨河双塔   RIVER', '#162a38', '#e1ce9a'],
    ['赤岩峡谷   RED ROCK', '#744433', '#fff4d1'],
    ['海角风电场', '#235762', '#e5f3eb'],
    ['南湾度假村', '#654038', '#fceed0'],
  ];
  const map = new T.CanvasTexture(c);
  function paintDispatch() {
    // Fit the 4:1 board into the same 6:1 tile as the other signs.
    a!.scale(1, 2 / 3);
    fill(0, 0, 512, 128, '#102730');
    for (const [i, berth] of berths.entries()) {
      const x = 96 + 160 * i;
      fill(x - 77, 7, 154, 114, '#26505a');
      fill(x - 74, 10, 148, 108, '#09202a');
      text(berth.number, x, 51, 'bold 72px monospace', '#ffebbc');
      let u = x - 56;
      for (let k = 0; k < 3; k++) {
        const w = k === berth.long ? 54 : 17;
        fill(u, 91, w, 15, '#ffbe56');
        u += w + 12;
      }
    }
  }
  function paintSigns() {
    words.forEach((sign, i) =>
      tile(
        sign ? 'label' + i : 'dispatch',
        i % 4,
        3 + floor(i / 4) / 6,
        () => {
          if (!sign) return paintDispatch();
          const [word, bg, fg] = sign;
          fill(0, 0, 512, 85.33, bg!);
          fill(13, 75, 486, 2, fg!);
          text(t(word!), 256, 43, 'bold 52px Arial, PingFang SC, sans-serif', fg!, 463);
        },
        512 / 6,
      ),
    );
    map.needsUpdate = true;
  }
  paintSigns();
  map.addEventListener('dispose', onLocaleChange(paintSigns));
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, coords };
}

function finish(map: T.Texture, night: { value: number }, scene: T.Scene) {
  const material = new T.MeshLambertMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    shader.uniforms.lagoonTime = scene.userData.surface?.time || { value: 0 };
    shader.uniforms.skymap = { value: scene.userData.skyPhoto || map };
    shader.uniforms.concreteDetail = scene.userData.grain ?? { value: scene.userData.paving || map };
    shader.uniforms.shopArt = { value: shopAtlas(scene) };
    shader.vertexShader =
      'attribute vec4 tileRect; attribute float finishKind; varying float vKind;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
        #include <uv_vertex>
        vMapUv = tileRect.xy + vMapUv * tileRect.zw;
        vKind = finishKind;
      `,
      );
    shader.fragmentShader =
      shopShader +
      'uniform float uNight,lagoonTime; varying float vKind;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 toEye=(vec4(vViewPosition,0.)*viewMatrix).xyz;
        vec3 worldP=cameraPosition-toEye;
        vec3 worldN=transformNormalByInverseViewMatrix(normal,viewMatrix);
        if(vKind<.5){
          outgoingLight*=facadeGrain(worldP,worldN)*(.72+.28*smoothstep(.12,2.7,worldP.y));
        }
        if(vKind>1.5 && vKind<2.5 && abs(worldN.y)<.1 && dot(toEye,toEye)<16384.){
          vec2 uv=(vMapUv*2048.-vec2(1027.))/506.;
          vec3 interior=shopWindow(clamp(uv,0.,1.),2.,normalize(toEye),worldN,uNight,worldP);
          outgoingLight=mix(interior,diffuseColor.rgb,smoothstep(88.,128.,length(toEye)));
        }else if(vKind > .5 && vKind < 2.5){
          vec3 r = transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition),normal),viewMatrix);
          float rim = exp(-abs(r.y-.07)*7.);
          float sun = pow(max(0.,dot(r,normalize(vec3(.292,.162,-.956)))),25.);
          float lit = smoothstep(.04,.24,diffuseColor.r-diffuseColor.b);
          vec3 sky=texture2D(skymap,vec2(fract(.553+atan(r.x,-r.z)/6.283),.5+asin(clamp(r.y,-1.,1.))*.318)).rgb;
          sky=facadeReflection(r,worldP,sky,uNight);
          vec3 skyline=mix(sky,vec3(.43,.29,.21),rim*.22);
          vec3 day = outgoingLight + skyline*.24 + vec3(1.,.59,.34)*sun*.55;
          vec3 evening = diffuseColor.rgb * mix(vec3(.09,.14,.22),vec3(1.59,1.39,1.14),lit);
          if(vKind > 1.5)evening = diffuseColor.rgb * vec3(1.41,1.23,1.07);
          outgoingLight = mix(day,evening+vec3(.028,.034,.063)*rim,uNight);
        }
        if(vKind>2.5 && vKind<3.5)outgoingLight=mix(outgoingLight,diffuseColor.rgb*(.83+uNight*.94),.84);
        if(vKind>3.5 && vKind<4.5){
          // Weathering is continuous across slab boundaries. Differential
          // erosion follows folded bedding rather than each polygon.
          vec2 q=vec2(worldP.x+worldP.z*.77,worldP.y);
          float eroded=texture2D(concreteDetail,q*.014).r;
          float ravine=texture2D(concreteDetail,q*vec2(.061,.008)).r;
          float folds=.36*sin(q.x*.16)+.071*sin(q.x*.56)+.54*eroded+.34*ravine;
          float level=q.y+folds;
          float band=.067*sin(level*2.87)+.041*cos(level*6.03)+.068*sin(level*8.7+eroded*14.);
          float fracture=abs(fract(q.x*.086+sin(level*.12)*.11+.19*eroded)-.47);
          float seam=1.-smoothstep(.002,.013,fracture);
          float layer=1.-smoothstep(.02,.10,abs(fract(level*.32)-.26));
          float grit=texture2D(concreteDetail,q*.143).g;
          outgoingLight*=vec3(1.14,.99,.94)*(.68+band+eroded*1.68+ravine*.76+grit*1.84-layer*.17-seam*.28);
          outgoingLight*=.64+.36*smoothstep(.1,3.4,worldP.y);
          outgoingLight+=vec3(.084,.057,.037)*max(0.,worldN.y)*(1.-uNight);
        }
        if(vKind>4.5 && vKind<5.5){
          vec2 q=worldP.xz;
          vec2 d=texture2D(concreteDetail,q*vec2(.038,.31)+vec2(lagoonTime*.022)).rg;
          vec3 n=normalize(vec3(d.x-.076,1.,d.y-.076));
          vec3 ray=reflect(-normalize(toEye),n);
          float fr=pow(1.-abs(ray.y),4.);
          vec3 env=texture2D(skymap,vec2(fract(.553+atan(ray.x,-ray.z)/6.283),.5+asin(abs(ray.y))*.31)).rgb;
          outgoingLight=mix(outgoingLight*(.64+2.7*d.g),env*(1.-.87*uNight),.073+fr*.56);
          outgoingLight+=uNight*vec3(.007,.087,.109)*(.36+3.1*d.x);
        }
        #include <opaque_fragment>
      `,
      );
  };
  material.customProgramCacheKey = () => 'west-district-facade';
  return material;
}

// Each sector contains at most four city blocks. Near-only props and trim have
// separate instance lists so the skyline remains visible as fine detail recedes.
// A cluster of leaves is represented by overlapping, curved planes with a
// common alpha-tested texture. This retains thin branches at walking distance.
function canopyCards() {
  const pos = [],
    normal = [],
    uv = [],
    index = [];
  for (let i = 0; i < 11; i++) {
    const y = (i + 0.5) / 5.5 - 1,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399;
    const n = new T.Vector3(r * cos(a), y, r * sin(a));
    const u = new T.Vector3(sin(a), 0, -cos(a));
    const v = new T.Vector3().crossVectors(n, u);
    const offset = pos.length / 3;
    for (let z = 0; z <= 1; z++)
      for (let x = 0; x <= 1; x++) {
        const p = n
          .clone()
          .multiplyScalar(0.22)
          .addScaledVector(u, (x - 0.5) * 0.97)
          .addScaledVector(v, (z - 0.5) * 0.92);
        pos.push(p.x, p.y, p.z);
        p.normalize();
        normal.push(p.x, p.y, p.z);
        uv.push(x, z);
      }
    index.push(offset, offset + 1, offset + 2, offset + 2, offset + 1, offset + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  return g.setIndex(index);
}
function canopyMaterial() {
  const c = document.createElement('canvas'),
    rng = seeded(58);
  c.width = c.height = 256;
  const a = c.getContext('2d')!;
  for (let i = 0; i < 43; i++) {
    const angle = i * 2.4;
    const radius = 20 + 81 * Math.sqrt(rng());
    const x = 128 + radius * cos(angle),
      y = 128 + radius * sin(angle);
    a.lineWidth = 1.9;
    a.strokeStyle = '#67543e';
    a.beginPath();
    a.moveTo(128, 128);
    a.lineTo(x, y);
    a.stroke();
    for (let k = 0; k < 31; k++) {
      const t = rng() * tau,
        l = rng() * 21;
      a.fillStyle = ['#85806b', '#a7a386', '#c8cd9f', '#dfecb1', '#ffffff'][Math.floor(5 * rng())]!;
      a.beginPath();
      a.ellipse(x + l * cos(t), y + l * sin(t), 2 + rng() * 6, 1.2 + rng() * 4, t, 0, tau);
      a.fill();
    }
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshLambertMaterial({ map, alphaTest: 0.29, side: T.DoubleSide });
}

// All new landmarks use the same instanced material and distance bands.
function formation() {
  const pos = [],
    uv = [],
    idx = [],
    rand = seeded(319),
    n = 24;
  const ridges = Array.from({ length: n }, () => 0.78 + rand() * 0.29);
  for (const [j, [y, r]] of [
    [0, 1],
    [0.13, 0.92],
    [0.21, 0.79],
    [0.48, 0.76],
    [0.51, 0.72],
    [0.67, 0.7],
    [0.83, 0.73],
    [0.96, 0.68],
    [1, 0.54],
    [1.003, 0],
  ].entries()) {
    for (let k = 0; k <= n; k++) {
      const a = ((k % n) * tau) / n;
      const radius = r! * ridges[k % n]! * (0.48 + 0.031 * sin((k % n) * 6.7 + j * 1.58));
      pos.push(
        cos(a) * radius + 0.045 * y!,
        y! + (j > 0 ? 0.033 * sin(3 * a) + 0.021 * cos(5 * a) : 0),
        sin(a) * radius,
      );
      uv.push(k / n, y! * 0.9);
      if (j && k) {
        const v = j * (n + 1) + k;
        idx.push(v - n - 2, v - 1, v - n - 1, v - n - 1, v - 1, v);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function slab(path: number[][], depth = 0.04) {
  // Coordinates are local, extrude about the mid-plane for easy mirroring.
  const shape = new T.Shape(path.map(([x, y]) => new T.Vector2(x, y)));
  const g = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth * 0.5);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv!.count; i++) uv!.setXY(i, 0.5, 0.5);
  return g;
}
function rotor() {
  const blades = [];
  for (let i = 0; i < 3; i++) {
    const angle = (tau * i) / 3;
    blades.push(
      new T.Shape(
        [
          [-0.021, 0],
          [-0.055, 0.241],
          [-0.015, 0.75],
          [0.019, 1],
          [0.039, 1],
          [0.047, 0.42],
          [0.036, 0.09],
          [0.017, 0],
        ].map(
          ([x, y]) => new T.Vector2(x! * cos(angle) - y! * sin(angle), x! * sin(angle) + y! * cos(angle)),
        ),
      ),
    );
  }
  const g = new T.ExtrudeGeometry(blades, { depth: 0.027, bevelEnabled: false });
  const uv = g.attributes.uv;
  for (let i = 0; i < uv!.count; i++) uv!.setXY(i, 0.5, 0.5);
  return g;
}
const shapes = {
  cliff: formation(),
  blade: rotor(),
  arch: slab(
    [
      [-0.5, 0],
      [-0.47, 0.57],
      [-0.39, 0.83],
      [-0.28, 0.82],
      [-0.21, 0.96],
      [0.042, 0.916],
      [0.27, 1],
      [0.452, 0.87],
      [0.5, 0],
      [0.24, 0],
      [0.2, 0.29],
      [0.104, 0.48],
      [0.01, 0.53],
      [-0.11, 0.48],
      [-0.191, 0.36],
      [-0.242, 0],
    ],
    1,
  ),
  jet: new T.LatheGeometry(
    [
      [0.01, -0.5],
      [0.28, -0.474],
      [0.41, -0.434],
      [0.5, -0.37],
      [0.5, 0.23],
      [0.47, 0.297],
      [0.21, 0.47],
      [0.02, 0.505],
    ].map(([x, y]) => new T.Vector2(x, y)),
    16,
  ),
  wing: slab(
    [
      [-0.5, 0.47],
      [-0.48, 0.28],
      [-0.11, -0.45],
      [0, -0.45],
      [0.11, -0.45],
      [0.48, 0.28],
      [0.5, 0.47],
      [0.11, 0.15],
      [-0.11, 0.15],
    ],
    0.043,
  ),
  fin: slab(
    [
      [-0.45, 0],
      [-0.38, 0.94],
      [-0.2, 1],
      [0.41, 0.03],
    ],
    0.045,
  ),

  box: new T.BoxGeometry(1, 1, 1),
  round: new T.CylinderGeometry(0.5, 0.5, 1, 16),
  crown: canopyCards(),
};
const axis = new T.Vector3(0, 1, 0);
// A visible sector can span several streets. Its static instances have
// world transforms and two per-instance atlas attributes in addition to
// the transform and tint. Keep them in lockstep and in authored order.
function clipSector(mesh: T.InstancedMesh) {
  const geometry = mesh.geometry;
  const attributes = [
    mesh.instanceMatrix,
    mesh.instanceColor!,
    geometry.getAttribute('tileRect') as T.InstancedBufferAttribute,
    geometry.getAttribute('finishKind') as T.InstancedBufferAttribute,
  ];
  const sources = attributes.map((a) => a.clone());
  const indices = new Uint32Array(mesh.count);
  const matrix = new T.Matrix4();
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const bounds = Array.from({ length: mesh.count }, (_, i) => {
    indices[i] = i;
    mesh.getMatrixAt(i, matrix);
    return geometry.boundingSphere!.clone().applyMatrix4(matrix);
  });
  return (view?: StreetView) => {
    if (!view && mesh.count === bounds.length) return;
    let count = 0,
      changed = false;
    for (let i = 0; i < bounds.length; i++) {
      const sphere = bounds[i]!;
      if (view && (!view.frustum.intersectsSphere(sphere) || view.walls?.hides(view.eye, sphere))) continue;
      if (indices[count] !== i) {
        for (let j = 0; j < attributes.length; j++) attributes[j]!.copyAt(count, sources[j]!, i);
        indices[count] = i;
        changed = true;
      }
      count++;
    }
    mesh.count = count;
    if (changed) for (const a of attributes) updatePrefix(a, count * a.itemSize);
  };
}

// Three copies the color atlas to the shadow material for each caster.
// Solid surfaces have no alpha cutout. Reuse the untextured depth shader
// instead of linking a new variant when the first sector comes into range.
const solidShadow: T.Object3D['onBeforeShadow'] = (_renderer, _scene, _camera, _light, _geometry, depth) => {
  if (depth instanceof T.MeshDepthMaterial && !depth.alphaTest && !depth.alphaHash) depth.map = null;
};

class Sector {
  private readonly clips = new Map<T.InstancedMesh, ReturnType<typeof clipSector>>();
  declare x: number;
  declare z: number;
  declare coords: Record<string, [number, number, number, number]>;
  declare colliders: Obstacle[];
  declare groups: Map<
    string,
    {
      shape: keyof typeof shapes;
      band: number;
      pieces: [T.Matrix4, number, [number, number, number, number], number][];
    }
  >;
  declare obj: T.Object3D;
  declare v: T.Vector3;
  declare root: T.Group;
  constructor(
    x: number,
    z: number,
    colliders: Obstacle[],
    coords: Record<string, [number, number, number, number]>,
  ) {
    this.x = x;
    this.z = z;
    this.colliders = colliders;
    this.coords = coords;
    this.groups = new Map();
    this.obj = new T.Object3D();
    this.v = new T.Vector3();
    this.root = new T.Group();
    this.root.name = '西岸 ' + x + ' ' + z;
  }
  collider(x: number, z: number, w: number, d: number, h: number, post = false) {
    this.colliders.push({ x, z, w, d, h, post });
  }
  add(
    shape: keyof typeof shapes,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    tile = 'flat',
    kind = 0,
    ry = 0,
    rz = 0,
    rx = 0,
    band = 0,
    align = false,
  ) {
    const key = band + shape;
    if (!this.groups.has(key)) this.groups.set(key, { shape, band, pieces: [] });
    const obj = this.obj;
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    if (align) obj.quaternion.setFromUnitVectors(axis, this.v);
    else obj.rotation.set(rx, ry, rz, 'YXZ');
    obj.updateMatrix();
    const group = this.groups.get(key)!;
    group.pieces.push([obj.matrix.clone(), color, this.coords[tile]!, kind]);
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: number,
    tile = 'flat',
    kind = 0,
    ry = 0,
    rz = 0,
    rx = 0,
  ) {
    const band = h < 1.5 && Math.max(w, d) < 7 ? 2 : h < 3 && Math.max(w, d) < 31 ? 1 : 0;
    this.add('box', x, y, z, w, h, d, col, tile, kind, ry, rz, rx, band);
  }
  block(x: number, z: number, w: number, d: number, h: number, col: number, tile?: string) {
    this.box(x, h * 0.5 + 0.12, z, w, h, d, col, tile);
    this.collider(x, z, w, d, h + 0.12);
  }
  cylinder(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: number,
    tile = 'flat',
    kind = 0,
  ) {
    this.add('round', x, y, z, w, h, d, col, tile, kind, 0, 0, 0, Math.max(h, w, d) < 3 ? 2 : 0);
  }
  beam(a: number[], b: number[], r: number, col: number, band = 1) {
    this.v.set(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const length = this.v.length();
    this.v.normalize();
    this.add(
      'box',
      (a[0]! + b[0]!) / 2,
      (a[1]! + b[1]!) / 2,
      (a[2]! + b[2]!) / 2,
      r,
      length,
      r,
      col,
      'flat',
      0,
      0,
      0,
      0,
      band,
      true,
    );
  }
  plaque(x: number, y: number, z: number, w: number, h: number, id: number, dir = 1) {
    this.box(x, y, z, w, h, 0.105, white, 'label' + id, 3, (dir * PI) / 2);
  }
  tree(x: number, z: number, h: number, rand: () => number) {
    const sy = h * 0.53;
    this.cylinder(x, sy * 0.5 + 0.09, z, 0.31, sy, 0.31, 0x6f5742);
    this.collider(x, z, 0.34, 0.34, h, true);
    const palette = [
      [0x344f45, 0x46654e, 0x668054],
      [0x415d47, 0x59744e, 0x7a8b5b],
      [0x355048, 0x3c6253, 0x557a68],
      [0x515b3d, 0x63734c, 0x83915f],
    ];
    const colors = palette[floor(rand() * palette.length)];
    const width = h * (0.48 + rand() * 0.3);
    for (let i = 0; i < 6; i++) {
      const t = (tau * i) / 5,
        r = i === 5 ? 0 : width * 0.237;
      const size = width * (0.51 + rand() * 0.29);
      const y = sy + h * (i === 5 ? 0.28 : 0.09) + rand() * 0.43;
      this.add(
        'crown',
        x + r * cos(t),
        y,
        z + r * sin(t),
        size,
        size * (0.8 + rand() * 0.47),
        size,
        colors![i === 5 ? 2 : i % 2]!,
        'grass',
        0,
        t,
        rand(),
        0,
        i < 3 ? 0 : 1,
      );
      if (i < 3) this.beam([x, sy * 0.67, z], [x + r * cos(t), y, z + r * sin(t)], 0.16, 0x544139, 2);
    }
  }
  build(material: T.Material, canopy: T.Material) {
    const paint = new T.Color();
    for (const { shape, band, pieces } of this.groups.values()) {
      const n = pieces.length;
      const geo = shapes[shape].clone();
      const tileRect = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      const kind = new T.InstancedBufferAttribute(new Float32Array(n), 1);
      geo.setAttribute('tileRect', tileRect);
      geo.setAttribute('finishKind', kind);
      const mesh = new T.InstancedMesh(geo, shape === 'crown' ? canopy : material, n);
      for (let i = 0; i < n; i++) {
        const [m, c, t, f] = pieces[i]!;
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, paint.set(c));
        tileRect.setXYZW(i, ...t);
        kind.setX(i, f);
      }
      mesh.userData.band = band;
      mesh.name = shape;
      if (shape !== 'crown') mesh.onBeforeShadow = solidShadow;
      if (shape === 'blade') {
        mesh.userData.rotors = pieces.map(([m]) => m);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.root.add(mesh);
    }
    this.groups.clear();
  }
  update(p: Point & { y?: number }, time = 0, view?: StreetView) {
    const d2 = (p.x - this.x) ** 2 + (p.z - this.z) ** 2;
    const aerial = Math.min(330, Math.max(0, (p.y || 0) - 31) * 2);
    this.root.visible = d2 < (641 + aerial) ** 2;
    if (!this.root.visible) return;
    for (const m of this.root.children) {
      m.visible = m.userData.band === 0 || d2 < (m.userData.band === 1 ? 385 ** 2 : 262 ** 2);
      m.castShadow = d2 < 254 ** 2;
      if (m instanceof T.InstancedMesh && m.userData.rotors) {
        for (const [i, base] of m.userData.rotors.entries()) {
          this.obj.matrix.makeRotationZ(time * (0.39 + i * 0.014) + i * 1.49);
          this.obj.matrix.premultiply(base);
          m.setMatrixAt(i, this.obj.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
      } else if (m.visible && m instanceof T.InstancedMesh) {
        let clip = this.clips.get(m);
        if (view) {
          if (!view.frustum.intersectsSphere(m.boundingSphere!)) {
            m.visible = false;
            continue;
          }
          if (!clip) {
            clip = clipSector(m);
            this.clips.set(m, clip);
          }
        }
        clip?.(view);
        m.visible = m.count > 0;
      }
    }
  }
}

function hedge(b: Sector, x: number, z: number, w: number, d: number, h = 0.79) {
  b.block(x, z, w, d, h, 0x52684b, 'grass');
  b.box(x, h + 0.12, z, w + 0.05, 0.09, d + 0.05, 0x6b8051, 'grass');
}
function bench(b: Sector, x: number, z: number, side = 1) {
  for (const k of both) {
    b.box(x, 0.37, z + 0.86 * k, 0.51, 0.49, 0.12, dark);
    b.box(x - 0.24 * side, 0.79, z + 0.86 * k, 0.085, 0.7, 0.1, dark);
  }
  for (let j = 0; j < 3; j++) b.box(x + (j - 1) * 0.17, 0.62, z, 0.15, 0.064, 2.12, 0x8e6550);
  for (let j = 0; j < 2; j++) b.box(x - 0.24 * side, 0.86 + j * 0.17, z, 0.07, 0.15, 2.12, 0x9a7155);
  b.collider(x, z, 0.58, 2.13, 1.22);
}
function streetLight(b: Sector, x: number, z: number, h = 4.5) {
  b.box(x, h * 0.5 + 0.12, z, 0.105, h, 0.105, dark);
  b.box(x, h + 0.16, z, 0.36, 0.49, 0.36, lamp, 'flat', 3);
  b.box(x, h + 0.46, z, 0.52, 0.09, 0.52, dark);
  b.collider(x, z, 0.18, 0.18, h, true);
}
function rows(b: Sector, x: number, z: number, r: number, rand: () => number, n = 4) {
  for (const s of both)
    for (let i = 0; i < n; i++) {
      const t = -r + (2 * r * i) / (n - 1);
      b.tree(x + s * r, z + t, 5.8 + rand() * 4, rand);
      if (i > 0 && i < n - 1) b.tree(x + t, z + s * r, 5.8 + rand() * 4, rand);
    }
}
function houseRoof(b: Sector, x: number, z: number, w: number, d: number, y: number, roof: number) {
  for (const s of both)
    b.box(x + s * w * 0.258, y + 0.93, z, 0.55 * w, 0.27, d + 1.17, roof, 'roof', 0, 0, -s * 0.248);
  b.box(x, y + 0.87, z, w * 0.72, 1.34, d, roof, 'render');
  b.box(x, y + 1.94, z, 0.46, 0.25, d + 1.3, roof);
}
function villa(b: Sector, x: number, z: number, rand: () => number, side: number) {
  const w = 16 + rand() * 5,
    d = 16 + rand() * 4;
  const floors = rand() < 0.53 ? 2 : 1,
    h = floors * 3.44 + 0.38;
  const color = [0xd3c9b6, 0xc5bfa7, 0xb7c5bf, 0xd9c5aa][floor(rand() * 4)];
  const roof = rand() < 0.49 ? 0xb66952 : 0x615d5b;
  b.block(x, z, w, d, h, color!, 'render');
  houseRoof(b, x, z, w, d, h, roof);
  b.box(x + w * 0.24, h + 1.16, z + d * 0.22, 1.09, 3.91, 1.19, 0xcebea6, 'brick');
  for (let level = 0; level < floors; level++) {
    const y = 2.04 + level * 3.44;
    for (const s of both) {
      for (let j = -1; j <= 1; j++) {
        const u = x + j * w * 0.312,
          v = z + j * d * 0.312;
        b.box(u, y, z + s * d * 0.5, 3.1, 1.8, 0.14, steel);
        b.box(u, y, z + s * (d * 0.5 + 0.085), 2.84, 1.58, 0.06, white, 'shop', 2);
        b.box(u, y - 0.98, z + s * (d * 0.5 + 0.097), 3.41, 0.17, 0.46, ivory);
        if (j === 0 && !level && s === side) continue;
        b.box(x + s * w * 0.5, y, v, 0.14, 1.86, 2.9, dark);
        b.box(x + s * (w * 0.5 + 0.08), y, v, 2.67, 1.66, 0.065, white, 'shop', 2, PI / 2);
      }
    }
    if (level) b.box(x, y - 1.69, z, w + 0.54, 0.24, d + 0.54, color!);
  }
  const front = x + w * 0.5 * side;
  b.box(front, 1.56, z, 0.21, 2.86, 2.17, steel);
  b.box(front + side * 0.13, 1.49, z, 0.11, 2.65, 1.72, 0x815640, 'render');
  b.box(front + side * 0.35, 3.13, z, 1.57, 0.25, 3.83, ivory);
  b.box(front + side * 0.19, 1.98, z + 1.31, 0.19, 0.47, 0.18, lamp, 'flat', 3);
  b.box(front + side * 2.5, 0.154, z, 5.2, 0.05, 3.1, 0xbeb6a3, 'render');
  for (const t of both) hedge(b, front + side * 2.1, z + t * d * 0.292, 1, d * 0.348, 0.8);
}
function suburb(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  b.box(x, 0.125, z, 66, 0.016, 66, 0x84916a, 'grass');
  b.box(x, 0.143, z, 63, 0.018, 4.6, 0xc4bba9, 'render');
  b.box(x, 0.147, z, 4.5, 0.017, 65, 0xbfb4a9, 'render');
  if (kind === 'orchard') {
    for (const s of both)
      for (let j = -2; j <= 2; j++)
        for (const k of [8, 17, 26]) b.tree(x + k * s, z + j * 13, 4.7 + rand() * 1.5, rand);
    for (const s of both) {
      hedge(b, x + s * 16, z + 31, 25, 1.1);
      hedge(b, x + s * 16, z - 31, 25, 1.1);
    }
    return;
  }
  for (const s of both)
    for (const t of both) {
      villa(b, x + s * 16, z + t * 16, rand, s);
      b.tree(x + 6 * s, z + t * 28, 6 + rand() * 2, rand);
      b.tree(x + 30 * s, z + t * 24, 7 + rand() * 3, rand);
      hedge(b, x + 15 * s, z + 31 * t, 24, 1.18, 1.12);
      streetLight(b, x + s * 30, z + t * 4.7, 3.7);
    }
}
function highrise(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  const spire = kind === 'spire',
    retail = kind === 'mall',
    resort = kind === 'resort';
  const color = retail ? 0xc1b7a2 : resort ? 0xdccdb3 : 0xb5bdbe;
  const w = spire ? 40 : retail ? 53 : 42;
  const d = retail ? 43 : 45,
    base = retail ? 10.2 : 7.6;
  b.block(x, z, w, d, base, color, 'render');
  b.box(x, base, z, w + 1.55, 0.73, d + 1.55, color);
  for (const s of both) {
    const front = x + (s * w) / 2;
    for (let j = -2; j <= 2; j++) {
      b.box(front, 2.64, z + j * 8, 7.64, 4.85, 0.18, white, 'shop', 2, PI / 2);
      b.box(x + j * (w * 0.19), 2.63, z + s * d * 0.5, w * 0.18, 4.85, 0.18, white, 'shop', 2);
    }
    b.box(front, 5.14, z, 4.6, 0.4, d + 0.94, steel);
    b.box(front + s * 2.3, 5.14, z, 0.08, 0.116, d + 0.89, lamp, 'flat', 3);
    b.box(x, 5.29, z + s * d * 0.5, w + 2, 0.55, 3.55, color);
    b.plaque(
      front + s * 0.15,
      6.35,
      z,
      14,
      2,
      spire ? 14 : retail ? 9 + floor(rand() * 4) : resort ? 8 : 13,
      s,
    );
    b.plaque(x, 6.32, z + s * (d * 0.5 + 0.06), 13, 1.9, retail ? 9 : 12, s === 1 ? 0 : 2);
    for (const t of both) {
      b.tree(x + s * 29, z + t * 29, 7 + rand() * 2, rand);
      streetLight(b, x + s * 29, z + t * 7);
      hedge(b, x + s * 28, z + t * 17, 1.72, 12, 1.05);
      bench(b, x + s * 29.5, z + t * 17, s);
    }
  }
  if (retail) {
    b.box(x, base + 1.4, z, 31, 3.1, 32, 0xadb7b2, 'steel');
    for (let i = -1; i <= 1; i++) b.box(x + i * 8.8, base + 3.6, z, 7.8, 1.3, 21, 0x677b84, 'glass0', 1);
    return;
  }
  const clusters = spire ? 3 : resort ? 1 : 2;
  const tall = spire ? 111 : resort ? 18 + rand() * 10 : 34 + rand() * 37;
  const tint = rand() < 0.5 ? 'glass0' : 'glass1';
  for (let i = 0; i < clusters; i++) {
    const size = spire ? 32 - i * 6 : resort ? 34 : i ? 17 : 25;
    const u = x + (spire ? (i - 1) * 2 : resort ? 0 : i ? -10 : 6);
    const v = z + (spire ? (i - 1) * 2 : resort ? 0 : i ? 11 : -7);
    const y = spire ? base + (i * tall) / 3 : base;
    const height = spire ? tall / 3 : tall * (i ? 0.63 : 1);
    const slices = Math.ceil(height / 22);
    for (let k = 0; k < slices; k++) {
      b.box(u, y + ((k + 0.5) * height) / slices, v, size, height / slices, size, white, tint, 1);
      b.box(u, y + ((k + 1) * height) / slices, v, size + 0.76, 0.43, size + 0.76, color);
    }
    for (const s of both)
      for (const t of both) {
        b.box(
          u + s * size * 0.486,
          y + height / 2,
          v + t * size * 0.486,
          1.09,
          height,
          1.12,
          color,
          'render',
        );
        if (spire)
          b.box(
            u + s * (size * 0.488 + 0.49),
            y + height / 2,
            v + t * size * 0.486,
            0.17,
            height,
            0.21,
            0xe2b87c,
            'flat',
            3,
          );
      }
    if (resort)
      for (let k = 1; k <= floor(height / 3); k++) {
        b.box(u, y + 3 * k, v, size + 2.1, 0.32, size + 2.1, ivory);
        for (const side of both)
          b.box(u + side * (size / 2 + 0.88), y + 3 * k + 0.5, v, 0.1, 0.73, size + 1.6, 0x66787f);
      }
    b.box(u, y + height + 0.66, v, size - 0.83, 1.28, size - 0.83, color);
    b.box(u, y + height + 2.11, v, size * 0.51, 2.83, size * 0.51, steel, 'steel');
  }
  if (spire) {
    b.cylinder(x + 2, base + tall + 13, z + 2, 1.14, 25, 1.14, ivory);
    for (let i = 0; i < 3; i++)
      b.cylinder(x + 2, base + tall + 7 + i * 9, z + 2, 1.4, 0.7, 1.4, 0xff5d42, 'flat', 3);
  }
}
function warehouse(b: Sector, x: number, z: number, rand: () => number, small = false) {
  const w = small ? 24 : 51,
    d = small ? 40 : 47,
    h = small ? 8.1 : 11.8;
  const plaster = rand() > 0.5 ? 0x9caaae : 0xb6aca0;
  b.block(x, z, w, d, h, plaster, 'steel');
  b.box(x, h + 0.33, z, w + 1.2, 0.61, d + 1.1, dark);
  for (const s of both) {
    const u = x + (s * w) / 2;
    b.box(u, 1.19, z, 0.42, 2.24, d, 0x7d7b70);
    for (let k = -1; k <= 1; k++) {
      const v = z + k * 11.8;
      b.box(u + s * 0.17, 2.97, v, 8.19, 5.75, 0.23, white, 'garage', 0, (s * PI) / 2);
      b.box(u + s * 0.83, 5.97, v, 2.3, 0.28, 9.55, dark);
      b.box(u + s * 1.81, 5.987, v, 0.11, 0.18, 6.1, 0xf1c78e, 'flat', 3);
      for (const m of both) {
        b.box(u + s * 0.93, 0.68, v + 4.4 * m, 0.24, 1.15, 0.24, 0xcb873e);
        b.box(u + s * 0.93, 0.95, v + 4.4 * m, 0.26, 0.24, 0.26, dark);
      }
    }
    b.plaque(u + s * 0.11, h - 1.51, z, 15, 2.45, 4 + floor(rand() * 4), s);
    b.box(x, 3.29, z + d * 0.5 * s, w * 0.97, 0.72, 0.33, clay);
    for (let j = -1; j <= 1; j++)
      b.box(x + j * w * 0.3, h - 2.48, z + d * 0.5 * s, w * 0.26, 2.8, 0.17, white, 'glass1', 1);
  }
  for (let k = -1; k <= 1; k++)
    b.box(x + k * w * 0.28, h + 0.92, z, w * 0.174, 1.25, d * 0.84, 0x708793, 'glass1', 1);
}
function containers(b: Sector, x: number, z: number, rand: () => number, rows = 3) {
  const hues = [0x385460, 0x9f5045, 0x506455, 0x9c815c, 0xb9b49e, 0x565868];
  for (let j = 0; j < rows; j++) {
    const u = x + (j - (rows - 1) * 0.5) * 4.1;
    const layers = 1 + floor(rand() * 3);
    for (let k = 0; k < layers; k++) {
      const col = hues[floor(rand() * hues.length)]!;
      const y = 1.57 + 2.93 * k;
      b.box(u, y, z, 12.8, 2.88, 3.74, col, 'cargo', 0, PI / 2);
      for (const t of both) {
        b.box(u, y, z + t * 6.42, 3.69, 2.87, 0.106, col, 'steel');
        for (const s of both) b.box(u + s * 0.63, y, z + t * 6.52, 0.07, 2.49, 0.069, 0x929085);
      }
    }
    b.collider(u, z, 3.78, 13, layers * 2.93);
  }
}
function dispatchWindow(b: Sector) {
  const { x, z, w, d } = booth,
    front = x + w / 2;
  // One obstruction covers the counter, sign housing and cap, including
  // camera sweeps above window height.
  b.collider(x, z, w, d, 4.93);
  b.box(x, 1.48, z, w, 2.72, d, 0x305159, 'steel');
  b.box(x, 2.84, z, w + 0.65, 0.16, d + 0.32, 0x18252b);
  b.box(x, 3.83, z, w, 1.98, d, 0x1e3a42, 'steel');
  b.box(front, 3.84, z, 7.5, 1.86, 0.18, white, 'dispatch', 3, PI / 2);
  b.box(front, 4.85, z, 0.56, 0.16, 7.8, 0xd78545);
  for (const i of [-1, 0, 1]) {
    const slot = z + i * 2.34;
    b.box(front + 0.04, 1.96, slot, 0.13, 1.62, 2.2, 0xf4bf85, 'glass1', 1);
    b.box(front + 0.13, 1.12, slot, 0.36, 0.11, 2.32, steel);
    b.box(front + 0.14, 2.66, slot, 0.12, 0.06, 1.98, 0xffc279, 'flat', 3);
    b.box(front + 0.12, 1.94, slot, 0.05, 1.49, 0.045, dark);
    // The slips behind the counter continue the scene into the receipt.
    b.box(front + 0.115, 1.62, slot + 0.45, 0.025, 0.52, 0.38, 0xdad1b3);
    b.box(front + 0.135, 1.85, slot + 0.45, 0.025, 0.07, 0.18, 0xd49351);
    for (const y of [1.54, 1.61, 1.68]) b.box(front + 0.138, y, slot + 0.45, 0.012, 0.018, 0.23, 0x626577);
  }
  for (const side of both) {
    b.box(x, 2.36, z + (side * d) / 2, 2.86, 0.3, 0.07, 0xffae56, 'flat', 3);
    b.box(front + 1.61, 0.138, z + side * 3.7, 2.55, 0.018, 0.12, 0xe7b568);
  }
}
function gantry(b: Sector, x: number, z: number, rand: () => number) {
  const orange = 0xb76139;
  // Steel A-frame on four rails, braced boom, operator cabin and hoist.
  for (const s of both) {
    b.box(x, 0.155, z + s * 19, 60, 0.068, 0.58, steel);
    for (const t of both) {
      const q = x + t * 15,
        v = z + s * 19;
      b.block(q, v, 4.8, 2.86, 2.45, dark, 'steel');
      b.beam([q, 1.8, v], [q, 25.44, z + s * 10], 1.68, orange, 0);
      b.beam([q, 20, z + s * 12], [x, 26, z + s * 10], 0.58, orange, 0);
      b.beam([q, 25.1, z + s * 10], [q, 45, z], 0.92, orange, 0);
      b.beam([q, 44.9, z], [q, 24, z + s * 32], 0.18, steel, 0);
      b.cylinder(q, 45.6, z, 0.57, 0.52, 0.57, 0xff603e, 'flat', 3);
    }
    b.box(x, 25.16, z + s * 10, 32.27, 2.49, 1.15, orange);
    b.box(x + s * 15, 25.77, z - 1, 2.25, 2.17, 66, orange);
    for (let k = -5; k < 5; k++) {
      const v = z + k * 6;
      b.beam([x + s * 14, 26.91, v], [x + s * 16, 26.91, v + 5.86], 0.21, steel);
    }
  }
  b.box(x, 25.7, z + 3, 30, 2, 2.16, orange);
  b.box(x + 10, 23.43, z + 3, 3.8, 3.15, 3.19, white, 'glass1', 1);
  for (const s of both) b.box(x + s * 4, 16.7, z + 3, 0.11, 16.6, 0.11, dark);
  b.box(x, 8.6, z + 3, 10, 0.93, 3, orange);
  const dispatch = z === booth.z && x === landmarks[0]!.x;
  b.box(x, 6.67, z + 3, 11.8, 2.89, 3.73, dispatch ? 0xc5412d : 0x385460, 'cargo');
  if (dispatch) dispatchWindow(b);
  b.plaque(x + 16.2, 25.69, z, 17, 2.25, 4);
  for (const s of both) for (const t of both) containers(b, x + s * 23, z + t * 11, rand);
}
function industrial(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  b.box(x, 0.128, z, 67, 0.014, 67, 0x787a76, 'render');
  for (let i = -3; i <= 3; i++)
    for (const s of both) b.box(x + i * 7.7, 0.147, z + s * 28, 0.14, 0.014, 8.7, 0xd5b277);
  if (kind === 'crane') gantry(b, x, z, rand);
  if (kind === 'warehouse') warehouse(b, x, z, rand);
  if (kind === 'depot') {
    warehouse(b, x - 17, z, rand, true);
    for (const t of [-1, 0, 1]) containers(b, x + 20, z + t * 17, rand, 4);
  }
  if (kind === 'tanks') {
    for (const s of both)
      for (const t of both) {
        const u = x + 15 * s,
          v = z + 15 * t,
          h = 10 + rand() * 12;
        b.cylinder(u, h * 0.5 + 0.11, v, 24, h, 24, 0xc5c3b9, 'steel');
        for (const y of [h * 0.08, h * 0.77, h]) b.cylinder(u, y + 0.11, v, 24.25, 0.68, 24.25, clay);
        b.cylinder(u, h + 0.37, v, 23.15, 1, 23.15, 0x999c98);
        b.cylinder(u, h + 1.19, v, 5, 0.8, 5, steel);
        for (let j = -2; j <= 2; j++) {
          const d = 4.8 * (Math.abs(j) - 0.5);
          b.collider(u + j * 4.8, v, 4.8, 2 * Math.sqrt(144 - d * d), h + 1);
        }
        b.plaque(u + 12.08, h * 0.55, v, 7, 1.95, 6);
        b.cylinder(u - 10, h * 0.66 + 1.3, v - 9, 0.52, h * 1.34, 0.52, dark);
      }
    b.cylinder(x, 19.1, z, 3.8, 38, 3.8, 0xdfd9c9, 'steel');
    b.collider(x, z, 3.65, 3.65, 38);
    for (const y of [25, 30, 35]) b.cylinder(x, y, z, 3.89, 2.5, 3.89, 0xab5145);
    b.cylinder(x, 38.3, z, 1.13, 0.74, 1.13, 0xff5246, 'flat', 3);
  }
}

function landmark(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  const museum = kind === 'museum',
    aquaHall = kind === 'aquarium';
  const entry = z + (museum ? 19 : aquaHall ? -18 : 20);
  const front = x + 32;
  const wall = museum ? 0xe4dac3 : aquaHall ? 0x304751 : 0x587564;
  const trim = museum ? 0xba714b : aquaHall ? 0x83cad0 : 0xc7ac6a;
  // Door leaves and the interaction ring are placed by the interior system.
  // The matching east face is 13 m west of the road for all three venues.
  // Recess the jamb by half a metre. The shared doors sit between x - .36
  // and x - .12 at each marker. Keep the collider flush for a smooth approach.
  b.collider(x + 12, entry, 40, 21, 5.2);
  b.box(x + 11.74, 2.66, entry, 39.48, 5.08, 21, wall, 'render');
  b.box(front - 0.26, 4.56, entry, 0.52, 1.28, 4.16, wall, 'render');
  for (const s of both) {
    b.box(front - 0.26, 2.66, entry + s * 6.29, 0.52, 5.08, 8.42, wall, 'render');
    b.box(front, 2.62, entry + s * 6.34, 6.3, 4.9, 0.11, white, 'shop', 2, PI / 2);
    for (let j = 0; j <= 3; j++)
      b.box(front + 0.15, 2.69, entry + s * (3.02 + j * 2.37), 0.47, 5.1, 0.22, trim);
    b.box(front + 0.21, 2.53, entry + s * 2.56, 0.13, 4.78, 0.11, lamp, 'flat', 3);
  }
  b.box(x + 12, 5.26, entry, 42.4, 0.51, 22, trim);
  b.box(front + 0.74, 5.08, entry, 0.1, 0.12, 20, lamp, 'flat', 3);
  b.plaque(front + 0.06, 6.63, entry, 15, 2.27, aquaHall ? 0 : museum ? 1 : 2);
  b.block(x - 18, z, 23, 57, 12.2, wall, 'render');
  if (aquaHall) {
    b.block(x + 9, z + 11, 31, 34, 10.9, 0x2f5863, 'steel');
    b.box(x + 12, 8.62, entry, 39.88, 6.8, 21, 0x57838c, 'steel');
    b.box(x, 12.23, z, 58, 0.6, 57.1, 0x344f5e);
    for (let i = 0; i < 12; i++) {
      const a = (PI * i) / 12,
        mid = a + PI / 24;
      b.box(
        x - 1,
        12.41 + sin(mid) * 12,
        z + cos(mid) * 29,
        56,
        0.95,
        Math.hypot(sin(mid) * 29, cos(mid) * 12) * 0.2675,
        i % 3 ? 0x547582 : 0x436471,
        'steel',
        0,
        0,
        0,
        Math.atan2(cos(mid) * 12, sin(mid) * 29),
      );
      for (const s of both) {
        const point = (t: number) => [x + 27 * s, 12.7 + sin(t) * 12.28, z + cos(t) * 29.5];
        b.beam(point(a), point(a + PI / 12), 0.44, 0x99afb4, 0);
      }
      const h = sin(mid) * 12;
      b.box(
        x + 27.13,
        12.38 + h * 0.5,
        z + cos(mid) * 28.7,
        0.24,
        h,
        Math.max(0.88, sin(mid) * 7.68),
        0x87acb6,
        'glass0',
        1,
      );
    }
    for (let k = -2; k <= 2; k++) {
      const v = z + 11 + k * 6.32;
      b.box(x + 24.62, 6.3, v, 6, 8.17, 0.22, 0x97baca, 'glass1', 1, PI / 2);
      b.cylinder(x + 25.13, 6.13, v - 3.07, 0.45, 11.8, 0.45, aqua);
      b.box(x + 25.38, 6.3, v - 3.07, 0.11, 9.13, 0.082, 0x7adce4, 'flat', 3);
    }
    b.plaque(x + 28.59, 15.4, z, 21, 3.6, 0);
    for (let i = 0; i < 3; i++) {
      const u = x - 22 + i * 8.5;
      b.cylinder(u, 22, z + 13, 2.88, 10.5, 2.88, 0x71898d, 'steel');
      b.cylinder(u, 27.26, z + 13, 3.36, 0.65, 3.36, ivory);
    }
    b.tree(x + 30, z + 20, 7.5, rand);
    b.tree(x + 30, z + 11, 6.25, rand);
  } else if (museum) {
    b.block(x + 5, z - 10, 24, 33, 15, ivory, 'render');
    b.box(x + 12, 9.06, entry, 39.92, 7.23, 21, 0xe3ddce, 'render');
    b.box(x + 5.17, 15.71, z - 2, 52, 6.34, 51, 0xc07756, 'render');
    b.box(x + 5.17, 12.64, z - 2, 52.37, 0.36, 51.45, 0x67422f);
    b.box(x + 5.17, 19.14, z - 2, 52.51, 0.62, 51.73, ivory);
    for (let j = 0; j < 9; j++) {
      const v = z - 25 + j * 6;
      b.box(x + 31.57, 15.76, v, 0.63, 5.82, 0.25, 0xddae76);
      b.box(x + 31.37, 15.77, v + 2.99, 0.14, 4.84, 5.43, 0xbb7553, 'render');
    }
    for (let j = 0; j < 8; j++) {
      const v = z - 26 + j * 4.42;
      b.box(x + 17, 6.38, v, 0.34, 12.4, 4.24, white, 'glass0', 1);
      b.box(x + 18, 6.42, v - 2, 1.83, 12.72, 0.73, ivory);
      b.box(x + 18.95, 6.27, v - 2, 0.12, 11.37, 0.13, lamp, 'flat', 3);
    }
    b.plaque(x + 31.28, 15.74, z - 9, 18, 2.45, 1);
    b.block(x + 25, z - 12, 8.38, 9.3, 1.04, 0xadada4, 'render');
    // Freestanding folded bronze sculpture in the colonnade.
    for (let j = 0; j < 7; j++) {
      const a = j * 0.35;
      b.box(x + 25, 1.77 + j * 1.42, z - 12, 6.7, 1.28, 2.46, j % 2 ? 0x8c5d41 : 0xab7546, 'flat', 0, a);
    }
    for (const dz of [-27, 3]) b.tree(x + 28, z + dz, 7, rand);
  } else {
    b.box(x + 12, 6.69, entry, 39.95, 2.84, 21, wall, 'render');
    b.block(x + 8, z - 11, 32, 38, 7.32, 0x435b4f, 'render');
    // Clerestories with glass gables, slender painted-steel ribs and ridge vents.
    for (let i = -1; i <= 1; i++) {
      const v = z + i * 19;
      for (const s of both)
        b.box(x, 10.91, v + s * 4.84, 57, 0.47, 11.95, 0x8bb4af, 'glass1', 1, 0, 0, s * 0.568);
      for (let j = -5; j <= 5; j++) {
        const u = x + j * 5.6;
        for (const s of both) b.beam([u, 7.69, v + s * 10.32], [u, 14.18, v], 0.26, wall, 0);
      }
      b.box(x, 14.05, v, 57, 0.48, 0.6, 0xccd3bd);
      for (let j = -4; j <= 4; j++) {
        const dv = j * 2.03,
          h = 6.34 * (1 - Math.abs(dv) / 10.3);
        b.box(x + 27.95, 7.61 + h * 0.5, v + dv, 0.16, h, 2.09, 0x839c98, 'glass1', 1);
      }
    }
    for (let i = 0; i < 8; i++) {
      const v = z - 26 + i * 4.46;
      b.box(x + 24.12, 3.84, v, 0.3, 7.33, 4.48, 0xb5c8a6, 'glass1', 1);
      b.box(x + 24.46, 3.91, v - 2.19, 0.43, 7.38, 0.38, wall);
      b.tree(x + 29, z - 27 + i * 4.58, 4.15 + rand() * 2, rand);
    }
  }
  for (const i of [-1, 1]) b.tree(x - 29, z + i * 30, 6.3, rand);
}

function stadium(b: Sector, x: number, z: number) {
  b.box(x, 0.141, z, 33, 0.04, 47, white, 'turf');
  const frame = 0x35424b;
  // The playing field is accessible through a driver-width opening on each
  // side. Level turf and goal posts have independent collision shapes.
  for (const s of both) {
    for (const side of both) {
      const u = x + side * 24.7,
        v = z + s * 13.8;
      b.block(u, v, 11, 18.6, 7.68, 0xb6aa93, 'render');
      b.box(u, 1.77, v, 11.27, 3.15, 18.2, white, 'shop', 2);
      for (let j = 0; j < 8; j++) {
        const row = x + side * (16.41 + j * 1.38);
        b.box(row, 1.15 + j * 0.82, v, 1.58, 0.96, 18.3, j % 3 === 1 ? 0xb2634f : 0x4d7482);
        b.box(row, 1.68 + j * 0.82, v, 1.6, 0.14, 18.31, 0xb6b9a6);
      }
      b.box(u, 10.94, v, 19, 0.6, 22.47, 0xb7bfbf, 'steel', 0, 0, side * 0.14);
      b.box(x + side * 16.1, 9.38, v, 0.16, 0.27, 22.47, lamp, 'flat', 3);
      for (let j = -2; j <= 2; j++) {
        const zz = v + j * 4.36;
        b.beam([x + side * 33, 11.93, zz], [x + side * 15.47, 9.52, zz], 0.22, frame);
        b.beam([x + side * 30, 7.61, zz], [x + side * 33, 12.26, zz], 0.25, frame);
        b.box(x + side * 30.36, 4.16, zz, 0.55, 8.01, 0.38, ivory);
      }
      const a = x + side * 12.9,
        c = z + s * 28;
      b.block(a, c, 17, 8.05, 5.67, 0x7d9297, 'render');
      b.box(a, 4.23, c + s * 4.03, 16.64, 2.28, 0.25, white, 'shop', 2);
      b.box(a, 5.93, c, 17.29, 0.46, 8.42, ivory);
      b.plaque(a, 2.12, c + s * 4.125, 12.26, 1.86, 3, s === 1 ? 0 : 2);
      const poleX = x + side * 29,
        poleZ = z + s * 28;
      b.cylinder(poleX, 10.8, poleZ, 0.42, 21.46, 0.42, frame);
      b.collider(poleX, poleZ, 0.44, 0.44, 21.5, true);
      b.box(poleX, 22, poleZ, 7, 2.45, 0.49, dark);
      for (let i = -3; i <= 3; i++)
        for (const j of both) {
          b.box(poleX + i * 0.91, 22 + j * 0.49, poleZ, 0.77, 0.81, 0.62, 0xfff4d2, 'flat', 3);
        }
      b.box(x + side * 3.5, 1.39, z + s * 21.6, 0.18, 2.49, 0.18, ivory);
      b.collider(x + side * 3.5, z + s * 21.6, 0.18, 0.18, 2.69, true);
    }
    b.box(x, 2.63, z + s * 21.6, 7.18, 0.18, 0.18, ivory);
    b.box(x + s * 29, 9.42, z, 1.25, 3.32, 18.8, frame);
    b.plaque(x + s * 29.7, 9.47, z, 17.9, 2.86, 3, s);
    b.box(x, 7.48, z + s * 28.5, 20, 3.49, 0.95, dark);
    b.plaque(x, 7.48, z + s * 29, 19, 2.92, 3, s === 1 ? 0 : 2);
  }
}
function beacon(b: Sector, x: number, z: number, rand: () => number) {
  b.box(x, 0.126, z, 65, 0.014, 65, 0x798266, 'grass');
  for (const i of both) {
    b.box(x + 18 * i, 0.14, z, 26, 0.025, 4.3, 0xd1c7ae, 'render');
    b.box(x, 0.145, z + 18 * i, 4.3, 0.025, 26, 0xd1c7ae, 'render');
    b.tree(x + 20 * i, z + 20, 7.6, rand);
    b.tree(x + 19 * i, z - 17, 6.6, rand);
    streetLight(b, x + 26 * i, z + 4);
    bench(b, x + 22 * i, z - 6, i);
  }
  b.cylinder(x, 0.32, z, 20, 0.42, 20, 0x767774, 'render');
  for (let i = -3; i <= 3; i++) b.collider(x + i * 2.6, z, 2.63, 2 * Math.sqrt(100 - (i * 2.6) ** 2), 37);
  for (let i = 0; i < 8; i++) {
    const radius = 15.8 - i * 1.1;
    b.cylinder(
      x,
      2.41 + i * 3.8,
      z,
      radius,
      3.86,
      radius,
      Math.floor(i / 2) % 2 ? 0xb5473b : 0xefe7d4,
      'render',
    );
    b.box(x + radius * 0.5, 2.48 + i * 3.8, z, 0.13, 2.15, 1.24, dark);
  }
  b.cylinder(x, 30.98, z, 12.5, 1.2, 12.5, steel);
  b.cylinder(x, 33.4, z, 7.41, 4.4, 7.41, lamp, 'flat', 3);
  for (let k = 0; k < 16; k++) {
    const a = (tau * k) / 16;
    b.box(x + 5.9 * sin(a), 32.33, z + 5.9 * cos(a), 0.15, 1.56, 0.15, steel);
    if (k % 2 === 0) b.box(x + 3.66 * sin(a), 33.48, z + 3.66 * cos(a), 0.26, 4.2, 0.26, dark);
  }
  for (let k = 0; k < 6; k++)
    b.cylinder(x, 35.8 + k * 0.42, z, 9.4 - 1.57 * k, 0.45, 9.4 - 1.57 * k, 0x884b3f);
  b.cylinder(x, 39.82, z, 0.29, 4.1, 0.29, steel);
  b.cylinder(x, 41.95, z, 0.38, 0.43, 0.38, 0xff6054, 'flat', 3);
}
function park(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  b.box(
    x,
    0.13,
    z,
    65,
    0.024,
    65,
    kind === 'plaza' ? 0xc5b8a9 : 0x748364,
    kind === 'plaza' ? 'render' : 'grass',
  );
  b.box(x, 0.147, z, 65, 0.018, 4.7, 0xd9cbb7, 'render');
  b.box(x, 0.15, z, 4.7, 0.023, 65, 0xd9cbb7, 'render');
  rows(b, x, z, 28.3, rand, 6);
  for (const s of both) {
    streetLight(b, x + 25 * s, z + 3.5);
    bench(b, x + s * 29.3, z - 11.6, s);
    bench(b, x + s * 29.3, z + 11.6, s);
    for (const t of both) {
      const u = x + s * 15,
        v = z + t * 15;
      if (kind === 'forest') {
        for (let k = 0; k < 7; k++) b.tree(u + rand() * 16 - 8, v + rand() * 16 - 8, 8 + rand() * 6, rand);
      } else {
        const leaf = kind === 'garden' || kind === 'reservoir' ? 0x8b9173 : 0x778466;
        b.box(u, 0.161, v, 19, 0.037, 19, leaf, 'grass');
        for (const j of both) {
          hedge(b, u + s * 8.35, v + j * 3.94, 0.86, 7.21, 0.67);
          hedge(b, u + j * 3.94, v + t * 8.35, 7.21, 0.86, 0.67);
          b.tree(u + j * 4, v - j * 4, 5 + rand() * 2.7, rand);
        }
      }
    }
  }
  if (kind === 'plaza' || kind === 'reservoir') {
    if (kind === 'reservoir') {
      for (const s of both)
        for (const t of both) {
          b.block(x + s * 6, z + t * 6, 1, 1, 24, steel);
          b.beam([x + s * 6, 1, z + t * 6], [x - s * 6, 18, z + t * 6], 0.34, dark);
          b.beam([x + s * 6, 1, z + t * 6], [x + s * 6, 18, z - t * 6], 0.34, dark);
        }
      b.collider(x, z, 12.4, 12.4, 31);
      b.cylinder(x, 24.8, z, 19, 10.3, 19, 0x94a1a2, 'steel');
      for (let k = 0; k < 6; k++)
        b.cylinder(x, 30.14 + k * 0.65, z, 20 - k * 3.4, 0.71, 20 - k * 3.4, 0x566360);
      b.plaque(x + 9.59, 24.61, z, 8.5, 2.34, 13);
    } else {
      b.cylinder(x, 0.43, z, 13, 0.66, 13, 0xbcae97);
      b.collider(x, z, 12.3, 12.3, 8);
      b.cylinder(x, 0.78, z, 11.7, 0.17, 11.7, 0x658c91, 'flat', 1);
      b.cylinder(x, 3.1, z, 1.38, 5, 1.38, 0x726a61);
      for (const y of [2.8, 4.9, 6.8]) b.cylinder(x, y, z, 8 - y, 0.55, 8 - y, 0xb6b1a1);
      for (let k = 0; k < 12; k++) {
        const a = (tau * k) / 12;
        b.beam(
          [x + 2.56 * cos(a), 3.01, z + 2.56 * sin(a)],
          [x + 2.84 * cos(a), 0.81, z + 2.84 * sin(a)],
          0.075,
          0x98bdc1,
        );
      }
    }
  }
}
function recreation(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  b.box(x, 0.13, z, 66, 0.024, 66, 0xb9b7a7, 'render');
  const pool = kind === 'pool';
  for (const s of both) {
    const u = x + s * 14;
    b.box(u, 0.155, z, 23, 0.028, 43, pool ? 0x50858e : 0x597b73, 'flat', pool ? 1 : 0);
    b.box(u, 0.172, z, 20, 0.016, 37, pool ? 0x608e99 : 0x607e94, 'flat', pool ? 1 : 0);
    for (const t of both) {
      b.box(u + t * 9.42, 0.183, z, 0.13, 0.011, 36.2, ivory);
      b.box(u, 0.183, z + t * 18, 18.82, 0.011, 0.14, ivory);
      if (!pool) b.box(u, 0.184, z + t * 9.8, 18.8, 0.012, 0.14, ivory);
    }
    if (pool) {
      for (let i = -2; i <= 2; i++) b.box(u + i * 3.33, 0.184, z, 0.25, 0.012, 36, 0x234762);
      b.collider(u, z, 22.9, 42.9, 0.12);
    } else {
      b.box(u, 0.66, z, 20.7, 1.08, 0.098, 0x374446, 'steel');
      b.box(u, 1.25, z, 21.2, 0.11, 0.13, ivory);
      b.collider(u, z, 21.24, 0.17, 1.24);
    }
    for (const t of both) {
      b.tree(u + t * 6.6, z + 28, 8.4, rand);
      b.tree(u + t * 6.6, z - 28, 6.5, rand);
    }
    if (pool) {
      b.box(x + s * 29, 4.38, z, 0.53, 1.58, 10.46, steel);
      b.plaque(x + s * 29.33, 4.48, z, 9.97, 1.36, 15, s);
      for (const t of both) b.block(x + s * 29, z + t * 4.61, 0.21, 0.21, 4.71, ivory);
    } else bench(b, x + s * 29, z, s);
  }
}

const runwayPaint = 0xe9e6cf,
  safety = 0xe7ad3a,
  lagoon = 0x297f85;

function aircraft(b: Sector, x: number, z: number, airborne = false, paint = 0x13526e) {
  // Regional twinjet pointing north. Local Y on the lathed fuselage becomes
  // its longitudinal axis. Each landing tyre rests on the concrete apron.
  const y = 3.09;
  const part = (
    kind: keyof typeof shapes,
    u: number,
    h: number,
    v: number,
    w: number,
    l: number,
    d: number,
    color: number,
    rx = 0,
    ry = 0,
    band = 0,
    lit = 0,
  ) => {
    b.add(kind, x + u, y + h, z + v, w, l, d, color, 'flat', lit, ry, 0, rx, band);
  };
  part('jet', 0, 0, 0, 3.33, 28, 3.33, 0xe8e4dc, PI / 2);
  part('wing', 0, -0.46, 0.68, 29, 9.11, 7.6, ivory, PI / 2);
  part('wing', 0, 0.74, 11.4, 11.8, 3.47, 4.6, paint, PI / 2);
  part('fin', 0, 0.66, 10.81, 6.15, 5.45, 9, paint, 0, PI / 2);
  part('box', 0, 0.26, -12.51, 2.23, 0.67, 1.09, 0x172936);
  for (const s of both) {
    part('box', s * 0.94, 0.36, -11.94, 0.14, 0.52, 1.65, 0x152433, 0, s * 0.39);
    part('box', s * 1.639, -0.24, -1.48, 0.089, 0.26, 16.75, paint);
    for (let i = 0; i < 21; i++) {
      part('box', s * 1.63, 0.29, -8.9 + i * 0.738, 0.081, 0.385, 0.292, 0x172e3a, 0, 0, 2);
    }
    for (const end of [-9.69, 6.82]) {
      part('box', s * 1.632, 0.025, end, 0.105, 1.46, 0.694, steel, 0, 0, 2);
      part('box', s * 1.68, 0.025, end, 0.05, 1.35, 0.621, ivory, 0, 0, 2);
    }
    part('round', s * 4.53, -1.44, -1.73, 1.91, 3.58, 1.91, paint, PI / 2);
    part('round', s * 4.53, -1.44, -3.48, 1.98, 0.24, 1.98, ivory, PI / 2);
    part('round', s * 4.53, -1.44, -3.62, 1.66, 0.087, 1.66, 0x161e25, PI / 2);
    part('round', s * 4.53, -1.44, -3.701, 0.46, 0.28, 0.46, steel, PI / 2);
    part('round', s * 4.53, -1.44, 0.27, 1.32, 0.61, 1.32, dark, PI / 2);
    part('box', s * 4.53, -0.78, -0.46, 0.41, 0.63, 2.9, steel);
    part('box', s * 14.1, 0.01, 4.21, 0.13, 1.11, 1.49, paint, 0.38);
    part('box', s * 14.1, 0.48, 4.36, 0.186, 0.16, 0.86, s < 0 ? 0xf8442d : 0x52ffb1, 0.38, 0, 0, 3);
  }
  if (airborne) return;
  for (const [u, v] of [
    [-2.57, 2.25],
    [2.57, 2.25],
    [0, -9.92],
  ]) {
    part('round', u!, -1.75, v!, 0.19, 2.08, 0.19, steel);
    for (const side of both)
      part('round', u! + 0.21 * side, -2.53, v!, 0.86, 0.29, 0.86, 0x222634, 0, PI / 2);
    b.collider(x + u!, z + v!, 0.97, 0.87, 2.69);
  }
  b.collider(x, z - 1, 3.19, 23.4, 4.72);
  for (const side of both) b.collider(x + side * 4.53, z - 1.61, 1.85, 4.04, 2.63);
}

function airport(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  const oceanBlue = 0x235571;
  // Leave the 2.5 m perimeter as uninterrupted pedestrian pavement.
  b.box(x, 0.116, z, 67, 0.016, 67, 0xb7b9b5, 'render');
  if (kind === 'runway') {
    b.box(x, 0.146, z, 38, 0.024, 71.94, 0x484e54);
    for (const s of both) {
      b.box(x + s * 17, 0.166, z, 0.25, 0.013, 71.94, ivory);
      for (let j = -3; j <= 3; j++) {
        b.box(x + 18.25 * s, 0.225, z + j * 10, 0.32, 0.15, 0.41, 0xa6e5fc, 'flat', 3);
        b.box(x + 17.38 * s, 0.174, z + j * 10, 0.58, 0.027, 1.9, safety);
      }
      if (z === -225 || z === -675) {
        for (let j = 0; j < 5; j++)
          b.box(x + (j * 2.61 + 3.22) * s, 0.169, z + (z === -225 ? 24 : -24), 1.72, 0.023, 15, ivory);
      } else {
        for (let j = 0; j < 2; j++) b.box(x + (j * 2.6 + 9.61) * s, 0.169, z + 19, 1.6, 0.026, 9.4, ivory);
      }
    }
    for (let j = -2; j <= 2; j++) b.box(x, 0.17, z + j * 14, 0.77, 0.028, 8.1, runwayPaint);
    return;
  }
  if (kind === 'apron' || kind === 'cargoBay') {
    const parkX = x + 8;
    aircraft(b, parkX, z, false, kind === 'cargoBay' ? 0xbb582c : oceanBlue);
    for (const s of both) {
      b.box(parkX + 17 * s, 0.155, z, 0.18, 0.019, 49, safety);
      b.box(parkX, 0.155, z + 24 * s, 34, 0.019, 0.18, safety);
      b.box(x - 19, 0.16, z + 22 * s, 18, 0.03, 1.5, 0xdbb230);
    }
    b.box(parkX, 0.159, z, 0.211, 0.021, 58, safety);
    // Baggage cart train with low raised sides.
    for (let i = -2; i <= 2; i++) {
      const v = z + i * 4.29;
      b.block(x - 18, v, 2.12, 3.54, 0.43, dark);
      b.box(x - 18, 1.24, v, 1.93, 1.48, 3.25, i % 2 ? 0xa49b83 : oceanBlue, 'cargo');
      for (const s of both) b.box(x - 18 + s * 1.03, 0.66, v, 0.081, 0.22, 3.43, ivory);
    }
    return;
  }
  if (kind === 'control') {
    b.block(x, z, 23, 21, 6.38, ivory, 'render');
    b.cylinder(x, 18, z, 8.2, 35, 8.2, ivory, 'steel');
    for (const s of both) b.box(x + s * 3.95, 18, z, 0.49, 28, 2.73, oceanBlue);
    for (let i = 0; i < 5; i++)
      b.cylinder(x, 32.7 + i * 0.79, z, 9.8 + i * 2.01, 0.84, 9.8 + i * 2.01, steel);
    b.cylinder(x, 38.13, z, 16.51, 4.04, 16.51, 0xabccde, 'glass0', 1);
    for (let k = 0; k < 16; k++)
      b.box(x + 8.12 * cos((k * PI) / 8), 38, z + 8.12 * sin((k * PI) / 8), 0.23, 4.29, 0.23, ivory);
    b.cylinder(x, 40.45, z, 18.79, 0.66, 18.79, ivory);
    b.cylinder(x, 40.88, z, 18.84, 0.23, 18.84, 0xe7cb95, 'flat', 3);
    b.cylinder(x, 42.13, z, 12.15, 2.5, 12.15, oceanBlue);
    b.cylinder(x, 46.54, z, 0.43, 7.18, 0.43, white);
    b.cylinder(x, 50.22, z, 0.49, 0.45, 0.49, 0xff3d26, 'flat', 3);
    b.plaque(x + 11.61, 4.11, z, 15.23, 2.16, 16);
    for (const s of both) for (let j = -2; j <= 2; j++) streetLight(b, x + 27 * s, z + j * 14.5, 7.8);
    return;
  }
  if (kind === 'hangar') {
    b.block(x - 9, z, 34, 54, 12.44, 0xb3b4ad, 'steel');
    b.box(x + 8.14, 5.02, z, 0.34, 9.61, 45.7, ivory, 'garage');
    b.plaque(x + 8.27, 11.23, z, 20.48, 2.21, 19);
    for (let i = -4; i <= 4; i++) {
      const a = 0.24 * i;
      const cap = 7.28 + 9.7 * cos(a);
      b.box(x - 9, cap, z + 32 * sin(a), 35, 0.63, 8.07, 0x788489, 'steel', 0, 0, 0, a * 0.38);
      b.box(x - 9, (cap + 12) * 0.5, z + 32 * sin(a), 33.94, cap - 12, 7.92, 0xb3b4ad, 'steel');
    }
    for (const s of both)
      for (let j = -2; j <= 2; j++)
        b.box(x - 9 + j * 8.23, 6.92, z + s * 27.33, 0.61, 13.63, 0.92, oceanBlue);
    return;
  }
  // The airline terminal is built from a glazed hall and folded steel canopy.
  b.box(x - 5, 6.71, z, 39, 13.26, 55, white, 'glass0', 1);
  b.collider(x - 4.41, z, 40.26, 55, 13.48);
  for (let j = -6; j <= 6; j++) {
    const cap = 14.24 + 2.74 * cos(j * 0.24);
    b.box(x - 5, (cap + 13) * 0.5, z + j * 4.45, 38.97, cap - 12.98, 4.45, 0x9bb4bd, 'glass0', 1);
    b.box(x + 19.39, cap - 0.86, z + j * 4.45, 10.31, 0.43, 0.44, steel);
  }
  for (const s of both) {
    b.box(x + 14.6, 7.17, z + s * 14.38, 0.36, 13.2, 26.5, white, 'glass1', 1);
    b.box(x + 15, 5.141, z + s * 13.75, 3.88, 0.35, 27.49, oceanBlue);
    b.box(x + 15.07, 12.69, z + s * 13.74, 2.3, 0.63, 27.36, ivory);
    b.box(x + 16.94, 5.17, z + s * 13.75, 0.081, 0.22, 27.43, lamp, 'flat', 3);
    for (let i = 0; i < 5; i++) {
      const v = z + s * (3.05 + i * 5.93);
      b.box(x + 14.93, 6.89, v, 0.46, 13.86, 0.74, ivory);
      b.beam([x + 15.52, 4.87, v], [x + 23.94, 14.28, v], 0.38, ivory, 0);
      b.beam([x + 14.92, 10.1, v], [x + 22.38, 14.19, v], 0.39, steel, 0);
      b.box(x + 14.87, 2.45, v - 1.81 * s, 0.18, 4.45, 3.25, white, 'shop', 2);
    }
    for (let j = 0; j < 3; j++) b.box(x + 24, 0.18, z + s * (10 + j * 6.3), 10, 0.038, 0.22, runwayPaint);
    b.plaque(x + 15.19, 3.72, z + s * 7.25, 8.05, 1.45, 17);
    b.box(x - 4, 5.89, z + s * 28, 40, 1.23, 1.13, ivory);
  }
  for (let j = -6; j <= 6; j++) {
    const h = 14.4 + 2.74 * cos(j * 0.24);
    b.box(
      x,
      h,
      z + 4.61 * j,
      51,
      0.55,
      4.88,
      j % 2 ? ivory : 0xadbabc,
      'steel',
      0,
      0,
      -0.027,
      0.15 * sin(j * 0.24),
    );
    b.box(x + 25.48, h - 0.13, z + 4.61 * j, 0.14, 0.39, 4.85, lamp, 'flat', 3, 0, 0, 0.15 * sin(j * 0.24));
  }
  b.box(x + 15.11, 9.66, z, 0.71, 4.31, 25.44, oceanBlue);
  b.plaque(x + 15.54, 9.66, z, 24.64, 3.86, 16);
  b.box(x + 15.01, 2.11, z, 1.22, 4.05, 6.14, steel, 'glass1', 1);
  b.box(x + 15.49, 4.36, z, 2.72, 0.36, 6.78, oceanBlue);
  for (let j = -2; j <= 2; j++) b.box(x + 22, 0.172, z + j * 0.96, 12.8, 0.021, 0.55, runwayPaint);
}

function windFarm(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  b.box(x, 0.124, z, 64, 0.014, 64, 0x807d64, 'grass');
  if (kind === 'solar') {
    for (let i = -3; i <= 3; i++)
      for (let j = -2; j <= 2; j++) {
        const u = x + i * 8.81,
          v = z + j * 11.59;
        b.block(u, v, 0.55, 0.65, 2.28, steel);
        b.box(u, 2.31, v, 8.37, 0.27, 6.44, 0x7599b5, 'glass0', 1, 0, 0, -0.28);
        b.beam([u - 3.72, 1.49, v - 2.81], [u + 3.72, 1.49, v - 2.81], 0.132, ivory);
      }
    return;
  }
  if (kind === 'industrialStacks') {
    b.block(x - 3, z, 35, 46, 11.6, steel, 'brick');
    for (let i = -1; i <= 1; i++) {
      const v = z + i * 14,
        h = 48 + rand() * 14;
      b.cylinder(x - 5, h / 2, v, 4.1, h, 4.1, 0xbab2a0, 'steel');
      for (let j = 0; j < 4; j++) b.cylinder(x - 5, h - 1.83 - 6.21 * j, v, 4.24, 3.35, 4.24, 0xb8492c);
      b.cylinder(x - 5, h, v, 4.29, 0.34, 4.29, dark);
      b.cylinder(x - 5, h + 0.14, v, 3.44, 0.2, 3.44, 0x251c1e);
      b.cylinder(x + 8, 14.21, v, 9.09, 7.79, 9.09, ivory, 'steel');
    }
    return;
  }
  b.box(x, 0.14, z, 62, 0.02, 5.2, 0xada392, 'render');
  const turbines =
    x === -675 && z === -675
      ? [[0, 0, 56, 24]]
      : [
          [-12, -15, 42, 15],
          [14, 15, 36, 13],
        ];
  for (const [u, v, h, r] of turbines) {
    const px = x + u!,
      pz = z + v!;
    b.cylinder(px, 1.01, pz, 5.54, 1.82, 5.54, steel);
    b.collider(px, pz, 4.69, 4.69, h!);
    b.cylinder(px, h! * 0.5, pz, 2.61, h!, 2.61, 0xe3e2dc);
    for (let k = 1; k <= 4; k++) b.cylinder(px, h! * 0.2 * k, pz, 2.67, 0.19, 2.67, 0xa1a5a3);
    b.box(px - 0.78, h!, pz, 7.64, 3.03, 3.46, ivory);
    b.box(px - 3.97, h! + 0.18, pz, 1.05, 2.81, 3.56, 0xc45638);
    b.cylinder(px - 3.7, h! + 1.66, pz, 0.41, 0.31, 0.41, 0xff2922, 'flat', 3);
    b.add('blade', px + 3.46, h!, pz, r!, r!, r!, ivory, 'flat', 0, PI / 2);
    b.add('round', px + 3.89, h!, pz, 3.41, 2.94, 3.41, 0xd7d2bb, 'flat', 0, 0, PI / 2);
  }
  if (x === -675 && z === -675) {
    b.block(x + 13, z - 14, 8, 17, 5.3, steel, 'steel');
    b.plaque(x + 17.15, 3.12, z - 14, 14, 2.47, 22);
  }
}

function canyon(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  const colors = [0xd98d59, 0xbd6e4c, 0xa95b3c, 0xdf9b69, 0xcd704f, 0x9b583d];
  const tone = () => colors[floor(rand() * colors.length)]!;
  b.box(x, 0.128, z, 70, 0.022, 70, 0xbd805e, 'grass', 4);
  function mesa(u: number, v: number, w: number, h: number, d: number) {
    b.add('cliff', u, 0.11, v, w, h, d, tone(), 'flat', 4, 0, 0, 0, Math.max(w, d) < 3 ? 2 : 0);
    b.collider(u, v, w * 0.79, d * 0.83, h);
  }
  if (kind === 'arch') {
    // The opening faces both approaches. Only its two buttresses are solid.
    b.add('arch', x, 9.1, z, 53, 29, 15.4, 0xc36b49, 'flat', 4, PI / 2);
    for (const s of both) {
      mesa(x, z + s * 19.6, 25, 30, 22);
      mesa(x + s * 7.44, z + s * 23.47, 18, 18, 14);
      mesa(x - s * 5.74, z + s * 22.74, 15, 23, 13);
      streetLight(b, x + 27, z + s * 7, 3.83);
    }
    for (const s of both) b.block(x + 24, z - 15 + s * 6.45, 0.32, 0.46, 4.9, steel);
    b.box(x + 24, 3.87, z - 15, 0.43, 3.31, 14.1, 0x643e2b);
    b.plaque(x + 24.3, 3.86, z - 15, 13.44, 2.7, 21);
  } else if (kind === 'lodge') {
    b.block(x - 8, z - 5, 31, 35, 5.2, 0xe9b684, 'brick');
    b.box(x - 8, 5.49, z - 5, 34, 0.62, 37, 0x765141, 'roof');
    b.box(x - 8, 6.12, z - 5, 29, 0.85, 33, 0xebbd86);
    b.box(x + 8, 2.48, z - 5, 1.19, 3.97, 26, white, 'shop', 2);
    b.box(x + 9.51, 4.81, z - 5, 6.43, 0.44, 32, 0x80564c);
    b.plaque(x + 12.76, 5.45, z - 5, 15.1, 2.39, 21);
    for (const s of both) b.block(x + 12, z - 5 + s * 14.38, 0.54, 0.54, 4.88, 0x5e4735);
    for (let i = -2; i <= 2; i++) b.box(x + 21, 0.153, z + 5.2 * i, 12, 0.031, 0.21, ivory);
    mesa(x - 8, z + 23, 22, 7.4, 13);
  } else if (kind === 'mesa' || kind === 'butte') {
    const h = (kind === 'butte' ? 49 : 21) + rand() * 29;
    const u = x + rand() * 14 - 7,
      v = z + rand() * 14 - 7;
    mesa(u, v, 24 + rand() * 13, h, 28 + rand() * 11);
    for (let j = 0; j < 6; j++) {
      const a = (tau * j) / 6 + rand() * 0.55;
      const size = 8 + rand() * 12;
      mesa(x + cos(a) * 17.1, z + sin(a) * 17.1, size, 4 + rand() * h * 0.53, size * 0.87);
    }
  } else {
    for (let j = 0; j < 4; j++)
      mesa(x + rand() * 37 - 18, z + rand() * 38 - 18, 7 + rand() * 9, 1 + rand() * 5, 8 + rand() * 7);
  }
  // Saguaros and loose sandstone along the rim. Keep the centre of the
  // approach clear on each side of the arch.
  for (let j = 0; j < 19; j++) {
    const a = (tau * (j + 0.5)) / 19;
    const u = x + cos(a) * 29.65,
      v = z + sin(a) * 29.65;
    if (kind === 'arch' && Math.abs(v - z) < 9) continue;
    if (j % 4 === 1) {
      const h = 2.33 + rand() * 2.21;
      b.cylinder(u, h / 2 + 0.12, v, 0.45, h, 0.45, 0x546441);
      b.collider(u, v, 0.441, 0.441, h, true);
      for (const s of both) {
        const y = h * (s < 0 ? 0.37 : 0.55);
        b.beam([u, y, v], [u + s * 0.628, y + 0.27, v], 0.27, 0x555f39, 2);
        b.cylinder(u + s * 0.628, y + 0.66, v, 0.298, 0.96, 0.298, 0x677446);
      }
    } else if (j % 4 === 3) mesa(u, v, 1.6, 0.39 + rand() * 0.74, 1.6);
    else b.add('crown', u, 0.49, v, 1.7, 0.89, 1.79, 0x8d8a51, 'grass', 0, 0, 0, 0, 2);
  }
}

function riverfront(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  // Lined spillways at sidewalk level. Walkers can reach the water or
  // cross the promenade between the high-rises without hitting a broad box.
  b.box(x, 0.134, z, 63.18, 0.022, 17.59, lagoon, 'flat', 5);
  for (const s of both) {
    b.block(x + 31.51 * s, z, 0.41, 18, 0.31, 0xb39b7f);
    for (const a of [0.568, 1.078]) b.box(x + 31.51 * s, a, z, 0.136, 0.092, 17.91, steel);
    for (let j = -2; j <= 2; j++) b.box(x + 31.51 * s, 0.647, z + j * 4.42, 0.116, 0.881, 0.131, steel);
    for (let j = -7; j <= 7; j++) if (j) b.box(x + j * 4.47, 0.647, z + s * 8.92, 0.12, 0.881, 0.13, steel);
    for (const side of both) {
      const bank = x + side * 17.65;
      b.block(bank, z + s * 8.92, 27.8, 0.35, 0.28, 0xb39b7f);
      b.box(bank, 0.568, z + 8.92 * s, 27.84, 0.077, 0.11, steel);
      b.box(bank, 1.078, z + 8.92 * s, 27.84, 0.092, 0.12, steel);
      b.tree(x + 27 * s, z + 27 * side, 7.1 + rand() * 3.3, rand);
      streetLight(b, x + 24 * s, z + 11.52 * side, 4.25);
    }
  }
  // Small bridge links the water gardens. Its floor is flush to avoid an
  // animation or collision step along the pedestrian axis.
  b.box(x, 0.155, z, 7.5, 0.016, 17.68, 0xb78a6b, 'roof');
  for (const s of both) {
    b.block(x + 3.72 * s, z, 0.15, 17.81, 1.05, steel);
    b.box(x + 3.72 * s, 1.194, z, 0.22, 0.074, 17.85, lamp, 'flat', 3);
  }
  if (kind === 'twins') {
    for (const s of both) {
      const u = x - 5 * s,
        v = z + 21 * s;
      b.block(u, v, 29.44, 16.21, 6.93, 0xded5c6, 'render');
      b.box(u + 14.85, 2.63, v, 0.31, 4.83, 15.92, white, 'shop', 2);
      b.plaque(u + 14.97, 5.84, v, 12.75, 1.95, 20);
      for (let j = 0; j < 6; j++) {
        const y = 7.1 + j * 17.9,
          face = j % 2 === 0 ? 'glass0' : 'glass1';
        const w = 25 - j * 1.24;
        b.box(u, y + 9, v, w, 17.99, 15.74, white, face, 1);
        b.box(u, y + 17.83, v, w + 0.79, 0.72, 16.5, 0xbabdb8);
        for (const t of both) {
          b.box(u + t * w * 0.5, y + 9, v, 0.65, 18, 15.7, steel, 'glass1', 1);
          for (const k of both) {
            b.box(u + t * w * 0.5, y + 9, v + k * 7.76, 0.83, 18, 0.69, ivory);
            b.box(u + t * (w * 0.5 + 0.439), y + 9, v + k * 7.93, 0.127, 17.94, 0.129, 0xffd689, 'flat', 3);
          }
        }
      }
      b.box(u, 115.6, v, 17.76, 2.86, 16.17, steel);
      b.cylinder(u, 121.88, v, 0.42, 10.3, 0.42, ivory);
      b.cylinder(u, 127, v, 0.48, 0.22, 0.48, 0xff5247, 'flat', 3);
    }
    for (const y of [36, 88]) {
      b.box(x, y, z, 7.11, 5.68, 28, white, 'glass0', 1);
      for (const s of both) b.box(x, y + s * 2.71, z, 8, 0.49, 28, 0xedbf77);
      for (let i = -5; i <= 5; i++)
        for (const s of both) {
          b.beam(
            [x + 3.78 * s, y - 2.71, z + i * 2.31],
            [x + 3.78 * s, y + 2.71, z + i * 2.31 + 2.31],
            0.24,
            ivory,
          );
        }
    }
  } else
    for (const s of both) {
      const v = z + s * 21;
      b.block(x - 7, v, 29, 14, 5.76, 0xb6a993, 'brick');
      b.box(x - 7, 6.22, v, 31, 0.89, 15.2, ivory);
      b.box(x - 7, 3.46, v - s * 7.17, 27, 3.97, 0.37, white, 'shop', 2);
      b.box(x - 7, 5.43, v - s * 7.67, 29, 0.28, 2.2, 0xb07359);
      b.box(x - 7, 8.95, v, 23, 5.23, 9.28, 0xf8ce98, 'glass1', 1);
      b.box(x - 7, 11.89, v, 25, 0.59, 10.25, steel);
      b.tree(x + 17, v, 8 + rand() * 3, rand);
      bench(b, x + 14.44, v + 2.47, -1);
    }
}

function southBay(b: Sector, x: number, z: number, rand: () => number, kind: string) {
  if (kind === 'bungalow') {
    for (const s of both) {
      villa(b, x - 12, z + s * 16, rand, -1);
      hedge(b, x + 14, z + s * 16, 2.15, 15, 1.6);
      for (let i = -1; i <= 1; i++) b.tree(x + 21, z + 17 * s + i * 7, 8 + rand() * 2, rand);
    }
    return;
  }
  const sunStone = 0xefe0bd;
  b.block(x - 12, z, 31, 53, 6.42, 0xe2ba93, 'render');
  for (const s of both) {
    const v = z + s * 17.9;
    b.block(x + 9, v, 19, 13, 6.18, sunStone, 'render');
    b.box(x - 6, 6.54, v, 55, 0.62, 16, sunStone);
    b.box(x - 6, 19.38, v, 46, 25.12, 13.8, white, 'glass1', 1);
    for (let j = 0; j < 8; j++) {
      const y = 7.1 + j * 3.48;
      b.box(x - 6, y, v, 48, 0.46, 16.1, sunStone);
      b.box(x - 6, y + 0.58, v - 7.86 * s, 47, 0.63, 0.13, 0x537675);
      b.box(x - 6, y + 1.03, v - 7.86 * s, 47, 0.09, 0.133, 0xc19962);
    }
    for (let j = -3; j <= 3; j++) b.box(x - 6 + j * 7.6, 19, v - 7.18 * s, 0.34, 26.5, 0.45, ivory);
    b.box(x - 6, 32.32, v, 48, 1.09, 16.13, 0x866345);
    b.tree(x + 26, v, 8 + rand() * 2, rand);
    b.tree(x + 26, z + s * 25, 6 + rand() * 2, rand);
  }
  b.box(x + 3.67, 2.98, z, 0.41, 5.43, 19, white, 'shop', 2);
  b.box(x - 12, 21.71, z, 31, 30.89, 23, white, 'glass1', 1);
  for (let i = -5; i <= 5; i++) b.box(x + 3.55, 21.63, z + i * 2.21, 0.52, 30.81, 0.37, sunStone);
  b.box(x - 12, 37.56, z, 32, 0.91, 25, 0xba8a54);
  b.box(x + 4, 33.81, z, 0.57, 4.83, 20.8, 0x704d41);
  b.plaque(x + 4.38, 33.77, z, 20.16, 4.2, 23);
  b.box(x + 6, 5.78, z, 7, 0.57, 19.87, 0xb18359);
  b.plaque(x + 9.55, 5.86, z, 14.13, 2.17, 23);
  for (const s of both) {
    b.block(x + 9, z + s * 8.81, 0.52, 0.52, 5.68, sunStone);
    // Stepped shallow reflecting pools, bounded by visible raised stone rims.
    b.block(x + 17, z + s * 7.88, 12.76, 5.11, 0.29, 0xe3cda6);
    b.box(x + 17, 0.427, z + s * 7.88, 12.5, 0.038, 4.86, lagoon, 'flat', 5);
    for (let j = 0; j < 3; j++) {
      const u = x + 12 + j * 4.7;
      b.cylinder(u, 1.44, z + s * 7.88, 0.108, 2.07, 0.108, 0xc4e6dd, 'flat', 3);
      b.cylinder(u, 2.32, z + s * 7.88, 0.86, 0.113, 0.86, 0x8cd9d9, 'flat', 3);
    }
  }
}

export function buildExpansion(scene: T.Scene) {
  const { map, coords } = atlas();
  const night = { value: 0 },
    material = finish(map, night, scene),
    canopy = canopyMaterial();
  const colliders: Obstacle[] = [],
    sectors = new Map<number, Sector>(),
    blocks = [];
  for (let x = cityBounds.west + 45; x < 0; x += 90)
    for (let z = cityBounds.north + 45; z < cityBounds.south; z += 90) {
      const kind = parcel(x, z);
      if (kind === 'core') continue;
      blocks.push({ x, z, kind });
      const u = Math.floor(x / 180) * 180 + 90,
        v = Math.floor(z / 180) * 180 + 90;
      const key = u * 10000 + v;
      if (!sectors.has(key)) sectors.set(key, new Sector(u, v, colliders, coords));
      const b = sectors.get(key)!,
        rand = seeded((x + 1100) * 28453 + (z + 600) * 71);
      if (['terminal', 'control', 'apron', 'cargoBay', 'runway', 'hangar'].includes(kind!))
        airport(b, x, z, rand, kind!);
      else if (['wind', 'solar', 'industrialStacks'].includes(kind!)) windFarm(b, x, z, rand, kind!);
      else if (['arch', 'butte', 'mesa', 'lodge', 'scrub'].includes(kind!)) canyon(b, x, z, rand, kind!);
      else if (['twins', 'canal'].includes(kind!)) riverfront(b, x, z, rand, kind!);
      else if (['hotel', 'bungalow'].includes(kind!)) southBay(b, x, z, rand, kind!);
      else if (['aquarium', 'glasshouse', 'museum'].includes(kind!)) landmark(b, x, z, rand, kind!);
      else if (['tanks', 'depot', 'warehouse', 'crane'].includes(kind!)) industrial(b, x, z, rand, kind!);
      else if (['tower', 'mall', 'spire', 'resort'].includes(kind!)) highrise(b, x, z, rand, kind!);
      else if (kind === 'stadium') stadium(b, x, z);
      else if (kind === 'lighthouse') beacon(b, x, z, rand);
      else if (kind === 'tennis' || kind === 'pool') recreation(b, x, z, rand, kind);
      else if (kind === 'villas' || kind === 'orchard') suburb(b, x, z, rand, kind);
      else if (kind === 'market') highrise(b, x, z, rand, 'mall');
      else park(b, x, z, rand, kind!);
    }
  for (const b of sectors.values()) {
    b.build(material, canopy);
    scene.add(b.root);
  }
  const flight = new Sector(0, 0, [], coords);
  aircraft(flight, 0, 0, true, 0x188485);
  flight.build(material, canopy);
  flight.root.name = '云港航班';
  scene.add(flight.root);
  function update(mix: number, p: Point, view?: StreetView) {
    night.value = T.MathUtils.clamp(mix, 0, 1);
    const time = scene.userData.surface?.time.value || 0;
    const eye = scene.userData.aerial || p;
    for (const b of sectors.values()) b.update(eye, time, view);
    // A looping low pass above runway 36. The plane gains altitude as it
    // banks away from the runway and climbs over the offshore mountains.
    const a = (time * tau) / 86,
      s = sin(a),
      c = cos(a);
    const plane = flight.root;
    plane.position.set(-1765 + 280 * c, 41 + 151 * (1 - c), -450 - 520 * s);
    plane.rotation.set(0.26 * s, Math.atan2(280 * s, 520 * c), 0.32, 'YXZ');
    plane.visible = (plane.position.x - eye.x) ** 2 + (plane.position.z - eye.z) ** 2 < 786 ** 2;
  }
  update(0, { x: 4, z: 45 });
  return { colliders, update, blocks };
}
