// Looks : LUT 3D .cube (les mêmes que LensForge sur PC), rangées en bande 2D pour le shader.
import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';

class Lut {
  final String name;
  final int n;
  final Float32List data;      // r varie le plus vite, puis g, puis b
  ui.Image? image;             // bande de n tranches : largeur n*n, hauteur n
  Lut(this.name, this.n, this.data);

  static Lut parse(String name, String text) {
    var n = 0;
    final vals = <double>[];
    for (final raw in text.split('\n')) {
      final line = raw.trim();
      if (line.isEmpty || line.startsWith('#')) continue;
      final parts = line.split(RegExp(r'\s+'));
      if (parts[0] == 'LUT_3D_SIZE') {
        n = int.parse(parts[1]);
      } else if (RegExp(r'^[-+0-9.]').hasMatch(parts[0]) && parts.length >= 3) {
        vals.add(double.parse(parts[0]));
        vals.add(double.parse(parts[1]));
        vals.add(double.parse(parts[2]));
      }
    }
    if (n < 2 || vals.length != n * n * n * 3) {
      throw const FormatException('Fichier .cube invalide');
    }
    return Lut(name, n, Float32List.fromList(vals));
  }

  Future<ui.Image> build() async {
    if (image != null) return image!;
    final w = n * n, h = n;
    final px = Uint8List(w * h * 4);
    for (var b = 0; b < n; b++) {
      for (var g = 0; g < n; g++) {
        for (var r = 0; r < n; r++) {
          final src = (r + g * n + b * n * n) * 3;
          final dst = ((g * w) + b * n + r) * 4;
          for (var k = 0; k < 3; k++) {
            px[dst + k] = (data[src + k].clamp(0.0, 1.0) * 255).round();
          }
          px[dst + 3] = 255;
        }
      }
    }
    final c = Completer<ui.Image>();
    ui.decodeImageFromPixels(px, w, h, ui.PixelFormat.rgba8888, c.complete);
    image = await c.future;
    return image!;
  }
}

class Looks {
  static const builtIn = ['TEALORNG', 'FILMCHAU', 'MOODY', 'NATUREL'];
  static const labels = {'TEALORNG': 'Teal & Orange', 'FILMCHAU': 'Film chaud', 'MOODY': 'Moody', 'NATUREL': 'Naturel'};
  final Map<String, Lut> all = {};

  Future<void> load() async {
    for (final name in builtIn) {
      try {
        final text = await rootBundle.loadString('assets/luts/$name.cube');
        all[name] = Lut.parse(name, text);
      } catch (_) {}
    }
  }
}
