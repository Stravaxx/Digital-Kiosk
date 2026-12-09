import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:digital_kiosk_manager/src/mobile_session.dart';
import 'package:digital_kiosk_manager/src/mobile_localization.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

Future<void> _expectValidMobileProof(
  http.Request request, {
  required String proofId,
  required List<int> publicKey,
}) async {
  final headers = request.headers;
  expect(headers['X-DK-Mobile-Id'], proofId);
  final timestamp = headers['X-DK-Mobile-Timestamp']!;
  final nonce = headers['X-DK-Mobile-Nonce']!;
  final signatureBytes = base64Url.decode(
    base64Url.normalize(headers['X-DK-Mobile-Signature']!),
  );
  final bodyHash = await Sha256().hash(request.bodyBytes);
  final bodyHashHex = bodyHash.bytes
      .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
      .join();
  final target =
      request.url.path + (request.url.hasQuery ? '?${request.url.query}' : '');
  final message = [
    request.method.toUpperCase(),
    target,
    timestamp,
    nonce,
    bodyHashHex,
  ].join('\n');
  final valid = await Ed25519().verify(
    utf8.encode(message),
    signature: Signature(
      signatureBytes,
      publicKey: SimplePublicKey(publicKey, type: KeyPairType.ed25519),
    ),
  );
  expect(valid, isTrue);
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    PackageInfo.setMockInitialValues(
      appName: 'Digital Kiosk',
      packageName: 'digital_kiosk_manager',
      version: '2.0.0',
      buildNumber: '1',
      buildSignature: '',
    );
  });

  test('supports HTTP and HTTPS and adds the default port', () {
    expect(
      MobileSession.normalizeServerUrl('192.168.1.40'),
      'https://192.168.1.40:4173',
    );
    expect(
      MobileSession.normalizeServerUrl('192.168.1.40:8787'),
      'https://192.168.1.40:8787',
    );
    expect(
      MobileSession.normalizeServerUrl('https://kiosk.example.com/'),
      'https://kiosk.example.com:4173',
    );
    expect(
      MobileSession.normalizeServerUrl('https://localhost:8787/'),
      'https://localhost:8787',
    );
    expect(
      MobileSession.normalizeServerUrl('http://192.168.1.40/'),
      'http://192.168.1.40:4173',
    );
    expect(
      MobileSession.normalizeServerUrl('http://192.168.1.40:8787'),
      'http://192.168.1.40:8787',
    );
    expect(
      () => MobileSession.normalizeServerUrl('ftp://kiosk.example.com'),
      throwsA(isA<MobileApiException>()),
    );
  });

  test('rejects public HTTP servers without losing the saved server', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com:4173',
    });
    final session = MobileSession(vault: MemoryCredentialVault());
    await session.restore();

    await expectLater(
      session.setServerUrl('http://public.example.com'),
      throwsA(
        isA<MobileApiException>().having(
          (error) => error.code,
          'code',
          MobileErrorCode.insecureHttpHostNotAllowed,
        ),
      ),
    );
    expect(session.serverUrl, 'https://kiosk.example.com:4173');
    session.dispose();
  });

  test('drops legacy HTTP credentials and permits private HTTP health checks',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'http://192.168.1.40:4173',
      'mobile.allow-insecure-http': true,
    });
    final requests = <http.Request>[];
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'manager-token';
    final session = MobileSession(
      vault: vault,
      client: MockClient((request) async {
        requests.add(request);
        return http.Response('{"ok":true}', 200);
      }),
    );
    await session.restore();

    expect(session.isConnected, isFalse);
    await expectLater(
      session.loadScreens(),
      throwsA(
        isA<MobileApiException>().having(
          (error) => error.code,
          'code',
          MobileErrorCode.connectFirst,
        ),
      ),
    );
    await session.checkServer('http://192.168.1.40:4173');
    expect(requests, hasLength(1));
    expect(requests.single.url.path, '/api/health');
    expect(requests.single.headers['Authorization'], isNull);
    final preferences = await SharedPreferences.getInstance();
    expect(preferences.get('mobile.allow-insecure-http'), isNull);
    session.dispose();
  });

  test('allows private HTTP but rejects public HTTP servers', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'http://192.168.1.40:4173',
      'mobile.allow-insecure-http': true,
    });
    final requests = <http.Request>[];
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'manager-token';
    final session = MobileSession(
      vault: vault,
      client: MockClient((request) async {
        requests.add(request);
        return http.Response('{"records":[]}', 200);
      }),
    );
    await session.restore();

    expect(session.isConnected, isFalse);
    await expectLater(
      session.loadScreens(),
      throwsA(
        isA<MobileApiException>().having(
          (error) => error.code,
          'code',
          MobileErrorCode.connectFirst,
        ),
      ),
    );
    await session.setServerUrl('http://192.168.1.41:4173');
    await expectLater(
      session.setServerUrl(
        'http://public.example.com',
      ),
      throwsA(
        isA<MobileApiException>().having(
          (error) => error.code,
          'code',
          MobileErrorCode.insecureHttpHostNotAllowed,
        ),
      ),
    );
    expect(requests, isEmpty);
    session.dispose();
  });

  test('changing the server clears credentials bound to the previous server',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://first.example.com:4173',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'first-server-token';
    final session = MobileSession(vault: vault);
    await session.restore();

    await session.setServerUrl('https://second.example.com:4173');

    expect(session.isConnected, isFalse);
    expect(vault.values.containsKey('mobile.access-token'), isFalse);
    expect(session.accountName, isNull);
    session.dispose();
  });

  test('rotates the stored mobile credential when reconnecting', () async {
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'previous-mobile-token';
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: vault,
      client: MockClient((request) async {
        requests.add(request);
        return http.Response(
          '{"accessToken":"replacement-mobile-token"}',
          200,
        );
      }),
    );
    SharedPreferences.setMockInitialValues({
      'server_url': '192.168.1.40',
    });
    await session.restore();

    expect(session.serverUrl, 'https://192.168.1.40:4173');
    await session.rotateAccessToken();

    expect(requests, hasLength(1));
    expect(requests.single.method, 'POST');
    expect(requests.single.url.toString(),
        'https://192.168.1.40:4173/api/mobile/connect/rotate');
    expect(
      requests.single.headers['Authorization'],
      'Bearer previous-mobile-token',
    );
    expect(session.accessToken, 'replacement-mobile-token');
    expect(vault.values['mobile.access-token'], 'replacement-mobile-token');
    session.dispose();
  });

  test(
      'lists and switches only server-approved mobile instances and persists selection',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
      'mobile.instance-id': 'instance-a',
      'mobile.instance-name': 'Instance A',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'manager-token';
    final requests = <http.Request>[];
    final session = MobileSession(
        vault: vault,
        client: MockClient((request) async {
          requests.add(request);
          if (request.url.path == '/api/mobile/connect/instances' &&
              request.method == 'GET') {
            return http.Response(
              '{"records":[{"id":"instance-a","name":"Instance A","role":"admin","active":true},{"id":"instance-b","name":"Instance B","role":"viewer","active":false}]}',
              200,
            );
          }
          if (request.url.path ==
              '/api/mobile/connect/instances/instance-b/activate') {
            return http.Response(
              '{"activeInstanceId":"instance-b","instanceId":"instance-b","instanceName":"Instance B"}',
              200,
            );
          }
          return http.Response(
              '{"error":{"message":"Unexpected request"}}', 404);
        }));
    await session.restore();

    final instances = await session.loadMobileInstances();
    expect(instances.map((item) => item['id']), ['instance-a', 'instance-b']);
    await session.switchMobileInstance('instance-b');

    expect(session.instanceId, 'instance-b');
    expect(session.instanceName, 'Instance B');
    final preferences = await SharedPreferences.getInstance();
    expect(preferences.getString('mobile.instance-id'), 'instance-b');
    expect(preferences.getString('mobile.instance-name'), 'Instance B');
    expect(requests.last.method, 'POST');
    expect(requests.last.headers['Authorization'], 'Bearer manager-token');
    session.dispose();
  });

  test('updates and deletes screens using the authenticated API', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'manager-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/layouts') {
          return http.Response(
            '{"records":[{"id":"layout-id","name":"Layout"}]}',
            200,
          );
        }
        return http.Response('{"record":{"id":"screen-id"}}', 200);
      }),
    );
    await session.restore();

    final layouts = await session.loadLayouts();
    await session.updateScreen(
      'screen-id',
      name: 'Lobby Player',
      roomId: 'room-id',
      layoutId: 'layout-id',
    );
    await session.deleteScreen('screen-id');

    expect(layouts.single['id'], 'layout-id');
    expect(requests.map((request) => request.method), ['GET', 'PUT', 'DELETE']);
    expect(requests.first.url.path, '/api/layouts');
    expect(requests[1].url.path, '/api/screens/screen-id');
    expect(jsonDecode(requests[1].body), {
      'name': 'Lobby Player',
      'roomId': 'room-id',
      'layoutId': 'layout-id',
    });
    expect(requests.last.url.path, '/api/screens/screen-id');
    for (final request in requests) {
      expect(request.headers['Authorization'], 'Bearer manager-token');
    }

    session.dispose();
  });

  test('loads and manages news through the authenticated resource routes',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'manager-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.method == 'GET' && request.url.path == '/api/news') {
          final offset = request.url.queryParameters['offset'];
          final records = offset == '0'
              ? List.generate(200, (index) => {'id': 'news-$index'})
              : [
                  {
                    'id': 'news-200',
                    'name': 'Lobby',
                    'data': {
                      'title': 'Lobby',
                      'message': 'Welcome',
                      'durationSeconds': 12,
                    },
                  }
                ];
          return http.Response(
            jsonEncode({
              'records': records,
              'meta': {'total': 201},
            }),
            200,
          );
        }
        if (request.method == 'GET' &&
            request.url.path == '/api/news/news-200') {
          return http.Response(
            '{"record":{"id":"news-200","name":"Lobby","data":{"title":"Lobby","message":"Welcome","startsAt":"2026-10-26T08:00:00.000Z","endsAt":"2026-10-26T10:00:00.000Z","appearance":"default"}}}',
            200,
          );
        }
        if (request.method == 'POST') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode({
              'record': {
                'id': body['id'] ?? 'created-news',
                'name': body['name'],
                'data': body['data'],
              },
            }),
            body.containsKey('id') ? 200 : 201,
          );
        }
        if (request.method == 'DELETE') {
          return http.Response('{"removed":true}', 200);
        }
        return http.Response('{"error":{"message":"Unexpected request"}}', 404);
      }),
    );
    await session.restore();

    final news = await session.loadNews();
    expect(news, hasLength(201));
    expect(requests[0].url.queryParameters, {'limit': '200', 'offset': '0'});
    expect(requests[1].url.queryParameters, {'limit': '200', 'offset': '200'});
    final record = await session.loadNewsItem('news-200');
    expect(record['data'], {
      'title': 'Lobby',
      'message': 'Welcome',
      'startsAt': '2026-10-26T08:00:00.000Z',
      'endsAt': '2026-10-26T10:00:00.000Z',
      'appearance': 'default',
    });
    final startsAt = DateTime.utc(2026, 10, 26, 8);
    final endsAt = DateTime.utc(2026, 10, 26, 10);
    final created = await session.saveNews(
      title: 'Update',
      message: 'New entrance',
      startsAt: startsAt,
      endsAt: endsAt,
      appearance: 'default',
    );
    expect(created['id'], 'created-news');
    final updated = await session.saveNews(
      id: 'news-200',
      title: 'Lobby update',
      message: 'Welcome back',
      startsAt: startsAt,
      endsAt: endsAt,
      appearance: 'warning',
    );
    expect(updated['id'], 'news-200');
    await session.deleteNews('news-200');

    expect(requests.map((request) => request.method), [
      'GET',
      'GET',
      'GET',
      'POST',
      'POST',
      'DELETE',
    ]);
    expect(jsonDecode(requests[3].body), {
      'name': 'Update',
      'data': {
        'title': 'Update',
        'message': 'New entrance',
        'startsAt': '2026-10-26T08:00:00.000Z',
        'endsAt': '2026-10-26T10:00:00.000Z',
        'appearance': 'default',
      },
    });
    expect(jsonDecode(requests[4].body), {
      'id': 'news-200',
      'name': 'Lobby update',
      'data': {
        'title': 'Lobby update',
        'message': 'Welcome back',
        'startsAt': '2026-10-26T08:00:00.000Z',
        'endsAt': '2026-10-26T10:00:00.000Z',
        'appearance': 'warning',
      },
    });
    expect(requests.last.url.path, '/api/news/news-200');
    for (final request in requests) {
      expect(request.headers['Authorization'], 'Bearer manager-token');
    }

    session.dispose();
  });

  test('rejects a pairing request through the explicit server endpoint',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'manager-token',
      client: MockClient((request) async {
        requests.add(request);
        return http.Response(
          '{"ticket":{"id":"ticket-123","state":"rejected"}}',
          200,
        );
      }),
    );
    await session.restore();

    final response = await session.rejectPairing(ticketId: 'ticket-123');

    expect(response['ticket'], {'id': 'ticket-123', 'state': 'rejected'});
    expect(requests, hasLength(1));
    expect(requests.single.method, 'POST');
    expect(
      requests.single.url.toString(),
      'https://kiosk.example.com:4173/api/player/pair/reject',
    );
    expect(jsonDecode(requests.single.body), {'ticketId': 'ticket-123'});
    expect(
      requests.single.headers['Authorization'],
      'Bearer manager-token',
    );
    session.dispose();
  });

  test('looks up player PINs and translates expired or missing requests',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'manager-token',
      client: MockClient((request) async {
        requests.add(request);
        return http.Response(
          '{"ticket":{"id":"ticket-id","deviceName":"Lobby Player"}}',
          200,
        );
      }),
    );
    await session.restore();

    final ticket = await session.lookupPairingPin('12345678');

    expect(ticket['id'], 'ticket-id');
    expect(requests.single.method, 'POST');
    expect(requests.single.url.path, '/api/player/pair/lookup');
    expect(jsonDecode(requests.single.body), {'pin': '12345678'});
    expect(
      requests.single.headers['Authorization'],
      'Bearer manager-token',
    );
    session.dispose();

    final expiredSession = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'manager-token',
      client: MockClient((_) async => http.Response(
            '{"error":{"code":"PAIR_NOT_FOUND","message":"PIN expired."}}',
            404,
          )),
    );
    await expiredSession.restore();
    await expectLater(
      expiredSession.lookupPairingPin('12345678'),
      throwsA(
        isA<MobileApiException>()
            .having((error) => error.statusCode, 'statusCode', 404)
            .having((error) => error.code, 'code', MobileErrorCode.pinNotFound)
            .having(
              (error) => error.message,
              'message',
              contains('Aucune demande active'),
            ),
      ),
    );
    expiredSession.dispose();
  });

  test('uses authenticated compatible meeting and room endpoints', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'calendar-token';
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: vault,
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/rooms' && request.method == 'GET') {
          return http.Response(
            '{"records":[{"id":"room-id","name":"Room A","data":{"number":"1"}}]}',
            200,
          );
        }
        if (request.url.path == '/api/rooms' && request.method == 'POST') {
          return http.Response('{"record":{"id":"new-room"}}', 201);
        }
        if (request.url.path == '/api/rooms/room-id' &&
            request.method == 'PUT') {
          return http.Response('{"record":{"id":"room-id"}}', 200);
        }
        if (request.url.path == '/api/meetings' && request.method == 'GET') {
          return http.Response('{"records":[]}', 200);
        }
        if (request.url.path == '/api/meetings') {
          return http.Response('{"record":{"id":"meeting-id"}}', 201);
        }
        if (request.url.path == '/api/meetings/meeting-id') {
          return http.Response('{"removed":true}', 200);
        }
        if (request.url.path == '/api/alerts/alert-id' &&
            request.method == 'DELETE') {
          return http.Response('{"removed":true}', 200);
        }
        return http.Response('{"error":{"message":"Unexpected request"}}', 404);
      }),
    );
    await session.restore();

    final rooms = await session.loadRooms();
    expect(rooms.single['name'], 'Room A');
    await session.saveRoom(
      name: 'Room B',
      number: '2',
      location: 'North wing',
    );
    await session.saveRoom(
      id: 'room-id',
      name: 'Room A',
      number: '1',
      groupIds: ['group-id'],
    );
    final from = DateTime.utc(2026, 4, 6);
    final to = DateTime.utc(2026, 4, 13);
    await session.loadMeetings(from: from, to: to);
    await session.saveMeeting({
      'title': 'Weekly meeting',
      'roomId': 'room-id',
      'startsAt': '2026-04-06T09:00:00.000Z',
      'endsAt': '2026-04-06T10:00:00.000Z',
      'timeZone': 'UTC',
      'status': 'scheduled',
      'recurrence': {
        'frequency': 'weekly',
        'interval': 1,
        'weekdays': [1],
      },
    });
    await session.deleteMeeting('meeting-id');
    await session.deleteAlert('alert-id');

    expect(
      requests.map((request) => request.method),
      ['GET', 'POST', 'PUT', 'GET', 'POST', 'DELETE', 'DELETE'],
    );
    expect(requests[0].url.path, '/api/rooms');
    expect(requests[1].body, contains('"location":"North wing"'));
    expect(requests[2].url.path, '/api/rooms/room-id');
    expect(requests[2].body, contains('"groupIds":["group-id"]'));
    expect(requests[3].url.queryParameters, {
      'from': from.toIso8601String(),
      'to': to.toIso8601String(),
      'limit': '200',
      'offset': '0',
    });
    expect(requests[4].body, contains('"frequency":"weekly"'));
    expect(requests[6].url.path, '/api/alerts/alert-id');
    for (final request in requests) {
      expect(request.headers['Authorization'], 'Bearer ' 'calendar-token');
    }

    session.dispose();
  });

  test('preserves server meeting conflict details for resolution UI', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'calendar-token',
      client: MockClient((_) async => http.Response(
            jsonEncode({
              'error': {
                'code': 'MEETING_VERSION_CONFLICT',
                'message': 'Event was changed.',
                'details': {
                  'current': {'title': 'Server version', 'version': 2},
                  'submitted': {'title': 'Local version'},
                },
              },
            }),
            409,
          )),
    );
    await session.restore();

    MobileApiException? conflict;
    try {
      await session.saveMeeting({
        'id': 'meeting-id',
        'expectedVersion': 1,
        'title': 'Local version',
      });
    } on MobileApiException catch (error) {
      conflict = error;
    }

    expect(conflict?.serverCode, 'MEETING_VERSION_CONFLICT');
    expect(conflict?.details?['current'], {
      'title': 'Server version',
      'version': 2,
    });
    expect(conflict?.details?['submitted'], {'title': 'Local version'});
    session.dispose();
  });

  test('checks server health and reports unreachable servers clearly',
      () async {
    final client = MockClient((request) async {
      expect(request.method, 'GET');
      expect(request.url.scheme, 'https');
      expect(request.url.path, '/api/health');
      return http.Response('{"ok":true}', 200);
    });
    final session = MobileSession(
      vault: MemoryCredentialVault(),
      client: client,
    );
    await expectLater(
      session.checkServer('https://kiosk.example.com'),
      completes,
    );

    final unavailable = MobileSession(
      vault: MemoryCredentialVault(),
      client: MockClient((_) async => http.Response('{"ok":false}', 503)),
    );
    await expectLater(
      unavailable.checkServer('https://kiosk.example.com'),
      throwsA(
        isA<MobileApiException>().having(
          (error) => error.message,
          'message',
          MobileSession.serverUnavailableMessage,
        ),
      ),
    );
    session.dispose();
    unavailable.dispose();
  });

  test('sends private HTTP health checks without credentials', () async {
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault(),
      client: MockClient((request) async {
        requests.add(request);
        return http.Response('{"ok":true}', 200);
      }),
    );

    await session.checkServer('http://192.168.1.40');
    expect(requests, hasLength(1));
    expect(requests.single.headers['Authorization'], isNull);
    session.dispose();
  });

  test('removes legacy bearer credentials restored for HTTP', () async {
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'mobile-token';
    SharedPreferences.setMockInitialValues({
      'server_url': 'http://192.168.1.40',
    });
    final session = MobileSession(vault: vault);

    await session.restore();

    expect(session.serverUrl, 'http://192.168.1.40:4173');
    expect(session.accessToken, isNull);
    expect(session.isConnected, isFalse);
    expect(session.isWaitingForApproval, isFalse);
    expect(vault.values, isEmpty);
    expect(
      SharedPreferences.getInstance().then((prefs) => prefs.get('server_url')),
      completion('http://192.168.1.40:4173'),
    );
    session.dispose();
  });

  test('clears legacy HTTP pairing poll credentials during restore', () async {
    final vault = MemoryCredentialVault()
      ..values['mobile.pending-request-id'] = 'request-1'
      ..values['mobile.pending-poll-token'] =
          'poll-secret-000000000000000000000000';
    SharedPreferences.setMockInitialValues({
      'server_url': 'http://192.168.1.40:4173',
    });
    final session = MobileSession(vault: vault);

    await session.restore();

    expect(session.isWaitingForApproval, isFalse);
    expect(vault.values, isEmpty);
    session.dispose();
  });

  test('drops pending credentials when no server was restored', () async {
    final vault = MemoryCredentialVault()
      ..values['mobile.pending-request-id'] = 'request-1'
      ..values['mobile.pending-poll-token'] =
          'poll-secret-000000000000000000000000';
    final session = MobileSession(vault: vault);
    await session.restore();

    expect(session.isWaitingForApproval, isTrue);
    expect(session.approvalUri, isNull);

    await session.setServerUrl('kiosk.example.com');

    expect(session.isWaitingForApproval, isFalse);
    expect(session.approvalUri, isNull);
    expect(vault.values, isEmpty);
    session.dispose();
  });

  test(
      'polls through a header, exchanges once and stores only secure credentials',
      () async {
    final vault = MemoryCredentialVault();
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      if (request.url.path.endsWith('/api/mobile/connect/init')) {
        return http.Response(
          jsonEncode({
            'requestId': 'request-1',
            'pollToken': 'poll-secret-000000000000000000000000',
            'expiresAt': '2030-01-01T00:00:00.000Z',
          }),
          201,
        );
      }
      if (request.url.path.endsWith('/api/mobile/connect/status')) {
        return http.Response(
          jsonEncode({
            'requestId': 'request-1',
            'state': 'approved',
            'exchangeToken': 'exchange-secret-000000000000000000000000',
          }),
          200,
        );
      }
      if (request.url.path.endsWith('/api/mobile/connect/exchange')) {
        return http.Response(
          jsonEncode({
            'accessToken': 'mobile-access-secret',
            'accountName': 'admin',
            'instanceId': 'instance-1',
            'instanceName': 'Production',
          }),
          201,
        );
      }
      return http.Response('not found', 404);
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();
    await session.setServerUrl(
      'https://kiosk.example.com',
    );
    final approval = await session.requestApproval(
      deviceName: 'Field tablet',
      platform: 'android',
    );

    expect(approval.scheme, 'https');
    expect(approval.toString(),
        contains('/mobile/connect/enroll?requestId=request-1'));
    expect(await session.pollApproval(), isTrue);
    expect(session.accountName, 'admin');
    expect(session.instanceId, 'instance-1');
    expect(session.instanceName, 'Production');
    expect(
      jsonDecode(requests.first.body),
      containsPair('clientVersion', '2.0.0'),
    );
    expect(jsonDecode(requests.first.body)['osVersion'], isA<String>());
    expect(requests.every((request) => request.url.scheme == 'https'), isTrue);
    expect(session.isConnected, isTrue);
    expect(vault.values['mobile.access-token'], 'mobile-access-secret');
    expect(vault.values.containsKey('mobile.pending-poll-token'), isFalse);

    final statusRequest = requests.singleWhere(
      (request) => request.url.path.endsWith('/api/mobile/connect/status'),
    );
    expect(statusRequest.url.queryParameters.keys, {'requestId'});
    expect(statusRequest.url.toString(), isNot(contains('poll-secret')));
    expect(
        statusRequest.headers['X-Mobile-Poll-Token'], contains('poll-secret'));

    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getKeys(), containsAll(['server_url', 'device-id']));
    expect(prefs.getKeys(), isNot(contains('mobile.access-token')));
    expect(prefs.getKeys(), isNot(contains('mobile.pending-poll-token')));
    session.dispose();
  });

  test('logout revokes remotely and deletes credentials from secure storage',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com:4173',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'credential-to-revoke';
    final client = MockClient((request) async {
      expect(request.url.path, endsWith('/api/mobile/connect/revoke'));
      expect(request.headers['Authorization'], 'Bearer credential-to-revoke');
      return http.Response('{"ok":true}', 200);
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();

    expect(await session.logout(), isNull);
    expect(session.isConnected, isFalse);
    expect(vault.values, isEmpty);
    session.dispose();
  });

  test('uses signed proofs for pairing and private HTTP API calls', () async {
    SharedPreferences.setMockInitialValues({});
    final vault = MemoryCredentialVault();
    final requests = <http.Request>[];
    var publicKeyBytes = <int>[];
    final client = MockClient((request) async {
      requests.add(request);
      if (request.url.path == '/api/mobile/connect/init') {
        expect(request.url.scheme, 'http');
        expect(request.headers['Authorization'], isNull);
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final publicKey = body['publicKey'] as String;
        publicKeyBytes = base64Url.decode(base64Url.normalize(publicKey));
        expect(publicKeyBytes, hasLength(32));
        await _expectValidMobileProof(
          request,
          proofId: 'init:${body['deviceId']}',
          publicKey: publicKeyBytes,
        );
        return http.Response(
          '{"requestId":"request-1","expiresAt":"2030-01-01T00:00:00.000Z"}',
          201,
        );
      }
      if (request.url.path == '/api/mobile/connect/status') {
        expect(request.headers['X-Mobile-Poll-Token'], isNull);
        await _expectValidMobileProof(
          request,
          proofId: 'request-1',
          publicKey: publicKeyBytes,
        );
        return http.Response(
            '{"requestId":"request-1","state":"approved"}', 200);
      }
      if (request.url.path == '/api/mobile/connect/exchange') {
        expect(jsonDecode(request.body), {'requestId': 'request-1'});
        await _expectValidMobileProof(
          request,
          proofId: 'request-1',
          publicKey: publicKeyBytes,
        );
        return http.Response(
          '{"credentialId":"credential-1","accountName":"admin","instanceId":"instance-1"}',
          201,
        );
      }
      if (request.url.path == '/api/screens') {
        await _expectValidMobileProof(
          request,
          proofId: 'credential-1',
          publicKey: publicKeyBytes,
        );
        expect(request.headers['Authorization'], isNull);
        return http.Response('{"records":[]}', 200);
      }
      if (request.url.path == '/api/mobile/connect/rotate') {
        await _expectValidMobileProof(
          request,
          proofId: 'credential-1',
          publicKey: publicKeyBytes,
        );
        return http.Response('{"credentialId":"credential-2"}', 200);
      }
      if (request.url.path == '/api/mobile/connect/revoke') {
        await _expectValidMobileProof(
          request,
          proofId: 'credential-2',
          publicKey: publicKeyBytes,
        );
        return http.Response('{"ok":true}', 200);
      }
      return http.Response('{"error":{"message":"Unexpected request"}}', 404);
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();
    await session.setServerUrl('http://192.168.1.40');
    await session.requestApproval(
      deviceName: 'Field tablet',
      platform: 'android',
    );

    expect(await session.pollApproval(), isTrue);
    expect(session.isConnected, isTrue);
    expect(session.accessToken, isNull);
    expect(vault.values.containsKey('mobile.access-token'), isFalse);
    expect(vault.values.containsKey('mobile.pending-poll-token'), isFalse);
    expect(vault.values.containsKey('mobile.signing-private-key'), isTrue);

    await session.loadScreens();
    await session.rotateAccessToken();
    expect(vault.values['mobile.signed-credential-id'], 'credential-2');
    expect(await session.logout(), isNull);
    expect(vault.values, isEmpty);
    expect(requests, hasLength(6));
    session.dispose();
  });

  test('looks up a pending pairing ticket by its eight-digit PIN', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com:4173',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'mobile-access-secret';
    final client = MockClient((request) async {
      expect(request.url.path, endsWith('/api/player/pair/lookup'));
      expect(request.headers['Authorization'], 'Bearer mobile-access-secret');
      expect(jsonDecode(request.body), {'pin': '12345678'});
      return http.Response(
        jsonEncode({
          'ticket': {
            'id': '123e4567-e89b-12d3-a456-426614174000',
            'deviceName': 'Lobby Player',
            'state': 'pending',
          },
        }),
        200,
      );
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();

    final ticket = await session.lookupPairingPin('12345678');
    expect(ticket['id'], '123e4567-e89b-12d3-a456-426614174000');
    expect(ticket['deviceName'], 'Lobby Player');
    await expectLater(
      session.lookupPairingPin('123456'),
      throwsA(isA<MobileApiException>()),
    );
    session.dispose();
  });

  test('does not follow redirects from an authenticated API request', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com:4173',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'credential-secret';
    final requestedUrls = <Uri>[];
    final client = MockClient((request) async {
      requestedUrls.add(request.url);
      return http.Response(
        '',
        302,
        headers: {'location': 'http://attacker.example/collect'},
      );
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();

    await expectLater(
      session.loadScreens(),
      throwsA(isA<MobileApiException>()),
    );
    expect(requestedUrls, hasLength(1));
    expect(requestedUrls.single.scheme, 'https');
    session.dispose();
  });

  test('clears a remotely revoked credential after an authenticated 401',
      () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com:4173',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.access-token'] = 'revoked-access-secret';
    final client = MockClient((request) async {
      return http.Response(
        '{"error":{"message":"Session invalide."}}',
        401,
      );
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();

    await expectLater(
      session.loadScreens(),
      throwsA(
        isA<MobileApiException>().having(
          (error) => error.statusCode,
          'statusCode',
          401,
        ),
      ),
    );
    expect(session.isConnected, isFalse);
    expect(vault.values.containsKey('mobile.access-token'), isFalse);
    expect(session.connectionError, contains('session a expiré'));
    session.dispose();
  });

  test('clears pending credentials after refusal and approval expiration',
      () async {
    for (final state in ['refused', 'expired']) {
      final vault = MemoryCredentialVault();
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/api/mobile/connect/init')) {
          return http.Response(
            jsonEncode({
              'requestId': 'request-$state',
              'pollToken': 'poll-secret-$state-000000000000000000',
              'expiresAt': '2030-01-01T00:00:00.000Z',
            }),
            201,
          );
        }
        if (request.url.path.endsWith('/api/mobile/connect/status')) {
          return http.Response(
            jsonEncode({'requestId': 'request-$state', 'state': state}),
            200,
          );
        }
        return http.Response('unexpected request', 500);
      });
      final session = MobileSession(vault: vault, client: client);
      await session.setServerUrl('https://kiosk.example.com');
      await session.requestApproval(
        deviceName: 'Field tablet',
        platform: 'ios',
      );

      expect(await session.pollApproval(), isFalse);
      expect(session.isWaitingForApproval, isFalse);
      expect(vault.values.containsKey('mobile.pending-request-id'), isFalse);
      expect(vault.values.containsKey('mobile.pending-poll-token'), isFalse);
      expect(
        session.connectionError,
        contains(state == 'refused' ? 'refusée' : 'expiré'),
      );
      session.dispose();
    }
  });

  test('restores a pending approval after restarting the companion', () async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com:4173',
    });
    final vault = MemoryCredentialVault()
      ..values['mobile.pending-request-id'] = 'request-after-restart'
      ..values['mobile.pending-poll-token'] =
          'poll-secret-restart-000000000000000000';
    final client = MockClient((request) async {
      expect(request.url.path, endsWith('/api/mobile/connect/status'));
      expect(request.headers['X-Mobile-Poll-Token'],
          'poll-secret-restart-000000000000000000');
      return http.Response(
        '{"requestId":"request-after-restart","state":"pending"}',
        200,
      );
    });
    final session = MobileSession(vault: vault, client: client);
    await session.restore();

    expect(session.isWaitingForApproval, isTrue);
    expect(session.approvalUri?.queryParameters['requestId'],
        'request-after-restart');
    expect(await session.pollApproval(), isFalse);
    expect(session.isWaitingForApproval, isTrue);
    session.dispose();
  });

  test('retains pending approval state across status and exchange network loss',
      () async {
    var loseStatusConnection = true;
    var loseExchangeConnection = true;
    final vault = MemoryCredentialVault();
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/api/mobile/connect/init')) {
        return http.Response(
          jsonEncode({
            'requestId': 'request-retry',
            'pollToken': 'poll-secret-retry-000000000000000000',
            'expiresAt': '2030-01-01T00:00:00.000Z',
          }),
          201,
        );
      }
      if (request.url.path.endsWith('/api/mobile/connect/status')) {
        if (loseStatusConnection) {
          loseStatusConnection = false;
          throw http.ClientException('connection lost');
        }
        return http.Response(
          '{"requestId":"request-retry","state":"approved",'
          '"exchangeToken":"exchange-secret-000000000000000000000000"}',
          200,
        );
      }
      if (request.url.path.endsWith('/api/mobile/connect/exchange')) {
        if (loseExchangeConnection) {
          loseExchangeConnection = false;
          throw http.ClientException('connection lost');
        }
        return http.Response(
          '{"accessToken":"restored-mobile-access-secret"}',
          201,
        );
      }
      return http.Response('unexpected request', 500);
    });
    final session = MobileSession(vault: vault, client: client);
    await session.setServerUrl('https://kiosk.example.com');
    await session.requestApproval(
      deviceName: 'Field tablet',
      platform: 'ios',
    );

    await expectLater(
      session.pollApproval(),
      throwsA(isA<MobileApiException>()),
    );
    expect(session.isWaitingForApproval, isTrue);
    await expectLater(
      session.pollApproval(),
      throwsA(isA<MobileApiException>()),
    );
    expect(session.isWaitingForApproval, isTrue);
    expect(await session.pollApproval(), isTrue);
    expect(session.isConnected, isTrue);
    expect(session.isWaitingForApproval, isFalse);
    session.dispose();
  });
}
