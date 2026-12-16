/**
 * 3004 dVPN 기능 스위치.
 *
 * - 개발 서버(npm run dev)에서는 항상 켜집니다.
 * - 배포 빌드에서는 기본이 꺼져 있고(기존 3004 VPN 화면 그대로), 빌드할 때
 *   환경변수 VITE_DVPN=1 을 주면 켜집니다. 예) VITE_DVPN=1 npm run build
 *
 * 포인트·노드·원장은 아직 목(mock) 데이터이므로 백엔드 연동 전에는 켜지 마세요.
 */
export const DVPN_ENABLED: boolean =
  import.meta.env.DEV || import.meta.env.VITE_DVPN === '1';
