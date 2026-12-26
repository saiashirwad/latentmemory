#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
device=${1:?Pass a simulator UDID from xcrun simctl list devices available}
app=dev.texoport.latentmemory.space
xcrun simctl bootstatus "$device" -b
xcodebuild -project LatentMemory.xcodeproj -scheme LatentMemory -configuration Debug \
    -destination "platform=iOS Simulator,id=$device" -derivedDataPath .build/app -quiet build
xcrun simctl install "$device" .build/app/Build/Products/Debug-iphonesimulator/LatentMemory.app
container=$(xcrun simctl get_app_container "$device" "$app" data)
invite="$container/tmp/local-speech"
trap 'rm -f "$invite"' EXIT
rm -f "$invite"
nohup node mac/simulator.ts "$invite" </dev/null >.build/simulator-speech.log 2>&1 &
for i in $(seq 1 200); do
    if [ -s "$invite" ]; then break; fi
    sleep 0.1
done
if [ ! -s "$invite" ]; then cat .build/simulator-speech.log >&2; exit 1; fi
xcrun simctl launch --terminate-running-process "$device" "$app" --simulator-speech
for i in $(seq 1 100); do
    if [ ! -e "$invite" ]; then exit 0; fi
    sleep 0.1
done
echo 'The app did not consume the simulator speech configuration.' >&2
exit 1
