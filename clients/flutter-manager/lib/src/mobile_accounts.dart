import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'mobile_session.dart';

class MobileAccountProfile {
  const MobileAccountProfile({
    required this.id,
    required this.session,
  });

  final String id;
  final MobileSession session;

  String get label {
    final parts = [
      if (session.accountName?.isNotEmpty == true) session.accountName!,
      if (session.instanceName?.isNotEmpty == true) session.instanceName!,
    ];
    if (parts.isNotEmpty) return parts.join(' · ');
    return session.serverUrl ?? 'Nouveau serveur';
  }
}

class MobileAccountsManager extends ChangeNotifier {
  MobileAccountsManager({
    MobileSession? initialSession,
    CredentialVault? vault,
  })  : _initialSession = initialSession,
        _vault = vault;

  static const _profilesKey = 'mobile.account-profiles';
  static const _activeProfileKey = 'mobile.active-profile';

  final MobileSession? _initialSession;
  final CredentialVault? _vault;
  final Map<String, MobileAccountProfile> _profiles = {};
  final Set<MobileSession> _ownedSessions = {};
  String? _activeProfileId;
  bool _restored = false;

  List<MobileAccountProfile> get profiles =>
      List.unmodifiable(_profiles.values);
  MobileAccountProfile? get activeProfile => _profiles[_activeProfileId];
  MobileSession? get activeSession => activeProfile?.session;

  Future<void> restore() async {
    if (_restored) return;
    final preferences = await SharedPreferences.getInstance();
    final savedIds = preferences.getStringList(_profilesKey) ?? const [];
    final profileIds = savedIds.isEmpty ? const ['legacy'] : savedIds;

    for (final id in profileIds) {
      final session = id == 'legacy' && _initialSession != null
          ? _initialSession
          : MobileSession(
              profileId: id == 'legacy' ? null : id,
              vault: _vault,
            );
      if (!_identicalToInitial(session)) _ownedSessions.add(session);
      await session.restore();
      session.addListener(_sessionChanged);
      _profiles[id] = MobileAccountProfile(id: id, session: session);
    }

    final savedActiveId = preferences.getString(_activeProfileKey);
    _activeProfileId = _profiles.containsKey(savedActiveId)
        ? savedActiveId
        : _profiles.keys.first;
    _restored = true;
    await _save(preferences);
    notifyListeners();
  }

  Future<MobileAccountProfile> addProfile({String? serverUrl}) async {
    _requireRestored();
    final id = _newProfileId();
    final session = MobileSession(profileId: id, vault: _vault);
    _ownedSessions.add(session);
    try {
      await session.restore();
      session.addListener(_sessionChanged);
      if (serverUrl != null && serverUrl.trim().isNotEmpty) {
        await session.setServerUrl(serverUrl);
      }
    } catch (_) {
      _ownedSessions.remove(session);
      session.dispose();
      rethrow;
    }
    final profile = MobileAccountProfile(id: id, session: session);
    _profiles[id] = profile;
    _activeProfileId = id;
    await _save(await SharedPreferences.getInstance());
    notifyListeners();
    return profile;
  }

  Future<void> activate(String id) async {
    _requireRestored();
    if (!_profiles.containsKey(id)) {
      throw ArgumentError.value(id, 'id', 'Unknown mobile account profile');
    }
    _activeProfileId = id;
    await _save(await SharedPreferences.getInstance());
    notifyListeners();
  }

  Future<String?> remove(String id) async {
    _requireRestored();
    final profile = _profiles[id];
    if (profile == null) {
      throw ArgumentError.value(id, 'id', 'Unknown mobile account profile');
    }
    final warning = await profile.session.removeProfile();
    profile.session.removeListener(_sessionChanged);
    _profiles.remove(id);
    if (_ownedSessions.remove(profile.session)) profile.session.dispose();
    if (_profiles.isEmpty) {
      final replacement = await addProfile();
      _activeProfileId = replacement.id;
    } else if (_activeProfileId == id) {
      _activeProfileId = _profiles.keys.first;
    }
    await _save(await SharedPreferences.getInstance());
    notifyListeners();
    return warning;
  }

  @override
  void dispose() {
    for (final profile in _profiles.values) {
      profile.session.removeListener(_sessionChanged);
    }
    for (final session in _ownedSessions) {
      session.dispose();
    }
    _ownedSessions.clear();
    super.dispose();
  }

  bool _identicalToInitial(MobileSession session) =>
      identical(session, _initialSession);

  void _sessionChanged() => notifyListeners();

  void _requireRestored() {
    if (!_restored) {
      throw StateError('Mobile account profiles have not been restored.');
    }
  }

  Future<void> _save(SharedPreferences preferences) async {
    await preferences.setStringList(_profilesKey, _profiles.keys.toList());
    final activeId = _activeProfileId;
    if (activeId == null) {
      await preferences.remove(_activeProfileKey);
    } else {
      await preferences.setString(_activeProfileKey, activeId);
    }
  }

  String _newProfileId() {
    final random = Random.secure();
    String id;
    do {
      id = List<int>.generate(16, (_) => random.nextInt(256))
          .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
          .join();
    } while (_profiles.containsKey(id));
    return id;
  }
}
