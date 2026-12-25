#!/bin/sh
set -eu
case "$PLATFORM_NAME" in
  iphonesimulator) target=ios-sim-arm64 ;;
  iphoneos) target=ios-arm64 ;;
  *) echo "Unsupported destination $PLATFORM_NAME" >&2; exit 1 ;;
esac
export PATH="$HOME/.blood/bin:/opt/homebrew/bin:$PATH"
cd "$SRCROOT/core"
mkdir -p "$DERIVED_FILE_DIR"
blood build recall --emit staticlib --target "$target" \
  --emit-header "$DERIVED_FILE_DIR/Recall.h" -o "$DERIVED_FILE_DIR/libRecall.a"
