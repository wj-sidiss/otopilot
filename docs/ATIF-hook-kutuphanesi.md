# hook-kutuphanesi'nden alınanlar / Credits

Otopilot'un hook (kanca) verisi [hook-kutuphanesi](https://github.com/avenoxai/hook-kutuphanesi) (avenoxai) derlemesinden gelir.
Derleme ve Türkçe metinler [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) lisanslıdır.
Otopilot's hook data is adapted from hook-kutuphanesi by avenoxai, licensed under CC BY 4.0.

- **Kaynak:** https://github.com/avenoxai/hook-kutuphanesi, commit `749bce98618fc2406646f99cf136a26b9b3be818` (5 Aralık 2026'da alındı)
- **Lisans:** Creative Commons Atıf 4.0 Uluslararası (CC BY 4.0). Tam metin: https://github.com/avenoxai/hook-kutuphanesi/blob/main/LICENSE
- **Garanti yok:** Lisansın 5. bölümü gereği kaynak "olduğu gibi" sunulur.

## Ne alındı, ne değişti

| Otopilot'taki parça | Kaynaktaki dosya | Değişiklik |
|---|---|---|
| `data/hooklar.json` → `mekanizmalar`, `mekanizma_secimi` | `hooklar/mekanizmalar.md` | Tablo ve maddeler JSON'a çevrildi |
| `data/hooklar.json` → `kisa_video` (12 kalıp, kurallar, açılış sırası) | `hooklar/kisa-video.md` | Tablo ve maddeler JSON'a çevrildi |
| `data/hooklar.json` → `x_post` (24 kalıp, 6 etiket, 6 kural) | `hooklar/x-post.md` | Tablo ve maddeler JSON'a çevrildi |
| `data/hooklar.json` → `youtube` (7 aile, 40 başlık kalıbı, 5 hata) | `hooklar/youtube-baslik.md` | Tablo ve maddeler JSON'a çevrildi |
| `data/hooklar.json` → `kontrol` (vaat testi, hızlı kapı, yanlılıklar, karar akışı) | `kontrol/puanlama.md`, `kontrol/psikoloji.md` | Tablo ve maddeler JSON'a çevrildi |
| `data/hooklar.json` → `kaynaklar` (K1-K15) | `KAYNAKLAR.md` | Ad ve bağlantı alındı |
| `lib/hook.js` denetim kuralları (selam açılışı, 55 karakter, "Ne düşünüyorsunuz?" kapanışı, uzun tire, kesin sayı) | Yukarıdaki dosyalardaki kurallar | Kurallar Otopilot'ta koda çevrildi; kod bu depoda yazıldı |
| `lib/senaryo-prompt.js` İngilizce istem satırları | `mekanizmalar.md`, `kisa-video.md` | Kurallar İngilizce özetlendi |

Türkçe kalıp ve örnek metinleri değiştirilmedi. Yalnız örnek cümlelerin dış tırnakları atıldı ve `[K..]` işaretleri diziye çevrildi.

## Çekinceler (kaynaktan)

- Kalıplar ve örnekler derleyicinin Türkçe uyarlamasıdır. Kaynak gösterilen makale, post ve videoların hakları kendi sahiplerindedir.
- Rakam iddiaları ("30 milyon görüntülenme" gibi) yazarların kendi beyanıdır ve doğrulanmamıştır. Ayrıntı için kaynaktaki `KAYNAKLAR.md` dosyasına bakın.

## Yeniden kullanırken

`data/hooklar.json` dosyasını ya da ondan türettiğin bir şeyi paylaşıyorsan bu atfı koru:
"Hook verisi: hook-kutuphanesi (avenoxai), CC BY 4.0, https://github.com/avenoxai/hook-kutuphanesi. JSON'a çevrildi."
