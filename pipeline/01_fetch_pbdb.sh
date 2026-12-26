#!/bin/sh
# Download the Paleobiology Database tables that the build needs.
# Four large requests, one at a time. Finished files are kept and not fetched again.
set -eu
mkdir -p "$(dirname "$0")/raw/pbdb"
cd "$(dirname "$0")/raw/pbdb"
api=https://paleobiodb.org/data1.2
get() { # name, path and query
  [ -s "$1.tsv.gz" ] && { echo "have $1"; return; }
  echo "fetching $1"
  curl -fsS --compressed --retry 3 --retry-delay 30 "$api/$2" | gzip -6 > "$1.part"
  mv "$1.part" "$1.tsv.gz"
  sleep 5
}
get colls 'colls/list.tsv?all_records&show=loc,strat,env,ref'
get occs  'occs/list.tsv?all_records&show=coords'
get taxa  'taxa/list.tsv?all_taxa&variant=all&show=attr,common'
get refs  'refs/list.tsv?all_records&show=formatted'
date -u +%F > fetched.txt
ls -l
