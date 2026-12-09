#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
javac --release 8 -d "$tmp" src/DlnaReader.java tests/DlnaReaderTest.java
java -ea -cp "$tmp" org.philips.oled909.DlnaReaderTest
