# MeshEye на Linux / Raspberry Pi

## Инсталация с една команда

```bash
curl -fsSL https://raw.githubusercontent.com/nmalinchev-nlm/MeshEye/main/linux/install.sh | sudo bash
```

Скриптът:

1. сваля последната версия от GitHub;
2. пита как да върви — **[1] нативно** (Node.js 22 + systemd услуга, леко — препоръчително за Raspberry Pi) или **[2] Docker** (инсталира Docker, ако го няма);
3. слага права за USB радио (`dialout`), Bluetooth (BlueZ), ако машината има адаптер;
4. пуска MeshEye и го прави да тръгва **сам при всяко включване**;
5. показва адреса: `http://<IP>:8080`.

Опции (след `sudo bash -s --`):

| Опция | Какво прави |
|---|---|
| `--native` / `--docker` | без въпрос за начина |
| `--port 8090` | друг порт |
| `--no-bluetooth` | без Bluetooth |
| `--ref v3.9.5` | точна версия (таг) или клон |
| `--yes` | без никакви въпроси (по подразбиране: нативно) |

Пример: `curl -fsSL …/install.sh | sudo bash -s -- --docker --port 8090`

От изтеглена папка: `sudo bash linux/install.sh` (същите опции).

## Командата `mesheye`

| Команда | |
|---|---|
| `mesheye status` | работи ли, версия, адрес |
| `mesheye logs` | живи логове |
| `sudo mesheye restart` / `stop` / `start` | |
| `sudo mesheye update` | нова версия от GitHub — изборът и данните остават |
| `sudo mesheye pair` | сдвоява Bluetooth радио (веднъж) |
| `sudo mesheye remove` | маха програмата, данните остават (`--purge` трие и тях) |

## Bluetooth

1. Включи радиото, дръж го наблизо, **изключи го от телефона** (официалното приложение).
2. `sudo mesheye pair` → избери номера → въведи PIN-а от екрана на радиото (без екран: `123456`).
3. В MeshEye: **Свържи → USB / COM порт / Bluetooth → „Bluetooth — име“**. Сървърът се свързва сам и пак след рестарт.

Работи и **нативно, и в Docker** — контейнерът ползва Bluetooth-а на хоста през D-Bus (`docker-compose.bluetooth.yml`, без privileged).
Docker Desktop на Windows / macOS няма Bluetooth в контейнерите — там: „Bluetooth през браузъра“ или Windows версията.

## Къде са нещата

| | Нативно | Docker |
|---|---|---|
| Програма | `/opt/mesheye/app` | `/opt/mesheye/src` (образ `okoto-na-mesha`) |
| Данни | `/var/lib/mesheye` | том `mesheye_okoto_data` |
| Автостарт | systemd услуга `mesheye` | Docker `restart: unless-stopped` |
| Избор при инсталацията | `/etc/mesheye/install.conf` | същото |

Частно repo: `GITHUB_TOKEN=<токен> sudo -E bash install.sh`.
