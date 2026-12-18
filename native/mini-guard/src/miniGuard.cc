#include <node_api.h>

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <commctrl.h>

#include <cmath>
#include <cstring>

namespace {

constexpr int STATE_NONE = 0;
constexpr int STATE_FULLSCREEN = 1;
constexpr int STATE_COVERED = 2;
constexpr int COVER_PERCENT = 60;
constexpr LONG FULLSCREEN_TOLERANCE = 2;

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

bool coversMonitor(HWND hwnd, LONG tolerance) {
  if (IsZoomed(hwnd) && (GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) == WS_CAPTION)
    return false;
  RECT window = {0, 0, 0, 0};
  if (!getVisibleBounds(hwnd, window)) return false;
  HMONITOR monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
  if (monitor == nullptr) return false;
  MONITORINFO info;
  info.cbSize = sizeof(info);
  if (!GetMonitorInfoW(monitor, &info)) return false;
  const RECT& screen = info.rcMonitor;
  return window.left <= screen.left + tolerance && window.top <= screen.top + tolerance &&
         window.right >= screen.right - tolerance && window.bottom >= screen.bottom - tolerance;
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

  POINT center = {visible.left + (visible.right - visible.left) / 2,
                  visible.top + (visible.bottom - visible.top) / 2};
  if (foreground && MonitorFromWindow(foreground, MONITOR_DEFAULTTONEAREST) !=
                        MonitorFromPoint(center, MONITOR_DEFAULTTONEAREST)) {
    for (HWND h = GetTopWindow(nullptr); h; h = GetWindow(h, GW_HWNDNEXT)) {
      if (h == own || !IsWindowVisible(h) || IsIconic(h)) continue;
      RECT frame;
      if (!getVisibleBounds(h, frame) || !PtInRect(&frame, center)) continue;
      if (isShellWindow(h) || isCloaked(h) ||
          (GetWindowLongPtrW(h, GWL_EXSTYLE) & WS_EX_TRANSPARENT))
        continue;
      DWORD pid = 0;
      GetWindowThreadProcessId(h, &pid);
      if (pid != ownPid && coversMonitor(h, FULLSCREEN_TOLERANCE)) return STATE_FULLSCREEN;
      break;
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

HWND watched = nullptr;
HWINEVENTHOOK hooks[4] = {};
UINT visibilityMessage = 0;
UINT moveMessage = 0;
UINT endedMessage = 0;
double grabX = 0;
double grabY = 0;
HWND moving = nullptr;

void stopWatching(void*) {
  watched = nullptr;
  for (auto& hook : hooks) {
    if (hook) UnhookWinEvent(hook);
    hook = nullptr;
  }
}

void CALLBACK visibilityChanged(HWINEVENTHOOK, DWORD event, HWND hwnd, LONG object, LONG child,
                                DWORD, DWORD) {
  if (!watched || !hwnd || hwnd == watched) return;
  if (event >= EVENT_OBJECT_CREATE) {
    if (object != OBJID_WINDOW || child != CHILDID_SELF || GetAncestor(hwnd, GA_ROOT) != hwnd)
      return;
    if (event == EVENT_OBJECT_LOCATIONCHANGE && hwnd != GetForegroundWindow() &&
        MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL) !=
            MonitorFromWindow(watched, MONITOR_DEFAULTTONEAREST))
      return;
  }
  PostMessageW(watched, visibilityMessage, 0, 0);
}

napi_value Watch(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  stopWatching(nullptr);
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || !argc)
    return makeInt(env, 0);
  HWND hwnd = hwndFromValue(env, args[0]);
  if (!hwnd || !IsWindow(hwnd)) return makeInt(env, 0);
  if (!visibilityMessage) visibilityMessage = RegisterWindowMessageW(L"PassKeeper.Mini.Visibility");
  if (!visibilityMessage) return makeInt(env, 0);
  watched = hwnd;
  auto subscribe = [](DWORD first, DWORD last) {
    return SetWinEventHook(first, last, nullptr, visibilityChanged, 0, 0,
                           WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
  };
  hooks[0] = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, nullptr,
                             visibilityChanged, 0, 0, WINEVENT_OUTOFCONTEXT);
  hooks[1] = subscribe(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND);
  hooks[2] = subscribe(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE);
  hooks[3] = subscribe(EVENT_OBJECT_SHOW, EVENT_OBJECT_HIDE);
  for (auto hook : hooks) {
    if (!hook) {
      stopWatching(nullptr);
      return makeInt(env, 0);
    }
  }
  return makeInt(env, visibilityMessage);
}

void alignToCursor(RECT& bounds, POINT cursor) {
  const LONG width = bounds.right - bounds.left;
  const LONG height = bounds.bottom - bounds.top;
  bounds.left = cursor.x - std::lround(width * grabX);
  bounds.top = cursor.y - std::lround(height * grabY);
  bounds.right = bounds.left + width;
  bounds.bottom = bounds.top + height;
}

LRESULT CALLBACK moveProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam, UINT_PTR id,
                          DWORD_PTR) {
  if (message == moveMessage && moving == hwnd) {
    POINT cursor;
    if (IsWindowVisible(hwnd) && (GetAsyncKeyState(VK_LBUTTON) & 0x8000) && GetCursorPos(&cursor)) {
      RECT bounds;
      if (GetWindowRect(hwnd, &bounds)) {
        alignToCursor(bounds, cursor);
        SetWindowPos(hwnd, nullptr, bounds.left, bounds.top, 0, 0,
                     SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
      }
      ReleaseCapture();
      SendMessageW(hwnd, WM_SYSCOMMAND, SC_MOVE | 0x0002, MAKELPARAM(cursor.x, cursor.y));
    }
    RemoveWindowSubclass(hwnd, moveProc, id);
    moving = nullptr;
    PostMessageW(hwnd, endedMessage, 0, 0);
    return 0;
  }
  if (message == WM_MOVING && lParam) {
    POINT cursor;
    RECT* bounds = reinterpret_cast<RECT*>(lParam);
    if (GetCursorPos(&cursor)) {
      alignToCursor(*bounds, cursor);
      return TRUE;
    }
  }
  if (message == WM_NCDESTROY) {
    RemoveWindowSubclass(hwnd, moveProc, id);
    moving = nullptr;
  }
  return DefSubclassProc(hwnd, message, wParam, lParam);
}

napi_value BeginMove(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  if (moving || napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 3)
    return makeInt(env, 0);
  HWND hwnd = hwndFromValue(env, args[0]);
  if (!hwnd || GetWindowThreadProcessId(hwnd, nullptr) != GetCurrentThreadId())
    return makeInt(env, 0);
  if (!moveMessage) moveMessage = RegisterWindowMessageW(L"PassKeeper.Mini.Move");
  if (!endedMessage) endedMessage = RegisterWindowMessageW(L"PassKeeper.Mini.End");
  if (!moveMessage || !endedMessage || !SetWindowSubclass(hwnd, moveProc, 1, 0))
    return makeInt(env, 0);
  grabX = clampRatio(getArgDouble(env, args[1], 0.5));
  grabY = clampRatio(getArgDouble(env, args[2], 0.5));
  moving = hwnd;
  if (!PostMessageW(hwnd, moveMessage, 0, 0)) {
    RemoveWindowSubclass(hwnd, moveProc, 1);
    moving = nullptr;
    return makeInt(env, 0);
  }
  return makeInt(env, endedMessage);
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
  napi_add_env_cleanup_hook(env, stopWatching, nullptr);
  napi_value probe = nullptr;
  napi_value watch = nullptr;
  napi_value beginMove = nullptr;
  napi_value focusWindow = nullptr;
  napi_create_function(env, "probe", NAPI_AUTO_LENGTH, Probe, nullptr, &probe);
  napi_create_function(env, "watch", NAPI_AUTO_LENGTH, Watch, nullptr, &watch);
  napi_create_function(env, "beginMove", NAPI_AUTO_LENGTH, BeginMove, nullptr, &beginMove);
  napi_create_function(env, "focusWindow", NAPI_AUTO_LENGTH, FocusWindow, nullptr, &focusWindow);
  napi_set_named_property(env, exports, "probe", probe);
  napi_set_named_property(env, exports, "watch", watch);
  napi_set_named_property(env, exports, "beginMove", beginMove);
  napi_set_named_property(env, exports, "focusWindow", focusWindow);
  return exports;
}
