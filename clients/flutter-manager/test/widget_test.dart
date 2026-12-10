import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'dart:convert';

import 'package:digital_kiosk_manager/src/companion_app.dart';
import 'package:digital_kiosk_manager/src/mobile_session.dart';
import 'package:digital_kiosk_manager/src/pairing_ticket.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

Finder _screenNavigationIcon(WidgetTester tester) {
  final rail = find.byType(NavigationRail);
  final navigation =
      rail.evaluate().isNotEmpty ? rail : find.byType(NavigationBar);
  return find
      .descendant(
        of: navigation,
        matching: find.byIcon(Icons.desktop_windows_outlined),
      )
      .first;
}

Finder _newsNavigationIcon(WidgetTester tester) {
  final rail = find.byType(NavigationRail);
  final navigation =
      rail.evaluate().isNotEmpty ? rail : find.byType(NavigationBar);
  return find
      .descendant(
        of: navigation,
        matching: find.byIcon(Icons.article_outlined),
      )
      .first;
}

Finder _roomsNavigationIcon(WidgetTester tester) {
  final rail = find.byType(NavigationRail);
  final navigation =
      rail.evaluate().isNotEmpty ? rail : find.byType(NavigationBar);
  return find
      .descendant(
        of: navigation,
        matching: find.byIcon(Icons.meeting_room_outlined),
      )
      .first;
}

void main() {
  testWidgets('shows the mobile companion navigation',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      DigitalKioskManagerApp(
          session: MobileSession(vault: MemoryCredentialVault())),
    );
    await tester.pumpAndSettle();

    expect(find.text('Bienvenue'), findsOneWidget);
    expect(find.text('Ajouter votre serveur'), findsOneWidget);
    expect(find.text('Accueil'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('renders mobile Screens and Rooms pages without layout errors',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    tester.view.physicalSize = const Size(360, 772);
    tester.view.devicePixelRatio = 1;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'test-mobile-token';
    final requestPaths = <String>[];
    final session = MobileSession(
      vault: vault,
      client: MockClient((request) async {
        requestPaths.add(request.url.path);
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();

    expect(find.text('Associer avec un PIN'), findsOneWidget);
    expect(find.text('Scanner'), findsOneWidget);
    expect(
      find.text(
        'Aucun écran n’a été ajouté dans votre instance, en ajouter un ?',
      ),
      findsOneWidget,
    );
    expect(find.text('Ajouter un écran'), findsOneWidget);
    expect(find.text('Calendrier'), findsOneWidget);
    expect(
      requestPaths,
      containsAll(['/api/screens', '/api/player/pair/requests']),
    );
    final screenLoadsBeforeRefresh =
        requestPaths.where((path) => path == '/api/screens').length;
    await tester.drag(find.byType(ListView).first, const Offset(0, 500));
    await tester.pumpAndSettle();
    expect(
      requestPaths.where((path) => path == '/api/screens').length,
      greaterThan(screenLoadsBeforeRefresh),
    );
    await tester.tap(_roomsNavigationIcon(tester));
    await tester.pumpAndSettle();
    expect(find.text('Aucune salle.'), findsOneWidget);
    expect(find.text('Ajouter une salle'), findsOneWidget);
    expect(requestPaths, contains('/api/rooms'));
    await tester.tap(find.text('Ajouter une salle'));
    await tester.pumpAndSettle();
    expect(find.text('Nom de la salle'), findsOneWidget);
    expect(find.text('Numéro de salle'), findsOneWidget);
    expect(find.byType(TextFormField), findsNWidgets(3));
    await tester.tap(find.text('Annuler'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.android));

  testWidgets('creates, edits, and deletes news in the Companion app',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final requests = <http.Request>[];
    Map<String, dynamic>? newsRecord;
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        if (request.url.path == '/api/news' && request.method == 'GET') {
          return http.Response(
            jsonEncode({
              'records': newsRecord == null ? [] : [newsRecord],
              'meta': {'total': newsRecord == null ? 0 : 1},
            }),
            200,
          );
        }
        if (request.url.path == '/api/news' && request.method == 'POST') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          newsRecord = {
            'id': body['id'] ?? 'news-1',
            'name': body['name'],
            'data': body['data'],
          };
          return http.Response(
            jsonEncode({'record': newsRecord}),
            body.containsKey('id') ? 200 : 201,
          );
        }
        if (request.url.path == '/api/news/news-1' && request.method == 'GET') {
          return http.Response(jsonEncode({'record': newsRecord}), 200);
        }
        if (request.url.path == '/api/news/news-1' &&
            request.method == 'DELETE') {
          newsRecord = null;
          return http.Response('{"removed":true}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_newsNavigationIcon(tester));
    await tester.pumpAndSettle();

    expect(find.text('Actualités'), findsWidgets);
    expect(find.text('Aucune actualité'), findsOneWidget);
    await tester.tap(find.text('Ajouter une actualité').first);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('news-title')), 'Accueil');
    await tester.enterText(
      find.byKey(const ValueKey('news-message')),
      'Bienvenue sur le campus',
    );
    await tester.tap(find.byKey(const ValueKey('news-appearance')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Warning').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Enregistrer'));
    await tester.pumpAndSettle();

    expect(find.text('Accueil'), findsWidgets);
    expect(find.textContaining('Bienvenue sur le campus'), findsOneWidget);
    await tester.tap(find.byTooltip('Modifier l’actualité'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.byKey(const ValueKey('news-title')), 'Accueil mis à jour');
    await tester.enterText(
      find.byKey(const ValueKey('news-message')),
      'Bienvenue à toutes et à tous',
    );
    await tester.tap(find.text('Enregistrer'));
    await tester.pumpAndSettle();

    expect(find.text('Accueil mis à jour'), findsOneWidget);
    final savedNews = newsRecord?['data'] as Map<String, dynamic>;
    expect(savedNews['appearance'], 'warning');
    expect(savedNews.containsKey('contentFormat'), isFalse);
    expect(
      DateTime.parse(savedNews['endsAt'] as String).isAfter(
        DateTime.parse(savedNews['startsAt'] as String),
      ),
      isTrue,
    );
    await tester.tap(find.byTooltip('Supprimer'));
    await tester.pumpAndSettle();
    expect(find.text('Supprimer cette actualité ?'), findsOneWidget);
    await tester.tap(find.text('Supprimer').last);
    await tester.pumpAndSettle();

    expect(find.text('Aucune actualité'), findsOneWidget);
    expect(newsRecord, isNull);
    expect(
      requests.any(
        (request) =>
            request.url.path == '/api/news' && request.method == 'POST',
      ),
      isTrue,
    );
    expect(
      requests.any(
        (request) =>
            request.url.path == '/api/news/news-1' &&
            request.method == 'DELETE',
      ),
      isTrue,
    );
    expect(tester.takeException(), isNull);
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('keeps the dashboard readable without overflow on wide screens',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    tester.view.physicalSize = const Size(1024, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    expect(tester.widget<NavigationRail>(find.byType(NavigationRail)).extended,
        isFalse);
    expect(tester.takeException(), isNull);

    tester.view.physicalSize = const Size(1600, 1000);
    await tester.pumpAndSettle();
    expect(tester.widget<NavigationRail>(find.byType(NavigationRail)).extended,
        isTrue);
    expect(
      tester.getSize(find.byKey(const ValueKey('dashboard-page-width'))).width,
      1280,
    );
    expect(tester.takeException(), isNull);
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('approves a Player directly from its PIN lookup',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'test-mobile-token';
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: vault,
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        if (request.url.path == '/api/player/pair/lookup') {
          return http.Response(
            '{"ticket":{"id":"ticket-123","deviceName":"Lobby Player","platform":"macos"}}',
            200,
          );
        }
        if (request.url.path == '/api/player/pair/approve') {
          return http.Response('{"ticket":{"state":"approved"}}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, '12345678');
    await tester.tap(find.text('Rechercher'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continuer'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Approuver'));
    await tester.pumpAndSettle();

    final lookup = requests.singleWhere(
      (request) => request.url.path == '/api/player/pair/lookup',
    );
    final approval = requests.singleWhere(
      (request) => request.url.path == '/api/player/pair/approve',
    );
    expect(jsonDecode(lookup.body), {'pin': '12345678'});
    expect(jsonDecode(approval.body), {
      'ticketId': 'ticket-123',
      'screenName': 'Lobby Player',
    });
    expect(
        find.text(
            'Player approuvé. Il doit terminer le pairing sur son appareil.'),
        findsOneWidget);
    expect(tester.takeException(), isNull);
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('prompts immediately for a scanned ticket and cancel is a no-op',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    addTearDown(() => pendingPairingIntent.value = null);
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        if (request.url.path == '/api/player/pair/requests') {
          return http.Response(
            '{"records":[{"id":"ticket-qr-123","deviceName":"Lobby Player"}]}',
            200,
          );
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();

    pendingPairingIntent.value = const PairingTicket(
      pin: '12345678',
      ticketId: 'ticket-qr-123',
      deviceId: 'Lobby Player',
    );
    await tester.pumpAndSettle();

    expect(find.text('Autoriser ce Player ?'), findsOneWidget);
    expect(find.text('Refuser'), findsOneWidget);
    expect(find.text('Approuver'), findsOneWidget);
    expect(
      requests.any((request) =>
          request.url.path == '/api/player/pair/approve' ||
          request.url.path == '/api/player/pair/reject'),
      isFalse,
    );

    await tester.tap(find.text('Annuler'));
    await tester.pumpAndSettle();
    expect(
      requests.any((request) =>
          request.url.path == '/api/player/pair/approve' ||
          request.url.path == '/api/player/pair/reject'),
      isFalse,
    );
    expect(tester.takeException(), isNull);
    pendingPairingIntent.value = null;
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('rejects a scanned pairing ticket in English',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('en', 'US')
      ..platformDispatcher.localesTestValue = const [Locale('en', 'US')];
    addTearDown(() => pendingPairingIntent.value = null);
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
      'digital-kiosk-locale': 'en-US',
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        if (request.url.path == '/api/player/pair/requests') {
          return http.Response(
            '{"records":[{"id":"ticket-qr-456","deviceName":"Meeting Room"}]}',
            200,
          );
        }
        if (request.url.path == '/api/player/pair/reject') {
          return http.Response(
            '{"ticket":{"id":"ticket-qr-456","state":"rejected"}}',
            200,
          );
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();
    pendingPairingIntent.value = const PairingTicket(
      pin: '87654321',
      ticketId: 'ticket-qr-456',
      deviceId: 'Meeting Room',
    );
    await tester.pumpAndSettle();

    expect(find.text('Approve or reject this Player?'), findsOneWidget);
    await tester.tap(find.text('Reject'));
    await tester.pumpAndSettle();

    final rejection = requests.singleWhere(
      (request) => request.url.path == '/api/player/pair/reject',
    );
    expect(rejection.method, 'POST');
    expect(jsonDecode(rejection.body), {'ticketId': 'ticket-qr-456'});
    expect(find.text('Connection request rejected.'), findsOneWidget);
    expect(
      requests.any((request) => request.url.path == '/api/player/pair/approve'),
      isFalse,
    );
    expect(tester.takeException(), isNull);
    pendingPairingIntent.value = null;
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('reconnects a known screen without changing its identity',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    addTearDown(() => pendingPairingIntent.value = null);
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        if (request.url.path == '/api/player/pair/requests') {
          return http.Response(
            '{"records":[{"id":"ticket-reconnect-123","deviceName":"Lobby Player","screenId":"screen-existing"}]}',
            200,
          );
        }
        if (request.url.path == '/api/player/pair/approve') {
          return http.Response('{"reconnected":true}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();
    pendingPairingIntent.value = const PairingTicket(
      pin: '12345678',
      ticketId: 'ticket-reconnect-123',
    );
    await tester.pumpAndSettle();

    expect(find.text('Reconnecter ce Player existant'), findsOneWidget);
    expect(
      find.text(
        'Le nom, l’identifiant et les affectations de cet écran seront conservés. Une nouvelle clé d’accès sera créée.',
      ),
      findsOneWidget,
    );
    expect(find.text('Nom de la machine'), findsNothing);
    await tester.tap(find.text('Reconnecter'));
    await tester.pumpAndSettle();

    final approval = requests.singleWhere(
      (request) => request.url.path == '/api/player/pair/approve',
    );
    expect(jsonDecode(approval.body), {
      'ticketId': 'ticket-reconnect-123',
      'screenName': 'Lobby Player',
    });
    expect(
      find.text(
        'Player reconnecté. Son nom et son identifiant sont conservés.',
      ),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
    pendingPairingIntent.value = null;
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('does not expose QR scanning on macOS',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();

    expect(find.text('Scanner'), findsNothing);
    expect(find.text('Associer avec un PIN'), findsOneWidget);
    expect(tester.takeException(), isNull);
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('manages a Player from the Companion screen list',
      (WidgetTester tester) async {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.allow-insecure-http': true,
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'test-mobile-token',
      client: MockClient((request) async {
        if (request.url.path == '/api/health') {
          return http.Response('{"ok":true}', 200);
        }
        if (request.url.path == '/api/mobile/connect/rotate') {
          return http.Response('{"accessToken":"rotated-test-token"}', 200);
        }
        requests.add(request);
        if (request.url.path == '/api/screens' && request.method == 'GET') {
          return http.Response(
            '{"records":[{"id":"screen-1","name":"Lobby","data":{"status":"online","roomId":"room-1","layoutId":"layout-1"}}]}',
            200,
          );
        }
        if (request.url.path == '/api/rooms') {
          return http.Response(
            '{"records":[{"id":"room-1","name":"Lobby"}]}',
            200,
          );
        }
        if (request.url.path == '/api/layouts') {
          return http.Response(
            '{"records":[{"id":"layout-1","name":"Welcome"}]}',
            200,
          );
        }
        return http.Response(
            '{"removed":true,"record":{"id":"screen-1"}}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(DigitalKioskManagerApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(_screenNavigationIcon(tester));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(PopupMenuButton<String>).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Modifier le Player').last);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Enregistrer'));
    await tester.pumpAndSettle();

    await tester.tap(find.byType(PopupMenuButton<String>).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Supprimer').first);
    await tester.pumpAndSettle();
    final deleteDialog = find.byType(AlertDialog);
    await tester.tap(
      find.descendant(
        of: deleteDialog,
        matching: find.byType(FilledButton),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      requests.any(
        (request) =>
            request.url.path == '/api/screens/screen-1' &&
            request.method == 'PUT',
      ),
      isTrue,
    );
    expect(
      requests.any(
        (request) =>
            request.url.path == '/api/screens/screen-1' &&
            request.method == 'DELETE',
      ),
      isTrue,
    );
    expect(requests.any((request) => request.url.path == '/api/rooms'), isTrue);
    expect(
      requests.any((request) => request.url.path == '/api/layouts'),
      isTrue,
    );
    expect(tester.takeException(), isNull);
    session.dispose();
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));
}
