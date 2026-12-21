#!/usr/bin/env bash
# Build an unsigned iPhone IPA on macOS with Xcode.
# Usage: bash scripts/build-unsigned-ipa.sh
set -euo pipefail
cd "$(dirname "$0")/.."

command -v pnpm >/dev/null 2>&1 || {
  echo "pnpm is required. Install pnpm (e.g. corepack enable) and run again."
  exit 1
}
command -v xcodebuild >/dev/null 2>&1 || {
  echo "xcodebuild was not found. This script must run on macOS with Xcode 26 or newer."
  exit 1
}

pnpm install --frozen-lockfile
pnpm exec cap sync ios

xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM="" \
  build

APP_PATH="build/Build/Products/Release-iphoneos/App.app"
test -d "$APP_PATH"
rm -rf Payload App-unsigned.ipa
mkdir -p Payload
ditto "$APP_PATH" "Payload/App.app"
zip -qry App-unsigned.ipa Payload
shasum -a 256 App-unsigned.ipa
echo ""
echo "Unsigned IPA: $(pwd)/App-unsigned.ipa"
