/* Lector TGA minimo (RGB/RGBA sin comprimir y RLE) para previsualizar texturas _mers.tga */
(function (global) {
  'use strict';

  function decodeTGA(data) {
    try {
      if (!data || data.length < 18) return null;
      var idLen = data[0];
      var imageType = data[2];
      var width = data[12] | (data[13] << 8);
      var height = data[14] | (data[15] << 8);
      var bpp = data[16];
      var descriptor = data[17];
      var topToBottom = (descriptor & 0x20) !== 0;
      if (imageType !== 2 && imageType !== 10) return null;
      if (bpp !== 24 && bpp !== 32) return null;
      var bytesPerPixel = bpp / 8;
      var pixelStart = 18 + idLen;
      var rgba = new Uint8Array(width * height * 4);
      var x, y, si, di;
      if (imageType === 2) {
        for (y = 0; y < height; y++) {
          var srcRow = topToBottom ? y : (height - 1 - y);
          for (x = 0; x < width; x++) {
            si = pixelStart + (srcRow * width + x) * bytesPerPixel;
            di = (y * width + x) * 4;
            rgba[di] = data[si + 2];
            rgba[di + 1] = data[si + 1];
            rgba[di + 2] = data[si];
            rgba[di + 3] = bpp === 32 ? data[si + 3] : 255;
          }
        }
      } else {
        si = pixelStart;
        var pixelIndex = 0;
        var total = width * height;
        while (pixelIndex < total && si < data.length) {
          var header = data[si++];
          var count = (header & 0x7f) + 1;
          var isRLE = (header & 0x80) !== 0;
          if (isRLE) {
            var b = data[si], g = data[si + 1], r = data[si + 2];
            var a = bpp === 32 ? data[si + 3] : 255;
            si += bytesPerPixel;
            for (var j = 0; j < count && pixelIndex < total; j++, pixelIndex++) {
              var py = topToBottom ? Math.floor(pixelIndex / width) : (height - 1 - Math.floor(pixelIndex / width));
              var px = pixelIndex % width;
              di = (py * width + px) * 4;
              rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = a;
            }
          } else {
            for (var j2 = 0; j2 < count && pixelIndex < total; j2++, pixelIndex++) {
              var py2 = topToBottom ? Math.floor(pixelIndex / width) : (height - 1 - Math.floor(pixelIndex / width));
              var px2 = pixelIndex % width;
              di = (py2 * width + px2) * 4;
              rgba[di] = data[si + 2]; rgba[di + 1] = data[si + 1]; rgba[di + 2] = data[si];
              rgba[di + 3] = bpp === 32 ? data[si + 3] : 255;
              si += bytesPerPixel;
            }
          }
        }
      }
      return { width: width, height: height, rgba: rgba };
    } catch (e) {
      return null;
    }
  }

  function tgaToDataURL(data) {
    var decoded = decodeTGA(data);
    if (!decoded) return null;
    var canvas = document.createElement('canvas');
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var imgData = new ImageData(new Uint8ClampedArray(decoded.rgba.buffer), decoded.width, decoded.height);
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  }

  global.BR = global.BR || {};
  global.BR.decodeTGA = decodeTGA;
  global.BR.tgaToDataURL = tgaToDataURL;
})(window);
