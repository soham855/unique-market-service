import 'cloudflare_api_provider.dart';

/// Customer data access is routed through the authenticated Cloudflare Worker.
/// The optional positional argument keeps older widget construction sites
/// source-compatible while the screens are being migrated.
class CustomerService {
  CustomerService([Object? legacyClient]);

  final _api = CloudflareApiProvider.instance;

  Future<Map<String, dynamic>?> profile() async {
    try { return await _api.me(); } catch (_) { return null; }
  }

  Future<Map<String, dynamic>?> customer() async {
    try { return await _api.customerProfile(); } catch (_) { return null; }
  }

  Future<List<Map<String, dynamic>>> tickets() => _api.customerTickets();

  Future<Map<String, dynamic>> createComplaint({
    required String category,
    required String serviceType,
    required String description,
    required String address,
    double? latitude,
    double? longitude,
    DateTime? preferredVisit,
  }) async {
    return _api.createComplaint({
      'category': category,
      'service_type': serviceType,
      'description': description,
      'address': address,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (preferredVisit != null) 'scheduled_visit_at': preferredVisit.toUtc().toIso8601String(),
      if (preferredVisit != null) 'scheduled_visit_date':
          DateTime(preferredVisit.year, preferredVisit.month, preferredVisit.day)
              .toIso8601String().substring(0, 10),
    });
  }

  Future<Map<String, dynamic>?> complaint(String complaintId) =>
      _api.customerComplaint(complaintId);

  Future<Map<String, dynamic>?> visitForComplaint(String complaintId) =>
      _api.customerVisit(complaintId);

  Future<List<Map<String, dynamic>>> paymentsForComplaint(String complaintId) =>
      _api.customerPayments(complaintId);

  Future<void> verifyCashPaymentOtp(String paymentId, String otp) =>
      _api.verifyCustomerCashPaymentOtp(paymentId, otp);

  Future<Map<String, dynamic>> recordPayment({
    required String complaintId,
    required double amount,
    required String mode,
    String? referenceNo,
  }) => _api.recordCustomerPayment(
        complaintId,
        amount: amount,
        mode: mode,
        referenceNo: referenceNo,
      );

  Future<Map<String, dynamic>?> serviceReport(String complaintId) =>
      _api.customerServiceReport(complaintId);

  Future<Map<String, dynamic>?> reviewForComplaint(String complaintId) =>
      _api.customerReview(complaintId);

  Future<Map<String, dynamic>> saveReview({
    required String complaintId,
    required int rating,
    String? feedback,
  }) => _api.saveCustomerReview(complaintId, rating, feedback: feedback);

  Future<Map<String, dynamic>?> amcRenewalRequest(String amcId) async {
    final rows = await _api.customerAmcRenewals();
    for (final row in rows) {
      if (row['amc_contract_id']?.toString() == amcId) return row;
    }
    return null;
  }

  Future<void> requestAmcRenewal(String amcId, {String? notes}) =>
      _api.requestAmcRenewal(amcId, notes: notes);

  Future<List<Map<String, dynamic>>> amcContracts() => _api.customerAmc();
}
