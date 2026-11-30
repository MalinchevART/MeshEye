/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/app.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* [TABLE OF CONTENTS] — search for the section title (the "---------- title ----------" marker):
 *    1. i18n
 *    2. API
 *    3. state
 *    4. actions on a remote node (right panel)
 *    5. MeshCore requests (repeater / room / sensor / companion)
 *    6. version indicator
 *    7. notifications
 *    8. polling
 *    9. tabs
 *   10. top
 *   11. dashboard
 *   12. map (server-side cached tiles → works offline; or an online map loaded by the browser)
 *   13. messages
 *   14. telemetry
 *   15. events
 *   16. settings
 *   17. node list: filters, selection, groups, delete
 *   18. theme cycle
 *   19. render all
 *   20. boot
 */
/* Окото на Меша (Eye of the Mesh) — web UI. BG/EN, офлайн карти, наблюдение. */
'use strict';

const $ = (s) => document.querySelector(s);
const DEMO = new URLSearchParams(location.search).has('demo');
const WEB_VERSION = '3.9.8';   // must equal VERSION in server.js

/* ---------- i18n ---------- */
const T = {
  bg: {
    tab_dash: 'Дашборд', tab_map: 'Карта', tab_msg: 'Съобщения', tab_tel: 'Телеметрия', tab_ev: 'Събития',
    c_total: 'Нодове в мрежата', c_online: 'На линия', c_direct: 'Директно чути', c_low: 'Ниска батерия',
    search: 'Търсене…', f_online: 'на линия', f_fav: 'любими', exp_csv: 'Експорт CSV', exp_json: 'Експорт JSON',
    th_node: 'Нод', th_role: 'Роля', th_batt: 'Батерия', th_volt: 'Напрежение', th_heard: 'Последно чут', th_pos: 'Позиция',
    th_time: 'Време', th_type: 'Тип', th_event: 'Събитие',
    no_data: 'Няма данни — задай нод в Настройки.', no_events: 'Няма събития.',
    node_details: 'Детайли за нод', fit: 'Центрирай', conv_title: 'Канали / разговори', msg_ph: 'Напишете съобщение…', send: 'Изпрати',
    ch_batt: 'Батерия / напрежение', ch_util: 'Канал-времене / въздушно време', ch_env: 'Околна среда',
    ev_title: 'Дневник на събитията', clear: 'Изчисти', settings: 'Настройки', save: 'Запази',
    s_conn: 'Връзка с нода (TCP)', s_port: 'TCP порт', s_host: 'IP адрес / хост на нода', s_auto: 'Автоматично свързване при стартиране',
    s_tiles: 'Офлайн карти', t_quick: 'България · бърза (z6–11)', t_detail: 'България · детайлна (z6–13)', t_stop: 'Стоп', t_del: 'Изтрий офлайн картите',
    tiles_note: 'След деплой картата работи изцяло офлайн. Плочки © OpenStreetMap contributors.',
    s_mon: 'Мониторинг', s_offmin: '„Офлайн“ след (минути без сигнал)', s_lowb: 'Сигнал при батерия под (%)',
    s_about: 'Относно',
    st_off: 'Не е свързан', st_conn: 'Свързан', st_wait: 'Свързване…', btn_disc: 'Прекрати', btn_conn: 'Свържи',
    online: 'на линия', offline: 'офлайн', powered: '⚡ захранване',
    r_now: 'сега', r_sec: 'преди {n} сек', r_min: 'преди {n} мин', r_h: 'преди {n} ч', r_d: 'преди {n} д',
    e_offline: 'офлайн', e_online: 'онлайн', e_lowbatt: 'батерия', e_newnode: 'нов нод', e_sys: 'системно', e_alarm: 'аларма',
    tab_nodes: 'Нодове', tab_client: 'Клиент', soon_group: 'СКОРО',
    s_look: 'Външен вид', s_palette: 'Цветова палитра',
    m_title: 'Свързване', m_online: 'Официален онлайн клиент', m_local: 'Локален клиент (вграден)',
    m_own: 'Собствена връзка', m_proto: 'Протокол', m_comport: 'COM порт (усб/блутут)', m_httpaddr: 'Адрес на нода',
    m_auto: 'Авто: TCP скан + COM портове + Bluetooth', m_excl: 'Внимание: COM портът се държи само от ЕДИН клиент наведнъж — ако вграденият клиент е отворен, първо Disconnector там.', core_soon: 'MeshCore: радио с фърмуер „Companion“ — USB (COM порт или през браузъра), Bluetooth (сдвоено в Windows) или Wi-Fi TCP порт 5000. Контакти, съобщения, сигнал, пакети, батерия.',
    kind_usb: 'USB сериен', kind_bluetooth: 'Bluetooth SPP', kind_other: 'порт',
    auto_running: '⏳ сканирам локалната мрежа…', auto_none: 'не е открит нод на :4403 — провери че нодът е в мрежата', auto_found: 'открити нодове:',
    admin_btn: 'Радио', c_health: 'Здраве на мрежата',
    mi_dash: 'Дашборд', mi_topo: 'Топология', mi_packets: 'Пакети', mi_client: 'Meshtastic клиент', mi_sysadmin: 'Настройки на радиото', rd_refresh: 'Прочети всичко от радиото',
    o_24h: '24 часа', o_7d: '7 дни', o_1m: '1 месец', o_all: 'всички', o_fav: 'Любими', o_g1: 'Група 1', o_g2: 'Група 2', o_nogrp: 'без група', o_1d: '1 ден', o_3d: '3 дни', o_14d: '14 дни', o_never: 'никога', o_1hs: '1 ч', o_6hs: '6 ч', o_24hs: '24 ч', o_30d: '30 дни', o_newtab: 'Отвори в нов таб', o_cldeploy: '⤓ Деплой локален клиент', o_kmc: 'MeshCore (Companion)', o_tusb: 'USB / COM порт / Bluetooth (сдвоено в Windows)', o_tbt: 'Bluetooth през браузъра (резервен начин)', o_thcyan: 'MeshEye (тъмносиньо/циан)', o_thabyss: 'Бездна (дълбоко синьо)', o_thneon: 'Неон (виолетово/магента)', o_thday: 'Ден (светла)',
    g_mon: 'Мониторинг', g_rf: 'Анализ', g_tools: 'Инструменти', g_soon: 'Предстои', mi_help: 'Справка', s_cover: 'Покритие на картата', s_automation: 'Автоматизация', s_backup: 'Архив / възстановяване', g_ctrl: 'Управление', g_auto: 'Автоматизация', g_int: 'Интеграции', g_admin: 'Администрация',
    w_topo_t: 'Mesh Topology — жива топология', w_topo_d: 'Граф на мрежата: кой през кой нод се чува, с цветове по качество на връзката.',
    w_pack_t: 'Анализатор на пакети', w_pack_d: 'Жива лента на всичко, което нодът чуве — протоколи, размери, маршрути.',
    no_msgs: 'Няма съобщения в този разговор.', chan: 'Канал', dm: 'Лични', you: 'Вие',
    tile_hint0: 'офлайн карти: още не деплойнати — Настройки → Офлайн карти',
    tile_hint_n: 'офлайн кеш: {n} плочки ({mb} МБ)', tile_deploying: '⏳ деплой на офлайн карти…',
    tiles_done: 'Готово: +{n} нови плочки', tiles_doing: 'Деплой: {a}/{b} плочки ({p}%)',
    tiles_state: 'Плочки в кеша: {n} ({mb} МБ)', dist_me: 'Разстояние от моя нод',
    notif_title_off: 'Нод офлайн', notif_title_on: 'Нод на линия', notif_title_batt: 'Ниска батерия',
    notif_title_msg: 'Съобщение', last_msgs: 'без съобщения', recs: '{n} записа', wait_tel: 'очакване на телеметрия…',
    mc_act: 'MeshCore заявки', mc_path: 'Път', mc_path_unknown: 'неизвестен (flood)', mc_path_direct: 'директно (0 скока)', mc_pass_ph: 'парола (празно = обща / гост)', mc_pass_saved: 'запазена парола — празно = нея', mc_remember: 'запомни', mc_login: 'Вход', mc_admin: 'админ', mc_guest: 'гост', mc_status: 'Статус', mc_telemetry: 'Телеметрия', mc_trace: 'Trace', mc_resetpath: 'Нулирай пътя', mc_discover: 'Открий път', mc_card: 'Карта на контакта', copied: 'копирана', mc_reset_q: 'Да нулирам ли пътя? Следващото съобщение тръгва като flood и намира нов път.', mc_noise: 'Шумов под', mc_last: 'Последно чут', mc_pk: 'Пакети получени / изпратени', mc_air: 'Ефирно време TX / RX', mc_dups: 'Дубликати flood / direct', mc_queue: 'опашка', mc_errs: 'грешки', mc_defpass: 'MeshCore: обща парола за вход в репитри/стаи (празно = гост)', lpp_temperature: 'Температура', lpp_humidity: 'Влажност', lpp_pressure: 'Налягане', lpp_voltage: 'Напрежение', lpp_current: 'Ток', lpp_illuminance: 'Осветеност', lpp_percentage: 'Процент', lpp_altitude: 'Височина', lpp_gps: 'GPS', lpp_power: 'Мощност', lpp_analog_in: 'Аналогов вход', lpp_digital_in: 'Цифров вход', lpp_concentration: 'Концентрация',
    f_age: 'Чути за', f_group: 'Група', f_net: 'Мрежа', hops_s: 'скока', rsv_tip: 'Резерв = SNR − прагът, под който LoRa вече не може да приеме при този SF (SF7 −7,5 … SF12 −20 dB). ≥ 5 dB добре, 0–5 на ръба, < 0 губи пакети.', f_autodel: 'Авто-триене (без група)', sel_n: 'избрани', sel_to: 'Премести в', sel_apply: 'Приложи',
    sel_del: 'Изтрий избраните', sel_clear: 'Откажи избора', th_group: 'Група', th_heardby: 'Чут от', tp_direct: 'директно чути', tp_relay: 'препредадени', tp_neighbor: 'NeighborInfo', tp_trace: 'Traceroute', tp_path: '◆ MeshCore пътища', tp_relayout: 'Подреди отново',
    tp_legend: 'Линия = двата нода се чуват · цвят по SNR: зелено ≥ 0 dB, жълто −7…0, червено < −7 · дебелина = брой наблюдения · влачи нодовете, колелцето мащабира',
    tp_links: 'Връзки', tp_pick: 'Кликни нод или линия.', map_links: 'Връзки (топология)', mi_rf: 'RF анализ', rf_direct: 'само директно чути (0 хопа)', rf_hist: 'Разпределение на SNR (брой пакети по dB)', rf_rate: 'Чути пакети във времето (по радио)',
    rf_matrix: 'Връзки нод ↔ радио', rf_matrix_d: 'медиана SNR (мин…макс) · RSSI · шум · брой пакети; цвят по SNR', d_nodes: 'Последно чути нодове', d_more: 'всички →',
    src_legend: 'A–D = Meshtastic радио · ◆ = MeshCore радио · M = през MQTT · зелено = чут от това радио до 24 ч',
    tl_add: 'Нод', tl_addbtn: '+ Добави за сравнение', tl_batt: 'Батерия (%)', tl_volt: 'Напрежение (V)', tl_util: 'Канал-времене (%)', tl_air: 'Въздушно време TX (%)',
    tl_snr: 'SNR (dB)', tl_rssi: 'RSSI (dBm)', tl_noise: 'Шум (dBm) — на пакет и шумов под на радиото', tl_env: 'Температура (°C) · влажност (%)',
    act_title: 'Заявки към нода', req_pos: 'Поискай позиция', req_tel: 'Поискай телеметрия', req_env: 'Поискай сензори', req_info: 'Поискай име/инфо',
    req_trace: 'Traceroute', rq_sent: 'изпратено, чакам отговор…', rq_timeout: 'няма отговор', act_pk: 'Пакети от този нод', act_map: 'Покажи на картата',
    tr_there: 'Натам', tr_back: 'Обратно', tr_hops: 'междинни нода', tr_direct: 'директно, без междинни',
    pk_port: 'Тип', pk_node: 'Нод', pk_src: 'Радио', pk_text: 'Текст', pk_enc: 'само криптирани', pk_pause: '⏸ Пауза', pk_from: 'От', pk_to: 'До',
    pk_ch: 'Канал', pk_hops: 'Хопа', pk_size: 'Байта', pk_content: 'Съдържание', pk_detail: 'Детайли на пакета', pk_pick: 'Избери пакет от таблицата.', th_sig: 'Сигнал (SNR · RSSI · шум)', m_dev: 'Устройство (до 4)',
    m_label: 'Име (по желание)', m_net: 'Вид', m_remove: 'Махни устройството', me: 'свързан', new_dev: '+ ново устройство', no_radio: 'няма свързано радио',
    del_q: 'Да изтрия ли {n} нода от списъка?', del_dev_q: 'Да ги изтрия ли и от паметта на свързаното радио (NodeDB)? „Отказ“ = само от списъка.',
    age_g: 'чут до {m} мин', age_y: 'в интервала на автоматичния пакет', age_o: 'пропуснал автоматичния пакет', age_r: 'над 24 ч / 2 интервала', age_n: 'не е чут', nt_ov: 'Обзор', nt_sig: 'Сигнал и телеметрия', nt_act: 'Заявки', nt_note: 'Бележка', nt_rt: 'Маршрут', nt_pk: 'Пакети', nt_tl: 'Хронология', mc_key: 'ключ', hw: 'Хардуер', noise: 'шум', th_hops: 'Скокове', direct: 'директно', air_tx: 'Ефир TX', first_seen: 'Видян за първи път', note_ph: 'Бележка към нода — къде е, чий е, какво да се провери…', note_del: 'Изтрий бележката', note_hint: 'Нод с бележка не се трие автоматично. Бележката се вижда като 📝 в списъка.', save: 'Запиши', lt_title: 'Светлини на нодовете', lt_mt: 'Meshtastic: най-дълъг автоматичен пакет (NodeInfo), часа', lt_mc: 'MeshCore: адверт на репитъра, часа', lt_hint: 'Жълто — в интервала (+10 %), оранжево — пропуснал пакета, червено — над 24 ч или 2 интервала. При над 40 онлайн Meshtastic нода интервалът расте, както във фърмуера.', csv_chat: 'CSV на чата',
    need: 'Въведи адрес на нода.', sending: 'свързване…', send_fail: 'Не е изпратено: ', direct_sub: 'без междинни хопове', mqtt: 'през MQTT',
    dm_btn: 'Лично съобщение', osm_link: 'карта →', km: '{n} км', m: '{n} м', sel_node: 'Изберете нод от таблицата.', gone: 'Нодът вече не съществува.'
  },
  en: {
    tab_dash: 'Dashboard', tab_map: 'Map', tab_msg: 'Messages', tab_tel: 'Telemetry', tab_ev: 'Events',
    c_total: 'Nodes in mesh', c_online: 'Online', c_direct: 'Heard directly', c_low: 'Low battery',
    search: 'Search…', f_online: 'online', f_fav: 'favorites', exp_csv: 'Export CSV', exp_json: 'Export JSON',
    th_node: 'Node', th_role: 'Role', th_batt: 'Battery', th_volt: 'Voltage', th_heard: 'Last heard', th_pos: 'Position',
    th_time: 'Time', th_type: 'Type', th_event: 'Event',
    no_data: 'No data — set a node in Settings.', no_events: 'No events.',
    node_details: 'Node details', fit: 'Fit', conv_title: 'Channels / chats', msg_ph: 'Type a message…', send: 'Send',
    ch_batt: 'Battery / voltage', ch_util: 'Channel util / airtime', ch_env: 'Environment',
    ev_title: 'Event log', clear: 'Clear', settings: 'Settings', save: 'Save',
    s_conn: 'Node connection (TCP)', s_port: 'TCP port', s_host: 'Node IP address / host', s_auto: 'Auto-connect on startup',
    s_tiles: 'Offline maps', t_quick: 'Bulgaria · quick (z6–11)', t_detail: 'Bulgaria · detailed (z6–13)', t_stop: 'Stop', t_del: 'Delete offline maps',
    tiles_note: 'After deploy the map works fully offline. Tiles © OpenStreetMap contributors.',
    s_mon: 'Monitoring', s_offmin: '“Offline” after (minutes without signal)', s_lowb: 'Alert when battery below (%)',
    s_about: 'About',
    st_off: 'Not connected', st_conn: 'Connected', st_wait: 'Connecting…', btn_disc: 'Disconnect', btn_conn: 'Connect',
    online: 'online', offline: 'offline', powered: '⚡ powered',
    r_now: 'now', r_sec: '{n} sec ago', r_min: '{n} min ago', r_h: '{n} h ago', r_d: '{n} d ago',
    e_offline: 'offline', e_online: 'online', e_lowbatt: 'battery', e_newnode: 'new node', e_sys: 'system', e_alarm: 'alarm',
    tab_nodes: 'Nodes', tab_client: 'Client', soon_group: 'SOON',
    s_look: 'Appearance', s_palette: 'Color palette',
    m_title: 'Connect', m_online: 'Official online client', m_local: 'Local client (embedded)',
    m_own: 'Own connection', m_proto: 'Protocol', m_comport: 'COM port (usb/bt)', m_httpaddr: 'Node address',
    m_auto: 'Auto: TCP scan + COM ports + Bluetooth', m_excl: 'Note: a COM port is held by ONE client at a time — if the embedded client is open, press Disconnect there first.', core_soon: 'MeshCore: a radio with “Companion” firmware — USB (COM port or via the browser), Bluetooth (paired in Windows) or Wi-Fi TCP port 5000. Contacts, messages, signal, packets, battery.',
    kind_usb: 'USB serial', kind_bluetooth: 'Bluetooth SPP', kind_other: 'port',
    auto_running: '⏳ scanning local network…', auto_none: 'no node found on :4403 — check the node is on the network', auto_found: 'discovered nodes:',
    admin_btn: 'Radio', c_health: 'Network health',
    mi_dash: 'Dashboard', mi_topo: 'Topology', mi_packets: 'Packets', mi_client: 'Meshtastic client', mi_sysadmin: 'Radio settings', rd_refresh: 'Read everything from radio',
    o_24h: '24 hours', o_7d: '7 days', o_1m: '1 month', o_all: 'all', o_fav: 'Favorites', o_g1: 'Group 1', o_g2: 'Group 2', o_nogrp: 'no group', o_1d: '1 day', o_3d: '3 days', o_14d: '14 days', o_never: 'never', o_1hs: '1 h', o_6hs: '6 h', o_24hs: '24 h', o_30d: '30 days', o_newtab: 'Open in new tab', o_cldeploy: '⤓ Deploy local client', o_kmc: 'MeshCore (Companion)', o_tusb: 'USB / COM port / Bluetooth (paired in Windows)', o_tbt: 'Bluetooth via the browser (fallback)', o_thcyan: 'MeshEye (dark blue/cyan)', o_thabyss: 'Abyss (deep blue)', o_thneon: 'Neon (violet/magenta)', o_thday: 'Day (light)',
    g_mon: 'Monitoring', g_rf: 'Analysis', g_tools: 'Tools', g_soon: 'Coming', mi_help: 'Help', s_cover: 'Map coverage', s_automation: 'Automation', s_backup: 'Backup / restore', g_ctrl: 'Control', g_auto: 'Automation', g_int: 'Integrations', g_admin: 'Administration',
    w_topo_t: 'Mesh Topology — live topology', w_topo_d: 'Mesh graph: who hears whom through which node, colored by link quality.',
    w_pack_t: 'Packet Analyzer', w_pack_d: 'Live stream of everything the node hears — protocols, sizes, routes.',
    no_msgs: 'No messages in this chat.', chan: 'Channel', dm: 'Direct', you: 'You',
    tile_hint0: 'offline maps: not deployed yet — Settings → Offline maps',
    tile_hint_n: 'offline cache: {n} tiles ({mb} MB)', tile_deploying: '⏳ deploying offline maps…',
    tiles_done: 'Done: +{n} new tiles', tiles_doing: 'Deploy: {a}/{b} tiles ({p}%)',
    tiles_state: 'Tiles cached: {n} ({mb} MB)', dist_me: 'Distance from my node',
    notif_title_off: 'Node offline', notif_title_on: 'Node online', notif_title_batt: 'Low battery',
    notif_title_msg: 'Message', last_msgs: 'no messages', recs: '{n} records', wait_tel: 'waiting for telemetry…',
    mc_act: 'MeshCore requests', mc_path: 'Path', mc_path_unknown: 'unknown (flood)', mc_path_direct: 'direct (0 hops)', mc_pass_ph: 'password (empty = common / guest)', mc_pass_saved: 'saved password — empty = use it', mc_remember: 'remember', mc_login: 'Log in', mc_admin: 'admin', mc_guest: 'guest', mc_status: 'Status', mc_telemetry: 'Telemetry', mc_trace: 'Trace', mc_resetpath: 'Reset path', mc_discover: 'Discover path', mc_card: 'Contact card', copied: 'copied', mc_reset_q: 'Reset the path? The next message goes out as flood and finds a new path.', mc_noise: 'Noise floor', mc_last: 'Last heard', mc_pk: 'Packets received / sent', mc_air: 'Air time TX / RX', mc_dups: 'Duplicates flood / direct', mc_queue: 'queue', mc_errs: 'errors', mc_defpass: 'MeshCore: common login password for repeaters/rooms (empty = guest)', lpp_temperature: 'Temperature', lpp_humidity: 'Humidity', lpp_pressure: 'Pressure', lpp_voltage: 'Voltage', lpp_current: 'Current', lpp_illuminance: 'Illuminance', lpp_percentage: 'Percent', lpp_altitude: 'Altitude', lpp_gps: 'GPS', lpp_power: 'Power', lpp_analog_in: 'Analog input', lpp_digital_in: 'Digital input', lpp_concentration: 'Concentration',
    f_age: 'Heard within', f_group: 'Group', f_net: 'Network', hops_s: 'hops', rsv_tip: 'Reserve = SNR − the limit below which LoRa cannot decode at this SF (SF7 −7.5 … SF12 −20 dB). ≥ 5 dB good, 0–5 marginal, < 0 losing packets.', f_autodel: 'Auto-delete (no group)', sel_n: 'selected', sel_to: 'Move to', sel_apply: 'Apply',
    sel_del: 'Delete selected', sel_clear: 'Clear selection', th_group: 'Group', th_heardby: 'Heard by', tp_direct: 'heard directly', tp_relay: 'relayed', tp_neighbor: 'NeighborInfo', tp_trace: 'Traceroute', tp_path: '◆ MeshCore paths', tp_relayout: 'Re-layout',
    tp_legend: 'Line = the two nodes hear each other · colour by SNR: green ≥ 0 dB, yellow −7…0, red < −7 · width = observations · drag nodes, wheel zooms',
    tp_links: 'Links', tp_pick: 'Click a node or a line.', map_links: 'Links (topology)', mi_rf: 'RF analysis', rf_direct: 'directly heard only (0 hops)', rf_hist: 'SNR distribution (packets per dB)', rf_rate: 'Packets heard over time (per radio)',
    rf_matrix: 'Node ↔ radio links', rf_matrix_d: 'median SNR (min…max) · RSSI · noise · packets; colour by SNR', d_nodes: 'Recently heard nodes', d_more: 'all →',
    src_legend: 'A–D = Meshtastic radio · ◆ = MeshCore radio · M = via MQTT · green = heard by that radio within 24 h',
    tl_add: 'Node', tl_addbtn: '+ Add to compare', tl_batt: 'Battery (%)', tl_volt: 'Voltage (V)', tl_util: 'Channel utilization (%)', tl_air: 'Airtime TX (%)',
    tl_snr: 'SNR (dB)', tl_rssi: 'RSSI (dBm)', tl_noise: 'Noise (dBm) — per packet and radio noise floor', tl_env: 'Temperature (°C) · humidity (%)',
    act_title: 'Requests to the node', req_pos: 'Request position', req_tel: 'Request telemetry', req_env: 'Request sensors', req_info: 'Request info',
    req_trace: 'Traceroute', rq_sent: 'sent, waiting…', rq_timeout: 'no answer', act_pk: 'Packets from this node', act_map: 'Show on map',
    tr_there: 'There', tr_back: 'Back', tr_hops: 'hops in between', tr_direct: 'direct, no hops',
    pk_port: 'Type', pk_node: 'Node', pk_src: 'Radio', pk_text: 'Text', pk_enc: 'encrypted only', pk_pause: '⏸ Pause', pk_from: 'From', pk_to: 'To',
    pk_ch: 'Channel', pk_hops: 'Hops', pk_size: 'Bytes', pk_content: 'Content', pk_detail: 'Packet details', pk_pick: 'Pick a packet from the table.', th_sig: 'Signal (SNR · RSSI · noise)', m_dev: 'Device (up to 4)',
    m_label: 'Name (optional)', m_net: 'Kind', m_remove: 'Remove device', me: 'connected', new_dev: '+ new device', no_radio: 'no radio connected',
    del_q: 'Delete {n} nodes from the list?', del_dev_q: 'Also delete them from the connected radio memory (NodeDB)? “Cancel” = list only.',
    age_g: 'heard ≤ {m} min', age_y: 'within the automatic packet interval', age_o: 'missed its automatic packet', age_r: 'over 24 h / 2 intervals', age_n: 'never heard', nt_ov: 'Overview', nt_sig: 'Signal & telemetry', nt_act: 'Requests', nt_note: 'Note', nt_rt: 'Route', nt_pk: 'Packets', nt_tl: 'Timeline', mc_key: 'key', hw: 'Hardware', noise: 'noise', th_hops: 'Hops', direct: 'direct', air_tx: 'Air TX', first_seen: 'First seen', note_ph: 'Note for this node — where it is, whose, what to check…', note_del: 'Delete note', note_hint: 'A node with a note is never auto-deleted. Shown as 📝 in the list.', save: 'Save', lt_title: 'Node lights', lt_mt: 'Meshtastic: longest automatic packet (NodeInfo), hours', lt_mc: 'MeshCore: repeater advert, hours', lt_hint: 'Yellow — within the interval (+10 %), orange — missed it, red — over 24 h or 2 intervals. With more than 40 online Meshtastic nodes the interval grows, like in the firmware.', csv_chat: 'Chat CSV',
    need: 'Enter the node address.', sending: 'connecting…', send_fail: 'Not sent: ', direct_sub: 'no intermediate hops', mqtt: 'via MQTT',
    dm_btn: 'Direct message', osm_link: 'map →', km: '{n} km', m: '{n} m', sel_node: 'Pick a node from the table.', gone: 'Node no longer exists.'
  }
};
let lang = localStorage.getItem('om-lang') || 'bg';
const t = (k, vars) => {
  let s = (T[lang] && T[lang][k]) || T.bg[k] || k;
  if (vars) for (const [v, val] of Object.entries(vars)) s = s.replace('{' + v + '}', val);
  return s;
};
function applyLang() {
  document.documentElement.lang = lang;
  $('#btnLang').textContent = lang === 'bg' ? 'EN' : 'БГ';
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  localStorage.setItem('om-lang', lang);
}

/* ---------- API ---------- */
const jf = (u, body) => fetch(u, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined).then(async r => { const j = await r.json().catch(() => null); if (!r.ok) throw (j || r.status); return j; });
let A = {
  snapshot: () => jf('/api/snapshot'),
  node: (num) => jf('/api/node/' + num),
  sendText: (dest, channel, text, link, extra) => jf('/api/send', Object.assign(link ? { dest, channel, text, link } : { dest, channel, text }, extra || {})),
  connect: (link) => jf('/api/connect', link ? { link } : {}),
  disconnect: (link) => jf('/api/disconnect', link ? { link } : {}),
  linkSave: (p) => jf('/api/links', p),
  linkRemove: (link) => jf('/api/links/remove', { link }),
  nodesGroup: (nums, group) => jf('/api/nodes/group', { nums, group }),
  nodesDelete: (nums, fromDevice) => jf('/api/nodes/delete', { nums, fromDevice }),
  autoClean: (days) => jf('/api/nodes/autoclean', { days }),
  importFavs: (nums) => jf('/api/nodes/import-favs', { nums }),
  nodeRequest: (num, kind, extra) => jf('/api/nodes/request', Object.assign({ num, kind }, extra || {})),
  settingsGet: () => jf('/api/snapshot').then(s => s.settings),
  settingsSave: (p) => jf('/api/settings', p),
  mcAccounts: (p) => jf('/api/mc/accounts', p),
  tilesStatus: () => jf('/api/tiles/status'),
  tilesDeploy: (preset) => jf('/api/tiles/deploy', { preset }),
  tilesCancel: () => jf('/api/tiles/cancel', {}),
  tilesDelete: () => jf('/api/tiles/delete', {}),
  openExternal: (url) => window.open(url, '_blank')
};

/* ---------- state ---------- */
const S = {
  settings: null,
  snap: { state: 'disconnected', nodes: [], channels: [], messages: [], events: [], stats: {}, my: null, ready: false },
  selectedNode: null, conv: 'c0', tab: 'dashboard',
  mapInited: false, mapFitDone: false, charts: {}, teleNum: null, unread: {},
  favs: new Set(),                 // derived from server groups ('fav')
  sel: new Set(),                  // checked rows
  lastEventId: 0, _favsImported: false,
  lastEventId: 0
};
try { S.nodeTab = localStorage.getItem('om-ntab') || 'ov'; } catch (_) { S.nodeTab = 'ov'; }
// favourites live on the server (groups); toggling a star sets/clears the 'fav' group
const toggleFav = async (num) => { const on = !S.favs.has(num); try { await A.nodesGroup([num], on ? 'fav' : null); } catch (_) {} refresh(); };
const saveFavs = () => {};
// status light by time since last heard: green ≤ offline threshold, yellow ≤ 2 h, orange ≤ 24 h, red older, grey never
// the longest automatic packet of the node's network: Meshtastic NodeInfo 3 h (longer when > 40 nodes are online), MeshCore repeater advert 12 h
function beaconSec(n) {
  const st = (S.snap && S.snap.settings) || S.settings || {};
  if (n.net === 'mc') return (st.beaconMcHours || 12) * 3600;
  let h = st.beaconMtHours || 3;
  // counted once per snapshot (was once per node → O(n²) with big meshes)
  if (S._onlineMtSnap !== S.snap) { S._onlineMtSnap = S.snap; S._onlineMt = (S.snap.nodes || []).filter(x => x.online && (x.net || 'mt') === 'mt').length; }
  const online = S._onlineMt;
  if (online > 40) h *= 1 + 0.075 * (online - 40);
  return h * 3600;
}
// green ≤ "offline" threshold · yellow ≤ beacon interval +10 % · orange = missed beacon · red > max(24 h, 2 intervals) · grey = never heard
function ageClass(n) {
  if (n.isMe && n.online) return 'g';
  if (!n.lastHeard) return 'n';
  const d = Math.floor(Date.now() / 1000) - n.lastHeard;
  let g = ((S.settings && S.settings.offlineAfterMin) || 30) * 60, b = beaconSec(n);
  if (n.net === 'mc' && n.mcType >= 2) { g = Math.max(g, 49 * 3600); b = Math.max(b, 49 * 3600); }   // 3.9.8: MeshCore repeaters/rooms/sensors advertise every ~47 h
  return d <= g ? 'g' : d <= b * 1.1 ? 'y' : d <= Math.max(86400, 2 * b) ? 'o' : 'r';
}
// which radio heard the node: A–D (green = within 24 h), M = via MQTT; own radios show their letter
// source badge: letter of the radio; colour/shape by kind — Meshtastic (green box), MeshCore (orange ◆), MQTT (M, violet)
function srcKind(k) {
  if (k === 'M') return 'mqtt';
  const l = (S.snap.links || []).find(x => x.id === k);
  return l && l.kind === 'meshcore' ? 'meshcore' : 'meshtastic';
}
function srcBadge(k, ts, isMe) {
  const kind = srcKind(k);
  const now = Math.floor(Date.now() / 1000);
  const fresh = isMe || (ts && now - ts < 86400);
  const tip = (kind === 'mqtt' ? 'MQTT' : (kind === 'meshcore' ? 'MeshCore ' : 'Meshtastic ') + (lang === 'bg' ? 'радио ' : 'radio ') + k) + (ts && !isMe ? ' · ' + relTime(ts) : '');
  return `<span class="hb k-${kind} ${fresh ? 'on' : ''}" title="${esc(tip)}">${kind === 'meshcore' ? '◆' : ''}${k}</span>`;
}
// which radio(s) heard the node: "A;B", M = via MQTT
function heardBy(n) {
  if (n.isMe) return n.via ? srcBadge(n.via, 0, true) : '';
  const hb = n.heardBy || {};
  return Object.keys(hb).sort((a, b) => (a === 'M') - (b === 'M') || a.localeCompare(b)).map(k => srcBadge(k, hb[k])).join('<span class="hbsep">;</span>');
}
const AGE_COLOR = { g: '#21E66F', y: '#facc15', o: '#fb923c', r: '#ef4444', n: '#556080' };
const groupName = (g) => (S.snap.groupNames && S.snap.groupNames[g]) || ({ fav: 'Любими', g1: 'Група 1', g2: 'Група 2' }[g]) || '';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function relTime(ts) {
  if (!ts) return '—';
  const d = Math.floor(Date.now() / 1000) - ts;
  if (d < 0) return t('r_now');
  if (d < 60) return t('r_sec', { n: d });
  if (d < 3600) return t('r_min', { n: Math.floor(d / 60) });
  if (d < 86400) return t('r_h', { n: Math.floor(d / 3600) });
  return t('r_d', { n: Math.floor(d / 86400) });
}
const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString(lang === 'bg' ? 'bg-BG' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
const num6 = (v) => (v == null ? '—' : (+v).toFixed(2));
// RF triad: SNR · RSSI · noise floor (noise ≈ RSSI − SNR)
function sigText(n) {
  if (n.viaMqtt && n.hopsAway == null) return '<span class="muted">' + esc(t('mqtt')) + '</span>';
  const p = [];
  if (n.snr != null) p.push((+n.snr).toFixed(1) + ' dB');
  if (n.rssi != null) p.push(n.rssi + ' dBm');
  if (n.noise != null) p.push('<span class="muted">шум ' + n.noise + '</span>');
  const hop = n.hopsAway != null && !n.isMe ? ' <span class="muted">· ' + n.hopsAway + ' хоп</span>' : '';
  const rs = n.reserve != null && !n.isMe ? ` <span class="rsv ${n.reserve >= 5 ? 'ok' : n.reserve >= 0 ? 'mid' : 'bad'}" title="${esc(t('rsv_tip'))}">${n.reserve >= 0 ? '+' : ''}${n.reserve} dB</span>` : '';
  return (p.join(' · ') || '—') + rs + hop;
}
const nodeName = (n) => n.name || ('!' + (n.num >>> 0).toString(16));
const battClass = (b) => b == null ? '' : b <= 15 ? 'b-low' : b <= 45 ? 'b-mid' : 'b-ok';
function haversineKm(la1, lo1, la2, lo2) {
  const R = 6371, d = Math.PI / 180;
  const a = Math.sin((la2 - la1) * d / 2) ** 2 + Math.cos(la1 * d) * Math.cos(la2 * d) * Math.sin((lo2 - lo1) * d / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function download(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- actions on a remote node (right panel) ---------- */
const REQS = [
  ['position', 'req_pos'], ['telemetry', 'req_tel'], ['environment', 'req_env'], ['nodeinfo', 'req_info'], ['traceroute', 'req_trace']
];
function reqStatus(n, kind) {
  const r = (n.req || {})[kind];
  if (!r) return '';
  if (r.state === 'sent') return '<span class="rq wait">⏳ ' + esc(t('rq_sent')) + '</span>';
  if (r.state === 'timeout') return '<span class="rq bad">✗ ' + esc(t('rq_timeout')) + '</span>';
  if (r.state === 'err') return '<span class="rq bad">✗ ' + esc(r.detail || '') + '</span>';
  const sig = r.snr != null ? ` · ${(+r.snr).toFixed(1)} dB${r.rssi ? ' · ' + r.rssi + ' dBm' : ''}` : '';
  return '<span class="rq ok">✓ ' + esc(relTime(r.t)) + sig + '</span>';
}
function traceHtml(n) {
  const r = (n.req || {}).traceroute;
  if (!r || r.state !== 'ok' || !r.route) return '';
  const byNum = new Map((S.snap.nodes || []).map(x => [x.num >>> 0, x]));
  const nm = (x) => { const k = byNum.get(x >>> 0); return k ? esc(k.short || k.name) : '!' + (x >>> 0).toString(16); };
  const me = (S.snap.nodes || []).find(x => x.isMe && (!n.via || x.via === n.via)) || (S.snap.nodes || []).find(x => x.isMe);
  const snr = (v) => v == null ? '' : ` <span class="muted">${v} dB</span>`;
  const there = [me ? esc(me.short || me.name) : 'аз'].concat(r.route.map(nm)).concat([esc(n.short || n.name)]);
  const back = [esc(n.short || n.name)].concat((r.routeBack || []).map(nm)).concat([me ? esc(me.short || me.name) : 'аз']);
  const path = (arr, s) => arr.map((x, i) => (i ? ' → ' + snr(s && s[i - 1]) + ' ' : '') + '<b>' + x + '</b>').join('');
  return `<div class="trace"><div><span class="muted">${esc(t('tr_there'))}:</span> ${path(there, r.snrTowards)}</div>`
    + (r.snrBack && r.snrBack.length ? `<div><span class="muted">${esc(t('tr_back'))}:</span> ${path(back, r.snrBack)}</div>` : '')
    + `<div class="muted">${r.route.length ? r.route.length + ' ' + esc(t('tr_hops')) : esc(t('tr_direct'))}</div></div>`;
}
/* ---------- MeshCore requests (repeater / room / sensor / companion) ---------- */
const MC_REQS = {
  1: ['mc_telemetry', 'mc_trace', 'mc_discover', 'mc_resetpath'],
  2: ['mc_login', 'mc_status', 'mc_telemetry', 'mc_trace', 'mc_discover', 'mc_resetpath'],
  3: ['mc_login', 'mc_status', 'mc_telemetry', 'mc_trace', 'mc_discover', 'mc_resetpath'],
  4: ['mc_login', 'mc_telemetry', 'mc_trace', 'mc_discover', 'mc_resetpath']
};
const durTxt = (s) => { if (s == null) return '—'; const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return (d ? d + (lang === 'bg' ? ' д ' : ' d ') : '') + h + (lang === 'bg' ? ' ч ' : ' h ') + m + (lang === 'bg' ? ' мин' : ' min'); };
function mcHopName(num, hash) {
  const k = num && (S.snap.nodes || []).find(x => x.num === num);
  return k ? esc(k.short || k.name) : '<span class="muted">' + esc(hash) + '</span>';
}
// 3.8.6: login accounts — auto (one after another), a chosen account, guest, or test them all
function mcAccOpts(n) {
  const st = S.snap.settings || S.settings || {}, accs = st.mcAccounts || [], B = (b, e) => lang === 'bg' ? b : e;
  const cur = (S.mcAcc || {})[n.num] || 'auto', last = (st.mcNodeAcc || {})[n.num];
  return [`<option value="auto">${B('Автоматично (пробва поред)', 'Automatic (one after another)')}</option>`]
    .concat(accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}${a.empty ? B(' (без парола)', ' (no password)') : ''}${a.id === last ? ' ✓' : ''}</option>`))
    .concat([`<option value="guest">${B('Гост (без парола)', 'Guest (no password)')}</option>`, `<option value="test">🧪 ${B('Пробвай всички', 'Test them all')}</option>`])
    .join('').replace(`value="${cur}"`, `value="${cur}" selected`);
}
function mcLoginStatus(n) {
  const r = (n.req || {}).mc_login;
  if (r && r.state === 'sent' && r.trying) return `<span class="rq wait">⏳ ${lang === 'bg' ? 'проба' : 'try'} ${r.try}/${r.of}: ${esc(r.trying)}</span>`;
  return reqStatus(n, 'mc_login');
}
function mcTestsHtml(n) {
  const r = (n.req || {}).mc_login;
  if (!r || !r.tests || !r.tests.length || !(r.test || r.tests.length > 1)) return '';
  const lbl = { admin: ['ok', lang === 'bg' ? '✓ админ' : '✓ admin'], guest: ['ok', lang === 'bg' ? '✓ гост' : '✓ guest'], wrong: ['bad', lang === 'bg' ? '✗ грешна парола' : '✗ wrong password'], timeout: ['bad', lang === 'bg' ? '✗ няма отговор' : '✗ no answer'], err: ['bad', '✗'] };
  return `<div class="mctests">${r.tests.map(x => { const [c, txt] = lbl[x.res] || ['bad', x.res]; return `<span class="rq ${c}"><b>${esc(x.name)}</b> ${esc(txt)}${x.detail ? ' ' + esc(x.detail) : ''}</span>`; }).join('')}</div>`;
}
function mcActions(n) {
  const can = (S.snap.links || []).some(l => l.kind === 'meshcore' && l.ready);
  const kinds = MC_REQS[n.mcType] || MC_REQS[1];
  const mc = n.mc || {};
  const sset = S.snap.settings || S.settings || {}, saved = (sset.mcSavedPass || []).includes(n.num);
  const path = mc.path == null ? esc(t('mc_path_unknown')) : !mc.path.length ? esc(t('mc_path_direct'))
    : mc.path.map(h => { const hit = (S.snap.nodes || []).filter(x => x.net === 'mc' && x.pubkey && x.pubkey.startsWith(h)); return hit.length === 1 ? esc(hit[0].short || hit[0].name) : '<span class="muted">' + esc(h) + '</span>'; }).join(' → ');
  let h = `<h4 class="acth">◆ ${esc(t('mc_act'))}</h4><div class="row"><span>${esc(t('mc_path'))}</span><span>${path}</span></div><div class="acts">`;
  for (const k of kinds) {
    if (k === 'mc_login') {
      h += `<div class="act mclogin"><input type="password" class="input" id="mcPass" maxlength="15" autocomplete="off" placeholder="${esc(saved ? t('mc_pass_saved') : t('mc_pass_ph'))}" value="${esc((S.mcPass || {})[n.num] || '')}">
        <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcRemember" ${(S.mcRem || {})[n.num] ? 'checked' : ''}> ${esc(t('mc_remember'))}</label>
        <select class="input" id="mcAccSel" title="${lang === 'bg' ? 'С кой акаунт да влезе (Настройки → MeshCore акаунти)' : 'Which account to log in with (Settings → MeshCore accounts)'}">${mcAccOpts(n)}</select>
        <button class="btn small" data-mcreq="mc_login" ${can ? '' : 'disabled'}>${esc(t('mc_login'))}</button>${mcLoginStatus(n)}${mc.login ? ' <span class="badge on">' + esc(mc.login.admin ? t('mc_admin') : t('mc_guest')) + (mc.login.account && mc.login.account !== 'гост' && !/^[0-9a-f]{8}$/.test(mc.login.account) ? ' · ' + esc(mc.login.account) : '') + '</span>' : ''}</div>${mcTestsHtml(n)}`;
    } else h += `<div class="act"><button class="btn small" data-mcreq="${k}" ${can ? '' : 'disabled'}>${esc(t(k))}</button>${reqStatus(n, k)}</div>`;
  }
  h += '</div>';
  h += `<div class="acts2"><button class="btn small" id="btnMcCard">${esc(t('mc_card'))}</button></div><textarea class="input mono" id="mcCardOut" rows="3" readonly hidden></textarea>`;
  const tr = (n.req || {}).mc_trace;
  if (tr && tr.state === 'ok' && tr.hashes) {
    const snr = (v) => v == null ? '' : ` <span class="muted">${v} dB</span>`;
    h += `<div class="trace"><span class="muted">Trace:</span> <b>${esc(t('me'))}</b>` + tr.hashes.map((x, i) => ' → ' + snr(tr.snrs[i]) + ' <b>' + mcHopName(tr.nums[i], x) + '</b>').join('') + (tr.snrs[tr.hashes.length] != null ? ' → ' + snr(tr.snrs[tr.hashes.length]) + ' <b>' + esc(t('me')) + '</b>' : '') + '</div>';
  }
  return h;
}
// MeshCore status / telemetry answers (tab „Сигнал и телеметрия“)
function mcBoxes(n) {
  const mc = n.mc || {};
  let h = '';
  const st = mc.status;
  if (st) {
    const row = (a, b) => `<div class="row"><span>${esc(a)}</span><span>${b}</span></div>`;
    h += `<div class="mcbox"><b>${esc(t('mc_status'))}</b> <span class="muted">${esc(relTime(st.t))}</span>`
      + row(t('th_batt'), st.battMv ? (st.battMv / 1000).toFixed(2) + ' V' : '—')
      + row('Uptime', durTxt(st.uptime))
      + row(t('mc_noise'), st.noiseFloor + ' dBm')
      + row(t('mc_last'), 'RSSI ' + st.lastRssi + ' dBm · SNR ' + st.lastSnr + ' dB')
      + row(t('mc_pk'), st.recv + ' / ' + st.sent + ' <span class="muted">(flood ' + st.recvFlood + '/' + st.sentFlood + ' · direct ' + st.recvDirect + '/' + st.sentDirect + ')</span>')
      + row(t('mc_air'), durTxt(st.airTime) + (st.rxAirTime != null ? ' / ' + durTxt(st.rxAirTime) : '') + (st.uptime ? ' <span class="muted">(' + (st.airTime / st.uptime * 100).toFixed(1) + ' %)</span>' : ''))
      + row(t('mc_dups'), st.floodDups + ' / ' + st.directDups + ' · ' + t('mc_queue') + ' ' + st.txQueue + ' · ' + t('mc_errs') + ' ' + st.errEvents)
      + '</div>';
  }
  const te = mc.tele;
  if (te) {
    const val = (x) => x.type === 'gps' ? x.value.lat + ', ' + x.value.lon + ' · ' + x.value.alt + ' m' : (Array.isArray(x.value) ? x.value.join(' / ') : x.value) + (x.unit ? ' ' + x.unit : '');
    h += `<div class="mcbox"><b>${esc(t('mc_telemetry'))}</b> <span class="muted">${esc(relTime(te.t))}</span>`
      + (te.items.length ? te.items.map(x => `<div class="row"><span>${esc(t('lpp_' + x.type) !== 'lpp_' + x.type ? t('lpp_' + x.type) : x.type)} <span class="muted">#${x.ch}</span></span><span>${esc(val(x))}</span></div>`).join('') : '<div class="muted">—</div>')
      + '</div>';
  }
  return h;
}
function nodeActions(n) {
  if (n.net === 'mc') return mcActions(n);
  const can = S.snap.ready;
  return `<h4 class="acth">${esc(t('act_title'))}</h4><div class="acts">`
    + REQS.map(([k, lab]) => `<div class="act"><button class="btn small" data-req="${k}" ${can ? '' : 'disabled'}>${esc(t(lab))}</button>${reqStatus(n, k)}</div>`).join('')
    + `</div>${traceHtml(n)}`;
}

/* ---------- version indicator ---------- */
function showVersion(srv) {
  const v = srv || WEB_VERSION;
  for (const id of ['#verTop', '#verSide']) { const el = $(id); if (el) el.textContent = 'v' + v; }
  document.querySelectorAll('.verTxt').forEach(el => { el.textContent = 'v' + v; });
  document.querySelectorAll('.verHelp').forEach(el => { el.textContent = 'v' + v; });
  document.title = 'MeshEye v' + v + ' — Окото на Меша';
  const top = $('#verTop');
  if (top && srv && srv !== WEB_VERSION) {
    top.classList.add('warn');
    top.title = (lang === 'bg' ? 'Сървърът е v' + srv + ', страницата е v' + WEB_VERSION + ' — натисни Ctrl+F5' : 'Server v' + srv + ', page v' + WEB_VERSION + ' — press Ctrl+F5');
    top.textContent = 'v' + srv + ' ⟳ Ctrl+F5';
  } else if (top) { top.classList.remove('warn'); top.title = lang === 'bg' ? 'Версия на MeshEye' : 'MeshEye version'; }
}

/* ---------- notifications ---------- */
function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try { new Notification(title, { body }); } catch (_) {}
}

/* ---------- polling ---------- */
async function refresh() {
  try {
    const prevMsgs = S.snap.messages;
    S.snap = await A.snapshot();
    showVersion(S.snap.version);
    S.favs = new Set((S.snap.nodes || []).filter(n => n.group === 'fav').map(n => n.num));
    // one-time move of browser-side favourites (older versions) to the server
    if (!S._favsImported) {
      S._favsImported = true;
      let old = []; try { old = JSON.parse(localStorage.getItem('om-favs') || '[]'); } catch (_) {}
      if (old.length && A.importFavs) { A.importFavs(old).then(() => { try { localStorage.removeItem('om-favs'); } catch (_) {} }).catch(() => {}); }
    }
    if (prevMsgs && prevMsgs.length) { countUnread(prevMsgs, S.snap.messages); if (window.__onMessages) window.__onMessages(prevMsgs, S.snap.messages); }
    // notifications: events not seen before (keyed — several events share the same second)
    const evKey = (e) => e.time + '|' + e.type + '|' + (e.num || '') + '|' + (e.link || '') + '|' + e.text;
    const curEv = S.snap.events || [];
    if (!S.evSeen) S.evSeen = new Set(curEv.map(evKey));
    else {
      const fresh = curEv.filter(e => !S.evSeen.has(evKey(e)));
      fresh.forEach(e => S.evSeen.add(evKey(e)));
      if (S.evSeen.size > 5000) S.evSeen = new Set(curEv.map(evKey));
      if (fresh.length && window.__onEvents) window.__onEvents(fresh);
    }
    renderAll();
  } catch (e) { console.warn('snapshot failed', e); }
}
setInterval(refresh, 10000);
// live bus: the server pushes "something changed" over SSE → refresh right away (debounced)
let _sseT = null;
window.__onSSE = (m) => { if (m && (m.t || m.hello)) { if (_sseT) return; _sseT = setTimeout(() => { _sseT = null; refresh(); }, 400); } };
setInterval(() => { if (S.tab === 'telemetry') updateCharts(); }, 30000);
setInterval(async () => { if (S.tab === 'map') refreshTileHint(); }, 5000);

/* ---------- tabs ---------- */
document.querySelectorAll('#tabs [data-action]').forEach(b => {
  b.addEventListener('click', () => {
    if (b.dataset.action === 'admin') { if (window.__openAdmin) window.__openAdmin(); }
    if (b.dataset.action === 'nodedetails') { document.querySelector('[data-tab="nodes"]').click(); }
  });
});
document.querySelectorAll('#tabs .tab[data-tab]').forEach(b => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#tabs .tab[data-tab]').forEach(x => x.classList.remove('active'));
    document.querySelectorAll('.tabpane').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    $('#tab-' + b.dataset.tab).classList.add('active');
    S.tab = b.dataset.tab;
    if (S.tab === 'map') initMap();
    if (S.tab === 'telemetry') initCharts();
    if (S.tab === 'messages') renderMessages();
    renderAll();
  });
});

/* ---------- top ---------- */
function renderTop() {
  const st = S.snap.state || 'disconnected';
  const pill = $('#connPill');
  pill.className = 'pill ' + (st === 'connected' ? (S.snap.ready ? 'on' : 'wait') : st === 'connecting' ? 'wait' : 'off');
  // which radio we are attached to (active one) — name, short name and how
  const links = S.snap.links || [];
  const act = links.find(l => l.id === S.snap.activeLink) || links[0];
  const how = (l) => l.link === 'ble' || l.serialPath === 'BLE' ? 'Bluetooth LE' : l.link === 'webserial' ? 'USB (браузър)' : l.transport === 'serial' ? 'USB ' + (l.serialPath || '') : l.transport === 'http' ? (l.port === 443 ? 'HTTPS ' : 'HTTP ') + l.host + (l.port && l.port !== 80 && l.port !== 443 ? ':' + l.port : '') : 'TCP ' + l.host + (l.port && l.port !== 4403 && l.port !== 5000 ? ':' + l.port : '');
  // every radio that is connected or connecting — with port / transport
  const live = links.filter(l => l.state && l.state !== 'disconnected');
  const ct = $('#connText');
  if (!live.length) { ct.textContent = ({ connected: t('st_wait'), connecting: t('st_wait'), disconnected: t('st_off') })[st]; ct.title = ''; }
  else {
    ct.innerHTML = live.map(l => {
      const ok = l.state === 'connected' && l.ready;
      const nm = l.node ? (l.node.short || l.node.name || '!' + (l.node.num >>> 0).toString(16)) : (l.label || t('st_wait'));
      return `<span class="cpitem ${ok ? '' : 'wait'}" title="${esc((l.node && l.node.name ? l.node.name + ' · ' : '') + how(l))}"><span class="dot"></span><b>${l.kind === 'meshcore' ? '◆' : ''}${l.id}</b> ${esc(nm)} <small>${esc(how(l))}</small></span>`;
    }).join('');
    ct.title = live.map(l => l.id + ': ' + how(l)).join('\n');
  }
  const chips = $('#linkChips');
  if (chips) {
    // always 4 slots A–D; empty ones open the connect dialog for that slot
    chips.innerHTML = ['A', 'B', 'C', 'D'].map(id => {
      const l = links.find(x => x.id === id);
      if (!l) return `<span class="lchip empty" data-link="new" title="${t('btn_conn')} ${id}">＋ ${id}</span>`;
      const cls = l.state === 'connected' && l.ready ? 'on' : l.state !== 'disconnected' ? 'wait' : '';
      const nm = l.node ? (l.node.short || l.node.name) : (l.label || '—');
      return `<span class="lchip ${cls} ${l.id === S.snap.activeLink ? 'act' : ''}" data-link="${l.id}" title="${esc(how(l))}"><span class="dot"></span><b>${l.kind === 'meshcore' ? '◆' : ''}${l.id}</b> ${esc(nm)}${ipBadge(l)}</span>`;
    }).join('');
    // 3.9.3: MQTT source "M" next to the radios — green connected, yellow connecting / retrying, red error
    const mq = ((S.snap && S.snap.settings) || {}).mqtt;
    if (mq && mq.enabled) {
      const ms = mq.status || {}, cls = ms.state === 'connected' ? 'on' : ms.state === 'error' ? 'bad' : 'wait';
      chips.insertAdjacentHTML('beforeend', `<span class="lchip mqchip ${cls}" data-mq="1" title="${esc('MQTT ' + (mq.host || '') + ' · ' + (ms.state || '') + (ms.error ? ' · ' + ms.error : '') + ' · rx ' + (ms.rx || 0) + ' / tx ' + (ms.tx || 0))}"><span class="dot"></span><b>M</b> ${esc(ms.state === 'connected' ? (ms.rx || 0) + '↓ ' + (ms.tx || 0) + '↑' : ms.state || '')}</span>`);
    }
    chips.querySelectorAll('.lchip[data-mq]').forEach(c => c.addEventListener('click', () => { const b = document.querySelector('#tabs [data-tab="mqtt"]'); if (b) b.click(); }));
    chips.querySelectorAll('.lchip:not([data-mq])').forEach(c => c.addEventListener('click', () => { if (window.__openConnect) window.__openConnect(c.dataset.link); }));
  }
  const bc = $('#btnConnect span'); if (bc) bc.textContent = st === 'disconnected' ? t('btn_conn') : t('btn_disc');
  document.body.classList.toggle('connected', st === 'connected' && !!S.snap.ready);
  const s2 = S.snap.stats || {};
  $('#netStats').textContent = S.snap.ready ? `RX ${s2.rx || 0} · TX ${s2.tx || 0}` : '';
  const sys = $('#sysPill');
  if (sys) {
    const up = S.snap.state === 'connected' && S.snap.ready;
    sys.className = 'pill sys ' + (up ? 'on' : 'off');
    $('#sysText').textContent = up ? 'System Online' : S.snap.state === 'connecting' ? 'Linking…' : 'System Offline';
  }
}
$('#btnConnect').addEventListener('click', async () => {
  if (S.snap.state === 'disconnected') {
    if (window.__openConnect) return window.__openConnect();
    await A.connect();
  } else await A.disconnect();
});
$('#btnLang').addEventListener('click', () => { lang = lang === 'bg' ? 'en' : 'bg'; applyLang(); renderAll(); });

/* ---------- dashboard ---------- */
function renderDashList() {
  const box = $('#dashNodes'); if (!box) return;
  const nowS = Math.floor(Date.now() / 1000);
  const maxAge = +((document.getElementById('fAge') || {}).value || 604800);
  const rows = (S.snap.nodes || []).filter(n => n.isMe || !maxAge || (n.lastHeard && nowS - n.lastHeard <= maxAge))
    .sort((a, b) => (b.isMe ? 1 : 0) - (a.isMe ? 1 : 0) || (b.lastHeard || 0) - (a.lastHeard || 0)).slice(0, 40);
  $('#dashNodesCount').textContent = rows.length;
  box.innerHTML = rows.length ? rows.map(n => {
    const ac = ageClass(n);
    const batt = n.batt == null ? '—' : n.batt === 101 ? '⚡' : n.batt + '%';
    return `<tr data-num="${n.num}"><td><span class="statusdot sd-${ac} ${n.isMe ? 'me' : ''}"></span>${esc(nodeName(n))} <span class="muted">${esc(n.short || '')}</span></td>
      <td>${heardBy(n)}</td><td>${n.isMe ? '<span class="melabel">' + esc(t('me')) + '</span>' : sigText(n)}</td><td>${batt}</td><td>${relTime(n.lastHeard)}</td></tr>`;
  }).join('') : `<tr><td colspan="5" class="empty">${esc(t('no_data'))}</td></tr>`;
  box.querySelectorAll('tr[data-num]').forEach(tr => tr.addEventListener('click', () => { S.selectedNode = +tr.dataset.num; document.querySelector('[data-tab="nodes"]').click(); }));
}
function renderDashboard() {
  if (S.tab === 'dashboard') renderDashList();
  const nodes = S.snap.nodes || [];
  const online = nodes.filter(n => n.online);
  const low = nodes.filter(n => n.batt != null && n.batt !== 101 && n.batt <= ((S.settings && S.settings.lowBatteryPct) || 15));
  $('#stTotal').textContent = nodes.length;
  $('#stOnline').textContent = online.length;
  const direct = online.filter(n => n.hopsAway === 0 && !n.viaMqtt && !n.isMe);
  $('#stDirect').textContent = direct.length;
  $('#stLow').textContent = low.length;
  const health = nodes.length ? Math.round(online.length / nodes.length * 100) : 0;
  if (window.__healthCard) window.__healthCard();      // the health card comes from /api/healthnet (dash.js)
  const setSub = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };
  setSub('#subTotal', nodes.length ? (online.length + ' на линия') : 'очаква връзка');
  setSub('#subOnline', nodes.length ? health + '% от мрежата' : '');
  setSub('#subDirect', t('direct_sub'));
  setSub('#subLow', 'праг ' + ((S.settings && S.settings.lowBatteryPct) || 15) + '%');
  // 3.8.1: the big node table is rebuilt only while it is on screen (1000+ nodes, a snapshot every second)
  if (S.tab !== 'nodes' && S._nodesShown) return;
  S._nodesShown = true;

  const q = ($('#searchBox').value || '').toLowerCase();
  const only = $('#onlyOnline').checked;
  const maxAge = +($('#fAge') ? $('#fAge').value : 0);
  const grp = $('#fGroup') ? $('#fGroup').value : 'all';
  const nowS = Math.floor(Date.now() / 1000);
  const rows = nodes.filter(n =>
    (!only || n.online) &&
    (n.isMe || !maxAge || (n.lastHeard && nowS - n.lastHeard <= maxAge)) &&
    (grp === 'all' || (grp === 'none' ? !n.group : n.group === grp)) &&
    netOk(n) &&
    (!q || (n.name || '').toLowerCase().includes(q) || (n.short || '').toLowerCase().includes(q) || ('!' + (n.num >>> 0).toString(16)).includes(q)));
  // own radios first
  rows.sort((a, b) => (b.isMe ? 1 : 0) - (a.isMe ? 1 : 0));
  S.visibleNodes = rows;   // CSV export takes exactly what the filters show
  // forget selections that are no longer visible
  const vis = new Set(rows.map(n => n.num));
  for (const x of [...S.sel]) if (!vis.has(x)) S.sel.delete(x);

  const tb = $('#nodesBody');
  if (!rows.length) {
    tb.innerHTML = '<tr><td colspan="11" class="empty">' + esc(t('no_data')) + '</td></tr>';
  } else {
    tb.innerHTML = rows.map(n => {
      const batt = n.batt == null ? '—' : n.batt === 101 ? t('powered') : n.batt + '%';
      const bar = (n.batt == null || n.batt === 101) ? '' : `<div class="battbar"><i class="${battClass(n.batt)}" style="width:${Math.min(100, Math.max(0, n.batt))}%"></i></div>`;
      const pos = n.lat != null ? `${n.lat.toFixed(4)}, ${n.lon.toFixed(4)}` : '—';
      const ac = ageClass(n);
      return `<tr data-num="${n.num}" class="${ac === 'r' || ac === 'n' ? 'dim' : ''} ${S.selectedNode === n.num ? 'sel' : ''} ${S.sel.has(n.num) ? 'picked' : ''}">
        <td class="cbcol">${n.isMe ? '' : `<input type="checkbox" data-pick="${n.num}" ${S.sel.has(n.num) ? 'checked' : ''}>`}</td>
        <td><span class="star ${S.favs.has(n.num) ? 'on' : ''}" data-fav="${n.num}" title="${esc(groupName('fav'))}">★</span></td>
        <td><span class="statusdot sd-${ac} ${n.isMe ? 'me' : ''}" title="${esc(t('age_' + ac, { m: (S.settings && S.settings.offlineAfterMin) || 30 }))}"></span>${n.net === 'mc' ? '<span class="mcmark" title="MeshCore">◆</span>' : ''}${esc(nodeName(n))}${n.note ? ` <span class="notemark" title="${esc(n.note)}">📝</span>` : ''} <span class="muted">${esc(n.short || '')}</span>${n.isMe ? `<span class="melabel">${esc(t('me'))}${n.via && (S.snap.links || []).length > 1 ? ' ' + n.via : ''}</span>` : ''}</td>
        <td>${n.group ? `<span class="gbadge ${n.group}">${esc(groupName(n.group))}</span>` : ''}</td>
        <td>${heardBy(n)}</td>
        <td>${esc(n.roleText || '')}</td>
        <td><div class="battcell">${bar}<span>${batt}</span></div></td>
        <td>${num6(n.volt)} V</td>
        <td>${n.isMe ? '<span class="muted">—</span>' : sigText(n)}</td>
        <td>${relTime(n.lastHeard)}</td>
        <td class="muted">${pos}</td></tr>`;
    }).join('');
    tb.querySelectorAll('tr[data-num]').forEach(tr => tr.addEventListener('click', (e) => { if (e.target.closest('input')) return; S.selectedNode = +tr.dataset.num; renderDashboard(); }));
    tb.querySelectorAll('span[data-fav]').forEach(sp => sp.addEventListener('click', (e) => { e.stopPropagation(); toggleFav(+sp.dataset.fav); }));
    tb.querySelectorAll('input[data-pick]').forEach(cb => cb.addEventListener('change', () => {
      const num = +cb.dataset.pick;
      if (cb.checked) S.sel.add(num); else S.sel.delete(num);
      cb.closest('tr').classList.toggle('picked', cb.checked);
      syncSelBar();
    }));
  }
  const all = $('#selAll');
  if (all) { const pickable = rows.filter(n => !n.isMe); all.checked = pickable.length > 0 && pickable.every(n => S.sel.has(n.num)); }
  syncSelBar();
  if ($('#autoDel') && document.activeElement !== $('#autoDel') && S.snap.autoDeleteDays != null) $('#autoDel').value = String(S.snap.autoDeleteDays);
  // group names in the selects follow the server names
  for (const sel of ['#fGroup', '#selGroup']) { const el = $(sel); if (!el) continue; for (const o of el.options) if (['fav', 'g1', 'g2'].includes(o.value)) o.textContent = groupName(o.value); }
  renderNodePanel();
}

async function renderNodePanel() {
  const el = $('#nodeDetails');
  if (!S.selectedNode) { el.innerHTML = '<div class="empty">–</div>'; return; }
  if (document.activeElement && (document.activeElement.id === 'mcPass' || document.activeElement.id === 'mcAccSel' || document.activeElement.id === 'nodeNote')) return;     // do not wipe what is being typed
  const tok = S._np = (S._np || 0) + 1;                  // a slower answer for a previously clicked node must not win
  const full = await A.node(S.selectedNode).catch(() => null);
  if (tok !== S._np) return;
  const n = full || (S.snap.nodes || []).find(x => x.num === S.selectedNode);
  if (!n) { el.innerHTML = '<div class="empty">' + esc(t('gone')) + '</div>'; return; }
  const pos = n.lat != null ? `${n.lat.toFixed(5)}, ${n.lon.toFixed(5)}` : '—';
  let distRow = '';
  const my = S.snap.my ? (S.snap.nodes || []).find(x => x.num === S.snap.my.myNodeNum) : null;
  if (my && my.lat != null && n.lat != null && my.num !== n.num) {
    const km = haversineKm(my.lat, my.lon, n.lat, n.lon);
    distRow = `<div class="row"><span>${esc(t('dist_me'))}</span><span>${km < 1 ? esc(t('m', { n: Math.round(km * 1000) })) : esc(t('km', { n: km.toFixed(1) }))}</span></div>`;
  }
  const ONLINE = t('online'), OFFLINE = t('offline');
  const row = (a, b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
  const tab = S.nodeTab || 'ov';
  const tabs = [['ov', t('nt_ov')], ['sig', t('nt_sig')]].concat(n.isMe ? [] : [['rt', t('nt_rt')]]).concat([['pk', t('nt_pk')], ['tl', t('nt_tl')]]).concat(n.isMe ? [] : [['act', t('nt_act')]]).concat([['note', t('nt_note') + (n.note ? ' •' : '')]]);
  const cur = tabs.some(x => x[0] === tab) ? tab : 'ov';
  let body = '';
  if (cur === 'ov') body = row(esc(t('th_node')), `${n.num >>> 0} (!${(n.num >>> 0).toString(16)})`)
    + row(esc(t('th_role')), esc(n.roleText || '—'))
    + (n.net === 'mc' ? row('MeshCore ' + esc(t('mc_key')), esc(n.pubkey || '—')) : row('MAC', esc(n.mac || '—')))
    + row(esc(t('hw')), esc(n.hwModel || '—'))
    + row(esc(t('th_batt')), n.batt == null ? '—' : n.batt === 101 ? t('powered') : n.batt + '% · ' + num6(n.volt) + ' V')
    + row(esc(t('th_pos')), `${pos} ${n.lat != null ? '<a href="#" id="lnkOsm">' + esc(t('osm_link')) + '</a>' : ''}`)
    + distRow
    + row(esc(t('th_heard')), relTime(n.lastHeard) + ' <span class="muted">(' + esc(t('age_' + ageClass(n), { m: (S.settings && S.settings.offlineAfterMin) || 30 })) + ')</span>')
    + (n.firstSeen ? row(esc(t('first_seen')), relTime(n.firstSeen)) : '')
    + (n.note ? `<div class="notebox">📝 ${esc(n.note)}</div>` : '')
    + `<div class="acts2"><button class="btn small" id="btnNodePk">${esc(t('act_pk'))}</button>${n.lat != null ? `<button class="btn small" id="btnNodeMap">${esc(t('act_map'))}</button>` : ''}</div>`;
  else if (cur === 'sig') body = row('SNR · RSSI · ' + esc(t('noise')), sigText(n))
    + row(esc(t('th_hops')), n.hopsAway == null ? '—' : n.hopsAway === 0 ? esc(t('direct')) : n.hopsAway)
    + row(esc(t('ch_util')), n.chUtil != null ? num6(n.chUtil) + ' %' : '—')
    + row(esc(t('air_tx')), n.airUtilTx != null ? num6(n.airUtilTx) + ' %' : '—')
    + row('Uptime', n.uptime ? durTxt(n.uptime) : '—')
    + (n.local && n.local.noiseFloor != null ? row(esc(t('mc_noise')), n.local.noiseFloor + ' dBm') : '')
    + (n.net === 'mc' ? mcBoxes(n) : '');
  else if (cur === 'act') body = nodeActions(n);
  else if (cur === 'rt' || cur === 'pk' || cur === 'tl') body = `<div id="ntPlus" data-kind="${cur}"><div class="empty">…</div></div>`;
  else body = `<textarea class="input" id="nodeNote" rows="5" maxlength="500" placeholder="${esc(t('note_ph'))}">${esc(n.note || '')}</textarea>
    <div class="frow"><button class="btn small primary" id="btnNoteSave">${esc(t('save'))}</button>${n.note ? `<button class="btn small" id="btnNoteDel">${esc(t('note_del'))}</button>` : ''}<span class="muted" id="noteStat"></span></div>
    <div class="muted">${esc(t('note_hint'))}</div>`;
  el.innerHTML = `
    <h3>${n.net === 'mc' ? '<span class="mcmark">◆</span>' : ''}${esc(nodeName(n))} <span class="muted">${esc(n.short || '')}</span></h3>
    <div class="hbtop"><span class="muted">${esc(t('th_heardby'))}:</span> ${heardBy(n) || '—'}</div>
    <div style="margin:8px 0 10px"><span class="badge ${n.online ? 'on' : 'off'}">${n.online ? '● ' + ONLINE : '○ ' + OFFLINE}</span>
    <span class="star ${S.favs.has(n.num) ? 'on' : ''}" data-favd="${n.num}" style="font-size:18px">★</span></div>
    <div class="ntabs">${tabs.map(([k, l]) => `<button class="ntab ${k === cur ? 'on' : ''}" data-ntab="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="ntbody">${body}</div>
    <div style="margin-top:12px"><button class="btn small primary" id="btnDM">${esc(t('dm_btn'))}</button></div>`;
  el.querySelectorAll('[data-ntab]').forEach(b => b.addEventListener('click', () => { S.nodeTab = b.dataset.ntab; try { localStorage.setItem('om-ntab', S.nodeTab); } catch (_) {} renderNodePanel(); }));
  const np = el.querySelector('#ntPlus'); if (np && window.nodePlus) window.nodePlus(np.dataset.kind, n, np);
  const nt = el.querySelector('#nodeNote');
  if (nt) {
    const put = async (txt) => { try { await jf('/api/nodes/note', { num: n.num, text: txt }); $('#noteStat').textContent = '✓'; await refresh(); } catch (e) { $('#noteStat').textContent = (e && e.error) || 'грешка'; } };
    el.querySelector('#btnNoteSave').addEventListener('click', () => put(nt.value));
    const d = el.querySelector('#btnNoteDel'); if (d) d.addEventListener('click', () => put(''));
  }
  el.querySelectorAll('[data-req]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await A.nodeRequest(n.num, b.dataset.req); } catch (e) { alert((e && e.error) || 'грешка'); }
    renderNodePanel();
  }));
  const pw = el.querySelector('#mcPass'), rem = el.querySelector('#mcRemember');
  if (pw) pw.addEventListener('input', () => { S.mcPass = S.mcPass || {}; S.mcPass[n.num] = pw.value; });
  const asel = el.querySelector('#mcAccSel'); if (asel) asel.addEventListener('change', () => { S.mcAcc = S.mcAcc || {}; S.mcAcc[n.num] = asel.value; });
  if (pw) pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = el.querySelector('[data-mcreq="mc_login"]'); if (b) b.click(); } });
  if (rem) rem.addEventListener('change', () => { S.mcRem = S.mcRem || {}; S.mcRem[n.num] = rem.checked; });
  const cb = el.querySelector('#btnMcCard');
  if (cb) cb.addEventListener('click', async () => {
    const out = el.querySelector('#mcCardOut');
    try { const r = await jf('/api/mc', { op: 'exportContact', num: n.num }); out.value = r.result.card; out.hidden = false; out.select(); try { await navigator.clipboard.writeText(r.result.card); cb.textContent = t('mc_card') + ' ✓ ' + t('copied'); } catch (_) {} }
    catch (e) { out.value = (e && e.error) || 'грешка'; out.hidden = false; }
  });
  el.querySelectorAll('[data-mcreq]').forEach(b => b.addEventListener('click', async () => {
    const kind = b.dataset.mcreq, extra = {};
    if (kind === 'mc_login') {
      extra.password = pw ? pw.value : ''; extra.remember = !!(rem && rem.checked);
      if (!extra.password) delete extra.password;       // empty field → the chosen account (auto: saved → accounts → common → guest)
      const as = el.querySelector('#mcAccSel'); if (as && !extra.password) extra.account = as.value;
      if (pw) { pw.value = ''; S.mcPass = S.mcPass || {}; S.mcPass[n.num] = ''; pw.blur(); }
    }
    if (kind === 'mc_resetpath' && !confirm(t('mc_reset_q'))) return;
    b.disabled = true;
    try { await A.nodeRequest(n.num, kind, extra); } catch (e) { alert((e && e.error) || 'грешка'); }
    renderNodePanel();
  }));
  const bp = el.querySelector('#btnNodePk');
  if (bp) bp.addEventListener('click', () => { window.__pkNode = '!' + (n.num >>> 0).toString(16).padStart(8, '0'); document.querySelector('[data-tab="packets"]').click(); });
  const bm = el.querySelector('#btnNodeMap');
  if (bm) bm.addEventListener('click', () => { document.querySelector('[data-tab="map"]').click(); setTimeout(() => { if (S.map) { S.map.setView([n.lat, n.lon], 14); const mk = S.markers && S.markers.get(n.num); if (mk) mk.openPopup(); } }, 300); });
  const g = $('#lnkOsm');
  if (g) g.addEventListener('click', (e) => { e.preventDefault(); A.openExternal(`https://www.openstreetmap.org/?mlat=${n.lat}&mlon=${n.lon}#map=14/${n.lat}/${n.lon}`); });
  const sd = el.querySelector('[data-favd]');
  if (sd) sd.addEventListener('click', () => toggleFav(+sd.dataset.favd));
  $('#btnDM').addEventListener('click', () => {
    if (n.net === 'mc') {
      const ls = (S.snap.links || []).filter(l => l.kind === 'meshcore');
      const l = ls.find(x => x.id === n.via && x.ready) || ls.find(x => x.ready) || ls[0];
      S.conv = l ? 'q' + l.id + '_' + n.num : 'd' + n.num;
    } else S.conv = 'd' + n.num;
    S.unread[S.conv] = 0;
    document.querySelector('[data-tab="messages"]').click();
  });
}

$('#btnExportNodes').addEventListener('click', () => {
  const bg = lang === 'bg';
  const H = bg ? ['Име', 'Кратко', 'ID', 'Група', 'Роля', 'Хардуер', 'Чут от', 'SNR dB', 'RSSI dBm', 'Шум dBm', 'Скокове', 'Батерия %', 'Напрежение V', 'Натоварване на ефира %', 'Последно чут', 'Ширина', 'Дължина', 'Височина м', 'През MQTT', 'На линия']
    : ['Name', 'Short', 'ID', 'Group', 'Role', 'Hardware', 'Heard by', 'SNR dB', 'RSSI dBm', 'Noise dBm', 'Hops', 'Battery %', 'Voltage V', 'Channel util %', 'Last heard', 'Latitude', 'Longitude', 'Altitude m', 'Via MQTT', 'Online'];
  const fmt = (v, d) => v == null || v === '' ? '' : (typeof v === 'number' ? (d != null ? v.toFixed(d) : String(v)) : String(v)).replace('.', bg ? ',' : '.');
  const dt = (ts) => { if (!ts) return ''; const d = new Date(ts * 1000), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const yes = bg ? 'да' : 'yes', no = bg ? 'не' : 'no';
  const list = S.visibleNodes || S.snap.nodes || [];
  const rows = [H];
  for (const n of list) rows.push([n.name || '', n.short || '', '!' + (n.num >>> 0).toString(16), n.group ? groupName(n.group) : '', n.roleText || '', n.hwModel || '',
    Object.keys(n.heardBy || {}).join(';'), fmt(n.snr, 2), fmt(n.rssi), fmt(n.noise, 1), n.hopsAway ?? '', n.batt === 101 ? (bg ? 'захранване' : 'powered') : fmt(n.batt), fmt(n.volt, 2), fmt(n.chUtil, 1),
    dt(n.lastHeard), n.lat != null ? n.lat.toFixed(5) : '', n.lon != null ? n.lon.toFixed(5) : '', fmt(n.alt), n.viaMqtt ? yes : no, n.online ? yes : no]);
  const d = new Date(), p2 = (x) => String(x).padStart(2, '0');
  download(`mesheye-nodes_${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.csv`, '\ufeff' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  if (window.__toast) window.__toast(bg ? 'CSV е свален' : 'CSV downloaded', (list.length) + (bg ? ' нода (според филтрите)' : ' nodes (as filtered)'), 'ok');
});
$('#btnExportEvents').addEventListener('click', () => download('okoto-na-mesha-events.json', JSON.stringify(window.__evRows || S.snap.events || [], null, 2), 'application/json'));
$('#btnClearEvents').addEventListener('click', async () => { /* upstream has no reset endpoint; clear locally */ S.snap.events = []; renderEvents(); });

/* ---------- map (server-side cached tiles → works offline; or an online map loaded by the browser) ---------- */
// 3.8.3: map providers — the cached one goes through the server (offline-capable), the others are loaded by the browser directly
const MAP_PROV = {
  cache: { bg: 'Офлайн / кеш', en: 'Offline / cache', url: '/api/tile/{z}/{x}/{y}.png', o: { maxZoom: 18, attribution: 'Tiles © Esri · © OpenTopoMap (CC-BY-SA) · © OpenStreetMap contributors' } },
  osm: { bg: 'OpenStreetMap', en: 'OpenStreetMap', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', o: { maxZoom: 19, attribution: '© OpenStreetMap contributors' } },
  topo: { bg: 'Топографска', en: 'Topographic', url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', o: { maxZoom: 17, subdomains: 'abc', attribution: '© OpenTopoMap (CC-BY-SA) · © OpenStreetMap contributors' } },
  sat: { bg: 'Сателит', en: 'Satellite', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', o: { maxZoom: 19, attribution: 'Tiles © Esri — Maxar, Earthstar Geographics' } },
  // 3.8.5: CARTO's dark tiles came back empty for some users — the dark map is OpenStreetMap with a night filter (same detail as OSM)
  dark: { bg: 'Тъмна', en: 'Dark', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', o: { maxZoom: 19, className: 'tiles-night', attribution: '© OpenStreetMap contributors' } }
};
function mapProv() { let k = 'cache'; try { k = localStorage.getItem('om-mapprov') || 'cache'; } catch (_) {} return MAP_PROV[k] ? k : 'cache'; }
function setBaseMap(k) {
  if (!S.map || !MAP_PROV[k]) return;
  if (S.baseLayer) S.map.removeLayer(S.baseLayer);
  S.baseLayer = L.tileLayer(MAP_PROV[k].url, MAP_PROV[k].o).addTo(S.map);
  S.baseLayer.bringToBack();
  try { localStorage.setItem('om-mapprov', k); } catch (_) {}
  const th = $('#tileHint'); if (th) th.hidden = k !== 'cache';     // the offline-tiles hint matters only for the cached map
}
// 3.9.3: "my position" for our radios without GPS — pick it with a click on the map (Settings keeps it)
(function homePosButton() {
  const bar = document.querySelector('#tab-map .mapbar'); if (!bar) return;
  const b = document.createElement('button'); b.className = 'btn small'; b.id = 'btnHomePos';
  const label = () => { const hp = ((S.snap && S.snap.settings) || S.settings || {}).homePos; b.textContent = '📍 ' + (lang === 'bg' ? (hp ? 'Моята позиция ✓' : 'Моята позиция') : (hp ? 'My position ✓' : 'My position')); b.title = lang === 'bg' ? 'Позиция за нашите радиа без GPS (линии, покритие, видимост): клик тук, после клик на картата. Задържи Shift при клика тук, за да я изтриеш.' : 'Position for our radios without GPS (links, coverage, line of sight): click here, then click the map. Shift+click here clears it.'; };
  label(); setInterval(label, 5000);
  bar.insertBefore(b, document.getElementById('btnFitMap'));
  b.addEventListener('click', async (ev) => {
    if (!S.map) return;
    if (ev.shiftKey) { try { S.settings = await A.settingsSave({ homePos: null }); if (S.snap) S.snap.settings = S.settings; } catch (_) {} label(); refresh(); return; }
    b.classList.add('primary'); b.textContent = '📍 ' + (lang === 'bg' ? 'кликни на картата…' : 'click the map…');
    S.map.getContainer().style.cursor = 'crosshair';
    S.map.once('click', async (e) => {
      S.map.getContainer().style.cursor = ''; b.classList.remove('primary');
      try { S.settings = await A.settingsSave({ homePos: { lat: e.latlng.lat, lon: e.latlng.lng } }); if (S.snap) S.snap.settings = S.settings; } catch (_) {}
      label(); await refresh(); if (window.__mapLinks) window.__mapLinks(true); if (window.__covDraw) window.__covDraw();
    });
  });
})();
(function mapProvSelect() {
  const bar = document.querySelector('#tab-map .mapbar'); if (!bar) return;
  const lab = document.createElement('label'); lab.className = 'flt';
  lab.innerHTML = `<span>${lang === 'bg' ? 'Карта' : 'Map'}</span><select id="mapProv" class="input"></select>`;
  bar.insertBefore(lab, bar.firstChild);
  const sel = lab.querySelector('select');
  const fill = () => { sel.innerHTML = Object.entries(MAP_PROV).map(([k, v]) => `<option value="${k}">${esc(lang === 'bg' ? v.bg : v.en)}</option>`).join(''); sel.value = mapProv(); lab.querySelector('span').textContent = lang === 'bg' ? 'Карта' : 'Map'; };
  fill();
  sel.addEventListener('change', () => setBaseMap(sel.value));
  $('#btnLang').addEventListener('click', () => setTimeout(fill, 0));
})();
function initMap() {
  if (S.mapInited || typeof L === 'undefined') return;
  S.mapInited = true;
  S.map = L.map('map', { zoomControl: true }).setView([42.65, 23.35], 10);
  setBaseMap(mapProv());
  S.mapLayer = L.layerGroup().addTo(S.map);
  refreshTileHint();
  renderMap();
  // the map was created in a hidden tab or the window/text size changed → recompute its size
  document.querySelectorAll('#tabs [data-tab="map"]').forEach(b => b.addEventListener('click', () => setTimeout(() => { try { S.map.invalidateSize(); } catch (_) {} }, 80)));
  window.addEventListener('resize', () => { try { S.map.invalidateSize(); } catch (_) {} });
}
async function refreshTileHint() {
  try {
    const st = await A.tilesStatus();
    const el = $('#tileHint'); if (!el) return;
    el.textContent = (st.job && st.job.running) ? t('tile_deploying')
      : st.count ? t('tile_hint_n', { n: st.count, mb: (st.bytes / 1048576).toFixed(1) })
      : t('tile_hint0');
    const bar = $('#tilesProgress'), cancel = $('#btnTilesCancel');
    if (bar) {
      bar.hidden = !(st.job && st.job.running);
      if (st.job && st.job.running) {
        const pct = st.job.total ? Math.round(st.job.done / st.job.total * 100) : 0;
        bar.querySelector('i').style.width = pct + '%';
        $('#tilesStatus').textContent = t('tiles_doing', { a: st.job.done, b: st.job.total, p: pct });
        cancel.hidden = false;
      } else cancel.hidden = true;
    }
  } catch (_) {}
}
// network filter (Nodes tab) — the map follows it too
// a drawable position (bad GPS data must never break the whole map)
const posOk = (n) => n && Number.isFinite(n.lat) && Number.isFinite(n.lon) && Math.abs(n.lat) <= 90 && Math.abs(n.lon) <= 180 && !(Math.abs(n.lat) < 1e-6 && Math.abs(n.lon) < 1e-6);
// IP link quality next to a TCP / HTTP radio chip: avg latency ± jitter, loss
function ipBadge(l) {
  const q = l.ipq; if (!q || q.missing || !q.series) return '';
  const st = (S.snap && S.snap.settings) || {};
  const bad = q.avg == null || q.avg > (st.ipRttMs || 100) || q.jitter > (st.ipJitterMs || 50) || q.loss > (st.ipLossPct ?? 5);
  const tip = (lang === 'bg' ? 'IP връзка с ' : 'IP link to ') + q.host + ': ' + (q.avg == null ? (lang === 'bg' ? 'няма отговор на ping' : 'no ping reply') : q.avg + ' ms, ±' + q.jitter + ' ms, max ' + q.max + ' ms, ' + (lang === 'bg' ? 'загуби ' : 'loss ') + q.loss + ' %');
  return ` <span class="ipq ${bad ? 'bad' : ''}" title="${esc(tip)}">IP ${q.avg == null ? '—' : Math.round(q.avg) + ' ms'}${q.jitter ? ' ±' + Math.round(q.jitter) : ''}${q.loss ? ' · ' + q.loss + '%' : ''}</span>`;
}
function netOk(n) { const v = $('#fNet') ? $('#fNet').value : 'all'; return v === 'all' || (n.net || 'mt') === v; }
// 3.8.5: device filter on the map itself — network, heard by which radio, only online, only heard directly, name
S.mf = { net: 'all', radio: '', online: false, direct: false, q: '' };
try { Object.assign(S.mf, JSON.parse(localStorage.getItem('om-mapfilter') || '{}')); } catch (_) {}
function mapOk(n) {
  const f = S.mf;
  if (f.net !== 'all' && (n.net || 'mt') !== f.net) return false;
  if (f.radio && !(n.heardBy && n.heardBy[f.radio]) && !(n.isMe && (S.snap.links || []).some(l => l.id === f.radio && l.node && l.node.num === n.num))) return false;
  if (f.online && !n.online && !n.isMe) return false;
  if (f.direct && n.hopsAway !== 0 && !n.isMe) return false;
  if (f.q) { const q = f.q.toLowerCase(); if (!((n.name || '').toLowerCase().includes(q) || (n.short || '').toLowerCase().includes(q) || ('!' + (n.num >>> 0).toString(16)).includes(q))) return false; }
  return true;
}
(function mapFilterBar() {
  const bar = document.querySelector('#tab-map .mapbar'); if (!bar) return;
  const row = document.createElement('div'); row.className = 'mapbar mapfilter';
  bar.after(row);
  const B = (b, e) => lang === 'bg' ? b : e;
  const draw = () => {
    const f = S.mf, links = S.snap.links || [];
    row.innerHTML = `<b>${B('Филтър', 'Filter')}</b>
      <span class="seg" id="mfNet"><button data-v="all">${B('всички', 'all')}</button><button data-v="mt">Meshtastic</button><button data-v="mc">◆ MeshCore</button></span>
      <label class="flt"><span>${B('Чути от', 'Heard by')}</span><select id="mfRadio" class="input"><option value="">${B('всяко радио', 'any radio')}</option>${['A', 'B', 'C', 'D'].map(id => { const l = links.find(x => x.id === id); return l ? `<option value="${id}">${l.kind === 'meshcore' ? '◆' : ''}${id}${l.node ? ' · ' + esc(l.node.short || l.node.name || '') : ''}</option>` : ''; }).join('')}</select></label>
      <label class="chk"><input type="checkbox" id="mfOnline"> ${B('само на линия', 'online only')}</label>
      <label class="chk"><input type="checkbox" id="mfDirect"> ${B('само директно чути', 'heard directly only')}</label>
      <input id="mfQ" class="input" type="text" placeholder="${B('име / !id', 'name / !id')}" style="width:170px">
      <button class="btn small" id="mfReset">${B('Изчисти', 'Clear')}</button>
      <span class="muted" id="mfCount"></span>`;
    row.querySelectorAll('#mfNet button').forEach(b => b.classList.toggle('on', b.dataset.v === f.net));
    row.querySelector('#mfRadio').value = links.some(l => l.id === f.radio) ? f.radio : '';
    row.querySelector('#mfOnline').checked = f.online; row.querySelector('#mfDirect').checked = f.direct; row.querySelector('#mfQ').value = f.q;
    // the filter row drives every map layer: markers, links, coverage
    const apply = () => { try { localStorage.setItem('om-mapfilter', JSON.stringify(S.mf)); } catch (_) {} renderMap(); if (window.__mapLinks) window.__mapLinks(); if (window.__covDraw) window.__covDraw(); };
    row.querySelectorAll('#mfNet button').forEach(b => b.addEventListener('click', () => { S.mf.net = b.dataset.v; row.querySelectorAll('#mfNet button').forEach(x => x.classList.toggle('on', x === b)); apply(); }));
    row.querySelector('#mfRadio').addEventListener('change', (e) => { S.mf.radio = e.target.value; apply(); });
    row.querySelector('#mfOnline').addEventListener('change', (e) => { S.mf.online = e.target.checked; apply(); });
    row.querySelector('#mfDirect').addEventListener('change', (e) => { S.mf.direct = e.target.checked; apply(); });
    row.querySelector('#mfQ').addEventListener('input', (e) => { S.mf.q = e.target.value.trim(); apply(); });
    row.querySelector('#mfReset').addEventListener('click', () => { S.mf = { net: 'all', radio: '', online: false, direct: false, q: '' }; draw(); apply(); });
  };
  draw();
  // the radio list follows the connected radios; redraw only when the set changes (keeps typing focus)
  let sig = '';
  setInterval(() => { const s2 = (S.snap.links || []).map(l => l.id + (l.node ? l.node.num : '')).join(','); if (s2 !== sig && document.activeElement !== row.querySelector('#mfQ')) { sig = s2; draw(); } }, 3000);
  $('#btnLang').addEventListener('click', () => setTimeout(draw, 0));
})();
function renderMap() {
  if (!S.mapInited) return;
  S.markers = S.markers || new Map();
  const nodes = (S.snap.nodes || []).filter(n => posOk(n) && mapOk(n));
  const mc0 = $('#mfCount'); if (mc0) mc0.textContent = nodes.length + (lang === 'bg' ? ' на картата' : ' on the map');
  const seen = new Set();
  for (const n of nodes) {
    seen.add(n.num);
    const color = AGE_COLOR[ageClass(n)];
    const mc = n.net === 'mc';
    const style = { radius: n.isMe ? 10 : 8, color: mc ? '#fb923c' : color, weight: mc ? 3 : 2, fillColor: color, fillOpacity: .55 };
    const html = `<b>${mc ? '◆ ' : ''}${esc(nodeName(n))}${n.short ? ' (' + esc(n.short) + ')' : ''}</b><br>${n.online ? '● ' + esc(t('online')) : '○ ' + esc(t('offline'))}<br>${esc(t('th_batt'))}: ${n.batt == null ? '—' : n.batt === 101 ? '⚡' : n.batt + '%'}<br>${sigText(n)}<br>${esc(t('th_heardby'))}: ${heardBy(n) || '—'}<br>${esc(t('th_heard'))}: ${relTime(n.lastHeard)}`;
    try {
      let m = S.markers.get(n.num);
      if (!m) { m = L.circleMarker([n.lat, n.lon], style).addTo(S.mapLayer); m.bindPopup(html); S.markers.set(n.num, m); }
      else { m.setLatLng([n.lat, n.lon]); m.setStyle(style); m.setPopupContent(html); }
    } catch (e) { seen.delete(n.num); }
  }
  for (const [num, m] of S.markers) if (!seen.has(num)) { S.mapLayer.removeLayer(m); S.markers.delete(num); }
  if (nodes.length && !S.mapFitDone) {
    S.mapFitDone = true;
    try { S.map.fitBounds(L.latLngBounds(nodes.map(n => [n.lat, n.lon])).pad(0.25), { maxZoom: 14 }); } catch (_) {}
  }
}
$('#btnFitMap').addEventListener('click', () => {
  const nodes = (S.snap.nodes || []).filter(n => posOk(n) && mapOk(n));
  if (nodes.length && S.map) { try { S.map.invalidateSize(); S.map.fitBounds(L.latLngBounds(nodes.map(n => [n.lat, n.lon])).pad(0.25), { maxZoom: 14 }); } catch (_) {} S.mapFitDone = true; }
});

/* ---------- messages ---------- */
// MeshCore chats are per radio: k<link>_<channel> and q<link>_<contact>; Meshtastic keeps c<channel> / d<node>
const linkById = (id) => (S.snap.links || []).find(l => l.id === id);
const myOfLink = (id) => { const l = linkById(id); return l && l.node ? l.node.num : null; };
function isOutMsg(m) {
  if (m.net === 'mc') return m.from === myOfLink(m.link);
  const my = S.snap.my ? S.snap.my.myNodeNum : null;
  return m.from === my;
}
function convKeyForMsg(m) {
  if (m.net === 'mc') return m.to === 0xFFFFFFFF ? 'k' + m.link + '_' + m.channel : 'q' + m.link + '_' + (isOutMsg(m) ? m.to : m.from);
  const my = S.snap.my ? S.snap.my.myNodeNum : null;
  if (!my || m.to === 0xFFFFFFFF) return 'c' + m.channel;
  if (m.from === my) return 'd' + m.to;
  return 'd' + m.from;
}
function convMeta(key) {
  const nodes = S.snap.nodes || [];
  if (key[0] === 'k' || key[0] === 'q') {
    const [link, x] = key.slice(1).split('_');
    if (key[0] === 'k') {
      const l = linkById(link), ch = l && (l.channels || []).find(c => c.index === +x);
      return { key, title: '◆' + link + ' · ' + t('chan') + ': ' + (ch && ch.name ? ch.name : x), channel: +x, dest: 0xFFFFFFFF, link, mc: true };
    }
    const n = nodes.find(y => y.num === +x);
    return { key, title: '◆' + link + ' · ' + t('dm') + ': ' + (n ? nodeName(n) : '!' + (+x).toString(16)), channel: 0, dest: +x, link, mc: true };
  }
  if (key.startsWith('c')) {
    const idx = +key.slice(1);
    const ch = (S.snap.channels || []).find(c => c.index === idx);
    return { key, title: t('chan') + ': ' + (ch ? (ch.name || (idx === 0 ? 'Primary' : t('chan') + ' ' + idx)) : t('chan') + ' ' + idx), channel: idx, dest: 0xFFFFFFFF };
  }
  const num = +key.slice(1);
  const n = nodes.find(x => x.num === num);
  return { key, title: t('dm') + ': ' + (n ? nodeName(n) : '!' + num.toString(16)), channel: 0, dest: num };
}
function renderMessages() {
  const msgs = S.snap.messages || [];
  const my = S.snap.my ? S.snap.my.myNodeNum : null;
  const convs = [];
  if (S.snap.snapKind !== 'meshcore') for (const ch of (S.snap.channels || [])) convs.push('c' + ch.index);
  for (const l of (S.snap.links || [])) if (l.kind === 'meshcore' && l.channels) for (const ch of l.channels) convs.push('k' + l.id + '_' + ch.index);
  const seen = new Set(convs);
  for (const m of msgs) { const k = convKeyForMsg(m); if (!seen.has(k)) { seen.add(k); convs.push(k); } }
  // 3.8.2: conversations grouped in collapsible blocks — Meshtastic channels / DMs, then per MeshCore radio
  const byConv = new Map();
  for (const m of msgs) { const k = convKeyForMsg(m); if (!byConv.has(k)) byConv.set(k, []); byConv.get(k).push(m); }
  const grpOf = (k) => k[0] === 'c' ? 'mt_c' : k[0] === 'd' ? 'mt_d' : 'mc_' + k.slice(1).split('_')[0] + (k[0] === 'k' ? '_c' : '_d');
  const grpTitle = (g) => g === 'mt_c' ? 'Meshtastic · ' + t('chan') : g === 'mt_d' ? 'Meshtastic · ' + t('dm') : '◆' + g.split('_')[1] + ' MeshCore · ' + (g.endsWith('_c') ? t('chan') : t('dm'));
  const groups = new Map();
  for (const k of convs) { const g = grpOf(k); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); }
  S.grpClosed = S.grpClosed || {};
  const convHtml = (k) => {
    const meta = convMeta(k);
    const conv = byConv.get(k) || [];
    const last = conv[conv.length - 1];
    const unread = S.unread[k] || 0;
    const title = meta.mc ? meta.title.replace(/^◆\w+ · /, '') : meta.title;
    return `<div class="conv ${S.conv === k ? 'sel' : ''}" data-key="${k}">
      <b>${esc(title)}${unread ? `<span class="unread">${unread}</span>` : ''}</b>
      <span>${last ? esc((isOutMsg(last) ? t('you') + ': ' : '') + last.text.slice(0, 40)) : esc(t('last_msgs'))}</span></div>`;
  };
  const cl = $('#convList'), clTop = cl.scrollTop;
  $('#convList').innerHTML = [...groups].map(([g, ks]) => {
    const unr = ks.reduce((a, k) => a + (S.unread[k] || 0), 0);
    const open = !S.grpClosed[g];               // only the user folds or unfolds a group
    return `<details class="convgrp" data-g="${g}" ${open ? 'open' : ''}><summary>${esc(grpTitle(g))}${unr ? `<span class="unr">${unr}</span>` : ''}<span class="cnt">${ks.length}</span></summary>${ks.map(convHtml).join('')}</details>`;
  }).join('');
  cl.scrollTop = clTop;
  cl.querySelectorAll('.convgrp > summary').forEach(sm => sm.addEventListener('click', () => { const d = sm.parentElement; S.grpClosed[d.dataset.g] = d.open; }));
  document.querySelectorAll('#convList .conv').forEach(el => el.addEventListener('click', () => {
    S.conv = el.dataset.key; S.unread[S.conv] = 0; renderMessages();
  }));
  const meta = convMeta(S.conv);
  $('#chatTitle').textContent = meta.title;
  const conv0 = msgs.filter(m => convKeyForMsg(m) === S.conv);
  // 3.8: emoji reactions are shown under the message they answer, not as separate bubbles
  const reacts = new Map(), byId = new Map(conv0.map(m => [m.id, m]));
  for (const m of conv0) if (m.emoji && m.reply && byId.has(m.reply)) { if (!reacts.has(m.reply)) reacts.set(m.reply, []); reacts.get(m.reply).push(m); }
  const conv = conv0.filter(m => !(m.emoji && m.reply && byId.has(m.reply)));
  const whoOf = (m) => { if (isOutMsg(m)) return t('you'); const n = (S.snap.nodes || []).find(x => x.num === m.from); return n ? nodeName(n) : '!' + (m.from >>> 0).toString(16); };
  const mt = !convMeta(S.conv).mc;
  const byNum = new Map((S.snap.nodes || []).map(x => [x.num, x]));
  $('#chatList').innerHTML = conv.map(m => {
    const out = isOutMsg(m);
    const n = m.from ? byNum.get(m.from) : null;
    const who = m.author ? m.author + (n ? ' @ ' + nodeName(n) : '') : n ? nodeName(n) : (m.fromName || '!' + (m.from >>> 0).toString(16));
    const ackTxt = !out ? '' : m.ack === 'ok' ? ' ✓✓' : m.ack === 'sent' ? ' ✓' : m.ack === 'sending' ? ' …' : (m.ack && m.ack.startsWith('err:')) ? ' ✗' : '';
    const sig = (!out && m.snr != null ? ' · SNR ' + m.snr + ' dB' : '') + (!out && m.rssi != null ? ' · RSSI ' + m.rssi : '');
    const hp = !out && m.hops != null ? ' · ' + m.hops + ' ' + t('hops_s') : '';
    const q = m.reply && !m.emoji ? byId.get(m.reply) : null;
    const rs = reacts.get(m.id) || [];
    const grp = {}; for (const r of rs) (grp[r.text] = grp[r.text] || []).push(whoOf(r));
    return `<div class="msg ${out ? 'out' : 'in'}" data-mid="${m.id}">${q ? `<div class="msgquote">↩ <b>${esc(whoOf(q))}</b>: ${esc(q.text.slice(0, 80))}</div>` : m.reply && !m.emoji ? `<div class="msgquote">↩ …</div>` : ''}<span class="mtxt">${esc(m.text)}</span><div class="meta" title="${esc(m.ack && m.ack.startsWith('err:') ? m.ack.slice(4) : '')}">${out ? esc(t('you')) : esc(who)} · ${hhmm(m.time)}${esc(sig + hp)}${ackTxt}</div>
      ${Object.keys(grp).length ? `<div class="msgreacts">${Object.entries(grp).map(([e, w]) => `<span title="${esc(w.join(', '))}">${esc(e)}${w.length > 1 ? ' ' + w.length : ''}</span>`).join('')}</div>` : ''}
      ${mt && m.id ? `<div class="msgacts"><button data-rep="${m.id}" title="${lang === 'bg' ? 'Отговори' : 'Reply'}">↩</button>${['👍', '❤️', '😂', '📡', '✅'].map(e => `<button data-react="${m.id}" data-e="${e}">${e}</button>`).join('')}</div>` : ''}</div>`;
  }).join('') || `<div class="empty">${esc(t('no_msgs'))}</div>`;
  $('#chatList').querySelectorAll('[data-react]').forEach(b => b.addEventListener('click', async () => {
    const meta2 = convMeta(S.conv);
    try { await A.sendText(meta2.dest, meta2.channel, b.dataset.e, meta2.link, { reply: +b.dataset.react, emoji: true }); refresh(); } catch (e) { alert(t('send_fail') + ((e && e.error) || '')); }
  }));
  $('#chatList').querySelectorAll('[data-rep]').forEach(b => b.addEventListener('click', () => { S.replyTo = byId.get(+b.dataset.rep) || null; replyBar(); $('#chatText').focus(); }));
  replyBar();
  const sc = $('#chatScroll');
  const atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  if (atBottom || S._lastConvLen !== conv.length + S.conv) sc.scrollTop = sc.scrollHeight;
  S._lastConvLen = conv.length + S.conv;
}
// unread counters: count messages that arrived since the last snapshot outside the open chat
function countUnread(prev, next) {
  const seen = new Set((prev || []).map(m => m.id + ':' + m.from));
  const my = S.snap.my ? S.snap.my.myNodeNum : null;
  for (const m of next || []) {
    if (seen.has(m.id + ':' + m.from) || isOutMsg(m)) continue;
    const k = convKeyForMsg(m);
    if (k !== S.conv || S.tab !== 'messages') S.unread[k] = (S.unread[k] || 0) + 1;
  }
}
async function sendChat() {
  const inp = $('#chatText'); const text = inp.value.trim();
  if (!text) return;
  const meta = convMeta(S.conv);
  const maxB = meta.mc ? 150 : 200;
  if (new TextEncoder().encode(text).length > maxB) { alert(t('send_fail') + '> ' + maxB + ' байта'); return; }
  const extra = S.replyTo && !meta.mc ? { reply: S.replyTo.id } : null;
  try { await A.sendText(meta.dest, meta.channel, text, meta.link, extra); inp.value = ''; S.replyTo = null; replyBar(); refresh(); }
  catch (e) { alert(t('send_fail') + ((e && e.error) || t('st_off'))); }
}
$('#chatSend').addEventListener('click', sendChat);
// reply bar above the input (3.8)
function replyBar() {
  let bar = document.getElementById('replyBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'replyBar'; bar.className = 'replybar'; const inp = $('#chatText'); inp.parentElement.parentElement.insertBefore(bar, inp.parentElement); }
  if (S.replyTo && convKeyForMsg(S.replyTo) !== S.conv) S.replyTo = null;
  bar.hidden = !S.replyTo;
  if (S.replyTo) { bar.innerHTML = `↩ ${lang === 'bg' ? 'Отговор на' : 'Reply to'}: <b>${esc(S.replyTo.text.slice(0, 80))}</b> <button class="btn small" id="replyX">✕</button>`; bar.querySelector('#replyX').onclick = () => { S.replyTo = null; replyBar(); }; }
}
// CSV of the open chat (opens straight in Excel: BOM, ; separator)
function chatCsv() {
  const msgs = (S.snap.messages || []).filter(m => convKeyForMsg(m) === S.conv);
  const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const nm = (num, m) => { if (isOutMsg(m)) return t('you'); const n = (S.snap.nodes || []).find(x => x.num === num); return m.author || (n ? nodeName(n) : m.fromName || '!' + (num >>> 0).toString(16)); };
  const head = lang === 'bg' ? ['Време', 'От', 'Текст', 'SNR', 'RSSI', 'Скокове', 'Състояние', 'Радио'] : ['Time', 'From', 'Text', 'SNR', 'RSSI', 'Hops', 'Status', 'Radio'];
  const rows = msgs.map(m => [new Date(m.time * 1000).toLocaleString(lang === 'bg' ? 'bg-BG' : 'en-GB'), nm(m.from, m), m.text, m.snr ?? '', m.rssi ?? '', m.hops ?? '', m.ack || '', m.link || ''].map(q).join(';'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + head.map(q).join(';') + '\r\n' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'chat-' + convMeta(S.conv).title.replace(/[^\w\u0400-\u04FF.-]+/g, '_').slice(0, 40) + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
if ($('#btnChatCsv')) $('#btnChatCsv').addEventListener('click', chatCsv);
$('#chatText').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

/* ---------- telemetry ---------- */
function chartColors() {
  const cs = getComputedStyle(document.body);
  const v = (n) => cs.getPropertyValue(n).trim() || '#a08cc0';
  return { text: v('--muted'), grid: v('--border'), accent: v('--accent'), teal: v('--teal'), warn: v('--warn') };
}
// telemetry history lives in telemetry.js (window.__tele)
function initCharts() { if (window.__tele) window.__tele.open(true); }
async function updateCharts() { if (window.__tele) window.__tele.tick(); }

/* ---------- events ---------- */
// server event texts are Bulgarian — English view translates the usual phrases
const EV_EN = [
  [/^Лоша IP връзка с радио/, 'Poor IP link to radio'], [/няма отговор/, 'no answer'], [/, загуби /, ', loss '],
  [/^Радио (◆?[A-D]) (\(.*?\) )?няма връзка/, 'Radio $1 $2has no link'],
  [/ е изгубен от мрежата$/, ' is lost from the mesh'], [/^Шумът при радио (\w) се вдигна:/, 'Noise at radio $1 rose:'], [/над средното за 24 ч/, 'above the 24 h median'],
  [/ \(затворена при рестарт\)/, ' (closed on restart)'], [/ го няма — радиото вероятно е на /, ' is gone — the radio is probably on '], [/\(Windows е сменил номера\)\. Свързвам се там\./, '(Windows changed the number). Connecting there.'],
  [/— на линия/g, '— online'], [/— изгубен от мрежата/g, '— lost from the mesh'], [/^Нов нод открит:/, 'New node found:'],
  [/^Ниска батерия/, 'Low battery'], [/^Свързване \(TCP\) с/, 'Connecting (TCP) to'], [/^Свързване \(USB сериен\) с/, 'Connecting (USB serial) to'],
  [/^Свързване \(HTTP\) с/, 'Connecting (HTTP) to'], [/^Синхронизирано —/, 'Synced —'], [/нода в базата/, 'nodes in the database'],
  [/^Нов опит за свързване след/, 'Reconnecting in'], [/сек \(опит/, 's (attempt'], [/^Грешка при връзката с/, 'Connection error with'],
  [/^Сериен порт/, 'Serial port'], [/^Нодът се рестартира — изтеглям конфигурацията отново\./, 'The node rebooted — downloading the config again.'],
  [/^HTTP връзката прекъсна\./, 'HTTP connection lost.'], [/^Не е зададен адрес на нод\./, 'No node address set.'], [/^Не е избран сериен порт\./, 'No serial port selected.']
];
function trEv(text) { if (lang !== 'en' || !text) return text; let r = text; for (const [re, en] of EV_EN) r = r.replace(re, en); return r; }
window.__trEv = trEv;
function renderEvents() {
  if (window.__evRender) return window.__evRender();
  const ev = (S.snap.events || []).slice().reverse();
  $('#eventsBody').innerHTML = ev.length ? ev.map(x => `<tr>
    <td class="muted">${hhmm(x.time)}</td>
    <td class="ev-${x.type}">${esc(t('e_' + x.type) || x.type)}</td>
    <td>${esc(trEv(x.text))}</td></tr>`).join('') : `<tr><td colspan="3" class="empty">${esc(t('no_events'))}</td></tr>`;
}

/* ---------- settings ---------- */
async function openSettings() {
  $('#setHost').value = (S.settings && S.settings.host) || '';
  $('#setPort').value = (S.settings && S.settings.port) || 4403;
  $('#setAutoConnect').checked = !!(S.settings && S.settings.autoConnect);
  $('#setOffline').value = (S.settings && S.settings.offlineAfterMin) || 30;
  $('#setLowBatt').value = (S.settings && S.settings.lowBatteryPct) ?? 15;
  refreshTileHint();
  $('#modalSettings').hidden = false;
}
// MeshCore common login password (Settings window); the server never sends the password back
function buildMcPassBlock() {
  const old = document.querySelector('.set-mcpass'); if (old) old.remove();
  const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
  const sec = document.createElement('div'); sec.className = 'set-mcpass';
  const isSet = !!((S.snap && S.snap.settings) || S.settings || {}).mcDefaultPassSet;
  sec.innerHTML = `<h3>◆ MeshCore</h3><div class="frow"><label style="flex:1"><span>${esc(t('mc_defpass'))}</span><input type="password" class="input" id="setMcPass" maxlength="15" autocomplete="off" placeholder="${isSet ? (lang === 'bg' ? 'зададена — нова стойност я сменя' : 'set — a new value replaces it') : (lang === 'bg' ? 'не е зададена (гост)' : 'not set (guest)')}"></label>
    <button class="btn small" id="setMcPassSave">${lang === 'bg' ? 'Запиши' : 'Save'}</button><button class="btn small" id="setMcPassClear" ${isSet ? '' : 'disabled'}>${lang === 'bg' ? 'Изчисти' : 'Clear'}</button></div>`;
  const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
  body.insertBefore(sec, about || null);
  const put = async (v) => { S.settings = await A.settingsSave({ mcDefaultPass: v }); if (S.snap) S.snap.settings = S.settings; buildMcPassBlock(); };
  sec.querySelector('#setMcPassSave').addEventListener('click', () => { const v = sec.querySelector('#setMcPass').value; if (v) put(v); });
  sec.querySelector('#setMcPassClear').addEventListener('click', () => put(''));
  // 3.8.6: several login accounts (name + password), tried in this order by "Automatic"; passwords stay on the server
  const B = (b, e) => lang === 'bg' ? b : e;
  const accs = (((S.snap && S.snap.settings) || S.settings || {}).mcAccounts) || [];
  const box = document.createElement('div'); box.className = 'mcaccs';
  box.innerHTML = `<div class="muted" style="margin:10px 0 6px">${B('Акаунти за вход в репитри и стаи — „Автоматично“ ги пробва поред: запазената за нода парола → акаунта, който е влизал последно → тези тук → общата парола → гост. Паролите не излизат към браузъра.', 'Login accounts for repeaters and rooms — “Automatic” tries them in order: the node’s saved password → the account that got in last → these → the common password → guest. Passwords never reach the browser.')}</div>
    ${accs.length ? accs.map((a, i) => `<div class="frow mcacc" data-id="${esc(a.id)}"><b style="flex:1">${i + 1}. ${esc(a.name)}</b><span class="muted">${a.empty ? B('без парола', 'no password') : '••••••'}</span>
      <input type="password" class="input" maxlength="15" autocomplete="off" placeholder="${B('нова парола', 'new password')}" style="width:150px"><button class="btn small" data-a="pw">${B('Смени', 'Change')}</button>
      <button class="btn small" data-a="up" ${i ? '' : 'disabled'}>▲</button><button class="btn small" data-a="down" ${i < accs.length - 1 ? '' : 'disabled'}>▼</button><button class="btn small" data-a="rm">✕</button></div>`).join('') : `<div class="muted">${B('Няма добавени акаунти.', 'No accounts yet.')}</div>`}
    <div class="frow"><input class="input" id="mcAccName" maxlength="32" placeholder="${B('име (напр. Клуб, Админ)', 'name (e.g. Club, Admin)')}" style="flex:1"><input type="password" class="input" id="mcAccPass" maxlength="15" autocomplete="off" placeholder="${B('парола (празно = без)', 'password (empty = none)')}" style="flex:1"><button class="btn small" id="mcAccAdd" ${accs.length >= 8 ? 'disabled' : ''}>＋ ${B('Добави', 'Add')}</button></div>`;
  sec.appendChild(box);
  const run = async (p) => { try { S.settings = await A.mcAccounts(p); if (S.snap) S.snap.settings = S.settings; buildMcPassBlock(); } catch (e) { alert((e && e.error) || 'грешка'); } };
  box.querySelector('#mcAccAdd').addEventListener('click', () => { const nm = box.querySelector('#mcAccName').value.trim(); if (!nm) return box.querySelector('#mcAccName').focus(); run({ action: 'add', name: nm, password: box.querySelector('#mcAccPass').value }); });
  box.querySelectorAll('.mcacc').forEach(r => r.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    const id = r.dataset.id, a = b.dataset.a;
    if (a === 'rm') { if (confirm(B('Да махна ли акаунта?', 'Remove the account?'))) run({ action: 'remove', id }); }
    else if (a === 'up' || a === 'down') run({ action: 'move', id, dir: a === 'up' ? -1 : 1 });
    else if (a === 'pw') { const v = r.querySelector('input').value; if (v) run({ action: 'update', id, password: v }); else if (confirm(B('Полето е празно — акаунтът да остане без парола?', 'The field is empty — leave the account without a password?'))) run({ action: 'update', id, clearPass: true }); }
  })));
}
// node lights: beacon intervals per network (Settings window)
function buildLightsBlock() {
  const old = document.querySelector('.set-lights'); if (old) old.remove();
  const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
  const st = (S.snap && S.snap.settings) || S.settings || {};
  const sec = document.createElement('div'); sec.className = 'set-lights';
  sec.innerHTML = `<h3>${esc(t('lt_title'))}</h3><div class="frow">
    <label style="flex:1"><span>${esc(t('lt_mt'))}</span><input class="input" type="number" id="setBcMt" min="1" max="48" step="0.5" value="${st.beaconMtHours || 3}"></label>
    <label style="flex:1"><span>${esc(t('lt_mc'))}</span><input class="input" type="number" id="setBcMc" min="3" max="168" value="${st.beaconMcHours || 12}"></label>
    <button class="btn small" id="setBcSave" style="align-self:flex-end">${esc(t('save'))}</button></div><div class="muted">${esc(t('lt_hint'))}</div>`;
  const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
  body.insertBefore(sec, about || null);
  sec.querySelector('#setBcSave').addEventListener('click', async () => {
    S.settings = await A.settingsSave({ beaconMtHours: +sec.querySelector('#setBcMt').value, beaconMcHours: +sec.querySelector('#setBcMc').value });
    if (S.snap) S.snap.settings = S.settings;
    buildLightsBlock(); renderAll();
  });
}
// alarm thresholds (Settings window)
function buildAlarmBlock() {
  const old = document.querySelector('.set-alarms'); if (old) old.remove();
  const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
  const st = (S.snap && S.snap.settings) || S.settings || {};
  const sec = document.createElement('div'); sec.className = 'set-alarms';
  sec.innerHTML = `<h3>${lang === 'bg' ? 'Аларми' : 'Alarms'}</h3><div class="frow">
    <label style="flex:1"><span>${lang === 'bg' ? 'Радио без връзка (USB), сек' : 'Radio without link (USB), s'}</span><input class="input" type="number" id="setAlUsb" min="5" max="600" value="${st.alarmUsbSec || 20}"></label>
    <label style="flex:1"><span>${lang === 'bg' ? 'Радио без връзка (TCP / HTTP), сек' : 'Radio without link (TCP / HTTP), s'}</span><input class="input" type="number" id="setAlIp" min="10" max="600" value="${st.alarmIpSec || 45}"></label>
    <label style="flex:1"><span>${lang === 'bg' ? 'Шумът се вдигна с, dB (0 = изкл.)' : 'Noise rose by, dB (0 = off)'}</span><input class="input" type="number" id="setAlNoise" min="0" max="30" value="${st.noiseRiseDb ?? 6}"></label>
    <button class="btn small" id="setAlSave" style="align-self:flex-end">${esc(t('save'))}</button></div>
    <div class="muted">${lang === 'bg' ? 'Алармите са в „Събития“ → Аларми; ниска батерия и изгубен нод — за собствените радиа и нодовете в група. След ръчно „Изключи“ няма аларма.' : 'Alarms are in “Events” → Alarms; low battery and lost node — for own radios and grouped nodes. No alarm after a manual Disconnect.'}</div>`;
  const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
  body.insertBefore(sec, about || null);
  sec.querySelector('#setAlSave').addEventListener('click', async () => {
    S.settings = await A.settingsSave({ alarmUsbSec: +sec.querySelector('#setAlUsb').value, alarmIpSec: +sec.querySelector('#setAlIp').value, noiseRiseDb: +sec.querySelector('#setAlNoise').value });
    if (S.snap) S.snap.settings = S.settings; buildAlarmBlock();
  });
}
$('#btnSettings').addEventListener('click', () => { buildMcPassBlock(); buildLightsBlock(); buildAlarmBlock(); buildMqttLinkBlock(); });
// 3.9.7: MQTT tab (left: where / which way, right: live state) and Automation tab — every choice says what it does and in which direction
async function buildMqttBlock() {
  const pane = document.getElementById('mqttPane'), apane = document.getElementById('autoPane'); if (!pane || !apane) return;
  const B = (b, e) => lang === 'bg' ? b : e;
  let m = {}; try { m = await (await fetch('/api/mqtt')).json(); } catch (_) {}
  const st = m.status || {};
  const keys = (m.keys && m.keys.length ? m.keys : [{ name: 'LongFast', psk: 'AQ==' }]);
  const links = ((S.snap && S.snap.links) || []).filter(l => l.kind !== 'meshcore');
  const port = +m.port || (m.tls ? 8883 : 1883), portPick = port === 1883 && !m.tls ? '1883' : port === 8883 && m.tls ? '8883' : 'other';
  const upL = m.uplinkLinks || [];
  const lname = (l) => l.id + (l.node && l.node.name ? ' — ' + l.node.name : l.label ? ' — ' + l.label : '');
  pane.className = 'panel pagewrap set-mqtt mq2';
  pane.innerHTML = `<h2>MQTT <span class="muted" style="font-size:16px">(${B('източник „M“ в „Чут от“', 'source “M” in “Heard by”')})</span></h2>
    <div class="mqstate" id="mqState"></div>
    <div class="mqgrid">
      <section class="mqcard">
        <h3>1 · ${B('Брокер — къде се свързваме', 'Broker — where we connect')}</h3>
        <label class="mqswitch"><input type="checkbox" id="mqEn" ${m.enabled ? 'checked' : ''}> <b>${B('Връзката с брокера е включена', 'Connection to the broker is on')}</b></label>
        <div class="frow"><label style="flex:2"><span>${B('Адрес на брокера', 'Broker address')}</span><input class="input" id="mqHost" value="${esc(m.host || '')}" placeholder="mqtt.example.org"></label></div>
        <div class="mqports"><span class="muted">${B('Порт', 'Port')}:</span>
          <label class="mqchk"><input type="radio" name="mqP" value="1883" ${portPick === '1883' ? 'checked' : ''}> <b>1883</b> <span class="muted">${B('обикновен', 'plain')}</span></label>
          <label class="mqchk"><input type="radio" name="mqP" value="8883" ${portPick === '8883' ? 'checked' : ''}> <b>8883</b> <span class="muted">${B('TLS — криптиран', 'TLS — encrypted')}</span></label>
          <label class="mqchk"><input type="radio" name="mqP" value="other" ${portPick === 'other' ? 'checked' : ''}> ${B('друг', 'other')} <input class="input" id="mqPort" type="number" style="width:100px" value="${portPick === 'other' ? esc(m.port || '') : ''}"></label>
          <label class="mqchk" id="mqTlsL"><input type="checkbox" id="mqTls" ${m.tls ? 'checked' : ''}> TLS</label>
          <label class="mqchk" title="${B('Само за твой брокер със самоподписан сертификат', 'Only for your own broker with a self-signed certificate')}"><input type="checkbox" id="mqInsec" ${m.insecure ? 'checked' : ''}> ${B('самоподписан сертификат', 'self-signed certificate')}</label></div>
        <div class="frow"><label style="flex:1"><span>${B('Потребител', 'User')}</span><input class="input" id="mqUser" value="${esc(m.user || '')}" autocomplete="off"></label>
          <label style="flex:1"><span>${B('Парола', 'Password')}</span><input class="input" id="mqPass" type="password" autocomplete="new-password" placeholder="${m.passSet ? B('запазена ✓ — нова я сменя', 'saved ✓ — a new one replaces it') : ''}"></label></div>
        <button class="btn small" id="mqPreset">${B('Попълни публичния Meshtastic брокер', 'Fill in the public Meshtastic broker')} (mqtt.meshtastic.org)</button>
      </section>
      <section class="mqcard">
        <h3>2 · ⬇ ${B('Получаване: брокер → Окото', 'Receive: broker → MeshEye')}</h3>
        <div class="mqflow"><span>☁ ${B('брокер', 'broker')}</span><b>⟶</b><span>👁 ${B('Окото', 'MeshEye')}</span></div>
        <p class="muted">${B('Винаги, щом връзката е включена. Нодовете от брокера излизат с „M“, съобщенията от канал, който имаш на радиото — в неговия чат. Нищо не се праща към радиата.', 'Always while the connection is on. Nodes from the broker get “M”, messages of a channel your radio has go to its chat. Nothing is sent to the radios.')}</p>
        <div class="frow"><label style="flex:1"><span>Topic (${B('какво слушаме', 'what we listen to')})</span><input class="input" id="mqTopic" value="${esc(m.topic || 'msh/EU_868/#')}"></label></div>
        <div class="frow"><label style="flex:1"><span>${B('Канал', 'Channel')}</span><input class="input" id="mqKName" value="${esc(keys[0].name)}"></label>
          <label style="flex:2"><span>${B('Ключ на канала (base64; AQ== = по подразбиране)', 'Channel key (base64; AQ== = default)')}</span><input class="input" id="mqKPsk" value="${esc(keys[0].psk)}"></label></div>
      </section>
      <section class="mqcard">
        <h3>3 · ⬆ ${B('Изпращане: радио → брокер (uplink)', 'Send: radio → broker (uplink)')}</h3>
        <div class="mqflow"><span>📻 ${B('радио', 'radio')}</span><b>⟶</b><span>☁ ${B('брокер', 'broker')}</span></div>
        <label class="mqswitch"><input type="checkbox" id="mqUp" ${m.uplink ? 'checked' : ''}> <b>${B('Изпращай чутото от радиата към брокера', 'Send what the radios hear to the broker')}</b></label>
        <div class="mqports"><span class="muted">${B('От кои радиа', 'From which radios')}:</span>${links.length ? links.map(l => `<label class="mqchk"><input type="checkbox" class="mqUpL" value="${l.id}" ${!upL.length || upL.includes(l.id) ? 'checked' : ''}> ${esc(lname(l))}</label>`).join('') : `<span class="muted">${B('няма Meshtastic радио', 'no Meshtastic radio')}</span>`}</div>
        <div class="mqports"><span class="muted">${B('Как', 'How')}:</span>
          <label class="mqchk"><input type="radio" name="mqMode" value="encrypted" ${m.uplinkMode !== 'decoded' ? 'checked' : ''}> ${B('криптирани (препоръчително)', 'encrypted (recommended)')}</label>
          <label class="mqchk"><input type="radio" name="mqMode" value="decoded" ${m.uplinkMode === 'decoded' ? 'checked' : ''}> ${B('разкриптирани — всеки ги чете', 'decrypted — anyone can read them')}</label></div>
        <div class="frow"><label style="flex:1"><span>${B('Къде (корен на topic)', 'Where (topic root)')}</span><input class="input" id="mqRoot" value="${esc(m.uplinkRoot || 'msh/EU_868')}"></label></div>
        <label class="mqchk"><input type="checkbox" id="mqFlag" ${m.uplinkFlagged ? 'checked' : ''}> ${B('само канали с включено „Uplink“ в радиото', 'only channels with “Uplink” on in the radio')}</label>
        <label class="mqchk"><input type="checkbox" id="mqIgnOk" ${m.uplinkIgnoreOk ? 'checked' : ''}> ${B('и пакети на нодове без „OK to MQTT“', 'also packets of nodes without “OK to MQTT”')}</label>
        <p class="muted">${B('Никога не се пращат: лични (PKI) съобщения, пакети до нас, админ пакети, нещо дошло от MQTT; най-много 10 пакета/сек.', 'Never sent: private (PKI) messages, packets to us, admin packets, anything that came from MQTT; at most 10 packets/s.')}</p>
      </section>
    </div>
    <div class="mqsave"><button class="btn primary" id="mqSave">💾 ${B('Запиши и свържи', 'Save and connect')}</button><span class="muted" id="mqSaved">${m.savedAt ? B('Записано ', 'Saved ') + new Date(m.savedAt * 1000).toLocaleString() : B('Още не е записвано.', 'Not saved yet.')}</span></div>`;
  const syncPort = () => { const v = (pane.querySelector('input[name=mqP]:checked') || {}).value; pane.querySelector('#mqPort').disabled = v !== 'other'; pane.querySelector('#mqTlsL').hidden = v !== 'other'; };
  pane.querySelectorAll('input[name=mqP]').forEach(r => r.addEventListener('change', syncPort)); syncPort();
  pane.querySelector('#mqPreset').addEventListener('click', () => { pane.querySelector('#mqHost').value = 'mqtt.meshtastic.org'; pane.querySelector('input[name=mqP][value="1883"]').checked = true; syncPort(); pane.querySelector('#mqUser').value = 'meshdev'; pane.querySelector('#mqPass').value = 'large4cats'; if (!pane.querySelector('#mqTopic').value.trim() || pane.querySelector('#mqTopic').value === 'msh/EU_868/#') pane.querySelector('#mqTopic').value = 'msh/EU_868/2/e/LongFast/#'; pane.querySelector('#mqEn').checked = true; });
  mqttState(m);
  pane.querySelector('#mqSave').addEventListener('click', async () => {
    const v = (id) => pane.querySelector(id).value.trim();
    const pp = (pane.querySelector('input[name=mqP]:checked') || {}).value || '1883';
    const portN = pp === 'other' ? (+v('#mqPort') || 1883) : +pp, tls = pp === '8883' ? true : pp === '1883' ? false : pane.querySelector('#mqTls').checked;
    const mode = (pane.querySelector('input[name=mqMode]:checked') || {}).value || 'encrypted';
    const upLinks = [...pane.querySelectorAll('.mqUpL')].filter(x => x.checked).map(x => x.value);
    const p = { enabled: pane.querySelector('#mqEn').checked, host: v('#mqHost'), port: portN, tls, insecure: pane.querySelector('#mqInsec').checked, user: v('#mqUser'), topic: v('#mqTopic'), keys: [{ name: v('#mqKName'), psk: v('#mqKPsk') || 'AQ==' }],
      uplink: pane.querySelector('#mqUp').checked, uplinkMode: mode, uplinkRoot: v('#mqRoot'), uplinkFlagged: pane.querySelector('#mqFlag').checked, uplinkIgnoreOk: pane.querySelector('#mqIgnOk').checked, uplinkLinks: upLinks.length === links.length ? [] : upLinks };
    if (p.enabled && !p.host) { alert(B('Въведи адреса на брокера.', 'Enter the broker address.')); return; }
    if (p.uplink && mode === 'decoded' && !confirm(B('Разкриптираните пакети се четат от всеки на брокера. Сигурен ли си?', 'Decrypted packets can be read by anyone on the broker. Are you sure?'))) return;
    if (v('#mqPass')) p.pass = v('#mqPass');
    try { const r = await jf('/api/mqtt', p); if (window.__toast) window.__toast(B('MQTT е записан', 'MQTT saved'), p.enabled ? B('свързвам…', 'connecting…') : B('връзката е изключена', 'connection is off'), 'ok'); pane.querySelector('#mqSaved').textContent = B('Записано ', 'Saved ') + new Date().toLocaleString(); pane.querySelector('#mqPass').value = ''; pane.querySelector('#mqPass').placeholder = r.passSet ? B('запазена ✓ — нова я сменя', 'saved ✓ — a new one replaces it') : ''; mqttState(r); }
    catch (e) { alert((e && e.error) || 'грешка'); }
  });
  buildAutoBlock(apane);
  renderMqttNodes();
}
// live connection state of the broker (refreshed every 3 s while the tab is open)
function mqttState(m) {
  const box = document.getElementById('mqState'); if (!box) return;
  const B = (b, e) => lang === 'bg' ? b : e, st = (m && m.status) || {};
  const s = !m.enabled ? 'off' : st.state || 'off';
  const ico = { connected: '●', connecting: '◌', retry: '◌', error: '✖', off: '○' }[s] || '○';
  const txt = { off: B('Изключено — брокерът не се ползва', 'Off — the broker is not used'), connecting: B('Свързване…', 'Connecting…'), retry: B('Няма връзка — нов опит след малко', 'No connection — retrying shortly'), error: B('Грешка', 'Error'), connected: B('Свързано', 'Connected') }[s] || s;
  box.className = 'mqstate s-' + s;
  box.innerHTML = `<span class="mqdot">${ico}</span><b>${esc(txt)}</b>${m.host && s !== 'off' ? ` <span class="muted">${esc(m.host)}:${esc(m.port || '')}${m.tls ? ' · TLS' : ''}</span>` : ''}${st.error && s !== 'connected' ? ` <span class="mqerr">${esc(st.error)}</span>` : ''}
    <span class="mqnums">⬇ ${B('получени', 'received')} <b>${st.rx || 0}</b> · ${B('разшифровани', 'decrypted')} <b>${st.decoded || 0}</b> · ⬆ ${B('изпратени', 'sent')} <b>${st.tx || 0}</b>${m.uplink ? '' : ' (' + B('изпращането е изключено', 'sending is off') + ')'}${st.lastRx ? ' · ' + B('последно', 'last') + ' ' + relTime(st.lastRx) : ''}</span>`;
  const navM = document.getElementById('navMqtt'); if (navM) { navM.hidden = !m.enabled; navM.textContent = s === 'connected' ? '●' : '○'; navM.className = 'navbadge ' + (s === 'connected' ? 'ok' : 'bad'); }
}
setInterval(async () => { if (S.tab !== 'mqtt' || document.hidden) return; try { mqttState(await (await fetch('/api/mqtt')).json()); } catch (_) {} }, 3000);

// Automation: the "ping" autoreply — which radios, where it listens, where it answers
function buildAutoBlock(apane) {
  const B = (b, e) => lang === 'bg' ? b : e;
  const ap = ((S.snap && S.snap.settings) || S.settings || {}).autoPing || {};
  const links = (S.snap && S.snap.links) || [];
  const on = Array.isArray(ap.links) ? ap.links : [];
  const chList = Array.isArray(ap.chList) ? ap.chList : [];
  // the channels of all radios, by number (Meshtastic 0–7 / MeshCore slots)
  const chans = new Map();
  for (const l of links) for (const c of (l.channels || [])) { const k = c.index; const e = chans.get(k) || { index: k, names: [] }; e.names.push(l.id + ': ' + (c.name || (k === 0 ? B('основен', 'primary') : '#' + k))); chans.set(k, e); }
  const lname = (l) => l.id + (l.node && l.node.name ? ' — ' + l.node.name : l.label ? ' — ' + l.label : '') + (l.kind === 'meshcore' ? ' ◆' : '');
  apane.className = 'panel pagewrap set-auto mq2';
  apane.innerHTML = `<h2>${B('Автоматизация', 'Automation')}</h2>
    <section class="mqcard">
      <h3>${B('Автоотговор „ping“', '“ping” autoreply')} <span class="badge">${B('в разработка', 'in development')}</span></h3>
      <label class="mqswitch"><input type="checkbox" id="apEn" ${ap.enabled ? 'checked' : ''}> <b>${B('Включен', 'On')}</b></label>
      <div class="frow"><label style="flex:1"><span>${B('Когато някой напише точно', 'When someone writes exactly')}</span><input class="input" id="apWord" value="${esc(ap.word || 'ping')}"></label>
        <label style="flex:3"><span>${B('радиото отговаря с', 'the radio answers with')}</span><input class="input" id="apReply" maxlength="150" value="${esc(ap.reply || 'pong 🏓 SNR {snr} dB · {hops} хопа')}"></label></div>
      <p class="muted">${B('В отговора: {name} = името на подателя, {snr} {rssi} = сигналът, с който го чухме, {hops} = скокове. Веднъж в минута на човек.', 'In the answer: {name} = the sender, {snr} {rssi} = the signal we heard it with, {hops} = hops. Once a minute per sender.')}</p>
      <div class="mqports"><span class="muted">${B('Кои радиа слушат и отговарят', 'Which radios listen and answer')}:</span>${links.map(l => `<label class="mqchk"><input type="checkbox" class="apL" value="${l.id}" ${!on.length || on.includes(l.id) ? 'checked' : ''}> ${esc(lname(l))}</label>`).join('') || `<span class="muted">${B('няма радиа', 'no radios')}</span>`}</div>
      <div class="mqports"><span class="muted">${B('Къде слуша', 'Where it listens')}:</span>
        <label class="mqchk"><input type="checkbox" id="apDm" ${ap.dm !== false ? 'checked' : ''}> ${B('лични съобщения до радиото', 'direct messages to the radio')}</label>
        ${[...chans.values()].sort((a, b) => a.index - b.index).map(c => `<label class="mqchk"><input type="checkbox" class="apC" value="${c.index}" ${ap.channels === true || chList.includes(c.index) ? 'checked' : ''}> ${B('канал', 'channel')} ${c.index} <span class="muted">(${esc(c.names.join(', '))})</span></label>`).join('') || `<span class="muted">${B('каналите излизат, щом радиото се свърже', 'channels appear once a radio is connected')}</span>`}</div>
      <div class="mqflow mqflow2"><span>✉ ${B('лично „ping“', 'direct “ping”')}</span><b>⟶</b><span>${B('лично на подателя', 'directly to the sender')}</span></div>
      <div class="mqflow mqflow2"><span>💬 ${B('„ping“ в канал N', '“ping” in channel N')}</span><b>⟶</b><span>${B('в същия канал N, за всички', 'in the same channel N, for everyone')}</span></div>
      <div class="mqsave"><button class="btn primary" id="apSave">💾 ${B('Запиши', 'Save')}</button><span class="muted" id="apSaved">${ap.savedAt ? B('Записано ', 'Saved ') + new Date(ap.savedAt * 1000).toLocaleString() : ''}</span></div>
      <p class="muted">${B('Отговорите се виждат в „Събития“ („Автоотговор …“). Останалите автоматизации идват по-късно.', 'The answers show in “Events” (“Autoreply …”). More automations come later.')}</p>
    </section>`;
  apane.querySelector('#apSave').addEventListener('click', async () => {
    const ls = [...apane.querySelectorAll('.apL')].filter(x => x.checked).map(x => x.value);
    const cs = [...apane.querySelectorAll('.apC')].filter(x => x.checked).map(x => +x.value);
    try {
      S.settings = await jf('/api/autoping', { enabled: apane.querySelector('#apEn').checked, word: apane.querySelector('#apWord').value, reply: apane.querySelector('#apReply').value, dm: apane.querySelector('#apDm').checked, chList: cs, links: ls.length === links.length ? [] : ls });
      if (S.snap) S.snap.settings = S.settings;
      apane.querySelector('#apSaved').textContent = B('Записано ', 'Saved ') + new Date().toLocaleString();
      if (window.__toast) window.__toast(B('Автоотговорът е записан', 'Autoreply saved'), '', 'ok');
    } catch (e) { alert((e && e.error) || 'грешка'); }
  });
}
// 3.9.4: nodes heard through MQTT (source "M") — shown under the broker form
function renderMqttNodes() {
  const box = document.getElementById('mqttNodes'); if (!box) return;
  const B = (b, e) => lang === 'bg' ? b : e;
  const ns = ((S.snap && S.snap.nodes) || []).filter(n => n.heardBy && n.heardBy.M).sort((a, b) => (b.lastHeard || 0) - (a.lastHeard || 0));
  box.innerHTML = `<h3>${B('Нодове, чути през MQTT', 'Nodes heard through MQTT')} <span class="muted">(${ns.length})</span></h3>` + (ns.length
    ? `<table class="dashtable tbl"><thead><tr><th>${B('Нод', 'Node')}</th><th>${B('Чут от', 'Heard by')}</th><th>${B('Последно', 'Last')}</th></tr></thead><tbody>${ns.slice(0, 300).map(n => `<tr data-num="${n.num}"><td>${esc(nodeName(n))} <span class="muted">${esc(n.short || '')}</span></td><td>${heardBy(n)}</td><td>${relTime(n.lastHeard)}</td></tr>`).join('')}</tbody></table>`
    : `<div class="muted">${B('Още няма — включи брокера горе и изчакай пакети. Ако топикът е тесен или каналът е друг, задай ключа му.', 'None yet — enable the broker above and wait for packets. If the topic is narrow or the channel differs, set its key.')}</div>`);
  box.querySelectorAll('tr[data-num]').forEach(tr => tr.addEventListener('click', () => { S.selectedNode = +tr.dataset.num; document.querySelector('[data-tab="nodes"]').click(); }));
}
// 3.9.4: Settings modal only links to the MQTT / Automation tabs (no duplicate forms)
function buildMqttLinkBlock() {
  const old = document.querySelector('.set-mqlink'); if (old) old.remove();
  const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
  const B = (b, e) => lang === 'bg' ? b : e;
  const sec = document.createElement('div'); sec.className = 'set-mqlink';
  sec.innerHTML = `<h3>MQTT · ${B('Автоматизация', 'Automation')}</h3><div class="frow"><button class="btn small" data-go="mqtt">MQTT →</button><button class="btn small" data-go="automation">${B('Автоматизация', 'Automation')} →</button><span class="muted">${B('Имат собствени раздели в менюто вляво („Интеграции“).', 'They have their own tabs in the left menu (“Integrations”).')}</span></div>`;
  const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
  body.insertBefore(sec, about || null);
  sec.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { $('#modalSettings').hidden = true; document.querySelector(`#tabs [data-tab="${b.dataset.go}"]`).click(); }));
}
document.querySelectorAll('#tabs [data-tab="mqtt"], #tabs [data-tab="automation"]').forEach(b => b.addEventListener('click', () => buildMqttBlock()));
setTimeout(() => { try { buildMqttBlock(); } catch (_) {} }, 1500);
setInterval(() => { if (S.tab === 'mqtt') renderMqttNodes(); }, 15000);
$('#btnSettings').addEventListener('click', openSettings);
$('#btnCloseSettings').addEventListener('click', () => { $('#modalSettings').hidden = true; });
$('#modalSettings').addEventListener('click', (e) => { if (e.target === $('#modalSettings')) $('#modalSettings').hidden = true; });
$('#btnTilesQuick').addEventListener('click', async () => { await A.tilesDeploy('bg-quick'); $('#tilesProgress').hidden = false; });
$('#btnTilesDetail').addEventListener('click', async () => { await A.tilesDeploy('bg-detail'); $('#tilesProgress').hidden = false; });
$('#btnTilesCancel').addEventListener('click', async () => { await A.tilesCancel(); });
$('#btnTilesDelete').addEventListener('click', async () => { if (confirm(lang === 'bg' ? 'Изтриване на офлайн картите?' : 'Delete offline maps?')) { await A.tilesDelete(); refreshTileHint(); } });
$('#btnSaveSettings').addEventListener('click', async () => {
  S.settings = await A.settingsSave({
    host: $('#setHost').value.trim(), port: +$('#setPort').value || 4403,
    autoConnect: $('#setAutoConnect').checked,
    offlineAfterMin: Math.max(5, +$('#setOffline').value || 30),
    lowBatteryPct: Math.max(1, +$('#setLowBatt').value || 15)
  });
  $('#modalSettings').hidden = true;
  refresh();
});
$('#searchBox').addEventListener('input', renderDashboard);
$('#onlyOnline').addEventListener('change', renderDashboard);
$('#onlyFav').addEventListener('change', renderDashboard);
/* ---------- node list: filters, selection, groups, delete ---------- */
function syncSelBar() {
  const bar = $('#selBar'); if (!bar) return;
  bar.hidden = S.sel.size === 0;
  $('#selCount').textContent = S.sel.size;
}
try { const a = localStorage.getItem('om-fage'); $('#fAge').value = a == null ? '604800' : a; } catch (_) { $('#fAge').value = '604800'; }
$('#fAge').addEventListener('change', () => { try { localStorage.setItem('om-fage', $('#fAge').value); } catch (_) {} renderDashboard(); });
$('#fGroup').addEventListener('change', renderDashboard);
$('#fNet').addEventListener('change', () => { renderDashboard(); renderMap(); });
$('#selAll').addEventListener('change', (e) => {
  const on = e.target.checked;
  document.querySelectorAll('#nodesBody input[data-pick]').forEach(cb => { const n = +cb.dataset.pick; if (on) S.sel.add(n); else S.sel.delete(n); });
  renderDashboard();
});
$('#btnSelClear').addEventListener('click', () => { S.sel.clear(); renderDashboard(); });
$('#btnSelGroup').addEventListener('click', async () => {
  if (!S.sel.size) return;
  try { await A.nodesGroup([...S.sel], $('#selGroup').value || null); } catch (_) {}
  S.sel.clear(); refresh();
});
$('#btnSelDelete').addEventListener('click', async () => {
  if (!S.sel.size) return;
  if (!confirm(t('del_q', { n: S.sel.size }))) return;
  const fromDev = S.snap.ready && confirm(t('del_dev_q'));
  try { await A.nodesDelete([...S.sel], fromDev); } catch (_) {}
  if (S.sel.has(S.selectedNode)) S.selectedNode = null;
  S.sel.clear(); refresh();
});
$('#autoDel').addEventListener('change', async (e) => { try { await A.autoClean(+e.target.value); } catch (_) {} refresh(); });

/* ---------- theme cycle ---------- */
const THEMES = ['night', 'abyss', 'day'];
document.body.dataset.theme = localStorage.getItem('om-theme') || 'nm';      // 3.9.1: the N&M scheme is the default
function cycleTheme() {
  const cur = document.body.dataset.theme || 'night';
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  document.body.dataset.theme = next;
  localStorage.setItem('om-theme', next);
  if (Object.keys(S.charts).length) { S.charts = {}; if (S.tab === 'telemetry') initCharts(); }
}
document.addEventListener('keydown', (e) => { if (e.altKey && e.key.toLowerCase() === 't') cycleTheme(); });
// theme button lives in index.html (#btnTheme)

/* ---------- render all ---------- */
function renderAll() {
  renderTop();
  renderDashboard();
  if (S.tab === 'map') renderMap();
  if (S.tab === 'messages') renderMessages();
  if (S.tab === 'events') renderEvents();
  if (S.tab === 'telemetry' && Date.now() - (S._teleT || 0) > 20000) { S._teleT = Date.now(); updateCharts(); }
}
document.querySelectorAll('#tabs [data-tab="nodes"]').forEach(b => b.addEventListener('click', () => setTimeout(() => { try { renderDashboard(); } catch (_) {} }, 0)));

/* ---------- boot ---------- */
(async function boot() {
  applyLang();
  showVersion(null);
  if (DEMO && window.__demoApi) A = window.__demoApi;
  S.settings = await A.settingsGet().catch(() => null);
  await refresh();
})();
