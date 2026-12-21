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

double clampRatio(double value) {
  if (!(value >= 0.0)) return 0.0;
  if (value <= 1.0) return value;
  return 1.0;
}

LONG rectArea(const RECT& rect) {
  const LONG width = rect.right - rect.left;
  const LONG height = rect.bottom - rect.top;
  if (width <= 0 || height <= 0) return 0;
  return width * height;
}

bool coversMonitor(HWND hwnd, const RECT& screen, LONG tolerance) {
  if (IsZoomed(hwnd) && (GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) == WS_CAPTION)
    return false;
  RECT window = {0, 0, 0, 0};
  if (!getVisibleBounds(hwnd, window)) return false;
  return window.left <= screen.left + tolerance && window.top <= screen.top + tolerance &&
         window.right >= screen.right - tolerance && window.bottom >= screen.bottom - tolerance;
}

int probeWindow(HWND own, double xRatio, double yRatio, double widthRatio, double heightRatio) {
  if (own == nullptr || !IsWindow(own)) return STATE_NONE;

  DWORD ownPid = 0;
  GetWindowThreadProcessId(own, &ownPid);

  RECT self = {0, 0, 0, 0};
  if (!GetWindowRect(own, &self)) return STATE_NONE;
  const double windowWidth = static_cast<double>(self.right - self.left);
  const double windowHeight = static_cast<double>(self.bottom - self.top);
  RECT visible = self;
  if (windowWidth > 0.0 && windowHeight > 0.0) {
    const double rx = clampRatio(xRatio);
    const double ry = clampRatio(yRatio);
    const double rw = clampRatio(widthRatio);
    const double rh = clampRatio(heightRatio);
    if (rw > 0.0 && rh > 0.0) {
      visible.left = self.left + static_cast<LONG>(std::lround(windowWidth * rx));
      visible.top = self.top + static_cast<LONG>(std::lround(windowHeight * ry));
      visible.right = visible.left + static_cast<LONG>(std::lround(windowWidth * rw));
      visible.bottom = visible.top + static_cast<LONG>(std::lround(windowHeight * rh));
    }
  }
  const LONG visibleArea = rectArea(visible);

  POINT center = {self.left + (self.right - self.left) / 2,
                  self.top + (self.bottom - self.top) / 2};
  HMONITOR monitor = MonitorFromPoint(center, MONITOR_DEFAULTTONEAREST);
  MONITORINFO info = {};
  info.cbSize = sizeof(info);
  if (!GetMonitorInfoW(monitor, &info)) return STATE_NONE;

  HWND foreground = GetForegroundWindow();
  if (foreground != nullptr && foreground != own && IsWindowVisible(foreground) &&
      !isShellWindow(foreground) && !isCloaked(foreground)) {
    DWORD foregroundPid = 0;
    GetWindowThreadProcessId(foreground, &foregroundPid);
    if (foregroundPid != ownPid && coversMonitor(foreground, info.rcMonitor, FULLSCREEN_TOLERANCE))
      return STATE_FULLSCREEN;
  }

  if (foreground && MonitorFromWindow(foreground, MONITOR_DEFAULTTONEAREST) != monitor) {
    for (HWND h = GetTopWindow(nullptr); h; h = GetWindow(h, GW_HWNDNEXT)) {
      if (h == own || !IsWindowVisible(h) || IsIconic(h)) continue;
      RECT frame;
      if (!getVisibleBounds(h, frame) || !PtInRect(&frame, center)) continue;
      if (isShellWindow(h) || isCloaked(h) ||
          (GetWindowLongPtrW(h, GWL_EXSTYLE) & WS_EX_TRANSPARENT))
        continue;
      DWORD pid = 0;
      GetWindowThreadProcessId(h, &pid);
      if (pid != ownPid && coversMonitor(h, info.rcMonitor, FULLSCREEN_TOLERANCE))
        return STATE_FULLSCREEN;
      break;
    }
  }

  if (visibleArea > 0) {
    for (HWND h = GetWindow(own, GW_HWNDPREV); h != nullptr; h = GetWindow(h, GW_HWNDPREV)) {
      if (!IsWindowVisible(h) || IsIconic(h)) continue;
      if (isShellWindow(h) || isCloaked(h)) continue;
      DWORD pid = 0;
      GetWindowThreadProcessId(h, &pid);
      if (pid == ownPid) continue;
      RECT other = {0, 0, 0, 0};
      if (!getVisibleBounds(h, other)) continue;
      RECT overlap = {0, 0, 0, 0};
      if (!IntersectRect(&overlap, &other, &visible)) continue;
      if (MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST) != monitor &&
          !coversMonitor(h, info.rcMonitor, FULLSCREEN_TOLERANCE))
        continue;
      const LONG coveredArea = rectArea(overlap);
      if (coveredArea * 100 >= visibleArea * COVER_PERCENT) return STATE_COVERED;
    }
  }

  return STATE_NONE;
}
