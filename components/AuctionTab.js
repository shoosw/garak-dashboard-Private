'use client';

// 경매가 탭: 전국 공영도매시장 경락가격 (시장·품목·규격·등급·기간)

import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
  BarChart, Bar, ReferenceLine,
} from 'recharts';
import { yearlyByMonth } from '../lib/range';
import {
  won, numOrDash, pct, PAGE_SIZE, YEAR_COLORS, lastYear, load, save, Change, downloadCsv, Pager,
  PeriodField, ItemCombo, Favorites, useFavorites, StarButton, saveBlob,
} from './ui';

const FAV_KEY = 'garak-favorites';
const MARKET_KEY = 'garak-market';

// 여러 줄을 하나로 합칩니다 (평균가는 거래량 가중, 거래량이 없으면 단순 평균)
export function combine(rows) {
  let sum = 0;
  let w = 0;
  let plain = 0;
  let min = null;
  let max = null;
  let qty = 0;
  for (const r of rows) {
    const q = r.qty > 0 ? r.qty : 0;
    sum += r.avg * q;
    w += q;
    plain += r.avg;
    qty += r.qty;
    if (r.min > 0) min = min == null ? r.min : Math.min(min, r.min);
    if (r.max > 0) max = max == null ? r.max : Math.max(max, r.max);
  }
  const avg = w ? Math.round(sum / w) : rows.length ? Math.round(plain / rows.length) : null;
  return { avg, min, max, qty };
}

// 규격·등급 조건에 맞는 날짜별 가격 (오래된 날짜 → 최신)
function buildSeries(rows, unit, grade) {
  const byDate = new Map();
  for (const r of rows) {
    if (r.unit !== unit) continue;
    if (grade && r.grade !== grade) continue;
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, rs]) => ({ date, ...combine(rs) }));
}

// 각 영역 오른쪽 위의 규격·등급 선택 칸
// 맨 위 조건(base)과 다르게 고른 칸은 테두리 색으로 표시합니다.
function Conditions({
  units, grades, unit, setUnit, grade, setGrade, baseUnit, baseGrade,
  allUnits = false, gradeLabel = '전체 등급',
}) {
  return (
    <div className="conds">
      <label>
        <span>규격</span>
        <select
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          className={unit !== baseUnit ? 'changed' : ''}
          title={unit !== baseUnit ? '맨 위 조회 조건과 다르게 선택됨' : ''}
        >
          {allUnits && <option value="">전체 규격</option>}
          {units.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
      </label>
      <label>
        <span>등급</span>
        <select
          value={grade}
          onChange={(e) => setGrade(e.target.value)}
          className={grade !== baseGrade ? 'changed' : ''}
          title={grade !== baseGrade ? '맨 위 조회 조건과 다르게 선택됨' : ''}
        >
          <option value="">{gradeLabel}</option>
          {grades.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

// 영역별 규격·등급: 맨 위 조회 조건을 기본값으로 따르고, 영역에서 따로 바꿀 수 있습니다.
// 맨 위 조건이나 조회 결과가 바뀌면 다시 맨 위 조건으로 맞춰집니다.
// needUnit: 그래프처럼 규격을 꼭 하나 골라야 하면 '전체 규격' 대신 대표 규격을 씁니다.
function useSectionConditions(data, base, needUnit) {
  const pickUnit = () => {
    if (base.unit && data.units.includes(base.unit)) return base.unit;
    return needUnit ? data.units[0] || '' : '';
  };
  const pickGrade = () => (base.grade && data.grades.includes(base.grade) ? base.grade : '');
  const [unit, setUnit] = useState(pickUnit);
  const [grade, setGrade] = useState(pickGrade);
  useEffect(() => {
    setUnit(pickUnit());
    setGrade(pickGrade());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, base.unit, base.grade]);
  return { unit, setUnit, grade, setGrade, baseUnit: pickUnit(), baseGrade: pickGrade() };
}

// ① 가격 추이 그래프 (+ 요약 숫자, 연도별 비교)
function TrendSection({ data, base }) {
  const { unit, setUnit, grade, setGrade, baseUnit, baseGrade } = useSectionConditions(data, base, true);

  const series = useMemo(() => buildSeries(data.rows, unit, grade), [data.rows, unit, grade]);
  const weekly = data.sampling === 'weekly';
  const matches = (r) => r.unit === unit && (!grade || r.grade === grade);

  // 기간 평균 경락가: 기간 안의 모든 거래를 거래량으로 가중한 평균
  const periodAvg = useMemo(
    () => combine(data.rows.filter(matches)).avg,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.rows, unit, grade]
  );

  // 전년 동월 평균: 1년 전 같은 달의 평균 ('2025-11' → 평균가)
  const prevMonthly = useMemo(() => {
    const byMonth = new Map();
    for (const r of data.prevRows || []) {
      if (!matches(r)) continue;
      const ym = r.date.slice(0, 7);
      if (!byMonth.has(ym)) byMonth.set(ym, []);
      byMonth.get(ym).push(r);
    }
    return new Map([...byMonth.entries()].map(([ym, rs]) => [ym, combine(rs).avg]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.prevRows, unit, grade]);

  // 그래프용: 각 날짜에 그 달의 전년 동월 평균을 붙입니다.
  const chartData = useMemo(
    () => series.map((p) => ({ ...p, prevYm: prevMonthly.get(lastYear(p.date.slice(0, 7))) ?? null })),
    [series, prevMonthly]
  );
  const hasPrev = chartData.some((p) => p.prevYm != null);

  // 요약: 최근 거래일이 속한 달의 올해 평균 vs 전년 같은 달 평균
  const lastYm = series.at(-1)?.date.slice(0, 7) ?? null;
  const curMonthAvg = lastYm
    ? combine(data.rows.filter((r) => matches(r) && r.date.startsWith(lastYm))).avg
    : null;
  const prevMonthAvg = lastYm ? prevMonthly.get(lastYear(lastYm)) ?? null : null;
  const monthLabel = lastYm ? `${Number(lastYm.slice(5, 7))}월` : '';
  const today = series.at(-1)?.avg ?? null;
  const prev = series.at(-2)?.avg ?? null;
  const prices = series.map((p) => p.avg).filter((v) => v != null);
  const yearly = data.days >= 300 ? yearlyByMonth(series) : null;
  const gradeLabel = grade || '전체 등급';

  return (
    <>
      <div className="card">
        <div className="sec-head">
          <h2>{weekly ? '주간 가격 추이' : '일별 가격 추이'} · {data.start} ~ {data.end}</h2>
          <Conditions
            units={data.units} grades={data.grades} baseUnit={baseUnit} baseGrade={baseGrade}
            unit={unit} setUnit={setUnit} grade={grade} setGrade={setGrade}
          />
        </div>

        <div className="stats">
          <div className="stat">
            <div className="label">최근 평균 경락가</div>
            <div className="value">{won(today)}</div>
            <div className="sub">{unit} · {gradeLabel} · {series.at(-1)?.date ?? ''}</div>
          </div>
          <div className="stat">
            <div className="label">{weekly ? '직전 주 대비' : '전일 대비'}</div>
            <div className="value"><Change value={pct(today, prev)} /></div>
            <div className="sub">직전 {won(prev)}</div>
          </div>
          <div className="stat">
            <div className="label">기간 평균 경락가</div>
            <div className="value">{won(periodAvg)}</div>
            <div className="sub">
              최근가는 평균보다 <Change value={pct(today, periodAvg)} />
            </div>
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
              {prevMonthAvg == null ? (
                '비교할 1년 전 자료가 없습니다'
              ) : (
                <>{monthLabel} 월평균 기준 · 최근가로는 <Change value={pct(today, prevMonthAvg)} /></>
              )}
            </div>
          </div>
          <div className="stat">
            <div className="label">기간 최고 / 최저</div>
            <div className="value small">{won(prices.length ? Math.max(...prices) : null)}</div>
            <div className="sub">최저 {won(prices.length ? Math.min(...prices) : null)}</div>
          </div>
        </div>

        {series.length === 0 ? (
          <p className="empty">이 조건({unit} · {gradeLabel})에 맞는 거래 기록이 없습니다.</p>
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
              <Line type="monotone" dataKey="max" name="최고가" stroke="#c98a5b" strokeWidth={1.5} dot={false} />
              <Line type="monotone" dataKey="avg" name="평균가" stroke="var(--accent)" strokeWidth={2.5} dot={series.length <= 40 ? { r: 3 } : false} />
              <Line type="monotone" dataKey="min" name="최저가" stroke="#8aa3b8" strokeWidth={1.5} dot={false} />
              {hasPrev && (
                <Line
                  type="stepAfter" dataKey="prevYm" name="전년 동월 평균"
                  stroke="#8e6bbf" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls
                />
              )}
              {periodAvg != null && (
                <ReferenceLine
                  y={periodAvg}
                  stroke="var(--muted)"
                  strokeDasharray="3 3"
                  ifOverflow="extendDomain"
                  label={{ value: `기간 평균 ${won(periodAvg)}`, position: 'insideTopLeft', fill: 'var(--muted)', fontSize: 12 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
        <p className="notice">
          회색 점선은 기간 평균 경락가, 보라색 점선은 1년 전 같은 달의 평균가입니다 (1년 전 자료는 주 1회 표본으로 계산).
          {weekly && ' 3개월보다 긴 기간은 한 주에 하루(주로 화요일)씩 표본으로 보여줍니다.'}
        </p>
      </div>

      {yearly && yearly.years.length > 1 && (
        <div className="card">
          <h2>연도별 월평균 비교 · {unit} · {gradeLabel}</h2>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={yearly.rows} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--muted)' }} />
              <YAxis tickFormatter={(v) => v.toLocaleString('ko-KR')} tick={{ fontSize: 12, fill: 'var(--muted)' }} width={70} />
              <Tooltip formatter={(v) => won(v)} />
              <Legend />
              {yearly.years.map((y, i, arr) => (
                <Line
                  key={y}
                  type="monotone"
                  dataKey={`y${y}`}
                  name={`${y}년`}
                  stroke={YEAR_COLORS[(YEAR_COLORS.length - arr.length + i) % YEAR_COLORS.length]}
                  strokeWidth={i === arr.length - 1 ? 3 : 1.8}
                  dot={{ r: 2.5 }}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
          <p className="notice">위 그래프와 같은 규격·등급 기준입니다. 같은 달끼리 해마다 가격이 어땠는지 비교해 보세요.</p>
        </div>
      )}
    </>
  );
}

// ② 조회 결과 표
function TableSection({ data, base, marketLabel }) {
  const { unit, setUnit, grade, setGrade, baseUnit, baseGrade } = useSectionConditions(data, base, false);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [data, unit, grade]);

  const shown = useMemo(
    () => data.rows.filter((r) => (!unit || r.unit === unit) && (!grade || r.grade === grade)),
    [data.rows, unit, grade]
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const slice = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  function onCsv() {
    downloadCsv(
      `경락가_${marketLabel}_${data.item}_${data.start}_${data.end}.csv`,
      ['시장', '품목', '날짜', '규격', '등급', '평균가', '최저가', '최고가', '거래량'],
      shown.map((r) => [marketLabel, r.item, r.date, r.unit, r.grade, r.avg, r.min, r.max, r.qty])
    );
  }

  return (
    <div className="card">
      <div className="sec-head">
        <h2>조회 결과 표 ({shown.length.toLocaleString('ko-KR')}건)</h2>
        <div className="sec-tools">
          <Conditions
            units={data.units} grades={data.grades} allUnits baseUnit={baseUnit} baseGrade={baseGrade}
            unit={unit} setUnit={setUnit} grade={grade} setGrade={setGrade}
          />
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
                  <th>규격</th>
                  <th>등급</th>
                  <th className="num">평균가(원)</th>
                  <th className="num">최저가(원)</th>
                  <th className="num">최고가(원)</th>
                  <th className="num">거래량</th>
                </tr>
              </thead>
              <tbody>
                {slice.map((r, i) => {
                  const newDate = i > 0 && slice[i - 1].date !== r.date;
                  return (
                    <tr key={`${r.date}-${r.unit}-${r.grade}`} className={newDate ? 'group' : ''}>
                      <td>{r.item}</td>
                      <td className="date">{r.date}</td>
                      <td>{r.unit}</td>
                      <td>{r.grade}</td>
                      <td className="num strong">{numOrDash(r.avg)}</td>
                      <td className="num">{numOrDash(r.min)}</td>
                      <td className="num">{numOrDash(r.max)}</td>
                      <td className="num">{numOrDash(r.qty)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={pages} setPage={setPage} />
        </>
      )}
      {data.sampling === 'weekly' && (
        <p className="notice">3개월보다 긴 기간은 그래프와 같이 한 주에 하루씩만 표시됩니다.</p>
      )}
    </div>
  );
}

// ③ 등급별 평균가 (규격 선택, 등급은 강조)
function GradeSection({ data, base }) {
  const { unit, setUnit, grade, setGrade, baseUnit, baseGrade } = useSectionConditions(data, base, true);
  const [basis, setBasis] = useState('last'); // last = 최근 거래일, period = 기간 평균

  const { bars, label } = useMemo(() => {
    const rows = data.rows.filter((r) => r.unit === unit);
    if (!rows.length) return { bars: [], label: '' };
    let pickRows = rows;
    let label = `${data.start} ~ ${data.end} 평균`;
    if (basis === 'last') {
      const lastDate = rows.reduce((m, r) => (r.date > m ? r.date : m), '');
      pickRows = rows.filter((r) => r.date === lastDate);
      label = `${lastDate} 기준`;
    }
    const bars = data.grades
      .map((g) => {
        const rs = pickRows.filter((r) => r.grade === g);
        return rs.length ? { grade: g, ...combine(rs) } : null;
      })
      .filter(Boolean);
    return { bars, label };
  }, [data, unit, basis]);

  const picked = grade ? bars.find((b) => b.grade === grade) : null;

  return (
    <div className="card">
      <div className="sec-head">
        <h2>등급별 평균가 · {unit} · {label}</h2>
        <div className="sec-tools">
          <div className="seg small">
            <button className={basis === 'last' ? 'on' : ''} onClick={() => setBasis('last')}>최근 거래일</button>
            <button className={basis === 'period' ? 'on' : ''} onClick={() => setBasis('period')}>기간 평균</button>
          </div>
          <Conditions
            units={data.units} grades={data.grades} gradeLabel="강조 안 함"
            baseUnit={baseUnit} baseGrade={baseGrade}
            unit={unit} setUnit={setUnit} grade={grade} setGrade={setGrade}
          />
        </div>
      </div>

      {bars.length === 0 ? (
        <p className="empty">이 규격의 등급 정보가 없습니다.</p>
      ) : (
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={bars} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="grade" tick={{ fontSize: 13, fill: 'var(--muted)' }} />
            <YAxis tickFormatter={(v) => v.toLocaleString('ko-KR')} tick={{ fontSize: 12, fill: 'var(--muted)' }} width={70} />
            <Tooltip formatter={(v) => won(v)} />
            <Bar
              dataKey="avg"
              name="평균가"
              fill="var(--accent)"
              shape={(props) => {
                const { x, y, width, height, payload } = props;
                const dim = grade && payload.grade !== grade;
                return <rect x={x} y={y} width={width} height={height} rx={6} fill="var(--accent)" opacity={dim ? 0.3 : 1} />;
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
      <p className="notice">
        {picked
          ? `${picked.grade} 등급 평균가 ${won(picked.avg)} · 거래량 ${numOrDash(picked.qty)}`
          : '등급을 고르면 해당 등급이 진하게 표시됩니다.'}
      </p>
    </div>
  );
}

// 브라우저에 즐겨찾기가 없을 때 PC(data/favorites.json)에 저장된 목록을 가져옵니다.
const restoreFavorites = () =>
  fetch('/api/favorites')
    .then((r) => r.json())
    .then((j) => j.items || []);

// 경매가 탭 전체. period: 기간 상태(세 탭 공유), onMode: 샘플/실시간 표시를 위쪽 제목에 알려 줌
export default function AuctionTab({ period, onMode }) {
  const { range } = period;

  // 조회 조건 (시장·품목)
  const [markets, setMarkets] = useState([]);
  const [market, setMarket] = useState('');
  const [items, setItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [selected, setSelected] = useState('');
  const [favs, toggleFav, favsReady] = useFavorites(FAV_KEY, restoreFavorites);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  // 맨 위 규격·등급 ('' = 전체). 그래프·표·등급별 평균가의 기본값이 됩니다.
  const [gUnit, setGUnit] = useState('');
  const [gGrade, setGGrade] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(null);

  useEffect(() => {
    if (mode) onMode?.(mode);
  }, [mode, onMode]);

  // 처음 열 때: 시장 목록
  useEffect(() => {
    fetch('/api/markets')
      .then((r) => r.json())
      .then((j) => {
        setMarkets(j.markets || []);
        const saved = load(MARKET_KEY, null);
        const ok = (j.markets || []).some((m) => m.code === saved);
        setMarket(ok ? saved : j.default);
      })
      .catch((e) => setError(String(e)));
  }, []);

  // 시장이 바뀌면 그 시장의 품목 목록을 다시 불러옵니다.
  useEffect(() => {
    if (!market) return;
    save(MARKET_KEY, market);
    setItemsLoading(true);
    fetch(`/api/items?market=${market}`)
      .then((r) => r.json())
      .then((j) => {
        const list = j.items || [];
        setItems(list);
        setMode(j.mode);
        setError(j.error || '');
        setSelected((cur) => {
          if (list.includes(cur)) return cur;
          const fav = load(FAV_KEY, []).find((f) => list.includes(f));
          return fav || list[0] || '';
        });
      })
      .catch((e) => setError(String(e)))
      .finally(() => setItemsLoading(false));
  }, [market]);

  // 즐겨찾기와 시장을 data/favorites.json 에도 저장 (엑셀 자동 갱신이 이 파일을 읽음)
  useEffect(() => {
    if (!favsReady || !market) return;
    fetch('/api/favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ market, items: favs }),
    }).catch(() => {});
  }, [favs, market, favsReady]);

  async function downloadExcel() {
    setExporting(true);
    setExportMsg('');
    try {
      const res = await fetch('/api/export');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      saveBlob(await res.blob(), '즐겨찾기_경락가.xlsx');
      let info = {};
      try {
        info = JSON.parse(decodeURIComponent(res.headers.get('X-Export-Info') || '%7B%7D'));
      } catch {}
      setExportMsg(info.savedTo ? '내려받았고, 프로젝트의 엑셀 폴더에도 저장했습니다.' : '내려받았습니다.');
    } catch (e) {
      setExportMsg(`만들지 못했습니다: ${e.message}`);
    } finally {
      setExporting(false);
    }
  }

  // 가격 불러오기 (규격·등급은 화면에서 거르므로 여기선 시장·품목·기간만)
  useEffect(() => {
    if (!selected || !market) {
      setData(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ market, item: selected, start: range.start, end: range.end });
    fetch(`/api/prices?${qs}`, { signal: ctrl.signal })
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
  }, [market, selected, range]);

  // 품목이 바뀌어 고른 규격·등급이 없어지면 '전체'로 돌립니다.
  useEffect(() => {
    if (!data) return;
    if (gUnit && !data.units.includes(gUnit)) setGUnit('');
    if (gGrade && !data.grades.includes(gGrade)) setGGrade('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const base = useMemo(() => ({ unit: gUnit, grade: gGrade }), [gUnit, gGrade]);
  const condReady = data && !loading && data.rows.length > 0;

  const marketLabel = markets.find((m) => m.code === market)?.name ?? '';
  const longRange = (new Date(range.end) - new Date(range.start)) / 86400000 + 1 > 92;

  return (
    <>
      <div className="card filters">
        <label className="field">
          <span>시장</span>
          <select value={market} onChange={(e) => setMarket(e.target.value)}>
            {markets.map((m) => (
              <option key={m.code} value={m.code}>{m.name}</option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>품목 <em>{items.length ? `${items.length}개` : ''}</em></span>
          <ItemCombo
            items={items}
            value={selected}
            onSelect={setSelected}
            favs={favs}
            toggleFav={toggleFav}
            loading={itemsLoading}
          />
        </div>
        <label className="field">
          <span>규격</span>
          <select value={gUnit} onChange={(e) => setGUnit(e.target.value)} disabled={!condReady}>
            <option value="">전체 규격</option>
            {(data?.units || []).map((u, i) => (
              <option key={u} value={u}>{u}{i === 0 ? ' (최다 거래)' : ''}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>등급</span>
          <select value={gGrade} onChange={(e) => setGGrade(e.target.value)} disabled={!condReady}>
            <option value="">전체 등급</option>
            {(data?.grades || []).map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </label>
        <PeriodField {...period} />
      </div>

      <div className="layout">
        <section className="main">
          <div className="titlebar">
            <h2>{selected || '품목을 선택하세요'}</h2>
            {selected && <StarButton on={favs.includes(selected)} onClick={() => toggleFav(selected)} />}
            {selected && (
              <span className="crumbs">
                {marketLabel} · {gUnit || '전체 규격'} · {gGrade || '전체 등급'}
              </span>
            )}
          </div>

          {!itemsLoading && mode === 'live' && items.length === 0 && !error && (
            <div className="error">
              {marketLabel} 시장의 최근 거래 자료가 없습니다. 시장 코드가 맞는지 확인이 필요할 수 있습니다.
            </div>
          )}
          {error && <div className="error">불러오기 실패: {error}</div>}
          {loading && (
            <div className="notice">
              불러오는 중…
              {longRange && mode === 'live' && ' 긴 기간은 처음 한 번 몇 분 걸릴 수 있습니다. 다음부터는 저장된 자료로 바로 열립니다.'}
            </div>
          )}

          {data && !loading && (
            data.rows.length === 0 ? (
              <div className="card"><p className="empty">이 기간에 거래 기록이 없습니다.</p></div>
            ) : (
              <>
                <TrendSection data={data} base={base} />
                <TableSection data={data} base={base} marketLabel={marketLabel} />
                <GradeSection data={data} base={base} />
                <p className="notice">평균가는 거래량으로 가중한 값입니다. 규격이 다르면 가격을 직접 비교할 수 없어서, 그래프는 규격을 하나씩 골라 봅니다.</p>
              </>
            )
          )}
        </section>

        <Favorites favs={favs} selected={selected} available={items} onPick={setSelected}>
          <div className="export-box">
            <button className="ghost" onClick={downloadExcel} disabled={exporting || favs.length === 0}>
              {exporting ? '엑셀 만드는 중…' : '즐겨찾기 엑셀 받기'}
            </button>
            <p className="notice">
              {exportMsg || `${marketLabel || '선택한 시장'} 기준 · 날짜별 기록이 한 파일에 쌓입니다. 매일 자동 갱신은 README 참고.`}
            </p>
          </div>
        </Favorites>
      </div>
    </>
  );
}
