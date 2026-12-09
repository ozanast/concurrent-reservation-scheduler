"""Otomatik testler:  python -m unittest discover -s testler -v"""
import json
import os
import sys
import unittest

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, KOK)

from sunucu.canli import CanliCalisma, gunluk_dogrula  # noqa: E402
from sunucu.model import baslangic_oku, talepler_oku  # noqa: E402
from sunucu.simulasyon import karsilastir, simule  # noqa: E402

SENARYOLAR = os.path.join(KOK, "testler", "senaryolar")


def oku(klasor):
    return (baslangic_oku(os.path.join(klasor, "baslangic.json")),
            talepler_oku(os.path.join(klasor, "talepler.jsonl")))


def satirlar(sonuc):
    return sonuc["sonuclar"] + [{"ozet": sonuc["ozet"]}]


def beklenen(klasor):
    with open(os.path.join(klasor, "beklenen_sonuclar.jsonl"), encoding="utf-8") as f:
        return [json.loads(s) for s in f if s.strip()]


class OrnekSenaryo(unittest.TestCase):
    """PDF Bölüm 6'daki örnek senaryo birebir geçmeli."""

    def setUp(self):
        self.b, self.t = oku(os.path.join(KOK, "ornek"))

    def test_rr_tablosu(self):
        self.assertEqual(satirlar(simule(self.b, self.t)), beklenen(os.path.join(KOK, "ornek")))

    def test_dort_politika(self):
        k = karsilastir(self.b, self.t)
        toplam = {p: k["politikalar"][p]["ozet"]["toplam_bekleme_ms"] for p in k["politikalar"]}
        self.assertEqual(toplam, {"FCFS": 195, "SJF": 140, "ONCELIK": 210, "RR": 225})
        tablo = {  # PDF'teki "Aynı talepler farklı politikalarla" tablosu
            1: {"FCFS": "SLOT_DOLU", "SJF": "SLOT_DOLU", "ONCELIK": "SLOT_DOLU", "RR": None},
            3: {"FCFS": None, "SJF": "SLOT_DOLU", "ONCELIK": None, "RR": "SLOT_DOLU"},
            4: {"FCFS": "SLOT_DOLU", "SJF": None, "ONCELIK": "SLOT_DOLU", "RR": None},
            5: {"FCFS": None, "SJF": "KOTA_DOLU", "ONCELIK": None, "RR": "KOTA_DOLU"},
        }
        for no, politikalar in tablo.items():
            for p, kod in politikalar.items():
                self.assertEqual(k["politikalar"][p]["sonuclar"][no - 1].get("kod"), kod, (no, p))
        self.assertEqual(k["degisenler"], [1, 3, 4, 5])

    def test_ayrinti_ayni_sonucu_verir(self):
        self.assertEqual(simule(self.b, self.t, ayrinti=True)["sonuclar"], simule(self.b, self.t)["sonuclar"])


class KendiSenaryolarimiz(unittest.TestCase):
    def test_beklenen_sonuclar(self):
        for ad in sorted(os.listdir(SENARYOLAR)):
            klasor = os.path.join(SENARYOLAR, ad)
            if not os.path.exists(os.path.join(klasor, "beklenen_sonuclar.jsonl")):
                continue
            with self.subTest(senaryo=ad):
                b, t = oku(klasor)
                self.assertEqual(satirlar(simule(b, t)), beklenen(klasor))

    def test_parametre_dosyadan_okunur(self):
        b, t = oku(os.path.join(KOK, "ornek"))
        b2 = dict(b, baglam_ms=0, kuantum_ms=50)
        self.assertNotEqual(simule(b, t)["ozet"], simule(b2, t)["ozet"])


class CanliMod(unittest.TestCase):
    def _dene(self, klasor, tekrar):
        b, t = oku(klasor)
        kabuller = set()
        for _ in range(tekrar):
            gunluk = CanliCalisma(b, t).calistir()
            sonuc = gunluk_dogrula(b, t, gunluk)
            self.assertTrue(sonuc["tutarli"], sonuc["hatalar"])
            self.assertEqual(sorted(g["no"] for g in gunluk), list(range(1, len(t) + 1)))
            kabuller.add(sum(g["durum"] == "TAMAM" for g in gunluk))
        return kabuller

    def test_ornek_gunluk_tutarli(self):
        self._dene(os.path.join(KOK, "ornek"), 5)

    def test_yaris_gunluk_tutarli(self):
        self._dene(os.path.join(SENARYOLAR, "07_canli_yaris"), 20)

    def test_kalabalik_dosya_sonlanir(self):
        b, t = oku(os.path.join(SENARYOLAR, "08_kalabalik"))
        for tl in t:            # testi hızlandırmak için işlem sürelerini kısalt
            tl.islem_ms = 1
        gunluk = CanliCalisma(b, t).calistir()
        self.assertTrue(gunluk_dogrula(b, t, gunluk)["tutarli"])

    def test_bozuk_gunluk_yakalanir(self):
        b, t = oku(os.path.join(KOK, "ornek"))
        gunluk = CanliCalisma(b, t).calistir()
        bozuk = [dict(g) for g in gunluk]
        bozuk[0]["durum"] = "RED" if bozuk[0]["durum"] == "TAMAM" else "TAMAM"
        self.assertFalse(gunluk_dogrula(b, t, bozuk)["tutarli"])
        self.assertFalse(gunluk_dogrula(b, t, gunluk[1:])["tutarli"])


if __name__ == "__main__":
    unittest.main()
