/* Interfaz de BRArchive Tool (HTML/JS/CSS puro) */
(function () {
  'use strict';
  var BR = window.BR;

  // ---------- utilidades ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function ce(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function icon(id, cls) { return '<svg class="icon ' + (cls || '') + '"><use href="#' + id + '"/></svg>'; }
  function abOf(u8) { return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength); }
  function base(p) { var i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
  function dir(p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
  function escapeHtml(s) { return s.replace(/[&<>]/g, function (c) { return c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'; }); }

  function readFileU8(file) {
    return file.arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function unzipToMap(u8) {
    return JSZip.loadAsync(u8).then(function (zip) {
      var out = {}; var tasks = [];
      zip.forEach(function (rel, entry) {
        if (entry.dir) return;
        tasks.push(entry.async('uint8array').then(function (d) { out[rel] = d; }));
      });
      return Promise.all(tasks).then(function () { return out; });
    });
  }
  function zipFromMap(map) {
    var zip = new JSZip();
    Object.keys(map).forEach(function (p) { zip.file(p, map[p]); });
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function toast(msg, type) {
    var t = ce('div', 'toast' + (type === 'err' ? ' err' : ''));
    t.innerHTML = icon(type === 'err' ? 'ic-alert' : 'ic-check') + '<span>' + escapeHtml(msg) + '</span>';
    $('#toasts').appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(function () { t.remove(); }, 300); }, 3200);
  }

  // ---------- lectura de entradas ----------
  function walkEntry(entry, prefix, out) {
    return new Promise(function (resolve, reject) {
      if (entry.isFile) {
        entry.file(function (f) {
          readFileU8(f).then(function (u8) { out.push({ path: prefix + entry.name, u8: u8 }); resolve(); }, reject);
        }, reject);
      } else if (entry.isDirectory) {
        var reader = entry.createReader(); var all = [];
        var readBatch = function () {
          reader.readEntries(function (batch) {
            if (!batch.length) {
              var chain = Promise.resolve();
              all.forEach(function (c) { chain = chain.then(function () { return walkEntry(c, prefix + entry.name + '/', out); }); });
              chain.then(resolve, reject);
            } else { all = all.concat(batch); readBatch(); }
          }, reject);
        };
        readBatch();
      } else resolve();
    });
  }
  function readDrop(dt) {
    var items = dt.items ? Array.prototype.slice.call(dt.items).filter(function (i) { return i.kind === 'file'; }) : [];
    var entries = items.map(function (i) { return i.webkitGetAsEntry ? i.webkitGetAsEntry() : null; }).filter(Boolean);
    var out = [];
    if (entries.length) {
      var chain = Promise.resolve();
      entries.forEach(function (e) { chain = chain.then(function () { return walkEntry(e, '', out); }); });
      return chain.then(function () { return out; });
    }
    var files = Array.prototype.slice.call(dt.files || []);
    return Promise.all(files.map(function (f) { return readFileU8(f).then(function (u8) { return { path: f.name, u8: u8 }; }); }));
  }
  function readInput(fileList) {
    var files = Array.prototype.slice.call(fileList);
    return Promise.all(files.map(function (f) {
      return readFileU8(f).then(function (u8) { return { path: f.webkitRelativePath || f.name, u8: u8 }; });
    }));
  }

  // files: [{path,u8}] -> {map, sourceName}
  function toFileMap(files) {
    if (files.length === 1 && /\.(zip|mcpack)$/i.test(files[0].path)) {
      return unzipToMap(files[0].u8).then(function (map) {
        return { map: map, sourceName: base(files[0].path).replace(/\.(zip|mcpack)$/i, '') };
      });
    }
    var map = {}; files.forEach(function (f) { map[f.path] = f.u8; });
    var sourceName = 'paquete';
    if (files.length === 1) sourceName = base(files[0].path).replace(/\.[^.]+$/, '');
    else if (files.length) {
      var top = files[0].path.split('/')[0];
      if (files.every(function (f) { return f.path.split('/')[0] === top; })) sourceName = top;
    }
    return Promise.resolve({ map: map, sourceName: sourceName });
  }

  // ---------- tipo / iconos ----------
  function typeClass(name) {
    var t = BR.getFileType(name);
    if (t.indexOf('image/png') === 0 || t.indexOf('image/jpeg') === 0) return 'png';
    if (t === 'image/tga') return 'tga';
    if (t === 'application/json') return 'json';
    return 'other';
  }
  function typeIcon(name) {
    var c = typeClass(name);
    if (c === 'png' || c === 'tga') return 'ic-image';
    if (c === 'json') return 'ic-code';
    return 'ic-file';
  }

  // ---------- lista de archivos agrupada ----------
  function buildFileList(files, opts) {
    opts = opts || {};
    var wrap = ce('div', 'filelist');
    var paths = Object.keys(files).sort(BR.byteCompare);
    if (opts.filter) {
      var f = opts.filter.toLowerCase();
      paths = paths.filter(function (p) { return p.toLowerCase().indexOf(f) !== -1; });
    }
    if (!paths.length) { wrap.appendChild(ce('div', 'center-load', 'Sin resultados')); return wrap; }
    var groups = {};
    paths.forEach(function (p) { var d = dir(p) || '(raiz)'; (groups[d] = groups[d] || []).push(p); });
    Object.keys(groups).sort(BR.byteCompare).forEach(function (g) {
      var gh = ce('div', 'group-h'); gh.innerHTML = icon('ic-folder') + '<span>' + escapeHtml(g) + '</span> <span style="opacity:.6">(' + groups[g].length + ')</span>';
      wrap.appendChild(gh);
      groups[g].forEach(function (p) {
        var row = ce('div', 'row'); row.dataset.path = p;
        var tc = typeClass(p);
        var acts = '<button class="btn sm icon-only act-dl" title="Descargar">' + icon('ic-download') + '</button>';
        if (opts.removable) acts += '<button class="btn sm icon-only act-rm" title="Quitar" style="color:var(--danger)">' + icon('ic-trash') + '</button>';
        row.innerHTML =
          '<div class="ic ' + tc + '">' + icon(typeIcon(p)) + '</div>' +
          '<div class="meta"><div class="name">' + escapeHtml(base(p)) + '</div><div class="sub">' + BR.formatBytes(files[p].length) + '</div></div>' +
          '<div class="acts">' + acts + '</div>';
        row.addEventListener('click', function (e) {
          if (e.target.closest('.act-dl')) { e.stopPropagation(); if (opts.onDownload) opts.onDownload(p); return; }
          if (e.target.closest('.act-rm')) { e.stopPropagation(); if (opts.onRemove) opts.onRemove(p); return; }
          if (opts.onSelect) {
            var prev = wrap.querySelector('.row.active'); if (prev) prev.classList.remove('active');
            row.classList.add('active'); opts.onSelect(p);
          }
        });
        wrap.appendChild(row);
      });
    });
    return wrap;
  }

  // ---------- preview ----------
  var lastUrl = null;
  function renderPreview(container, path, u8) {
    if (lastUrl) { URL.revokeObjectURL(lastUrl); lastUrl = null; }
    var tc = typeClass(path);
    container.innerHTML = '';
    var head = ce('div', 'head');
    head.innerHTML = '<h3>' + icon(typeIcon(path)) + '<span style="word-break:break-all">' + escapeHtml(base(path)) + '</span></h3>';
    container.appendChild(head);

    if (tc === 'png') {
      lastUrl = URL.createObjectURL(new Blob([u8], { type: BR.getFileType(path) }));
      var w = ce('div', 'pv-img-wrap'); var img = new Image(); img.src = lastUrl;
      img.onload = function () { metaRow.innerHTML = icon('ic-image') + '<span>' + img.naturalWidth + ' x ' + img.naturalHeight + ' px</span><span>' + BR.formatBytes(u8.length) + '</span>'; };
      w.appendChild(img); container.appendChild(w);
    } else if (tc === 'tga') {
      var durl = BR.tgaToDataURL(u8);
      var w2 = ce('div', 'pv-img-wrap');
      if (durl) { var img2 = new Image(); img2.src = durl; w2.appendChild(img2); }
      else w2.innerHTML = '<span style="color:var(--muted)">No se pudo previsualizar este TGA</span>';
      container.appendChild(w2);
    } else if (tc === 'json' || BR.getFileType(path).indexOf('text/') === 0) {
      var text = new TextDecoder('utf-8').decode(u8);
      if (tc === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch (e) {} }
      container.appendChild(ce('pre', 'code', escapeHtml(text)));
    } else {
      container.appendChild(ce('div', 'empty', icon('ic-file') + '<p>Vista previa no disponible para este tipo de archivo.</p>'));
    }
    var metaRow = ce('div', 'pv-meta');
    metaRow.innerHTML = icon('ic-file') + '<span>' + escapeHtml(path) + '</span><span>' + BR.formatBytes(u8.length) + '</span>';
    container.appendChild(metaRow);
  }

  // =========================================================
  //  ESTADO
  // =========================================================
  var state = { extract: null, compress: null };

  // ---------- EXTRACT ----------
  function ingestExtract(files) {
    showBusy('#ex-result', 'Leyendo y descomprimiendo...');
    toFileMap(files).then(function (r) {
      var map = r.map, sourceName = r.sourceName;
      var keys = Object.keys(map);
      var out, mode, meta = null;
      if (keys.length === 1 && keys[0].toLowerCase().endsWith('.brarchive')) {
        var entries = BR.parseBrarchive(abOf(map[keys[0]]));
        out = {}; entries.forEach(function (e) { out[e.name] = e.data; }); mode = 'single';
        sourceName = base(keys[0]).replace(/\.brarchive$/i, '');
      } else {
        var r2 = BR.extractPack(map); out = r2.files; meta = r2.meta; mode = 'pack';
      }
      if (!Object.keys(out).length) throw new Error('No se encontraron archivos para extraer.');
      state.extract = { files: out, meta: meta, sourceName: sourceName, mode: mode, filter: '' };
      renderExtract();
      toast('Se extrajeron ' + Object.keys(out).length + ' archivos.');
    }).catch(function (err) { showError('#ex-result', err.message); toast(err.message, 'err'); });
  }

  function renderExtract() {
    var st = state.extract;
    var paths = Object.keys(st.files);
    var pngs = paths.filter(function (p) { return typeClass(p) === 'png'; }).length;
    var jsons = paths.filter(function (p) { return typeClass(p) === 'json'; }).length;
    var tgas = paths.filter(function (p) { return typeClass(p) === 'tga'; }).length;
    var root = $('#ex-result'); root.innerHTML = '';

    var grid = ce('div', 'result');
    // ---- izquierda: lista ----
    var left = ce('div', 'card');
    var head = ce('div', 'head');
    head.innerHTML = '<h3>' + icon('ic-layers') + 'Archivos</h3><div class="spacer"></div>' +
      '<button class="btn primary sm" id="ex-dl-all">' + icon('ic-download') + 'Descargar todo (.zip)</button>';
    left.appendChild(head);
    var summary = ce('div', 'summary');
    summary.innerHTML =
      '<span class="badge' + (st.mode === 'pack' ? '' : ' gray') + '">' + icon(st.mode === 'pack' ? 'ic-box' : 'ic-file') + (st.mode === 'pack' ? 'Paquete completo' : 'Archivo .brarchive') + '</span>' +
      '<span>Origen: <b>' + escapeHtml(st.sourceName) + '</b></span>' +
      '<span>Total: <b>' + paths.length + '</b></span>' +
      '<span>PNG: <b>' + pngs + '</b></span><span>TGA: <b>' + tgas + '</b></span><span>JSON: <b>' + jsons + '</b></span>';
    left.appendChild(summary);
    var sb = ce('div', 'searchbar');
    sb.innerHTML = icon('ic-search');
    var inp = ce('input'); inp.type = 'text'; inp.placeholder = 'Buscar archivo o carpeta...'; inp.value = st.filter;
    sb.appendChild(inp); left.appendChild(sb);
    var listHolder = ce('div');
    left.appendChild(listHolder);

    // ---- derecha: preview ----
    var right = ce('div', 'card preview');
    var pv = ce('div'); pv.id = 'ex-preview';
    pv.appendChild(ce('div', 'empty', icon('ic-image') + '<p>Selecciona un archivo para ver su vista previa.</p>'));
    right.appendChild(pv);

    grid.appendChild(left); grid.appendChild(right);
    root.appendChild(grid);

    function refreshList() {
      listHolder.innerHTML = '';
      listHolder.appendChild(buildFileList(st.files, {
        filter: st.filter,
        onSelect: function (p) { renderPreview(pv, p, st.files[p]); },
        onDownload: function (p) { downloadBlob(new Blob([st.files[p]]), base(p)); }
      }));
    }
    refreshList();
    inp.addEventListener('input', function () { st.filter = inp.value; refreshList(); });
    $('#ex-dl-all').addEventListener('click', function () {
      var btn = this; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Generando...';
      var filesForZip = st.files;
      if (st.mode === 'pack' && st.meta) {
        filesForZip = {};
        Object.keys(st.files).forEach(function (p) { filesForZip[p] = st.files[p]; });
        filesForZip[BR.META_FILE] = new TextEncoder().encode(JSON.stringify(st.meta));
      }
      zipFromMap(filesForZip).then(function (blob) {
        var suffix = st.mode === 'pack' ? '_desempaquetado' : '';
        downloadBlob(blob, st.sourceName + suffix + '.zip');
        btn.disabled = false; btn.innerHTML = icon('ic-download') + 'Descargar todo (.zip)';
        toast('ZIP generado correctamente.');
      });
    });
  }

  // ---------- COMPRESS ----------
  function ingestCompress(files) {
    showBusy('#co-result', 'Leyendo archivos...');
    toFileMap(files).then(function (r) {
      var map = BR.stripRoot(r.map);
      var meta = null;
      // leer el sidecar de metadatos si viene en el arbol desempaquetado
      Object.keys(map).forEach(function (k) {
        if (BR.basename(k) === BR.META_FILE) {
          try { meta = JSON.parse(new TextDecoder('utf-8').decode(map[k])); } catch (e) {}
        }
      });
      if (BR.hasBrarchive(map)) {
        // subieron un pack ya empaquetado: lo expandimos y tomamos sus metadatos
        var r2 = BR.extractPack(map);
        map = r2.files;
        if (!meta) meta = r2.meta;
      }
      // quitar de la vista el sidecar y restos de __brarchive
      var clean = {};
      Object.keys(map).forEach(function (p) {
        if (p.split('/').indexOf('__brarchive') !== -1) return;
        if (BR.basename(p) === BR.META_FILE) return;
        clean[p] = map[p];
      });
      if (!Object.keys(clean).length) throw new Error('No se encontraron archivos en el paquete.');
      state.compress = { files: clean, meta: meta, sourceName: r.sourceName.replace(/_desempaquetado$/, ''), minify: true, filter: '' };
      renderCompress();
      toast('Cargados ' + Object.keys(clean).length + ' archivos.');
    }).catch(function (err) { showError('#co-result', err.message); toast(err.message, 'err'); });
  }

  function renderCompress() {
    var st = state.compress;
    var root = $('#co-result'); root.innerHTML = '';
    var paths = Object.keys(st.files);
    var hasManifest = paths.some(function (p) { return p === 'manifest.json'; });

    var grid = ce('div', 'result');
    var left = ce('div', 'card');
    var head = ce('div', 'head');
    head.innerHTML = '<h3>' + icon('ic-layers') + 'Contenido del paquete</h3><div class="spacer"></div>' +
      '<span class="badge gray">' + paths.length + ' archivos</span>';
    left.appendChild(head);

    // opciones
    var opts = ce('div', 'options');
    opts.innerHTML =
      '<div class="field"><label>Nombre del archivo de salida</label>' +
      '<input type="text" id="co-name" value="' + escapeHtml(st.sourceName) + '"></div>' +
      '<label class="check"><input type="checkbox" id="co-min"' + (st.minify ? ' checked' : '') + '><span class="box">' + icon('ic-check') + '</span>Minificar JSON (recomendado)</label>';
    left.appendChild(opts);

    if (!hasManifest) {
      var warn = ce('div', 'alert err');
      warn.innerHTML = icon('ic-alert') + '<div>No se encontro <b>manifest.json</b> en la raiz. El paquete podria no funcionar en Minecraft. Asegurate de subir la carpeta correcta del paquete.</div>';
      left.appendChild(warn);
    }

    var sb = ce('div', 'searchbar'); sb.innerHTML = icon('ic-search');
    var inp = ce('input'); inp.type = 'text'; inp.placeholder = 'Buscar...'; inp.value = st.filter; sb.appendChild(inp);
    left.appendChild(sb);
    var listHolder = ce('div'); left.appendChild(listHolder);

    var right = ce('div', 'card preview');
    var info = ce('div');
    info.innerHTML =
      '<div class="head"><h3>' + icon('ic-compress') + 'Generar paquete</h3></div>' +
      '<div style="padding:16px;color:var(--muted);font-size:13px;line-height:1.7">' +
      'Al generar se reconstruye la estructura <b>__brarchive/</b> de cada carpeta y subpaquete, respetando que archivos van embebidos y cuales sueltos (audio, materiales, idiomas). ' +
      (st.meta ? 'Se usan los metadatos del paquete para reconstruirlo fielmente. ' : 'No se detectaron metadatos (__brarchive_meta.json); se usara la deteccion automatica por tipo de archivo. ') +
      'Los archivos de la raiz (como <b>manifest.json</b>) se mantienen sueltos.' +
      '</div>';
    var errHolder = ce('div'); errHolder.id = 'co-errors'; info.appendChild(errHolder);
    var genWrap = ce('div'); genWrap.style.padding = '0 16px 18px';
    genWrap.innerHTML = '<button class="btn primary" id="co-gen" style="width:100%;justify-content:center">' + icon('ic-download') + 'Generar paquete (.zip)</button>' +
      '<p style="color:var(--muted);font-size:12px;margin:10px 0 0">Sugerencia: puedes renombrar el .zip a .mcpack para importarlo directamente en Minecraft.</p>';
    info.appendChild(genWrap);
    right.appendChild(info);

    grid.appendChild(left); grid.appendChild(right); root.appendChild(grid);

    function previewFile(p) {
      // reusar preview dentro de la tarjeta derecha temporalmente no; abrimos descarga rapida
    }
    function refreshList() {
      listHolder.innerHTML = '';
      listHolder.appendChild(buildFileList(st.files, {
        filter: st.filter,
        removable: true,
        onDownload: function (p) { downloadBlob(new Blob([st.files[p]]), base(p)); },
        onRemove: function (p) { delete st.files[p]; renderCompress(); toast('Se quito ' + base(p) + '.'); },
        onSelect: function () {}
      }));
    }
    refreshList();
    inp.addEventListener('input', function () { st.filter = inp.value; refreshList(); });
    $('#co-min').addEventListener('change', function () { st.minify = this.checked; });
    $('#co-name').addEventListener('input', function () { st.sourceName = this.value; });

    $('#co-gen').addEventListener('click', function () {
      var errors = BR.validatePack(st.files);
      errHolder.innerHTML = '';
      if (errors.length) {
        var box = ce('div', 'alert err');
        var items = errors.slice(0, 12).map(function (e) { return '<li>' + escapeHtml(e) + '</li>'; }).join('');
        box.innerHTML = icon('ic-alert') + '<div><b>No se puede generar:</b><ul>' + items + '</ul></div>';
        errHolder.appendChild(box);
        toast('Corrige los nombres demasiado largos.', 'err');
        return;
      }
      var btn = this; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Generando...';
      setTimeout(function () {
        try {
          var outMap = BR.buildPack(st.files, st.meta, { minifyJson: st.minify });
          zipFromMap(outMap).then(function (blob) {
            var name = (($('#co-name').value || st.sourceName || 'paquete').replace(/\.(zip|mcpack)$/i, '')) + '.zip';
            downloadBlob(blob, name);
            btn.disabled = false; btn.innerHTML = icon('ic-download') + 'Generar paquete (.zip)';
            var ok = ce('div', 'alert ok'); ok.innerHTML = icon('ic-check') + '<div>Paquete generado con <b>' + Object.keys(outMap).length + '</b> archivos de salida.</div>';
            errHolder.innerHTML = ''; errHolder.appendChild(ok);
            toast('Paquete generado correctamente.');
          });
        } catch (e) {
          btn.disabled = false; btn.innerHTML = icon('ic-download') + 'Generar paquete (.zip)';
          toast(e.message, 'err');
        }
      }, 30);
    });
  }

  // ---------- helpers UI ----------
  function showBusy(sel, msg) { $(sel).innerHTML = ''; var d = ce('div', 'card'); d.appendChild(ce('div', 'center-load', '<span class="spinner"></span> ' + msg)); $(sel).appendChild(d); }
  function showError(sel, msg) { $(sel).innerHTML = ''; var d = ce('div', 'alert err'); d.innerHTML = icon('ic-alert') + '<div>' + escapeHtml(msg) + '</div>'; $(sel).appendChild(d); }

  // ---------- wiring ----------
  function wireDrop(dropEl, handler) {
    ['dragenter', 'dragover'].forEach(function (ev) { dropEl.addEventListener(ev, function (e) { e.preventDefault(); dropEl.classList.add('drag'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { dropEl.addEventListener(ev, function (e) { e.preventDefault(); if (ev === 'dragleave' && e.target !== dropEl) return; dropEl.classList.remove('drag'); }); });
    dropEl.addEventListener('drop', function (e) {
      e.preventDefault(); dropEl.classList.remove('drag');
      readDrop(e.dataTransfer).then(function (files) { if (files.length) handler(files); });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    // tabs
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
        document.querySelectorAll('.panel').forEach(function (p) { p.classList.remove('active'); });
        tab.classList.add('active');
        $('#panel-' + tab.dataset.tab).classList.add('active');
      });
    });

    // extract inputs
    $('#pick-ex-file').addEventListener('click', function () { $('#in-ex-file').click(); });
    $('#pick-ex-folder').addEventListener('click', function () { $('#in-ex-folder').click(); });
    $('#in-ex-file').addEventListener('change', function () { if (this.files.length) readInput(this.files).then(ingestExtract); this.value = ''; });
    $('#in-ex-folder').addEventListener('change', function () { if (this.files.length) readInput(this.files).then(ingestExtract); this.value = ''; });
    wireDrop($('#drop-ex'), ingestExtract);

    // compress inputs
    $('#pick-co-file').addEventListener('click', function () { $('#in-co-file').click(); });
    $('#pick-co-folder').addEventListener('click', function () { $('#in-co-folder').click(); });
    $('#in-co-file').addEventListener('change', function () { if (this.files.length) readInput(this.files).then(ingestCompress); this.value = ''; });
    $('#in-co-folder').addEventListener('change', function () { if (this.files.length) readInput(this.files).then(ingestCompress); this.value = ''; });
    wireDrop($('#drop-co'), ingestCompress);
  });
})();
