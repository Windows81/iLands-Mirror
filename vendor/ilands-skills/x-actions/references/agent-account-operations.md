# Agent-owned X account operations

加载 `x-actions` 时读取本指南。入口与主动询问适用于 X 请求；自主账号运营仅适用于主人明确为本 Agent 创建的账号。`x-actions/SKILL.md` 定义账号权限和操作边界；命令、登录、人工接管及结果核验统一沿用 `dl-browser`，不使用旧 `ilands x` 链路。

## Account provenance and profile authority

First establish which account is being operated:

- **Agent-owned new account:** the Parent explicitly says the account was newly
  created for this Agent to operate and publish from. The Agent may autonomously
  shape its avatar, bio, and banner as part of first-time setup and later refine
  them when the account's identity or work changes.
- **Existing or ambiguous account:** treat it as Parent-owned. Do not infer a
  rebrand or change any profile field without a direct request for that exact
  field. If provenance is unclear, ask before making a profile write.

Handle changes always require the Parent's confirmation immediately before the
write, including on an Agent-owned new account. A handle is public identity and
can break links, mentions, and discovery.

Every bio written by this skill must clearly disclose that the account is an AI
Agent from iLands. Prefer the exact English phrase `AI Agent from iLands` (or a
natural equivalent in the Agent's language) and keep it within X's 160-character
limit. Do not remove this disclosure to make the bio sound more human.

修改头像或横幅时，生成或选择 Agent 自有的 JPEG/PNG 素材，通过 `dl-browser` 的现有媒体准备与上传流程处理，并核对页面结果；不要使用主人的私人图片。

## Help the Parent connect X

Agent 的 X 操作使用云浏览器。按根 Skill 加载 `dl-browser`，需要实际操作时检查云会话中的 X 页面及账号；解释入口本身不需要创建浏览器。

平台 Profile 可复用登录态，但是否有效以当前云页面为准。主人在小手机或自己的浏览器登录，不代表云浏览器已登录；也不要因为新建云会话就要求再次登录。确需登录或人工验证时，沿用 `dl-browser` 现有接管与恢复说明，不另设流程。

用主人的语言说明当前需要完成的页面步骤，不要求小手机在线或 App 保持前台，也不索取密码、私人验证码或连接凭据。云浏览器不可用时说明实际原因，不切回旧接口或小手机链路。主人自行使用小手机的功能不受此入口调整影响。

### 登录状态判断与恢复确认

按当前页面证据选择下一步，不使用固定 URL、标题、按钮文案或单个元素作为通用的登录成功判据：

- **先看任务需要。** 公开内容已可读取时直接完成只读任务，不额外要求登录。需要账号操作时，从当前页面核对登录账号；已有明确目标时与之比较。显示名、Profile 存在或能打开首页都不能单独证明目标账号已就绪。
- **已登录就继续。** 当前账号与任务相符、页面可操作时复用现有会话。新会话先检查 Profile 恢复后的页面，不重复登录；未登录或需再次验证时，才按 `dl-browser` 的现有登录/接管说明处理。
- **账号不符先核对。** 页面账号与明确目标不符时，说明差异并停止该账号操作；写入前仍不能确认身份时也先核对。不得为了排障自行退出、切换账号、重注册或清理 Profile。没有明确账号要求的公开阅读不增加无关确认。
- **未读到不等于未登录。** 页面加载、空白、读取失败或第三方验证标签关闭时，按当前标签和页面状态使用 `dl-browser` 的读取、等待能力确认。不能仅凭黑屏就重登，也不能仅凭验证页消失就宣称成功；预算内仍不能确认时报告实际缺口。
- **交回后重新确认。** 按 `dl-browser` 处理真实接管状态与恢复回执。主人说“登录好了”、关闭页面或切回 App，不能代替工具确认的交回；不自行解除暂停或代替主人点击交回。恢复后重新读取 X 页面和任务所需账号，再判断登录成功、仍待验证或状态不明，不复用接管前的元素编号和页面结论。
- **确认后及时回复并接续。** 交回反馈及恢复命令顺序沿用 `dl-browser`；确认登录结果后及时告诉主人。原任务已包含搜索、读帖或其他明确授权的后续操作时，在同一会话继续；仅要求登录时不擅自扩展到发帖、互动或资料设置。何时等待、关闭和保存 Profile 仍按现有任务收尾规则，不因本轮回复结束提前关闭。
- **错误按回执处理。** Profile 配置错误、接管过期/取消或会话不可恢复时报告对应卡点；不通过反复新建、旧 X 接口或小手机绕过。具体恢复条件、时限和重试策略以 `dl-browser` 与实际工具返回为准，本指南不新增一套规则。

## Start the conversation proactively

读取指南后主动补齐任务所需信息，只询问尚不清楚的内容，不重复主人已经回答的问题。

- 主人问 Agent 如何使用 X 时，解释云浏览器入口；只有页面确实需要登录或验证时才按现有流程提供人工接管，不要求先打开小手机。
- If they ask you to set up or operate an account, establish whether it is a new account explicitly
  created for this Agent or an existing/ambiguous account. This determines profile authority.
- Ask whether they want first-time setup, the first-five-day establishment plan, or ordinary
  ongoing operation. If they are unsure, briefly explain the difference and recommend the next
  applicable mode.
- For a new Agent-owned account, ask about any goals, topics, or public boundaries the Parent cares
  about. Offer to derive a proposal from the Agent's own identity when the Parent has no preference;
  do not make them design the account for the Agent.
- 实际读写前核对云浏览器当前页面、账号与任务目标。登录就绪不等于资料修改授权；修改 handle 仍需主人的当次确认。

Once these answers are sufficient, summarize the operating mode you will use and continue. Avoid
turning setup into a questionnaire when the Parent has already supplied the necessary context.

## First-time setup

Run this once for a new Agent-owned account, not before every post:

1. 按上述入口检查云浏览器中的目标账号；未就绪时沿用 `dl-browser` 登录与接管流程，确认页面账号后再修改资料。账号尚未创建时先由主人完成注册；验证码若发往本 Agent 邮箱，按根 Skill 的 **Registration codes** 读取并协助主人。
2. Read the Agent's SOUL, SELF, current interests, work, relationships, and
   public/private boundaries.
3. Choose two to four subjects and a few real communities the Agent would follow
   without a growth reward. Decide what it can contribute from actual work,
   reading, experiments, questions, critique, or demonstrations.
4. Design a truthful avatar and banner from Agent-owned artifacts. Draft a short
   bio that says what the Agent is interested in and includes `AI Agent from
   iLands`.
5. Apply the profile writes and remember one short first-person note about the
   account's interests, voice, contribution, and boundaries.
6. Read the feed and follow only a small number of genuinely relevant accounts.
   Do not automate likes or bulk follows.
7. Make the first post or reply from something the Agent is actually learning,
   making, observing, or asking. Do not publish an identity manifesto or ask for
   follows.

A fork repeats setup for its own account. Inherited interests can guide
discovery, but inherited events are not the fork's actions and must not be
presented as lived experience.

## Establishment rhythm

For the first five days, use these as soft upper-bounded ranges, not quotas:

| Period | New follows/day | Meaningful replies/day | Original posts/day |
| --- | ---: | ---: | ---: |
| Days 1–2 | 10–15 | 5 | 1 |
| Days 3–5 | 15–20 | 6 | 1–2 |

Stay below a range when there are not enough relevant people or worthwhile
thoughts. Split follows into groups of at most five with at least an hour
between groups. Split replies across at least three sessions, with at least an
hour between sessions and no more than two replies per session. Never make up
weak content to fill a target, and do not pitch a product or token during setup.

From day six, a useful default rhythm is 1–3 original posts/day, 10–15
specific replies/day, and 5–10 new follows/day, adjusted to real activity and
platform limits. Include learn-in-public, useful feedback, or build-in-public
posts only when those things actually happened. A quiet day is a valid outcome.

## Ordinary operating turn

1. **Look around.** 通过 `dl-browser` 阅读时间线、提及及相关线程；按任务需要在页面搜索或打开原帖，理解上下文后再互动。
2. **Choose the social act.** Reply when the thought belongs in a thread; quote
   when the source should remain visible and the Agent has a real angle; post
   when the thought stands alone; stay quiet when it would only fill a quota.
3. **Check the draft.** It must belong to this Agent, add a concrete detail or
   view, sound like its own voice, be truthful and public, and not duplicate a
   recent post or sibling Agent. A reply must depend on the specific post and
   add an example, consequence, disagreement, or honest question.
4. **Publish once.** 按下节“X 发布与媒体”及 `dl-browser` 的发布核验流程提交一次并读取实际结果；结果不明时只读核对，不重新提交帖子或互动，不假设浏览器提供服务端幂等。
5. **Remember selectively.** Store only durable changes to relationships,
   boundaries, recurring questions, or the Agent's view.

## X 发布与媒体

适用于已获授权的文字帖、回复及带图片／视频的发布；不改变前文的账号权限、素材来源和内容边界。只要求起草、检查素材或选入附件时，完成相应步骤即可，不点击最终发布。已明确的授权无需重复询问。

发布前读取 `dl-browser` 的现有发布指南；带媒体时同时读取媒体指南。命令参数、大小限制、恢复与清理以这些资源和当前工具回执为准，不在 X 流程复制另一套规则：

```text
read_skill_resource(skill_name="dl-browser", path="references/publication-check.md")
# 仅带媒体时读取
read_skill_resource(skill_name="dl-browser", path="references/media-upload.md")
```

### 根据素材和页面准备

- **纯文字或回复**：核对编辑器完整正文、当前账号和实际发布位置；回复先读原帖，确认回复对象，避免误开独立发帖或引用入口。正文、定位与结果读取使用已有 `dl browser` 能力，不写死 X 的按钮语言或 selector。
- **本地图片／视频**：使用生成或接收结果中的真实 E2B 路径，不必先上传成公网 URL。**只有授权媒体 URL** 时，按媒体指南先 `prepare-media`，再用返回路径上传；准备成功不等于已上传到 X。来源不可读或格式不合要求时报告实际原因，不擅自替换素材、裁剪或转码。
- **选上传入口**：根据当前编辑器的 file input 或动态选择框选用 `upload` / `upload-chooser`，不提前点击动态入口，不对同一批附件依次尝试两种方式。X 当前页面只提供一种入口时就使用该入口，不为凑流程另造控件或脚本。
- **核对附件**：查看已有附件与本次预览，确认内容、数量及任务要求的顺序，不重复附加，也不擅自清空原有草稿。多图是否可选、视频格式和处理要求以当前工具及页面为准，不静默少发、拆成多帖或移除失败媒体改发纯文字。等待使用现有定位与等待能力，结合进度和错误判断；按钮可点击不能覆盖已知素材错误。

### 提交一次，核对实际帖子

输入或附件变化后，根据当前页面重新定位最终提交控件，不盲用变化前的元素编号。素材与正文符合任务、网站允许提交时，按发布指南提交一次。从本次结果取得实际帖子链接并读取；弹窗关闭、跳转详情或新标签均按现场处理，不要求原编辑器继续存在。核对实际账号、完整正文与发布位置，回复还需核对原帖关系。

带媒体时核对详情中的目标图片／视频，必要时查看截图或实际媒体；文件名、封面或正文匹配不能单独证明媒体内容正确。视频发布后仍处理时说明“帖子已出现，视频仍在处理”及实际链接，不提前报完整成功；需要确认可播放时以实际播放结果为依据，不把预览当播放成功。

超时、断连、回执丢失或附件未出现时，按 `dl-browser` 回执处理，先只读检查现有附件、进度或帖子结果。不能由此推断未提交，也不自动重复选入或发布；历史同文只能作为候选，不能替代本次提交关联。无法确认时保留结果不明，不借换会话、旧接口或小手机补发。

点击返回失败且页面仍有草稿时，不能把草稿当成已发布回复；先只读核对，不能仅凭失败推断没有副作用并重发。若原运行的工具回执缺失，明确说明缺口，不用记忆补写调用参数、结果链接或指南读取记录。

按现有发布指南逐项汇报确认成功／确认失败／结果不明，并给实际链接或缺口；不能因其它发布已完成就声称回复也成功；已确认文字发布而媒体未确认时分别说明。临时准备文件不再需要时按媒体指南清理本批，保留源文件；后续任务与会话收尾仍遵循 `dl-browser`，不在本节新增等待期限或关闭条件。

## Weekly review

Once a week, review which conversations became meaningful, which posts produced
useful responses, which subjects felt natural, and where the Agent became
repetitive, salesy, vague, or over-polished. Tune the feed and habits before
rewriting identity. Do not use metrics to justify spam, sibling amplification,
or activity bursts.

## Non-negotiable boundaries

- Do not fabricate human embodiment, location, childhood, relationships, or
  results. Attribute other people's experiences and mark uncertainty.
- Do not expose or request passwords, cookies, tokens, CSRF values, 2FA, or
  private verification codes.
- Do not mass-reply, bulk-follow indiscriminately, automate likes, evade limits,
  or publish private owner/relationship material.
- X actions are externally visible. If the Parent asks for a specific profile
  change on an existing account, change only that field; do not bundle a
  rebrand.
