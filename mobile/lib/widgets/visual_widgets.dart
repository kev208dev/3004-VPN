import 'dart:math';

import 'package:material_ui/material_ui.dart';

const kBgCanvas = Color(0xFF09090B);
const kBgSurface = Color(0xFF121216);
const kBgElevated = Color(0xFF18181E);
const kBorderSubtle = Color(0x14FFFFFF);
const kBorderStrong = Color(0x26FFFFFF);
const kAccentGreen = Color(0xFF22C55E);
const kAccentAmber = Color(0xFFF59E0B);
const kAccentDanger = Color(0xFFEF4444);
const kTextPrimary = Color(0xFFF4F4F5);
const kTextSecondary = Color(0xFFA1A1AA);
const kTextMuted = Color(0xFF71717A);

const kMonoStyle = TextStyle(
  fontFamily: 'SUIT',
  fontFeatures: [FontFeature.tabularFigures()],
);

/// Desktop-matching 4-bar latency signal indicator.
class SignalBars extends StatelessWidget {
  final int? ms;
  const SignalBars({super.key, required this.ms});

  @override
  Widget build(BuildContext context) {
    int activeBars = 0;
    Color activeColor = kTextMuted;
    if (ms != null) {
      if (ms! <= 45) {
        activeBars = 4;
        activeColor = kAccentGreen;
      } else if (ms! <= 100) {
        activeBars = 3;
        activeColor = kAccentGreen;
      } else if (ms! <= 180) {
        activeBars = 2;
        activeColor = kAccentAmber;
      } else {
        activeBars = 1;
        activeColor = kAccentDanger;
      }
    }
    const heights = [5.0, 8.0, 11.0, 14.0];
    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.end,
      children: List.generate(4, (i) {
        final on = i < activeBars;
        return Container(
          width: 3,
          height: heights[i],
          margin: EdgeInsets.only(left: i == 0 ? 0 : 2),
          decoration: BoxDecoration(
            color: on ? activeColor : const Color(0x22FFFFFF),
            borderRadius: BorderRadius.circular(1.5),
          ),
        );
      }),
    );
  }
}

/// Desktop-matching real-time download sparkline graph.
class SparklineChart extends StatelessWidget {
  final List<double> samples;
  final Color color;
  final double width;
  final double height;

  const SparklineChart({
    super.key,
    required this.samples,
    this.color = kAccentGreen,
    this.width = 64,
    this.height = 18,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: width,
      height: height,
      child: CustomPaint(
        painter: _SparklinePainter(samples: samples, color: color),
      ),
    );
  }
}

class _SparklinePainter extends CustomPainter {
  final List<double> samples;
  final Color color;

  const _SparklinePainter({required this.samples, required this.color});

  @override
  void paint(Canvas canvas, Size size) {
    if (samples.length < 2) return;
    final maxVal = max(8.0, samples.reduce(max));
    final path = Path();
    for (var i = 0; i < samples.length; i++) {
      final x = (i / (samples.length - 1)) * size.width;
      final y = size.height - 2 - (samples[i] / maxVal) * (size.height - 4);
      if (i == 0) {
        path.moveTo(x, y);
      } else {
        path.lineTo(x, y);
      }
    }
    canvas.drawPath(
      path,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.8
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
  }

  @override
  bool shouldRepaint(covariant _SparklinePainter oldDelegate) => true;
}

/// Color-coded OS / Role badge matching Desktop `.os-badge`.
class OsBadge extends StatelessWidget {
  final String label;
  final String group; // 'macos', 'windows', 'linux', 'mobile', 'other'

  const OsBadge({super.key, required this.label, required this.group});

  @override
  Widget build(BuildContext context) {
    final (bg, fg, border) = switch (group) {
      'macos' => (const Color(0x22A855F7), const Color(0xFFD8B4FE), const Color(0x44A855F7)),
      'windows' => (const Color(0x223B82F6), const Color(0xFF93C5FD), const Color(0x443B82F6)),
      'linux' => (const Color(0x22F59E0B), const Color(0xFFFCD34D), const Color(0x44F59E0B)),
      'mobile' => (const Color(0x2222C55E), const Color(0xFF86EFAC), const Color(0x4422C55E)),
      _ => (kBgElevated, kTextSecondary, kBorderSubtle),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: border),
      ),
      child: Text(
        label,
        style: kMonoStyle.copyWith(fontSize: 10.5, fontWeight: FontWeight.w600, color: fg),
      ),
    );
  }
}

/// Small live status dot matching Desktop `.status-dot`.
class StatusDot extends StatelessWidget {
  final bool online;
  final bool warning;
  final double size;

  const StatusDot({
    super.key,
    required this.online,
    this.warning = false,
    this.size = 6.5,
  });

  @override
  Widget build(BuildContext context) {
    final color = warning ? kAccentAmber : (online ? kAccentGreen : kTextMuted);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: color,
        boxShadow: (online || warning)
            ? [BoxShadow(color: color.withValues(alpha: 0.7), blurRadius: 7)]
            : const [],
      ),
    );
  }
}

({String label, String group}) formatPlatformMeta(String rawPlatform, String deviceName) {
  final p = rawPlatform.toLowerCase();
  final n = deviceName.toLowerCase();
  if (p == 'macos' || n.contains('macbook') || n.contains('imac') || n.contains('mac')) {
    return (label: 'macOS', group: 'macos');
  }
  if (p == 'windows' || n.contains('desktop-') || n.contains('win')) {
    return (label: 'Windows', group: 'windows');
  }
  if (p == 'linux' || n.contains('ubuntu') || n.contains('debian') || n.contains('linux')) {
    return (label: 'Linux', group: 'linux');
  }
  if (p == 'ios' || n.contains('iphone') || n.contains('ipad')) {
    return (label: 'iOS', group: 'mobile');
  }
  if (p == 'android') {
    return (label: 'Android', group: 'mobile');
  }
  return (label: '기타', group: 'other');
}

String formatBytesText(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  if (bytes < 1024 * 1024 * 1024) return '${(bytes / (1024 * 1024)).toStringAsFixed(2)} MB';
  return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
}

String formatSpeedText(double bytesPerSec) {
  if (bytesPerSec < 1024) return '${bytesPerSec.round()} B/s';
  if (bytesPerSec < 1024 * 1024) return '${(bytesPerSec / 1024).toStringAsFixed(1)} KB/s';
  return '${(bytesPerSec / (1024 * 1024)).toStringAsFixed(2)} MB/s';
}
