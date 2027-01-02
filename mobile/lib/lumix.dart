// LensForge Mobile - pilotage Wi-Fi des Panasonic Lumix (protocole des applis Image App / LUMIX Sync).
// Commandes HTTP « cam.cgi » et retour vidéo en JPEG par UDP, comme LensForge sur PC.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';

const int kStreamPort = 49152;
const String kDefaultHost = '192.168.54.1';

class CamReply {
  final bool ok;
  final String? result;
  final String text;
  final String? error;
  const CamReply(this.ok, this.result, this.text, [this.error]);
  bool get accepted => ok && result == 'ok';
}

class FoundCamera {
  final String ip;
  final String model;
  const FoundCamera(this.ip, this.model);
}

String newUuid() {
  final r = Random.secure();
  String h(int n) => List.generate(n, (_) => r.nextInt(16).toRadixString(16)).join().toUpperCase();
  return '${h(8)}-${h(4)}-4${h(3)}-A${h(3)}-${h(12)}';
}

class Lumix extends ChangeNotifier {
  String host = kDefaultHost;
  String uuid = newUuid();
  String deviceName = 'LensForge Mobile';
  bool connected = false;
  bool live = false;
  String model = '';
  String lastError = '';
  Map<String, String> state = {};
  final Map<String, String> values = {};     // réglages lus : iso, shtrspeed...

  final _frames = StreamController<Uint8List>.broadcast();
  Stream<Uint8List> get frames => _frames.stream;
  final List<DateTime> _frameTimes = [];
  DateTime _lastFrame = DateTime.fromMillisecondsSinceEpoch(0);
  RawDatagramSocket? _sock;
  Timer? _keep;
  Timer? _monitor;
  bool _keepBusy = false;
  DateTime _lastState = DateTime.fromMillisecondsSinceEpoch(0);
  Future<void> _chain = Future.value();     // une seule requête HTTP à la fois vers la caméra

  final HttpClient _http = HttpClient()
    ..connectionTimeout = const Duration(seconds: 3)
    ..idleTimeout = const Duration(seconds: 10);

  double get cameraFps {
    final now = DateTime.now();
    _frameTimes.removeWhere((t) => now.difference(t).inMilliseconds > 2000);
    return _frameTimes.length / 2.0;
  }

  bool get recording => state['rec'] == 'on';

  Uri _uri(String h, Map<String, String> q) => Uri.parse('http://$h/cam.cgi').replace(queryParameters: q);

  Future<T> _serial<T>(Future<T> Function() job) {
    final c = Completer<T>();
    _chain = _chain.then((_) async {
      try {
        c.complete(await job());
      } catch (e, s) {
        c.completeError(e, s);
      }
    });
    return c.future;
  }

  Future<String> _get(Uri uri, Duration timeout, {HttpClient? client}) async {
    final req = await (client ?? _http).getUrl(uri).timeout(timeout);
    req.headers.set(HttpHeaders.userAgentHeader, 'LensForge/1.0');
    final res = await req.close().timeout(timeout);
    return await res.transform(utf8.decoder).join().timeout(timeout);
  }

  Future<CamReply> cmd(String mode, {String? type, String? value, String? value2, Duration timeout = const Duration(seconds: 4)}) async {
    final q = <String, String>{'mode': mode};
    if (type != null) q['type'] = type;
    if (value != null && value.isNotEmpty) q['value'] = value;
    if (value2 != null && value2.isNotEmpty) q['value2'] = value2;
    final uri = _uri(host, q);
    try {
      final text = await _serial(() => _get(uri, timeout));
      if (mode == 'getstate') _parseState(text);
      return CamReply(true, _result(text), text);
    } catch (e) {
      lastError = e.toString();
      return CamReply(false, null, '', lastError);
    }
  }

  static String? _result(String text) => RegExp(r'<result>\s*([^<]*?)\s*</result>').firstMatch(text)?.group(1);

  void _parseState(String text) {
    final m = RegExp(r'<state>([\s\S]*?)</state>').firstMatch(text);
    if (m == null) return;
    final st = <String, String>{};
    for (final x in RegExp(r'<(\w+)>([^<]*)</\1>').allMatches(m.group(1)!)) {
      st[x.group(1)!] = x.group(2)!.trim();
    }
    state = st;
    _lastState = DateTime.now();
  }

  /// Autorisation (la caméra peut afficher une demande à accepter), mode prise de vue, état.
  Future<bool> connect() async {
    await cmd('accctrl', type: 'req_acc', value: uuid, value2: deviceName);
    await cmd('camcmd', value: 'recmode');
    final st = await cmd('getstate');
    connected = st.accepted;
    if (connected) {
      model = await _model();
      _monitor?.cancel();
      _monitor = Timer.periodic(const Duration(seconds: 4), (_) => _watch());
    }
    notifyListeners();
    return connected;
  }

  void disconnect() {
    _monitor?.cancel();
    connected = false;
    notifyListeners();
  }

  // Hors direct : lit l'état (batterie, REC, carte) toutes les 4 s ; le direct le fait lui-même.
  Future<void> _watch() async {
    if (!connected || live) return;
    final r = await cmd('getstate', timeout: const Duration(seconds: 2));
    if (!r.ok) connected = false;
    notifyListeners();
  }

  Future<String> _model() async {
    final ip = host.split(':').first;
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 2);
    try {
      final desc = await _get(Uri.parse('http://$ip:60606/Server0/ddd'), const Duration(seconds: 2), client: client);
      return RegExp(r'<modelName>([^<]+)</modelName>').firstMatch(desc)?.group(1) ?? '';
    } catch (_) {
      return '';
    } finally {
      client.close(force: true);
    }
  }

  // ---- réglages ----
  Future<String?> getSetting(String type) async {
    final r = await cmd('getsetting', type: type, timeout: const Duration(milliseconds: 2500));
    if (!r.accepted) return null;
    final m = RegExp(r'<settingvalue([^>]*)>([^<]*)').firstMatch(r.text);
    if (m == null) return null;
    final attrs = {for (final a in RegExp(r'(\w+)="([^"]*)"').allMatches(m.group(1)!)) a.group(1)!: a.group(2)!};
    final v = attrs[type] ?? (attrs.isNotEmpty ? attrs.values.first : m.group(2)!.trim());
    return v.isEmpty ? null : v;
  }

  /// Essaie plusieurs écritures d'une même valeur (ex. 2389/256, 2390/256), puis relit la valeur prise.
  Future<bool> setSetting(String type, List<String> variants) async {
    var ok = false;
    for (final v in variants.take(4)) {
      final r = await cmd('setsetting', type: type, value: v);
      if (r.accepted) {
        ok = true;
        break;
      }
    }
    final now = await getSetting(type);
    if (now != null) values[type] = now;
    notifyListeners();
    return ok;
  }

  Future<void> readSettings(List<String> types) async {
    for (final t in types) {
      final v = await getSetting(t);
      if (v != null) values[t] = v;
    }
    notifyListeners();
  }

  // ---- photo / vidéo ----
  Future<CamReply> capture() => cmd('camcmd', value: 'capture', timeout: const Duration(seconds: 6));

  Future<CamReply> record(bool on) async {
    final r = await cmd('camcmd', value: on ? 'video_recstart' : 'video_recstop');
    await cmd('getstate', timeout: const Duration(seconds: 2));
    notifyListeners();
    return r;
  }

  // ---- retour vidéo : une image JPEG par paquet UDP ----
  Future<String?> startLive({bool high = true}) async {
    if (live) return null;
    try {
      _sock = await RawDatagramSocket.bind(InternetAddress.anyIPv4, kStreamPort, reuseAddress: true);
    } catch (e) {
      return 'port $kStreamPort : $e';
    }
    _sock!.readEventsEnabled = true;
    _sock!.listen((ev) {
      if (ev != RawSocketEvent.read) return;
      Datagram? d;
      while ((d = _sock?.receive()) != null) {
        _onPacket(d!.data);
      }
    });
    await cmd('camcmd', value: 'recmode');
    await cmd('setsetting', type: 'liveviewsize', value: high ? 'vga' : 'qvga');
    final r = await cmd('startstream', value: '$kStreamPort');
    if (!r.ok) {
      _sock?.close();
      _sock = null;
      return r.error ?? 'pas de réponse';
    }
    live = true;
    _lastFrame = DateTime.now();
    _keep = Timer.periodic(const Duration(seconds: 1), (_) => _keepAlive());
    notifyListeners();
    return null;
  }

  Future<void> stopLive() async {
    if (!live) return;
    live = false;
    _keep?.cancel();
    await cmd('stopstream', timeout: const Duration(seconds: 2));
    _sock?.close();
    _sock = null;
    notifyListeners();
  }

  void _onPacket(Uint8List data) {
    // [en-tête Panasonic][JPEG]
    var start = -1;
    for (var i = 0; i + 2 < data.length; i++) {
      if (data[i] == 0xFF && data[i + 1] == 0xD8 && data[i + 2] == 0xFF) {
        start = i;
        break;
      }
    }
    if (start < 0) return;
    var end = -1;
    for (var i = data.length - 2; i > start; i--) {
      if (data[i] == 0xFF && data[i + 1] == 0xD9) {
        end = i;
        break;
      }
    }
    if (end < 0) return;
    final now = DateTime.now();
    _lastFrame = now;
    _frameTimes.add(now);
    _frames.add(Uint8List.sublistView(data, start, end + 2));
  }

  // Sans « getstate » régulier, la caméra coupe le flux au bout de quelques secondes.
  Future<void> _keepAlive() async {
    if (!live || _keepBusy) return;
    _keepBusy = true;
    try {
      final now = DateTime.now();
      if (now.difference(_lastState).inSeconds >= 4) {
        _lastState = now;
        await cmd('getstate', timeout: const Duration(seconds: 2));
        notifyListeners();
      }
      if (live && DateTime.now().difference(_lastFrame).inMilliseconds > 2500) {
        await cmd('startstream', value: '$kStreamPort', timeout: const Duration(seconds: 2));
      }
    } finally {
      _keepBusy = false;
    }
  }

  // ---- recherche : adresse habituelle + tout le réseau du téléphone ----
  static Future<bool> isLumix(String ip) async {
    final client = HttpClient()..connectionTimeout = const Duration(milliseconds: 800);
    try {
      final req = await client.getUrl(Uri.parse('http://$ip/cam.cgi?mode=getstate')).timeout(const Duration(milliseconds: 900));
      final res = await req.close().timeout(const Duration(milliseconds: 900));
      final body = await res.transform(utf8.decoder).join().timeout(const Duration(milliseconds: 900));
      return body.contains('camrply');
    } catch (_) {
      return false;
    } finally {
      client.close(force: true);
    }
  }

  Future<List<FoundCamera>> discover() async {
    final cands = <String>{kDefaultHost, host.split(':').first};
    try {
      for (final itf in await NetworkInterface.list(type: InternetAddressType.IPv4)) {
        for (final a in itf.addresses) {
          final p = a.address.split('.');
          if (p.length != 4 || a.isLoopback) continue;
          final prefix = p.take(3).join('.');
          for (var i = 1; i < 255; i++) {
            cands.add('$prefix.$i');
          }
        }
      }
    } catch (_) {}
    final list = cands.toList();
    final found = <FoundCamera>[];
    const batch = 48;
    for (var i = 0; i < list.length; i += batch) {
      final part = list.sublist(i, min(i + batch, list.length));
      final ok = await Future.wait(part.map(isLumix));
      for (var j = 0; j < part.length; j++) {
        if (ok[j]) found.add(FoundCamera(part[j], ''));
      }
      if (found.isNotEmpty && i == 0) break;     // la caméra a répondu tout de suite (adresse habituelle)
    }
    return found;
  }
}
