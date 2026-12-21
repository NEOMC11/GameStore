/* Logica a nivel de paquete de Minecraft Bedrock (.brarchive).
 *
 * Este modulo soporta tanto paquetes simples (un solo __brarchive en la raiz con
 * contents.json) como paquetes complejos con:
 *   - __brarchive anidados en cada nivel de carpeta (textures.brarchive, textures/blocks.brarchive, ...)
 *   - subpaquetes, cada uno con su propio __brarchive (subpacks/SP0/__brarchive/...)
 *   - archivos "sueltos" en disco (p.ej. .ogg, .material, .lang) listados en el manifiesto con tamano 0
 *   - archivos que estan embebidos Y sueltos a la vez
 *   - paquetes SIN contents.json (el indice .brarchive actua como manifiesto)
 *
 * Para reconstruir el paquete byte a byte se guarda un sidecar __brarchive_meta.json
 * durante la extraccion, que registra las bases, los archivos sueltos y los "ambos".
 */
(function (global) {
  'use strict';

  var BRAR_DIR = '__brarchive';
  var META_FILE = '__brarchive_meta.json';
  // Solo se usa como respaldo cuando no hay metadatos (p.ej. carpeta editada a mano).
  var LOOSE_EXT = { '.ogg': 1, '.material': 1, '.lang': 1 };

  function dirname(path) {
    var i = path.lastIndexOf('/');
    return i < 0 ? '' : path.slice(0, i);
  }
  function basename(path) {
    var i = path.lastIndexOf('/');
    return i < 0 ? path : path.slice(i + 1);
  }
  function extOf(path) {
    var b = basename(path);
    var i = b.lastIndexOf('.');
    return i < 0 ? '' : b.slice(i).toLowerCase();
  }
  function join() {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) { if (arguments[i]) parts.push(arguments[i]); }
    return parts.join('/');
  }

  // Quita un prefijo de carpeta contenedora usando la ubicacion de manifest.json.
  function stripRoot(fileMap) {
    var keys = Object.keys(fileMap);
    var manifestKey = null;
    for (var i = 0; i < keys.length; i++) {
      if (basename(keys[i]) === 'manifest.json') {
        if (manifestKey === null || keys[i].length < manifestKey.length) manifestKey = keys[i];
      }
    }
    if (!manifestKey) return fileMap;
    var root = dirname(manifestKey);
    if (root === '') return fileMap;
    var prefix = root + '/';
    var out = {};
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (key.indexOf(prefix) === 0) out[key.slice(prefix.length)] = fileMap[key];
    }
    return out;
  }

  function hasBrarchive(fileMap) {
    var keys = Object.keys(fileMap);
    for (var i = 0; i < keys.length; i++) {
      var parts = keys[i].split('/');
      if (parts.indexOf(BRAR_DIR) !== -1 && keys[i].toLowerCase().endsWith('.brarchive')) return true;
    }
    return false;
  }

  // Expande un paquete empaquetado.
  // Devuelve { files: { ruta real: Uint8Array }, meta: {...} }  (sin carpetas __brarchive)
  function extractPack(fileMap) {
    fileMap = stripRoot(fileMap);
    var out = {};
    var keys = Object.keys(fileMap);
    var basesSet = { '': true };
    var embeddedSet = {};      // ruta real -> embebida (sz>0)
    var looseInManifest = {};  // ruta real -> listada con sz=0
    var hadContents = false;

    // 1) procesar manifiestos
    for (var i = 0; i < keys.length; i++) {
      var path = keys[i];
      var parts = path.split('/');
      var bi = parts.indexOf(BRAR_DIR);
      if (bi !== -1 && path.toLowerCase().endsWith('.brarchive')) {
        var base = parts.slice(0, bi).join('/');
        basesSet[base] = true;
        var rel = parts.slice(bi + 1).join('/');
        var reldir = rel.slice(0, rel.length - '.brarchive'.length);
        var data = fileMap[path];
        var entries;
        try {
          entries = global.BR.parseBrarchive(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
        } catch (e) {
          throw new Error('Error al leer ' + path + ': ' + e.message);
        }
        for (var e2 = 0; e2 < entries.length; e2++) {
          var rp = join(base, reldir, entries[e2].name);
          if (entries[e2].data.length > 0) { out[rp] = entries[e2].data; embeddedSet[rp] = true; }
          else { looseInManifest[rp] = true; }
        }
      }
    }

    // 2) archivos sueltos en disco (contenido real)
    var bothSet = {};
    for (var j = 0; j < keys.length; j++) {
      var p2 = keys[j];
      if (p2.split('/').indexOf(BRAR_DIR) !== -1) continue; // omitir carpetas __brarchive
      if (basename(p2) === META_FILE) continue;
      if (basename(p2) === 'contents.json' && basesSet[dirname(p2)]) hadContents = true;
      if (embeddedSet[p2]) bothSet[p2] = true; // embebido Y en disco
      out[p2] = fileMap[p2];
    }

    var meta = {
      version: 2,
      bases: Object.keys(basesSet).sort(),
      loose: Object.keys(looseInManifest).sort(),
      both: Object.keys(bothSet).sort(),
      hadContents: hadContents
    };
    return { files: out, meta: meta };
  }

  function minifyJsonBytes(data) {
    try {
      var text = new TextDecoder('utf-8').decode(data);
      var obj = JSON.parse(text);
      return new TextEncoder().encode(JSON.stringify(obj));
    } catch (e) {
      return data;
    }
  }

  // Genera contents.json con el estilo de Mojang (indentacion de 4 espacios)
  function buildContentsJson(paths) {
    var sorted = paths.slice().sort(global.BR.byteCompare);
    var items = [];
    for (var i = 0; i < sorted.length; i++) {
      items.push('        {\r\n            "path": ' + JSON.stringify(sorted[i]) + '\r\n        }');
    }
    var str = '{\r\n    "content": [\r\n' + items.join(',\r\n') + '\r\n    ]\r\n}\r\n';
    return new TextEncoder().encode(str);
  }

  // Construye un paquete empaquetado a partir de un arbol desempaquetado.
  // fileMap: { ruta real: Uint8Array }.  meta: sidecar devuelto por extractPack (opcional).
  // opts: { minifyJson: bool }.  Devuelve { ruta salida: Uint8Array }.
  function buildPack(fileMap, meta, opts) {
    opts = opts || {};
    var minify = opts.minifyJson !== false;
    fileMap = stripRoot(fileMap);
    meta = meta || {};

    var bases = (meta.bases && meta.bases.length) ? meta.bases.slice() : [''];
    if (bases.indexOf('') === -1) bases.push('');
    var basesByLen = bases.slice().sort(function (a, b) { return b.length - a.length; });
    var looseSet = {}; (meta.loose || []).forEach(function (p) { looseSet[p] = 1; });
    var bothSet = {}; (meta.both || []).forEach(function (p) { bothSet[p] = 1; });
    var hadContents = !!meta.hadContents;

    var out = {};
    var groups = {};     // clave base\u0000reldir -> [{name,data}]
    var groupInfo = {};  // clave -> {base, reldir}
    var allPaths = [];

    function registerDir(base, reldir) {
      var pp = reldir.split('/');
      for (var i = 1; i <= pp.length; i++) {
        var d = pp.slice(0, i).join('/');
        var key = base + '\u0000' + d;
        if (!groups[key]) { groups[key] = []; groupInfo[key] = { base: base, reldir: d }; }
      }
    }

    var keys = Object.keys(fileMap);
    for (var i = 0; i < keys.length; i++) {
      var path = keys[i];
      if (!path || path.endsWith('/')) continue;
      if (path.split('/').indexOf(BRAR_DIR) !== -1) continue; // restos de empaquetado
      if (basename(path) === META_FILE) continue;
      if (basename(path) === 'contents.json') continue; // se regenera

      var data = fileMap[path];
      if (minify && path.toLowerCase().endsWith('.json')) data = minifyJsonBytes(data);
      allPaths.push(path);

      // base de mayor longitud que sea prefijo
      var base = '';
      for (var b = 0; b < basesByLen.length; b++) {
        var bb = basesByLen[b];
        if (bb === '') continue;
        if (path.indexOf(bb + '/') === 0) { base = bb; break; }
      }
      var rel = base ? path.slice(base.length + 1) : path;

      if (rel.indexOf('/') === -1) {
        // archivo en la raiz de una base -> suelto, sin manifiesto
        out[path] = data;
        continue;
      }

      var reldir = dirname(rel);
      registerDir(base, reldir);
      var key = base + '\u0000' + reldir;

      var mode;
      if (bothSet[path]) mode = 'both';
      else if (looseSet[path]) mode = 'loose';
      else mode = LOOSE_EXT[extOf(path)] ? 'loose' : 'embedded';

      if (mode === 'loose') {
        groups[key].push({ name: basename(path), data: new Uint8Array(0) });
        out[path] = data;
      } else if (mode === 'both') {
        groups[key].push({ name: basename(path), data: data });
        out[path] = data;
      } else {
        groups[key].push({ name: basename(path), data: data });
      }
    }

    // construir cada manifiesto (incluidos los vacios de carpetas intermedias)
    Object.keys(groups).forEach(function (key) {
      var info = groupInfo[key];
      var buf = global.BR.buildBrarchive(groups[key]);
      var mpath = join(info.base, BRAR_DIR, info.reldir + '.brarchive');
      out[mpath] = new Uint8Array(buf);
    });

    if (hadContents) out['contents.json'] = buildContentsJson(allPaths);
    return out;
  }

  // Valida nombres: el basename de archivos en subcarpetas <= 247 bytes
  function validatePack(fileMap) {
    fileMap = stripRoot(fileMap);
    var errors = [];
    var keys = Object.keys(fileMap);
    var enc = new TextEncoder();
    for (var i = 0; i < keys.length; i++) {
      var path = keys[i];
      if (path.split('/').indexOf(BRAR_DIR) !== -1) continue;
      if (path === 'contents.json' || basename(path) === META_FILE || path.endsWith('/')) continue;
      if (dirname(path) === '') continue;
      var nb = enc.encode(basename(path)).length;
      if (nb > global.BR.NAME_MAX) {
        errors.push('Nombre demasiado largo (' + nb + ' bytes, max ' + global.BR.NAME_MAX + '): ' + path);
      }
    }
    return errors;
  }

  global.BR = global.BR || {};
  global.BR.extractPack = extractPack;
  global.BR.buildPack = buildPack;
  global.BR.buildContentsJson = buildContentsJson;
  global.BR.validatePack = validatePack;
  global.BR.hasBrarchive = hasBrarchive;
  global.BR.stripRoot = stripRoot;
  global.BR.dirname = dirname;
  global.BR.basename = basename;
  global.BR.META_FILE = META_FILE;
})(window);
