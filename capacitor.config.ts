import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.xiashuo.reader',
  appName: '夏说',
  webDir: 'www',
  server: {
    // App 托管在用户自己的 VPS 上（与 API 代理同源，无 CSP 限制）。
    // 旧公开链接的页面 CSP 会拦截全部跨域请求，已弃用。
    url: 'https://derp.xxcupid.cn:8443/',
    cleartext: false,
  },
};

export default config;
