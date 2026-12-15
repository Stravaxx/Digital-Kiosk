import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:cryptography/cryptography.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'mobile_localization.dart';

abstract interface class CredentialVault {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class PlatformCredentialVault implements CredentialVault {
  PlatformCredentialVault([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class MobileApiException implements Exception {
  const MobileApiException(
    this.message, {
    this.statusCode,
    this.code,
    this.serverCode,
    this.details,
  });

  final String message;
  final int? statusCode;
  final MobileErrorCode? code;
  final String? serverCode;
  final Map<String, dynamic>? details;

  @override
  String toString() => message;
}

class MobileSession extends ChangeNotifier {
  MobileSession({
    CredentialVault? vault,
    http.Client? client,
    String? profileId,
  })  : _vault = vault ?? PlatformCredentialVault(),
        _client = client ?? http.Client(),
        _profileId = profileId;

  static const _legacyServerUrlKey = 'server_url';
  static const _legacyAllowInsecureHttpKey = 'mobile.allow-insecure-http';
  static const _legacyDeviceIdKey = 'device-id';
  static const _legacyAccessTokenKey = 'mobile.access-token';
  static const _legacyRequestIdKey = 'mobile.pending-request-id';
  static const _legacyPollTokenKey = 'mobile.pending-poll-token';
  static const serverUnavailableMessage =
      'Impossible de communiquer avec le serveur, veuillez vérifier votre connexion à internet et réessayez.';

  final CredentialVault _vault;
  final http.Client _client;
  final String? _profileId;
  String? _serverUrl;
  String? _accessToken;
  String? _signedCredentialId;
  SimpleKeyPair? _signingKeyPair;
  String? _pendingRequestId;
  String? _pendingPollToken;
  Uri? _approvalUri;
  bool _busy = false;
  String? _connectionError;
  MobileErrorCode? _connectionErrorCode;
  MobileErrorCode? _logoutWarningCode;
  String? _accountName;
  String? _instanceId;
  String? _instanceName;

  String get _storagePrefix =>
      _profileId == null ? 'mobile.' : 'mobile.profile.$_profileId.';
  String get _serverUrlKey =>
      _profileId == null ? _legacyServerUrlKey : '${_storagePrefix}server-url';
  String get _deviceIdKey =>
      _profileId == null ? _legacyDeviceIdKey : '${_storagePrefix}device-id';
  String get _accessTokenKey => _profileId == null
      ? _legacyAccessTokenKey
      : '${_storagePrefix}access-token';
  String get _requestIdKey => _profileId == null
      ? _legacyRequestIdKey
      : '${_storagePrefix}pending-request-id';
  String get _pollTokenKey => _profileId == null
      ? _legacyPollTokenKey
      : '${_storagePrefix}pending-poll-token';
  String get _signedCredentialIdKey => '${_storagePrefix}signed-credential-id';
  String get _signingPrivateKeyKey => '${_storagePrefix}signing-private-key';
  String get _accountNameKey => '${_storagePrefix}account-name';
  String get _instanceIdKey => '${_storagePrefix}instance-id';
  String get _instanceNameKey => '${_storagePrefix}instance-name';

  String? get serverUrl => _serverUrl;
  String? get accountName => _accountName;
  String? get instanceId => _instanceId;
  String? get instanceName => _instanceName;
  String? get accessToken => _accessToken;
  bool get isConnected =>
      _serverUrl != null &&
      ((_signedCredentialId != null && _signingKeyPair != null) ||
          (_accessToken != null && Uri.parse(_serverUrl!).scheme == 'https'));

  bool get isBusy => _busy;
  bool get isWaitingForApproval => _pendingRequestId != null;
  String? get connectionError => _connectionError;
  MobileErrorCode? get connectionErrorCode => _connectionErrorCode;
  MobileErrorCode? get logoutWarningCode => _logoutWarningCode;
  Uri? get approvalUri => _approvalUri;

  Future<void> rotateAccessToken() async {
    final signedCredentialId = _signedCredentialId;
    if (signedCredentialId != null && _signingKeyPair != null) {
      final result = await _request(
        'POST',
        _requireServer(),
        '/api/mobile/connect/rotate',
        proofId: signedCredentialId,
        acceptedStatusCodes: const {200},
      );
      final replacementId = result['credentialId'];
      if (replacementId is! String || replacementId.isEmpty) {
        throw const MobileApiException(
          'Le serveur n’a pas renouvelé le credential mobile.',
        );
      }
      await _vault.write(_signedCredentialIdKey, replacementId);
      _signedCredentialId = replacementId;
      _connectionError = null;
      notifyListeners();
      return;
    }
    final token = _accessToken;
    if (token == null) return;
    final server = _requireServer();
    try {
      final response = await _request(
        'POST',
        server,
        '/api/mobile/connect/rotate',
        headers: {'Authorization': 'Bearer $token'},
        acceptedStatusCodes: const {200},
      );
      final replacement = response['accessToken'];
      if (replacement is! String || replacement.isEmpty) {
        throw const MobileApiException(
          'Le serveur n’a pas renouvelé le credential mobile.',
        );
      }
      await _vault.write(_accessTokenKey, replacement);
      _accessToken = replacement;
      _connectionError = null;
      notifyListeners();
    } on MobileApiException catch (error) {
      if (error.statusCode == 401) {
        _accessToken = null;
        await _vault.delete(_accessTokenKey);
        _connectionError = 'La session a expiré. Reconnectez-vous.';
        _connectionErrorCode = MobileErrorCode.sessionExpired;
        notifyListeners();
      }
      rethrow;
    }
  }

  Future<void> restore() async {
    final prefs = await SharedPreferences.getInstance();
    final storedServerUrl = prefs.getString(_serverUrlKey);
    _serverUrl =
        storedServerUrl == null ? null : normalizeServerUrl(storedServerUrl);
    if (_serverUrl != storedServerUrl && _serverUrl != null) {
      await prefs.setString(_serverUrlKey, _serverUrl!);
    }
    await prefs.remove(_legacyAllowInsecureHttpKey);
    if (_profileId != null) {
      await prefs.remove('${_storagePrefix}allow-insecure-http');
    }
    _accountName = prefs.getString(_accountNameKey);
    _instanceId = prefs.getString(_instanceIdKey);
    _instanceName = prefs.getString(_instanceNameKey);
    _accessToken = await _vault.read(_accessTokenKey);
    _signedCredentialId = await _vault.read(_signedCredentialIdKey);
    final privateKeySeed = await _vault.read(_signingPrivateKeyKey);
    if (privateKeySeed != null) {
      _signingKeyPair = await _keyPairFromSeed(
        base64Url.decode(base64Url.normalize(privateKeySeed)),
      );
    }
    if (_serverUrl != null &&
        Uri.parse(_serverUrl!).scheme == 'http' &&
        _accessToken != null) {
      _accessToken = null;
      await _vault.delete(_accessTokenKey);
    }
    _pendingRequestId = await _vault.read(_requestIdKey);
    _pendingPollToken = await _vault.read(_pollTokenKey);
    if (_serverUrl != null &&
        Uri.parse(_serverUrl!).scheme == 'http' &&
        _pendingPollToken != null) {
      await _clearPendingRequest();
    }
    if (_accessToken != null && _pendingRequestId != null) {
      await _clearPendingRequest();
    }
    if (_accessToken != null && _pendingRequestId != null) {
      await _clearPendingRequest();
    }
    if (_pendingRequestId != null && _serverUrl != null) {
      _approvalUri = _approvalUrl(_serverUrl!, _pendingRequestId!);
    }
    notifyListeners();
  }

  Future<void> setServerUrl(String value) async {
    final server = normalizeServerUrl(value);
    _requireSecureTransport(Uri.parse(server));
    final prefs = await SharedPreferences.getInstance();
    if (_serverUrl != server) {
      _accessToken = null;
      await _vault.delete(_accessTokenKey);
      _signedCredentialId = null;
      _signingKeyPair = null;
      await _vault.delete(_signedCredentialIdKey);
      await _vault.delete(_signingPrivateKeyKey);
      await _clearPendingRequest();
      _accountName = null;
      _instanceId = null;
      _instanceName = null;
      await prefs.remove(_accountNameKey);
      await prefs.remove(_instanceIdKey);
      await prefs.remove(_instanceNameKey);
    }
    await prefs.setString(_serverUrlKey, server);
    _serverUrl = server;
    final pendingRequestId = _pendingRequestId;
    if (pendingRequestId != null) {
      _approvalUri = _approvalUrl(server, pendingRequestId);
    }
    _connectionError = null;
    _connectionErrorCode = null;
    notifyListeners();
  }

  Future<void> checkServer(String value) async {
    final server = normalizeServerUrl(value);
    _requireSecureTransport(Uri.parse(server));
    try {
      final health = await _request(
        'GET',
        server,
        '/api/health',
      );
      if (health['ok'] != true) {
        throw const MobileApiException(
          serverUnavailableMessage,
          code: MobileErrorCode.networkUnavailable,
        );
      }
    } on MobileApiException {
      throw const MobileApiException(
        serverUnavailableMessage,
        code: MobileErrorCode.networkUnavailable,
      );
    }
  }

  static String normalizeServerUrl(String value) {
    final input = value.trim();
    final schemeMatch = RegExp(r'^([a-z][a-z0-9+.-]*)://', caseSensitive: false)
        .firstMatch(input);
    final scheme = schemeMatch?.group(1)?.toLowerCase();
    if (scheme != null && scheme != 'http' && scheme != 'https') {
      throw const MobileApiException(
        'Saisissez une URL HTTP ou HTTPS valide.',
        code: MobileErrorCode.invalidServerUrl,
      );
    }
    final withScheme = scheme == null ? 'https://$input' : input;
    final uri = Uri.tryParse(withScheme);
    if (uri == null ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.query.isNotEmpty ||
        uri.fragment.isNotEmpty ||
        !uri.hasAuthority) {
      throw const MobileApiException(
        'Saisissez une URL de serveur valide.',
        code: MobileErrorCode.invalidServerUrl,
      );
    }
    if (uri.scheme != 'http' && uri.scheme != 'https') {
      throw const MobileApiException(
        'Saisissez une URL HTTP ou HTTPS valide.',
        code: MobileErrorCode.invalidServerUrl,
      );
    }
    return uri
        .replace(port: uri.hasPort ? uri.port : 4173)
        .replace(path: uri.path.replaceFirst(RegExp(r'/+$'), ''))
        .toString();
  }

  void _requireSecureTransport(Uri uri) {
    if (uri.scheme == 'https' || _isPrivateHost(uri.host)) return;
    throw const MobileApiException(
      'HTTP n’est autorisé que pour les hôtes du réseau privé.',
      code: MobileErrorCode.insecureHttpHostNotAllowed,
    );
  }

  Future<Uri> requestApproval({
    required String deviceName,
    required String platform,
    String deviceType = 'other',
  }) async {
    final server = _requireServer();
    _setBusy(true);
    try {
      final deviceId = await _deviceId();
      final packageInfo = await PackageInfo.fromPlatform();
      final signedConnection = Uri.parse(server).scheme == 'http';
      final signingKeyPair =
          signedConnection ? await _loadOrCreateSigningKeyPair() : null;
      final publicKey = signingKeyPair == null
          ? null
          : _encodeBase64Url(
              (await signingKeyPair.extractPublicKey()).bytes,
            );
      final result = await _request(
        'POST',
        server,
        '/api/mobile/connect/init',
        proofId: signedConnection ? 'init:$deviceId' : null,
        body: {
          'deviceId': deviceId,
          'deviceName': deviceName,
          'platform': platform,
          if (publicKey != null) 'publicKey': publicKey,
          'deviceType': deviceType,
          'clientVersion': packageInfo.version,
          'osVersion': kIsWeb ? 'Web' : Platform.operatingSystemVersion,
        },
        acceptedStatusCodes: const {201},
      );
      _pendingRequestId = result['requestId'] as String?;
      _pendingPollToken = result['pollToken'] as String?;
      if (_pendingRequestId == null ||
          (signedConnection && _pendingPollToken != null) ||
          (!signedConnection &&
              (_pendingPollToken == null || _pendingPollToken!.length < 32))) {
        throw const MobileApiException(
          'Le serveur a renvoyé une demande incomplète.',
          code: MobileErrorCode.incompleteApproval,
        );
      }
      await _vault.write(_requestIdKey, _pendingRequestId!);
      if (_pendingPollToken == null) {
        await _vault.delete(_pollTokenKey);
      } else {
        await _vault.write(_pollTokenKey, _pendingPollToken!);
      }
      _approvalUri = _approvalUrl(server, _pendingRequestId!);
      _connectionError = null;
      _connectionErrorCode = null;
      notifyListeners();
      return _approvalUri!;
    } catch (error) {
      _connectionError = error.toString();
      _connectionErrorCode = error is MobileApiException ? error.code : null;
      notifyListeners();
      rethrow;
    } finally {
      _setBusy(false);
    }
  }

  Future<bool> pollApproval() async {
    final server = _requireServer();
    final requestId = _pendingRequestId;
    final pollToken = _pendingPollToken;
    final signedConnection = pollToken == null;
    if (requestId == null ||
        (signedConnection && Uri.parse(server).scheme != 'http')) {
      throw const MobileApiException(
        'Aucune demande de connexion en attente.',
        code: MobileErrorCode.noPendingApproval,
      );
    }
    final status = await _request(
      'GET',
      server,
      '/api/mobile/connect/status',
      query: {'requestId': requestId},
      proofId: signedConnection ? requestId : null,
      headers: pollToken == null ? null : {'X-Mobile-Poll-Token': pollToken},
    );
    switch (status['state']) {
      case 'pending':
        return false;
      case 'refused':
      case 'expired':
        await _clearPendingRequest();
        _connectionError = status['state'] == 'refused'
            ? 'La demande de connexion a été refusée.'
            : 'La demande de connexion a expiré. Recommencez.';
        _connectionErrorCode = status['state'] == 'refused'
            ? MobileErrorCode.approvalRefused
            : MobileErrorCode.approvalExpired;
        notifyListeners();
        return false;
      case 'approved':
        final exchangeToken = status['exchangeToken'];
        if (!signedConnection &&
            (exchangeToken is! String || exchangeToken.length < 32)) {
          throw const MobileApiException(
            'Réponse d’approbation invalide.',
            code: MobileErrorCode.invalidApproval,
          );
        }
        final exchanged = await _request(
          'POST',
          server,
          '/api/mobile/connect/exchange',
          proofId: signedConnection ? requestId : null,
          body: {
            'requestId': requestId,
            if (pollToken != null) 'pollToken': pollToken,
            if (exchangeToken is String) 'exchangeToken': exchangeToken,
          },
          acceptedStatusCodes: const {201},
        );
        final token = exchanged['accessToken'];
        final credentialId = exchanged['credentialId'];
        if (signedConnection
            ? credentialId is! String || credentialId.isEmpty
            : token is! String || token.isEmpty) {
          throw const MobileApiException(
            'Le serveur n’a pas délivré de credential.',
            code: MobileErrorCode.missingCredential,
          );
        }
        if (signedConnection) {
          await _vault.write(_signedCredentialIdKey, credentialId as String);
          _signedCredentialId = credentialId;
        } else {
          await _vault.write(_accessTokenKey, token as String);
          _accessToken = token;
        }
        final preferences = await SharedPreferences.getInstance();
        _accountName = exchanged['accountName'] is String
            ? exchanged['accountName'] as String
            : null;
        _instanceId = exchanged['instanceId'] is String
            ? exchanged['instanceId'] as String
            : null;
        _instanceName = exchanged['instanceName'] is String
            ? exchanged['instanceName'] as String
            : null;
        await _saveIdentity(preferences);
        await _clearPendingRequest();
        _connectionError = null;
        _connectionErrorCode = null;
        notifyListeners();
        return true;
      default:
        throw const MobileApiException(
          'Le serveur a renvoyé un statut inconnu.',
          code: MobileErrorCode.unknownApprovalStatus,
        );
    }
  }

  Future<List<Map<String, dynamic>>> loadScreens() async {
    final response = await _authorizedGet('/api/screens');
    return _records(response);
  }

  Future<void> updateScreen(
    String id, {
    required String name,
    String? roomId,
    String? layoutId,
  }) async {
    await _authorizedRequest(
      'PUT',
      '/api/screens/$id',
      body: {
        'name': name,
        'roomId': roomId,
        'layoutId': layoutId,
      },
    );
  }

  Future<void> deleteScreen(String id) async {
    await _authorizedRequest('DELETE', '/api/screens/$id');
  }

  Future<List<Map<String, dynamic>>> loadLayouts() async {
    final response = await _authorizedGet(
      '/api/layouts',
      query: const {'limit': '200', 'offset': '0'},
    );
    return _records(response);
  }

  Future<List<Map<String, dynamic>>> loadAlerts() async {
    final response = await _authorizedGet('/api/alerts');
    return _records(response);
  }

  Future<List<Map<String, dynamic>>> loadNews() async {
    const limit = 200;
    final news = <Map<String, dynamic>>[];
    var offset = 0;
    while (true) {
      final response = await _authorizedGet(
        '/api/news',
        query: {'limit': '$limit', 'offset': '$offset'},
      );
      final records = response['records'];
      if (records is! List) {
        throw const MobileApiException(
          'Réponse invalide du serveur.',
          code: MobileErrorCode.invalidServerResponse,
        );
      }
      final page = <Map<String, dynamic>>[];
      for (final record in records) {
        if (record is! Map<String, dynamic>) {
          throw const MobileApiException(
            'Réponse invalide du serveur.',
            code: MobileErrorCode.invalidServerResponse,
          );
        }
        page.add(record);
      }
      news.addAll(page);
      final meta = response['meta'];
      final total = meta is Map && meta['total'] is num
          ? (meta['total'] as num).toInt()
          : null;
      if (page.isEmpty ||
          (total != null && news.length >= total) ||
          page.length < limit) {
        return news;
      }
      offset += page.length;
    }
  }

  Future<Map<String, dynamic>> loadNewsItem(String id) async {
    final response = await _authorizedGet('/api/news/$id');
    final record = response['record'];
    if (record is! Map<String, dynamic>) {
      throw const MobileApiException(
        'Réponse invalide du serveur.',
        code: MobileErrorCode.invalidServerResponse,
      );
    }
    return record;
  }

  Future<Map<String, dynamic>> saveNews({
    String? id,
    required String title,
    required String message,
    required DateTime startsAt,
    required DateTime endsAt,
    required String appearance,
  }) async {
    final response = await _authorizedRequest(
      'POST',
      '/api/news',
      body: {
        if (id != null) 'id': id,
        'name': title,
        'data': {
          'title': title,
          'message': message,
          'startsAt': startsAt.toUtc().toIso8601String(),
          'endsAt': endsAt.toUtc().toIso8601String(),
          'appearance': appearance,
        },
      },
      acceptedStatusCodes: const {200, 201},
    );
    final record = response['record'];
    if (record is! Map<String, dynamic>) {
      throw const MobileApiException(
        'Réponse invalide du serveur.',
        code: MobileErrorCode.invalidServerResponse,
      );
    }
    return record;
  }

  Future<void> deleteNews(String id) async {
    await _authorizedRequest('DELETE', '/api/news/$id');
  }

  Future<void> deleteAlert(String id) async {
    await _authorizedRequest('DELETE', '/api/alerts/$id');
  }

  Future<List<Map<String, dynamic>>> loadPairingRequests() async {
    final response = await _authorizedGet('/api/player/pair/requests');
    return _records(response);
  }

  Future<Map<String, int>> loadContentCounts() async {
    final results = await Future.wait([
      _authorizedGet('/api/playlists'),
      _authorizedGet('/api/layouts'),
      _authorizedGet('/api/assets'),
    ]);
    return {
      'playlists': _records(results[0]).length,
      'layouts': _records(results[1]).length,
      'assets': _records(results[2]).length,
    };
  }

  Future<List<Map<String, dynamic>>> loadRooms() async {
    final response = await _authorizedGet(
      '/api/rooms',
      query: const {'limit': '200', 'offset': '0'},
    );
    return _records(response);
  }

  Future<Map<String, dynamic>> saveRoom({
    String? id,
    required String name,
    required String number,
    String location = '',
    List<String> groupIds = const [],
  }) =>
      _authorizedRequest(
        id == null ? 'POST' : 'PUT',
        id == null ? '/api/rooms' : '/api/rooms/$id',
        body: {
          'name': name,
          'number': number,
          'location': location,
          'groupIds': groupIds,
        },
        acceptedStatusCodes: const {200, 201},
      );

  Future<List<Map<String, dynamic>>> loadMeetings({
    required DateTime from,
    required DateTime to,
  }) async {
    final response = await _authorizedGet(
      '/api/meetings',
      query: {
        'from': from.toUtc().toIso8601String(),
        'to': to.toUtc().toIso8601String(),
        'limit': '200',
        'offset': '0',
      },
    );
    return _records(response);
  }

  Future<Map<String, dynamic>> saveMeeting(
    Map<String, dynamic> meeting,
  ) =>
      _authorizedRequest(
        'POST',
        '/api/meetings',
        body: meeting,
        acceptedStatusCodes: const {200, 201},
      );

  Future<void> deleteMeeting(String id) async {
    await _authorizedRequest('DELETE', '/api/meetings/$id');
  }

  Future<Map<String, dynamic>> approvePairing({
    required String ticketId,
    required String screenName,
  }) async {
    return _authorizedRequest(
      'POST',
      '/api/player/pair/approve',
      body: {'ticketId': ticketId, 'screenName': screenName},
    );
  }

  Future<Map<String, dynamic>> rejectPairing({
    required String ticketId,
  }) async {
    return _authorizedRequest(
      'POST',
      '/api/player/pair/reject',
      body: {'ticketId': ticketId},
    );
  }

  Future<Map<String, dynamic>> lookupPairingPin(String pin) async {
    if (!RegExp(r'^\d{8}$').hasMatch(pin)) {
      throw const MobileApiException(
        'Saisissez le PIN à huit chiffres affiché sur le Player.',
        code: MobileErrorCode.invalidPin,
      );
    }
    late final Map<String, dynamic> response;
    try {
      response = await _authorizedRequest(
        'POST',
        '/api/player/pair/lookup',
        body: {'pin': pin},
      );
    } on MobileApiException catch (error) {
      if (error.statusCode == 404 && error.serverCode == 'PAIR_NOT_FOUND') {
        throw const MobileApiException(
          'Aucune demande active ne correspond à ce PIN. Vérifiez le code affiché ou recommencez le pairing si le PIN a expiré.',
          statusCode: 404,
          code: MobileErrorCode.pinNotFound,
          serverCode: 'PAIR_NOT_FOUND',
        );
      }
      rethrow;
    }
    final ticket = response['ticket'];
    if (ticket is! Map<String, dynamic>) {
      throw const MobileApiException(
        'Aucune demande active ne correspond à ce PIN. Vérifiez le code affiché ou recommencez le pairing si le PIN a expiré.',
        code: MobileErrorCode.pinNotFound,
      );
    }
    return ticket;
  }

  Future<String?> logout() async {
    _logoutWarningCode = null;
    final server = _serverUrl;
    final token = _accessToken;
    final signedCredentialId = _signedCredentialId;
    String? revokeError;
    if (server != null &&
        signedCredentialId != null &&
        _signingKeyPair != null) {
      try {
        await _request(
          'POST',
          server,
          '/api/mobile/connect/revoke',
          proofId: signedCredentialId,
        );
      } catch (_) {
        revokeError =
            'La session a été supprimée de cet appareil, mais le serveur n’a pas pu être joint pour révoquer le credential.';
        _logoutWarningCode = MobileErrorCode.revokeFailed;
      }
    } else if (server != null &&
        token != null &&
        Uri.parse(server).scheme == 'https') {
      try {
        await _request(
          'POST',
          server,
          '/api/mobile/connect/revoke',
          headers: {'Authorization': 'Bearer $token'},
        );
      } catch (_) {
        revokeError =
            'La session a été supprimée de cet appareil, mais le serveur n’a pas pu être joint pour révoquer le credential.';
        _logoutWarningCode = MobileErrorCode.revokeFailed;
      }
    }
    _accessToken = null;
    _signedCredentialId = null;
    _signingKeyPair = null;
    await _vault.delete(_accessTokenKey);
    await _vault.delete(_signedCredentialIdKey);
    await _vault.delete(_signingPrivateKeyKey);
    await _clearPendingRequest();
    _connectionError = null;
    _connectionErrorCode = null;
    notifyListeners();
    return revokeError;
  }

  Future<String?> removeProfile() async {
    final revokeError = await logout();
    final preferences = await SharedPreferences.getInstance();
    await preferences.remove(_serverUrlKey);
    await preferences.remove(_legacyAllowInsecureHttpKey);
    if (_profileId != null) {
      await preferences.remove('${_storagePrefix}allow-insecure-http');
    }
    await preferences.remove(_accountNameKey);
    await preferences.remove(_instanceIdKey);
    await preferences.remove(_instanceNameKey);
    _serverUrl = null;
    _accountName = null;
    _instanceId = null;
    _instanceName = null;
    notifyListeners();
    return revokeError;
  }

  Future<List<Map<String, dynamic>>> loadMobileInstances() async {
    final response = await _authorizedGet('/api/mobile/connect/instances');
    final records = response['records'];
    if (records is! List) return const [];
    return records.whereType<Map>().map((item) {
      return item.map((key, value) => MapEntry(key.toString(), value));
    }).toList();
  }

  Future<void> switchMobileInstance(String instanceId) async {
    final response = await _authorizedRequest(
      'POST',
      '/api/mobile/connect/instances/$instanceId/activate',
      acceptedStatusCodes: const {200},
    );
    final activeInstanceId = response['instanceId'];
    if (activeInstanceId is! String || activeInstanceId.isEmpty) {
      throw const MobileApiException(
        'Le serveur n’a pas confirmé le changement d’instance.',
      );
    }
    _instanceId = activeInstanceId;
    _instanceName = response['instanceName'] is String
        ? response['instanceName'] as String
        : null;
    await _saveIdentity(await SharedPreferences.getInstance());
    notifyListeners();
  }

  Future<Map<String, dynamic>> _authorizedGet(
    String path, {
    Map<String, String>? query,
  }) =>
      _authorizedRequest('GET', path, query: query);

  Future<Map<String, dynamic>> _authorizedRequest(
    String method,
    String path, {
    Map<String, String>? query,
    Map<String, dynamic>? body,
    Set<int> acceptedStatusCodes = const {200},
  }) async {
    final server = _requireServer();
    final signedCredentialId = _signedCredentialId;
    if (signedCredentialId != null && _signingKeyPair != null) {
      try {
        return await _request(
          method,
          server,
          path,
          query: query,
          body: body,
          proofId: signedCredentialId,
          acceptedStatusCodes: acceptedStatusCodes,
        );
      } on MobileApiException catch (error) {
        if (error.statusCode == 401) {
          await _vault.delete(_signedCredentialIdKey);
          _signedCredentialId = null;
          _connectionError = 'La session a expiré. Reconnectez-vous.';
          _connectionErrorCode = MobileErrorCode.sessionExpired;
          notifyListeners();
        }
        rethrow;
      }
    }
    final token = _accessToken;
    if (token == null || Uri.parse(server).scheme != 'https') {
      throw const MobileApiException(
        'Connectez d’abord cette instance.',
        code: MobileErrorCode.connectFirst,
      );
    }
    try {
      return await _request(
        method,
        server,
        path,
        query: query,
        body: body,
        headers: {'Authorization': 'Bearer $token'},
        acceptedStatusCodes: acceptedStatusCodes,
      );
    } on MobileApiException catch (error) {
      if (error.statusCode == 401) {
        await _vault.delete(_accessTokenKey);
        _accessToken = null;
        _connectionError = 'La session a expiré. Reconnectez-vous.';
        _connectionErrorCode = MobileErrorCode.sessionExpired;
        notifyListeners();
      }
      rethrow;
    }
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String server,
    String path, {
    Map<String, String>? query,
    Map<String, String>? headers,
    Map<String, dynamic>? body,
    String? proofId,
    Set<int> acceptedStatusCodes = const {200},
  }) async {
    final safeServer = normalizeServerUrl(server);
    final uri =
        Uri.parse(safeServer).resolve(path).replace(queryParameters: query);
    _requireSecureTransport(uri);
    final requestHeaders = <String, String>{
      if (body != null) 'Content-Type': 'application/json',
      ...?headers,
    };
    if (uri.scheme == 'http' &&
        requestHeaders.keys.any(
          (key) =>
              key.toLowerCase() == 'authorization' ||
              key.toLowerCase() == 'x-mobile-poll-token',
        )) {
      throw const MobileApiException(
        'Les credentials Bearer ne peuvent pas être envoyés en HTTP.',
        code: MobileErrorCode.insecureHttpHostNotAllowed,
      );
    }
    final encodedBody = body == null ? null : jsonEncode(body);
    if (proofId != null) {
      requestHeaders.addAll(
        await _signatureHeaders(
          proofId: proofId,
          method: method,
          uri: uri,
          body: encodedBody == null ? const [] : utf8.encode(encodedBody),
        ),
      );
    }
    late http.Response response;
    try {
      if (method != 'GET' &&
          method != 'POST' &&
          method != 'PUT' &&
          method != 'DELETE') {
        throw StateError('Unsupported method.');
      }
      final outgoing = http.Request(method, uri)
        ..followRedirects = false
        ..headers.addAll(requestHeaders);
      if (encodedBody != null) outgoing.body = encodedBody;
      final streamed =
          await _client.send(outgoing).timeout(const Duration(seconds: 20));
      response = await http.Response.fromStream(streamed)
          .timeout(const Duration(seconds: 20));
    } on IOException {
      throw const MobileApiException(
        'Impossible de joindre le serveur.',
        code: MobileErrorCode.networkUnavailable,
      );
    } on http.ClientException {
      throw const MobileApiException(
        'Impossible de joindre le serveur.',
        code: MobileErrorCode.networkUnavailable,
      );
    } on TimeoutException {
      throw const MobileApiException(
        'Le serveur ne répond pas à temps.',
        code: MobileErrorCode.serverTimeout,
      );
    }
    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } on FormatException {
      decoded = null;
    }
    if (!acceptedStatusCodes.contains(response.statusCode)) {
      final apiError = decoded is Map ? decoded['error'] : null;
      final message = apiError is Map
          ? apiError['message']?.toString()
          : decoded is Map
              ? decoded['message']?.toString() ?? decoded['error']?.toString()
              : null;
      throw MobileApiException(
        message ?? 'La requête a échoué (${response.statusCode}).',
        statusCode: response.statusCode,
        code: MobileErrorCode.requestFailed,
        serverCode: apiError is Map ? apiError['code']?.toString() : null,
        details: apiError is Map && apiError['details'] is Map
            ? Map<String, dynamic>.from(apiError['details'] as Map)
            : null,
      );
    }
    if (decoded is! Map<String, dynamic>) {
      throw const MobileApiException(
        'Réponse invalide du serveur.',
        code: MobileErrorCode.invalidServerResponse,
      );
    }
    return decoded;
  }

  Future<String> _deviceId() async {
    final prefs = await SharedPreferences.getInstance();
    var id = prefs.getString(_deviceIdKey);
    if (id == null) {
      final random = Random.secure();
      id = base64Url.encode(List<int>.generate(24, (_) => random.nextInt(256)));
      id = id.replaceAll('=', '');
      await prefs.setString(_deviceIdKey, id);
    }
    return id;
  }

  Future<SimpleKeyPair> _loadOrCreateSigningKeyPair() async {
    final cached = _signingKeyPair;
    if (cached != null) return cached;

    final storedSeed = await _vault.read(_signingPrivateKeyKey);
    if (storedSeed != null) {
      _signingKeyPair = await _keyPairFromSeed(
        base64Url.decode(base64Url.normalize(storedSeed)),
      );
      return _signingKeyPair!;
    }

    final generated = await Ed25519().newKeyPair();
    final seed = await generated.extractPrivateKeyBytes();
    await _vault.write(_signingPrivateKeyKey, _encodeBase64Url(seed));
    _signingKeyPair = await _keyPairFromSeed(seed);
    return _signingKeyPair!;
  }

  Future<SimpleKeyPair> _keyPairFromSeed(List<int> seed) =>
      Ed25519().newKeyPairFromSeed(seed);

  Future<Map<String, String>> _signatureHeaders({
    required String proofId,
    required String method,
    required Uri uri,
    required List<int> body,
  }) async {
    final keyPair = await _loadOrCreateSigningKeyPair();
    final nonce = _encodeBase64Url(
      List<int>.generate(24, (_) => Random.secure().nextInt(256)),
    );
    final timestamp = DateTime.now().millisecondsSinceEpoch.toString();
    final bodyHash = await Sha256().hash(body);
    final bodyHashHex = bodyHash.bytes
        .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
        .join();
    final message = [
      method.toUpperCase(),
      _requestTarget(uri),
      timestamp,
      nonce,
      bodyHashHex,
    ].join('\n');
    final signature = await Ed25519().sign(
      utf8.encode(message),
      keyPair: keyPair,
    );
    return {
      'X-DK-Mobile-Id': proofId,
      'X-DK-Mobile-Timestamp': timestamp,
      'X-DK-Mobile-Nonce': nonce,
      'X-DK-Mobile-Signature': _encodeBase64Url(signature.bytes),
    };
  }

  String _requestTarget(Uri uri) {
    final path = uri.path.isEmpty ? '/' : uri.path;
    return uri.hasQuery ? '$path?${uri.query}' : path;
  }

  String _encodeBase64Url(List<int> bytes) =>
      base64Url.encode(bytes).replaceAll('=', '');

  bool _isPrivateHost(String host) {
    final normalizedHost = host.toLowerCase();
    if (normalizedHost == 'localhost' ||
        normalizedHost.endsWith('.localhost') ||
        normalizedHost.endsWith('.local') ||
        normalizedHost.endsWith('.lan') ||
        normalizedHost.endsWith('.internal') ||
        normalizedHost.endsWith('.home.arpa')) {
      return true;
    }
    final address = InternetAddress.tryParse(normalizedHost);
    if (address == null) return false;
    if (address.type == InternetAddressType.IPv4) {
      final bytes = address.rawAddress;
      return bytes[0] == 10 ||
          bytes[0] == 127 ||
          (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) ||
          (bytes[0] == 192 && bytes[1] == 168) ||
          (bytes[0] == 169 && bytes[1] == 254) ||
          (bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127);
    }
    final bytes = address.rawAddress;
    return address.isLoopback ||
        (bytes[0] & 0xfe) == 0xfc ||
        (bytes[0] == 0xfe && (bytes[1] & 0xc0) == 0x80);
  }

  String _requireServer() {
    final server = _serverUrl;
    if (server == null || server.isEmpty) {
      throw const MobileApiException(
        'Enregistrez une URL de serveur.',
        code: MobileErrorCode.serverUrlRequired,
      );
    }
    return server;
  }

  Uri _approvalUrl(String server, String requestId) =>
      Uri.parse(server).resolve('/mobile/connect/enroll').replace(
        queryParameters: {'requestId': requestId},
      );

  Future<void> _clearPendingRequest() async {
    _pendingRequestId = null;
    _pendingPollToken = null;
    _approvalUri = null;
    await _vault.delete(_requestIdKey);
    await _vault.delete(_pollTokenKey);
  }

  Future<void> _saveIdentity(SharedPreferences preferences) async {
    if (_accountName == null) {
      await preferences.remove(_accountNameKey);
    } else {
      await preferences.setString(_accountNameKey, _accountName!);
    }
    if (_instanceId == null) {
      await preferences.remove(_instanceIdKey);
    } else {
      await preferences.setString(_instanceIdKey, _instanceId!);
    }
    if (_instanceName == null) {
      await preferences.remove(_instanceNameKey);
    } else {
      await preferences.setString(_instanceNameKey, _instanceName!);
    }
  }

  void _setBusy(bool value) {
    _busy = value;
    notifyListeners();
  }

  List<Map<String, dynamic>> _records(Map<String, dynamic> response) {
    final records = response['records'];
    if (records is! List) return const [];
    return records.whereType<Map<String, dynamic>>().toList(growable: false);
  }

  @override
  void dispose() {
    _client.close();
    super.dispose();
  }
}
