import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.xiashuo.reader',
  appName: '夏说',
  webDir: 'www',
  server: {
    // TODO: 填入 artifact xiao-shuo-yue-du-qi 公开分享后的线上地址。
    // 该 App 是 fullstack（含服务端代理转发书源请求），壳直接加载线上地址，
    // 不要改成本地打包。公开分享前没有可用的 URL，因此这里先占位。
    url: 'https://REPLACE-WITH-PUBLIC-ARTIFACT-URL',
    cleartext: false,
  },
};

export default config;
