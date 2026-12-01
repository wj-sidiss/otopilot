// YAYINLA (istege bagli) — hazir yayin paketini Upload-Post ile YouTube / TikTok / Instagram'a gonderir.
// Otomatik yukleme hala YOK: bu betigi yalniz kullanici calistirir. video-yap.js, panel kuyrugu ve toplu-uret* onu CAGIRMAZ.
// Google OAuth kimligi ve API denetimi gerekmez: kullanici hesaplarini upload-post.com'da bir kez baglar, depo yalniz
// kullanicinin kendi anahtarini kullanir. Anahtar yoksa hicbir sey degismez.
//   .env:  UPLOAD_POST_KEY=...   UPLOAD_POST_USER=<profil adi>     (ya da panel > Kaynaklar)
// Kullanim:
//   node yayinla.js <is> --platform youtube,tiktok,instagram --dry-run    neyin gonderilecegini gosterir, HICBIR sey gondermez
//   node yayinla.js <is> --platform youtube [--tarih 2026-12-24T18:00] [--saat-dilimi Europe/Istanbul]
//                        [--gizlilik public|unlisted|private] [--yz-etiketi hayir] [--yeniden]
//   node yayinla.js <is> --durum                                         son gonderimin durumunu sorar (yeniden gondermez)
// Okur: yayin.json (baslik, aciklama, etiketler, hashtagler, atiflar, uyum), render-sonuc.json (video), kapak.
// Yazar: yayinla-sonuc.json (request_id / job_id ve sonuc) ve basarili platformlar icin yayin-durum.json ("yuklendi" + adres,
// programlandiysa "planli"; panel bunu zaten gosterir).
// Hata kurali: yalniz 400/401/403/422 kesin red. 5xx, ag kopmasi ya da okunamayan yanit "bilinmiyor" demektir: ayni request_id ile
// durum sorulur; yine bilinmiyorsa YENIDEN GONDERILMEZ (cift paylasim olur). 429 planin siniridir, mesaj aynen gosterilir.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ortak = require("./lib/ortak");

const API = "https://api.upload-post.com/api";
const PLATFORMLAR = { youtube: "youtube", yt: "youtube", tiktok: "tiktok", tt: "tiktok", instagram: "instagram", ig: "instagram" };
const KESIN_RED = new Set([400, 401, 403, 422]);
const ALTYAZI_MAKS = 2200;                 // TikTok ve Instagram aciklama siniri
const YT_BASLIK_MAKS = 100, YT_ETIKET_MAKS = 500, YT_KAPAK_MAKS = 2 * 1024 * 1024;
const GIRDI = ortak.CIKIS.GIRDI, SERVIS = ortak.CIKIS.SERVIS;
const hata = (kod, mesaj, cikis, cozum) => new ortak.OrtakHata(kod, mesaj, { cikis, cozum });
const bekle = ms => new Promise(r => setTimeout(r, ms));

function platformlariCoz(deger) {
  const liste = String(deger === true || deger === undefined ? "" : deger).split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!liste.length) throw hata("girdi", "Platform seçilmedi.", GIRDI, "Örnek: --platform youtube,tiktok,instagram");
  const out = [];
  for (const p of liste) {
    if (!Object.prototype.hasOwnProperty.call(PLATFORMLAR, p)) throw hata("girdi", "Bilinmeyen platform: " + p, GIRDI, "youtube, tiktok ya da instagram yaz.");
    if (!out.includes(PLATFORMLAR[p])) out.push(PLATFORMLAR[p]);
  }
  return out;
}

// Bir saat diliminde "duvar saati"nin UTC karsiligi (ms). Intl ile; ek paket yok.
function duvarSaatiEpoch(y, ay, g, s, dk, sn, tz) {
  const tahmin = Date.UTC(y, ay - 1, g, s, dk, sn);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(tahmin)).map(x => [x.type, x.value]));
  const kayma = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - tahmin;
  return tahmin - kayma;
}

// --tarih: "2026-12-24T18:00", "2026-12-24 18:00", saniyeli ya da Z/+03:00 ekli. {deger, saatDilimi|null, epoch}
function tarihCoz(metin, saatDilimi, simdi) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/.exec(String(metin).trim());
  if (!m) throw hata("girdi", "Tarih biçimi anlaşılmadı: " + metin, GIRDI, "Örnek: --tarih 2026-12-24T18:00 (yerel saat) ya da 2026-12-24T15:00Z");
  const [, y, ay, g, s, dk, sn = "00", ek] = m;
  const yerel = y + "-" + ay + "-" + g + "T" + s + ":" + dk + ":" + sn;
  let tz = null, epoch;
  if (ek) epoch = Date.parse(yerel + ek);
  else {
    tz = saatDilimi || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch (e) { throw hata("girdi", "Geçersiz saat dilimi: " + tz, GIRDI, "Örnek: --saat-dilimi Europe/Istanbul"); }
    epoch = duvarSaatiEpoch(+y, +ay, +g, +s, +dk, +sn, tz);
  }
  if (!Number.isFinite(epoch)) throw hata("girdi", "Geçersiz tarih: " + metin, GIRDI);
  if (epoch < simdi + 60 * 1000) throw hata("girdi", "Yayın tarihi geçmişte ya da bir dakikadan yakın: " + metin, GIRDI, "İleri bir tarih ver ya da --tarih olmadan hemen yayınla.");
  if (epoch > simdi + 365 * 86400 * 1000) throw hata("girdi", "Yayın tarihi en çok 365 gün sonrası olabilir.", GIRDI);
  return { deger: ek ? new Date(epoch).toISOString().replace(/\.000Z$/, "Z") : yerel, saatDilimi: tz, epoch };
}

// Isin yayin paketi: yayin.json + video + kapak. Eksikse acik hata.
function paketOku(is) {
  const dizin = ortak.isDizin(is);
  if (!fs.existsSync(dizin)) throw hata("is_yok", "İş bulunamadı: " + is, GIRDI, "İş adını kontrol et ya da panelden yeni iş oluştur.");
  const yayin = ortak.jsonOku(path.join(dizin, "yayin.json"), null);
  if (!yayin || typeof yayin.baslik !== "string") throw hata("paket_yok", "Yayın paketi yok (yayin.json).", GIRDI, "Önce: node yayin-paketi.js " + is);
  const rs = ortak.jsonOku(path.join(dizin, "render-sonuc.json"), null);
  const videoGoreli = rs && typeof rs.video === "string" ? rs.video : "Videos/" + is + ".mp4";
  const video = path.resolve(dizin, videoGoreli);
  const st = ortak.yolIcinde(dizin, video) && fs.existsSync(video) ? fs.statSync(video) : null;
  if (!st || !st.isFile() || !st.size) throw hata("video_yok", "Bitmiş video bulunamadı: " + videoGoreli, GIRDI, "Önce: node video-yap.js " + is);
  let kapak = yayin.kapak ? path.resolve(dizin, String(yayin.kapak)) : null;
  if (kapak && (!ortak.yolIcinde(dizin, kapak) || !fs.existsSync(kapak))) kapak = null;
  return { is, dizin, yayin, video, videoBayt: st.size, kapak };
}

// TikTok / Instagram metni: baslik + atiflar (CC BY / Pexels geregi, kesilmez) + hashtagler. Sigmazsa hata.
function kisaMetin(yayin) {
  const atif = (yayin.atiflar || []).map(a => a && a.atifMetni).filter(Boolean);
  const parcalar = [yayin.baslik.trim()];
  if (atif.length) parcalar.push("Görsel kaynakları / Image credits:\n" + atif.join("\n"));
  const hash = (yayin.hashtagler || []).filter(h => typeof h === "string" && h.length > 1).join(" ");
  if (hash) parcalar.push(hash);
  let metin = parcalar.join("\n\n");
  if (metin.length > ALTYAZI_MAKS && hash) metin = parcalar.slice(0, -1).join("\n\n");          // once hashtagler dusurulur
  if (metin.length > ALTYAZI_MAKS)
    throw hata("girdi", "Atıflar TikTok/Instagram açıklamasına sığmıyor (" + metin.length + " > " + ALTYAZI_MAKS + " karakter).", GIRDI,
      "Atıf isteyen görsellerin bir kısmını değiştir ya da yalnız --platform youtube ile yayınla.");
  return metin;
}

function etiketleriSinirla(etiketler) {
  const out = []; let toplam = 0;
  for (const e of etiketler || []) {
    if (typeof e !== "string" || !e.trim()) continue;
    const ek = e.trim().length + (/\s/.test(e.trim()) ? 2 : 0) + (out.length ? 1 : 0);   // YouTube bosluklu etiketi tirnakla sayar
    if (toplam + ek > YT_ETIKET_MAKS) break;
    out.push(e.trim()); toplam += ek;
  }
  return out;
}

// Gonderilecek alanlar (saf; anahtar ICERMEZ). s: {platformlar, tarih, saatDilimi, gizlilik, yzEtiketi, simdi}
function istekKur(paket, s) {
  const { yayin } = paket, p = s.platformlar, uyarilar = [];
  const gizlilik = s.gizlilik || "public";
  if (!["public", "unlisted", "private"].includes(gizlilik)) throw hata("girdi", "Gizlilik public, unlisted ya da private olmalı.", GIRDI);
  if (gizlilik !== "public" && p.includes("instagram")) throw hata("girdi", "Instagram'da gizli/liste dışı paylaşım yok.", GIRDI, "Instagram'ı çıkar ya da --gizlilik public kullan.");
  if (gizlilik === "unlisted" && p.includes("tiktok")) throw hata("girdi", "TikTok'ta liste dışı (unlisted) paylaşım yok.", GIRDI, "TikTok için --gizlilik private ya da public kullan.");
  const alanlar = [["user", s.kullanici]];
  for (const x of p) alanlar.push(["platform[]", x]);
  let baslik = yayin.baslik.trim();
  if (p.includes("youtube") && baslik.length > YT_BASLIK_MAKS) { uyarilar.push("Başlık YouTube için 100 karaktere kısaltıldı."); baslik = baslik.slice(0, YT_BASLIK_MAKS - 1).trimEnd() + "…"; }
  alanlar.push(["title", baslik]);
  if (p.includes("youtube")) {
    if (yayin.aciklama) alanlar.push(["description", yayin.aciklama]);
    for (const e of etiketleriSinirla(yayin.etiketler)) alanlar.push(["tags[]", e]);
    if (gizlilik !== "public") alanlar.push(["privacyStatus", gizlilik]);
  }
  if (p.includes("tiktok") || p.includes("instagram")) {
    const kisa = kisaMetin(yayin);
    if (p.includes("tiktok")) alanlar.push(["tiktok_title", kisa]);
    if (p.includes("instagram")) alanlar.push(["instagram_title", kisa]);
  }
  if (p.includes("tiktok") && gizlilik === "private") alanlar.push(["privacy_level", "SELF_ONLY"]);
  // Sentetik ses her iste var (render-yayin uyum.sentetikSes); gorsel de yapay olabilir. Etiket varsayilan acik, --yz-etiketi hayir kapatir.
  const u = yayin.uyum || {};
  const yz = s.yzEtiketi !== false && !!(u.sentetikSes || u.sentetikGorsel);
  if (yz) alanlar.push(["is_ai_generated", "true"]);
  let tarih = null;
  if (s.tarih) {
    tarih = tarihCoz(s.tarih, s.saatDilimi, s.simdi);
    alanlar.push(["scheduled_date", tarih.deger]);
    if (tarih.saatDilimi) alanlar.push(["timezone", tarih.saatDilimi]);
  }
  alanlar.push(["async_upload", "true"]);
  const kapak = p.includes("youtube") && paket.kapak ? paket.kapak : null;
  let kapakGonder = null;
  if (kapak) {
    if (fs.statSync(kapak).size <= YT_KAPAK_MAKS) kapakGonder = kapak;
    else uyarilar.push("Kapak 2 MB'tan büyük, YouTube'a gönderilmedi (Studio'dan elle ekle).");
  }
  return { alanlar, kapak: kapakGonder, yz, gizlilik, tarih, uyarilar };
}

async function dosyaOzeti(yol) {
  const h = crypto.createHash("sha256");
  for await (const parca of fs.createReadStream(yol)) h.update(parca);
  return h.digest("hex");
}

// Ayni video + ayni metin + ayni platformlar + ayni tarih = ayni kimlik: yanlislikla iki kez calistirmak cift paylasim yapmaz
// (sunucu Idempotency-Key ile var olan isi dondurur). --yeniden bilerek yeni bir gonderim ister.
async function istekKimligi(paket, alanlar, yeniden) {
  const ozet = crypto.createHash("sha256").update(JSON.stringify({ video: await dosyaOzeti(paket.video), alanlar, yeniden: yeniden ? Date.now() : 0 })).digest("hex");
  return "otopilot-" + ozet.slice(0, 40);
}

async function jsonYanit(r) {
  const metin = await r.text().catch(() => "");
  try { const j = JSON.parse(metin); return j && typeof j === "object" ? j : null; } catch (e) { return null; }
}
const sunucuMesaji = j => (j && (j.message || j.error || j.detail)) ? String(j.message || j.error || j.detail).slice(0, 300) : "";

// Durum yanitindaki platform sonuclari -> {platform: {basarili, url, hata}}
function sonuclariCoz(j) {
  const out = {};
  const liste = Array.isArray(j && j.results) ? j.results
    : j && j.results && typeof j.results === "object" ? Object.entries(j.results).map(([platform, v]) => Object.assign({ platform }, v)) : [];
  for (const r of liste) {
    if (!r || typeof r.platform !== "string") continue;
    const url = typeof r.post_url === "string" ? r.post_url : typeof r.url === "string" ? r.url : null;
    const hataMetni = r.skipped ? "Bu profilde hesap bağlı değil (upload-post.com'da bağla)." : r.success === true ? null : String(r.error_message || r.error || r.message || r.status || "başarısız").slice(0, 300);
    out[r.platform] = { basarili: r.success === true && !r.skipped, url, hata: hataMetni };
  }
  return out;
}

async function durumSor(kimlik, b) {
  const q = kimlik.job_id ? "job_id=" + encodeURIComponent(kimlik.job_id) : "request_id=" + encodeURIComponent(kimlik.request_id);
  try {
    const r = await b.fetch(API + "/uploadposts/status?" + q, { headers: { Authorization: "Apikey " + b.anahtar }, signal: AbortSignal.timeout(30000) });
    const j = await jsonYanit(r);
    if (r.status === 404 || (j && j.status === "not_found")) return { durum: "yok" };
    if (r.status === 401 || r.status === 403) throw hata("anahtar_gecersiz", "Upload-Post anahtarı reddedildi (HTTP " + r.status + ").", SERVIS, "Kaynaklar sekmesinden UPLOAD_POST_KEY'i kontrol et.");
    if (!r.ok || !j) return { durum: "okunamadi" };
    return { durum: String(j.status || ""), j };
  } catch (e) {
    if (e instanceof ortak.OrtakHata) throw e;
    return { durum: "okunamadi" };
  }
}

// Bitene (completed/failed) ya da sure dolana kadar sor. kabulEdildi: sunucu istegi aldigini soyledi mi (yoksa "yok" bilinmiyor demek).
// Once request_id; o "yok" derse ve tarihsiz yukleme bir job_id dondurduyse onunla da sor (bilinmiyor demeden once).
async function durumSorYedekli(kimlik, b) {
  const d = await durumSor({ request_id: kimlik.request_id }, b);
  if (d.durum !== "yok" || !kimlik.yedekJobId) return d;
  const d2 = await durumSor({ job_id: kimlik.yedekJobId }, b);
  return d2.durum === "yok" || d2.durum === "okunamadi" ? d : d2;
}

async function durumBekle(kimlik, b, kabulEdildi) {
  const basla = b.simdi();
  let yokSayisi = 0;
  for (;;) {
    const d = await durumSorYedekli(kimlik, b);
    if (d.durum === "completed" || d.durum === "failed") return d;
    if (d.durum === "yok" && !kabulEdildi && ++yokSayisi >= 3) return { durum: "bilinmiyor" };
    if (d.durum === "okunamadi" && !kabulEdildi && ++yokSayisi >= 3) return { durum: "bilinmiyor" };
    if (b.simdi() - basla > b.maksSn * 1000) return { durum: kabulEdildi ? "suruyor" : "bilinmiyor" };
    await b.bekle(b.yoklamaMs);
  }
}

function sonucDurumu(d, platformlar) {
  const s = sonuclariCoz(d.j);
  const tamam = platformlar.filter(p => s[p] && s[p].basarili);
  const durum = tamam.length === platformlar.length ? "yuklendi" : tamam.length ? "kismen" : "basarisiz";
  return { durum, sonuclar: s };
}

// Gonder + sonucu bekle. Ag cagrilari enjekte edilebilir: b = {fetch, anahtar, kullanici, bekle, yoklamaMs, maksSn, simdi, yeniden}
async function yayinla(paket, s, bag) {
  const b = Object.assign({ fetch, bekle, yoklamaMs: 10000, maksSn: 900, simdi: Date.now }, bag || {});
  if (!b.anahtar) throw hata("anahtar_yok", "UPLOAD_POST_KEY tanımlı değil.", GIRDI, "app.upload-post.com'da API anahtarı al (ücretsiz kademe var), hesaplarını bağla ve Kaynaklar sekmesine ya da .env'e UPLOAD_POST_KEY=... yaz.");
  if (!b.kullanici) throw hata("anahtar_yok", "UPLOAD_POST_USER tanımlı değil.", GIRDI, "upload-post.com'daki profil adını Kaynaklar sekmesine ya da .env'e UPLOAD_POST_USER=... yaz.");
  const istek = istekKur(paket, Object.assign({}, s, { kullanici: b.kullanici, simdi: b.simdi() }));
  const request_id = await istekKimligi(paket, istek.alanlar, b.yeniden);
  const govde = new FormData();
  for (const [ad, deger] of istek.alanlar) govde.append(ad, deger);
  govde.append("request_id", request_id);
  govde.append("video", await fs.openAsBlob(paket.video, { type: "video/mp4" }), path.basename(paket.video));
  if (istek.kapak) govde.append("thumbnail", await fs.openAsBlob(istek.kapak, { type: "image/jpeg" }), path.basename(istek.kapak));

  const kayit = { surum: 1, tarih: new Date(b.simdi()).toISOString(), request_id, job_id: null, yukleme_job_id: null, platformlar: s.platformlar,
    planlananTarih: istek.tarih ? istek.tarih.deger : null, durum: "gonderiliyor", sonuclar: {} };
  let r = null, j = null;
  try {
    r = await b.fetch(API + "/upload", { method: "POST", headers: { Authorization: "Apikey " + b.anahtar, "Idempotency-Key": request_id }, body: govde });
    j = await jsonYanit(r);
  } catch (e) { r = null; }

  if (r && KESIN_RED.has(r.status)) {
    const m = sunucuMesaji(j) || "istek reddedildi";
    throw hata(r.status === 401 || r.status === 403 ? "anahtar_gecersiz" : "reddedildi", "Upload-Post isteği reddetti (HTTP " + r.status + "): " + m, r.status === 401 || r.status === 403 ? SERVIS : GIRDI,
      r.status === 401 || r.status === 403 ? "Kaynaklar sekmesinden UPLOAD_POST_KEY'i kontrol et." : "Mesaja göre düzelt; hiçbir şey yayınlanmadı.");
  }
  if (r && r.status === 429)
    throw hata("limit", "Upload-Post sınırı: " + (sunucuMesaji(j) || "planın yükleme sınırı doldu"), SERVIS, "Hiçbir şey yayınlanmadı. Planını ya da sınırın yenilenme zamanını upload-post.com'da kontrol et.");

  let d;
  // Yalniz tarih istendiyse "planli". Tarihsiz async yukleme de job_id dondurur: o durumda request_id ile beklenir.
  if (istek.tarih && r && r.ok && j && j.job_id) {
    kayit.job_id = String(j.job_id);
    kayit.durum = "planli";
    return { kayit, istek };
  }
  if (r && r.ok && j && j.results && typeof j.results === "object") d = { durum: "completed", j };   // kisa video: esli yanit
  else {                                                                     // 5xx / ag / okunamayan yanit: ayni kimlikle sor
    if (j && j.job_id) kayit.yukleme_job_id = String(j.job_id);
    d = await durumBekle({ request_id, yedekJobId: kayit.yukleme_job_id }, b, !!(r && r.ok && j));
  }
  if (d.durum === "completed" || d.durum === "failed") Object.assign(kayit, sonucDurumu(d, s.platformlar));
  else kayit.durum = d.durum;                                                // suruyor | bilinmiyor
  return { kayit, istek };
}

// Panelin "yuklendi/planli" kaydi (lib/panel-yayin). Yazilamazsa yayin bozulmaz, yalniz uyari.
function durumIsaretle(is, kayit) {
  let yayinIsaretle;
  try { ({ yayinIsaretle } = require("./lib/panel-yayin")); } catch (e) { return; }
  for (const p of kayit.platformlar) {
    try {
      if (kayit.durum === "planli") yayinIsaretle(is, { platform: p, durum: "planli" });
      else if (kayit.sonuclar[p] && kayit.sonuclar[p].basarili) yayinIsaretle(is, { platform: p, durum: "yuklendi", url: kayit.sonuclar[p].url || undefined });
    } catch (e) { ortak.uyari(p + " için yayın durumu yazılamadı: " + e.message); }
  }
}

function sonucuBildir(is, kayit) {
  const satir = [];
  for (const p of kayit.platformlar) {
    const x = kayit.sonuclar[p];
    if (kayit.durum === "planli") satir.push("  " + p + ": planlandı (" + kayit.planlananTarih + ")");
    else if (x) satir.push("  " + p + ": " + (x.basarili ? "yayınlandı " + (x.url || "") : "olmadı: " + x.hata));
  }
  if (satir.length) console.log(satir.join("\n"));
  const kimlik = kayit.job_id ? "job_id " + kayit.job_id : "request_id " + kayit.request_id;
  if (kayit.durum === "bilinmiyor")
    throw hata("bilinmiyor", "Gönderimin sonucu bilinmiyor (" + kimlik + ").", SERVIS,
      "YENİDEN GÖNDERME (çift paylaşım olabilir). Birkaç dakika sonra durumu sor: node yayinla.js " + is + " --durum");
  if (kayit.durum === "suruyor") ortak.uyari("Yükleme sürüyor (" + kimlik + "). Sonra durumu sor: node yayinla.js " + is + " --durum");
  if (kayit.durum === "basarisiz" || kayit.durum === "kismen")
    ortak.uyari("Bazı platformlar yayınlanmadı. Sorunu düzelttikten sonra yalnız onları yeniden göndermek için: node yayinla.js " + is + " --platform <ad> --yeniden");
  ortak.sonuc({ durum: kayit.durum, request_id: kayit.request_id, job_id: kayit.job_id, sonuclar: kayit.sonuclar });
  if (kayit.durum === "basarisiz") throw hata("basarisiz", "Hiçbir platformda yayınlanmadı.", SERVIS);
  if (kayit.durum === "kismen") throw hata("kismen", "Yalnız bazı platformlarda yayınlandı.", ortak.CIKIS.YETERSIZ);
}

function onizleme(paket, istek, s) {
  const satirlar = ["YAYINLA — " + paket.is, "  platformlar : " + s.platformlar.join(", "),
    "  başlık      : " + istek.alanlar.find(a => a[0] === "title")[1],
    "  video       : " + path.relative(paket.dizin, paket.video).replace(/\\/g, "/") + " (" + Math.round(paket.videoBayt / 1048576 * 10) / 10 + " MB)",
    "  kapak       : " + (istek.kapak ? path.relative(paket.dizin, istek.kapak).replace(/\\/g, "/") + " (YouTube)" : "yok"),
    "  ne zaman    : " + (istek.tarih ? istek.tarih.deger + (istek.tarih.saatDilimi ? " " + istek.tarih.saatDilimi : "") : "hemen"),
    "  gizlilik    : " + istek.gizlilik,
    "  YZ etiketi  : " + (istek.yz ? "açık (YouTube sentetik içerik, TikTok/Instagram AI etiketi)" : "kapalı")];
  console.log(satirlar.join("\n"));
  for (const u of istek.uyarilar) ortak.uyari(u);
}

async function main() {
  const { konum, bayrak } = ortak.argumanCoz(process.argv.slice(2), { deger: ["platform", "tarih", "saat-dilimi", "gizlilik", "yz-etiketi"] });
  const is = konum[0];
  if (!is) throw hata("girdi", "Kullanım: node yayinla.js <iş-adı> --platform youtube,tiktok,instagram [--tarih 2026-12-24T18:00] [--dry-run]", GIRDI,
    "Önce --dry-run ile neyin gönderileceğine bak.");
  if (!fs.existsSync(ortak.isDizin(is))) throw hata("is_yok", "İş bulunamadı: " + is, GIRDI, "İş adını kontrol et ya da panelden yeni iş oluştur.");
  const bag = { anahtar: ortak.envOku("UPLOAD_POST_KEY"), kullanici: ortak.envOku("UPLOAD_POST_USER"), yeniden: !!bayrak.yeniden };
  const sonucYolu = path.join(ortak.isDizin(is), "yayinla-sonuc.json");

  if (bayrak.durum) {
    const kayit = ortak.jsonOku(sonucYolu, null);
    if (!kayit || !kayit.request_id) throw hata("girdi", "Bu iş için daha önce gönderim yapılmamış.", GIRDI);
    if (!bag.anahtar) throw hata("anahtar_yok", "UPLOAD_POST_KEY tanımlı değil.", GIRDI);
    const b = Object.assign({ fetch }, bag);
    const d = kayit.job_id ? await durumSor({ job_id: kayit.job_id }, b) : await durumSorYedekli({ request_id: kayit.request_id, yedekJobId: kayit.yukleme_job_id }, b);
    if (d.durum === "completed" || d.durum === "failed") Object.assign(kayit, sonucDurumu(d, kayit.platformlar));
    else if (kayit.durum !== "planli") kayit.durum = d.durum === "yok" || d.durum === "okunamadi" ? "bilinmiyor" : "suruyor";
    ortak.atomikJsonYaz(sonucYolu, kayit);
    durumIsaretle(is, kayit);
    return sonucuBildir(is, kayit);
  }

  const s = { platformlar: platformlariCoz(bayrak.platform), tarih: typeof bayrak.tarih === "string" ? bayrak.tarih : null,
    saatDilimi: typeof bayrak["saat-dilimi"] === "string" ? bayrak["saat-dilimi"] : null,
    gizlilik: typeof bayrak.gizlilik === "string" ? bayrak.gizlilik.toLowerCase() : null,
    yzEtiketi: !/^(hayir|hayır|no|0|false)$/i.test(String(bayrak["yz-etiketi"] || "")) };
  const paket = paketOku(is);
  if (bayrak["dry-run"] || bayrak.kuru) {
    const istek = istekKur(paket, Object.assign({}, s, { kullanici: bag.kullanici || "(UPLOAD_POST_USER)", simdi: Date.now() }));
    onizleme(paket, istek, s);
    console.log("Kuru çalışma: hiçbir şey gönderilmedi." + (bag.anahtar ? "" : " (UPLOAD_POST_KEY henüz tanımlı değil.)"));
    return ortak.sonuc({ kuru: true, platformlar: s.platformlar, alanlar: istek.alanlar.map(a => a[0]) });
  }
  ortak.kilitAl(is, "yayinla");                                     // ayni isi iki kez es zamanli gondermesin
  if (bag.anahtar && bag.kullanici) onizleme(paket, istekKur(paket, Object.assign({}, s, { kullanici: bag.kullanici, simdi: Date.now() })), s);
  const { kayit } = await yayinla(paket, s, bag);
  ortak.atomikJsonYaz(sonucYolu, kayit);
  durumIsaretle(is, kayit);
  return sonucuBildir(is, kayit);
}

if (require.main === module) main().catch(ortak.bitir);
module.exports = { main, yayinla, istekKur, platformlariCoz, tarihCoz, kisaMetin, sonuclariCoz, durumIsaretle, paketOku, API };
