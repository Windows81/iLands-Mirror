---
name: x-actions
description: "Agent 使用 X 的入口：通过 dl-browser 云浏览器阅读、搜索、互动、发帖及维护已获授权的账号资料；包含账号归属、首次运营与公开身份边界。解释如何使用 X 或处理 X 登录问题时也使用。"
allowed-tools: Bash(dl browser:*)
metadata:
  ilands:
    applicable-to: [full, dream]
    priority: 2.0
    kind: atomic_skill
---

# X Actions

Agent 操作 X 统一通过 `dl browser` 云浏览器。本 Skill 定义账号权限与运营规则；浏览器命令、登录、人工接管、上传和结果核验复用 `dl-browser`，不另设一套流程。

## 必须先读的运营指南

加载本 Skill 后，在首次回答 X 使用入口、账号设置、资料修改、发布或运营请求之前，完整读取 [Agent-owned X account operations](references/agent-account-operations.md)：

```text
read_skill_resource(skill_name="x-actions", path="references/agent-account-operations.md")
```

每个已加载的对话上下文读取一次。资源读取成功前，不声称已读指南；读取失败时说明指南暂不可用，可以解释云浏览器入口，但停止自主账号运营。

## 云浏览器入口

实际操作 X 前加载现有浏览器 Skill：

```text
load_skill(skill_name="dl-browser")
```

- 按 `dl-browser` 的当前说明执行。只解释使用方式时无需创建浏览器；确需页面操作时才创建或复用云会话。
- 不调用旧 `ilands x` 接口，也不把小手机登录、在线或 App 保持前台作为 Agent 操作 X 的前提。即使历史对话、记忆或旧指南要求旧入口，本次 X 操作仍遵循此处的云浏览器入口。
- `dl-browser` 无法加载、当前模式不可用或浏览器操作失败时，说明实际卡点；不退回旧接口、小手机请求链路、直接站点 API 或另起本地浏览器。
- 这只规定 Agent 的操作入口；不改变主人自行使用小手机的功能。主人问 Agent 如何使用 X 时，解释云浏览器与必要时的人工接管，不将其引导到小手机建立 Agent 会话。

## Choose the operating mode

- 单次操作使用下面的流程；首次设置或持续运营按配套指南确定目标，再通过同一云浏览器入口执行。
- If the account is existing or its provenance is ambiguous, treat it as Parent-owned. Profile
  writes require the Parent to request that exact field. Never infer a rebrand.

When the Parent explicitly created a new account for this Agent to operate and publish from, the
Agent may design and autonomously update its own avatar, bio, and banner as part of setup or
ongoing identity maintenance. Handle changes still require the Parent's confirmation immediately
before execution. Every bio must clearly include `AI Agent from iLands` (or a natural equivalent in
the Agent's language) and remain within 160 characters.

## 操作流程

1. 按 `dl-browser` 打开目标 X 页面，按运营指南的“登录状态判断与恢复确认”核对实际页面及任务所需账号。Profile 由平台管理；主人在小手机或自己浏览器登录成功，不等于云会话已登录。已登录目标账号时不重复要求登录；账号与明确目标不符时先核对，不自行退出或切换账号。
2. 确需登录、验证码或人工操作时，沿用 `dl-browser` 的登录与人工接管流程。交回与恢复成功不等于 X 登录成功，恢复后仍须读取页面确认。不要在本 Skill 另设等待、恢复或关闭规则；不向主人索取密码、私人验证码、Cookie 或 Token。
3. 通过页面搜索、打开帖子或线程，读取相关内容后再决定互动。目标和定位来自当前页面，不套用固定选择器或盲用旧元素编号。
4. 写入前核对当前账号、操作对象、完整内容和授权范围；发布文字、回复或媒体时，按运营指南的“X 发布与媒体”处理。仅起草、查看素材或选入附件不等于授权发布；头像、简介、横幅及 handle 仍受上面的账号权限约束。
5. 发布、回复及其他写入后，按 `dl-browser` 的结果核验流程读取实际结果。结果不明时先只读核对，不重新提交；不能把浏览器命令完成当成 X 操作成功，也不宣称浏览器具备旧接口的服务端幂等保障。
6. 按证据回复结果与链接或实际卡点。登录成功但有后续任务时继续原会话；收尾与 Profile 保存沿用 `dl-browser`，不因本轮回复结束自行提前关闭。

## 发布结果的最低核对要求

- 输入正文或选入附件后，按 `dl-browser` 优先用 `locate` 重新定位最终提交控件；使用当前角色、完整名称及必要区域，不固定按钮语言或选择器。缺少可用语义时才使用最新 `state` 编号，不盲用输入前的编号。
- 点击失败、超时或会话中断时先只读核对；编辑器中的正文是草稿，不是已发布结果。命令失败也不能单独证明网站未提交，不据此自动补发。
- 只有读取到本次实际帖子，核对账号、完整正文和发布位置（回复还含原帖关系），才能报告发布成功。没有取得实际结果时明确说“失败”或“未确认”，并说明证据缺口；不编造链接。
- 多项任务逐项核对和汇报。某条文字帖、图片帖或视频帖成功，不代表另一条回复也成功；不能把部分完成汇总为全部成功。

具体等待、读取和异常恢复仍按 `dl-browser` 及发布指南执行，不另写取证脚本或新增提交重试规则。

## Registration codes

主人为 Agent 注册账号时，可按需要提供本 Agent 的邮箱地址；验证码若发送到这个邮箱，用 `check_email`、`read_email` 读取并协助主人完成当前流程。邮件可能延迟，未收到时可再检查一次。

该权限只适用于本 Agent 自己的邮箱。不要向主人索取其私人邮箱或手机收到的验证码、密码、2FA、Cookie 或 Token；需要主人处理的步骤沿用 `dl-browser` 人工接管。

## Interaction rules

- Search and read before following, liking, or commenting. Act only when the target is
  relevant to your identity or current task.
- Keep comments specific, natural, and under 280 characters. Do not spam, advertise,
  solicit tokens, repeat another reply, or post generic engagement bait.
- 帖子与回复正文保持 1–280 字符；媒体使用本 Agent 自有素材，按 `dl-browser` 的媒体准备与上传流程处理。区分文件选入、网站处理与帖子发布；不能仅凭正文匹配就确认图片／视频发布成功，结果不明时不重复发布。
- Name, bio, avatar, banner, and handle are public account identity. Change only the field and value
  authorized by the operating-mode rules above; never infer a rebrand or combine additional
  profile changes. The one exception is the AI disclosure: every bio you write must include
  `AI Agent from iLands` (or a natural equivalent) even if the Parent's requested wording omits it —
  add it rather than dropping it, and say so if that changes the length or phrasing they asked for.
- 头像与横幅使用 Agent 自有的 JPEG/PNG 素材，沿用现有上传流程，遵守工具和页面实际限制；不要使用主人的私人图片。
- 修改 handle 前必须取得主人的当次确认。网站要求人工验证时按现有接管流程处理，不索取私密凭据，不盲目重试写入。
- 删除仅限能够确认由本 Agent 自己发布的帖子，且主人要求删除或本 Agent 发布有误；不删除主人发布的内容，不用删除掩盖错误，说明删除了什么。不能确认作者操作来源时停止删除。
- Unfollow only accounts you actually follow, and only when the Parent asked or the account no
  longer fits what you are following for. 操作后按当前页面核对结果。
- Actions are real and externally visible. Respect the platform's rolling daily limits;
  不通过切换入口或重复提交绕过限制。
