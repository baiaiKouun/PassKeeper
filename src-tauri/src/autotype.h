#include <uiautomation.h>
#include <wrl/client.h>
#include <atomic>
#include <condition_variable>
#include <mutex>
#include <thread>
#include <utility>
#include <vector>

namespace Autofill {
using Microsoft::WRL::ComPtr;
using Element = ComPtr<IUIAutomationElement>;
using Text = std::wstring;
struct Account {
  Text site, id, user, title;
};
struct Target {
  HWND window{};
  Text url;
  std::vector<int> document;
};
struct Result {
  std::vector<Account> accounts;
  bool finished{}, success{}, stale{};
};
extern "C" void mini_accounts(const wchar_t*, size_t, void*,
                              void (*)(void*, const wchar_t*, const wchar_t*, const wchar_t*,
                                       const wchar_t*));
extern "C" bool mini_value(const wchar_t*, size_t, const wchar_t*, size_t, const wchar_t*, size_t,
                           bool, void*, bool (*)(void*, const wchar_t*, size_t));

static bool browser(HWND window) {
  DWORD pid{};
  GetWindowThreadProcessId(window, &pid);
  HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!process) return false;
  wchar_t path[MAX_PATH];
  DWORD length = MAX_PATH;
  bool found = QueryFullProcessImageNameW(process, 0, path, &length);
  CloseHandle(process);
  if (!found) return false;
  for (auto key : {L"ProgramFiles", L"ProgramFiles(x86)", L"LOCALAPPDATA"}) {
    wchar_t root[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(key, root, MAX_PATH);
    if (!n || n >= MAX_PATH) continue;
    for (auto suffix : {L"\\Google\\Chrome\\Application\\chrome.exe",
                        L"\\Microsoft\\Edge\\Application\\msedge.exe"})
      if (!_wcsicmp(path, (Text(root) + suffix).c_str())) return true;
  }
  return false;
}

static std::vector<int> identity(IUIAutomationElement* element) {
  SAFEARRAY* array{};
  std::vector<int> result;
  if (SUCCEEDED(element->GetRuntimeId(&array)) && array) {
    int* data{};
    if (SUCCEEDED(SafeArrayAccessData(array, reinterpret_cast<void**>(&data)))) {
      result.assign(data, data + array->rgsabound[0].cElements);
      SafeArrayUnaccessData(array);
    }
    SafeArrayDestroy(array);
  }
  return result;
}

static ComPtr<IUIAutomationValuePattern> valuePatternOf(IUIAutomationElement* element) {
  ComPtr<IUIAutomationValuePattern> value;
  element->GetCurrentPatternAs(UIA_ValuePatternId, IID_PPV_ARGS(&value));
  return value;
}

static Text documentUrl(IUIAutomationElement* doc) {
  BSTR s{};
  if (auto value = valuePatternOf(doc)) value->get_CurrentValue(&s);
  if (!SysStringLen(s)) {
    SysFreeString(s);
    s = nullptr;
    ComPtr<IUIAutomationLegacyIAccessiblePattern> legacy;
    if (SUCCEEDED(
            doc->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId, IID_PPV_ARGS(&legacy))) &&
        legacy)
      legacy->get_CurrentValue(&s);
  }
  Text url(s ? s : L"", SysStringLen(s));
  SysFreeString(s);
  return url;
}

static bool contains(const Text& text, std::initializer_list<const wchar_t*> hints) {
  for (auto hint : hints)
    if (text.find(hint) != Text::npos) return true;
  return false;
}

static Text labelOf(IUIAutomationElement* element, Text* automationId = nullptr) {
  BSTR name{};
  element->get_CurrentName(&name);
  Text label = name ? name : L"";
  SysFreeString(name);
  if (automationId) {
    BSTR id{};
    if (SUCCEEDED(element->get_CurrentAutomationId(&id)) && id) {
      automationId->assign(id, SysStringLen(id));
      label += L" " + *automationId;
    }
    SysFreeString(id);
  }
  CharLowerBuffW(label.data(), static_cast<DWORD>(label.size()));
  return label;
}

static bool accountLabel(const Text& label) {
  return !contains(label, {L"search", L"newsletter", L"subscribe", L"搜索", L"订阅", L"验证码",
                           L"one-time-code"}) &&
         label.find_first_of(L"\r\n") == Text::npos &&
         contains(label,
                  {L"username", L"user name", L"user_name", L"user-name", L"email", L"e-mail",
                   L"login", L"account", L"用户名", L"账号", L"帐号", L"邮箱", L"手机号"});
}

static bool excluded(const Text& text) {
  return contains(text, {L"signup",
                         L"sign up",
                         L"sign-up",
                         L"register",
                         L"create account",
                         L"create an account",
                         L"forgot",
                         L"reset",
                         L"recover",
                         L"new password",
                         L"new-password",
                         L"new_password",
                         L"confirm password",
                         L"change password",
                         L"change-password",
                         L"password/change",
                         L"注册",
                         L"重置",
                         L"找回",
                         L"修改密码",
                         L"更改密码",
                         L"新密码",
                         L"确认密码"});
}

static bool loginPage(const Text& text) {
  return contains(
      text, {L"login", L"log-in", L"log in", L"signin", L"sign-in", L"sign in", L"登录", L"登入"});
}

static bool elements(IUIAutomation* ui, IUIAutomationElement* root, int type,
                     std::vector<Element>& found) {
  VARIANT v{};
  v.vt = VT_I4;
  v.lVal = type;
  ComPtr<IUIAutomationCondition> condition;
  ComPtr<IUIAutomationElementArray> items;
  int n{};
  if (FAILED(ui->CreatePropertyCondition(UIA_ControlTypePropertyId, v, &condition))) return false;
  if (type == UIA_EditControlTypeId) {
    ComPtr<IUIAutomationCondition> combo, inputs;
    v.lVal = UIA_ComboBoxControlTypeId;
    if (FAILED(ui->CreatePropertyCondition(UIA_ControlTypePropertyId, v, &combo)) ||
        FAILED(ui->CreateOrCondition(condition.Get(), combo.Get(), &inputs)))
      return false;
    condition = std::move(inputs);
  }
  if (FAILED(root->FindAll(TreeScope_Descendants, condition.Get(), &items)) || !items ||
      FAILED(items->get_Length(&n)) || n > 64)
    return false;
  for (int i = 0; i < n; ++i) {
    Element element;
    BOOL hidden{};
    if (FAILED(items->GetElement(i, &element)) || !element ||
        FAILED(element->get_CurrentIsOffscreen(&hidden)))
      return false;
    if (!hidden) found.push_back(element);
  }
  return true;
}

static bool locate(IUIAutomation* ui, HWND window, Element current, Target& out,
                   std::vector<int>* form = nullptr) {
  if (!window || window != GetForegroundWindow() || !current) return false;
  ComPtr<IUIAutomationTreeWalker> walker;
  if (FAILED(ui->get_RawViewWalker(&walker)) || !walker) return false;
  CONTROLTYPEID type{};
  out.window = window;
  for (int i = 0; i < 64; ++i) {
    if (FAILED(current->get_CurrentControlType(&type))) return false;
    if (type == UIA_DocumentControlTypeId) {
      if (!out.document.empty()) return false;
      out.document = identity(current.Get());
      out.url = documentUrl(current.Get());
      if (out.document.empty() || out.url.rfind(L"https://", 0) != 0) return false;
    }
    if (form && form->empty() && out.document.empty() && type != UIA_EditControlTypeId) {
      BSTR role{};
      current->get_CurrentAriaRole(&role);
      bool isForm = role && !_wcsicmp(role, L"form");
      SysFreeString(role);
      if (!isForm) {
        ComPtr<IUIAutomationElement5> landmark;
        int kind{};
        isForm = SUCCEEDED(current.As(&landmark)) &&
                 SUCCEEDED(landmark->get_CurrentLandmarkType(&kind)) &&
                 kind == UIA_FormLandmarkTypeId;
      }
      if (isForm) {
        *form = identity(current.Get());
        if (form->empty()) return false;
      }
    }
    UIA_HWND handle{};
    if (SUCCEEDED(current->get_CurrentNativeWindowHandle(&handle)) && handle == window)
      return !out.document.empty() && window == GetForegroundWindow();
    Element parent;
    if (FAILED(walker->GetParentElement(current.Get(), &parent)) || !parent) return false;
    current = parent;
  }
  return false;
}

static bool samePage(const Target& expected, const Target& actual) {
  return expected.window == actual.window && expected.url == actual.url &&
         expected.document == actual.document;
}
constexpr UINT ready = WM_APP + 12;
constexpr UINT verified = WM_APP + 13;
static std::atomic<unsigned> generation{};
static std::atomic<bool> busy{};
static std::mutex gate;
static std::condition_variable wake;
static Account requested;
static bool checkPage, verifyResume;
static Result result;
struct InputJob {
  unsigned ticket;
  HWND window;
  ULONGLONG deadline;
  IUIAutomationValuePattern* valuePattern;
  bool active() const {
    return generation == ticket && GetTickCount64() < deadline && GetForegroundWindow() == window;
  }
};
static std::vector<INPUT> keystrokes(const wchar_t* text, size_t length) {
  std::vector<INPUT> keys;
  keys.reserve(length * 2 + 4);
  {
    INPUT ctrl{}, a{};
    ctrl.type = a.type = INPUT_KEYBOARD;
    ctrl.ki.wVk = VK_CONTROL;
    a.ki.wVk = 'A';
    keys.push_back(ctrl);
    keys.push_back(a);
    a.ki.dwFlags = ctrl.ki.dwFlags = KEYEVENTF_KEYUP;
    keys.push_back(a);
    keys.push_back(ctrl);
  }
  for (size_t i = 0; i < length; i++) {
    INPUT key{};
    key.type = INPUT_KEYBOARD;
    key.ki.wScan = text[i];
    key.ki.dwFlags = KEYEVENTF_UNICODE;
    keys.push_back(key);
    key.ki.dwFlags |= KEYEVENTF_KEYUP;
    keys.push_back(key);
  }
  return keys;
}
static bool modifiersDown() {
  for (int key : {VK_CONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN})
    if (GetAsyncKeyState(key) & 0x8000) return true;
  return false;
}
static bool send(void* context, const wchar_t* text, size_t length) {
  auto& job = *static_cast<InputJob*>(context);
  if (!length || length > 1024 || modifiersDown()) return false;
  if (job.valuePattern) {
    BSTR value = SysAllocStringLen(text, static_cast<UINT>(length));
    if (!value) return false;
    bool ok = job.active() && job.valuePattern->SetValue(value) == S_OK;
    SecureZeroMemory(value, length * sizeof(wchar_t));
    SysFreeString(value);
    return ok;
  }
  auto keys = keystrokes(text, length);
  bool ok = job.active() &&
            SendInput(static_cast<UINT>(keys.size()), keys.data(), sizeof(INPUT)) == keys.size();
  SecureZeroMemory(keys.data(), keys.size() * sizeof(INPUT));
  return ok;
}

struct Field {
  Element element;
  std::vector<int> id, form;
  Text automationId;
  RECT bounds{};
  bool password{};
};
struct Session {
  Target initial;
  std::vector<Field> fields;
};

static bool aligned(const RECT& first, const RECT& second) {
  LONG width = std::min(first.right - first.left, second.right - second.left);
  LONG height = std::max(first.bottom - first.top, second.bottom - second.top);
  LONG overlap = std::min(first.right, second.right) - std::max(first.left, second.left);
  return width > 0 && first.bottom > first.top && second.bottom > second.top &&
         overlap * 2 >= width && second.top >= first.bottom - 2 &&
         second.top - first.bottom <= height * 5;
}

static bool related(const Field& user, const Field& password, bool login) {
  if (user.id == password.id || user.form != password.form) return false;
  return !user.form.empty() || (login && aligned(user.bounds, password.bounds));
}

static bool loginAction(IUIAutomation* ui, IUIAutomationElement* doc, const Target& page,
                        const Field& last) {
  std::vector<Element> buttons;
  if (!elements(ui, doc, UIA_ButtonControlTypeId, buttons)) return false;
  for (auto& button : buttons) {
    auto name = labelOf(button.Get());
    RECT bounds{};
    if (!loginPage(name) || excluded(name) || contains(name, {L" with ", L"使用", L"通过"}) ||
        FAILED(button->get_CurrentBoundingRectangle(&bounds)) || !aligned(last.bounds, bounds))
      continue;
    Target action;
    std::vector<int> form;
    if (locate(ui, page.window, button, action, &form) && samePage(page, action) &&
        last.form == form)
      return true;
  }
  return false;
}

static bool editable(IUIAutomationElement* field, bool& password) {
  BOOL enabled{}, hidden{}, secret{}, readOnly{};
  CONTROLTYPEID type{};
  if (FAILED(field->get_CurrentControlType(&type)) ||
      (type != UIA_EditControlTypeId && type != UIA_ComboBoxControlTypeId))
    return false;
  if (FAILED(field->get_CurrentIsEnabled(&enabled)) || !enabled ||
      FAILED(field->get_CurrentIsOffscreen(&hidden)) || hidden ||
      FAILED(field->get_CurrentIsPassword(&secret)))
    return false;
  auto value = valuePatternOf(field);
  if (type == UIA_ComboBoxControlTypeId && (secret || !value)) return false;
  if (value && (FAILED(value->get_CurrentIsReadOnly(&readOnly)) || readOnly)) return false;
  password = secret != 0;
  return true;
}

static bool detect(IUIAutomation* ui, HWND window, Session& session) {
  if (!ui || !window || window != GetForegroundWindow() || !browser(window)) return false;
  Element root, doc;
  std::vector<Element> documents, fields;
  if (FAILED(ui->ElementFromHandle(window, &root)) || !root ||
      !elements(ui, root.Get(), UIA_DocumentControlTypeId, documents))
    return false;
  for (auto& element : documents) {
    Target page;
    if (!locate(ui, window, element, page)) continue;
    if (doc) return false;
    doc = element;
    session.initial = std::move(page);
  }
  if (!doc) return false;
  auto& initial = session.initial;
  auto path = initial.url.substr(0, initial.url.find_first_of(L"?#"));
  auto slash = path.find(L'/', 8);
  path = slash == Text::npos ? L"" : path.substr(slash);
  CharLowerBuffW(path.data(), static_cast<DWORD>(path.size()));
  auto title = labelOf(doc.Get());
  if (excluded(path) || excluded(title) || !elements(ui, doc.Get(), UIA_EditControlTypeId, fields))
    return false;
  std::vector<Field> users;
  Field password;
  for (auto& element : fields) {
    Field field;
    if (!editable(element.Get(), field.password)) continue;
    Text automationId;
    auto label = labelOf(element.Get(), &automationId);
    if (!field.password && !accountLabel(label)) continue;
    Target page;
    if (!locate(ui, window, element, page, &field.form) || !samePage(initial, page)) continue;
    if (excluded(label)) return false;
    field.element = element;
    field.id = identity(element.Get());
    if (field.id.empty()) return false;
    element->get_CurrentBoundingRectangle(&field.bounds);
    if (field.password) {
      if (password.element) return false;
      field.automationId = std::move(automationId);
      password = std::move(field);
    } else
      users.push_back(std::move(field));
  }
  if (!password.element && users.size() != 1) return false;
  bool login = loginPage(path) || loginPage(title);
  if (!login && (!password.element || password.form.empty() || users.empty()))
    login = loginAction(ui, doc.Get(), initial, password.element ? password : users.front());
  if (!password.element || users.empty()) {
    if (!login) return false;
    session.fields.push_back(password.element ? std::move(password) : std::move(users.front()));
  } else {
    for (auto& user : users) {
      if (!related(user, password, login)) continue;
      if (!session.fields.empty()) return false;
      session.fields.push_back(std::move(user));
    }
    if (session.fields.empty()) return false;
    session.fields.push_back(std::move(password));
  }
  return window == GetForegroundWindow();
}

static bool refresh(IUIAutomation* ui, Session& session, bool resume = false) {
  Session next;
  if (!detect(ui, session.initial.window, next) || !samePage(session.initial, next.initial))
    return false;
  if (!resume) {
    if (session.fields.size() != next.fields.size()) return false;
    for (size_t i = 0; i < session.fields.size(); ++i) {
      auto& a = session.fields[i];
      auto& b = next.fields[i];
      if (a.id != b.id || a.password != b.password || a.form != b.form ||
          a.automationId != b.automationId)
        return false;
    }
  }
  session = std::move(next);
  return true;
}

static bool focused(IUIAutomation* ui, const Field& field) {
  Element current;
  BOOL active{}, secret{};
  return SUCCEEDED(ui->GetFocusedElement(&current)) && current &&
         identity(current.Get()) == field.id &&
         SUCCEEDED(current->get_CurrentHasKeyboardFocus(&active)) && active &&
         SUCCEEDED(current->get_CurrentIsPassword(&secret)) && bool(secret) == field.password;
}

static bool accountReady(const Field& field, const Text& expected) {
  if (field.password) return false;
  auto value = valuePatternOf(field.element.Get());
  if (!value) return false;
  BSTR text{};
  bool matches = SUCCEEDED(value->get_CurrentValue(&text)) && text &&
                 expected.compare(0, expected.size(), text, SysStringLen(text)) == 0;
  SysFreeString(text);
  return matches;
}

static bool samePassword(const Field& before, const Field& after) {
  if (!before.password || !after.password || before.form != after.form ||
      before.automationId != after.automationId)
    return false;
  if (before.id == after.id) return true;
  RECT overlap{};
  return !before.automationId.empty() && IntersectRect(&overlap, &before.bounds, &after.bounds);
}

static bool transientForeground(HWND browserWindow, HWND foreground) {
  if (!foreground) return true;
  DWORD browserPid{}, foregroundPid{};
  if (!GetWindowThreadProcessId(browserWindow, &browserPid) ||
      !GetWindowThreadProcessId(foreground, &foregroundPid) || browserPid != foregroundPid)
    return false;
  return GetAncestor(foreground, GA_ROOTOWNER) == browserWindow;
}

static bool waitForPassword(IUIAutomation* ui, unsigned ticket, Session& session,
                            const Text& username, ULONGLONG deadline) {
  const auto until = std::min(deadline, GetTickCount64() + 1250);
  const auto& page = session.initial;
  const auto& user = session.fields.front();
  ULONGLONG stableSince{};
  while (ticket == generation && GetTickCount64() < until) {
    Sleep(25);
    HWND foreground = GetForegroundWindow();
    if (foreground != page.window) {
      if (!transientForeground(page.window, foreground)) return false;
      stableSince = 0;
      continue;
    }
    Session next;
    if (!detect(ui, page.window, next)) {
      stableSince = 0;
      continue;
    }
    if (!samePage(page, next.initial)) return false;
    if (next.fields.size() != 2) {
      stableSince = 0;
      continue;
    }
    const auto& account = next.fields.front();
    const auto& password = next.fields.back();
    if (account.password || account.id != user.id || account.form != user.form ||
        !samePassword(session.fields.back(), password))
      return false;
    if (!accountReady(account, username) || (!focused(ui, account) && !focused(ui, password))) {
      stableSince = 0;
      continue;
    }
    auto now = GetTickCount64();
    if (!stableSince) stableSince = now;
    if (now - stableSince < 150) continue;
    session = std::move(next);
    return true;
  }
  return false;
}

static bool focusField(IUIAutomation* ui, unsigned ticket, const Target& page, const Field& field,
                       ULONGLONG deadline) {
  if (ticket != generation || GetTickCount64() >= deadline ||
      page.window != GetForegroundWindow() || !browser(page.window) ||
      identity(field.element.Get()) != field.id)
    return false;
  if (!focused(ui, field)) {
    if (FAILED(field.element->SetFocus())) return false;
    auto until = std::min(deadline, GetTickCount64() + 850);
    while (!focused(ui, field)) {
      if (ticket != generation || GetTickCount64() >= until || page.window != GetForegroundWindow())
        return false;
      Sleep(20);
    }
  }
  Target now;
  std::vector<int> form;
  bool secret{};
  return editable(field.element.Get(), secret) && secret == field.password &&
         locate(ui, page.window, field.element, now, &form) && form == field.form &&
         samePage(page, now) && focused(ui, field) && ticket == generation &&
         GetTickCount64() < deadline;
}

static bool prepareFirstField(IUIAutomation* ui, unsigned ticket, Session& session,
                              ULONGLONG deadline) {
  if (ticket != generation || !refresh(ui, session) || ticket != generation) return false;
  const auto& first = session.fields.front();
  if (!focusField(ui, ticket, session.initial, first, deadline)) return false;
  if (!first.password) return true;
  Sleep(65);
  return ticket == generation && refresh(ui, session);
}

static bool fill(IUIAutomation* ui, unsigned ticket, Session& session, const Account& account,
                 ULONGLONG deadline) {
  if (!prepareFirstField(ui, ticket, session, deadline)) return false;
  const auto& page = session.initial;
  for (size_t i = 0; i < session.fields.size(); ++i) {
    if (i && !waitForPassword(ui, ticket, session, account.user, deadline)) return false;
    const auto& field = session.fields[i];
    auto valuePattern = valuePatternOf(field.element.Get());
    if (i && !valuePattern && !focusField(ui, ticket, page, field, deadline)) return false;
    if (!focused(ui, field) && !(i && valuePattern && focused(ui, session.fields.front())))
      return false;
    InputJob job{ticket, page.window, deadline, valuePattern.Get()};
    if (!mini_value(page.url.data(), page.url.size(), account.id.data(), account.id.size(),
                    account.user.data(), account.user.size(), field.password, &job, send))
      return false;
  }
  return true;
}

static void cancel() {
  ++generation;
  std::lock_guard<std::mutex> lock(gate);
  result = {};
  requested = {};
  checkPage = verifyResume = false;
  wake.notify_one();
}

static void request(Account account = {}, bool resume = false) {
  std::lock_guard<std::mutex> lock(gate);
  verifyResume |= resume;
  if (account.id.empty())
    checkPage = true;
  else
    requested = std::move(account);
  wake.notify_one();
}

static void runSession(IUIAutomation* ui, HWND receiver, HWND window, unsigned ticket) {
  Session session;
  Result data;
  bool found = detect(ui, window, session);
  if (!found && ui && ticket == generation && window == GetForegroundWindow() && browser(window)) {
    Sleep(120);
    session = {};
    found = ticket == generation && detect(ui, window, session);
  }
  if (found && generation == ticket) {
    auto& url = session.initial.url;
    mini_accounts(url.data(), url.size(), &data.accounts,
                  [](void* context, const wchar_t* site, const wchar_t* id, const wchar_t* user,
                     const wchar_t* title) {
                    static_cast<std::vector<Account>*>(context)->push_back({site, id, user, title});
                  });
  }
  std::unique_lock<std::mutex> lock(gate);
  if (generation != ticket) return;
  result = std::move(data);
  if (!PostMessage(receiver, ready, ticket, 0) || result.accounts.empty()) return;
  while (true) {
    wake.wait(lock, [&] { return generation != ticket || checkPage || !requested.id.empty(); });
    if (generation != ticket) return;
    Account account = std::exchange(requested, Account{});
    bool resume = std::exchange(verifyResume, false);
    checkPage = false;
    lock.unlock();
    Result reply;
    reply.finished = !account.id.empty();
    if (reply.finished) reply.success = fill(ui, ticket, session, account, GetTickCount64() + 3000);
    if (!reply.success && generation == ticket) reply.stale = !refresh(ui, session, resume);
    lock.lock();
    if (generation != ticket) return;
    if (!reply.finished && !reply.stale) {
      if (resume) PostMessage(receiver, verified, ticket, 0);
      continue;
    }
    result = std::move(reply);
    if (!PostMessage(receiver, ready, ticket, 0) || result.stale) return;
  }
}
static bool start(HWND receiver, HWND window) {
  if (busy.exchange(true)) return false;
  unsigned ticket = generation;
  std::thread([=] {
    HRESULT init = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    ComPtr<IUIAutomation> ui;
    if (SUCCEEDED(init))
      CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&ui));
    runSession(ui.Get(), receiver, window, ticket);
    ui.Reset();
    if (SUCCEEDED(init)) CoUninitialize();
    busy = false;
  }).detach();
  return true;
}
}
