!macro customInstall
  IfFileExists "$PROGRAMFILES64\WireGuard\wireguard.exe" wg_install_done
  IfFileExists "$PROGRAMFILES\WireGuard\wireguard.exe" wg_install_done
  IfFileExists "$INSTDIR\resources\wireguard\wireguard-amd64.msi" 0 wg_install_done
    DetailPrint "WireGuard Windows 드라이버 설치 중..."
    ExecWait '"$SYSDIR\msiexec.exe" /i "$INSTDIR\resources\wireguard\wireguard-amd64.msi" DO_NOT_LAUNCH=1 /qn /norestart' $0
  wg_install_done:
!macroend
