import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'mobile_session.dart';
import 'mobile_accounts.dart';
import 'pairing_ticket.dart';
import 'locale_preferences.dart';
import 'mobile_localization.dart';
import 'native_calendar.dart';

final ValueNotifier<PairingTicket?> pendingPairingIntent = ValueNotifier(null);

String _companionDeviceType(BuildContext context) {
  switch (defaultTargetPlatform) {
    case TargetPlatform.android:
    case TargetPlatform.iOS:
      return MediaQuery.sizeOf(context).shortestSide >= 600
          ? 'tablet'
          : 'phone';
    case TargetPlatform.linux:
    case TargetPlatform.macOS:
    case TargetPlatform.windows:
      return 'pc';
    case TargetPlatform.fuchsia:
      return 'other';
  }
}

const _brandBlue = Color(0xFF2864DC);
const _accentColors = <(String, Color)>[
  ('blue', Color(0xFF2864DC)),
  ('red', Color(0xFFC62828)),
  ('green', Color(0xFF2E7D32)),
  ('orange', Color(0xFFEF6C00)),
  ('gray', Color(0xFF616161)),
  ('purple', Color(0xFF7B1FA2)),
];

enum _PairingDecision { approve, reject }

String _localizeError(BuildContext context, Object error) {
  if (error is MobileApiException) {
    return companionErrorText(
      context,
      error.code,
      statusCode: error.statusCode,
      fallback: error.message,
    );
  }
  return error.toString();
}

String _localizeSessionError(BuildContext context, MobileSession session) =>
    companionErrorText(
      context,
      session.connectionErrorCode,
      fallback: session.connectionError ?? '',
    );

class DigitalKioskManagerApp extends StatefulWidget {
  const DigitalKioskManagerApp({super.key, this.session});

  final MobileSession? session;

  @override
  State<DigitalKioskManagerApp> createState() => _DigitalKioskManagerAppState();
}

class _DigitalKioskManagerAppState extends State<DigitalKioskManagerApp> {
  late final MobileAccountsManager _accounts =
      MobileAccountsManager(initialSession: widget.session);
  StreamSubscription<Uri>? _appLinkSubscription;
  ThemeMode _themeMode = ThemeMode.system;
  Color _accentColor = _brandBlue;
  String _localePreference = 'system';

  @override
  void initState() {
    super.initState();
    _restoreLocalePreference();
    _restoreAccentColor();
    _purgeLegacyPassword();
    _listenForPairingLinks();
  }

  Future<void> _restoreLocalePreference() async {
    try {
      final preferences = await SharedPreferences.getInstance();
      final saved = preferences.getString('digital-kiosk-locale');
      final resolved = resolveLocalePreference(
        savedPreference: saved,
        systemLocale: PlatformDispatcher.instance.locale.toLanguageTag(),
      );
      if (saved != null && !isValidLocalePreference(saved)) {
        await preferences.remove('digital-kiosk-locale');
      }
      if (mounted) {
        setState(() {
          _localePreference =
              saved == 'fr-FR' || saved == 'en-US' ? resolved : 'system';
        });
      }
    } catch (error) {
      debugPrint('Could not restore the language preference: $error');
    }
  }

  Future<void> _restoreAccentColor() async {
    try {
      final preferences = await SharedPreferences.getInstance();
      final key = preferences.getString('digital-kiosk-accent');
      final match = _accentColors.where((entry) => entry.$1 == key);
      if (match.isNotEmpty && mounted) {
        setState(() => _accentColor = match.first.$2);
      }
    } catch (error) {
      debugPrint('Could not restore the color preference: $error');
    }
  }

  Future<void> _setAccentColor(Color color) async {
    final match = _accentColors.where((entry) => entry.$2 == color);
    if (match.isEmpty) return;
    final preferences = await SharedPreferences.getInstance();
    await preferences.setString('digital-kiosk-accent', match.first.$1);
    if (mounted) setState(() => _accentColor = color);
  }

  Future<void> _setLocalePreference(String value) async {
    if (!isValidLocalePreference(value)) {
      throw ArgumentError.value(
          value, 'value', 'Unsupported locale preference');
    }
    final preferences = await SharedPreferences.getInstance();
    if (value == 'system') {
      await preferences.remove('digital-kiosk-locale');
    } else {
      await preferences.setString('digital-kiosk-locale', value);
    }
    if (mounted) setState(() => _localePreference = value);
  }

  Future<void> _purgeLegacyPassword() async {
    final preferences = await SharedPreferences.getInstance();
    await preferences.remove('password');
  }

  Future<void> _listenForPairingLinks() async {
    try {
      final links = AppLinks();
      final initial = await links.getInitialLink();
      if (initial != null) _acceptPairingLink(initial);
      _appLinkSubscription = links.uriLinkStream.listen(_acceptPairingLink);
    } catch (_) {
      // Manual pairing remains available if the platform does not expose links.
    }
  }

  void _acceptPairingLink(Uri uri) {
    final ticket = PairingTicket.parse(uri.toString());
    if (ticket != null) pendingPairingIntent.value = ticket;
  }

  @override
  void dispose() {
    _appLinkSubscription?.cancel();
    _accounts.dispose();
    super.dispose();
  }

  ThemeData _theme(Brightness brightness) {
    final scheme = ColorScheme.fromSeed(
      seedColor: _accentColor,
      brightness: brightness,
    ).copyWith(
      primary: _accentColor,
      onPrimary: Colors.white,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: scheme.surface,
      cardTheme: CardThemeData(
        color: scheme.surfaceContainerLow,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: scheme.outlineVariant.withValues(alpha: .55)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: scheme.surfaceContainerLow,
        isDense: true,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        constraints: const BoxConstraints(minHeight: 44),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: scheme.outlineVariant),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: scheme.outlineVariant),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: scheme.primary, width: 1.5),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 44),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          minimumSize: const Size(0, 44),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 44),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(minimumSize: const Size(0, 44)),
      ),
      checkboxTheme: CheckboxThemeData(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
        side: BorderSide(color: scheme.outline),
      ),
      radioTheme: RadioThemeData(
        fillColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? scheme.primary
              : scheme.outline,
        ),
      ),
      switchTheme: SwitchThemeData(
        trackOutlineColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? scheme.primary
              : scheme.outline,
        ),
        trackColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? scheme.primaryContainer
              : scheme.surfaceContainerHighest,
        ),
        thumbColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? scheme.onPrimaryContainer
              : scheme.outline,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final locale = _localePreference == 'system'
        ? null
        : Locale(
            _localePreference.substring(0, 2),
            _localePreference.substring(3),
          );
    return MaterialApp(
      title: 'Digital Kiosk',
      debugShowCheckedModeBanner: false,
      theme: _theme(Brightness.light),
      darkTheme: _theme(Brightness.dark),
      themeMode: _themeMode,
      locale: locale,
      supportedLocales: const [Locale('fr', 'FR'), Locale('en', 'US')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ],
      home: _StartupGate(
        accounts: _accounts,
        themeMode: _themeMode,
        onThemeModeChanged: (mode) => setState(() => _themeMode = mode),
        accentColor: _accentColor,
        onAccentColorChanged: _setAccentColor,
        localePreference: _localePreference,
        onLocalePreferenceChanged: _setLocalePreference,
      ),
    );
  }
}

class _StartupGate extends StatefulWidget {
  const _StartupGate({
    required this.accounts,
    required this.themeMode,
    required this.onThemeModeChanged,
    required this.accentColor,
    required this.onAccentColorChanged,
    required this.localePreference,
    required this.onLocalePreferenceChanged,
  });

  final MobileAccountsManager accounts;
  final ThemeMode themeMode;
  final ValueChanged<ThemeMode> onThemeModeChanged;
  final Color accentColor;
  final Future<void> Function(Color) onAccentColorChanged;
  final String localePreference;
  final Future<void> Function(String) onLocalePreferenceChanged;

  @override
  State<_StartupGate> createState() => _StartupGateState();
}

class _StartupGateState extends State<_StartupGate> {
  late final Future<void> _restore = widget.accounts.restore();
  Future<void>? _serverCheck;
  String? _checkedServer;
  MobileSession? _checkedSession;

  Future<void> _retryServerCheck() {
    final session = widget.accounts.activeSession;
    final server = session?.serverUrl;
    if (server == null) {
      return Future<void>.error(
        const MobileApiException(MobileSession.serverUnavailableMessage),
      );
    }
    _checkedServer = server;
    return _serverCheck = _checkServerAndRotate(server);
  }

  Future<void> _checkServerAndRotate(String server) async {
    final session = widget.accounts.activeSession;
    if (session == null) {
      throw const MobileApiException(MobileSession.serverUnavailableMessage);
    }
    await session.checkServer(server);
    await session.rotateAccessToken();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<void>(
      future: _restore,
      builder: (context, restored) {
        if (restored.hasError) {
          return _StartupErrorPage(
            message: companionText(
              context,
              CompanionMessage.networkUnavailableDetails,
            ),
          );
        }
        if (restored.connectionState != ConnectionState.done) {
          return const _StartupLoadingPage();
        }
        return AnimatedBuilder(
          animation: widget.accounts,
          builder: (context, _) {
            final session = widget.accounts.activeSession;
            if (session == null) return const _StartupLoadingPage();
            return AnimatedBuilder(
              animation: session,
              builder: (context, _) {
                if (!session.isConnected) {
                  if (pendingPairingIntent.value != null) {
                    return DashboardShell(
                      session: session,
                      accounts: widget.accounts,
                      themeMode: widget.themeMode,
                      onThemeModeChanged: widget.onThemeModeChanged,
                      accentColor: widget.accentColor,
                      onAccentColorChanged: widget.onAccentColorChanged,
                      localePreference: widget.localePreference,
                      onLocalePreferenceChanged:
                          widget.onLocalePreferenceChanged,
                    );
                  }
                  return _WelcomePage(
                    session: session,
                    accounts: widget.accounts,
                  );
                }
                if (!identical(_checkedSession, session) ||
                    _checkedServer != session.serverUrl ||
                    _serverCheck == null) {
                  final server = session.serverUrl;
                  _checkedSession = session;
                  _checkedServer = server;
                  _serverCheck = server == null
                      ? Future<void>.error(
                          const MobileApiException(
                            MobileSession.serverUnavailableMessage,
                          ),
                        )
                      : _checkServerAndRotate(server);
                }
                return FutureBuilder<void>(
                  future: _serverCheck,
                  builder: (context, checked) {
                    if (checked.connectionState != ConnectionState.done) {
                      return const _StartupLoadingPage();
                    }
                    if (checked.hasError) {
                      return _StartupErrorPage(
                        message: companionText(
                          context,
                          CompanionMessage.networkUnavailableDetails,
                        ),
                        onRetry: () => setState(_retryServerCheck),
                        onChangeServer: () => session.logout(),
                      );
                    }
                    return DashboardShell(
                      session: session,
                      accounts: widget.accounts,
                      themeMode: widget.themeMode,
                      onThemeModeChanged: widget.onThemeModeChanged,
                      accentColor: widget.accentColor,
                      onAccentColorChanged: widget.onAccentColorChanged,
                      localePreference: widget.localePreference,
                      onLocalePreferenceChanged:
                          widget.onLocalePreferenceChanged,
                    );
                  },
                );
              },
            );
          },
        );
      },
    );
  }
}

class _StartupLoadingPage extends StatelessWidget {
  const _StartupLoadingPage();

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(child: CircularProgressIndicator()),
    );
  }
}

class _StartupErrorPage extends StatelessWidget {
  const _StartupErrorPage({
    required this.message,
    this.onRetry,
    this.onChangeServer,
  });

  final String message;
  final VoidCallback? onRetry;
  final VoidCallback? onChangeServer;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  SvgPicture.asset(
                    'assets/icons/Favicon.svg',
                    width: 56,
                    height: 56,
                  ),
                  const SizedBox(height: 24),
                  Icon(
                    Icons.cloud_off_outlined,
                    size: 44,
                    color: theme.colorScheme.error,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    companionText(context, CompanionMessage.serverUnavailable),
                    style: theme.textTheme.headlineSmall,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 10),
                  Text(message, textAlign: TextAlign.center),
                  if (onRetry != null || onChangeServer != null) ...[
                    const SizedBox(height: 24),
                    if (onRetry != null)
                      FilledButton.icon(
                        onPressed: onRetry,
                        icon: const Icon(Icons.refresh),
                        label: Text(
                            companionText(context, CompanionMessage.retry)),
                      ),
                    if (onChangeServer != null) ...[
                      const SizedBox(height: 8),
                      TextButton(
                        onPressed: onChangeServer,
                        child: Text(companionText(
                          context,
                          CompanionMessage.changeServer,
                        )),
                      ),
                    ],
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _WelcomePage extends StatefulWidget {
  const _WelcomePage({
    required this.session,
    required this.accounts,
  });

  final MobileSession session;
  final MobileAccountsManager accounts;

  @override
  State<_WelcomePage> createState() => _WelcomePageState();
}

class _WelcomePageState extends State<_WelcomePage> {
  late final TextEditingController _server =
      TextEditingController(text: widget.session.serverUrl ?? '');
  Timer? _pollTimer;
  String? _error;

  @override
  void initState() {
    super.initState();
    _error = widget.session.connectionError;
    if (widget.session.isWaitingForApproval) _startPolling();
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _server.dispose();
    super.dispose();
  }

  Future<void> _connect() async {
    final authorizationOpenFailure = companionText(
      context,
      CompanionMessage.authorizationOpenFailed,
    );
    final deviceType = _companionDeviceType(context);
    setState(() => _error = null);
    try {
      await widget.session.checkServer(_server.text);
      await widget.session.setServerUrl(_server.text);
      if (widget.session.isConnected) return;
      if (widget.session.isWaitingForApproval) {
        await _reopenApproval();
        _startPolling();
        if (mounted) setState(() {});
        return;
      }
      final approval = await widget.session.requestApproval(
        deviceName: 'Digital Kiosk Companion',
        platform: defaultTargetPlatform.name,
        deviceType: deviceType,
      );
      if (!await launchUrl(approval, mode: LaunchMode.externalApplication)) {
        throw MobileApiException(
          authorizationOpenFailure,
        );
      }
      _startPolling();
      if (mounted) setState(() {});
    } catch (error) {
      if (mounted) setState(() => _error = _localizeError(context, error));
    }
  }

  void _startPolling() {
    if (widget.session.serverUrl == null) return;
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(const Duration(seconds: 4), (_) => _poll());
    _poll();
  }

  Future<void> _poll() async {
    if (!widget.session.isWaitingForApproval || widget.session.isBusy) return;
    try {
      await widget.session.pollApproval();
      if (!widget.session.isWaitingForApproval) _pollTimer?.cancel();
      if (mounted) {
        setState(() => _error = _localizeSessionError(context, widget.session));
      }
    } catch (error) {
      if (mounted) setState(() => _error = _localizeError(context, error));
    }
  }

  Future<void> _reopenApproval() async {
    final uri = widget.session.approvalUri;
    if (uri == null) return;
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) &&
        mounted) {
      setState(
        () => _error = companionText(
          context,
          CompanionMessage.authorizationOpenFailed,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final waiting =
        widget.session.isWaitingForApproval && widget.session.serverUrl != null;
    return Scaffold(
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(22, 28, 22, 40),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      SvgPicture.asset(
                        'assets/icons/Favicon.svg',
                        width: 42,
                        height: 42,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Digital Kiosk',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: theme.colorScheme.primary,
                          ),
                        ),
                      ),
                      IconButton(
                        tooltip: companionText(
                          context,
                          CompanionMessage.manageConnections,
                        ),
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => MobileAccountsPage(
                              accounts: widget.accounts,
                            ),
                          ),
                        ),
                        icon: const Icon(Icons.manage_accounts_outlined),
                      ),
                    ],
                  ),
                  const SizedBox(height: 38),
                  Text(companionText(context, CompanionMessage.welcome),
                      style: theme.textTheme.headlineMedium),
                  const SizedBox(height: 8),
                  Text(
                    waiting
                        ? companionText(
                            context,
                            CompanionMessage.authorizeDevice,
                          )
                        : companionText(
                            context,
                            CompanionMessage.connectToServer,
                          ),
                    style: theme.textTheme.bodyLarge?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(22),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (waiting) ...[
                            _InlineNotice(
                              icon: Icons.hourglass_top,
                              text: companionText(
                                context,
                                CompanionMessage.approvalPending,
                              ),
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: _reopenApproval,
                              icon: const Icon(Icons.open_in_browser),
                              label: Text(companionText(
                                context,
                                CompanionMessage.openAuthorization,
                              )),
                            ),
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: _poll,
                              icon: const Icon(Icons.refresh),
                              label: Text(companionText(
                                context,
                                CompanionMessage.checkNow,
                              )),
                            ),
                          ] else ...[
                            Text(
                              companionText(
                                  context, CompanionMessage.addServer),
                              style: theme.textTheme.titleLarge,
                            ),
                            const SizedBox(height: 8),
                            Text(
                              companionText(
                                context,
                                CompanionMessage.approvedByAdministrator,
                              ),
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                            const SizedBox(height: 18),
                            TextField(
                              controller: _server,
                              keyboardType: TextInputType.url,
                              autocorrect: false,
                              decoration: InputDecoration(
                                labelText: companionText(
                                  context,
                                  CompanionMessage.instanceUrl,
                                ),
                                hintText: companionText(
                                  context,
                                  CompanionMessage.serverAddressHint,
                                ),
                                helperText: companionText(
                                  context,
                                  CompanionMessage.defaultProtocolHelp,
                                ),
                                prefixIcon: const Icon(Icons.link),
                              ),
                              onSubmitted: (_) => _connect(),
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed:
                                  widget.session.isBusy ? null : _connect,
                              icon: widget.session.isBusy
                                  ? const SizedBox.square(
                                      dimension: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.arrow_forward),
                              label: Text(companionText(
                                context,
                                CompanionMessage.continueAction,
                              )),
                            ),
                          ],
                          if (_error != null) ...[
                            const SizedBox(height: 16),
                            Text(
                              _error == widget.session.connectionError
                                  ? _localizeSessionError(
                                      context,
                                      widget.session,
                                    )
                                  : _error!,
                              style: TextStyle(color: theme.colorScheme.error),
                              textAlign: TextAlign.center,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    companionText(context, CompanionMessage.permissionsNotice),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class DashboardShell extends StatefulWidget {
  const DashboardShell({
    super.key,
    required this.session,
    required this.accounts,
    required this.themeMode,
    required this.onThemeModeChanged,
    required this.accentColor,
    required this.onAccentColorChanged,
    required this.localePreference,
    required this.onLocalePreferenceChanged,
  });

  final MobileSession session;
  final MobileAccountsManager accounts;
  final ThemeMode themeMode;
  final ValueChanged<ThemeMode> onThemeModeChanged;
  final Color accentColor;
  final Future<void> Function(Color) onAccentColorChanged;
  final String localePreference;
  final Future<void> Function(String) onLocalePreferenceChanged;

  @override
  State<DashboardShell> createState() => _DashboardShellState();
}

class _DashboardShellState extends State<DashboardShell> {
  int _selectedIndex = 0;

  static const _pages = <_Destination>[
    _Destination(CompanionMessage.home, Icons.space_dashboard_outlined,
        Icons.space_dashboard),
    _Destination(CompanionMessage.screens, Icons.desktop_windows_outlined,
        Icons.desktop_windows),
    _Destination(CompanionMessage.rooms, Icons.meeting_room_outlined,
        Icons.meeting_room),
    _Destination(CompanionMessage.calendar, Icons.calendar_month_outlined,
        Icons.calendar_month),
    _Destination(CompanionMessage.news, Icons.article_outlined, Icons.article),
    _Destination(
        CompanionMessage.alerts, Icons.notifications_none, Icons.notifications),
  ];

  @override
  void initState() {
    super.initState();
    pendingPairingIntent.addListener(_openPairing);
    if (pendingPairingIntent.value != null) _selectedIndex = 1;
  }

  @override
  void dispose() {
    pendingPairingIntent.removeListener(_openPairing);
    super.dispose();
  }

  void _openPairing() {
    if (!mounted || pendingPairingIntent.value == null) return;
    setState(() => _selectedIndex = 1);
  }

  void _openAccounts() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => MobileAccountsPage(accounts: widget.accounts),
      ),
    );
  }

  void _openSettings() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsPage(
          session: widget.session,
          themeMode: widget.themeMode,
          onThemeModeChanged: widget.onThemeModeChanged,
          accentColor: widget.accentColor,
          onAccentColorChanged: widget.onAccentColorChanged,
          localePreference: widget.localePreference,
          onLocalePreferenceChanged: widget.onLocalePreferenceChanged,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.session,
      builder: (context, _) {
        return LayoutBuilder(
          builder: (context, constraints) {
            final wide = constraints.maxWidth >= 760;
            final page = switch (_selectedIndex) {
              0 => OverviewPage(session: widget.session),
              1 => ScreensPage(session: widget.session),
              2 => RoomsPage(session: widget.session),
              3 => CalendarPage(session: widget.session),
              4 => NewsPage(session: widget.session),
              _ => AlertsPage(session: widget.session),
            };
            return Scaffold(
              appBar: AppBar(
                titleSpacing: 18,
                title: Row(
                  children: [
                    SvgPicture.asset(
                      'assets/icons/Favicon.svg',
                      width: 30,
                      height: 30,
                    ),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Text(
                        wide
                            ? 'Digital Kiosk'
                            : _pages[_selectedIndex].label(context),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.titleLarge?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                    ),
                  ],
                ),
                actions: [
                  IconButton(
                    tooltip: companionText(
                      context,
                      CompanionMessage.manageConnections,
                    ),
                    onPressed: _openAccounts,
                    icon: const Icon(Icons.manage_accounts_outlined),
                  ),
                  IconButton(
                    tooltip: companionText(context, CompanionMessage.settings),
                    onPressed: _openSettings,
                    icon: const Icon(Icons.settings_outlined),
                  ),
                  const SizedBox(width: 6),
                ],
              ),
              body: SafeArea(
                top: false,
                child: Row(
                  children: [
                    if (wide)
                      NavigationRail(
                        extended: constraints.maxWidth >= 1080,
                        selectedIndex: _selectedIndex,
                        onDestinationSelected: (index) =>
                            setState(() => _selectedIndex = index),
                        destinations: [
                          for (final destination in _pages)
                            NavigationRailDestination(
                              icon: Icon(destination.icon),
                              selectedIcon: Icon(destination.selectedIcon),
                              label: Text(destination.label(context)),
                            ),
                        ],
                        trailing: Padding(
                          padding: const EdgeInsets.only(top: 14),
                          child: Column(
                            children: [
                              IconButton(
                                tooltip: companionText(
                                  context,
                                  CompanionMessage.manageConnections,
                                ),
                                onPressed: _openAccounts,
                                icon:
                                    const Icon(Icons.manage_accounts_outlined),
                              ),
                              IconButton(
                                tooltip: companionText(
                                  context,
                                  CompanionMessage.settings,
                                ),
                                onPressed: _openSettings,
                                icon: const Icon(Icons.settings_outlined),
                              ),
                            ],
                          ),
                        ),
                      ),
                    if (wide) const VerticalDivider(width: 1),
                    Expanded(
                      child: Align(
                        alignment: Alignment.topCenter,
                        child: ConstrainedBox(
                          key: const ValueKey('dashboard-page-width'),
                          constraints: const BoxConstraints(maxWidth: 1280),
                          child: AnimatedSwitcher(
                            duration: const Duration(milliseconds: 180),
                            child: KeyedSubtree(
                              key: ValueKey(_selectedIndex),
                              child: page,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              bottomNavigationBar: wide
                  ? null
                  : NavigationBar(
                      selectedIndex: _selectedIndex,
                      onDestinationSelected: (index) =>
                          setState(() => _selectedIndex = index),
                      destinations: [
                        for (final destination in _pages)
                          NavigationDestination(
                            icon: Icon(destination.icon),
                            selectedIcon: Icon(destination.selectedIcon),
                            label: destination.label(context),
                          ),
                      ],
                    ),
            );
          },
        );
      },
    );
  }
}

class MobileAccountsPage extends StatefulWidget {
  const MobileAccountsPage({super.key, required this.accounts});

  final MobileAccountsManager accounts;

  @override
  State<MobileAccountsPage> createState() => _MobileAccountsPageState();
}

class _MobileAccountsPageState extends State<MobileAccountsPage> {
  bool _busy = false;

  Future<void> _addProfile() async {
    setState(() => _busy = true);
    try {
      final profile = await widget.accounts.addProfile();
      if (mounted) _showConnectDialog(context, profile.session);
    } catch (error) {
      if (mounted) _showError(context, error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _activate(MobileAccountProfile profile) async {
    try {
      await widget.accounts.activate(profile.id);
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  Future<void> _remove(MobileAccountProfile profile) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(companionText(context, CompanionMessage.removeProfile)),
        content:
            Text(companionText(context, CompanionMessage.removeProfileHelp)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(companionText(context, CompanionMessage.cancel)),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(companionText(context, CompanionMessage.remove)),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      final warning = await widget.accounts.remove(profile.id);
      if (warning != null && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(warning)),
        );
      }
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(companionText(context, CompanionMessage.manageConnections)),
      ),
      body: AnimatedBuilder(
        animation: widget.accounts,
        builder: (context, _) {
          final profiles = widget.accounts.profiles;
          final activeId = widget.accounts.activeProfile?.id;
          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              for (final profile in profiles)
                Card(
                  child: ListTile(
                    leading: Icon(
                      profile.session.isConnected
                          ? Icons.cloud_done_outlined
                          : profile.session.isWaitingForApproval
                              ? Icons.hourglass_top
                              : Icons.cloud_outlined,
                    ),
                    title: Text(profile.label),
                    subtitle: Text(
                      [
                        profile.session.serverUrl ??
                            companionText(
                                context, CompanionMessage.notConfigured),
                        profile.session.isConnected
                            ? companionText(context, CompanionMessage.connected)
                            : profile.session.isWaitingForApproval
                                ? companionText(
                                    context, CompanionMessage.pending)
                                : companionText(
                                    context, CompanionMessage.disconnected),
                      ].join('\n'),
                    ),
                    isThreeLine: true,
                    onTap: () => _activate(profile),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (profile.id == activeId)
                          Icon(
                            Icons.check_circle,
                            color: Theme.of(context).colorScheme.primary,
                          ),
                        IconButton(
                          tooltip: companionText(
                            context,
                            CompanionMessage.removeProfile,
                          ),
                          onPressed: _busy ? null : () => _remove(profile),
                          icon: const Icon(Icons.delete_outline),
                        ),
                      ],
                    ),
                  ),
                ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _busy ? null : _addProfile,
                icon: _busy
                    ? const SizedBox.square(
                        dimension: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.add),
                label:
                    Text(companionText(context, CompanionMessage.addProfile)),
              ),
              const SizedBox(height: 12),
              _InlineNotice(
                icon: Icons.lock_outline,
                text:
                    companionText(context, CompanionMessage.profileStorageHelp),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _Destination {
  const _Destination(this.message, this.icon, this.selectedIcon);
  final CompanionMessage message;
  final IconData icon;
  final IconData selectedIcon;

  String label(BuildContext context) => companionText(context, message);
}

class OverviewPage extends StatelessWidget {
  const OverviewPage({super.key, required this.session});
  final MobileSession session;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.fromLTRB(24, 24, 24, 36),
      children: [
        Text(companionText(context, CompanionMessage.welcome),
            style: theme.textTheme.headlineMedium),
        const SizedBox(height: 6),
        Text(
          session.isConnected
              ? companionText(context, CompanionMessage.overviewConnected)
              : companionText(context, CompanionMessage.overviewDisconnected),
          style: theme.textTheme.bodyLarge?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: 24),
        _ConnectionBanner(session: session),
        if (session.isConnected) ...[
          const SizedBox(height: 22),
          _FleetSummary(session: session),
          const SizedBox(height: 22),
          _UpcomingMeetings(session: session),
          const SizedBox(height: 22),
          Text(companionText(context, CompanionMessage.quickActions),
              style: theme.textTheme.titleLarge),
          const SizedBox(height: 12),
          _QuickActions(session: session),
        ] else ...[
          const SizedBox(height: 28),
          Text(companionText(context, CompanionMessage.gettingStarted),
              style: theme.textTheme.titleLarge),
          const SizedBox(height: 12),
          const _GettingStarted(),
        ],
      ],
    );
  }
}

class _ConnectionBanner extends StatelessWidget {
  const _ConnectionBanner({required this.session});
  final MobileSession session;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final connected = session.isConnected;
    final information = Row(
      children: [
        Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            color: connected
                ? theme.colorScheme.tertiaryContainer
                : theme.colorScheme.primaryContainer,
            borderRadius: BorderRadius.circular(15),
          ),
          child: Icon(
            connected ? Icons.cloud_done_outlined : Icons.cloud_outlined,
            color: connected
                ? theme.colorScheme.onTertiaryContainer
                : theme.colorScheme.onPrimaryContainer,
          ),
        ),
        const SizedBox(width: 16),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                connected
                    ? companionText(
                        context, CompanionMessage.connectedToInstance)
                    : companionText(
                        context, CompanionMessage.configureConnection),
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                connected
                    ? session.serverUrl ?? ''
                    : companionText(
                        context,
                        CompanionMessage.administratorApprovalNotice,
                      ),
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ],
    );
    final action = !connected
        ? FilledButton.icon(
            onPressed: session.isBusy
                ? null
                : () => _showConnectDialog(context, session),
            icon: const Icon(Icons.add_link),
            label: Text(companionText(context, CompanionMessage.connect)),
          )
        : _StatusTag(
            label: companionText(context, CompanionMessage.online),
            icon: Icons.check_circle,
          );
    return LayoutBuilder(
      builder: (context, constraints) => Card(
        child: Padding(
          padding: const EdgeInsets.all(22),
          child: constraints.maxWidth < 540
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    information,
                    const SizedBox(height: 16),
                    Align(alignment: Alignment.centerRight, child: action),
                  ],
                )
              : Row(
                  children: [
                    Expanded(child: information),
                    const SizedBox(width: 16),
                    action,
                  ],
                ),
        ),
      ),
    );
  }
}

class _FleetSummary extends StatefulWidget {
  const _FleetSummary({required this.session});
  final MobileSession session;

  @override
  State<_FleetSummary> createState() => _FleetSummaryState();
}

class _FleetSummaryState extends State<_FleetSummary> {
  late Future<List<Map<String, dynamic>>> _screens =
      widget.session.loadScreens();
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _refreshTimer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (mounted && widget.session.isConnected) {
        setState(() => _screens = widget.session.loadScreens());
      }
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<Map<String, dynamic>>>(
      future: _screens,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return _LoadMessage(
            icon: Icons.cloud_off_outlined,
            title: companionText(context, CompanionMessage.fleetUnavailable),
            message: _localizeError(context, snapshot.error!),
            onRetry: () =>
                setState(() => _screens = widget.session.loadScreens()),
          );
        }
        if (!snapshot.hasData) {
          return _LoadingPanel(
            label: companionText(context, CompanionMessage.loadingFleet),
          );
        }
        final screens = snapshot.data!;
        final online = screens
            .where((screen) =>
                screen['data'] is Map &&
                (screen['data'] as Map)['status'] == 'online')
            .length;
        final offline = screens
            .where((screen) =>
                screen['data'] is Map &&
                (screen['data'] as Map)['status'] == 'offline')
            .length;
        final degraded = screens
            .where((screen) =>
                screen['data'] is Map &&
                (screen['data'] as Map)['status'] == 'degraded')
            .length;
        final pending = screens
            .where((screen) =>
                screen['data'] is Map &&
                (screen['data'] as Map)['status'] == 'pending')
            .length;
        final panels = [
          _MetricPanel(
            icon: Icons.desktop_windows_outlined,
            label: companionText(context, CompanionMessage.players),
            value: '${screens.length}',
            footnote: companionText(context, CompanionMessage.fleetCount),
          ),
          _MetricPanel(
            icon: Icons.wifi,
            label: companionText(context, CompanionMessage.online),
            value: '$online',
            footnote: companionText(context, CompanionMessage.available),
            color: Theme.of(context).colorScheme.tertiary,
          ),
          _MetricPanel(
            icon: Icons.wifi_off,
            label: companionText(context, CompanionMessage.offline),
            value: '$offline',
            footnote: companionText(context, CompanionMessage.checkRequired),
            color: offline > 0 ? Theme.of(context).colorScheme.error : null,
          ),
          _MetricPanel(
            icon: Icons.warning_amber_outlined,
            label: companionText(context, CompanionMessage.degraded),
            value: '$degraded',
            footnote: companionText(context, CompanionMessage.checkRequired),
            color: degraded > 0 ? const Color(0xFFB15D00) : null,
          ),
          _MetricPanel(
            icon: Icons.hourglass_empty,
            label: companionText(context, CompanionMessage.pending),
            value: '$pending',
            footnote: companionText(context, CompanionMessage.pairingRequests),
          ),
        ];
        return LayoutBuilder(
          builder: (context, constraints) {
            if (constraints.maxWidth >= 960) {
              return Row(
                children: [
                  for (var index = 0; index < panels.length; index++) ...[
                    Expanded(child: panels[index]),
                    if (index < panels.length - 1) const SizedBox(width: 12),
                  ],
                ],
              );
            }
            final columns = constraints.maxWidth < 540 ? 2 : 3;
            return Wrap(
              spacing: 12,
              runSpacing: 12,
              children: [
                for (final panel in panels)
                  SizedBox(
                    width:
                        (constraints.maxWidth - 12 * (columns - 1)) / columns,
                    child: panel,
                  ),
              ],
            );
          },
        );
      },
    );
  }
}

class _UpcomingMeetings extends StatefulWidget {
  const _UpcomingMeetings({required this.session});
  final MobileSession session;

  @override
  State<_UpcomingMeetings> createState() => _UpcomingMeetingsState();
}

class _UpcomingMeetingsState extends State<_UpcomingMeetings> {
  late Future<
      ({
        List<Map<String, dynamic>> meetings,
        List<Map<String, dynamic>> rooms
      })> _data = _load();
  Timer? _refreshTimer;

  String _roomLabel(Map<String, dynamic> room) {
    final data = room['data'] is Map
        ? Map<String, dynamic>.from(room['data'] as Map)
        : const <String, dynamic>{};
    final name = (room['name'] ?? '').toString();
    final number = data['number']?.toString();
    return number == null || number.isEmpty ? name : '$name · $number';
  }

  Future<
      ({
        List<Map<String, dynamic>> meetings,
        List<Map<String, dynamic>> rooms
      })> _load() async {
    final now = DateTime.now();
    final meetings = await widget.session.loadMeetings(
      from: now,
      to: now.add(const Duration(days: 90)),
    );
    final rooms = await widget.session.loadRooms();
    return (meetings: meetings, rooms: rooms);
  }

  @override
  void initState() {
    super.initState();
    _refreshTimer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (mounted && widget.session.isConnected) {
        setState(() => _data = _load());
      }
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<
        ({
          List<Map<String, dynamic>> meetings,
          List<Map<String, dynamic>> rooms
        })>(
      future: _data,
      builder: (context, snapshot) {
        final title = companionText(context, CompanionMessage.upcomingEvents);
        if (snapshot.hasError) {
          return _LoadMessage(
            icon: Icons.event_busy_outlined,
            title: title,
            message: _localizeError(context, snapshot.error!),
            onRetry: () => setState(() => _data = _load()),
          );
        }
        if (!snapshot.hasData) {
          return _LoadingPanel(
            label: companionText(context, CompanionMessage.synchronizing),
          );
        }
        final data = snapshot.data!;
        final candidates = data.meetings.where((meeting) {
          final values =
              meeting['data'] is Map ? meeting['data'] as Map : meeting;
          return values['status'] != 'cancelled';
        }).toList()
          ..sort((left, right) {
            final leftData = left['data'] is Map ? left['data'] as Map : left;
            final rightData =
                right['data'] is Map ? right['data'] as Map : right;
            return DateTime.parse(leftData['startsAt'].toString())
                .compareTo(DateTime.parse(rightData['startsAt'].toString()));
          });
        final seenSeries = <String>{};
        final meetings = candidates
            .where((meeting) => seenSeries.add(
                  meeting['id']?.toString() ??
                      meeting['occurrenceId']?.toString() ??
                      '${meeting['name']}',
                ))
            .toList();
        final localizations = MaterialLocalizations.of(context);
        final roomsById = {
          for (final room in data.rooms)
            if (room['id'] != null) room['id'].toString(): _roomLabel(room),
        };
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 10),
            if (meetings.isEmpty)
              Card(
                child: ListTile(
                  leading: const Icon(Icons.event_available_outlined),
                  title: Text(companionText(
                    context,
                    CompanionMessage.noUpcomingEvents,
                  )),
                ),
              )
            else
              for (final meeting in meetings.take(5))
                Builder(builder: (context) {
                  final event =
                      meeting['data'] is Map ? meeting['data'] as Map : meeting;
                  final startsAt =
                      DateTime.parse(event['startsAt'].toString()).toLocal();
                  final endsAt =
                      DateTime.parse(event['endsAt'].toString()).toLocal();
                  final time =
                      '${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(startsAt))} – ${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(endsAt))}';
                  final room = roomsById[event['roomId']?.toString()];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: Icon(
                          event['recurrence'] is Map
                              ? Icons.repeat_outlined
                              : Icons.event_outlined,
                          color: Theme.of(context).colorScheme.primary,
                        ),
                        title: Text(
                          (event['title'] ?? meeting['name'] ?? '').toString(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text([
                          time,
                          localizations.formatShortDate(startsAt),
                          if (room != null && room.isNotEmpty) room,
                        ].join(' · ')),
                      ),
                    ),
                  );
                }),
          ],
        );
      },
    );
  }
}

class _MetricPanel extends StatelessWidget {
  const _MetricPanel({
    required this.icon,
    required this.label,
    required this.value,
    required this.footnote,
    this.color,
  });
  final IconData icon;
  final String label;
  final String value;
  final String footnote;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [
              Icon(icon, size: 19, color: color ?? theme.colorScheme.primary),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  label,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.labelLarge,
                ),
              ),
            ]),
            const SizedBox(height: 18),
            Text(value,
                style: theme.textTheme.headlineMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                  color: color,
                )),
            Text(footnote,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                )),
          ],
        ),
      ),
    );
  }
}

class _QuickActions extends StatelessWidget {
  const _QuickActions({required this.session});
  final MobileSession session;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 12,
      runSpacing: 12,
      children: [
        ActionChip(
          avatar: const Icon(Icons.qr_code_scanner),
          label: Text(companionText(context, CompanionMessage.pairPlayer)),
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => PairingScannerPage(session: session),
            ),
          ),
        ),
        ActionChip(
          avatar: const Icon(Icons.notifications_outlined),
          label: Text(companionText(context, CompanionMessage.viewAlerts)),
          onPressed: () => _openAlerts(context),
        ),
        ActionChip(
          avatar: const Icon(Icons.calendar_month_outlined),
          label: Text(companionText(context, CompanionMessage.calendar)),
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => Scaffold(
                appBar: AppBar(
                  title:
                      Text(companionText(context, CompanionMessage.calendar)),
                ),
                body: CalendarPage(session: session),
              ),
            ),
          ),
        ),
      ],
    );
  }

  void _openAlerts(BuildContext context) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => AlertsPage(session: session),
      ),
    );
  }
}

class _GettingStarted extends StatelessWidget {
  const _GettingStarted();

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    const rows = [
      (
        '01',
        CompanionMessage.stepConnectTitle,
        CompanionMessage.stepConnectDescription,
      ),
      (
        '02',
        CompanionMessage.stepCheckTitle,
        CompanionMessage.stepCheckDescription,
      ),
      (
        '03',
        CompanionMessage.stepOnsiteTitle,
        CompanionMessage.stepOnsiteDescription,
      ),
    ];
    return Column(
      children: [
        for (final row in rows) ...[
          Card(
            child: ListTile(
              leading: Text(row.$1,
                  style: theme.textTheme.titleMedium?.copyWith(
                    color: theme.colorScheme.primary,
                    fontWeight: FontWeight.w700,
                  )),
              title: Text(companionText(context, row.$2)),
              subtitle: Text(companionText(context, row.$3)),
            ),
          ),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}

class RoomsPage extends StatefulWidget {
  const RoomsPage({super.key, required this.session});
  final MobileSession session;

  @override
  State<RoomsPage> createState() => _RoomsPageState();
}

class _RoomsPageState extends State<RoomsPage> {
  late Future<List<Map<String, dynamic>>> _roomsFuture =
      widget.session.loadRooms();
  bool _saving = false;

  Future<void> _refreshRooms() async {
    final future = widget.session.loadRooms();
    setState(() => _roomsFuture = future);
    try {
      await future;
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  Future<void> _editRoom([Map<String, dynamic>? room]) async {
    final draft = await showDialog<_RoomDraft>(
      context: context,
      builder: (context) => _RoomEditorDialog(room: room),
    );
    if (draft == null || !mounted) return;
    setState(() => _saving = true);
    try {
      await widget.session.saveRoom(
        id: room?['id']?.toString(),
        name: draft.name,
        number: draft.number,
        location: draft.location,
        groupIds: draft.groupIds,
      );
      if (!mounted) return;
      setState(() {
        _saving = false;
        _roomsFuture = widget.session.loadRooms();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(companionText(context, CompanionMessage.roomSaved)),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() => _saving = false);
      _showError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.session.isConnected) {
      return _ConnectionRequired(
        title: companionText(context, CompanionMessage.rooms),
        session: widget.session,
        message: companionText(context, CompanionMessage.connectToServer),
      );
    }
    final theme = Theme.of(context);
    return RefreshIndicator(
      onRefresh: _refreshRooms,
      child: FutureBuilder<List<Map<String, dynamic>>>(
        future: _roomsFuture,
        builder: (context, snapshot) => ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(24, 22, 24, 32),
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    companionText(context, CompanionMessage.rooms),
                    style: theme.textTheme.headlineMedium,
                  ),
                ),
                FilledButton.tonalIcon(
                  onPressed: _saving ? null : () => _editRoom(),
                  icon: _saving
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.add),
                  label: Text(companionText(context, CompanionMessage.addRoom)),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              companionText(context, CompanionMessage.roomsDescription),
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 20),
            if (snapshot.hasError)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Text(_localizeError(context, snapshot.error!)),
              )
            else if (!snapshot.hasData)
              const Center(child: CircularProgressIndicator())
            else if (snapshot.data!.isEmpty)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Center(
                  child: Text(companionText(context, CompanionMessage.noRooms)),
                ),
              )
            else
              for (final room in snapshot.data!) ...[
                Card(
                  child: ListTile(
                    onTap: _saving ? null : () => _editRoom(room),
                    leading: CircleAvatar(
                      backgroundColor:
                          theme.colorScheme.primary.withValues(alpha: .12),
                      child: Icon(
                        Icons.meeting_room_outlined,
                        color: theme.colorScheme.primary,
                      ),
                    ),
                    title: Text((room['name'] ?? '').toString()),
                    subtitle: Text([
                      '${companionText(context, CompanionMessage.roomNumber)}: '
                          '${_roomData(room)['number'] ?? ''}',
                      if ((_roomData(room)['location'] ?? '')
                          .toString()
                          .trim()
                          .isNotEmpty)
                        _roomData(room)['location'].toString(),
                    ].join(' · ')),
                    trailing: IconButton(
                      tooltip: companionText(
                        context,
                        CompanionMessage.editRoom,
                      ),
                      onPressed: _saving ? null : () => _editRoom(room),
                      icon: const Icon(Icons.edit_outlined),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
              ],
          ],
        ),
      ),
    );
  }
}

Map<String, dynamic> _roomData(Map<String, dynamic> room) {
  final data = room['data'];
  return data is Map ? Map<String, dynamic>.from(data) : {};
}

class _RoomDraft {
  const _RoomDraft({
    required this.name,
    required this.number,
    required this.location,
    required this.groupIds,
  });

  final String name;
  final String number;
  final String location;
  final List<String> groupIds;
}

class _RoomEditorDialog extends StatefulWidget {
  const _RoomEditorDialog({required this.room});
  final Map<String, dynamic>? room;

  @override
  State<_RoomEditorDialog> createState() => _RoomEditorDialogState();
}

class _RoomEditorDialogState extends State<_RoomEditorDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nameController;
  late final TextEditingController _numberController;
  late final TextEditingController _locationController;

  List<String> get _groupIds {
    final groupIds = _roomData(widget.room ?? const {})['groupIds'];
    return groupIds is List
        ? groupIds.map((value) => value.toString()).toList()
        : const [];
  }

  @override
  void initState() {
    super.initState();
    final room = widget.room ?? const <String, dynamic>{};
    final data = _roomData(room);
    _nameController =
        TextEditingController(text: (room['name'] ?? '').toString());
    _numberController =
        TextEditingController(text: (data['number'] ?? '').toString());
    _locationController =
        TextEditingController(text: (data['location'] ?? '').toString());
  }

  @override
  void dispose() {
    _nameController.dispose();
    _numberController.dispose();
    _locationController.dispose();
    super.dispose();
  }

  void _save() {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    Navigator.of(context).pop(
      _RoomDraft(
        name: _nameController.text.trim(),
        number: _numberController.text.trim(),
        location: _locationController.text.trim(),
        groupIds: _groupIds,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(
          companionText(
            context,
            widget.room == null
                ? CompanionMessage.addRoom
                : CompanionMessage.editRoom,
          ),
        ),
        content: Form(
          key: _formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: _nameController,
                  maxLength: 180,
                  textCapitalization: TextCapitalization.words,
                  decoration: InputDecoration(
                    labelText:
                        companionText(context, CompanionMessage.roomName),
                  ),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? companionText(
                          context,
                          CompanionMessage.roomNameRequired,
                        )
                      : null,
                ),
                TextFormField(
                  controller: _numberController,
                  maxLength: 80,
                  decoration: InputDecoration(
                    labelText:
                        companionText(context, CompanionMessage.roomNumber),
                  ),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? companionText(
                          context,
                          CompanionMessage.roomNumberRequired,
                        )
                      : null,
                ),
                TextFormField(
                  controller: _locationController,
                  maxLength: 240,
                  decoration: InputDecoration(
                    labelText:
                        companionText(context, CompanionMessage.roomLocation),
                  ),
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: Text(companionText(context, CompanionMessage.cancel)),
          ),
          FilledButton(
            onPressed: _save,
            child: Text(companionText(context, CompanionMessage.save)),
          ),
        ],
      );
}

class ScreensPage extends StatefulWidget {
  const ScreensPage({super.key, required this.session});
  final MobileSession session;

  @override
  State<ScreensPage> createState() => _ScreensPageState();
}

class _ScreensPageState extends State<ScreensPage> {
  PairingTicket? _ticket;
  Map<String, dynamic>? _lookupRequest;
  final TextEditingController _pinController = TextEditingController();
  final FocusNode _pinFocus = FocusNode();
  bool _loading = false;
  bool _lookupBusy = false;
  String? _pinError;
  int _revision = 0;
  Timer? _refreshTimer;

  bool get _supportsQrScan =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  @override
  void initState() {
    super.initState();
    pendingPairingIntent.addListener(_consumeTicket);
    _consumeTicket();
    _refreshTimer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (mounted && widget.session.isConnected) {
        setState(() => _revision += 1);
      }
    });
  }

  @override
  void dispose() {
    pendingPairingIntent.removeListener(_consumeTicket);
    _refreshTimer?.cancel();
    _pinController.dispose();
    _pinFocus.dispose();
    super.dispose();
  }

  Future<void> _startPairingFlow() async {
    if (_supportsQrScan) {
      await _scan();
    } else {
      _pinFocus.requestFocus();
    }
  }

  void _consumeTicket() {
    final ticket = pendingPairingIntent.value;
    if (ticket == null || !mounted) return;
    pendingPairingIntent.value = null;
    unawaited(_acceptScannedTicket(ticket));
  }

  Future<void> _acceptScannedTicket(PairingTicket ticket) async {
    if (!mounted) return;
    setState(() {
      _ticket = ticket;
      _lookupRequest = null;
    });
    if (ticket.ticketId != null) {
      await _openScannedTicket({'id': ticket.ticketId});
    } else if (RegExp(r'^\d{8}$').hasMatch(ticket.pin)) {
      _pinController.text = ticket.pin;
      await _lookupPin(confirmImmediately: true);
    }
  }

  Future<void> _scan() async {
    if (!_supportsQrScan) return;
    final ticket = await Navigator.of(context).push<PairingTicket>(
      MaterialPageRoute(
        builder: (_) => PairingScannerPage(session: widget.session),
      ),
    );
    if (ticket != null && mounted) {
      await _acceptScannedTicket(ticket);
    }
  }

  Future<void> _openScannedTicket(Map<String, dynamic> scannedRequest) async {
    final requestExpired = companionText(
      context,
      CompanionMessage.scannedRequestExpired,
    );
    final ticketId = _ticket?.ticketId ?? scannedRequest['id']?.toString();
    if (ticketId == null) return;
    try {
      if (_lookupRequest?['id']?.toString() == ticketId) {
        await _reviewPairing(_lookupRequest!);
        return;
      }
      final requests = await widget.session.loadPairingRequests();
      final matches = requests.where(
        (request) => (request['id'] ?? request['ticketId']) == ticketId,
      );
      if (matches.isEmpty) {
        throw MobileApiException(requestExpired);
      }

      await _reviewPairing(matches.first);
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  Future<void> _lookupPin({bool confirmImmediately = false}) async {
    setState(() {
      _lookupBusy = true;
      _pinError = null;
      _ticket = null;
      _lookupRequest = null;
    });
    try {
      final pin = _pinController.text.trim();
      final result = await widget.session.lookupPairingPin(pin);
      if (!mounted) return;
      setState(() {
        _ticket = PairingTicket(
          pin: pin,
          ticketId: result['id']?.toString(),
          deviceId: result['deviceName']?.toString(),
        );
        _lookupRequest = Map<String, dynamic>.from(result);
      });
      if (confirmImmediately) await _reviewPairing(result);
    } catch (error) {
      if (mounted) setState(() => _pinError = _localizeError(context, error));
    } finally {
      if (mounted) setState(() => _lookupBusy = false);
    }
  }

  Future<void> _reviewPairing(Map<String, dynamic> request) async {
    final ticketId = (request['id'] ?? request['ticketId'])?.toString();
    if (ticketId == null) return;
    final reconnecting = request['screenId'] is String &&
        (request['screenId'] as String).isNotEmpty;
    var screenName = (request['deviceName'] ??
            request['name'] ??
            companionText(context, CompanionMessage.defaultPlayerName))
        .toString();
    final decision = await showDialog<_PairingDecision>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(companionText(
          context,
          reconnecting
              ? CompanionMessage.reconnectingPlayer
              : CompanionMessage.pairingDecisionTitle,
        )),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text((request['deviceName'] ?? request['name'] ?? ticketId)
                .toString()),
            const SizedBox(height: 14),
            if (reconnecting)
              Text(companionText(
                context,
                CompanionMessage.reconnectingPlayerHelp,
              ))
            else
              TextFormField(
                initialValue: screenName,
                onChanged: (value) => screenName = value,
                decoration: InputDecoration(
                  labelText: companionText(
                    context,
                    CompanionMessage.fleetDeviceName,
                  ),
                ),
              ),
            const SizedBox(height: 8),
            Text(companionText(
              context,
              CompanionMessage.verifyPhysicalCode,
            )),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(companionText(context, CompanionMessage.cancel)),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, _PairingDecision.reject),
            child: Text(companionText(context, CompanionMessage.reject)),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, _PairingDecision.approve),
            child: Text(companionText(
              context,
              reconnecting
                  ? CompanionMessage.reconnectPlayer
                  : CompanionMessage.approve,
            )),
          ),
        ],
      ),
    );
    if (decision == null || !mounted) return;
    setState(() => _loading = true);
    try {
      if (decision == _PairingDecision.reject) {
        await widget.session.rejectPairing(ticketId: ticketId);
      } else {
        await widget.session.approvePairing(
          ticketId: ticketId,
          screenName: screenName.trim(),
        );
      }
      if (mounted) {
        setState(() {
          _ticket = null;
          _lookupRequest = null;
          _revision += 1;
        });
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(companionText(
            context,
            decision == _PairingDecision.reject
                ? CompanionMessage.playerRejected
                : reconnecting
                    ? CompanionMessage.playerReconnected
                    : CompanionMessage.playerApproved,
          )),
        ));
      }
    } catch (error) {
      if (mounted) _showError(context, error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _refreshScreens() async {
    if (!widget.session.isConnected) return;
    setState(() => _revision += 1);
    try {
      await Future.wait([
        widget.session.loadScreens(),
        widget.session.loadPairingRequests(),
      ]);
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  Future<void> _editScreen(Map<String, dynamic> screen) async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => ScreenEditorPage(
          session: widget.session,
          screen: screen,
        ),
      ),
    );
    if (saved == true && mounted) setState(() => _revision += 1);
  }

  Future<void> _deleteScreen(Map<String, dynamic> screen) async {
    final id = screen['id']?.toString();
    if (id == null || id.isEmpty) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(companionText(context, CompanionMessage.delete)),
        content: Text(
          companionText(context, CompanionMessage.deletePlayerConfirmation),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(companionText(context, CompanionMessage.cancel)),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(companionText(context, CompanionMessage.delete)),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await widget.session.deleteScreen(id);
      if (mounted) setState(() => _revision += 1);
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (!widget.session.isConnected) {
      return ListView(
        padding: const EdgeInsets.all(24),
        children: [
          if (_ticket != null) ...[
            _TicketPanel(
              ticket: _ticket!,
              onApprove: _openScannedTicket,
              onDismiss: () => setState(() {
                _ticket = null;
                _lookupRequest = null;
              }),
              canApprove: false,
            ),
            const SizedBox(height: 14),
          ],
          SizedBox(
            height: 360,
            child: _ConnectionRequired(
              title: companionText(context, CompanionMessage.screens),
              session: widget.session,
              message: companionText(
                context,
                CompanionMessage.connectToServer,
              ),
            ),
          ),
        ],
      );
    }
    return RefreshIndicator(
      onRefresh: _refreshScreens,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 32),
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(companionText(context, CompanionMessage.screens),
                        style: theme.textTheme.headlineMedium),
                    const SizedBox(height: 4),
                    Text(companionText(context, CompanionMessage.fleetSubtitle),
                        style: theme.textTheme.bodyMedium?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant)),
                  ],
                ),
              ),
              if (_supportsQrScan)
                FilledButton.tonalIcon(
                  onPressed: _scan,
                  icon: const Icon(Icons.qr_code_scanner),
                  label: Text(companionText(context, CompanionMessage.scan)),
                ),
            ],
          ),
          const SizedBox(height: 20),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(companionText(context, CompanionMessage.pairWithPin),
                      style: theme.textTheme.titleMedium),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _pinController,
                    focusNode: _pinFocus,
                    keyboardType: TextInputType.number,
                    textInputAction: TextInputAction.done,
                    maxLength: 8,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: InputDecoration(
                      labelText: companionText(
                        context,
                        CompanionMessage.pinEightDigits,
                      ),
                      counterText: '',
                    ),
                    onSubmitted: (_) => _lookupPin(),
                  ),
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerRight,
                    child: FilledButton.tonalIcon(
                      onPressed: _lookupBusy ? null : _lookupPin,
                      icon: _lookupBusy
                          ? const SizedBox.square(
                              dimension: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.search),
                      label:
                          Text(companionText(context, CompanionMessage.search)),
                    ),
                  ),
                  if (_pinError != null) ...[
                    const SizedBox(height: 8),
                    Text(_pinError!,
                        style: TextStyle(color: theme.colorScheme.error)),
                  ],
                  const SizedBox(height: 8),
                  Text(
                    companionText(
                      context,
                      CompanionMessage.pinPairingSecurityNotice,
                    ),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 18),
          if (_ticket != null)
            _TicketPanel(
              ticket: _ticket!,
              onApprove: _openScannedTicket,
              onDismiss: () => setState(() {
                _ticket = null;
                _lookupRequest = null;
              }),
              canApprove: true,
            ),
          _DataSection<Map<String, dynamic>>(
            key: ValueKey('screens-$_revision'),
            title: companionText(context, CompanionMessage.players),
            loader: widget.session.loadScreens,
            emptyTitle: companionText(
              context,
              CompanionMessage.noRegisteredScreens,
            ),
            emptyMessage: companionText(
              context,
              CompanionMessage.completedPairingAppearsHere,
            ),
            emptyActionLabel: companionText(
              context,
              CompanionMessage.addScreen,
            ),
            onEmptyAction: _startPairingFlow,
            itemBuilder: (context, screen) => _ScreenTile(
              screen: screen,
              onEdit: () => _editScreen(screen),
              onDelete: () => _deleteScreen(screen),
            ),
          ),
          const SizedBox(height: 22),
          _DataSection<Map<String, dynamic>>(
            key: ValueKey('pairing-$_revision'),
            title: companionText(context, CompanionMessage.pairingRequests),
            loader: widget.session.loadPairingRequests,
            emptyTitle: companionText(
              context,
              CompanionMessage.noPendingRequests,
            ),
            emptyMessage: companionText(
              context,
              CompanionMessage.pendingRequestsHelp,
            ),
            itemBuilder: (context, request) => Card(
              child: ListTile(
                leading: const CircleAvatar(
                    child: Icon(Icons.desktop_windows_outlined)),
                title: Text(
                    (request['deviceName'] ?? request['name'] ?? 'Player')
                        .toString()),
                subtitle: Text([
                  request['platform']?.toString(),
                  if (request['expiresAt'] != null)
                    companionText(
                      context,
                      CompanionMessage.expires,
                      parameters: {
                        'date': _formatDate(context, request['expiresAt']),
                      },
                    ),
                ].whereType<String>().join(' · ')),
                trailing: IconButton(
                  tooltip: companionText(context, CompanionMessage.approve),
                  onPressed: _loading ? null : () => _reviewPairing(request),
                  icon: const Icon(Icons.check_circle_outline),
                ),
              ),
            ),
          ),
          if (_ticket != null && _ticket!.ticketId == null) ...[
            const SizedBox(height: 12),
            _InlineNotice(
              icon: Icons.info_outline,
              text: companionText(
                context,
                CompanionMessage.verifiedRequestRequired,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TicketPanel extends StatelessWidget {
  const _TicketPanel(
      {required this.ticket,
      required this.onApprove,
      required this.onDismiss,
      required this.canApprove});
  final PairingTicket ticket;
  final Future<void> Function(Map<String, dynamic>) onApprove;
  final VoidCallback onDismiss;
  final bool canApprove;

  @override
  Widget build(BuildContext context) {
    final ticketId = ticket.ticketId;
    return Card(
      color: Theme.of(context).colorScheme.primaryContainer,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            const Icon(Icons.qr_code_2),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                ticketId == null
                    ? companionText(
                        context,
                        CompanionMessage.ticketDetected,
                        parameters: {
                          'device': ticket.deviceId ??
                              companionText(context, CompanionMessage.players),
                          'pin': ticket.pin.isEmpty
                              ? companionText(
                                  context,
                                  CompanionMessage.requestWithoutCode,
                                )
                              : 'PIN ${ticket.pin}',
                        },
                      )
                    : companionText(
                        context,
                        CompanionMessage.requestDetected,
                        parameters: {
                          'device': ticket.deviceId ?? ticketId,
                        },
                      ),
              ),
            ),
            if (ticketId != null && canApprove)
              TextButton(
                onPressed: () => onApprove({
                  'id': ticketId,
                  'deviceName': ticket.deviceId ??
                      companionText(
                          context, CompanionMessage.defaultPlayerName),
                }),
                child: Text(
                  companionText(context, CompanionMessage.continueAction),
                ),
              ),
            IconButton(onPressed: onDismiss, icon: const Icon(Icons.close)),
          ],
        ),
      ),
    );
  }
}

class ScreenEditorPage extends StatefulWidget {
  const ScreenEditorPage({
    super.key,
    required this.session,
    required this.screen,
  });

  final MobileSession session;
  final Map<String, dynamic> screen;

  @override
  State<ScreenEditorPage> createState() => _ScreenEditorPageState();
}

class _ScreenEditorPageState extends State<ScreenEditorPage> {
  late final TextEditingController _nameController;
  late final Future<List<List<Map<String, dynamic>>>> _options;
  late final String _screenId;
  String? _roomId;
  String? _layoutId;
  String? _error;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _screenId = widget.screen['id']?.toString() ?? '';
    _nameController =
        TextEditingController(text: (widget.screen['name'] ?? '').toString());
    final data = widget.screen['data'] is Map
        ? Map<String, dynamic>.from(widget.screen['data'] as Map)
        : <String, dynamic>{};
    _roomId = data['roomId']?.toString();
    _layoutId = data['layoutId']?.toString();
    _options = Future.wait([
      widget.session.loadRooms(),
      widget.session.loadLayouts(),
    ]);
  }

  @override
  void dispose() {
    _nameController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _nameController.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Le nom du Player est obligatoire.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.session.updateScreen(
        _screenId,
        name: name,
        roomId: _roomId,
        layoutId: _layoutId,
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) setState(() => _error = _localizeError(context, error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(companionText(context, CompanionMessage.editPlayer)),
        actions: [
          TextButton.icon(
            onPressed: _saving ? null : _save,
            icon: _saving
                ? const SizedBox.square(
                    dimension: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.save_outlined),
            label: Text(companionText(context, CompanionMessage.save)),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: FutureBuilder<List<List<Map<String, dynamic>>>>(
        future: _options,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(_localizeError(context, snapshot.error!)),
              ),
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final rooms = snapshot.data![0];
          final layouts = snapshot.data![1];
          final roomIds = rooms.map((item) => item['id']?.toString()).toSet();
          final layoutIds =
              layouts.map((item) => item['id']?.toString()).toSet();
          return ListView(
            padding: const EdgeInsets.all(24),
            children: [
              Text(
                _nameController.text,
                style: theme.textTheme.headlineSmall,
              ),
              const SizedBox(height: 20),
              TextField(
                key: const ValueKey('screen-name'),
                controller: _nameController,
                maxLength: 180,
                textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(
                  labelText:
                      companionText(context, CompanionMessage.fleetDeviceName),
                  prefixIcon: const Icon(Icons.desktop_windows_outlined),
                ),
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                initialValue: roomIds.contains(_roomId) ? _roomId : null,
                decoration: InputDecoration(
                  labelText:
                      companionText(context, CompanionMessage.playerRoom),
                  prefixIcon: const Icon(Icons.meeting_room_outlined),
                ),
                items: [
                  DropdownMenuItem<String>(
                    value: null,
                    child: Text(
                        companionText(context, CompanionMessage.noAssignment)),
                  ),
                  ...rooms.map(
                    (room) => DropdownMenuItem<String>(
                      value: room['id']?.toString(),
                      child: Text((room['name'] ?? '').toString()),
                    ),
                  ),
                ],
                onChanged:
                    _saving ? null : (value) => setState(() => _roomId = value),
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                initialValue: layoutIds.contains(_layoutId) ? _layoutId : null,
                decoration: InputDecoration(
                  labelText:
                      companionText(context, CompanionMessage.playerLayout),
                  prefixIcon: const Icon(Icons.dashboard_outlined),
                ),
                items: [
                  DropdownMenuItem<String>(
                    value: null,
                    child: Text(
                        companionText(context, CompanionMessage.noAssignment)),
                  ),
                  ...layouts.map(
                    (layout) => DropdownMenuItem<String>(
                      value: layout['id']?.toString(),
                      child: Text((layout['name'] ?? '').toString()),
                    ),
                  ),
                ],
                onChanged: _saving
                    ? null
                    : (value) => setState(() => _layoutId = value),
              ),
              if (_error != null) ...[
                const SizedBox(height: 16),
                Text(
                  _error!,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ],
              const SizedBox(height: 24),
              FilledButton.icon(
                onPressed: _saving ? null : _save,
                icon: const Icon(Icons.save_outlined),
                label: Text(companionText(context, CompanionMessage.save)),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _ScreenTile extends StatelessWidget {
  const _ScreenTile({
    required this.screen,
    required this.onEdit,
    required this.onDelete,
  });
  final Map<String, dynamic> screen;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final data = screen['data'] is Map ? screen['data'] as Map : const {};
    final status = data['status']?.toString() ?? 'unknown';
    final Color color = switch (status) {
      'online' => Theme.of(context).colorScheme.tertiary,
      'offline' => Theme.of(context).colorScheme.error,
      'degraded' => const Color(0xFFB15D00),
      _ => Theme.of(context).colorScheme.onSurfaceVariant,
    };
    return Card(
      child: ListTile(
        onTap: onEdit,
        leading: CircleAvatar(
          backgroundColor: color.withValues(alpha: .12),
          child: Icon(Icons.desktop_windows_outlined, color: color),
        ),
        title: Text((screen['name'] ??
                companionText(context, CompanionMessage.playerWithoutName))
            .toString()),
        subtitle: Text([
          _statusLabel(context, status),
          if (data['lastHeartbeatAt'] != null)
            companionText(
              context,
              CompanionMessage.lastSeen,
              parameters: {
                'date': _formatDate(context, data['lastHeartbeatAt']),
              },
            ),
        ].join(' · ')),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.circle, size: 10, color: color),
            PopupMenuButton<String>(
              tooltip: companionText(context, CompanionMessage.editPlayer),
              onSelected: (action) {
                if (action == 'edit') onEdit();
                if (action == 'delete') onDelete();
              },
              itemBuilder: (context) => [
                PopupMenuItem(
                  value: 'edit',
                  child: Text(
                    companionText(context, CompanionMessage.editPlayer),
                  ),
                ),
                PopupMenuItem(
                  value: 'delete',
                  child: Text(companionText(context, CompanionMessage.delete)),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class NewsPage extends StatefulWidget {
  const NewsPage({super.key, required this.session});
  final MobileSession session;

  @override
  State<NewsPage> createState() => _NewsPageState();
}

class _NewsPageState extends State<NewsPage> {
  late Future<List<Map<String, dynamic>>> _newsFuture =
      widget.session.loadNews();
  final Set<String> _busyIds = {};
  bool _creating = false;

  Future<void> _refreshNews() async {
    final future = widget.session.loadNews();
    setState(() => _newsFuture = future);
    try {
      await future;
    } catch (error) {
      if (mounted) _showError(context, error);
    }
  }

  Future<void> _createNews() async {
    final draft = await showDialog<_NewsDraft>(
      context: context,
      builder: (context) => const _NewsEditorDialog(),
    );
    if (draft == null || !mounted) return;
    setState(() => _creating = true);
    try {
      await widget.session.saveNews(
        title: draft.title,
        message: draft.message,
        startsAt: draft.startsAt,
        endsAt: draft.endsAt,
        appearance: draft.appearance,
      );
      if (!mounted) return;
      setState(() {
        _creating = false;
        _newsFuture = widget.session.loadNews();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content: Text(companionText(context, CompanionMessage.newsSaved))),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() => _creating = false);
      _showError(context, error);
    }
  }

  Future<void> _editNews(Map<String, dynamic> item) async {
    final id = item['id']?.toString();
    if (id == null || id.isEmpty) return;
    setState(() => _busyIds.add(id));
    try {
      final record = await widget.session.loadNewsItem(id);
      final data = record['data'];
      if (data is! Map<String, dynamic> ||
          data['title'] is! String ||
          data['message'] is! String) {
        throw const MobileApiException(
          'Réponse invalide du serveur.',
          code: MobileErrorCode.invalidServerResponse,
        );
      }
      if (!mounted) return;
      setState(() => _busyIds.remove(id));
      final now = DateTime.now();
      final savedAppearance = data['appearance'];
      final draft = await showDialog<_NewsDraft>(
        context: context,
        builder: (context) => _NewsEditorDialog(
          isEditing: true,
          title: data['title'] as String,
          message: data['message'] as String,
          startsAt:
              DateTime.tryParse(data['startsAt']?.toString() ?? '') ?? now,
          endsAt: DateTime.tryParse(data['endsAt']?.toString() ?? '') ??
              now.add(const Duration(hours: 2)),
          appearance: savedAppearance is String &&
                  const {'warning', 'alert', 'none', 'default'}
                      .contains(savedAppearance)
              ? savedAppearance
              : 'default',
        ),
      );
      if (draft == null || !mounted) return;
      setState(() => _busyIds.add(id));
      await widget.session.saveNews(
        id: id,
        title: draft.title,
        message: draft.message,
        startsAt: draft.startsAt,
        endsAt: draft.endsAt,
        appearance: draft.appearance,
      );
      if (!mounted) return;
      setState(() {
        _busyIds.remove(id);
        _newsFuture = widget.session.loadNews();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content: Text(companionText(context, CompanionMessage.newsSaved))),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() => _busyIds.remove(id));
      _showError(context, error);
    }
  }

  Future<void> _deleteNews(Map<String, dynamic> item) async {
    final id = item['id']?.toString();
    if (id == null || id.isEmpty) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(companionText(context, CompanionMessage.deleteNewsTitle)),
        content: Text(companionText(context, CompanionMessage.deleteNewsHelp)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(companionText(context, CompanionMessage.cancel)),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(companionText(context, CompanionMessage.delete)),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _busyIds.add(id));
    try {
      await widget.session.deleteNews(id);
      if (!mounted) return;
      setState(() {
        _busyIds.remove(id);
        _newsFuture = widget.session.loadNews();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content:
                Text(companionText(context, CompanionMessage.newsDeleted))),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() => _busyIds.remove(id));
      _showError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.session.isConnected) {
      return _ConnectionRequired(
        title: companionText(context, CompanionMessage.news),
        session: widget.session,
        message: companionText(context, CompanionMessage.connectToServer),
      );
    }
    final theme = Theme.of(context);
    return RefreshIndicator(
      onRefresh: _refreshNews,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 32),
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  companionText(context, CompanionMessage.news),
                  style: theme.textTheme.headlineMedium,
                ),
              ),
              FilledButton.tonalIcon(
                onPressed: _creating ? null : _createNews,
                icon: _creating
                    ? const SizedBox.square(
                        dimension: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.add),
                label:
                    Text(companionText(context, CompanionMessage.createNews)),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            companionText(context, CompanionMessage.newsDescription),
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: 20),
          FutureBuilder<List<Map<String, dynamic>>>(
            future: _newsFuture,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return _LoadMessage(
                  icon: Icons.cloud_off_outlined,
                  title: companionText(context, CompanionMessage.loadingData),
                  message: _localizeError(context, snapshot.error!),
                  onRetry: () => setState(
                    () => _newsFuture = widget.session.loadNews(),
                  ),
                );
              }
              if (!snapshot.hasData) {
                return _LoadingPanel(
                  label: companionText(context, CompanionMessage.synchronizing),
                );
              }
              final items = snapshot.data!;
              if (items.isEmpty) {
                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          companionText(context, CompanionMessage.noNews),
                          style: theme.textTheme.titleMedium,
                        ),
                        const SizedBox(height: 6),
                        Text(companionText(
                            context, CompanionMessage.noNewsHelp)),
                        const SizedBox(height: 12),
                        FilledButton.tonalIcon(
                          onPressed: _creating ? null : _createNews,
                          icon: const Icon(Icons.add),
                          label: Text(
                            companionText(context, CompanionMessage.createNews),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }
              return Column(
                children: [
                  for (final item in items)
                    _NewsTile(
                      item: item,
                      busy: _busyIds.contains(item['id']?.toString()),
                      onEdit: () => _editNews(item),
                      onDelete: () => _deleteNews(item),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _NewsTile extends StatelessWidget {
  const _NewsTile({
    required this.item,
    required this.busy,
    required this.onEdit,
    required this.onDelete,
  });

  final Map<String, dynamic> item;
  final bool busy;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final data = item['data'];
    final news =
        data is Map<String, dynamic> ? data : const <String, dynamic>{};
    final title = (news['title'] ?? item['name'] ?? '').toString();
    final message = (news['message'] ?? '').toString();
    final startsAt = DateTime.tryParse(news['startsAt']?.toString() ?? '');
    final endsAt = DateTime.tryParse(news['endsAt']?.toString() ?? '');
    final schedule = startsAt != null && endsAt != null
        ? '${MaterialLocalizations.of(context).formatMediumDate(startsAt.toLocal())} '
            '${MaterialLocalizations.of(context).formatTimeOfDay(TimeOfDay.fromDateTime(startsAt.toLocal()))} – '
            '${MaterialLocalizations.of(context).formatMediumDate(endsAt.toLocal())} '
            '${MaterialLocalizations.of(context).formatTimeOfDay(TimeOfDay.fromDateTime(endsAt.toLocal()))}'
        : '';
    final appearanceKey = switch (news['appearance']) {
      'warning' => CompanionMessage.newsAppearanceWarning,
      'alert' => CompanionMessage.newsAppearanceAlert,
      'none' => CompanionMessage.newsAppearanceNone,
      _ => CompanionMessage.newsAppearanceDefault,
    };
    return Card(
      child: ListTile(
        leading: Icon(
          Icons.campaign_outlined,
          color: Theme.of(context).colorScheme.primary,
        ),
        title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 5),
          child: Text(
            [
              message,
              if (schedule.isNotEmpty) schedule,
              companionText(context, appearanceKey),
            ].join('\n'),
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        isThreeLine: true,
        trailing: Wrap(
          spacing: 2,
          children: [
            IconButton(
              tooltip: companionText(context, CompanionMessage.editNews),
              onPressed: busy ? null : onEdit,
              icon: busy
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.edit_outlined),
            ),
            IconButton(
              tooltip: companionText(context, CompanionMessage.delete),
              onPressed: busy ? null : onDelete,
              icon: const Icon(Icons.delete_outline),
            ),
          ],
        ),
      ),
    );
  }
}

class _NewsDraft {
  const _NewsDraft({
    required this.title,
    required this.message,
    required this.startsAt,
    required this.endsAt,
    required this.appearance,
  });

  final String title;
  final String message;
  final DateTime startsAt;
  final DateTime endsAt;
  final String appearance;
}

class _NewsEditorDialog extends StatefulWidget {
  const _NewsEditorDialog({
    this.isEditing = false,
    this.title = '',
    this.message = '',
    this.startsAt,
    this.endsAt,
    this.appearance = 'default',
  });

  final bool isEditing;
  final String title;
  final String message;
  final DateTime? startsAt;
  final DateTime? endsAt;
  final String appearance;

  @override
  State<_NewsEditorDialog> createState() => _NewsEditorDialogState();
}

class _NewsEditorDialogState extends State<_NewsEditorDialog> {
  final _formKey = GlobalKey<FormState>();
  late final _titleController = TextEditingController(text: widget.title);
  late final _messageController = TextEditingController(text: widget.message);
  late DateTime _startsAt = widget.startsAt ?? DateTime.now();
  late DateTime _endsAt =
      widget.endsAt ?? _startsAt.add(const Duration(hours: 2));
  late String _appearance = widget.appearance;
  String? _windowError;

  @override
  void dispose() {
    _titleController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  void _save() {
    if (!_formKey.currentState!.validate()) return;
    if (!_endsAt.isAfter(_startsAt)) {
      setState(() => _windowError =
          companionText(context, CompanionMessage.newsWindowInvalid));
      return;
    }
    Navigator.of(context).pop(
      _NewsDraft(
        title: _titleController.text.trim(),
        message: _messageController.text.trim(),
        startsAt: _startsAt,
        endsAt: _endsAt,
        appearance: _appearance,
      ),
    );
  }

  Future<void> _selectDateTime({required bool isStart}) async {
    final current = isStart ? _startsAt : _endsAt;
    final date = await showDatePicker(
      context: context,
      initialDate: DateTime(current.year, current.month, current.day),
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(current),
    );
    if (time == null || !mounted) return;
    final selected = DateTime(
      date.year,
      date.month,
      date.day,
      time.hour,
      time.minute,
    );
    setState(() {
      if (isStart) {
        _startsAt = selected;
      } else {
        _endsAt = selected;
      }
      if (_endsAt.isAfter(_startsAt)) _windowError = null;
    });
  }

  Widget _dateTimeField({
    required String label,
    required DateTime value,
    required VoidCallback onTap,
    String? errorText,
  }) {
    final localizations = MaterialLocalizations.of(context);
    final localValue = value.toLocal();
    return InputDecorator(
      decoration: InputDecoration(labelText: label, errorText: errorText),
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(
            '${localizations.formatMediumDate(localValue)} · '
            '${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(localValue))}',
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(
        companionText(
          context,
          widget.isEditing
              ? CompanionMessage.editNews
              : CompanionMessage.createNews,
        ),
      ),
      content: SizedBox(
        width: 440,
        child: Form(
          key: _formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  key: const ValueKey('news-title'),
                  controller: _titleController,
                  maxLength: 180,
                  decoration: InputDecoration(
                    labelText:
                        companionText(context, CompanionMessage.newsTitle),
                  ),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? companionText(
                          context,
                          CompanionMessage.newsTitleRequired,
                        )
                      : null,
                ),
                TextFormField(
                  key: const ValueKey('news-message'),
                  controller: _messageController,
                  maxLength: 2000,
                  minLines: 3,
                  maxLines: 6,
                  decoration: InputDecoration(
                    labelText:
                        companionText(context, CompanionMessage.newsMessage),
                    helperText: companionText(
                      context,
                      CompanionMessage.newsMessageHelp,
                    ),
                    alignLabelWithHint: true,
                  ),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? companionText(
                          context,
                          CompanionMessage.newsMessageRequired,
                        )
                      : null,
                ),
                const SizedBox(height: 8),
                _dateTimeField(
                  label: companionText(context, CompanionMessage.newsStartsAt),
                  value: _startsAt,
                  onTap: () => _selectDateTime(isStart: true),
                ),
                const SizedBox(height: 8),
                _dateTimeField(
                  label: companionText(context, CompanionMessage.newsEndsAt),
                  value: _endsAt,
                  onTap: () => _selectDateTime(isStart: false),
                  errorText: _windowError,
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  key: const ValueKey('news-appearance'),
                  initialValue: _appearance,
                  decoration: InputDecoration(
                    labelText: companionText(
                      context,
                      CompanionMessage.newsAppearance,
                    ),
                  ),
                  items: [
                    DropdownMenuItem(
                      value: 'default',
                      child: Text(
                        companionText(
                          context,
                          CompanionMessage.newsAppearanceDefault,
                        ),
                      ),
                    ),
                    DropdownMenuItem(
                      value: 'warning',
                      child: Text(
                        companionText(
                          context,
                          CompanionMessage.newsAppearanceWarning,
                        ),
                      ),
                    ),
                    DropdownMenuItem(
                      value: 'alert',
                      child: Text(
                        companionText(
                          context,
                          CompanionMessage.newsAppearanceAlert,
                        ),
                      ),
                    ),
                    DropdownMenuItem(
                      value: 'none',
                      child: Text(
                        companionText(
                          context,
                          CompanionMessage.newsAppearanceNone,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (value) {
                    if (value != null) setState(() => _appearance = value);
                  },
                ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(companionText(context, CompanionMessage.cancel)),
        ),
        FilledButton(
          onPressed: _save,
          child: Text(companionText(context, CompanionMessage.save)),
        ),
      ],
    );
  }
}

class AlertsPage extends StatefulWidget {
  const AlertsPage({super.key, required this.session});
  final MobileSession session;

  @override
  State<AlertsPage> createState() => _AlertsPageState();
}

class _AlertsPageState extends State<AlertsPage> {
  int _refreshKey = 0;
  final Set<String> _deleting = {};
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _refreshTimer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (mounted && widget.session.isConnected) {
        setState(() => _refreshKey += 1);
      }
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _deleteAlert(Map<String, dynamic> alert) async {
    final id = alert['id']?.toString();
    if (id == null || id.isEmpty) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(companionText(context, CompanionMessage.deleteAlert)),
        content: Text(companionText(context, CompanionMessage.deleteAlertHelp)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(companionText(context, CompanionMessage.cancel)),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(companionText(context, CompanionMessage.delete)),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _deleting.add(id));
    try {
      await widget.session.deleteAlert(id);
      if (!mounted) return;
      setState(() {
        _deleting.remove(id);
        _refreshKey += 1;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content:
                Text(companionText(context, CompanionMessage.alertDeleted))),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() => _deleting.remove(id));
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(_localizeError(context, error))),
      );
    }
  }

  Future<void> _refreshAlerts() async {
    setState(() => _refreshKey += 1);
    try {
      await widget.session.loadAlerts();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(_localizeError(context, error))),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.session.isConnected) {
      return _ConnectionRequired(
        title: companionText(context, CompanionMessage.alerts),
        session: widget.session,
        message: companionText(
          context,
          CompanionMessage.operationalAlerts,
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _refreshAlerts,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 32),
        children: [
          Text(companionText(context, CompanionMessage.alerts),
              style: Theme.of(context).textTheme.headlineMedium),
          const SizedBox(height: 6),
          Text(companionText(context, CompanionMessage.activeAlertsDescription),
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant)),
          const SizedBox(height: 20),
          _DataSection<Map<String, dynamic>>(
            key: ValueKey(_refreshKey),
            title: companionText(context, CompanionMessage.toProcess),
            loader: widget.session.loadAlerts,
            emptyTitle: companionText(context, CompanionMessage.noActiveAlerts),
            emptyMessage: companionText(context, CompanionMessage.noAlertsHelp),
            itemBuilder: (context, alert) => _AlertTile(
              alert: alert,
              deleting: _deleting.contains(alert['id']?.toString()),
              onDelete: () => _deleteAlert(alert),
            ),
          ),
        ],
      ),
    );
  }
}

class _AlertTile extends StatelessWidget {
  const _AlertTile({
    required this.alert,
    required this.deleting,
    required this.onDelete,
  });
  final Map<String, dynamic> alert;
  final bool deleting;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final severity = alert['severity']?.toString() ?? 'info';
    final color = severity == 'critical' || severity == 'error'
        ? Theme.of(context).colorScheme.error
        : severity == 'warning'
            ? const Color(0xFFB15D00)
            : Theme.of(context).colorScheme.primary;
    return Card(
      child: ListTile(
        leading: Icon(Icons.warning_amber_rounded, color: color),
        title: Text((alert['name'] ??
                alert['title'] ??
                companionText(context, CompanionMessage.alert))
            .toString()),
        subtitle: Text((alert['description'] ??
                alert['status'] ??
                companionText(context, CompanionMessage.systemReport))
            .toString()),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _severityLabel(context, severity),
              style: Theme.of(context)
                  .textTheme
                  .labelSmall
                  ?.copyWith(color: color),
            ),
            IconButton(
              tooltip: companionText(context, CompanionMessage.delete),
              onPressed: deleting ? null : onDelete,
              icon: deleting
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.delete_outline),
            ),
          ],
        ),
      ),
    );
  }
}

class PairingScannerPage extends StatefulWidget {
  const PairingScannerPage({super.key, required this.session});
  final MobileSession session;

  @override
  State<PairingScannerPage> createState() => _PairingScannerPageState();
}

class _PairingScannerPageState extends State<PairingScannerPage> {
  final MobileScannerController _controller = MobileScannerController();
  bool _handled = false;
  String? _scanMessage;

  void _detect(BarcodeCapture capture) {
    if (_handled) return;
    for (final barcode in capture.barcodes) {
      final value = barcode.rawValue;
      if (value == null) continue;
      final ticket = PairingTicket.parse(value);
      if (ticket == null) {
        if (mounted && _scanMessage == null) {
          setState(() {
            _scanMessage = companionText(context, CompanionMessage.invalidQr);
          });
        }
        continue;
      }
      _handled = true;
      Navigator.of(context).pop(ticket);
      return;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(companionText(context, CompanionMessage.pairPlayer)),
        actions: [
          IconButton(
            tooltip: companionText(context, CompanionMessage.flashlight),
            onPressed: () => _controller.toggleTorch(),
            icon: const Icon(Icons.flashlight_on_outlined),
          ),
        ],
      ),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(controller: _controller, onDetect: _detect),
          IgnorePointer(
            child: Center(
              child: Container(
                width: 270,
                height: 270,
                decoration: BoxDecoration(
                  border: Border.all(color: Colors.white, width: 3),
                  borderRadius: BorderRadius.circular(30),
                  boxShadow: const [
                    BoxShadow(
                        color: Colors.black45,
                        blurRadius: 0,
                        spreadRadius: 999),
                  ],
                ),
              ),
            ),
          ),
          Align(
            alignment: Alignment.bottomCenter,
            child: SafeArea(
              child: Container(
                margin: const EdgeInsets.all(22),
                padding:
                    const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
                decoration: BoxDecoration(
                  color: theme.colorScheme.inverseSurface,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Text(
                  _scanMessage ??
                      companionText(context, CompanionMessage.scannerHelp),
                  textAlign: TextAlign.center,
                  style: TextStyle(color: theme.colorScheme.onInverseSurface),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class SettingsPage extends StatefulWidget {
  const SettingsPage({
    super.key,
    required this.session,
    required this.themeMode,
    required this.onThemeModeChanged,
    required this.accentColor,
    required this.onAccentColorChanged,
    required this.localePreference,
    required this.onLocalePreferenceChanged,
  });
  final MobileSession session;
  final ThemeMode themeMode;
  final ValueChanged<ThemeMode> onThemeModeChanged;
  final Color accentColor;
  final Future<void> Function(Color) onAccentColorChanged;
  final String localePreference;
  final Future<void> Function(String) onLocalePreferenceChanged;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  bool _busy = false;
  bool _localeBusy = false;
  bool _accentBusy = false;
  bool _instancesLoading = false;
  bool _instanceSwitching = false;
  Object? _instancesError;
  List<Map<String, dynamic>> _instances = const [];

  @override
  void initState() {
    super.initState();
    _loadInstances();
  }

  Future<void> _loadInstances() async {
    if (!widget.session.isConnected) return;
    setState(() {
      _instancesLoading = true;
      _instancesError = null;
    });
    try {
      final instances = await widget.session.loadMobileInstances();
      if (!mounted) return;
      setState(() {
        _instances = instances;
        _instancesLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _instancesError = error;
        _instancesLoading = false;
      });
    }
  }

  Future<void> _switchInstance(String instanceId) async {
    if (_instanceSwitching) return;
    setState(() => _instanceSwitching = true);
    try {
      await widget.session.switchMobileInstance(instanceId);
      await _loadInstances();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            companionText(context, CompanionMessage.instanceChanged),
          ),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(_localizeError(context, error))),
      );
    } finally {
      if (mounted) setState(() => _instanceSwitching = false);
    }
  }

  Future<void> _changeLocale(String? value) async {
    if (value == null || _localeBusy) return;
    setState(() => _localeBusy = true);
    try {
      await widget.onLocalePreferenceChanged(value);
    } catch (error) {
      if (!mounted) return;
      debugPrint('Could not save the language preference: $error');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            companionText(context, CompanionMessage.saveLanguageFailed),
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _localeBusy = false);
    }
  }

  Future<void> _changeAccentColor(Color color) async {
    if (_accentBusy) return;
    setState(() => _accentBusy = true);
    try {
      await widget.onAccentColorChanged(color);
    } catch (error) {
      if (!mounted) return;
      debugPrint('Could not save the accent color: $error');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            companionText(context, CompanionMessage.saveAccentColorFailed),
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _accentBusy = false);
    }
  }

  Future<void> _logout() async {
    setState(() => _busy = true);
    final warning = await widget.session.logout();
    if (!mounted) return;
    setState(() => _busy = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
          content: Text(
        warning == null
            ? companionText(
                context,
                CompanionMessage.mobileAccessRevoked,
              )
            : companionErrorText(
                context,
                widget.session.logoutWarningCode,
                fallback: warning,
              ),
      )),
    );
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  @override
  Widget build(BuildContext context) {
    final connected = widget.session.isConnected;
    return Scaffold(
      appBar: AppBar(
        title: Text(companionText(context, CompanionMessage.settings)),
      ),
      body: ListView(
        padding: const EdgeInsets.all(22),
        children: [
          Card(
            child: ListTile(
              leading: const Icon(Icons.dns_outlined),
              title: Text(companionText(context, CompanionMessage.instance)),
              subtitle: Text(
                widget.session.instanceName?.isNotEmpty == true
                    ? widget.session.instanceName!
                    : widget.session.serverUrl ??
                        companionText(
                          context,
                          CompanionMessage.notConfigured,
                        ),
              ),
              trailing: Icon(
                connected
                    ? Icons.verified_user_outlined
                    : Icons.cloud_off_outlined,
                color:
                    connected ? Theme.of(context).colorScheme.tertiary : null,
              ),
            ),
          ),
          if (connected) ...[
            const SizedBox(height: 14),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      companionText(context, CompanionMessage.switchInstance),
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 12),
                    if (_instancesLoading)
                      const LinearProgressIndicator()
                    else if (_instancesError != null)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(Icons.error_outline),
                        title: Text(companionText(
                          context,
                          CompanionMessage.instanceLoadFailed,
                        )),
                        trailing: IconButton(
                          tooltip:
                              companionText(context, CompanionMessage.retry),
                          onPressed: _loadInstances,
                          icon: const Icon(Icons.refresh),
                        ),
                      )
                    else if (_instances.isEmpty)
                      Text(companionText(
                        context,
                        CompanionMessage.noInstances,
                      ))
                    else
                      DropdownButtonFormField<String>(
                        initialValue: widget.session.instanceId,
                        decoration: InputDecoration(
                          labelText: companionText(
                            context,
                            CompanionMessage.instance,
                          ),
                        ),
                        items: [
                          for (final instance in _instances)
                            DropdownMenuItem<String>(
                              value: instance['id'] as String,
                              child: Text(
                                '${instance['name']} · ${instance['role']}',
                              ),
                            ),
                        ],
                        onChanged: _instanceSwitching
                            ? null
                            : (value) {
                                if (value != null &&
                                    value != widget.session.instanceId) {
                                  _switchInstance(value);
                                }
                              },
                      ),
                  ],
                ),
              ),
            ),
          ],
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(companionText(context, CompanionMessage.language),
                      style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: widget.localePreference,
                    decoration: InputDecoration(
                      labelText: companionText(
                        context,
                        CompanionMessage.applicationLanguage,
                      ),
                    ),
                    items: [
                      DropdownMenuItem(
                        value: 'system',
                        child: Text(companionText(
                          context,
                          CompanionMessage.automaticSystem,
                        )),
                      ),
                      DropdownMenuItem(
                        value: 'fr-FR',
                        child: Text(
                            companionText(context, CompanionMessage.french)),
                      ),
                      DropdownMenuItem(
                        value: 'en-US',
                        child: Text(
                            companionText(context, CompanionMessage.english)),
                      ),
                    ],
                    onChanged: _localeBusy ? null : _changeLocale,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    companionText(context, CompanionMessage.accentColor),
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      for (final (name, color) in _accentColors)
                        Tooltip(
                          message: _accentColorLabel(context, name),
                          child: InkWell(
                            customBorder: const CircleBorder(),
                            onTap: _accentBusy
                                ? null
                                : () => _changeAccentColor(color),
                            child: CircleAvatar(
                              radius: 21,
                              backgroundColor: color,
                              child: widget.accentColor == color
                                  ? const Icon(Icons.check, color: Colors.white)
                                  : null,
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: ListTile(
              leading: const Icon(Icons.info_outline),
              title:
                  Text(companionText(context, CompanionMessage.appInformation)),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const AppInformationPage(),
                ),
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(companionText(context, CompanionMessage.appearance),
                      style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 12),
                  SegmentedButton<ThemeMode>(
                    segments: [
                      ButtonSegment(
                          value: ThemeMode.system,
                          label: Text(companionText(
                            context,
                            CompanionMessage.system,
                          )),
                          icon: const Icon(Icons.brightness_auto_outlined)),
                      ButtonSegment(
                          value: ThemeMode.light,
                          label: Text(companionText(
                            context,
                            CompanionMessage.light,
                          )),
                          icon: const Icon(Icons.light_mode_outlined)),
                      ButtonSegment(
                          value: ThemeMode.dark,
                          label: Text(companionText(
                            context,
                            CompanionMessage.dark,
                          )),
                          icon: const Icon(Icons.dark_mode_outlined)),
                    ],
                    selected: {widget.themeMode},
                    onSelectionChanged: (selection) =>
                        widget.onThemeModeChanged(selection.first),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          _InlineNotice(
            icon: Icons.lock_outline,
            text: companionText(context, CompanionMessage.secureStorageNotice),
          ),
          if (connected) ...[
            const SizedBox(height: 18),
            OutlinedButton.icon(
              onPressed: _busy ? null : _logout,
              icon: _busy
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.logout),
              label: Text(companionText(
                context,
                CompanionMessage.revokeAndDisconnect,
              )),
            ),
          ],
        ],
      ),
    );
  }
}

String _accentColorLabel(BuildContext context, String name) {
  final french = Localizations.localeOf(context).languageCode == 'fr';
  return switch (name) {
    'red' => french ? 'Rouge' : 'Red',
    'green' => french ? 'Vert' : 'Green',
    'orange' => french ? 'Orange' : 'Orange',
    'gray' => french ? 'Gris' : 'Gray',
    'purple' => french ? 'Violet' : 'Purple',
    _ => french ? 'Bleu' : 'Blue',
  };
}

class AppInformationPage extends StatelessWidget {
  const AppInformationPage({super.key});

  static const _repository = 'https://github.com/Stravaxx/Digital-Kiosk';
  static const _dependencies = [
    'app_links',
    'file_picker',
    'flutter',
    'flutter_localizations',
    'flutter_secure_storage',
    'flutter_svg',
    'http',
    'mobile_scanner',
    'package_info_plus',
    'shared_preferences',
    'url_launcher',
  ];

  @override
  Widget build(BuildContext context) {
    final french = Localizations.localeOf(context).languageCode == 'fr';
    return Scaffold(
      appBar: AppBar(
        title:
            Text(french ? 'Informations sur l’application' : 'App information'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 20),
          Center(
            child: SvgPicture.asset(
              'assets/icons/Favicon.svg',
              width: 88,
              height: 88,
            ),
          ),
          const SizedBox(height: 18),
          Text(
            'Digital Kiosk Manager',
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          const SizedBox(height: 8),
          Text(
            french
                ? 'Gérez vos écrans, associez vos lecteurs et planifiez les événements de vos salles.'
                : 'Manage displays, pair players, and schedule events for your rooms.',
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodyLarge?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
          ),
          const SizedBox(height: 20),
          Card(
            child: FutureBuilder<PackageInfo>(
              future: PackageInfo.fromPlatform(),
              builder: (context, snapshot) {
                final version = snapshot.data;
                return ListTile(
                  leading: const Icon(Icons.info_outline),
                  title: Text(french ? 'Version' : 'Version'),
                  subtitle: Text(
                    version == null
                        ? '—'
                        : '${version.version} (${version.buildNumber})',
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: ListTile(
              leading: const Icon(Icons.code),
              title: Text(french ? 'Dépôt GitHub' : 'GitHub repository'),
              subtitle: const Text(_repository),
              trailing: const Icon(Icons.open_in_new),
              onTap: () async {
                final uri = Uri.parse(_repository);
                if (!await launchUrl(uri,
                        mode: LaunchMode.externalApplication) &&
                    context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        french
                            ? 'Impossible d’ouvrir le dépôt.'
                            : 'Could not open the repository.',
                      ),
                    ),
                  );
                }
              },
            ),
          ),
          const SizedBox(height: 20),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.info_outline,
                    color: Theme.of(context).colorScheme.primary,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          french ? 'Affiliation' : 'Affiliation',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 6),
                        Text(
                          french
                              ? 'Digital Kiosk est un projet indépendant, sans affiliation avec Apple, Google ou Microsoft, ni avec les fabricants de macOS, iOS/iPadOS, Android ou Windows. Ces noms de produits et d’entreprises sont des marques de leurs propriétaires respectifs.'
                              : 'Digital Kiosk is an independent project. It is not affiliated with Apple, Google, or Microsoft, or with the makers of macOS, iOS/iPadOS, Android, or Windows. These product and company names are trademarks of their respective owners.',
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          Text(
            french ? 'Dépendances' : 'Dependencies',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              for (final dependency in _dependencies)
                Chip(label: Text(dependency)),
            ],
          ),
        ],
      ),
    );
  }
}

class _ConnectionDialog extends StatefulWidget {
  const _ConnectionDialog({required this.session});
  final MobileSession session;

  @override
  State<_ConnectionDialog> createState() => _ConnectionDialogState();
}

class _ConnectionDialogState extends State<_ConnectionDialog> {
  late final TextEditingController _server = TextEditingController(
    text: widget.session.serverUrl ?? '',
  );
  Timer? _pollTimer;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (widget.session.isWaitingForApproval) _startPolling();
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _server.dispose();
    super.dispose();
  }

  Future<void> _requestApproval() async {
    final authorizationOpenFailure = companionText(
      context,
      CompanionMessage.authorizationOpenFailed,
    );
    final deviceType = _companionDeviceType(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.session.setServerUrl(_server.text);
      final uri = await widget.session.requestApproval(
        deviceName: 'DK Client',
        platform: defaultTargetPlatform.name,
        deviceType: deviceType,
      );
      if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        throw MobileApiException(
          authorizationOpenFailure,
        );
      }
      if (!mounted) return;
      _startPolling();
    } catch (error) {
      if (mounted) setState(() => _error = _localizeError(context, error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _startPolling() {
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(const Duration(seconds: 4), (_) => _poll());
    _poll();
  }

  Future<void> _poll() async {
    if (_busy || !widget.session.isWaitingForApproval) return;
    try {
      final connected = await widget.session.pollApproval();
      if (connected && mounted) {
        _pollTimer?.cancel();
        Navigator.of(context).pop();
      } else if (widget.session.connectionError != null && mounted) {
        setState(() => _error = _localizeSessionError(context, widget.session));
      }
    } catch (error) {
      if (mounted) setState(() => _error = _localizeError(context, error));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AlertDialog(
      title: Text(companionText(context, CompanionMessage.secureConnection)),
      content: SizedBox(
        width: 460,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.session.isWaitingForApproval
                  ? companionText(context, CompanionMessage.approveInAdminPanel)
                  : companionText(
                      context,
                      CompanionMessage.serverUrlSecurityNotice,
                    ),
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 16),
            if (!widget.session.isWaitingForApproval)
              TextField(
                controller: _server,
                keyboardType: TextInputType.url,
                autocorrect: false,
                decoration: InputDecoration(
                  labelText: companionText(
                    context,
                    CompanionMessage.instanceUrl,
                  ),
                  hintText: companionText(
                    context,
                    CompanionMessage.serverAddressHint,
                  ),
                  helperText: companionText(
                    context,
                    CompanionMessage.defaultProtocolHelp,
                  ),
                  prefixIcon: const Icon(Icons.link),
                ),
              )
            else
              _InlineNotice(
                icon: Icons.hourglass_top,
                text: companionText(
                  context,
                  CompanionMessage.waitingApproval,
                ),
              ),
            if (_error != null) ...[
              const SizedBox(height: 14),
              Text(
                _error == widget.session.connectionError
                    ? _localizeSessionError(context, widget.session)
                    : _error!,
                style: TextStyle(color: theme.colorScheme.error),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(companionText(context, CompanionMessage.close)),
        ),
        if (!widget.session.isWaitingForApproval)
          FilledButton(
            onPressed: _busy ? null : _requestApproval,
            child: _busy
                ? const SizedBox.square(
                    dimension: 18,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : Text(companionText(context, CompanionMessage.requestAccess)),
          )
        else
          TextButton.icon(
            onPressed: _busy ? null : _poll,
            icon: const Icon(Icons.refresh),
            label: Text(companionText(context, CompanionMessage.verify)),
          ),
      ],
    );
  }
}

void _showConnectDialog(BuildContext context, MobileSession session) {
  showDialog<void>(
    context: context,
    builder: (_) => _ConnectionDialog(session: session),
  );
}

class _ConnectionRequired extends StatelessWidget {
  const _ConnectionRequired({
    required this.title,
    required this.session,
    required this.message,
  });
  final String title;
  final MobileSession session;
  final String message;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 500),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.cloud_off_outlined,
                  size: 42, color: Theme.of(context).colorScheme.primary),
              const SizedBox(height: 14),
              Text(title, style: Theme.of(context).textTheme.headlineSmall),
              const SizedBox(height: 8),
              Text(message, textAlign: TextAlign.center),
              const SizedBox(height: 18),
              FilledButton.icon(
                onPressed: () => _showConnectDialog(context, session),
                icon: const Icon(Icons.add_link),
                label: Text(companionText(
                  context,
                  CompanionMessage.configureConnection,
                )),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DataSection<T> extends StatefulWidget {
  const _DataSection({
    super.key,
    required this.title,
    required this.loader,
    required this.emptyTitle,
    required this.emptyMessage,
    required this.itemBuilder,
    this.emptyActionLabel,
    this.onEmptyAction,
  });
  final String title;
  final Future<List<T>> Function() loader;
  final String emptyTitle;
  final String emptyMessage;
  final Widget Function(BuildContext, T) itemBuilder;
  final String? emptyActionLabel;
  final VoidCallback? onEmptyAction;

  @override
  State<_DataSection<T>> createState() => _DataSectionState<T>();
}

class _DataSectionState<T> extends State<_DataSection<T>> {
  late Future<List<T>> _future = widget.loader();

  @override
  void didUpdateWidget(covariant _DataSection<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.loader != widget.loader) _future = widget.loader();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(widget.title, style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 10),
        FutureBuilder<List<T>>(
          future: _future,
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              return _LoadMessage(
                icon: Icons.cloud_off_outlined,
                title: companionText(context, CompanionMessage.loadingData),
                message: _localizeError(context, snapshot.error!),
                onRetry: () => setState(() => _future = widget.loader()),
              );
            }
            if (!snapshot.hasData) {
              return _LoadingPanel(
                label: companionText(context, CompanionMessage.synchronizing),
              );
            }
            if (snapshot.data!.isEmpty) {
              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(Icons.inbox_outlined,
                              color: Theme.of(context).colorScheme.primary),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              widget.emptyTitle,
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        widget.emptyMessage,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (widget.onEmptyAction != null &&
                          widget.emptyActionLabel != null) ...[
                        const SizedBox(height: 10),
                        FilledButton.tonalIcon(
                          onPressed: widget.onEmptyAction,
                          icon: const Icon(Icons.add),
                          label: Text(widget.emptyActionLabel!),
                        ),
                      ],
                    ],
                  ),
                ),
              );
            }
            return Column(
              children: [
                for (final item in snapshot.data!)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: widget.itemBuilder(context, item),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _LoadingPanel extends StatelessWidget {
  const _LoadingPanel({required this.label});
  final String label;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Row(children: [
            const SizedBox.square(
                dimension: 18,
                child: CircularProgressIndicator(strokeWidth: 2)),
            const SizedBox(width: 12),
            Expanded(child: Text(label)),
          ]),
        ),
      );
}

class _LoadMessage extends StatelessWidget {
  const _LoadMessage({
    required this.icon,
    required this.title,
    required this.message,
    this.onRetry,
  });
  final IconData icon;
  final String title;
  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Row(
            children: [
              Icon(icon, color: Theme.of(context).colorScheme.primary),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: Theme.of(context).textTheme.titleSmall),
                    const SizedBox(height: 3),
                    Text(message, style: Theme.of(context).textTheme.bodySmall),
                  ],
                ),
              ),
              if (onRetry != null)
                IconButton(
                  tooltip: companionText(context, CompanionMessage.retry),
                  onPressed: onRetry,
                  icon: const Icon(Icons.refresh),
                ),
            ],
          ),
        ),
      );
}

class _InlineNotice extends StatelessWidget {
  const _InlineNotice({required this.icon, required this.text});
  final IconData icon;
  final String text;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 19),
            const SizedBox(width: 10),
            Expanded(
                child:
                    Text(text, style: Theme.of(context).textTheme.bodySmall)),
          ],
        ),
      );
}

class _StatusTag extends StatelessWidget {
  const _StatusTag({required this.label, required this.icon});
  final String label;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Chip(
        avatar:
            Icon(icon, size: 17, color: Theme.of(context).colorScheme.tertiary),
        label: Text(label),
      );
}

String _statusLabel(BuildContext context, String value) => switch (value) {
      'online' => companionText(context, CompanionMessage.statusOnline),
      'offline' => companionText(context, CompanionMessage.statusOffline),
      'degraded' => companionText(context, CompanionMessage.degraded),
      'pending' => companionText(context, CompanionMessage.pending),
      _ => companionText(context, CompanionMessage.unknownStatus),
    };

String _formatDate(BuildContext context, Object? value) {
  final date = DateTime.tryParse(value?.toString() ?? '');
  if (date == null) return companionText(context, CompanionMessage.recently);
  final local = date.toLocal();
  final dateLabel = MaterialLocalizations.of(context).formatShortDate(local);
  final timeLabel = MaterialLocalizations.of(context).formatTimeOfDay(
    TimeOfDay.fromDateTime(local),
    alwaysUse24HourFormat: MediaQuery.of(context).alwaysUse24HourFormat,
  );
  return '$dateLabel $timeLabel';
}

String _severityLabel(BuildContext context, String value) => switch (value) {
      'critical' => companionText(context, CompanionMessage.severityCritical),
      'error' => companionText(context, CompanionMessage.severityError),
      'warning' => companionText(context, CompanionMessage.severityWarning),
      _ => companionText(context, CompanionMessage.severityInfo),
    };

void _showError(BuildContext context, Object error) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content: Text(_localizeError(context, error))),
  );
}
