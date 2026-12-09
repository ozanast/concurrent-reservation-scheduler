"""Simülasyon modu: sanal işçiler ve olay döngüsü (K2-K6).

Zaman gerçek saatten bağımsızdır; döngü bir olay anından sonrakine atlar.
Aynı girdi her zaman aynı çıktıyı verir.
"""
from __future__ import annotations

from dataclasses import dataclass

from .model import POLITIKALAR, RED, TAMAM, RezervasyonDurumu, Talep


@dataclass
class Isci:
    no: int                         # 1'den başlar
    talep: int | None = None        # şu an çalıştırdığı talebin indeksi
    parca_bitis: int = 0            # çalıştırdığı parçanın bitiş anı
    son_talep: int | None = None    # en son çalıştırdığı talep (K4)
    parca: dict | None = None       # çizelge için o anki parçanın kaydı


def simule(baslangic: dict, talepler: list[Talep], ayrinti: bool = False) -> dict:
    """Talepleri seçilen politikaya göre işler.

    Dönen sözlükte her zaman `sonuclar` (talep numarası sırasıyla) ve `ozet`
    bulunur. `ayrinti` True ise arayüz için işçi parçaları ve her olay anındaki
    durum görüntüleri (`anlar`) de eklenir.
    """
    politika = baslangic["politika"]
    if politika not in POLITIKALAR:
        raise ValueError(f"Bilinmeyen politika: {politika}")
    kuantum = baslangic["kuantum_ms"]
    baglam_ms = baslangic["baglam_ms"]
    yaslanma = baslangic["yaslanma_ms"]

    durum = RezervasyonDurumu(baslangic)
    n = len(talepler)
    kalan = [t.islem_ms for t in talepler]       # kalan iş
    baslama = [None] * n
    sonuc = [None] * n
    # Varış sırası: önce varış zamanı, eşitse talep numarası
    varis_sirasi = sorted(range(n), key=lambda i: (talepler[i].varis_ms, i))
    isciler = [Isci(no=k + 1) for k in range(baslangic["isci_sayisi"])]
    kuyruk: list[int] = []                       # hazır kuyruk (talep indeksleri)
    sonraki_varis = 0                            # varis_sirasi içindeki konum
    biten = 0
    baglam_degisimi = 0
    parcalar, anlar = [], []

    def etkin_oncelik(i: int, t: int) -> int:
        return durum.rol_onceligi(talepler[i].kullanici) + (t - talepler[i].varis_ms) // yaslanma

    def secim_anahtari(i: int, t: int):
        """Kuyruktan seçilecek talep, bu anahtarı en küçük olandır (K3)."""
        tl = talepler[i]
        if politika == "FCFS":
            return (tl.varis_ms, tl.no)
        if politika == "SJF":
            return (tl.islem_ms, tl.varis_ms, tl.no)
        if politika == "ONCELIK":
            return (-etkin_oncelik(i, t), tl.varis_ms, tl.no)
        return None  # RR: kuyruğun başı

    def sec(t: int) -> int:
        if politika == "RR":
            return kuyruk.pop(0)
        i = min(kuyruk, key=lambda j: secim_anahtari(j, t))
        kuyruk.remove(i)
        return i

    while biten < n:
        # Sıradaki olay anı: en erken biten parça ya da en erken varış
        adaylar = [w.parca_bitis for w in isciler if w.talep is not None]
        if sonraki_varis < n:
            adaylar.append(talepler[varis_sirasi[sonraki_varis]].varis_ms)
        t = min(adaylar)
        olaylar = []

        # Adım 1: bu anda biten parçalar
        tamamlananlar, ayrilanlar = [], []
        for w in isciler:
            if w.talep is not None and w.parca_bitis == t:
                if kalan[w.talep] == 0:
                    tamamlananlar.append((w.talep, w))
                else:
                    ayrilanlar.append(w.talep)
                w.talep = None
        # K5: aynı anda bitenler talep numarası sırasıyla sonuçlanır
        for i, w in sorted(tamamlananlar, key=lambda x: x[0]):
            tl = talepler[i]
            kod = durum.uygula(tl)
            sonuc[i] = {
                "no": tl.no,
                "isci": w.no,
                "baslama_ms": baslama[i],
                "bitis_ms": t,
                "bekleme_ms": t - tl.varis_ms - tl.islem_ms,
                "durum": TAMAM if kod is None else RED,
            }
            if kod is not None:
                sonuc[i]["kod"] = kod
            biten += 1
            if w.parca is not None:
                w.parca["durum"] = sonuc[i]["durum"]
                if kod:
                    w.parca["kod"] = kod
            olaylar.append(f"Talep {tl.no} sonuçlandı: {sonuc[i]['durum']}" + (f" ({kod})" if kod else ""))
        for i in ayrilanlar:
            olaylar.append(f"Talep {talepler[i].no} kuantumu doldurdu, kuyruğa dönecek")

        # Adım 2: bu anda gelen talepler, talep numarası sırasıyla
        while sonraki_varis < n and talepler[varis_sirasi[sonraki_varis]].varis_ms == t:
            i = varis_sirasi[sonraki_varis]
            kuyruk.append(i)
            sonraki_varis += 1
            olaylar.append(f"Talep {talepler[i].no} geldi")

        # Adım 3: işi bitmeyen (RR) talepler kuyruğun sonuna
        kuyruk.extend(sorted(ayrilanlar))

        # Adım 4: boştaki işçiler, küçük numaralıdan başlayarak talep alır
        for w in isciler:
            if w.talep is not None or not kuyruk:
                continue
            i = sec(t)
            tl = talepler[i]
            baglam = w.son_talep is not None and w.son_talep != i   # K4
            calisma_basi = t + baglam_ms if baglam else t
            if baglam:
                baglam_degisimi += 1
            sure = min(kuantum, kalan[i]) if politika == "RR" else kalan[i]
            kalan[i] -= sure
            if baslama[i] is None:
                baslama[i] = calisma_basi
            w.talep, w.son_talep, w.parca_bitis = i, i, calisma_basi + sure
            w.parca = None
            if ayrinti:
                w.parca = {
                    "isci": w.no,
                    "talep": tl.no,
                    "baglam_bas": t if baglam else None,
                    "bas": calisma_basi,
                    "bit": calisma_basi + sure,
                    "son": kalan[i] == 0,      # talebin son parçası mı
                }
                parcalar.append(w.parca)
            olaylar.append(f"İşçi {w.no} talep {tl.no}'i aldı" + (" (bağlam değişimi)" if baglam else ""))

        if ayrinti:
            anlar.append(_an_goruntusu(t, kuyruk, isciler, talepler, kalan, durum,
                                       politika, etkin_oncelik, secim_anahtari, olaylar))

    sonuclar = sonuc
    beklemeler = [s["bekleme_ms"] for s in sonuclar]
    ozet = {
        "toplam_sure_ms": max((s["bitis_ms"] for s in sonuclar), default=0),
        "toplam_bekleme_ms": sum(beklemeler),
        "en_uzun_bekleme_ms": max(beklemeler, default=0),
        "baglam_degisimi": baglam_degisimi,
        "tamam": sum(1 for s in sonuclar if s["durum"] == TAMAM),
        "red": sum(1 for s in sonuclar if s["durum"] == RED),
    }
    cikti = {"sonuclar": sonuclar, "ozet": ozet}
    if ayrinti:
        cikti["parcalar"] = parcalar
        cikti["anlar"] = anlar
    return cikti


def _an_goruntusu(t, kuyruk, isciler, talepler, kalan, durum, politika,
                  etkin_oncelik, secim_anahtari, olaylar) -> dict:
    """Arayüzün zamanda gezinmesi için bir olay anındaki (adım 4 sonrası) durum."""
    if politika == "RR":
        sirali = list(kuyruk)
    else:
        sirali = sorted(kuyruk, key=lambda j: secim_anahtari(j, t))
    kuyruk_bilgisi = []
    for j in sirali:
        oge = {"no": talepler[j].no, "kalan_ms": kalan[j]}
        if politika == "ONCELIK":
            oge["etkin_oncelik"] = etkin_oncelik(j, t)
        kuyruk_bilgisi.append(oge)
    return {
        "t": t,
        "kuyruk": kuyruk_bilgisi,
        "isciler": [
            {"isci": w.no,
             "talep": talepler[w.talep].no if w.talep is not None else None,
             "calisma_bas": w.parca["bas"] if w.talep is not None and w.parca else None,
             "bitis": w.parca_bitis if w.talep is not None else None}
            for w in isciler
        ],
        "sahipler": durum.dolu_slotlar(),
        "olaylar": olaylar,
    }


def karsilastir(baslangic: dict, talepler: list[Talep]) -> dict:
    """Aynı talepleri dört politikayla çalıştırır, sonucu değişen talepleri işaretler."""
    sonuc = {}
    for p in POLITIKALAR:
        b = dict(baslangic, politika=p)
        sonuc[p] = simule(b, talepler)
    degisenler = []
    for i, tl in enumerate(talepler):
        sonuclar = {(sonuc[p]["sonuclar"][i]["durum"], sonuc[p]["sonuclar"][i].get("kod")) for p in POLITIKALAR}
        if len(sonuclar) > 1:
            degisenler.append(tl.no)
    return {"politikalar": sonuc, "degisenler": degisenler}
