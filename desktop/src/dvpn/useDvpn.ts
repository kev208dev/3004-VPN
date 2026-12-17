import { useCallback, useEffect, useRef, useState } from 'react';
import { MOCK_INITIAL_LEDGER } from './mock';
import { LedgerEntry, LedgerKind, POINTS_PER_GB, ProviderStats, TunnelKind } from './types';

const TICK_MS = 2000;
/** 틱당 이동량 (디자인 확인용으로 실제보다 빠르게 흐름) */
const SHARE_MB_PER_TICK = 12.5;
const P2P_MB_PER_TICK = 8;
const MB_PER_POINT = 1024 / POINTS_PER_GB; // ≈ 10.24 MB / P

export interface DvpnSession {
  usedMb: number;
  spent: number;
}

export interface DvpnPreview {
  tunnelKind: TunnelKind;
  noP2pNodes: boolean;
  /** 로컬 myst 미설치 상태 (실서비스에서는 myst 감지 결과로 대체) */
  mystMissing: boolean;
}

function nowLabel(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * dVPN 포인트·공유 모드 UI 상태 (목 데이터).
 * 백엔드 연동 시 이 훅 내부의 setInterval 시뮬레이션만 API 호출/웹소켓으로 바꾸면 됩니다.
 */
export function useDvpn(connected: boolean, onForceStop: () => void) {
  const [balance, setBalance] = useState(1000);
  const [ledger, setLedger] = useState<LedgerEntry[]>(MOCK_INITIAL_LEDGER);
  const [providerOn, setProviderOn] = useState(false);
  const [providerStats, setProviderStats] = useState<ProviderStats>({ consumers: 0, sharedMb: 0, earned: 0 });
  const [session, setSession] = useState<DvpnSession>({ usedMb: 0, spent: 0 });
  const [depleted, setDepleted] = useState(false);
  const [preview, setPreview] = useState<DvpnPreview>({ tunnelKind: 'cloud', noP2pNodes: false, mystMissing: false });
  const [direction, setDirection] = useState<'up' | 'down' | null>(null);

  const forceStopRef = useRef(onForceStop);
  forceStopRef.current = onForceStop;

  const pushLedger = useCallback((kind: LedgerKind, label: string, delta: number) => {
    setLedger((prev) =>
      [{ id: `l${Date.now()}${Math.random().toString(36).slice(2, 6)}`, kind, label, delta, at: nowLabel() }, ...prev].slice(0, 50)
    );
  }, []);

  const p2pActive = connected && preview.tunnelKind === 'p2p';

  // 공유(적립) 시뮬레이션
  useEffect(() => {
    if (!providerOn) return;
    const t = window.setInterval(() => {
      const earned = SHARE_MB_PER_TICK / MB_PER_POINT;
      setProviderStats((s) => ({
        consumers: 2 + Math.floor(Math.random() * 3),
        sharedMb: s.sharedMb + SHARE_MB_PER_TICK,
        earned: s.earned + earned,
      }));
      setBalance((b) => b + earned);
    }, TICK_MS);
    return () => window.clearInterval(t);
  }, [providerOn]);

  // P2P 사용(차감) 시뮬레이션
  useEffect(() => {
    if (!p2pActive) return;
    const t = window.setInterval(() => {
      const cost = P2P_MB_PER_TICK / MB_PER_POINT;
      setBalance((b) => {
        const next = b - cost;
        if (next <= 0) {
          setDepleted(true);
          window.setTimeout(() => forceStopRef.current(), 0);
          return 0;
        }
        return next;
      });
      setSession((s) => ({ usedMb: s.usedMb + P2P_MB_PER_TICK, spent: s.spent + cost }));
    }, TICK_MS);
    return () => window.clearInterval(t);
  }, [p2pActive]);

  // 잔액 증감 방향 표시 (헤더 배지 화살표)
  useEffect(() => {
    setDirection(p2pActive ? 'down' : providerOn ? 'up' : null);
  }, [p2pActive, providerOn]);

  // 연결이 끊기면 세션 정산 → 원장 기록
  const prevConnected = useRef(false);
  useEffect(() => {
    if (prevConnected.current && !connected) {
      setSession((s) => {
        if (s.spent > 0) pushLedger('p2p', `P2P 사용 ${(s.usedMb / 1024).toFixed(2)} GB`, -Number(s.spent.toFixed(1)));
        return { usedMb: 0, spent: 0 };
      });
    }
    prevConnected.current = connected;
  }, [connected, pushLedger]);

  const toggleProvider = useCallback(
    (next: boolean) => {
      setProviderOn(next);
      if (!next) {
        setProviderStats((s) => {
          if (s.earned > 0) pushLedger('share', `노드 공유 ${(s.sharedMb / 1024).toFixed(2)} GB`, Number(s.earned.toFixed(1)));
          return { consumers: 0, sharedMb: 0, earned: 0 };
        });
      } else {
        setDepleted(false);
      }
    },
    [pushLedger]
  );

  // ── 디자인 확인용 상태 강제 설정 (개발 모드 미리보기 바에서만 사용) ──
  const forceBalance = useCallback((v: number) => {
    setBalance(v);
    setDepleted(false);
  }, []);
  const triggerDepleted = useCallback(() => {
    setBalance(0);
    setDepleted(true);
  }, []);

  return {
    balance,
    ledger,
    providerOn,
    providerStats,
    session,
    depleted,
    direction,
    preview,
    setPreview,
    toggleProvider,
    dismissDepleted: () => setDepleted(false),
    forceBalance,
    triggerDepleted,
    p2pActive,
    availableGb: balance / POINTS_PER_GB,
  };
}
