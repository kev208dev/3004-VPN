import React, { useEffect, useState } from 'react';
import { RegionCodeBadge, SignalBars } from '../icons';
import {
  DvpnNode,
  LedgerEntry,
  LedgerKind,
  LOW_BALANCE_THRESHOLD,
  NodeFilter,
  ProviderStats,
  TunnelKind,
} from './types';
import './dvpn.css';

/* ───────────── 브랜드 ───────────── */

/** 3004 VPN(방패) 로고와 구분되는 노드 메시 심볼 */
export const DvpnMark: React.FC<{ size?: number }> = ({ size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden>
    <rect x="2" y="2" width="36" height="36" rx="9" fill="#0E1519" stroke="rgba(34,211,238,0.35)" />
    <path d="M20 10 L11 25 M20 10 L29 25 M11 25 L29 25" stroke="#22D3EE" strokeWidth="1.8" strokeLinejoin="round" opacity="0.65" />
    <circle cx="20" cy="10" r="3.4" fill="#22D3EE" />
    <circle cx="11" cy="25" r="3.4" fill="#F4F4F5" />
    <circle cx="29" cy="25" r="3.4" fill="#F4F4F5" />
    <circle cx="20" cy="31" r="2" fill="#22C55E" />
  </svg>
);


/* ───────────── 포인트 포맷 ───────────── */

export const fmtPoints = (p: number) =>
  p.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const KIND_META: Record<LedgerKind, { tag: string; cls: string }> = {
  bonus: { tag: '초기 보너스', cls: 'bonus' },
  share: { tag: '노드 공유 적립', cls: 'share' },
  p2p: { tag: 'P2P 차감', cls: 'p2p' },
  own: { tag: '본인 기기 연결', cls: 'own' },
};

/* ───────────── 헤더 포인트 배지 ───────────── */

export const PointsBadge: React.FC<{
  balance: number;
  direction: 'up' | 'down' | null;
  onClick: () => void;
}> = ({ balance, direction, onClick }) => {
  const low = balance < LOW_BALANCE_THRESHOLD;
  return (
    <button
      type="button"
      className={`points-badge ${low ? 'low' : ''} ${direction ?? ''}`}
      onClick={onClick}
      title="포인트 원장 열기"
    >
      <span className="points-badge__coin">P</span>
      <span className="mono points-badge__val">{fmtPoints(balance)}</span>
      {direction && <span className="points-badge__dir">{direction === 'up' ? '▲' : '▼'}</span>}
    </button>
  );
};

/* ───────────── 포인트 원장 모달 ───────────── */

export const LedgerModal: React.FC<{
  open: boolean;
  balance: number;
  availableGb: number;
  ledger: LedgerEntry[];
  onClose: () => void;
}> = ({ open, balance, availableGb, ledger, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="dvpn-overlay" onClick={onClose}>
      <div className="dvpn-modal" role="dialog" aria-label="포인트 원장" onClick={(e) => e.stopPropagation()}>
        <div className="dvpn-modal__head">
          <div className="dvpn-modal__title">포인트 원장</div>
          <button type="button" className="icon-action-btn" onClick={onClose} aria-label="닫기">✕</button>
        </div>
        <div className="ledger-summary">
          <div className="ledger-summary__bal mono">{fmtPoints(balance)} <span>P</span></div>
          <div className="ledger-summary__sub">약 {availableGb.toFixed(1)} GB 사용 가능</div>
        </div>
        <div className="ledger-list">
          {ledger.map((e) => {
            const meta = KIND_META[e.kind];
            return (
              <div className="ledger-row" key={e.id}>
                <span className={`ledger-tag ${meta.cls}`}>{meta.tag}</span>
                <div className="ledger-row__main">
                  <div className="ledger-row__label">{e.label}</div>
                  <div className="ledger-row__at mono">{e.at}</div>
                </div>
                <div className={`ledger-row__delta mono ${e.delta > 0 ? 'plus' : e.delta < 0 ? 'minus' : ''}`}>
                  {e.delta > 0 ? '+' : ''}{fmtPoints(e.delta)} P
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ───────────── 잔액 부족 배너 / 강제 종료 다이얼로그 ───────────── */

export const LowBalanceBanner: React.FC<{ balance: number; onShare: () => void }> = ({ balance, onShare }) => (
  <div className="vpn-conflict-banner dvpn-low-banner">
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      <span className="conflict-dot" />
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: '#fde68a' }}>
          포인트가 {fmtPoints(balance)} P 남았어요
        </div>
        <div style={{ fontSize: 11.5, color: 'rgba(254, 243, 199, 0.72)' }}>
          {LOW_BALANCE_THRESHOLD} P 미만이면 P2P 연결이 곧 자동 종료됩니다.
        </div>
      </div>
    </div>
    <button type="button" className="btn-conflict-action" onClick={onShare}>공유 모드 켜기</button>
  </div>
);

export const DepletedDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onShare: () => void;
}> = ({ open, onClose, onShare }) => {
  if (!open) return null;
  return (
    <div className="dvpn-overlay" onClick={onClose}>
      <div className="dvpn-modal dvpn-modal--narrow" role="alertdialog" onClick={(e) => e.stopPropagation()}>
        <div className="depleted-icon">!</div>
        <div className="dvpn-modal__title" style={{ textAlign: 'center' }}>포인트를 모두 사용했어요</div>
        <p className="depleted-desc">
          잔액이 0 P가 되어 P2P 연결을 종료했습니다. 노드 공유 모드를 켜서 포인트를 적립하면 다시 사용할 수 있어요.
        </p>
        <button type="button" className="dvpn-btn primary" onClick={onShare}>공유 모드 켜서 포인트 적립하기</button>
        <button type="button" className="dvpn-btn ghost" onClick={onClose}>닫기</button>
      </div>
    </div>
  );
};

/* ───────────── 홈: 터널 모드 / 세션 사용량 ───────────── */

export const SessionUsage: React.FC<{ usedMb: number; spent: number }> = ({ usedMb, spent }) => (
  <div className="session-usage mono">
    <span>이번 세션 {usedMb >= 1024 ? `${(usedMb / 1024).toFixed(2)} GB` : `${usedMb.toFixed(0)} MB`}</span>
    <span className="session-usage__sep">·</span>
    <span className="session-usage__cost">−{fmtPoints(spent)} P</span>
  </div>
);

const ShieldIcon: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l8 3v6c0 4.5-3.2 8.2-8 9-4.8-.8-8-4.5-8-9V6l8-3z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);

export const ProtectionHookNote: React.FC<{ text: string; tone?: 'info' | 'ok' }> = ({ text, tone = 'info' }) => (
  <div className={`hook-note ${tone}`}>
    {tone === 'ok' && <ShieldIcon />}
    <span>{text}</span>
  </div>
);

/* ───────────── Provider 공유 모드 카드 ───────────── */

export const ProviderCard: React.FC<{
  on: boolean;
  stats: ProviderStats;
  mystMissing: boolean;
  onRequestToggle: (next: boolean) => void;
}> = ({ on, stats, mystMissing, onRequestToggle }) => (
  <section className={`provider-card ${on ? 'on' : ''}`}>
    <div className="provider-card__head">
      <div>
        <div className="provider-card__title">노드 공유 모드</div>
        <div className="provider-card__desc">
          <span>내 회선을 공유하고 포인트를 적립해요</span>
          {on && (
            <span className="provider-card__guard"><span aria-hidden="true">·</span><ShieldIcon />방화벽 가드 켜짐</span>
          )}
        </div>
      </div>
      <div className="provider-card__right">
        <label className="dvpn-switch" aria-label="노드 공유 모드">
          <input type="checkbox" checked={on} disabled={mystMissing} onChange={(e) => onRequestToggle(e.target.checked)} />
          <span className="dvpn-switch__slider" />
        </label>
      </div>
    </div>

    {mystMissing && (
      <div className="provider-notice">
        <strong>로컬 myst가 설치되어 있지 않아요.</strong>
        <span>공유 모드를 쓰려면 Mysterium 노드 설치와 OS 방화벽 권한(macOS는 헬퍼 등록)이 필요합니다.</span>
      </div>
    )}

    <div className="provider-metrics">
      <div className="provider-metric"><div className="provider-metric__k">연결된 소비자</div><div className="provider-metric__v mono">{on ? stats.consumers : 0}<small>명</small></div></div>
      <div className="provider-metric"><div className="provider-metric__k">공유 트래픽</div><div className="provider-metric__v mono">{stats.sharedMb.toFixed(1)}<small>MB</small></div></div>
      <div className="provider-metric"><div className="provider-metric__k">이번 세션 적립</div><div className="provider-metric__v mono plus">+{fmtPoints(stats.earned)}<small>P</small></div></div>
    </div>
  </section>
);

export const ProviderSafetyModal: React.FC<{
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ open, onCancel, onConfirm }) => {
  const [checked, setChecked] = useState(false);
  useEffect(() => { if (!open) setChecked(false); }, [open]);
  if (!open) return null;
  return (
    <div className="dvpn-overlay" onClick={onCancel}>
      <div className="dvpn-modal" role="dialog" aria-label="노드 공유 안전 안내" onClick={(e) => e.stopPropagation()}>
        <div className="dvpn-modal__title">공유를 시작하기 전에 확인해 주세요</div>
        <p className="depleted-desc" style={{ textAlign: 'left' }}>
          다른 사용자의 트래픽이 내 회선을 거쳐 나갑니다. 남용을 막기 위해 아래 방화벽 규칙이 자동으로 적용돼요.
        </p>
        <ul className="safety-list">
          <li><span className="safety-list__ico">⛔</span><div><b>SMTP 차단</b><span>25 · 465 · 587 포트 (스팸 메일 발송 방지)</span></div></li>
          <li><span className="safety-list__ico">⛔</span><div><b>토렌트 / DHT 차단</b><span>P2P 파일 공유 트래픽 (저작권 분쟁 방지)</span></div></li>
          <li><span className="safety-list__ico">🛡</span><div><b>방화벽 가드 상시 표시</b><span>공유 중에는 카드에 항상 활성 상태가 표시돼요</span></div></li>
        </ul>
        <label className="safety-check">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>위 내용을 확인했고 공유 모드를 켤게요</span>
        </label>
        <div className="dvpn-modal__actions">
          <button type="button" className="dvpn-btn ghost" onClick={onCancel}>취소</button>
          <button type="button" className="dvpn-btn primary" disabled={!checked} onClick={onConfirm}>공유 시작</button>
        </div>
      </div>
    </div>
  );
};

/* ───────────── 노드 목록: 필터 / 품질 / 빈 상태 ───────────── */

export const NodeFilterChips: React.FC<{
  value: NodeFilter;
  onChange: (v: NodeFilter) => void;
  counts: Record<NodeFilter, number>;
}> = ({ value, onChange, counts }) => (
  <div className="node-filter" role="tablist">
    {([['all', '전체'], ['p2p', 'P2P 노드'], ['cloud', '클라우드']] as [NodeFilter, string][]).map(([id, label]) => (
      <button key={id} type="button" role="tab" aria-selected={value === id} className={`node-filter__chip ${value === id ? 'active' : ''}`} onClick={() => onChange(id)}>
        {label}<span className="mono">{counts[id]}</span>
      </button>
    ))}
  </div>
);

export const NodeQualityMeta: React.FC<{ node: DvpnNode; loading?: boolean }> = ({ node, loading }) => {
  const q = node.quality;
  const isP2p = q.kind === 'p2p';
  return (
    <>
      <span className="node-cell r mono">{loading ? '...' : q.rttMs != null ? `${q.rttMs} ms` : '—'}</span>
      <span className={`node-cell r mono ${isP2p && q.lossPct != null && q.lossPct >= 1 ? 'warn' : ''} ${isP2p ? '' : 'dim'}`} title="패킷 손실률">
        {isP2p && q.lossPct != null ? `${q.lossPct.toFixed(1)}%` : '—'}
      </span>
      <span className={`node-cell r mono ${isP2p ? '' : 'dim'}`} title="다운로드 / 업로드 (Mbps)">
        {isP2p ? `${q.downMbps ?? '—'} / ${q.upMbps ?? '—'}` : '—'}
      </span>
      <span className="node-cell node-signal"><SignalBars ms={q.rttMs} /></span>
      <span className={`node-cell r mono node-cost ${q.owned ? 'own' : ''}`}>
        {!isP2p ? '무료' : q.owned ? '0 P' : '1 P / 10 MB'}
      </span>
    </>
  );
};

export const EmptyP2pState: React.FC<{ onShowCloud: () => void }> = ({ onShowCloud }) => (
  <div className="empty-p2p">
    <div className="empty-p2p__ico">
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="5" r="2.2" /><circle cx="5" cy="18" r="2.2" /><circle cx="19" cy="18" r="2.2" /><path d="M11 7l-5 9M13 7l5 9M7.3 18h9.4" strokeDasharray="2 3" /></svg>
    </div>
    <div className="empty-p2p__title">지금 연결할 수 있는 P2P 노드가 없어요</div>
    <div className="empty-p2p__desc">
      핑이 200ms를 넘거나 30초 이상 하트비트가 없는 노드는 품질 보호를 위해 목록에서 제외돼요.
    </div>
    <button type="button" className="dvpn-btn ghost" onClick={onShowCloud}>클라우드 노드 보기</button>
  </div>
);

export { RegionCodeBadge };

/* ───────────── 개발 모드 전용: 상태 미리보기 바 ───────────── */

export const DvpnPreviewBar: React.FC<{
  tunnelKind: TunnelKind;
  noP2pNodes: boolean;
  mystMissing: boolean;
  onTunnelKind: (k: TunnelKind) => void;
  onNoP2p: (v: boolean) => void;
  onMystMissing: (v: boolean) => void;
  onBalance: (v: number) => void;
  onDepleted: () => void;
}> = (p) => {
  // 하단 고정 바가 콘텐츠를 가리지 않도록 여백 확보
  useEffect(() => {
    document.body.classList.add('has-preview-bar');
    return () => document.body.classList.remove('has-preview-bar');
  }, []);
  return (
  <div className="preview-bar">
    <span className="preview-bar__label">UI 미리보기</span>
    <button type="button" onClick={() => p.onTunnelKind(p.tunnelKind === 'p2p' ? 'cloud' : 'p2p')}>
      터널: {p.tunnelKind === 'p2p' ? 'P2P' : 'Cloud'}
    </button>
    <button type="button" onClick={() => p.onBalance(1000)}>잔액 1,000</button>
    <button type="button" onClick={() => p.onBalance(42)}>잔액 42 (경고)</button>
    <button type="button" onClick={p.onDepleted}>잔액 0 (STOP)</button>
    <button type="button" onClick={() => p.onNoP2p(!p.noP2pNodes)}>P2P 노드 {p.noP2pNodes ? '없음' : '있음'}</button>
    <button type="button" onClick={() => p.onMystMissing(!p.mystMissing)}>myst {p.mystMissing ? '미설치' : '설치됨'}</button>
  </div>
  );
};
