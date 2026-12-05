// Hook (kanca): TikTok, Instagram Reels, YouTube Shorts, YouTube (uzun) ve X icin acilis / baslik / post ilk satiri.
// Mekanizmalar, platform kaliplari, kurallar ve UCRETSIZ yerel denetim (model yok, ag yok). Metni degistirmez, yalniz uyarir.
// Veri: data/hooklar.json. Kaynak: hook-kutuphanesi (github.com/avenoxai/hook-kutuphanesi, CC BY 4.0, avenoxai);
// Markdown tablolari JSON'a cevrildi, Turkce metin degistirilmedi. Ayrinti: docs/ATIF-hook-kutuphanesi.md
"use strict";
const fs = require("fs");
const path = require("path");

const VERI = path.join(__dirname, "..", "data", "hooklar.json");
let onbellek = null;
function veri() {
  if (!onbellek) onbellek = JSON.parse(fs.readFileSync(VERI, "utf8"));
  return onbellek;
}

// Otopilot formatlari (konu.json "format") + X. tur: kisa = dikey video acilisi, uzun = YouTube, post = X gonderisi.
const PLATFORMLAR = {
  tiktok: { ad: "TikTok", tur: "kisa" },
  reels: { ad: "Instagram Reels", tur: "kisa" },
  short: { ad: "YouTube Shorts", tur: "kisa" },
  long: { ad: "YouTube", tur: "uzun" },
  x: { ad: "X", tur: "post" },
};
const TAKMA = {
  instagram: "reels", insta: "reels", ig: "reels", shorts: "short", "youtube-shorts": "short", ytshorts: "short",
  youtube: "long", yt: "long", uzun: "long", twitter: "x", tt: "tiktok", "tik-tok": "tiktok",
};
function platformCoz(p) {
  const x = String(p || "").trim().toLowerCase();
  return PLATFORMLAR[x] ? x : (TAKMA[x] || null);
}

// ------------------------------------------------------------------ kaliplar / kurallar (Turkce, kaynaktan)
// Her kalip: { kalip, ornek, etiket (mekanizma | aile | kume), kaynak? }
function kaliplar(platform) {
  const p = platformCoz(platform), v = veri();
  if (!p) return [];
  if (PLATFORMLAR[p].tur === "kisa")
    return v.kisa_video.kaliplar.map(k => ({ no: k.no, kalip: k.kalip, ornek: k.ornek, etiket: k.mekanizma }));
  if (p === "long")
    return v.youtube.aileler.flatMap(a => a.kaliplar.map(k => ({ no: k.no, kalip: k.kalip, ornek: k.ornek, etiket: a.ad + " (" + a.tetik + ")" })));
  return v.x_post.kumeler.flatMap(c => c.kaliplar.map(k => ({ no: k.no, kalip: k.kalip, ornek: k.ornek, etiket: c.ad, kaynak: k.kaynak })))
    .concat(v.x_post.etiketler.map(e => ({ no: e.no, kalip: e.etiket + " [tek hüküm]", ornek: "", etiket: "Etiket: " + e.aile, kaynak: e.kaynak })));
}

function kurallar(platform) {
  const p = platformCoz(platform), v = veri();
  if (!p) return [];
  const sira = v.kisa_video.acilis_sirasi.map((s, i) => (i + 1) + ". " + s.ad + ": " + s.aciklama);
  if (PLATFORMLAR[p].tur === "kisa")
    return v.kisa_video.kurallar.concat(["Açılış sırası:"], sira, [v.kisa_video.emek_goster]);
  if (p === "long")
    return ["Açılış sırası (ilk 5 saniye):"].concat(sira, ["Başlıkta 5 hata:"], v.youtube.hatalar.map(h => h.hata + " → " + h.duzeltme),
      [v.youtube.turkce_notu], ["Başlık ve kapak:"], v.youtube.baslik_ve_kapak);
  return v.x_post.kurallar.concat([v.x_post.etiket_uyarisi]);
}

// ------------------------------------------------------------------ senaryo istemine giden satirlar (Ingilizce)
// Mekanizma adlari ve aciklamalari kaynaktaki 10 mekanizmanin kisa Ingilizce karsiligidir (hook-kutuphanesi, CC BY 4.0).
const MEKANIZMA_EN = [
  "mind-reading (describe the viewer's own behaviour back to them)",
  "common enemy (side with the viewer against a habit, an industry or bad advice)",
  "borrowed proof (a number, a study, a known name, hours spent)",
  "named promise (name the problem, promise a mechanism)",
  "reverse verdict (contradict advice everyone repeats)",
  "curiosity gap (say something exists, not what it is)",
  "labelling (give the viewer an identity they accept or reject)",
  "story opening (a one-line scene that makes them want the next line)",
  "frame (levels, a ladder or a named method the viewer places themselves on)",
  "cost (the price of waiting or doing it wrong)",
];
function istemSatirlari(o) {
  const kisa = !!(o && o.kisa);
  const s = [];
  s.push("Hook craft (mechanisms behind hooks that stop the scroll; pick one or two that are TRUE for this topic and stack them):");
  s.push("  " + MEKANIZMA_EN.join("; ") + ".");
  s.push("- Never invent the proof: numbers, names, hours or experiences in the hook must come from the TOPIC or SOURCE MATERIAL.");
  s.push("- Opening order: proof first (why listen), then the promise (what the viewer gets), then the plan (how you will show it).");
  if (kisa) s.push("- The first spoken word is the topic itself and must land within half a second: no breath, no warm-up, start as if mid-conversation.");
  else s.push("- Within the first 5 seconds prove the viewer will get what they came for.");
  s.push("- Silently draft three hooks for the same idea (gain, loss and lesson framing) and keep the one a stranger would stop for. Output only the script.");
  s.push("- Risk and cost beat victory, but only if the script really shows that cost. The hook is a promise: the script must pay it off, otherwise it is clickbait.");
  return s;
}

// ------------------------------------------------------------------ denetim
const SELAM = {
  tr: /^\s*(selam|merhaba|herkese (merhaba|selam)|ho[sş] ?geldiniz|arkada[sş]lar|sevgili izleyiciler|bu videoda|bu v[iı]deoda|bug[uü]n (sizlere|size|sizinle)|videoya ba[sş]lamadan|kanal[iı]ma ho[sş])/iu,
  en: /^\s*(hey( guys| everyone)?\b|hi\b|hello\b|welcome\b|what'?s up\b|in (this|today'?s) video\b|today (i|we)('m| am| are|'re)? (going|gonna)\b|did you know\b|imagine\b|have you ever\b)/i,
};
const ASINMIS = [/her [sş]eyi de[gğ]i[sş]tirdi/iu, /changed everything/i, /game[- ]?changer/i];
const BELIRSIZ_SAYI = [/birka[cç] (dakika|saniye|g[uü]n|ad[iı]m)/iu, /a few (minutes|seconds|days|steps)/i];
const SORU_KAPANIS = [/ne d[uü][sş][uü]n[uü]yorsunuz\s*\??\s*$/iu, /what do you think\s*\??\s*$/i];
const FARK_KALIBI = [/aras[iı]ndaki fark (bu|budur|i[sş]te)/iu, /that'?s the difference/i];
// Sayi kelimeleri; JS \b Turkce harfleri (u, i, s) kelime saymadigi icin Unicode harf siniri. "on" yalniz Turkcede (Ingilizce edat).
const SINIR = k => new RegExp("(?<![\\p{L}\\p{N}])(" + k + ")(?![\\p{L}\\p{N}])", "iu");
const SAYI_TR = "iki|[uü][cç]|d[oö]rt|be[sş]|alt[iı]|yedi|sekiz|dokuz|on|y[uü]z|bin|milyon|milyar|yar[iı]m|yar[iı]s[iı]";
const SAYI_EN = "two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand|million|billion|half";
const SAYI_KELIME = { tr: SINIR(SAYI_TR), en: SINIR(SAYI_EN), diger: SINIR(SAYI_TR + "|" + SAYI_EN) };

const ilkCumle = t => (String(t || "").trim().split(/(?<=[.!?…])\s+|\n/)[0] || "").trim();
const kelimeSay = t => String(t || "").split(/\s+/).filter(Boolean).length;

// metin: acilis paragrafi, baslik ya da post. o: { platform, tur: "acilis"|"baslik"|"post", dil }
// Donus: { platform, tur, puan (0-100), uyarilar: [{kod, mesaj, ceza}], ilkCumle }
function denetle(metin, o) {
  o = o || {};
  const p = platformCoz(o.platform) || "short";
  const tur = o.tur || (p === "x" ? "post" : "acilis");
  const dil = String(o.dil || "tr").slice(0, 2).toLowerCase();
  const t = String(metin || "").trim();
  const u = [];
  const ekle = (kod, ceza, mesaj) => u.push({ kod, ceza, mesaj });
  if (!t) return { platform: p, tur, puan: 0, uyarilar: [{ kod: "bos", ceza: 100, mesaj: "Metin boş." }], ilkCumle: "" };
  const ilk = tur === "baslik" ? t : ilkCumle(tur === "post" ? t.split(/\r?\n/)[0] : t);

  const selam = SELAM[dil] || null;
  if ((selam && selam.test(t)) || (!selam && (SELAM.en.test(t) || SELAM.tr.test(t))) || (dil !== "en" && SELAM.en.test(t)))
    ekle("selam_acilis", 30, "Selam/ısınma ile açılıyor. İlk kelime konunun kendisi olmalı; video konuşmanın ortasında başlıyormuş gibi olsun.");
  if (tur === "acilis" && PLATFORMLAR[p].tur === "kisa" && kelimeSay(ilk) > 10)
    ekle("ilk_cumle_uzun", 15, "İlk cümle " + kelimeSay(ilk) + " kelime: kısa videoda en çok 10 kelime, ilk yarım saniyede konu.");
  if (tur === "baslik") {
    const n = [...t].length;
    if (n > 55) ekle("baslik_uzun", 20, "Başlık " + n + " karakter (55'in altı olmalı): hükmü ve ana kelimeyi başa al, ilk yarısı tek başına anlaşılsın.");
    if (ASINMIS.some(r => r.test(t))) ekle("asinmis", 10, "\"Her şeyi değiştirdi\" kalıbı aşındı: tek, somut bir iddia yaz.");
    if (BELIRSIZ_SAYI.some(r => r.test(t))) ekle("belirsiz_sayi", 5, "\"Birkaç dakika\" yerine kesin sayı yaz (\"12 dakika\"): kesin sayı işi küçük gösterir.");
  }
  if (tur === "post" && SORU_KAPANIS.some(r => r.test(t))) ekle("soru_kapanis", 10, "\"Ne düşünüyorsunuz?\" ile bitirme; postu kısa, keskin bir hükümle ya da dökümle bitir.");
  if (/—/.test(t)) ekle("uzun_tire", 10, "Uzun tire (—) \"yapay zekâ yazmış\" işaretlerinden: virgül ya da nokta kullan.");
  if (FARK_KALIBI.some(r => r.test(t))) ekle("fark_kalibi", 10, "\"X ile Y arasındaki fark bu\" kalıbı yapay zekâ işareti sayılıyor: gözlemi somut yaz.");
  try {
    const K = require("./ai-kalip");
    const b = K.kalipBul(t, dil);
    for (const x of b.filter(x => !/^[—–]$/.test(String(x.parca).trim())).slice(0, 2))  // uzun tire yukarida zaten sayildi
      ekle("ai_kalip", 10, "Yapay zekâ kalıbı: \"" + x.parca + "\" (" + x.kalip + ")");
  } catch (e) { /* kalip listesi yoksa denetim yine calisir */ }
  const bakilan = tur === "acilis" ? t.split(/(?<=[.!?…])\s+/).slice(0, 2).join(" ") : (tur === "post" ? t.split(/\r?\n/)[0] : t);
  if (!/\d/.test(bakilan) && !(SAYI_KELIME[dil] || SAYI_KELIME.diger).test(bakilan))
    ekle("somut_yok", 10, (tur === "baslik" ? "Başlıkta" : tur === "post" ? "İlk satırda" : "Açılışta") +
      " kesin rakam yok (dakika, gün, tutar, yüzde). Vaat testi: okur/izleyici ne alacak, seni niye dinlesin?");

  const ceza = u.reduce((a, x) => a + x.ceza, 0);
  return { platform: p, tur, puan: Math.max(0, 100 - ceza), uyarilar: u, ilkCumle: ilk };
}

// Hizli kapi: elle cevaplanacak dort soru (kaynak: puanlama.md, [K3]).
function hizliKapi() { return veri().kontrol.hizli_kapi.slice(); }

// Bir Otopilot isinin acilisini (SESLENDIRME-TAM-METIN.txt ilk paragrafi) ve YouTube basligini denetler.
function isDenetle(dizin) {
  const oku = f => { try { return fs.readFileSync(path.join(dizin, f), "utf8"); } catch (e) { return ""; } };
  let konu = {};
  try { konu = JSON.parse(oku("konu.json") || "{}") || {}; } catch (e) { konu = {}; }
  const format = platformCoz(konu.format) || "long";
  const dil = konu.dil || "en";
  const metin = oku(path.join("Voice", "SESLENDIRME-TAM-METIN.txt"));
  const ilkParagraf = String(metin).split(/\r?\n\s*\r?\n/).map(s => s.trim()).find(Boolean) || "";
  const sonuc = { format, dil, acilis: null, baslik: null };
  if (ilkParagraf) sonuc.acilis = denetle(ilkParagraf, { platform: format, tur: "acilis", dil });
  const baslik = String(konu.baslik || "").trim();
  if (baslik && (format === "long" || format === "short")) sonuc.baslik = denetle(baslik, { platform: "long", tur: "baslik", dil });
  return sonuc;
}

module.exports = { veri, PLATFORMLAR, platformCoz, kaliplar, kurallar, istemSatirlari, denetle, hizliKapi, isDenetle, MEKANIZMA_EN };
