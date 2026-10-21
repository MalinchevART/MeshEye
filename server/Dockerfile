# MeshEye („Окото на Меша“) — Docker image (amd64 / arm64 / armv7 — Raspberry Pi)
# Debian slim (glibc): serialport ships ready binaries for it, no compiler needed
FROM node:22-bookworm-slim
WORKDIR /app

# udev: lets serialport list USB devices with names/VID (falls back to /dev/ttyUSB*/ttyACM* without it)
RUN apt-get update && apt-get install -y --no-install-recommends udev && rm -rf /var/lib/apt/lists/*

# Dependencies. Bluetooth (3.9.5): @stoprocent/noble + dbus-next talk to the HOST's BlueZ over D-Bus
# (docker-compose.bluetooth.yml mounts /run/dbus) — pure JavaScript, nothing is compiled.
# The optional native HCI / USB parts of noble are skipped on purpose (--omit=optional, --ignore-scripts).
COPY package.json ./
RUN node -e "const f='package.json',p=require('./'+f);delete p.optionalDependencies;require('fs').writeFileSync(f,JSON.stringify(p,null,2))" \
 && npm install --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm install --no-save --omit=optional --ignore-scripts --no-audit --no-fund @stoprocent/noble@2.8.0 dbus-next@0.10.2 \
 && npm cache clean --force

COPY . .

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    MESHEYE_DOCKER=1 \
    NOBLE_BINDINGS=dbus
EXPOSE 8080
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
