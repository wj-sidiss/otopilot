// BIRIM TESTLERI — veri-kart.js (veri grafigi / bar chart karti; komut satiri, gercek ffmpeg, ag ve ucret yok).
// Bulgu karsiliklari: B019 (tanimsiz OUT -> ReferenceError), B044/B069 (ozel karakter, yol kacisi).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");
const B = require("./birim-yardim");

const ortam = B.ortamKur("veri");
test.after(() => ortam.temizle());

let FF = null, FP = null;
try { const f = require("../ff-yol"); FF = f.ffmpeg; FP = f.ffprobe; } catch (e) { /* ffmpeg yok */ }
const skip = FF ? false : "ffmpeg kurulu degil";

const VK = require("../veri-kart");

function isKur(ad, konu, paragraflar) {
  const d = path.join(ortam.uretim, ad);
  fs.mkdirSync(path.join(d, "Voice"), { recursive: true });
  fs.writeFileSync(path.join(d, "konu.json"), JSON.stringify(konu, null, 2));
  fs.writeFileSync(path.join(d, "Voice", "SESLENDIRME-TAM-METIN.txt"), (paragraflar || ["Bir paragraf."]).join("\n\n"));
  return d;
}
function betik(ad, args) {
  const env = Object.assign({}, process.env, { OTOMASYON_URETIM: ortam.uretim, OTOMASYON_ENV_DOSYASI: ortam.env, OTOMASYON_AYAR_DOSYASI: ortam.ayar });
  const r = spawnSync(process.execPath, [path.join(B.KOK, ad), ...args], { env, encoding: "utf8", timeout: 180000, windowsHide: true });
  return { kod: r.status, out: r.stdout, err: r.stderr };
}
const boyut = dosya => {
  const r = spawnSync(FP, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", dosya], { encoding: "utf8", windowsHide: true });
  const [w, h] = r.stdout.trim().split(",").map(Number);
  return { w, h };
};

test("karePlanlari (saf): sirali siralam + kare sayisi; seri varsa yil yil kare", () => {
  const p = VK.karePlanlari({ kare: 4, veriler: [
    { etiket: "B", deger: 20 }, { etiket: "A", deger: 50 }, { etiket: "C", deger: 10 },
  ]});
  assert.equal(p.length, 4, "kare sayisi");
  assert.equal(p[0].satirlar[0].etiket, "A", "en yuksek basta");
  assert.equal(p[p.length - 1].satirlar.length, 3, "son karede tum satirlar");
  assert.ok(p.every(k => k.olcu === 50), "olcu en buyuk deger");
  const s = VK.karePlanlari({ veriler: [
    { etiket: "A", seri: { "2000": 10, "2020": 30 } }, { etiket: "B", seri: { "2000": 20, "2020": 5 } },
  ]});
  assert.equal(s.length, 2, "yil sayisi = kare sayisi");
  assert.equal(s[0].yil, 2000);
  assert.equal(s[1].satirlar[0].etiket, "A", "2020'de A onde");
  // eksik yil (null) 0 olarak cizilmemeli: Number(null) = 0 tuzagi
  const n = VK.karePlanlari({ veriler: [
    { etiket: "A", seri: { "2000": 10, "2020": null } }, { etiket: "B", seri: { "2000": 20, "2020": 5 } },
  ]});
  assert.equal(n.length, 2, "yil sayisi");
  assert.equal(n[0].satirlar.length, 2, "2000'de iki satir");
  assert.equal(n[1].satirlar.length, 1, "2020'de verisi olmayan satir cizilmemeli");
  assert.equal(n[1].satirlar[0].etiket, "B");
  assert.ok(n[1].satirlar.every(x => x.deger > 0), "deger 0 olmamali");
  assert.throws(() => VK.karePlanlari({ veriler: [] }), e => e.cikis === 2);
});

test("geometri (saf): yatayda etiket sola, dikeyde etiket cubugun ustunde; cubuklar guvenli alanda ve altyazi bandina girmiyor", () => {
  const y = VK.geometri(false, 8);
  assert.ok(y.barX + y.barMaxW <= 1786, "yatay cubuklar sag guvenli alanin icinde");
  assert.ok(y.y0 + y.satirH * 8 <= 780, "yatay satirlar altyazi bandinin ustunde");
  const d = VK.geometri(true, 8);
  assert.ok(d.barX + d.barMaxW <= 1010, "dikey cubuklar sag guvenli alanin icinde");
  assert.ok(d.y0 + d.satirH * 8 <= 1360, "dikey satirlar altyazi bandinin ustunde");
});

test("bicimSayi / degerMetni: binlik ayraci + birim; tr/en ayrimi", () => {
  assert.equal(VK.bicimSayi(128820, "en"), "128,820");
  assert.equal(VK.bicimSayi(128820, "tr"), "128.820");
  assert.equal(VK.degerMetni(128820, { birim: "$" }, "en"), "$128,820");
  assert.equal(VK.degerMetni(12.5, { birimSon: "%" }, "en"), "12.50%");
});

test("grafikFiltresi (saf): metin filtre dizgisine girmez; drawtext/drawbox var", () => {
  const g = VK.geometri(false, 2);
  const f = VK.grafikFiltresi({ ust: "Bob's: 100% \\ test", alt: "IMF", birim: "$" },
    { yil: null, olcu: 100, satirlar: [{ etiket: "A", deger: 100 }, { etiket: "B", deger: 50 }] },
    g, "0x6FD8FF", path.join(ortam.kok, "vf"), "en", 0);
  assert.match(f, /drawtext=fontfile='/);
  assert.match(f, /textfile='/);
  assert.match(f, /drawbox=/);
  assert.ok(!f.includes("Bob") && !f.includes("100%"), "metin dizgiye girmemeli");
});

test("veri-kart.js CLI: kare uretildi, 1920x1080, manifest paragrafa bagli, .part/_tmp artigi yok", { skip }, () => {
  const d = isKur("veri1", { baslik_en: "GDP", format: "long", aspect: "16:9", dil: "en", vurguRenk: "6FD8FF",
    veriler: [{ n: "gdp", ust: "GDP per capita", alt: "2023", birim: "$", paragraflar: [1, 2],
      veriler: [{ etiket: "A", deger: 100 }, { etiket: "B", deger: 50 }] }] },
    ["Birinci paragraf.", "Ikinci paragraf."]);
  const r = betik("veri-kart.js", ["veri1"]);
  assert.equal(r.kod, 0, "cikis kodu 0 olmali: " + r.err);
  const klasor = path.join(d, "Visuals", "001-veri-gdp");
  const dosyalar = fs.readdirSync(klasor).filter(x => /^90-veri-/.test(x));
  assert.ok(dosyalar.length >= 1, "kare uretildi");
  const b = boyut(path.join(klasor, dosyalar[0]));
  assert.equal(b.w, 1920); assert.equal(b.h, 1080);
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const s = m.sahneler.find(x => x.klasor === "001-veri-gdp");
  assert.ok(s, "manifestte sahne var");
  assert.deepEqual(s.paragraflar, [0, 1], "paragraf baglantisi 0-based");
  assert.ok(s.gorseller.length >= 1 && /90-veri-/.test(s.gorseller[0].dosya), "kart kareleri sahnenin basinda");
  const artik = [];
  const tara = k => { for (const x of fs.readdirSync(k, { withFileTypes: true })) {
    if (x.name.endsWith(".part.jpg")) artik.push(path.join(k, x.name));
    if (x.isDirectory()) tara(path.join(k, x.name)); } };
  tara(d);
  assert.equal(artik.length, 0, ".part artigi olmamali");
  assert.ok(!fs.existsSync(path.join(d, "_tmp")), "_tmp temizlenmeli");
});

test("veri-kart.js CLI: veri yoksa sessizce 0 doner (hata degil)", () => {
  const d = isKur("veri2", { baslik_en: "X", format: "long" }, ["Bir paragraf."]);
  const r = betik("veri-kart.js", ["veri2"]);
  assert.equal(r.kod, 0, "veri yoksa hata vermemeli");
  assert.match(r.out, /veriler/);
});

test("veri-kart.js CLI: yeniden calistirmada bayat kart karesi kalmaz (kare sayisi azalirsa)", () => {
  const d = isKur("veri8", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", ust: "GDP", kare: 4,
    paragraflar: [1, 1], veriler: [{ etiket: "A", deger: 1 }, { etiket: "B", deger: 2 }, { etiket: "C", deger: 3 }, { etiket: "D", deger: 4 }] }] },
    ["Bir."]);
  assert.equal(betik("veri-kart.js", ["veri8"]).kod, 0, "ilk calistirma");
  const klasor = path.join(d, "Visuals", "001-veri-gdp");
  assert.equal(fs.readdirSync(klasor).filter(x => /^90-veri-/.test(x)).length, 4, "ilk calistirmada 4 kare");
  // kare sayisini 2'ye indir, yeniden calistir
  const k = path.join(d, "konu.json");
  const konu = JSON.parse(fs.readFileSync(k, "utf8"));
  konu.veriler[0].kare = 2;
  fs.writeFileSync(k, JSON.stringify(konu, null, 2));
  assert.equal(betik("veri-kart.js", ["veri8"]).kod, 0, "ikinci calistirma");
  const kareler = fs.readdirSync(klasor).filter(x => /^90-veri-/.test(x)).sort();
  assert.equal(kareler.length, 2, "bayat kareler silinmeli (2 kare kalmali): " + kareler.join(","));
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const s = m.sahneler.find(x => x.klasor === "001-veri-gdp");
  assert.equal(s.gorseller.length, 2, "manifestte de 2 kayit olmali");
});

test("veri-kart.js CLI: paragraflar verilmezse konu hatasi (cikis 2)", () => {
  isKur("veri3", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", veriler: [{ etiket: "A", deger: 1 }] }] }, ["P."]);
  const r = betik("veri-kart.js", ["veri3"]);
  assert.equal(r.kod, 2, "paragraf/hedef eksikse konu hatasi");
});

test("veri-kart.js CLI: kapsama tam olur — kapsanmayan paragraf icin yer tutucu sahne yazilir", () => {
  // 4 paragraf, kart yalniz 1-2'yi kapliyor -> 3 ve 4 yer tutucu olmali
  const d = isKur("veri4", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", ust: "GDP", paragraflar: [1, 2],
    veriler: [{ etiket: "A", deger: 1 }] }] },
    ["Bir.", "Iki.", "Uc.", "Dort."]);
  const r = betik("veri-kart.js", ["veri4"]);
  assert.equal(r.kod, 0, "cikis 0: " + r.err);
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const kap = [];
  for (const s of m.sahneler) for (const p of s.paragraflar) kap.push(p);
  kap.sort((a, b) => a - b);
  assert.deepEqual(kap, [0, 1, 2, 3], "paragraflar 0..3 kesintisiz ve birer kez kaplanmali");
  const tutucu = m.sahneler.filter(s => /bekliyor$/.test(s.klasor));
  assert.equal(tutucu.length, 2, "2 yer tutucu sahne");
  assert.ok(fs.existsSync(path.join(d, "Visuals", tutucu[0].klasor)), "yer tutucu klasoru diskte olmali");
  // sonraki gorsel-bul.js calistirmasi manifesti arsivlememesi icin senaryo ozeti esit olmali
  const ortak = require("../lib/ortak");
  const paragraflar = ortak.paragraflaraBol(fs.readFileSync(path.join(d, "Voice", "SESLENDIRME-TAM-METIN.txt"), "utf8"));
  assert.equal(m.kaynakSenaryoSha1, ortak.paragrafOzeti(paragraflar), "senaryo ozeti esit olmali");
});

test("veri-kart.js CLI: iki kart ayni paragrafi kaplarsa hata (cikis 2)", () => {
  isKur("veri5", { baslik_en: "X", format: "long", veriler: [
    { n: "a", ust: "A", paragraflar: [1, 2], veriler: [{ etiket: "A", deger: 1 }] },
    { n: "b", ust: "B", paragraflar: [2, 3], veriler: [{ etiket: "B", deger: 2 }] }] },
    ["Bir.", "Iki.", "Uc."]);
  const r = betik("veri-kart.js", ["veri5"]);
  assert.equal(r.kod, 2, "ust uste binen kartlar hata vermeli");
  assert.match(r.err + r.out, /aynı paragraf/i);
});

test("veri-kart.js CLI: hedef sahne + mod once -> stok gorseller TEK kez kalir (ikileme yok)", () => {
  const d = isKur("veri7", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", ust: "GDP", hedef: "001-fiyat", mod: "once",
    veriler: [{ etiket: "A", deger: 1 }] }] }, ["Bir."]);
  const eskiKlasor = "001-fiyat";
  fs.mkdirSync(path.join(d, "Visuals", eskiKlasor), { recursive: true });
  const eskiDosya = path.join(d, "Visuals", eskiKlasor, "01.jpg");
  execFileSync(FF, ["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", eskiDosya], { windowsHide: true });
  fs.writeFileSync(path.join(d, "Visuals", "manifest.json"), JSON.stringify({
    surum: 1, olusturma: new Date().toISOString(), kaynakSenaryoSha1: "eski", dil: "en", hedefYon: "yatay",
    sahneler: [{ no: 1, klasor: eskiKlasor, paragraflar: [0], aramalar: [], kullanilanArama: null, durum: "tamam",
      gorseller: [{ dosya: eskiKlasor + "/01.jpg", kaynak: "elle", lisans: "CC0", atifGerekli: false,
        baslik: "eski", kaynakUrl: "", indirmeUrl: "", en: 64, boy: 64, bayt: fs.statSync(eskiDosya).size }] }],
    toplamGorsel: 1, kaynakHatalari: {},
  }, null, 2));
  const r = betik("veri-kart.js", ["veri7"]);
  assert.equal(r.kod, 0, "cikis 0: " + r.err);
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const s = m.sahneler.find(x => x.klasor === eskiKlasor);
  assert.ok(s, "hedef sahne manifestte kalmali");
  const stok = s.gorseller.filter(g => !/90-veri-/.test(g.dosya));
  const kart = s.gorseller.filter(g => /90-veri-/.test(g.dosya));
  assert.equal(stok.length, 1, "stok gorsel bir kez (ikileme olmamali)");
  assert.ok(kart.length >= 1, "kart kareleri sahnede olmali");
  assert.equal(s.gorseller[0].dosya, kart[0].dosya, "kart once gelmeli");
});

test("veri-kart.js CLI: ayni paragraftaki eski stok sahnesi kaldirilir, klasoru '_' ile arsive tasinir", () => {
  const d = isKur("veri6", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", ust: "GDP", paragraflar: [1, 2],
    veriler: [{ etiket: "A", deger: 1 }] }] }, ["Bir.", "Iki."]);
  // eski stok sahnesi: 001-fiyat paragraf 0-1'i kapsiyor (gorsel-bul.js ciktisi gibi)
  const eskiKlasor = "001-fiyat";
  fs.mkdirSync(path.join(d, "Visuals", eskiKlasor), { recursive: true });
  const eskiDosya = path.join(d, "Visuals", eskiKlasor, "01.jpg");
  execFileSync(FF, ["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", eskiDosya], { windowsHide: true });
  fs.writeFileSync(path.join(d, "Visuals", "manifest.json"), JSON.stringify({
    surum: 1, olusturma: new Date().toISOString(), kaynakSenaryoSha1: "eski", dil: "en", hedefYon: "yatay",
    sahneler: [{ no: 1, klasor: eskiKlasor, paragraflar: [0, 1], aramalar: [], kullanilanArama: null, durum: "tamam",
      gorseller: [{ dosya: eskiKlasor + "/01.jpg", kaynak: "elle", lisans: "CC0", atifGerekli: false,
        baslik: "eski", kaynakUrl: "", indirmeUrl: "", en: 64, boy: 64, bayt: fs.statSync(eskiDosya).size }] }],
    toplamGorsel: 1, kaynakHatalari: {},
  }, null, 2));
  const r = betik("veri-kart.js", ["veri6"]);
  assert.equal(r.kod, 0, "cikis 0: " + r.err);
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  assert.ok(!m.sahneler.some(s => s.klasor === eskiKlasor), "eski sahne manifestten kalkmali");
  const arsiv = fs.readdirSync(path.join(d, "Visuals")).filter(x => x.startsWith("_kart-degistirildi-"));
  assert.equal(arsiv.length, 1, "eski klasor '_' onekli arsive tasinmali");
  assert.ok(fs.existsSync(path.join(d, "Visuals", arsiv[0], "01.jpg")), "arsivde gorseller korunmali");
  const kap = [];
  for (const s of m.sahneler) for (const p of s.paragraflar) kap.push(p);
  kap.sort((a, b) => a - b);
  assert.deepEqual(kap, [0, 1], "kapsama kesintisiz kalmali");
});

// ---------------------------------------------------------------- denetimden gelen bosluklar
test("veri-kart.js CLI: cakisma hatasinda DISK ve MANIFEST DEGISMEZ (arsivleme olmaz)", () => {
  // 001-fiyat stok sahnesi paragraf 0-1'i kapsiyor; kart A 1-2, kart B 2-3 -> A/B cakisiyor.
  // Once dogrulama olmadigi durumda 001-fiyat ARSIVE tasinir, kare uretilir, manifest yazilmaz.
  const d = isKur("veri9", { baslik_en: "X", format: "long", veriler: [
    { n: "a", ust: "A", paragraflar: [1, 2], veriler: [{ etiket: "A", deger: 1 }] },
    { n: "b", ust: "B", paragraflar: [2, 3], veriler: [{ etiket: "B", deger: 2 }] }] },
    ["Bir.", "Iki.", "Uc."]);
  const eskiKlasor = "001-fiyat";
  fs.mkdirSync(path.join(d, "Visuals", eskiKlasor), { recursive: true });
  const eskiDosya = path.join(d, "Visuals", eskiKlasor, "01.jpg");
  execFileSync(FF, ["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", eskiDosya], { windowsHide: true });
  fs.writeFileSync(path.join(d, "Visuals", "manifest.json"), JSON.stringify({
    surum: 1, olusturma: new Date().toISOString(), kaynakSenaryoSha1: "eski", dil: "en", hedefYon: "yatay",
    sahneler: [{ no: 1, klasor: eskiKlasor, paragraflar: [0, 1], aramalar: [], kullanilanArama: null, durum: "tamam",
      gorseller: [{ dosya: eskiKlasor + "/01.jpg", kaynak: "elle", lisans: "CC0", atifGerekli: false,
        baslik: "eski", kaynakUrl: "", indirmeUrl: "", en: 64, boy: 64, bayt: fs.statSync(eskiDosya).size }] }],
    toplamGorsel: 1, kaynakHatalari: {},
  }, null, 2));
  const manifestYolu = path.join(d, "Visuals", "manifest.json");
  const onceki = fs.readFileSync(manifestYolu, "utf8");
  const r = betik("veri-kart.js", ["veri9"]);
  assert.equal(r.kod, 2, "cakisma hata vermeli");
  assert.match(r.err + r.out, /aynı paragraf/i);
  assert.equal(fs.readFileSync(manifestYolu, "utf8"), onceki, "manifest degismemis olmali");
  assert.ok(fs.existsSync(path.join(d, "Visuals", eskiKlasor)), "stok sahne yerinde kalmali");
  assert.equal(fs.readdirSync(path.join(d, "Visuals")).filter(x => x.startsWith("_kart-degistirildi-")).length, 0,
    " hicbir sahne arsive tasinmamali");
  const kare = fs.readdirSync(path.join(d, "Visuals")).filter(x => /veri/.test(x));
  assert.equal(kare.length, 0, "kart karesi uretilmemeli: " + kare.join(","));
});

test("veri-kart.js CLI: hedef kart + paragraflar karti ayni paragrafi kaplarsa hata (cikis 2)", () => {
  const d = isKur("veri10", { baslik_en: "X", format: "long", veriler: [
    { n: "a", ust: "A", hedef: "001-fiyat", veriler: [{ etiket: "A", deger: 1 }] },
    { n: "b", ust: "B", paragraflar: [1, 1], veriler: [{ etiket: "B", deger: 2 }] }] },
    ["Bir.", "Iki."]);
  const eskiKlasor = "001-fiyat";
  fs.mkdirSync(path.join(d, "Visuals", eskiKlasor), { recursive: true });
  const eskiDosya = path.join(d, "Visuals", eskiKlasor, "01.jpg");
  execFileSync(FF, ["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", eskiDosya], { windowsHide: true });
  fs.writeFileSync(path.join(d, "Visuals", "manifest.json"), JSON.stringify({
    surum: 1, olusturma: new Date().toISOString(), kaynakSenaryoSha1: "eski", dil: "en", hedefYon: "yatay",
    sahneler: [{ no: 1, klasor: eskiKlasor, paragraflar: [0], aramalar: [], kullanilanArama: null, durum: "tamam",
      gorseller: [{ dosya: eskiKlasor + "/01.jpg", kaynak: "elle", lisans: "CC0", atifGerekli: false,
        baslik: "eski", kaynakUrl: "", indirmeUrl: "", en: 64, boy: 64, bayt: fs.statSync(eskiDosya).size }] }],
    toplamGorsel: 1, kaynakHatalari: {},
  }, null, 2));
  const manifestYolu = path.join(d, "Visuals", "manifest.json");
  const onceki = fs.readFileSync(manifestYolu, "utf8");
  const r = betik("veri-kart.js", ["veri10"]);
  assert.equal(r.kod, 2, "hedef + paragraflar cakismasi hata vermeli");
  assert.match(r.err + r.out, /aynı paragraf/i);
  assert.equal(fs.readFileSync(manifestYolu, "utf8"), onceki, "manifest degismemis olmali");
  assert.ok(fs.existsSync(path.join(d, "Visuals", eskiKlasor)), "hedef sahne yerinde kalmali");
});

test("veri-kart.js CLI: paragraflar modunda mod:once stok gorseller KORUNUR (sessizce dusmez)", () => {
  // kartin kendi klasoru (001-veri-gdp) manifestte stok gorsel iceriyor -> yeniden calistirmada silinmemeli
  const d = isKur("veri11", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", ust: "GDP", paragraflar: [1, 1], mod: "once",
    veriler: [{ etiket: "A", deger: 1 }] }] }, ["Bir."]);
  const klasor = "001-veri-gdp";
  fs.mkdirSync(path.join(d, "Visuals", klasor), { recursive: true });
  const eskiDosya = path.join(d, "Visuals", klasor, "01.jpg");
  execFileSync(FF, ["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", eskiDosya], { windowsHide: true });
  fs.writeFileSync(path.join(d, "Visuals", "manifest.json"), JSON.stringify({
    surum: 1, olusturma: new Date().toISOString(), kaynakSenaryoSha1: "eski", dil: "en", hedefYon: "yatay",
    sahneler: [{ no: 1, klasor, paragraflar: [0], aramalar: [], kullanilanArama: null, durum: "tamam",
      gorseller: [{ dosya: klasor + "/01.jpg", kaynak: "elle", lisans: "CC0", atifGerekli: false,
        baslik: "eski", kaynakUrl: "", indirmeUrl: "", en: 64, boy: 64, bayt: fs.statSync(eskiDosya).size }] }],
    toplamGorsel: 1, kaynakHatalari: {},
  }, null, 2));
  const r = betik("veri-kart.js", ["veri11"]);
  assert.equal(r.kod, 0, "cikis 0: " + r.err);
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const s = m.sahneler.find(x => x.klasor === klasor);
  assert.ok(s, "kart sahnesi manifestte olmali");
  const stok = s.gorseller.filter(g => !/90-veri-/.test(g.dosya));
  const kart = s.gorseller.filter(g => /90-veri-/.test(g.dosya));
  assert.equal(stok.length, 1, "stok gorsel kaybolmamali (mod: once): " + JSON.stringify(s.gorseller.map(g => g.dosya)));
  assert.ok(kart.length >= 1, "kart kareleri sahnede olmali");
  assert.equal(s.gorseller[0].dosya, kart[0].dosya, "kart once gelmeli");
});

test("veri-kart.js CLI: idempotans — ikinci calistirma kare ve manifest sayisini degistirmez", () => {
  const d = isKur("veri12", { baslik_en: "X", format: "long", veriler: [{ n: "gdp", ust: "GDP", paragraflar: [1, 2], kare: 3,
    veriler: [{ etiket: "A", deger: 1 }, { etiket: "B", deger: 2 }] }] }, ["Bir.", "Iki."]);
  assert.equal(betik("veri-kart.js", ["veri12"]).kod, 0, "ilk calistirma");
  const m1 = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const k1 = fs.readdirSync(path.join(d, "Visuals", "001-veri-gdp")).filter(x => /^90-veri-/.test(x)).length;
  assert.equal(betik("veri-kart.js", ["veri12"]).kod, 0, "ikinci calistirma");
  const m2 = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const k2 = fs.readdirSync(path.join(d, "Visuals", "001-veri-gdp")).filter(x => /^90-veri-/.test(x)).length;
  assert.equal(k1, 3); assert.equal(k2, 3, "kare sayisi degismemeli");
  assert.deepEqual(m1.sahneler.map(s => s.klasor), m2.sahneler.map(s => s.klasor), "sahne listesi ayni kalmali");
  assert.deepEqual(m1.sahneler.map(s => (s.gorseller || []).length), m2.sahneler.map(s => (s.gorseller || []).length),
    "gorsel sayilari ayni kalmali (ikileme yok)");
  assert.deepEqual(m1.sahneler.map(s => s.paragraflar), m2.sahneler.map(s => s.paragraflar), "paragraf eslesmesi ayni kalmali");
});

test("veri-kart.js CLI: tek paragraflik aralik [1] de gecerli (sema ile tutarli)", () => {
  // sema [1] listesini kabul ediyor; runtime da kabul etmeli (onceki surum 'paragraflar gerekli' hatasi veriyordu)
  const d = isKur("veri13", { baslik_en: "X", format: "long", veriler: [{ n: "tek", ust: "Tek",
    paragraflar: [1], veriler: [{ etiket: "A", deger: 1 }] }] }, ["Bir."]);
  const r = betik("veri-kart.js", ["veri13"]);
  assert.equal(r.kod, 0, "tek paragraflik aralik kabul edilmeli: " + r.err);
  const m = JSON.parse(fs.readFileSync(path.join(d, "Visuals", "manifest.json"), "utf8"));
  const s = m.sahneler.find(x => /veri-tek/.test(x.klasor));
  assert.ok(s, "kart sahnesi manifestte olmali");
  assert.deepEqual(s.paragraflar, [0], "tek paragraf kapsanmis olmali");
});

test("karePlanlari (saf): karisik satirlar hata; bos yil anahtari elenir; negatif deger reddedilir", () => {
  assert.throws(() => VK.karePlanlari({ veriler: [
    { etiket: "A", seri: { "2000": 10 } }, { etiket: "B", deger: 5 },
  ]}), e => e.cikis === 2, "seri + deger karisimi reddedilmeli");
  const y = VK.karePlanlari({ veriler: [
    { etiket: "A", seri: { "2000": 10, "": 99, "abc": 5 } }, { etiket: "B", seri: { "2000": 20 } },
  ]});
  assert.deepEqual(y.map(k => k.yil), [2000], "bos/yararsiz yil anahtarlari elenmeli (Number('') = 0 tuzagi)");
});

test("konu semasi: veriler alaninin kurallari (paragraflar sirasi, negatif deger, seri tipi, karisik satir, renk)", () => {
  const ortak = require("../lib/ortak");
  const hataAl = o => ortak.konuDogrula(o).hatalar.map(x => x.alan);
  const kart = e => ({ surum: 1, veriler: [Object.assign({ n: "x", ust: "U", paragraflar: [1, 2] }, e)] });
  assert.ok(hataAl(kart({ paragraflar: [3, 1] })).includes("veriler[0].paragraflar"), "artan sira zorunlu");
  assert.ok(hataAl(kart({ paragraflar: [] })).includes("veriler[0].paragraflar"), "bos aralik reddedilir");
  assert.ok(hataAl(kart({ veriler: [{ etiket: "A", deger: -5 }] })).includes("veriler[0].veriler[0].deger"), "negatif deger reddedilir");
  assert.ok(hataAl(kart({ veriler: [{ etiket: "A", seri: { "2020": "abc" } }] })).includes("veriler[0].veriler[0].seri[2020]"), "seri degeri sayi olmali");
  assert.ok(hataAl(kart({ veriler: [{ etiket: "A", seri: { "2020": 1 } }, { etiket: "B", deger: 2 }] })).includes("veriler[0].veriler"), "karisik satirlar reddedilir");
  assert.ok(hataAl(kart({ veriler: [{ etiket: "A", deger: 1, seri: { "2020": 1 } }] })).includes("veriler[0].veriler[0]"), "deger+seri birlikte reddedilir");
  assert.ok(hataAl(kart({ veriler: [{ etiket: "A", deger: 1, renk: "AABBCC" }] })).includes("veriler[0].veriler[0].renk"), "renk 0xRRGGBB olmali");
  // GECERLI renk reddedilmemeli (regresyon: || yerine && yazilmisti)
  const gecerli = ortak.konuDogrula(kart({ veriler: [{ etiket: "A", deger: 1, renk: "0xAABBCC" }] }));
  assert.equal(gecerli.gecerli, true, "gecerli renk reddedilmemeli: " + JSON.stringify(gecerli.hatalar));
  const gecerliSeri = ortak.konuDogrula(kart({ veriler: [{ etiket: "A", seri: { "2020": 1, "2021": null } }] }));
  assert.equal(gecerliSeri.gecerli, true, "seri (null = veri yok) gecerli olmali: " + JSON.stringify(gecerliSeri.hatalar));
});
