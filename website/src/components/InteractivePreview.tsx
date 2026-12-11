import React, { useEffect, useMemo, useState } from 'react';
import Aurora from './Aurora';
import ElectricLogo from './ElectricLogo';
import ShinyText from './ShinyText';
import SpotlightCard from './SpotlightCard';
import SpringNav from './SpringNav';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BrandShieldLogo,
  ChevronRightIcon,
  ConsoleIcon,
  DevicesIcon,
  GlobeIcon,
  RefreshIcon,
  RegionCodeBadge,
  ShieldCheckIcon,
  SignalBars,
} from '../icons';

const POWER_ELECTRIC_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><path d="M91 34 A38 38 0 1 1 37 34" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round"/><line x1="64" y1="18" x2="64" y2="58" stroke="#fff" stroke-width="11" stroke-linecap="round"/></svg>'
)}`;

interface DemoNode {
  id: string;
  region: string;
  name: string;
  endpoint: string;
  internalIp: string;
  publicIp: string;
  pingMs: number;
}

const DEMO_NODES: DemoNode[] = [
  {
    id: 'kr-hq',
    region: 'KR',
    name: '대한민국 · 3004 본사',
    endpoint: 'kr-hq.3004vpn.internal:51820',
    internalIp: '10.77.0.2',
    publicIp: '198.51.100.42',
    pingMs: 7,
  },
  {
    id: 'us-west',
    region: 'US',
    name: '미국 · 서부 (Phoenix)',
    endpoint: '152.70.118.40:51820',
    internalIp: '10.79.0.14',
    publicIp: '152.70.118.40',
    pingMs: 132,
  },
  {
    id: 'de-fra',
    region: 'DE',
    name: '유럽 · 프랑크푸르트',
    endpoint: '130.61.94.18:51820',
    internalIp: '10.80.0.8',
    publicIp: '130.61.94.18',
    pingMs: 214,
  },
  {
    id: 'au-syd',
    region: 'AU',
    name: '오세아니아 · 시드니',
    endpoint: '192.9.164.22:51820',
    internalIp: '10.81.0.5',
    publicIp: '192.9.164.22',
    pingMs: 126,
  },
];

const DEMO_DEVICES = [
  { name: 'MacBook Pro 14 (M3)', platform: 'macOS', ip: '10.77.0.2', online: true, lastSeen: '현재 연결됨' },
  { name: 'DESKTOP-WIN11-WORK', platform: 'Windows', ip: '10.77.0.6', online: true, lastSeen: '방금 전' },
  { name: 'Galaxy S25 Ultra', platform: 'Android', ip: '10.77.0.11', online: false, lastSeen: '2시간 전' },
];

type PreviewTab = 'connect' | 'servers' | 'devices' | 'admin';

function formatDuration(sec: number): string {
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(Math.floor(sec % 60)).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export default function InteractivePreview() {
  const [tab, setTab] = useState<PreviewTab>('connect');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected'>('connected');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('kr-hq');
  const [uptimeSec, setUptimeSec] = useState<number>(9679); // 02:41:19
  const [rxMbps, setRxMbps] = useState<number>(24.27);
  const [txMbps, setTxMbps] = useState<number>(6.12);
  const [sparkline, setSparkline] = useState<number[]>([12, 14, 13, 18, 21, 19, 25, 22, 24, 27]);

  const selectedNode = useMemo(
    () => DEMO_NODES.find((n) => n.id === selectedNodeId) || DEMO_NODES[0],
    [selectedNodeId]
  );

  const isConnected = status === 'connected';
  const isConnecting = status === 'connecting';

  useEffect(() => {
    if (!isConnected) return;
    const timer = window.setInterval(() => {
      setUptimeSec((prev) => prev + 1);
      const nextRx = Number((18 + Math.random() * 14).toFixed(2));
      const nextTx = Number((3.8 + Math.random() * 4.2).toFixed(2));
      setRxMbps(nextRx);
      setTxMbps(nextTx);
      setSparkline((prev) => [...prev.slice(1), Math.round(nextRx)]);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected]);

  const handleTogglePower = () => {
    if (isConnecting) return;
    if (isConnected) {
      setStatus('idle');
      setUptimeSec(0);
      setRxMbps(0);
      setTxMbps(0);
      return;
    }
    setStatus('connecting');
    window.setTimeout(() => {
      setStatus('connected');
      setUptimeSec(1);
      setRxMbps(21.45);
      setTxMbps(5.32);
    }, 850);
  };

  const handleSelectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setTab('connect');
    if (isConnected) {
      setStatus('connecting');
      window.setTimeout(() => {
        setStatus('connected');
      }, 550);
    }
  };

  const auroraStops: [string, string, string] = isConnecting
    ? ['#92400e', '#f59e0b', '#78350f']
    : isConnected
    ? ['#065f46', '#10b981', '#0369a1']
    : ['#3b1d8a', '#7c3aed', '#1e1b4b'];

  const spotlightTint = isConnected ? 'rgba(34, 197, 94, 0.16)' : 'rgba(173, 109, 255, 0.16)';

  const sparkPath = useMemo(() => {
    const max = Math.max(...sparkline, 30);
    return sparkline
      .map((val, idx) => {
        const x = (idx / (sparkline.length - 1)) * 76;
        const y = 20 - (val / max) * 18;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [sparkline]);

  const navItems = useMemo(
    () => [
      { id: 'connect' as PreviewTab, label: '연결', icon: <ShieldCheckIcon size={14} /> },
      { id: 'devices' as PreviewTab, label: '내 기기', icon: <DevicesIcon size={14} /> },
      { id: 'servers' as PreviewTab, label: '서버 목록', icon: <GlobeIcon size={14} /> },
      { id: 'admin' as PreviewTab, label: '관리 콘솔', icon: <ConsoleIcon size={14} /> },
    ],
    []
  );

  return (
    <div className="app-window-frame">
      {/* Desktop App Titlebar */}
      <div className="app-titlebar">
        <div className="app-titlebar-left">
          <div className="traffic-lights" aria-hidden="true">
            <span className="tl tl-red" />
            <span className="tl tl-yellow" />
            <span className="tl tl-green" />
          </div>
          <div className="app-titlebar-brand">
            <BrandShieldLogo size={20} />
            <span>3004 VPN</span>
            <span className={`status-dot ${isConnected ? 'online' : isConnecting ? 'connecting' : ''}`} />
          </div>
        </div>

        <div className="app-titlebar-center">
          <SpringNav items={navItems} activeId={tab} onSelect={setTab} connected={isConnected} />
        </div>

        <div className="app-titlebar-right">
          <div className="account-pill">
            <span className="account-avatar">C</span>
            <span>chaeho</span>
          </div>
        </div>
      </div>

      {/* Window Content */}
      <div className="app-window-body">
        {tab === 'connect' && (
          <>
            <div className="app-hero-card">
              <Aurora
                colorStops={auroraStops}
                amplitude={isConnecting ? 1.25 : 0.85}
                blend={0.6}
                speed={isConnecting ? 1.15 : 0.48}
                style={{ opacity: isConnected ? 0.34 : 0.24 }}
              />

              <div className={`tunnel-badge ${isConnected ? 'active' : isConnecting ? 'connecting' : ''}`}>
                <span className={`status-dot ${isConnected ? 'online' : isConnecting ? 'connecting' : ''}`} />
                <ShinyText
                  text={
                    isConnecting
                      ? 'WireGuard 터널 협상 중'
                      : isConnected
                      ? 'WireGuard 암호화 활성'
                      : 'WireGuard 대기 중'
                  }
                  speed={2.8}
                />
              </div>

              <div className="power-stage">
                <button
                  type="button"
                  aria-label={isConnected ? 'VPN 연결 해제 체험' : 'VPN 연결 체험'}
                  className={`power-btn ${isConnected ? 'connected' : isConnecting ? 'connecting' : ''}`}
                  onClick={handleTogglePower}
                >
                  <ElectricLogo
                    src={POWER_ELECTRIC_SVG}
                    color={isConnecting ? '#fef08a' : isConnected ? '#bbf7d0' : '#ecc7ff'}
                    glowColor={isConnecting ? '#f59e0b' : isConnected ? '#22c55e' : '#ad6dff'}
                    scale={0.62}
                    intensity={isConnecting ? 1.2 : isConnected ? 1.15 : 0.92}
                    glow={isConnecting ? 1.2 : isConnected ? 1.15 : 0.85}
                    thickness={isConnected ? 1.65 : 1.4}
                    strands={isConnecting ? 5 : isConnected ? 4 : 3}
                    bend={isConnecting ? 0.85 : 0.55}
                    crackle={isConnecting ? 2.0 : isConnected ? 1.55 : 1.2}
                    arcs={isConnecting ? 1.6 : isConnected ? 1.1 : 0.55}
                    flicker={isConnecting ? 0.75 : 0.5}
                    fill={isConnected ? 0.25 : 0.08}
                    speed={isConnecting ? 4.2 : isConnected ? 2.6 : 1.7}
                    interactive={true}
                    cursorIntensity={0.85}
                    cursorRadius={90}
                    theme="dark"
                  />
                </button>
              </div>

              <div
                className={`power-status-caption ${
                  isConnecting ? 'connecting' : isConnected ? 'connected' : ''
                }`}
              >
                {isConnecting
                  ? 'HANDSHAKING · 암호화 키 교환 중...'
                  : isConnected
                  ? 'CONNECTED · 클릭하여 해제'
                  : 'DISCONNECTED · 클릭하여 연결 체험'}
              </div>

              <div
                className="mono app-timer"
                style={{ color: isConnected ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {formatDuration(uptimeSec)}
              </div>

              <button
                type="button"
                className="node-selector-pill"
                onClick={() => setTab('servers')}
              >
                <div className="node-selector-left">
                  <RegionCodeBadge region={selectedNode.region} />
                  <div className="node-selector-meta">
                    <span className="node-selector-name">{selectedNode.name}</span>
                    <span className="node-selector-sub mono">내부 할당 {selectedNode.internalIp}</span>
                  </div>
                </div>
                <div className="node-selector-right">
                  <SignalBars ms={selectedNode.pingMs} />
                  <span className="mono">{selectedNode.pingMs} ms</span>
                  <ChevronRightIcon size={15} />
                </div>
              </button>
            </div>

            <div className="app-metrics-grid">
              <SpotlightCard className="app-metric-card" spotlightColor={spotlightTint}>
                <div className="metric-head">
                  <span>외부 공인 IPv4</span>
                  <RefreshIcon size={13} spinning={isConnecting} />
                </div>
                <div className="metric-value mono">
                  {isConnected ? selectedNode.publicIp : '로컬 회선 사용 중'}
                </div>
                <div className="metric-sub">
                  {isConnected ? '전체 트래픽 라우팅 (Full-Tunnel)' : '암호화 터널 비활성'}
                </div>
              </SpotlightCard>

              <SpotlightCard className="app-metric-card" spotlightColor={spotlightTint}>
                <div className="metric-head">
                  <span className="metric-head-inline">
                    <ArrowDownIcon size={13} /> 다운로드
                  </span>
                  <svg width="76" height="22" viewBox="0 0 76 22" className="sparkline-svg">
                    <path
                      d={isConnected ? sparkPath : 'M0,20 L76,20'}
                      fill="none"
                      stroke={isConnected ? '#22c55e' : 'rgba(255,255,255,0.18)'}
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <div className="metric-value mono">
                  {isConnected ? `${rxMbps.toFixed(2)} MB/s` : '0 B/s'}
                </div>
                <div className="metric-sub mono">누적 {isConnected ? '2.65 GB' : '0.00 MB'}</div>
              </SpotlightCard>

              <SpotlightCard className="app-metric-card" spotlightColor={spotlightTint}>
                <div className="metric-head">
                  <span className="metric-head-inline">
                    <ArrowUpIcon size={13} /> 업로드
                  </span>
                </div>
                <div className="metric-value mono">
                  {isConnected ? `${txMbps.toFixed(2)} MB/s` : '0 B/s'}
                </div>
                <div className="metric-sub mono">누적 {isConnected ? '584.11 MB' : '0.00 MB'}</div>
              </SpotlightCard>
            </div>
          </>
        )}

        {tab === 'servers' && (
          <div className="app-subview">
            <div className="app-subview-header">
              <div>
                <div className="app-subview-title">VPN 게이트웨이</div>
                <div className="app-subview-desc">연결할 리전 노드를 선택하면 즉시 라우팅이 전환됩니다.</div>
              </div>
              <span className="app-subview-chip">4대륙 노드 온라인</span>
            </div>
            <div className="app-server-list">
              {DEMO_NODES.map((node) => {
                const active = node.id === selectedNode.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`app-server-row ${active ? 'active' : ''}`}
                    onClick={() => handleSelectNode(node.id)}
                  >
                    <div className="node-selector-left">
                      <RegionCodeBadge region={node.region} />
                      <div className="node-selector-meta">
                        <span className="node-selector-name">{node.name}</span>
                        <span className="node-selector-sub mono">{node.endpoint}</span>
                      </div>
                    </div>
                    <div className="node-selector-right">
                      <SignalBars ms={node.pingMs} />
                      <span className="mono">{node.pingMs} ms</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'devices' && (
          <div className="app-subview">
            <div className="app-subview-header">
              <div>
                <div className="app-subview-title">내 기기 (My Devices)</div>
                <div className="app-subview-desc">계정에 자동 발급된 WireGuard 키와 고정 내부 IP를 관리합니다.</div>
              </div>
              <span className="app-subview-chip">3대 등록됨</span>
            </div>
            <div className="app-server-list">
              {DEMO_DEVICES.map((dev) => (
                <div key={dev.ip} className="app-server-row static">
                  <div className="node-selector-left">
                    <span className={`status-dot ${dev.online ? 'online' : ''}`} />
                    <div className="node-selector-meta">
                      <span className="node-selector-name">{dev.name}</span>
                      <span className="node-selector-sub mono">
                        {dev.platform} · {dev.ip}
                      </span>
                    </div>
                  </div>
                  <span className="device-status-tag">{dev.lastSeen}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'admin' && (
          <div className="app-subview">
            <div className="app-subview-header">
              <div>
                <div className="app-subview-title">관리 콘솔 (Administrator)</div>
                <div className="app-subview-desc">지정된 관리자 계정에만 노출되는 컨트롤 플레인 관리 화면입니다.</div>
              </div>
              <span className="app-subview-chip">FastAPI + SQLite</span>
            </div>
            <div className="admin-demo-grid">
              <div className="admin-stat-box">
                <span className="metric-sub">활성 터널 피어</span>
                <strong className="mono">14 / 18</strong>
              </div>
              <div className="admin-stat-box">
                <span className="metric-sub">가동 노드</span>
                <strong className="mono">4 Regions</strong>
              </div>
              <div className="admin-stat-box">
                <span className="metric-sub">1회용 초대코드</span>
                <strong className="mono">3004-K9X2-PQ</strong>
              </div>
              <div className="admin-stat-box">
                <span className="metric-sub">미등록 피어 정리</span>
                <strong className="mono" style={{ color: '#4ade80' }}>정상 동기화</strong>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
