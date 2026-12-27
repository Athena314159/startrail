#!/bin/bash
set -euo pipefail

if [[ $# != 4 ]]; then
  echo "用法：desktop/build.sh <新建的 .app 路径> <Node 可执行文件> <Node LICENSE> <Playwright node_modules>" >&2
  exit 2
fi

project="$(cd "$(dirname "$0")/.." && pwd)"
app="$1"
node="$2"
license="$3"
dependencies="$4"
arch="$(uname -m)"
if [[ "$app" != *.app || -e "$app" ]]; then
  echo '请选择尚未存在的 .app 输出路径。' >&2
  exit 2
fi

(cd "$project" && npm run build:ui)
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
contents="$staging/Startrail.app/Contents"
resources="$contents/Resources/Startrail"
mkdir -p "$contents/MacOS" "$contents/Helpers" "$resources" "$staging/Startrail.iconset"

cp "$project/desktop/Info.plist" "$contents/Info.plist"
cp "$project/package.json" "$resources/package.json"
cp "$project/desktop/server.mjs" "$resources/desktop-server.mjs"
ditto "$project/src" "$resources/src"
ditto "$project/library" "$resources/library"
mkdir -p "$resources/node_modules" "$resources/scripts"
cp "$project/scripts/login-browser.mjs" "$resources/scripts/"
ditto "$dependencies/playwright" "$resources/node_modules/playwright"
ditto "$dependencies/playwright-core" "$resources/node_modules/playwright-core"
cp "$license" "$contents/Resources/Node-LICENSE.txt"

if [[ "$(lipo -archs "$node")" == "$arch" ]]; then
  cp "$node" "$contents/Helpers/node"
else
  lipo "$node" -thin "$arch" -output "$contents/Helpers/node"
fi
chmod +x "$contents/Helpers/node"
"$contents/Helpers/node" --version

swift "$project/desktop/icon.swift" "$staging/Startrail.iconset"
iconutil -c icns "$staging/Startrail.iconset" -o "$contents/Resources/Startrail.icns"
swiftc -O -target "$arch-apple-macos13.5" -framework AppKit -framework WebKit \
  -framework LocalAuthentication -framework Security "$project/desktop/InstagramAccount.swift" "$project/desktop/InstagramWindow.swift" \
  "$project/desktop/main.swift" -o "$contents/MacOS/Startrail"
swiftc -O -target "$arch-apple-macos13.5" -framework Vision -framework ImageIO \
  "$project/desktop/vision.swift" -o "$contents/Helpers/startrail-vision"
codesign --force --sign - "$contents/Helpers/startrail-vision"
codesign --force --sign - "$contents/Helpers/node"
codesign --force --sign - "$staging/Startrail.app"
codesign --verify --deep --strict "$staging/Startrail.app"
ditto "$staging/Startrail.app" "$app"
