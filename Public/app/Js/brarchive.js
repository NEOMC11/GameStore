/* Formato .brarchive (Bedrock Archive) de Minecraft Bedrock
 * Cabecera (16 bytes): magic(8) + numEntries(4 LE) + version(4 LE)
 * Indice: numEntries x 256 bytes -> nameLen(1) + name(UTF-8) + relleno + offset(4 @248) + size(4 @252)
 * Bloque de datos: contenidos concatenados en el mismo orden del indice
 */
(function (global) {
  'use strict';

  var MAGIC = new Uint8Array([0x7d, 0x27, 0x25, 0xb1, 0xa0, 0x52, 0x70, 0x26]);
  var ENTRY_SIZE = 256;
  var NAME_MAX = 247;
  var HEADER_SIZE = 16;
  var VERSION = 1;

  function byteCompare(a, b) {
    var ea = new TextEncoder().encode(a);
    var eb = new TextEncoder().encode(b);
    var len = Math.min(ea.length, eb.length);
    for (var i = 0; i < len; i++) {
      if (ea[i] !== eb[i]) return ea[i] - eb[i];
    }
    return ea.length - eb.length;
  }

  // buffer: ArrayBuffer -> [{name, data(Uint8Array)}]
  function parseBrarchive(buffer) {
    var view = new DataView(buffer);
    var bytes = new Uint8Array(buffer);
    for (var i = 0; i < 8; i++) {
      if (bytes[i] !== MAGIC[i]) {
        throw new Error('No es un archivo .brarchive valido (firma incorrecta).');
      }
    }
    var numEntries = view.getUint32(8, true);
    var version = view.getUint32(12, true);
    if (version !== VERSION) {
      throw new Error('Version de .brarchive no soportada: ' + version);
    }
    var dataStart = HEADER_SIZE + numEntries * ENTRY_SIZE;
    var entries = [];
    var decoder = new TextDecoder('utf-8');
    for (var e = 0; e < numEntries; e++) {
      var base = HEADER_SIZE + e * ENTRY_SIZE;
      var nameLen = bytes[base];
      var name = decoder.decode(bytes.slice(base + 1, base + 1 + nameLen));
      var off = view.getUint32(base + 248, true);
      var size = view.getUint32(base + 252, true);
      var abs = dataStart + off;
      entries.push({ name: name, data: new Uint8Array(buffer.slice(abs, abs + size)) });
    }
    return entries;
  }

  // entries: [{name, data}] -> ArrayBuffer
  function buildBrarchive(entries) {
    var sorted = entries.slice().sort(function (a, b) { return byteCompare(a.name, b.name); });
    var numEntries = sorted.length;
    var totalData = 0;
    var enc = new TextEncoder();
    var k;
    for (k = 0; k < numEntries; k++) totalData += sorted[k].data.length;

    var totalSize = HEADER_SIZE + numEntries * ENTRY_SIZE + totalData;
    var buf = new ArrayBuffer(totalSize);
    var view = new DataView(buf);
    var bytes = new Uint8Array(buf);
    bytes.set(MAGIC, 0);
    view.setUint32(8, numEntries, true);
    view.setUint32(12, VERSION, true);

    var dataStart = HEADER_SIZE + numEntries * ENTRY_SIZE;
    var dataOffset = 0;
    for (k = 0; k < numEntries; k++) {
      var entry = sorted[k];
      var base = HEADER_SIZE + k * ENTRY_SIZE;
      var nameBytes = enc.encode(entry.name);
      if (nameBytes.length > NAME_MAX) {
        throw new Error('Nombre demasiado largo (' + nameBytes.length + ' > ' + NAME_MAX + ' bytes): ' + entry.name);
      }
      bytes[base] = nameBytes.length;
      bytes.set(nameBytes, base + 1);
      view.setUint32(base + 248, dataOffset, true);
      view.setUint32(base + 252, entry.data.length, true);
      bytes.set(entry.data, dataStart + dataOffset);
      dataOffset += entry.data.length;
    }
    return buf;
  }

  function getFileType(name) {
    var lower = (name || '').toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.tga')) return 'image/tga';
    if (lower.endsWith('.json')) return 'application/json';
    if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.lang')) return 'text/plain';
    return 'application/octet-stream';
  }

  function formatBytes(b) {
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  global.BR = global.BR || {};
  global.BR.parseBrarchive = parseBrarchive;
  global.BR.buildBrarchive = buildBrarchive;
  global.BR.getFileType = getFileType;
  global.BR.formatBytes = formatBytes;
  global.BR.byteCompare = byteCompare;
  global.BR.NAME_MAX = NAME_MAX;
})(window);
