// Veri kapagi (konu.json > kapak): iki deger + bant duzeni, baslik YAZILMAZ.
// Testler: saf fonksiyonlar, konu.json semasi, gercek ffmpeg ciktisi.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const fik = require("./render-fikstur");
const kok = fik.ortamKur();
const ffvar = fik.ffmpegVarMi();
const skip = !ffvar && "ffmpeg yok";
const RK = require("../lib/render-kapak");
const ortak = require("../lib/ortak");

test.after(() => fik.temizle(kok));

const goruntuBoyutu = f => {
  const r = JSON.parse(execFileSync(fik.FP(), ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", f], { windowsHide: true }));
  return r.streams[0];
};
const yaziBul = (plan, metin) => plan.yazilar.find(y => y.metin === metin);

// ---------------- saf: deger metni ----------------
test("kapakDegerMetni: sayi binlik ayracli ve tam dolar; metin oldugu gibi; birim eklenir", () => {
  assert.equal(RK.kapakDegerMetni(288001.574856495), "288,002");
  assert.equal(RK.kapakDegerMetni(216.231928531758), "216");
  assert.equal(RK.kapakDegerMetni(1234, "$"), "1,234 $");
  assert.equal(RK.kapakDegerMetni(0), "0");
  assert.equal(RK.kapakDegerMetni("12.5"), "12.5");
  assert.equal(RK.kapakDegerMetni(null), "");
  assert.equal(RK.kapakDegerMetni(undefined), "");
});

// ---------------- saf: duzen ----------------
test("veriKapakPlan: iki sutun + bant; baslik metni YOK; iki deger ayni punto", () => {
  const k = {
    ust: "200 ECONOMIES RANKED",
    sol: { etiket: "Monaco", deger: 288001.57 },
    sag: { etiket: "Burundi", deger: 216.23 },
    bant: "1,332× GAP",
    alt: "WORLD BANK DATA · NOMINAL US$",
  };
  const p = RK.veriKapakPlan(1280, 720, k, "0x6FD8FF");
  assert.equal(p.yazilar.length, 7, "ust + 2 etiket + 2 deger + bant + alt");
  assert.equal(yaziBul(p, "MONACO").metin, "MONACO", "etiket buyuk harf");
  assert.equal(yaziBul(p, "288,002").metin, "288,002");
  assert.equal(yaziBul(p, "1,332× GAP").metin, "1,332× GAP");
  const solD = yaziBul(p, "288,002"), sagD = yaziBul(p, "216");
  assert.equal(solD.boyut, sagD.boyut, "iki deger ayni punto (gorsel denge)");
  assert.ok(solD.boyut <= 118 && solD.boyut >= 12);
  assert.equal(solD.x, 70); assert.equal(sagD.x, 720);
  // baslik (konu.baslik_en) kapaga girmez
  assert.ok(!p.yazilar.some(y => /Richest Countries|Synthetic/i.test(y.metin)));
  // kutular: ust serit + bant kutusu + ayirici
  assert.ok(p.kutular.some(b => b.y === 0 && b.h === 10), "ust vurgu seridi");
  assert.ok(p.kutular.some(b => b.y === 470 && b.h === 170), "bant kutusu");
  assert.ok(p.kutular.some(b => b.x === 655 && b.h === 300), "iki sutun ayiricisi");
  // bant kutusu kenardan payli
  const kutu = p.kutular.find(b => b.y === 470);
  assert.equal(kutu.x, 70); assert.equal(kutu.w, 1280 - 140);
});

test("veriKapakPlan: olceklenmis yatay olcude oran korunur; eksik alanlar atlanir", () => {
  const p = RK.veriKapakPlan(1920, 1080, { sol: { etiket: "A", deger: 10 } }, "0x6FD8FF");
  assert.equal(p.yazilar.length, 2, "sadece etiket + deger");
  assert.equal(p.yazilar[0].x, 105, "kenar payi 70 * 1.5");
  assert.ok(p.kutular.every(b => b.x >= 0 && b.w > 0 && b.h > 0));
});

test("veriKapakFiltre: metinler textfile ile verilir (virgul, iki nokta, yuzde guvenli)", () => {
  const tmp = path.join(kok, "kapak-test-tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const p = RK.veriKapakPlan(1280, 720, {
    ust: "A: B, C 100%",
    sol: { etiket: "X", deger: 1 },
    sag: { etiket: "Y", deger: 2 },
    bant: "1,332× GAP",
  }, "0x6FD8FF");
  const vf = RK.veriKapakFiltre(p, tmp);
  assert.ok(vf.includes("textfile="), "metin dosyadan gelir");
  assert.ok(vf.includes("expansion=none"));
  assert.ok(!/:text=/.test(vf), "inline text yok (virgul filtreyi bozar)");
  assert.equal(vf.split("drawtext=").length - 1, p.yazilar.length);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------------- sema: konu.json > kapak ----------------
test("konuDogrula: kapak alani dogru kabul edilir", () => {
  const d = ortak.konuDogrula({ surum: 1, kapak: {
    ust: "200 ECONOMIES RANKED",
    sol: { etiket: "Monaco", deger: 288001.57 },
    sag: { etiket: "Burundi", deger: 216.23 },
    bant: "1,332× GAP",
    alt: "WORLD BANK DATA · NOMINAL US$",
  } });
  assert.equal(d.gecerli, true, JSON.stringify(d.hatalar));
  assert.equal(d.uyarilar.filter(u => u.alan === "kapak").length, 0);
});

test("konuDogrula: hatali kapak alanlari reddedilir", () => {
  const hataAl = o => ortak.konuDogrula(o).hatalar.map(x => x.alan);
  assert.ok(hataAl({ kapak: { sol: { etiket: "A" } } }).includes("kapak.sol.deger"), "deger gerekli");
  assert.ok(hataAl({ kapak: { sol: { deger: 1 } } }).includes("kapak.sol.etiket"), "etiket gerekli");
  assert.ok(hataAl({ kapak: { sol: { etiket: "A", deger: 1 }, sag: { etiket: "B", deger: "x" }, bant: 5 } }).includes("kapak.bant"));
  assert.ok(hataAl({ kapak: { ust: "x".repeat(80) } }).includes("kapak.ust"), "ust en cok 70 karakter");
  assert.ok(hataAl({ kapak: { renk: "6FD8FF" } }).includes("kapak.renk"), "renk 0xRRGGBB olmali");
  assert.ok(hataAl({ kapak: {} }).some(a => a === "kapak"), "en az bir sutun gerekli");
  assert.ok(hataAl({ kapak: "metin" }).includes("kapak"), "nesne olmali");
  const d = ortak.konuDogrula({ kapak: { sol: { etiket: "A", deger: 1 } } });
  assert.equal(d.gecerli, true);
});

// ---------------- gercek ffmpeg ----------------
test("kapak-yap: konu.json > kapak varsa veri kapagi uretilir (1280x720, <= 2 MB, baslik yok)", { skip }, async () => {
  const J = fik.isKur(kok, { ad: "kapakv1", paragraf: 2, konu: {
    baslik_en: "Bu cok uzun bir baslik ki kapaga hic girmemeli ve uzerine yazilmamali",
    kapak: {
      ust: "200 ECONOMIES RANKED",
      sol: { etiket: "Monaco", deger: 288001.57 },
      sag: { etiket: "Burundi", deger: 216.23 },
      bant: "1,332× GAP",
      alt: "WORLD BANK DATA · NOMINAL US$",
    },
  } });
  const r = await fik.betikCalistir("kapak-yap.js", ["kapakv1"]);
  assert.equal(r.kod, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /veri kapak/);
  const dosya = path.join(J.dizin, "Videos", "kapakv1-kapak.jpg");
  const b = goruntuBoyutu(dosya);
  assert.deepEqual([b.width, b.height], [1280, 720]);
  assert.ok(fs.statSync(dosya).size <= 2 * 1024 * 1024);
  assert.ok(!fs.existsSync(path.join(J.dizin, "Videos", "kapakv1-kapak.part.jpg")));
});

test("kapak-yap: kapak alani yoksa eski baslik kapagi devrede (dikey 1080x1920)", { skip }, async () => {
  const J = fik.isKur(kok, { ad: "kapakv2", paragraf: 2, konu: { format: "short", aspect: "9:16" } });
  const r = await fik.betikCalistir("kapak-yap.js", ["kapakv2"]);
  assert.equal(r.kod, 0, r.stdout + r.stderr);
  const b = goruntuBoyutu(path.join(J.dizin, "Videos", "kapakv2-kapak.jpg"));
  assert.deepEqual([b.width, b.height], [1080, 1920]);
});
