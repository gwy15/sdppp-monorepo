# SD-PPP 2.0 前端代码仓库

### 如何开发：
- 准备工作
1. clone该仓库，记得`git submodule update --init --recursive`
2. 安装nodejs23+, 并安装pnpm`npm install -g pnpm`
3. 在本仓库`pnpm install`
4. 使用UXP Devtool添加插件，路径选择`<仓库根目录>/packages/sdppp-photoshop/plugins/manifest.json`

- 开始开发
1. 仓库目录运行 `npm run dev`
2. UXP Devtool里点`Load`

### 代码说明

项目采用react+less+antd.

入口文件在`packages/sdppp-photoshop/src/index.tsx`.

剩余问AI应该够了

### OpenAI GPT Image 2.6（个人 API 额度）

在 Photoshop 插件选择 **Google/OpenAI → OpenAI GPT Image 2.6**。这一模式固定直连 `https://api.openai.com/v1`，不使用 SDPPP 赞助者积分或第三方中转地址。

1. 在 [OpenAI API Keys](https://platform.openai.com/api-keys) 中选择拥有 API 额度的 Personal organization / project，创建 API Key；在插件的密码框输入。与 RunningHub 一样，密钥保存在 Photoshop 插件的本地存储中，未额外加密。重启后会自动读取。清空输入框即可删除保存的密钥。GPT Image 的密钥与其他自定义接口分开保存，仅用于 OpenAI 官方 API。
2. 选择 Sunburst（细节/编辑）或 Flare（快速迭代）。输入提示词；参考图留空即文生图，添加一张或多张参考图即图生图/编辑（最多 16 张）。可以选择画布、选区或本地图片，沿用插件的现有图像资源选择器。单张参考图须为 PNG、JPEG 或 WebP；JSON 数据 URL 长度上限 20 MiB，超出需先缩小或压缩。
3. 选择尺寸及画质，支持 4K 横图 `3840x2160` / 竖图 `2160x3840` 和 low/medium/high/xhigh/max。默认一张 `1024x1024`、high。点击运行后生成结果进入现有预览区，再按原流程导入 Photoshop。

API 用量在 OpenAI 平台计费。插件不会自动重试收费请求；发生网络错误时请先检查 [Usage](https://platform.openai.com/usage)，避免重复收费。需要能访问官方 API 的网络及对应模型权限（部分账户需要 [Organization Verification](https://help.openai.com/en/articles/10910291-api-organization-verification)）。编辑请求明确设置 `store: false`，不启用跨请求的存储编辑状态。

直接调用示例（注意：执行会产生 API 用量）：

```sh
curl https://api.openai.com/v1/images/generations \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"gpt-image-2.6-sunburst","prompt":"A mountain at sunrise","size":"3840x2160","quality":"high","n":1,"output_format":"png"}' \
  | jq -r '.data[0].b64_json' | base64 -d > image.png
```

[官方图像生成与计价文档](https://developers.openai.com/api/docs/guides/image-generation)；[编辑 API](https://developers.openai.com/api/reference/resources/images/methods/edit)。
