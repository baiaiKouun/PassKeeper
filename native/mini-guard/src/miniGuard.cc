// Native helpers for the desktop mini widget.
//
// Two small, independent capabilities share one module:
//   1. probe(): foreground-fullscreen and topmost-occlusion detection, so the
//      widget can hide while another app covers it or runs fullscreen.
//   2. setPressing()/beginMove(): drag the frameless window through the native
//      Windows move loop (the same loop Electron's -webkit-app-region uses),
//      which stays smooth across DPI boundaries and high refresh displays.
//
// Everything here is synchronous, stack-only, and Windows-only.

#include <node_api.h>

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>

#include <cmath>
#include <cstring>

namespace {

constexpr int STATE_NONE = 0;
constexpr int STATE_FULLSCREEN = 1;
constexpr int STATE_COVERED = 2;
constexpr int COVER_PERCENT = 60;
constexpr LONG FULLSCREEN_TOLERANCE = 2;

// Per-press drag anchor. The pointer press point is sampled here in physical
// screen pixel coordinates (GetCursorPos) rather than forwarded from the
// renderer, so mixed-DPI multi-monitor setups keep the grabbed spot anchored.
HWND gPressHwnd = nullptr;
POINT gPressPoint = {0, 0};
bool gPressActive = false;

HWND hwndFromValue(napi_env env, napi_value value) {
  void* data = nullptr;
  size_t length = 0;
  if (napi_get_buffer_info(env, value, &data, &length) != napi_ok || data == nullptr ||
      length < sizeof(HWND)) {
    return nullptr;
  }
  HWND hwnd = nullptr;
  std::memcpy(&hwnd, data, sizeof(HWND));
  return hwnd;
}

bool getArgBool(napi_env env, napi_value value) {
  bool result = false;
  if (napi_get_value_bool(env, value, &result) != napi_ok) return false;
  return result;
}

double getArgDouble(napi_env env, napi_value value, double fallback) {
  double result = fallback;
  if (napi_get_value_double(env, value, &result) != napi_ok) return fallback;
  return result;
}

napi_value makeInt(napi_env env, int value) {
  napi_value result = nullptr;
  napi_create_int32(env, value, &result);
  return result;
}

napi_value makeBool(napi_env env, bool value) {
  napi_value result = nullptr;
  napi_get_boolean(env, value, &result);
  return result;
}

// Desktop and taskbar windows should never count as "covering" or fullscreen.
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

// Visible frame bounds exclude the invisible resize border Windows reports in
// GetWindowRect for DWM-composited windows.
bool getVisibleBounds(HWND hwnd, RECT& bounds) {
  if (SUCCEEDED(DwmGetWindowAttribute(
          hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &bounds, sizeof(bounds)))) {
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

bool coversMonitor(HWND hwnd, LONG tolerance) {
  RECT window = {0, 0, 0, 0};
  if (!getVisibleBounds(hwnd, window)) return false;
  HMONITOR monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
  if (monitor == nullptr) return false;
  MONITORINFO info;
  info.cbSize = sizeof(info);
  if (!GetMonitorInfoW(monitor, &info)) return false;
  const RECT& screen = info.rcMonitor;
  return window.left <= screen.left + tolerance && window.top <= screen.top + tolerance &&
         window.right >= screen.right - tolerance &&
         window.bottom >= screen.bottom - tolerance;
}

// Returns STATE_* for the widget window `own`. The visible-rect ratios describe
// the capsule relative to the window (0..1) so the renderer's DIP layout can be
// mapped onto physical pixels without mixing coordinate systems.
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

  // 1. Another application running fullscreen in the foreground, but only
  //    when that fullscreen window shares screen space with the widget's
  //    capsule. A fullscreen app on another monitor must not hide the widget;
  //    only fullscreen content on the widget's own screen should (video
  //    playback, games, presentations...). Matching rects instead of monitor
  //    handles also covers windows that span several monitors.
  HWND foreground = GetForegroundWindow();
  if (foreground != nullptr && foreground != own && IsWindowVisible(foreground) &&
      !isShellWindow(foreground) && !isCloaked(foreground)) {
    DWORD foregroundPid = 0;
    GetWindowThreadProcessId(foreground, &foregroundPid);
    if (foregroundPid != ownPid && coversMonitor(foreground, FULLSCREEN_TOLERANCE)) {
      RECT fullscreen = {0, 0, 0, 0};
      RECT overlap = {0, 0, 0, 0};
      if (getVisibleBounds(foreground, fullscreen) &&
          IntersectRect(&overlap, &fullscreen, &visible)) {
        return STATE_FULLSCREEN;
      }
    }
  }

  // 2. A foreign window above us in z-order covering most of the capsule.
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
      const LONG coveredArea = rectArea(overlap);
      if (coveredArea * 100 >= visibleArea * COVER_PERCENT) return STATE_COVERED;
    }
  }

  return STATE_NONE;
}

// probe(hwndBuffer, xRatio, yRatio, widthRatio, heightRatio) -> 0 | 1 | 2
napi_value Probe(napi_env env, napi_callback_info info) {
  size_t argc = 5;
  napi_value args[5];
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 1) {
    return makeInt(env, STATE_NONE);
  }
  HWND own = hwndFromValue(env, args[0]);
  const double rx = argc > 1 ? getArgDouble(env, args[1], 0.0) : 0.0;
  const double ry = argc > 2 ? getArgDouble(env, args[2], 0.0) : 0.0;
  const double rw = argc > 3 ? getArgDouble(env, args[3], 1.0) : 1.0;
  const double rh = argc > 4 ? getArgDouble(env, args[4], 1.0) : 1.0;
  return makeInt(env, probeWindow(own, rx, ry, rw, rh));
}

// setPressing(hwndBuffer, pressing): remember where the current press began.
napi_value SetPressing(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 2) {
    return makeBool(env, false);
  }
  HWND hwnd = hwndFromValue(env, args[0]);
  const bool pressing = getArgBool(env, args[1]);
  if (pressing) {
    POINT cursor = {0, 0};
    if (GetCursorPos(&cursor) != FALSE) {
      gPressHwnd = hwnd;
      gPressPoint = cursor;
      gPressActive = true;
    }
  } else {
    gPressActive = false;
    gPressHwnd = nullptr;
  }
  return makeBool(env, true);
}

// beginMove(hwndBuffer): hands the held mouse drag to the Windows move loop and
// blocks until the user releases the button. The press point sampled by
// setPressing() is passed as the starting cursor point so the grabbed spot
// stays under the cursor instead of jumping by the drag threshold.
//
// `WM_SYSCOMMAND` with `SC_MOVE` (plus the 0x0002 caption flag, as title bars
// do it) is used rather than `WM_NCLBUTTONDOWN`/`HTCAPTION`: Chromium's window
// procedure consumes the latter without entering the modal move loop, while
// SC_MOVE is handled by DefWindowProc and starts the native loop reliably.
napi_value BeginMove(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 1) {
    return makeBool(env, false);
  }
  HWND hwnd = hwndFromValue(env, args[0]);
  if (hwnd == nullptr || !IsWindow(hwnd)) return makeBool(env, false);

  POINT point = {0, 0};
  if (gPressActive && gPressHwnd == hwnd) {
    point = gPressPoint;
  } else if (GetCursorPos(&point) == FALSE) {
    return makeBool(env, false);
  }

  gPressActive = false;
  gPressHwnd = nullptr;

  ReleaseCapture();
  SendMessageW(
      hwnd, WM_SYSCOMMAND, SC_MOVE | 0x0002,
      MAKELPARAM(point.x & 0xFFFF, point.y & 0xFFFF));
  return makeBool(env, true);
}

// focusWindow(hwndBuffer): brings a popup window to the foreground even while
// the shell still holds activation (for example the tray overflow flyout
// closing right after a right-click). Attaching to the foreground thread makes
// SetForegroundWindow pass the foreground lock. Returns whether `hwnd` ended
// up as the foreground window.
napi_value FocusWindow(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 1) {
    return makeBool(env, false);
  }
  HWND hwnd = hwndFromValue(env, args[0]);
  if (hwnd == nullptr || !IsWindow(hwnd)) return makeBool(env, false);

  const DWORD currentThread = GetCurrentThreadId();
  const DWORD targetThread = GetWindowThreadProcessId(hwnd, nullptr);
  const HWND foreground = GetForegroundWindow();
  const DWORD foregroundThread =
      foreground != nullptr ? GetWindowThreadProcessId(foreground, nullptr) : 0;

  bool attachedForeground = false;
  bool attachedTarget = false;
  if (foregroundThread != 0 && foregroundThread != currentThread &&
      foregroundThread != targetThread) {
    attachedForeground = AttachThreadInput(currentThread, foregroundThread, TRUE) != FALSE;
  }
  if (targetThread != 0 && targetThread != currentThread) {
    attachedTarget = AttachThreadInput(currentThread, targetThread, TRUE) != FALSE;
  }

  BringWindowToTop(hwnd);
  SetForegroundWindow(hwnd);
  SetFocus(hwnd);

  if (attachedTarget) AttachThreadInput(currentThread, targetThread, FALSE);
  if (attachedForeground) AttachThreadInput(currentThread, foregroundThread, FALSE);
  return makeBool(env, GetForegroundWindow() == hwnd);
}

}  // namespace

NAPI_MODULE_INIT() {
  napi_value probe = nullptr;
  napi_value setPressing = nullptr;
  napi_value beginMove = nullptr;
  napi_value focusWindow = nullptr;
  napi_create_function(env, "probe", NAPI_AUTO_LENGTH, Probe, nullptr, &probe);
  napi_create_function(env, "setPressing", NAPI_AUTO_LENGTH, SetPressing, nullptr, &setPressing);
  napi_create_function(env, "beginMove", NAPI_AUTO_LENGTH, BeginMove, nullptr, &beginMove);
  napi_create_function(env, "focusWindow", NAPI_AUTO_LENGTH, FocusWindow, nullptr, &focusWindow);
  napi_set_named_property(env, exports, "probe", probe);
  napi_set_named_property(env, exports, "setPressing", setPressing);
  napi_set_named_property(env, exports, "beginMove", beginMove);
  napi_set_named_property(env, exports, "focusWindow", focusWindow);
  return exports;
}
