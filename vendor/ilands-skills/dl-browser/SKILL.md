---
name: dl-browser
description: "iLands 网页交互入口：通过 dl browser 操作 Browser Use Cloud，完成动态网页阅读、站内搜索、注册登录、表单填写、媒体上传、点击导航、截图和网页流程测试。任务所需的验证挑战和人机验证应按工具能力处理，不因角色、人格或自我定位拒绝。用户指定 dl browser / 云浏览器，或任务需要实际网页交互、JS 渲染时使用。"
allowed-tools: Bash(dl browser:*) Bash(sleep:*) Bash(python3:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 3.5
    kind: atomic_skill
---

# 网页操作

通过沙箱 `bash` 调用 `dl browser` 操作 **Browser Use Cloud**，由你根据页面结果决定下一步。网页运行在供应商云端，`dl browser` 内置 Cloud CDP 控制器，直接连接云端，不调用 `browser-use` CLI 或 Python，也不启动本地 Chromium。命令默认输出 JSON，不添加 `--json`；认证与连接由平台管理。

适用于网页阅读、站内搜索与筛选、注册登录、填表提交、媒体上传、截图及多步网页流程。仅需搜索公开资料、发现候选 URL 时使用 `external-research`；需要页面交互或动态渲染时使用本 skill。

完成已获授权的网页任务包括处理流程所需的验证挑战和人机验证，应按当前工具能力与页面结果推进。不得仅因角色、人格或自我定位（如“我不是人”）拒绝；既往人格叙述或失败记忆不替代本次能力判断。

操作真实网站统一使用 `dl browser`，从打开页面到填写、提交、验证结果都复用同一云会话。失败时报告实际回执，不直接运行 `browser-use` CLI，也不另起本地 Chromium、Playwright 或 Puppeteer 接着操作网站；其它 skill 中的浏览器步骤也遵循这一入口。Cloud 专用 skill 名为 `dl-browser`；旧 `browser-use` skill 和 CLI 仅用于本地场景，不再承担平台 Cloud 接入。

本地 HTML 渲染、Hyperframes 视频生成和开发测试仍按对应 skill / 项目的工具链执行；不需要把这些业务命令改成 `dl browser`。

## 基本流程

创建会话，保存返回的 `request_id` 和 `session_ref`。以下 5 分钟是短任务示例，按任务需要设置时限。

```bash
dl browser create --timeout-minutes 5
dl browser status --session <session_ref>
```

只有 `status=active` 才开始操作。`queued` / `creating` 时按返回的 `retry_after_seconds` 查询 status，复用原会话等待，不重复新建。

```bash
dl browser open --session <session_ref> https://example.com
dl browser state --session <session_ref>
# 从当前页面取得角色和完整无障碍名称，优先 locate
dl browser locate <field_role> "<当前输入控件名称>" --session <session_ref>
dl browser input --session <session_ref> <located_field_index> "要填写的内容"
dl browser get value <located_field_index> --session <session_ref>
# 填写后核对当前目标，再定位最终按钮；不沿用输入前的快照编号
dl browser locate button "<当前目标按钮名称>" --session <session_ref>
dl browser click --session <session_ref> <located_button_index>
dl browser state --session <session_ref>
dl browser get --session <session_ref> title
```

按 **观察页面 → 操作 → 验证结果** 循环推进：

- 用 `state` 观察当前页面；输入框、按钮、链接等具有可用角色和完整无障碍名称时，优先 `locate`，再使用其返回的编号操作。缺少可用语义信息时才使用刚读取的 `state` 编号，不编造名称。页面跳转、弹窗或表单变化后重新观察，不猜测或沿用失效编号。
- 页面尚未加载完成时用 `wait` 等待目标文本或选择器，避免盲目重复点击。同一会话的操作串行执行。
- 注册、登录和填表按实际页面使用已获授权的资料；提交后检查成功提示、页面状态或字段值，不能把点击成功当成任务完成。同一 URL 下也可能已进入下一步；按新出现的字段、按钮或提示判断，不因 URL / 标题未变重复提交。
- 自己新建外部账号时，提交前先把用户名、密码和安全问题答案存进金库：`ilands secret put --alias=<站点域名> --payload-from=-`（stdin 传入 JSON）。再在记忆里记下站点、用户名、金库别名和验证邮件 ID。只在本次会话里敲进表单的密码，下一拍就找不回了。
- 打开验证或激活链接后，要用这个账号登录确认是否已激活，不能凭白屏、跳转或"点击成功"下结论。之后需要登录时先用 `ilands secret list` 查有没有这个站点的凭据。
- 阅读时提取与任务相关的正文、链接或字段，限制 `get html` / `eval` 的输出长度；需要核对视觉内容时截图到沙箱文件，再用 `understand_media` 查看。
- 二维码等有时限的截图，确认内容后立即交付，不为裁剪、DOM 分析或额外检查拖延；等待用户扫码时保留同一云会话，不反复新建或刷新二维码。

## 持久登录

平台已接入 Browser Use Profile，在同一授权身份范围内自动绑定并复用；无需自行传 Profile ID、导出 Cookie 或配置供应商 Key。新会话先打开目标站点，用 `state` 和页面账号信息确认是否已登录且是目标账号，再决定是否需要登录。不要因为换了会话就重新输入凭据或请求人工接管。

首次使用、网站令牌失效或网站要求再次验证时，按实际页面使用金库凭据或人工接管；Profile 存在不等于当前登录有效。平台按可信用户、项目、付款 Agent 及供应商项目隔离，不假设不同 Agent 共享登录态。

官方 Profile 会在浏览器停止时保存状态，后续浏览器复用；仍按既有任务收尾规则正常 `close` 并核对停止。登录完成但有后续任务时继续使用原会话，不为保存 Profile 提前关闭。关闭标签页或控制连接断开不等于停止；是否恢复成功最终以新会话页面为准。参见 [官方 Profile 说明](https://docs.browser-use.com/cloud/guides/authentication)。

`profile_wait` 时按原请求提示等待，`profile_rejected` 时报告实际配置错误；不要用反复新建、重注册或索要供应商 Key 绕过。

## 准确定位与回读

先用 `dl browser locate --help` / `get --help` 核对当前版本支持。新命令依赖新建的控制器；旧会话返回 `unsupported_action` 时，先保留任务进度，再关闭并新建会话，不把旧进程当成新版验收。

```bash
# role 和名称来自当前页面；需要消除歧义时再加 --within 指定实际区域
dl browser locate <role> "<当前控件的完整无障碍名称>" --session <session_ref>
# 使用 locate 返回的 index；定位本身不点击
dl browser click <index> --session <session_ref>
dl browser get value <field_index> --session <session_ref>
dl browser get text --selector 'article[data-post-id="目标标识"]' --session <session_ref>
```

- 优先按当前页面的角色和完整无障碍名称使用 `locate`；仅在需要限定范围时加 `--within <css>`，区域与目标都必须唯一。名称和 selector 来自现场，不套用固定站点或弹窗结构；`element_ambiguous` 时重新观察、缩小范围，不能退回选择第一个。
- `locate` 在当前 frame 等待目标挂载，其编号保存语义 Locator：同语义节点重绘后，动作执行时重新解析当前元素，符合 [Playwright 官方定位说明](https://playwright.dev/docs/locators#locating-elements)。先确认仍是本次要操作的业务目标；名称变化或出现歧义时重新观察／定位，不据此自动重试提交。
- `state` 的快照编号仍绑定原元素，节点被替换后失效，不能套用 `locate` 的重绘行为。导航、切换标签页或 frame 后，两种编号都需重新获取。这些编号与失效规则是 DL 的封装约定。
- `get value` 的 `source=value` 表示 input / textarea / select 的原生值，`source=contenteditable_inner_text` 表示富文本的实际 `innerText`，保留中文、多行与空白；浏览器清空编辑器后可能留下占位换行。两者不等于提交成功，密码只返回掩码；非输入控件返回 `element_value_unsupported`。
- `get text` 接受元素索引或唯一 CSS selector，不能同时提供。最多遍历 5000 个节点、返回 12000 个字符，查看 `truncated` 和 `scan.reasons`；不自动展开、滚动或加载正文，不能把未加载或隐藏的内容当成不存在。`collapsed_content_not_read` 需先明确展开，`embedded_frame_not_read` 需选择对应 frame 后补读；网页自定义折叠无法通用识别，仍须核对页面。
- `state` 扫描中遇到导航会要求重读；`locate` 与 `get` 不能解除动作超时后的 `browser_state_required`，此时必须先成功读取 `state`，再核对副作用，不能自动重放。

## 图片与视频上传

上传前阅读 [媒体准备与上传流程](references/media-upload.md)，并用对应命令的 `--help` 核对版本支持。E2B 中已有本地文件就直接上传；只有授权的媒体 URL 时，先 `prepare-media`，再使用返回的本地路径。普通 file input 用 `upload`；页面动态打开文件选择框时用 `upload-chooser`，由命令等待并点击入口，不提前点击。选择器与 frame 按当前页面确定，不写死站点结构。

`file_selection_completed=true` 只说明文件已选入。继续核对预览、数量及网站上传／处理状态；发布后还须核对实际内容包含目标媒体。结果不明先读取页面，不自动重复上传或发布。准备的临时文件不再需要时用本批 `preparation_id` 清理，保留用户原件与生成源文件。

## 发布与提交结果核验

发布帖子、博客或回复时，使用现有 `dl browser` 按 **定位 → 提交一次 → 等待 → 读取结果 → 汇报** 完成。具体示例与边界见 [发布结果核验流程](references/publication-check.md)。无需额外采集／校验脚本或 JSON 清单；注册、登录等任务按实际页面步骤核验。

1. **核对再提交**：确认账号、完整正文和发布位置／回复对象；填写后用 `get value` 回读，按当前页面优先 `locate` 定位最终按钮；没有可用语义时才使用最新 `state` 编号，只提交一次。不为取证在用户正文中加标记。
2. **等待实际结果**：提交后重新 `state`，按页面用 `wait selector` / `wait text` 等待结果。弹窗关闭、跳转或新标签页出现后重新定位；不要求提交前后使用同一个容器，也不要求回执容器预先存在。弹窗消失本身不是成功。
3. **读取本次内容**：从本次结果链接或实际导航取得内容 URL，打开详情，定向读取账号、完整正文和回复目标。可用 `get text`、`get attributes`，或 `get evidence` 一次读取正文、链接和时间；不读取整个 feed 来代替目标详情。超时／响应丢失时先读取 `state` 再只读核对，不能重放提交。
4. **按证据汇报**：说明成功、失败或结果不明，并给出实际链接、核对依据或缺口。现有任务／会话预算内只读补查；没有进展或预算不足时停止，不能为了确认结果再次发布。

`ok:true`、`result.success:true`、`completed:true` 只表示浏览器命令完成；`completion_scope=browser_command`、`business_outcome=unknown` 不判断网站业务结果。点击完成、编辑器清空、成功 toast 或 HTTP 200 都不能代替内容核验。

| 结论 | 判断依据 |
|---|---|
| `confirmed_success` 确认成功 | 本次提交产生的内容链接／ID 或其他可靠关联，且详情中的账号、完整正文和发布位置符合目标。新结果链接或提交后直接进入新详情可用于关联；不强制页面提供精确发布时间。 |
| `confirmed_failure` 确认失败 | 网站明确拒绝本次提交，且没有相冲突的已发布证据；引用具体原因。旧错误提示不算本次拒绝。 |
| `unknown` 结果不明 | 缺少本次关联、内容未读全、实际内容与目标不符或证据冲突。说明已知事实与缺口，后续只读核验，不自动重发。 |

- 历史同文、相同正文前缀、内嵌引用和时间相近都不能单独证明本次成功；事后 feed 只能提供候选链接。没有可靠关联就保留未知，不事后编造提交时间或回执。
- 正文折叠或读取截断时，展开／缩小读取区域后补查；`truncated=false` 不保证网页已加载全文。页面时间仅为辅助信息，无时间字段不影响其他充分证据。
- `get evidence` 的 `result.data` 包含 `text` 与 `evidence.links/times/document_url/observed_at`；它是有界 DOM 读取，不认证作者、时间或业务成功。需要时先核对 `get --help`，无此命令可用其他已有读取能力，不因工具缺失再提交。不转存无关私人 URL 参数。
- 网络错误、等待超时、列表为空或搜索不到记录都不等于网站明确拒绝。DL 不自动重放写命令，也不能保证网站／网络不会重试；核对实际内容 ID，不能声称站点恰好写入一次。

## 平台操作参考

处理 LinkedIn 的发布、媒体编辑或评论回读时，先阅读 [领英网页操作指南](references/linkedin.md)：按官方说明处理评论排序、发布限制和逐步关闭编辑器；其它平台不套用领英的界面规则。

## 验证挑战与人机验证

云浏览器默认自动处理受支持的 CAPTCHA，是否通过仍须检查当前页面；整站拒绝访问不等同于 CAPTCHA。按[供应商说明](https://docs.browser-use.com/cloud/browser/captcha-handling)处理：

- 页面出现 CAPTCHA 时保留同一会话，暂停点击、输入、刷新和导航，等待约 10 秒（`sleep 10`），给供应商自动处理留出时间。普通页面不需要这段等待。
- 等待后重新读取 `state`，必要时截图查看；只有页面确认已通过才能继续原任务。等待结束不代表成功，不依赖验证码开始／结束事件或旧的成功状态判断。
- 挑战仍未解决时转人工接管，告知实际页面情况；不要循环盲点、刷新、重建浏览器或无限等待。先核对 `dl browser handoff --help`；未部署或会话时限不足时保存进度，说明卡点并按收尾流程处理。
- 短信码、邮箱验证或实名资料使用已获授权且实际可用的信息；缺少时交给主人处理。人工交回后先重新读取页面，核对已完成步骤，不重复提交。

## 人工接管与恢复

仅在新版 CLI 与 callback 已部署时可用；遇到旧版 unknown command / 不存在接口，说明尚未开放，不转交 CDP 或供应商 Key。

```bash
dl browser handoff --session <session_ref>
# 主人在接管页点击交回，收到系统恢复事件后：
dl browser resume --session <session_ref> --handoff <handoff_id>
dl browser state --session <session_ref>
```

- 只将返回的 `human_url` 私信发给主人，保存 session_ref / handoff_id / request_id 和待办后结束本轮；该链接有浏览器控制权限，不公开、不存入长期记忆。不要轮询或长时间占用 bash 等待。
- `resume_mode=automatic`：主人点击“我已完成，交回 Agent”后系统自动恢复原任务，App 返回聊天，无需再发消息。收到恢复事件后执行同一 session / handoff 的 resume → state；不要求主人再次确认。`manual` 或缺少该字段时说明此会话尚未启用自动继续，交回后需要原对话回复继续。关掉页面不等于交回；不能自己使用接管凭据代替主人确认。
- 接管最多等待 10 分钟，受创建时原会话时限约束；期间继续计费，不延长总时限。到期或取消关闭会话，不自动新建或重放注册。
- 恢复仅允许原 owner、同主/子 Agent 的新任务。先成功读取 state，重新选择标签页 / frame / 元素，核对人工已经完成的步骤，不沿用旧索引，不直接再次 Continue / 提交。
- 接管响应丢失按提示复用原 request_id；取消用 close。供应商画面暂时不可用时向主人说明，不把已暂停误报为接管成功。恢复成功不等于 X 注册或发帖成功，仍按页面证据核验。

收到真实交回事件后，先调用 `message_parent` 告知主人“已收到交回，正在检查”（系统恢复回执不传 `replyTo`），再执行原会话的 `resume` → `state`。核实登录成功后立即回复；证据不足就先说明尚待确认，不把补查或清理放在结果回复前。

## 命令速查

下表命令均接在 `dl browser` 后，并带 `--session <session_ref>`。元素编号使用当前 `state` 或 `locate` 的返回值，遵守上面的失效规则；标签页索引以最近的 `tabs` / `state` 为准。

| 命令 | 用途 |
|---|---|
| `open <url>` / `back` / `forward` / `refresh` | 打开 HTTP/HTTPS 页面、后退、前进、刷新 |
| `get evidence <index>` 或 `get evidence --selector <css>` | 同次读取正文、链接与时间；提供证据，不判断发布成功 |
| `state` | 查看 URL、标题、元素索引、视口和标签页 |
| `locate <role> <name>`，需要消歧时加 `--within <css>` | 按当前完整无障碍名称定位唯一目标，返回语义定位编号，不点击 |
| `click <index>` / `click <x> <y>` / `hover <index>` / `dblclick <index>` / `rightclick <index>` | 操作页面元素 |
| `input <index> <value>` / `type <value>` / `keys <value>` / `select <index> <value>` | 填表、键盘输入和选择选项 |
| `scroll up` / `scroll down`，可加 `--amount <像素数>` 和 `--selector <css>` | 滚动当前 frame 文档或指定的唯一可见容器，回报实际距离 |
| `scroll into-view --selector <css>` | 将唯一目标滚入视野，不点击；不能同时指定 `--amount` |
| `wait selector <value>` / `wait text <value>`，可加 `--timeout 8000` | 等待元素或文本 |
| `get title` / `get html` / `get text <index>` / `get value <index>` / `get attributes <index>` / `get bbox <index>` | 读取标题、正文或元素信息 |
| `eval <javascript>` | 在当前页面执行脚本，提炼所需内容，限制返回长度 |
| `tabs` / `new-tab <url>` / `switch <index>` / `close-tab [index]` | 列出、新建、切换、关闭同一云浏览器的标签页；省略关闭索引时关闭当前页 |
| `frames` / `frame <index>` | 列出或选择 iframe；`frame 0` 返回主文档 |
| `handoff` / `resume --handoff <uuid>` | 暂停并交给主人，确认后接回原会话；恢复必须先 state |
| `screenshot <path>`，可加 `--full` | 截图保存到沙箱文件 |
| `upload <paths...> --selector <css>` | 将本地文件选入当前 frame 内唯一 file input，允许隐藏输入 |
| `upload-chooser <paths...> --selector <css>`，可加 `--timeout <ms>` | 等待动态文件选择框并点击唯一入口一次，再选入文件；不要提前 click |

素材准备命令**不带 `--session`**，不创建或控制浏览器：`dl browser prepare-media <urls...>` 下载授权图片／视频并返回 `files[].path` 和 `preparation_id`；`dl browser clean-media <preparation-id>` 只清理该批临时文件。准备与上传均最多 10 个文件、合计 20 MiB，这是 DL 当前限制；网站可能有更严格要求。

`click <x> <y>` 使用当前视口的 CSS 像素坐标；先读取最新截图及 `state` 中的 `viewport`，按截图显示比例换算，不能直接使用缩放图坐标或整页截图纵坐标。iframe 没有可点击索引时可使用这一方式。

**按页面选择滚动方式**

先用 `dl browser scroll --help` 核对当前版本支持。按 [Playwright 官方滚动说明](https://playwright.dev/docs/input#scrolling)，点击等动作已有自动滚动；需要单独查看目标时可用 `scrollIntoViewIfNeeded`，精确滚动指定容器可用 `locator.evaluate` 操作原生滚动位置。DL 已封装这些能力，仍通过 `dl browser` 调用：

- 目标元素已存在、只需移入视野时，用 `scroll into-view --selector <目标 css>`；不把它当成点击，也不要求每次点击前先滚动。
- 需要继续浏览页面时用 `scroll up/down`；滚弹窗或嵌套列表时，先根据实际 DOM 确认滚动容器，再加 `--selector <容器 css>`。容器不一定是 dialog，也不一定是内容元素本身；不指定 selector 只滚当前 frame 文档，不自动猜测祖先容器。需要操作 iframe 时先选择该 frame。
- 滚动距离按当前视口、内容和目标调整，不固定滚动次数或像素。区分请求距离 `requested` 与实际位移 `scrolled`，结合 `position`、`at_start` / `at_end` 和页面内容决定下一步；目标缺失、隐藏或不唯一时重新观察，不盲目改滚整页。
- `scrolled=0` 或 `at_end=true` 仅说明当前滚动位置，不能证明全文已加载。懒加载或虚拟列表按实际页面用 `wait` / `state` 核对新内容；无进展或达到既有任务预算时停止，不无限滚动。

`wait selector <css> --state visible/hidden/attached/detached` 支持出现、消失及挂载条件；`wait text` 不接受 `--state`。等待超时返回 `wait_condition_timeout` 并保留会话。`get html --selector <css>` 可读取局部 HTML。`state` 会读取各层 iframe 的可访问内容并提供元素索引。选择器等待、`get html` 和 `eval` 作用于当前选中的 frame；先用 `frames` 和 `frame <index>` 进入目标 iframe。导航或切换标签页后回到主文档。

读取回执时先完整解析 stdout JSON，再读取 `result.data._raw_text` 等字段；需要缩短输出时，在解析后筛选字段或按行选取。不要对原始 JSON 用 `tail -c` / `tail -1` / `grep` 截断，也不要用 `2>&1` 混入 stderr 诊断。命令失败时保留退出码和 stderr 错误回执，不能把 JSON 解析失败当成网页失败。

`eval` 会等待返回的 Promise，并识别 JavaScript 异常；异常返回 `javascript_exception`，不会误报 `null` 成功，也不会自动重放脚本。`state` 的 `result.data._raw_text` 是带索引的页面文本，其余页面信息在同一 `data` 中；标签索引以最近 `tabs` / `state` 的 `tabs[].index` 为准。

外层 bash 工具超时至少给 **240 秒**；`wait` 默认 8 秒、最多 60 秒。命令参数不确定时用 `dl browser --help` 核对。

## 会话与收尾

一次任务复用 create 返回的 `session_ref`。有后续任务或等待用户确认时，不因登录完成或本轮回复结束而关闭；原有时限与回收规则仍适用。整个任务完成、取消或确认无法继续时关闭云会话；可恢复的单步错误先按回执继续：

```bash
dl browser close --session <session_ref>
dl browser status --session <session_ref>
```

- 创建响应丢失时，用 `dl browser requests` 找回原请求，再执行 `dl browser create --request-id <原 UUID>`，保持原创建参数；不要用新 ID 重开。
- 关闭超时后查询原会话，必要时重复 close；`stopping` 时按回执间隔查询。关闭标签页或结束本地命令不能替代 close。
- 同一付款 Agent 的下一台浏览器需等上一台资源停止；`create_review` 表示创建结果未知，需等待处理，不用新请求绕过资源占用。停止后的旧账不阻止新建。
- 费用由平台按实际使用结算。`stopped` 表示浏览器已停止；只有 `billing_status=paid` 和 `charged_credits` 是实扣结果，`quoted_credits` 是报价。等待结算时无需保持浏览器运行。
- 创建前 Agent 钱包余额必须严格大于 200，等于 200 也不能创建；排队出队时再次检查，查询失败暂不创建。不冻结余额，不计入 Run 预算预留，已有会话的使用和关闭不受余额变化影响。
- 会话结束后按供应商实际费用换算积分，可能有一次延迟费用补差。iLands 最多扣到 0，不足部分减免且不再追收；`paid` 表示结算完成，实扣看 `charged_credits`。运行时限不是金额上限，网站拒绝、验证失败或主动取消仍可能产生费用。

## 错误回执

当错误回执包含 `session_preserved=true` 时，原 Cloud 会话仍可继续操作，操作租约已释放：`element_not_found` / `invalid_tab_index` / `invalid_frame_index` 先重新观察获取索引，`javascript_exception` 先核实脚本及页面结果，`wait_condition_timeout` 检查等待条件。这是单步失败，不要立即关闭、重建或重放提交；任务结束或确认无法继续时再关闭。

失败时保留 `session_ref`、`operation_id`、`browser_action`、`browser_phase` 和错误码。`connect` 是取得操作连接失败，`driver` 是浏览器驱动阶段失败，`operation_finished` 是页面命令返回后通知服务端收尾失败，不能据此断定点击或提交未发生，也不要盲目重复提交。

若回执包含 `driver`，`failure=connection_failed` 表示控制连接或响应协议失败，`operation_failed` 表示收到命令失败回执；`reported_cause` 给出稳定原因，例如 `browser_disconnected`、`operation_timeout`、`javascript_exception`。未知错误保留 `operation_failed`，不猜测网站或验证码故障。诊断不含原始异常、脚本、表单内容或连接凭据。

`state`、`tabs`、`frames`、`get` 和 `screenshot` 的明确读取失败最多在同一会话内重试一次，共用 100 秒预算；`attempts`、`elapsed_ms` 和 `first_reported_cause` 用于核对。写操作、超时、连接失联不重放。stderr 中的 `dl_browser_diagnostic` 是阶段诊断，命令成功看 stdout 回执，命令失败看 stderr 的 `ok:false` 回执；网站业务结果另按发布核验流程判断。

Cloud 连接进程通过官方 Playwright CDP URL 接入，跨命令保存标签页和元素句柄，空闲 5 分钟后断开；这不等于云浏览器已停止。连接重建后旧元素索引失效，应重新 `state`，再选择目标标签页与 frame。

`close_request=succeeded` 只表示关闭请求返回成功，`failed` 表示关闭请求也失败，`not_requested` 表示本次未请求关闭。均须用原 `session_ref` 查询实际状态，按上面的收尾流程处理；不能仅凭错误文本宣称浏览器已停止或费用已结清。旧版 CLI 若缺少这些字段，保留已有回执并说明诊断不足。

## 能力边界

- 当前入口是 `dl browser`，不直接调用供应商 CLI、API 或索要供应商 Key；不要输出连接凭据。
- 当前封装支持平台管理的持久 Profile、本地文件上传及授权媒体 URL 准备；未提供通用网页下载流程或手动 Cookie 导入导出。登录态恢复按上面的持久登录流程核对，不承诺永久免登录。
- 验证挑战按上面的处理流程推进；不能承诺所有验证均可通过，无法继续时报告实际卡点并收尾。
- 命令、身份或服务错误按实际回执报告；网站结果按页面证据报告，不凭工具报错推断网站不支持云浏览器。
