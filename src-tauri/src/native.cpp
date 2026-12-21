#define UNICODE
#define NOMINMAX
#include <dwmapi.h>
#include <gdiplus.h>
#include <shellscalingapi.h>
#include <windows.h>
#include <windowsx.h>

#include <algorithm>
#include <cmath>
#include <string>
using namespace Gdiplus;
constexpr int STATE_NONE = 0, STATE_FULLSCREEN = 1, STATE_COVERED = 2, COVER_PERCENT = 60;
constexpr LONG FULLSCREEN_TOLERANCE = 2;
#include "guard.h"

static HWND mini, popup;
static ULONG_PTR token;
static UINT wake;
static void (*action)(int);
static std::wstring ini;
static bool enabled, dark, expanded, press, drag, rightSide, miniMenu;
static int mode, hover = -1, pressed = -1;
static POINT center, offset, start, menuPoint;
constexpr float MINI_SCALE = 42.f / 48.f;
static float scale = 1, menuScale = 1, extent, from;
static ULONGLONG began, hiddenAt;
static HWINEVENTHOOK foreground;
static HMONITOR monitor(POINT p) { return MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST); }
static RECT work(POINT p) {
  MONITORINFO m = {sizeof(m)};
  GetMonitorInfo(monitor(p), &m);
  return m.rcWork;
}
static float dpi(POINT p) {
  UINT x = 96, y = 96;
  GetDpiForMonitor(monitor(p), MDT_EFFECTIVE_DPI, &x, &y);
  return x / 96.f;
}
static int px(float v, float s) { return (int)std::lround(v * s); }
static void place() {
  scale = dpi(center) * MINI_SCALE;
  RECT area = work(center);
  int r = px(24, scale);
  center.x = std::clamp<LONG>(center.x, area.left + r, area.right - r);
  center.y = std::clamp<LONG>(center.y, area.top + r, area.bottom - r);
  rightSide = center.x - area.left < px(112, scale);
}
static void roundBox(Graphics& g, Color color, float x, float y, float w, float h, float r) {
  GraphicsPath path;
  float d = r * 2;
  path.AddArc(x, y, d, d, 180.f, 90.f);
  path.AddArc(x + w - d, y, d, d, 270.f, 90.f);
  path.AddArc(x + w - d, y + h - d, d, d, 0.f, 90.f);
  path.AddArc(x, y + h - d, d, d, 90.f, 90.f);
  path.CloseFigure();
  SolidBrush brush(color);
  g.FillPath(&brush, &path);
}
static Color ink() { return dark ? Color(255, 214, 210, 196) : Color(255, 93, 95, 85); }
static Color surface() { return dark ? Color(255, 48, 56, 49) : Color(255, 252, 250, 245); }
static void box(Graphics& g, float w, float h, float r) {
  roundBox(g, dark ? Color(255, 78, 83, 76) : Color(255, 224, 218, 206), 12, 11, w, h, r);
  roundBox(g, surface(), 12.8f, 11.8f, w - 1.6f, h - 1.6f, r - .8f);
}
static void glyph(Graphics& g, int code, float x, float y, float size) {
  auto state = g.Save();
  g.TranslateTransform(x, y);
  g.ScaleTransform(size / 24, size / 24);
  Pen p(ink(), 1.8f);
  p.SetStartCap(LineCapRound);
  p.SetEndCap(LineCapRound);
  p.SetLineJoin(LineJoinRound);
  SolidBrush brush(ink());
  if (code == 0) {
    g.DrawArc(&p, -4, -9, 8, 10, 180, 180);
    g.DrawLine(&p, -4, -4, -4, -2);
    g.DrawLine(&p, 4, -4, 4, -2);
    GraphicsPath b;
    b.AddArc(-7, -2, 6, 6, 180, 90);
    b.AddArc(1, -2, 6, 6, 270, 90);
    b.AddArc(1, 2, 6, 6, 0, 90);
    b.AddArc(-7, 2, 6, 6, 90, 90);
    b.CloseFigure();
    g.DrawPath(&p, &b);
    g.FillEllipse(&brush, -1.2f, 1.f, 2.4f, 2.4f);
    g.DrawLine(&p, 0, 2, 0, 4);
  } else if (code == 1) {
    g.DrawEllipse(&p, -8, -8, 8, 8);
    g.DrawLine(&p, -1, -1, 8, 8);
    g.DrawLine(&p, 4, 4, 7, 1);
    g.DrawLine(&p, 7, 7, 9, 5);
  } else if (code == 2) {
    g.DrawRectangle(&p, -10, -7, 20, 14);
    g.DrawLine(&p, -10, -2, 10, -2);
    g.DrawLine(&p, -6, 3, -3, 3);
  } else if (code == 3) {
    g.DrawEllipse(&p, -7, -7, 14, 14);
    g.DrawEllipse(&p, -2, -2, 4, 4);
    for (int i = 0; i < 8; i++) {
      g.DrawLine(&p, 0, -7, 0, -10);
      g.RotateTransform(45);
    }
  } else if (code == 4) {
    g.DrawArc(&p, -8, -8, 16, 16, -55, 290);
    g.DrawLine(&p, 0, -10, 0, 0);
  } else if (code == 5) {
    g.DrawEllipse(&p, -10, -6, 20, 12);
    g.DrawEllipse(&p, -2, -2, 4, 4);
    g.DrawLine(&p, -9, -9, 9, 9);
  }
  g.Restore(state);
}
static int count() { return miniMenu ? 2 : 3; }
static void paint(bool menu) {
  float s = menu ? menuScale : scale;
  float width = menu ? 160 : 48 + extent, height = menu ? count() * 36.f + 14 : 48;
  int w = px(width + 24, s), h = px(height + 26, s);
  POINT at = menu ? menuPoint
                  : POINT{center.x - px(36 + (rightSide ? 0 : extent), s), center.y - px(35, s)};
  HDC dc = CreateCompatibleDC(nullptr);
  BITMAPINFO bi = {};
  bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bi.bmiHeader.biWidth = w;
  bi.bmiHeader.biHeight = -h;
  bi.bmiHeader.biPlanes = 1;
  bi.bmiHeader.biBitCount = 32;
  void* pixels = nullptr;
  auto bitmap = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, &pixels, nullptr, 0);
  if (!bitmap) {
    DeleteDC(dc);
    return;
  }
  auto old = SelectObject(dc, bitmap);
  {
    Bitmap image(w, h, w * 4, PixelFormat32bppPARGB, (BYTE*)pixels);
    Graphics g(&image);
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    g.Clear(Color(0, 0, 0, 0));
    g.ScaleTransform(s, s);
    box(g, width, height, menu ? 14 : 24);
    if (menu) {
      g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
      Font font(L"Microsoft YaHei UI", 13, FontStyleRegular, UnitPixel);
      SolidBrush brush(ink());
      StringFormat fmt;
      fmt.SetLineAlignment(StringAlignmentCenter);
      for (int i = 0; i < count(); i++) {
        float y = 18 + i * 36.f;
        int code = i == count() - 1 ? 4 : miniMenu ? 5 : i == 0 ? 0 : 3;
        if (i == hover)
          roundBox(g, dark ? Color(255, 67, 78, 68) : Color(255, 238, 234, 224), 19, y, 146, 34, 8);
        if (i == count() - 1) {
          Pen line(Color(48, 135, 135, 120));
          g.DrawLine(&line, 26.f, y - 1, 158.f, y - 1);
        }
        glyph(g, code, 36, y + 17, 17);
        g.DrawString(code == 4   ? L"退出"
                     : code == 5 ? L"隐藏迷你小窗"
                     : code == 3 ? L"设置"
                                 : L"显示主界面",
                     -1, &font, RectF(54, y, 110, 34), &fmt, &brush);
      }
    } else {
      float x = 36 + (rightSide ? 0 : extent), dir = rightSide ? 1.f : -1.f;
      glyph(g, 0, x, 35, 22);
      if (extent > 0) {
        Pen line(Color(75, 126, 126, 114), 1.f);
        for (int n = 0; n < 2; n++) {
          float d = 24 + n * 44.f;
          if (extent > d - 12) g.DrawLine(&line, x + dir * d, 24.f, x + dir * d, 46.f);
          if (extent > d + 14) glyph(g, n == 0 ? 2 : 1, x + dir * (d + 22), 35, 18);
        }
      }
    }
  }
  SIZE size{w, h};
  POINT src{};
  BLENDFUNCTION blend{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
  UpdateLayeredWindow(menu ? popup : mini, nullptr, &at, &size, dc, &src, 0, &blend, ULW_ALPHA);
  SelectObject(dc, old);
  DeleteObject(bitmap);
  DeleteDC(dc);
}
static void dismiss() {
  if (IsWindowVisible(popup)) {
    hiddenAt = GetTickCount64();
    ShowWindow(popup, SW_HIDE);
  }
}
static void menuAt(POINT p, bool source) {
  if (IsWindowVisible(popup)) {
    dismiss();
    return;
  }
  if (!source && !miniMenu && hiddenAt && GetTickCount64() - hiddenAt < 170) return;
  miniMenu = source;
  hover = -1;
  menuScale = dpi(p);
  RECT area = work(p);
  int w = px(184, menuScale), h = px(count() * 36.f + 40, menuScale);
  menuPoint = {std::clamp<LONG>(p.x - (source ? 0 : w / 2), area.left, area.right - w),
               std::clamp<LONG>(p.y + h > area.bottom ? p.y - h : p.y, area.top, area.bottom - h)};
  paint(true);
  ShowWindow(popup, SW_SHOWNOACTIVATE);
  SetForegroundWindow(popup);
  SetFocus(popup);
}
static int row(LPARAM l) {
  float y = GET_Y_LPARAM(l) / menuScale - 18, x = GET_X_LPARAM(l) / menuScale;
  return x >= 18 && x <= 166 && y >= 0 && y < count() * 36 ? int(y / 36) : -1;
}
static void choose(int i) {
  dismiss();
  if (i >= 0 && i < count()) action(i == count() - 1 ? 4 : miniMenu ? 5 : i == 0 ? 0 : 3);
}
static LRESULT CALLBACK menuProc(HWND w, UINT m, WPARAM k, LPARAM l) {
  switch (m) {
    case WM_KILLFOCUS:
      dismiss();
      return 0;
    case WM_ACTIVATE:
      if (LOWORD(k) == WA_INACTIVE) dismiss();
      return 0;
    case WM_KEYDOWN:
      if (k == VK_ESCAPE)
        dismiss();
      else if (k == VK_RETURN)
        choose(hover);
      else if (k == VK_DOWN || k == VK_UP) {
        hover = hover < 0 ? (k == VK_DOWN ? 0 : count() - 1)
                          : (hover + (k == VK_DOWN ? 1 : count() - 1)) % count();
        paint(true);
      }
      return 0;
    case WM_MOUSEMOVE: {
      TRACKMOUSEEVENT t{sizeof(t), TME_LEAVE, w, 0};
      TrackMouseEvent(&t);
      int next = row(l);
      if (next != hover) {
        hover = next;
        paint(true);
      }
      return 0;
    }
    case WM_MOUSELEAVE:
      hover = -1;
      paint(true);
      return 0;
    case WM_LBUTTONUP:
      choose(row(l));
      return 0;
    case WM_CLOSE:
      dismiss();
      return 0;
  }
  return DefWindowProc(w, m, k, l);
}
static void guard() {
  if (press || !enabled) return;
  bool hide = probeWindow(mini, 12. / (72 + extent), 11. / 74, (48 + extent) / (72 + extent),
                          48. / 74) != 0;
  if (hide) {
    if (miniMenu) dismiss();
    if (IsWindowVisible(mini)) ShowWindow(mini, SW_HIDE);
  } else if (!IsWindowVisible(mini))
    ShowWindow(mini, SW_SHOWNOACTIVATE);
}
static void animate(bool open) {
  expanded = open;
  began = GetTickCount64();
  from = extent;
  SetTimer(mini, 2, 12, nullptr);
}
static void theme() {
  DWORD value = 1, bytes = 4;
  if (mode == 2)
    RegGetValue(HKEY_CURRENT_USER,
                L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
                L"AppsUseLightTheme", RRF_RT_REG_DWORD, nullptr, &value, &bytes);
  dark = mode == 1 || (mode == 2 && !value);
}
static int hit(POINT p) {
  float x = (p.x - center.x) * (rightSide ? 1.f : -1.f) / scale, y = (p.y - center.y) / scale;
  float dx = x < 0 ? x : x > extent ? x - extent : 0;
  if (dx * dx + y * y > 24 * 24) return -1;
  return x <= 24 ? 0 : extent < 87 ? -1 : x < 68 ? 2 : 1;
}
static LRESULT CALLBACK miniProc(HWND w, UINT m, WPARAM k, LPARAM l) {
  POINT p{};
  if (wake && m == wake) {
    action(0);
    return 0;
  }
  switch (m) {
    case WM_NCHITTEST:
      return hit({GET_X_LPARAM(l), GET_Y_LPARAM(l)}) < 0 ? HTTRANSPARENT : HTCLIENT;
    case WM_MOUSEACTIVATE:
      return MA_NOACTIVATE;
    case WM_SETTINGCHANGE:
      theme();
      if (enabled) paint(false);
      return 0;
    case WM_DISPLAYCHANGE:
      place();
      paint(false);
      guard();
      return 0;
    case WM_TIMER:
      if (k == 1 || k == 3) {
        if (k == 3) KillTimer(w, 3);
        guard();
      }
      if (k == 2) {
        float t = std::min(1.f, (GetTickCount64() - began) / 230.f);
        extent = from + ((expanded ? 88.f : 0.f) - from) * (1 - (1 - t) * (1 - t) * (1 - t));
        if (t >= 1) KillTimer(w, 2);
        paint(false);
      }
      return 0;
    case WM_APP + 8:
      if (enabled) SetTimer(w, 3, 45, nullptr);
      return 0;
    case WM_RBUTTONUP:
      if (!enabled) return 0;
      GetCursorPos(&p);
      menuAt(p, true);
      return 0;
    case WM_LBUTTONDOWN:
      if (!enabled) return 0;
      dismiss();
      GetCursorPos(&start);
      offset = {start.x - center.x, start.y - center.y};
      pressed = hit(start);
      press = true;
      drag = false;
      SetCapture(w);
      return 0;
    case WM_MOUSEMOVE:
      if (press && pressed == 0) {
        GetCursorPos(&p);
        if (!drag && std::abs(p.x - start.x) + std::abs(p.y - start.y) < px(4, scale)) return 0;
        drag = true;
        float old = scale;
        bool side = rightSide;
        center = {p.x - offset.x, p.y - offset.y};
        scale = dpi(center) * MINI_SCALE;
        rightSide = center.x - work(center).left < px(112, scale);
        if (old != scale || side != rightSide)
          paint(false);
        else
          SetWindowPos(w, nullptr, center.x - px(36 + (rightSide ? 0 : extent), scale),
                       center.y - px(35, scale), 0, 0, SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER);
      }
      return 0;
    case WM_LBUTTONUP: {
      if (!press) return 0;
      bool moved = drag;
      press = drag = false;
      ReleaseCapture();
      GetCursorPos(&p);
      if (moved) {
        place();
        paint(false);
        WritePrivateProfileString(L"Mini", L"x", std::to_wstring(center.x).c_str(), ini.c_str());
        WritePrivateProfileString(L"Mini", L"y", std::to_wstring(center.y).c_str(), ini.c_str());
        guard();
      } else if (pressed >= 0 && hit(p) == pressed) {
        if (pressed == 0)
          animate(!expanded);
        else {
          animate(false);
          action(pressed);
        }
      }
      return 0;
    }
    case WM_CAPTURECHANGED:
      press = drag = false;
      return 0;
    case WM_CLOSE:
      return 0;
  }
  return DefWindowProc(w, m, k, l);
}
static void CALLBACK changed(HWINEVENTHOOK, DWORD, HWND, LONG, LONG, DWORD, DWORD) {
  if (enabled) PostMessage(mini, WM_APP + 8, 0, 0);
}
extern "C" void desktop_init(void (*fn)(int), const wchar_t* file) {
  action = fn;
  ini = file;
  wake = RegisterWindowMessage(file);
  GdiplusStartupInput input;
  GdiplusStartup(&token, &input, nullptr);
  const auto create = [](PCWSTR name, WNDPROC proc, DWORD extra) {
    WNDCLASS c{};
    c.hInstance = GetModuleHandle(nullptr);
    c.lpszClassName = name;
    c.lpfnWndProc = proc;
    c.hCursor = LoadCursor(nullptr, IDC_HAND);
    RegisterClass(&c);
    return CreateWindowEx(WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | extra, name, name,
                          WS_POPUP, 0, 0, 1, 1, nullptr, nullptr, c.hInstance, nullptr);
  };
  mini = create(L"PassKeeperMini", miniProc, WS_EX_NOACTIVATE);
  popup = create(L"PassKeeperPopup", menuProc, 0);
  RECT area = work({0, 0});
  center.x = (LONG)GetPrivateProfileInt(L"Mini", L"x", area.right - 65, file);
  center.y = (LONG)GetPrivateProfileInt(L"Mini", L"y", (area.top + area.bottom) / 2, file);
  place();
  foreground = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, nullptr, changed,
                               0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
}
extern "C" void desktop_update(bool visible, int style) {
  mode = style;
  theme();
  enabled = visible;
  if (enabled) {
    paint(false);
    guard();
    SetTimer(mini, 1, 650, nullptr);
  } else {
    KillTimer(mini, 1);
    KillTimer(mini, 2);
    KillTimer(mini, 3);
    ShowWindow(mini, SW_HIDE);
    expanded = false;
    extent = 0;
  }
  if (IsWindowVisible(popup)) paint(true);
}
extern "C" void desktop_activate(const wchar_t* file) {
  UINT message = RegisterWindowMessage(file);
  if (message) PostMessage(HWND_BROADCAST, message, 0, 0);
}
extern "C" void desktop_menu() {
  POINT p;
  GetCursorPos(&p);
  menuAt(p, false);
}
extern "C" void desktop_close() {
  enabled = false;
  UnhookWinEvent(foreground);
  DestroyWindow(popup);
  DestroyWindow(mini);
  GdiplusShutdown(token);
}
