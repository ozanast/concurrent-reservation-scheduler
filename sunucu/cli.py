"""Komut satırı girişi.

  calistir baslangic.json talepler.jsonl            > sonuclar.jsonl   (simülasyon)
  calistir baslangic.json talepler.jsonl --canli    > gunluk.jsonl     (canlı mod)
  calistir baslangic.json talepler.jsonl --dogrula gunluk.jsonl          (günlük denetimi)
  calistir --arayuz [--port 8000]                                       (web arayüzü)

Standart çıktıya yalnızca JSON Lines yazılır; bilgi mesajları standart hataya gider.
"""
from __future__ import annotations

import argparse
import json
import sys

from .canli import CanliCalisma, gunluk_dogrula
from .model import GirdiHatasi, baslangic_oku, talepler_oku
from .simulasyon import simule


def _satir(nesne) -> str:
    return json.dumps(nesne, ensure_ascii=False, separators=(",", ":"))


def main(argv=None) -> int:
    # Windows'ta da \n satır sonu ve UTF-8 yazılsın
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    sys.stderr.reconfigure(encoding="utf-8")

    ap = argparse.ArgumentParser(prog="calistir", description="Kayıt haftası rezervasyon sunucusu")
    ap.add_argument("baslangic", nargs="?")
    ap.add_argument("talepler", nargs="?")
    ap.add_argument("--canli", action="store_true", help="talepleri gerçek iş parçacıklarıyla işle")
    ap.add_argument("--dogrula", metavar="GUNLUK", help="canlı mod günlüğünü yeniden işleyerek denetle")
    ap.add_argument("--arayuz", action="store_true", help="web arayüzünü başlat")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--tarayici-acma", action="store_true", help="arayüzde tarayıcıyı otomatik açma")
    a = ap.parse_args(argv)

    if a.arayuz:
        from .web import sunucuyu_baslat
        sunucuyu_baslat(a.port, tarayici_ac=not a.tarayici_acma)
        return 0

    if not a.baslangic or not a.talepler:
        ap.print_usage(sys.stderr)
        return 2

    try:
        baslangic = baslangic_oku(a.baslangic)
        talepler = talepler_oku(a.talepler)
    except (OSError, ValueError, KeyError) as e:   # GirdiHatasi ve JSON hataları dahil
        print(f"Girdi okunamadı: {e}", file=sys.stderr)
        return 1

    if a.dogrula:
        with open(a.dogrula, encoding="utf-8-sig") as f:
            gunluk = [json.loads(s) for s in f if s.strip()]
        sonuc = gunluk_dogrula(baslangic, talepler, gunluk)
        print(_satir(sonuc))
        return 0 if sonuc["tutarli"] else 1

    if a.canli:
        gunluk = CanliCalisma(baslangic, talepler).calistir()
        for g in gunluk:
            print(_satir(g))
        return 0

    sonuc = simule(baslangic, talepler)
    for s in sonuc["sonuclar"]:
        print(_satir(s))
    print(_satir({"ozet": sonuc["ozet"]}))
    return 0
