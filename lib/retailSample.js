// 소매가 샘플 데이터: API 키가 없을 때 화면 확인용 가짜 데이터입니다. 실제 가격이 아닙니다.
// 경매가 샘플과 같은 가격 흐름에 유통 마진을 붙여서, 비교 탭도 그럴듯하게 보이게 합니다.

import { ITEMS, priceOn, hash01 } from './sample';
import { thinRowsPure } from './retailAgg';

// 품목별 소매 단위와 그 단위의 대략 무게(kg), 품종
const RETAIL = {
  사과: ['10개', 3, ['후지', '홍로']], 배: ['10개', 5, ['신고']], 감귤: ['10개', 1, ['노지']],
  딸기: ['100g', 0.1, ['설향']], 포도: ['1kg', 1, ['캠벨얼리', '샤인마스캇']], 수박: ['1개', 7, ['일반']],
  참외: ['10개', 3, ['일반']], 토마토: ['1kg', 1, ['일반']], 방울토마토: ['1kg', 1, ['일반']],
  단감: ['10개', 2, ['부유']], 배추: ['1포기', 3, ['가을']], 무: ['1개', 1.5, ['가을']],
  양배추: ['1포기', 2, ['일반']], 양파: ['1kg', 1, ['일반']], 대파: ['1kg', 1, ['일반']],
  쪽파: ['1kg', 1, ['일반']], 마늘: ['1kg', 1, ['깐마늘']], 감자: ['100g', 0.1, ['수미']],
  고구마: ['1kg', 1, ['밤']], 당근: ['1kg', 1, ['일반']], 오이: ['10개', 2, ['다다기']],
  애호박: ['1개', 0.3, ['일반']], 청양고추: ['100g', 0.1, ['일반']], 피망: ['100g', 0.1, ['청']],
  파프리카: ['200g', 0.2, ['일반']], 시금치: ['100g', 0.1, ['일반']], 상추: ['100g', 0.1, ['적']],
  깻잎: ['100g', 0.1, ['일반']], 브로콜리: ['1개', 0.4, ['일반']], 새송이버섯: ['100g', 0.1, ['일반']],
};
const FRUITS = new Set(['사과', '배', '감귤', '딸기', '포도', '수박', '참외', '토마토', '방울토마토', '단감']);

const REGIONS = [
  ['1101', '서울', ['통인시장', '이마트 용산']], ['1102', '서울', ['경동시장']],
  ['2100', '부산', ['부전시장']], ['2200', '대구', ['칠성시장']], ['2300', '인천', ['모래내시장']],
  ['2400', '광주', ['양동시장']], ['2500', '대전', ['역전시장']], ['2600', '울산', ['수암시장']],
  ['3111', '수원', ['지동시장']], ['3311', '청주', ['육거리시장']], ['3511', '전주', ['남부시장']],
  ['3811', '창원', ['마산어시장']],
];
const GRADES = [['상품', 1], ['중품', 0.86]];

const auctionKg = (unit) => {
  const m = /^(\d+(?:\.\d+)?)kg/.exec(unit);
  return m ? Number(m[1]) : 7; // '1통'(수박)은 약 7kg으로 봅니다
};

export function sampleRetailItems() {
  return ITEMS.map(([name], i) => ({
    cd: String(100 + i),
    name,
    ctgry: FRUITS.has(name) ? '과일류' : '채소류',
    kinds: RETAIL[name]?.[2] ?? ['일반'],
  }));
}

export function sampleRetailData(itemCd, start, end, weekly = false) {
  const idx = Number(itemCd) - 100;
  const [name, aUnit, aBase] = ITEMS[idx] || ITEMS[0];
  const [unit, unitKg, kinds] = RETAIL[name] || ['1kg', 1, ['일반']];
  const perKg = aBase / auctionKg(aUnit); // 경매가 kg당 기준
  const rows = [];
  // 기간 안의 모든 날짜(일요일 제외)
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  for (let t = s; t <= e; t = new Date(t.getTime() + 86400000)) {
    if (t.getUTCDay() === 0) continue;
    const date = t.toISOString().slice(0, 10);
    // 소매가는 경매가를 3일쯤 늦게 따라간다고 가정
    const lag = new Date(t.getTime() - 3 * 86400000).toISOString().slice(0, 10);
    const whole = priceOn(name, perKg, lag);
    for (const [sggCd, sgg, markets] of REGIONS) {
      const markup = 1.5 + hash01(`${sggCd}-markup`) * 0.35 + (sgg === '서울' ? 0.12 : 0);
      for (const market of markets) {
        for (const [ki, kind] of kinds.entries()) {
          for (const [grade, gf] of GRADES) {
            const noise = 0.96 + hash01(`${name}-${date}-${market}-${kind}-${grade}`) * 0.08;
            const kg = whole * markup * gf * (1 + ki * 0.15) * noise;
            const price = Math.max(10, Math.round((kg * unitKg) / 10) * 10);
            rows.push({
              date, itemCd: String(itemCd), item: name, kind, grade, sggCd, sgg, market,
              se: market.includes('이마트') ? '대형유통' : '전통시장',
              unit, price, kgPrice: Math.round(price / unitKg), seoul: sgg === '서울',
              ctgry: FRUITS.has(name) ? '과일류' : '채소류',
            });
          }
        }
      }
    }
  }
  return thinRowsPure(rows, start, end, weekly);
}
