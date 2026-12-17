'use client';

// 대시보드 전체 틀: 제목, 탭(경매가·소매가·도매·소매 비교), 세 탭이 같이 쓰는 기간 상태
// 각 탭의 내용은 components 폴더에 있습니다.

import { useCallback, useState, useEffect } from 'react';
import AuctionTab from '../components/AuctionTab';
import RetailTab from '../components/RetailTab';
import CompareTab from '../components/CompareTab';
import { kstYmd, minusDays, load, save } from '../components/ui';

const TAB_KEY = 'garak-tab';
const TABS = [
  { id: 'auction', label: '경매가' },
  { id: 'retail', label: '소매가' },
  { id: 'compare', label: '도매·소매 비교' },
];
const SOURCES = {
  auction: [['한국농수산식품유통공사(aT) 전국 공영도매시장 정산정보', 'https://www.data.go.kr/data/15141809/openapi.do']],
  retail: [['한국농수산식품유통공사(aT) 기간별 소매가격 정보', 'https://www.data.go.kr/data/15156065/openapi.do']],
};
SOURCES.compare = [...SOURCES.auction, ...SOURCES.retail];

export default function Page() {
  const today = kstYmd();
  const [tab, setTab] = useState('auction');
  const [visited, setVisited] = useState({ auction: true }); // 한 번 연 탭은 숨겨 두기만 해서 선택이 유지됩니다
  const [modes, setModes] = useState({});

  // 기간 (세 탭 공유)
  const [startIn, setStartIn] = useState(minusDays(today, 29));
  const [endIn, setEndIn] = useState(today);
  const [range, setRange] = useState({ start: minusDays(today, 29), end: today });
  const [preset, setPreset] = useState('30');

  useEffect(() => {
    const saved = load(TAB_KEY, 'auction');
    if (TABS.some((t) => t.id === saved)) openTab(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openTab(id) {
    setTab(id);
    setVisited((v) => ({ ...v, [id]: true }));
    save(TAB_KEY, id);
  }

  function applyPreset(p) {
    const { start, end } = p.range(today);
    setPreset(p.id);
    setStartIn(start);
    setEndIn(end);
    setRange({ start, end });
  }
  function applyCustom() {
    if (!startIn || !endIn) return;
    const [s, e] = startIn <= endIn ? [startIn, endIn] : [endIn, startIn];
    setPreset(null);
    setRange({ start: s, end: e });
  }
  const period = { today, preset, startIn, endIn, setStartIn, setEndIn, applyPreset, applyCustom, range };

  const onMode = {
    auction: useCallback((m) => setModes((x) => ({ ...x, auction: m })), []),
    retail: useCallback((m) => setModes((x) => ({ ...x, retail: m })), []),
    compare: useCallback((m) => setModes((x) => ({ ...x, compare: m })), []),
  };
  const mode = modes[tab];

  return (
    <div className="wrap">
      <header>
        <h1>농산물 경매가·소매가 대시보드</h1>
        {mode === 'sample' && <span className="badge sample">샘플 데이터 모드 · 실제 가격 아님</span>}
        {mode === 'live' && <span className="badge">실시간 연동</span>}
        <span className="source">
          자료출처:{' '}
          {SOURCES[tab].map(([name, url], i) => (
            <span key={url}>
              {i > 0 && ', '}
              <a href={url} target="_blank" rel="noopener noreferrer">{name}</a>
            </span>
          ))}{' '}
          (공공데이터포털)
        </span>
      </header>

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : ''}
            onClick={() => openTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {TABS.map(({ id }) => {
        if (!visited[id]) return null;
        const Comp = id === 'auction' ? AuctionTab : id === 'retail' ? RetailTab : CompareTab;
        return (
          <div key={id} hidden={tab !== id} role="tabpanel">
            <Comp period={period} onMode={onMode[id]} />
          </div>
        );
      })}
    </div>
  );
}
