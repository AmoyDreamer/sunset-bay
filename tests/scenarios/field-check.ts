/* global document, window, navigator, Option */
import { access, devices, outcomes, seats, stages, combine, parseSeat } from './field-results.ts';
import { combineDrives } from './field-drive-results.ts';
let drives: ReturnType<typeof combineDrives> | undefined;
let rejected = false;
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const button = (id: string) => el(id) as HTMLButtonElement;
const select = (id: string) => el(id) as HTMLSelectElement;
const value = (id: string) => select(id).value;
const version = el('version').textContent!.trim();
let zh = navigator.language.toLowerCase().startsWith('zh');
const t = (en: string, cn: string) => (zh ? cn : en);
const marks: number[] = [];
const order = () => stages(Number(value('seat')), Number(value('host')));
let start = 0,
  cut = 0;
let hidden = 0,
  offline = 0,
  online = 0;
let webgl: boolean | undefined;
let merged: ReturnType<typeof combine> | undefined;
const ids = seats.map(String);
const display = (n: number | null) => (n === null ? '—' : (n / 1000).toFixed(1) + ' s');
function options(
  id: string,
  label: string,
  values: readonly string[],
  names: readonly string[],
  parent = 'labels',
) {
  if (!document.getElementById(id)) {
    const container = document.createElement('label');
    const title = document.createElement('span');
    title.id = id + 'Label';
    const control = document.createElement('select');
    control.id = id;
    container.append(title, control);
    el(parent).append(container);
  }
  el(id + 'Label').textContent = label;
  const control = select(id);
  const before = control.value;
  control.replaceChildren(...values.map((v, index) => new Option(names[index]!, v)));
  if (values.includes(before)) control.value = before;
}
function render() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  document.title = t('Sunset Bay · Field log', '落日湾 · 真机记录');
  const copy = {
    brand: t('Sunset Bay', '落日湾'),
    lang: t('简体中文', 'English'),
    title: t('Six-player field log', '六人联机真机记录'),
    intro: t(
      'Use one recorder per player, alongside the game. Mark events by hand. The timer and browser signals are local. Nothing is uploaded or saved on refresh.',
      '每个席位使用一份记录器，与游戏并排打开。手动标记事件，本机自动计时并统计浏览器信号。全程离线，刷新会清空记录。',
    ),
    driveTitle: t('Driving test · Compare six game exports', '驾驶测试 · 合并六份游戏导出记录'),
    driveHelp: t(
      'Select six drive files from one run. Each device uses its own clock. P95 measures submission intervals. GPU confirmation does not measure when the screen updates. Device independence is self-reported.',
      '请选择同轮的六份 drive 文件。各设备独立计时，P95 按帧提交间隔计算，GPU 完成确认无法测出屏幕实际显示时间。设备独立性由玩家自行确认。',
    ),
    driveSave: t('Save driving summary', '保存驾驶汇总'),
    coordinator: t('Coordinator · Compare six files', '协调员 · 合并六份记录'),
    instructions: t(
      'Select six seat files from the same round. A match requires two regions, two carriers, both languages and a 10–15 s host outage. Timings are estimates from manual taps. The tool cannot verify physical location or network ownership.',
      '选择同一轮六个席位的文件。核对条件包括至少两个地区、两家运营商、两种语言和房主断网 10 至 15 秒。手动标记会有反应时间误差，工具无法验证实际地点和运营商。',
    ),
    summary: t('Save comparison', '保存对照结果'),
    setup: t('01  /  Assign seats', '01  /  分配席位'),
    probe: t('Check WebGL 2 locally', '检测本机 WebGL 2'),
    privacy: t(
      'Agree on a four-digit test number and anonymous labels. Use the same label for the same region or carrier. Never use the invitation code. Change the number and rotate the host each round.',
      '约定四位测试编号及匿名代号。相同地区或运营商使用相同代号。不要使用房间码。每轮换编号并轮换房主。',
    ),
    batchLabel: t('Test number', '测试编号'),
    directLabel: t('Direct connection enabled in the game', '游戏已启用直连'),
    confirmLabel: t(
      'I have permission and a separate device with an independent, no-cost connection. No simulation or VPN.',
      '已获授权，使用独立真机和独立免费线路，未使用模拟限速或 VPN。',
    ),
    timing: t('02  /  Mark events', '02  /  现场计时'),
    how: t(
      'In chapter 2 one guest switches networks. On a shared cue the host disconnects for about 12 s. Only the other five mark the handoff and chapter 3. Keep the recorder visible.',
      '第二章由一名队友切换网络。听到统一口令后房主断网约 12 秒。期间仅其余五人标记接管和进入第三章。请保持记录页可见。',
    ),
    undo: t('Undo', '撤销上一步'),
    export: t('03  /  Save observations', '03  /  保存观察结果'),
    help: t(
      'Record problems even if the run stops early. Mark success only after checking the same identity, no unexpected reconnects, a stable new host, shared progress and clean exit. Save before reloading.',
      '中途失败也可导出。确认身份未变、无额外重连、新房主稳定、剧情同步且正常退出后，再选择正常。刷新前请保存。',
    ),
    save: t('Save seat file', '保存席位记录'),
  };
  for (const [id, text] of Object.entries(copy)) el(id).textContent = text;
  showGraphics();
  options('seat', t('My seat', '我的席位'), ids, ids);
  options('host', t('Original host', '原房主'), ids, ids);
  options(
    'region',
    t('Region label', '地区代号'),
    ids,
    ids.map((i) => 'R' + i),
  );
  options(
    'carrier',
    t('Carrier label', '运营商代号'),
    ids,
    ids.map((i) => 'C' + i),
  );
  options('access', t('Initial link', '初始网络'), access, [
    'Wi-Fi',
    t('Wired', '有线'),
    '4G',
    '5G',
    t('Other', '其他'),
  ]);
  options(
    'device',
    t('Device', '设备'),
    devices,
    zh ? ['手机', '平板', '电脑', '其他'] : ['Phone', 'Tablet', 'Computer', 'Other'],
  );
  options('language', t('Game language', '游戏语言'), ['en', 'zh-CN'], ['English', '简体中文']);
  const unknown = t('Unconfirmed', '未确认');
  const successors = ids.filter((i) => i !== value('host'));
  options('successor', t('New host', '新房主'), ['0', ...successors], [unknown, ...successors], 'review');
  options(
    'ending',
    t('Ending choice', '结局选项'),
    ['0', '1', '2'],
    [unknown, t('First', '第一项'), t('Second', '第二项')],
    'review',
  );
  options(
    'outcome',
    t('Observation', '观察结果'),
    outcomes,
    zh
      ? ['未确认', '正常', '意外断线', '身份异常', '房主异常', '进度不一致', '退出异常', '其他问题']
      : [
          'Unconfirmed',
          'OK',
          'Link lost',
          'Wrong identity',
          'Wrong host',
          'Story mismatch',
          'Exit failed',
          'Other issue',
        ],
    'review',
  );
  refresh();
  comparison();
  compareDrives();
}

function showGraphics() {
  el('graphics').textContent =
    webgl === undefined
      ? ''
      : webgl
        ? t('This browser rendered a test pixel.', '当前浏览器已绘制测试像素。')
        : t('WebGL 2 failed here. Check the game device.', '此处 WebGL 2 检测失败，请检查游戏设备。');
}
button('probe').onclick = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext('webgl2');
  webgl = false;
  if (gl) {
    gl.clearColor(0, 1, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    webgl = gl.getError() === gl.NO_ERROR && pixel[1] === 255;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  showGraphics();
};
function refresh() {
  const labels = {
    full: t('Six ready', '六人准备完毕'),
    switch: t('Ch. 2 · Guest switched networks', '第二章 · 队友换网完成'),
    cut: t('Host disconnected', '房主断网'),
    elected: t('New host confirmed', '确认新房主'),
    third: t('Five reached chapter 3', '五人进入第三章'),
    restore: t('Host network restored', '原房主恢复网络'),
    identity: t('Original host returned to the same seat', '确认原房主回到原席位'),
    back: t('Six online, story aligned', '六人在线且进度一致'),
    finish: t('Ending reached', '完成结局'),
    leave: t('Left room', '退出房间'),
  };
  const list = order(),
    next = list[marks.length];
  (el('config') as HTMLFieldSetElement).disabled = !!marks.length;
  button('undo').disabled = !marks.length;
  button('mark').disabled = !next;
  button('mark').textContent = next ? t('Mark · ', '标记 · ') + labels[next] : t('Complete', '已记录完毕');
  el('marks').replaceChildren(
    ...list.map((key, i) => {
      const li = document.createElement('li');
      li.textContent = labels[key];
      if (i === marks.length) li.className = 'current';
      const gap = document.createElement('span');
      gap.textContent = display(marks[i] ?? null);
      li.append(gap);
      return li;
    }),
  );
  cut = list.indexOf('cut');
  el('error').textContent = el('result').textContent = '';
  tick();
  signals();
}
function tick() {
  const list = order(),
    elapsed = marks.length === list.length ? marks.at(-1)! : marks.length ? performance.now() - start : 0;
  const isolated = marks.length > cut && marks.length <= list.indexOf('restore');
  el('clock').textContent = isolated ? t('Out ', '断网 ') + display(elapsed - marks[cut]!) : display(elapsed);
}
function signals() {
  el('signals').textContent =
    t('Recorder only · Offline / online / hidden', '仅记录页 · 离线 / 联网 / 转入后台') +
    '  ' +
    [offline, online, hidden].join(' / ');
}
function valid() {
  if (input('batch').checkValidity()) return true;
  el('error').textContent = t('Enter a four-digit test number.', '请输入四位数字测试编号。');
  input('batch').focus();
  return false;
}
button('mark').onclick = () => {
  if (!valid()) return;
  const now = performance.now();
  if (!marks.length) start = now;
  const ms = Math.round(now - start);
  if (ms <= (marks.at(-1) ?? -1)) return;
  marks.push(ms);
  refresh();
};
button('undo').onclick = () => {
  marks.pop();
  if (!marks.length) hidden = offline = online = 0;
  refresh();
};
function save(suffix: string, data: unknown) {
  const a = document.createElement('a');
  a.download = 'field-' + suffix + '.json';
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
button('save').onclick = () => {
  if (!valid()) return;
  const record = parseSeat(
    {
      format: 1,
      version,
      batch: input('batch').value,
      seat: Number(value('seat')),
      host: Number(value('host')),
      region: Number(value('region')),
      carrier: Number(value('carrier')),
      access: value('access'),
      device: value('device'),
      language: value('language'),
      direct: input('direct').checked,
      independent: input('independent').checked,
      ending: Number(value('ending')),
      outcome: value('outcome'),
      successor: Number(value('successor')),
      marks,
      offline,
      online,
      hidden,
    },
    version,
  );
  save(record.batch + '-' + record.seat, record);
  el('result').textContent = t('Check your downloads.', '请检查下载目录。');
};
function comparison() {
  button('summary').hidden = !merged;
  const target = el('combine');
  if (!merged) {
    target.textContent = '';
    return;
  }
  const r = merged;
  target.dataset.issue = String(r.result !== 'consistent');
  target.textContent = [
    r.result === 'consistent'
      ? t('Six observations agree', '六份观察记录一致')
      : r.result === 'issue'
        ? t('Investigate reported differences', '存在异常或分歧')
        : t('Incomplete coverage or observations', '覆盖范围或记录不完整'),
    t('Regions / carriers / languages', '地区 / 运营商 / 语言') +
      '  ' +
      [r.regions, r.carriers, r.languages].join(' / '),
    t('Host outage', '房主断网') + '  ' + display(r.isolationMs),
    t('Slowest handoff observation', '最晚确认接管') + '  ' + display(r.electionMs),
    t('Original host confirmed identity', '原房主确认身份用时') + '  ' + display(r.identityMs),
    t('Slowest recovery observation', '最晚确认进度一致') + '  ' + display(r.recoveryMs),
    ...r.rows.map(
      (s) =>
        '#' +
        s.seat +
        '   R' +
        s.region +
        ' · C' +
        s.carrier +
        ' · ' +
        s.language +
        '   ' +
        select('outcome').options[outcomes.indexOf(s.outcome)]!.text +
        (s.hidden ? t(' · backgrounded', ' · 曾转入后台') : ''),
    ),
  ].join('\n');
}
input('files').onchange = async () => {
  const files = Array.from(input('files').files ?? []);
  input('files').disabled = true;
  merged = undefined;
  comparison();
  try {
    if (files.length !== 6 || files.some((f) => f.size > 8192)) throw new Error();
    merged = combine(await Promise.all(files.map(async (file) => JSON.parse(await file.text()))), version);
    comparison();
  } catch {
    el('combine').textContent = t(
      'Check file format, version, test number, host and six distinct seats.',
      '请核对文件格式、版本、测试编号、房主和六个不同席位。',
    );
  } finally {
    input('files').disabled = false;
    input('files').value = '';
  }
};
button('summary').onclick = () => {
  if (merged) save(merged.rows[0]!.batch + '-summary', merged);
};
button('lang').onclick = () => {
  zh = !zh;
  render();
};
el('config').onchange = () => render();
for (const event of ['offline', 'online', 'visibilitychange']) {
  (event === 'visibilitychange' ? document : window).addEventListener(event, () => {
    if (!marks.length || marks.length === order().length) return;
    if (event === 'offline') offline++;
    if (event === 'online') online++;
    if (event === 'visibilitychange' && document.hidden) hidden++;
    signals();
  });
}
render();
if (zh) select('language').value = 'zh-CN';
setInterval(tick, 100);

function compareDrives() {
  const output = el('driveResults');
  output.textContent = rejected
    ? t(
        'Check the build, run number, chapter, fields and six different seats.',
        '请核对构建、编号、章节、记录字段和六个不同席位。',
      )
    : '';
  button('driveSave').hidden = !drives;
  if (!drives) return;
  const heading = drives.eligible
    ? t('Six usable windows', '六份可用样本')
    : t('Incomplete or interrupted. Repeat the run.', '记录不完整或有中断，请重测。');
  const devices = drives.declaredIndependent
    ? t('Six separate devices reported', '六人声明各自使用独立设备')
    : t('Shared or unconfirmed devices', '共享设备或未确认');
  output.textContent = [
    heading,
    t('Run ', '轮次 ') +
      drives.rows[0]!.batch +
      ' · ' +
      (drives.rows[0]!.chapter
        ? t('Chapter ', '章节 ') + drives.rows[0]!.chapter
        : t('Free roam', '自由驾驶')),
    devices,
    drives.hardware
      ? t('Hardware confirmed on all six seats', '六席均检测到硬件加速')
      : t('Hardware not established for all seats', '未能确认六席均为硬件加速'),
    t(
      'Seat · renderer · quality · frames/s · P95 / dial / motion submitted / motion confirmed / longest submission / longest silence / worst frame gap / longest pause between callbacks in that gap (ms)',
      '席位 · 渲染方式 · 画质 · 帧/秒 · P95 / 仪表 / 行驶帧提交 / 行驶帧确认 / 最慢提交 / 最长空白间隔 / 最大帧间隔 / 该间隔内最长的动画回调空档（毫秒）',
    ),
    ...drives.rows.map((r) => {
      const method = r.mode === 'submit' ? t('submitted', '提交') : t('confirmed', '确认');
      const backend = {
        hardware: t('Hardware', '硬件'),
        software: t('Software', '软件'),
        unknown: t('Unknown', '未知'),
      }[r.details?.backend ?? 'unknown'];
      const tier = r.details?.quality;
      const quality =
        tier === 'mixed'
          ? t('Changed', '有变化')
          : tier == null
            ? '—'
            : [t('Performance', '流畅'), t('Balanced', '均衡'), t('High', '精细')][tier];
      const ms = [
        r.details?.p95Ms,
        r.dialMs,
        r.submitMs,
        r.firstMs,
        r.maxDrawMs,
        r.silenceMs,
        r.worstMs,
        r.details?.gap?.betweenMs,
      ]
        .map((n) => n ?? '—')
        .join(' / ');
      const warning = !r.full
        ? t(' · under capacity', ' · 未满房')
        : !r.stable
          ? t(' · interrupted', ' · 中断')
          : '';
      const seat = '#' + r.seat + ' ' + r.language + (r.host ? t(' Host', ' 房主') : '');
      return [seat, backend, quality, method + ' ' + (r.frames / 8).toFixed(3), ms + warning].join(' · ');
    }),
  ].join('\n');
}
input('drives').onchange = async () => {
  const control = input('drives');
  const files = Array.from(control.files ?? []);
  control.disabled = true;
  drives = undefined;
  rejected = false;
  compareDrives();
  try {
    if (files.length !== 6 || files.some((f) => f.size > 2048)) throw new Error();
    drives = combineDrives(await Promise.all(files.map(async (f) => JSON.parse(await f.text()))));
  } catch {
    rejected = true;
  } finally {
    control.value = '';
    control.disabled = false;
    compareDrives();
  }
};
button('driveSave').onclick = () => {
  if (drives) save(drives.rows[0]!.batch + '-drives', drives);
};
