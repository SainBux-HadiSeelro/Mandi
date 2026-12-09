#!/usr/bin/env bash
# Export every table of an Access .mdb to CSV (UTF-8) with mdbtools. Work on a COPY of the file.
#   scripts/export-access.sh "HAJIWAJIDDB 2021.mdb" staging/db2022
set -euo pipefail
src="$1"; out="$2"
mkdir -p "$out"
mdb-tables -1 "$src" | while IFS= read -r t; do
  mdb-export "$src" "$t" > "$out/$t.csv"
done
echo "exported $(ls "$out" | wc -l) tables to $out"
