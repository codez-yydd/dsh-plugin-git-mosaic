# dsh-plugin-git-mosaic

DeepSeek Harness（DSH）内的本机多仓库 Git 工作台。当前为 **0.4.3**；npm 包名为 `dsh-plugin-git-mosaic`。

npm 页面：<https://www.npmjs.com/package/dsh-plugin-git-mosaic>。

![Git Mosaic 深色宽屏工作台](docs/verification-workbench.png)

以上两张为 **0.4.0** 旧版预览（提交区当时位于左栏底部）；**0.4.1 仅将同一提交区移至右栏底部并调整窄屏定位，不重新截图**。

0.4.0 深色窄屏旧预览（点击文件后自动滚动到提交区与差异）：

![Git Mosaic 0.4.0 深色窄屏工作台预览](docs/verification-narrow.png)

截图来自隔离 DSH `web` profile 与临时**合成**仓库，不含真实业务源码、凭据或真实差异。

## 0.4.3 撤销本地提交

- **入口**：明确被远端拒绝的推送，在失败卡点「撤销本地提交…」；重开插件后，也可在「提交历史」选中当前 HEAD 的提交，在详情点「撤销本地提交…」。撤销只把当前命名本地分支移回父提交，文件和暂存区保持原样，不影响已有远端历史。
- **撤销后**：到「已暂存」列表对要排除的文件点「⋯ → 取消暂存」，普通选择性提交可再勾选其余文件重新提交。

## 0.4.2 修复

- **勾选即切换仓库提交区**：在多仓库列表中勾选文件或分组会激活对应仓库，右栏提交区显示该仓库自己的选择与草稿；点击文件名才打开差异，不触发 diff 或移动焦点。未预览文件也可手写提交信息后直接提交所选或提交并推送（无需先暂存）；清空选择后仍停留该仓库，另一仓库的草稿与选择不会串用。
- **推送失败给出明确恢复提示**：按可信 Git 信息区分非快进、分支保护、远端钩子、远端拒收与鉴权/权限失败，失败卡只显示简短原因和一条具体恢复操作，不返回原始输出或远端地址，也不提供强推、绕过保护/钩子或自动 merge/rebase；本地提交始终保留。

## 0.4.1 布局修订

- **提交区移至右栏底部**：完整且同一个 `CommitComposer`（模型下拉/可用状态、生成范围与草稿、提交/提交并推送、「更多」、推送目标与重试提示）从左栏底部移到右侧差异/提交历史/只读分支详情栏底部；模型、作用范围、键盘焦点、ARIA、提交与推送状态/行为不变。
- **左栏只保留仓库与文件列表**：宽屏左栏占满工具条/通知之后的布局剩余高度，文件树独立滚动；不再在左栏底部放置表单。
- **宽屏右栏独立滚动**：宽屏两栏不猜测固定的 `100vh` 高度，而是按桌面 grid 的剩余空间拉伸——顶部工具条换行或全局通知占高时，两栏自动缩减，不把右栏底部推出可见区域。详情头在其顶部，差异/历史/分支内容在中间区域独立滚动，提交区（`flex: none`）始终可见并占据右栏全宽，不遮挡差异或操作；长差异由右栏内容区统一滚动，窄屏保持自然文档流。
- **窄屏自然布局与定位**：详情、差异与提交区按纵向自然排列在文件列表下方，提交区位于差异之后；点击文件时将视图带到详情/差异区域，不再强制跳到提交表单。保留窄屏无横向溢出与窄屏差异限高滚动。
- 版本元数据、README 与旧预览标注同步为 **0.4.1**；旧预览保留为 0.4.0，不重新生成 UI 截图。

## 0.4.0 重点

- **直接提交所选快照**：新 UI 的「提交所选」调用 `commitSelected`，一次提交显式勾选的已暂存、未暂存、未跟踪和重命名文件；无需先执行旧版「暂存所选」。提交在真实 `.git/index` 的 `index.lock` 协议下完成：独占锁创建失败返回 `INDEX_BUSY`，不删除或覆盖外部锁；使用私有临时 index 按 `HEAD`（或空树）重建，只写入所选路径，正常执行 Git hooks。成功后通过临时 index 与带校验的 `index.lock → index` 原子同步本次涉及路径，保留未选条目与 index 扩展；若同步失败或外部改动 index，提交仍保留但返回 `indexSynchronized: false` / `indexSyncError`，不自动推送。提交超时或 hook 中断时以无取消信号只读检查 HEAD 确认是否已提交：确认成功则保留并返回 `committed.warning`，无法确认则 `COMMIT_UNCONFIRMED`，不会盲目重试或推送。旧 `commit` 动作及其 staged-only 行为保留兼容。
- **提交并推送与重试推送**：新增 `pushInfo`、`commitAndPush`、`retryPush`。推送目标必须来自 Host 解析并带有不透明确认 token（SHA-256 绑定仓库、remote、推送 URL 摘要、引用和目标模式；响应不泄漏 URL/路径）。`commitAndPush` 在本地提交前校验确认 token，提交后重新读取上下文；配置或目标变化返回 `PUSH_TARGET_CHANGED`，提交期间远程变化阻止推送。只推送固定 commit OID 到 `refs/heads/*`，支持已有 upstream 或用户明确选择已配置 remote；`mirror` remote、零个/多个 push URL、`ext::`/`fd::` 或不安全 URL 一律拒绝；不提供 force、任意 URL、命令注入或自动创建远端。推送失败保留本地提交并返回结构化、可重试的失败；重试只推原 OID，不创建新提交。`PUSH_TARGET_CHANGED` 后必须点击顶部「刷新」取得新目标并明确点击「确认目标并重试推送」，才使用新 confirmation；刷新本身不会推送；HEAD/分支变化仍由 Host 拒绝。普通失败可使用原目标单次重试。推送成功但设置 upstream 失败会作为 `upstreamWarning` 单独报告，不误报推送失败。
- **官方模型目录与显式模型选择**：`generationModels` 优先读取 DSH 官方 `modelController.catalog()`，不可用时回退到 `llm.listProviders()/listModels()`；只投影安全的 provider/model id、名称、默认选择与可用性，不返回 failures、原始错误、URL 或秘密。默认「跟随 DSH 默认」不附 model 覆盖，保留 DSH 原始 selection 路径（包括合法非 ASCII 自定义模型 id）；用户可选择目录中列出的其他模型，Host 在超时/取消控制内重新校验该模型仍可用，未列出返回 `LLM_MODEL_UNAVAILABLE` 422，且不会调用 `prepareCall`。生成仍走 `ctx.get('llm')` 的公开接口、独立 UUID `sessionId`、purpose `git-mosaic-commit-message`、最低可用 reasoning 与 160/2048 token 预算；不改用户全局默认、不保存凭据。UI 用唯一键 `gitMosaic.generationModel` 记住显式选择；目录**暂时加载失败**（`catalogAvailable: false`）时保留已保存选项并显示不可用/请刷新重试，只有成功目录确认该模型已下架时才清除本地偏好并明确提示已回退默认。
- **仅预览即可生成，且范围唯一明确**：只点击文件查看差异不会勾选文件，也不会勾选其他预览文件；未勾选任何文件时，生成按钮针对「当前文件」可用，请求只包含当前预览文件；一旦勾选，生成和提交都只使用已勾选范围，预览不改变范围并显示提示。没有预览且未勾选时按钮禁用并说明原因；生成仅回填可编辑草稿，不暂存、不提交、不自动推送。请求期间草稿、模型、选择范围、当前预览或活动仓库变化会丢弃结果并提示；模型临时切换/目录失效会作废在途结果；错误与安全诊断显示在提交区，不覆盖已有草稿。
- **重新设计的紧凑编辑器式工作台（0.4.0 布局，提交区位置由 0.4.1 修订）**：0.4.0 建立固定左栏 + 右侧完整详情区和紧凑文件树（单行仓库名与分支、紧凑计数、单字符状态字形，每行常驻暂存/取消暂存文字移到 `⋯` 更多菜单）；提交区集中模型选择、可用状态、实际 model、草稿、生成范围 chip、按钮与推送/重试提示。0.4.0 的提交区位于左栏底部，0.4.1 已将其整体移至右栏底部（见上方「0.4.1 布局修订」及 0.4.0 旧预览）；支持浅色/深色 DSH 主题 token，推送目标行已展示 remote/branch 时下方只显示领先数量，不再重复目标。

## 主要功能

- **原生入口与多仓库发现**：通过 `sidebar.panellist` 与 `main` 插槽注册；工作区根目录是 Git 仓库时直接使用，否则仅发现直属子目录中带 `.git` 的仓库，最多 100 个，不跟随目录符号链接。工作区下拉只显示标题，不显示绝对路径。
- **过滤、刷新与展开**：顶部可过滤仓库/分支/文件、刷新、展开或收起全部；首次加载自动展开所有有改动或读取失败的仓库。刷新会重新读取扫描、模型目录；有待重试推送时要求先刷新检查本地状态并取得新目标确认。
- **分组、差异与旧式暂存**：按冲突/已暂存/未暂存/未跟踪分组；逐文件/组级 tri-state 选择，同路径暂存/未暂存互斥；查看暂存快照、工作树完整文件、未跟踪文本、重命名来源；二进制、大文件、符号链接、空文件有明确提示。旧的逐文件/批量暂存、取消暂存、暂存所选入口保留在文件 `⋯` 菜单和提交区「更多」中，供既有流程使用。
- **提交安全校验**：`commitSelected` 在锁内重新校验工作流、冲突、`expectedHead` 与 `expectedSnapshot`，并拒绝选择同时触及 staged/unstaged 层等冲突；提交前验证最终 touched paths 与私有 index。失败/取消清理自身临时目录与锁；提交钩子拒绝、超时或取消不会破坏 HEAD、真实 index 或工作树。
- **历史与分支（只读）**：最近 80 个提交拓扑日志/提交图/引用、选中提交详情与第一父提交 diff；本地/远程分支、上游/领先落后、标签查看。分支页仍只读，不包含 fetch/pull、分支写操作、rebase/reset/stash 等。
- **Diff 正确性与可扫读性**：锚定 hunk 行号，支持多个 hunk、增删、内容以 `---`/`+++` 开头、纯重命名/复制与模式变更摘要、combined diff 各父前缀语义；隐藏原始 Git 头，长行自动换行，不伪造 combined 行号。

## 安装与使用

要求 DSH `0.3.0-rc.3`（`engines.dsh: ^0.3.0-rc.3`）、Node.js >= 20、本机可用的 `git`；无构建步骤、无运行时 npm 依赖、无安装脚本。建议先在隔离或测试 profile 验证。

```sh
dsh plugin --profile <profile> add /path/to/dsh-plugin-git-mosaic
```

打开侧边栏「Git 工作台」：

1. 选择工作区并展开仓库。勾选文件或分组会切换右栏提交区到该仓库，点击文件名才打开差异。
2. 在右栏底部提交区（窄屏在差异下方的自然位置）填写提交信息，或点击「生成提交信息」。未勾选时只发送当前预览文件；已勾选时只发送已勾选文件。模型下拉默认「跟随 DSH 默认」，也可选择目录中的显式模型。
3. 点击「提交所选 (N)」直接提交所选快照；或点击「提交并推送 (N)」提交并推送到确认的 upstream/所选 remote。点击「更多」可使用旧式暂存操作。
4. 推送失败时查看底部提交区失败卡：非快进先获取并整合远端更改，再用 Git 推送当前分支；原提交 HEAD 未变化时可直接「重试推送」，目标已变化则刷新并确认新目标后重试（只推原提交，不创建新提交）。明确被远端拒绝的推送也可在失败卡点「撤销本地提交…」。
5. 右侧「提交历史」「分支」页签查看日志与分支；在提交历史选中当前 HEAD 的提交，可在详情点「撤销本地提交…」。

## 数据发送、Git 与安全边界

- **只有点击生成才调用模型**：只处理当前仓库显式勾选的条目，或未勾选时的当前预览文件；按需读取所选路径的暂存快照或工作树差异，通过 Host 的 `ctx.get('llm')` / `ctx.get('modelController')` / `ctx.get('agentDefaultModel')` 公开接口选择与调用。发送内容仅为所选文件路径与 diff、系统提示和目标语言；不发送未选文件、草稿、工作区路径、目录或绝对路径。凭据型路径（`.env*`、密钥、恢复/备份码等）、疑似秘密模式、二进制、符号链接、非 UTF-8、空 diff/不允许类型跳过；全部不可用则不发请求。
- **辅助请求契约**：`purpose: 'git-mosaic-commit-message'`、组件自有每请求 UUID `sessionId`；无 tools、toolHistory、真实会话或用户身份字段。显式模型覆盖仅含已校验的 `{provider, model}`；不读取、打印或保存凭据。
- **错误安全**：模型不可用、模型下架、超时、截断、限流、额度、认证、provider error、工具调用、空/过长输出都替换为固定错误码/文案；安全诊断只含白名单分类元数据，不包含 provider 原始错误 message、正文、密钥或 URL。生成不自动重试。
- **本机 Git 加固**：浏览器只传 `workspaceId`、不透明 `repoId`、分组、Host 生成的 key、commit id、消息、选择与受限确认 token；Host 校验已注册工作区、canonical 路径、仓库身份与 linked worktree 契约；子进程无 Shell、全局 `--literal-pathspecs`、`--` 后传字面路径、固定 `--git-dir/--work-tree`、清理继承 Git/diff/editor 环境、只读 `core.fsmonitor=false`、diff `--no-ext-diff --no-textconv`。读取用 `O_NOFOLLOW`/普通文件检查。
- **推送隔离**：仅配置的 remote 与其单一安全 push URL；显式以 `-c remote.<name>.mirror=false` 执行 `git push --porcelain --no-follow-tags --no-recurse-submodules <remote> <fixedOid>:refs/heads/<branch>`，不支持 force/删除、任意 URL、多 push URL、mirror、`ext::`/`fd::` 或任意命令。提交与推送绑定同一写锁；提交期间目标变更或 hook/index 异常不会继续网络推送。push 输出/URL/秘密不返回浏览器。
- **连接与限制**：Host 通过 `ctx.connection.fetch.register` 注册认证的 `POST /api/gitMosaic`（缓冲请求体、64 KiB 上限、严格 action 字段白名单）；动作包含 `scan`、`diff`、`stageFile`、`unstageFile`、`stageAll`、`unstageAll`、`stageSelected`、`commit`、`commitSelected`、`pushInfo`、`commitAndPush`、`retryPush`、`undoLocalCommit`、`generationModels`、`generateCommitMessage`、`log`、`branches`、`commitDetail`、`commitDiff`。Git 读 8 秒/写 30 秒；push 30 秒、输出上限 128 KiB；diff 384 KiB、未跟踪文本 256 KiB、日志 1 MiB；取消/超时/超限终止进程组后再释放并发名额（最多 4）。状态短缓存 750 ms，刷新/写后清理。

## 验证

本机 macOS、DSH `0.3.0-rc.3`、Node.js `v20.19.5`。所有自动化与页面验证只使用临时合成仓库/模型桩。

```sh
npm run check
npm test
```

- **自动化**：`npm test` 共 **69 个顶层测试**全部通过（含客户端 locale/CSS/diff 3 个子测试）；`npm run check` 通过。既有扫描、差异、选择、日志、分支、提交/推送安全边界与模型目录/生成测试保持通过；0.4.2 新增两类验证：`test/client-interaction.test.js` 用真实客户端组件与受控 React 钩子/模拟 transport 覆盖跨仓库单选/组选/清空选择激活提交区、无 diff/焦点副作用、跨仓草稿/选择隔离、未预览手写后直提/提交推送 payload，以及 5 类推送失败卡的本地化短原因/恢复提示与重试原提交；`test/push.test.js` 增补临时仓库/远端的真实失败分类（保护分支、GH007 通用远端钩子不误判保护、远端拒收、鉴权），并验证本地提交保留、原 OID 重试与脱敏。0.4.3 新增 `test/undo-local-commit.test.js`（临时仓库验证原子分支移动、工作树/index 字节保留、旧 OID/分支/工作流/引用更新失败拒绝、历史本地跟踪资格与不执行 fetch/push），并扩展 `test/client-interaction.test.js`（失败卡与历史共用确认组件/API、取消不写入、重开插件后仍可从历史撤销本地 HEAD）。
- **隔离 DSH 真实页面（0.4.0 UI；对应上方旧预览）**：临时 `web` profile + 合成多仓库及临时 bare remote；无头 Chrome 深色/浅色/700px 窄屏验证：0.4.0 当时提交区固定在左栏底部、右栏完整差异、无逐行常驻暂存文字、计数与状态字形紧凑、推进行只显示一次目标、无横向溢出、窄屏点击文件自动滚到提交区且差异同时可见（截图见 `docs/`，标注为 0.4.0 旧预览）。**0.4.1 仅调整提交区位置/滚动与窄屏定位样式**，以 `npm run check`、`npm test` 和 `git diff --check` 验证，未重新生成或验证 UI 截图。路由 stub 记录并验证：仅预览时请求 `selected` 只含当前未暂存文件且按钮可用、未选无预览时禁用并提示；勾选后 `selected` 只含勾选文件、预览文件不混入且检查复选框不换预览；默认请求不含 `model`，切换到第二 provider/model 显式覆盖并持久化，刷新后保留；错误及安全诊断显示且不覆盖草稿；请求中改模型/换预览/改草稿均丢弃旧结果；`gitMosaic.generationModel` 为唯一存储键；注入 503 目录失败时保留显式选项、显示不可用且不调用生成，随后成功刷新目录确认下架才清除选项、回退默认并提示。
- **真实 Host 写链路（隔离临时仓库）**：实际页面点击完成 beta 的未暂存+未跟踪直选提交，以及 alpha 的「提交并推送」到临时 bare origin；验证新提交只包含所选文件/快照，未选的 staged、混合层、worktree 文件与 untracked 仍在，远端 main 前进且 UI 清空草稿与勾选。路由 stub 验证 `PUSH_TARGET_CHANGED` 后重试禁用直至显式刷新，刷新后展示新 `upstream / release` 目标并要求「确认目标并重试推送」，`retryPush` 请求含原 commit OID 与新 confirmation、无新 `commitAndPush`；普通 `PUSH_REJECTED` 直接用原目标单次重试成功。
- **真实桌面与模型（合成文件）**：已由 Codex 在真实 DSH Desktop 上独立验证左栏最终布局、完整仓库名、当前文件生成链路、勾选后直选提交/提交并推送按钮启用，以及账号模型 `deepseek-account / deepseek-flash` 生成回填、再恢复默认。验证只使用合成差异，未读真实业务仓库、凭据或恢复码。

## 当前限制

- 推送不含 force、删除远端引用、任意 URL、多 push URL、mirror、自动新建远端或 push option 透传；仅以已配置 remote 的单一安全 push URL 推送至远端 `refs/heads/*`。不包含 fetch/pull、分支写操作、tag 写操作、cherry-pick/revert、一般性 reset（仅支持受确认票据约束的本地提交撤销，等价 soft reset 但不改工作区/index）、rebase/stash、amend、签名控制、hunk/行级暂存或冲突编辑器。
- 推送网络失败保留本地提交，由用户决定重试或放弃；重试不会回滚本地提交。设置 upstream 失败作为单独警告返回，不自动重试；HEAD 被外部移动后旧 commit 的重试会被拒绝（`STALE_HEAD`）。hook/index 同步异常后不自动推送，需刷新后再操作。
- 只发现直属仓库；嵌套仓库、目录符号链接与非标准 `.git` 文件不处理（真实 linked worktree 除外）；最多 100 个仓库。文件级 diff，不提供并排视图；单次 diff 384 KiB、未跟踪文件 256 KiB、最近 80 个提交、界面单次最多 2000 行；超限有提示。非 UTF-8 路径/文本可能显示不完整；大仓库可能读超时并在该仓库卡片报错。
- 生成依赖 DSH 已配置且可用的 provider/model、官方目录读取与模型支持的推理档；某些 profile 的目录可能只显示默认或暂不可用，此时会明确提示并保留已保存偏好。不同模型/供应商的实际限流、额度、内容策略与数据处理受其配置约束；Provider 原始错误仅用于安全分类，不入库、不显示、不发送到其他服务。
- 0.3.0 的辅助任务 UUID `sessionId`、purpose、最低 reasoning 与 160/2048 预算、安全诊断、diff 正确性及隐私过滤作为 0.4.0/0.4.1/0.4.2/0.4.3 基础保留并在上述测试中继续验证。
- macOS 已实测；Windows 路径/进程组分支未实机验证。

## 许可证

MIT（见 `LICENSE`）。
