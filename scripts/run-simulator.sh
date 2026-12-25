#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
device=${1:?Pass a simulator UDID from xcrun simctl list devices available}
app=dev.texoport.latentmemory
token="$HOME/Library/Application Support/LatentMemory/token"
if [ ! -s "$token" ]; then
    echo 'Run node mac/lm.mjs install --tailscale first.' >&2
    exit 1
fi
xcrun simctl bootstatus "$device" -b
xcodebuild -project LatentMemory.xcodeproj -scheme LatentMemory -configuration Debug \
    -destination "platform=iOS Simulator,id=$device" -derivedDataPath .build/app -quiet build
xcrun simctl install "$device" .build/app/Build/Products/Debug-iphonesimulator/LatentMemory.app
container=$(xcrun simctl get_app_container "$device" "$app" data)
invite="$container/tmp/local-pair"
trap 'rm -f "$invite"' EXIT
install -m 600 "$token" "$invite"
xcrun simctl launch --terminate-running-process "$device" "$app" --pair-local
for i in $(seq 1 100); do
    if [ ! -e "$invite" ]; then exit 0; fi
    sleep 0.1
done
echo 'The app did not consume the local pairing file.' >&2
exit 1
