// veri-kart.js — veri grafigi kartlari (bar chart). Tamamen yerel, bedava, ffmpeg ile.
//
// Kullanim: node veri-kart.js <is-adi>
//
// Kartlar konu.json > "veriler" listesinden uretilir (senaryo motorlari bu listeyi URETMEZ; elle tanimlanir):
//   "veriler": [{
//     "n": "gdp-kisi-basi", "ust": "GDP per capita", "alt": "2023 · Eurostat",
//     "birim": "$", "kare": 6,
//     "paragraflar": [1, 4],                       // 1-based; bu kart 1..4. paragraflari anlatir
//     "veriler": [{"etiket":"Luxembourg","deger":128820}, ...]
//   }]
//
//   n           kart dosya adinin parcasi (harf, rakam, bosluk, tire, alt cizgi)
//   ust         ust baslik (max 90)
//   alt         kaynak / alt baslik (max 90)
//   birim       degerden once gelen isaret ("$", "€"); birimSon: sona eklenen ("%")
//   ondalik     ondalik basamak (0-3); verilmezse tam sayi
//   kare        kac kare (bar chart race adimi); varsayilan en fazla 6
//   paragraflar bu kartin anlattigi paragraf araligi (1-based, kapali). Script ile birebir eslesmelidir.
//   hedef       mevcut manifestteki SAHNE klasoru (Visuals/<hedef>); verilirse paragraflar oradan alinir
//   mod         "tek" (sahnenin stok gorselleri kaldirilir, varsayilan) | "once" (kart once, stoklar sonra)
//   veriler     [{etiket, deger, renk?}] ya da [{etiket, seri:{yil:deger}, renk?}] (yil yil kare)
//
// SERI: veriler icinde "seri" varsa kareler yillara gore olur (1980 -> 2000 -> 2023).
//       Her yilda o yil degeri olan satirlar gosterilir; sira degerе gore degisir.
//
// ZAMAN CIZELGESI (kritik): render, kart karelerini anlatimin GERCEK zamanina baglar. Bunun icin
// manifestteki paragraflar 0..N-1'i KESINTISIZ ve her biri TAM BIR KEZ kaplamali. Bu betik:
//   * kartin kapladigi paragraftaki eski stok sahnesini kaldirir (klasoru "_kart-degistirildi-<damga>-…"
//     arsivine tasinir; "_" oneki render'in gormedigi klasorler icindir),
//   * kartin kendi eski sahnesini yerinde gunceller (yeniden calistirmada kareler kaybolmaz),
//   * kartla kapsanmayan paragraflar icin yer tutucu sahne ("NNN-bekliyor", gorselsiz) yazar,
//   * kaynakSenaryoSha1'i senaryo ozetiyle esitler. Aksi halde sonraki gorsel-bul.js calistirmasi
//     manifesti "eslesmiyor" sayip arsivleyip TUM kartlari siler.
//   * iki kartin paragraf araliklari ortusurse hata verir (cikis 2).
//
// CIKTI:
//   Visuals/<sahne-klasoru>/90-veri-<n>-<kk>.jpg   (her kare 1920x1080 ya da 1080x1920)
//   Visuals/manifest.json                            (sahnenin gorselleri kart kareleriyle guncellenir;
//                                                   manifest yoksa SCRIPT + paragraflar ile yenisi yazilir)
//   ATIF.txt / manifest lisans kaydi: kartlar KODLA uretilir, atif gerekmez.
//
// Cikis kodlari: 0 tamam | 1 ffmpeg hatasi | 2 girdi (is yok, konu.json bozuk, veri yok) | 6 kilit
"use strict";
const fs = require("fs");
const path = require("path");
const ortak = require("./lib/ortak");
const Y = require("./lib/yazi");
const KT = require("./lib/senaryo-kart");

const { OrtakHata, CIKIS } = ortak;
const BETIK = "veri-kart.js";

const ZEMIN = "0x0B1220";            // koyu lacivert zemin
const BAR = "0x2E6FB7";             // sira disi cubuk rengi
const GRI = "0x8FA3BF";             // kaynak metni
const AD_RE = /^[A-Za-z0-9 _-]{1,40}$/;

// ---------------------------------------------------------------- sayi / renk
function bicimSayi(n, dil, ondalik) {
  const yerel = dil === "tr" ? "tr-TR" : "en-US";
  // Ondalikli deger ASLA yuvarlanmaz: 12,5 -> "13" yanlis bilgi olurdu. Kesir varsa 2 basamak.
  const d = ondalik == null ? (n % 1 !== 0 ? 2 : 0) : ondalik;
  return new Intl.NumberFormat(yerel, { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}
function degerMetni(deger, kart, dil) {
  return (kart.birim || "") + bicimSayi(deger, dil, kart.ondalik) + (kart.birimSon || "");
}
function hexRgb(h) {
  const s = String(h || "").replace(/^0x/i, "");
  if (!/^[0-9A-Fa-f]{6}$/.test(s)) return null;
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function rgbHex(r, g, b) {
  const p = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).toUpperCase().padStart(2, "0");
  return "0x" + p(r) + p(g) + p(b);
}
// vurgu renginden koyu maviye dogru kademeli gecis: 1. sira vurgu, sonrakiler maviye yaklasir
function barRengi(i, toplam, vurgu) {
  const a = hexRgb(vurgu) || [111, 216, 255];
  const b = hexRgb(BAR) || [46, 111, 183];
  const t = toplam <= 1 ? 0 : Math.min(1, i / (toplam - 1));
  return rgbHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

// ---------------------------------------------------------------- kare plani
// Donus: [{yil, satirlar:[{etiket,deger,renk}], olcu}]
function karePlanlari(kart) {
  const satirlar = (Array.isArray(kart.veriler) ? kart.veriler : []).map(v => ({
    etiket: String((v && v.etiket) || "").trim(),
    deger: v && typeof v.deger === "number" && isFinite(v.deger) ? v.deger : null,
    renk: v && typeof v.renk === "string" && /^0x[0-9A-Fa-f]{6}$/i.test(v.renk) ? v.renk : null,
    seri: v && v.seri && typeof v.seri === "object" && !Array.isArray(v.seri) ? v.seri : null,
  })).filter(s => s.etiket && (s.deger != null || s.seri));
  if (!satirlar.length)
    throw new OrtakHata("konu_gecersiz", "veriler[" + (kart.no || 0) + "].veriler: en az bir satır (etiket + deger) olmalı.",
      { cikis: CIKIS.GIRDI, cozum: "Panelde Ham ayarlar (JSON) kutusundaki 'veriler' listesine etiket ve deger ekle." });

  // Karisik satirlar: biri "seri" (yil yil), digeri yalniz "deger" -> seri modunda
  // deger satirlari sessizce kaybolur. Karisimi reddet.
  const seriSayisi = satirlar.filter(s => s.seri).length;
  if (seriSayisi && seriSayisi !== satirlar.length)
    throw new OrtakHata("konu_gecersiz", "veriler[" + (kart.no || 0) + "].veriler: satırlar karışık — biri 'seri' (yıl yıl), biri yalnız 'deger'.",
      { cikis: CIKIS.GIRDI, cozum: "Hepsine 'seri' ver ya da hiçbiri 'seri' olmasın." });

  // Yil anahtarlari: "" -> Number("") = 0 olurdu (sahte yil 0 karesi). Anahtar gercek
  // bir yil olmali: sayiya tam esit olmayan anahtarlar elenir.
  const yillar = [...new Set(satirlar.flatMap(s => s.seri
    ? Object.keys(s.seri).map(k => ({ k: String(k).trim(), n: Number(String(k).trim()) }))
      .filter(x => isFinite(x.n) && x.n > 0 && String(x.n) === x.k).map(x => x.n)
    : []))].sort((a, b) => a - b);
  const degerler = [];
  if (yillar.length) {
    for (const s of satirlar) if (s.seri) for (const y of yillar) {
      // Number(null) = 0 -> eksik yil 0 olarak cizilirdi. Once null/undefined kontrolu.
      const ham = s.seri[y];
      if (ham === null || ham === undefined || ham === "") continue;
      const v = Number(ham);
      if (isFinite(v)) degerler.push(v);
    }
  } else {
    for (const s of satirlar) degerler.push(s.deger);
  }
  const olcu = Math.max(...degerler, 0) || 1;

  if (yillar.length) {
    const secilecek = yillar.slice(-12);                       // en fazla 12 kare
    return secilecek.map(y => ({
      yil: y,
      satirlar: satirlar.filter(s => {
        if (!s.seri) return false;
        const ham = s.seri[y];
        return ham !== null && ham !== undefined && ham !== "" && isFinite(Number(ham));
      })
        .map(s => ({ etiket: s.etiket, deger: Number(s.seri[y]), renk: s.renk }))
        .sort((a, b) => b.deger - a.deger),
      olcu,
    }));
  }

  const sirali = satirlar.slice().sort((a, b) => b.deger - a.deger);
  const adet = Math.max(1, Math.min(12, Math.floor(Number(kart.kare) || Math.min(sirali.length, 6))));
  const plan = [];
  for (let k = 1; k <= adet; k++) {
    const goster = Math.max(1, Math.ceil(sirali.length * k / adet));
    plan.push({ yil: null, satirlar: sirali.slice(0, goster), olcu });
  }
  return plan;
}

// ---------------------------------------------------------------- geometri
// Dikey formatta etiket cubugun USTUNDE, yatayda SOLUNDA. Iki kısıt var:
//   1) zoompan %16 yakinlastirdigi icin onemli icerik kare disinda kalmasin:
//      yatayda x 134..1786, dikeyde y 165..1755.
//   2) altyazi yatayda alt bandi kullaniyor (MarginV 55 -> ~790-874 px): grafigin
//      alt satirlari oraya girmemeli, yoksa altyazi cubugun uzerine biner.
function geometri(dikey, n) {
  const sat = Math.max(1, n);
  if (dikey) {
    const y0 = 380, ySon = 1350, satirH = (ySon - y0) / sat;
    const barH = Math.max(10, Math.min(Math.floor(satirH * 0.32), 60));
    return {
      dikey: true, barX: 80, barMaxW: 730, barH, satirH, y0,
      baslikY: 200, baslikBoyut: 46, altY: 268, altBoyut: 24,
      etiketX: 80, etiketMax: 860, etiketBoyut: 32,
      etiketY: i => Math.round(y0 + i * satirH),
      barY: i => Math.round(y0 + i * satirH + 48),
      etiketXExpr: () => "80",
      degerX: w => 80 + w + 14,
      degerY: i => `${Math.round(y0 + i * satirH + 48)}+${barH}/2-text_h/2`,
      kaynakY: 268,
      yilX: "w-text_w-120",
    };
  }
  const y0 = 230, ySon = 770, satirH = (ySon - y0) / sat;
  const barH = Math.max(10, Math.min(Math.floor(satirH * 0.52), 68));
  return {
    dikey: false, barX: 430, barMaxW: 1060, barH, satirH, y0,
    baslikY: 110, baslikBoyut: 52, altY: 168, altBoyut: 24,
    etiketSag: 392, etiketMax: 340, etiketBoyut: 32,
    etiketY: i => `${Math.round(y0 + i * satirH + (satirH - barH) / 2)}+${barH}/2-text_h/2`,
    barY: i => Math.round(y0 + i * satirH + (satirH - barH) / 2),
    etiketXExpr: () => "392-text_w",
    degerX: w => 430 + w + 14,
    degerY: i => `${Math.round(y0 + i * satirH + (satirH - barH) / 2)}+${barH}/2-text_h/2`,
    kaynakY: 168,
    yilX: "w-text_w-240",
  };
}

// ---------------------------------------------------------------- filtre
function grafikFiltresi(kart, kare, g, vurgu, dizin, dil, kareNo) {
  const p = [];
  const n = kare.satirlar.length;
  kare.satirlar.forEach((s, i) => {
    const w = Math.max(3, Math.round((s.deger / kare.olcu) * g.barMaxW));
    const y = g.barY(i);
    // arka plan izgara: cubuk kisa olsa da hizasi okunur
    p.push(`drawbox=x=${g.barX}:y=${y}:w=${g.barMaxW}:h=${g.barH}:color=0xFFFFFF@0.05:t=fill`);
    p.push(`drawbox=x=${g.barX}:y=${y}:w=${w}:h=${g.barH}:color=${s.renk || barRengi(i, n, vurgu)}@1:t=fill`);
    p.push(Y.drawtext({
      font: "kalin", metin: s.etiket, dizin, ad: `f${kareNo}-el${i}`,
      boyut: Y.sigdir(s.etiket, g.etiketMax, g.etiketBoyut), renk: "white",
      x: g.etiketXExpr(i), y: g.etiketY(i),
    }));
    const dv = degerMetni(s.deger, kart, dil);
    p.push(Y.drawtext({
      font: "kalin", metin: dv, dizin, ad: `f${kareNo}-dg${i}`,
      boyut: Y.sigdir(dv, 230, 34), renk: "white",
      x: g.degerX(w), y: g.degerY(i),
    }));
  });
  if (kart.ust) p.push(Y.drawtext({
    font: "kalin", metin: kart.ust, dizin, ad: `f${kareNo}-ust`,
    boyut: Y.sigdir(kart.ust, g.dikey ? 940 : 1700, g.baslikBoyut), renk: "white",
    x: "(w-text_w)/2", y: g.baslikY,
  }));
  if (kare.yil != null) p.push(Y.drawtext({
    font: "kalin", metin: String(kare.yil), dizin, ad: `f${kareNo}-yil`,
    boyut: 44, renk: vurgu, x: g.yilX, y: g.baslikY + 4,
  }));
  if (kart.alt) p.push(Y.drawtext({
    font: "normal", metin: kart.alt, dizin, ad: `f${kareNo}-alt`,
    boyut: Y.sigdir(kart.alt, g.dikey ? 900 : 1300, g.altBoyut), renk: GRI,
    x: g.dikey ? "80" : "170", y: g.kaynakY,
  }));
  return p.join(",");
}

// ---------------------------------------------------------------- sahne / manifest
function sahneKlasorAdi(no, n) {
  return String(no).padStart(3, "0") + "-veri-" + String(n || "kart").replace(/[^A-Za-z0-9 _-]/g, "-");
}
function manifestOku(VIS) {
  const yol = path.join(VIS, "manifest.json");
  if (!fs.existsSync(yol)) return null;
  try {
    const m = JSON.parse(fs.readFileSync(yol, "utf8"));
    if (!m || !Array.isArray(m.sahneler)) return null;
    return m;
  } catch (e) { return null; }
}

// Veri kartinin kapladigi paragrafta eski bir sahne varsa onun klasoru "_" onekiyle arsive tasinir.
// "_" oneki render'in gormedigi klasorler icin ayrilmis (bkz. lib/render-sahne.js, lib/gorsel-manifest.js):
// boylece eski stok gorselleri "manifest disi" sayilip videoya karismaz, ama silinmez de.
function arsiveTasi(VIS, klasor) {
  if (!klasor) return null;
  const kaynak = path.join(VIS, klasor);
  if (!fs.existsSync(kaynak)) return null;
  const hedef = path.join(VIS, "_kart-degistirildi-" + ortak.damga() + "-" + klasor);
  try {
    fs.renameSync(kaynak, hedef);
  } catch (e) {
    try { fs.cpSync(kaynak, hedef, { recursive: true }); fs.rmSync(kaynak, { recursive: true, force: true }); }
    catch (e2) { ortak.uyari(`"${klasor}" arşive taşınamadı (${e2.message}); klasör hâlâ diskte, render uyarı verecek.`); return null; }
  }
  return hedef;
}

// ---------------------------------------------------------------- ana akis
async function ana(argv, secenek) {
  secenek = secenek || {};
  const { konum } = ortak.argumanCoz(argv, {});
  const is = konum[0];
  if (!is) throw new OrtakHata("arguman", "Kullanım: node veri-kart.js <is-adi>", { cikis: CIKIS.GIRDI });
  const dizin = ortak.isDizin(is);
  if (!fs.existsSync(dizin)) throw new OrtakHata("is_yok", "İş bulunamadı: " + is, { cikis: CIKIS.GIRDI });
  ortak.kilitAl(is, BETIK);
  try { return await uret(is, dizin, secenek); } finally { ortak.kilitBirak(is); }
}

async function uret(is, dizin, secenek) {
  const konu = ortak.konuEtkin(is);
  if (!konu) throw new OrtakHata("konu_yok", "konu.json yok: " + is, { cikis: CIKIS.GIRDI });
  const liste = Array.isArray(konu.veriler) ? konu.veriler : [];
  if (!liste.length) {
    console.log("konu.json içinde 'veriler' yok; veri kartı üretilmedi.");
    ortak.sonuc({ kart: 0, kare: 0 });
    return { kart: 0, kare: 0 };
  }

  // --- script paragraflari (sahne zamanlamasi bunlara baglanir)
  const sesYol = path.join(dizin, "Voice", "SESLENDIRME-TAM-METIN.txt");
  if (!fs.existsSync(sesYol))
    throw new OrtakHata("girdi_yok", "Voice/SESLENDIRME-TAM-METIN.txt yok; sahne eşlemesi için önce senaryoyu yaz.",
      { cikis: CIKIS.GIRDI, cozum: "node senaryo-yaz.js " + is + " → sonra node veri-kart.js " + is });
  const paragraflar = ortak.paragraflaraBol(fs.readFileSync(sesYol, "utf8"));
  const N = paragraflar.length;
  if (!N) throw new OrtakHata("girdi_yok", "Senaryo boş; paragraf bulunamadı.", { cikis: CIKIS.GIRDI });

  const VIS = path.join(dizin, "Visuals");
  fs.mkdirSync(VIS, { recursive: true });
  const mevcut = manifestOku(VIS);
  const dikey = !!(konu.dikey);
  const W = dikey ? 1080 : 1920, H = dikey ? 1920 : 1080;
  const vurgu = KT.accent(konu);
  const dil = konu.dil === "tr" ? "tr" : "en";
  const ff = secenek.ffmpeg || require("./ff-yol").ffmpeg;
  const gecici = KT.geciciDizin(is, "veri");

  // Zoom/kaydirma kirpiminda deger metni ve yil rozeti kesilebilir: veri kartlarinda
  // yavas zoom (en fazla %8 yakinlastirma) kullanilmalidir.
  if (konu.efekt === "hizli" || konu.efekt === "kaydir")
    ortak.uyari(`konu.json efekt "${konu.efekt}" veri kartlarında değer metnini/yıl rozetini kırpar; "efekt": "yavas" yaz (en fazla %8 zoom).`);

  const uretilen = [];
  let toplamKare = 0;

  // --- ONCE DOGRULAMA: kartlarin paragraf sahipligi.
  // Hicbir dosya degistirilmeden once yapilir: cakisma hatasinda diskte yarim is
  // (arsivlenmis sahne + uretilmis kare) kalmaz, manifest eski haliyle tutarlidir.
  const sahiplik = new Map();                    // paragraf (0-based) -> kart adi
  const planlar = [];
  for (let ci = 0; ci < liste.length; ci++) {
    const kart = liste[ci] || {};
    const n = kart.n !== undefined ? KT.adDogrula(kart.n, "veriler[" + ci + "].n") : String(ci + 1);
    const plan = karePlanlari(Object.assign({}, kart, { no: ci }));
    const hedefMi = kart.hedef !== undefined;
    let par = null, klasor = null;
    if (hedefMi) {
      klasor = KT.adDogrula(kart.hedef, "veriler[" + ci + "].hedef");
      const s = mevcut ? mevcut.sahneler.find(x => x.klasor === klasor) : null;
      if (!s)
        throw new OrtakHata("konu_gecersiz", "veriler[" + ci + "].hedef (" + klasor + ") manifestteki bir sahnenin klasörü değil.",
          { cikis: CIKIS.GIRDI, cozum: "Hedefi yazmadan 'paragraflar' ver, ya da önce görsel adımını çalıştır." });
      par = (s.paragraflar || []).slice();
    } else {
      const ar = Array.isArray(kart.paragraflar) ? kart.paragraflar : null;
      // [ilk] ya da [ilk, son] — sema artan sirayi ve 1'den baslamayi zaten denetler.
      if (!ar || !ar.length)
        throw new OrtakHata("konu_gecersiz", "veriler[" + ci + "]: 'paragraflar' (1-based aralık: [ilk, son]) ya da 'hedef' (sahne klasörü) gerekli.",
          { cikis: CIKIS.GIRDI, cozum: "Örn: \"paragraflar\": [1, 4] — bu kart 1'den 4. paragrafa kadar anlatılır." });
      const a = Math.max(1, Math.floor(Number(ar[0]))), b = Math.max(a, Math.floor(Number(ar[ar.length - 1])));
      if (b > N)
        throw new OrtakHata("konu_gecersiz", "veriler[" + ci + "].paragraflar sonu (" + b + ") senaryodaki paragraf sayısından (" + N + ") büyük.",
          { cikis: CIKIS.GIRDI });
      par = [];
      for (let i = a - 1; i < b; i++) par.push(i);
      klasor = sahneKlasorAdi(a, n);
    }
    for (const p of par) {
      if (sahiplik.has(p))
        throw new OrtakHata("konu_gecersiz",
          "İki veri kartı aynı paragrafı kapsıyor: paragraf " + (p + 1) + " → " + sahiplik.get(p) + " ve " + n + ".",
          { cikis: CIKIS.GIRDI, cozum: "Kartların 'paragraflar' aralıkları örtüşmemeli (her paragrafı tek kart anlatmalı)." });
      sahiplik.set(p, n);
    }
    planlar.push({ ci, n, kart, plan, par, klasor, hedefMi });
  }
  // Iki kartin ayni sahne klasorunu kullanmasi: "hedef" kartinin sahnesi baska bir
  // "paragraflar" kartinin karsilik geldigi klasorse arsivleme birbirinin karelerini siler.
  for (const a of planlar) for (const b of planlar) {
    if (a === b) continue;
    if (a.klasor === b.klasor && (a.hedefMi || b.hedefMi))
      throw new OrtakHata("konu_gecersiz",
        "İki veri kartı aynı sahne klasörünü kullanıyor: " + a.n + " ve " + b.n + " → " + a.klasor + ".",
        { cikis: CIKIS.GIRDI, cozum: "Kart adlarını ('n') farklılaştır; her kartın kendi sahnesi olmalı." });
  }

  try {
    for (let ci = 0; ci < planlar.length; ci++) {
      const { n, kart, plan, par, hedefMi } = planlar[ci];
      const yeniKlasor = planlar[ci].klasor;

      // --- hedef sahne: "hedef" (mevcut manifest) ya da "paragraflar" araligi
      let sahne = null;
      if (hedefMi) {
        sahne = mevcut.sahneler.find(s => s.klasor === yeniKlasor) || null;
      } else {
        // Onceki sahnelerle cakisma: ayni klasor = bu kartin kendi eski sahnesi (yerinde guncellenir),
        // farkli klasor = stok sahne (arsive tasinir). KARSILASTIRMA KARE ÜRETIMINDEN ONCE yapilir:
        // aksi halde yeni uretilen kareler arsive tasinir.
        let eskiSahne = null;
        if (mevcut) {
          const kalan = [];
          for (const s of mevcut.sahneler) {
            const cak = (s.paragraflar || []).some(p => par.includes(p));
            if (!cak) { kalan.push(s); continue; }
            if (s.klasor === yeniKlasor) {
              s.no = par[0] + 1; s.paragraflar = par.slice();
              // Eski kart kareleri dusurulur; STOK gorseller KALIR ("mod": "once" bunlari kullanir).
              s.gorseller = (s.gorseller || []).filter(g => !/90-veri-/.test(String(g.dosya || "")));
              eskiSahne = s;
              kalan.push(s);
              continue;
            }
            arsiveTasi(VIS, s.klasor);
            // manifestten dusurulur (bu sahne artik kart tarafindan temsil edilir)
          }
          mevcut.sahneler = kalan;
        }
        // Mevcut sahne NESNESI kullanilir: yeni nesne kurulursa stok gorseller kaybolur.
        sahne = eskiSahne || { no: par[0] + 1, klasor: yeniKlasor, paragraflar: par, gorseller: [] };
      }

      const klasor = sahne.klasor;
      const sahneDizin = path.join(VIS, klasor);
      fs.mkdirSync(sahneDizin, { recursive: true });

      // Onceki calistirmadan kalan kart kareleri temizlenir: kare sayisi azaldiysa bayat kareler
      // diskte kalir ve gorsel-bul.js bunlari "elle" gorsel olarak sahneye geri ekler.
      for (const ad of fs.readdirSync(sahneDizin)) {
        if (/^90-veri-.*\.jpg$/i.test(ad)) { try { fs.unlinkSync(path.join(sahneDizin, ad)); } catch (e) { /* yoksay */ } }
      }

      // --- kareleri uret
      const dosyalar = [];
      for (let ki = 0; ki < plan.length; ki++) {
        const kare = plan[ki];
        const g = geometri(dikey, kare.satirlar.length);
        const dt = grafikFiltresi(kart, kare, g, vurgu, gecici, dil, ki);
        const ad = `90-veri-${n}-${String(ki + 1).padStart(2, "0")}.jpg`;
        const cikti = path.join(sahneDizin, ad);
        const zemin = ["-f", "lavfi", "-i", `color=c=${ZEMIN}:s=${W}x${H}`];
        KT.karePng(ff, zemin, `drawbox=x=0:y=0:w=${W}:h=8:color=${vurgu}@1:t=fill,` + dt, cikti);
        dosyalar.push(ad);
        toplamKare++;
        ortak.ilerleme("kart", Math.round((ci + (ki + 1) / plan.length) / liste.length * 100), { n: ci + 1, toplam: liste.length, kare: ki + 1 });
      }

      // --- manifest kaydi (kart kareleri sahnenin basinda; stoklar "once" modunda kalir)
      const kayitlar = dosyalar.map(ad => ({
        dosya: klasor + "/" + ad, kaynak: "veri-kart", lisans: "Kendi üretimimiz (kod)", lisansKodu: "CC0",
        atifGerekli: false, atifOnerilen: false, atif: "", baslik: kart.ust || n,
        kaynakUrl: "", indirmeUrl: "", en: W, boy: H, bayt: fs.statSync(path.join(sahneDizin, ad)).size,
      }));
      const mod = kart.mod === "once" ? "once" : "tek";
      const stok = (sahne.gorseller || []).filter(g => !/90-veri-/.test(String(g.dosya || "")));
      const atilan = mod === "tek" ? stok.length : 0;
      sahne.gorseller = mod === "tek" ? kayitlar : kayitlar.concat(stok);
      sahne.durum = "tamam";
      if (atilan) ortak.uyari(`Sahne ${sahne.no} (${klasor}): ${atilan} stok görsel kaldırıldı (mod: tek). Kullanmak için "mod": "once" yaz.`);
      uretilen.push({ kart: n, sahne: sahne.no, klasor, kare: dosyalar.length, atilan,
        paragraflar: sahne.paragraflar || [], gorseller: mod === "tek" ? kayitlar : kayitlar.concat(stok),
        mod, hedefMi: kart.hedef !== undefined });
    }
  } finally {
    KT.geciciTemizle(gecici);
  }

  // Kartlarin paragraf sahipligi ONCE DOGRULAMA'da denetlendi (dosya degismeden once).

  // --- manifest yaz (yoksa paragraflardan kur)
  const ozet = ortak.paragrafOzeti(paragraflar);
  const m = mevcut || {
    surum: 1, olusturma: new Date().toISOString(), kaynakSenaryoSha1: ozet,
    dil, hedefYon: dikey ? "dikey" : "yatay", sahneler: [], toplamGorsel: 0, kaynakHatalari: {},
  };
  // Senaryo ozeti her zaman esit olsun: gorsel-bul.js kapsama tutmuyorsa TUM Visuals/ klasorunu
  // arsivleyip (kartlari silip) bastan baslar. Esitse dokunmaz.
  const eskiOzet = mevcut && mevcut.kaynakSenaryoSha1;
  if (eskiOzet && eskiOzet !== ozet)
    ortak.uyari("Senaryo değişmiş (özet farklı): eski sahnelerin paragraf eşlemesi bayat olabilir. " +
      "Etkilenen sahneleri yenilemek için: node gorsel-bul.js " + is + " --sahne <no>.");
  m.kaynakSenaryoSha1 = ozet;
  if (!Array.isArray(m.sahneler)) m.sahneler = [];

  for (const u of uretilen) {
    // Arskivleme kare uretiminden ONCE yapildi (yukarida); burada sadece kayit tazelenir.
    const s = m.sahneler.find(x => x.klasor === u.klasor);
    if (s) {
      s.no = u.sahne;
      s.paragraflar = u.paragraflar;
      s.gorseller = u.gorseller;          // "once" modunda kart + stok, "tek" modunda yalniz kart
      s.durum = "tamam";
      continue;
    }
    m.sahneler.push({
      no: u.sahne, klasor: u.klasor, paragraflar: u.paragraflar, aramalar: [], kullanilanArama: null,
      durum: "tamam", gorseller: u.gorseller,
    });
  }

  // --- kapsama denetimi: paragraflar 0..N-1 kesintisiz ve her biri TAM bir kez kaplanmali.
  // Eksik paragraf varsa yer tutucu sahne yazilir: aksi halde sonraki gorsel-bul.js calistirmasi
  // manifesti "eslesmiyor" sayip arsivler ve kartlari siler.
  const kap = new Map();
  for (const s of m.sahneler) for (const p of (s.paragraflar || [])) kap.set(p, (kap.get(p) || 0) + 1);
  const eksik = [], cift = [];
  for (let p = 0; p < N; p++) { const c = kap.get(p) || 0; if (c === 0) eksik.push(p); else if (c > 1) cift.push(p); }
  for (const p of eksik) {
    const no = p + 1;
    const klasor = String(no).padStart(3, "0") + "-bekliyor";
    fs.mkdirSync(path.join(VIS, klasor), { recursive: true });
    m.sahneler.push({ no, klasor, paragraflar: [p], aramalar: [], kullanilanArama: null, durum: "eksik", gorseller: [] });
  }
  m.sahneler.sort((a, b) => (Number(a.no) || 0) - (Number(b.no) || 0));

  if (cift.length)
    ortak.uyari("Paragraf " + cift.map(p => p + 1).join(", ") + " birden fazla sahnede var; render kapsamayı düzeltemez ve bu manifesti reddedebilir. " +
      "Kartların 'paragraflar' aralıklarını ve hedef sahneleri gözden geçir.");
  if (eksik.length)
    ortak.uyari(eksik.length + " paragraf veri kartıyla kapsanmadı (paragraf " + eksik.map(p => p + 1).join(", ") +
      "): yer tutucu sahne yazıldı. Doldurmak için: node gorsel-bul.js <is> --sahne " + (eksik[0] + 1) +
      " (veya bu paragrafları kapsayan bir veri kartı ekle).");

  m.toplamGorsel = m.sahneler.reduce((a, s) => a + ((s.gorseller || []).length), 0);
  ortak.atomikJsonYaz(path.join(VIS, "manifest.json"), m);

  console.log(uretilen.length + " veri kartı · " + toplamKare + " kare üretildi → Visuals/");
  for (const u of uretilen) console.log("  " + u.klasor + "  →  " + u.kare + " kare");
  console.log("Paragraf kapsaması: " + (N - eksik.length) + "/" + N + " kart/stok sahnesiyle kapandı" +
    (eksik.length ? " · " + eksik.length + " yer tutucu" : ""));
  ortak.sonuc({ kart: uretilen.length, kare: toplamKare, paragraf: N, kapsanan: N - eksik.length, yerTutucu: eksik.length });
  return { kart: uretilen.length, kare: toplamKare };
}

module.exports = { ana, karePlanlari, geometri, bicimSayi, degerMetni, grafikFiltresi, barRengi };

if (require.main === module) ana(process.argv.slice(2)).catch(ortak.bitir);
