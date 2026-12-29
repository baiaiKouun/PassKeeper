#define UNICODE
#define NOMINMAX
#include <dwmapi.h>
#include <gdiplus.h>
#include <shellscalingapi.h>
#include <windows.h>
#include <windowsx.h>

#include <algorithm>
#include <cmath>
#include <cstring>
#include <string>
using namespace Gdiplus;
constexpr LONG FULLSCREEN_TOLERANCE = 2;
#include "guard.h"
#include "autotype.h"

static HWND mini, popup;
static ULONG_PTR token;
static UINT wake;
static void (*action)(int);
static std::wstring ini;
static bool enabled, dark, expanded, press, drag, rightSide, miniMenu;
static bool autoFill;
static int mode, hover = -1, miniHover = -1, pressed = -1;
static POINT center, offset, start, menuPoint;
constexpr float MINI_SCALE = 42.f / 48.f;
static float scale = 1, menuScale = 1, extent;
static ULONGLONG hiddenAt;
static HANDLE frameTimer;
static PTP_WAIT frameWait;
static bool framePending;
static double began, frameInterval;
struct Motion {
  double position{}, velocity{}, acceleration{}, target{}, time{};
  bool moving() const { return position != target || velocity != 0 || acceleration != 0; }
  void advance(double now) {
    constexpr double w = .031;
    double dt = std::max(0., now - time);
    time = now;
    if (!moving() || !dt) return;
    double a = position - target, b = velocity + w * a,
           c = (acceleration + 2 * w * velocity + w * w * a) * .5;
    double decay = std::exp(-w * dt), p = a + dt * (b + dt * c), v = b + 2 * c * dt;
    position = target + decay * p;
    velocity = decay * (v - w * p);
    acceleration = decay * (2 * c - 2 * w * v + w * w * p);
    if (std::abs(position - target) < .045 && std::abs(velocity) < .002 &&
        std::abs(acceleration) < .0001) {
      position = target;
      velocity = acceleration = 0;
    }
  }
};
static Motion motion;
static float fade(float v, float start, float end) {
  float t = std::clamp((v - start) / (end - start), 0.f, 1.f);
  return t * t * (3 - 2 * t);
}
constexpr UINT FRAME = WM_APP + 9;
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
static void glyph(Graphics& g, int code, float x, float y, float size, Color color = ink()) {
  auto state = g.Save();
  g.TranslateTransform(x, y);
  g.ScaleTransform(size / 24, size / 24);
  Pen p(color, 1.8f);
  p.SetStartCap(LineCapRound);
  p.SetEndCap(LineCapRound);
  p.SetLineJoin(LineJoinRound);
  SolidBrush brush(color);
  if (code <= 2) g.TranslateTransform(-12.f, -12.f);
  if (code == 0) {
    p.SetWidth(1.6f);
    GraphicsPath lock;
    lock.AddLine(8.1f, 10.6f, 8.1f, 8.1f);
    lock.AddArc(8.1f, 4.2f, 7.8f, 7.8f, 180.f, 180.f);
    lock.AddLine(15.9f, 8.1f, 15.9f, 10.6f);
    lock.StartFigure();
    lock.AddArc(5.3f, 10.4f, 6.f, 6.f, 180.f, 90.f);
    lock.AddArc(12.7f, 10.4f, 6.f, 6.f, 270.f, 90.f);
    lock.AddArc(12.7f, 13.8f, 6.f, 6.f, 0.f, 90.f);
    lock.AddArc(5.3f, 13.8f, 6.f, 6.f, 90.f, 90.f);
    lock.CloseFigure();
    g.DrawPath(&p, &lock);
    g.FillEllipse(&brush, 10.85f, 13.05f, 2.3f, 2.3f);
    g.DrawLine(&p, 12.f, 15.f, 12.f, 16.7f);
  } else if (code == 1) {
    p.SetWidth(1.7f);
    GraphicsPath key;
    key.AddArc(9.663f, 1.137f, 13.2f, 13.2f, 159.02f, 311.96f);
    const PointF teeth[] = {{13.9f, 13.9f}, {11.8f, 16.f}, {9.f, 16.f}, {9.f, 18.8f},
                            {6.2f, 18.8f},  {6.2f, 22.f},  {2.f, 22.f}, {2.f, 18.2f}};
    key.AddLines(teeth, 8);
    key.CloseFigure();
    g.DrawPath(&p, &key);
    g.FillEllipse(&brush, 15.65f, 5.25f, 3.1f, 3.1f);
  } else if (code == 2) {
    GraphicsPath card(FillModeAlternate);
    card.AddArc(1.5f, 4.f, 6.f, 6.f, 180.f, 90.f);
    card.AddArc(16.5f, 4.f, 6.f, 6.f, 270.f, 90.f);
    card.AddLine(22.5f, 8.f, 1.5f, 8.f);
    card.CloseFigure();
    card.AddLine(1.5f, 10.f, 22.5f, 10.f);
    card.AddArc(16.5f, 14.f, 6.f, 6.f, 0.f, 90.f);
    card.AddArc(1.5f, 14.f, 6.f, 6.f, 90.f, 90.f);
    card.CloseFigure();
    card.AddArc(4.65f, 15.f, 1.7f, 1.7f, 90.f, 180.f);
    card.AddArc(9.05f, 15.f, 1.7f, 1.7f, 270.f, 180.f);
    card.CloseFigure();
    g.FillPath(&brush, &card);
  } else if (code == 3) {
    p.SetWidth(1.75f);
    GraphicsPath gear;
    for (int i = 0; i < 6; ++i) {
      float angle = 60.f * i;
      float rad = angle * 0.01745329252f;
      float dx = std::sin(rad), dy = -std::cos(rad);
      gear.AddArc(7.66f * dx - 2.34f, 7.66f * dy - 2.34f, 4.68f, 4.68f, angle - 174.9f, 169.8f);
      gear.AddArc(8.07f * dx - 4.66f * dy - 2.34f, 8.07f * dy + 4.66f * dx - 2.34f, 4.68f, 4.68f,
                  angle + 174.9f, -109.8f);
    }
    gear.CloseFigure();
    g.DrawPath(&p, &gear);
    g.DrawEllipse(&p, -3, -3, 6, 6);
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
static void miniButton(Graphics& g, int code, float x, float opacity) {
  bool hot = miniHover == code && !drag && (!press || pressed == code);
  Color color = ink();
  if (hot && opacity >= .999f) {
    Color accent = code == 2 ? (dark ? Color(82, 126, 153) : Color(66, 103, 127))
                             : (dark ? Color(77, 124, 101) : Color(63, 107, 85));
    if (press) {
      color = Color(251, 248, 241);
    } else {
      color = dark ? (code == 2 ? Color(174, 215, 239) : Color(181, 222, 196)) : accent;
      accent = Color(dark ? 92 : 38, accent.GetR(), accent.GetG(), accent.GetB());
    }
    SolidBrush highlight(accent);
    g.FillEllipse(&highlight, x - 17.f, 18.f, 34.f, 34.f);
  }
  color.SetValue(Color::MakeARGB(BYTE(255 * opacity), color.GetR(), color.GetG(), color.GetB()));
  glyph(g, code, x, 35, 20.f, color);
}
static int count() { return miniMenu ? 2 : 3; }
struct Surface {
  HDC dc{};
  HBITMAP bitmap{};
  HGDIOBJ old{};
  void* pixels{};
  int stride{}, height{};

  void release() {
    if (old) SelectObject(dc, old);
    if (bitmap) DeleteObject(bitmap);
    if (dc) DeleteDC(dc);
    *this = {};
  }

  bool prepare(int w, int h) {
    if (bitmap && stride == w * 4 && height >= h) return true;
    release();
    dc = CreateCompatibleDC(nullptr);
    if (!dc) return false;
    BITMAPINFO bi = {};
    bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bi.bmiHeader.biWidth = w;
    bi.bmiHeader.biHeight = -h;
    bi.bmiHeader.biPlanes = 1;
    bi.bmiHeader.biBitCount = 32;
    bitmap = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, &pixels, nullptr, 0);
    if (!bitmap) {
      release();
      return false;
    }
    old = SelectObject(dc, bitmap);
    stride = w * 4;
    height = h;
    return true;
  }
};
static Surface miniSurface, menuSurface, slideSurface;
#include "capsule.h"
static void paint(bool menu, bool reuse = false) {
  float s = menu ? menuScale : scale;
  float width = menu ? 160 : 48 + extent, height = menu ? count() * 36.f + 14 : 48;
  float panelHeight = !menu && Capsule::panelActive() ? Capsule::fullHeight() : 0;
  float lift = Capsule::upward ? panelHeight : 0;
  int w = px(width + 24, s), h = px(height + 26 + panelHeight, s);
  POINT at = menu ? menuPoint
                  : POINT{center.x - px(36 + (rightSide ? 0 : extent), s), center.y - px(35, s)};
  auto& surface = menu ? menuSurface : miniSurface;
  at.y -= px(lift, s);
  int reserve = menu || !Capsule::total() ? h : px(74 + Capsule::fullHeight(), s);
  if (!surface.prepare(menu ? w : px(160 + Capsule::extra, s), std::max(h, reserve))) return;
  if (!reuse || !panelHeight) {
    Bitmap image(w, h, surface.stride, PixelFormat32bppPARGB, (BYTE*)surface.pixels);
    Graphics g(&image);
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    g.Clear(Color(0, 0, 0, 0));
    g.ScaleTransform(s, s);
    float anchor = 36 + (rightSide ? 0 : extent);
    float shift = px(lift, s) / s;
    g.TranslateTransform(menu ? 0.f : px(anchor, s) / s - anchor, 0);
    if (shift > 0) g.TranslateTransform(0, shift);
    box(g, width, height, menu ? 14.f : 24.f);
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
        glyph(g, code, 36, y + 17, code == 3 ? 19.f : 17.f);
        g.DrawString(code == 4   ? L"退出"
                     : code == 5 ? L"隐藏迷你界面"
                     : code == 3 ? L"设置"
                                 : L"显示主界面",
                     -1, &font, RectF(54, y, 110, 34), &fmt, &brush);
      }
    } else {
      float x = 36 + (rightSide ? 0 : extent), dir = rightSide ? 1.f : -1.f;
      glyph(g, 0, x, 35, 22.f);
      if (extent > 0) {
        Pen line(Color(75, 126, 126, 114), 1.f);
        for (int n = 0; n < 2; n++) {
          float d = extent - 64 + n * 44.f;
          float divider = fade(d, 21, 28);
          line.SetColor(Color(BYTE(75 * divider), 126, 126, 114));
          if (divider > 0) g.DrawLine(&line, x + dir * d, 24.f, x + dir * d, 46.f);
          float opacity = fade(d + 22, 26, 46);
          if (opacity > 0) miniButton(g, n == 0 ? 2 : 1, x + dir * (d + 22), opacity);
        }
        Capsule::render(g);
      }
    }
  }
  SIZE size{w, h};
  POINT src{};
  BLENDFUNCTION blend{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
  HDC frame = surface.dc;
  if (!menu && Capsule::vertical.moving() && slideSurface.prepare(surface.stride / 4, h)) {
    const bool up = Capsule::upward;
    const int edge = up ? px(lift, s) + px(11 - Capsule::gap, s) : px(59 + Capsule::gap, s);
    const int shift = px(Capsule::panelShift(), s);
    const int first = up ? 0 : edge, last = up ? edge : h;
    const int start = first + std::max(shift, 0), end = last + std::min(shift, 0);
    const int stride = surface.stride;
    auto* dst = static_cast<BYTE*>(slideSurface.pixels);
    auto* srcPixels = static_cast<BYTE*>(surface.pixels);
    const int header = up ? edge : 0;
    std::memcpy(dst + header * stride, srcPixels + header * stride, (h - last + first) * stride);
    std::memset(dst + (shift > 0 ? first : end) * stride, 0, std::abs(shift) * stride);
    std::memcpy(dst + start * stride, srcPixels + (start - shift) * stride, (end - start) * stride);
    frame = slideSurface.dc;
  }
  if (menu ? popup : mini)
    UpdateLayeredWindow(menu ? popup : mini, nullptr, &at, &size, frame, &src, 0, &blend,
                        ULW_ALPHA);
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
  if (fullscreenOnMonitor(monitor(center))) {
    if (miniMenu) dismiss();
    if (IsWindowVisible(mini)) {
      miniHover = -1;
      ShowWindow(mini, SW_HIDE);
    }
  } else if (!IsWindowVisible(mini)) {
    paint(false);
    ShowWindow(mini, SW_SHOWNOACTIVATE);
  }
}
static double nowMs() {
  static const double factor = [] {
    LARGE_INTEGER frequency;
    QueryPerformanceFrequency(&frequency);
    return 1000.0 / frequency.QuadPart;
  }();
  LARGE_INTEGER ticks;
  QueryPerformanceCounter(&ticks);
  return ticks.QuadPart * factor;
}
static double refreshInterval() {
  MONITORINFOEX info{};
  info.cbSize = sizeof(info);
  DEVMODE display{};
  display.dmSize = sizeof(display);
  if (GetMonitorInfo(monitor(center), &info) &&
      EnumDisplaySettings(info.szDevice, ENUM_CURRENT_SETTINGS, &display) &&
      display.dmDisplayFrequency > 1)
    return 1000.0 / std::clamp<DWORD>(display.dmDisplayFrequency, 30, 480);
  return 1000.0 / 60;
}
static void requestFrame() {
  if (framePending) return;
  framePending = true;
  double elapsed = nowMs() - began;
  double next = (std::floor(elapsed / frameInterval) + 1) * frameInterval;
  LARGE_INTEGER due;
  due.QuadPart = -std::max<LONGLONG>(1, LONGLONG((next - elapsed) * 10000));
  if (frameWait && SetWaitableTimer(frameTimer, &due, 0, nullptr, nullptr, FALSE)) {
    SetThreadpoolWait(frameWait, frameTimer, nullptr);
  } else {
    SetTimer(mini, 2, 10, nullptr);
  }
}
static void Capsule::setList(bool open) {
  if (open == list) return;
  double now = nowMs();
  if (open && !vertical.moving()) {
    auto area = work(center);
    float below = (area.bottom - center.y) / scale - 24;
    float aboveSpace = (center.y - area.top) / scale - 24;
    capacity = 5;
    upward = below < fullHeight() && aboveSpace > below;
    float space = upward ? aboveSpace : below;
    while (capacity > 1 && fullHeight() > space) --capacity;
    if (fullHeight() > space) return;
    offsetIndex = std::clamp(offsetIndex, 0, total() - visible());
    if (selected < offsetIndex || selected >= offsetIndex + visible())
      offsetIndex = std::min(selected, total() - visible());
  }
  if (!vertical.moving() && !motion.moving()) began = now;
  vertical.advance(now);
  list = open;
  vertical.target = open ? fullHeight() : 0;
  miniHover = -1;
  requestFrame();
}
static void animate(bool open, bool retain = false) {
  if (!open && retain) Capsule::setList(false);
  if (!open && !retain) {
    if (Capsule::panelActive() && Capsule::source == GetForegroundWindow() && !drag) {
      Capsule::setList(false);
      Capsule::clear(true);
    } else
      Capsule::clear();
  }
  miniHover = -1;
  expanded = open;
  double now = nowMs();
  bool running = motion.moving();
  motion.advance(now);
  extent = float(motion.position);
  motion.target = open || Capsule::panelActive() ? Capsule::goal() : 0;
  if (frameInterval <= 0) frameInterval = refreshInterval();
  if (!running) began = now;
  if (motion.moving() || Capsule::vertical.moving())
    requestFrame();
  else
    paint(false);
}
static void drawFrame() {
  framePending = false;
  if (!enabled || (!motion.moving() && !Capsule::vertical.moving())) return;
  double now = nowMs();
  bool reuse = !motion.moving() && Capsule::panelActive();
  Capsule::vertical.advance(now);
  motion.advance(now);
  if (!expanded && !Capsule::panelActive()) motion.target = 0;
  extent = float(motion.position);
  if (!expanded && extent <= 88 && !Capsule::source && Capsule::total()) Capsule::clear();
  if (motion.moving() || Capsule::vertical.moving()) requestFrame();
  paint(false, reuse);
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
  using namespace Capsule;
  float x = (p.x - center.x) * (rightSide ? 1.f : -1.f) / scale, y = (p.y - center.y) / scale;
  float local = rightSide ? x - 24 : 24 + extra - x;
  if (panelActive() && std::abs(y) > 24) {
    float distance = (upward ? -y : y) - 24;
    if (distance < gap || distance > gap + travel()) return -1;
    return panelHit((rightSide ? x : extent - x) + 24, y + 35 - panelTop() - panelShift());
  }
  float dx = x < 0 ? x : x > extent ? x - extent : 0;
  if (dx * dx + y * y > 24 * 24) return -1;
  if (x <= 24) return 0;
  if (!expanded || submitting || resuming || std::abs(extent - goal()) > 1.f) return -2;
  if (total() && x < 24 + extra) return local >= 193 ? submit : Capsule::choose;
  return x < 68 + goal() - 88 ? 2 : 1;
}
static void detectAccounts() {
  using namespace Capsule;
  pending = !Autofill::start(mini, source);
  if (pending)
    SetTimer(mini, 5, 75, nullptr);
  else
    KillTimer(mini, 5);
}
static void capsuleClick(int code) {
  using namespace Capsule;
  if (code == 0) {
    if (submitting || (!expanded && panelActive())) return;
    if (expanded) {
      animate(false);
      return;
    }
    if (total() && source == GetForegroundWindow() && Autofill::busy) {
      resuming = true;
      animate(true);
      Autofill::request({}, true);
      SetTimer(mini, 4, 3100, nullptr);
      return;
    }
    clear();
    rightSide = center.x - work(center).left < px(112 + (autoFill ? extra : 0), scale);
    animate(true);
    if (!autoFill) return;
    source = GetForegroundWindow();
    if (source) {
      SetTimer(mini, 4, 3100, nullptr);
      detectAccounts();
    }
    return;
  }
  if (code < Capsule::choose) {
    animate(false);
    action(code);
    return;
  }
  if (!total() || source != GetForegroundWindow() || submitting) {
    animate(false);
    return;
  }
  if (code == Capsule::choose && total() > 1) {
    setList(!list);
  } else if (code == previous || code == next) {
    scroll(code == next ? visible() : -visible());
  } else if (code == submit || (list && code >= first && code - first < visible())) {
    if (GetTickCount64() - lastFill < 400) return;
    if (code != submit) selected = offsetIndex + (code - first);
    KillTimer(mini, 4);
    submitting = true;
    Autofill::request(accounts[selected]);
    SetTimer(mini, 4, 3500, nullptr);
    animate(false, true);
  }
  miniHover = code == Capsule::choose ? code : -1;
  paint(false);
}
static void CALLBACK focusChanged(HWINEVENTHOOK hook, DWORD, HWND, LONG, LONG, DWORD, DWORD) {
  if (hook == Capsule::focusHook && Capsule::total()) SetTimer(mini, 6, 180, nullptr);
}
static void capsuleReady(WPARAM ticket) {
  using namespace Capsule;
  if (ticket != Autofill::generation) return;
  KillTimer(mini, 4);
  if (source != GetForegroundWindow() || !IsWindowVisible(mini)) {
    animate(false);
    return;
  }
  Autofill::Result output;
  {
    std::lock_guard<std::mutex> lock(Autofill::gate);
    output = std::move(Autofill::result);
  }
  if (output.stale) {
    if (expanded && resuming && autoFill) {
      HWND window = source;
      clear();
      source = window;
      SetTimer(mini, 4, 3100, nullptr);
      detectAccounts();
      return;
    }
    animate(false);
    return;
  }
  if (output.finished) {
    submitting = false;
    if (output.success) lastFill = GetTickCount64();
    return;
  }
  if (output.accounts.empty()) {
    source = nullptr;
    return;
  }
  RECT area = work(center);
  int need = px(112 + extra, scale);
  if (std::max(center.x - area.left, area.right - center.x) < need) {
    clear();
    return;
  }
  rightSide = center.x - area.left < need;
  accounts = std::move(output.accounts);
  DWORD pid{};
  GetWindowThreadProcessId(source, &pid);
  if (pid)
    focusHook = SetWinEventHook(EVENT_OBJECT_FOCUS, EVENT_OBJECT_FOCUS, nullptr, focusChanged, pid,
                                0, WINEVENT_OUTOFCONTEXT);
  animate(true);
}
static LRESULT CALLBACK miniProc(HWND w, UINT m, WPARAM k, LPARAM l) {
  POINT p{};
  if (wake && m == wake) {
    action(0);
    return 0;
  }
  switch (m) {
    case WM_NCHITTEST:
      return hit({GET_X_LPARAM(l), GET_Y_LPARAM(l)}) == -1 ? HTTRANSPARENT : HTCLIENT;
    case WM_MOUSEACTIVATE:
      return MA_NOACTIVATE;
    case WM_SETTINGCHANGE:
      theme();
      if (enabled) paint(false);
      return 0;
    case WM_DISPLAYCHANGE:
      frameInterval = refreshInterval();
      if (Capsule::source) animate(false);
      place();
      paint(false);
      guard();
      return 0;
    case WM_TIMER:
      if (k == 6) {
        KillTimer(w, 6);
        if (Capsule::total()) Autofill::request();
      }
      if (k == 5 && Capsule::pending && !Autofill::busy) detectAccounts();
      if (k == 4 && Capsule::source) animate(false);
      if (k == 1 && Capsule::list && !press) {
        GetCursorPos(&p);
        if (hit(p) == -1 && !Capsule::vertical.moving()) Capsule::setList(false);
      }
      if (k == 1 || k == 3) {
        if (k == 3) KillTimer(w, 3);
        guard();
      }
      if (k == 2) {
        KillTimer(w, 2);
        drawFrame();
      }
      return 0;
    case Autofill::ready:
      capsuleReady(k);
      return 0;
    case Autofill::verified:
      if (k == Autofill::generation && expanded && Capsule::resuming) {
        KillTimer(w, 4);
        Capsule::resuming = false;
        animate(Capsule::source == GetForegroundWindow());
      }
      return 0;
    case WM_MOUSEWHEEL:
      if (Capsule::list && !press) {
        Capsule::scroll(GET_WHEEL_DELTA_WPARAM(k) > 0 ? -1 : 1);
        paint(false);
      }
      return 0;
    case FRAME:
      drawFrame();
      return 0;
    case WM_APP + 8: {
      HWND active = GetForegroundWindow();
      if (Capsule::source && Capsule::source != active &&
          !(Capsule::submitting && Autofill::transientForeground(Capsule::source, active)))
        animate(false);
      if (enabled) SetTimer(w, 3, 45, nullptr);
      return 0;
    }
    case WM_RBUTTONUP:
      if (!enabled) return 0;
      if (Capsule::source) animate(false);
      GetCursorPos(&p);
      menuAt(p, true);
      return 0;
    case WM_LBUTTONDOWN:
      if (!enabled) return 0;
      dismiss();
      GetCursorPos(&start);
      offset = {start.x - center.x, start.y - center.y};
      pressed = hit(start);
      if (pressed < 0) return 0;
      press = true;
      drag = false;
      miniHover = pressed;
      SetCapture(w);
      paint(false);
      return 0;
    case WM_MOUSEMOVE:
      if (!enabled) return 0;
      if (!press || pressed != 0) {
        TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE, w, 0};
        TrackMouseEvent(&track);
        GetCursorPos(&p);
        int next = hit(p);
        if (next != miniHover) {
          miniHover = next;
          paint(false);
        }
      } else {
        GetCursorPos(&p);
        if (!drag && std::abs(p.x - start.x) + std::abs(p.y - start.y) < px(4, scale)) return 0;
        bool firstMove = !drag;
        if (firstMove && Capsule::source) animate(false);
        drag = true;
        miniHover = -1;
        float old = scale;
        bool side = rightSide;
        center = {p.x - offset.x, p.y - offset.y};
        scale = dpi(center) * MINI_SCALE;
        rightSide = center.x - work(center).left < px(112, scale);
        if (firstMove || old != scale || side != rightSide)
          paint(false);
        else
          SetWindowPos(w, nullptr, center.x - px(36 + (rightSide ? 0 : extent), scale),
                       center.y - px(35, scale), 0, 0, SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER);
      }
      return 0;
    case WM_MOUSELEAVE:
      if (miniHover >= 0) {
        miniHover = -1;
        paint(false);
      }
      return 0;
    case WM_LBUTTONUP: {
      if (!press) return 0;
      bool moved = drag;
      press = drag = false;
      ReleaseCapture();
      GetCursorPos(&p);
      if (moved) {
        frameInterval = refreshInterval();
        place();
        paint(false);
        WritePrivateProfileString(L"Mini", L"x", std::to_wstring(center.x).c_str(), ini.c_str());
        WritePrivateProfileString(L"Mini", L"y", std::to_wstring(center.y).c_str(), ini.c_str());
        guard();
      } else if (pressed >= 0 && hit(p) == pressed) {
        capsuleClick(pressed);
      } else {
        miniHover = hit(p);
        paint(false);
      }
      return 0;
    }
    case WM_CAPTURECHANGED:
      if (press) {
        press = drag = false;
        miniHover = -1;
        paint(false);
      }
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
  frameTimer = CreateWaitableTimerEx(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                                     TIMER_MODIFY_STATE | SYNCHRONIZE);
  if (frameTimer)
    frameWait = CreateThreadpoolWait([](PTP_CALLBACK_INSTANCE, void*, PTP_WAIT,
                                        TP_WAIT_RESULT) { PostMessage(mini, FRAME, 0, 0); },
                                     nullptr, nullptr);
  popup = create(L"PassKeeperPopup", menuProc, 0);
  RECT area = work({0, 0});
  center.x = (LONG)GetPrivateProfileInt(L"Mini", L"x", area.right - 65, file);
  center.y = (LONG)GetPrivateProfileInt(L"Mini", L"y", (area.top + area.bottom) / 2, file);
  place();
  foreground = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, nullptr, changed,
                               0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
}
extern "C" bool desktop_update(bool visible, int style, bool allowFill) {
  mode = style;
  theme();
  if (!visible || (autoFill && !allowFill)) {
    Capsule::clear();
    motion = {};
    extent = 0;
    miniHover = -1;
    expanded = false;
  }
  autoFill = allowFill;
  enabled = visible;
  if (enabled) {
    paint(false);
    guard();
    SetTimer(mini, 1, 650, nullptr);
  } else {
    KillTimer(mini, 1);
    KillTimer(mini, 3);
    ShowWindow(mini, SW_HIDE);
  }
  if (IsWindowVisible(popup)) paint(true);
  return enabled && IsWindow(mini);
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
  Capsule::clear();
  enabled = false;
  UnhookWinEvent(foreground);
  if (frameWait) {
    SetThreadpoolWait(frameWait, nullptr, nullptr);
    WaitForThreadpoolWaitCallbacks(frameWait, TRUE);
    CloseThreadpoolWait(frameWait);
  }
  if (frameTimer) CloseHandle(frameTimer);
  miniSurface.release();
  slideSurface.release();
  menuSurface.release();
  DestroyWindow(popup);
  DestroyWindow(mini);
  GdiplusShutdown(token);
}
