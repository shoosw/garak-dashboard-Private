// 샘플 데이터: API 키가 없을 때 화면을 확인하기 위한 가짜 데이터입니다.
// 실제 가격이 아닙니다.

import { planDates } from './range.js';

const ITEMS = [
  ['사과', '10kg 상자', 52000], ['배', '15kg 상자', 61000], ['감귤', '5kg 상자', 18000],
  ['딸기', '2kg 상자', 24000], ['포도', '2kg 상자', 21000], ['수박', '1통', 19000],
  ['참외', '10kg 상자', 48000], ['토마토', '5kg 상자', 22000], ['방울토마토', '3kg 상자', 17000],
  ['단감', '10kg 상자', 33000], ['배추', '10kg 망', 9500], ['무', '20kg 상자', 15000],
  ['양배추', '8kg 망', 8000], ['양파', '15kg 망', 16000], ['대파', '1kg 단', 2600],
  ['쪽파', '1kg 단', 5200], ['마늘', '10kg 망', 52000], ['감자', '20kg 상자', 38000],
  ['고구마', '10kg 상자', 27000], ['당근', '20kg 상자', 30000], ['오이', '10kg 상자', 29000],
  ['애호박', '8kg 상자', 21000], ['청양고추', '10kg 상자', 64000], ['피망', '10kg 상자', 45000],
  ['파프리카', '5kg 상자', 26000], ['시금치', '4kg 상자', 15000], ['상추', '4kg 상자', 18000],
  ['깻잎', '2kg 상자', 22000], ['브로콜리', '8kg 상자', 23000], ['새송이버섯', '2kg 상자', 7500],
];

const GRADES = [['특', 1.18], ['상', 1.0], ['보통', 0.82], ['하', 0.65]];

// 같은 입력이면 항상 같은 숫자가 나오는 간단한 난수 (0~1)
function hash01(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h % 100000) / 100000;
}

// 가락시장은 전 품목, 다른 시장은 일부 품목만 거래되는 것처럼 보여줍니다.
export function sampleItems(market = '110001') {
  return ITEMS.map(([name]) => name).filter(
    (name) => market === '110001' || hash01(`${market}-${name}-has`) > 0.25
  );
}

// 날짜마다 정해진 가짜 가격 (계절 변동 + 해마다 조금씩 오름 + 잡음)
function priceOn(name, base, date) {
  const t = new Date(`${date}T00:00:00Z`);
  const dayOfYear = (t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000;
  const phase = hash01(`${name}-phase`) * 2 * Math.PI;
  const season = 0.18 * Math.sin((dayOfYear / 365) * 2 * Math.PI + phase);
  const yearsAgo = (Date.now() - t) / (365 * 86400000);
  const trend = -0.05 * yearsAgo; // 과거일수록 약간 저렴
  const noise = (hash01(`${name}-${date}`) - 0.5) * 0.1;
  const yearShock = (hash01(`${name}-${date.slice(0, 4)}`) - 0.5) * 0.2;
  return Math.max(base * 0.4, base * (1 + season + trend + noise + yearShock));
}

// 규격 두 가지(기본 상자, 작은 상자)를 만들어 규격 선택을 시험할 수 있게 합니다.
function smallUnit(unit) {
  const m = /^(\d+(?:\.\d+)?)(\S*)(.*)$/.exec(unit);
  return m ? `${Number(m[1]) / 2}${m[2]}${m[3]}` : null;
}

export function sampleData(market, itemName, start, end, weekly = false, forceDaily = false) {
  const [name, unit, base0] = ITEMS.find(([n]) => n === itemName) || [itemName, '1상자', 20000];
  // 시장마다 가격 수준이 조금씩 다르게
  const base = base0 * (0.85 + hash01(`${market}-level`) * 0.3);
  const plan = planDates(start, end, weekly, forceDaily);
  const units = [[unit, 1, 1]];
  const small = smallUnit(unit);
  if (small) units.push([small, 0.54, 0.25]);

  const rows = [];
  for (const cands of plan.groups) {
    // 일요일은 경매가 없다고 가정
    const date = cands.find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);
    if (!date) continue;
    const all = priceOn(name, base, date);
    for (const [u, pf, qf] of units) {
      for (const [g, f] of GRADES) {
        const avg = Math.round((all * pf * f * (0.95 + hash01(`${name}-${date}-${u}-${g}`) * 0.1)) / 10) * 10;
        rows.push({
          item: name, date, unit: u, grade: g, avg,
          min: Math.round((avg * 0.7) / 10) * 10,
          max: Math.round((avg * 1.35) / 10) * 10,
          qty: Math.round(1200 * qf * (0.1 + hash01(`${market}-${name}-${date}-${u}-${g}-q`) * 0.35)),
        });
      }
    }
  }
  return { item: name, sampling: plan.mode, rows };
}

// 소매가 샘플 데이터에서 같은 가격 흐름을 쓰기 위해 내보냅니다.
export { ITEMS, priceOn, hash01 };
