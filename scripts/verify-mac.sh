#!/bin/sh
set -eu
app='artifacts/MathVerse-darwin-arm64/MathVerse.app'
archive='artifacts/MathVerse-macOS-arm64.zip'
codesign --verify --strict --deep "$app"
unzip -tq "$archive"
shasum -a 256 "$archive"
MV_APP="$PWD/$app/Contents/MacOS/MathVerse" node browser/desktop.mjs
