"""Canlı mod: gerçek iş parçacıkları ve ince taneli kilitler (K9).

Kilit tasarımı
--------------
* Her kullanıcı için bir kilit (elindeki slot sayısını korur) ve her
  (kaynak, slot) için bir kilit (slotun sahibini korur) vardır. Tüm veriyi
  koruyan genel bir kilit yoktur. Farklı kullanıcı ve farklı slotlara yönelik
  iki talep ortak kilit paylaşmadığı için birbirini beklemez.
* Kilitlenmeyi önleme: bir talebin ihtiyaç duyduğu kilitler tekrarsız hale
  getirilir ve HER ZAMAN aynı genel sırayla (sıralanmış anahtar sırası) alınır.
  Döngüsel bekleme oluşamayacağı için kilitlenme olmaz. Kilitler `finally`
  içinde ters sırayla bırakılır.
* `islem_ms` kadar bekleme hiçbir kilit tutulmadan yapılır.

İşlem günlüğünün sırası (sira)
------------------------------
Her veri anahtarı (kullanıcı/slot) için, o veriye en son uygulanan talebin
"damga"sı tutulur. Talep, kilitlerini tutarken
    damga = max(şimdiki saat (ns), 1 + max(dokunduğu anahtarların damgaları))
alır ve bu anahtarların damgasını kendi damgasıyla günceller. Aynı veriye
dokunan iki talepten sonra uygulananın damgası her zaman kesin olarak daha
büyüktür; saat sayesinde damgalar gerçek uygulama zamanını da izler.
Günlük (damga, talep no) sırasına dizilip sira 1'den numaralanır. Bu sıra
her verinin gerçek değişim sırasını koruduğu için tek iş parçacığıyla yeniden
işlendiğinde her talep aynı sonucu verir. Böylece sira için de ortak bir
kilit gerekmez.
"""
from __future__ import annotations

import queue
import threading
import time

from .model import RED, TAMAM, RezervasyonDurumu, Talep


class CanliCalisma:
    def __init__(self, baslangic: dict, talepler: list[Talep]):
        self.baslangic = baslangic
        self.talepler = talepler
        self.isci_sayisi = baslangic["isci_sayisi"]
        self.durum = RezervasyonDurumu(baslangic)
        anahtarlar = self.durum.tum_kilit_anahtarlari()
        self.kilitler = {a: threading.Lock() for a in anahtarlar}
        self.damga = {a: 0 for a in anahtarlar}
        # Ortak kuyruk: talepler talep numarası sırasıyla alınır (varış dikkate alınmaz)
        self.kuyruk: queue.Queue[int] = queue.Queue()
        for i in range(len(talepler)):
            self.kuyruk.put(i)
        # Her iş parçacığı yalnız kendi listesine yazar; ortak liste yok
        self.kayitlar = [[] for _ in range(self.isci_sayisi)]
        self.baslama_zamani = None
        self.bitis_zamani = None
        self.gunluk: list[dict] | None = None

    # --- ilerleme (arayüz için) ---------------------------------------------

    def islenen(self) -> int:
        return sum(len(k) for k in self.kayitlar)

    def gecen_ms(self) -> int:
        if self.baslama_zamani is None:
            return 0
        son = self.bitis_zamani or time.perf_counter()
        return int((son - self.baslama_zamani) * 1000)

    # --- çalışma --------------------------------------------------------------

    def calistir(self) -> list[dict]:
        self.baslama_zamani = time.perf_counter()
        is_parcaciklari = [
            threading.Thread(target=self._isci, args=(k,), name=f"isci-{k + 1}", daemon=True)
            for k in range(self.isci_sayisi)
        ]
        for th in is_parcaciklari:
            th.start()
        for th in is_parcaciklari:
            th.join()
        self.bitis_zamani = time.perf_counter()

        tumu = [kayit for liste in self.kayitlar for kayit in liste]
        tumu.sort(key=lambda k: (k["_damga"], k["no"]))
        gunluk = []
        for sira, k in enumerate(tumu, start=1):
            satir = {"sira": sira, "no": k["no"], "isci": k["isci"], "durum": k["durum"]}
            if "kod" in k:
                satir["kod"] = k["kod"]
            gunluk.append(satir)
        self.gunluk = gunluk
        return gunluk

    def _isci(self, indeks: int) -> None:
        isci_no = indeks + 1
        while True:
            try:
                i = self.kuyruk.get_nowait()
            except queue.Empty:
                return
            talep = self.talepler[i]
            time.sleep(talep.islem_ms / 1000)          # kilit tutulmadan bekle

            anahtarlar = self.durum.kilit_anahtarlari(talep)   # sıralı ve tekrarsız
            alinan = []
            try:
                for a in anahtarlar:
                    self.kilitler[a].acquire()
                    alinan.append(a)
                kod = self.durum.uygula(talep)
                damga = max(time.perf_counter_ns(),
                            1 + max((self.damga[a] for a in anahtarlar), default=0))
                for a in anahtarlar:
                    self.damga[a] = damga
            finally:
                for a in reversed(alinan):
                    self.kilitler[a].release()

            kayit = {"no": talep.no, "isci": isci_no, "durum": TAMAM if kod is None else RED,
                     "_damga": damga}
            if kod is not None:
                kayit["kod"] = kod
            self.kayitlar[indeks].append(kayit)


def gunluk_dogrula(baslangic: dict, talepler: list[Talep], gunluk: list[dict]) -> dict:
    """K9-5: günlük sira alanına göre tek iş parçacığıyla yeniden işlenir.

    Her talebin tam bir kez bulunduğu ve her satırın durum/kodunun aynı
    çıktığı denetlenir.
    """
    hatalar = []
    n = len(talepler)
    sayim = {}
    for g in gunluk:
        sayim[g["no"]] = sayim.get(g["no"], 0) + 1
    for no in range(1, n + 1):
        if sayim.get(no, 0) != 1:
            hatalar.append(f"Talep {no} günlükte {sayim.get(no, 0)} kez var")
    for no in sayim:
        if not (1 <= no <= n):
            hatalar.append(f"Günlükte tanımsız talep numarası: {no}")
    siralar = sorted(g["sira"] for g in gunluk)
    if siralar != list(range(1, len(gunluk) + 1)):
        hatalar.append("sira alanı 1'den başlayan kesintisiz bir dizi değil")

    durum = RezervasyonDurumu(baslangic)
    for g in sorted(gunluk, key=lambda g: g["sira"]):
        if not (1 <= g["no"] <= n):
            continue
        kod = durum.uygula(talepler[g["no"] - 1])
        beklenen = TAMAM if kod is None else RED
        if g["durum"] != beklenen or g.get("kod") != kod:
            hatalar.append(
                f"sira {g['sira']} (talep {g['no']}): günlükte {g['durum']} {g.get('kod') or ''}, "
                f"yeniden işlemede {beklenen} {kod or ''}".strip())
    return {"tutarli": not hatalar, "hatalar": hatalar}
