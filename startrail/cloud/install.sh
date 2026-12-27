#!/usr/bin/env bash
# Install a release previously staged by an authorized administrator.
set -eu
release=$(cd "$(dirname "$0")/.." && pwd)
base=/srv/startrail-studio
case "$release" in "$base"/releases/*) ;; *) exit 2 ;; esac
cd "$release"
test -f cloud/service.mjs
/usr/local/bin/node --disable-warning=ExperimentalWarning --input-type=module -e 'import { openWorkspace } from "./cloud/store.mjs"; const store=openWorkspace(":memory:");if(!store.execute({op:"health"}).ok) process.exit(1);store.close()'
group=$(id -gn "${SUDO_USER:?Run via sudo from the intended operator account}")
[[ "$group" =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ ]]
install -m 0644 cloud/startrail-studio.service /etc/systemd/system/
sed "s/^SocketGroup=.*/SocketGroup=$group/" cloud/startrail-studio.socket > /etc/systemd/system/startrail-studio.socket
ln -s "$release" "$base/.next-$$"
mv -Tf "$base/.next-$$" "$base/current"
systemctl daemon-reload
systemctl enable --now startrail-studio.socket
systemctl restart startrail-studio.service
systemctl is-active startrail-studio.socket startrail-studio.service
