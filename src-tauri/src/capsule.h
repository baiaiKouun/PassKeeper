namespace Capsule {
constexpr float extra = 238, row = 58, width = 136 + extra, inset = 8, gap = 5;
constexpr int choose = 6, submit = 7, previous = 8, next = 9, first = 10;
struct PanelSpring {
  double position{}, velocity{}, target{}, time{};
  bool moving() const { return position != target || velocity != 0; }
  void advance(double now) {
    double dt = std::max(0., now - time);
    time = now;
    if (!moving() || !dt) return;
    constexpr double damping = .025, frequency = .018;
    double x = position - target, b = (velocity + damping * x) / frequency;
    double decay = std::exp(-damping * dt);
    double c = std::cos(frequency * dt), s = std::sin(frequency * dt);
    double offset = decay * (x * c + b * s);
    position = target + offset;
    velocity = decay * frequency * (b * c - x * s) - damping * offset;
    if ((!target && position <= 0) || (std::abs(offset) < .1 && std::abs(velocity) < .006)) {
      position = target;
      velocity = 0;
    }
  }
};
static PanelSpring vertical;
static bool upward;
static int capacity = 5;
static std::vector<Autofill::Account> accounts;
static int selected, offsetIndex;
static bool list, submitting, pending, resuming;
static HWINEVENTHOOK focusHook;
static ULONGLONG lastFill;
static HWND source;
static int total() { return static_cast<int>(accounts.size()); }
static int visible() { return std::min(capacity, total()); }
static float fullHeight() {
  return visible() * row + (total() > visible() ? 32 : 0) + 2 * inset + gap;
}
static float travel() {
  return std::clamp(float(vertical.position) - gap, 0.f, fullHeight() - gap + 5.f);
}
static bool panelActive() { return list || vertical.moving(); }
static float goal() { return total() && !resuming ? 88 + extra : 88; }
static float panelShift() { return (fullHeight() - gap - travel()) * (upward ? 1 : -1); }
static void setList(bool open);
static void clear(bool finishAnimation = false) {
  Autofill::cancel();
  KillTimer(mini, 4);
  KillTimer(mini, 5);
  KillTimer(mini, 6);
  if (focusHook) UnhookWinEvent(focusHook);
  focusHook = nullptr;
  lastFill = 0;
  source = nullptr;
  list = submitting = pending = resuming = false;
  if (finishAnimation) return;
  vertical = {};
  capacity = 5;
  accounts.clear();
  selected = offsetIndex = 0;
}
static void scroll(int delta) {
  offsetIndex = std::clamp(offsetIndex + delta, 0, total() - visible());
}
static void label(Graphics& g, const std::wstring& value, float x, float y, float width, float size,
                  Color color, bool bold = false) {
  Font font(L"Segoe UI", size, bold ? FontStyleBold : FontStyleRegular, UnitPixel);
  SolidBrush brush(color);
  StringFormat fmt;
  fmt.SetFormatFlags(StringFormatFlagsNoWrap);
  fmt.SetTrimming(StringTrimmingEllipsisCharacter);
  fmt.SetLineAlignment(StringAlignmentCenter);
  g.DrawString(value.c_str(), -1, &font, RectF(x, y, width, 19), &fmt, &brush);
}
static std::wstring shorten(const std::wstring& user, size_t limit) {
  if (user.size() <= limit) return user;
  return user.substr(0, limit / 2) + L"…" + user.substr(user.size() - limit / 2);
}
static float textWidth(Graphics& g, const std::wstring& value, float size, bool bold) {
  Font font(L"Segoe UI", size, bold ? FontStyleBold : FontStyleRegular, UnitPixel);
  RectF bounds{};
  if (g.MeasureString(value.c_str(), -1, &font, PointF(0, 0), &bounds) != Ok) return 165;
  return bounds.Width;
}
static float panelTop() { return upward ? 11 - fullHeight() : 59 + gap; }
static Color faded(Color color, float opacity) {
  return Color(BYTE(std::lround(opacity * color.GetA())), color.GetR(), color.GetG(), color.GetB());
}
static void renderCompact(Graphics& g) {
  if (!total() || extent <= 88 || resuming) return;
  float reveal = std::min(extra, extent - 88);
  const auto& account = accounts[selected];
  float a = rightSide ? 60.f : 100.f;
  g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
  Pen line(faded(Color(75, 126, 126, 114), fade(reveal, 6, 36)), 1.f);
  float divider = rightSide ? a : a + reveal;
  g.DrawLine(&line, divider, 24.f, divider, 46.f);
  float button = fade(reveal, 36, 100);
  if (reveal <= 36) return;
  Color accent = dark ? Color(95, 161, 119) : Color(69, 119, 87);
  if (miniHover == submit && !submitting) accent = Color(52, 139, 88);
  SolidBrush green(faded(accent, button));
  if (miniHover == choose && total() > 1 && expanded)
    roundBox(g, Color(25, 115, 143, 105), a + 5, 15, 186, 40, 10);
  const auto site = shorten(account.site, 19), user = shorten(account.user, 22);
  float start = 218;
  if (reveal < extra) {
    float measured = std::max(textWidth(g, site, 14, true), textWidth(g, user, 12, false));
    start = std::clamp(measured + 60, 120.f, 218.f);
  }
  float titleOpacity = fade(reveal, start, extra - 2),
        userOpacity = fade(reveal, start + (extra - start) * .14f, extra);
  float textX = a + 12 + (rightSide ? 0 : (reveal - extra) * .08f);
  if (titleOpacity > 0)
    label(g, site, textX, 16, 159, 14,
          faded(dark ? Color(245, 242, 231) : Color(44, 46, 43), titleOpacity), true);
  if (userOpacity > 0) label(g, user, textX, 34, 165, 12, faded(ink(), userOpacity));
  Pen arrow(faded(ink(), fade(reveal, 226, 238)), 1.8f);
  arrow.SetStartCap(LineCapRound);
  arrow.SetEndCap(LineCapRound);
  if (total() > 1) {
    float d = 2.f;
    g.DrawLine(&arrow, a + 174, 35 - d, a + 179, 35 + d);
    g.DrawLine(&arrow, a + 179, 35 + d, a + 184, 35 - d);
  }
  float x = a + reveal - 25;
  float radius = 13 + 3 * button;
  g.FillEllipse(&green, x - radius, 35 - radius, 2 * radius, 2 * radius);
  arrow.SetColor(faded(Color(250, 250, 244), button));
  g.DrawLine(&arrow, x - 7, 35.f, x + 7, 35.f);
  g.DrawLine(&arrow, x + 1, 29.f, x + 7, 35.f);
  g.DrawLine(&arrow, x + 1, 41.f, x + 7, 35.f);
}
static std::wstring initial(const std::wstring& value) {
  auto i = value.find_first_not_of(L" \t\r\n");
  if (i == std::wstring::npos) return L"?";
  std::wstring letter = value.substr(i, IS_HIGH_SURROGATE(value[i]) ? 2 : 1);
  CharUpperBuffW(letter.data(), DWORD(letter.size()));
  return letter;
}
static void renderRow(Graphics& g, int i, float y) {
  const int idx = offsetIndex + i;
  const auto& entry = accounts[idx];
  const auto& title = entry.title.empty() ? entry.site : entry.title;
  const Color fg = dark ? Color(247, 245, 237) : Color(32, 36, 32);

  if (miniHover == first + i) {
    Color tint = dark ? Color(67, 91, 72) : Color(214, 229, 211);
    roundBox(g, tint, 12 + inset, y + 1, width - 2 * inset, row - 2, 12);
  }
  const Color colors[] = {Color(222, 229, 236), Color(238, 222, 192), Color(224, 215, 237),
                          Color(224, 229, 206)};
  SolidBrush avatar(colors[idx % 4]);
  float cy = y + row * .5f;
  g.FillEllipse(&avatar, 33.f, cy - 18, 36.f, 36.f);
  Font font(L"Segoe UI", 17, FontStyleBold, UnitPixel);
  SolidBrush letters(Color(48, 48, 41));
  StringFormat fmt;
  fmt.SetAlignment(StringAlignmentCenter);
  fmt.SetLineAlignment(StringAlignmentCenter);
  g.DrawString(initial(entry.user).c_str(), -1, &font, RectF(33, cy - 18, 36, 36), &fmt, &letters);
  label(g, title, 82, cy - 19, 284, 15, fg, true);
  label(g, shorten(entry.user, 40), 82, cy + 1, 284, 13,
        dark ? Color(206, 216, 204) : Color(77, 84, 75));
}
static void render(Graphics& g) {
  renderCompact(g);
  if (!total() || !panelActive() || resuming) return;
  g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
  auto state = g.Save();
  g.TranslateTransform(0, panelTop() - 11);
  box(g, width, fullHeight() - gap, 14);
  g.Restore(state);
  for (int i = 0; i < visible(); i++) renderRow(g, i, panelTop() + inset + i * row);
  if (total() > visible()) {
    float top = panelTop() + inset + visible() * row;
    Color color = ink();
    label(g, L"上一页", 36, top + 6, 60, 12, color);
    label(g,
          std::to_wstring(offsetIndex + 1) + L"–" + std::to_wstring(offsetIndex + visible()) +
              L" / " + std::to_wstring(total()),
          width / 2 - 20, top + 6, 95, 12, color);
    label(g, L"下一页", width - 54, top + 6, 60, 12, color);
  }
}
static int panelHit(float x, float y) {
  if (x < 0 || x >= width || y < 0 || y >= fullHeight() - gap) return -1;
  if (!list || submitting || travel() < (fullHeight() - gap) * .95f || x < inset ||
      x >= width - inset || y < inset || y >= fullHeight() - gap - inset)
    return -2;
  int i = int((y - inset) / row);
  if (i < visible()) return first + i;
  return x < 96 ? previous : x > width - 96 ? next : -2;
}
}
