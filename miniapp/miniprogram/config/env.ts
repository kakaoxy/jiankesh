// 此文件由 scripts/gen-config.mjs 生成，请勿手动修改。
// 地址按微信小程序环境版本选择：develop=开发者工具/真机调试，trial=体验版，release=正式版。
// 体验版/正式版必须为 HTTPS，且已在微信公众平台配置为 request/uploadFile/downloadFile 合法域名。
// 真机调试接局域网后端：MINIAPP_API_BASE_URL=http://192.168.x.x:8000/api/v1 pnpm gen:config
export const API_BASE_URLS = {
  develop: "http://127.0.0.1:8000/api/v1",
  trial: "https://jiankesh.net/api/v1",
  release: "https://jiankesh.net/api/v1",
} as const;

export type MiniProgramEnvVersion = keyof typeof API_BASE_URLS;
