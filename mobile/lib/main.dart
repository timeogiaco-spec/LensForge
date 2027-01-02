// LensForge Mobile - le direct de ta Lumix sur le téléphone, avec les looks (LUT) et les aides de LensForge.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import 'catalog.dart';
import 'i18n.dart';
import 'live_view.dart';
import 'lumix.dart';
import 'lut.dart';

const kAccent = Color(0xFFFF7A0A);
const kVersion = '1.0.1';

late SharedPreferences prefs;
final cam = Lumix();
final looks = Looks();
final app = AppModel();

class AppModel extends ChangeNotifier {
  String lut = '';            // '' = image brute (V-Log)
  final Aids aids = Aids();
  bool high = true;           // direct 640 × 360 (sinon 320 × 184)
  double fps = 0;

  Lut? get currentLut => looks.all[lut];

  void load() {
    lut = prefs.getString('lut') ?? 'TEALORNG';
    high = prefs.getBool('high') ?? true;
    aids.zebra = prefs.getBool('zebra') ?? false;
    aids.peaking = prefs.getBool('peaking') ?? false;
    aids.falseColor = prefs.getBool('false') ?? false;
    aids.mono = prefs.getBool('mono') ?? false;
    aids.grid = prefs.getBool('grid') ?? false;
    aids.guide = prefs.getDouble('guide') ?? 0;
  }

  void save() {
    prefs.setString('lut', lut);
    prefs.setBool('high', high);
    prefs.setBool('zebra', aids.zebra);
    prefs.setBool('peaking', aids.peaking);
    prefs.setBool('false', aids.falseColor);
    prefs.setBool('mono', aids.mono);
    prefs.setBool('grid', aids.grid);
    prefs.setDouble('guide', aids.guide);
  }

  void changed() {
    save();
    notifyListeners();
  }

  void setFps(double v) {
    if ((v - fps).abs() >= 0.5) {
      fps = v;
      notifyListeners();
    }
  }
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  prefs = await SharedPreferences.getInstance();
  await I18n.load(prefs.getString('lang'));
  cam.host = prefs.getString('host') ?? kDefaultHost;
  final id = prefs.getString('uuid');
  if (id == null) {
    prefs.setString('uuid', cam.uuid);
  } else {
    cam.uuid = id;
  }
  await looks.load();
  app.load();
  // l'écran reste allumé pendant le direct
  var awake = false;
  cam.addListener(() {
    if (cam.live != awake) {
      awake = cam.live;
      WakelockPlus.toggle(enable: awake).catchError((_) {});
    }
  });
  runApp(const LensForgeApp());
}

class LensForgeApp extends StatelessWidget {
  const LensForgeApp({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = ColorScheme.fromSeed(seedColor: kAccent, brightness: Brightness.dark, primary: kAccent, surface: const Color(0xFF111214));
    return MaterialApp(
      title: 'LensForge',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorScheme: scheme, useMaterial3: true, scaffoldBackgroundColor: const Color(0xFF0B0C0E)),
      home: const Home(),
    );
  }
}

void toast(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text), duration: const Duration(seconds: 3)));
}

class Home extends StatefulWidget {
  const Home({super.key});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  int page = 0;

  @override
  void initState() {
    super.initState();
    // reconnexion silencieuse à la dernière caméra
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (prefs.getString('host') != null && await cam.connect()) {
        unawaited(cam.readSettings(kBarSettings));
      } else if (mounted) {
        setState(() => page = 2);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final pages = [const DirectPage(), const SettingsPage(), ConnectPage(onConnected: () => setState(() => page = 0))];
    return Scaffold(
      body: SafeArea(child: IndexedStack(index: page, children: pages)),
      bottomNavigationBar: NavigationBar(
        selectedIndex: page,
        onDestinationSelected: (i) => setState(() => page = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.videocam_outlined), selectedIcon: const Icon(Icons.videocam), label: t('Contrôle')),
          NavigationDestination(icon: const Icon(Icons.tune_outlined), selectedIcon: const Icon(Icons.tune), label: t('Réglages')),
          NavigationDestination(icon: const Icon(Icons.wifi_outlined), selectedIcon: const Icon(Icons.wifi), label: t('Connexion')),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Contrôle : direct, photo, REC, réglages rapides, look et aides
// ---------------------------------------------------------------------------
class DirectPage extends StatelessWidget {
  const DirectPage({super.key});

  Future<void> toggleLive(BuildContext context) async {
    if (cam.live) {
      await cam.stopLive();
      return;
    }
    final err = await cam.startLive(high: app.high);
    if (err != null && context.mounted) toast(context, t('Direct impossible : {0}', [err]));
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([cam, app]),
      builder: (context, _) {
        final st = cam.state;
        return ListView(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 20),
          children: [
            Row(children: [
              _Chip(icon: Icons.circle, color: cam.connected ? Colors.greenAccent : Colors.white38,
                  text: cam.connected ? t('Caméra connectée') : t('Non connectée')),
              if (cam.connected && (st['batt'] ?? '').isNotEmpty) _Chip(icon: Icons.battery_std, text: battery(st['batt']!)),
              if (cam.connected && (st['remaincapacity'] ?? '').isNotEmpty) _Chip(icon: Icons.sd_card, text: st['remaincapacity']!),
              const Spacer(),
              if (cam.live) Text(t('{0} i/s', [app.fps.round()]), style: const TextStyle(color: Colors.white54, fontSize: 12)),
            ]),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: AspectRatio(
                aspectRatio: 16 / 9,
                child: Stack(fit: StackFit.expand, children: [
                  LiveView(frames: cam.frames, lut: app.currentLut, aids: app.aids, running: cam.live,
                      onFps: app.setFps, onDoubleTap: () => openFullscreen(context)),
                  Positioned(left: 8, top: 8, child: _Tag(app.currentLut == null ? t('V-Log brut') : (Looks.labels[app.lut] ?? app.lut))),
                  if (cam.recording) const Positioned(right: 8, top: 8, child: _Tag('● REC', color: Colors.redAccent)),
                  Positioned(right: 4, bottom: 4, child: IconButton(
                    icon: const Icon(Icons.fullscreen, color: Colors.white), onPressed: () => openFullscreen(context))),
                ]),
              ),
            ),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: FilledButton.icon(
                onPressed: () => toggleLive(context),
                icon: Icon(cam.live ? Icons.stop : Icons.play_arrow),
                label: Text(cam.live ? t('Arrêter') : t('Démarrer')))),
              const SizedBox(width: 8),
              Expanded(child: FilledButton.tonalIcon(
                onPressed: cam.connected ? () async {
                  final r = await cam.capture();
                  if (context.mounted) toast(context, r.accepted ? t('Photo prise.') : t('La caméra a refusé ({0}).', [r.result ?? r.error]));
                } : null,
                icon: const Icon(Icons.camera), label: Text(t('Photo')))),
              const SizedBox(width: 8),
              Expanded(child: FilledButton.tonalIcon(
                style: FilledButton.styleFrom(foregroundColor: Colors.redAccent),
                onPressed: cam.connected ? () async {
                  final on = !cam.recording;
                  final r = await cam.record(on);
                  if (context.mounted) {
                    toast(context, r.accepted ? (on ? t('Enregistrement lancé.') : t('Enregistrement arrêté.')) : t('La caméra a refusé ({0}).', [r.result ?? r.error]));
                  }
                } : null,
                icon: Icon(cam.recording ? Icons.stop : Icons.fiber_manual_record),
                label: Text(cam.recording ? t('Stop') : t('REC')))),
            ]),
            const SizedBox(height: 12),
            if (cam.connected) SettingsBar(),
            const SizedBox(height: 12),
            _Section(t('Look'), [
              Wrap(spacing: 6, runSpacing: 6, children: [
                ChoiceChip(label: Text(t('V-Log brut')), selected: app.lut.isEmpty, onSelected: (_) {
                  app.lut = '';
                  app.changed();
                }),
                for (final name in looks.all.keys)
                  ChoiceChip(label: Text(Looks.labels[name] ?? name), selected: app.lut == name, onSelected: (_) {
                    app.lut = name;
                    app.changed();
                  }),
              ]),
              if (app.currentLut != null) ...[
                const SizedBox(height: 6),
                Row(children: [
                  Text(t('Avant / après'), style: const TextStyle(fontSize: 13, color: Colors.white70)),
                  Expanded(child: Slider(value: app.aids.split, onChanged: (v) {
                    app.aids.split = v;
                    app.changed();
                  })),
                ]),
              ],
            ]),
            _Section(t('Aides'), [
              _Switch(t('Zébra'), app.aids.zebra, (v) => app.aids.zebra = v),
              _Switch(t('Focus peaking'), app.aids.peaking, (v) => app.aids.peaking = v),
              _Switch(t('Fausses couleurs'), app.aids.falseColor, (v) => app.aids.falseColor = v),
              if (app.aids.falseColor) const FalseColorLegend(),
              _Switch(t('Noir et blanc'), app.aids.mono, (v) => app.aids.mono = v),
              _Switch(t('Grille des tiers'), app.aids.grid, (v) => app.aids.grid = v),
              Row(children: [
                Expanded(child: Text(t('Guides de cadrage'))),
                DropdownButton<double>(
                  value: app.aids.guide,
                  items: [
                    DropdownMenuItem<double>(value: 0.0, child: Text(t('Aucun'))),
                    DropdownMenuItem<double>(value: 2.39, child: Text(t('Cinéma 2.39:1'))),
                    DropdownMenuItem<double>(value: 1.85, child: Text(t('Cinéma 1.85:1'))),
                    DropdownMenuItem<double>(value: 1.0, child: Text(t('Carré 1:1'))),
                    DropdownMenuItem<double>(value: 0.8, child: Text(t('Portrait 4:5'))),
                    DropdownMenuItem<double>(value: 0.5625, child: Text(t('Vertical 9:16'))),
                  ],
                  onChanged: (v) {
                    app.aids.guide = v ?? 0;
                    app.changed();
                  },
                ),
              ]),
            ]),
          ],
        );
      },
    );
  }
}

String battery(String b) {
  final m = RegExp(r'^(\d+)/(\d+)$').firstMatch(b);
  if (m == null) return b;
  final d = int.parse(m.group(2)!);
  return d == 0 ? b : '${(int.parse(m.group(1)!) * 100 / d).round()} %';
}

void openFullscreen(BuildContext context) {
  Navigator.of(context).push(MaterialPageRoute(builder: (_) => const FullscreenLive(), fullscreenDialog: true));
}

class FullscreenLive extends StatefulWidget {
  const FullscreenLive({super.key});
  @override
  State<FullscreenLive> createState() => _FullscreenLiveState();
}

class _FullscreenLiveState extends State<FullscreenLive> {
  bool ui = true;

  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    SystemChrome.setPreferredOrientations([DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
  }

  @override
  void dispose() {
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    SystemChrome.setPreferredOrientations(DeviceOrientation.values);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: ListenableBuilder(
        listenable: Listenable.merge([cam, app]),
        builder: (context, _) => Stack(fit: StackFit.expand, children: [
          LiveView(frames: cam.frames, lut: app.currentLut, aids: app.aids, running: cam.live,
              onFps: app.setFps, onTap: () => setState(() => ui = !ui), onDoubleTap: () => Navigator.pop(context)),
          if (ui) ...[
            Positioned(left: 12, top: 12, child: _Tag(app.currentLut == null ? t('V-Log brut') : (Looks.labels[app.lut] ?? app.lut))),
            if (cam.recording) const Positioned(left: 12, top: 44, child: _Tag('● REC', color: Colors.redAccent)),
            Positioned(right: 8, top: 8, child: IconButton(icon: const Icon(Icons.close, color: Colors.white), onPressed: () => Navigator.pop(context))),
            Positioned(right: 16, bottom: 16, child: Column(mainAxisSize: MainAxisSize.min, children: [
              FloatingActionButton.small(heroTag: 'p', onPressed: cam.connected ? () => cam.capture() : null, child: const Icon(Icons.camera)),
              const SizedBox(height: 10),
              FloatingActionButton(heroTag: 'r', backgroundColor: Colors.red,
                  onPressed: cam.connected ? () => cam.record(!cam.recording) : null,
                  child: Icon(cam.recording ? Icons.stop : Icons.fiber_manual_record, color: Colors.white)),
            ])),
            if (!cam.live)
              Center(child: FilledButton.icon(onPressed: () => cam.startLive(high: app.high), icon: const Icon(Icons.play_arrow), label: Text(t('Démarrer le direct')))),
          ],
        ]),
      ),
    );
  }
}

// réglages rapides sous le direct : ISO, vitesse, ouverture, balance des blancs, exposition
class SettingsBar extends StatelessWidget {
  SettingsBar({super.key});

  @override
  Widget build(BuildContext context) {
    final types = kBarSettings.where((x) => cam.values.containsKey(x)).toList();
    if (types.isEmpty) {
      return TextButton.icon(onPressed: () => cam.readSettings(kBarSettings), icon: const Icon(Icons.refresh), label: Text(t('Lire les réglages de la caméra')));
    }
    return SizedBox(
      height: 58,
      child: ListView(scrollDirection: Axis.horizontal, children: [
        for (final ty in types)
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
              onPressed: () => pickSetting(context, ty),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(t(kSettings[ty]!.short), style: const TextStyle(fontSize: 11, color: Colors.white60)),
                Text(t(formatSetting(ty, cam.values[ty])), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
              ]),
            ),
          ),
      ]),
    );
  }
}

Future<void> pickSetting(BuildContext context, String type) async {
  final def = kSettings[type]!;
  final cur = indexOfSetting(type, cam.values[type]);
  final chosen = await showModalBottomSheet<int>(
    context: context,
    showDragHandle: true,
    builder: (ctx) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(t(def.label), style: Theme.of(ctx).textTheme.titleMedium)),
        Flexible(child: ListView.builder(
          shrinkWrap: true,
          controller: ScrollController(initialScrollOffset: cur > 3 ? (cur - 3) * 48.0 : 0),
          itemCount: def.options.length,
          itemExtent: 48,
          itemBuilder: (_, i) => ListTile(
            title: Text(t(def.options[i].label)),
            trailing: i == cur ? const Icon(Icons.check, color: kAccent) : null,
            onTap: () => Navigator.pop(ctx, i),
          ),
        )),
      ]),
    ),
  );
  if (chosen == null) return;
  final opt = def.options[chosen];
  final ok = await cam.setSetting(type, opt.tries);
  if (!ok && context.mounted) toast(context, t('{0} : « {1} » refusé par la caméra.', [t(def.label), t(opt.label)]));
}

// ---------------------------------------------------------------------------
// Réglages : tous les réglages de la caméra, et ceux de l'application
// ---------------------------------------------------------------------------
class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([cam, app]),
      builder: (context, _) => ListView(padding: const EdgeInsets.all(12), children: [
        _Section(t('Réglages caméra'), [
          if (!cam.connected) Text(t('Connecte la caméra pour voir ses réglages.'), style: const TextStyle(color: Colors.white60)),
          if (cam.connected) ...[
            for (final ty in kAllSettings.where((x) => cam.values.containsKey(x)))
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(t(kSettings[ty]!.label)),
                trailing: Text(t(formatSetting(ty, cam.values[ty])), style: const TextStyle(fontWeight: FontWeight.w600)),
                onTap: () => pickSetting(context, ty),
              ),
            TextButton.icon(onPressed: () => cam.readSettings(kAllSettings), icon: const Icon(Icons.refresh), label: Text(t('Détecter les réglages'))),
          ],
        ]),
        _Section(t('Direct'), [
          _Switch(t('Haute qualité : 640 × 360 (sinon 320 × 184, pour un Wi-Fi faible)'), app.high, (v) => app.high = v),
          Text(t('En Wi-Fi, les Lumix envoient le direct en 640 × 360 au maximum.'), style: const TextStyle(color: Colors.white54, fontSize: 12)),
        ]),
        _Section(t('Langue'), [
          DropdownButton<String>(
            isExpanded: true,
            value: prefs.getString('lang') ?? '',
            items: [
              DropdownMenuItem(value: '', child: Text(t('Celle du téléphone'))),
              for (final l in I18n.langs) DropdownMenuItem(value: l, child: Text(I18n.names[l]!)),
            ],
            onChanged: (v) async {
              if (v == null || v.isEmpty) {
                await prefs.remove('lang');
              } else {
                await prefs.setString('lang', v);
              }
              await I18n.load(v == null || v.isEmpty ? null : v);
              app.changed();
            },
          ),
        ]),
        _Section(t('À propos'), [
          Text(t('LensForge Mobile {0}', [kVersion]), style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 4),
          Text(t('Le direct de ta Lumix en Wi-Fi, avec les looks et les aides de LensForge. Logiciel libre et gratuit, non officiel : Panasonic et LUMIX sont des marques de Panasonic.'),
              style: const TextStyle(color: Colors.white60, fontSize: 13)),
        ]),
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------
class ConnectPage extends StatefulWidget {
  final VoidCallback onConnected;
  const ConnectPage({super.key, required this.onConnected});
  @override
  State<ConnectPage> createState() => _ConnectPageState();
}

class _ConnectPageState extends State<ConnectPage> {
  final ctrl = TextEditingController();
  bool searching = false;
  bool connecting = false;
  List<FoundCamera>? found;
  String msg = '';

  @override
  void initState() {
    super.initState();
    ctrl.text = cam.host;
  }

  Future<void> search() async {
    setState(() {
      searching = true;
      found = null;
      msg = '';
    });
    final list = await cam.discover();
    if (!mounted) return;
    setState(() {
      searching = false;
      found = list;
    });
    if (list.length == 1) await connectTo(list.first.ip);
  }

  Future<void> connectTo(String ip) async {
    cam.host = ip;
    ctrl.text = ip;
    setState(() {
      connecting = true;
      msg = t('Connexion… (accepte la demande sur la caméra si elle apparaît)');
    });
    final ok = await cam.connect();
    if (!mounted) return;
    setState(() => connecting = false);
    if (ok) {
      await prefs.setString('host', ip);
      setState(() => msg = t('Connectée.'));
      unawaited(cam.readSettings(kBarSettings));
      widget.onConnected();
    } else {
      setState(() => msg = t('La caméra ne répond pas ({0}).\n• Vérifie le Wi-Fi et l\'adresse.\n• Accepte la demande sur la caméra puis réessaie.\n• Ferme Lumix Sync sur le téléphone.',
          [cam.lastError.isEmpty ? t('pas de réponse') : cam.lastError]));
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(padding: const EdgeInsets.all(12), children: [
      _Section(t('1. Trouver la caméra'), [
        Text(t('Caméra : [Wi-Fi] → [Fonction Wi-Fi] → [Nouvelle connexion] → Prise de vue et affichage à distance. Puis connecte le téléphone au Wi-Fi affiché par la caméra.'),
            style: const TextStyle(color: Colors.white70, fontSize: 13)),
        const SizedBox(height: 8),
        Text(t('Astuce : coupe le Bluetooth et ferme Lumix Sync, sinon la caméra reste occupée avec l\'appli.'),
            style: const TextStyle(color: Colors.white54, fontSize: 12)),
        const SizedBox(height: 10),
        FilledButton.icon(onPressed: searching ? null : search, icon: searching
            ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.search),
            label: Text(searching ? t('Recherche…') : t('Rechercher la caméra'))),
        if (found != null && found!.isEmpty)
          Padding(padding: const EdgeInsets.only(top: 8), child: Text(t('Aucune caméra trouvée. Vérifie que le téléphone est sur le Wi-Fi de la caméra, ou entre son adresse.'),
              style: const TextStyle(color: Colors.orangeAccent))),
        for (final c in found ?? const <FoundCamera>[])
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.photo_camera),
            title: Text(c.model.isEmpty ? 'Lumix' : c.model),
            subtitle: Text(c.ip),
            trailing: FilledButton(onPressed: connecting ? null : () => connectTo(c.ip), child: Text(t('Connecter'))),
          ),
        const SizedBox(height: 8),
        Text(t('Ou son adresse IP'), style: const TextStyle(fontSize: 13, color: Colors.white70)),
        Row(children: [
          Expanded(child: TextField(controller: ctrl, keyboardType: TextInputType.url, decoration: const InputDecoration(hintText: kDefaultHost))),
          const SizedBox(width: 8),
          OutlinedButton(onPressed: connecting ? null : () => connectTo(ctrl.text.trim()), child: Text(t('Connecter'))),
        ]),
      ]),
      _Section(t('2. État'), [
        ListenableBuilder(
          listenable: cam,
          builder: (_, __) => Text(cam.connected ? t('Connectée à {0}', [cam.model.isEmpty ? cam.host : '${cam.model} · ${cam.host}']) : t('Non connectée'),
              style: TextStyle(color: cam.connected ? Colors.greenAccent : Colors.white60)),
        ),
        if (msg.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(msg, style: const TextStyle(fontSize: 13))),
        if (cam.connected) TextButton(onPressed: () => cam.disconnect(), child: Text(t('Se déconnecter'))),
      ]),
      _Section(t('Par câble'), [
        Text(t('Les iPhone ne lisent pas les cartes de capture HDMI ni les appareils en mode webcam : sur iPhone, le direct passe par le Wi-Fi de la caméra (environ 0,2 s de délai).'),
            style: const TextStyle(color: Colors.white60, fontSize: 13)),
      ]),
    ]);
  }
}

// ---------------------------------------------------------------------------
// petits éléments d'interface
// ---------------------------------------------------------------------------
class _Section extends StatelessWidget {
  final String title;
  final List<Widget> children;
  const _Section(this.title, this.children);

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      color: const Color(0xFF16181B),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(title.toUpperCase(), style: const TextStyle(fontSize: 11.5, letterSpacing: 1.1, color: Colors.white54, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          ...children,
        ]),
      ),
    );
  }
}

class _Switch extends StatelessWidget {
  final String label;
  final bool value;
  final void Function(bool) set;
  const _Switch(this.label, this.value, this.set);

  @override
  Widget build(BuildContext context) {
    return SwitchListTile(
      contentPadding: EdgeInsets.zero,
      dense: true,
      title: Text(label),
      value: value,
      onChanged: (v) {
        set(v);
        app.changed();
      },
    );
  }
}

class _Chip extends StatelessWidget {
  final IconData icon;
  final String text;
  final Color? color;
  const _Chip({required this.icon, required this.text, this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(right: 6),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: const Color(0xFF1B1D21), borderRadius: BorderRadius.circular(99)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 12, color: color ?? Colors.white70),
        const SizedBox(width: 5),
        Text(text, style: const TextStyle(fontSize: 12.5)),
      ]),
    );
  }
}

class _Tag extends StatelessWidget {
  final String text;
  final Color color;
  const _Tag(this.text, {this.color = Colors.white});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: const Color(0x99000000), borderRadius: BorderRadius.circular(6)),
      child: Text(text, style: TextStyle(color: color, fontSize: 11.5, fontWeight: FontWeight.w600)),
    );
  }
}

class FalseColorLegend extends StatelessWidget {
  const FalseColorLegend({super.key});

  @override
  Widget build(BuildContext context) {
    const items = [
      [0xFF8C33BF, 'bouché'], [0xFF2659F2, 'sombre'], [0xFF33CC4D, 'gris 18 %'],
      [0xFFF28CA6, 'peau'], [0xFFFAD933, 'très clair'], [0xFFF22626, 'brûlé'],
    ];
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Wrap(spacing: 4, runSpacing: 4, children: [
        for (final it in items)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
            decoration: BoxDecoration(color: Color(it[0] as int), borderRadius: BorderRadius.circular(5)),
            child: Text(t(it[1] as String), style: const TextStyle(fontSize: 11, color: Colors.black, fontWeight: FontWeight.w600)),
          ),
      ]),
    );
  }
}
