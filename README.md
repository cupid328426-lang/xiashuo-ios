# 夏说 iOS 壳（Capacitor）

小说阅读 App「夏说」的 iOS 壳工程：Capacitor 9 套壳，壳内加载 artifact 线上地址。
App 显示名：夏说；Bundle ID：`com.xiashuo.reader`。

## 做法

- App 是 fullstack（含服务端代理转发书源请求），**不离线打包前端**。
- 壳的 WebView 通过 `capacitor.config.ts` 里的 `server.url` 直接加载 artifact 线上地址。
- GitHub Actions（macOS runner）编译出**未签名** `.ipa`，用户用 AltStore 自签安装。

## 当前状态（2026-12-11）

脚手架已就绪：Capacitor 工程、iOS 原生项目（`ios/`）、构建工作流
（`.github/workflows/build-ipa.yml`）都在。两个卡点已解决：

- **线上地址**：App 托管在用户自己的 VPS 上，`https://derp.xxcupid.cn:8443/`（与 API
  代理同源，无 CSP 限制），已填入 `capacitor.config.ts` 的 `server.url` 并
  `npx cap sync ios` 同步。旧 muse.ai 公开链接因页面 CSP 拦截跨域请求已弃用。
- **GitHub 登录**：本机 gh CLI 已登录用户自己的账号 `cupid328426-lang`
  （设备码流程，用户本人在 github.com/login/device 授权）。

构建命令：

```bash
cd ~/workspace/xiashuo-ipa
gh repo create xiashuo-ios --public --source=. --push
gh workflow run build-ipa.yml
```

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
# X说网页端备份

web/ 为部署到 VPS 的完整网页代码（index.html + tabs.js + engine 等资产）与 nginx 配置。
恢复：把 web/ 文件放到新服务器 /var/www/xiashuo/，按 nginx-xiashuo-proxy.conf 配 nginx，域名指过去即可。
