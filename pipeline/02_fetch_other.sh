#!/bin/sh
# Download the plate models (Zenodo) and the gazetteer (GeoNames). Checksums where the source gives one.
set -eu
mkdir -p "$(dirname "$0")/raw"
cd "$(dirname "$0")/raw"
get() { # url, path, md5 or -
  mkdir -p "$(dirname "$2")"
  if [ ! -s "$2" ]; then echo "fetching $2"; curl -fsSL --retry 3 "$1" -o "$2.part"; mv "$2.part" "$2"; fi
  if [ "$3" != - ]; then
    sum=$( (md5 -q "$2" 2>/dev/null || md5sum "$2" | cut -d' ' -f1) )
    [ "$sum" = "$3" ] || { echo "bad checksum: $2"; exit 1; }
  fi
}
z=https://zenodo.org/api/records
get $z/13635864/files/Merdith_etal_2021_ESR_v1.2.4.zip/content merdith/m.zip 181ab32d1d235a923ee343568731e64a
get $z/10596610/files/Scotese_PaleoAtlas_2016_v3.zip/content paleomap/p.zip d63dcadcc3ad7c7fa80eeab41500d4e5
get $z/5460860/files/Scotese_Wright_2018_Maps_1-88_6minX6min_PaleoDEMS_nc.zip/content paleodem6/d.zip 89eb50d8645707ab221b023078535bda
get https://naciscdn.org/naturalearth/10m/physical/ne_10m_land.zip naturalearth/land.zip -
get https://naciscdn.org/naturalearth/50m/physical/ne_50m_coastline.zip naturalearth/coast.zip -
get https://download.geonames.org/export/dump/cities5000.zip geonames/cities5000.zip -
get https://download.geonames.org/export/dump/countryInfo.txt geonames/countryInfo.txt -
get https://download.geonames.org/export/dump/admin1CodesASCII.txt geonames/admin1.txt -
[ -s intervals.tsv.gz ] || { get 'https://paleobiodb.org/data1.2/intervals/list.tsv?scale=1' intervals.tsv -; gzip -9 intervals.tsv; }
for d in merdith/m paleomap/p paleodem6/d naturalearth/land naturalearth/coast geonames/cities5000; do unzip -qo $d.zip -d "$(dirname $d)/x"; done
