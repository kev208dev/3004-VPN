import type { VpnNode } from '../types';
import {
  DvpnNode,
  LedgerEntry,
  NodeQuality,
  P2P_MAX_HEARTBEAT_SEC,
  P2P_MAX_RTT_MS,
} from './types';

/**
 * ⚠️ 디자인용 목(mock) 데이터입니다. 백엔드(포인트 원장 / P2P 노드 API) 연동 시
 * 이 파일의 데이터 소스를 api.ts 호출로 교체하세요.
 */

export const MOCK_INITIAL_LEDGER: LedgerEntry[] = [
  { id: 'l1', kind: 'bonus', label: '가입 초기 보너스', delta: 1000, at: '12.16 09:00' },
  { id: 'l2', kind: 'own', label: '본인 기기 연결 · 내 노드', delta: 0, at: '12.16 09:12' },
];

export const MOCK_P2P_NODES: DvpnNode[] = [
  {
    id: 'p2p-own-seoul',
    name: '서울 · 내 노드',
    region: 'KR',
    endpoint: 'myst://0x7a3f…c91e',
    real: null,
    quality: { kind: 'p2p', rttMs: 18, downMbps: 94, upMbps: 41, lossPct: 0.1, heartbeatAgoSec: 3, owned: true },
  },
  {
    id: 'p2p-busan-a',
    name: '부산 · 피어 A',
    region: 'KR',
    endpoint: 'myst://0x12bd…04aa',
    real: null,
    quality: { kind: 'p2p', rttMs: 36, downMbps: 72, upMbps: 28, lossPct: 0.4, heartbeatAgoSec: 8, owned: false },
  },
  {
    id: 'p2p-tokyo-b',
    name: '도쿄 · 피어 B',
    region: 'JP',
    endpoint: 'myst://0x9ce1…7d20',
    real: null,
    quality: { kind: 'p2p', rttMs: 64, downMbps: 55, upMbps: 19, lossPct: 1.1, heartbeatAgoSec: 12, owned: false },
  },
  {
    // 아래 두 노드는 필터 기준에 걸려 목록에서 제외되는 케이스 (핑 > 200ms / 하트비트 누락)
    id: 'p2p-frankfurt-c',
    name: '프랑크푸르트 · 피어 C',
    region: 'DE',
    endpoint: 'myst://0x41f0…be33',
    real: null,
    quality: { kind: 'p2p', rttMs: 240, downMbps: 31, upMbps: 9, lossPct: 3.8, heartbeatAgoSec: 5, owned: false },
  },
  {
    id: 'p2p-sydney-d',
    name: '시드니 · 피어 D',
    region: 'AU',
    endpoint: 'myst://0xaa07…12f4',
    real: null,
    quality: { kind: 'p2p', rttMs: 120, downMbps: 40, upMbps: 12, lossPct: 0.9, heartbeatAgoSec: 47, owned: false },
  },
];

/** 핑 200ms 초과 · 하트비트 30초 초과 누락 노드는 목록에서 제외 */
export function isEligibleP2p(q: NodeQuality): boolean {
  if (q.rttMs == null || q.rttMs > P2P_MAX_RTT_MS) return false;
  if (q.heartbeatAgoSec == null || q.heartbeatAgoSec > P2P_MAX_HEARTBEAT_SEC) return false;
  return true;
}

export function buildDvpnNodes(
  realNodes: VpnNode[],
  pings: Record<string, number | null>,
  p2pSource: DvpnNode[] = MOCK_P2P_NODES
): DvpnNode[] {
  const cloud: DvpnNode[] = realNodes.map((n) => ({
    id: n.id,
    name: n.name,
    region: n.region,
    endpoint: n.endpoint,
    real: n,
    quality: {
      kind: 'cloud',
      rttMs: pings[n.id] ?? null,
      downMbps: null,
      upMbps: null,
      lossPct: null,
      heartbeatAgoSec: null,
      owned: false,
    },
  }));
  return [...p2pSource.filter((p) => isEligibleP2p(p.quality)), ...cloud];
}
