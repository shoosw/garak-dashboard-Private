'use client';

// 소매가 탭: 한국농수산식품유통공사 기간별 소매가격 (지역·품목·품종·단위·등급·기간)
// 지역은 '전국 평균'(조사한 모든 시장의 평균)과 '서울'(서울 시장들의 평균) 두 가지로 봅니다.

import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
  BarChart, Bar, ReferenceLine, Cell,
} from 'recharts';
import { yearlyByMonth } from '../lib/range';
import {
  won, numOrDash, pct, mean, PAGE_SIZE, YEAR_COLORS, lastYear, load, save, Change, downloadCsv, Pager,
  CondSelects, PeriodField, ItemCombo, Favorites, useFavorites, StarButton,
} from './ui';

const FAV_KEY = 'garak-retail-favorites';
const ITEM_KEY = 'garak-retail-item';
const REGION_KEY = 'garak-retail-region';

export const REGION_LABEL = { nation: '전국 평균', seoul: '서울' };
const isSummaryRegion = (sgg) => /평균|전국/.test(sgg || '');

// 조건에 맞는 줄인지 ('' = 전체)
const fits = (r, { kind, unit, grade }) =>
  (!kind || r.kind === kind) && (!unit || r.unit === unit) && (!grade || r.grade === grade);
const inRegion = (r, region) => !isSummaryRegion(r.sgg) && (region !== 'seoul' || r.seoul);

// 날짜별 전국 평균·서울 평균 (오래된 날짜 → 최신)
export function retailSeries(rows, cond, field = 'price') {
  const byDate = new Map();
  for (const r of rows) {
    if (!fits(r, cond) || isSummaryRegion(r.sgg) || !r[field]) continue;
    if (!byDate.has(r.date)) byDate.set(r.date, { nation: [], seoul: [] });
    const d = byDate.get(r.date);
    d.nation.push(r[field]);
    if (r.seoul) d.seoul.push(r[field]);
  }
  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, d]) => ({ date, nation: mean(d.nation), seoul: mean(d.seoul) }));
}

// 1년 전 같은 달 평균 (서버가 미리 묶어 둔 값에서 찾기)
export function prevRetail(data, ym, { kind, unit, grade }, key) {
  return data.prevMonthly?.[`${ym}|${kind || '*'}|${unit || '*'}|${grade || '*'}`]?.[key] ?? null;
}

// 영역별 조건: 맨 위 조건을 기본값으로 따르고, 영역에서 따로 바꿀 수 있습니다.
function useRetailConds(data, base, needUnit) {
  const pick = () => ({
    region: base.region,
    kind: base.kind && data.kinds.includes(base.kind) ? base.kind : '',
    unit: base.unit && data.units.includes(base.unit) ? base.unit : needUnit ? data.units[0] || '' : '',
    grade: base.grade && data.grades.includes(base.grade) ? base.grade : '',
  });
  const [c, setC] = useState(pick);
  useEffect(() => {
    setC(pick());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, base.region, base.kind, base.unit, base.grade]);
  const set = (k) => (v) => setC((cur) => ({ ...cur, [k]: v }));
  return { c, set, b: pick() };
}

function condFields(data, c, set, b, { allUnits = false, allRegions = false, gradeLabel = '전체 등급' } = {}) {
  return [
    {
      label: '지역', value: c.region, set: set('region'), base: allRegions ? undefined : b.region,
      options: allRegions
        ? [['', '전체 지역'], ['seoul', '서울만']]
        : [['nation', '전국 평균'], ['seoul', '서울']],
    },
    { label: '품종', value: c.kind, set: set('kind'), base: b.kind, options: [['', '전체 품종'], ...data.kinds.map((k) => [k, k])] },
    {
      label: '단위', value: c.unit, set: set('unit'), base: b.unit,
      options: [...(allUnits ? [['', '전체 단위']] : []), ...data.units.map((u) => [u, u])],
    },
    { label: '등급', value: c.grade, set: set('grade'), base: b.grade, options: [['', gradeLabel], ...data.grades.map((g) => [g, g])] },
  ];
}

// ① 소매가 추이 그래프 (+ 요약 숫자, 연도별 비교)
function RetailTrend({ data, base }) {
  const { c, set, b } = useRetailConds(data, base, true);
  const sel = c.region === 'seoul' ? 'seoul' : 'nation';
  const series = useMemo(() => retailSeries(data.rows, c), [data.rows, c]);
  const regionRows = useMemo(
    () => data.rows.filter((r) => fits(r, c) && inRegion(r, c.region) && r.price),
    [data.rows, c]
  );
  const periodAvg = mean(regionRows.map((r) => r.price));
  const chartData = useMemo(
    () => series.map((p) => ({ ...p, prevYm: prevRetail(data, lastYear(p.date.slice(0, 7)), c, sel) })),
    [series, data, c, sel]
  );
  const hasPrev = chartData.some((p) => p.prevYm != null);

  const lastYm = series.at(-1)?.date.slice(0, 7) ?? null;
  const curMonthAvg = lastYm ? mean(regionRows.filter((r) => r.date.startsWith(lastYm)).map((r) => r.price)) : null;
  const prevMonthAvg = lastYm ? prevRetail(data, lastYear(lastYm), c, sel) : null;
  const monthLabel = lastYm ? `${Number(lastYm.slice(5, 7))}월` : '';
  const latest = series.at(-1);
  const today = latest?.[sel] ?? null;
  const prev = series.at(-2)?.[sel] ?? null;
  const weekly = data.sampling === 'weekly';
  const yearly = data.days >= 300 ? yearlyByMonth(series.map((p) => ({ date: p.date, avg: p[sel], qty: 1 }))) : null;
  const condLabel = `${REGION_LABEL[sel]} · ${c.kind || '전체 품종'} · ${c.unit} · ${c.grade || '전체 등급'}`;

  return (
    <>
      <div className="card">
        <div className="sec-head">
          <h2>{weekly ? '주간 소매가 추이' : '일별 소매가 추이'} · {data.start} ~ {data.end}</h2>
          <CondSelects fields={condFields(data, c, set, b)} />
        </div>

        <div className="stats">
          <div className="stat">
            <div className="label">최근 소매가 ({REGION_LABEL[sel]})</div>
            <div className="value">{won(today)}</div>
            <div className="sub">{c.unit} · {c.grade || '전체 등급'} · {latest?.date ?? ''}</div>
          </div>
          <div className="stat">
            <div className="label">{weekly ? '직전 주 대비' : '직전 조사일 대비'}</div>
            <div className="value"><Change value={pct(today, prev)} /></div>
            <div className="sub">직전 {won(prev)}</div>
          </div>
          <div className="stat">
            <div className="label">기간 평균 소매가</div>
            <div className="value">{won(periodAvg)}</div>
            <div className="sub">최근가는 평균보다 <Change value={pct(today, periodAvg)} /></div>
          </div>
          <div className="stat">
            <div className="label">전년 동월 평균{lastYm ? ` (${lastYear(lastYm)})` : ''}</div>
            <div className="value">{won(prevMonthAvg)}</div>
            <div className="sub">
              {prevMonthAvg == null ? '1년 전 같은 달 자료가 없습니다' : `올해 ${monthLabel} 평균 ${won(curMonthAvg)}`}
            </div>
          </div>
          <div className="stat">
            <div className="label">전년 동월 대비</div>
            <div className="value"><Change value={pct(curMonthAvg, prevMonthAvg)} /></div>
            <div className="sub">
              {prevMonthAvg == null ? '비교할 1년 전 자료가 없습니다' : <>{monthLabel} 월평균 기준 · 최근가로는 <Change value={pct(today, prevMonthAvg)} /></>}
            </div>
          </div>
          <div className="stat">
            <div className="label">서울 vs 전국 평균</div>
            <div className="value"><Change value={pct(latest?.seoul, latest?.nation)} /></div>
            <div className="sub">서울 {won(latest?.seoul)} · 전국 {won(latest?.nation)}</div>
          </div>
        </div>

        {series.length === 0 ? (
          <p className="empty">이 조건({condLabel})에 맞는 조사 자료가 없습니다.</p>
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(d) => (data.days > 366 ? d.slice(2, 7) : d.slice(5))}
                tick={{ fontSize: 12, fill: 'var(--muted)' }}
                minTickGap={24}
              />
              <YAxis tickFormatter={(v) => v.toLocaleString('ko-KR')} tick={{ fontSize: 12, fill: 'var(--muted)' }} width={70} />
              <Tooltip formatter={(v) => won(v)} />
              <Legend />
              <Line
                type="monotone" dataKey="nation" name="전국 평균"
                stroke={sel === 'nation' ? 'var(--accent)' : '#9aa7a0'}
                strokeWidth={sel === 'nation' ? 2.5 : 1.5}
                dot={sel === 'nation' && series.length <= 40 ? { r: 3 } : false}
              />
              <Line
                type="monotone" dataKey="seoul" name="서울"
                stroke={sel === 'seoul' ? 'var(--accent)' : '#c98a5b'}
                strokeWidth={sel === 'seoul' ? 2.5 : 1.5}
                dot={sel === 'seoul' && series.length <= 40 ? { r: 3 } : false}
                connectNulls
              />
              {hasPrev && (
                <Line
                  type="stepAfter" dataKey="prevYm" name={`전년 동월 평균 (${REGION_LABEL[sel]})`}
                  stroke="#8e6bbf" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls
                />
              )}
              {periodAvg != null && (
                <ReferenceLine
                  y={periodAvg} stroke="var(--muted)" strokeDasharray="3 3" ifOverflow="extendDomain"
                  label={{ value: `기간 평균 ${won(periodAvg)}`, position: 'insideTopLeft', fill: 'var(--muted)', fontSize: 12 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
        <p className="notice">
          굵은 선이 선택한 지역입니다. 회색 점선은 선택 지역의 기간 평균, 보라색 점선은 1년 전 같은 달 평균입니다.
          전국 평균은 그날 조사한 모든 시장 가격의 단순 평균입니다.
          {weekly && ' 3개월보다 긴 기간은 한 주에 하루씩 표본으로 보여줍니다.'}
        </p>
      </div>

      {yearly && yearly.years.length > 1 && (
        <div className="card">
          <h2>연도별 월평균 비교 · {condLabel}</h2>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={yearly.rows} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--muted)' }} />
              <YAxis tickFormatter={(v) => v.toLocaleString('ko-KR')} tick={{ fontSize: 12, fill: 'var(--muted)' }} width={70} />
              <Tooltip formatter={(v) => won(v)} />
              <Legend />
              {yearly.years.map((y, i, arr) => (
                <Line
                  key={y} type="monotone" dataKey={`y${y}`} name={`${y}년`}
                  stroke={YEAR_COLORS[(YEAR_COLORS.length - arr.length + i) % YEAR_COLORS.length]}
                  strokeWidth={i === arr.length - 1 ? 3 : 1.8} dot={{ r: 2.5 }} connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  );
}

// ② 조회 결과 표
function RetailTable({ data, base, itemName }) {
  const { c, set, b } = useRetailConds(data, { ...base, region: '' }, false);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [data, c]);
  const shown = useMemo(
    () => data.rows.filter((r) => fits(r, c) && (c.region !== 'seoul' || r.seoul)),
    [data.rows, c]
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const slice = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  function onCsv() {
    downloadCsv(
      `소매가_${itemName}_${data.start}_${data.end}.csv`,
      ['품목', '날짜', '지역', '시장', '구분', '품종', '등급', '단위', '가격', 'kg환산가격'],
      shown.map((r) => [r.item, r.date, r.sgg, r.market, r.se, r.kind, r.grade, r.unit, r.price, r.kgPrice])
    );
  }

  return (
    <div className="card">
      <div className="sec-head">
        <h2>조회 결과 표 ({shown.length.toLocaleString('ko-KR')}건)</h2>
        <div className="sec-tools">
          <CondSelects fields={condFields(data, c, set, b, { allUnits: true, allRegions: true })} />
          <button className="ghost" onClick={onCsv} disabled={!shown.length}>CSV 내려받기</button>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="empty">표시할 자료가 없습니다.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>품목</th>
                  <th>날짜</th>
                  <th>지역</th>
                  <th>시장</th>
                  <th>품종</th>
                  <th>등급</th>
                  <th>단위</th>
                  <th className="num">가격(원)</th>
                  <th className="num">kg환산(원)</th>
                </tr>
              </thead>
              <tbody>
                {slice.map((r, i) => (
                  <tr
                    key={`${r.date}-${r.sggCd}-${r.market}-${r.kind}-${r.grade}-${r.unit}-${i}`}
                    className={i > 0 && slice[i - 1].date !== r.date ? 'group' : ''}
                  >
                    <td>{r.item}</td>
                    <td className="date">{r.date}</td>
                    <td>{r.sgg}</td>
                    <td>{r.market || '-'}</td>
                    <td>{r.kind}</td>
                    <td>{r.grade}</td>
                    <td>{r.unit}</td>
                    <td className="num strong">{numOrDash(r.price)}</td>
                    <td className="num">{numOrDash(r.kgPrice)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={pages} setPage={setPage} />
        </>
      )}
      {data.sampling === 'weekly' && <p className="notice">3개월보다 긴 기간은 그래프와 같이 한 주에 하루씩만 표시됩니다.</p>}
    </div>
  );
}

// ③ 지역별 평균가 (서울은 진하게, 점선은 전국 평균)
function RegionSection({ data, base }) {
  const { c, set, b } = useRetailConds(data, base, true);
  const [basis, setBasis] = useState('last');

  const { bars, label, nationAvg } = useMemo(() => {
    let rows = data.rows.filter((r) => fits(r, c) && !isSummaryRegion(r.sgg) && r.price);
    if (!rows.length) return { bars: [], label: '', nationAvg: null };
    let label = `${data.start} ~ ${data.end} 평균`;
    if (basis === 'last') {
      const lastDate = rows.reduce((m, r) => (r.date > m ? r.date : m), '');
      rows = rows.filter((r) => r.date === lastDate);
      label = `${lastDate} 기준`;
    }
    const bars = data.regions
      .map((g) => {
        const ps = rows.filter((r) => r.sgg === g).map((r) => r.price);
        return ps.length ? { region: g, avg: mean(ps), seoul: rows.find((r) => r.sgg === g)?.seoul } : null;
      })
      .filter(Boolean);
    return { bars, label, nationAvg: mean(rows.map((r) => r.price)) };
  }, [data, c, basis]);

  const fields = condFields(data, c, set, b).filter((f) => f.label !== '지역');

  return (
    <div className="card">
      <div className="sec-head">
        <h2>지역별 평균 소매가 · {c.unit} · {label}</h2>
        <div className="sec-tools">
          <div className="seg small">
            <button className={basis === 'last' ? 'on' : ''} onClick={() => setBasis('last')}>최근 조사일</button>
            <button className={basis === 'period' ? 'on' : ''} onClick={() => setBasis('period')}>기간 평균</button>
          </div>
          <CondSelects fields={fields} />
        </div>
      </div>
      {bars.length === 0 ? (
        <p className="empty">이 조건의 지역별 자료가 없습니다.</p>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={bars} margin={{ top: 16, right: 16, left: 8, bottom: 8 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="region" interval={0} tick={{ fontSize: 12, fill: 'var(--muted)' }} />
            <YAxis tickFormatter={(v) => v.toLocaleString('ko-KR')} tick={{ fontSize: 12, fill: 'var(--muted)' }} width={70} />
            <Tooltip formatter={(v) => won(v)} />
            <Bar dataKey="avg" name="평균 소매가" radius={[6, 6, 0, 0]}>
              {bars.map((d) => (
                <Cell key={d.region} fill={d.seoul ? 'var(--accent)' : '#b9c7bf'} />
              ))}
            </Bar>
            {nationAvg != null && (
              <ReferenceLine
                y={nationAvg} stroke="var(--muted)" strokeDasharray="3 3"
                label={{ value: `전국 평균 ${won(nationAvg)}`, position: 'insideTopRight', fill: 'var(--muted)', fontSize: 12 }}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      )}
      <p className="notice">진한 막대가 서울입니다. 한 지역에 시장이 여러 곳이면 그 평균입니다.</p>
    </div>
  );
}

// 소매가 탭 전체
export default function RetailTab({ period, onMode }) {
  const { range } = period;
  const [items, setItems] = useState([]); // [{ cd, name, ctgry, kinds }]
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemCd, setItemCd] = useState('');
  const [favs, toggleFav] = useFavorites(FAV_KEY);
  const [gRegion, setGRegion] = useState('nation');
  const [gKind, setGKind] = useState('');
  const [gUnit, setGUnit] = useState('');
  const [gGrade, setGGrade] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(null);

  useEffect(() => {
    if (mode) onMode?.(mode);
  }, [mode, onMode]);

  useEffect(() => {
    setGRegion(load(REGION_KEY, 'nation') === 'seoul' ? 'seoul' : 'nation');
    fetch('/api/retail/items')
      .then((r) => r.json())
      .then((j) => {
        const list = j.items || [];
        setItems(list);
        setMode(j.mode);
        if (j.error) setError(j.error);
        const saved = load(ITEM_KEY, null);
        const fav = load(FAV_KEY, []).map((n) => list.find((it) => it.name === n)).find(Boolean);
        setItemCd(list.some((it) => it.cd === saved) ? saved : fav?.cd || list[0]?.cd || '');
      })
      .catch((e) => setError(String(e)))
      .finally(() => setItemsLoading(false));
  }, []);

  useEffect(() => {
    if (itemCd) save(ITEM_KEY, itemCd);
  }, [itemCd]);
  useEffect(() => save(REGION_KEY, gRegion), [gRegion]);

  useEffect(() => {
    if (!itemCd) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ itemCd, start: range.start, end: range.end });
    fetch(`/api/retail/prices?${qs}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (j.error) throw new Error(j.error);
        setData(j);
        setLoading(false);
      })
      .catch((e) => {
        if (e.name === 'AbortError') return;
        setData(null);
        setError(e.message);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [itemCd, range]);

  // 품목이 바뀌어 고른 품종·단위·등급이 없어지면 '전체'로 돌립니다.
  useEffect(() => {
    if (!data) return;
    if (gKind && !data.kinds.includes(gKind)) setGKind('');
    if (gUnit && !data.units.includes(gUnit)) setGUnit('');
    if (gGrade && !data.grades.includes(gGrade)) setGGrade('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const names = useMemo(() => items.map((it) => it.name), [items]);
  const itemName = items.find((it) => it.cd === itemCd)?.name ?? '';
  const selectByName = (n) => {
    const it = items.find((x) => x.name === n);
    if (it) setItemCd(it.cd);
  };
  const base = useMemo(
    () => ({ region: gRegion, kind: gKind, unit: gUnit, grade: gGrade }),
    [gRegion, gKind, gUnit, gGrade]
  );
  const ready = data && !loading && data.rows.length > 0;
  const longRange = (new Date(range.end) - new Date(range.start)) / 86400000 + 1 > 92;

  return (
    <>
      <div className="card filters retail">
        <label className="field">
          <span>지역</span>
          <select value={gRegion} onChange={(e) => setGRegion(e.target.value)}>
            <option value="nation">전국 평균</option>
            <option value="seoul">서울</option>
          </select>
        </label>
        <div className="field">
          <span>품목 <em>{items.length ? `${items.length}개` : ''}</em></span>
          <ItemCombo
            items={names} value={itemName} onSelect={selectByName}
            favs={favs} toggleFav={toggleFav} loading={itemsLoading}
            badge={(n) => items.find((it) => it.name === n)?.ctgry || ''}
          />
        </div>
        <label className="field">
          <span>품종</span>
          <select value={gKind} onChange={(e) => setGKind(e.target.value)} disabled={!ready}>
            <option value="">전체 품종</option>
            {(data?.kinds || []).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="field">
          <span>단위</span>
          <select value={gUnit} onChange={(e) => setGUnit(e.target.value)} disabled={!ready}>
            <option value="">전체 단위</option>
            {(data?.units || []).map((u, i) => (
              <option key={u} value={u}>{u}{i === 0 && data.units.length > 1 ? ' (최다 조사)' : ''}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>등급</span>
          <select value={gGrade} onChange={(e) => setGGrade(e.target.value)} disabled={!ready}>
            <option value="">전체 등급</option>
            {(data?.grades || []).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <PeriodField {...period} />
      </div>

      <div className="layout">
        <section className="main">
          <div className="titlebar">
            <h2>{itemName || '품목을 선택하세요'}</h2>
            {itemName && <StarButton on={favs.includes(itemName)} onClick={() => toggleFav(itemName)} />}
            {itemName && (
              <span className="crumbs">
                {REGION_LABEL[gRegion]} · {gKind || '전체 품종'} · {gUnit || '전체 단위'} · {gGrade || '전체 등급'}
              </span>
            )}
          </div>

          {error && <div className="error">불러오기 실패: {error}</div>}
          {!itemsLoading && !error && items.length === 0 && (
            <div className="error">소매가 품목 목록을 불러오지 못했습니다. 소매가 API 활용신청이 되어 있는지 확인해 주세요.</div>
          )}
          {loading && (
            <div className="notice">
              불러오는 중…
              {longRange && mode === 'live' && ' 긴 기간은 처음 한 번 시간이 걸릴 수 있습니다. 다음부터는 저장된 자료로 바로 열립니다.'}
            </div>
          )}

          {data && !loading && (
            data.rows.length === 0 ? (
              <div className="card"><p className="empty">이 기간에 조사 자료가 없습니다.</p></div>
            ) : (
              <>
                <RetailTrend data={data} base={base} />
                <RetailTable data={data} base={base} itemName={itemName} />
                <RegionSection data={data} base={base} />
                <p className="notice">
                  소매가는 단위(예: 10개, 1포기, 100g)가 다르면 직접 비교할 수 없어서, 그래프는 단위를 하나씩 골라 봅니다.
                  kg환산 가격은 도매·소매 비교 탭에서 씁니다.
                </p>
              </>
            )
          )}
        </section>

        <Favorites favs={favs} selected={itemName} available={names} onPick={selectByName} />
      </div>
    </>
  );
}
