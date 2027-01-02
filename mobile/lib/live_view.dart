// Affichage du direct : chaque JPEG reçu est décodé puis dessiné avec le shader (LUT et aides).
import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import 'i18n.dart';
import 'lut.dart';

class Aids {
  double split = 0;         // avant / après
  bool zebra = false;
  double zebraLevel = 0.95;
  bool peaking = false;
  Color peakColor = const Color(0xFFFF3333);
  bool falseColor = false;
  bool mono = false;
  bool grid = false;
  double guide = 0;         // format de cadrage (0 = aucun)
}

class LiveView extends StatefulWidget {
  final Stream<Uint8List> frames;
  final Lut? lut;
  final Aids aids;
  final bool running;
  final VoidCallback? onTap;
  final VoidCallback? onDoubleTap;
  final ValueChanged<double>? onFps;
  const LiveView({super.key, required this.frames, required this.lut, required this.aids, required this.running,
    this.onTap, this.onDoubleTap, this.onFps});

  @override
  State<LiveView> createState() => _LiveViewState();
}

class _LiveViewState extends State<LiveView> {
  static ui.FragmentProgram? _program;
  static final List<_LiveViewState> _open = [];   // seul le dernier affiché (plein écran) décode les images
  StreamSubscription<Uint8List>? _sub;
  ui.Image? _frame;
  ui.Image? _lutImg;
  String? _lutName;
  Uint8List? _pending;
  bool _decoding = false;
  final List<DateTime> _shown = [];

  @override
  void initState() {
    super.initState();
    if (_program == null) {
      ui.FragmentProgram.fromAsset('shaders/live.frag').then((p) {
        _program = p;
        if (mounted) setState(() {});
      });
    }
    _sub = widget.frames.listen(_onFrame);
    _open.add(this);
    _syncLut();
  }

  @override
  void didUpdateWidget(covariant LiveView old) {
    super.didUpdateWidget(old);
    if (old.frames != widget.frames) {
      _sub?.cancel();
      _sub = widget.frames.listen(_onFrame);
    }
    if (old.running && !widget.running && _frame != null) {
      _frame!.dispose();
      _frame = null;
    }
    _syncLut();
  }

  Future<void> _syncLut() async {
    final l = widget.lut;
    if (l?.name == _lutName) return;
    _lutName = l?.name;
    if (l == null) {
      setState(() => _lutImg = null);
      return;
    }
    final img = await l.build();
    if (mounted && _lutName == l.name) setState(() => _lutImg = img);
  }

  // on ne décode qu'une image à la fois ; si d'autres arrivent pendant ce temps, on garde la plus récente
  void _onFrame(Uint8List jpg) {
    if (_open.isNotEmpty && _open.last != this) return;
    _pending = jpg;
    if (!_decoding) _decodeNext();
  }

  Future<void> _decodeNext() async {
    final jpg = _pending;
    if (jpg == null) return;
    _pending = null;
    _decoding = true;
    try {
      final codec = await ui.instantiateImageCodec(jpg);
      final fi = await codec.getNextFrame();
      codec.dispose();
      if (!mounted) {
        fi.image.dispose();
        return;
      }
      final old = _frame;
      setState(() => _frame = fi.image);
      old?.dispose();
      final now = DateTime.now();
      _shown.add(now);
      _shown.removeWhere((x) => now.difference(x).inMilliseconds > 2000);
      widget.onFps?.call(_shown.length / 2.0);
    } catch (_) {
      // image abîmée : on passe à la suivante
    } finally {
      _decoding = false;
      if (_pending != null) _decodeNext();
    }
  }

  @override
  void dispose() {
    _open.remove(this);
    _sub?.cancel();
    _frame?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final f = _frame;
    return GestureDetector(
      onTap: widget.onTap,
      onDoubleTap: widget.onDoubleTap,
      child: Container(
        color: Colors.black,
        child: f == null || _program == null
            ? Center(child: Text(widget.running ? t('connexion…') : t('Direct arrêté'), style: const TextStyle(color: Colors.white70)))
            : CustomPaint(painter: _LivePainter(_program!, f, _lutImg, widget.lut?.n ?? 0, widget.aids), size: Size.infinite),
      ),
    );
  }
}

class _LivePainter extends CustomPainter {
  final ui.FragmentProgram program;
  final ui.Image frame;
  final ui.Image? lut;
  final int n;
  final Aids aids;
  _LivePainter(this.program, this.frame, this.lut, this.n, this.aids);

  @override
  void paint(Canvas canvas, Size size) {
    final iw = frame.width.toDouble(), ih = frame.height.toDouble();
    final scale = (size.width / iw) < (size.height / ih) ? size.width / iw : size.height / ih;
    final w = iw * scale, h = ih * scale;
    final dx = (size.width - w) / 2, dy = (size.height - h) / 2;
    canvas.save();
    canvas.translate(dx, dy);
    final sh = program.fragmentShader();
    final useLut = lut != null && n > 1;
    var i = 0;
    sh.setFloat(i++, w);
    sh.setFloat(i++, h);
    sh.setFloat(i++, iw);
    sh.setFloat(i++, ih);
    sh.setFloat(i++, useLut ? n.toDouble() : 0);
    sh.setFloat(i++, aids.split);
    sh.setFloat(i++, aids.zebra ? aids.zebraLevel : 0);
    sh.setFloat(i++, aids.peaking ? 1 : 0);
    sh.setFloat(i++, aids.falseColor ? 1 : 0);
    sh.setFloat(i++, aids.mono ? 1 : 0);
    sh.setFloat(i++, aids.peakColor.r);
    sh.setFloat(i++, aids.peakColor.g);
    sh.setFloat(i++, aids.peakColor.b);
    sh.setImageSampler(0, frame);
    sh.setImageSampler(1, useLut ? lut! : frame);
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), Paint()..shader = sh);
    sh.dispose();

    final line = Paint()
      ..color = const Color(0x99FFFFFF)
      ..strokeWidth = 1;
    if (aids.grid) {
      for (var k = 1; k < 3; k++) {
        canvas.drawLine(Offset(w * k / 3, 0), Offset(w * k / 3, h), line);
        canvas.drawLine(Offset(0, h * k / 3), Offset(w, h * k / 3), line);
      }
    }
    if (aids.guide > 0) {
      final ar = w / h;
      final gw = aids.guide > ar ? w : h * aids.guide;
      final gh = aids.guide > ar ? w / aids.guide : h;
      final r = Rect.fromCenter(center: Offset(w / 2, h / 2), width: gw, height: gh);
      final dim = Paint()..color = const Color(0xA6000000);
      canvas.drawRect(Rect.fromLTRB(0, 0, w, r.top), dim);
      canvas.drawRect(Rect.fromLTRB(0, r.bottom, w, h), dim);
      canvas.drawRect(Rect.fromLTRB(0, r.top, r.left, r.bottom), dim);
      canvas.drawRect(Rect.fromLTRB(r.right, r.top, w, r.bottom), dim);
      canvas.drawRect(r, line..style = PaintingStyle.stroke);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _LivePainter old) => true;
}
