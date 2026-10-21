#!/usr/bin/env bash
# MeshEye — Linux / Raspberry Pi без Docker. От 3.9.5 всичко е в linux/install.sh (тук остава за удобство).
#   sudo bash install-linux-native.sh            = sudo bash linux/install.sh --native
#   sudo bash install-linux-native.sh --remove   = премахване (данните остават)
exec bash "$(cd "$(dirname "$0")" && pwd)/linux/install.sh" --native "$@"
