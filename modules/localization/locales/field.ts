import type { Language } from '../i18n.ts';

// Referenced only by the opt-in field kit. Keep these labels out of the game bundle.
const en = {
  title: 'Driving test · 8 s',
  help: 'Park outdoors. Arm, resume and hold W, ↑ or touch throttle. After 8 s reopen the menu to save locally.',
  batch: 'Run (4 digits)',
  seat: 'Seat',
  device: 'Only one player uses this physical device',
  cancel: 'Cancel',
  arm: 'Arm',
  save: 'Save JSON',
  invalid: 'Enter four digits.',
  park: 'Get in the car and stop outdoors before arming the test.',
  ready: 'Ready. Resume and accelerate from rest.',
  recording: 'Recording',
  full: 'Six online',
  interrupted: 'Check occupancy or interruption',
  completed: ' completed',
  submitted: ' submitted',
};
export const driveLabels = {
  en,
  'zh-CN': {
    title: '驾驶测试 · 8 秒',
    help: '在室外停稳。准备后回到游戏，按住 W、↑ 或触屏油门。8 秒后重新打开菜单，在本机保存。',
    batch: '编号（4 位数字）',
    seat: '席位',
    device: '这台实体设备只运行一个席位',
    cancel: '取消',
    arm: '准备',
    save: '保存 JSON',
    invalid: '请输入四位数字。',
    park: '请先上车，在室外停稳后再点准备。',
    ready: '已准备。回到游戏，从静止开始加速。',
    recording: '记录中',
    full: '六人在线',
    interrupted: '请检查人数或中断情况',
    completed: ' 帧已确认完成',
    submitted: ' 帧已提交',
  },
} satisfies Record<Language, typeof en>;
