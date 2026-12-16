import test from "node:test";
import assert from "node:assert/strict";
import { normalizeItem, notificationIsNew, shouldNotifyDeal, getMoney, parseOfficialRss, classifyAnnouncement } from "../src/worker.js";
test("normalize a deal and ignore a non-deal", () => {
  const item = { asin: "TEST123", detailPageURL: "https://www.amazon.co.jp/dp/TEST123", itemInfo: { title: { displayValue: "Gaming Mouse" } }, offersV2: { listings: [{ price: { money: { amount: 4980, displayAmount: "￥4,980" }, savingBasis: { money: { amount: 5980, displayAmount: "￥5,980" } }, savings: { percentage: 17 } }, dealDetails: { startTime: "2026-12-15T00:00:00Z", endTime: "2026-12-16T00:00:00Z", accessType: "ALL" }, type: "LIGHTNING_DEAL" }] } };
  const got = normalizeItem(item, 12345);
  assert.equal(got.asin, "TEST123"); assert.equal(got.title, "Gaming Mouse"); assert.equal(got.price, "￥4,980"); assert.equal(got.basisPrice, "￥5,980"); assert.equal(got.savingsPercent, 17); assert.equal(got.dealStart, "2026-12-15T00:00:00Z");
  assert.equal(normalizeItem({ asin: "NO", offersV2: { listings: [{}] } }, 1), null);
});
test("notification deduplication uses a 24-hour window", () => {
  const now = 200000; assert.equal(notificationIsNew(null, now), true); assert.equal(notificationIsNew({ detected_at: now - 100 }, now), false); assert.equal(notificationIsNew({ detected_at: now - 86400 }, now), true);
});
test("money parser handles null and normal values", () => {
  assert.equal(getMoney(null), null); assert.deepEqual(getMoney({ amount: 100, displayAmount: "￥100", currency: "JPY" }), { amount: 100, display: "￥100", currency: "JPY" });
});
test("initial scan is a baseline and does not send notifications", () => {
  assert.equal(shouldNotifyDeal(true, false), false); assert.equal(shouldNotifyDeal(false, true), false); assert.equal(shouldNotifyDeal(false, false), true);
});
test("official RSS parser only accepts sale-related items from official domain", () => {
  const xml = `<?xml version="1.0"?><rss><channel>
  <item><title>Amazon 初売り開催のお知らせ</title><link>https://www.aboutamazon.jp/news/retail/new-year</link><guid>https://www.aboutamazon.jp/news/retail/new-year</guid><pubDate>Tue, 15 Dec 2026 01:00:00 GMT</pubDate><description>年始のセール情報</description></item>
  <item><title>新しいデバイスを発表</title><link>https://www.aboutamazon.jp/news/device</link><guid>device</guid><description>新製品</description></item>
  <item><title>非公式ブラックフライデー予想</title><link>https://example.com/rumor</link><guid>rumor</guid><description>噂</description></item>
  </channel></rss>`;
  const items = parseOfficialRss(xml, 123);
  assert.equal(items.length, 1); assert.equal(items[0].category, "初売り"); assert.equal(items[0].publishedAt, Math.floor(Date.parse("Tue, 15 Dec 2026 01:00:00 GMT") / 1000)); assert.equal(items[0].source, "Amazon公式ニュース");
});
test("announcement classification distinguishes major sale types", () => {
  assert.equal(classifyAnnouncement("Amazon プライムデー開催", ""), "プライムデー");
  assert.equal(classifyAnnouncement("Amazon ブラックフライデー", ""), "ブラックフライデー");
});
