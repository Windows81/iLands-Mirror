# 媒体准备与上传

通过现有 `dl browser` 使用官方文件选择能力；无需另起浏览器、手写 CDP 文件注入或在页面中伪造上传事件。仅操作用户授权的素材与目标网站。以下路径、URL 和选择器均为占位，必须使用实际返回值或页面观察值。

## 先确认素材来源

- **E2B 本地已有文件**：直接传真实路径给上传命令，不必先变成公网 URL。路径来自实际生成／接收结果，不猜文件名。
- **只有媒体 URL**：先准备到沙箱；返回成功后读取顶层 `files[].path`，保存 `preparation_id`。这一步不需要浏览器会话，也不表示已上传。

```bash
dl browser prepare-media '<authorized_image_url>' '<authorized_video_url>'
```

`prepare-media` 仅接受授权的 HTTPS 图片／视频地址；iLands 私有媒体沿用现有身份解析，不自行导出 Cookie、索要供应商 Key 或转成公开文件。签名 URL 不放进长期记忆或公开结果。HTML 页面地址不是媒体文件；来源拒绝、过期或非媒体时按实际错误处理，不能靠扩展名宣称内容可用。

准备与上传当前均最多 10 个文件、合计 20 MiB；准备批次有 30 秒下载期限。这些是 DL 边界，不是供应商或目标网站的统一限制。网站允许的格式、数量、大小、时长及编码按实际页面核对；超限时说明原因，必要时使用已获授权的素材处理工具生成符合要求的版本，不绕过限制或擅自改变内容。

## 按当前页面选择一种上传入口

先确认目标标签页、frame 与表单。必要时定向读取 DOM 查找 file input 或上传按钮；不套用固定 X／博客 selector，不选择歧义结果中的第一个。

**已有唯一 `input[type=file]`**（允许隐藏）：

```bash
dl browser upload '<actual_local_path>' --selector '<actual_file_input_css>' --session <session_ref>
```

**点击入口才动态创建文件选择框**：

```bash
dl browser upload-chooser '<actual_local_path>' --selector '<actual_upload_button_css>' --session <session_ref>
```

`upload-chooser` 在点击前监听官方 filechooser 事件，随后点击一次并选入文件，不能提前用 `click` 打开选择框。其 `--timeout` 是点击与事件等待预算，默认 20000 毫秒，允许 1–20000；不是媒体上传／视频转码等待期限。

两种方式都接受多个本地路径，但先核对控件是否支持多选以及已存在的附件。不要为同一批文件依次执行两种方式。上传命令不接受 URL；DL 将沙箱文件内容交给云端浏览器，不假定两端共享文件路径。纯拖拽、目录选择或不可访问的输入不在本批能力范围，遇到时报告具体卡点。

## 区分选入、网站处理和最终发布

1. **选入文件**：`file_selection_completed=true` 表示浏览器文件选择完成；`business_outcome=unknown` 不判断网站上传成功。
2. **等待网站处理**：重新 `state`，按现场预览、进度、错误与提交控件状态选择 `wait selector` / `wait text`，不使用固定睡眠推断完成。图片核对预览与数量；视频核对预览及网站的上传／处理状态。必要时截图并查看媒体内容，不能只核对文件名。
3. **提交与核验**：网站允许提交且素材符合目标后，按 [发布结果核验](publication-check.md) 提交一次。详情中的正文正确不足以证明媒体发布成功，还要确认目标图片／视频。若网站发布后仍处理视频，按页面报告处理状态，不能提前声称完整成功。

选择框超时、连接中断或回执丢失时先成功读取 `state`，检查是否已有附件／进度／结果，再决定下一步；不自动重放点击、选入或最终提交。明确失败就报告站点原因；证据不足保留未知，不把缺少预览当成允许重发。等待与补查沿用既有任务／会话预算，不无限轮询。

## 清理本批临时素材

准备成功的文件在后续流程不再需要时清理；失败或取消也处理已有的成功准备批次。只使用本次返回的标识：

```bash
dl browser clean-media <preparation_id>
```

不要传目录路径或自行递归删除，不清理用户原件、E2B 生成源文件或其他批次。准备失败的部分文件由命令清理；清理成功只代表本地临时文件删除，不代表撤回网站附件、帖子或关闭云会话。需要继续任务时保留原浏览器，会话收尾仍遵循主 Skill。

## 官方依据与封装边界

[Playwright 上传说明](https://playwright.dev/docs/input#upload-files)支持 `Locator.setInputFiles`，动态入口使用先监听再点击的 [FileChooser](https://playwright.dev/docs/api/class-filechooser) 流程；DL 已封装，不要求 Agent 自写 Playwright 脚本。[自动等待](https://playwright.dev/docs/actionability)处理动作可执行性，不保证网站业务已完成。

URL 授权下载、批次清理与大小限制属于 DL 集成；素材核对和避免重复发布属于产品要求，不冒称官方规定。无需额外证据脚本、原文件与网站转码产物哈希一致，或网站提供精确发布时间。
