import './vendor/pinyin-pro.js';

// Names used in the original localization and in these Chinese community references:
// https://www.taptap.cn/moment/39828103534478085
// https://www.gamersky.com/handbooksy/202308/1638795.shtml
// https://www.233leyuan.com/post-detail/2066272612837744640
// https://www.233leyuan.com/post-detail/2066270894161367040
// https://www.233leyuan.com/post-detail/1752148499246096384
const aliases = {
  '8-BIT': ['老八','街机','游戏机'],
  ALLI: ['艾莉'],
  ASH: ['垃圾桶'],
  BARLEY: ['酒保','瓶子','火法'],
  BEA: ['蜜蜂','小蜜蜂'],
  BIBI: ['棒球'],
  BO: ['老鹰','鹰眼','阿渤蛋'],
  BROCK: ['导弹男','导弹','火箭','猴'],
  BUZZ: ['恐龙'],
  CHESTER: ['小丑'],
  COLETTE: ['病娇'],
  CORDELIUS: ['蘑菇'],
  CROW: ['乌鸦'],
  DARRYL: ['桶子','滚筒','垃圾桶'],
  DYNAMIKE: ['麦克','老麦','炸弹麦克','炸弹老头','炸弹狂'],
  EDGAR: ['围巾','506','ADJ'],
  'EL PRIMO': ['拳王','表哥','普利莫'],
  FRANK: ['大锤'],
  GALE: ['老头'],
  GENE: ['神灯'],
  GRIFF: ['收银机','黑心老板'],
  JACKY: ['钻头'],
  KIT: ['猫咪','猫'],
  'LARRY & LAWRIE': ['双子','双子星','拉里劳里'],
  LEON: ['变色龙'],
  LOU: ['罗叔'],
  MICO: ['猴子','猴','悟空','悟空米科'],
  MORTIS: ['铲子','吸血鬼'],
  'MR. P': ['企鹅'],
  NITA: ['熊'],
  OTIS: ['水猴子'],
  PAM: ['大妈','奶妈'],
  PENNY: ['大炮'],
  PIPER: ['公主','小辣椒'],
  POCO: ['奶爸','吉他手'],
  RICO: ['弹射','瑞科谢','Ricochet'],
  ROSA: ['草王'],
  RUFFS: ['狗子','二狗子'],
  SHELLY: ['喷子'],
  SPIKE: ['仙人掌'],
  SQUEAK: ['口水','口水怪'],
  'STARR NOVA': ['星妙超新星'],
  STU: ['司徒','王司徒'],
  SURGE: ['机甲','饮料机','瑟爹'],
};

const textKey = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const pinyinOptions = {toneType:'none', nonZh:'consecutive'};
const soundKey = value => textKey(globalThis.pinyinPro.pinyin(value.normalize('NFKC'),{
  ...pinyinOptions,
}).normalize('NFD').replace(/\p{M}/gu,''));
const initialKey = value => textKey(globalThis.pinyinPro.pinyin(value.normalize('NFKC'),{
  ...pinyinOptions, pattern:'first',
}));

export function createHeroSearch(heroes, localizedName) {
  const index = heroes.map(hero => {
    const names = [hero, localizedName(hero)];
    const otherNames = aliases[hero.toUpperCase()] || [];
    const labels = [...names,...otherNames];
    return {
      hero,
      official: names.map(textKey),
      aliases: otherNames.map(textKey),
      all: labels.map(textKey),
      sounds: labels.map(soundKey),
      initials: labels.filter(label => /\p{Script=Han}/u.test(label)).map(initialKey),
    };
  });
  return query => {
    const literal = textKey(query);
    if (!literal) return null;
    const phonetic = soundKey(query);
    const initials = /^[a-z0-9]+$/.test(literal) ? literal : '';
    const matches = new Map();
    for (const row of index) {
      if (row.official.includes(literal)) matches.set(row.hero,7);
      else if (row.aliases.includes(literal)) matches.set(row.hero,6);
      else if (row.all.some(label => label.includes(literal))) matches.set(row.hero,5);
      else if (phonetic && row.sounds.includes(phonetic)) matches.set(row.hero,4);
      else if (initials && row.initials.includes(initials)) matches.set(row.hero,3);
      else if (phonetic.length >= 3 && row.sounds.some(label => label.includes(phonetic))) matches.set(row.hero,2);
      else if (initials && row.initials.some(label => label.startsWith(initials))) matches.set(row.hero,1);
    }
    return matches;
  };
}
