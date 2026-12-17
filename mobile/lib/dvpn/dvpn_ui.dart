// 3004 dVPN 모바일 UI — 소비자(Consumer) + 포인트 조회 전용.
// Provider 공유 모드는 데스크톱 전용이므로 모바일에는 포함하지 않습니다.
//
// ⚠️ 디자인용 목(mock) 데이터입니다. 백엔드(포인트 원장 / P2P 노드 API) 연동 시
//    [kDvpnMockLedger], [kDvpnMockP2pNodes] 를 ApiService 호출 결과로 교체하세요.
import 'dart:ui' show ImageFilter;

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

/// dVPN 기능 스위치. 디버그 실행에서는 항상 켜지고, 릴리스 빌드에서는 기본이 꺼져 있습니다.
/// 켜려면: flutter build apk --dart-define=DVPN=true
/// 포인트·노드·원장은 아직 목(mock) 데이터이므로 백엔드 연동 전에는 켜지 마세요.
const bool kDvpnEnabled = kDebugMode || bool.fromEnvironment('DVPN');

const _bgCanvas = Color(0xFF09090B);
const _bgSurface = Color(0xFF121216);
const _bgElevated = Color(0xFF18181E);
const _borderSubtle = Color(0x14FFFFFF);
const _borderStrong = Color(0x26FFFFFF);
const _accentGreen = Color(0xFF22C55E);
const _amber = Color(0xFFF59E0B);
const _danger = Color(0xFFEF4444);
const _textPrimary = Color(0xFFF4F4F5);
const _textSecondary = Color(0xFFA1A1AA);
const _textMuted = Color(0xFF71717A);

/// dVPN 전용 서브 컬러 (시안)
const dvpnAccent = Color(0xFF22D3EE);
const _dvpnAccentSoft = Color(0x1F22D3EE);
const _dvpnAccentLine = Color(0x6122D3EE);

const _mono = TextStyle(
  fontFamily: 'SUIT',
  fontFeatures: [FontFeature.tabularFigures()],
);

const int dvpnPointsPerGb = 100;
const double dvpnLowBalance = 50;
const int dvpnMaxRttMs = 200;
const int dvpnMaxHeartbeatSec = 30;

enum DvpnTunnelKind { p2p, cloud }

enum DvpnNodeFilter { all, p2p, cloud }

enum DvpnLedgerKind { bonus, share, p2p, own }

enum DvpnLedgerFilter { all, earn, spend }

class DvpnLedgerEntry {
  final DvpnLedgerKind kind;
  final String label;
  final double delta;
  final String at;
  const DvpnLedgerEntry(this.kind, this.label, this.delta, this.at);
}

class DvpnP2pNode {
  final String id;
  final String name;
  final String region;
  final String endpoint;
  final int rttMs;
  final int downMbps;
  final int upMbps;
  final double lossPct;
  final int heartbeatAgoSec;
  final bool owned;
  const DvpnP2pNode({
    required this.id,
    required this.name,
    required this.region,
    required this.endpoint,
    required this.rttMs,
    required this.downMbps,
    required this.upMbps,
    required this.lossPct,
    required this.heartbeatAgoSec,
    this.owned = false,
  });

  /// 핑 200ms 초과 · 하트비트 30초 초과 누락 노드는 목록에서 제외
  bool get eligible => rttMs <= dvpnMaxRttMs && heartbeatAgoSec <= dvpnMaxHeartbeatSec;
}

const kDvpnMockLedger = <DvpnLedgerEntry>[
  DvpnLedgerEntry(DvpnLedgerKind.bonus, '가입 초기 보너스', 1000, '12.16 09:00'),
  DvpnLedgerEntry(DvpnLedgerKind.own, '본인 기기 연결 · 내 노드', 0, '12.16 09:12'),
];

const kDvpnMockP2pNodes = <DvpnP2pNode>[
  DvpnP2pNode(id: 'p2p-own-seoul', name: '서울 · 내 노드', region: 'KR', endpoint: 'myst://0x7a3f…c91e', rttMs: 18, downMbps: 94, upMbps: 41, lossPct: 0.1, heartbeatAgoSec: 3, owned: true),
  DvpnP2pNode(id: 'p2p-busan-a', name: '부산 · 피어 A', region: 'KR', endpoint: 'myst://0x12bd…04aa', rttMs: 36, downMbps: 72, upMbps: 28, lossPct: 0.4, heartbeatAgoSec: 8),
  DvpnP2pNode(id: 'p2p-tokyo-b', name: '도쿄 · 피어 B', region: 'JP', endpoint: 'myst://0x9ce1…7d20', rttMs: 64, downMbps: 55, upMbps: 19, lossPct: 1.1, heartbeatAgoSec: 12),
  // 아래 두 노드는 품질 필터에 걸려 제외되는 케이스
  DvpnP2pNode(id: 'p2p-frankfurt-c', name: '프랑크푸르트 · 피어 C', region: 'DE', endpoint: 'myst://0x41f0…be33', rttMs: 240, downMbps: 31, upMbps: 9, lossPct: 3.8, heartbeatAgoSec: 5),
  DvpnP2pNode(id: 'p2p-sydney-d', name: '시드니 · 피어 D', region: 'AU', endpoint: 'myst://0xaa07…12f4', rttMs: 120, downMbps: 40, upMbps: 12, lossPct: 0.9, heartbeatAgoSec: 47),
];

String dvpnFmtPoints(double p) {
  final s = p.toStringAsFixed(1);
  final parts = s.split('.');
  final intPart = parts[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  return '$intPart.${parts[1]}';
}

/* ───────────── 브랜드 ───────────── */

/// 3004 VPN(방패)과 구분되는 노드 메시 심볼
class DvpnMark extends StatelessWidget {
  final double size;
  const DvpnMark({super.key, this.size = 24});

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _DvpnMarkPainter());
}

class _DvpnMarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 40;
    final bg = RRect.fromRectAndRadius(
      Rect.fromLTWH(2 * s, 2 * s, 36 * s, 36 * s),
      Radius.circular(9 * s),
    );
    canvas.drawRRect(bg, Paint()..color = const Color(0xFF0E1519));
    canvas.drawRRect(
      bg,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1 * s
        ..color = const Color(0x5922D3EE),
    );
    final line = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8 * s
      ..strokeJoin = StrokeJoin.round
      ..color = const Color(0xA622D3EE);
    final path = Path()
      ..moveTo(20 * s, 10 * s)
      ..lineTo(11 * s, 25 * s)
      ..moveTo(20 * s, 10 * s)
      ..lineTo(29 * s, 25 * s)
      ..moveTo(11 * s, 25 * s)
      ..lineTo(29 * s, 25 * s);
    canvas.drawPath(path, line);
    canvas.drawCircle(Offset(20 * s, 10 * s), 3.4 * s, Paint()..color = dvpnAccent);
    canvas.drawCircle(Offset(11 * s, 25 * s), 3.4 * s, Paint()..color = _textPrimary);
    canvas.drawCircle(Offset(29 * s, 25 * s), 3.4 * s, Paint()..color = _textPrimary);
    canvas.drawCircle(Offset(20 * s, 31 * s), 2 * s, Paint()..color = _accentGreen);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class DvpnTag extends StatelessWidget {
  const DvpnTag({super.key});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
        decoration: BoxDecoration(
          color: _dvpnAccentSoft,
          borderRadius: BorderRadius.circular(5),
          border: Border.all(color: _dvpnAccentLine),
        ),
        child: const Text(
          'dVPN',
          style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w700, letterSpacing: 0.4, color: dvpnAccent),
        ),
      );
}

/* ───────────── 헤더 포인트 칩 ───────────── */

class DvpnPointsChip extends StatelessWidget {
  final double balance;
  final bool draining;
  final VoidCallback onTap;
  const DvpnPointsChip({super.key, required this.balance, required this.draining, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final low = balance < dvpnLowBalance;
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(4, 3, 9, 3),
        decoration: BoxDecoration(
          color: _bgElevated,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: low ? _danger.withValues(alpha: 0.55) : _borderStrong),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 18,
              height: 18,
              alignment: Alignment.center,
              decoration: BoxDecoration(shape: BoxShape.circle, color: low ? _danger : dvpnAccent),
              child: Text(
                'P',
                style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: low ? Colors.white : const Color(0xFF06232B)),
              ),
            ),
            const SizedBox(width: 6),
            Text(
              dvpnFmtPoints(balance),
              style: _mono.copyWith(fontSize: 12, fontWeight: FontWeight.w600, color: low ? const Color(0xFFFCA5A5) : _textPrimary),
            ),
            if (draining) ...[
              const SizedBox(width: 4),
              const Text('▼', style: TextStyle(fontSize: 8, color: _amber)),
            ],
          ],
        ),
      ),
    );
  }
}

/* ───────────── 원장 바텀시트 ───────────── */

Color _ledgerColor(DvpnLedgerKind k) {
  switch (k) {
    case DvpnLedgerKind.bonus:
      return dvpnAccent;
    case DvpnLedgerKind.share:
      return const Color(0xFF86EFAC);
    case DvpnLedgerKind.p2p:
      return const Color(0xFFFCD34D);
    case DvpnLedgerKind.own:
      return _textSecondary;
  }
}

String _ledgerTag(DvpnLedgerKind k) {
  switch (k) {
    case DvpnLedgerKind.bonus:
      return '초기 보너스';
    case DvpnLedgerKind.share:
      return '노드 공유 적립';
    case DvpnLedgerKind.p2p:
      return 'P2P 차감';
    case DvpnLedgerKind.own:
      return '본인 기기 연결';
  }
}

Future<void> showDvpnLedgerSheet(
  BuildContext context, {
  required double balance,
  required List<DvpnLedgerEntry> ledger,
}) {
  var filter = DvpnLedgerFilter.all;
  return showModalBottomSheet<void>(
    context: context,
    backgroundColor: _bgSurface,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      side: BorderSide(color: _borderStrong),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheetState) {
        final shown = ledger.where((e) {
          switch (filter) {
            case DvpnLedgerFilter.all:
              return true;
            case DvpnLedgerFilter.earn:
              return e.delta > 0;
            case DvpnLedgerFilter.spend:
              return e.delta < 0;
          }
        }).toList();
        return DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.62,
          minChildSize: 0.4,
          maxChildSize: 0.92,
          builder: (_, controller) => Padding(
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 36,
                    height: 4,
                    decoration: BoxDecoration(color: _borderStrong, borderRadius: BorderRadius.circular(2)),
                  ),
                ),
                const SizedBox(height: 14),
                const Text('포인트 원장', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
                const SizedBox(height: 14),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    Text(dvpnFmtPoints(balance), style: _mono.copyWith(fontSize: 28, fontWeight: FontWeight.w600)),
                    const SizedBox(width: 6),
                    const Text('P', style: TextStyle(fontSize: 14, color: dvpnAccent, fontWeight: FontWeight.w600)),
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  '약 ${(balance / dvpnPointsPerGb).toStringAsFixed(1)} GB 사용 가능',
                  style: const TextStyle(fontSize: 12.5, color: _textSecondary),
                ),
                const SizedBox(height: 14),
                _DvpnUnderlineTabs<DvpnLedgerFilter>(
                  value: filter,
                  onChanged: (f) => setSheetState(() => filter = f),
                  items: const [
                    (DvpnLedgerFilter.all, '전체', null),
                    (DvpnLedgerFilter.earn, '적립', null),
                    (DvpnLedgerFilter.spend, '차감', null),
                  ],
                ),
                Expanded(
                  child: shown.isEmpty
                      ? const Center(
                          child: Text('해당하는 내역이 없어요', style: TextStyle(fontSize: 12.5, color: _textMuted)),
                        )
                      : ListView.separated(
                          controller: controller,
                          padding: const EdgeInsets.only(bottom: 24),
                          itemCount: shown.length,
                          separatorBuilder: (_, _) => const Divider(color: _borderSubtle, height: 1),
                          itemBuilder: (_, i) {
                            final e = shown[i];
                            final c = _ledgerColor(e.kind);
                            final deltaColor = e.delta > 0
                                ? _accentGreen
                                : (e.delta < 0 ? _amber : _textMuted);
                            return Padding(
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              child: Row(
                                children: [
                                  SizedBox(
                                    width: 84,
                                    child: Text(
                                      _ledgerTag(e.kind),
                                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: c),
                                    ),
                                  ),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(e.label, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500)),
                                        const SizedBox(height: 2),
                                        Text(e.at, style: _mono.copyWith(fontSize: 10.5, color: _textMuted)),
                                      ],
                                    ),
                                  ),
                                  Text(
                                    '${e.delta > 0 ? '+' : ''}${dvpnFmtPoints(e.delta)} P',
                                    style: _mono.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600, color: deltaColor),
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

/* ───────────── 잔액 부족 배너 / 강제 종료 다이얼로그 ───────────── */

class DvpnLowBalanceBanner extends StatelessWidget {
  final double balance;
  final VoidCallback onEarn;
  const DvpnLowBalanceBanner({super.key, required this.balance, required this.onEarn});

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 12),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
            child: Container(
              decoration: BoxDecoration(
                color: const Color(0x8C07070A),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0x1AFFFFFF)),
              ),
              child: ClipRRect(
          borderRadius: BorderRadius.circular(9),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(height: 2, color: const Color(0xFFFBBF24)),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text.rich(
                            TextSpan(
                              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: _textPrimary),
                              children: [
                                const TextSpan(text: '포인트가 '),
                                TextSpan(
                                  text: '${dvpnFmtPoints(balance)} P',
                                  style: const TextStyle(fontWeight: FontWeight.w600, color: Color(0xFFFBBF24)),
                                ),
                                const TextSpan(text: ' 남았어요'),
                              ],
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${dvpnLowBalance.toInt()} P 미만이면 P2P 연결이 곧 자동 종료됩니다.',
                            style: const TextStyle(fontSize: 12, color: _textSecondary),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    OutlinedButton(
                      onPressed: onEarn,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: _textPrimary,
                        side: const BorderSide(color: _borderStrong),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                      ),
                      child: const Text('적립 방법', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500)),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
            ),
          ),
        ),
      );
}

Future<void> showDvpnDepletedDialog(BuildContext context, {required VoidCallback onEarn}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      backgroundColor: _bgSurface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: _borderStrong),
      ),
      icon: Container(
        width: 44,
        height: 44,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: _danger.withValues(alpha: 0.14),
          border: Border.all(color: _danger.withValues(alpha: 0.5)),
        ),
        child: const Text('!', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(0xFFFCA5A5))),
      ),
      title: const Text('포인트를 모두 사용했어요', textAlign: TextAlign.center, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
      content: const Text(
        '잔액이 0 P가 되어 P2P 연결을 종료했습니다. 노드 공유 모드를 켜서 포인트를 적립하면 다시 사용할 수 있어요.',
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 12.5, height: 1.55, color: _textSecondary),
      ),
      actionsAlignment: MainAxisAlignment.center,
      actionsOverflowDirection: VerticalDirection.down,
      actions: [
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            onPressed: () {
              Navigator.of(ctx).pop();
              onEarn();
            },
            style: FilledButton.styleFrom(backgroundColor: dvpnAccent, foregroundColor: const Color(0xFF06232B)),
            child: const Text('공유 모드 켜서 포인트 적립하기', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
        ),
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(),
          child: const Text('닫기', style: TextStyle(color: _textSecondary)),
        ),
      ],
    ),
  );
}

/* ───────────── 홈: 터널 모드 / 세션 사용량 ───────────── */

/// 터널 종류 라벨 (서버 줄 보조 글자에 사용). P2P만 dVPN 강조색.
String dvpnKindLabel(DvpnTunnelKind kind) =>
    kind == DvpnTunnelKind.p2p ? 'P2P 암호화 터널 (myst)' : 'Cloud WireGuard';

Color dvpnKindColor(DvpnTunnelKind kind) => kind == DvpnTunnelKind.p2p ? dvpnAccent : _textMuted;

class DvpnSessionUsage extends StatelessWidget {
  final double usedMb;
  final double spent;
  const DvpnSessionUsage({super.key, required this.usedMb, required this.spent});

  @override
  Widget build(BuildContext context) {
    final used = usedMb >= 1024 ? '${(usedMb / 1024).toStringAsFixed(2)} GB' : '${usedMb.toStringAsFixed(0)} MB';
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('이번 세션 $used', style: _mono.copyWith(fontSize: 11.5, color: _textSecondary)),
        const SizedBox(width: 8),
        Text('−${dvpnFmtPoints(spent)} P', style: _mono.copyWith(fontSize: 11.5, fontWeight: FontWeight.w600, color: _amber)),
      ],
    );
  }
}

/* ───────────── 노드 목록: 필터 / 품질 / 빈 상태 ───────────── */

class DvpnNodeFilterChips extends StatelessWidget {
  final DvpnNodeFilter value;
  final Map<DvpnNodeFilter, int> counts;
  final ValueChanged<DvpnNodeFilter> onChanged;
  const DvpnNodeFilterChips({super.key, required this.value, required this.counts, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    const items = <(DvpnNodeFilter, String)>[
      (DvpnNodeFilter.all, '전체'),
      (DvpnNodeFilter.p2p, 'P2P 노드'),
      (DvpnNodeFilter.cloud, '클라우드'),
    ];
    return _DvpnUnderlineTabs<DvpnNodeFilter>(
      value: value,
      onChanged: onChanged,
      items: [for (final (f, label) in items) (f, label, counts[f] ?? 0)],
    );
  }
}

/// 밑줄 탭 (선택한 탭만 밝은 글자 + 밑줄)
class _DvpnUnderlineTabs<T> extends StatelessWidget {
  final T value;
  final ValueChanged<T> onChanged;
  final List<(T, String, int?)> items;
  const _DvpnUnderlineTabs({required this.value, required this.onChanged, required this.items});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: _borderSubtle))),
      child: Row(
        children: [
          for (final (v, label, count) in items)
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => onChanged(v),
              child: Container(
                margin: const EdgeInsets.only(right: 22),
                padding: const EdgeInsets.symmetric(vertical: 9),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: value == v ? _textPrimary : Colors.transparent,
                      width: 1.5,
                    ),
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      label,
                      style: TextStyle(
                        fontSize: 13,
                        color: value == v ? _textPrimary : _textMuted,
                      ),
                    ),
                    if (count != null) ...[
                      const SizedBox(width: 5),
                      Text('$count', style: _mono.copyWith(fontSize: 12, color: _textMuted)),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

enum DvpnP2pSort { rtt, bandwidth }

/// P2P 노드 정렬 (지연순 / 속도순) — 글자만 있는 가벼운 토글
class DvpnSortToggle extends StatelessWidget {
  final DvpnP2pSort value;
  final ValueChanged<DvpnP2pSort> onChanged;
  const DvpnSortToggle({super.key, required this.value, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    Widget item(DvpnP2pSort v, String label) => GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => onChanged(v),
          child: Padding(
            padding: const EdgeInsets.only(left: 14, top: 10, bottom: 4),
            child: Text(
              label,
              style: TextStyle(
                fontSize: 12,
                color: value == v ? _textPrimary : _textMuted,
                fontWeight: value == v ? FontWeight.w600 : FontWeight.w400,
              ),
            ),
          ),
        );
    return Row(
      mainAxisAlignment: MainAxisAlignment.end,
      children: [
        const Padding(
          padding: EdgeInsets.only(top: 10, bottom: 4),
          child: Text('정렬', style: TextStyle(fontSize: 12, color: _textMuted)),
        ),
        item(DvpnP2pSort.rtt, '지연순'),
        item(DvpnP2pSort.bandwidth, '속도순'),
      ],
    );
  }
}

/// 신호 바 (4단계) — 데스크톱 SignalBars 와 동일한 임계값
class DvpnSignalBars extends StatelessWidget {
  final int? ms;
  const DvpnSignalBars({super.key, required this.ms});

  @override
  Widget build(BuildContext context) {
    final m = ms;
    final level = m == null ? 0 : (m < 55 ? 4 : (m < 130 ? 3 : (m < 240 ? 2 : 1)));
    final active = level >= 3 ? _accentGreen : (level == 2 ? _amber : _danger);
    return SizedBox(
      width: 16,
      height: 14,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (var i = 0; i < 4; i++) ...[
            Container(
              width: 2.6,
              height: 3 + i * 2.6,
              decoration: BoxDecoration(
                color: i < level ? active : const Color(0x24FFFFFF),
                borderRadius: BorderRadius.circular(1),
              ),
            ),
            if (i < 3) const SizedBox(width: 1.4),
          ],
        ],
      ),
    );
  }
}

/// 노드 한 줄: 국가 · 이름/한 줄 설명 · 지연(신호) · 보조 지표 · 비용. 카드 테두리 없이 구분선만 사용.
class DvpnNodeRow extends StatelessWidget {
  final String region;
  final String name;
  final bool p2p;
  final String addr;
  final bool selected;
  final int? rttMs;
  final bool loading;

  /// P2P 전용
  final int? downMbps;
  final int? upMbps;
  final double? lossPct;
  final String cost;
  final bool costOwned;
  final VoidCallback onTap;
  const DvpnNodeRow({
    super.key,
    required this.region,
    required this.name,
    required this.p2p,
    required this.addr,
    required this.rttMs,
    required this.cost,
    required this.onTap,
    this.selected = false,
    this.loading = false,
    this.downMbps,
    this.upMbps,
    this.lossPct,
    this.costOwned = false,
  });

  @override
  Widget build(BuildContext context) {
    final lossWarn = (lossPct ?? 0) >= 1;
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: selected ? _accentGreen.withValues(alpha: 0.06) : Colors.transparent,
          border: Border(
            bottom: const BorderSide(color: _borderSubtle),
            left: BorderSide(color: selected ? _accentGreen : Colors.transparent, width: 2),
          ),
        ),
        child: Row(
          children: [
            SizedBox(
              width: 28,
              child: Text(region, style: _mono.copyWith(fontSize: 12, fontWeight: FontWeight.w500, color: _textMuted)),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w500, fontSize: 14),
                  ),
                  const SizedBox(height: 1),
                  Text.rich(
                    TextSpan(
                      style: _mono.copyWith(fontSize: 11.5, color: _textMuted),
                      children: [
                        TextSpan(
                          text: p2p ? 'P2P' : 'Cloud',
                          style: TextStyle(color: p2p ? dvpnAccent : _textMuted),
                        ),
                        TextSpan(text: ' · $addr'),
                      ],
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DvpnSignalBars(ms: rttMs),
                    const SizedBox(width: 8),
                    Text(
                      loading ? '...' : (rttMs != null ? '$rttMs ms' : '—'),
                      style: _mono.copyWith(fontSize: 13, color: _textSecondary),
                    ),
                  ],
                ),
                if (p2p) ...[
                  const SizedBox(height: 2),
                  Text.rich(
                    TextSpan(
                      style: _mono.copyWith(fontSize: 11.5, color: _textMuted),
                      children: [
                        TextSpan(text: '↓${downMbps ?? '—'} / ↑${upMbps ?? '—'} Mbps · '),
                        TextSpan(
                          text: '${(lossPct ?? 0).toStringAsFixed(1)}%',
                          style: TextStyle(color: lossWarn ? _amber : _textMuted),
                        ),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 2),
                Text(
                  cost,
                  style: _mono.copyWith(
                    fontSize: 11.5,
                    color: costOwned ? const Color(0xFF4ADE80) : _textMuted,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class DvpnEmptyP2p extends StatelessWidget {
  final VoidCallback onShowCloud;
  const DvpnEmptyP2p({super.key, required this.onShowCloud});

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 30),
        decoration: const BoxDecoration(
          border: Border(bottom: BorderSide(color: _borderSubtle)),
        ),
        child: Column(
          children: [
            const Icon(Icons.hub_outlined, size: 30, color: dvpnAccent),
            const SizedBox(height: 10),
            const Text('지금 연결할 수 있는 P2P 노드가 없어요', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            const Text(
              '핑이 200ms를 넘거나 30초 이상 하트비트가 없는 노드는 품질 보호를 위해 목록에서 제외돼요.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, height: 1.5, color: _textMuted),
            ),
            const SizedBox(height: 10),
            OutlinedButton(
              onPressed: onShowCloud,
              child: const Text('클라우드 노드 보기', style: TextStyle(fontSize: 12.5)),
            ),
          ],
        ),
      );
}

/// 디버그 빌드 전용 — 상태를 강제로 바꿔 디자인을 확인하는 미리보기 바
class DvpnPreviewBar extends StatelessWidget {
  final DvpnTunnelKind tunnelKind;
  final bool noP2p;
  final VoidCallback onToggleKind;
  final VoidCallback onToggleNoP2p;
  final ValueChanged<double> onBalance;
  const DvpnPreviewBar({
    super.key,
    required this.tunnelKind,
    required this.noP2p,
    required this.onToggleKind,
    required this.onToggleNoP2p,
    required this.onBalance,
  });

  @override
  Widget build(BuildContext context) {
    if (!kDebugMode) return const SizedBox.shrink();
    Widget chip(String label, VoidCallback onTap) => ActionChip(
          label: Text(label, style: const TextStyle(fontSize: 11)),
          onPressed: onTap,
          backgroundColor: _bgElevated,
          side: const BorderSide(color: _borderSubtle),
          visualDensity: VisualDensity.compact,
        );
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: _borderStrong),
        color: _bgCanvas,
      ),
      child: Wrap(
        spacing: 6,
        runSpacing: 2,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          const Text('UI 미리보기', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: dvpnAccent)),
          chip('터널: ${tunnelKind == DvpnTunnelKind.p2p ? 'P2P' : 'Cloud'}', onToggleKind),
          chip('잔액 1,000', () => onBalance(1000)),
          chip('잔액 42', () => onBalance(42)),
          chip('잔액 0', () => onBalance(0)),
          chip('P2P 노드 ${noP2p ? '없음' : '있음'}', onToggleNoP2p),
        ],
      ),
    );
  }
}
