import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.xiashuo.reader',
  appName: '夏说',
  webDir: 'www',
  server: {
    // 静态版 artifact xia-shuo 的公开分享地址（已公开，2026-12-11）。
    // 静态版无服务端代理，App 在 iPhone 上直接连书源 API（接口已验证允许跨域）。
    url: 'https://muse.ai/s/xia-shuo-xkm6wxtxnjn2xlxc/WFfSCe3cE-DLP1_3HjuoUIDLjKx_Rw45xyDTQGcfy5A',
    cleartext: false,
  },
};

export default config;
