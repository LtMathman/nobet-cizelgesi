# Nöbet Çizelgesi

Hemşireler için aylık nöbet çizelgesi hazırlayan, tarayıcıda çalışan program. Kurulum gerekmez: `index.html` dosyasını açın.

1. **Hemşireler:** sayıyı seçin, adları ve çalışma şekillerini (24 saat nöbet / sürekli 8 saat) girin. "Özel kurallar"dan deneyimli hemşireleri, aylık nöbet sınırını, istenmeyen günleri ve aynı nöbete yazılmayacakları belirleyin.
2. **İzin ve talepler:** yıllık izin, rapor, nöbet muafiyeti, boşluk talebi ve nöbet isteklerini ekleyin.
3. **Çizelge:** oluşturun, hücreye tıklayıp elle düzeltin, nöbeti devredin veya takas edin, yazdırın veya indirin. Hemşirenin adına tıklayınca kendi listesi açılır.
4. **Yıllık özet:** nöbet, saat, izin ve talep toplamlarını görün.

Dini bayramlar `app.js` içindeki `RELIGIOUS` listesindedir ve her yıl eklenmelidir.

Bilgiler yalnızca kullanılan tarayıcıda saklanır; sunucuya gönderilmez.

## Dosyalar

- `scheduler.js`: çizelge motoru ve kural denetimi (kural ağırlıkları dosyanın başında)
- `app.js`, `index.html`, `style.css`: arayüz
- `test.js`: motor testleri (`node test.js` veya bir yerel sunucuda `test.html`)
