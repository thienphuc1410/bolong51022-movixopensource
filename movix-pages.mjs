/**
 * Movix Pages V4 · 18/12/2026 · https://github.com/movixstream/MovixOpenSource
 * Tích hợp cho bản 0d76cde. Giữ ghi công Movix và giấy phép CC BY-NC 4.0.
 * https://creativecommons.org/licenses/by-nc/4.0/
 *
 * CÀI ĐẶT TRÊN CLOUDFLARE PAGES
 * Đặt movix-pages.mjs và movix-servers.json cạnh package.json ở gốc repo.
 * Build command dùng node --max-old-space-size=4096 movix-pages.mjs
 * Output directory dùng dist. Giữ NODE_VERSION và VITE_SITE_URL hiện có.
 * Đặt TMDB_API_KEY ở Secrets của Pages. Không đặt khóa trong VITE_* hay GitHub.
 * Không cần dịch vụ mới. Build tự sinh các hàm /api/tmdb và /api/sources.
 * Dùng bản TXT bằng cách dán toàn bộ nội dung vào movix-pages.mjs.
 * Nếu không có JSON, script dùng defaultConfig. Nếu có, JSON được ưu tiên.
 * Tệp V3 còn dùng được. Giữ lại bản sao trước khi thay cấu hình riêng.
 *
 * KIỂM TRA SAU KHI PAGES BUILD THÀNH CÔNG
 * /api/sources/status               version phải là 4
 * /api/sources/movie/1003596        nguồn phim lẻ, trạng thái mỗi API, cache
 * /api/sources/tv/1399/1/1          nguồn phim bộ, mùa 1 tập 1
 * /watch/movie/1003596              giao diện chọn server
 * /watch/tv/1399/s/1/e/1            giao diện phim bộ
 * /watch/movie/1003596?demo=1       clip mẫu 12 giây, MP4, HLS, iframe
 *
 * CẤU HÌNH NGUỒN TRONG movix-servers.json
 * Chỉ dùng nguồn có quyền phát và cho phép nhúng trên tên miền của bạn.
 * Mọi URL hiển thị trong trình phát đều công khai. Không đưa mật khẩu vào URL.
 * movies["1003596"] và episodes["1399/1/1"] nhận danh sách nguồn gán riêng.
 * Ví dụ một mục trong danh sách là {"name":"A","type":"embed","url":"https://..."}.
 * type nhận embed, mp4 hoặc hls. HLS cần CORS cho playlist và các đoạn video.
 * Các API chạy song song. Frembed dùng danh mục công khai, tắt bằng "frembed":false.
 * Trong servers, movie dùng {id}, tv dùng {id}, {season}, {episode}.
 * Mẫu URL xuất hiện sau nguồn gán riêng và nguồn API. Thêm "enabled":false
 * để tắt từng mẫu hoặc dùng "servers":[] để chỉ hiện kết quả API và nguồn riêng.
 * Kết quả "found" xác nhận mục trong danh mục. Việc phát còn tùy nhà cung cấp.
 * Nếu iframe đã tải nhưng báo lỗi bên trong, dùng nút đổi server thủ công.
 * Sau 1,2 giây, mẫu URL sẽ hiện nếu vẫn đang chờ API. Khi nguồn mới đến,
 * video đang xem tiếp tục chạy. timeoutMs mặc định 7500, tối đa 8000.
 * cacheSeconds mặc định 300, dùng 0 để tắt. Đặt "demo":false để bỏ clip mẫu.
 *
 * API TÙY CHỌN TRONG CLOUDFLARE PAGES → SETTINGS → VARIABLES AND SECRETS
 * Không cần các biến bên dưới để dùng cấu hình mặc định. Dùng API của bạn.
 * MOVIX_CATALOG_ORIGIN là https:// kèm tên miền API, không kèm đường dẫn.
 * GET /movie/{id} hoặc /tv/{id}/{season}/{episode} trả về JSON dạng
 * {"sources":[{"name":"Server A","type":"embed","url":"https://..."}]}.
 * MOVIX_CATALOG_HOSTS liệt kê chính xác tên miền của player, cách nhau bằng dấu phẩy.
 * Tên miền của chính API được phép sẵn. MOVIX_CATALOG_TOKEN là Secret tùy chọn
 * dùng với Authorization Bearer, chỉ gửi đến API bạn cấu hình, không theo chuyển hướng.
 * MOVIX_FSTREAM_ORIGIN dành cho backend tương thích FStream của bạn. Tương tự có
 * MOVIX_FSTREAM_HOSTS và MOVIX_FSTREAM_TOKEN. Xem đường dẫn trong catalogs.
 * Chưa cấu hình ORIGIN thì API tương ứng không được gọi. Build lại sau khi chỉnh.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';


const defaultConfig = {
  "version": 4,
  "demo": true,
  "frembed": true,
  "timeoutMs": 7500,
  "cacheSeconds": 300,
  "servers": [
    {
      "name": "Vidy",
      "type": "embed",
      "movie": "https://www.vidy.st/movie/{id}?color=DC2626",
      "tv": "https://www.vidy.st/tv/{id}/{season}/{episode}?color=DC2626"
    },
    {
      "name": "VidSrc",
      "type": "embed",
      "movie": "https://vidsrc.io/embed/movie?tmdb={id}",
      "tv": "https://vidsrc.io/embed/tv?tmdb={id}&season={season}&episode={episode}"
    },
    {
      "name": "VidLink",
      "type": "embed",
      "movie": "https://vidlink.pro/movie/{id}",
      "tv": "https://vidlink.pro/tv/{id}/{season}/{episode}"
    }
  ],
  "catalogs": [
    {
      "key": "FSTREAM",
      "name": "FStream",
      "movie": "/api/fstream/movie/{id}",
      "tv": "/api/fstream/tv/{id}/season/{season}?episode={episode}",
      "hosts": ["vidzy.org", "www.vidzy.org", "voe.sx", "uqload.is", "vidmoly.org"]
    },
    {
      "key": "CATALOG",
      "name": "Catalog",
      "movie": "/movie/{id}",
      "tv": "/tv/{id}/{season}/{episode}",
      "hosts": []
    }
  ],
  "movies": {},
  "episodes": {}
};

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
    // Trên Pages, manual hoạt động cả với những ngày tương thích chưa có fetch_redirect_error.
    const result = await fetch(upstream, {
      method: 'GET', redirect: 'manual', headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    // Không chuyển tiếp khóa hoặc thông tin điều hướng sang địa chỉ khác.
    if (result.status >= 300 && result.status < 400) {
      return json({ error: 'TMDB redirect refused', status: result.status }, 502);
    }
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



const name = 'movix-servers.json';
const raw = existsSync(name) ? JSON.parse(readFileSync(name, 'utf8').replace(/^\uFEFF/, '')) : defaultConfig;
const fail = (location, why) => { throw new Error(name + ' → ' + location + ' · ' + why); };
function fields(obj, names, location) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail(location, 'Cần một đối tượng JSON.');
  for (const key of Object.keys(obj)) if (!names.includes(key)) fail(location, 'Trường không hợp lệ · ' + key);
}

fields(raw, ['version','demo','servers','movies','episodes','frembed','catalogs','timeoutMs','cacheSeconds'], 'config');
if (raw.version !== undefined && raw.version !== 4) fail('version','Phiên bản cần là 4.');
const config = {demo:raw.demo ?? true, frembed:raw.frembed ?? true, timeoutMs:raw.timeoutMs ?? 7500,
  cacheSeconds:raw.cacheSeconds ?? 300, servers:[], catalogs:[], movies:{}, episodes:{}};
for (const key of ['demo','frembed']) if (typeof config[key] !== 'boolean') fail(key, 'Dùng true hoặc false.');
for (const [key,min,max] of [['timeoutMs',1000,8000],['cacheSeconds',0,1800]]) {
  if (!Number.isInteger(config[key]) || config[key] < min || config[key] > max)
    fail(key, 'Cần số nguyên từ ' + min + ' đến ' + max + '.');
}
const catalogs = raw.catalogs ?? defaultConfig.catalogs;
if (!Array.isArray(catalogs) || catalogs.length > 4) fail('catalogs','Cần danh sách tối đa 4 API riêng.');
const keys = new Set(['FREMBED']);
for (const [index, c] of catalogs.entries()) {
  const at = 'catalogs/' + (index+1);
  fields(c,['key','name','enabled','movie','tv','hosts'],at);
  if (c.enabled === false) continue;
  if (c.enabled !== undefined && c.enabled !== true) fail(at,'enabled cần là true hoặc false.');
  if (typeof c.key !== 'string' || !/^[A-Z][A-Z0-9_]{0,23}$/.test(c.key) || keys.has(c.key)) fail(at,'Kiểm tra key của API.');
  keys.add(c.key);
  const hosts = c.hosts ?? [];
  if (!Array.isArray(hosts) || hosts.length > 64 || hosts.some(h => typeof h !== 'string' ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(h))) fail(at,'hosts chỉ chứa tên miền, không kèm đường dẫn.');
  const spec = {key:c.key,name:c.name,hosts:hosts.map(h=>h.toLowerCase())};
  const sample = {name:c.name,type:'embed'};
  for (const k of ['movie','tv']) {
    if (c[k] === undefined || c[k] === '') continue;
    if (typeof c[k] !== 'string' || !/^\/(?!\/)/.test(c[k]) || c[k].includes('#')) fail(at,'Chỉ dùng đường dẫn bắt đầu bằng một dấu /.');
    spec[k] = c[k];
    sample[k] = 'https://catalog.movixapp.dev' + c[k];
  }
  if (!rows([sample],'servers').length) fail(at,'Cần movie hoặc tv.');
  config.catalogs.push(spec);
}

function rows(list, section, key) {
  if (!Array.isArray(list)) fail(section, 'Danh sách phải nằm trong [ ].');
  const global = section === 'servers';
  const out = [];
  const names = { movie: new Set(), tv: new Set(), url: new Set() };
  for (const [i, row] of list.entries()) {
    const at = [section, key, String(i + 1)].filter(Boolean).join('/');
    const props = global ? ['movie','tv'] : ['url'];
    fields(row, ['name','type','enabled',...props], at);
    if (row.enabled === false) continue;
    if (row.enabled !== undefined && row.enabled !== true) fail(at, 'enabled cần là true hoặc false.');
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 70) fail(at, 'Tên server từ 1 đến 70 ký tự.');
    if (!['embed','mp4','hls'].includes(row.type)) fail(at, 'type cần là embed, mp4 hoặc hls.');
    const entry = {name:row.name.trim(), type:row.type};
    let active = false;
    for (const field of props) {
      if (row[field] !== undefined && typeof row[field] !== 'string') fail(at, field + ' phải là chuỗi.');
      const url = (row[field] || '').trim();
      if (!url) continue;
      const needed = field === 'tv' ? ['id','season','episode'] : field === 'movie' ? ['id'] : [];
      let test = url;
      for (const token of needed) {
        if (!test.includes('{' + token + '}')) fail(at, field + ' thiếu {' + token + '}');
        test = test.replaceAll('{' + token + '}', '123');
      }
      if (/[{}\s\\\u0000-\u001F]/.test(test) || !/^https:\/\/[^/?#{}]+(?:[/?#]|$)/i.test(url))
        fail(at, 'Cần địa chỉ HTTPS đầy đủ, biến chỉ được nằm trong đường dẫn hoặc tham số.');
      let parsed;
      try { parsed = new URL(test); } catch { fail(at, 'URL không hợp lệ.'); }
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port ||
          !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(parsed.hostname) ||
          /(^|\.)(example\.(com|org|net)|invalid|example|localhost|local|internal|test)$/.test(parsed.hostname))
        fail(at, 'Cần tên miền HTTPS thật, cổng mặc định, không kèm thông tin đăng nhập.');
      if (row.type === 'embed' && parsed.origin === site.origin && /^\/watch\//i.test(parsed.pathname))
        fail(at, 'Tránh nhúng chính trang /watch/ của bạn trong iframe.');
      if (names[field].has(entry.name)) fail(at, 'Tên server bị trùng.');
      names[field].add(entry.name);
      entry[field] = url;
      active = true;
    }
    if (active) out.push(entry);
  }
  return out;
}
config.servers = rows(raw.servers ?? [], 'servers');
for (const section of ['movies', 'episodes']) {
  const map = raw[section] ?? {};
  if (typeof map !== 'object' || Array.isArray(map)) fail(section, 'Cần một đối tượng theo mã TMDB.');
  for (const [key, list] of Object.entries(map)) {
    const pattern = section === 'movies' ? /^[1-9]\d*$/ : /^[1-9]\d*\/(?:0|[1-9]\d*)\/[1-9]\d*$/;
    if (!pattern.test(key)) fail(section + '/' + key, 'Kiểm tra mã TMDB hoặc TMDB/mùa/tập.');
    const group = rows(list, section, key);
    if (group.length) config[section][key] = group;
  }
}

const engine = String.raw`// Pages Function. Mọi máy chủ API do chủ site chỉ định trước ở Cloudflare.
// Trình duyệt chỉ gửi mã số. Không chuyển tiếp cookie hay header do khách cung cấp.
const memory = new Map();
const shortLabel = (v,fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback)
  .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').slice(0,70);
function urlOK(raw) {
  if (typeof raw !== 'string' || !/^https:\/\//i.test(raw) || raw.length > 4096 || /[\s\\\u0000-\u001f]/.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.port || u.username || u.password ||
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(u.hostname) ||
        /(?:^|\.)(localhost|local|internal|invalid|test|example|example\.(org|com|net))$/.test(u.hostname)) return null;
    return u;
  } catch { return null; }
}
function fill(template,q) {
  return template.replace(/\{(id|season|episode)\}/g, (_,k) => String(q[k]));
}
function catalogs(env,origin,kind) {
  const enabled = [];
  for (const spec of config.catalogs) {
    const prefix = 'MOVIX_' + spec.key;
    const base = String(env[prefix + '_ORIGIN'] || '').trim();
    if (!base || (kind && !spec[kind])) continue;
    const parsed = urlOK(base);
    const forbidden = !parsed || parsed.origin === origin || parsed.pathname !== '/' || parsed.search || parsed.hash ||
      /(^|\.)(movix\.ninja|cinepulse\.live)$/.test(parsed.hostname);
    const extra = String(env[prefix + '_HOSTS'] || '').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
    const hosts = new Set([...spec.hosts, ...extra]);
    if (parsed) hosts.add(parsed.hostname);
    enabled.push({...spec, base:forbidden ? '' : parsed.origin, hosts,
      token:String(env[prefix + '_TOKEN'] || '').trim()});
  }
  if (config.frembed) enabled.push({key:'FREMBED',name:'Frembed',base:'https://frembed.cv',token:'',
    movie:'/api/public/v1/movies/{id}',tv:'/api/public/v1/tv/{id}?sa={season}&epi={episode}',
    hosts:new Set(['frembed.cv'])});
  return enabled;
}
function matching(row,q) {
  const id = row.tmdbId ?? row.tmdb_id ?? (typeof row.tmdb === 'object' ? row.tmdb?.id : row.tmdb);
  if (id != null && String(id) !== q.id) return false;
  const kind = row.kind || row.media_type || row.type;
  if (['movie','tv'].includes(kind) && kind !== q.kind) return false;
  if (q.kind === 'tv') {
    const s = row.sa ?? row.season_number ?? row.season;
    const e = row.epi ?? row.episode_number ?? row.episode;
    if ((s != null && Number(s) !== +q.season) || (e != null && Number(e) !== +q.episode)) return false;
  }
  return true;
}
function extract(json,q,cat,origin) {
  const sources = [];
  if (!json || typeof json !== 'object' || json.success === false || !matching(json,q)) return sources;
  const add = (row,lang='') => {
    if (typeof row === 'string') row = {url:row};
    if (!row || typeof row !== 'object' || row.isVip || row.vip || row.premium || row.disabled || row.enabled === false ||
        row.requiresAuth || !matching(row,q) || sources.length >= 24) return;
    const u = urlOK(row.url || row.link || row.decoded_url || row.embed_url);
    if (!u || u.origin === origin || !cat.hosts.has(u.hostname)) return;
    if (cat.token && (u.href.includes(cat.token) || u.href.includes(encodeURIComponent(cat.token)))) return;
    let type = String(row.type || row.format || '').toLowerCase();
    if (/\.m3u8$/i.test(u.pathname) || ['m3u8','application/vnd.apple.mpegurl'].includes(type)) type = 'hls';
    else if (/\.mp4$/i.test(u.pathname) || type === 'video/mp4') type = 'mp4';
    else if (!['mp4','hls'].includes(type)) type = 'embed';
    const name = shortLabel(row.name || row.player || row.label || row.host, u.hostname.replace(/^www\./,''));
    const language = shortLabel(row.language || row.lang || row.version || lang,'');
    if (cat.token && [name,language].some(v=>v.includes(cat.token) || v.includes(encodeURIComponent(cat.token)))) return;
    sources.push({name, type, url:u.href, from:'api', provider:cat.name,
      ...(language && language !== 'Default' ? {language:language.slice(0,16)} : {})});
  };
  if (cat.key === 'FREMBED') {
    const items = json.result?.items;
    if (+json.status !== 200 || !Array.isArray(items)) return sources;
    for (const v of items.slice(0,100)) {
      if (!v || String(v.tmdb) !== q.id || !matching(v,q)) continue;
      if (q.kind === 'tv' && (+v.sa !== +q.season || +v.epi !== +q.episode)) continue;
      const expected = q.kind === 'movie' ? '/embed/movie/' + q.id :
        '/embed/serie/' + q.id + '?sa=' + q.season + '&epi=' + q.episode;
      add({name:cat.name,type:'embed',url:cat.base + expected,version:v.version});
      break;
    }
    return sources;
  }
  function group(input) {
    if (!input) return;
    if (Array.isArray(input)) { for (const r of input.slice(0,80)) add(r); return; }
    if (typeof input === 'object') for (const [lang,rows] of Object.entries(input).slice(0,32)) {
      if (Array.isArray(rows)) for (const r of rows.slice(0,40)) add(r,lang);
    }
  }
  if (Array.isArray(json)) { group(json); return sources; }
  if (q.kind === 'tv' && json.episodes != null) {
    const episode = Array.isArray(json.episodes)
      ? json.episodes.find(v=>v && Number(v.episode ?? v.episode_number ?? v.number) === +q.episode && matching(v,q))
      : json.episodes[q.episode];
    if (episode && (episode.number == null || +episode.number === +q.episode) && matching(episode,q)) group(episode.languages ?? episode.players ?? episode.sources ?? episode.links);
  } else if (q.kind === 'tv' && json.current_episode != null) {
    if (matching(json.current_episode,q)) group(json.current_episode.player_links);
  } else {
    group(json.sources); group(json.players); group(json.links); group(json.player_links);
    if (Array.isArray(json.data)) {
      for (const entry of json.data.slice(0,50)) {
        if (entry && matching(entry,q)) entry.links ? group(entry.links) : add(entry);
      }
    } else if (json.data && matching(json.data,q)) group(json.data.sources ?? json.data.links);
    group(json.result?.items);
  }
  return sources;
}
async function boundedJSON(response) {
  const max = 512 * 1024;
  if (!response.body || Number(response.headers.get('content-length')) > max ||
      !/application\/(?:[a-z0-9.+-]+\+)?json/i.test(response.headers.get('content-type') || '')) throw new Error('format');
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let size = 0, body = '';
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error('size'); }
      body += decoder.decode(value, {stream:true});
    }
    return JSON.parse(body + decoder.decode());
  } finally { reader.releaseLock(); }
}
async function cacheRequest(origin,cat,q,endpoint) {
  const txt = JSON.stringify([config.revision,origin,cat.key,endpoint.href,Array.from(cat.hosts).sort(),q]);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  const hex = Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('');
  return new Request(origin + '/api/sources/_cache/' + hex);
}
async function findOne(ctx,cat,q,origin) {
  const result = (state,items=[],cache='skip') => ({name:cat.name,state,items,cache});
  if (!cat.base) return result('configuration');
  const target = new URL(fill(cat[q.kind],q), cat.base);
  if (target.origin !== cat.base) return result('configuration');
  let key;
  if (config.cacheSeconds > 0 && !cat.token) {
    key = await cacheRequest(origin,cat,q,target);
    const entry = memory.get(key.url);
    if (entry && entry.until > Date.now()) return result(entry.state, entry.items, 'hit');
    try {
      const match = await caches.default.match(key);
      if (match) {
        const data = await match.json();
        if (data.until > Date.now() && Array.isArray(data.items)) return result(data.state,data.items,'hit');
      }
    } catch { /* Cache không bắt buộc. */ }
  }
  const ac = new AbortController();
  const timer = setTimeout(()=>ac.abort(), config.timeoutMs);
  try {
    const headers = {Accept:'application/json'};
    if (cat.token) headers.Authorization = 'Bearer ' + cat.token;
    const r = await fetch(target,{headers,redirect:'manual',signal:ac.signal});
    if (!r.ok) {
      r.body?.cancel().catch(()=>{});
      return result(r.status === 404 ? 'empty' : r.status === 401 || r.status === 403 ? 'refused' :
        r.status === 429 ? 'rate_limit' : 'upstream');
    }
    const json = await boundedJSON(r);
    if (!json || typeof json !== 'object' || json.success === false || !matching(json,q)) return result('invalid');
    const items = extract(json,q,cat,origin);
    const state = items.length ? 'found' : 'empty';
    const sensitive = items.some(v=>/[?&](?:token|auth|sig|expires|signature|key|policy|exp|x-amz-[^&=]+)=/i.test(v.url));
    if (key && !sensitive && !/private|no-store|no-cache/i.test(r.headers.get('cache-control') || '')) {
      const ttl = items.length ? config.cacheSeconds : Math.min(30,config.cacheSeconds);
      const entry = {state,items,until:Date.now()+ttl*1000};
      if (memory.size >= 100) memory.delete(memory.keys().next().value);
      memory.set(key.url, entry);
      try {
        ctx.waitUntil(caches.default.put(key,Response.json(entry,{headers:{'Cache-Control':'public, max-age=' + ttl}})).catch(()=>{}));
      } catch { /* Không có cache vẫn trả kết quả. */ }
      return result(state,items,'miss');
    }
    return result(state,items);
  } catch (e) {
    return result(ac.signal.aborted || e?.name === 'AbortError' ? 'timeout' : 'unavailable');
  } finally { clearTimeout(timer); }
}
function merge(lists) {
  const seen = new Set(), names = new Set(), sources = [];
  let duplicates = 0;
  for (const batch of lists) for (const s of batch) {
    const u = urlOK(s.url);
    if (!u) continue;
    const k = new URL(u.href);
    k.hash = ''; k.searchParams.sort();
    const signature = k.href;
    if (seen.has(signature)) { duplicates++; continue; }
    if (sources.length >= 60) continue;
    const base = shortLabel(s.name,u.hostname);
    let name=base, counter=2;
    while(names.has(name.toLowerCase())) name=base+' '+counter++;
    seen.add(signature); names.add(name.toLowerCase());
    sources.push({...s,name,url:u.href});
  }
  return {sources,duplicates};
}
export async function onRequest(ctx) {
  const {request,env} = ctx;
  const u = new URL(request.url);
  const send = (data,status=200) => Response.json(data,{status,headers:{
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'
  }});
  if (request.method !== 'GET') return send({error:'GET only'},405);
  const from = request.headers.get('Origin'), site = request.headers.get('Sec-Fetch-Site');
  if ((from && from !== u.origin) || (site && site !== 'same-origin' && site !== 'none')) return send({error:'Same origin only'},403);
  if (u.search) return send({error:'Unexpected query'},400);
  if (u.pathname === '/api/sources/status') {
    return send({version:4,revision:config.revision,cacheSeconds:config.cacheSeconds,timeoutMs:config.timeoutMs,
      catalogs:catalogs(env,u.origin).map(c=>({name:c.name,configured:!!c.base})),
      templates:config.servers.map(s=>s.name),demo:config.demo});
  }
  const movie = /^\/api\/sources\/movie\/([1-9]\d{0,9})\/?$/.exec(u.pathname);
  const series = /^\/api\/sources\/tv\/([1-9]\d{0,9})\/(0|[1-9]\d{0,4})\/([1-9]\d{0,5})\/?$/.exec(u.pathname);
  if (!movie && !series) return send({error:'Invalid title or episode'},404);
  const q = movie ? {kind:'movie',id:movie[1]} : {kind:'tv',id:series[1],season:series[2],episode:series[3]};
  const key = movie ? q.id : [q.id,q.season,q.episode].join('/');
  const local = ((movie ? config.movies : config.episodes)[key] || []).map(s=>({...s,from:'custom'}));
  const specs = catalogs(env,u.origin,q.kind);
  const batches = await Promise.all(specs.map(cat=>findOne(ctx,cat,q,u.origin)
    .catch(()=>({name:cat.name,state:'unavailable',items:[],cache:'skip'}))));
  const templates = config.servers.filter(s=>s[q.kind]).map(s=>({name:s.name,type:s.type,
    from:'template',url:fill(s[q.kind],q)}));
  const combined = merge([local,...batches.map(b=>b.items),templates]);
  return send({version:4,...q,...combined,
    catalogs:batches.map(({name,state,items,cache})=>({name,state,cache,count:items.length}))});
}
`;

if (raw.version === undefined && !config.servers.length) config.servers = rows(defaultConfig.servers, 'servers');
const clientConfig = {demo:config.demo, servers:config.servers, timeoutMs:config.timeoutMs};
config.revision = createHash('sha256').update(engine).update(JSON.stringify(config)).digest('hex').slice(0,12);
const sourcesRoute = 'functions/api/sources/[[path]].js';
if (existsSync(sourcesRoute) && !readFileSync(sourcesRoute,'utf8').startsWith(mark))
  throw new Error('Đã có hàm riêng tại ' + sourcesRoute + '. Dừng để tránh ghi đè.');
mkdirSync('functions/api/sources',{recursive:true});
writeFileSync(sourcesRoute, mark + 'const config = ' + JSON.stringify(config) + ';\n' + engine);
console.log('Movix V4 · ' + config.revision + ' · ' + config.servers.length + ' mẫu URL · Frembed ' + (config.frembed ? 'ON' : 'OFF'));

function writeTestMedia() {
  const dir = 'dist/assets/' + demoFolder;
  mkdirSync(dir + '/embed', {recursive:true});
  const mp4 = gunzipSync(Buffer.from(testClip(), 'base64'));
  const offsets = [];
  for (let pos = 0; pos < mp4.length;) {
    const size = mp4.readUInt32BE(pos);
    if (size < 8 || pos + size > mp4.length) throw new Error('Clip mẫu bị hỏng.');
    if (mp4.toString('ascii', pos+4, pos+8) === 'moof') offsets.push(pos);
    pos += size;
  }
  if (offsets.length !== 6) throw new Error('Clip thử thiếu đoạn.');
  writeFileSync(dir + '/test.mp4', mp4);
  writeFileSync(dir + '/init.mp4', mp4.subarray(0, offsets[0]));
  const playlist = ['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-TARGETDURATION:2','#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-INDEPENDENT-SEGMENTS','#EXT-X-MAP:URI="init.mp4"'];
  offsets.forEach((pos,i) => {
    writeFileSync(dir + '/seg-' + i + '.m4s', mp4.subarray(pos,offsets[i+1]));
    playlist.push('#EXTINF:2.000,', 'seg-' + i + '.m4s');
  });
  writeFileSync(dir + '/test.m3u8', [...playlist,'#EXT-X-ENDLIST',''].join('\n'));
  writeFileSync(dir + '/embed/index.html',
    '<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Movix · Embed test</title><style>body{margin:0;background:#000}video{display:block;width:100vw;height:100vh}</style>' +
    '<video controls muted playsinline autoplay loop src="/assets/' + demoFolder + '/test.mp4"></video></html>');
}


const player = String.raw`import React, {useEffect, useRef, useState} from 'react';
import {useLocation, useNavigate, useParams} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ArrowLeft, Check, RefreshCw, Server, ChevronLeft, ChevronRight, AlertCircle, Play, ArrowRightLeft} from 'lucide-react';
import {getTmdbId} from '@/utils/idEncoder';
import {getVersionForRetiredId} from '@/config/movieVersions';
import {useProfile} from '@/context/ProfileContext';
import {isContentAllowed} from '@/utils/certificationUtils';
import {getTmdbLanguage} from '@/i18n';

type Kind = 'movie' | 'tv';
type Format = 'mp4' | 'hls' | 'embed';
type Source = {name:string; type:Format; url:string; from?:'api'|'template'|'custom'; provider?:string; language?:string};
type Config = {demo:boolean; timeoutMs:number; servers:{name:string; type:Format; movie?:string; tv?:string}[]};
type Item = {kind:Kind; id:string; season:string; episode:string; demo:boolean};
type Texts = typeof en;
const en = {
  test:'Playback test', sample:'12-second test clip', exit:'Exit test', servers:'Servers',
  original:'Movix player', retry:'Retry', next:'Next episode', prev:'Previous episode',
  error:'Could not load this video. Try again or choose another server.', back:'Back',
  loading:'Loading video…', film:'Movie', series:'Series', current:'Selected server',
  play:'Play', swap:'Switch server', byId:'ID', own:'Custom', searching:'Looking for servers…',
  empty:'No servers found for this title.', partial:'Some sources are temporarily unavailable.'
};
const fr: Texts = {
  test:'Test de lecture', sample:'Extrait de test de 12 secondes', exit:'Quitter le test', servers:'Serveurs',
  original:'Lecteur Movix', retry:'Réessayer', next:'Épisode suivant', prev:'Épisode précédent',
  error:'Impossible de lire la vidéo. Réessayez ou changez de serveur.', back:'Retour',
  loading:'Chargement de la vidéo…', film:'Film', series:'Série', current:'Serveur sélectionné',
  play:'Lecture', swap:'Changer de serveur', byId:'ID', own:'Perso', searching:'Recherche de serveurs…',
  empty:'Aucun serveur disponible pour ce titre.', partial:'Certaines sources sont temporairement indisponibles.'
};
function useWords(): Texts {
  const {t,i18n} = useTranslation();
  const dict = (i18n.resolvedLanguage || i18n.language || '').startsWith('fr') ? fr : en;
  return Object.fromEntries(Object.entries(dict).map(([k,v]) => [k,t('pagesV4.' + k, {defaultValue:v})])) as Texts;
}
type Result = {sources:Source[]; degraded:boolean; pending?:boolean};
function useSources(item:Item,allowed:boolean) {
  const {id,season,episode,demo,kind} = item;
  const [result,setResult] = useState<Result|null>(null);
  useEffect(() => {
    if (!allowed) return;
    if (demo) {
      setResult({degraded:false,sources:[
        {name:'MP4', type:'mp4', url:demoBase + 'test.mp4'},
        {name:'HLS', type:'hls', url:demoBase + 'test.m3u8'},
        {name:'Embed', type:'embed', url:demoBase + 'embed/'}
      ]});
      return;
    }
    const ac = new AbortController();
    let done = false;
    const timer = setTimeout(()=>ac.abort(),config.timeoutMs + 4000);
    async function load(){
      const path = kind === 'movie' ? 'movie/' + id : 'tv/' + [id,season,episode].join('/');
      const response = await fetch('/api/sources/' + path,{signal:ac.signal,cache:'no-store',headers:{Accept:'application/json'}});
      if (!response.ok) throw new Error('API');
      const data = await response.json();
      if (data.version !== 4 || data.kind !== kind || data.id !== id || !Array.isArray(data.sources) ||
        (kind === 'tv' && (data.season !== season || data.episode !== episode))) throw new Error('Unexpected item');
      const sources:Source[] = data.sources.filter((s:Source)=> s && typeof s.name === 'string' &&
        ['mp4','hls','embed'].includes(s.type) && typeof s.url === 'string' && /^https:\/\//i.test(s.url));
      const degraded = data.catalogs?.some((c:{state:string})=> !['found','empty'].includes(c.state)) || false;
      if (!done) setResult({sources,degraded});
    }
      const fallback:Source[] = [];
      for (const s of config.servers) {
        const pattern = s[kind];
        if (!pattern) continue;
        const url = pattern.replace(/\{id\}/g,id).replace(/\{season\}/g,season).replace(/\{episode\}/g,episode);
        if (!fallback.some(v=>v.url === url)) fallback.push({name:s.name,type:s.type,url,from:'template'});
      }
    const early = setTimeout(()=>{
      if (!done && fallback.length) setResult({sources:fallback,degraded:false,pending:true});
    },1200);
    load().catch(()=>{
      if (!done) setResult({sources:fallback,degraded:true});
    }).finally(()=>{clearTimeout(timer); clearTimeout(early);});
    return ()=>{done = true; clearTimeout(timer); clearTimeout(early); ac.abort();};
  },[allowed,id,season,episode,demo,kind]);
  return result;
}

function Playback({source,demo,retry,failed}:{source:Source; demo:boolean; retry:()=>void; failed:()=>void}) {
  const w = useWords();
  const ref = useRef<HTMLVideoElement>(null);
  const [state,setState] = useState<'loading'|'error'|'ready'>('loading');
  useEffect(() => {
    const el = ref.current;
    if (!el || source.type === 'embed') return;
    let stopped = false;
    let engine:import('hls.js').default | undefined;
    function fail(){ if (!stopped) setState('error'); }
    async function mount(video:HTMLVideoElement) {
      if (source.type === 'mp4' || video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = source.url;
        return;
      }
      const {default:Hls} = await import('hls.js');
      if (stopped) return;
      if (!Hls.isSupported()) return fail();
      engine = new Hls({maxBufferLength:30});
      engine.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) { engine?.destroy(); engine = undefined; fail(); }
      });
      engine.loadSource(source.url);
      engine.attachMedia(video);
    }
    mount(el).catch(fail);
    return () => {
      stopped = true;
      engine?.destroy();
      el.pause();
      el.removeAttribute('src');
      el.load();
    };
  }, [source.type, source.url]);
  useEffect(() => {
    if (state === 'error') { failed(); return; }
    if (state !== 'loading') return;
    const timer = setTimeout(() => setState('error'), 25000);
    return () => clearTimeout(timer);
  }, [state,source.type,failed]);
  return <div className="mx4-screen" data-mx4-type={source.type}>
    {source.type === 'embed'
      ? <iframe src={source.url} title={source.name} allowFullScreen allow="fullscreen; autoplay; picture-in-picture; encrypted-media"
         sandbox={demo ? undefined : 'allow-scripts allow-same-origin allow-presentation'}
         referrerPolicy="strict-origin-when-cross-origin" onLoad={() => setState('ready')} onError={() => setState('error')} />
      : <video ref={ref} playsInline controls autoPlay muted={demo} loop={demo} preload="auto"
         onCanPlay={() => setState('ready')} onError={() => setState('error')} />}
    {state === 'loading' && <div className="mx4-msg" role="status">{w.loading}</div>}
    {state === 'error' && <div className="mx4-msg mx4-fail" role="alert">
      <AlertCircle size={30}/><span>{w.error}</span>
      <button type="button" onClick={retry}><RefreshCw size={16}/>{w.retry}</button>
    </div>}
  </div>;
}

type Details = {image?:string; title:string; allowed:boolean; last:number};
function useDetails(item:Item, age:number) {
  const {kind,id,season,demo} = item;
  const lang = getTmdbLanguage();
  const [info,setInfo] = useState<Details | null>(null);
  useEffect(() => {
    if (demo) return;
    const ac = new AbortController();
    let done = false;
    const timer = setTimeout(() => ac.abort(), 10000);
    async function load(){
      const field = kind === 'movie' ? 'release_dates' : 'content_ratings';
      const res = await fetch('/api/tmdb/3/' + kind + '/' + id + '?language=' + lang + '&append_to_response=' + field, {signal:ac.signal});
      if (!res.ok) throw new Error('Metadata failed');
      const data = await res.json();
      const ratings = data[field]?.results || [];
      let cert = '';
      for (const country of ['FR','US']) {
        const entry = ratings.find((r:{iso_3166_1:string}) => r.iso_3166_1 === country);
        const releases = entry?.release_dates || [];
        cert = entry?.rating || releases.find((d:{type:number;certification:string}) => (d.type === 3 || d.type === 2) && d.certification)?.certification
          || releases.find((d:{certification:string}) => d.certification)?.certification || '';
        if (cert) break;
      }
      const last = data.seasons?.find((s:{season_number:number}) => s.season_number === Number(season))?.episode_count || 0;
      const image = /^\/[a-zA-Z0-9_.-]+$/.test(data.backdrop_path || '') ? 'https://image.tmdb.org/t/p/w1280' + data.backdrop_path : undefined;
      if (!done) setInfo({image,title:data.title || data.name || '', allowed:isContentAllowed(cert,age) && !(data.adult && age > 0 && age < 18),last});
    }
    load().catch(() => { if (!done) setInfo({title:'',allowed:isContentAllowed('',age),last:0}); })
      .finally(() => clearTimeout(timer));
    return () => { done = true; ac.abort(); clearTimeout(timer); };
  },[id,kind,season,lang,age,demo]);
  return info;
}
function Panel({item,age,Original}:{item:Item; age:number; Original:React.ComponentType}) {
  const {kind,id,season,episode,demo} = item;
  const {t} = useTranslation();
  const navigate = useNavigate();
  const where = useLocation();
  const w = useWords();
  const info = useDetails(item,age);
  const allowed = demo || (info ? info.allowed : age === 0);
  const result = useSources(item,allowed);
  const [classic,showClassic] = useState(false);
  const [chosen,pick] = useState<Source|null>(null);
  const list = result?.sources || [];
  // Keep the active media mounted when a slower provider responds.
  const sources = chosen && !list.some(v=>v.url === chosen.url) ? [...list,chosen] : list;
  const selection = chosen ? sources.findIndex(v=>v.url === chosen.url) : 0;
  const [started,start] = useState(demo);
  const [revision,refresh] = useState(0);
  const tried = useRef(new Set<string>());
  const current = sources[selection];
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(()=>{selected.current?.scrollIntoView({block:'nearest',inline:'nearest'});},[selection,result]);
  function choose(n:number) {
    tried.current.clear();
    pick(sources[n]); start(true); refresh(r=>r+1);
  }
  const retry = () => choose(selection);
  function handleFailure(){
    if (tried.current.has(current.url)) return;
    tried.current.add(current.url);
    for (let i=1;i<sources.length;i++) {
      const next = (selection+i) % sources.length;
      if (!tried.current.has(sources[next].url)) { pick(sources[next]); return; }
    }
  }
  const back = () => {
    if (demo) {
      const q = new URLSearchParams(where.search);
      q.delete('demo');
      navigate({pathname:where.pathname,search:q.toString(),hash:where.hash},{replace:true});
    } else navigate('/' + kind + '/' + id);
  };
  const switchEpisode = (n:number) => navigate('/watch/tv/' + id + '/s/' + season + '/e/' + n);
  const title = demo ? w.test : (info?.title || (kind === 'movie' ? w.film : w.series) + ' #' + id);
  if (classic) return <>
    <style>{styles}</style><Original/>
    <button className="mx4-return" type="button" onClick={() => { start(false); pick(null); showClassic(false); }}><Server size={17}/>{w.servers}</button>
  </>;
  return <div className="mx4" data-movix-pages="v4">
    <style>{styles}</style>
    <header className="mx4-top">
      <button type="button" className="mx4-back" onClick={back} aria-label={demo ? w.exit : w.back}>
        <ArrowLeft size={18}/><span>{demo ? w.exit : w.back}</span>
      </button>
      <div className="mx4-title">
        <b>{title}</b>
        {demo ? <small>{w.sample}</small> : kind === 'tv' && <small>S{season} · E{episode}</small>}
      </div>
      {demo ? <span className="mx4-badge">DEMO</span> :
        (kind === 'tv' && info?.last && allowed ? <div className="mx4-episodes">
          <button type="button" title={w.prev} aria-label={w.prev} disabled={Number(episode) <= 1}
            onClick={() => switchEpisode(Number(episode)-1)}><ChevronLeft size={18}/></button>
          <button type="button" title={w.next} aria-label={w.next} disabled={Number(episode) >= info.last}
            onClick={() => switchEpisode(Number(episode)+1)}><ChevronRight size={18}/></button>
        </div> : null)}
    </header>
    {allowed ? (!result ? <div className="mx4-screen" role="status"><span className="mx4-pulse">{w.searching}</span></div> : <>
      {started && current ?
        <Playback key={current.url + '/' + revision} source={current} demo={demo} retry={retry} failed={handleFailure}/> :
        <div className="mx4-screen mx4-stage">
          {info?.image && <img src={info.image} alt="" className="mx4-art" referrerPolicy="no-referrer"/>}
          <div className="mx4-intro">
            <span className="mx4-eyebrow"><span/>{kind === 'movie' ? w.film : w.series + '  ·  S' + season + ' E' + episode}</span>
            <h1>{title}</h1>
            {current ? <button type="button" className="mx4-play" onClick={retry}>
              <Play fill="currentColor" size={19}/>{w.play}<span>{current.name}</span>
            </button> : <span role="alert">{w.empty}</span>}
            {!current && <button type="button" onClick={()=>window.location.reload()}><RefreshCw size={16}/>{w.retry}</button>}
            {result.pending && <small role="status">{w.searching}</small>}
            {result.degraded && <small role="status">{w.partial}</small>}
          </div>
        </div>}
      <footer className="mx4-tools">
        <div className="mx4-legend"><Server size={18}/><span>{w.servers}</span></div>
        <div className="mx4-scroll" role="group" aria-label={w.servers}>
          {sources.map((s,index) => {
            const isCurrent = selection === index;
            const label = s.from === 'api' ? 'API' : s.from === 'custom' ? w.own : w.byId;
            return <button type="button" key={s.url} aria-pressed={isCurrent} data-from={s.from}
                ref={isCurrent ? selected : undefined} title={s.name + (s.provider ? ' · ' + s.provider : '')}
                onClick={() => choose(index)}>
              {isCurrent && <Check size={15} strokeWidth={2.6}/>}<span>{s.name}</span>
              {!demo && <small>{label}{s.language ? ' · ' + s.language : ''}</small>}
            </button>;
          })}
          {!demo && <button type="button" className="mx4-classic" onClick={() => showClassic(true)}>{w.original}</button>}
        </div>
        {current && <button type="button" className="mx4-retry" onClick={retry} aria-label={w.retry} title={w.retry}><RefreshCw size={17}/></button>}
        {sources.length>1 && <button type="button" className="mx4-next" onClick={() => choose((selection+1)%sources.length)}
          aria-label={w.swap} title={w.swap}><span>{w.swap}</span><ArrowRightLeft size={17}/></button>}
      </footer>
    </>) : <div className="mx4-screen" role="status">{info ? t('details.contentBlocked') : w.loading}</div>}
  </div>;
}

export function withServers(Original:React.ComponentType, kind:Kind) {
  return function WatchWithPages() {
    const {tmdbid,season,episode,version} = useParams();
    const {search} = useLocation();
    const {currentProfile,isLoading} = useProfile();
    const id = tmdbid && getTmdbId(tmdbid);
    if (!id || !/^[1-9]\d*$/.test(id) || version || (kind === 'movie' && getVersionForRetiredId(id))
      || (kind === 'tv' && (!/^\d+$/.test(season || '') || !/^\d+$/.test(episode || '') || Number(episode) < 1)))
      return <Original/>;
    const demo = config.demo && new URLSearchParams(search).get('demo') === '1';
    const item = {kind,id,season:String(Number(season || '0')),episode:String(Number(episode || '0')),demo};
    if (!demo && isLoading) return <div role="status" aria-busy="true">Movix…</div>;
    const age = currentProfile?.ageRestriction ?? 0;
    return <Panel key={[kind,id,item.season,item.episode,currentProfile?.id,age,demo].join('/')} item={item}
      Original={Original} age={age}/>;
  };
}`;

const styles = String.raw`.mx4,.mx4-return{font:500 14px/1.35 Inter,system-ui,sans-serif;color:#f7f7fa;position:fixed;z-index:1600}
.mx4{inset:0;background:#090a0e;display:grid;grid-template-rows:auto minmax(0,1fr) auto;grid-template-columns:minmax(0,1fr);overflow:hidden;color-scheme:dark}
.mx4 button,button.mx4-return{font:inherit;box-sizing:border-box;flex-shrink:0;min-height:42px;display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;color:#ededef;background:#1c1d23;border:1px solid #33353c;border-radius:10px;cursor:pointer;padding:0 15px;transition:background-color .15s ease}
.mx4 button:enabled:hover,button.mx4-return:hover{background:#303039}
.mx4 button:disabled{opacity:.38;cursor:default}
.mx4 button:focus-visible,button.mx4-return:focus-visible{outline:2px solid white;outline-offset:-3px}
.mx4 button[aria-pressed=true],.mx4 button[aria-pressed=true]:hover{background:#d71b38;color:white;border-color:#ef3653}
.mx4-top,.mx4-tools{display:flex;align-items:center;gap:20px;padding:12px max(22px,env(safe-area-inset-right)) 12px max(22px,env(safe-area-inset-left));background:#101116}
.mx4-top{border-bottom:1px solid #25262c;padding-top:max(12px,env(safe-area-inset-top))}
.mx4-title{flex:1;min-width:0}
.mx4-title b,.mx4-title small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mx4-title b{font-size:17px;letter-spacing:-.2px}
.mx4-title small{font-size:12px;color:#b6b9c5;margin-top:2px}
.mx4-badge{font-size:11px;letter-spacing:.13em;font-weight:700;color:#ff8291;border-radius:5px;padding:5px 9px;background:#361622;border:1px solid #663142}
.mx4-screen{position:relative;display:grid;place-items:center;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);background:black;overflow:hidden}
.mx4-screen video,.mx4-screen iframe{width:100%;height:100%;max-height:none;display:block;object-fit:contain;border:0;background:black}
.mx4-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;text-align:center;padding:12px;color:#d5d6de;background:#090a0e;pointer-events:none}
.mx4-msg.mx4-fail{pointer-events:auto}
.mx4-fail>svg{color:#ff4d63}
.mx4-tools{padding-top:5px;padding-bottom:max(5px,env(safe-area-inset-bottom));border-top:1px solid #25262c}
.mx4-legend,.mx4-episodes{display:flex;align-items:center;gap:9px}
.mx4-legend{color:#bbc0cb}
.mx4-scroll{min-width:0;flex:1;display:flex;align-items:center;overflow-x:auto;gap:9px;padding:8px 0;scrollbar-width:thin;scrollbar-color:#474a57 transparent}
.mx4 button.mx4-retry,.mx4-episodes button{width:42px;padding:0}
.mx4 button.mx4-classic{background:transparent}
button.mx4-return{right:16px;bottom:96px;z-index:5000;font:600 14px system-ui, sans-serif;background:#24242cf2;box-shadow:0 3px 24px #0007}
@media(max-width:650px),(max-height:460px){
 .mx4{font-size:13px}
 .mx4-top,.mx4-tools{gap:10px;padding-left:max(10px,env(safe-area-inset-left));padding-right:max(10px,env(safe-area-inset-right))}
 .mx4-top{padding-top:max(8px,env(safe-area-inset-top));padding-bottom:8px}
 .mx4-tools{padding-top:0;padding-bottom:env(safe-area-inset-bottom)}
 .mx4-title b{font-size:15px}.mx4-title small{font-size:11px}
 .mx4-legend,.mx4-back span{display:none}
 .mx4 button{min-height:40px;padding:0 12px;gap:6px}
 .mx4 button.mx4-retry,.mx4 button.mx4-back,.mx4-episodes button{width:40px;padding:0}
 .mx4-scroll{gap:7px}.mx4-episodes{gap:5px}
}
@media(max-height:440px){.mx4-top{padding-top:4px;padding-bottom:4px}.mx4-scroll{padding:4px 0}.mx4 button{min-height:34px}}
.mx4-stage{isolation:isolate;background:radial-gradient(ellipse at 50% 20%,#30121c 0%,#100e15 56%,#0a0b0e 100%)}
.mx4-art,.mx4-stage:after{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.mx4-art{z-index:-2;object-fit:cover;opacity:.75}
.mx4-stage:after{content:"";z-index:-1;background:linear-gradient(0deg,#08090df0,transparent 82%),linear-gradient(90deg,#09091094,#09091038)}
.mx4-intro{display:flex;flex-direction:column;gap:clamp(12px,3vh,26px);align-items:center;width:min(90%,960px);text-align:center}
.mx4-intro h1{font:800 clamp(27px,5vw,65px)/1.07 Inter,system-ui,sans-serif;letter-spacing:-.042em;color:white;text-shadow:0 2px 22px #0008;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;margin:0;overflow-wrap:anywhere}
.mx4-eyebrow{display:flex;align-items:center;text-transform:uppercase;letter-spacing:.21em;font-weight:700;font-size:11px;gap:9px;color:#f5edef}
.mx4-eyebrow span{height:12px;width:3px;background:#ed2948}
.mx4 button.mx4-play{font-size:16px;min-height:53px;padding:0 24px;border-radius:12px;font-weight:700;background:#d71b38;border-color:#ef3653;box-shadow:0 6px 35px #bd0b2444;max-width:95%}
.mx4 button.mx4-play:hover{background:#ed2847}
.mx4-play span{padding-left:14px;margin-left:5px;border-left:1px solid #ffffff63;font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis}
.mx4-intro small{color:#ede6e7;font-size:13px}
.mx4-scroll small{font-size:10px;font-weight:650;letter-spacing:.025em;color:#bcc0cf;background:#ffffff0d;padding:3px 5px;border-radius:4px}
.mx4-scroll [data-from=api]:not([aria-pressed=true]) small{color:#8be1ba;background:#19533f66}
.mx4-scroll [aria-pressed=true] small{color:white;background:#0002}
.mx4-scroll button{max-width:100%;overflow:hidden}
.mx4-scroll button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx4-scroll button small{flex-shrink:0;max-width:50%;overflow:hidden;text-overflow:ellipsis}
.mx4-scroll button.mx4-classic{color:#b8bac4}
.mx4 button.mx4-next{margin-left:-10px}
.mx4-screen .mx4-pulse{color:#dedde5}
@media(max-width:1150px){.mx4-next span{display:none}.mx4 button.mx4-next{width:42px;padding:0}}
@media(max-width:650px),(max-height:460px){
 .mx4 button.mx4-next{width:40px;padding:0;margin-left:-5px}
 .mx4 button.mx4-play{min-height:48px;font-size:15px;padding:0 18px}
 .mx4-intro h1{font-size:clamp(25px,8vw,38px)}
}
@media(max-height:430px){.mx4-intro{gap:10px}.mx4-eyebrow{display:none}.mx4 button.mx4-play{min-height:39px}.mx4-intro h1{font-size:24px;-webkit-line-clamp:2}}
`;

const { build, loadEnv } = await import('vite');
const env = loadEnv('production', root, 'VITE_');
// Cho phép cấu hình API riêng sau này. Không ghép "undefined" vào đường dẫn khi thiếu biến.
for (const k of ['VITE_MAIN_API','VITE_PROXIES_EMBED_API','VITE_WATCHPARTY_API']) {
  process.env[k] = (env[k] || '').trim().replace(/\/+$/, '');
}
// Ngăn Pages trả index.html cho API chưa cài. Ưu tiên API do chủ trang tự viết.
const missing = 'functions/api/[[path]].js';
const generated = existsSync(missing) && readFileSync(missing,'utf8').startsWith(mark);
if (!process.env.VITE_MAIN_API && (!existsSync(missing) || generated)) {
  writeFileSync(missing, mark + 'export ' + function onRequest({request}) {
    const {pathname} = new URL(request.url);
    const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
    if (request.method === 'GET' && /^\/api\/links\/(movie|tv)\/\d+\/?$/.test(pathname)) {
      const data = pathname.startsWith('/api/links/movie/') ? {links:[]} : [];
      return Response.json({success:true,data},{headers});
    }
    return Response.json({error:'Endpoint not configured'},{status:404,headers});
  }.toString() + '\n');
} else if (process.env.VITE_MAIN_API && generated) unlinkSync(missing);

if (process.argv.includes('--functions-only')) process.exit(0);
const demoFolder = 'movix-test-' + createHash('sha256').update(testClip()).digest('hex').slice(0,12);
const moduleId = resolve('__movix_pages_v4.tsx').replaceAll('\\','/');
const base = resolve('src').replaceAll('\\', '/') + '/';
const api = 'https://api.themoviedb.org/3';
const changed = new Set(), hooked = new Set();
console.log('Movix V4 · Cloudflare Pages · ' + site.origin);
await build({
  plugins: [{
    name: 'movix-pages-servers',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'virtual:movix-pages-servers') return moduleId;
    },
    load(id) {
      if (id !== moduleId) return null;
      return 'const config: Config = ' + JSON.stringify(clientConfig) + ';\n' +
        'const demoBase = ' + JSON.stringify('/assets/' + demoFolder + '/') + ';\n' +
        'const styles = ' + JSON.stringify(styles) + ';\n' + player;
    },
    transform(code, id) {
      const file = id.split('?')[0].replaceAll('\\', '/');
      if (!file.startsWith(base) || !/\.[jt]sx?$/.test(file)) return null;
      let output = code;
      if (output.includes(api)) {
        output = output.replaceAll(api, '/api/tmdb/3');
        changed.add(file);
      }
      const kind = file === base + 'pages/Watch/WatchMovie.tsx' ? 'movie' :
        file === base + 'pages/Watch/WatchTv.tsx' ? 'tv' : '';
      if (kind) {
        const component = kind === 'movie' ? 'WatchMovieRoute' : 'WatchTv';
        const target = 'export default ' + component + ';';
        if (!output.includes(target)) throw new Error('Phiên bản Movix khác dự kiến ở ' + file);
        output = "import {withServers} from 'virtual:movix-pages-servers';\n" +
          output.replace(target, 'export default withServers(' + component + ', "' + kind + '");');
        hooked.add(kind);
      }
      return output === code ? null : {code:output, map:null};
    }
  }]
});
if (hooked.size !== 2) throw new Error('Không tích hợp được cả hai trang xem phim.');
if (config.demo) writeTestMedia();
if (!changed.has(base + 'pages/Home.tsx') || !changed.has(base + 'context/SearchContext.tsx')) {
  throw new Error('Nguồn Movix đã thay đổi. Cần kiểm tra lại đường dẫn danh mục.');
}
if (!existsSync('dist/index.html') || !existsSync('dist/sw.js')) throw new Error('Thiếu tệp giao diện trong dist.');
// Pages tự xử lý các đường dẫn React. Bỏ quy tắc cũ trỏ đến trang __shell.html còn thiếu.
if (existsSync('dist/_redirects') && !existsSync('dist/__shell.html') &&
    readFileSync('dist/_redirects', 'utf8').includes('/__shell.html')) unlinkSync('dist/_redirects');
console.log('Movix · build hoàn tất · ' + changed.size + ' tệp chuyển truy vấn danh mục qua Pages Functions.');



// MP4 kiểm tra 12 giây, nén gzip và mã hóa base64.
function testClip(){ return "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"; }
