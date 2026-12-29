import { DistrictView } from './districtView.ts';
import type { StreetView } from './streetView.ts';
import type { Obstacle } from '../../../modules/simulation/sim.ts';
import * as T from 'three';

// A paired wall + cutout texture gives the glazed shop bays a real shift in
// perspective without rendering a second copy of the city or adding draw calls.
export function shopAtlas(scene: T.Scene) {
  if (scene.userData.shopAtlas) return scene.userData.shopAtlas;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 768;
  const a = canvas.getContext('2d')!;
  let seed = 920;
  const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
  function box(c: string | CanvasGradient, x: number, y: number, w: number, h: number) {
    a.fillStyle = c;
    a.fillRect(x, y, w, h);
  }
  function panel(x: number, y: number, w: number, h: number, ...colors: string[]) {
    const gradient = a.createLinearGradient(x, y, x, y + h);
    colors.forEach((c, i) => gradient.addColorStop(i / (colors.length - 1), c));
    box(gradient, x, y, w, h);
  }
  function glow(x: number, y: number, r: number, color: string) {
    const light = a.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, color);
    light.addColorStop(1, 'rgba(255,149,69,0)');
    box(light, x - r, y - r, 2 * r, 2 * r);
  }
  function oval(c: string, x: number, y: number, r: number, d: number, angle = 0) {
    a.fillStyle = c;
    a.beginPath();
    a.ellipse(x, y, r, d, angle, 0, 2 * Math.PI);
    a.fill();
  }
  function plant(x: number, y: number, s: number) {
    a.save();
    a.translate(x, y);
    a.scale(s, s);
    for (let j = 0; j < 26; j++) {
      const t = (random() - 0.5) * 2.26,
        l = 22 + random() * 43;
      const c = ['#313420', '#4c5a26', '#33492e', '#76813c'][j % 4];
      a.save();
      a.rotate(t);
      box('#443423', -1, -l, 2, l);
      oval(c!, 0, -l - 10, 5 + 5 * random(), 18 + random() * 16);
      a.restore();
    }
    panel(-22, -5, 44, 41, '#b18c68', '#643c33');
    box('#dfae7a', -25, -5, 50, 5);
    a.restore();
  }
  for (let i = 0; i < 4; i++) {
    const wood = ['#764430', '#63382c', '#443635', '#764c35'][i]!;
    const trim = ['#e1aa71', '#ffe7a4', '#eeae6f', '#ead2ab'][i];
    const back = ['#42261e', '#215555', '#352e3a', '#ac7957'][i]!;
    for (const near of [false, true]) {
      a.save();
      a.translate(512 * i, near ? 384 : 0);
      a.beginPath();
      a.rect(0, 0, 512, 384);
      a.clip();
      if (!near) {
        panel(0, 0, 512, 384, '#1f1415', back, back, '#362626', '#130e16');
        for (let j = 0; j < 64; j++) {
          box('#351e274a', 8 * j, 0, 1, 355);
          box('#fceed218', 8 * j + 1, 0, 2, 355);
        }
        for (let j = 0; j < 3; j++) {
          const x = 88 + j * 168;
          glow(x, 95, 127, '#f9944d8f');
          panel(x - 73, 46, 146, 228, '#21151b', '#7a43319f', '#2d2024', '#191d23');
          box('#110f17', x - 75, 44, 6, 241);
          box('#edd5896e', x - 77, 44, 2, 241);
          if (i === 3 || (i === 1 && j === 1)) {
            // Restaurant menu, print display and back-lit poster panels.
            box('#221e1e', x - 61, 51, 122, 199);
            panel(x - 56, 57, 112, 188, '#092e3e', '#dd6b47', '#ffdf87');
            oval(trim!, x + 13, 130, 32, 32);
            for (let n = 0; n < 18; n++) box('#143645', x - 56, 152 + n * 5, 112, 1 + n * 0.23);
            a.fillStyle = '#ffe2ac';
            a.textAlign = 'center';
            a.font = 'bold 19px Georgia';
            a.fillText(['COAST', 'RIVIERA', 'MUSE', 'SOL'][i]!, x, 85);
          } else {
            for (let k = 0; k < 4; k++) {
              const y = 103 + 47 * k;
              box('#281e21', x - 68, y, 135, 9);
              box(trim!, x - 68, y, 135, 1);
              box('#ffce89', x - 60, y + 9, 119, 2);
              for (let n = 0; n < 11; n++) {
                const xx = x - 67 + 12 * n;
                const c = ['#3b2820', '#a86736', '#756237', '#24392c', '#542f23'][Math.floor(random() * 5)];
                const h = 14 + random() * 13;
                box(c!, xx + 2, y - h - 2, 10, h);
                box(c!, xx + 5, y - h - 10, 4, 10);
                box(trim!, xx + 5, y - h - 10, 4, 3);
                box(random() < 0.65 ? '#c2ad88' : '#b64328', xx + 3, y - h + 3, 8, h * 0.44);
                box('#ffffff54', xx + 3, y - h - 3, 1, h);
              }
              panel(x - 69, y - 32, 140, 33, '#ffbd592f', '#170f207a');
            }
          }
        }
        box(wood, 0, 273, 512, 69);
        box(trim!, 0, 272, 512, 4);
        for (let j = 0; j < 3; j++) glow(80 + j * 166, 153, 118, '#ffd69359');
        panel(0, 338, 512, 46, '#241a20', '#664840');
      } else {
        // Pendants, furniture and plants occupy a plane inside the volume.
        for (let j = 0; j < 3; j++) {
          const x = 106 + 147 * j,
            y = 64 + 17 * ((i + j) % 2);
          box('#1d1823', x, -5, 2, y);
          glow(x, y + 12, 57, '#ffb041a0');
          if (i === 1 || i === 3) {
            oval('#ffe5a7', x, y + 5, 13, 15);
            oval('#fffed2', x - 2, y + 6, 10, 11);
            box('#a87637', x - 6, y - 13, 12, 7);
          } else {
            box('#29201d', x - 6, y - 18, 12, 17);
            oval('#402f2e', x, y, 25, 13);
            oval('#f2a347', x, y + 6, 25, 7);
            oval('#ffffbf', x, y + 6, 22, 5);
          }
        }
        a.translate(0, 7);
        a.scale(1, 1.077);
        if (i === 1 || i === 2) {
          for (let j = 0; j < 2; j++) {
            const x = 122 + 245 * j;
            for (let k of [-1, 1]) {
              const cx = x + k * 55;
              for (let h of [-1, 1]) box('#291e21', cx + 15 * h, 270, 5, 82);
              box('#783621', cx - 22, 269, 44, 9);
              panel(cx - 23, 199, 46, 41, '#8e542f', '#542e1e');
              box('#311e20', cx - 23, 198, 5, 82);
              box('#311e20', cx + 19, 198, 5, 82);
            }
            box('#2d2122', x - 8, 239, 16, 106);
            oval('#201923', x, 344, 38, 9);
            panel(x - 68, 235, 136, 12, trim!, '#845537', '#352820');
            oval('#432723', x, 230, 7, 12);
            oval('#657838', x, 215, 4, 13, 0.4);
            box('#e8dabe', x + 26, 220, 14, 15);
          }
        } else {
          panel(50, 225, 412, 104, '#301b1e', wood, '#261a1d');
          for (let j = 0; j < 68; j++) box('#1c162453', 52 + 6 * j, 229, 3, 98);
          box('#201d24', 44, 210, 424, 15);
          box(trim!, 46, 211, 420, 3);
          box(trim!, 52, 226, 408, 2);
          box('#1d1721', 54, 325, 404, 27);
          for (let j = 0; j < 4; j++) {
            box('#211d22', 87 + j * 94, 169, 27, 16);
            box('#241d1c', 98 + j * 94, 181, 5, 31);
            box('#e8cbac', 125 + j * 94, 193, 16, 16);
          }
        }
        plant(i % 2 ? 424 : 89, 301, 1.24);
        if (i !== 0) plant(i % 2 ? 60 : 409, 316, 0.86);
      }
      a.restore();
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return (scene.userData.shopAtlas = map);
}

// Intersect the sightline with a shallow room, shade the side returns and
// floor, then composite the lamps and counter at a second, nearer depth.
export const shopShader = `
  uniform sampler2D shopArt;
  uniform sampler2D concreteDetail;
  uniform sampler2D skymap;
  float facadeGrain(vec3 wall,vec3 n) {
    vec2 p=vec2(dot(wall.xz,vec2(1.,-1.)),wall.y+wall.z*abs(n.y));
    float grain=texture2D(concreteDetail,p*.21).r;
    float stain=texture2D(concreteDetail,p*vec2(.061,.015)).g;
    float dust=texture2D(concreteDetail,p*.018+vec2(.3)).r;
    // Moisture streaks under sills and accumulated road dust below the dado.
    float veil=texture2D(concreteDetail,p*vec2(.169,.008)+.16).r;
    float dirt=(1.-smoothstep(.1,1.2,wall.y))*(.25+veil*.9);
    return .648+clamp(grain,.01,.22)*1.55+stain*.98+dust*.63+veil*.42-dirt;
  }
  // Proxy opposite facades projected in world space at street width. The
  // direction changes as the camera moves. East-facing seafront glass sees
  // the open horizon instead of the buildings on the next block.
  vec3 facadeReflection(vec3 ray,vec3 p,vec3 sky,float night) {
    vec3 q=p+ray*(31./max(.35,max(abs(ray.x),abs(ray.z))));
    float u=(q.x-q.z)*.0417;
    float id=floor(u);
    float roof=10.+26.*fract(sin(id*17.117)*72.981);
    float openWater=step(-30.,p.x)*smoothstep(.0,.4,ray.x);
    roof=mix(roof,.2,openWater);
    vec2 a=vec2(u*7.,q.y*.298);
    vec2 pane=abs(fract(a)-.5);
    float aa=min(.2,length(fwidth(a)));
    float windowMask=1.-smoothstep(.32-aa,.417+aa,max(pane.x,pane.y*1.49));
    float lamp=step(.83,fract(sin(dot(floor(a),vec2(3.17,1.374)))*193.112));
    vec3 city=mix(vec3(.124,.135,.147),vec3(.019,.027,.036),night);
    city+=windowMask*((1.-night)*sky*.17+night*lamp*vec3(.63,.36,.146));
    city=mix(city,sky*.41*vec3(.49,.86,.91),openWater);
    city*=.41+.59*smoothstep(-2.,2.,q.y);
    return mix(city,sky,smoothstep(roof-.39,roof+.39,q.y));
  }
  vec3 shopWindow(vec2 uv,float id,vec3 eye,vec3 n,float night,vec3 worldP){
    float face=clamp(dot(eye,n),.012,1.);
    vec2 dir=-vec2(dot(eye,cross(vec3(0.,1.,0.),n)),eye.y)*vec2(.46,.71)/face;
    vec2 wall=(step(vec2(0.),dir)-uv)/(dir+vec2(.000001));
    float depth=clamp(min(wall.x,wall.y),0.,1.);
    vec2 hit=uv+depth*dir;
    vec2 tile=vec2(.25*id,0.);
    vec2 rear=tile+vec2(.25,.5)*clamp(hit,.005,.995)+vec2(0.,.5);
    vec3 light=texture2D(shopArt,rear).rgb;
    if(depth<.999){
      vec2 coord=wall.x<wall.y?vec2(depth,hit.y):vec2(hit.x,depth);
      vec2 grid=abs(fract(coord*vec2(9.,6.))-.5);
      float joint=smoothstep(.432,.499,max(grid.x,grid.y));
      light=vec3(.19,.097,.061)*(.50-.25*joint);
      if(wall.x<wall.y) {
        light*=.5+.7*coord.y;
        light+=vec3(.9,.53,.25)*(1.-smoothstep(.005,.012,abs(coord.y-.79)))*.46;
      }else if(dir.y>0.){
        float disc=length((fract(coord*vec2(4.,2.))-.5)*vec2(.89,1.29));
        light+=vec3(1.3,.91,.45)*(1.-smoothstep(.04,.075,disc));
      }
      light*=.52+.45*depth;
      if(dir.y<0. && wall.y<wall.x)light*=.53+.47*smoothstep(.0,.24,abs(depth-.355));
    }
    vec2 front=uv+dir*.355;
    vec4 layer=texture2D(shopArt,tile+vec2(.25,.5)*clamp(front,.004,.996));
    light=mix(light,layer.rgb,layer.a*step(.355,depth));
    vec3 r=reflect(-eye,n);
    vec3 env=texture2D(skymap,vec2(fract(.553+atan(r.x,-r.z)/6.283),.50+asin(clamp(r.y,-1.,1.))*.318)).rgb;
    env=mix(env,vec3(.021,.037,.073),night);
    vec3 rgb=light*mix(vec3(.99,.91,.80),vec3(1.38,1.16,.94),night);
    env=facadeReflection(r,worldP,env,night);
    float cover=1.-smoothstep(.74,1.,uv.y)*.52;
    rgb*=.56+.35*cover;
    rgb+=env*(.18+.59*pow(1.-face,3.))*cover;
    // Thin gasket shadows and reflections off the bevel at each edge.
    rgb*=.61+.39*smoothstep(.007,.055,min(uv.y,min(uv.x,1.-uv.x)));
    vec2 edge=min(uv,1.-uv);
    float mullion=min(min(edge.x,edge.y*.58),min(abs(fract(uv.x*4.+.5)-.5)*.25,abs(uv.y-.825)*.61));
    vec3 metal=vec3(.015,.018,.023)+env*.062;
    metal+=vec3(.26,.183,.114)*(1.-smoothstep(.0009,.0023,abs(mullion-.007)));
    return mix(metal,rgb,smoothstep(.006,.011,mullion));
  }
`;

// Painted glass, shopfronts and signage share a single atlas with the stucco.
// An inset protects lettering from neighbouring tiles at oblique angles.
function frontageAtlas() {
  const canvas = document.createElement('canvas');
  const size = (canvas.width = canvas.height = 2048);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const tile: Record<string, [number, number, number, number]> = {};
  let seed = 802;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function rect(x: number, y: number, w: number, h: number, fill: string | CanvasGradient) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  function grad(x: number, y: number, w: number, h: number, ...colors: string[]) {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    rect(x, y, w, h, g);
  }
  function paint(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    draw: (w: number, h: number) => void,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draw(w, h);
    ctx.restore();
    tile[id] = [(x + 3) / size, 1 - (y + h - 3) / size, (x + w - 3) / size, 1 - (y + 3) / size];
  }
  function neon(txt: string, x: number, y: number, color: string, font: string, max: number) {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = color;
    ctx.fillStyle = color;
    ctx.shadowBlur = 26;
    ctx.fillText(txt, x, y, max);
    ctx.shadowBlur = 11;
    ctx.fillText(txt, x, y, max);
    ctx.shadowBlur = 5;
    ctx.fillStyle = '#fffbdf';
    ctx.fillText(txt, x, y, max);
    ctx.restore();
  }
  const hue = ['#ff2369', '#00edfe', '#ff913c', '#ff408c', '#4be4ff', '#ff7240', '#fa55ae', '#54f5dc'];
  ['HOTEL', 'AZUL', 'PIER', 'MOTEL', 'OASIS', 'CLUB', 'LUNA', 'PALMS'].forEach((word, i) => {
    paint('v' + i, i * 144, 0, 144, 544, (w, h) => {
      const c = hue[i]!;
      grad(0, 0, w, h, i % 2 ? '#004b66' : '#7b1c49', '#251531', i % 2 ? '#00385a' : '#651b43');
      ctx.shadowBlur = 13;
      ctx.shadowColor = c;
      for (let r of [8, 16]) {
        ctx.lineWidth = r === 8 ? 7 : 3;
        ctx.strokeStyle = r === 8 ? c : '#ffe9bd';
        ctx.strokeRect(r, r, w - 2 * r, h - 2 * r);
      }
      ctx.shadowBlur = 0;
      for (let k = 0; k < word.length; k++)
        neon(word[k]!, w / 2, 30 + ((k + 0.5) * (h - 52)) / word.length, c, 'bold 104px Arial', 86);
    });
  });
  // Two original screen-printed concert posters.
  for (let i = 0; i < 2; i++)
    paint('ad' + i, 1152 + 448 * i, 0, 448, 544, (w, h) => {
      grad(0, 0, w, h, ...(i ? ['#362856', '#ec5790', '#ffc661'] : ['#11797f', '#3fd9be', '#ffe48a']));
      ctx.fillStyle = i ? '#ffe09a' : '#ff8648';
      ctx.beginPath();
      ctx.arc(224, 286, 139, 0, Math.PI * 2);
      ctx.fill();
      for (let j = 0; j < 32; j++) {
        rect(0, 288 + j * 9, w, Math.min(10, 2 + j * 0.34), i ? '#442252' : '#083657');
      }
      neon(i ? 'SOL' : 'AQUA', 224, 101, hue[3 + i]!, 'italic bold 120px Arial', 364);
      neon(i ? 'S U M M E R   T O U R' : 'S U R F   C L U B', 224, 493, hue[3 + i]!, 'bold 29px Arial', 358);
    });
  const shops = [
    'P E L I C A N',
    'A Z U L',
    'BEACH  CLUB',
    'S U N D A Y',
    'O A S I S',
    'TROPICO',
    'CINEMA',
    'PALMS',
    'COFFEE',
    'TACOS',
    'O C E A N',
    'N E O N',
    'L I D O',
    'A R C O',
    'SURF  SHOP',
    'M A R K E T',
  ];
  shops.forEach((word, i) =>
    paint('s' + i, 512 * (i % 4), 544 + 112 * (i >> 2), 512, 112, (w, h) => {
      const c = hue[i % 8];
      grad(0, 0, w, h, '#232235', i % 2 ? '#16434f' : '#592348', '#24162b');
      for (let y of [9, 100]) rect(9, y, w - 18, 4, c!);
      neon(word, 256, 60, c!, i === 0 ? 'bold 71px Georgia' : 'bold 78px Arial', 462);
    }),
  );
  for (let i = 0; i < 4; i++)
    paint('shop' + i, i * 512, 992, 512, 256, (w, h) => {
      grad(0, 0, w, h, '#221825', i % 2 ? '#d3815b' : '#6a5360', '#39273f', '#1e1a2f');
      for (let j = 0; j < 3; j++) {
        const x = 78 + j * 168,
          y = 42 + 23 * rand();
        rect(x, 0, 2, y, '#32202d');
        ctx.shadowBlur = 21;
        ctx.shadowColor = '#ff8246';
        rect(x - 23, y, 46, 9, '#ffdb99');
        rect(x - 16, y - 5, 32, 5, '#ffd296');
        ctx.shadowBlur = 0;
      }
      for (let j = 0; j < 3; j++) {
        for (let k = 0; k < 37; k++) {
          const height = 8 + rand() * 18;
          rect(
            k * 14,
            115 + j * 30 - height,
            3 + rand() * 9,
            height,
            ['#feb35a', '#5c3051', '#cd735c', '#92d7b6'][Math.floor(rand() * 4)]!,
          );
        }
        rect(0, 115 + j * 30, w, 6, '#241426');
      }
      rect(26, 151, w - 52, 46, '#4c2a3e');
      rect(23, 148, w - 46, 5, '#eca574');
      grad(0, 0, w, h, '#29385c77', '#5dc2dc46', '#ff97806e', '#110e27a2');
      for (let j = 0; j < 4; j++) {
        const x = 128 * j;
        rect(x + 2, 5, 120, 217, '#14253b35');
        rect(x + 5, 5, 11, 215, '#ffd5bd24');
        rect(x, 0, 7, h, '#191f32');
        rect(x + 7, 0, 2, h, '#af9c9c');
        rect(x, 40, 128, 5, '#232839');
      }
      rect(0, 232, w, 24, '#212134');
      rect(0, 227, w, 5, '#a47d72');
      rect(0, 0, w, 10, '#10172a');
      if (i > 1) neon(i === 2 ? 'OPEN' : 'F M', 64, 103, hue[i]!, 'bold 29px Arial', 90);
    });
  for (let i = 0; i < 8; i++)
    paint('room' + i, i * 256, 1248, 256, 192, (w, h) => {
      const lit = i > 4;
      rect(0, 0, w, h, '#30232f');
      grad(
        7,
        9,
        w - 14,
        h - 16,
        ...(lit
          ? ['#644350', '#f9a76c', '#f1c68e', '#bb6b53']
          : ['#1b324b', '#5486a3', '#e59991', '#493e54', '#2f314b']),
      );
      for (let k = 0; k < 3; k++) {
        const x = 10 + k * 79;
        rect(x + 3, 14, 68, 165, lit ? '#a0563f44' : '#112b4f66');
        if (rand() < 0.6) {
          const end = 5 + rand() * (lit ? 50 : 110);
          for (let j = 0; j < end; j += 6) rect(x, 12 + j, 78, 4, lit ? '#ffebba88' : '#b1bcc555');
        }
        rect(x - 2, 6, 5, 174, '#292838');
        rect(x + 3, 6, 2, 174, '#d9b695');
      }
      if (lit) rect(90, 41, 72, 7, '#fffbc8');
      rect(5, 54, w - 10, 5, '#212c42');
      rect(2, h - 10, w - 4, 8, '#ceb3a8');
      rect(0, 0, w, 14, '#17132675');
    });
  for (let i = 0; i < 3; i++)
    paint('blind' + i, 512 * i, 1440, 512, 96, (w, h) => {
      for (let j = 0; j < 16; j++)
        grad(
          j * 32,
          0,
          32,
          h,
          ...(j % 2
            ? ['#fff8dc', '#efd5b6', '#fffcf1']
            : i === 0
              ? ['#b82346', '#ec4750', '#c82640']
              : i === 1
                ? ['#009f9d', '#3bc3b2', '#03676a']
                : ['#ff8534', '#ffac4d', '#f97424']),
        );
    });
  // A flat tile in the same texture for walls, extrusions and roofs.
  rect(1536, 1440, 512, 96, 'white');
  tile.flat = [1800 / size, 1 - 1488 / size, 1800 / size, 1 - 1488 / size];
  for (let i = 0; i < 4; i++)
    paint('tower' + i, i * 512, 1536, 512, 512, (w, h) => {
      const bg = ['#26455e', '#35465e', '#674558', '#312c4c'][i]!;
      rect(0, 0, w, h, bg);
      for (let row = 0; row < 8; row++) {
        const y = row * 64;
        const strip = rand() < 0.14;
        for (let col = 0; col < 10; col++) {
          const x = col * 51.2,
            lit = strip || rand() < 0.11;
          const top = ['#437c95', '#4c6b86', '#905b6b', '#473c66'][i];
          const bottom = ['#27475c', '#2d3251', '#473048', '#232345'][i];
          grad(
            x + 1.2,
            y + 2,
            48.8,
            i === 1 ? 43 : 60,
            ...(lit ? ['#ffcd86', '#ff9352', '#914e4d'] : [top!, bottom!]),
          );
          rect(x + 1.2, y + 3, 49, 59, 'rgba(19,17,40,' + rand() * 0.38 + ')');
          if (lit && rand() < 0.7) rect(x + 8, y + 11, 32, 3, '#ffde9c');
          if (rand() < 0.35) rect(x + 3, y + 2, 45, rand() * 20, '#ffc58b29');
          rect(x, y + 49, 51, 13, '#18243c68');
        }
        rect(0, y + 1, w, 2, '#d4bcc235');
      }
    });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, tile };
}

function cityMaterial(map: T.Texture, night: { value: number }, scene: T.Scene) {
  const material = new T.MeshLambertMaterial({ vertexColors: true, map });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCityNight = night;
    shader.uniforms.skymap = { value: scene.userData.skyPhoto || map };
    shader.uniforms.shopArt = { value: shopAtlas(scene) };
    shader.uniforms.concreteDetail = scene.userData.grain ?? { value: scene.userData.paving || map };
    shader.vertexShader =
      'attribute vec2 optics; varying vec2 vOptics;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvOptics = optics;');
    shader.fragmentShader =
      shopShader +
      'uniform float uCityNight; varying vec2 vOptics;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 wall=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
        vec3 worldN=transformNormalByInverseViewMatrix(normal,viewMatrix);
        float patina=facadeGrain(wall,worldN);
        float baseAO=.46+.54*smoothstep(.1,2.65,wall.y);
        float soffit=1.-smoothstep(.0,.63,3.84-wall.y);
        float level=mod(wall.y-4.38+.47,3.35);
        float eyebrow=smoothstep(2.77,3.35,level)*step(4.38,wall.y);
        float shade=1.-.43*max(soffit*step(wall.y,3.86),eyebrow)*(1.-abs(worldN.y));
        outgoingLight *= max(.31,patina)*baseAO*shade;
        outgoingLight += vOptics.x * (diffuseColor.rgb - outgoingLight);
        if (vOptics.y>.0 && vMapUv.y>.390625 && vMapUv.y<.515625 && dot(vViewPosition,vViewPosition)<16384.) {
          float id=floor(vMapUv.x*4.);
          vec2 uv=(vMapUv*2048.-vec2(id*512.+3.,803.))/vec2(506.,250.);
          vec3 interior=shopWindow(clamp(uv,0.,1.),id,normalize(cameraPosition-wall),worldN,uCityNight,wall);
          outgoingLight=mix(interior,diffuseColor.rgb,smoothstep(88.,128.,length(vViewPosition)));
        } else if (vOptics.y > .0) {
          vec3 r = transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition),normal),viewMatrix);
          float rose = exp(-abs(r.y-.08)*5.);
          float fire = pow(max(0.,dot(r,normalize(vec3(.292,.162,-.956)))),22.);
          vec3 skyTint=texture2D(skymap,vec2(fract(.553+atan(r.x,-r.z)/6.283),.5+asin(r.y)*.318)).rgb;
          skyTint=facadeReflection(r,wall,skyTint,uCityNight);
          float f=pow(max(.0,1.-abs(dot(normal,normalize(vViewPosition)))),3.);
          outgoingLight*=.68;
          outgoingLight+=vOptics.y*f*skyTint*.41;
          outgoingLight += vOptics.y * (skyTint * .27 + vec3(.74,.37,.16)*fire);
          if (uCityNight > 0.) {
            vec3 tileColor = diffuseColor.rgb;
            vec3 nightSky = mix(vec3(.005,.011,.038),vec3(.041,.028,.076),rose);
            vec3 unlit = tileColor * vec3(.046,.090,.18) + nightSky * vOptics.y;
            vec3 indoor;
            if (vMapUv.y < .25) {
              // The office atlas contains amber interiors and dark panes.
              float lit = smoothstep(.12,.285,tileColor.r-tileColor.b);
              indoor = mix(unlit,tileColor*vec3(1.47,1.45,1.38),lit);
            } else if (vMapUv.y < .390625) {
              // Three warm room tiles, one cool reading light, four dark.
              float room = floor(vMapUv.x * 8.);
              indoor = unlit;
              if (room > 4.5) {
                vec3 tint = mix(vec3(1.41,1.09,.78),vec3(.78,.83,1.2),(room-5.)*.5);
                indoor = tileColor*tint;
              } else if (room == 2.) {
                indoor = tileColor * vec3(.18,.77,1.18) + nightSky*.56;
              }
            } else {
              indoor = tileColor * vec3(1.49,1.22,1.14) + nightSky*.34;
            }
            outgoingLight = mix(outgoingLight,indoor,uCityNight);
          }
        } else if (vOptics.x > .8) {
          outgoingLight *= 1. + .34 * uCityNight;
        }
        #include <opaque_fragment>`,
      );
  };
  return material;
}

// Local light spill around neon tubes. All quads share one additive draw.
// Normal depth testing keeps the glow behind people, vehicles and walls.
class Neon {
  p: number[] = [];
  tint: number[] = [];
  rim: number[] = [];
  indices: number[] = [];
  add(
    b: Block,
    x: number,
    z: number,
    r: number,
    t: number,
    y: number,
    h: number,
    nx: number,
    nz: number,
    len: number,
    color: number,
    pad: number,
    strength: number,
  ) {
    const start = this.p.length / 3,
      c = pigment(color);
    const a = len / (2 * pad),
      d = h / (2 * pad);
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const px = (u! < 0 ? x : r) + u! * pad * nz + 0.04 * nx;
      const pz = (u! < 0 ? z : t) - u! * pad * nx + 0.04 * nz;
      this.p.push(
        b.x + b.cos * px + b.sin * pz,
        y + h * 0.5 + v! * (h * 0.5 + pad),
        b.z + b.cos * pz - b.sin * px,
      );
      this.rim.push(u! * (a + 1), v! * (d + 1), a, d);
      this.tint.push(Math.sqrt(c.r) * strength, Math.sqrt(c.g) * strength, Math.sqrt(c.b) * strength);
    }
    this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  mesh(night: { value: number }) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    geo.setAttribute('rim', new T.Float32BufferAttribute(this.rim, 4));
    geo.setAttribute('tint', new T.Float32BufferAttribute(this.tint, 3));
    geo.setIndex(this.indices);
    const mat = new T.ShaderMaterial({
      uniforms: { uCityNight: night },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
        uniform float uCityNight;
        attribute vec4 rim;
        attribute vec3 tint;
        varying vec4 vRim;
        varying vec3 vTint;
        void main() {
          vRim=rim;
          vec4 pv=modelViewMatrix*vec4(position,1.);
          vTint=tint*uCityNight*(1.-smoothstep(28.,238.,-pv.z));
          gl_Position=projectionMatrix*pv;
        }`,
      fragmentShader: `
        varying vec4 vRim;
        varying vec3 vTint;
        void main() {
          float d=length(max(abs(vRim.xy)-vRim.zw,vec2(0.)));
          float light=max(0.,1.-d);
          gl_FragColor=vec4(vTint*light*light,1.);
        }`,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.visible = false;
    mesh.name = 'Neon spill';
    return mesh;
  }
}

const colors = new Map();
function pigment(value: number) {
  if (!colors.has(value)) colors.set(value, new T.Color(value));
  return colors.get(value);
}

// One indexed mesh for each block. Local positive Z faces the street.
class Block {
  declare p: number[];
  declare n: number[];
  declare c: number[];
  declare uv: number[];
  declare index: number[];
  private readonly trim: [number, number][] = [];
  declare opt: number[];
  declare x: number;
  declare z: number;
  declare cos: number;
  declare sin: number;
  declare tile: Record<string, [number, number, number, number]>;
  declare neon: Neon;
  private readonly visibility: DistrictView;
  constructor(tile: Record<string, [number, number, number, number]>, neon: Neon, visibility: DistrictView) {
    this.visibility = visibility;
    this.tile = tile;
    this.neon = neon;
    this.p = [];
    this.n = [];
    this.c = [];
    this.uv = [];
    this.index = [];
    this.opt = [];
  }
  at(x: number, z: number, dir: number) {
    this.x = x;
    this.z = z;
    this.cos = [1, 0, -1, 0][dir]!;
    this.sin = [0, 1, 0, -1][dir]!;
  }
  point(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    c: T.Color,
    k: number,
    u: number,
    v: number,
    lum: number,
    glass: number,
  ) {
    this.p.push(this.x + this.cos * x + this.sin * z, y, this.z + this.cos * z - this.sin * x);
    this.n.push(this.cos * nx + this.sin * nz, ny, this.cos * nz - this.sin * nx);
    this.c.push(c.r * k, c.g * k, c.b * k);
    this.uv.push(u, v);
    this.opt.push(lum, glass);
  }
  face(
    x: number,
    z: number,
    r: number,
    t: number,
    y: number,
    h: number,
    col: number,
    texture = 'flat',
    lum = 0,
    glass = 0,
    low = 1,
    high = 1,
    permanent = true,
  ) {
    const uv = this.tile[texture],
      c = pigment(col),
      i = this.p.length / 3;
    if (permanent)
      this.visibility.add(
        this.x + this.cos * x + this.sin * z,
        this.z + this.cos * z - this.sin * x,
        this.x + this.cos * r + this.sin * t,
        this.z + this.cos * t - this.sin * r,
        y,
        h,
      );
    const len = Math.hypot(t - z, r - x);
    const nx = (z - t) / len,
      nz = (r - x) / len;
    if (lum > 0.8) {
      if (texture[0] === 'v' || texture[0] === 's') {
        const tone = hotels[Number(texture.slice(1)) % 8]![2];
        this.neon.add(this, x, z, r, t, y, h, nx, nz, len, tone, texture[0] === 'v' ? 1.7 : 1.15, 0.23);
      } else if (texture === 'flat' && h < 0.31 && len > 4) {
        this.neon.add(this, x, z, r, t, y, h, nx, nz, len, col, 0.86, 0.28);
      } else if (texture === 'flat' && h > 3 && len < 0.25 && nz > 0.95) {
        this.neon.add(this, x, z, r, t, y, h, nx, nz, len, col, 0.58, 0.26);
      }
    }
    this.point(x, y, z, nx, 0, nz, c, low, uv![0], uv![1], lum, glass);
    this.point(r, y, t, nx, 0, nz, c, low, uv![2], uv![1], lum, glass);
    this.point(r, y + h, t, nx, 0, nz, c, high, uv![2], uv![3], lum, glass);
    this.point(x, y + h, z, nx, 0, nz, c, high, uv![0], uv![3], lum, glass);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  front(
    x: number,
    z: number,
    w: number,
    y: number,
    h: number,
    ...args: [number, string?, number?, number?, number?, number?]
  ) {
    this.face(x - w / 2, z, x + w / 2, z, y, h, ...args);
  }
  panel(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, color: number, lum = 0) {
    const u = new T.Vector3().subVectors(b, a),
      v = new T.Vector3().subVectors(d, a);
    const n = u.cross(v).normalize(),
      uv = this.tile.flat,
      start = this.p.length / 3;
    for (const p of [a, b, c, d])
      this.point(p.x, p.y, p.z, n.x, n.y, n.z, pigment(color), 1, uv![0], uv![1], lum, 0);
    this.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  cap(path: number[], y: number, col: number, sign: number) {
    const c = pigment(col),
      uv = this.tile.flat,
      start = this.p.length / 3;
    for (let j = 0; j < path.length; j += 2) {
      this.point(path[j]!, y, path[j + 1]!, 0, sign, 0, c, sign > 0 ? 1 : 0.58, uv![0], uv![1], 0, 0);
      if (j >= 4) {
        const i = start + j / 2;
        if (sign > 0) this.index.push(start, i - 1, i);
        else this.index.push(start, i, i - 1);
      }
    }
  }
  box(
    x: number,
    z: number,
    w: number,
    d: number,
    y: number,
    h: number,
    col: number,
    rad = 0,
    lum = 0,
    caps = 3,
    low = 1,
    high = 1,
  ) {
    const start = this.index.length;
    const l = x - w / 2,
      r = x + w / 2,
      b = z - d / 2,
      f = z + d / 2;
    let path = [l, b, l, f, r, f, r, b];
    if (rad > 0) {
      path = [l, b];
      for (let i = 0; i <= 5; i++) {
        const a = (i * Math.PI) / 10;
        path.push(l + rad * (1 - Math.cos(a)), f - rad * (1 - Math.sin(a)));
      }
      for (let i = 0; i <= 5; i++) {
        const a = (i * Math.PI) / 10;
        path.push(r - rad * (1 - Math.sin(a)), f - rad * (1 - Math.cos(a)));
      }
      path.push(r, b);
    }
    const trim = lum < 0.8 && (h < 0.46 || (h < 5 && Math.min(w, d) < 0.55));
    for (let j = 0; j < path.length; j += 2) {
      const k = (j + 2) % path.length;
      this.face(path[j]!, path[j + 1]!, path[k]!, path[k + 1]!, y, h, col, 'flat', lum, 0, low, high, !trim);
    }
    if (caps & 1) this.cap(path, y + h, col, 1);
    if (caps & 2) this.cap(path, y, col, -1);
    // Remove entire pieces of thin trim at distance, never individual faces
    // of a wall. Leave illuminated signs and long vertical features intact.
    if (trim) this.trim.push([start, this.index.length]);
  }
  finish(material: T.Material) {
    const g = new T.BufferGeometry();
    for (const [name, arr, stride] of [
      ['position', this.p, 3],
      ['normal', this.n, 3],
      ['color', this.c, 3],
      ['uv', this.uv, 2],
      ['optics', this.opt, 2],
    ] as const)
      g.setAttribute(name, new T.Float32BufferAttribute(arr, stride));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material);
    mesh.name = 'District';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const full = g.index!;
    const size = this.trim.reduce((n, [start, end]) => n - (end - start), full.count);
    const lean = new (full.array instanceof Uint32Array ? Uint32Array : Uint16Array)(size);
    let count = 0,
      last = 0;
    for (const [start, end] of this.trim) {
      lean.set(full.array.subarray(last, start), count);
      count += start - last;
      last = end;
    }
    lean.set(full.array.subarray(last), count);
    const compact = new T.BufferAttribute(lean, 1);
    const visibility = this.visibility;
    let filtered: T.BufferAttribute | undefined,
      distant = false;
    function update(d: number, view?: StreetView) {
      distant = !!view && d > (50 + (distant ? 145 : 165) * view.scale) ** 2;
      const source = distant ? compact : full;
      // Software still needs close-up detail, but submitting the entire block
      // behind the camera competes with the foreground during a street turn.
      if (
        view &&
        mesh.visible &&
        (view.software || d > 90 ** 2) &&
        view.frustum.intersectsSphere(g.boundingSphere!)
      ) {
        filtered ??= full.clone().setUsage(T.DynamicDrawUsage);
        const count = visibility.filter(view, g, source, filtered);
        mesh.visible = count > 0;
        g.setIndex(filtered);
        g.setDrawRange(0, count);
      } else {
        g.setIndex(source);
        g.setDrawRange(0, Infinity);
      }
    }
    return { mesh, update };
  }
}

const white = 0xffffff,
  cream = 0xffebd1,
  charcoal = 0x44364a;
const hotels: [number, number, number][] = [
  [0xd7cdb7, 0x993940, 0xff427c],
  [0xa3bbb3, 0x395b58, 0x54ffff],
  [0xcb9577, 0x763c33, 0xffdf73],
  [0xd8b5aa, 0x6d3e44, 0xff6cc4],
  [0x93acb3, 0x324757, 0x86f6ff],
  [0xd3b48b, 0x9c5431, 0xff984c],
  [0xb7a3a0, 0x643646, 0xff6bb1],
  [0xdad1c1, 0x42716f, 0x5ffff2],
];

function storefront(
  b: Block,
  w: number,
  d: number,
  rad: number,
  id: number,
  rand: () => number,
  prime: boolean,
) {
  const [wall, trim, neon] = hotels[id % 8]!;
  const f = d / 2,
    l = w / 2;
  const span = w - 2 * rad - 1;
  const n = Math.max(2, Math.round(span / 5.7)),
    cell = span / n;
  b.box(0, 0, w, d, 0, 4.4, wall, rad, 0, 0, 0.47, 0.8);
  b.box(0, 0, w + 0.19, d + 0.19, 0.04, 0.36, trim, rad, 0, 1);
  // Street frontage and side doors
  for (let j = 0; j < n; j++) {
    const x = cell * (j - (n - 1) / 2);
    b.front(x, f + 0.05, cell - 0.21, 0.37, 3.44, white, 'shop' + ((j + id) % 4), 0.54, 0.41);
    b.box(x - cell / 2, f, prime ? 0.32 : 0.24, 0.54, 0.1, 3.98, wall, 0, 0, 0, 0.5, 0.91);
    if (prime) {
      b.box(x - cell / 2, f + 0.29, 0.11, 0.085, 1.99, 1.34, 0xffda7d, 0, 1);
      b.box(x - cell / 2, f + 0.27, 0.18, 0.12, 1.81, 0.2, trim);
      b.box(x - cell / 2, f + 0.27, 0.18, 0.12, 3.32, 0.2, trim);
    }
  }
  b.box(span / 2, f, 0.24, 0.54, 0.1, 3.98, wall, 0, 0, 0, 0.5, 0.91);
  const e = Math.max(2, Math.round((d - rad - 1) / 6));
  const step = (d - rad - 1) / e;
  for (let j = 0; j < e; j++) {
    const a = -f + 0.55 + j * step,
      z = a + step - 0.45;
    b.face(-l - 0.05, a, -l - 0.05, z, 0.4, 3.36, white, 'shop' + (j % 4), 0.39, 0.49);
    b.face(l + 0.05, z, l + 0.05, a, 0.4, 3.36, white, 'shop' + ((j + 1) % 4), 0.39, 0.43);
  }
  b.box(0, 0, w + 1.1, d + 1.1, 3.84, 0.54, wall, rad ? rad + 0.55 : 0);
  b.box(0, 0, w + 1.15, d + 1.15, 4.04, 0.1, neon, rad ? rad + 0.58 : 0, 1, 0);
  if (prime || rand() < 0.55) {
    const width = Math.min(8.5, span * 0.56);
    b.box(0, f + 1.64, width + 0.8, 3.7, 3.46, 0.39, trim, 0.5);
    b.box(0, f + 1.64, width + 0.91, 3.82, 3.55, 0.13, neon, 0.53, 1);
    b.box(0, f + 3.19, width, 0.32, 3.74, 1.34, charcoal, 0.12);
    b.front(0, f + 3.37, width, 3.75, 1.32, white, 's' + id, 1);
    for (let s of [-1, 1]) {
      const x = s * (width / 2 - 0.22);
      b.box(x, f + 2.31, 0.139, 2.22, 3.35, 0.115, charcoal);
      // Recessed warm luminaires and brass trim under the awning.
      for (let j = -2; j <= 2; j++) {
        const u = j * width * 0.184;
        b.box(u, f + 1.87 + s * 0.88, 0.36, 0.36, 3.406, 0.06, 0x443932);
        b.box(u, f + 1.87 + s * 0.88, 0.217, 0.217, 3.399, 0.018, 0xffddb0, 0, 1);
      }
      b.box(x, f + 1.08, 1.1, 1.3, 3.4, 0.36, cream, 0.3);
    }
  } else {
    b.box(0, f + 0.78, span + 0.4, 1.72, 3.18, 0.53, trim);
    b.front(0, f + 1.66, span, 3.18, 0.54, white, 'blind' + (id % 3));
    b.front(0, f + 0.58, 7.2, 3.72, 1.29, white, 's' + id, 1);
  }
}

function projectingSign(b: Block, w: number, d: number, id: number, rad: number, prime: boolean) {
  const f = d / 2;
  const primary = prime && id === 0;
  const x = prime ? (primary ? w / 2 : -w / 2 + 6) : w / 2 - Math.max(1.8, rad + 0.17),
    y = 4.85;
  const width = primary ? 2.7 : prime ? 3.14 : 2.53,
    h = primary ? 9.6 : width * 3.76;
  const inner = f + (primary ? 2.28 : 0.74),
    outer = inner + width;
  const neon = hotels[id]![2];
  for (const t of [y + 1.6, y + h - 1.6]) {
    if (primary) {
      b.box(x - 1.62, f + 0.89, 0.23, 2.91, t, 0.22, charcoal);
      b.box(x - 0.77, f + 2.27, 1.93, 0.24, t, 0.22, charcoal);
    } else b.box(x, f + 0.46, 0.21, 1.64, t, 0.2, charcoal);
  }
  b.box(x, inner + width / 2, 0.48, width + 0.11, y - 0.06, h + 0.12, 0x412339);
  b.face(x - 0.26, inner, x - 0.26, outer, y, h, white, 'v' + id, 1);
  b.face(x + 0.26, outer, x + 0.26, inner, y, h, white, 'v' + id, 1);
  for (let t of [-0.15, 0.15]) b.box(x + t, outer + 0.06, 0.056, 0.14, y, h, neon, 0, 1);
}

// High contrast eyebrows, recessed ribbon windows and stepped crowns.
function deco(
  b: Block,
  w: number,
  d: number,
  id: number,
  floors: number,
  rand: () => number,
  waterfront: boolean,
  prime: boolean,
) {
  const f = d / 2,
    l = w / 2;
  const [wall, trim, light] = hotels[id % 8]!;
  const rad = waterfront ? 2.36 : rand() < 0.17 ? 1.53 : 0;
  const balcony = id % 3 === 1;
  storefront(b, w, d, rad, id, rand, prime);
  const base = 4.38,
    height = 3.35,
    top = base + floors * height;
  const span = w - 2 * rad - 1.4;
  const n = Math.round(span / 3.8);
  const e = Math.round((d - rad - 1.4) / 4.25);
  const step = (d - rad - 1.4) / e;
  b.box(0, 0, w, d, base, top - base, wall, rad, 0, 1, 0.86, 1);
  for (let j = 0; j < floors; j++) {
    const y = base + j * height;
    const floorH = balcony ? 2.53 : 1.89;
    const bottom = y + (balcony ? 0.29 : 0.86);
    for (let k = 0; k < n; k++) {
      const x = span * ((k + 0.5) / n - 0.5);
      const tex = Math.floor(rand() * 8);
      const width = (span / n) * (balcony ? 0.94 : 0.74);
      b.front(x, f + 0.053, width, bottom, floorH, white, 'room' + tex, 0.18, 0.54);
      b.front(x, -f - 0.04, -width, y + 0.86, 1.82, white, 'room' + Math.floor(rand() * 8), 0.19, 0.32);
      if (waterfront) {
        for (const side of [-1, 1])
          b.box(
            x + (width / 2 + 0.045) * side,
            f + 0.08,
            0.105,
            0.211,
            bottom,
            floorH,
            0x544d45,
            0,
            0,
            0,
            0.92,
            0.47,
          );
        b.box(x, f + 0.11, width + 0.26, 0.36, bottom - 0.11, 0.13, trim);
        b.box(x, f + 0.1, width + 0.36, 0.44, bottom + floorH, 0.16, cream);
      }
    }
    for (let k = 0; k < e; k++) {
      const a = -f + 1 + step * k,
        z = a + step * 0.73;
      b.face(
        -l - 0.046,
        a,
        -l - 0.046,
        z,
        y + 0.86,
        1.85,
        white,
        'room' + Math.floor(rand() * 8),
        0.18,
        0.26,
      );
      b.face(l + 0.046, z, l + 0.046, a, y + 0.86, 1.85, white, 'room' + Math.floor(rand() * 8), 0.18, 0.26);
    }
    if (waterfront || j % 2 === 0) {
      const overhang = balcony ? 0.98 : 0.34;
      const radius = rad ? rad + overhang : 0;
      b.box(0, 0, w + 2 * overhang, d + 2 * overhang, y + height - 0.47, 0.34, cream, radius);
      b.box(
        0,
        0,
        w + 2 * overhang + 0.04,
        d + 2 * overhang + 0.04,
        y + height - 0.46,
        0.12,
        waterfront ? light : trim,
        radius,
        waterfront ? 0.95 : 0,
        0,
      );
    }
    if (balcony) {
      b.box(0, f + 0.86, span, 0.13, y, 0.76, 0x477682, 0, 0, 1, 0.43, 1);
      b.box(0, f + 0.86, span, 0.16, y + 0.76, 0.1, cream);
      for (let k = 0; k <= n; k++) b.box(span * (k / n - 0.5), f + 0.82, 0.11, 0.24, y, 0.84, cream, 0, 0, 0);
    }
  }
  b.box(0, 0, w + 0.4, d + 0.4, top - 0.12, 0.73, trim, rad);
  b.box(0, 0, w + 0.66, d + 0.66, top + 0.57, 0.17, cream, rad);
  if (waterfront || rand() < 0.5) {
    b.box(0, f - 1.75, 5.7, 4.8, 4.44, top - 2.5, wall, 0.82, 0, 3, 0.84, 1);
    b.box(0, f - 1.58, 4.13, 4.48, top + 1.92, 0.84, wall, 0.38);
    for (let k = -1; k <= 1; k++) {
      const dh = top - (k === 0 ? 0.14 : 1.44);
      b.box(k * 0.92, f + 0.79, 0.52, 0.63, 4.38, dh, trim);
      b.box(k * 0.92, f + 1.13, 0.13, 0.09, 5.25, dh - 1.08, light, 0, 1);
    }
  } else if (rand() < 0.65) {
    b.front(0, f + 0.5, 8.5, top - 0.26, 1.5, white, 's' + id, 1);
  }
  if ((prime && id === 1) || (!waterfront && id % 5 === 3 && floors >= 3)) {
    const offset = balcony ? 1.18 : 0.56;
    const side = -l - offset;
    b.box(side, -0.5, 0.36, 8.54, 4.53, 10.26, charcoal);
    b.face(side - 0.21, -4.57, side - 0.21, 3.57, 4.73, 9.86, white, 'ad' + (id % 2), 0.68);
    for (const y of [5.22, 13.76]) b.box(side + offset * 0.5, -0.5, offset + 0.03, 6.21, y, 0.29, trim);
  }
  if (prime || (waterfront && rand() < 0.55) || (!waterfront && id < 8 && rand() < 0.18))
    projectingSign(b, w, d, id % 8, rad, prime);
  b.box(-w * 0.1, -d * 0.1, w * 0.47, d * 0.4, top + 0.69, 1.82, 0x8c7884);
  for (let j = -1; j < 2; j++) {
    b.box(j * 2.9, -d * 0.28, 2.45, 2.1, top + 2.48, 0.78, 0x978e92);
    b.box(j * 2.9, -d * 0.28, 1.88, 1.76, top + 3.24, 0.11, 0x433e51);
  }
  return top + 2.7;
}

function highrise(b: Block, w: number, d: number, id: number, layers: number, rand: () => number) {
  const [wall, trim, neon] = hotels[id % 8]!;
  const glass = Math.floor(rand() * 4);
  const ribs = rand() < 0.5 ? 0x524758 : wall;
  storefront(b, w, d, 0, id, rand, false);
  let level = 4.38;
  const style = Math.floor(rand() * 4);
  for (let j = 0; j < layers; j++) {
    if (j === 1 || (j === layers - 1 && layers >= 4)) {
      w -= style === 1 ? 3.7 : 1.68;
      d -= style === 1 ? 3.7 : 1.68;
    }
    const l = w / 2,
      f = d / 2;
    const h = 21.8 + rand() * 3.8;
    const args = [level, h, white, 'tower' + glass, 0.28, 0.95] as const;
    b.face(-l, f, l, f, ...args);
    b.face(l, -f, -l, -f, ...args);
    b.face(-l, -f, -l, f, ...args);
    b.face(l, f, l, -f, ...args);
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        b.box(s * l, t * f, 0.74, 0.74, level, h, ribs, 0, 0, 0);
        if (style === 3) b.box(s * (l + 0.32), t * (f + 0.32), 0.23, 0.23, level, h, neon, 0, 0.95, 0);
      }
    if (style === 0) {
      for (const s of [-1, 1])
        for (let k = -1; k <= 1; k++) {
          b.box(k * w * 0.26, s * f, 0.4, 0.6, level, h, ribs, 0, 0, 0);
          b.box(s * l, k * d * 0.26, 0.6, 0.4, level, h, ribs, 0, 0, 0);
        }
    }
    if (style === 2 || style === 1) {
      const segments = style === 1 ? 8 : 4;
      for (let k = 1; k < segments; k++)
        b.box(0, 0, w + 0.9, d + 0.9, level + (h * k) / segments - 0.42, 0.55, ribs);
    }
    level += h;
    b.box(0, 0, w + 1.26, d + 1.26, level - 0.24, 0.78, ribs);
    b.box(0, 0, w + 1.31, d + 1.31, level + 0.08, 0.23, neon, 0, 0.85, 0);
    level += 0.54;
  }
  b.box(0, 0, w * 0.78, d * 0.78, level, 3.67, ribs);
  b.box(0, 0, w * 0.57, d * 0.57, level + 3.64, 2.1, trim);
  if (layers >= 3) {
    b.box(0, 0, 1, 1, level + 5.72, 3.24, ribs);
    b.box(0, 0, 0.22, 0.22, level + 8.94, 5.46, ribs);
    b.box(0, 0, 0.37, 0.37, level + 14.37, 0.57, 0xff2247, 0, 1);
  }
  if (rand() < 0.56) {
    b.box(0, d / 2 + 0.44, 10.28, 0.61, level - 10.3, 1.97, charcoal);
    b.front(0, d / 2 + 0.78, 10, level - 10.25, 1.84, white, 's' + id, 1);
  }
  return level + 5.7;
}

const tau = 2 * Math.PI;
const point = (x: number, y: number, z: number) => new T.Vector3(x, y, z);

// Join successive rings for lathed surfaces and bent tubes.
function connect(b: Block, base: T.Vector3[], top: T.Vector3[], col: number, light = 0) {
  for (let k = 0; k < base.length; k++) {
    const q = (k + 1) % base.length;
    b.panel(base[k]!, base[q]!, top[q]!, top[k]!, col, light);
  }
}
function revolve(b: Block, x: number, z: number, N: number, profile: number[][]) {
  let last;
  for (const [r, y, color, lum] of profile) {
    const ring = Array.from({ length: N }, (_, k) =>
      point(x + r! * Math.cos((tau * k) / N), y!, z - r! * Math.sin((tau * k) / N)),
    );
    if (last) connect(b, last, ring, color!, lum);
    last = ring;
  }
}
function pipe(b: Block, points: T.Vector3[], axis: T.Vector3, r: number, col: number, lum = 0, n = 5) {
  let last;
  for (let j = 0; j < points.length; j++) {
    const t = points[Math.min(j + 1, points.length - 1)]!.clone()
      .sub(points[Math.max(0, j - 1)]!)
      .normalize();
    const side = axis.clone().cross(t).normalize();
    const ring = Array.from({ length: n }, (_, k) =>
      points[j]!.clone()
        .addScaledVector(side, r * Math.cos((tau * k) / n))
        .addScaledVector(axis, r * Math.sin((tau * k) / n)),
    );
    if (last) connect(b, last, ring, col, lum);
    last = ring;
  }
}
function fountain(b: Block) {
  const aqua = 0x49cfda,
    stone = 0xffd49a,
    copper = 0xbc7159,
    foam = 0xa9faff;
  revolve(b, 0, 0, 24, [
    [4.54, 0.08],
    [4.54, 0.36, copper],
    [4.28, 0.38, stone],
    [4.28, 0.81, stone],
    [4.33, 0.89, copper],
    [4.33, 0.98, foam, 0.8],
    [3.99, 0.98, cream],
    [3.99, 0.82, stone],
    [0.68, 0.82, aqua, 0.46],
    [0.51, 2.34, stone],
    [1.52, 2.69, copper],
    [1.72, 3.08, stone],
    [1.72, 3.16, foam, 0.75],
    [0.22, 3.16, aqua, 0.42],
    [0.12, 4.26, copper],
    [0, 4.28, foam, 0.8],
  ]);
  for (let i = 0; i < 9; i++) {
    const c = Math.cos((tau * i) / 9),
      s = Math.sin((tau * i) / 9);
    const jet = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8,
        r = 0.08 + t * 3.44;
      jet.push(point(r * c, 4.25 + t * 4.1 - t * t * 7.59, r * s));
    }
    pipe(b, jet, point(-s, 0, c), 0.055, foam, 0.75, 3);
    revolve(b, c * 3.5, s * 3.5, 7, [
      [0.29, 0.84],
      [0.19, 1.04, foam, 0.7],
      [0.06, 1.14, foam, 0.8],
    ]);
  }
}
function sculpture(b: Block) {
  b.box(0, 0, 7, 7, 0.06, 0.48, cream, 0.6);
  b.box(0, 0, 5.9, 5.9, 0.51, 0.32, charcoal);
  b.box(0, 0, 5.91, 5.91, 0.62, 0.08, 0xff9574, 0, 1, 0);
  b.box(0, 0, 3.5, 3.5, 0.81, 1.17, charcoal);
  b.front(0, 1.784, 2.88, 1.2, 0.57, white, 's13', 1);
  for (let i = 0; i < 3; i++) {
    const theta = (tau * i) / 3,
      c = Math.cos(theta),
      s = Math.sin(theta);
    const orbit = [];
    for (let j = 0; j <= 32; j++) {
      const a = (tau * j) / 32,
        r = 2.83 * Math.cos(a);
      orbit.push(point(r * c - s * 0.86, 5.43 + 3.78 * Math.sin(a), r * s + c * 0.86));
    }
    pipe(b, orbit, point(-s, 0, c), 0.33, [0xe33f21, 0xff963a, 0xf25a45][i]!, 0.24, 7);
  }
  revolve(b, 0, 0, 12, [
    [0.31, 4.01],
    [1.24, 4.7, cream],
    [1.42, 5.4, 0xffac4b],
    [1.24, 6.1, 0xffbc32],
    [0.31, 6.79, cream],
  ]);
}
function kiosk(b: Block, kind: boolean) {
  const wall = kind ? 0x29a79e : 0xf27453,
    trim = kind ? 0xf1d280 : 0xffe6c0;
  b.box(0, 0, 8.42, 5.1, 0.1, 3.45, wall, 0.65);
  b.box(0, 0, 8.53, 5.14, 0.31, 0.3, trim, 0.65);
  b.front(0, 2.608, 6.8, 1.28, 1.98, white, kind ? 'shop2' : 'shop3', 0.58, 0.3);
  for (let s of [-1, 1]) {
    b.face(s * 4.24, s * 1.54, s * 4.24, -s * 1.75, 1.26, 1.88, white, 'shop0', 0.49, 0.35);
    b.box(s * 4.26, -0.08, 0.52, 3.4, 1.16, 0.14, cream);
  }
  b.box(0, 2.56, 7.04, 0.92, 1.16, 0.14, cream, 0.14);
  b.box(0, 0.32, 9.98, 7.32, 3.34, 0.52, trim, 0.84);
  b.front(0, 4.01, 8.31, 3.34, 0.52, white, kind ? 'blind1' : 'blind0');
  b.box(0, 1.77, 5.85, 0.38, 3.84, 1.34, charcoal);
  b.front(0, 1.97, 5.69, 3.9, 1.23, white, kind ? 's8' : 's9', 1);
  b.box(-2.94, -0.97, 1.03, 1.4, 3.82, 0.8, 0xa4a6ac);
}
function plaza(
  b: Block,
  cx: number,
  cz: number,
  sx: number,
  sz: number,
  kind: number,
  colliders: Obstacle[],
) {
  const x = cx + sx * 16,
    z = cz + sz * 16;
  b.at(x, z, sz === 1 ? 0 : 2);
  if (kind === 0) fountain(b);
  else if (kind === 1) sculpture(b);
  else kiosk(b, kind === 3);
  colliders.push({
    x,
    z,
    w: [9, 7, 8.9, 8.9][kind]!,
    d: [9, 7, 5.97, 5.97][kind]!,
    h: [4.5, 9.5, 5.2, 5.2][kind]!,
  });
  // Keep the four walks through each plaza clear.
  for (const a of [-1, 1])
    for (const t of [-1, 1]) {
      const u = 8.24 * a,
        v = 8.24 * t;
      const y = 4.46 + a * 0.56 + t * 0.22;
      b.box(u, v, 4.8, 4.8, 0.04, 0.59, 0xb37569, 0.54);
      b.box(u, v, 4.96, 4.96, 0.59, 0.22, cream, 0.63);
      b.box(u, v, 4.5, 4.5, 0.79, 0.08, 0x5f8558, 0.45);
      revolve(b, u, v, 6, [
        [0.27, 0.83],
        [0.13, y, 0x75473c],
      ]);
      for (let j = 0; j < 4; j++) {
        const k = j === 3 ? 0 : 1.3;
        const h = y + (j === 3 ? 1.43 : j * 0.26);
        revolve(b, u + Math.sin((j * tau) / 3) * k, v + Math.cos((j * tau) / 3) * k, 7, [
          [0.24, h - 1.1],
          [1.24, h - 0.81, 0x214841],
          [1.58, h + 0.08, 0x366a55],
          [1.08, h + 1.12, 0x519055],
          [0, h + 1.65, 0x86ae58],
        ]);
      }
      colliders.push({ x: x + u, z: z + v, w: 4.9, d: 4.9, h: 7 });
    }
}

// District variation follows the street grid. The coast stays low to keep
// the water visible. A broken line of towers rises north of the hotel strip.
export function buildCity(scene: T.Scene) {
  const visibility = new DistrictView();
  const { map, tile } = frontageAtlas();
  const night = { value: 0 },
    neon = new Neon();
  const material = cityMaterial(map, night, scene),
    colliders = [],
    districts: ReturnType<Block['finish']>[] = [];
  for (let col = 0; col < 6; col++)
    for (let row = 0; row < 8; row++) {
      let seed = (137495 * (1 + col * 8 + row)) >>> 0;
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const b = new Block(tile, neon, visibility),
        cx = -45 - col * 90,
        cz = -315 + row * 90;
      for (const sx of [1, -1])
        for (const sz of [-1, 1]) {
          const coast = col === 0 && sx === 1;
          const pier = coast && row === 4 && sz === -1,
            azul = coast && row === 3 && sz === 1;
          const flagship = pier || azul;
          // Leave open plazas at scattered corners in the inland neighbourhoods.
          if (!coast && rand() < (col === 5 ? 0.23 : 0.087) && row !== 2) {
            plaza(b, cx, cz, sx, sz, (col * 3 + row + (sx > 0 ? 2 : 0) + (sz > 0 ? 1 : 0)) % 4, colliders);
            continue;
          }
          const u = flagship ? 25.8 : 21 + rand() * 7.4,
            v = flagship ? 28.4 : 20 + rand() * 8;
          const x = cx + sx * (31 - u / 2),
            z = cz + sz * (31 - v / 2);
          const dir = coast ? 1 : rand() < 0.53 ? (sx === 1 ? 1 : 3) : sz === 1 ? 0 : 2;
          const w = dir % 2 ? v : u,
            d = dir % 2 ? u : v;
          const id = pier ? 0 : azul ? 1 : coast ? 2 + Math.floor(rand() * 6) : Math.floor(rand() * 16);
          const downtown = col >= 1 && col <= 3 && row >= 1 && row <= 4;
          const tower = coast
            ? row === 1 || (row === 2 && sz === -1)
            : rand() < (downtown ? 0.66 : col === 5 ? 0.12 : 0.28);
          b.at(x, z, dir);
          let h;
          if (tower) {
            const layers = downtown ? 2 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2);
            h = highrise(b, w, d, id, layers, rand);
          } else {
            const floors = pier
              ? 3
              : azul
                ? 5
                : coast
                  ? 2 + Math.floor(rand() * 4)
                  : 1 + Math.floor(rand() * 4);
            h = deco(b, w, d, id, floors, rand, coast, flagship);
          }
          colliders.push({ x, z, w: u + 0.22, d: v + 0.22, h });
        }
      if (b.index.length) {
        const block = b.finish(material);
        districts.push(block);
        scene.add(block.mesh);
      }
    }
  const glow = neon.mesh(night);
  scene.add(glow);
  function update(value = 0, view?: StreetView) {
    night.value = T.MathUtils.clamp(value, 0, 1);
    const eye = scene.userData.viewer;
    glow.visible = night.value > 0 && (!eye || eye.x > -1250);
    if (view) visibility.prepare(view);
    if (eye)
      for (const { mesh: block, update } of districts) {
        const p = block.geometry.boundingSphere!.center;
        const d = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
        block.visible = d < (scene.userData.aerial ? 995 : 683) ** 2;
        block.castShadow = d < 238 ** 2;
        update(d, view);
      }
  }
  return { colliders, update };
}
