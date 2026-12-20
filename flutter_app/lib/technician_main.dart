import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'firebase_options.dart';
import 'services/cloudflare_api_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:image_picker/image_picker.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'services/auth_service.dart';
import 'services/technician_service.dart';
import 'services/push_notification_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SharedPreferences.getInstance();
  await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
  runApp(const TechnicianApp());
}

class TechnicianApp extends StatelessWidget {
  const TechnicianApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    title: 'Unique Market Technician',
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: const Color(0xFF171717),
        brightness: Brightness.light,
        primary: const Color(0xFF171717),
        secondary: const Color(0xFF2563EB),
        surface: Colors.white,
      ),
      scaffoldBackgroundColor: const Color(0xFFF7F7F5),
      appBarTheme: const AppBarTheme(
        backgroundColor: Colors.white,
        foregroundColor: Color(0xFF171717),
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        centerTitle: false,
      ),
      cardTheme: const CardThemeData(
        color: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.all(Radius.circular(18)),
          side: BorderSide(color: Color(0xFFE8E8E5)),
        ),
      ),
      inputDecorationTheme: const InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(14)),
          borderSide: BorderSide(color: Color(0xFFE1E1DE)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(14)),
          borderSide: BorderSide(color: Color(0xFFE1E1DE)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(14)),
          borderSide: BorderSide(color: Color(0xFF171717), width: 1.4),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: Colors.white,
        elevation: 0,
        indicatorColor: const Color(0xFFEDEDED),
        labelTextStyle: WidgetStatePropertyAll(
          TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
        ),
      ),
    ),
    home: const TechnicianSessionGate(),
  );
}

class TechnicianSessionGate extends StatefulWidget {
  const TechnicianSessionGate({super.key});
  @override State<TechnicianSessionGate> createState() => _TechnicianSessionGateState();
}
class _TechnicianSessionGateState extends State<TechnicianSessionGate> {
  bool loading = true;
  bool allowed = false;

  @override
  void initState() {
    super.initState();
    _checkSession();
  }

  Future<void> _checkSession() async {
    final user=FirebaseAuth.instance.currentUser;
    if(user==null){if(mounted)setState((){loading=false;allowed=false;});return;}
    try{
      final prefs=await SharedPreferences.getInstance();
      final remember=prefs.getBool('technician_remember_me')??true;
      final until=prefs.getInt('technician_remember_until_ms')??0;
      if(!remember || until<=DateTime.now().millisecondsSinceEpoch){
        await prefs.remove('technician_remember_until_ms');
        await prefs.remove('technician_remember_me');
        await FirebaseAuth.instance.signOut();
        if(mounted)setState((){loading=false;allowed=false;});
        return;
      }
      final role=await AuthService().resolveRole(user.uid);
      if(role!='technician'){
        await FirebaseAuth.instance.signOut();
        if(mounted)setState((){loading=false;allowed=false;});
        return;
      }
      if(mounted)setState((){loading=false;allowed=true;});
    }catch(e){
      debugPrint('TECHNICIAN_SESSION_CHECK_FAILED: $e');
      if(mounted)setState((){loading=false;allowed=false;});
    }
  }

  @override
  Widget build(BuildContext context) {
    if (loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    return allowed ? const TechnicianHomePage() : const TechnicianLoginPage();
  }
}

class TechnicianLoginPage extends StatefulWidget {
  const TechnicianLoginPage({super.key});
  @override State<TechnicianLoginPage> createState() => _TechnicianLoginPageState();
}
class _TechnicianLoginPageState extends State<TechnicianLoginPage> {
  final mobile = TextEditingController();
  final otp = TextEditingController();
  bool sent = false, busy = false;
  bool rememberMe = true;
  String phone() {
    var p = mobile.text.trim();
    if (p.startsWith('0')) p = '+91' + p.substring(1);
    if (!p.startsWith('+')) p = '+91' + p;
    return p;
  }
  Future<void> send() async {
    setState(() => busy = true);
    try {
      await AuthService().sendOtp(phone());
      if (mounted) setState(() { sent = true; busy = false; });
    } catch (e) {
      if (mounted) { setState(() => busy = false); ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString()))); }
    }
  }
  Future<void> verify() async {
    setState(() => busy = true);
    try {
      final r = await AuthService().verifyOtp(identifier: phone(), token: otp.text, expectedRole: 'technician');
      if (r.user == null) throw Exception('OTP verification failed.');
      final role = await AuthService().resolveRole(r.user!.id);
      if (role != 'technician') {
        await FirebaseAuth.instance.signOut();
        throw Exception('This account is not a Technician account.');
      }
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool('technician_remember_me', rememberMe);
      if (rememberMe) {
        await prefs.setInt('technician_remember_until_ms', DateTime.now().add(const Duration(days: 15)).millisecondsSinceEpoch);
      } else {
        await prefs.remove('technician_remember_until_ms');
      }
      if (mounted) Navigator.pushAndRemoveUntil(context, MaterialPageRoute(builder: (_) => const TechnicianHomePage()), (_) => false);
    } catch (e) {
      if (mounted) { setState(() => busy = false); ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString()))); }
    }
  }
  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(child: Center(child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 460), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Icon(Icons.engineering_outlined, size: 58, color: Color(0xFF0B63F6)),
        const SizedBox(height: 18), const Text('UNIQUE MARKET', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, letterSpacing: 1.2)),
        const Text('Technician Service Portal'), const SizedBox(height: 36),
        Text(sent ? 'Verify OTP' : 'Technician Login', style: const TextStyle(fontSize: 25, fontWeight: FontWeight.w800)),
        const SizedBox(height: 18),
        if (!sent) TextField(controller: mobile, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Registered Mobile Number', prefixIcon: Icon(Icons.phone_outlined)))
        else TextField(controller: otp, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: 'OTP', prefixIcon: Icon(Icons.lock_outline))),
        const SizedBox(height: 12),
        if (sent) CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          value: rememberMe,
          onChanged: busy ? null : (v) => setState(() => rememberMe = v ?? true),
          title: const Text('Remember Me for 15 days', style: TextStyle(fontWeight: FontWeight.w600)),
          controlAffinity: ListTileControlAffinity.leading,
        ),
        SizedBox(width: double.infinity, height: 54, child: FilledButton(onPressed: busy ? null : (sent ? verify : send), child: busy ? const CircularProgressIndicator(color: Colors.white) : Text(sent ? 'VERIFY & CONTINUE' : 'SEND OTP'))),
        if (sent) TextButton(onPressed: () => setState(() => sent = false), child: const Text('Change mobile number')),
        const SizedBox(height: 28), const Text('CCTV | IT Security | Service & AMC', style: TextStyle(fontWeight: FontWeight.w700)),
        const Text('Station Road, Hotel Rajdoot, Ichalkaranji\n7350060071', style: TextStyle(color: Colors.black54)),
      ])),
    ))),
  );
}

class TechnicianHomePage extends StatefulWidget {
  const TechnicianHomePage({super.key});
  @override State<TechnicianHomePage> createState() => _TechnicianHomePageState();
}
class _TechnicianHomePageState extends State<TechnicianHomePage> {
  final service = TechnicianService();
  List<Map<String,dynamic>> jobs = [];
  Map<String,dynamic>? tech;
  bool loading = true;
  int tab = 0;
  int unreadNotifications = 0;
  late final PushNotificationService pushService;
  Timer? _timer;
  @override void initState() { super.initState(); pushService = PushNotificationService(); pushService.initialize(); load(); _timer = Timer.periodic(const Duration(seconds:10), (_) => load()); }
  @override void dispose() { _timer?.cancel(); super.dispose(); }
  Future<void> load() async {
    try {
      tech = await service.technician();
      jobs = await service.jobs();
      final user = FirebaseAuth.instance.currentUser;
      if (user != null) {
        final rows = await CloudflareApiProvider.instance.notifications();
        unreadNotifications = rows.where((n) => n['read_at'] == null).length;
      }
    } catch (_) {}
    if (mounted) setState(() => loading = false);
  }
  Future<void> logout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('technician_remember_until_ms');
    await prefs.remove('technician_remember_me');
    await FirebaseAuth.instance.signOut();
    if (mounted) Navigator.pushAndRemoveUntil(context, MaterialPageRoute(builder: (_) => const TechnicianLoginPage()), (_) => false);
  }
  @override
  Widget build(BuildContext context) {
    final pending = jobs.where((j) => j['status'] != 'Completed').length;
    final completed = jobs.where((j) => j['status'] == 'Completed').length;
    return Scaffold(
      appBar: AppBar(title: const Text('Technician', style: TextStyle(fontWeight: FontWeight.w800)), actions: [
        Stack(
          children: [
            IconButton(
              onPressed: () async {
                await Navigator.push(context, MaterialPageRoute(builder: (_) => TechnicianNotificationsPage(service: pushService)));
                if (mounted) load();
              },
              icon: const Icon(Icons.notifications_none_outlined),
            ),
            if (unreadNotifications > 0)
              Positioned(
                right: 6,
                top: 5,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                  decoration: BoxDecoration(color: Colors.red, borderRadius: BorderRadius.circular(10)),
                  constraints: const BoxConstraints(minWidth: 18),
                  child: Text(
                    unreadNotifications > 99 ? '99+' : unreadNotifications.toString(),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800),
                  ),
                ),
              ),
          ],
        ),
        IconButton(onPressed: load, icon: const Icon(Icons.refresh)),
        PopupMenuButton<String>(onSelected: (v) { if (v == 'logout') logout(); }, itemBuilder: (_) => const [PopupMenuItem(value: 'logout', child: Text('Logout'))])
      ]),
      body: RefreshIndicator(onRefresh: load, child: ListView(padding: const EdgeInsets.all(18), children: [
        Text('Namaskar, ' + (tech?['name']?.toString() ?? 'Technician'), style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900)),
        Text('Technician ID: ' + (tech?['id']?.toString() ?? '-'), style: const TextStyle(color: Colors.black54)),
        const SizedBox(height: 20),
        Row(children: [
          Expanded(child: _metric('Jobs', jobs.length.toString(), Icons.today_outlined)),
          const SizedBox(width: 10), Expanded(child: _metric('Pending', pending.toString(), Icons.pending_actions_outlined)),
          const SizedBox(width: 10), Expanded(child: _metric('Done', completed.toString(), Icons.check_circle_outline)),
        ]),
        const SizedBox(height: 24), const Text('My Jobs', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)), const SizedBox(height: 10),
        if (loading) const Center(child: CircularProgressIndicator())
        else if (jobs.isEmpty) const Card(child: Padding(padding: EdgeInsets.all(24), child: Center(child: Text('No assigned jobs.'))))
        else ...jobs.map((j) => JobCard(job: j, onChanged: load)),
      ])),
      bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (i) async {
        if (i == 0) { setState(() => tab = 0); return; }
        if (i == 1) {
          setState(() => tab = 1);
          await Navigator.push(context, MaterialPageRoute(builder: (_) => TechnicianJobsPage(service: service)));
          if (mounted) { setState(() => tab = 0); load(); }
          return;
        }
        if (i == 2) {
          setState(() => tab = 2);
          await Navigator.push(context, MaterialPageRoute(builder: (_) => TechnicianSchedulePage(service: service)));
          if (mounted) { setState(() => tab = 0); load(); }
          return;
        }
        if (i == 3) {
          setState(() => tab = 3);
          await Navigator.push(context, MaterialPageRoute(builder: (_) => TechnicianPaymentsPage(service: service)));
          if (mounted) { setState(() => tab = 0); load(); }
          return;
        }
        if (i == 4) {
          setState(() => tab = 4);
          await Navigator.push(context, MaterialPageRoute(builder: (_) => TechnicianProfilePage(technician: tech, onLogout: logout)));
          if (mounted) { setState(() => tab = 0); load(); }
        }
      }, destinations: const [
        NavigationDestination(icon: Icon(Icons.dashboard_outlined), label: 'Home'),
        NavigationDestination(icon: Icon(Icons.work_outline), label: 'Jobs'),
        NavigationDestination(icon: Icon(Icons.schedule_outlined), label: 'Schedule'),
        NavigationDestination(icon: Icon(Icons.payments_outlined), label: 'Payments'),
        NavigationDestination(icon: Icon(Icons.person_outline), label: 'Profile'),
      ]),
    );
  }
  Widget _metric(String title, String value, IconData icon) => Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(children: [Icon(icon, color: const Color(0xFF0B63F6)), const SizedBox(height: 7), Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)), Text(title, style: const TextStyle(color: Colors.black54))])));
}


class TechnicianPaymentEntryPage extends StatefulWidget {
  final TechnicianService service;
  final String complaintId;
  final String ticketNo;
  const TechnicianPaymentEntryPage({super.key, required this.service, required this.complaintId, required this.ticketNo});
  @override State<TechnicianPaymentEntryPage> createState() => _TechnicianPaymentEntryPageState();
}

class _TechnicianPaymentEntryPageState extends State<TechnicianPaymentEntryPage> {
  final amount = TextEditingController();
  final utr = TextEditingController();
  final notes = TextEditingController();
  String mode = 'Cash';
  bool saving = false;
  @override void dispose() { amount.dispose(); utr.dispose(); notes.dispose(); super.dispose(); }
  Future<void> submit() async {
    final value = double.tryParse(amount.text.trim());
    if (value == null || value <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter a valid amount.')));
      return;
    }
    if (mode == 'UPI' && utr.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter UPI UTR/reference number.')));
      return;
    }
    setState(() => saving = true);
    try {
      await widget.service.recordPayment(widget.complaintId,
        amount: value, mode: mode,
        referenceNo: mode == 'UPI' ? utr.text.trim() : null,
        notes: notes.text.trim().isEmpty ? null : notes.text.trim(),
      );
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => saving = false); }
  }
  @override Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Record Payment')),
    body: ListView(padding: const EdgeInsets.all(18), children: [
      Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(widget.ticketNo, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
        const SizedBox(height: 8),
        const Text('Record the amount received for this assigned service. Payment confirmation is controlled by the Admin/customer verification workflow.'),
      ]))),
      const SizedBox(height: 14),
      TextField(controller: amount, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Amount received (₹)', prefixIcon: Icon(Icons.currency_rupee))),
      const SizedBox(height: 12),
      DropdownButtonFormField<String>(
        value: mode,
        decoration: const InputDecoration(labelText: 'Payment mode'),
        items: const [
          DropdownMenuItem(value: 'Cash', child: Text('Cash')),
          DropdownMenuItem(value: 'UPI', child: Text('UPI')),
        ],
        onChanged: saving ? null : (v) { if (v != null) setState(() => mode = v); },
      ),
      if (mode == 'UPI') ...[
        const SizedBox(height: 12),
        TextField(controller: utr, decoration: const InputDecoration(labelText: 'UPI UTR / Reference Number')),
      ],
      const SizedBox(height: 12),
      TextField(controller: notes, maxLines: 3, decoration: const InputDecoration(labelText: 'Notes (optional)')),
      if (mode == 'Cash') const Padding(
        padding: EdgeInsets.only(top: 14),
        child: Text('Cash will be saved as Pending OTP. It cannot be confirmed until the customer verifies the payment OTP.', style: TextStyle(color: Colors.deepOrange, fontWeight: FontWeight.w600)),
      ) else const Padding(
        padding: EdgeInsets.only(top: 14),
        child: Text('UPI will be saved as Pending Verification until Admin review.', style: TextStyle(color: Colors.black54, fontWeight: FontWeight.w600)),
      ),
      const SizedBox(height: 20),
      SizedBox(height: 52, child: FilledButton(
        onPressed: saving ? null : submit,
        child: saving ? const CircularProgressIndicator() : const Text('SUBMIT PAYMENT'),
      )),
    ]),
  );
}


class TechnicianPaymentsPage extends StatefulWidget {
  final TechnicianService service;
  const TechnicianPaymentsPage({super.key, required this.service});
  @override State<TechnicianPaymentsPage> createState() => _TechnicianPaymentsPageState();
}

class _TechnicianPaymentsPageState extends State<TechnicianPaymentsPage> {
  List<Map<String,dynamic>> rows = [];
  bool loading = true;
  String? error;
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try {
      final data = await widget.service.payments();
      if (mounted) setState(() { rows = data; loading = false; error = null; });
    } catch (e) {
      if (mounted) setState(() { loading = false; error = e.toString(); });
    }
  }
  Future<void> requestOtp(String paymentId) async {
    try {
      await widget.service.requestCashPaymentOtp(paymentId);
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('OTP sent to the customer in-app notifications.')));
      await load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }
  @override Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Payment History'), actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))]),
    body: loading ? const Center(child: CircularProgressIndicator()) : RefreshIndicator(
      onRefresh: load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (error != null) Card(child: Padding(padding: const EdgeInsets.all(14), child: Text(error!))),
        Card(child: const Padding(padding: EdgeInsets.all(14), child: Text('For Cash, request an OTP and ask the customer to verify it in their own app. UPI remains Pending Verification until Admin review.', style: TextStyle(color: Colors.black87)))),
        if (rows.isEmpty) const Padding(padding: EdgeInsets.all(28), child: Center(child: Text('No technician payments recorded yet.'))),
        ...rows.map((p) => Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            leading: CircleAvatar(child: Icon((p['mode']?.toString().toLowerCase() == 'cash') ? Icons.money : Icons.account_balance_wallet_outlined)),
            title: Text('₹${p['amount'] ?? '0'}  •  ${p['mode'] ?? 'Payment'}', style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text('${p['ticket_no'] ?? p['complaint_id'] ?? ''}\n${p['payment_status'] ?? p['status'] ?? 'Pending'}'),
            isThreeLine: true,
            trailing: (p['mode']?.toString().toLowerCase() == 'cash' && (p['status']?.toString().toLowerCase() == 'pending'))
              ? TextButton(onPressed: () => requestOtp(p['id'].toString()), child: const Text('REQUEST OTP'))
              : const Icon(Icons.chevron_right),
          ),
        )),
      ]),
    ),
  );
}


class TechnicianJobsPage extends StatefulWidget {
  final TechnicianService service;
  const TechnicianJobsPage({super.key, required this.service});
  @override State<TechnicianJobsPage> createState() => _TechnicianJobsPageState();
}

class _TechnicianJobsPageState extends State<TechnicianJobsPage> {
  List<Map<String,dynamic>> jobs = [];
  bool loading = true;
  String filter = 'All';
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    load();
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> load() async {
    try {
      jobs = await widget.service.jobs();
    } catch (_) {}
    if (mounted) setState(() => loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final visible = filter == 'All'
        ? jobs
        : jobs.where((j) => (j['status'] ?? '').toString() == filter).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('My Jobs', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))],
      ),
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: load,
              child: ListView(
                padding: const EdgeInsets.all(14),
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: ['All', 'New', 'Assigned', 'Scheduled', 'On The Way', 'Reached', 'In Service', 'Completed']
                          .map((s) => Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: ChoiceChip(
                                  label: Text(s),
                                  selected: filter == s,
                                  onSelected: (_) => setState(() => filter = s),
                                ),
                              ))
                          .toList(),
                    ),
                  ),
                  const SizedBox(height: 14),
                  if (visible.isEmpty)
                    const Card(child: Padding(
                      padding: EdgeInsets.all(28),
                      child: Center(child: Text('No jobs in this status.')),
                    )),
                  ...visible.map((j) => JobCard(job: j, onChanged: load)),
                ],
              ),
            ),
    );
  }
}

class TechnicianHistoryPage extends StatefulWidget {
  final TechnicianService service;
  const TechnicianHistoryPage({super.key, required this.service});
  @override State<TechnicianHistoryPage> createState() => _TechnicianHistoryPageState();
}
class _TechnicianHistoryPageState extends State<TechnicianHistoryPage> {
  List<Map<String,dynamic>> jobs = [];
  List<Map<String,dynamic>> reports = [];
  bool loading = true;
  double earnings = 0;
  @override void initState(){super.initState(); load();}
  Future<void> load() async {
    try {
      jobs = await widget.service.completedJobs();
      reports = await widget.service.completedReports();
      earnings = 0;
      for (final r in reports) {
        earnings += (num.tryParse(r['labour_amount']?.toString() ?? '') ?? 0).toDouble();
        earnings += (num.tryParse(r['other_amount']?.toString() ?? '') ?? 0).toDouble();
      }
    } catch (_) {}
    if(mounted)setState(()=>loading=false);
  }
  Map<String,dynamic>? reportFor(String id) {
    for(final r in reports){ if(r['complaint_id']?.toString()==id) return r; }
    return null;
  }
  @override Widget build(BuildContext context)=>Scaffold(
    appBar: AppBar(title:const Text('Job History & Earnings'),actions:[IconButton(onPressed:load,icon:const Icon(Icons.refresh))]),
    body: loading ? const Center(child:CircularProgressIndicator()) : RefreshIndicator(
      onRefresh:load, child:ListView(padding:const EdgeInsets.all(16),children:[
        Card(child:Padding(padding:const EdgeInsets.all(18),child:Row(children:[
          const CircleAvatar(radius:26,child:Icon(Icons.currency_rupee)),
          const SizedBox(width:14), Expanded(child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
            const Text('Service Earnings',style:TextStyle(color:Colors.black54)),
            Text('₹${earnings.toStringAsFixed(2)}',style:const TextStyle(fontSize:28,fontWeight:FontWeight.w900)),
          ])),
          Column(children:[Text('${jobs.length}',style:const TextStyle(fontSize:22,fontWeight:FontWeight.w900)),const Text('Completed',style:TextStyle(color:Colors.black54))])
        ]))),
        const SizedBox(height:12),
        const Text('Completed Jobs',style:TextStyle(fontSize:20,fontWeight:FontWeight.w800)),
        const SizedBox(height:8),
        if(jobs.isEmpty) const Card(child:Padding(padding:EdgeInsets.all(24),child:Center(child:Text('No completed jobs yet.')))),
        ...jobs.map((j){
          final r=reportFor(j['id'].toString());
          final total=(num.tryParse(r?['labour_amount']?.toString()??'')??0)+(num.tryParse(r?['other_amount']?.toString()??'')??0);
          return Card(child:ListTile(
            leading:const CircleAvatar(child:Icon(Icons.check_circle_outline)),
            title:Text((j['ticket_no']??j['complaint_no']??'Completed Job').toString(),style:const TextStyle(fontWeight:FontWeight.w800)),
            subtitle:Text('${j['customer_name']??'Customer'}\n${j['completed_at']??'-'}',maxLines:2),
            trailing:Text('₹${total.toStringAsFixed(0)}',style:const TextStyle(fontWeight:FontWeight.w800)),
            onTap:r==null?null:()=>Navigator.push(context,MaterialPageRoute(builder:(_)=>TechnicianServiceReportPage(job:j,report:r))),
          ));
        }),
      ])
    ),
  );
}

class TechnicianServiceReportPage extends StatelessWidget {
  final Map<String,dynamic> job;
  final Map<String,dynamic> report;
  const TechnicianServiceReportPage({super.key,required this.job,required this.report});

  Future<void> exportPdf(BuildContext context) async {
    final doc=pw.Document();
    final ticket=(job['ticket_no']??job['complaint_no']??'Service Report').toString();
    final labour=(num.tryParse(report['labour_amount']?.toString()??'')??0).toDouble();
    final other=(num.tryParse(report['other_amount']?.toString()??'')??0).toDouble();
    final total=labour+other;
    doc.addPage(pw.Page(build:(_)=>pw.Column(crossAxisAlignment:pw.CrossAxisAlignment.start,children:[
      pw.Text('UNIQUE MARKET',style:pw.TextStyle(fontSize:24,fontWeight:pw.FontWeight.bold)),
      pw.Text('CCTV | IT Security | Service & AMC'),
      pw.SizedBox(height:18),
      pw.Text('COMPLETED SERVICE REPORT',style:pw.TextStyle(fontSize:18,fontWeight:pw.FontWeight.bold)),
      pw.Divider(),
      pw.Text('Ticket: $ticket'),
      pw.Text('Customer: ${job['customer_name']??'-'}'),
      pw.Text('Mobile: ${job['customer_phone']??'-'}'),
      pw.Text('Address: ${job['address']??job['location_text']??'-'}'),
      pw.Text('Service: ${job['service_type']??job['category']??'-'}'),
      pw.Text('Completed: ${job['completed_at']??'-'}'),
      pw.SizedBox(height:14),
      pw.Text('Diagnosis: ${report['diagnosis']??'-'}'),
      pw.Text('Work Done: ${report['work_summary']??'-'}'),
      pw.Text('Parts Used: ${report['parts_used']??'-'}'),
      pw.SizedBox(height:10),
      pw.Text('Labour: ₹${labour.toStringAsFixed(2)}'),
      pw.Text('Other: ₹${other.toStringAsFixed(2)}'),
      pw.Text('Total Service Charges: ₹${total.toStringAsFixed(2)}',style:pw.TextStyle(fontWeight:pw.FontWeight.bold)),
      pw.SizedBox(height:20),
      pw.Text('Customer Approval: ${report['customer_otp_verified']==true?'OTP Verified':'Not Verified'}'),
      pw.SizedBox(height:30),
      pw.Text('Station Road, Hotel Rajdoot, Ichalkaranji'),
      pw.Text('7350060071'),
    ])));
    await Printing.layoutPdf(onLayout:(_)=>doc.save());
  }
  @override Widget build(BuildContext context){
    final total=(num.tryParse(report['labour_amount']?.toString()??'')??0)+(num.tryParse(report['other_amount']?.toString()??'')??0);
    return Scaffold(appBar:AppBar(title:const Text('Service Report')),body:ListView(padding:const EdgeInsets.all(18),children:[
      Card(child:Padding(padding:const EdgeInsets.all(18),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
        Text((job['ticket_no']??job['complaint_no']??'Report').toString(),style:const TextStyle(fontSize:24,fontWeight:FontWeight.w900)),
        const SizedBox(height:10),
        Text('Customer: ${job['customer_name']??'-'}'),
        Text('Completed: ${job['completed_at']??'-'}'),
        const Divider(height:24),
        Text('Diagnosis: ${report['diagnosis']??'-'}'),
        const SizedBox(height:8),
        Text('Work Done: ${report['work_summary']??'-'}'),
        const SizedBox(height:8),
        Text('Parts Used: ${report['parts_used']??'-'}'),
        const Divider(height:24),
        Text('Labour: ₹${(num.tryParse(report['labour_amount']?.toString()??'')??0).toStringAsFixed(2)}'),
        Text('Other: ₹${(num.tryParse(report['other_amount']?.toString()??'')??0).toStringAsFixed(2)}'),
        const SizedBox(height:6),
        Text('Total: ₹${total.toStringAsFixed(2)}',style:const TextStyle(fontSize:20,fontWeight:FontWeight.w900)),
      ]))),
      const SizedBox(height:12),
      SizedBox(height:52,child:FilledButton.icon(onPressed:()=>exportPdf(context),icon:const Icon(Icons.picture_as_pdf),label:const Text('VIEW / SHARE PDF REPORT'))),
    ]));
  }
}

class TechnicianNotificationsPage extends StatefulWidget {
  final PushNotificationService service;
  const TechnicianNotificationsPage({super.key, required this.service});
  @override State<TechnicianNotificationsPage> createState()=>_TechnicianNotificationsPageState();
}
class _TechnicianNotificationsPageState extends State<TechnicianNotificationsPage>{
  List<Map<String,dynamic>> items=[]; bool loading=true; Timer? _timer;
  @override void initState(){super.initState(); load(); _timer=Timer.periodic(const Duration(seconds:10), (_) => load());}
  @override void dispose(){_timer?.cancel(); super.dispose();}
  Future<void> load()async{
    final user=FirebaseAuth.instance.currentUser;
    if(user==null){if(mounted)setState(()=>loading=false);return;}
    try{
      items=await CloudflareApiProvider.instance.notifications();
    }catch(_){}
    if(mounted)setState(()=>loading=false);
  }
  Future<void> markRead(String id)async{try{await CloudflareApiProvider.instance.markNotificationRead(id); await load();}catch(_){}}
  @override Widget build(BuildContext context)=>Scaffold(
    appBar:AppBar(title:const Text('Notifications'),actions:[IconButton(onPressed:load,icon:const Icon(Icons.refresh))]),
    body:loading?const Center(child:CircularProgressIndicator()):RefreshIndicator(onRefresh:load,child:ListView(padding:const EdgeInsets.all(12),children:[
      if(items.isEmpty)const Card(child:Padding(padding:EdgeInsets.all(28),child:Center(child:Text('No notifications yet.')))),
      ...items.map((n){final unread=n['read_at']==null;return Card(child:ListTile(
        leading:CircleAvatar(child:Icon(unread?Icons.notifications_active_outlined:Icons.notifications_none_outlined)),
        title:Text((n['title']??'Unique Market').toString(),style:TextStyle(fontWeight:unread?FontWeight.w900:FontWeight.w600)),
        subtitle:Text((n['message']??'').toString()+'\n'+(n['created_at']??'').toString(),maxLines:3),
        onTap:()=>markRead(n['id'].toString()),
      ));})
    ])),
  );
}

class TechnicianSchedulePage extends StatefulWidget {
  final TechnicianService service;
  const TechnicianSchedulePage({super.key,required this.service});
  @override State<TechnicianSchedulePage> createState()=>_TechnicianSchedulePageState();
}
class _TechnicianSchedulePageState extends State<TechnicianSchedulePage>{
  List<Map<String,dynamic>> jobs=[]; bool loading=true; Timer? _timer;
  @override void initState(){super.initState();load();_timer=Timer.periodic(const Duration(seconds:10),(_)=>load());}
  @override void dispose(){_timer?.cancel();super.dispose();}
  Future<void>load()async{
    try{
      final all=await widget.service.jobs();
      all.sort((a,b){
        final ad=DateTime.tryParse(a['scheduled_visit_at']?.toString()??'')??DateTime(2099);
        final bd=DateTime.tryParse(b['scheduled_visit_at']?.toString()??'')??DateTime(2099);
        return ad.compareTo(bd);
      });
      if(mounted)setState(()=>{jobs=all,loading=false});
    }catch(_){if(mounted)setState(()=>loading=false);}
  }
  DateTime? _date(Map<String,dynamic> j)=>DateTime.tryParse(j['scheduled_visit_at']?.toString()??j['scheduled_visit_date']?.toString()??'');
  bool _isToday(Map<String,dynamic> j){
    final d=_date(j); if(d==null)return false;
    final n=DateTime.now(),x=d.toLocal();
    return x.year==n.year&&x.month==n.month&&x.day==n.day;
  }
  List<Map<String,dynamic>> _upcoming(){
    final now=DateTime.now();
    return jobs.where((j){final d=_date(j);return d!=null&&d.toLocal().isAfter(now)&&!_isToday(j)&&j['status']!='Completed';}).toList();
  }
  Widget _section(String title,List<Map<String,dynamic>> list){
    if(list.isEmpty)return const SizedBox.shrink();
    return Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Padding(padding:const EdgeInsets.only(top:10,bottom:8),child:Text(title,style:const TextStyle(fontSize:19,fontWeight:FontWeight.w800))),
      ...list.map((j)=>_jobCard(j)),
    ]);
  }
  Widget _jobCard(Map<String,dynamic> j){
    final d=_date(j),when=d==null?'Schedule not set':d.toLocal().toString(),status=(j['status']??'New').toString(),urgent=_isToday(j)&&status!='Completed';
    return Card(child:ListTile(
      leading:CircleAvatar(child:Icon(urgent?Icons.today:Icons.event_outlined)),
      title:Text((j['ticket_no']??j['complaint_no']??'Job').toString(),style:const TextStyle(fontWeight:FontWeight.w800)),
      subtitle:Text('${j['customer_name']??'Customer'}\\n$when\\n${j['address']??j['location_text']??'Address not available'}',maxLines:3,overflow:TextOverflow.ellipsis),
      trailing:Column(mainAxisAlignment:MainAxisAlignment.center,crossAxisAlignment:CrossAxisAlignment.end,children:[
        Chip(label:Text(status)),if(urgent)const Text('TODAY',style:TextStyle(fontSize:10,fontWeight:FontWeight.w900)),
      ]),
      onTap:()=>Navigator.push(context,MaterialPageRoute(builder:(_)=>TechnicianJobDetailsPage(job:j))),
    ));
  }
  @override Widget build(BuildContext context)=>Scaffold(
    appBar:AppBar(title:const Text('Schedule'),actions:[IconButton(onPressed:load,icon:const Icon(Icons.refresh))]),
    body:loading?const Center(child:CircularProgressIndicator()):RefreshIndicator(onRefresh:load,child:ListView(padding:const EdgeInsets.all(14),children:[
      Card(child:Padding(padding:const EdgeInsets.all(16),child:Row(children:[
        const Icon(Icons.schedule_outlined,size:30),const SizedBox(width:12),
        Expanded(child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[const Text('Visit Schedule',style:TextStyle(fontSize:18,fontWeight:FontWeight.w800)),Text('${jobs.where((j)=>j['status']!='Completed').length} active job(s)')])),
        Text('${jobs.where(_isToday).length}',style:const TextStyle(fontSize:28,fontWeight:FontWeight.w900)),
      ]))),
      _section('Today',jobs.where((j)=>_isToday(j)&&j['status']!='Completed').toList()),
      _section('Upcoming',_upcoming()),
      _section('Other / Unscheduled',jobs.where((j)=>_date(j)==null&&j['status']!='Completed').toList()),
      if(jobs.where((j)=>j['status']!='Completed').isEmpty)const Card(child:Padding(padding:EdgeInsets.all(24),child:Center(child:Text('No active scheduled visits.')))),
    ])),
  );
}

class TechnicianProfilePage extends StatelessWidget{
  final Map<String,dynamic>? technician;
  final Future<void> Function() onLogout;
  const TechnicianProfilePage({super.key,required this.technician,required this.onLogout});
  @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Technician Profile')),body:ListView(padding:const EdgeInsets.all(18),children:[
    Card(child:Padding(padding:const EdgeInsets.all(20),child:Column(children:[
      const CircleAvatar(radius:42,child:Icon(Icons.engineering_outlined,size:42)),
      const SizedBox(height:12),
      Text((technician?['name']??'Technician').toString(),style:const TextStyle(fontSize:24,fontWeight:FontWeight.w900)),
      Text('Technician ID: '+(technician?['id']??'-').toString(),style:const TextStyle(color:Colors.black54)),
      const SizedBox(height:16),
      ListTile(leading:const Icon(Icons.phone_outlined),title:Text((technician?['mobile']??'-').toString())),
      ListTile(leading:const Icon(Icons.verified_user_outlined),title:Text('Status: '+(technician?['status']??'Active').toString())),
    ]))),
    const SizedBox(height:12),
    Card(child:Column(children:[
      ListTile(leading:const Icon(Icons.business_outlined),title:const Text('UNIQUE MARKET'),subtitle:const Text('CCTV | IT Security | Service & AMC')),
      const ListTile(leading:Icon(Icons.location_on_outlined),title:Text('Station Road, Hotel Rajdoot, Ichalkaranji')),
      const ListTile(leading:Icon(Icons.phone),title:Text('7350060071')),
    ])),
    const SizedBox(height:12),
    OutlinedButton.icon(onPressed:()=>onLogout(),icon:const Icon(Icons.logout),label:const Text('LOGOUT')),
  ]));
}

class JobCard extends StatelessWidget {
  final Map<String,dynamic> job;
  final VoidCallback onChanged;
  const JobCard({super.key, required this.job, required this.onChanged});
  @override
  Widget build(BuildContext context) {
    final status = job['status']?.toString() ?? 'New';
    return Card(margin: const EdgeInsets.only(bottom: 10), child: ListTile(
      leading: const CircleAvatar(child: Icon(Icons.home_repair_service_outlined)),
      title: Text((job['ticket_no'] ?? job['complaint_no'] ?? 'Job').toString(), style: const TextStyle(fontWeight: FontWeight.w800)),
      subtitle: Text((job['customer_name'] ?? 'Customer').toString() + '\n' + (job['service_type'] ?? job['category'] ?? 'Service').toString(), maxLines: 2, overflow: TextOverflow.ellipsis),
      isThreeLine: true, trailing: Chip(label: Text(status)),
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => TechnicianJobDetailsPage(job: job))).then((_) => onChanged()),
    ));
  }
}

class TechnicianJobDetailsPage extends StatefulWidget {
  final Map<String,dynamic> job;
  const TechnicianJobDetailsPage({super.key, required this.job});
  @override State<TechnicianJobDetailsPage> createState() => _TechnicianJobDetailsPageState();
}

class _TechnicianJobDetailsPageState extends State<TechnicianJobDetailsPage> {
  final service = TechnicianService();
  final picker = ImagePicker();
  final diagnosis = TextEditingController();
  final work = TextEditingController();
  final parts = TextEditingController();
  final otp = TextEditingController();
  final labour = TextEditingController(text: '0');
  final other = TextEditingController(text: '0');
  bool busy = false;
  double? distanceMeters;
  Map<String,dynamic>? report;

  @override
  void initState() {
    super.initState();
    _loadReport();
  }

  Future<void> _loadReport() async {
    try {
      report = await service.activeReport(widget.job['id'].toString());
      if (mounted) setState(() {});
    } catch (_) {}
  }

  Future<void> openNavigation() async {
    final lat = widget.job['latitude']?.toString();
    final lon = widget.job['longitude']?.toString();
    final address = widget.job['address']?.toString() ?? widget.job['location_text']?.toString() ?? '';
    final uri = (lat != null && lon != null && lat.isNotEmpty && lon.isNotEmpty)
        ? Uri.parse('https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lon)
        : Uri.parse('https://www.google.com/maps/search/?api=1&query=' + Uri.encodeComponent(address));
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Could not open Maps.')));
  }

  Future<void> verifyReached() async {
    setState(() => busy = true);
    try {
      final d = await service.verifyCustomerLocation(widget.job);
      if (mounted) setState(() => distanceMeters = d);
      await action('Reached');
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> action(String status) async {
    setState(() => busy = true);
    try {
      final id = widget.job['id'].toString();
      if (status == 'Assigned') await service.acceptJob(id);
      else if (status == 'On The Way') await service.updateStatus(id, status);
      else if (status == 'Reached') await service.updateStatus(id, status);
      else if (status == 'In Service') {
        report = await service.startVisit(id, diagnosis: diagnosis.text.trim().isEmpty ? null : diagnosis.text.trim());
      }
      if (mounted) { ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Status updated: ' + status))); if (status != 'In Service') Navigator.pop(context); else setState(() {}); }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> capturePhoto(String kind) async {
    if (report == null) { ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Start service first.'))); return; }
    setState(() => busy = true);
    try {
      final image = await picker.pickImage(source: ImageSource.camera, imageQuality: 82, maxWidth: 1600);
      if (image == null) return;
      final bytes = await image.readAsBytes();
      final path = await service.uploadServiceFile(widget.job['id'].toString(), kind, bytes);
      if (kind == 'before') await service.saveBeforePhoto(report!['id'].toString(), path);
      else await service.saveAfterPhoto(report!['id'].toString(), path);
      await _loadReport();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(kind == 'before' ? 'Before photo saved.' : 'After photo saved.')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> verifyOtp() async {
    if (report == null) return;
    setState(() => busy = true);
    try {
      await service.verifyCustomerOtp(report!['id'].toString(), otp.text);
      await _loadReport();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Customer OTP verified.')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> captureSignature() async {
    if (report == null) return;
    final bytes = await showDialog<Uint8List>(context: context, builder: (_) => const SignatureDialog());
    if (bytes == null) return;
    setState(() => busy = true);
    try {
      final path = await service.uploadServiceFile(widget.job['id'].toString(), 'signature', bytes, extension: 'png');
      await service.saveSignature(report!['id'].toString(), path);
      await _loadReport();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Customer signature saved.')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> complete() async {
    setState(() => busy = true);
    try {
      await service.completeVisit(widget.job['id'].toString(),
        workDone: work.text.trim().isEmpty ? null : work.text.trim(),
        partsUsed: parts.text.trim().isEmpty ? null : parts.text.trim(),
        labourAmount: double.tryParse(labour.text.trim()) ?? 0,
        otherAmount: double.tryParse(other.text.trim()) ?? 0,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Service completed successfully.')));
        Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally { if (mounted) setState(() => busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    final j = widget.job; final status = j['status']?.toString() ?? 'New';
    final before = (report?['before_photo_url']?.toString() ?? '').isNotEmpty;
    final after = (report?['after_photo_url']?.toString() ?? '').isNotEmpty;
    final signed = (report?['customer_signature']?.toString() ?? '').isNotEmpty;
    final otpOk = report?['customer_otp_verified'] == true;
    return Scaffold(
      appBar: AppBar(title: const Text('Job Details')),
      body: ListView(padding: const EdgeInsets.all(18), children: [
        Card(child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text((j['ticket_no'] ?? j['complaint_no'] ?? 'Job').toString(), style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900)),
          const SizedBox(height: 10),
          _row('Customer', j['customer_name']), _row('Mobile', j['customer_phone']), _row('Service', j['service_type']), _row('Problem', j['category']), _row('Address', j['address'] ?? j['location_text']), _row('Visit', j['scheduled_visit_at'] ?? j['scheduled_visit_date']),
        ]))),
        const SizedBox(height: 12),
        if (distanceMeters != null) Card(child: ListTile(leading: const Icon(Icons.gps_fixed), title: const Text('GPS Verified'), subtitle: Text(distanceMeters!.toStringAsFixed(0) + ' m from customer location'))),
        if (status == 'New') _button('ACCEPT JOB', Icons.check, 'Assigned')
        else if (status == 'Assigned' || status == 'Scheduled') _button("I'M ON THE WAY", Icons.navigation_outlined, 'On The Way')
        else if (status == 'On The Way') ...[
          OutlinedButton.icon(onPressed: busy ? null : openNavigation, icon: const Icon(Icons.map_outlined), label: const Text('NAVIGATE TO CUSTOMER')),
          const SizedBox(height: 10), _button('VERIFY LOCATION & REACH', Icons.location_on_outlined, 'Reached')
        ] else if (status == 'Reached') ...[
          TextField(controller: diagnosis, maxLines: 3, decoration: const InputDecoration(labelText: 'Diagnosis', border: OutlineInputBorder())),
          const SizedBox(height: 12), _button('START SERVICE', Icons.play_arrow_outlined, 'In Service')
        ] else if (status == 'In Service') ...[
          _checkCard('Before Service Photo', before, () => capturePhoto('before')),
          _checkCard('After Service Photo', after, () => capturePhoto('after')),
          Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Work & Charges', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            TextField(controller: work, maxLines: 3, decoration: const InputDecoration(labelText: 'Work Done', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            TextField(controller: parts, maxLines: 2, decoration: const InputDecoration(labelText: 'Parts Used', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: TextField(controller: labour, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Labour ₹', border: OutlineInputBorder()))),
              const SizedBox(width: 10),
              Expanded(child: TextField(controller: other, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Other ₹', border: OutlineInputBorder()))),
            ]),
          ]))),
          SizedBox(height: 50, child: OutlinedButton.icon(
            onPressed: busy ? null : () async {
              final saved = await Navigator.push<bool>(context, MaterialPageRoute(
                builder: (_) => TechnicianPaymentEntryPage(service: service, complaintId: j['id'].toString(), ticketNo: (j['ticket_no'] ?? j['complaint_no'] ?? '').toString()),
              ));
              if (saved == true && mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Payment recorded. Check its pending status in Payments.')));
            },
            icon: const Icon(Icons.add_card_outlined),
            label: const Text('RECORD CUSTOMER PAYMENT'),
          )),
          const SizedBox(height: 10),
          Card(child: ListTile(leading: Icon(otpOk ? Icons.verified : Icons.pin_outlined), title: Text(otpOk ? 'Customer OTP Verified' : 'Customer OTP Verification'), subtitle: Text(otpOk ? 'Customer approved service completion.' : 'Ask the customer for the OTP shown in their Customer App.'), trailing: otpOk ? const Icon(Icons.check_circle) : null)),
          if (!otpOk) Row(children: [
            Expanded(child: TextField(controller: otp, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: 'Customer OTP', border: OutlineInputBorder()))),
            const SizedBox(width: 8), FilledButton(onPressed: busy ? null : verifyOtp, child: const Text('VERIFY')),
          ]),
          _checkCard('Customer Digital Signature', signed, captureSignature),
          const SizedBox(height: 8),
          SizedBox(height: 54, child: FilledButton.icon(onPressed: busy ? null : complete, icon: const Icon(Icons.check_circle_outline), label: const Text('COMPLETE SERVICE'))),
        ] else const Card(child: Padding(padding: EdgeInsets.all(18), child: Text('This job is completed.'))),
        const SizedBox(height: 20),
        const Center(child: Text('UNIQUE MARKET • 7350060071', style: TextStyle(color: Colors.black45))),
      ]),
    );
  }

  Widget _checkCard(String title, bool done, VoidCallback action) => Card(child: ListTile(
    leading: Icon(done ? Icons.check_circle : Icons.camera_alt_outlined, color: done ? Colors.green : null),
    title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
    subtitle: Text(done ? 'Saved' : 'Required before completion'),
    trailing: done ? const Icon(Icons.verified) : FilledButton(onPressed: busy ? null : action, child: const Text('ADD')),
  ));

  Widget _button(String label, IconData icon, String status) => SizedBox(height: 54, child: FilledButton.icon(onPressed: busy ? null : (status == 'Reached' ? verifyReached : () => action(status)), icon: Icon(icon), label: Text(label)));
  Widget _row(String label, dynamic value) => Padding(padding: const EdgeInsets.only(bottom: 10), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [SizedBox(width: 95, child: Text(label, style: const TextStyle(color: Colors.black54))), Expanded(child: Text(value?.toString() ?? '-', style: const TextStyle(fontWeight: FontWeight.w600)))]));
}

class SignatureDialog extends StatefulWidget {
  const SignatureDialog({super.key});
  @override State<SignatureDialog> createState() => _SignatureDialogState();
}
class _SignatureDialogState extends State<SignatureDialog> {
  final points = <Offset?>[];
  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Customer Digital Signature'),
    content: SizedBox(width: 420, height: 230, child: DecoratedBox(
      decoration: BoxDecoration(border: Border.all(color: Colors.black26), borderRadius: BorderRadius.circular(12)),
      child: GestureDetector(
        onPanStart: (d) => setState(() => points.add(d.localPosition)),
        onPanUpdate: (d) => setState(() => points.add(d.localPosition)),
        onPanEnd: (_) => setState(() => points.add(null)),
        child: CustomPaint(painter: SignaturePainter(points), child: const SizedBox.expand()),
      ),
    )),
    actions: [
      TextButton(onPressed: () => setState(points.clear), child: const Text('CLEAR')),
      FilledButton(onPressed: points.whereType<Offset>().isEmpty ? null : () async {
        final data = await _renderSignature();
        if (context.mounted) Navigator.pop(context, data);
      }, child: const Text('SAVE SIGNATURE')),
    ],
  );
  Future<Uint8List> _renderSignature() async {
    const size = Size(900, 500);
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawRect(Offset.zero & size, Paint()..color = Colors.white);
    final paint = Paint()..color = Colors.black..strokeWidth = 5..strokeCap = StrokeCap.round..style = PaintingStyle.stroke;
    Offset? previous;
    for (final p in points) {
      if (p == null) { previous = null; continue; }
      final scaled = Offset(p.dx * 900 / 420, p.dy * 500 / 230);
      if (previous != null) canvas.drawLine(previous!, scaled, paint);
      previous = scaled;
    }
    final image = await recorder.endRecording().toImage(900, 500);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    return bytes!.buffer.asUint8List();
  }
}
class SignaturePainter extends CustomPainter {
  final List<Offset?> points;
  SignaturePainter(this.points);
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = Colors.black..strokeWidth = 3..strokeCap = StrokeCap.round..style = PaintingStyle.stroke;
    Offset? previous;
    for (final p in points) {
      if (p == null) { previous = null; continue; }
      if (previous != null) canvas.drawLine(previous!, p, paint);
      previous = p;
    }
  }
  @override bool shouldRepaint(covariant SignaturePainter oldDelegate) => oldDelegate.points != points;
}
