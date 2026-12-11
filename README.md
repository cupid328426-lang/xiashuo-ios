# 夏说 iOS 壳（Capacitor）

小说阅读 App「夏说」的 iOS 壳工程：Capacitor 9 套壳，壳内加载 artifact 线上地址。
App 显示名：夏说；Bundle ID：`com.xiashuo.reader`。

## 做法

- App 是 fullstack（含服务端代理转发书源请求），**不离线打包前端**。
- 壳的 WebView 通过 `capacitor.config.ts` 里的 `server.url` 直接加载 artifact 线上地址。
- GitHub Actions（macOS runner）编译出**未签名** `.ipa`，用户用 AltStore 自签安装。

## 当前状态（2026-12-11）

脚手架已就绪：Capacitor 工程、iOS 原生项目（`ios/`）、构建工作流
（`.github/workflows/build-ipa.yml`）都在。构建本身还**没有跑**，卡在下面两件事：

### 卡点 1：本机 gh CLI 未登录 GitHub

`gh auth status` 显示未登录任何 GitHub 账号。按要求不替用户注册账号。
需要用户在**本机**执行 `gh auth login` 完成 GitHub 登录（会打开浏览器或给设备码），
之后再执行：

```bash
cd ~/workspace/xiashuo-ipa
gh repo create xiashuo-ios --public --source=. --push
gh workflow run build-ipa.yml
```

或手动在 GitHub 网页建仓库后：

```bash
git remote add origin https://github.com/<用户名>/xiashuo-ios.git
git push -u origin main
```

### 卡点 2：artifact 还没有公开线上地址

`artifact.status` 显示 `xiao-shuo-yue-du-qi` 未公开分享（`share.url` 为 null），
壳现在没有可加载的 URL。`capacitor.config.ts` 里的 `server.url` 目前是占位符
`https://REPLACE-WITH-PUBLIC-ARTIFACT-URL`。

需要用户明确同意公开分享该 artifact 后，把分享得到的线上地址填进
`capacitor.config.ts` 的 `server.url`，再执行 `npx cap sync ios`，提交并推送，
工作流才会编出能用的 IPA。注意：公开分享后任何人拿到链接都能打开这个 App 页面
（登录 token 存在各设备本地，不会随分享泄露）。

## 工作流

`.github/workflows/build-ipa.yml`：`macos-latest` 上 `npm ci` → `npx cap sync ios` →
`xcodebuild` 无签名构建（`CODE_SIGNING_ALLOWED=NO`）→ 打包 `Payload/*.app` 为
`Xiashuo-unsigned.ipa` → 上传为 Actions artifact。跑完后在 Actions 页面下载。

## AltStore 自签安装（IPA 拿到后）

1. iPhone 上装好 AltStore（官网 altstore.io，用电脑 AltServer 安装；欧盟可用 AltStore PAL）。
2. 把 `Xiashuo-unsigned.ipa` 传到 iPhone（隔空投送 / 文件 App 均可）。
3. 打开 AltStore → My Apps → 点 `+` → 选择该 `.ipa`，按提示用 Apple ID 登录签名
   （免费 Apple ID 证书有效期 7 天，同一 Wi-Fi 下 AltStore 可自动续签）。
4. 设置 → 通用 → VPN 与设备管理 → 信任该开发者证书。
5. 打开「夏说」使用。App 加载的是线上地址，使用时 iPhone 需要能联网。
