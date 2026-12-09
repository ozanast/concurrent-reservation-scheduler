#!/bin/sh
# Kullanım:
#   ./calistir.sh baslangic.json talepler.jsonl > sonuclar.jsonl
#   ./calistir.sh baslangic.json talepler.jsonl --canli > gunluk.jsonl
#   ./calistir.sh --arayuz
DIZIN=$(dirname "$0")
PY=""
for aday in python3 python py; do
  if "$aday" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >/dev/null 2>&1; then
    PY=$aday; break
  fi
done
if [ -z "$PY" ]; then echo "Python 3.11 veya üzeri bulunamadı" >&2; exit 1; fi
exec "$PY" "$DIZIN/main.py" "$@"
