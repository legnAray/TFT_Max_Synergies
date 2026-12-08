'use strict';

const sona = 'DA_Sona19';
const collab = 'DA_Collab19';

module.exports = {
  setName: '棱彩音乐盛典',
  dataTftUrl: 'https://jcc.datatft.com/assets/h5-data-cn-19-Dt1XJpEl.json',
  unitNames: {
    DA_AkaliKDA19: '阿卡丽（K/DA）',
    DA_Akali_TrueDamage19: '阿卡丽（真实伤害）',
  },
  unitAliases: { DA_Leona19: ['雷欧娜', '日女'], DA_Sona19: ['琴女'] },
  specialUnits: [
    { name: '纳什男爵', units: ['纳什男爵'], slots: 2, note: '上阵占用 2 个人口。' },
    { name: '娑娜', units: ['娑娜'], minLevel: 10 },
    { name: '史密奇', units: ['史密奇'], minLevel: 9 },
    { name: '洛', units: ['洛'], minLevel: 8 },
    { name: '阿卡丽', units: ['阿卡丽（K/DA）', '阿卡丽（真实伤害）'], exclusive: true },
    { name: '计数口径', note: 'K/DA 按 1 星弈子计数。棱彩任务档位由对局解锁，本表仅记录常规档位。' },
  ],
  ensemble: { trait: collab, fixedMember: sona },
  producer: sona,
  defaultBanUnits: [
    'DA_MissFortune19', 'DA_Aphelios19', 'DA_Janna19', 'DA_Teemo19',
    'DA_BaronNashor19', 'DA_LeeSin19', 'DA_Taliyah19',
  ],
  preset: {
    name: '合奏琴女',
    level: 10,
    mode: 'count',
    noInherent: true,
    units: ['DA_Leona19', sona, 'DA_DrMundo19'],
    pins: { DA_Jazz19: 1, [collab]: 1 },
  },
};
