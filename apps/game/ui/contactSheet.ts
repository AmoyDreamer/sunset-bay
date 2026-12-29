import { berths, type Reply, type Stop } from '../../../modules/simulation/lantern.ts';

// Draw the physical evidence only on interaction. The same fixed coordinate
// system keeps the stencil and the movable negative aligned on small screens.
const windows = (x: number, y: number, h: number) =>
  Array.from(
    { length: h },
    (_, i) =>
      `<path d="M${x} ${y + i * 8}h25" stroke="#94d7d1" opacity=".6" stroke-width="3" stroke-dasharray="4 3"/>`,
  ).join('');
const traces = (x: number, y: number, color: string) =>
  `<path d="M${x} ${y}h22v-16h8v16h17v-16h8v16h19v-16h36v16h20" fill="none" stroke="${color}" stroke-width="3"/>`;
const lamp = `<g class="lamp"><circle r="39" fill="url(#halo)"/><circle r="6" fill="#fff4ba"/></g>`;
function replyPlate(reply: Reply) {
  if (reply === 'message')
    return `<g transform="translate(90 6) rotate(-3 90 56)">
 <rect width="180" height="112" x="2" y="5" rx="9" fill="#172638" opacity=".7"/>
 <rect width="180" height="112" rx="8" fill="#196569" stroke="#83e3d4" stroke-width="2"/>
 <rect x="7" y="6" width="166" height="75" rx="4" fill="#ffe6b6"/>
 <path d="M9 12H171" stroke="#ee694e" stroke-width="5"/>
 <text x="14" y="52" fill="#152f41" style="font-size:37px">03</text>
 <path d="M66 31H164" stroke="#be8857" stroke-width="2"/>
 <path d="M79 58H151" stroke="#162d40" stroke-linecap="round" stroke-width="36"/>
 ${[79, 151].map((x) => `<circle cx="${x}" cy="58" r="11" fill="none" stroke="#ffeac0" stroke-width="7" stroke-dasharray="9 2.5"/>`).join('')}
 <path d="M99 58h32" stroke="#44818b" stroke-width="16"/>
 <path class="tape-head" d="M103 52v12" stroke="#ffdd8a" stroke-width="3"/>
 <path d="M32 110l8-19H140l8 19" stroke="#8ce1cc" stroke-width="4" fill="none"/>
 <path d="M13 96h1m152 0h1" stroke-linecap="round" stroke="#c4eacf" stroke-width="7"/></g>`;
  return `<path d="M0 124V81l34-15 18 6v52m308 0V58l-45 18v48" fill="#162a3b"/>
 <path d="M70 124V55h220v69" fill="#123941"/>
 <path d="M52 62L180 12l128 50" stroke="#372635" stroke-width="19" fill="none"/>
 <path d="M52 62L180 12l128 50M66 114h228" stroke="#ffbd65" stroke-width="4" fill="none"/>
 <g transform="translate(180 44)">${lamp}</g>
 <path d="M84 65h38v40H84zM134 65h38v40h-38zM184 65h92v40h-92z" fill="#ffe798" stroke="#ffb453" stroke-width="3"/>
 <path d="M84 119h38m12 0h38m12 0h92" stroke="#ffbc6a" stroke-width="3" opacity=".7"/>`;
}
function plate(id: Stop, step: number, x: number, y: number) {
  switch (id) {
    case 'desk':
    case 'answer':
      return `<path d="M0 39L61 7 125 39H0 M12 43H113V124H12" fill="#172436"/>
 <path stroke="#f7bc77" fill="none" d="M20 120V50H105V120 M44 120V76H81V120 M63 76v44"/>
 <g transform="translate(62 55)">${lamp}</g><rect x="139" y="13" width="218" height="99" rx="8" fill="#132532" stroke="#64878a"/>
 ${id === 'desk' ? `<rect x="145" y="${x === 1 ? 23 : 73}" width="201" height="35" rx="5" fill="#28505b" stroke="#ffdc94"/>` : ''}
 <g fill="#e8c69a"><text x="153" y="49">01</text><text x="153" y="90">02</text></g>
 ${traces(187, 54, '#ffa962')}${step ? traces(187, 94, '#70dcd2') : ''}<path d="M146 70H348" stroke="#315165"/>`;
    case 'port':
      return berths
        .map(
          ({ number, long }, i) => `<g transform="translate(${i * 119 + 9} 0)">
 <path d="M19 83V31L47 11 94 31H6 M32 83V31H95 M82 31V55" fill="none" stroke="#162c3d" stroke-width="6"/>
 <path d="M46 8L98 30H3" stroke="#ffc278" fill="none" stroke-width="3"/>
 <rect x="45" y="50" width="60" height="29" rx="2" fill="#376773"/>
 <text x="75" y="70" text-anchor="middle" fill="white">${number}</text>
 <rect x="6" y="83" width="103" height="31" fill="#152737"/>
 <text x="57" y="105" fill="#ffd282" text-anchor="middle">${[0, 1, 2].map((n) => (n === long ? '▬' : '•')).join(' ')}</text></g>`,
        )
        .join('');
    case 'airport':
      return `<g transform="rotate(-4 180 60)"><path d="M22 15H334V106H22L7 87V37Z" fill="#f5dfb6"/>
 <path stroke="#334351" stroke-dasharray="5 4" d="M242 17v90"/><circle cx="25" cy="60" r="7" fill="#253046"/>
 <g fill="#182534"><text x="46" y="45">AP 207  /  11.06</text><text x="46" y="75" style="font-size:24px">23:55 + 18′</text>
 <text x="258" y="48">BAY</text><text x="258" y="80" style="font-size:26px">B7</text></g>
 <path d="M46 91H214" stroke="#263840" stroke-width="12" stroke-dasharray="1 2 4 1 3 3"/></g>`;
    case 'towers':
      return `<path d="M0 82H360V124H0Z" fill="#194059"/>
 <g transform="translate(${x * 7} ${y * 4})">
 <path d="M112 82V14H149V82H194V27H231V82" fill="#15293c"/>
 ${windows(118, 22, 7)}${windows(200, 35, 6)}
 ${step === 2 ? '<rect x="200" y="50" width="12" height="5" fill="#fff092"/>' : ''}
 <path d="M112 85H149L155 125H106M194 85H231L237 125H188" opacity=".7" fill="#629193"/>
 ${step === 2 ? '<path stroke="#ffd472" stroke-width="4" d="M201 101h14m-16 6h18"/>' : ''}
 </g><path stroke="#fff3be" stroke-width="1.5" fill="none" stroke-dasharray="5 3" d="M112 82V14H149V82 M194 82V27H231V82M0 82H360 M207 87V122"/>
 <text x="7" y="113" fill="white">0${step + 1} / 03</text>`;
    case 'gallery': {
      const camera = '00:' + String(13 + x).padStart(2, '0');
      return `<rect x="11" y="9" width="338" height="106" rx="4" fill="#142d3c"/>
 <g fill="#f3d3a1"><text x="27" y="33">${step ? 'AP' : 'B7'}</text><text x="27" y="81">${step ? 'B7' : 'AP'}</text>
 <text x="267" y="43">${step ? '00:13' : camera}</text><text x="267" y="93">${step ? camera : '00:13'}</text></g>
 ${traces(104 + (step ? 0 : x * 8), 50, '#73dad5')}${traces(104 + (step ? x * 8 : 0), 96, '#ffc276')}
 <path stroke="white" stroke-dasharray="3 3" d="M178 13V111"/>`;
    }
    case 'wind':
      return `<path d="M0 110L360 44V126H0" fill="#123543"/>${[0, 1]
        .map(
          (
            i,
          ) => `<g transform="translate(${91 + i * 170} 43)"><path d="M0 0V78M-36 14L0 0L4 -39M0 0L28 29" stroke="#ece7d3" stroke-width="5"/>
 <rect x="-32" y="24" width="64" height="37" fill="#182736" stroke="#f7cc8a"/>
 <text text-anchor="middle" y="50" style="font-size:24px" fill="#ffe493">${i ? '◇' : '△'} ${i < step ? '→' : '?'}</text></g>`,
        )
        .join('')}`;
    case 'echo':
      return `<path d="M0 5L67 30 120 119 236 111 284 20 360 4V128H0" fill="#803f38"/>
 <path d="M0 23L45 55 84 122H0 M360 38L304 64 269 126H360" fill="#3a2833"/>
 <path d="M87 49L117 40 125 41 M102 55L117 40 118 29" stroke="#ffdda1" stroke-width="3"/>
 <circle cx="114" cy="40" r="5" fill="#122f39"/><path d="M130 31q12 10 0 20 M140 24q20 15 0 32M250 48q-22 13 0 24" fill="none" stroke="#fff3ac" stroke-width="3"/>
 <circle cx="${180 + x * 66}" cy="44" r="29" fill="none" stroke="white" stroke-dasharray="32 14" stroke-width="2"/>`;
  }
}
export function contactSheet(id: Stop, step = 0, x = 0, y = 0, reply: Reply | null = null) {
  return `<svg viewBox="0 0 360 124" aria-hidden="true"><defs>
 <linearGradient id="dusk" x2="0" y2="1"><stop stop-color="#446d82"/><stop offset=".62" stop-color="#f9ad78"/><stop offset="1" stop-color="#944b4f"/></linearGradient>
 <radialGradient id="halo"><stop stop-color="#fff9ac"/><stop offset="1" stop-color="#ff9631" stop-opacity="0"/></radialGradient></defs>
 <rect width="360" height="124" fill="url(#dusk)"/><circle cx="274" cy="48" r="27" fill="#ffe29c"/>
 <path fill="#293947" opacity=".49" d="M0 80L35 54 80 83 169 49 231 74 285 66 360 48V124H0Z"/>
 ${reply ? replyPlate(reply) : plate(id, step, x, y)}</svg>`;
}
