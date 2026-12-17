// 공공데이터포털 '한국농수산식품유통공사_기간별 소매가격 정보 조회' API를 서버에서만 호출합니다.
// 인증키는 경매가와 같은 DATA_GO_KR_KEY 를 씁니다 (이 API도 활용신청이 되어 있어야 합니다).

import { promises as fs } from 'fs';
import path from 'path';
import { kstYmd, pool } from './range';
import { thinRowsPure } from './retailAgg';

const KEY = process.env.DATA_GO_KR_KEY || '';

// ── 요청 주소 자동 판별 ──
// 같은 기관 API들은 '서비스 이름/기능 이름' 구조입니다 (예: B552845/katSale/trades, B552845/perDay/price).
// 소매가의 기능 이름은 공개 문서에 없어서, 후보를 차례로 시도해 '서비스 없음' 오류가 아닌 주소를 씁니다.
// 정확한 주소를 알면 .env.local 에 RETAIL_API_URL=전체주소 로 적어 두면 그 주소만 씁니다.
const API_BASE = 'https://apis.data.go.kr/B552845/periodRetail';
const PATH_CANDIDATES = ['/price', '/prices', '/retail', '/info', '/list', '/item', ''];
let apiUrl = process.env.RETAIL_API_URL || null;

// 공공데이터포털 공통 오류 응답 (주소·인증 문제)
function portalError(json) {
  const h = json?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (!h) return null;
  return { code: String(h.returnReasonCode ?? ''), msg: `${h.errMsg ?? ''} ${h.returnAuthMsg ?? ''}`.trim() };
}

async function rawCall(url, params) {
  const res = await fetch(`${url}?${new URLSearchParams({ serviceKey: KEY, returnType: 'json', ...params })}`, { cache: 'no-store' });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text: text.split(KEY).join('***'), json };
}

async function resolveUrl() {
  if (apiUrl) return apiUrl;
  const end = kstYmd().replace(/-/g, '');
  const start = kstYmd(new Date(Date.now() - 14 * 86400000)).replace(/-/g, '');
  const tried = [];
  for (const p of PATH_CANDIDATES) {
    const url = API_BASE + p;
    const r = await rawCall(url, { pageNo: '1', numOfRows: '1', 'cond[exmn_ymd::GTE]': start, 'cond[exmn_ymd::LTE]': end });
    const err = r.json ? portalError(r.json) : null;
    if (err && err.code === '12') { tried.push(p || '(없음)'); continue; } // 서비스 없음 → 다음 후보
    if (err) throw new Error(`소매가 API 오류 ${err.code}: ${err.msg}`); // 인증 오류 등은 바로 알림
    apiUrl = url;
    return url;
  }
  throw new Error(`소매가 API 주소를 찾지 못했습니다 (시도: ${tried.join(', ')}). 공공데이터포털 이 API 화면의 '요청주소'를 확인해 주세요.`);
}

export const hasRetailKey = () => KEY.trim().length > 0;

// 응답 항목 이름 후보 (요청변수 이름을 보고 추정). 실제와 다르면 /api/retail/raw 로 확인해서 앞쪽에 추가하세요.
const FIELDS = {
  date: ['exmn_ymd', 'exmn_de', 'exmn_dt'],
  se: ['se_nm', 'exmn_se_nm', 'clsf_nm', 'se_cd'],
  ctgry: ['ctgry_nm', 'ctgry_cd_nm'],
  ctgryCd: ['ctgry_cd'],
  itemCd: ['item_cd'],
  item: ['item_nm'],
  kindCd: ['vrty_cd'],
  kind: ['vrty_nm'],
  gradeCd: ['grd_cd'],
  grade: ['grd_nm'],
  sggCd: ['sgg_cd'],
  sgg: ['sgg_nm'],
  marketCd: ['mrkt_cd'],
  market: ['mrkt_nm'],
  unit: ['unit', 'unit_nm'],
  unitSize: ['unit_sz', 'unit_size', 'unit_sz_nm'],
  price: ['exmn_dd_prc', 'exmn_prc', 'exmn_dd_pric', 'prc', 'price'],
  kgPrice: ['exmn_dd_cnvs_prc', 'exmn_dd_kg_cnvs_prc', 'kg_cnvs_prc', 'cnvs_prc', 'kg_prc'],
};

function pick(row, keys) {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
  }
  return undefined;
}
// 가격 항목은 이름을 확실히 몰라서, 후보에 없으면 이름에 prc/kg/cnvs 가 들어간 항목을 찾습니다.
function pickPrice(row, kg) {
  const v = pick(row, kg ? FIELDS.kgPrice : FIELDS.price);
  if (v !== undefined) return v;
  const keys = Object.keys(row).filter((k) => /prc|pric|price/i.test(k));
  const isKg = (k) => /kg|cnvs/i.test(k);
  const k = keys.find((x) => (kg ? isKg(x) : !isKg(x)));
  return k ? row[k] : undefined;
}
const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const ymdDash = (v) => {
  const s = String(v ?? '').replace(/[^0-9]/g, '');
  return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '';
};

// ── 날짜 형식 자동 판별 ──
// 설명서 예시는 20251204 형식이지만, 같은 기관의 경매가 API는 2025-12-04 형식으로 동작합니다.
// 최근 2주 범위로 두 형식을 모두 시도해 보고, 자료가 나오는 형식을 기억해서 씁니다.
const DATE_FORMATS = {
  plain: (ymd) => ymd.replace(/-/g, ''), // 20251204
  dash: (ymd) => ymd, // 2025-12-04
};
let dateFormat = null;
async function probeFormat(fmt) {
  const end = kstYmd();
  const start = kstYmd(new Date(Date.now() - 14 * 86400000));
  const { items, total } = await fetchPage(
    { 'cond[exmn_ymd::GTE]': DATE_FORMATS[fmt](start), 'cond[exmn_ymd::LTE]': DATE_FORMATS[fmt](end) },
    1,
    1
  );
  return total || items.length;
}
async function apiDate(ymd) {
  if (!dateFormat) {
    for (const fmt of ['plain', 'dash']) {
      try {
        if (await probeFormat(fmt)) {
          dateFormat = fmt;
          break;
        }
      } catch {}
    }
  }
  return DATE_FORMATS[dateFormat || 'plain'](ymd); // 둘 다 안 되면 기억하지 않고 다음에 다시 시도
}

// 단위 표시: 단위크기 '10' + 단위 '개' → '10개', '1.000' + 'kg' → '1kg'
function fmtRetailUnit(size, unit) {
  const u = String(unit ?? '').trim();
  const s = String(size ?? '').trim();
  if (!s || /^\d/.test(u)) return u || '단위 미상';
  const n = Number(s);
  return `${Number.isFinite(n) ? n : s}${u}`;
}

export const isSeoul = (sggCd, sgg) => String(sggCd ?? '').startsWith('11') || /서울/.test(sgg ?? '');

function extract(json) {
  const body = json?.response?.body ?? json?.body ?? json;
  let items = body?.items?.item ?? body?.items ?? body?.data ?? [];
  if (!Array.isArray(items)) items = items ? [items] : [];
  return { items, total: num(body?.totalCount), header: json?.response?.header ?? json?.header };
}

async function fetchPage(params, page, rows) {
  const url = await resolveUrl();
  const { status, text, json } = await rawCall(url, { pageNo: String(page), numOfRows: String(rows), ...params });
  if (!json) throw new Error(`소매가 API가 JSON이 아닌 응답을 보냈습니다 (HTTP ${status}): ${text.slice(0, 200)}`);
  const perr = portalError(json);
  if (perr) throw new Error(`소매가 API 오류 ${perr.code}: ${perr.msg}`);
  const out = extract(json);
  const code = out.header?.resultCode;
  if (code && !['00', '0', 'INFO-000'].includes(String(code))) {
    throw new Error(`소매가 API 오류 ${code}: ${out.header?.resultMsg ?? ''}`);
  }
  return out;
}

async function fetchAll(params) {
  const all = [];
  const PAGE = 1000;
  for (let page = 1; page <= 300; page++) {
    const { items, total } = await fetchPage(params, page, PAGE);
    all.push(...items);
    if (items.length < PAGE || (total && all.length >= total)) break;
  }
  return all;
}

export async function fetchRetailRaw(start, end, itemCd) {
  const params = { 'cond[exmn_ymd::GTE]': await apiDate(start), 'cond[exmn_ymd::LTE]': await apiDate(end) };
  if (itemCd) params['cond[item_cd::EQ]'] = itemCd;
  const { items, total, header } = await fetchPage(params, 1, 3);
  return { header, total, firstRows: items, dateFormat, apiUrl: apiUrl?.replace('https://apis.data.go.kr', '') };
}

// 점검용: 주소 후보 × 날짜 형식별로 API가 돌려준 원본 응답 앞부분을 보여줍니다 (인증키는 *** 로 가림).
export async function diagnoseRetail(start, end) {
  const out = [];
  const urls = process.env.RETAIL_API_URL ? [process.env.RETAIL_API_URL] : PATH_CANDIDATES.map((p) => API_BASE + p);
  for (const url of urls) {
    for (const fmt of ['plain', 'dash']) {
      try {
        const r = await rawCall(url, {
          pageNo: '1', numOfRows: '2',
          'cond[exmn_ymd::GTE]': DATE_FORMATS[fmt](start), 'cond[exmn_ymd::LTE]': DATE_FORMATS[fmt](end),
        });
        const err = r.json ? portalError(r.json) : null;
        out.push({ 주소: url.replace('https://apis.data.go.kr', ''), 날짜형식: DATE_FORMATS[fmt](start), http: r.status, 응답앞부분: err ? `${err.code} ${err.msg}` : r.text.slice(0, 1200) });
        if (err?.code === '12') break; // 이 주소는 없음 → 날짜 형식은 볼 필요 없음
      } catch (e) {
        out.push({ 주소: url, 오류: String(e.message || e).split(KEY).join('***') });
      }
    }
  }
  return out;
}

// 단위가 무게(g·kg)면 그 무게(kg)를, 아니면 null (예: 단위 g + 크기 100 → 0.1)
function weightKg(size, unit) {
  const u = String(unit ?? '').trim().toLowerCase();
  const n = Number(String(size ?? '').trim() || 1);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (u === 'kg') return n;
  if (u === 'g') return n / 1000;
  return null;
}

// 화면에 필요한 값만 남긴 한 줄
// kg당 가격: 단위가 무게면 '가격 ÷ 무게'로 직접 계산합니다.
//   (API의 환산가격 exmn_dd_cnvs_prc 가 축산물 등에서 kg당 값과 맞지 않는 경우가 있어서)
//   10개·1포기처럼 무게가 아닌 단위만 API 환산가격을 씁니다.
function compact(r) {
  const sggCd = String(pick(r, FIELDS.sggCd) ?? '');
  const sgg = String(pick(r, FIELDS.sgg) ?? '') || sggCd;
  return {
    date: ymdDash(pick(r, FIELDS.date)),
    itemCd: String(pick(r, FIELDS.itemCd) ?? ''),
    item: String(pick(r, FIELDS.item) ?? ''),
    kind: String(pick(r, FIELDS.kind) ?? '') || '일반',
    grade: String(pick(r, FIELDS.grade) ?? '') || '등급없음',
    sggCd,
    sgg,
    market: String(pick(r, FIELDS.market) ?? ''),
    se: String(pick(r, FIELDS.se) ?? ''),
    unit: fmtRetailUnit(pick(r, FIELDS.unitSize), pick(r, FIELDS.unit)),
    price: num(pickPrice(r, false)) || null,
    kgPrice: (() => {
      const price = num(pickPrice(r, false));
      const kg = weightKg(pick(r, FIELDS.unitSize), pick(r, FIELDS.unit));
      if (price && kg) return Math.round(price / kg);
      return num(pickPrice(r, true)) || null;
    })(),
    seoul: isSeoul(sggCd, sgg),
    ctgry: String(pick(r, FIELDS.ctgry) ?? ''),
    ctgryCd: String(pick(r, FIELDS.ctgryCd) ?? ''),
  };
}

// ── 저장: 품목별·월별로 .cache/retail 폴더에 저장합니다 ──
const CACHE_ROOT = path.join(process.cwd(), '.cache', 'retail');
const mem = new Map();
const TTL = 10 * 60 * 1000;

const lastDayOf = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const ageDays = (ymd) =>
  Math.round((new Date(`${kstYmd()}T00:00:00Z`) - new Date(`${ymd}T00:00:00Z`)) / 86400000);

async function cached(file, memKey, permanentIf, loader) {
  const hit = mem.get(memKey);
  if (hit && (hit.permanent || Date.now() - hit.at < TTL)) return hit.value;
  try {
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    mem.set(memKey, { value, permanent: true });
    return value;
  } catch {}
  const value = await loader();
  const permanent = permanentIf(value);
  if (permanent) {
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(value));
    } catch {}
  }
  mem.set(memKey, { value, at: Date.now(), permanent });
  return value;
}

// 한 품목의 한 달 치 자료
async function fetchMonth(itemCd, ym) {
  const today = kstYmd();
  const first = `${ym}-01`;
  if (first > today) return [];
  const last = lastDayOf(ym) > today ? today : lastDayOf(ym);
  return cached(
    path.join(CACHE_ROOT, itemCd, `${ym}.json`),
    `m/${itemCd}/${ym}`,
    // 달이 끝나고 3일 지났고 자료가 있으면 확정으로 보고 저장 (빈 결과는 저장하지 않음)
    (rows) => rows.length > 0 && ageDays(lastDayOf(ym)) >= 3,
    async () =>
      (await fetchAll({
        'cond[exmn_ymd::GTE]': await apiDate(first),
        'cond[exmn_ymd::LTE]': await apiDate(last),
        'cond[item_cd::EQ]': itemCd,
      })).map(compact)
  );
}

function monthsBetween(start, end) {
  const out = [];
  let [y, m] = start.slice(0, 7).split('-').map(Number);
  const [ey, em] = end.slice(0, 7).split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

export async function realRetailData(itemCd, start, end, weekly = false) {
  const months = monthsBetween(start, end);
  const chunks = await pool(months, 3, (ym) => fetchMonth(itemCd, ym));
  return thinRowsPure(chunks.flat(), start, end, weekly);
}

// 하루 치 품목 목록 (품목코드, 이름, 부류, 품종). 지난 날짜는 .cache/retail/items 에 저장합니다.
async function itemsOfDay(d) {
  return cached(
    path.join(CACHE_ROOT, 'items', `${d}.json`),
    `items/${d}`,
    (v) => v.length > 0 && ageDays(d) >= 2,
    async () => {
      const day = await apiDate(d);
      const cond = { 'cond[exmn_ymd::GTE]': day, 'cond[exmn_ymd::LTE]': day };
      let raw;
      try {
        // 필요한 항목만 받아서 빠르게 (지원하지 않으면 전체 항목으로 다시)
        raw = await fetchAll({ ...cond, selectable: 'item_cd,item_nm,ctgry_cd,ctgry_nm,vrty_nm' });
        if (raw.length && !raw[0].item_cd) raw = await fetchAll(cond);
      } catch {
        raw = await fetchAll(cond);
      }
      const map = new Map();
      for (const r of raw.map(compact)) {
        if (!r.itemCd) continue;
        const it = map.get(r.itemCd) || { cd: r.itemCd, name: r.item, ctgry: r.ctgry, ctgryCd: r.ctgryCd, kinds: new Set() };
        it.kinds.add(r.kind);
        map.set(r.itemCd, it);
      }
      return [...map.values()].map((it) => ({ ...it, kinds: [...it.kinds].sort() }));
    }
  );
}

// 품목 목록: 최근 7일을 합칩니다.
// (주말에는 축산물만 조사하는 등 요일마다 조사 품목이 달라서, 하루만 보면 농산물이 빠질 수 있음)
export async function realRetailItems() {
  const days = Array.from({ length: 7 }, (_, i) => kstYmd(new Date(Date.now() - i * 86400000)));
  const lists = await pool(days, 3, (d) => itemsOfDay(d).catch(() => []));
  const merged = new Map();
  for (const it of lists.flat()) {
    const cur = merged.get(it.cd);
    if (!cur) merged.set(it.cd, { ...it, kinds: [...it.kinds] });
    else cur.kinds = [...new Set([...cur.kinds, ...it.kinds])].sort();
  }
  // 부류 순서(식량작물 → 채소류 → 특용작물 → 과일류 → 축산물 → 수산물), 그 안에서 이름순
  return [...merged.values()].sort(
    (a, b) => (a.ctgryCd || '9').localeCompare(b.ctgryCd || '9') || a.name.localeCompare(b.name, 'ko')
  );
}

export { monthsBetween };
