import 'dart:async';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'cloudflare_api_provider.dart';

@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (_) {}
}

class PushNotificationService {
  PushNotificationService([Object? legacyClient]);

  final _messages = StreamController<RemoteMessage>.broadcast();
  Stream<RemoteMessage> get messages => _messages.stream;
  final _api = CloudflareApiProvider.instance;

  Future<bool> initialize() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (!(prefs.getBool('notifications') ?? true)) return false;
      if (Firebase.apps.isEmpty) await Firebase.initializeApp();
      FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(alert: true, badge: true, sound: true);
      final token = await messaging.getToken();
      if (token != null) await saveToken(token);
      messaging.onTokenRefresh.listen((value) => saveToken(value));
      FirebaseMessaging.onMessage.listen(_messages.add);
      return token != null;
    } catch (_) {
      return false;
    }
  }

  Future<void> saveToken(String token) async {
    if (token.trim().isEmpty) return;
    await _api.registerDeviceToken(
      token,
      Platform.isAndroid ? 'android' : Platform.isIOS ? 'ios' : 'other',
    );
  }

  Future<void> setNotificationsEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('notifications', enabled);
    if (enabled) {
      await initialize();
    } else {
      await removeCurrentToken();
    }
  }

  Future<void> removeCurrentToken() async {
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) await _api.removeDeviceToken(token);
    } catch (_) {}
  }

  void dispose() => _messages.close();
}
