// 공공데이터포털 '전국 공영도매시장 정산정보' API를 서버에서만 호출하는 코드입니다.
// 이 파일은 서버(API 라우트)에서만 불러오므로 인증키가 브라우저로 가지 않습니다.

import { promises as fs } from 'fs';
import path from 'path';
import { kstYmd, planDates, pool } from './range.js';

export { kstYmd };

const API_URL = process.env.GARAK_API_URL || 'https://apis.data.go.kr/B552845/katSale/trades';
const KEY = process.env.DATA_GO_KR_KEY || '';

export const hasKey = () => KEY.trim().length > 0;

// API 응답의 항목 이름이 문서마다 조금씩 달라서, 후보 이름을 여러 개 두고 먼저 찾은 값을 씁니다.
// 실제 응답과 다르면 /api/raw 로 확인한 이름을 앞쪽에 추가하세요.
const FIELDS = {
  item: ['gds_sclsf_nm', 'gds_mclsf_nm', 'corp_gds_item_nm', 'pdlt_nm', 'item_nm'],
  grade: ['grd_nm', 'corp_grd_nm', 'mtc_grad_nm', 'grade_nm'],
  unit: ['unit_nm', 'corp_unit_nm'],
  pkg: ['pkg_nm', 'pkg_stle_nm'],
  unitQty: ['unit_qty', 'kg_unit_cnvr_qyt'],
  avg: ['avgprc', 'avg_prc', 'avg_pric', 'prce'],
  min: ['lwprc', 'min_prc', 'low_prc'],
  max: ['hgprc', 'max_prc', 'high_prc'],
  qty: ['unit_tot_qty', 'tot_qty', 'qty', 'unit_qyt'],
  market: ['whsl_mrkt_cd', 'whsl_mrkt_code'],
};

function pick(row, keys) {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
  }
  return undefined;
}
const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// 응답 모양이 여러 형태일 수 있어서 배열을 찾아 꺼냅니다.
function extractRows(json) {
  const body = json?.response?.body ?? json?.body ?? json;
  let items = body?.items?.item ?? body?.items ?? body?.data ?? [];
  if (!Array.isArray(items)) items = items ? [items] : [];
  const total = num(body?.totalCount);
  const header = json?.response?.header ?? json?.header;
  return { items, total, header };
}

// API를 몇 번 불렀는지, 어떤 날짜에서 오류가 났는지 기록합니다 (매일 자동 갱신 기록·점검용).
export const apiStats = { calls: 0, errors: [] };

// 일시적인 접속 오류·서버 오류는 잠깐 쉬었다가 최대 3번까지 다시 시도합니다.
async function fetchPage(market, date, page, rows) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fetchPageOnce(market, date, page, rows);
    } catch (e) {
      last = e;
      // 호출 한도 초과·인증키 오류처럼 다시 해도 소용없는 오류는 바로 멈춤
      if (/LIMITED|EXCEEDS|SERVICE_KEY|SERVICE KEY|API 오류 (22|30|31|32|33)\b/i.test(String(e.message))) break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
  throw last;
}

async function fetchPageOnce(market, date, page, rows) {
  apiStats.calls += 1;
  const params = new URLSearchParams({
    serviceKey: KEY,
    pageNo: String(page),
    numOfRows: String(rows),
    returnType: 'json',
    'cond[trd_clcln_ymd::EQ]': date,
    'cond[whsl_mrkt_cd::EQ]': market,
  });
  // 서버가 응답 없이 멈춰 있을 때 오래 기다리지 않도록 시간 제한을 둡니다 (기본 60초).
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Number(process.env.GARAK_FETCH_TIMEOUT_MS || 60000));
  let res, text;
  try {
    res = await fetch(`${API_URL}?${params}`, { cache: 'no-store', signal: ac.signal });
    text = await res.text();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('API가 제한 시간 안에 응답하지 않았습니다 (시간 초과)');
    throw e;
  } finally {
    clearTimeout(timer);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`API가 JSON이 아닌 응답을 보냈습니다 (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  const out = extractRows(json);
  const code = out.header?.resultCode;
  if (code && !['00', '0', 'INFO-000'].includes(String(code))) {
    throw new Error(`API 오류 ${code}: ${out.header?.resultMsg ?? ''}`);
  }
  return out;
}

export async function fetchRawSample(market, date) {
  const { items, total, header } = await fetchPage(market, date, 1, 3);
  return { header, total, firstRows: items };
}

// ── 하루 치 데이터를 품목·단위·등급별로 요약해서 저장합니다 ──
function compact(rows, market) {
  const map = new Map();
  for (const r of rows) {
    const m = pick(r, FIELDS.market);
    if (m !== undefined && String(m) !== market) continue;
    const item = pick(r, FIELDS.item);
    if (!item) continue;
    const unit =
      [pick(r, FIELDS.unitQty), pick(r, FIELDS.unit), pick(r, FIELDS.pkg)].filter(Boolean).join(' ') ||
      '단위 미상';
    const grade = pick(r, FIELDS.grade) || '등급없음';
    const key = `${item}|${unit}|${grade}`;
    const q = num(pick(r, FIELDS.qty)) || 1;
    const avg = num(pick(r, FIELDS.avg));
    const lo = num(pick(r, FIELDS.min));
    const hi = num(pick(r, FIELDS.max));
    const c = map.get(key) || { item, unit, grade, sum: 0, qty: 0, min: null, max: null };
    c.sum += avg * q;
    c.qty += q;
    if (lo > 0) c.min = c.min == null ? lo : Math.min(c.min, lo);
    if (hi > 0) c.max = c.max == null ? hi : Math.max(c.max, hi);
    map.set(key, c);
  }
  return [...map.values()].map((c) => ({
    item: c.item, unit: c.unit, grade: c.grade,
    avg: c.qty ? Math.round(c.sum / c.qty) : 0, qty: c.qty, min: c.min, max: c.max,
  }));
}

// 지난 날짜는 시장별로 컴퓨터에 파일로 저장해 두고 다시 부르지 않습니다 (.cache 폴더).
const CACHE_ROOT = path.join(process.cwd(), '.cache', 'garak');
const mem = new Map();
const TTL_RECENT = 10 * 60 * 1000;
// 서울가락 하루 자료는 품목·규격·등급별로 보통 1,000줄 넘게 나옵니다. 이보다 크게 적으면 덜 올라온 날로 봅니다.
export const FULL_DAY_ROWS = 300;

function ageDays(date) {
  return Math.round((new Date(`${kstYmd()}T00:00:00Z`) - new Date(`${date}T00:00:00Z`)) / 86400000);
}

export async function fetchDay(market, date) {
  const memKey = `${market}/${date}`;
  const hit = mem.get(memKey);
  if (hit && (hit.permanent || Date.now() - hit.at < TTL_RECENT)) return hit.rows;

  const dir = path.join(CACHE_ROOT, market);
  const file = path.join(dir, `${date}.json`);
  try {
    const rows = JSON.parse(await fs.readFile(file, 'utf8'));
    mem.set(memKey, { rows, permanent: true });
    return rows;
  } catch {}

  const raw = [];
  const PAGE = 1000;
  try {
    for (let page = 1; page <= 50; page++) {
      const { items, total } = await fetchPage(market, date, page, PAGE);
      raw.push(...items);
      if (items.length < PAGE || (total && raw.length >= total)) break;
    }
  } catch (e) {
    apiStats.errors.push({ date, message: `${e.message || e}${e.cause?.code ? ` (${e.cause.code})` : ''}`.slice(0, 300) });
    throw e;
  }
  const rows = compact(raw, market);

  // 정산 자료는 며칠 뒤에 확정될 수 있어서, 충분히 지난 날짜만 파일로 저장합니다.
  // 빈 결과는 일요일만 저장합니다. (API가 잠시 빈 결과를 돌려준 평일이 '거래 없는 날'로 굳지 않게)
  const age = ageDays(date);
  const sunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
  // 자료가 평소보다 훨씬 적은 날(예: 2026-12-12)은 원본이 아직 덜 올라온 것일 수 있어 30일이 지나기 전에는 저장하지 않습니다.
  const full = rows.length >= FULL_DAY_ROWS;
  const permanent =
    (rows.length > 0 && age >= 3 && (full || age >= 30)) || (rows.length === 0 && sunday && age >= 10);
  if (permanent) {
    try {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(file, JSON.stringify(rows));
    } catch {}
  }
  mem.set(memKey, { rows, at: Date.now(), permanent });
  return rows;
}

// PC에 저장돼 있고 거래 자료가 있는 날짜 목록 (API를 부르지 않고 바로 쓸 수 있는 날)
// 휴일처럼 빈 파일([])로 저장된 날은 뺍니다.
export async function cachedDays(market) {
  const dir = path.join(CACHE_ROOT, market);
  try {
    const names = (await fs.readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    const out = [];
    for (const f of names) {
      const st = await fs.stat(path.join(dir, f)).catch(() => null);
      if (st && st.size > 2) out.push(f.slice(0, 10));
    }
    return out;
  } catch {
    return [];
  }
}

export async function realItems(market) {
  // 최근 거래일 여러 날의 품목을 합칩니다.
  // (오늘·토요일처럼 경매가 진행 중이거나 일부만 올라온 날 하나만 보면 품목이 크게 줄어 보이기 때문)
  const names = new Set();
  let days = 0;
  for (let i = 0; i < 14 && days < 5; i++) {
    const d = kstYmd(new Date(Date.now() - i * 86400000));
    const rows = await fetchDay(market, d).catch(() => []);
    if (!rows.length) continue;
    rows.forEach((r) => names.add(r.item));
    days++;
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'ko'));
}

// 규격 이름 정리: "10.000 kg 상자" → "10kg 상자", "20.000 kg ." → "20kg"
export function fmtUnit(u) {
  const s = String(u ?? '')
    .split(/\s+/)
    .filter((t) => t && t !== '.' && t !== '-')
    .map((t) => (/^\d+(\.\d+)?$/.test(t) ? String(Number(t)) : t))
    .join(' ')
    .replace(/^(\d+(?:\.\d+)?) (kg|g|L|ml|개|입|과|속|단|포기|통)(?=\s|$)/i, '$1$2');
  return s || '단위 미상';
}

const GRADE_ORDER = ['특', '상', '중', '보통', '하', '등외', '등급없음'];
// 등급이 비어 있거나 '.', '-' 처럼 의미 없는 값이면 '등급없음'으로 표시
const fmtGrade = (g) => (g && !/^[.\-\s]*$/.test(g) ? String(g).trim() : '등급없음');

export const gradeRank = (g) => {
  const i = GRADE_ORDER.indexOf(g);
  return i === -1 ? GRADE_ORDER.length : i;
};

// 기간 안의 해당 품목 자료를 날짜·규격·등급별로 모두 보냅니다.
// 그래프·표·등급별 평균가의 조건(규격, 등급)은 화면에서 골라 걸러 씁니다.
export async function realData(market, itemName, start, end, weekly = false, forceDaily = false) {
  const plan = planDates(start, end, weekly, forceDaily);

  // 표본 후보일 중 거래가 있는 첫날의 데이터를 씁니다.
  const fetchGroup = async (cands) => {
    for (const d of cands) {
      const rows = await fetchDay(market, d).catch(() => null);
      if (rows && rows.length) return { date: d, rows };
    }
    return null;
  };
  const got = (await pool(plan.groups, 4, fetchGroup)).filter(Boolean);

  const rows = [];
  for (const g of got) {
    for (const r of g.rows) {
      if (r.item !== itemName) continue;
      rows.push({
        item: r.item, date: g.date, unit: fmtUnit(r.unit), grade: fmtGrade(r.grade),
        avg: r.avg, min: r.min, max: r.max, qty: r.qty,
      });
    }
  }
  return { item: itemName, sampling: plan.mode, rows };
}
