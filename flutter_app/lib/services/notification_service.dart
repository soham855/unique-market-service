import 'cloudflare_api_provider.dart';

class NotificationService {
  NotificationService([Object? legacyClient]);

  final _api = CloudflareApiProvider.instance;

  Future<List<Map<String, dynamic>>> list({int limit = 50}) async {
    final rows = await _api.notifications();
    return rows.take(limit).toList();
  }

  Future<void> markRead(String id) => _api.markNotificationRead(id);

  Future<void> markAllRead() => _api.markAllNotificationsRead();
}
