'use client';

// 세 탭(경매가·소매가·비교)이 같이 쓰는 작은 부품과 계산 함수들

import { useEffect, useMemo, useRef, useState } from 'react';

export const won = (v) => (v == null ? '-' : `${Number(v).toLocaleString('ko-KR')}원`);
export const numOrDash = (v) => (v == null ? '-' : Number(v).toLocaleString('ko-KR'));
export const pct = (a, b) => (a != null && b ? Math.round(((a - b) / b) * 1000) / 10 : null);
export const PAGE_SIZE = 20;
export const YEAR_COLORS = ['#b8b4a8', '#c98a5b', 'var(--accent)', '#6b8fc2'];

// 한국 시간 기준 날짜 계산
export const kstYmd = (d = new Date()) => new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 10);
export const minusDays = (ymd, n) =>
  new Date(new Date(`${ymd}T00:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10);
// 'YYYY-MM' → 1년 전 'YYYY-MM'
export const lastYear = (ym) => `${Number(ym.slice(0, 4)) - 1}${ym.slice(4, 7)}`;
// 그 날짜가 속한 주의 월요일 (주 단위로 맞출 때)
export function mondayOf(ymd) {
  const t = new Date(`${ymd}T00:00:00Z`);
  const dow = (t.getUTCDay() + 6) % 7;
  return minusDays(ymd, dow);
}
export const mean = (arr) => {
  const v = arr.filter((x) => x != null && Number.isFinite(x));
  return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
};

// 기간 버튼: 오늘(today, 'YYYY-MM-DD')을 받아 { start, end } 를 돌려줍니다.
const lastNDays = (n) => (today) => ({ start: minusDays(today, n - 1), end: today });
export const PRESETS = [
  // 전월: 지난달 1일 ~ 지난달 말일
  {
    id: 'lastMonth',
    label: '전월',
    range: (today) => {
      const lastDayPrev = minusDays(`${today.slice(0, 7)}-01`, 1); // 이번 달 1일의 전날
      return { start: `${lastDayPrev.slice(0, 7)}-01`, end: lastDayPrev };
    },
  },
  // 당월: 이번 달 1일 ~ 오늘
  { id: 'thisMonth', label: '당월', range: (today) => ({ start: `${today.slice(0, 7)}-01`, end: today }) },
  { id: '7', label: '1주', range: lastNDays(7) },
  { id: '30', label: '1개월', range: lastNDays(30) },
  { id: '91', label: '3개월', range: lastNDays(91) },
  { id: '365', label: '1년', range: lastNDays(365) },
  { id: '1096', label: '3년', range: lastNDays(1096) },
];

export function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function Change({ value, unit = '%' }) {
  if (value == null) return <span>-</span>;
  const cls = value > 0 ? 'up' : value < 0 ? 'down' : '';
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : '';
  return <span className={cls}>{arrow} {Math.abs(value)}{unit}</span>;
}

// 표를 CSV 파일로 내려받기 (엑셀에서 한글이 깨지지 않도록 맨 앞에 BOM)
export function downloadCsv(filename, head, rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head, ...rows].map((cols) => cols.map(esc).join(','));
  saveBlob(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), filename);
}

// 파일 내려받기 (링크를 잠깐 만들어 누르고, 조금 뒤에 정리)
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function Pager({ page, pages, setPage }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button onClick={() => setPage(0)} disabled={page === 0}>«</button>
      <button onClick={() => setPage(page - 1)} disabled={page === 0}>‹ 이전</button>
      <span>{page + 1} / {pages}</span>
      <button onClick={() => setPage(page + 1)} disabled={page >= pages - 1}>다음 ›</button>
      <button onClick={() => setPage(pages - 1)} disabled={page >= pages - 1}>»</button>
    </div>
  );
}

// 각 영역 오른쪽 위의 선택 칸. 맨 위 조건(base)과 다르게 고른 칸은 테두리 색으로 표시합니다.
// fields: [{ label, value, set, base, options: [[값, 표시]] }]
export function CondSelects({ fields }) {
  return (
    <div className="conds">
      {fields.map((f) => (
        <label key={f.label}>
          <span>{f.label}</span>
          <select
            value={f.value}
            onChange={(e) => f.set(e.target.value)}
            className={f.base !== undefined && f.value !== f.base ? 'changed' : ''}
            title={f.base !== undefined && f.value !== f.base ? '맨 위 조회 조건과 다르게 선택됨' : ''}
          >
            {f.options.map(([v, t]) => (
              <option key={v} value={v}>{t}</option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

// 기간 선택 (버튼 + 날짜 직접 입력). 세 탭이 같은 기간을 씁니다.
export function PeriodField({ today, preset, startIn, endIn, setStartIn, setEndIn, applyPreset, applyCustom }) {
  return (
    <div className="field period-field">
      <span>기간</span>
      <div className="period">
        <div className="seg">
          {PRESETS.map((p) => (
            <button key={p.id} className={preset === p.id ? 'on' : ''} onClick={() => applyPreset(p)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="dates">
          <input
            type="date"
            value={startIn}
            min={minusDays(today, 1095)}
            max={today}
            onChange={(e) => setStartIn(e.target.value)}
            aria-label="시작일"
          />
          <span>~</span>
          <input
            type="date"
            value={endIn}
            min={minusDays(today, 1095)}
            max={today}
            onChange={(e) => setEndIn(e.target.value)}
            aria-label="종료일"
          />
          <button className="apply" onClick={applyCustom}>조회</button>
        </div>
      </div>
    </div>
  );
}

// 품목 선택칸: 직접 입력해서 찾거나, 목록에서 고를 수 있습니다. 목록의 ☆로 즐겨찾기 추가.
// badge(name): 목록에서 이름 옆에 붙일 작은 표시 (예: '추천')
export function ItemCombo({ items, value, onSelect, favs, toggleFav, loading, badge, label = '품목' }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false); // 열고 나서 글자를 입력했는지
  const [hi, setHi] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) setText(value);
  }, [value, open]);

  const list = useMemo(() => {
    const q = text.trim();
    if (!typed || !q) return items;
    // 입력한 글자로 시작하는 품목을 먼저, 그다음 글자를 포함하는 품목
    const starts = items.filter((n) => n.startsWith(q));
    const contains = items.filter((n) => !n.startsWith(q) && n.includes(q));
    return [...starts, ...contains];
  }, [items, text, typed]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[hi];
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [hi, open]);

  function openList() {
    setOpen(true);
    setTyped(false);
    setHi(Math.max(0, items.indexOf(value)));
  }
  function choose(name) {
    if (!name) return;
    onSelect(name);
    setText(name);
    setOpen(false);
  }
  function close() {
    setOpen(false);
    setText(value);
  }
  function onKeyDown(e) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      openList();
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown') {
      setHi((h) => Math.min(h + 1, list.length - 1));
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      setHi((h) => Math.max(h - 1, 0));
      e.preventDefault();
    } else if (e.key === 'Enter') {
      choose(list[hi]);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      close();
    }
  }

  return (
    <div className="combo">
      <input
        type="text"
        value={text}
        placeholder={loading ? '불러오는 중…' : '품목 입력 또는 선택'}
        disabled={loading || items.length === 0}
        onFocus={(e) => {
          openList();
          e.target.select();
        }}
        onClick={() => !open && openList()}
        onBlur={close}
        onChange={(e) => {
          setText(e.target.value);
          setTyped(true);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={open}
        aria-label={label}
      />
      <span className="caret" aria-hidden="true">▾</span>
      {open && (
        <ul className="combo-list" ref={listRef} role="listbox">
          {list.length === 0 && <li className="none">'{text.trim()}' 품목이 없습니다</li>}
          {list.map((n, i) => (
            <li
              key={n}
              role="option"
              aria-selected={n === value}
              className={`${i === hi ? 'hi' : ''} ${n === value ? 'cur' : ''}`}
              onMouseDown={(e) => e.preventDefault()} // 클릭하는 동안 입력칸이 닫히지 않게
              onMouseEnter={() => setHi(i)}
              onClick={() => choose(n)}
            >
              <span>
                {n}
                {badge?.(n) && <em className="tag">{badge(n)}</em>}
              </span>
              {toggleFav && (
                <button
                  className={`star ${favs.includes(n) ? 'on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFav(n);
                  }}
                  aria-label={favs.includes(n) ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                >
                  {favs.includes(n) ? '★' : '☆'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 오른쪽 즐겨찾기 상자
export function Favorites({ favs, selected, available, onPick, children }) {
  return (
    <aside className="card side">
      <h2>즐겨찾기</h2>
      <div className="favs">
        {favs.length === 0 && <span className="empty">품목 이름 옆이나 품목 선택 목록의 ☆를 눌러 추가하세요</span>}
        {favs.map((n) => (
          <button
            key={n}
            className={`chip ${n === selected ? 'active' : ''}`}
            onClick={() => onPick(n)}
            disabled={!available.includes(n)}
            title={available.includes(n) ? '' : '지금 조건에서는 없는 품목입니다'}
          >
            {n}
          </button>
        ))}
      </div>
      {children}
    </aside>
  );
}

// 즐겨찾기 목록 상태 (탭마다 저장 이름이 다름)
export function useFavorites(key, restore) {
  const [favs, setFavs] = useState([]);
  const [ready, setReady] = useState(false); // 저장된 목록을 다 읽었는지
  useEffect(() => {
    let alive = true;
    const saved = load(key, null);
    if ((Array.isArray(saved) && saved.length) || !restore) {
      setFavs(saved || []);
      setReady(true);
      return;
    }
    // 이 브라우저에 즐겨찾기가 비어 있으면(다른 브라우저·새 주소로 연 경우 등) PC에 저장된 목록을 불러옵니다.
    Promise.resolve()
      .then(restore)
      .catch(() => [])
      .then((list) => {
        if (!alive) return;
        const items = Array.isArray(list) ? list : [];
        if (items.length) save(key, items);
        setFavs(items);
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [key]);
  function toggle(name) {
    setFavs((cur) => {
      const next = cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name];
      save(key, next);
      return next;
    });
  }
  return [favs, toggle, ready];
}

// 품목 이름 옆 큰 별
export function StarButton({ on, onClick }) {
  return (
    <button
      className={`star big ${on ? 'on' : ''}`}
      onClick={onClick}
      title={on ? '즐겨찾기 해제' : '즐겨찾기 추가'}
      aria-label={on ? '즐겨찾기 해제' : '즐겨찾기 추가'}
    >
      {on ? '★' : '☆'}
    </button>
  );
}
