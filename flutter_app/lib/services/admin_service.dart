import 'cloudflare_api_provider.dart';

/// Admin operations use role-checked Cloudflare endpoints only.
class AdminService {
  AdminService([Object? legacyClient]);

  final _api = CloudflareApiProvider.instance;

  Future<Map<String, dynamic>?> profile() async {
    try { return await _api.me(); } catch (_) { return null; }
  }

  Future<List<Map<String, dynamic>>> legacyFiles() => _api.adminLegacyFiles();

  Future<Map<String, dynamic>> summary() async {
    final value = await _api.adminSummary();
    for (final key in ['collected', 'pending_payment']) {
      value[key] = (value[key] as num? ?? 0).toDouble();
    }
    return value;
  }

  Future<List<Map<String, dynamic>>> complaints({String? status}) =>
      _api.adminComplaints(status: status);

  Future<List<Map<String, dynamic>>> technicians() => _api.adminTechnicians();

  Future<void> assignComplaint(
    String complaintId,
    String technicianProfileId,
    DateTime? visitAt, {
    String? note,
  }) async {
    await _api.assignComplaint(
      complaintId: complaintId,
      technicianId: technicianProfileId,
      scheduledVisitAt: visitAt?.toUtc().toIso8601String(),
      note: note,
    );
  }

  Future<List<Map<String, dynamic>>> reportComplaints() =>
      _api.adminReport('complaints');

  Future<List<Map<String, dynamic>>> reportPayments() =>
      _api.adminReport('payments');

  Future<List<Map<String, dynamic>>> reportVisits() =>
      _api.adminReport('visits');

  Future<List<Map<String, dynamic>>> reportTechnicians() =>
      _api.adminReport('technicians');

  Future<List<Map<String, dynamic>>> amcRenewalRequests() =>
      _api.adminAmcRenewals();

  Future<void> updateAmcRenewalRequest(String id, String status) =>
      _api.adminUpdateAmcRenewal(id, status);

  Future<List<Map<String, dynamic>>> customers() => _api.adminCustomers();

  Future<void> updatePayment(String id, String status) =>
      _api.adminUpdatePayment(id, status);

  Future<List<Map<String, dynamic>>> payments({String? status}) =>
      _api.adminPayments(status: status == 'All' ? null : status);
}
