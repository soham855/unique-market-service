import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';

import 'cloudflare_api.dart';

/// Firebase Phone OTP authentication for the Cloudflare-backed applications.
/// Authorization is decided by the Worker using the verified phone number
/// and the role stored in the migrated profiles table.
class CloudflareAuthService {
  CloudflareAuthService({
    FirebaseAuth? firebaseAuth,
    CloudflareApi? api,
  })  : _firebaseAuth = firebaseAuth,
        _api = api;

  final FirebaseAuth? _firebaseAuth;
  FirebaseAuth get _auth => _firebaseAuth ?? FirebaseAuth.instance;
  final CloudflareApi? _api;
  String? _verificationId;
  int? _resendToken;

  Future<void> sendOtp(String mobile) async {
    final phone = _normalizePhone(mobile);
    final completer = Completer<void>();
    await _auth.verifyPhoneNumber(
      phoneNumber: phone,
      timeout: const Duration(seconds: 60),
      forceResendingToken: _resendToken,
      verificationCompleted: (credential) async {
        try {
          await _auth.signInWithCredential(credential);
          if (!completer.isCompleted) completer.complete();
        } catch (error, stack) {
          if (!completer.isCompleted) completer.completeError(error, stack);
        }
      },
      verificationFailed: (error) {
        if (!completer.isCompleted) {
          completer.completeError(FirebaseAuthException(
            code: error.code,
            message: error.message ?? 'Could not send verification code.',
          ));
        }
      },
      codeSent: (verificationId, resendToken) {
        _verificationId = verificationId;
        _resendToken = resendToken;
        if (!completer.isCompleted) completer.complete();
      },
      codeAutoRetrievalTimeout: (verificationId) {
        _verificationId = verificationId;
      },
    );
    await completer.future;
  }

  Future<Map<String, dynamic>> verifyOtp({
    required String smsCode,
    required String expectedRole,
  }) async {
    final id = _verificationId;
    if (id == null || id.isEmpty) {
      throw StateError('Request a new OTP before verifying.');
    }
    final credential = PhoneAuthProvider.credential(
      verificationId: id,
      smsCode: smsCode.trim(),
    );
    await _auth.signInWithCredential(credential);
    final user = _auth.currentUser;
    if (user == null) throw StateError('Phone verification did not create a session.');
    final token = await user.getIdToken(true);
    if (token == null || token.isEmpty) {
      await _auth.signOut();
      throw StateError('Could not obtain a secure sign-in token.');
    }
    try {
      final profile = await (_api ?? CloudflareApi(
        idTokenProvider: () async => token,
      )).me();
      final role = (profile['role'] ?? '').toString().toLowerCase();
      if (role != expectedRole.toLowerCase()) {
        throw StateError('This mobile number is not registered for $expectedRole access.');
      }
      _verificationId = null;
      return profile;
    } catch (_) {
      await _auth.signOut();
      rethrow;
    }
  }

  Future<void> signOut() => _auth.signOut();

  static String _normalizePhone(String value) {
    var phone = value.trim().replaceAll(RegExp(r'[\s()-]'), '');
    if (phone.startsWith('0')) phone = '+91${phone.substring(1)}';
    if (!phone.startsWith('+')) phone = '+91$phone';
    if (!RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(phone)) {
      throw const FormatException('Enter a valid mobile number with country code.');
    }
    return phone;
  }
}
