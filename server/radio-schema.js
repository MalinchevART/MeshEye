/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · radio-schema.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// Radio settings schema — built by reflection from the vendored Meshtastic .proto files.
// The UI renders every Config / ModuleConfig section from this, so new firmware fields appear
// automatically after the .proto files are updated (no hand-written forms).
'use strict';

const META = '(meshtastic.field_metadata)';
const SCALAR_NUM = new Set(['int32', 'uint32', 'sint32', 'fixed32', 'sfixed32', 'int64', 'uint64', 'sint64', 'fixed64', 'sfixed64', 'float', 'double']);

function cleanComment(c) {
  if (!c) return '';
  return String(c).replace(/\r/g, '').split('\n').map(l => l.trim()).join(' ').replace(/\s+/g, ' ').trim().slice(0, 400);
}
function metaOf(opts) {
  const m = {};
  if (!opts) return m;
  for (const [k, v] of Object.entries(opts)) {
    if (k === META && v && typeof v === 'object') Object.assign(m, v);
    else if (k.startsWith(META + '.')) m[k.slice(META.length + 1)] = v;
  }
  const out = {};
  for (const [k, v] of Object.entries(m)) out[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = v;
  return out;
}
function enumOf(e) {
  return Object.entries(e.values).map(([n, v]) => {
    const vo = e.valuesOptions && e.valuesOptions[n];
    const md = vo ? metaOf(Object.fromEntries(Object.entries(vo).map(([k, x]) => [k.replace('enum_value_metadata', 'field_metadata'), x]))) : {};
    return { n, v, label: md.label || '', desc: cleanComment(e.comments && e.comments[n]) || md.description || '' };
  });
}
function fieldsOf(type, depth = 0) {
  type.resolveAll();
  return type.fieldsArray.map(f => {
    const md = metaOf(f.options);
    const d = {
      name: f.name, id: f.id, repeated: !!f.repeated,
      label: md.label || '', unit: md.unit || '', desc: md.description || cleanComment(f.comment),
      min: md.minValue, max: md.maxValue, diyOnly: !!md.diyOnly, adminOnly: !!md.adminOnly,
      deprecated: !!(md.deprecated || (f.options && f.options.deprecated)), since: md.sinceFirmware || ''
    };
    if (f.resolvedType && f.resolvedType.values) { d.kind = 'enum'; d.enumName = f.resolvedType.name; d.values = enumOf(f.resolvedType); }
    else if (f.resolvedType && f.resolvedType.fieldsArray) { d.kind = 'message'; d.fields = depth < 3 ? fieldsOf(f.resolvedType, depth + 1) : []; }
    else if (f.type === 'bool') d.kind = 'bool';
    else if (f.type === 'string') d.kind = 'string';
    else if (f.type === 'bytes') d.kind = 'bytes';
    else if (SCALAR_NUM.has(f.type)) { d.kind = (f.type === 'float' || f.type === 'double') ? 'float' : 'int'; d.ptype = f.type; }
    else d.kind = 'other';
    if (/key$/i.test(f.name) && d.kind === 'bytes' && /private/i.test(f.name)) d.secret = true;
    if (/psk|password/i.test(f.name) && d.kind === 'string') d.secret = true;
    return d;
  });
}

function buildRadioSchema(root) {
  const out = { config: [], moduleConfig: [], channel: null, user: null, bitfields: {} };
  for (const [kind, tn] of [['config', 'meshtastic.Config'], ['moduleConfig', 'meshtastic.ModuleConfig']]) {
    const T = root.lookupType(tn);
    T.resolveAll();
    for (const sec of T.oneofs.payloadVariant.oneof) {
      const f = T.fields[sec];
      if (!f || !f.resolvedType) continue;
      const hidden = kind === 'config' && (sec === 'sessionkey' || sec === 'deviceUi');
      out[kind].push({ name: sec, typeName: f.resolvedType.name, desc: cleanComment(f.resolvedType.comment || f.comment), hidden, fields: fieldsOf(f.resolvedType) });
    }
  }
  try { out.channel = fieldsOf(root.lookupType('meshtastic.ChannelSettings')); } catch (_) {}
  try { out.channelRole = enumOf(root.lookupEnum('meshtastic.Channel.Role')); } catch (_) {}
  try { out.user = fieldsOf(root.lookupType('meshtastic.User')); } catch (_) {}
  // uint32 bit masks described by an enum
  try { out.bitfields['position.positionFlags'] = enumOf(root.lookupEnum('meshtastic.Config.PositionConfig.PositionFlags')).filter(x => x.v > 0); } catch (_) {}
  try { out.bitfields['network.enabledProtocols'] = enumOf(root.lookupEnum('meshtastic.Config.NetworkConfig.ProtocolFlags')).filter(x => x.v > 0); } catch (_) {}
  return out;
}

module.exports = { buildRadioSchema };
