"""Web arayüzünün sunucu tarafı (yalnızca Python standart kütüphanesi).

Tüm zamanlama ve rezervasyon kuralları burada, sunucu tarafında çalışır.
Tarayıcıdaki kod yalnızca dönen sonuçları çizer.

Uç noktalar
  GET  /api/senaryolar        örnek ve test senaryolarını listeler (içerikleriyle)
  POST /api/simule            {baslangic, talepler} -> sonuçlar, parçalar, olay anları
  POST /api/karsilastir       {baslangic, talepler} -> dört politikanın sonuçları
  POST /api/canli             {baslangic, talepler} -> {is_id}; canlı modu arka planda başlatır
  GET  /api/canli/<is_id>     canlı modun ilerlemesi; bitince günlük ve tutarlılık denetimi
"""
from __future__ import annotations

import itertools
import json
import os
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from .canli import CanliCalisma, gunluk_dogrula
from .model import RED, TAMAM, GirdiHatasi, baslangic_dogrula, talepleri_ayristir
from .simulasyon import karsilastir, simule

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARAYUZ = os.path.join(KOK, "arayuz")
TURLER = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".ico": "image/x-icon"}

_canli_isler: dict[str, dict] = {}
_is_sayaci = itertools.count(1)


# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------

def _girdi(govde: dict):
    baslangic = govde.get("baslangic")
    if not isinstance(baslangic, dict):
        raise GirdiHatasi("Başlangıç dosyası seçilmedi")
    baslangic_dogrula(baslangic)
    metin = govde.get("talepler")
    if not isinstance(metin, str) or not metin.strip():
        raise GirdiHatasi("Talep dosyası seçilmedi ya da boş")
    try:
        talepler = talepleri_ayristir(metin)
    except (ValueError, KeyError, TypeError, AttributeError) as e:
        raise GirdiHatasi(f"Talep dosyası okunamadı: {e}") from e
    return baslangic, talepler


def _talep_bilgisi(talepler) -> list[dict]:
    return [{"no": t.no, "varis_ms": t.varis_ms, "islem_ms": t.islem_ms, "tur": t.tur,
             "kullanici": t.kullanici, "istek": t.istek_metni()} for t in talepler]


def _kaynak_bilgisi(baslangic) -> dict:
    return {
        "kaynaklar": [{"id": k["id"], "slot_sayisi": k["slot_sayisi"]} for k in baslangic["kaynaklar"]],
        "kullanicilar": [{"id": u["id"], "rol": u["rol"],
                          "kota": baslangic["roller"].get(u["rol"], {}).get("kota", 0)}
                         for u in baslangic["kullanicilar"]],
    }


def _senaryolar() -> list[dict]:
    klasorler = [("Örnek senaryo (PDF Bölüm 6)", os.path.join(KOK, "ornek"))]
    test_kok = os.path.join(KOK, "testler", "senaryolar")
    if os.path.isdir(test_kok):
        for ad in sorted(os.listdir(test_kok)):
            klasorler.append((ad, os.path.join(test_kok, ad)))
    liste = []
    for ad, klasor in klasorler:
        b, t = os.path.join(klasor, "baslangic.json"), os.path.join(klasor, "talepler.jsonl")
        if os.path.exists(b) and os.path.exists(t):
            with open(b, encoding="utf-8-sig") as fb, open(t, encoding="utf-8-sig") as ft:
                liste.append({"ad": ad, "baslangic": json.load(fb), "talepler": ft.read()})
    return liste


# ---------------------------------------------------------------------------
# İşlemler
# ---------------------------------------------------------------------------

def api_simule(govde: dict) -> dict:
    baslangic, talepler = _girdi(govde)
    sonuc = simule(baslangic, talepler, ayrinti=True)
    sonuc["talepler"] = _talep_bilgisi(talepler)
    sonuc["parametreler"] = {k: baslangic[k] for k in
                             ("politika", "isci_sayisi", "kuantum_ms", "baglam_ms", "yaslanma_ms")}
    sonuc.update(_kaynak_bilgisi(baslangic))
    return sonuc


def api_karsilastir(govde: dict) -> dict:
    baslangic, talepler = _girdi(govde)
    sonuc = karsilastir(baslangic, talepler)
    sonuc["talepler"] = _talep_bilgisi(talepler)
    return sonuc


def api_canli_baslat(govde: dict) -> dict:
    baslangic, talepler = _girdi(govde)
    calisma = CanliCalisma(baslangic, talepler)
    is_id = str(next(_is_sayaci))
    kayit = {"calisma": calisma, "baslangic": baslangic, "talepler": talepler,
             "bitti": False, "hata": None, "dogrulama": None}

    def arka_plan():
        try:
            gunluk = calisma.calistir()
            kayit["dogrulama"] = gunluk_dogrula(baslangic, talepler, gunluk)
        except Exception as e:  # arayüze hatayı göstermek için
            kayit["hata"] = str(e)
        kayit["bitti"] = True

    _canli_isler[is_id] = kayit
    threading.Thread(target=arka_plan, daemon=True).start()
    return {"is_id": is_id, "toplam": len(talepler), "isci_sayisi": baslangic["isci_sayisi"]}


def api_canli_durum(is_id: str) -> dict:
    kayit = _canli_isler.get(is_id)
    if kayit is None:
        raise GirdiHatasi("Böyle bir canlı çalışma yok")
    c: CanliCalisma = kayit["calisma"]
    cevap = {"bitti": kayit["bitti"], "islenen": c.islenen(), "toplam": len(kayit["talepler"]),
             "gecen_ms": c.gecen_ms(), "hata": kayit["hata"]}
    if kayit["bitti"] and c.gunluk is not None:
        cevap["gunluk"] = c.gunluk
        cevap["dogrulama"] = kayit["dogrulama"]
        cevap["tamam"] = sum(1 for g in c.gunluk if g["durum"] == TAMAM)
        cevap["red"] = sum(1 for g in c.gunluk if g["durum"] == RED)
    return cevap


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------

class Isleyici(BaseHTTPRequestHandler):
    server_version = "RezervasyonSunucusu/1.0"

    def log_message(self, *args):   # konsolu kirletme
        pass

    def _json(self, nesne, durum=HTTPStatus.OK):
        veri = json.dumps(nesne, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(durum)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(veri)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(veri)

    def _calistir(self, fonksiyon, *args):
        try:
            self._json(fonksiyon(*args))
        except GirdiHatasi as e:
            self._json({"hata": str(e)}, HTTPStatus.BAD_REQUEST)
        except Exception as e:  # beklenmeyen hata da arayüzde görünsün
            self._json({"hata": f"Sunucu hatası: {e}"}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_GET(self):
        yol = urlparse(self.path).path
        if yol == "/api/senaryolar":
            return self._calistir(_senaryolar)
        if yol.startswith("/api/canli/"):
            return self._calistir(api_canli_durum, yol.rsplit("/", 1)[1])
        self._dosya(yol)

    def do_POST(self):
        yol = urlparse(self.path).path
        uzunluk = int(self.headers.get("Content-Length", 0))
        try:
            govde = json.loads(self.rfile.read(uzunluk) or b"{}")
        except json.JSONDecodeError:
            return self._json({"hata": "İstek gövdesi JSON değil"}, HTTPStatus.BAD_REQUEST)
        islemler = {"/api/simule": api_simule, "/api/karsilastir": api_karsilastir,
                    "/api/canli": api_canli_baslat}
        if yol not in islemler:
            return self._json({"hata": "Bulunamadı"}, HTTPStatus.NOT_FOUND)
        self._calistir(islemler[yol], govde)

    def _dosya(self, yol: str):
        if yol in ("", "/"):
            yol = "/index.html"
        tam = os.path.normpath(os.path.join(ARAYUZ, yol.lstrip("/")))
        if not tam.startswith(ARAYUZ) or not os.path.isfile(tam):
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        with open(tam, "rb") as f:
            veri = f.read()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", TURLER.get(os.path.splitext(tam)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(len(veri)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(veri)


def sunucuyu_baslat(port: int = 8000, tarayici_ac: bool = True) -> None:
    import sys
    sunucu = ThreadingHTTPServer(("127.0.0.1", port), Isleyici)
    adres = f"http://127.0.0.1:{port}/"
    print(f"Arayüz çalışıyor: {adres}  (durdurmak için Ctrl+C)", file=sys.stderr)
    if tarayici_ac:
        threading.Timer(0.5, webbrowser.open, args=(adres,)).start()
    try:
        sunucu.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        sunucu.server_close()
