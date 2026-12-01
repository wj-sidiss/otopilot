// yayinla.js (istege bagli Upload-Post yayini): sahte fetch ile istek govdesi, kesin red / bilinmiyor ayrimi, programlama,
// panel "yuklendi" kaydi. Aga ve paraya dokunmaz; gercek .env ve uretim/ klasoru kullanilmaz.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "yayinla-"));
process.env.OTOMASYON_URETIM = path.join(tmp, "uretim");
const Y = require("../yayinla.js");
test.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* kilitli */ } });

const SIMDI = Date.parse("2026-12-01T10:00:00Z");
function isKur(ad, ek) {
  const dizin = path.join(process.env.OTOMASYON_URETIM, ad);
  fs.mkdirSync(path.join(dizin, "Videos"), { recursive: true });
  fs.writeFileSync(path.join(dizin, "Videos", ad + ".mp4"), Buffer.from("sahte-video-" + ad));
  fs.writeFileSync(path.join(dizin, "Videos", ad + "-kapak.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  fs.writeFileSync(path.join(dizin, "render-sonuc.json"), JSON.stringify({ video: "Videos/" + ad + ".mp4", sureSn: 42 }));
  fs.writeFileSync(path.join(dizin, "yayin.json"), JSON.stringify(Object.assign({
    surum: 1, is: ad, dil: "tr", baslik: "Ay neden hep aynı yüzünü gösterir?", aciklama: "Özet.\n\n00:00 Giriş\n00:20 Kilitlenme",
    etiketler: ["ay", "gelgit kilidi", "uzay"], hashtagler: ["#Ay", "#Uzay"],
    atiflar: [{ atifMetni: "Moon — NASA/JPL, CC BY 4.0, https://example.org/moon" }],
    kapak: "Videos/" + ad + "-kapak.jpg", uyum: { sentetikSes: true, sentetikGorsel: false } }, ek || {})));
  return Y.paketOku(ad);
}

const yanit = (govde, durum = 200) => ({ ok: durum >= 200 && durum < 300, status: durum,
  text: async () => (typeof govde === "string" ? govde : JSON.stringify(govde)) });

// opts.post: POST yaniti (ya da firlatilacak hata); opts.durum: status yanitlari sirasi (son eleman tekrar eder)
function sahte(opts = {}) {
  const cagri = [];
  let n = 0;
  const f = async (url, o = {}) => {
    cagri.push({ url, o });
    if (o.method === "POST") { if (opts.post instanceof Error) throw opts.post; return opts.post || yanit({ success: true, request_id: "x", total_platforms: 1 }); }
    const liste = opts.durum || [yanit({ status: "completed", results: [] })];
    const r = liste[Math.min(n++, liste.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  };
  f.cagri = cagri;
  f.postlar = () => cagri.filter(c => c.o.method === "POST");
  f.durumlar = () => cagri.filter(c => /\/uploadposts\/status\?/.test(c.url));
  return f;
}
const bag = (f, ek) => Object.assign({ fetch: f, anahtar: "GIZLI-ANAHTAR", kullanici: "kanalim", bekle: async () => {}, yoklamaMs: 1, maksSn: 60, simdi: () => SIMDI }, ek || {});

test("platformlariCoz: kisaltmalar, tekrar, bilinmeyen ve bos platform", () => {
  assert.deepEqual(Y.platformlariCoz("yt,TikTok,ig,youtube"), ["youtube", "tiktok", "instagram"]);
  assert.throws(() => Y.platformlariCoz("youtube,myspace"), /Bilinmeyen platform: myspace/);
  assert.throws(() => Y.platformlariCoz(undefined), /Platform seçilmedi/);
  assert.throws(() => Y.platformlariCoz("constructor"), /Bilinmeyen platform/);
});

test("anahtar ya da profil yoksa acik hata (cikis 2) ve HICBIR istek atilmaz", async () => {
  const p = isKur("a0"), f = sahte();
  await assert.rejects(Y.yayinla(p, { platformlar: ["youtube"] }, bag(f, { anahtar: "" })), e => e.kod === "anahtar_yok" && e.cikis === 2 && /UPLOAD_POST_KEY/.test(e.message));
  await assert.rejects(Y.yayinla(p, { platformlar: ["youtube"] }, bag(f, { kullanici: "" })), /UPLOAD_POST_USER/);
  assert.equal(f.cagri.length, 0);
});

test("istek govdesi: Apikey basligi, Idempotency-Key = request_id, platform[], baslik/aciklama/etiket, atifli kisa metin, YZ etiketi, kapak", async () => {
  const p = isKur("a1");
  const f = sahte({ durum: [yanit({ status: "in_progress", results: [] }), yanit({ status: "completed", results: [
    { platform: "youtube", success: true, post_url: "https://www.youtube.com/watch?v=abcdefghijk" },
    { platform: "tiktok", success: true, post_url: "https://www.tiktok.com/@kanalim/video/1" }] })] });
  const { kayit } = await Y.yayinla(p, { platformlar: ["youtube", "tiktok"] }, bag(f));
  assert.equal(f.postlar().length, 1);
  const { url, o } = f.postlar()[0], g = o.body;
  assert.equal(url, Y.API + "/upload");
  assert.equal(o.headers.Authorization, "Apikey GIZLI-ANAHTAR");
  assert.ok(!/Bearer/.test(JSON.stringify(o.headers)));
  assert.match(o.headers["Idempotency-Key"], /^otopilot-[0-9a-f]{40}$/);
  assert.equal(g.get("request_id"), o.headers["Idempotency-Key"]);
  assert.equal(g.get("user"), "kanalim");
  assert.deepEqual(g.getAll("platform[]"), ["youtube", "tiktok"]);
  assert.equal(g.get("title"), "Ay neden hep aynı yüzünü gösterir?");
  assert.match(g.get("description"), /00:20 Kilitlenme/);
  assert.deepEqual(g.getAll("tags[]"), ["ay", "gelgit kilidi", "uzay"]);
  assert.match(g.get("tiktok_title"), /NASA\/JPL, CC BY 4\.0/);                      // atif kisa metinden dusmez
  assert.match(g.get("tiktok_title"), /#Ay #Uzay$/);
  assert.equal(g.get("instagram_title"), null);
  assert.equal(g.get("is_ai_generated"), "true");
  assert.equal(g.get("async_upload"), "true");
  assert.equal(g.get("scheduled_date"), null);
  assert.equal(g.get("privacyStatus"), null);
  assert.equal(g.get("video").size, fs.statSync(p.video).size);
  assert.equal(g.get("thumbnail").size, 4);
  for (const [, v] of g.entries()) assert.ok(typeof v !== "string" || !v.includes("GIZLI-ANAHTAR"), "anahtar govdeye girmez");
  // durum ayni kimlikle soruldu
  assert.ok(f.durumlar().every(c => c.url.endsWith("request_id=" + o.headers["Idempotency-Key"])));
  assert.equal(kayit.durum, "yuklendi");
  assert.equal(kayit.sonuclar.youtube.url, "https://www.youtube.com/watch?v=abcdefghijk");
});

test("ayni girdi = ayni request_id (cift paylasim olmaz); --yeniden yeni kimlik; YZ etiketi kapatilabilir", async () => {
  const p = isKur("a2");
  const f1 = sahte(), f2 = sahte(), f3 = sahte(), f4 = sahte();
  await Y.yayinla(p, { platformlar: ["youtube"] }, bag(f1));
  await Y.yayinla(p, { platformlar: ["youtube"] }, bag(f2));
  await Y.yayinla(p, { platformlar: ["youtube"] }, bag(f3, { yeniden: true }));
  await Y.yayinla(p, { platformlar: ["youtube"], yzEtiketi: false }, bag(f4));
  const kimlik = f => f.postlar()[0].o.headers["Idempotency-Key"];
  assert.equal(kimlik(f1), kimlik(f2));
  assert.notEqual(kimlik(f1), kimlik(f3));
  assert.equal(f4.postlar()[0].o.body.get("is_ai_generated"), null);
});

test("400/401/403/422 kesin red: tek POST, durum sorulmaz, sunucu mesaji gosterilir; 429 sinir mesaji", async () => {
  const p = isKur("a3");
  for (const kod of [400, 401, 403, 422]) {
    const f = sahte({ post: yanit({ success: false, message: "Sunucu mesajı " + kod }, kod) });
    await assert.rejects(Y.yayinla(p, { platformlar: ["youtube"] }, bag(f)), e => new RegExp("HTTP " + kod + ".*Sunucu mesajı " + kod).test(e.message));
    assert.equal(f.cagri.length, 1, kod + ": yalniz POST");
  }
  const f = sahte({ post: yanit({ success: false, message: "Monthly upload limit reached (10/10)" }, 429) });
  await assert.rejects(Y.yayinla(p, { platformlar: ["youtube"] }, bag(f)), e => e.kod === "limit" && /Monthly upload limit reached/.test(e.message));
  assert.equal(f.cagri.length, 1);
});

test("5xx ya da okunamayan 2xx: yeniden GONDERILMEZ, ayni request_id ile durum sorulur ve sonuc alinir", async () => {
  const p = isKur("a4");
  for (const post of [yanit({ error: "Internal" }, 502), yanit("<html>gateway</html>", 200)]) {
    const f = sahte({ post, durum: [yanit({ status: "not_found" }, 404), yanit({ status: "completed", results: [{ platform: "youtube", success: true, post_url: "https://youtu.be/abcdefghijk" }] })] });
    const { kayit } = await Y.yayinla(p, { platformlar: ["youtube"] }, bag(f));
    assert.equal(f.postlar().length, 1);
    assert.ok(f.durumlar()[0].url.endsWith("request_id=" + f.postlar()[0].o.headers["Idempotency-Key"]));
    assert.equal(kayit.durum, "yuklendi");
  }
});

test("ag kopmasi ve durum da bilinmiyor: 'bilinmiyor' doner, tek POST; komut satiri yeniden gondermemeyi soyler", async () => {
  const p = isKur("a5");
  const f = sahte({ post: Object.assign(new Error("fetch failed"), { code: "ECONNRESET" }), durum: [yanit({ status: "not_found" }, 404)] });
  const { kayit } = await Y.yayinla(p, { platformlar: ["tiktok"] }, bag(f));
  assert.equal(kayit.durum, "bilinmiyor");
  assert.equal(f.postlar().length, 1);
  assert.equal(f.durumlar().length, 3);
  const f2 = sahte({ post: new Error("fetch failed"), durum: [new Error("socket hang up")] });
  assert.equal((await Y.yayinla(p, { platformlar: ["tiktok"] }, bag(f2))).kayit.durum, "bilinmiyor");
  assert.equal(f2.postlar().length, 1);
});

test("tarihsiz yuklemede gelen job_id 'planli' sayilmaz: request_id ile durum beklenir", async () => {
  const p = isKur("a10");
  const f = sahte({ post: yanit({ success: true, request_id: "x", job_id: "job_async_1", total_platforms: 1 }),
    durum: [yanit({ status: "processing", results: [] }), yanit({ status: "completed", results: [{ platform: "tiktok", success: true, post_url: "https://www.tiktok.com/@k/video/2" }] })] });
  const { kayit } = await Y.yayinla(p, { platformlar: ["tiktok"] }, bag(f));
  assert.equal(kayit.durum, "yuklendi");
  assert.equal(kayit.job_id, null);
  assert.equal(f.durumlar().length, 2);
  assert.ok(f.durumlar().every(c => /request_id=otopilot-/.test(c.url) && !/job_id=/.test(c.url)));
});

test("tarihsiz yukleme: request_id 'not_found' derse job_id ile sorulur; job_id yoksa 'bilinmiyor' (tek POST)", async () => {
  const p = isKur("a11");
  const tamam = yanit({ status: "completed", results: [{ platform: "youtube", success: true, post_url: "https://youtu.be/abcdefghijk" }] });
  const f = sahte({ post: yanit({ success: true, request_id: "x", job_id: "job_async_2" }) });
  const asil = f;
  const g = async (url, o = {}) => (/job_id=job_async_2$/.test(url) ? (asil.cagri.push({ url, o }), tamam) : /request_id=/.test(url) ? (asil.cagri.push({ url, o }), yanit({ status: "not_found" }, 404)) : asil(url, o));
  const { kayit } = await Y.yayinla(p, { platformlar: ["youtube"] }, bag(g));
  assert.equal(kayit.durum, "yuklendi"); assert.equal(kayit.job_id, null); assert.equal(kayit.yukleme_job_id, "job_async_2");
  assert.deepEqual(f.durumlar().map(c => c.url.split("?")[1]), ["request_id=" + f.postlar()[0].o.headers["Idempotency-Key"], "job_id=job_async_2"]);
  // POST okunamadi + iki sorgu da yok -> bilinmiyor, yeniden gonderilmez
  const f2 = sahte({ post: yanit("<html>502</html>", 502), durum: [yanit({ status: "not_found" }, 404)] });
  assert.equal((await Y.yayinla(p, { platformlar: ["youtube"] }, bag(f2))).kayit.durum, "bilinmiyor");
  assert.equal(f2.postlar().length, 1);
});

test("kismen basari ve bagli olmayan hesap (skipped) platform bazinda raporlanir", async () => {
  const p = isKur("a6");
  const f = sahte({ durum: [yanit({ status: "completed", results: [
    { platform: "youtube", success: true, post_url: "https://youtu.be/abcdefghijk" },
    { platform: "instagram", success: false, skipped: true, skip_reason: "profile_platform_not_configured" }] })] });
  const { kayit } = await Y.yayinla(p, { platformlar: ["youtube", "instagram"] }, bag(f));
  assert.equal(kayit.durum, "kismen");
  assert.match(kayit.sonuclar.instagram.hata, /hesap bağlı değil/);
});

test("programlama: scheduled_date + saat dilimi, 202 job_id -> planli; gecmis tarih ve 365 gun sonrasi reddedilir", async () => {
  const p = isKur("a7");
  const f = sahte({ post: yanit({ success: true, job_id: "job_1", scheduled_date: "2026-12-24T15:00:00Z" }, 202) });
  const { kayit } = await Y.yayinla(p, { platformlar: ["youtube", "instagram"], tarih: "2026-12-24 18:00", saatDilimi: "Europe/Istanbul" }, bag(f));
  const g = f.postlar()[0].o.body;
  assert.equal(g.get("scheduled_date"), "2026-12-24T18:00:00");
  assert.equal(g.get("timezone"), "Europe/Istanbul");
  assert.equal(kayit.durum, "planli"); assert.equal(kayit.job_id, "job_1");
  assert.equal(f.durumlar().length, 0);
  assert.equal(Y.tarihCoz("2026-12-24T18:00", "Europe/Istanbul", SIMDI).epoch, Date.parse("2026-12-24T15:00:00Z"));
  assert.deepEqual(Y.tarihCoz("2026-12-24T15:00Z", null, SIMDI).saatDilimi, null);
  assert.throws(() => Y.tarihCoz("2026-11-30T18:00", "Europe/Istanbul", SIMDI), /geçmişte/);
  assert.throws(() => Y.tarihCoz("2028-01-01T00:00Z", null, SIMDI), /365 gün/);
  assert.throws(() => Y.tarihCoz("yarın", null, SIMDI), /biçimi/);
  assert.throws(() => Y.tarihCoz("2026-12-24T18:00", "Mars/Olympus", SIMDI), /saat dilimi/);
});

test("gizlilik: YouTube privacyStatus, TikTok SELF_ONLY; Instagram'da gizli ve TikTok'ta liste disi reddedilir", () => {
  const p = isKur("a8");
  const ist = Y.istekKur(p, { platformlar: ["youtube", "tiktok"], gizlilik: "private", kullanici: "k", simdi: SIMDI });
  const alan = Object.fromEntries(ist.alanlar.filter(a => !a[0].endsWith("[]")));
  assert.equal(alan.privacyStatus, "private"); assert.equal(alan.privacy_level, "SELF_ONLY");
  assert.throws(() => Y.istekKur(p, { platformlar: ["instagram"], gizlilik: "private", kullanici: "k", simdi: SIMDI }), /Instagram/);
  assert.throws(() => Y.istekKur(p, { platformlar: ["tiktok"], gizlilik: "unlisted", kullanici: "k", simdi: SIMDI }), /TikTok/);
});

test("kisa metin: atif sigmazsa once hashtag duser, yine sigmazsa acik hata (atif kesilmez)", () => {
  const uzun = { baslik: "B", hashtagler: ["#" + "x".repeat(100)], atiflar: [{ atifMetni: "a".repeat(2150) }] };
  assert.ok(!Y.kisaMetin(uzun).includes("#x"));
  assert.throws(() => Y.kisaMetin(Object.assign({}, uzun, { atiflar: [{ atifMetni: "a".repeat(2300) }] })), /sığmıyor/);
});

test("durumIsaretle: basarili platformlar yayin-durum.json'a 'yuklendi' + adres, programlananlar 'planli'", () => {
  isKur("a9");
  Y.durumIsaretle("a9", { durum: "kismen", platformlar: ["youtube", "tiktok"], sonuclar: {
    youtube: { basarili: true, url: "https://www.youtube.com/watch?v=abcdefghijk" }, tiktok: { basarili: false, hata: "x" } } });
  const d = JSON.parse(fs.readFileSync(path.join(process.env.OTOMASYON_URETIM, "a9", "yayin-durum.json"), "utf8"));
  assert.equal(d.platformlar.youtube.durum, "yuklendi"); assert.equal(d.platformlar.youtube.videoId, "abcdefghijk");
  assert.equal(d.platformlar.tiktok, undefined);
  Y.durumIsaretle("a9", { durum: "planli", platformlar: ["instagram"], sonuclar: {} });
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.OTOMASYON_URETIM, "a9", "yayin-durum.json"), "utf8")).platformlar.instagram.durum, "planli");
});

test("paketOku: yayin.json ya da video yoksa ne yapilacagini soyler", () => {
  const dizin = path.join(process.env.OTOMASYON_URETIM, "b1");
  fs.mkdirSync(dizin, { recursive: true });
  assert.throws(() => Y.paketOku("b1"), e => /yayin\.json/.test(e.message) && /yayin-paketi\.js b1/.test(e.cozum));
  fs.writeFileSync(path.join(dizin, "yayin.json"), JSON.stringify({ baslik: "x" }));
  assert.throws(() => Y.paketOku("b1"), e => /video/.test(e.message) && /video-yap\.js b1/.test(e.cozum));
  assert.throws(() => Y.paketOku("yok-boyle-is"), /İş bulunamadı/);
});
