bool isShellWindow(HWND hwnd) {
  wchar_t name[64];
  const int length = GetClassNameW(hwnd, name, 64);
  if (length <= 0) return false;
  static const wchar_t* const kShellClasses[] = {
      L"Progman",
      L"WorkerW",
      L"Shell_TrayWnd",
      L"Shell_SecondaryTrayWnd",
      L"NotifyIconOverflowWindow",
      L"TaskListThumbnailWnd",
      L"MultitaskingViewFrame",
      L"ForegroundStaging",
      L"Windows.UI.Core.CoreWindow",
  };
  for (const wchar_t* candidate : kShellClasses) {
    if (wcscmp(name, candidate) == 0) return true;
  }
  return false;
}

bool isCloaked(HWND hwnd) {
  DWORD cloaked = 0;
  const HRESULT hr = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &cloaked, sizeof(cloaked));
  return SUCCEEDED(hr) && cloaked != 0;
}

bool getVisibleBounds(HWND hwnd, RECT& bounds) {
  if (SUCCEEDED(
          DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &bounds, sizeof(bounds)))) {
    return true;
  }
  return GetWindowRect(hwnd, &bounds) != FALSE;
}

bool coversMonitor(HWND hwnd, const RECT& screen, LONG tolerance) {
  if (IsZoomed(hwnd) && (GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) == WS_CAPTION)
    return false;
  RECT window = {0, 0, 0, 0};
  if (!getVisibleBounds(hwnd, window)) return false;
  return window.left <= screen.left + tolerance && window.top <= screen.top + tolerance &&
         window.right >= screen.right - tolerance && window.bottom >= screen.bottom - tolerance;
}

static bool fullscreenOnMonitor(HMONITOR display) {
  static HWND lastFullscreen = nullptr;
  HWND active = GetForegroundWindow();
  HWND candidate = active && MonitorFromWindow(active, MONITOR_DEFAULTTONULL) == display
                       ? active
                       : lastFullscreen;
  lastFullscreen = nullptr;
  if (!candidate || MonitorFromWindow(candidate, MONITOR_DEFAULTTONULL) != display ||
      !IsWindowVisible(candidate) || IsIconic(candidate) || isShellWindow(candidate) ||
      isCloaked(candidate) || (GetWindowLongPtrW(candidate, GWL_EXSTYLE) & WS_EX_TRANSPARENT))
    return false;

  DWORD pid = 0;
  GetWindowThreadProcessId(candidate, &pid);
  if (!pid || pid == GetCurrentProcessId()) return false;

  MONITORINFO info = {};
  info.cbSize = sizeof(info);
  if (!GetMonitorInfoW(display, &info) ||
      !coversMonitor(candidate, info.rcMonitor, FULLSCREEN_TOLERANCE))
    return false;

  lastFullscreen = candidate;
  return true;
}
