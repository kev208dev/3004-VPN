import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/vpn_models.dart';
import '../services/api_service.dart';
import 'visual_widgets.dart';

class AdminTabView extends StatefulWidget {
  final ApiService api;
  final UserProfile currentUser;
  const AdminTabView({super.key, required this.api, required this.currentUser});

  @override
  State<AdminTabView> createState() => _AdminTabViewState();
}

class _AdminTabViewState extends State<AdminTabView> {
  final TextEditingController _memoCtrl = TextEditingController();

  bool _loading = true;
  bool _issuingInvite = false;
  bool _restartingTunnel = false;
  int? _busyUserId;
  int? _busyDeviceId;

  List<dynamic> _users = [];
  List<dynamic> _invites = [];
  List<dynamic> _nodes = [];
  List<dynamic> _devices = [];
  String? _tunnelUrl;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _memoCtrl.dispose();
    super.dispose();
  }

  void _showSnack(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _refresh({bool manual = false}) async {
    if (mounted) setState(() => _loading = true);
    try {
      final ov = await widget.api.getAdminOverview();
      if (mounted) {
        final tunnel = ov['onboarding_tunnel'];
        setState(() {
          _users = ov['users'] as List<dynamic>? ?? [];
          _invites = ov['invites'] as List<dynamic>? ?? [];
          _nodes = ov['nodes'] as List<dynamic>? ?? [];
          _devices = ov['devices'] as List<dynamic>? ?? [];
          _tunnelUrl = tunnel is Map ? tunnel['url'] as String? : null;
        });
        if (manual) _showSnack('관리 콘솔 정보를 갱신했습니다.');
      }
    } catch (e) {
      _showSnack(e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _issueInvite() async {
    if (_issuingInvite) return;
    setState(() => _issuingInvite = true);
    try {
      final memo = _memoCtrl.text.trim();
      final res = await widget.api.createInvite(memo: memo, maxUses: 1);
      final code = res['code'] as String;
      await Clipboard.setData(ClipboardData(text: code));
      _memoCtrl.clear();
      _showSnack('초대코드 발급 및 복사됨: $code');
      await _refresh();
    } catch (e) {
      _showSnack(e.toString());
    } finally {
      if (mounted) setState(() => _issuingInvite = false);
    }
  }

  Future<void> _restartTunnel() async {
    if (_restartingTunnel) return;
    setState(() => _restartingTunnel = true);
    try {
      final res = await widget.api.restartOnboardingTunnel();
      final url = res['url'] as String?;
      if (url != null && url.isNotEmpty) {
        await Clipboard.setData(ClipboardData(text: url));
        _showSnack('외부 접속 주소 활성화 및 복사됨: $url');
      } else {
        _showSnack('외부 접속 주소를 가져오지 못했습니다.');
      }
      await _refresh();
    } catch (e) {
      _showSnack(e.toString());
    } finally {
      if (mounted) setState(() => _restartingTunnel = false);
    }
  }

  Future<void> _showAddNodeDialog() async {
    final idCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final regionCtrl = TextEditingController(text: 'JP');
    final endpointCtrl = TextEditingController();
    final subnetCtrl = TextEditingController(text: '10.78.0.0/24');
    final serverIpCtrl = TextEditingController(text: '10.78.0.1');
    final agentUrlCtrl = TextEditingController();
    final agentSecretCtrl = TextEditingController();
    bool saving = false;
    String? errMsg;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          backgroundColor: kBgSurface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: const BorderSide(color: kBorderStrong),
          ),
          title: const Text('원격 게이트웨이 노드 등록', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
          content: SizedBox(
            width: 380,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _dialogInput('노드 ID', idCtrl, hint: '예: jp-tokyo-1'),
                  const SizedBox(height: 10),
                  _dialogInput('표시 이름', nameCtrl, hint: '예: 일본 · 도쿄'),
                  const SizedBox(height: 10),
                  _dialogInput('리전 코드', regionCtrl, hint: 'JP / US / SG'),
                  const SizedBox(height: 10),
                  _dialogInput('WireGuard Endpoint', endpointCtrl, hint: '1.2.3.4:51820'),
                  const SizedBox(height: 10),
                  _dialogInput('서브넷 / 서버 IP', subnetCtrl, hint: '10.78.0.0/24'),
                  const SizedBox(height: 10),
                  _dialogInput('에이전트 URL', agentUrlCtrl, hint: 'https://1.2.3.4:8000#sha256=...'),
                  const SizedBox(height: 10),
                  _dialogInput('에이전트 시크릿', agentSecretCtrl, obscure: true),
                  if (errMsg != null) ...[
                    const SizedBox(height: 10),
                    Text(errMsg!, style: const TextStyle(fontSize: 12, color: Color(0xFFFCA5A5))),
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.of(ctx).pop(),
              child: const Text('취소'),
            ),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      setDialogState(() {
                        saving = true;
                        errMsg = null;
                      });
                      try {
                        await widget.api.createRemoteNode({
                          'id': idCtrl.text.trim(),
                          'name': nameCtrl.text.trim(),
                          'region': regionCtrl.text.trim().toUpperCase(),
                          'country_flag': regionCtrl.text.trim().toUpperCase(),
                          'endpoint': endpointCtrl.text.trim(),
                          'subnet': subnetCtrl.text.trim(),
                          'server_ip': serverIpCtrl.text.trim(),
                          'agent_url': agentUrlCtrl.text.trim(),
                          'agent_secret': agentSecretCtrl.text.trim(),
                        });
                        if (ctx.mounted) Navigator.of(ctx).pop();
                        _showSnack('원격 노드가 등록되었습니다.');
                        await _refresh();
                      } catch (e) {
                        setDialogState(() {
                          saving = false;
                          errMsg = e.toString();
                        });
                      }
                    },
              style: FilledButton.styleFrom(backgroundColor: kTextPrimary, foregroundColor: kBgCanvas),
              child: Text(saving ? '등록 중...' : '노드 등록'),
            ),
          ],
        ),
      ),
    );
    idCtrl.dispose();
    nameCtrl.dispose();
    regionCtrl.dispose();
    endpointCtrl.dispose();
    subnetCtrl.dispose();
    serverIpCtrl.dispose();
    agentUrlCtrl.dispose();
    agentSecretCtrl.dispose();
  }

  Widget _dialogInput(String label, TextEditingController ctrl, {String? hint, bool obscure = false}) {
    return TextField(
      controller: ctrl,
      obscureText: obscure,
      style: kMonoStyle.copyWith(fontSize: 12.5),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        isDense: true,
        filled: true,
        fillColor: kBgCanvas,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _users.isEmpty && _devices.isEmpty) {
      return const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)));
    }
    return RefreshIndicator(
      onRefresh: () => _refresh(manual: true),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 820),
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              // Top 3 Summary Metric Cards matching Desktop Admin Console
              Row(
                children: [
                  Expanded(child: _summaryMetric('등록 계정', '${_users.length}')),
                  const SizedBox(width: 10),
                  Expanded(child: _summaryMetric('할당된 기기', '${_devices.length}')),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _summaryMetric(
                      '게이트웨이 노드',
                      '${_nodes.length}',
                      trailing: OutlinedButton(
                        onPressed: _showAddNodeDialog,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: kTextPrimary,
                          side: const BorderSide(color: kBorderSubtle),
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(7)),
                        ),
                        child: const Text('+ 노드', style: TextStyle(fontSize: 11)),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // 1. Admin Role Assignment
              _panelCard(
                title: '관리자 권한 지정',
                subtitle: '관리 콘솔은 아래에서 Administrator로 지정된 계정에만 표시됩니다.',
                child: Column(
                  children: _users.map((raw) {
                    final u = raw as Map<String, dynamic>;
                    final uid = (u['id'] as num).toInt();
                    final uname = (u['username'] ?? '').toString();
                    final role = (u['role'] ?? 'member').toString();
                    final isAdmin = role == 'admin';
                    final isSelf = uid == widget.currentUser.id;
                    return Container(
                      padding: const EdgeInsets.symmetric(vertical: 9),
                      decoration: const BoxDecoration(
                        border: Border(top: BorderSide(color: kBorderSubtle)),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    uname,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                                  ),
                                ),
                                if (isSelf) ...[
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                    decoration: BoxDecoration(
                                      color: kAccentGreen.withValues(alpha: 0.14),
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: const Text('본인', style: TextStyle(fontSize: 10, color: Color(0xFF4ADE80))),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          OsBadge(
                            label: isAdmin ? 'Administrator' : 'Member',
                            group: isAdmin ? 'macos' : 'mobile',
                          ),
                          const SizedBox(width: 8),
                          OutlinedButton(
                            onPressed: (isSelf || _busyUserId == uid)
                                ? null
                                : () async {
                                    final nextRole = isAdmin ? 'member' : 'admin';
                                    setState(() => _busyUserId = uid);
                                    try {
                                      await widget.api.updateUserRole(uid, nextRole);
                                      await _refresh();
                                      _showSnack(
                                        '$uname 권한을 ${nextRole == 'admin' ? '관리자' : '일반 사용자'}로 변경했습니다.',
                                      );
                                    } catch (e) {
                                      _showSnack(e.toString());
                                    } finally {
                                      if (mounted) setState(() => _busyUserId = null);
                                    }
                                  },
                            style: OutlinedButton.styleFrom(
                              foregroundColor: kTextPrimary,
                              side: const BorderSide(color: kBorderSubtle),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              minimumSize: Size.zero,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(7)),
                            ),
                            child: Text(
                              isSelf
                                  ? '유지'
                                  : _busyUserId == uid
                                      ? '...'
                                      : (isAdmin ? '일반 전환' : '관리자 지정'),
                              style: const TextStyle(fontSize: 11.5),
                            ),
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ),
              const SizedBox(height: 14),

              // 2. Invite Codes & External Onboarding Tunnel URL
              _panelCard(
                title: '초대코드 발행',
                subtitle: '신규 기기 첫 가입 시 외부 접속 주소와 초대코드를 함께 전달하세요.',
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // External onboarding tunnel box
                    Container(
                      padding: const EdgeInsets.all(12),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: const Color(0x0AFFFFFF),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: kBorderSubtle),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              StatusDot(online: _tunnelUrl != null && _tunnelUrl!.isNotEmpty),
                              const SizedBox(width: 7),
                              const Text(
                                '신규 기기용 외부 접속 주소',
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                              ),
                            ],
                          ),
                          const SizedBox(height: 5),
                          SelectableText(
                            _tunnelUrl ?? '꺼져 있음 — 새 기기 초대 시 [외부 주소 열기]를 눌러 주세요',
                            style: kMonoStyle.copyWith(
                              fontSize: 11.5,
                              color: _tunnelUrl != null ? const Color(0xFF86EFAC) : kTextMuted,
                            ),
                          ),
                          const SizedBox(height: 9),
                          Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            children: [
                              if (_tunnelUrl != null && _tunnelUrl!.isNotEmpty)
                                OutlinedButton.icon(
                                  onPressed: () async {
                                    await Clipboard.setData(ClipboardData(text: _tunnelUrl!));
                                    _showSnack('외부 접속 주소 복사됨: $_tunnelUrl');
                                  },
                                  icon: const Icon(Icons.copy_rounded, size: 13),
                                  label: const Text('주소 복사', style: TextStyle(fontSize: 11.5)),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: kTextPrimary,
                                    side: const BorderSide(color: kBorderSubtle),
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                    minimumSize: Size.zero,
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(7)),
                                  ),
                                ),
                              OutlinedButton.icon(
                                onPressed: _restartingTunnel ? null : _restartTunnel,
                                icon: const Icon(Icons.refresh_rounded, size: 13),
                                label: Text(
                                  _restartingTunnel
                                      ? '여는 중...'
                                      : (_tunnelUrl != null ? '새 주소 발급' : '외부 주소 열기'),
                                  style: const TextStyle(fontSize: 11.5),
                                ),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: kTextPrimary,
                                  side: const BorderSide(color: kBorderSubtle),
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                  minimumSize: Size.zero,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(7)),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),

                    // Invite memo + create button
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _memoCtrl,
                            style: const TextStyle(fontSize: 13),
                            decoration: InputDecoration(
                              hintText: '용도 메모 (예: 갤럭시 탭)',
                              isDense: true,
                              filled: true,
                              fillColor: kBgCanvas,
                              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(color: kBorderSubtle),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(color: kBorderStrong),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton(
                          onPressed: _issuingInvite ? null : _issueInvite,
                          style: FilledButton.styleFrom(
                            backgroundColor: kTextPrimary,
                            foregroundColor: kBgCanvas,
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          child: Text(
                            _issuingInvite ? '발급 중...' : '발급 및 복사',
                            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    ..._invites.take(8).map((raw) {
                      final inv = raw as Map<String, dynamic>;
                      final code = (inv['code'] ?? '').toString();
                      final memo = (inv['memo'] ?? '').toString();
                      final used = (inv['used_count'] as num? ?? 0).toInt();
                      final maxUses = (inv['max_uses'] as num? ?? 1).toInt();
                      return Container(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        decoration: const BoxDecoration(
                          border: Border(top: BorderSide(color: kBorderSubtle)),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(code, style: kMonoStyle.copyWith(fontWeight: FontWeight.w600, fontSize: 12.5)),
                                  Text(
                                    '${memo.isNotEmpty ? '$memo · ' : ''}사용 $used/$maxUses',
                                    style: kMonoStyle.copyWith(fontSize: 11, color: kTextMuted),
                                  ),
                                ],
                              ),
                            ),
                            IconButton(
                              icon: const Icon(Icons.copy_rounded, size: 16, color: kTextSecondary),
                              onPressed: () async {
                                await Clipboard.setData(ClipboardData(text: code));
                                _showSnack('초대코드 복사됨: $code');
                              },
                            ),
                          ],
                        ),
                      );
                    }),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 3. Client Sessions Management
              _panelCard(
                title: '클라이언트 세션 관리',
                subtitle: '전체 사용자의 등록 기기 상태와 실시간 전송량을 제어합니다.',
                trailing: TextButton.icon(
                  onPressed: _loading ? null : () => _refresh(manual: true),
                  icon: const Icon(Icons.refresh_rounded, size: 15),
                  label: const Text('새로고침', style: TextStyle(fontSize: 12)),
                ),
                child: Column(
                  children: _devices.map((raw) {
                    final d = raw as Map<String, dynamic>;
                    final id = (d['id'] as num).toInt();
                    final enabled = d['enabled'] as bool? ?? true;
                    final online = d['online'] == true;
                    final rx = (d['rx_bytes'] as num? ?? 0).toInt();
                    final tx = (d['tx_bytes'] as num? ?? 0).toInt();
                    final busy = _busyDeviceId == id;
                    return Container(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      decoration: const BoxDecoration(
                        border: Border(top: BorderSide(color: kBorderSubtle)),
                      ),
                      child: Row(
                        children: [
                          StatusDot(online: enabled && online),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${d['username']} · ${d['device_name']}',
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '${d['assigned_ip']} · ${!enabled ? '차단됨' : (online ? '온라인' : '오프라인')} · ↓${formatBytesText(rx)} ↑${formatBytesText(tx)}',
                                  style: kMonoStyle.copyWith(fontSize: 11, color: kTextMuted),
                                ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: busy
                                ? null
                                : () async {
                                    setState(() => _busyDeviceId = id);
                                    try {
                                      await widget.api.toggleDevice(id);
                                      await _refresh();
                                    } catch (e) {
                                      _showSnack(e.toString());
                                    } finally {
                                      if (mounted) setState(() => _busyDeviceId = null);
                                    }
                                  },
                            child: Text(
                              busy ? '...' : (enabled ? '차단' : '해제'),
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.delete_outline_rounded, size: 18, color: Colors.redAccent),
                            onPressed: busy
                                ? null
                                : () async {
                                    setState(() => _busyDeviceId = id);
                                    try {
                                      await widget.api.deleteDevice(id);
                                      await _refresh();
                                      _showSnack('기기를 삭제했습니다.');
                                    } catch (e) {
                                      _showSnack(e.toString());
                                    } finally {
                                      if (mounted) setState(() => _busyDeviceId = null);
                                    }
                                  },
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _summaryMetric(String label, String value, {Widget? trailing}) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: kBgSurface,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: kBorderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 11.5, color: kTextMuted)),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(value, style: kMonoStyle.copyWith(fontSize: 18, fontWeight: FontWeight.w700)),
              ?trailing,
            ],
          ),
        ],
      ),
    );
  }

  Widget _panelCard({
    required String title,
    required String subtitle,
    required Widget child,
    Widget? trailing,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: kBgSurface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kBorderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 2),
                    Text(subtitle, style: const TextStyle(fontSize: 11.5, color: kTextMuted)),
                  ],
                ),
              ),
              ?trailing,
            ],
          ),
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}
