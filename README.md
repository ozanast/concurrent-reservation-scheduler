# Kayıt Haftası Rezervasyon Sunucusu

Yazılım Laboratuvarı I, 2026–2027 Güz, Proje II: işlem zamanlama, eşzamanlılık ve kilitler.

Sunucu iki modda çalışır:

- **Simülasyon modu:** sanal işçiler ve olay döngüsüyle FCFS, SJF, ONCELIK ve RR politikaları (K2–K8).
- **Canlı mod:** gerçek iş parçacıkları ve ince taneli kilitler (K9).

Web arayüzü aynı sunucu kodunu çağırır.

## Gereksinim

- Python 3.11 veya üzeri.
- Ek paket gerekmez, yalnızca standart kütüphane kullanılır.
- Veritabanı yoktur.

## Çalıştırma

### Komut satırı

Linux / macOS / Git Bash:

```bash
./calistir.sh baslangic.json talepler.jsonl > sonuclar.jsonl
./calistir.sh baslangic.json talepler.jsonl --canli > gunluk.jsonl
```

Windows (cmd / PowerShell):

```bat
calistir.bat baslangic.json talepler.jsonl > sonuclar.jsonl
calistir.bat baslangic.json talepler.jsonl --canli > gunluk.jsonl
```

Ek komutlar:

```bash
./calistir.sh baslangic.json talepler.jsonl --dogrula gunluk.jsonl   # canlı mod günlüğünü K9-5'e göre denetler
./calistir.sh --arayuz                                               # web arayüzü (http://127.0.0.1:8000)
```

Standart çıktıya yalnızca JSON Lines yazılır. Bilgi ve hata mesajları standart hataya gider.

### Web arayüzü

`arayuz.bat` dosyasına çift tıklayın ya da `./arayuz.sh` çalıştırın. Tarayıcı kendiliğinden açılır. Başka bir port için:

```bash
./calistir.sh --arayuz --port 9000
```

- **Sol panel:** hazır senaryo seçimi ya da kendi dosyalarınız (seçerek veya sürükle-bırak), politika ve parametreler. Parametreler başlangıç dosyasından okunur; değiştirilen değer turuncu nokta ile işaretlenir. *Dosyadaki değerlere dön* bağlantısı değerleri geri yükler. Her değişiklikte simülasyon kendiliğinden yeniden çalışır.
- **Simülasyon sekmesi:** özet kartları, işçi zaman çizelgesi, zamanda gezinme ve talep tablosu.
  - Zaman çizelgesinde bağlam değişimi taralı, kuantumla kesilen parça kesik kenarlı, reddedilen talebin son parçası kırmızı kenarlı ve ✕ işaretlidir.
  - Ctrl + tekerlek ile yakınlaştırılır.
  - Zamanda gezinmek için çizelgeye tıklayın, kaydırıcıyı sürükleyin ya da ← / → ile olay anları arasında geçin. Seçilen andaki hazır kuyruk, işçiler ve slot sahipleri sağda görünür.
  - Tablo sütun başlığına tıklanarak sıralanır. Bir satıra tıklanınca talebin parçaları vurgulanır ve sonuçlanma anına gidilir.
- **Politika karşılaştırması:** aynı dosya dört politikayla çalışır. Ölçüler yan yana gösterilir, sonucu politikaya göre değişen talepler işaretlenir.
- **Canlı mod:** art arda 1/3/5/10 çalıştırma yapılabilir.
  - Çalışırken işlenen talep sayısı ve geçen süre güncellenir.
  - Her çalıştırmanın sonunda günlük sunucuda yeniden işlenerek denetlenir.
  - Geçmiş tablosu kabul sayısının çalıştırmadan çalıştırmaya değiştiğini gösterir. `07_canli_yaris` senaryosu bunu görmek için hazırlanmıştır.

## Testler

```bash
python -m unittest discover -s testler -v
```

Testlerin kapsadıkları:

- PDF Bölüm 6'daki RR tablosu satır satır karşılaştırılır.
- Dört politikanın toplam beklemeleri (195/140/210/225) ve sonuç tablosu denetlenir.
- Kendi senaryolarımızın beklenen sonuçları karşılaştırılır.
- Canlı mod 20 kez çalıştırılır ve her günlüğün tutarlılığı denetlenir.
- Bozuk bir günlüğün yakalandığı denetlenir.

| Klasör | Ne sınanıyor |
|---|---|
| `ornek/` | PDF'teki örnek senaryo (RR, 2 işçi, kuantum 20, bağlam 5) |
| `testler/senaryolar/01..03` | Aynı talepler FCFS, SJF, ONCELIK ile |
| `04_yaslanma` | ONCELIK: 100 ms bekleyen öğrenci ile yeni gelen teknisyen eşitliği (varışı erken olan seçilir), tanımsız kullanıcının önceliği 0 |
| `05_baglam_sifir` | RR, `baglam_ms = 0`, aynı anda biten iki parça |
| `06_hata_kodlari` | K8'deki tüm kodlar ve doğrulama sırası (tek işçi, sıralı uygulama) |
| `07_canli_yaris` | Canlı modda kabul sayısının değişebildiği yarış (beklenen sonucu yoktur, günlüğü denetlenir) |
| `08_kalabalik` | 200 talep, 4 işçi; çizelgenin okunabilirliği ve canlı modda ilerleme |

Beklenen sonuçlar `beklenen_sonuclar.jsonl` dosyalarındadır. Simülasyon modu belirlenimci olduğu için çıktı bu dosyalarla birebir aynı olmalıdır.

## Proje yapısı

```
calistir.sh / calistir.bat   komut satırı girişi (main.py'yi çağırır)
arayuz.sh / arayuz.bat       web arayüzünü başlatır
sunucu/model.py              dosya okuma, Talep, RezervasyonDurumu: K7 kuralları ve K8 doğrulama sırası
sunucu/simulasyon.py         olay döngüsü (K2), politikalar (K3), bağlam (K4), sonuçlanma (K5), ölçüler (K6)
sunucu/canli.py              canlı mod: iş parçacıkları, kilitler, işlem günlüğü ve günlük denetimi (K9)
sunucu/cli.py                komut satırı
sunucu/web.py                HTTP sunucusu ve JSON uç noktaları
arayuz/                      index.html, style.css, app.js (yalnızca çizim, iş kuralı yok)
testler/                     birim testleri ve senaryolar
rapor/rapor.pdf              IEEE biçiminde rapor
```

## Tasarım notları

**Olay döngüsü.** Döngü, bir sonraki olay anına atlar: en erken biten parça ya da en erken varış. Her olay anında K2'deki dört adım bu sırayla yapılır:

1. Biten parçalar ele alınır.
2. Gelen talepler kuyruğa eklenir.
3. RR'de işi bitmeyen talepler kuyruğun sonuna eklenir.
4. Boştaki işçiler kuyruktan talep alır.

ONCELIK politikasında etkin öncelik, seçimin yapıldığı olay anında hesaplanır.

**Canlı mod kilitleri.** Her kullanıcı için bir kilit (elindeki slot sayısını korur) ve her (kaynak, slot) için bir kilit (sahibini korur) vardır. Genel bir veri kilidi yoktur.

- Bir talep gereken kilitleri tekrarsız hale getirir ve her zaman aynı genel sırayla alır. Bu sıra sıralanmış anahtar sırasıdır: önce kullanıcı, sonra slotlar. Döngüsel bekleme oluşamayacağı için kilitlenme olmaz.
- `islem_ms` kadar bekleme, kilit alınmadan önce yapılır.
- Kilitler `finally` içinde bırakılır.

**Günlük sırası.** Her veri anahtarı, ona en son uygulanan talebin damgasını tutar. Talep kilitlerini tutarken `damga = max(saat_ns, 1 + dokunduğu anahtarların en büyük damgası)` alır.

- Aynı veriye dokunan iki talepten sonra uygulananın damgası her zaman daha büyüktür.
- Günlük `(damga, no)` sırasına dizilip `sira` 1'den numaralanır.
- Bu sıra her verinin gerçek değişim sırasını korur. Bu yüzden tek iş parçacığıyla yeniden işlendiğinde her talep aynı sonucu verir.
- `sira` için ortak bir sayaç kilidi de gerekmez.

**Belirsiz noktalarda verilen kararlar**:

- `baglam_ms = 0` iken başka bir talebe geçiş yine de bağlam değişimi olarak sayılır (`baglam_degisimi` artar), yalnızca süresi 0'dır.
- Kullanıcının kendi elindeki slotu yeniden istemesi `SLOT_DOLU` döner. K8'deki "başka bir rezervasyonda" ifadesi, slotun dolu olması olarak yorumlanmıştır.
- Talep dosyasındaki boş satırlar talep sayılmaz. Talep numarası boş olmayan satırların sırasıdır.
