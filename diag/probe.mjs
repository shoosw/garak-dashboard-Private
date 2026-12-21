// 점검용: API가 날짜별로 무엇을 돌려주는지 기록합니다 (인증키는 출력하지 않음).
import { readdirSync, statSync, writeFileSync } from 'fs';
const KEY = process.env.DATA_GO_KR_KEY || '';
const URL0 = 'https://apis.data.go.kr/B552845/katSale/trades';
const out = [];
const p = (s) => { console.log(s); out.push(s); };
async function probe(label, cond, rows = 5) {
  const params = new URLSearchParams({ serviceKey: KEY, pageNo: '1', numOfRows: String(rows), returnType: 'json', ...cond });
  const t = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 45000);
  try {
    const res = await fetch(`${URL0}?${params}`, { signal: ac.signal });
    const text = await res.text();
    let j; try { j = JSON.parse(text); } catch { p(`${label} | HTTP ${res.status} | not JSON | ${Date.now() - t}ms | ${text.slice(0, 300).replace(/\s+/g, ' ')}`); return; }
    const h = j?.response?.header ?? j?.header ?? {};
    const b = j?.response?.body ?? j?.body ?? {};
    let items = b?.items?.item ?? b?.items ?? [];
    if (!Array.isArray(items)) items = items ? [items] : [];
    const f = items[0] || {};
    p(`${label} | HTTP ${res.status} | code ${h.resultCode} ${h.resultMsg} | total ${b.totalCount} | items ${items.length} | ${Date.now() - t}ms | first ${JSON.stringify({ d: f.trd_clcln_ymd, m: f.whsl_mrkt_cd, n: f.gds_sclsf_nm })} | keys ${Object.keys(j).join(',')} ${Object.keys(b || {}).join(',')}`);
  } catch (e) {
    p(`${label} | ERROR ${e.name} ${e.message} ${e.cause?.code || ''} | ${Date.now() - t}ms`);
  } finally { clearTimeout(timer); }
}
p(`key length ${KEY.trim().length}, now ${new Date().toISOString()}`);
async function head(label, url) {
  const t = Date.now(); const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 45000);
  try { const r = await fetch(url, { signal: ac.signal }); const x = await r.text(); p(`${label} | HTTP ${r.status} | ${Date.now() - t}ms | ${x.slice(0, 160).replace(/\s+/g, ' ')}`); }
  catch (e) { p(`${label} | ERROR ${e.name} ${e.cause?.code || ''} | ${Date.now() - t}ms`); } finally { clearTimeout(tm); }
}
await head('runner ip', 'https://ipinfo.io/json');
await head('www.data.go.kr', 'https://www.data.go.kr/');
await head('apis no key', `${URL0}?serviceKey=x&pageNo=1&numOfRows=1&returnType=json`);
await head('apis other api no key', 'https://apis.data.go.kr/B552845/katRealTime/trades?serviceKey=x');
for (const d of ['2026-12-12', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-21']) {
  await probe(`${d} 110001`, { 'cond[trd_clcln_ymd::EQ]': d, 'cond[whsl_mrkt_cd::EQ]': '110001' });
  await probe(`${d} all markets`, { 'cond[trd_clcln_ymd::EQ]': d });
}
// 저장된 자료(.cache) 상태
try {
  const dir = '.cache/garak/110001';
  const names = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const empty = names.filter((f) => statSync(`${dir}/${f}`).size <= 2);
  p(`cache files ${names.length}, empty ${empty.length}, first ${names[0]}, last ${names.at(-1)}`);
  p(`last 15: ${names.slice(-15).map((f) => `${f.slice(5, 10)}:${statSync(`${dir}/${f}`).size}`).join(' ')}`);
  p(`empty (last 30): ${empty.slice(-30).map((f) => f.slice(0, 10)).join(' ')}`);
} catch (e) { p(`cache: ${e.message}`); }
writeFileSync('diag.txt', out.join('\n') + '\n');
