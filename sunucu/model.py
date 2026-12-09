"""Alan modeli: başlangıç ve talep dosyalarının okunması, rezervasyon kuralları (K7, K8).

Bu modül hem simülasyon modu hem canlı mod hem de günlük doğrulayıcı tarafından
ortak kullanılır. Böylece kurallar tek bir yerde yazılmış olur.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

POLITIKALAR = ("FCFS", "SJF", "ONCELIK", "RR")

# Hata kodları (K8)
BULUNAMADI = "BULUNAMADI"
GECERSIZ_PAKET = "GECERSIZ_PAKET"
SLOT_DOLU = "SLOT_DOLU"
KOTA_DOLU = "KOTA_DOLU"
SAHIP_DEGIL = "SAHIP_DEGIL"

TAMAM = "TAMAM"
RED = "RED"


class GirdiHatasi(ValueError):
    """Başlangıç dosyası K1'deki koşullara uymadığında fırlatılır."""


# ---------------------------------------------------------------------------
# Dosya okuma
# ---------------------------------------------------------------------------

def baslangic_oku(yol: str) -> dict:
    with open(yol, encoding="utf-8-sig") as f:
        baslangic = json.load(f)
    baslangic_dogrula(baslangic)
    return baslangic


def talepler_oku(yol: str) -> list["Talep"]:
    with open(yol, encoding="utf-8-sig") as f:
        return talepleri_ayristir(f.read())


def talepleri_ayristir(metin: str) -> list["Talep"]:
    """JSON Lines metnini taleplere çevirir. Talep numarası satır sırasıdır (K1).

    Boş satırlar talep sayılmaz.
    """
    talepler = []
    for satir in metin.splitlines():
        satir = satir.strip()
        if not satir:
            continue
        talepler.append(Talep.sozlukten(len(talepler) + 1, json.loads(satir)))
    return talepler


def _tam_sayi_mi(deger) -> bool:
    return isinstance(deger, int) and not isinstance(deger, bool)


def baslangic_dogrula(b: dict) -> None:
    """K1: parametrelerin alt sınırları ve politikanın tanımlı olması."""
    if b.get("politika") not in POLITIKALAR:
        raise GirdiHatasi(f"politika {POLITIKALAR} değerlerinden biri olmalı")
    # Seçilen politikanın kullanmadığı parametre dosyada yoksa hata sayılmaz
    if b["politika"] != "RR":
        b.setdefault("kuantum_ms", 1)
    if b["politika"] != "ONCELIK":
        b.setdefault("yaslanma_ms", 1)
    for ad in ("isci_sayisi", "kuantum_ms", "yaslanma_ms"):
        if not _tam_sayi_mi(b.get(ad)) or b[ad] < 1:
            raise GirdiHatasi(f"{ad} 1 veya daha büyük bir tam sayı olmalı")
    if not _tam_sayi_mi(b.get("baglam_ms")) or b["baglam_ms"] < 0:
        raise GirdiHatasi("baglam_ms 0 veya daha büyük bir tam sayı olmalı")
    for ad in ("roller", "kaynaklar", "kullanicilar"):
        if ad not in b:
            raise GirdiHatasi(f"başlangıç dosyasında '{ad}' alanı yok")


# ---------------------------------------------------------------------------
# Talep
# ---------------------------------------------------------------------------

@dataclass
class Talep:
    no: int                 # talep dosyasındaki satır sırası, 1'den başlar
    varis_ms: int
    islem_ms: int
    tur: str                # rezervasyon, paket veya iptal
    kullanici: str
    kalemler: list = field(default_factory=list)   # [(kaynak, slot), ...]

    @staticmethod
    def sozlukten(no: int, d: dict) -> "Talep":
        if d.get("tur") == "paket":
            kalemler = [(k.get("kaynak"), k.get("slot")) for k in d.get("kalemler", [])]
        else:
            kalemler = [(d.get("kaynak"), d.get("slot"))]
        return Talep(no, d["varis_ms"], d["islem_ms"], d["tur"], d.get("kullanici"), kalemler)

    def istek_metni(self) -> str:
        return " + ".join(f"{k} #{s}" for k, s in self.kalemler)


# ---------------------------------------------------------------------------
# Rezervasyon durumu ve kurallar
# ---------------------------------------------------------------------------

class RezervasyonDurumu:
    """Slotların sahiplerini ve her kullanıcının elindeki slot sayısını tutar.

    Sözlüklerin anahtarları başta bir kez oluşturulur ve sonra hiç eklenip
    silinmez; yalnızca değerler değişir. Canlı modda her anahtarın değeri ayrı
    bir kilitle korunur (bkz. canli.py).
    """

    def __init__(self, baslangic: dict):
        self.roller = baslangic["roller"]
        self.slot_sayisi = {k["id"]: k["slot_sayisi"] for k in baslangic["kaynaklar"]}
        self.rol = {u["id"]: u["rol"] for u in baslangic["kullanicilar"]}
        # (kaynak, slot) -> sahibi olan kullanıcı ya da None
        self.sahip = {(k, s): None for k, n in self.slot_sayisi.items() for s in range(1, n + 1)}
        # kullanıcı -> elindeki slot sayısı
        self.eldeki = {u: 0 for u in self.rol}

    # --- sabit (değişmeyen) bilgiler; kilit gerektirmez ---------------------

    def kullanici_var(self, kullanici) -> bool:
        return kullanici in self.rol

    def slot_var(self, kalem) -> bool:
        kaynak, slot = kalem
        return (kaynak in self.slot_sayisi and _tam_sayi_mi(slot)
                and 1 <= slot <= self.slot_sayisi[kaynak])

    def kota(self, kullanici) -> int:
        return self.roller.get(self.rol.get(kullanici), {}).get("kota", 0)

    def rol_onceligi(self, kullanici) -> int:
        """Kullanıcısı tanımlı olmayan talebin rol önceliği 0'dır (K3)."""
        return self.roller.get(self.rol.get(kullanici), {}).get("oncelik", 0)

    def kilit_anahtarlari(self, talep: Talep) -> list:
        """Talebin etkisi uygulanırken dokunulan verilerin anahtarları.

        Sıralı ve tekrarsız döner. Canlı modda kilitler hep bu sırayla alınır.
        """
        anahtarlar = set()
        if self.kullanici_var(talep.kullanici):
            anahtarlar.add(("kullanici", talep.kullanici))
        for kalem in talep.kalemler:
            if self.slot_var(kalem):
                anahtarlar.add(("slot", kalem[0], kalem[1]))
        return sorted(anahtarlar)

    def tum_kilit_anahtarlari(self) -> list:
        return ([("kullanici", u) for u in self.eldeki]
                + [("slot", k, s) for (k, s) in self.sahip])

    # --- talebin etkisi (K7) ve doğrulama sırası (K8) -----------------------

    def uygula(self, talep: Talep) -> str | None:
        """Talebi uygular. Kabul edilirse None, reddedilirse hata kodu döner."""
        if talep.tur == "rezervasyon":
            return self._rezervasyon(talep)
        if talep.tur == "paket":
            return self._paket(talep)
        if talep.tur == "iptal":
            return self._iptal(talep)
        return BULUNAMADI  # tanımsız tür (K1'e göre denetlenmez)

    def _rezervasyon(self, t: Talep) -> str | None:
        kalem = t.kalemler[0]
        if not self.kullanici_var(t.kullanici) or not self.slot_var(kalem):
            return BULUNAMADI
        if self.sahip[kalem] is not None:
            return SLOT_DOLU
        if self.eldeki[t.kullanici] + 1 > self.kota(t.kullanici):
            return KOTA_DOLU
        self.sahip[kalem] = t.kullanici
        self.eldeki[t.kullanici] += 1
        return None

    def _paket(self, t: Talep) -> str | None:
        kalemler = t.kalemler
        if len(kalemler) not in (2, 3) or len(set(kalemler)) != len(kalemler):
            return GECERSIZ_PAKET
        if not self.kullanici_var(t.kullanici) or not all(self.slot_var(k) for k in kalemler):
            return BULUNAMADI
        if any(self.sahip[k] is not None for k in kalemler):
            return SLOT_DOLU
        if self.eldeki[t.kullanici] + len(kalemler) > self.kota(t.kullanici):
            return KOTA_DOLU
        for k in kalemler:              # ya hepsi ya hiçbiri
            self.sahip[k] = t.kullanici
        self.eldeki[t.kullanici] += len(kalemler)
        return None

    def _iptal(self, t: Talep) -> str | None:
        kalem = t.kalemler[0]
        if not self.kullanici_var(t.kullanici) or not self.slot_var(kalem):
            return BULUNAMADI
        if self.sahip[kalem] != t.kullanici:
            return SAHIP_DEGIL
        self.sahip[kalem] = None
        self.eldeki[t.kullanici] -= 1   # iptal edilen slot kotadan düşer
        return None

    def dolu_slotlar(self) -> list:
        return [[k, s, u] for (k, s), u in self.sahip.items() if u is not None]
