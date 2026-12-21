# 翻页时钟 · iOS 原生工程

这是「翻页时钟」的 iOS 原生外壳工程，基于 **Capacitor 8 + Swift Package Manager**，内嵌了完整的翻页时钟网页应用，并完成了 iOS 专属适配：

- 自定义 App 图标与深色启动画面
- 状态栏文字跟随主题自动切换明暗
- 屏幕常亮使用原生 `KeepAwake` 插件
- 原生环境中隐藏无效的「全屏」「安装到桌面」入口
- 不注册 Service Worker，离线能力由 App 内置资源提供

> 重要：`.ipa` 的最终编译必须在 macOS / Xcode 上完成；要安装到 iPhone，还必须使用你自己的 Apple ID（免费或付费开发者账号）签名。当前工程已经准备好，但**不包含任何签名证书或 Apple 凭据**。

## 先看这里：你需要哪条路线

| 目标 | 需要什么 | 推荐方式 |
| --- | --- | --- |
| 免费安装到自己的 iPhone | 一个 Apple ID | GitHub Actions 生成未签名 IPA → 用 Sideloadly 签名安装（约 7 天有效，可重新签名） |
| 在 Mac 上自己调试 / 安装 | Mac + Xcode 26 | 用 Xcode 打开工程，选择个人或团队签名后运行 |
| TestFlight / App Store | 付费 Apple Developer Program 账号 | 在 Xcode 中 Archive，或再配置带证书的 CI 签名流程 |
| 不想折腾签名，长期免费用 | 一个 HTTPS 地址 | 直接用 iPhone Safari 的「添加到主屏幕」（PWA），无需 IPA |

## 方案 A：没有 Mac，用 GitHub Actions 自动出 IPA

这条路线不需要 Mac。GitHub 提供 macOS 构建机，负责编译；下载到未签名 IPA 后，再用 Windows 上的 Sideloadly 用你的 Apple ID 签名并安装到 iPhone。

### A1. 把工程上传到 GitHub

仓库根目录必须是本文件夹 `flip-clock-ios`（`package.json` 要在仓库根目录）。`node_modules`、`build` 不需要上传，`.gitignore` 会忽略它们。

使用 Git 命令行：

```bash
cd flip-clock-ios
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/<你的账号>/flip-clock-ios.git
git push -u origin main
```

也可以使用 GitHub Desktop：把 `flip-clock-ios` 文件夹添加为本地仓库并 Publish。注意一定要包含隐藏文件夹 `.github`，打包上传时不要漏掉。

### A2. 触发自动打包

推送到 `main` / `master` 会自动触发；也可以在 GitHub 仓库中进入：

**Actions → Build unsigned iOS IPA → Run workflow**

等待构建完成（首次需要解析 Swift Package 依赖，通常几分钟）。在运行记录页底部下载 artifact：

**flip-clock-ios-unsigned** → 解压后得到 `App-unsigned.ipa`。

### A3. 用 Sideloadly 签名并安装

1. 在 Windows / macOS 上安装 [Sideloadly](https://sideloadly.io/)。
2. 用数据线连接 iPhone，解锁并点击「信任此电脑」。
3. 打开 Sideloadly，把 `App-unsigned.ipa` 拖进去，输入你的 Apple ID，点击 Start。
4. 按屏幕提示完成双重认证。
5. 首次安装后，在 iPhone 上进入 **设置 → 通用 → VPN 与设备管理**，信任对应的开发者证书。
6. iOS 16 及以上首次运行可能要求开启开发者模式：**设置 → 隐私与安全性 → 开发者模式 → 开启**，然后重启手机。

> 免费 Apple ID 签名的应用大约 7 天后会失效，需要重新用 Sideloadly 签名安装；付费 Apple Developer 账号有效期更长。这个限制来自 Apple，无法由工程绕过。

如果签名时提示 Bundle ID 已被占用，请在 Xcode 的 **Signing & Capabilities** 中把 Bundle Identifier 改成你自己的唯一 ID（例如 `com.yourname.flipclock`）。

## 方案 B：用 Mac + Xcode 编译

环境要求：macOS、Xcode 26 或更新版本、Node.js 24、pnpm。

```bash
cd flip-clock-ios
pnpm install --frozen-lockfile
pnpm exec cap sync ios
open ios/App/App.xcodeproj
```

也可以在 Mac 上直接执行未签名构建：

```bash
bash scripts/build-unsigned-ipa.sh
```

产物是项目根目录下的 `App-unsigned.ipa`（未签名，仍需签名后安装）。

### Xcode 中签名

1. 打开 `ios/App/App.xcodeproj`（注意不是 `.xcworkspace`，Capacitor 8 使用 Swift Package Manager）。
2. 选择左侧项目 → TARGET `App` → **Signing & Capabilities**。
3. 勾选 **Automatically manage signing**，选择你的 Team（免费 Apple ID 也会有一个 Personal Team）。
4. 如果提示 Bundle Identifier 冲突，改成你自己的唯一 ID。
5. 连接 iPhone，选择设备后点击 Run，即可直接安装到手机。
6. 要生成可分发的已签名 IPA：**Product → Archive**，然后在 Organizer 中选择 Distribute App。TestFlight 和 App Store 需要付费 Apple Developer Program 账号，并先在 App Store Connect 创建 App 记录。

## 原生适配说明

Web 页面在 `www/`，iOS 工程在 `ios/App/`。原生模式会自动识别 Capacitor 环境：

- 状态栏：主题为「夜幕 / 深海」时使用浅色文字，主题为「暖纸」时使用深色文字
- 屏幕常亮：优先调用原生 `KeepAwake` 插件，没有原生插件时回退到浏览器 Wake Lock
- 「全屏」按钮和「安装到桌面」区域在原生 App 中自动隐藏
- 字体、布局、翻页动画、主题、12/24 小时制、声音等全部与网页版一致
- 设置存储在本机的 WebView 中，不上传任何数据

工程当前配置：

| 项目 | 值 |
| --- | --- |
| 显示名称 | 翻页时钟 |
| Bundle Identifier | `com.flipclock.ios` |
| 版本 | 1.0.0 (Build 1) |
| 最低系统 | iOS 15.0 |
| 屏幕方向 | iPhone / iPad 横竖屏均支持 |
| 原生插件 | `@capacitor/status-bar` 8.0.4、`@capacitor-community/keep-awake` 8.0.1 |

## 修改 Web 内容后

`flip-clock-ios/www/` 是独立副本。修改页面后，在 `flip-clock-ios` 目录运行：

```bash
pnpm exec cap sync ios
```

再提交并触发构建。GitHub Actions 每次构建也会自动执行 `cap sync ios`。

## 文件结构

```text
flip-clock-ios/
├─ www/                             内嵌的翻页时钟 Web 资源
├─ capacitor.config.json            Capacitor 配置（名称、Bundle ID、状态栏）
├─ package.json / pnpm-lock.yaml    Node 依赖与锁定版本
├─ .npmrc                           pnpm hoisted 布局（匹配 Swift Package 路径）
├─ ios/
│  └─ App/
│     ├─ App.xcodeproj/             Xcode 工程（含共享 Scheme）
│     ├─ App/                       原生入口、Info.plist、Storyboard、资源
│     └─ CapApp-SPM/                Swift Package 依赖清单
├─ .github/workflows/ios-unsigned.yml   GitHub Actions 未签名 IPA 构建
├─ scripts/build-unsigned-ipa.sh    Mac 本地未签名构建脚本
├─ screenshots/                     原生界面预览
└─ README.md
```

## 原生界面预览

| 桌面 / 平板主界面 | 桌面 / 平板设置面板 |
| --- | --- |
| ![原生主界面](screenshots/ios-native-home.png) | ![原生设置](screenshots/ios-native-settings.png) |

<p>
  <img src="screenshots/ios-native-mobile.png" width="280" alt="原生模式手机主界面">
  <img src="screenshots/ios-native-mobile-settings.png" width="280" alt="原生模式手机设置面板">
</p>

> 以上是原生模式在无头浏览器中模拟出的界面（未包含 iPhone 状态栏）；真机最终效果以 Xcode 构建为准。

## 常见问题

**为什么不能直接给我一个能安装的 IPA？**

因为 iOS 的 IPA 必须经过 Apple 的代码签名才能被未越狱设备安装，签名需要你自己的 Apple ID / 开发者证书；另外编译需要 macOS 的 Xcode。这个 Windows 环境没有这两样东西，所以工程准备好后，最后一步需要你在 GitHub Actions / Mac 上完成。

**免费 Apple ID 能用多久？**

通过 Xcode 或 Sideloadly 用免费 Apple ID 安装的开发版，通常约 7 天后失效，重新签名安装即可继续使用。

**可以像 App Store 那样永久安装吗？**

需要付费 Apple Developer Program 账号，并通过 TestFlight、Ad Hoc 或 App Store 分发。

**只想免费用，不想每 7 天重签？**

把 `flip-clock` 网页版部署到 HTTPS 静态托管后，在 iPhone Safari 中点击分享按钮 →「添加到主屏幕」。这是真正的离线 PWA，没有签名过期问题，但入口是主屏幕图标，不是 `.ipa`。
