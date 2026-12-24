<p align="center">
  <img src="docs/images/logo.png" width="88" alt="PassKeeper">
</p>

<h1 align="center">PassKeeper</h1>

<p align="center">一款轻量的 Windows 本地密码管理器，帮你管理账号、密码和常用卡片。</p>

<p align="center">
  <strong>v2.0.1</strong> · Windows x64 · 无需注册 · 离线使用
</p>

<p align="center">
  <a href="#下载与运行">下载与运行</a> ·
  <a href="#迷你小窗">迷你小窗</a> ·
  <a href="#后台内存占用">后台内存占用</a> ·
  <a href="#数据与隐私">数据与隐私</a>
</p>

![浅色卡片视图中点击眼睛显示示例密码 123456，再点击密码复制并自动隐藏](docs/images/passwords.gif)

## 找到并复制密码

按名称搜索，点击眼睛显示密码，再点击明文即可复制。复制后，密码会立即重新隐藏。

- **常用优先**　收藏的条目始终排在前面。下次进入密码页时，收藏和未收藏的条目各自按成功复制次数从高到低排列。
- **按需记录**　只需填写名称和账号。密码、图标和备注都可以稍后补充。
- **两种视图**　列表方便逐行查找，网格方便通过图标定位。

## 迷你小窗

<img align="right" src="docs/images/mini.gif" width="310" alt="鼠标点击锁形图标展开迷你小窗，依次悬停在卡片和密码入口，再点击收回">

在设置中开启「显示迷你界面」，点击锁形图标展开小窗，选择银行卡或钥匙图标，直接进入卡片页或密码页。

- 拖动锁形图标即可跨屏移动。
- 小窗所在屏幕有全屏应用时自动隐藏，其他屏幕全屏不受影响。
- 支持开机后台启动。开启小窗后可隐藏托盘图标，关闭小窗时托盘图标自动恢复。

<br clear="right">

## 后台内存占用

本次实测中，Windows 任务管理器显示 PassKeeper 在后台占用 **6.1 MB** 内存。实际占用会随系统环境和运行状态变化。

隐藏主界面后，PassKeeper 会降低 WebView2 的内存使用目标。若 15 秒内没有重新打开，且没有待处理的弹窗，程序会释放主界面，迷你小窗和托盘功能仍可使用。

![任务管理器中绿色边框标出的 PassKeeper 进程，内存占用为 6.1 MB](docs/images/memory.png)

## 卡片管理

选择卡片类型后，PassKeeper 会自动归入「银行卡」「证件」或「其他」。银行卡可按发卡行和卡面类型区分，居民身份证可记录姓名与证件号码。

![卡片页按银行卡、证件和其他分组展示示例卡片](docs/images/cards.png)

> 界面演示中的账号、密码和卡片信息均为虚构数据。

## 下载与运行

前往 [GitHub Releases](https://github.com/baiaiKouun/PassKeeper/releases) 查看发布版本。如果页面中提供了 `PassKeeper.exe`，将它保存到固定目录后双击运行。

主界面需要 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。如系统缺少运行时，请先安装。

## 数据与隐私

密码库保存在本机，使用 AES-256-GCM 加密。账号、密码、卡片、备注和复制次数均保存在加密库中。主题、视图等偏好设置单独写入 `settings.json`。

| 解锁方式 | 密钥保护 | 使用时需要注意 |
| --- | --- | --- |
| Windows 账户（默认） | 通过 Windows DPAPI 保护密码库密钥 | 换机或重装系统前，不能只依赖复制库文件来恢复数据 |
| 独立登录密码 | 通过 Argon2id 从登录密码派生密钥，保护密码库密钥 | 请妥善保管登录密码，应用没有在线找回功能 |

正式版的默认密码库为 `%LOCALAPPDATA%\PassKeeper\vault.pkv`。可以在设置中查看或更改存储位置。备份时请先退出程序，再复制当前数据目录。换机前请在原环境仍可用时验证新环境能否解锁。

**复制后请留意系统剪贴板。** 界面重新隐藏明文后，复制的内容仍可能保留在 Windows 剪贴板或剪贴板历史中。
