import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Encrypted OS keychain/keystore storage for auth tokens and local WireGuard X25519 keys.
class SecureStore {
  static const _kAuthToken = 'vpn3004_auth_token';
  static const _kWgPrivKey = 'vpn3004_wg_private_key';
  static const _kWgPubKey = 'vpn3004_wg_public_key';

  static const FlutterSecureStorage _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
  );

  /// Reads the auth token from secure storage, transparently migrating any legacy
  /// plaintext token from SharedPreferences on first run.
  static Future<String?> readAuthToken(SharedPreferences prefs) async {
    String? token;
    try {
      token = await _storage.read(key: _kAuthToken);
    } catch (_) {
      token = null;
    }
    if (token != null && token.isNotEmpty) {
      if (prefs.containsKey('auth_token')) {
        await prefs.remove('auth_token');
      }
      return token;
    }

    final legacy = prefs.getString('auth_token');
    if (legacy != null && legacy.isNotEmpty) {
      await writeAuthToken(legacy, prefs);
      return legacy;
    }
    return null;
  }

  static Future<void> writeAuthToken(String token, SharedPreferences prefs) async {
    try {
      await _storage.write(key: _kAuthToken, value: token);
      if (prefs.containsKey('auth_token')) {
        await prefs.remove('auth_token');
      }
    } catch (_) {
      // Fallback only if platform keystore is unavailable
      await prefs.setString('auth_token', token);
    }
  }

  static Future<void> deleteAuthToken(SharedPreferences prefs) async {
    try {
      await _storage.delete(key: _kAuthToken);
    } catch (_) {}
    if (prefs.containsKey('auth_token')) {
      await prefs.remove('auth_token');
    }
  }

  /// Removes all locally stored credentials and WireGuard keys (used on account deletion).
  static Future<void> clearAll(SharedPreferences prefs) async {
    await deleteAuthToken(prefs);
    try {
      await _storage.delete(key: _kWgPrivKey);
      await _storage.delete(key: _kWgPubKey);
    } catch (_) {}
  }

  static final RegExp _wgKeyRe = RegExp(r'^[A-Za-z0-9+/]{43}=$');

  static bool isValidWireGuardKey(String? value) {
    if (value == null) return false;
    return _wgKeyRe.hasMatch(value.trim());
  }

  /// Returns a persistent on-device WireGuard X25519 keypair (base64-encoded 32-byte keys)
  /// so private keys never leave the device.
  static Future<({String privateKey, String publicKey})> getOrCreateWireGuardKeypair() async {
    try {
      final existingPriv = await _storage.read(key: _kWgPrivKey);
      final existingPub = await _storage.read(key: _kWgPubKey);
      if (isValidWireGuardKey(existingPriv) && isValidWireGuardKey(existingPub)) {
        return (privateKey: existingPriv!.trim(), publicKey: existingPub!.trim());
      }
    } catch (_) {}

    final algorithm = X25519();
    final keyPair = await algorithm.newKeyPair();
    final privBytes = await keyPair.extractPrivateKeyBytes();
    final pubKey = await keyPair.extractPublicKey();

    final privB64 = base64Encode(privBytes);
    final pubB64 = base64Encode(pubKey.bytes);
    try {
      await _storage.write(key: _kWgPrivKey, value: privB64);
      await _storage.write(key: _kWgPubKey, value: pubB64);
    } catch (_) {}
    return (privateKey: privB64, publicKey: pubB64);
  }
}
