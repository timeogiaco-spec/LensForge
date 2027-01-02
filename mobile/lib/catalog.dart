// Valeurs possibles de chaque réglage Lumix (mêmes codes que LensForge sur PC).
class Opt {
  final String v;
  final String label;
  final List<String> variants;
  const Opt(this.v, this.label, [this.variants = const []]);
  List<String> get tries => variants.isEmpty ? [v] : variants;
}

class SettingDef {
  final String type;
  final String label;
  final String short;
  final List<Opt> options;
  final String Function(String code)? format;
  final int Function(String code)? match;
  const SettingDef(this.type, this.label, this.short, this.options, {this.format, this.match});
}

const _shutter = ['30"', '25"', '20"', '15"', '13"', '10"', '8"', '6"', '5"', '4"', '3.2"', '2.5"', '2"', '1.6"', '1.3"',
  '1"', '0.8"', '0.6"', '0.5"', '0.4"', '0.3"', '1/4', '1/5', '1/6', '1/8', '1/10', '1/13', '1/15', '1/20', '1/25',
  '1/30', '1/40', '1/50', '1/60', '1/80', '1/100', '1/125', '1/160', '1/200', '1/250', '1/320', '1/400', '1/500',
  '1/640', '1/800', '1/1000', '1/1250', '1/1600', '1/2000', '1/2500', '1/3200', '1/4000', '1/5000', '1/6400', '1/8000'];
const _shutterK0 = -15;     // 30" = Tv -5 = -15 tiers de stop
const _aperture = ['1.0', '1.1', '1.2', '1.4', '1.6', '1.8', '2.0', '2.2', '2.5', '2.8', '3.2', '3.5', '4.0', '4.5',
  '5.0', '5.6', '6.3', '7.1', '8.0', '9.0', '10', '11', '13', '14', '16', '18', '20', '22'];

// valeur « n/256 » en tiers de stop (APEX x 256)
int? _thirds(String code) {
  final m = RegExp(r'^(-?\d+)/256$').firstMatch(code);
  return m == null ? null : (int.parse(m.group(1)!) * 3 / 256).round();
}

List<String> _variants(int k) {
  final n = (k * 256 / 3).round();
  return ['$n/256', '${n + 1}/256', '${n - 1}/256'];
}

List<Opt> _list(List<List<String>> pairs) => [for (final p in pairs) Opt(p[0], p.length > 1 ? p[1] : p[0])];

final Map<String, SettingDef> kSettings = {
  'iso': SettingDef('iso', 'ISO', 'ISO', _list([
    ['auto', 'Auto'],
    for (final x in ['50', '64', '80', '100', '125', '160', '200', '250', '320', '400', '500', '640', '800', '1000', '1250', '1600',
      '2000', '2500', '3200', '4000', '5000', '6400', '8000', '10000', '12800', '16000', '20000', '25600', '32000', '40000', '51200']) [x],
  ])),
  'shtrspeed': SettingDef('shtrspeed', "Vitesse d'obturation", 'Vitesse', [
    for (var i = 0; i < _shutter.length; i++) Opt(_variants(i + _shutterK0)[0], _shutter[i], _variants(i + _shutterK0)),
  ], format: (c) {
    final k = _thirds(c);
    final i = k == null ? -1 : k - _shutterK0;
    return i >= 0 && i < _shutter.length ? _shutter[i] : c;
  }, match: (c) {
    final k = _thirds(c);
    return k == null ? -1 : k - _shutterK0;
  }),
  'focal': SettingDef('focal', 'Ouverture', 'Ouverture', [
    for (var k = 0; k < _aperture.length; k++) Opt(_variants(k)[0], 'f/${_aperture[k]}', _variants(k)),
  ], format: (c) {
    final k = _thirds(c);
    return k != null && k >= 0 && k < _aperture.length ? 'f/${_aperture[k]}' : c;
  }, match: (c) => _thirds(c) ?? -1),
  'whitebalance': SettingDef('whitebalance', 'Balance des blancs', 'Bal. blancs', _list([
    ['auto', 'Auto'], ['daylight', 'Lumière du jour'], ['cloudy', 'Nuageux'], ['shade', 'Ombre'], ['incandescent', 'Incandescent'],
    ['halogen', 'Incandescent'], ['flash', 'Flash'], ['white_set1', 'Personnalisée 1'], ['white_set2', 'Personnalisée 2'],
    ['color_temp', 'Température (K)'],
  ])),
  'exposure': SettingDef('exposure', "Correction d'exposition", 'Expo ±', [
    for (var i = -15; i <= 15; i++) Opt('$i', i == 0 ? '0' : '${i > 0 ? '+' : '−'}${i.abs()}/3'),
  ]),
  'photostyle': SettingDef('photostyle', 'Style photo', 'Style', _list([
    ['standard', 'Standard'], ['vivid', 'Éclatant'], ['natural', 'Naturel'], ['flat', 'Plat'], ['landscape', 'Paysage'],
    ['portrait', 'Portrait'], ['monochrome', 'Monochrome'], ['cinelike_d2', 'Cinelike D2'], ['cinelike_v2', 'Cinelike V2'],
    ['like709', 'Like709'], ['vlog', 'V-Log'], ['hlg', 'HLG'],
  ])),
  'focusmode': SettingDef('focusmode', 'Mise au point', 'Mise au point', _list([
    ['afs', 'AFS (vue par vue)'], ['aff', 'AFF (flexible)'], ['afc', 'AFC (continu)'], ['mf', 'MF (manuel)'],
  ])),
  'afmode': SettingDef('afmode', 'Mode AF', 'Mode AF', _list([
    ['face', 'Visage/œil'], ['tracking', 'Suivi'], ['225area', '225 zones'], ['zone', 'Zone'], ['1area', '1 zone'], ['pinpoint', 'Précis'],
  ])),
  'quality': SettingDef('quality', 'Qualité photo', 'Qualité', _list([
    ['raw_fine', 'RAW + Fine'], ['raw_std', 'RAW + Standard'], ['raw', 'RAW'], ['fine', 'Fine'], ['standard', 'Standard'],
  ])),
};

const kBarSettings = ['iso', 'shtrspeed', 'focal', 'whitebalance', 'exposure'];
const kAllSettings = ['iso', 'shtrspeed', 'focal', 'whitebalance', 'exposure', 'photostyle', 'focusmode', 'afmode', 'quality'];

String formatSetting(String type, String? value) {
  if (value == null) return '—';
  final d = kSettings[type];
  if (d == null) return value;
  if (d.format != null) return d.format!(value);
  for (final o in d.options) {
    if (o.v == value) return o.label;
  }
  return value;
}

int indexOfSetting(String type, String? value) {
  final d = kSettings[type];
  if (d == null || value == null) return -1;
  final i = d.options.indexWhere((o) => o.v == value);
  if (i >= 0) return i;
  if (d.match != null) {
    final k = d.match!(value);
    return k >= 0 && k < d.options.length ? k : -1;
  }
  return -1;
}
