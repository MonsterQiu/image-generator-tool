# 作图工具

这是独立于 new-api 的纯静态作图网站。用户在页面里填写自己的 `Base URL` 和 `API Key`，前端直接调用：

```text
POST {Base URL}/responses
```

请求使用 Responses API 的 `image_generation` 工具，并保持 `stream: true`。

## 本地预览

可以直接打开 `index.html`，也可以用任意静态服务器：

```powershell
cd E:\image-generator-tool
npx serve .
```

## 部署

把整个目录上传到任意静态站点即可，例如 Cloudflare Pages、Vercel、Nginx 静态目录、宝塔静态站。

如果你的主站域名是 `https://api.example.com`，独立作图站部署在 `https://draw-tool.pages.dev`，可以用 Nginx 或 Cloudflare Worker 把：

```text
https://api.example.com/draw/
```

反代到独立作图站。

## 重要说明

- API Key 只存 `sessionStorage`，关闭标签页后会失效。
- Base URL、模型、尺寸、质量、提示词存 `localStorage`。
- 如果浏览器提示跨域，请确认你的中转站允许 CORS，或另做一层专门的 API 代理。
- 当前支持的尺寸选项：`auto`、`1024x1024`、`1024x1536`、`1536x1024`。
- 页面支持上传一张参考图并随提示词发送给 Responses；实际是否可用取决于你的中转站和上游模型是否支持 `input_image`。
- 原始响应不在前端展示，页面只保留生成、下载和连接配置入口。
