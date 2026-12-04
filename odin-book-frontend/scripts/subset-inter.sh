#!/usr/bin/env bash
# Regenerates src/assets/fonts/inter-*.woff2 from @fontsource-variable/inter's Latin file:
#   - wght axis limited to 400–800 (the weights the UI uses)
#   - "core": ASCII + the UI's typographic punctuation, on every page load (~18 KB vs 48 KB)
#   - "latin-rest": the rest of fontsource's Latin range, downloaded only when such a character
#     appears (unicode-range in src/styles/fonts.css; keep the ranges there in sync)
# Needs fonttools + brotli: python3 -m venv .venv && .venv/bin/pip install fonttools brotli
set -euo pipefail
cd "$(dirname "$0")/.."
PY=${PYTHON:-python3}
SRC=node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2
OUT=src/assets/fonts
CORE="U+0020-007E,U+00A0,U+00B7,U+2013-2014,U+2018-2019,U+201C-201D,U+2022,U+2026,U+2032-2033,U+2039-203A"
REST="U+0000-001F,U+007F-009F,U+00A1-00B6,U+00B8-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-2012,U+2015-2017,U+201A-201B,U+201E-2021,U+2023-2025,U+2027-2031,U+2034-2038,U+203B-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
FEATURES="kern,liga,calt,ccmp,locl,mark,mkmk,tnum"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"$PY" -m fontTools.varLib.instancer -q "$SRC" wght=400:800 -o "$tmp/inter.ttf"
"$PY" -m fontTools.subset "$tmp/inter.ttf" --unicodes="$CORE" --layout-features="$FEATURES" --flavor=woff2 --output-file="$OUT/inter-core-wght.woff2"
"$PY" -m fontTools.subset "$tmp/inter.ttf" --unicodes="$REST" --layout-features="$FEATURES" --flavor=woff2 --output-file="$OUT/inter-latin-rest-wght.woff2"
ls -l "$OUT"/inter-*.woff2
