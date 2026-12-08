import 'package:digital_kiosk_manager/src/companion_app.dart';
import 'package:digital_kiosk_manager/src/mobile_session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

void main() {
  setUp(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({
      'digital-kiosk-accent': 'green',
    });
    PackageInfo.setMockInitialValues(
      appName: 'Digital Kiosk Manager',
      packageName: 'digital_kiosk_manager',
      version: '2.0.0',
      buildNumber: '17',
      buildSignature: '',
    );
  });

  testWidgets('restores a saved selectable accent color', (tester) async {
    await tester.pumpWidget(
      DigitalKioskManagerApp(
        session: MobileSession(vault: MemoryCredentialVault()),
      ),
    );
    await tester.pumpAndSettle();

    final app = tester.widget<MaterialApp>(find.byType(MaterialApp));
    expect(app.theme!.colorScheme.primary, const Color(0xFF2E7D32));
    expect(app.theme!.colorScheme.primaryContainer,
        isNot(const Color(0xFFDCE7FF)));
    expect(tester.takeException(), isNull);
  });

  testWidgets('persists a selected accent color from settings', (tester) async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'digital-kiosk-accent': 'blue',
    });
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'theme-test-token',
      client: MockClient((request) async {
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-theme-token"}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();
    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Settings').first);
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Red'));
    await tester.pumpAndSettle();

    final preferences = await SharedPreferences.getInstance();
    expect(preferences.getString('digital-kiosk-accent'), 'red');
    final app = tester.widget<MaterialApp>(find.byType(MaterialApp));
    expect(app.theme!.colorScheme.primary, const Color(0xFFC62828));
    session.dispose();
  });

  testWidgets('shows app identity, repository, version, and dependencies',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(home: AppInformationPage()),
    );
    await tester.pumpAndSettle();

    expect(find.text('Digital Kiosk Manager'), findsOneWidget);
    expect(
      find.text('https://github.com/Stravaxx/Digital-Kiosk'),
      findsOneWidget,
    );
    expect(find.text('2.0.0 (17)'), findsOneWidget);
    expect(
      find.textContaining(
        'not affiliated with Apple, Google, or Microsoft',
      ),
      findsOneWidget,
    );
    await tester.drag(find.byType(ListView), const Offset(0, -500));
    await tester.pumpAndSettle();
    expect(find.text('package_info_plus'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('shows the non-affiliation notice in French', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        locale: Locale('fr', 'FR'),
        supportedLocales: [Locale('fr', 'FR'), Locale('en', 'US')],
        localizationsDelegates: [
          GlobalMaterialLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
        ],
        home: AppInformationPage(),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.textContaining('sans affiliation avec Apple, Google ou Microsoft'),
      findsOneWidget,
    );
  });
}
