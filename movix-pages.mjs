/**
 * Movix – cấu hình riêng cho bản thử nghiệm Cloudflare Pages (17/12/2026).
 * Dùng với https://github.com/movixstream/MovixOpenSource, bản 0d76cde.
 * Giữ nguyên giấy phép và ghi công Movix. Mã dự án thuộc CC BY-NC 4.0.
 * https://creativecommons.org/licenses/by-nc/4.0/
 *
 * Đặt tệp này cạnh package.json. Lệnh build: node movix-pages.mjs
 * Output: dist. Đặt TMDB_API_KEY trong Secrets ở Production của Pages.
 * VITE_SITE_URL là URL chính thức nếu có. Không đặt khóa thật trong VITE_*.
 * Chỉ dành cho bản thử nghiệm danh mục, không thay thế backend của Movix.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';

// Hàm này được ghi thành một route Pages Functions trong bản sao lúc build.
// Chỉ cho phép đọc các nhóm dữ liệu công khai cần cho danh mục.
async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const json = (data, status) => Response.json(data, {
    status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  if ((origin && origin !== url.origin) || (site && site !== 'same-origin' && site !== 'none')) {
    return json({ error: 'Same origin only' }, 403);
  }
  const key = (env.TMDB_API_KEY || '').trim();
  if (url.pathname === '/api/tmdb/status') {
    return json({ configured: Boolean(key) }, 200);
  }
  const prefix = '/api/tmdb/3/';
  if (!url.pathname.startsWith(prefix)) return json({ error: 'Unknown route' }, 404);
  const path = url.pathname.slice(prefix.length);
  const allowed = [
    /^search\/(?:multi|movie|tv|person|collection|keyword|company)$/,
    /^discover\/(?:movie|tv)$/,
    /^trending\/(?:all|movie|tv|person)\/(?:day|week)$/,
    /^genre\/(?:movie|tv)\/list$/,
    /^watch\/providers\/(?:movie|tv|regions)$/,
    /^(?:movie|tv|person)\/(?:popular|top_rated|upcoming|now_playing|airing_today|on_the_air)$/,
    /^(?:movie|tv|person|collection|company|network|keyword)\/\d+(?:\/(?:images|credits|aggregate_credits|cast|keywords|alternative_titles|external_ids|release_dates|content_ratings|recommendations|similar|reviews|translations|videos|combined_credits|movie_credits|tv_credits|watch\/providers))?$/,
    /^tv\/\d+\/season\/\d+(?:\/episode\/\d+)?(?:\/(?:images|videos|credits|aggregate_credits|external_ids|translations))?$/,
    /^configuration(?:\/(?:languages|countries))?$/
  ];
  if (!allowed.some(re => re.test(path))) return json({ error: 'Unknown route' }, 404);
  if (!key) return json({ error: 'TMDB_API_KEY is missing in Pages Secrets' }, 503);
  if (url.search.length > 3000) return json({ error: 'Query too long' }, 400);
  const upstream = new URL('https://api.themoviedb.org/3/' + path);
  const param = /^(?:query|page|language|region|watch_region|include_adult|include_video|include_image_language|include_video_language|year|first_air_date_year|primary_release_year|sort_by|screened_theatrically|timezone|certification(?:_country)?|(?:with|without)_[a-z_]+|(?:vote_count|vote_average|first_air_date|air_date|release_date|primary_release_date|certification)(?:\.(?:gte|lte))?)$/;
  const extra = /^(?:alternative_titles|credits|aggregate_credits|cast|combined_credits|external_ids|images|keywords|content_ratings|networks|recommendations|release_dates|similar|videos|translations|watch\/providers)$/;
  for (const [name, value] of url.searchParams) {
    if (param.test(name)) upstream.searchParams.set(name, value);
    if (name === 'append_to_response') {
      const values = value.split(',').filter(x => extra.test(x)).slice(0, 12);
      if (values.length) upstream.searchParams.set(name, values.join(','));
    }
  }
  upstream.searchParams.set('api_key', key);
  try {
    const result = await fetch(upstream, {
      method: 'GET', redirect: 'manual', headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    if (!result.ok) return json({ error: 'TMDB', status: result.status }, result.status);
    if (!result.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      return json({ error: 'Unexpected TMDB response' }, 502);
    }
    return new Response(result.body, { headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': path.startsWith('search/') ? 'private, max-age=60' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin'
    } });
  } catch {
    return json({ error: 'TMDB unavailable' }, 502);
  }
}

const root = fileURLToPath(new URL('.', import.meta.url));
process.chdir(root);
for (const name of ['vite.config.ts', 'src/pages/Home.tsx', 'functions/_middleware.js', 'server/package.json']) {
  if (!existsSync(name)) throw new Error('Chép movix-pages.mjs vào thư mục gốc của Movix. Thiếu ' + name);
}
const site = new URL(process.env.VITE_SITE_URL?.trim() || process.env.CF_PAGES_URL || 'http://localhost:8788');
if (!['https:', 'http:'].includes(site.protocol) || site.password || site.username) {
  throw new Error('Hãy kiểm tra VITE_SITE_URL.');
}
process.env.VITE_SITE_URL = site.origin;
// Khóa thật chỉ dùng trong Pages Functions. Giá trị giả duy trì các kiểm tra của giao diện.
delete process.env.TMDB_API_KEY;
process.env.VITE_TMDB_API_KEY = 'pages-catalog';
process.env.VITE_DEFAULT_MIRRORS = ',';
process.env.VITE_MIRRORS_CONFIG_URL = 'data:application/json,%7B%22mirrors%22%3A%5B%5D%7D';
process.env.RAYON_NUM_THREADS ||= String(Math.min(4, availableParallelism()));

const route = 'functions/api/tmdb/[[path]].js';
const mark = '// Generated by movix-pages.mjs\n';
if (existsSync(route) && !readFileSync(route, 'utf8').startsWith(mark)) {
  throw new Error('Đã có hàm riêng tại ' + route + '. Dừng để tránh ghi đè.');
}
mkdirSync('functions/api/tmdb', { recursive: true });
writeFileSync(route, mark + 'export ' + onRequest.toString() + '\n');

const { build } = await import('vite');
const base = resolve('src').replaceAll('\\', '/') + '/';
const api = 'https://api.themoviedb.org/3';
const changed = new Set();
console.log('Movix · Cloudflare Pages · ' + site.origin);
await build({
  plugins: [{
    name: 'movix-pages-catalog',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0].replaceAll('\\', '/');
      if (!file.startsWith(base) || !/\.[jt]sx?$/.test(file) || !code.includes(api)) return null;
      changed.add(file);
      return { code: code.replaceAll(api, '/api/tmdb/3'), map: null };
    }
  }]
});
if (!changed.has(base + 'pages/Home.tsx') || !changed.has(base + 'context/SearchContext.tsx')) {
  throw new Error('Nguồn Movix đã thay đổi. Cần kiểm tra lại đường dẫn danh mục.');
}
if (!existsSync('dist/index.html') || !existsSync('dist/sw.js')) throw new Error('Thiếu tệp giao diện trong dist.');
// Pages tự xử lý các đường dẫn React. Bỏ quy tắc cũ trỏ đến trang __shell.html còn thiếu.
if (existsSync('dist/_redirects') && !existsSync('dist/__shell.html') &&
    readFileSync('dist/_redirects', 'utf8').includes('/__shell.html')) unlinkSync('dist/_redirects');
console.log('Movix · build hoàn tất · ' + changed.size + ' tệp chuyển truy vấn danh mục qua Pages Functions.');

