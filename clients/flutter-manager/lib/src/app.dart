import 'dart:async';
import 'dart:convert';

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'pairing_ticket.dart';

final ValueNotifier<PairingTicket?> pendingPairingIntent = ValueNotifier(null);

class DigitalKioskManagerApp extends StatefulWidget {
  const DigitalKioskManagerApp({super.key});

  @override
  State<DigitalKioskManagerApp> createState() => _DigitalKioskManagerAppState();
}

class _DigitalKioskManagerAppState extends State<DigitalKioskManagerApp> {
  Color _accentColor = const Color(0xFF2D6CFF);
  ThemeMode _themeMode = ThemeMode.dark;
  StreamSubscription<Uri>? _appLinkSubscription;

  @override
  void initState() {
    super.initState();
    _purgeLegacyPassword();
    _listenForPairingLinks();
  }

  Future<void> _listenForPairingLinks() async {
    try {
      final appLinks = AppLinks();
      final initialLink = await appLinks.getInitialLink();
      if (initialLink != null) _acceptPairingLink(initialLink);
      _appLinkSubscription = appLinks.uriLinkStream.listen(_acceptPairingLink);
    } catch (_) {
      // Pairing by PIN remains available when a platform does not expose app links.
    }
  }

  void _acceptPairingLink(Uri uri) {
    if (uri.scheme != 'digital-kiosk' || uri.host != 'pair') return;
    final ticket = PairingTicket.parse(uri.toString());
    if (ticket != null) pendingPairingIntent.value = ticket;
  }

  Future<void> _purgeLegacyPassword() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('password');
  }

  @override
  void dispose() {
    _appLinkSubscription?.cancel();
    super.dispose();
  }

  void _updateAccent(Color color) {
    setState(() => _accentColor = color);
  }

  void _updateThemeMode(ThemeMode mode) {
    setState(() => _themeMode = mode);
  }

  ThemeData _buildTheme() {
    final brightness = _themeMode == ThemeMode.dark ? Brightness.dark : Brightness.light;
    final colorScheme = ColorScheme.fromSeed(
      seedColor: _accentColor,
      brightness: brightness,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: brightness == Brightness.dark ? const Color(0xFF081121) : const Color(0xFFF5F7FF),
      cardTheme: CardThemeData(
        color: brightness == Brightness.dark ? const Color(0xFF101B2C) : const Color(0xFFFFFFFF),
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(22),
          side: BorderSide(color: brightness == Brightness.dark ? const Color(0x1FFFFFFF) : const Color(0x1F1F2A4D)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: brightness == Brightness.dark ? const Color(0xFF101B2C) : const Color(0xFFF4F7FF),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: brightness == Brightness.dark ? const Color(0x22FFFFFF) : const Color(0x1F1F2A4D)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: brightness == Brightness.dark ? const Color(0x22FFFFFF) : const Color(0x1F1F2A4D)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: _accentColor, width: 1.5),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: brightness == Brightness.dark ? const Color(0xFF0D1729) : const Color(0xFFF9FBFF),
        indicatorColor: _accentColor.withValues(alpha: 0.2),
        labelTextStyle: WidgetStatePropertyAll(
          TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: brightness == Brightness.dark ? const Color(0xFFE8EEFF) : const Color(0xFF1D2A3A),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Digital Kiosk Manager',
      debugShowCheckedModeBanner: false,
      theme: _buildTheme(),
      themeMode: _themeMode,
      home: DashboardShell(
        accentColor: _accentColor,
        themeMode: _themeMode,
        onAccentChanged: _updateAccent,
        onThemeModeChanged: _updateThemeMode,
      ),
    );
  }
}

class DashboardShell extends StatefulWidget {
  const DashboardShell({
    super.key,
    required this.accentColor,
    required this.themeMode,
    required this.onAccentChanged,
    required this.onThemeModeChanged,
  });

  final Color accentColor;
  final ThemeMode themeMode;
  final ValueChanged<Color> onAccentChanged;
  final ValueChanged<ThemeMode> onThemeModeChanged;

  @override
  State<DashboardShell> createState() => _DashboardShellState();
}

class _DashboardShellState extends State<DashboardShell> {
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    pendingPairingIntent.addListener(_openPairingTab);
    if (pendingPairingIntent.value != null) _selectedIndex = 1;
  }

  @override
  void dispose() {
    pendingPairingIntent.removeListener(_openPairingTab);
    super.dispose();
  }

  void _openPairingTab() {
    if (pendingPairingIntent.value == null || !mounted) return;
    setState(() => _selectedIndex = 1);
  }

  static const List<NavigationDestination> destinations = [
    NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Accueil'),
    NavigationDestination(icon: Icon(Icons.desktop_windows_outlined), selectedIcon: Icon(Icons.desktop_windows), label: 'Écrans'),
    NavigationDestination(icon: Icon(Icons.playlist_play_outlined), selectedIcon: Icon(Icons.playlist_play), label: 'Médias'),
    NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Réglages'),
  ];

  @override
  Widget build(BuildContext context) {
    final pages = [
      const OverviewPage(),
      const ScreensPage(),
      const MediaPage(),
      SettingsPage(
        accentColor: widget.accentColor,
        themeMode: widget.themeMode,
        onAccentChanged: widget.onAccentChanged,
        onThemeModeChanged: widget.onThemeModeChanged,
      ),
    ];

    return Scaffold(
      extendBodyBehindAppBar: false,
      body: SafeArea(
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 250),
          child: KeyedSubtree(
            key: ValueKey<int>(_selectedIndex),
            child: pages[_selectedIndex],
          ),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (value) => setState(() => _selectedIndex = value),
        destinations: destinations,
      ),
    );
  }
}

class OverviewPage extends StatelessWidget {
  const OverviewPage({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final primary = theme.colorScheme.primary;

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 52,
                height: 52,
                decoration: BoxDecoration(
                  color: primary.withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Center(
                  child: SvgPicture.asset(
                    'assets/icons/Favicon.svg',
                    width: 26,
                    height: 26,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Bienvenue',
                      style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    Text(
                      'Digital Kiosk Manager',
                      style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),
          AnimatedContainer(
            duration: const Duration(milliseconds: 300),
            curve: Curves.easeOutCubic,
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                colors: [primary.withValues(alpha: 0.24), const Color(0xFF0F1A2B)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: const Color(0x22FFFFFF)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Configurer votre connexion',
                  style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 8),
                Text(
                  'Ajoutez votre instance, vérifiez les accès et gardez le mode mobile fluide avec des messages clairs et un helper de démarrage.',
                  style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
                const SizedBox(height: 18),
                FilledButton.icon(
                  onPressed: () => _showConnectionSheet(context),
                  icon: const Icon(Icons.link),
                  label: const Text('Se connecter'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 22),
          Text(
            'Serveurs enregistrés',
            style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.55),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0x15FFFFFF)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Aucun serveur configuré pour le moment.', style: theme.textTheme.bodyMedium),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: () => _showConnectionSheet(context),
                  icon: const Icon(Icons.sync_rounded),
                  label: const Text('Tester la connexion'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 22),
          Text(
            'Guide de démarrage',
            style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 12),
          const _StepCard(
            icon: Icons.cloud_done_outlined,
            title: '1. Connectez le serveur',
            description: 'Renseignez l’URL du backend et les identifiants administrateur.',
          ),
          const SizedBox(height: 12),
          const _StepCard(
            icon: Icons.devices_outlined,
            title: '2. Associez vos écrans',
            description: 'Activez le pairage mobile, vérifiez les identités et synchronisez le contexte.',
          ),
          const SizedBox(height: 12),
          const _StepCard(
            icon: Icons.auto_awesome_outlined,
            title: '3. Personnalisez le contenu',
            description: 'Configurez les salles, playlists et widgets avec des thèmes cohérents et des actions rapides.',
          ),
          const SizedBox(height: 22),
          const _FeatureGrid(),
        ],
      ),
    );
  }

  void _showConnectionSheet(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => const ServerConnectionScreen(),
    );
  }
}

class _FeatureGrid extends StatelessWidget {
  const _FeatureGrid();

  @override
  Widget build(BuildContext context) {
    const items = [
      _FeatureTile(icon: Icons.dashboard_customize_outlined, title: 'Vue d’ensemble', subtitle: 'Suivi des écrans et du système'),
      _FeatureTile(icon: Icons.schedule_outlined, title: 'Calendrier', subtitle: 'Planning salles et événements'),
      _FeatureTile(icon: Icons.play_arrow_outlined, title: 'Playlists', subtitle: 'Flux média et médiations'),
      _FeatureTile(icon: Icons.tune_outlined, title: 'Paramètres', subtitle: 'Thèmes, permissions et sécurité'),
    ];

    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      itemCount: items.length,
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 2,
        mainAxisSpacing: 12,
        crossAxisSpacing: 12,
        childAspectRatio: 1.18,
      ),
      itemBuilder: (context, index) => items[index],
    );
  }
}

class _FeatureTile extends StatelessWidget {
  const _FeatureTile({required this.icon, required this.title, required this.subtitle});

  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.6),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0x1FFFFFFF)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icon, size: 28, color: theme.colorScheme.primary),
          const SizedBox(height: 12),
          Text(title, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(subtitle, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        ],
      ),
    );
  }
}

class _StepCard extends StatelessWidget {
  const _StepCard({required this.icon, required this.title, required this.description});

  final IconData icon;
  final String title;
  final String description;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AnimatedContainer(
      duration: const Duration(milliseconds: 250),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.55),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0x15FFFFFF)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: theme.colorScheme.primary.withValues(alpha: 0.15),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(icon, color: theme.colorScheme.primary),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text(description, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class ScreensPage extends StatefulWidget {
  const ScreensPage({super.key});

  @override
  State<ScreensPage> createState() => _ScreensPageState();
}

class _ScreensPageState extends State<ScreensPage> {
  final TextEditingController _serverController = TextEditingController();
  final TextEditingController _pinController = TextEditingController();
  PairingTicket? _ticket;
  bool _busy = false;
  String _message = '';
  String _error = '';

  bool get _supportsQrScanner => !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  @override
  void initState() {
    super.initState();
    _loadServerUrl();
    pendingPairingIntent.addListener(_consumePairingIntent);
    _consumePairingIntent();
  }

  @override
  void dispose() {
    _serverController.dispose();
    _pinController.dispose();
    pendingPairingIntent.removeListener(_consumePairingIntent);
    super.dispose();
  }

  void _consumePairingIntent() {
    final ticket = pendingPairingIntent.value;
    if (ticket == null || !mounted) return;
    setState(() {
      _ticket = ticket;
      _pinController.text = ticket.pin;
      _message = ticket.deviceId == null
          ? 'Ticket détecté. Vérifiez le PIN puis associez le player.'
          : 'Player ${ticket.deviceId} détecté. Confirmez son association.';
      _error = '';
    });
    pendingPairingIntent.value = null;
  }

  Future<void> _loadServerUrl() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    _serverController.text = prefs.getString('server_url') ?? '';
  }

  String _normalizedServerUrl() => _serverController.text.trim().replaceFirst(RegExp(r'/+$'), '');

  Future<void> _saveServerUrl() async {
    final serverUrl = _normalizedServerUrl();
    final parsed = Uri.tryParse(serverUrl);
    if (parsed == null || !parsed.hasScheme || parsed.host.isEmpty) {
      setState(() {
        _error = 'Saisissez une URL de serveur valide.';
        _message = '';
      });
      return;
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('server_url', serverUrl);
    if (!mounted) return;
    setState(() {
      _error = '';
      _message = 'Serveur enregistré.';
    });
  }

  Future<void> _scanQr() async {
    final rawValue = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const PairingScannerPage()),
    );
    if (rawValue == null || !mounted) return;
    final ticket = PairingTicket.parse(rawValue);
    if (ticket == null) {
      setState(() {
        _error = 'Ce QR code ne contient pas de ticket Digital Kiosk valide.';
        _message = '';
      });
      return;
    }
    setState(() {
      _ticket = ticket;
      _pinController.text = ticket.pin;
      _error = '';
      _message = ticket.deviceId == null
          ? 'Ticket détecté. Vérifiez le PIN puis associez le player.'
          : 'Player ${ticket.deviceId} détecté. Confirmez son association.';
    });
  }

  Future<void> _pairPlayer() async {
    final serverUrl = _normalizedServerUrl();
    final ticket = _ticket ?? PairingTicket.parse(_pinController.text);
    final serverUri = Uri.tryParse(serverUrl);
    if (serverUri == null || !serverUri.hasScheme || serverUri.host.isEmpty) {
      setState(() {
        _error = 'Enregistrez une URL de serveur valide avant de lier un player.';
        _message = '';
      });
      return;
    }
    if (ticket == null) {
      setState(() {
        _error = 'Saisissez un PIN à six chiffres ou scannez le QR du player.';
        _message = '';
      });
      return;
    }

    setState(() {
      _busy = true;
      _error = '';
      _message = '';
    });
    try {
      final response = await http.post(
        Uri.parse('$serverUrl/api/player/pair/claim'),
        headers: const {'Content-Type': 'application/json'},
        body: jsonEncode({
          'pairingSessionId': ticket.pairingSessionId,
          'deviceId': ticket.deviceId,
          'pin': ticket.pin.isNotEmpty ? ticket.pin : _pinController.text.trim(),
          'source': 'mobile',
        }),
      );
      final payload = jsonDecode(response.body) as Map<String, dynamic>;
      if (response.statusCode < 200 || response.statusCode >= 300 || payload['ok'] != true) {
        throw StateError(payload['error']?.toString() ?? 'Association refusée.');
      }
      if (!mounted) return;
      setState(() {
        _ticket = null;
        _pinController.clear();
        _message = 'Player associé. Il apparaîtra dans le parc après son prochain heartbeat.';
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error is StateError
            ? error.message
            : 'Impossible de joindre le serveur. Vérifiez l’URL et le réseau.';
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
      children: [
        Text('Associer un écran', style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        Text('Scannez le QR affiché par le player ou saisissez son PIN temporaire.', style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        const SizedBox(height: 20),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Serveur', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                TextField(
                  controller: _serverController,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: const InputDecoration(labelText: 'URL du serveur', prefixIcon: Icon(Icons.link_rounded)),
                ),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton.icon(onPressed: _saveServerUrl, icon: const Icon(Icons.save_outlined), label: const Text('Enregistrer')),
                ),
                const Divider(height: 28),
                if (_supportsQrScanner) ...[
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: _busy ? null : _scanQr,
                      icon: const Icon(Icons.qr_code_scanner_rounded),
                      label: const Text('Scanner le QR du player'),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Center(child: Text('ou entrer le PIN', style: theme.textTheme.labelMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant))),
                  const SizedBox(height: 12),
                ],
                TextField(
                  controller: _pinController,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: const InputDecoration(labelText: 'PIN à six chiffres', prefixIcon: Icon(Icons.password_rounded), counterText: ''),
                  onChanged: (_) {
                    if (_ticket != null) setState(() => _ticket = null);
                  },
                ),
                if (_ticket?.deviceId != null) ...[
                  const SizedBox(height: 10),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.desktop_windows_outlined),
                    title: Text(_ticket!.deviceId!),
                    subtitle: const Text('Ticket QR prêt à être associé'),
                  ),
                ],
                const SizedBox(height: 14),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _pairPlayer,
                    icon: _busy ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.link_rounded),
                    label: Text(_busy ? 'Association en cours…' : 'Associer le player'),
                  ),
                ),
                if (_error.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text(_error, style: TextStyle(color: theme.colorScheme.error)),
                ],
                if (_message.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text(_message, style: TextStyle(color: theme.colorScheme.primary)),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 20),
        Text('Parc d’écrans', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        Text('La liste synchronisée sera disponible après la connexion API du gestionnaire.', style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
      ],
    );
  }
}

class PairingScannerPage extends StatefulWidget {
  const PairingScannerPage({super.key});

  @override
  State<PairingScannerPage> createState() => _PairingScannerPageState();
}

class _PairingScannerPageState extends State<PairingScannerPage> {
  bool _handled = false;

  void _handleDetection(BarcodeCapture capture) {
    if (_handled) return;
    final value = capture.barcodes.map((barcode) => barcode.rawValue).whereType<String>().firstWhere(
          (candidate) => PairingTicket.parse(candidate) != null,
          orElse: () => '',
        );
    if (value.isEmpty) return;
    _handled = true;
    Navigator.of(context).pop(value);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scanner le QR du player')),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(onDetect: _handleDetection),
          Align(
            alignment: Alignment.bottomCenter,
            child: SafeArea(
              child: Container(
                margin: const EdgeInsets.all(20),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.72), borderRadius: BorderRadius.circular(12)),
                child: const Text('Placez le QR du player dans le cadre.', textAlign: TextAlign.center, style: TextStyle(color: Colors.white)),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class MediaPage extends StatelessWidget {
  const MediaPage({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Médias', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 16),
          const Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _Pill(label: 'Playlists', icon: Icons.playlist_play),
              _Pill(label: 'Assets', icon: Icons.folder_open),
              _Pill(label: 'Widgets', icon: Icons.widgets_outlined),
              _Pill(label: 'Markdown', icon: Icons.article_outlined),
            ],
          ),
        ],
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill({required this.label, required this.icon});

  final String label;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Chip(
      avatar: Icon(icon, size: 16),
      label: Text(label),
      backgroundColor: Theme.of(context).colorScheme.primaryContainer.withValues(alpha: 0.5),
    );
  }
}

class SettingsPage extends StatelessWidget {
  const SettingsPage({
    super.key,
    required this.accentColor,
    required this.themeMode,
    required this.onAccentChanged,
    required this.onThemeModeChanged,
  });

  final Color accentColor;
  final ThemeMode themeMode;
  final ValueChanged<Color> onAccentChanged;
  final ValueChanged<ThemeMode> onThemeModeChanged;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final palette = [
      const Color(0xFF2D6CFF),
      const Color(0xFF5B8DEF),
      const Color(0xFF7C4DFF),
      const Color(0xFF00B894),
      const Color(0xFFFF8A65),
      const Color(0xFFE91E63),
    ];

    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Réglages', style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Thème personnalisé', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      _ThemeModeChoice(
                        label: 'Sombre',
                        selected: themeMode == ThemeMode.dark,
                        onTap: () => onThemeModeChanged(ThemeMode.dark),
                      ),
                      const SizedBox(width: 8),
                      _ThemeModeChoice(
                        label: 'Clair',
                        selected: themeMode == ThemeMode.light,
                        onTap: () => onThemeModeChanged(ThemeMode.light),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: palette.map((color) {
                      final selected = color == accentColor;
                      return GestureDetector(
                        onTap: () => onAccentChanged(color),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 200),
                          width: selected ? 36 : 28,
                          height: selected ? 36 : 28,
                          decoration: BoxDecoration(
                            color: color,
                            shape: BoxShape.circle,
                            border: Border.all(color: selected ? theme.colorScheme.onSurface : Colors.transparent, width: 2),
                          ),
                        ),
                      );
                    }).toList(),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: ListView(
              shrinkWrap: true,
              children: const [
                ListTile(leading: Icon(Icons.palette_outlined), title: Text('Thème'), subtitle: Text('MD3, personnalisé et cohérent')),
                ListTile(leading: Icon(Icons.security_outlined), title: Text('Sécurité'), subtitle: Text('Authentification et permissions')),
                ListTile(leading: Icon(Icons.sync_outlined), title: Text('Synchronisation'), subtitle: Text('Mise à jour et cache local')),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ThemeModeChoice extends StatelessWidget {
  const _ThemeModeChoice({required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Material(
        color: selected ? Theme.of(context).colorScheme.primaryContainer : Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(12),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Center(
              child: Text(label, style: Theme.of(context).textTheme.labelLarge),
            ),
          ),
        ),
      ),
    );
  }
}

class ServerConnectionScreen extends StatefulWidget {
  const ServerConnectionScreen({super.key});

  @override
  State<ServerConnectionScreen> createState() => _ServerConnectionScreenState();
}

class _ServerConnectionScreenState extends State<ServerConnectionScreen> {
  final TextEditingController _serverController = TextEditingController(text: 'https://kiosk.local');
  final TextEditingController _usernameController = TextEditingController(text: 'admin');

  @override
  void dispose() {
    _serverController.dispose();
    _usernameController.dispose();
    super.dispose();
  }

  Future<void> _saveSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('server_url', _serverController.text.trim());
    await prefs.setString('username', _usernameController.text.trim());
    await prefs.remove('password');
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AnimatedContainer(
      duration: const Duration(milliseconds: 250),
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [theme.colorScheme.surface, theme.colorScheme.surfaceContainerHigh],
        ),
      ),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  IconButton(
                    onPressed: () => Navigator.of(context).maybePop(),
                    icon: const Icon(Icons.close_rounded),
                  ),
                  const Spacer(),
                  Text('Connexion', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                ],
              ),
              const SizedBox(height: 18),
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.7),
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: const Color(0x1FFFFFFF)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Bienvenue',
                      style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Enregistrez l’adresse du serveur et le nom du compte à utiliser lorsque la connexion API sera activée.',
                      style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                    ),
                    const SizedBox(height: 20),
                    TextFormField(
                      controller: _serverController,
                      decoration: const InputDecoration(
                        labelText: 'URL du serveur',
                        prefixIcon: Icon(Icons.link_rounded),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextFormField(
                      controller: _usernameController,
                      decoration: const InputDecoration(
                        labelText: 'Identifiant',
                        prefixIcon: Icon(Icons.person_outline_rounded),
                      ),
                    ),
                    const SizedBox(height: 18),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () async {
                          final url = _serverController.text.trim();
                          if (url.isEmpty) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Renseignez l’URL du serveur avant la connexion.')),
                            );
                            return;
                          }
                          await _saveSession();
                          if (!context.mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Serveur enregistré. La connexion API reste à intégrer.')),
                          );
                        },
                        icon: const Icon(Icons.login_rounded),
                        label: const Text('Enregistrer le serveur'),
                      ),
                    ),
                    const SizedBox(height: 18),
                    OutlinedButton.icon(
                      onPressed: () {},
                      icon: const Icon(Icons.sync_rounded),
                      label: const Text('Tester la connexion'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),
              Text(
                'Pourquoi c’est utile ?',
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 10),
              const _HelperRow(icon: Icons.security_rounded, text: 'Authentification sécurisée et sessions isolées'),
              const SizedBox(height: 8),
              const _HelperRow(icon: Icons.offline_bolt_rounded, text: 'Mode hors ligne avec reprise du dernier bon état'),
              const SizedBox(height: 8),
              const _HelperRow(icon: Icons.touch_app_rounded, text: 'Pairage mobile QR/PIN avec support navigateur de secours'),
            ],
          ),
        ),
      ),
    );
  }
}

class _HelperRow extends StatelessWidget {
  const _HelperRow({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      children: [
        Icon(icon, color: theme.colorScheme.primary, size: 18),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            text,
            style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
        ),
      ],
    );
  }
}
