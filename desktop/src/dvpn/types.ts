import type { VpnNode } from '../types';

/** P2P 암호화 터널(myst) 또는 기존 클라우드 WireGuard */
export type TunnelKind = 'p2p' | 'cloud';

/** 포인트 원장 거래 유형 */
export type LedgerKind = 'bonus' | 'share' | 'p2p' | 'own';

export interface LedgerEntry {
  id: string;
  kind: LedgerKind;
  label: string;
  /** +적립 / -차감 / 0 (본인 기기) */
  delta: number;
  at: string;
}

export interface NodeQuality {
  kind: TunnelKind;
  rttMs: number | null;
  downMbps: number | null;
  upMbps: number | null;
  lossPct: number | null;
  /** 마지막 하트비트 이후 경과 초 (P2P 전용) */
  heartbeatAgoSec: number | null;
  /** 내가 소유한 노드 → 0 P */
  owned: boolean;
}

export interface DvpnNode {
  id: string;
  name: string;
  region: string;
  endpoint: string;
  quality: NodeQuality;
  /** 백엔드에 실제 존재하는 노드면 연결, 목(mock)이면 null */
  real: VpnNode | null;
}

export interface ProviderStats {
  consumers: number;
  sharedMb: number;
  earned: number;
}

export type NodeFilter = 'all' | 'p2p' | 'cloud';

/** 1 GB = 100 P (1,000 P ≈ 10 GB) */
export const POINTS_PER_GB = 100;
export const LOW_BALANCE_THRESHOLD = 50;
/** P2P 노드 품질 필터: 핑 200ms 초과 / 30초 이상 하트비트 누락이면 목록에서 제외 */
export const P2P_MAX_RTT_MS = 200;
export const P2P_MAX_HEARTBEAT_SEC = 30;
