const MARKETPLACE = "www.amazon.co.jp";
const TOKEN_URL = "https://api.amazon.co.jp/auth/o2/token";
const API_BASE = "https://creatorsapi.amazon";
const FEED_KEY = "creatorsapi:deal-feed:v2";
const ANNOUNCEMENT_KEY = "amazon:official-announcements:v1";
const FEED_TTL_SECONDS = 3600;
const NOTIFICATION_TTL_SECONDS = 86400;
const ANNOUNCEMENT_TTL_SECONDS = 60 * 60 * 24 * 90;
const OFFICIAL_RSS = "https://www.aboutamazon.jp/rss/feed.rss";
const SEARCHES = [
  "ゲーミングマウス", "ゲーミングキーボード", "ゲーミングヘッドセット", "ゲーミングモニター",
  "グラフィックボード RTX", "グラフィックボード Radeon", "CPU Ryzen", "CPU Intel Core",
  "NVMe SSD", "SATA SSD", "DDR5 メモリ", "DDR4 メモリ", "PCケース 電源ユニット",
  "Wi-Fi ルーター", "Webカメラ マイク", "イヤホン ヘッドホン"
];
const RESOURCES = [
  "itemInfo.title", "offersV2.listings.price", "offersV2.listings.savingBasis",
  "offersV2.listings.savings", "offersV2.listings.dealDetails",
  "offersV2.listings.type", "offersV2.listings.merchantInfo"
];
const SALE_TERMS = /セール|ブラックフライデー|プライムデー|プライム感謝祭|初売り|スマイルSALE|タイムセール|ポイントDEAL祭り|ポイントDeal祭り/i;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function decodeXml(value = "") {
  return String(value).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}
function xmlTag(block, name) {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i");
  return decodeXml(block.match(re)?.[1] || "");
}
function plainText(value = "") {
  return decodeXml(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 500);
}
function classifyAnnouncement(title, summary) {
  const text = `${title} ${summary}`;
  if (/ブラックフライデー/i.test(text)) return "ブラックフライデー";
  if (/プライムデー/i.test(text)) return "プライムデー";
  if (/プライム感謝祭/i.test(text)) return "プライム感謝祭";
  if (/初売り/i.test(text)) return "初売り";
  if (/スマイルSALE/i.test(text)) return "スマイルSALE";
  if (/タイムセール/i.test(text)) return "タイムセール";
  if (/ポイント.?DEAL祭り/i.test(text)) return "ポイントDEAL祭り";
  return "Amazonセール関連";
}
function parseOfficialRss(xml, now = Math.floor(Date.now() / 1000)) {
  const blocks = [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(x => x[1]);
  const results = [];
  for (const block of blocks) {
    const title = plainText(xmlTag(block, "title"));
    const link = xmlTag(block, "link");
    const summary = plainText(xmlTag(block, "description"));
    const published = Date.parse(xmlTag(block, "pubDate"));
    if (!title || !SALE_TERMS.test(`${title} ${summary}`)) continue;
    let url;
    try { url = new URL(link); } catch { continue; }
    if (url.protocol !== "https:" || url.hostname !== "www.aboutamazon.jp") continue;
    const guid = xmlTag(block, "guid") || link;
    results.push({
      id: guid.slice(0, 500), title, url: url.href,
      summary: summary || "Amazon公式ニュースに掲載されたセール関連情報です。詳細は公式記事で確認してください。",
      category: classifyAnnouncement(title, summary),
      publishedAt: Number.isFinite(published) ? Math.floor(published / 1000) : null,
      observedAt: now, source: "Amazon公式ニュース"
    });
  }
  return results;
}
function getTitle(item) { return item?.itemInfo?.title?.displayValue || "商品名を取得できません"; }
function getMoney(money) {
  if (!money) return null;
  const amount = Number(money.amount);
  return { amount: Number.isFinite(amount) ? amount : null, display: money.displayAmount || null, currency: money.currency || "JPY" };
}
function normalizeItem(item, observedAt) {
  const listings = item?.offersV2?.listings || [];
  const listing = listings.find(x => x?.dealDetails);
  if (!listing || !item?.asin) return null;
  const price = getMoney(listing.price?.money);
  const basis = getMoney(listing.price?.savingBasis?.money || listing.savingBasis?.money);
  const pct = Number(listing.price?.savings?.percentage ?? listing.savings?.percentage);
  return {
    asin: item.asin, title: getTitle(item),
    url: item.detailPageURL || `https://www.amazon.co.jp/dp/${encodeURIComponent(item.asin)}`,
    price: price?.display || null, basisPrice: basis?.display || null,
    savingsPercent: Number.isFinite(pct) ? pct : null,
    dealType: listing.type || listing.dealDetails?.badge || "セール",
    dealStart: listing.dealDetails?.startTime || null,
    dealEnd: listing.dealDetails?.endTime || null,
    accessType: listing.dealDetails?.accessType || null,
    observedAt
  };
}
function notificationIsNew(row, now) { return !row || now - Number(row.detected_at) >= NOTIFICATION_TTL_SECONDS; }
function shouldNotifyDeal(isInitialScan, wasKnown) { return !isInitialScan && !wasKnown; }
async function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function getAccessToken(env) {
  const cached = await env.CACHE.get("creatorsapi:access-token");
  if (cached) return cached;
  if (!env.CREATORS_CLIENT_ID || !env.CREATORS_CLIENT_SECRET) throw new Error("Creators API認証情報が未設定です。");
  const res = await fetch(TOKEN_URL, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ grant_type: "client_credentials", client_id: env.CREATORS_CLIENT_ID, client_secret: env.CREATORS_CLIENT_SECRET, scope: "creatorsapi::default" })
  });
  if (!res.ok) throw new Error(`Amazon認証エラー: HTTP ${res.status}`);
  const data = await res.json();
  if (!data.access_token) throw new Error("アクセストークンを取得できませんでした。");
  await env.CACHE.put("creatorsapi:access-token", data.access_token, { expirationTtl: 3300 });
  return data.access_token;
}
async function searchItems(env, token, keywords) {
  const res = await fetch(`${API_BASE}/catalog/v1/searchItems`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-marketplace": MARKETPLACE },
    body: JSON.stringify({ partnerTag: env.PARTNER_TAG, marketplace: MARKETPLACE, keywords, itemCount: 10, resources: RESOURCES })
  });
  if (!res.ok) throw new Error(`Creators API検索エラー: HTTP ${res.status}`);
  const data = await res.json();
  if (data.errors?.length) throw new Error("Creators APIが検索エラーを返しました。");
  return data.itemsResult?.items || [];
}
async function scanOfficialAnnouncements(env, now) {
  const response = await fetch(OFFICIAL_RSS, { headers: { "user-agent": "AmazonSaleHub/3.0 (+personal sale tracker)" }, cf: { cacheTtl: 300 } });
  if (!response.ok) throw new Error(`Amazon公式RSS取得エラー: HTTP ${response.status}`);
  const announcements = parseOfficialRss(await response.text(), now);
  const state = await env.DB.prepare("SELECT state_value FROM scan_state WHERE state_key = 'announcements_initialized'").first();
  const initial = !state;
  for (const item of announcements) {
    const old = await env.DB.prepare("SELECT id FROM official_announcements WHERE id = ?").bind(item.id).first();
    await env.DB.prepare(`INSERT INTO official_announcements (id, title, url, summary, category, published_at, observed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, summary=excluded.summary, category=excluded.category, published_at=excluded.published_at, observed_at=excluded.observed_at`)
      .bind(item.id, item.title, item.url, item.summary, item.category, item.publishedAt, item.observedAt).run();
    if (!initial && !old) {
      await env.DB.prepare("INSERT OR IGNORE INTO notified_announcements (id, detected_at) VALUES (?, ?)").bind(item.id, now).run();
    }
  }
  if (initial) await env.DB.prepare("INSERT OR REPLACE INTO scan_state (state_key, state_value) VALUES ('announcements_initialized', '1')").run();
  await env.DB.prepare("DELETE FROM official_announcements WHERE observed_at < ?").bind(now - ANNOUNCEMENT_TTL_SECONDS).run();
  await env.DB.prepare("DELETE FROM notified_announcements WHERE detected_at < ?").bind(now - NOTIFICATION_TTL_SECONDS).run();
  await env.CACHE.put(ANNOUNCEMENT_KEY, JSON.stringify({ observedAt: now, count: announcements.length }), { expirationTtl: FEED_TTL_SECONDS });
  return { count: announcements.length, initial };
}
async function runScheduledScan(env) {
  const now = Math.floor(Date.now() / 1000);
  const errors = [];
  let checked = 0, dealsCount = 0, announcementResult = null;
  // Official announcement monitoring is independent of Creators API credentials.
  try { announcementResult = await scanOfficialAnnouncements(env, now); }
  catch (e) { errors.push(String(e?.message || e)); }
  try {
    if (!env.PARTNER_TAG) throw new Error("PARTNER_TAGが未設定です。");
    const token = await getAccessToken(env);
    const found = new Map();
    for (let i = 0; i < SEARCHES.length; i++) {
      try {
        for (const item of await searchItems(env, token, SEARCHES[i])) {
          const normalized = normalizeItem(item, now);
          if (normalized) found.set(normalized.asin, normalized);
        }
      } catch (e) { errors.push(String(e?.message || e)); }
      if (i < SEARCHES.length - 1) await sleep(1100);
    }
    const deals = [...found.values()];
    const state = await env.DB.prepare("SELECT state_value FROM scan_state WHERE state_key = 'initialized'").first();
    const isInitialScan = !state;
    for (const deal of deals) {
      const old = await env.DB.prepare("SELECT asin FROM known_deals WHERE asin = ?").bind(deal.asin).first();
      if (shouldNotifyDeal(isInitialScan, Boolean(old))) {
        await env.DB.prepare("INSERT INTO notified_deals (asin, detected_at) VALUES (?, ?) ON CONFLICT(asin) DO UPDATE SET detected_at = excluded.detected_at").bind(deal.asin, now).run();
      }
      await env.DB.prepare("INSERT OR IGNORE INTO known_deals (asin) VALUES (?)").bind(deal.asin).run();
    }
    if (isInitialScan) await env.DB.prepare("INSERT OR REPLACE INTO scan_state (state_key, state_value) VALUES ('initialized', '1')").run();
    await env.CACHE.put(FEED_KEY, JSON.stringify({ observedAt: now, deals, partialErrors: errors, searchesChecked: SEARCHES.length }), { expirationTtl: FEED_TTL_SECONDS });
    await env.DB.prepare("DELETE FROM notified_deals WHERE detected_at < ?").bind(now - NOTIFICATION_TTL_SECONDS).run();
    checked = SEARCHES.length; dealsCount = deals.length;
  } catch (e) { errors.push(String(e?.message || e)); }
  return { checked, deals: dealsCount, announcements: announcementResult?.count ?? null, errors };
}
async function getFeed(env) {
  const cached = await env.CACHE.get(FEED_KEY);
  if (!cached) return json({ ready: false, message: "初回の自動チェック待ちです。", deals: [] });
  try { return json({ ready: true, ...JSON.parse(cached) }); }
  catch { return json({ ready: false, deals: [], message: "データを読み込めませんでした。" }); }
}
async function getAnnouncements(env) {
  const rows = await env.DB.prepare(`SELECT a.id, a.title, a.url, a.summary, a.category, a.published_at AS publishedAt, a.observed_at AS observedAt,
    n.detected_at AS detectedAt FROM official_announcements a LEFT JOIN notified_announcements n ON n.id = a.id
    ORDER BY COALESCE(a.published_at, a.observed_at) DESC LIMIT 100`).all();
  return json({ announcements: rows.results || [] });
}
async function getNotifications(env) {
  const now = Math.floor(Date.now() / 1000);
  const rows = await env.DB.prepare("SELECT asin, detected_at FROM notified_deals WHERE detected_at >= ? ORDER BY detected_at DESC LIMIT 100").bind(now - NOTIFICATION_TTL_SECONDS).all();
  const announcements = await env.DB.prepare("SELECT n.id, n.detected_at, a.url FROM notified_announcements n LEFT JOIN official_announcements a ON a.id = n.id WHERE n.detected_at >= ? ORDER BY n.detected_at DESC LIMIT 100").bind(now - NOTIFICATION_TTL_SECONDS).all();
  return json({
    notifications: (rows.results || []).map(row => ({ type: "deal", id: row.asin, detectedAt: row.detected_at, url: `https://www.amazon.co.jp/dp/${encodeURIComponent(row.asin)}` }))
      .concat((announcements.results || []).map(row => ({ type: "announcement", id: row.id, detectedAt: row.detected_at, url: row.url || "https://www.aboutamazon.jp/news/" })))
      .sort((a, b) => b.detectedAt - a.detectedAt)
  });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/debug-config") {
  return json({
    adminKeyConfigured: Boolean(env.ADMIN_KEY),
    adminKeyLength: env.ADMIN_KEY?.length || 0
  });
}
    if (url.pathname === "/api/health") return json({ ok: true, service: "Amazon Sale Hub", api: "Creators API + Amazon official RSS" });
    if (url.pathname === "/api/feed" && request.method === "GET") return getFeed(env);
    if (url.pathname === "/api/announcements" && request.method === "GET") return getAnnouncements(env);
    if (url.pathname === "/api/notifications" && request.method === "GET") return getNotifications(env);
    if (url.pathname === "/api/admin/scan" && request.method === "POST") {
      if (!env.ADMIN_KEY || request.headers.get("x-admin-key") !== env.ADMIN_KEY) return json({ error: "Unauthorized" }, 401);
      try { return json({ ok: true, ...(await runScheduledScan(env)) }); }
      catch (e) { return json({ ok: false, error: String(e?.message || e) }, 502); }
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(controller, env, ctx) { ctx.waitUntil(runScheduledScan(env)); }
};
export { normalizeItem, notificationIsNew, shouldNotifyDeal, getMoney, parseOfficialRss, classifyAnnouncement };
