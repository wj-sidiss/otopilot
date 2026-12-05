// Hook (kanca) kutuphanesi: veri butunlugu, platform kaliplari, yerel denetim, senaryo istemi, yayin paketi ve CLI. Ag yok.
"use strict";
const Y = require("./senaryo-yardim");   // EN ONCE: uretim/.env/rapor klasorlerini gecici klasore cevirir
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const H = require("../lib/hook");
const P = require("../lib/senaryo-prompt");
const CLI = require("../hook.js");

test("veri: kaynaktaki sayilar (10 mekanizma, 12 kisa video, 30 X, 7 aile/40 baslik, 5 hata) ve CC BY 4.0 atfi", () => {
  const v = H.veri();
  assert.equal(v.mekanizmalar.length, 10);
  assert.equal(v.kisa_video.kaliplar.length, 12);
  assert.equal(v.x_post.kumeler.reduce((a, c) => a + c.kaliplar.length, 0) + v.x_post.etiketler.length, 30);
  assert.equal(v.youtube.aileler.length, 7);
  assert.equal(v.youtube.aileler.reduce((a, x) => a + x.kaliplar.length, 0), 40);
  assert.equal(v.youtube.aileler.reduce((a, x) => a + x.pay, 0), 100);
  assert.equal(v.youtube.hatalar.length, 5);
  assert.equal(v.kontrol.yanliliklar.length, 8);
  assert.deepEqual(v.kontrol.hizli_kapi, ["kime", "ne alacak", "niye ben", "ne kadar kolay"]);
  assert.equal(v.kaynak.lisans, "CC-BY-4.0");
  assert.match(v.kaynak.url, /github\.com\/avenoxai\/hook-kutuphanesi/);
  assert.match(v.kaynak.commit, /^[0-9a-f]{40}$/);
  // her [K..] isareti kaynak listesinde var
  const isaretler = new Set(JSON.stringify(v).match(/K\d+/g));
  for (const k of isaretler) assert.ok(v.kaynaklar[k], "kaynak listesinde yok: " + k);
});

test("platformCoz: takma adlar; kaliplar platforma gore", () => {
  assert.equal(H.platformCoz("instagram"), "reels"); assert.equal(H.platformCoz("Shorts"), "short");
  assert.equal(H.platformCoz("youtube"), "long"); assert.equal(H.platformCoz("twitter"), "x");
  assert.equal(H.platformCoz("facebook"), null);
  for (const p of ["tiktok", "reels", "short"]) assert.equal(H.kaliplar(p).length, 12);
  assert.equal(H.kaliplar("long").length, 40);
  assert.equal(H.kaliplar("x").length, 30);
  assert.ok(H.kurallar("short").some(s => /İlk kelime konunun kendisi/.test(s)));
  assert.ok(H.kurallar("long").some(s => /55 karakter/.test(s)));
  assert.ok(H.kurallar("x").some(s => /Ne düşünüyorsunuz/.test(s)));
});

test("denetle: selamla acilis, uzun ilk cumle, uzun tire (tek sayilir), rakamsiz acilis", () => {
  const r = H.denetle("Selam arkadaşlar, bugün sizlere çok önemli bir şeyden bahsedeceğim — kaçırmayın", { platform: "tiktok", dil: "tr" });
  const kod = r.uyarilar.map(u => u.kod);
  assert.ok(kod.includes("selam_acilis")); assert.ok(kod.includes("ilk_cumle_uzun")); assert.ok(kod.includes("somut_yok"));
  assert.equal(kod.filter(k => k === "uzun_tire").length, 1);
  assert.ok(!r.uyarilar.some(u => u.kod === "ai_kalip" && /—/.test(u.mesaj)), "uzun tire iki kez sayilmaz");
  assert.ok(r.puan < 50);
  const en = H.denetle("Hey guys, today we're going to look at the moon", { platform: "short", dil: "en" });
  assert.ok(en.uyarilar.some(u => u.kod === "selam_acilis"));
});

test("denetle: kaynaktaki iyi ornekler temiz cikar", () => {
  for (const t of ["Bu siteyi 40 dakikada yaptım.", "Üç ajan, tek görev, biri çuvalladı.", "Aynı görev: biri 2 dakika, biri 20."])
    assert.deepEqual(H.denetle(t, { platform: "reels", dil: "tr" }).uyarilar, [], t);
  assert.equal(H.denetle("Bana 12 dakika ver, prompt yazmayı çözeceksin", { platform: "long", tur: "baslik", dil: "tr" }).puan, 100);
  // sayi kelimesi Turkce harf sinirinda yakalanir, kelime icinde yakalanmaz; Ingilizce "on" sayi degildir
  assert.ok(!H.denetle("Altı ayda kanal açtım", { platform: "reels", dil: "tr" }).uyarilar.some(u => u.kod === "somut_yok"));
  assert.ok(H.denetle("Ayakkabı üçlüsü burada", { platform: "reels", dil: "tr" }).uyarilar.some(u => u.kod === "somut_yok"));
  assert.ok(H.denetle("Focus on the moon tonight", { platform: "short", dil: "en" }).uyarilar.some(u => u.kod === "somut_yok"));
  assert.ok(!H.denetle("Three agents, one task", { platform: "short", dil: "en" }).uyarilar.some(u => u.kod === "somut_yok"));
});

test("denetle: baslik 55 karakter, asinmis kalip, belirsiz sayi; X postu soru ile bitmez", () => {
  const b = H.denetle("Claude Code ile ilk uygulamanı yayınlamanın en kolay yolu ve her şeyi değiştirdi", { platform: "long", tur: "baslik", dil: "tr" });
  const kod = b.uyarilar.map(u => u.kod);
  assert.ok(kod.includes("baslik_uzun")); assert.ok(kod.includes("asinmis"));
  assert.ok(H.denetle("Birkaç dakikada ajan kur", { platform: "long", tur: "baslik" }).uyarilar.some(u => u.kod === "belirsiz_sayi"));
  const x = H.denetle("Uzun prompt yazmayı bırak. Yerine 3 örnek ver. Ne düşünüyorsunuz?", { platform: "x" });
  assert.equal(x.tur, "post");
  assert.ok(x.uyarilar.some(u => u.kod === "soru_kapanis"));
  assert.equal(H.denetle("", { platform: "x" }).puan, 0);
});

test("senaryo istemi: mekanizmalar, kanit-vaat-plan sirasi; yarim saniye kurali yalniz kisa videoda; vidIQ brief'inde ozet", () => {
  const ortak = { dil: "en", dilAdi: "English", hedefKelime: 100, hedefSn: 40, kelimeHizi: 150, konuNotu: "Moon", baslik: "Moon" };
  const kisa = P.sistemPromptu({ ...ortak, kisa: true, format: "short" });
  assert.match(kisa, /Hook craft/); assert.match(kisa, /curiosity gap/); assert.match(kisa, /proof first/);
  assert.match(kisa, /within half a second/); assert.match(kisa, /Never invent the proof/);
  const uzun = P.sistemPromptu({ ...ortak, kisa: false, format: "long" });
  assert.match(uzun, /Hook craft/); assert.doesNotMatch(uzun, /within half a second/); assert.match(uzun, /first 5 seconds/);
  assert.match(uzun, /Open with a concrete hook in the first two sentences/);   // eski kural yerinde
  assert.match(P.vidiqBrief({ ...ortak, kisa: true }), /Hook: proof first/);
});

test("isDenetle + yayin paketi: acilis ve baslik puanlanir, YAYIN-PAKETI.md'de Hook denetimi bolumu", () => {
  const d = Y.isOlustur("hook-deneme", { baslik: "Ay neden hep aynı yüzünü gösterir ve bu her şeyi değiştirdi", dil: "tr", format: "short" },
    "Selam arkadaşlar, bugün Ay'dan bahsedeceğiz.\n\nAy, Dünya'ya kilitli döner.\n\nBu yüzden hep aynı yüzü görürüz.");
  const s = H.isDenetle(d);
  assert.equal(s.format, "short");
  assert.ok(s.acilis.uyarilar.some(u => u.kod === "selam_acilis"));
  assert.ok(s.baslik.uyarilar.some(u => u.kod === "baslik_uzun"));
  const { yayinPaketiUret } = require("../lib/render-yayin");
  const l = console.log; console.log = () => {};
  let y; try { y = yayinPaketiUret("hook-deneme"); } finally { console.log = l; }
  assert.ok(y.hook && y.hook.acilis.uyarilar.includes("selam_acilis"));
  const md = fs.readFileSync(path.join(d, "YAYIN-PAKETI.md"), "utf8");
  assert.match(md, /## Hook denetimi/); assert.match(md, /node hook\.js kaliplar short/); assert.match(md, /CC BY 4\.0/);
});

test("CLI: cikis kodlari 0 temiz, 1 uyari, 2 girdi", async () => {
  await Y.sessiz(async () => {
    assert.equal(CLI.ana(["denetle", "reels", "Bu siteyi 40 dakikada yaptım."]), 0);
    assert.equal(CLI.ana(["denetle", "tiktok", "Selam arkadaşlar, bugün bir şey anlatacağım"]), 1);
    assert.equal(CLI.ana(["denetle", "youtube", "--baslik", "Bana 12 dakika ver, prompt yazmayı çözeceksin"]), 0);
    assert.equal(CLI.ana(["denetle", "facebook", "metin"]), 2);
    assert.equal(CLI.ana(["kaliplar", "x"]), 0);
    assert.equal(CLI.ana(["mekanizmalar"]), 0);
    assert.equal(CLI.ana(["olmayan-is-xyz"]), 2);
    assert.equal(CLI.ana([]), 2);
  });
});
