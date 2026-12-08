import 'dart:convert';

import 'package:digital_kiosk_manager/src/mobile_session.dart';
import 'package:digital_kiosk_manager/src/native_calendar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
  });

  testWidgets('renders native day, week, month views and the empty prompt',
      (tester) async {
    final session = await _connectedSession(
      MockClient((request) async => http.Response('{"records":[]}', 200)),
    );
    await tester.pumpWidget(_app(CalendarPage(session: session)));
    await tester.pumpAndSettle();

    expect(find.text('Day'), findsOneWidget);
    expect(find.text('Week'), findsOneWidget);
    expect(find.text('Month'), findsOneWidget);
    expect(find.text('No events in this period.'), findsOneWidget);
    expect(find.text('Add event'), findsOneWidget);

    await tester.tap(find.text('Month'));
    await tester.pumpAndSettle();
    expect(find.text('No events in this period.'), findsOneWidget);
    expect(find.byType(CircleAvatar), findsNWidgets(42));
    expect(tester.takeException(), isNull);
    session.dispose();
  });

  testWidgets('shows room-loading failures while preserving calendar access',
      (tester) async {
    final session = await _connectedSession(
      MockClient((request) async {
        if (request.url.path == '/api/rooms') {
          return http.Response(
            '{"error":{"code":"ROOMS_UNAVAILABLE","message":"Room service unavailable"}}',
            503,
          );
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await tester.pumpWidget(_app(CalendarPage(session: session)));
    await tester.pumpAndSettle();

    expect(find.textContaining('Rooms could not be loaded:'), findsOneWidget);
    expect(find.text('No events in this period.'), findsOneWidget);
    expect(tester.takeException(), isNull);
    session.dispose();
  });

  testWidgets('filters events by multiple rooms and can restore all rooms',
      (tester) async {
    final startsAt =
        DateTime(DateTime.now().year, DateTime.now().month, DateTime.now().day)
            .add(const Duration(hours: 9))
            .toUtc();
    Map<String, dynamic> meeting(String id, String title, String roomId) => {
          'id': id,
          'name': title,
          'data': {
            'title': title,
            'roomId': roomId,
            'startsAt': startsAt.toIso8601String(),
            'endsAt': startsAt.add(const Duration(hours: 1)).toIso8601String(),
            'timeZone': 'UTC',
            'status': 'scheduled',
          },
        };
    final session = await _connectedSession(
      MockClient((request) async {
        if (request.url.path == '/api/rooms') {
          return http.Response(
            '{"records":[{"id":"room-a","name":"Room A"},{"id":"room-b","name":"Room B"}]}',
            200,
          );
        }
        return http.Response(
          jsonEncode({
            'records': [
              meeting('meeting-a', 'Meeting A', 'room-a'),
              meeting('meeting-b', 'Meeting B', 'room-b'),
            ],
          }),
          200,
        );
      }),
    );
    await tester.pumpWidget(_app(CalendarPage(session: session)));
    await tester.pumpAndSettle();

    expect(find.byTooltip('All rooms'), findsOneWidget);
    expect(find.text('Meeting A'), findsOneWidget);
    expect(find.text('Meeting B'), findsOneWidget);

    await tester.tap(find.byTooltip('All rooms'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Room A').last);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Rooms (1)'), findsOneWidget);
    expect(find.text('Meeting A'), findsOneWidget);
    expect(find.text('Meeting B'), findsNothing);

    await tester.tap(find.text('Day'));
    await tester.pumpAndSettle();
    expect(find.text('Meeting A'), findsOneWidget);
    expect(find.text('Meeting B'), findsNothing);
    await tester.tap(find.text('Month'));
    await tester.pumpAndSettle();
    expect(find.text('Meeting A'), findsWidgets);
    expect(find.text('Meeting B'), findsNothing);
    await tester.tap(find.text('Week'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Rooms (1)'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Room B').last);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Rooms (2)'), findsOneWidget);
    expect(find.text('Meeting A'), findsOneWidget);
    expect(find.text('Meeting B'), findsOneWidget);

    await tester.tap(find.byTooltip('Rooms (2)'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('All rooms'));
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('All rooms'), findsOneWidget);
    expect(find.text('Meeting A'), findsOneWidget);
    expect(find.text('Meeting B'), findsOneWidget);
    expect(tester.takeException(), isNull);
    session.dispose();
  });

  testWidgets('uses French labels for the room filter', (tester) async {
    final session = await _connectedSession(
      MockClient((request) async {
        if (request.url.path == '/api/rooms') {
          return http.Response('{"records":[]}', 200);
        }
        return http.Response('{"records":[]}', 200);
      }),
    );
    await tester.pumpWidget(
      _app(CalendarPage(session: session), locale: const Locale('fr', 'FR')),
    );
    await tester.pumpAndSettle();

    expect(find.byTooltip('Toutes les salles'), findsOneWidget);
    await tester.tap(find.byTooltip('Toutes les salles'));
    await tester.pumpAndSettle();
    expect(find.text('Filtrer par salle'), findsOneWidget);
    expect(find.text('Terminé'), findsOneWidget);
    session.dispose();
  });

  testWidgets('shows a recurring series once in the period event list',
      (tester) async {
    final today = DateTime.now();
    final monday = DateTime(today.year, today.month, today.day)
        .subtract(Duration(days: today.weekday - 1));
    Map<String, dynamic> occurrence(int day) {
      final start = monday.add(Duration(days: day, hours: 9)).toUtc();
      final end = start.add(const Duration(hours: 1));
      return {
        'id': '00000000-0000-4000-8000-000000000004',
        'name': 'Recurring standup',
        'version': 1,
        'occurrenceId': 'series@$day',
        'data': {
          'title': 'Recurring standup',
          'roomId': 'room-id',
          'startsAt': start.toIso8601String(),
          'endsAt': end.toIso8601String(),
          'seriesStartsAt': start.toIso8601String(),
          'seriesEndsAt': end.toIso8601String(),
          'timeZone': 'UTC',
          'status': 'scheduled',
          'recurrence': {'frequency': 'weekly', 'interval': 1},
        },
      };
    }

    final session = await _connectedSession(
      MockClient((request) async {
        if (request.url.path == '/api/rooms') {
          return http.Response('{"records":[]}', 200);
        }
        return http.Response(
          jsonEncode({
            'records': [occurrence(0), occurrence(2)]
          }),
          200,
        );
      }),
    );
    await tester.pumpWidget(_app(CalendarPage(session: session)));
    await tester.pumpAndSettle();

    expect(find.text('Recurring standup'), findsOneWidget);
    await tester.tap(find.text('Month'));
    await tester.pumpAndSettle();
    expect(find.text('Recurring standup'), findsNWidgets(3));
    expect(tester.takeException(), isNull);
    session.dispose();
  });

  testWidgets('creates a weekly event with the existing meeting API schema',
      (tester) async {
    final requests = <http.Request>[];
    Map<String, dynamic>? storedEvent;
    final client = MockClient((request) async {
      requests.add(request);
      if (request.url.path == '/api/rooms') {
        return http.Response(
          jsonEncode({
            'records': [
              {
                'id': '00000000-0000-4000-8000-000000000001',
                'name': 'Room A',
                'data': {'number': '1'},
              },
            ],
          }),
          200,
        );
      }
      if (request.url.path == '/api/meetings' && request.method == 'GET') {
        return http.Response(
          jsonEncode({
            'records': storedEvent == null ? [] : [storedEvent]
          }),
          200,
        );
      }
      if (request.url.path == '/api/meetings' && request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedEvent = {
          'id': '00000000-0000-4000-8000-000000000002',
          'name': body['title'],
          'version': (storedEvent?['version'] as int? ?? 0) + 1,
          'data': body,
        };
        return http.Response(jsonEncode({'record': storedEvent}), 201);
      }
      if (request.url.path.endsWith('/00000000-0000-4000-8000-000000000002') &&
          request.method == 'DELETE') {
        storedEvent = null;
        return http.Response('{"removed":true}', 200);
      }
      return http.Response('{"error":{"message":"Unexpected request"}}', 404);
    });
    final session = await _connectedSession(client);
    await tester.pumpWidget(
      _app(CalendarPage(
        session: session,
        timeZoneProvider: () async => 'Europe/Paris',
      )),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Event'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextFormField).first, 'Weekly planning');
    await tester.tap(find.byType(DropdownButtonFormField<String>).at(0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Room A · 1').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byType(DropdownButtonFormField<String>).at(1));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Weekly').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byType(FilterChip).first);
    await tester.tap(find.byType(FilterChip).first);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(storedEvent?['data']?['title'], 'Weekly planning');
    expect(
      requests.any(
        (request) =>
            request.method == 'POST' && request.url.path == '/api/meetings',
      ),
      isTrue,
    );
    expect(find.text('Weekly planning'), findsOneWidget);
    final createRequest = requests.singleWhere(
      (request) =>
          request.method == 'POST' && request.url.path == '/api/meetings',
    );
    final body = jsonDecode(createRequest.body) as Map<String, dynamic>;
    expect(body['title'], 'Weekly planning');
    expect(body['timeZone'], 'Europe/Paris');
    expect(body['status'], 'scheduled');
    expect(body['recurrence'], {
      'frequency': 'weekly',
      'interval': 1,
      'weekdays': [1],
    });

    await tester.tap(find.byTooltip('Actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit').last);
    await tester.pumpAndSettle();
    await tester.enterText(
        find.byType(TextFormField).first, 'Updated planning');
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(storedEvent?['data']?['title'], 'Updated planning');
    final updateRequest = requests.singleWhere(
      (request) =>
          request.method == 'POST' &&
          request.url.path == '/api/meetings' &&
          (jsonDecode(request.body) as Map<String, dynamic>)['id'] ==
              '00000000-0000-4000-8000-000000000002',
      orElse: () => throw StateError('Expected an event update request'),
    );
    final updatedBody = jsonDecode(updateRequest.body) as Map<String, dynamic>;
    expect(updatedBody['id'], '00000000-0000-4000-8000-000000000002');
    expect(updatedBody['expectedVersion'], 1);
    expect(find.text('Updated planning'), findsOneWidget);

    await tester.tap(find.byTooltip('Actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    expect(requests.any((request) => request.method == 'DELETE'), isTrue);
    expect(tester.takeException(), isNull);

    session.dispose();
  });

  testWidgets('asks which event version to keep before retrying a conflict',
      (tester) async {
    final startsAt = DateTime.now().add(const Duration(hours: 2)).toUtc();
    final endsAt = startsAt.add(const Duration(hours: 1));
    var storedEvent = <String, dynamic>{
      'id': '00000000-0000-4000-8000-000000000003',
      'name': 'Server meeting',
      'version': 1,
      'data': {
        'title': 'Server meeting',
        'roomId': 'room-id',
        'startsAt': startsAt.toIso8601String(),
        'endsAt': endsAt.toIso8601String(),
        'timeZone': 'UTC',
        'status': 'scheduled',
      },
    };
    final updateBodies = <Map<String, dynamic>>[];
    final session = await _connectedSession(
      MockClient((request) async {
        if (request.url.path == '/api/rooms') {
          return http.Response(
            '{"records":[{"id":"room-id","name":"Room A","data":{"number":"1"}}]}',
            200,
          );
        }
        if (request.url.path == '/api/meetings' && request.method == 'GET') {
          return http.Response(
              jsonEncode({
                'records': [storedEvent]
              }),
              200);
        }
        if (request.url.path == '/api/meetings' && request.method == 'POST') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          updateBodies.add(body);
          if (updateBodies.length == 1) {
            return http.Response(
              jsonEncode({
                'error': {
                  'code': 'MEETING_VERSION_CONFLICT',
                  'message': 'Event was changed.',
                  'details': {
                    'current': {
                      'id': storedEvent['id'],
                      'title': 'Server version',
                      'roomId': 'room-id',
                      'startsAt': startsAt.toIso8601String(),
                      'endsAt': endsAt.toIso8601String(),
                      'version': 2,
                    },
                    'submitted': {
                      'title': body['title'],
                      'roomId': 'room-id',
                      'startsAt': body['startsAt'],
                      'endsAt': body['endsAt'],
                    },
                  },
                },
              }),
              409,
            );
          }
          storedEvent = {
            ...storedEvent,
            'name': body['title'],
            'version': 3,
            'data': body,
          };
          return http.Response(jsonEncode({'record': storedEvent}), 200);
        }
        return http.Response('{"error":{"message":"Unexpected request"}}', 404);
      }),
    );
    await tester.pumpWidget(_app(CalendarPage(session: session)));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit').last);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byType(TextFormField).first,
      'My local version',
    );
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(find.text('Event changed elsewhere'), findsOneWidget);
    expect(find.text('Server version · v2'), findsOneWidget);
    await tester.tap(find.text('Keep mine'));
    await tester.pumpAndSettle();

    expect(updateBodies, hasLength(2));
    expect(updateBodies[1]['expectedVersion'], 2);
    expect(find.text('My local version'), findsOneWidget);
    expect(tester.takeException(), isNull);
    session.dispose();
  });
}

Future<MobileSession> _connectedSession(http.Client client) async {
  final session = MobileSession(
    vault: MemoryCredentialVault()
      ..values['mobile.access-token'] = 'calendar-test-token',
    client: client,
  );
  await session.restore();
  return session;
}

Widget _app(
  Widget child, {
  Locale locale = const Locale('en', 'US'),
}) =>
    MaterialApp(
      locale: locale,
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      supportedLocales: const [Locale('en', 'US'), Locale('fr', 'FR')],
      home: Scaffold(body: child),
    );
