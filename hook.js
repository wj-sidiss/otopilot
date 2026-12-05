// Hook (kanca) araci — TikTok, Instagram Reels, YouTube Shorts, YouTube (uzun) ve X icin. Ucretsiz, yerel, ag yok.
//   node hook.js <is>                              isin acilisini (ilk paragraf) ve YouTube basligini denetler
//   node hook.js denetle <platform> "metin"        bir acilis cumlesini / X postunu denetler (--baslik: YouTube basligi gibi denetle, --dil en)
//   node hook.js kaliplar <platform>               o platformun kaliplari (ornekli)
//   node hook.js kurallar <platform>               o platformun kurallari
//   node hook.js mekanizmalar                      hook'un altindaki 10 mekanizma
// platform: tiktok | reels (instagram) | short (shorts) | long (youtube) | x (twitter)
// Cikis: 0 temiz · 1 uyari var (metin degismez) · 2 girdi/ayar.
// Veri: data/hooklar.json (kaynak: hook-kutuphanesi, avenoxai, CC BY 4.0; docs/ATIF-hook-kutuphanesi.md).
"use strict";
const fs = require("fs");
const path = require("path");
const H = require("./lib/hook");

const PLATFORM_YARDIM = "platform: tiktok | reels | short | long | x  (instagram, shorts, youtube, twitter da olur)";

function sonucYaz(baslik, r) {
  console.log(baslik + ": " + r.puan + "/100" + (r.ilkCumle ? "  ← \"" + r.ilkCumle + "\"" : ""));
  for (const u of r.uyarilar) console.log("  ! " + u.mesaj);
  if (!r.uyarilar.length) console.log("  ✓ Kural ihlali yok.");
}
function kapiYaz() {
  console.log("Hızlı kapı (elle cevapla): " + H.hizliKapi().join(" · ") + ". Aynı fikir için 3 hook yaz, yabancının duracağını seç.");
}

function ana(args) {
  const komut = args[0];
  const dilI = args.indexOf("--dil"), dil = dilI >= 0 ? args[dilI + 1] : "";
  if (!komut) {
    console.error("Kullanım: node hook.js <iş-adı> | denetle <platform> \"metin\" [--baslik] [--dil tr] | kaliplar <platform> | kurallar <platform> | mekanizmalar");
    return 2;
  }
  if (komut === "mekanizmalar") {
    for (const m of H.veri().mekanizmalar) console.log(m.no + ". " + m.ad + ": " + m.ne_yapar + "  Örnek: \"" + m.ornek + "\"");
    console.log(""); for (const s of H.veri().mekanizma_secimi) console.log("- " + s);
    return 0;
  }
  if (komut === "kaliplar" || komut === "kurallar") {
    const p = H.platformCoz(args[1]);
    if (!p) { console.error("✗ Platform bilinmiyor: " + (args[1] || "(boş)") + "\n  " + PLATFORM_YARDIM); return 2; }
    console.log(H.PLATFORMLAR[p].ad + (komut === "kaliplar" ? " kalıpları" : " kuralları") + ":");
    if (komut === "kaliplar") {
      const kisa = H.PLATFORMLAR[p].tur === "kisa";   // kisa video: etiket = mekanizma, satir sonunda yazilir
      let etiket = "";
      for (const k of H.kaliplar(p)) {
        if (!kisa && k.etiket !== etiket) { etiket = k.etiket; console.log("\n[" + etiket + "]"); }
        console.log("  " + k.no + ". " + k.kalip + (k.ornek ? "  → \"" + k.ornek + "\"" : "") + (kisa ? "  (" + k.etiket + ")" : ""));
      }
      if (kisa) console.log("\nBaşlık için: node hook.js kaliplar long · mekanizmalar: node hook.js mekanizmalar");
    } else for (const s of H.kurallar(p)) console.log("- " + s);
    return 0;
  }
  if (komut === "denetle") {
    const p = H.platformCoz(args[1]);
    const metin = args.slice(2).find((a, j, d) => !a.startsWith("--") && d[j - 1] !== "--dil");
    if (!p || !metin) { console.error("Kullanım: node hook.js denetle <platform> \"metin\" [--baslik] [--dil tr]\n  " + PLATFORM_YARDIM); return 2; }
    const tur = args.includes("--baslik") ? "baslik" : (p === "x" ? "post" : "acilis");
    const r = H.denetle(metin, { platform: tur === "baslik" ? "long" : p, tur, dil: dil || "tr" });
    sonucYaz(H.PLATFORMLAR[p].ad + (tur === "baslik" ? " başlığı" : tur === "post" ? " postu" : " açılışı"), r);
    kapiYaz();
    return r.uyarilar.length ? 1 : 0;
  }
  // is adi
  const ortak = require("./lib/ortak");
  const dizin = ortak.isDizin(komut);
  if (!fs.existsSync(dizin)) { console.error("✗ İş bulunamadı: " + komut + " (uretim/ altında yok)."); return 2; }
  const s = H.isDenetle(dizin);
  if (!s.acilis && !s.baslik) { console.error("✗ Denetlenecek metin yok: " + path.join(dizin, "Voice", "SESLENDIRME-TAM-METIN.txt") + " ve konu.json başlığı boş."); return 2; }
  console.log("İş: " + komut + " · " + H.PLATFORMLAR[s.format].ad + " · dil " + s.dil);
  if (s.acilis) sonucYaz("Açılış", s.acilis); else console.log("Açılış: senaryo henüz yok.");
  if (s.baslik) sonucYaz("Başlık", s.baslik);
  kapiYaz();
  console.log("Kalıplar: node hook.js kaliplar " + s.format + (s.format === "long" ? "" : "  ·  başlık kalıpları: node hook.js kaliplar long"));
  return ((s.acilis && s.acilis.uyarilar.length) || (s.baslik && s.baslik.uyarilar.length)) ? 1 : 0;
}

if (require.main === module) process.exitCode = ana(process.argv.slice(2));
module.exports = { ana };
