'use client';

// 도매·소매 비교 탭: 같은 품목의 경매가와 소매가를 kg당 가격으로 맞춰 비교합니다.
//  - 경매가 kg당 = 평균가 ÷ 규격의 무게 (예: 10kg 상자 52,000원 → 5,200원/kg). 무게가 아닌 규격(개, 단 등)은 뺍니다.
//  - 소매가 kg당 = API가 주는 'kg환산 가격'
//  - 유통 마진율 = (소매가 − 경매가) ÷ 소매가

import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend, ReferenceLine,
} from 'recharts';
import {
  won, numOrDash, pct, mean, PAGE_SIZE, lastYear, mondayOf, load, save, Change, downloadCsv, Pager,
  PeriodField, ItemCombo,
} from './ui';
import { REGION_LABEL, prevRetail } from './RetailTab';

const MAP_KEY = 'garak-compare-map'; // 소매 품목·품종 → 경매 품목 (직접 고른 짝을 기억)
const STATE_KEY = 'garak-compare';

// 경매 규격 이름에서 무게(kg) 읽기: '10kg 상자' → 10, '500g 봉지' → 0.5, '1개' → null
export function unitKg(label) {
  const m = /^(\d+(?:\.\d+)?)\s*(kg|g)(?![a-z])/i.exec(String(label ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!n) return null;
  return m[2].toLowerCase() === 'g' ? n / 1000 : n;
}

// 소매 품목·품종에 맞을 만한 경매 품목 추천 (좋은 순)
// otherKinds: 품종을 고르지 않았을 때 그 품목의 품종들도 후보로 봅니다.
export function suggestAuction(retailName, kind, auctionItems, otherKinds = []) {
  const plain = (n) => n.replace(/\([^)]*\)/g, '').trim();
  const real = (x) => x && !['일반', '기타'].includes(x);
  const k = real(kind) ? kind : '';
  const kinds = k ? [] : otherKinds.filter(real);
  const score = (n) => {
    const b = plain(n);
    if (k && (n === k || b === k)) return 0; // 품종 이름이 그대로 경매 품목인 경우 (예: 후지, 수미)
    if (b === retailName && /\(일반\)/.test(n)) return 1; // 예: 감자(일반)
    if (b === retailName) return 2; // 예: 사과
    if (kinds.includes(n) || kinds.includes(b)) return 2.5; // 그 품목의 다른 품종 (예: 수미)
    if (k && b.includes(k)) return 3;
    if (b.includes(retailName)) return 4; // 예: 가을(김장)배추
    return 9;
  };
  return auctionItems
    .map((n) => [n, score(n)])
    .filter(([, s]) => s < 9)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'ko'))
    .map(([n]) => n);
}

// 경매 자료 → 날짜별 kg당 가격 (거래량 가중)
function auctionKgByDate(rows, grade) {
  const by = new Map();
  for (const r of rows) {
    if (grade && r.grade !== grade) continue;
    const kg = unitKg(r.unit);
    if (!kg || !r.avg) continue;
    const a = by.get(r.date) || { s: 0, w: 0, plain: [] };
    const q = r.qty > 0 ? r.qty : 0;
    a.s += (r.avg / kg) * q;
    a.w += q;
    a.plain.push(r.avg / kg);
    by.set(r.date, a);
  }
  const out = new Map();
  for (const [d, a] of by) out.set(d, a.w ? Math.round(a.s / a.w) : mean(a.plain));
  return out;
}

// 소매 자료 → 날짜별 kg당 가격 (선택 지역 평균)
function retailKgByDate(rows, { kind, grade, region }) {
  const by = new Map();
  for (const r of rows) {
    if ((kind && r.kind !== kind) || (grade && r.grade !== grade) || !r.kgPrice) continue;
    if (/평균|전국/.test(r.sgg) || (region === 'seoul' && !r.seoul)) continue;
    if (!by.has(r.date)) by.set(r.date, []);
    by.get(r.date).push(r.kgPrice);
  }
  return new Map([...by].map(([d, v]) => [d, mean(v)]));
}

const margin = (retail, whole) => (retail && whole != null ? Math.round(((retail - whole) / retail) * 1000) / 10 : null);

// 두 자료를 날짜(긴 기간은 주)로 맞춰 붙입니다.
function joinSeries(aMap, rMap, weekly) {
  const keyOf = (d) => (weekly ? mondayOf(d) : d);
  const acc = new Map();
  const put = (map, field) => {
    for (const [d, v] of map) {
      const k = keyOf(d);
      const a = acc.get(k) || { date: k, whole: [], retail: [] };
      a[field].push(v);
      acc.set(k, a);
    }
  };
  put(aMap, 'whole');
  put(rMap, 'retail');
  return [...acc.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((a) => {
      const whole = mean(a.whole);
      const retail = mean(a.retail);
      return { date: a.date, whole, retail, diff: whole != null && retail != null ? retail - whole : null, margin: margin(retail, whole) };
    });
}

export default function CompareTab({ period, onMode }) {
  const { range } = period;
  // 소매 쪽
  const [rItems, setRItems] = useState([]);
  const [rCd, setRCd] = useState('');
  const [rKind, setRKind] = useState('');
  const [rRegion, setRRegion] = useState('nation');
  const [rGrade, setRGrade] = useState('');
  // 경매 쪽
  const [markets, setMarkets] = useState([]);
  const [market, setMarket] = useState('');
  const [aItems, setAItems] = useState([]);
  const [aItem, setAItem] = useState('');
  const [aGrade, setAGrade] = useState('');
  const [mapping, setMapping] = useState({});
  // 자료
  const [rData, setRData] = useState(null);
  const [aData, setAData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);

  // 처음: 저장된 선택, 소매 품목 목록, 시장 목록
  useEffect(() => {
    const st = load(STATE_KEY, {});
    setMapping(load(MAP_KEY, {}));
    setRRegion(st.rRegion === 'seoul' ? 'seoul' : 'nation');
    Promise.all([fetch('/api/retail/items').then((r) => r.json()), fetch('/api/markets').then((r) => r.json())])
      .then(([ri, mk]) => {
        const list = ri.items || [];
        setRItems(list);
        onMode?.(ri.mode);
        setRCd(list.some((it) => it.cd === st.rCd) ? st.rCd : list[0]?.cd || '');
        setRKind(st.rKind || '');
        setMarkets(mk.markets || []);
        setMarket((mk.markets || []).some((m) => m.code === st.market) ? st.market : mk.default);
      })
      .catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 시장의 경매 품목 목록
  useEffect(() => {
    if (!market) return;
    fetch(`/api/items?market=${market}`)
      .then((r) => r.json())
      .then((j) => setAItems(j.items || []))
      .catch((e) => setError(String(e)));
  }, [market]);

  const rItem = rItems.find((it) => it.cd === rCd);
  const rName = rItem?.name ?? '';
  const mapKey = `${rCd}|${rKind}`;
  const suggestions = useMemo(
    () => (rName ? suggestAuction(rName, rKind, aItems, rData?.kinds?.length ? rData.kinds : rItem?.kinds || []) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rName, rKind, aItems, rItem, rData?.kinds?.join('|')]
  );

  // 소매 품목·품종이나 시장이 바뀌면 경매 품목을 다시 정합니다: 직접 골랐던 짝 → 추천 1순위
  useEffect(() => {
    if (!aItems.length || !rName) return;
    const remembered = mapping[mapKey];
    setAItem(aItems.includes(remembered) ? remembered : suggestions[0] || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapKey, aItems, suggestions]);

  function chooseAuction(n) {
    setAItem(n);
    const next = { ...mapping, [mapKey]: n };
    setMapping(next);
    save(MAP_KEY, next);
  }

  useEffect(() => {
    save(STATE_KEY, { rCd, rKind, rRegion, market });
  }, [rCd, rKind, rRegion, market]);

  // 소매 자료
  useEffect(() => {
    if (!rCd) return;
    const ctrl = new AbortController();
    setRData(null);
    const qs = new URLSearchParams({ itemCd: rCd, start: range.start, end: range.end });
    fetch(`/api/retail/prices?${qs}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (j.error) throw new Error(j.error);
        setRData(j);
      })
      .catch((e) => e.name !== 'AbortError' && setError(e.message));
    return () => ctrl.abort();
  }, [rCd, range]);

  // 경매 자료
  useEffect(() => {
    if (!aItem || !market) {
      setAData(null);
      return;
    }
    const ctrl = new AbortController();
    setAData(null);
    const qs = new URLSearchParams({ market, item: aItem, start: range.start, end: range.end });
    fetch(`/api/prices?${qs}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (j.error) throw new Error(j.error);
        setAData(j);
      })
      .catch((e) => e.name !== 'AbortError' && setError(e.message));
    return () => ctrl.abort();
  }, [aItem, market, range]);

  useEffect(() => {
    setLoading(Boolean(rCd && aItem && (!rData || !aData)));
    setPage(0);
  }, [rCd, aItem, rData, aData]);

  // 품종·등급 목록이 바뀌어 고른 값이 없어지면 '전체'로
  useEffect(() => {
    if (rData && rKind && !rData.kinds.includes(rKind) && !(rItem?.kinds || []).includes(rKind)) setRKind('');
    if (rData && rGrade && !rData.grades.includes(rGrade)) setRGrade('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rData]);
  useEffect(() => {
    if (aData && aGrade && !aData.grades.includes(aGrade)) setAGrade('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aData]);

  // ── 계산 ──
  const weekly = rData?.sampling === 'weekly' || aData?.sampling === 'weekly';
  const calc = useMemo(() => {
    if (!rData || !aData) return null;
    const rc = { kind: rKind, grade: rGrade, region: rRegion };
    const aMap = auctionKgByDate(aData.rows, aGrade);
    const rMap = retailKgByDate(rData.rows, rc);
    const series = joinSeries(aMap, rMap, weekly);
    const both = series.filter((p) => p.whole != null && p.retail != null);
    const last = both.at(-1) ?? null;
    const avgWhole = mean(both.map((p) => p.whole));
    const avgRetail = mean(both.map((p) => p.retail));
    const avgMargin = margin(avgRetail, avgWhole);

    // 전년 동월: 경매는 1년 전 자료로 월 kg 평균, 소매는 서버가 묶어 둔 kg 평균
    const lastYm = last?.date.slice(0, 7) ?? null;
    let prevWhole = null;
    let prevRetailKg = null;
    if (lastYm) {
      const py = lastYear(lastYm);
      const pm = auctionKgByDate((aData.prevRows || []).filter((r) => r.date.startsWith(py)), aGrade);
      prevWhole = mean([...pm.values()]);
      prevRetailKg = prevRetail(rData, py, { kind: rKind, unit: '', grade: rGrade }, rRegion === 'seoul' ? 'seoulKg' : 'nationKg');
    }
    const curMonth = both.filter((p) => lastYm && p.date.startsWith(lastYm));
    const curMargin = margin(mean(curMonth.map((p) => p.retail)), mean(curMonth.map((p) => p.whole)));
    const prevMargin = margin(prevRetailKg, prevWhole);
    const skippedUnits = [...new Set(aData.rows.filter((r) => !unitKg(r.unit)).map((r) => r.unit))];
    return { series, both, last, avgWhole, avgRetail, avgMargin, lastYm, curMargin, prevMargin, prevWhole, prevRetailKg, skippedUnits };
  }, [rData, aData, rKind, rGrade, rRegion, aGrade, weekly]);

  const marketLabel = markets.find((m) => m.code === market)?.name ?? '';
  const rKinds = rData?.kinds?.length ? rData.kinds : rItem?.kinds || [];
  const tableRows = calc ? [...calc.series].reverse() : [];
  const pages = Math.max(1, Math.ceil(tableRows.length / PAGE_SIZE));
  const slice = tableRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const ym = calc?.lastYm;
  const monthLabel = ym ? `${Number(ym.slice(5, 7))}월` : '';
  const xTick = (d) => ((rData?.days ?? 0) > 366 ? d.slice(2, 7) : d.slice(5));

  function onCsv() {
    downloadCsv(
      `도소매비교_${rName}_${aItem}_${range.start}_${range.end}.csv`,
      [weekly ? '주(월요일)' : '날짜', `경매가/kg(${marketLabel} ${aItem})`, `소매가/kg(${REGION_LABEL[rRegion]} ${rName})`, '가격차/kg', '유통마진율(%)'],
      tableRows.map((p) => [p.date, p.whole, p.retail, p.diff, p.margin])
    );
  }

  return (
    <>
      <div className="card filters compare">
        <div className="group-label retail">소매</div>
        <div className="field">
          <span>소매 품목 <em>{rItems.length ? `${rItems.length}개` : ''}</em></span>
          <ItemCombo
            items={rItems.map((it) => it.name)}
            value={rName}
            onSelect={(n) => {
              const it = rItems.find((x) => x.name === n);
              if (it) {
                setRCd(it.cd);
                setRKind('');
              }
            }}
            loading={!rItems.length && !error}
            label="소매 품목"
            badge={(n) => rItems.find((it) => it.name === n)?.ctgry || ''}
          />
        </div>
        <label className="field">
          <span>품종</span>
          <select value={rKind} onChange={(e) => setRKind(e.target.value)}>
            <option value="">전체 품종</option>
            {rKinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="field">
          <span>지역</span>
          <select value={rRegion} onChange={(e) => setRRegion(e.target.value)}>
            <option value="nation">전국 평균</option>
            <option value="seoul">서울</option>
          </select>
        </label>
        <label className="field">
          <span>등급</span>
          <select value={rGrade} onChange={(e) => setRGrade(e.target.value)}>
            <option value="">전체 등급</option>
            {(rData?.grades || []).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>

        <div className="group-label whole">경매</div>
        <div className="field">
          <span>경매 품목 <em>{suggestions.length ? `추천 ${suggestions.length}개` : ''}</em></span>
          <ItemCombo
            items={[...suggestions, ...aItems.filter((n) => !suggestions.includes(n))]}
            value={aItem}
            onSelect={chooseAuction}
            badge={(n) => (suggestions.includes(n) ? '추천' : '')}
            loading={!aItems.length && !error}
            label="경매 품목"
          />
        </div>
        <label className="field">
          <span>시장</span>
          <select value={market} onChange={(e) => setMarket(e.target.value)}>
            {markets.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>등급</span>
          <select value={aGrade} onChange={(e) => setAGrade(e.target.value)}>
            <option value="">전체 등급</option>
            {(aData?.grades || []).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <div />
        <PeriodField {...period} />
      </div>

      <section className="main">
        <div className="titlebar">
          <h2>{rName || '소매 품목'}{rKind ? ` (${rKind})` : ''} ↔ {aItem || '경매 품목 선택'}</h2>
          <span className="crumbs">
            소매 {REGION_LABEL[rRegion]} · {rGrade || '전체 등급'} | 경매 {marketLabel} · {aGrade || '전체 등급'}
          </span>
        </div>

        {error && <div className="error">불러오기 실패: {error}</div>}
        {rName && aItems.length > 0 && !aItem && (
          <div className="error">'{rName}'에 맞는 경매 품목을 찾지 못했습니다. 위의 경매 품목 칸에서 직접 골라 주세요.</div>
        )}
        {loading && <div className="notice">불러오는 중…</div>}

        {calc && !loading && (
          calc.both.length === 0 ? (
            <div className="card">
              <p className="empty">
                두 자료가 겹치는 날짜가 없습니다. 기간을 넓히거나, 경매 품목·등급을 바꿔 보세요.
                {calc.skippedUnits.length > 0 && ` (무게가 아닌 경매 규격은 비교에서 뺐습니다: ${calc.skippedUnits.join(', ')})`}
              </p>
            </div>
          ) : (
            <>
              <div className="card">
                <div className="sec-head">
                  <h2>kg당 경매가 vs 소매가 · {range.start} ~ {range.end}{weekly ? ' (주 단위)' : ''}</h2>
                </div>
                <div className="stats">
                  <div className="stat">
                    <div className="label">최근 경매가 (kg당)</div>
                    <div className="value">{won(calc.last.whole)}</div>
                    <div className="sub">{marketLabel} {aItem} · {calc.last.date}</div>
                  </div>
                  <div className="stat">
                    <div className="label">최근 소매가 (kg당)</div>
                    <div className="value">{won(calc.last.retail)}</div>
                    <div className="sub">{REGION_LABEL[rRegion]} {rName} · 경매가의 {calc.last.whole ? (calc.last.retail / calc.last.whole).toFixed(1) : '-'}배</div>
                  </div>
                  <div className="stat">
                    <div className="label">유통 마진율 (최근)</div>
                    <div className="value">{calc.last.margin == null ? '-' : `${calc.last.margin}%`}</div>
                    <div className="sub">kg당 가격차 {won(calc.last.diff)}</div>
                  </div>
                  <div className="stat">
                    <div className="label">기간 평균 마진율</div>
                    <div className="value">{calc.avgMargin == null ? '-' : `${calc.avgMargin}%`}</div>
                    <div className="sub">평균 경매가 {won(calc.avgWhole)} · 소매가 {won(calc.avgRetail)}</div>
                  </div>
                  <div className="stat">
                    <div className="label">전년 동월 마진율{ym ? ` (${lastYear(ym)})` : ''}</div>
                    <div className="value">{calc.prevMargin == null ? '-' : `${calc.prevMargin}%`}</div>
                    <div className="sub">
                      {calc.prevMargin == null
                        ? '1년 전 같은 달 자료가 부족합니다'
                        : <>올해 {monthLabel} {calc.curMargin ?? '-'}% · <Change value={calc.curMargin != null ? Math.round((calc.curMargin - calc.prevMargin) * 10) / 10 : null} unit="%p" /></>}
                    </div>
                  </div>
                  <div className="stat">
                    <div className="label">전년 동월 가격 (kg당)</div>
                    <div className="value small">{won(calc.prevWhole)} → {won(calc.prevRetailKg)}</div>
                    <div className="sub">1년 전 {monthLabel} 경매가 → 소매가</div>
                  </div>
                </div>

                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={calc.series} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={xTick} tick={{ fontSize: 12, fill: 'var(--muted)' }} minTickGap={24} />
                    <YAxis tickFormatter={(v) => v.toLocaleString('ko-KR')} tick={{ fontSize: 12, fill: 'var(--muted)' }} width={70} />
                    <Tooltip formatter={(v) => won(v)} />
                    <Legend />
                    <Line type="monotone" dataKey="retail" name={`소매가/kg (${REGION_LABEL[rRegion]})`} stroke="#c98a5b" strokeWidth={2.5} dot={calc.series.length <= 40 ? { r: 3 } : false} connectNulls />
                    <Line type="monotone" dataKey="whole" name={`경매가/kg (${marketLabel})`} stroke="var(--accent)" strokeWidth={2.5} dot={calc.series.length <= 40 ? { r: 3 } : false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>

                <h2 style={{ marginTop: 18 }}>유통 마진율 추이 (%)</h2>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={calc.series} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={xTick} tick={{ fontSize: 12, fill: 'var(--muted)' }} minTickGap={24} />
                    <YAxis unit="%" tick={{ fontSize: 12, fill: 'var(--muted)' }} width={50} domain={['auto', 'auto']} />
                    <Tooltip formatter={(v) => `${v}%`} />
                    <Line type="monotone" dataKey="margin" name="유통 마진율" stroke="#8e6bbf" strokeWidth={2} dot={false} connectNulls />
                    {calc.avgMargin != null && (
                      <ReferenceLine
                        y={calc.avgMargin} stroke="var(--muted)" strokeDasharray="3 3" ifOverflow="extendDomain"
                        label={{ value: `기간 평균 ${calc.avgMargin}%`, position: 'insideTopLeft', fill: 'var(--muted)', fontSize: 12 }}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
                <p className="notice">
                  유통 마진율 = (소매가 − 경매가) ÷ 소매가. 경매가는 무게 규격(kg·g)만 kg당으로 바꿔 거래량 가중 평균했고,
                  소매가는 조사 시장들의 kg환산 가격 평균입니다. 품질·포장·산지가 달라 참고용으로 보세요.
                  {calc.skippedUnits.length > 0 && ` 무게가 아닌 경매 규격은 뺐습니다: ${calc.skippedUnits.join(', ')}.`}
                  {weekly && ' 3개월보다 긴 기간은 주 단위로 맞춰 비교합니다.'}
                </p>
              </div>

              <div className="card">
                <div className="sec-head">
                  <h2>비교 표 ({tableRows.length.toLocaleString('ko-KR')}건)</h2>
                  <button className="ghost" onClick={onCsv}>CSV 내려받기</button>
                </div>
                <div className="table-scroll">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>{weekly ? '주(월요일)' : '날짜'}</th>
                        <th className="num">경매가/kg</th>
                        <th className="num">소매가/kg</th>
                        <th className="num">가격차/kg</th>
                        <th className="num">유통 마진율</th>
                      </tr>
                    </thead>
                    <tbody>
                      {slice.map((p) => (
                        <tr key={p.date}>
                          <td className="date">{p.date}</td>
                          <td className="num">{numOrDash(p.whole)}</td>
                          <td className="num">{numOrDash(p.retail)}</td>
                          <td className="num">{numOrDash(p.diff)}</td>
                          <td className="num strong">{p.margin == null ? '-' : `${p.margin}%`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager page={page} pages={pages} setPage={setPage} />
              </div>
            </>
          )
        )}
      </section>
    </>
  );
}
