#!/usr/bin/env bash
# MeshEye — Docker на Linux / Raspberry Pi. От 3.9.5 всичко е в linux/install.sh (тук остава за удобство).
#   sudo bash start-linux.sh            = sudo bash linux/install.sh --docker
exec bash "$(cd "$(dirname "$0")" && pwd)/linux/install.sh" --docker "$@"
