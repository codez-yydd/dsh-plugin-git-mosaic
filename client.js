/* global window, document, fetch, AbortController */
// DSH loads this prebuilt browser entry from the package's ./client export.
window.__ModuleLoader__.load({
  id: 'dsh-plugin-git-mosaic',
  factory(require) {
    const React = require('react')
    const { createElement: h, useCallback, useEffect, useMemo, useRef, useState } = React
    const NS = 'gitMosaic'
    const PANEL_ID = 'git-mosaic'
    const API_PATH = 'api/gitMosaic'
    const MAX_RENDER_LINES = 2000

    const zh = {
      panel: 'Git 工作台',
      title: 'Git Mosaic',
      caption: '本机多仓库 Git 工作台',
      workspaceLabel: 'DSH 工作区',
      refresh: '刷新',
      refreshing: '刷新中…',
      filterLabel: '过滤仓库',
      filterPlaceholder: '过滤仓库、分支或文件…',
      clearFilter: '清除过滤',
      expandAll: '展开全部',
      collapseAll: '收起全部',
      repoSummary: '{repos} 个仓库 · {changed} 个有改动',
      filteredSummary: '显示 {shown} / {total} 个仓库',
      noWorkspaces: '尚无已注册的 DSH 工作区。请先在 DSH 中添加工作区。',
      loading: '正在读取仓库状态…',
      loadingFailed: '无法读取工作区状态。',
      noRepos: '此工作区没有发现 Git 仓库。',
      noReposHint: '仅检查工作区根目录（若自身是 Git 仓库）或直属子目录中的 .git；不会递归扫描。',
      noMatches: '没有匹配的仓库。',
      truncated: '仓库数量超过 100 个，仅显示前 100 个。',
      retry: '重试',
      readFailed: '读取失败',
      branchUnborn: '尚无提交',
      branchDetached: '分离 HEAD',
      ahead: '领先',
      behind: '落后',
      countStaged: '已暂存',
      countUnstaged: '未暂存',
      countUntracked: '未跟踪',
      countConflict: '冲突',
      countTotal: '{count} 个文件有改动',
      changesTab: '更改',
      logTab: '提交历史',
      branchesTab: '分支',
      stageAll: '暂存全部',
      unstageAll: '取消暂存全部',
      stage: '暂存',
      unstage: '取消暂存',
      resolve: '标记已解决',
      groupConflict: '冲突',
      groupStaged: '已暂存快照',
      groupUnstaged: '未暂存（工作树）',
      groupUntracked: '未跟踪',
      'fileStatus.conflict': '冲突',
      'fileStatus.added': '新增',
      'fileStatus.modified': '修改',
      'fileStatus.deleted': '删除',
      'fileStatus.renamed': '重命名',
      'fileStatus.copied': '复制',
      'fileStatus.typeChanged': '类型变更',
      'fileStatus.untracked': '未跟踪',
      'fileStatus.changed': '改动',
      noChanges: '没有未提交的改动。',
      commitLabel: '提交信息',
      commitPlaceholder: '填写本仓库的提交信息…',
      commitHint: '仅提交 {name} 的 {count} 个已暂存文件；不会包含其他仓库或未暂存内容。',
      commitHintNone: '暂存区为空。先暂存该仓库中要提交的文件。',
      commitHintConflicts: '仍有冲突文件，解决并暂存后才能提交。',
      commitHintMessage: '请填写提交信息。',
      commitHintWorkflow: '已锁定提交：{operations} 进行中。请先在本地 Git 完成或中止该工作流。',
      commitHintBusy: '此仓库正在执行写操作，请稍候。',
      commit: '提交已暂存更改',
      committing: '正在提交…',
      commitSuccess: '已在 {name} 创建提交：{subject}',
      commitRefreshWarning: '提交已创建，但刷新状态失败，请点击刷新。',
      diffLoading: '正在读取差异…',
      diffError: '无法读取差异。',
      diffBinary: '这是二进制文件或 Git 将其识别为二进制内容，未显示文本差异。',
      diffTooLarge: '文件或差异过大，未在面板中加载。请在本地 Git 客户端查看。',
      diffSymlink: '这是符号链接，已跳过读取，避免访问仓库外的文件。',
      diffEmpty: '没有可显示的文本差异（文件为空或仅有元数据变化）。',
      diffUnsupported: '此条目不是可安全读取的普通文件，未显示内容。',
      diffUntrackedLabel: '未跟踪文件全文',
      diffSummaryRename: '已重命名：{from} → {to}',
      diffSummaryCopy: '已复制：{from} → {to}',
      diffSummaryMode: '文件模式变更：{from} → {to}',
      diffSummaryNew: '新文件（无文本行可显示）',
      diffSummaryDeleted: '已删除文件（无文本行可显示）',
      diffLabel: '差异',
      diffDisplayTruncated: '仅显示前 {count} 行，其余内容未加载到界面。',
      logLoading: '正在读取提交历史…',
      logError: '无法读取提交历史。',
      logEmpty: '尚无提交。',
      logTruncated: '仅显示最近 {limit} 个提交。',
      logSelectHint: '选择一个提交查看详情。',
      logRefresh: '刷新历史',
      logDetailTitle: '提交详情',
      logParents: '父提交',
      logMergeNote: '合并提交的变更文件与差异按第一父提交显示。',
      logChangedFiles: '变更文件',
      logNoFiles: '此提交没有文件变更。',
      logAuthor: '作者',
      logCommitted: '提交时间',
      logCommitId: '提交',
      logFileDiffLoading: '正在读取提交差异…',
      logFileDiffError: '无法读取提交差异。',
      logDetailLoading: '正在读取提交详情…',
      logDetailError: '无法读取提交详情。',
      branchLoading: '正在读取分支…',
      branchError: '无法读取分支。',
      branchRefresh: '刷新分支',
      branchesLocal: '本地分支',
      branchesRemote: '远程分支',
      branchesTags: '标签',
      branchCurrent: '当前',
      branchGone: '上游已删除',
      branchNoUpstream: '无上游',
      branchesEmptyLocal: '没有本地分支。',
      branchesEmptyRemote: '没有远程分支。',
      branchesEmptyTags: '没有标签。',
      branchesReadOnly: '首版仅查看分支；切换、创建和删除分支将在后续批次提供。',
      head: 'HEAD',
      dismiss: '关闭提示',
      errorFallback: '操作失败，请重试。',
      'error.GIT_FAILED': 'Git 操作失败：{message}',
      'error.STALE_HEAD': '本仓库的 HEAD 已变化，已刷新状态。请重新确认暂存内容后再提交。',
      'error.STALE_INDEX': '暂存区在你确认后发生了变化，已刷新状态。请重新确认将提交的文件后再提交。',
      'error.REPO_BUSY': '此仓库已有写操作正在进行，请等待完成后再试。',
      'error.NOTHING_STAGED': '此仓库没有已暂存的更改。',
      'error.MESSAGE_REQUIRED': '请先填写提交信息。',
      'error.MESSAGE_TOO_LONG': '提交信息过长，请精简后再试。',
      'error.WORKFLOW_IN_PROGRESS': '有未完成的 Git 工作流（如合并或变基），提交已锁定。',
      'error.UNRESOLVED_CONFLICTS': '仍有未解决的冲突文件，暂不能提交。',
      'error.ENTRY_MISSING': '该文件状态已变化，已刷新状态。请重新确认。',
      'error.TARGET_CHANGED': '仓库目标在操作期间发生变化，请刷新后重试。',
      'error.GIT_TIMEOUT': 'Git 操作超时，已终止子进程。',
      'error.OUTPUT_LIMIT': 'Git 输出超过限制，已终止子进程。',
      'error.UNTRUSTED_GITDIR': '此目录的 .git 链接不是可验证的 linked worktree，已拒绝访问。',
      'error.INVALID_REPOSITORY': 'Git 未能将此目录识别为仓库根目录。',
      'error.WORKSPACE_NOT_FOUND': '此 DSH 工作区未注册或已不存在。',
      'error.WORKSPACE_UNAVAILABLE': '已注册的工作区目录不可用。',
      'error.WORKSPACE_CHANGED': '工作区路径已不再指向注册时的目录，已拒绝访问。',
      'error.REPOSITORY_NOT_FOUND': '该仓库不在当前 DSH 工作区的发现结果中。',
      'error.COMMIT_NOT_FOUND': '在此仓库中找不到该提交。',
      'error.INVALID_COMMIT': '提交标识格式无效。',
      'error.GIT_UNAVAILABLE': '当前主机未找到可用的 Git 可执行文件。',
      'error.INTERNAL': '发生内部错误，请重试或查看 DSH 日志。',
      'error.NETWORK': '无法连接本机 DSH 服务，请重试。',
      'error.BAD_RESPONSE': '本机 DSH 服务返回了无法识别的响应。',
      'workflow.merge': '合并',
      'workflow.rebase': '变基',
      'workflow.am': 'git am',
      'workflow.cherry-pick': '拣选（cherry-pick）',
      'workflow.revert': '回退（revert）',
      'workflow.bisect': '二分查找（bisect）',
      'workflow.sequencer': '多步序列操作',
      privacyNote: 'Git 读取、差异、暂存与提交均由本机 DSH Host 执行；只有点击「生成提交信息」时，当前已勾选文件的路径与 diff 才会发送给 DSH 配置的默认模型。',
      repoListLabel: '仓库与更改',
      detailsPaneLabel: '差异、提交与历史',
      targetRepo: '目标仓库',
      selectedCount: '已选 {count} 个文件',
      selectedCountShort: '已选 {count}',
      stageSelected: '暂存所选',
      stagingSelected: '正在暂存所选…',
      commitSelected: '提交所选',
      commitSelectedHint: '仅提交 {name} 中已选的 {count} 个文件',
      commitHintNoSelection: '先勾选要提交的文件',
      commitHintNeedStage: '先暂存所选的 {count} 个文件，再提交',
      toggleGroup: '勾选或取消「{group}」组',
      toggleFile: '勾选 {path}',
      conflictNotSelectable: '冲突文件不可勾选，请先解决并暂存。',
      groupSelected: '本组已选 {selected} / {total}',
      groupCount: '本组 {count} 个文件',
      selectionSourceStaged: '来源：索引中的已暂存快照，不含工作树中尚未暂存的改动。',
      selectionSourceUnstaged: '来源：工作树完整文件；批量暂存后按路径迁移选择。',
      selectionSourceUntracked: '来源：未跟踪的新文件。',
      sourceStaged: '暂存快照',
      sourceUnstaged: '工作树改动',
      sourceUntracked: '未跟踪文件',
      generateCommitMessage: '生成提交信息',
      generatingCommitMessage: '生成中…',
      generateModelLabel: '默认模型：{provider} / {model}',
      generateModelUnavailable: '默认模型不可用',
      generatePrivacyNote: '生成会把所选文件的路径和差异发送给 DSH 默认模型。',
      generatePrivacyDetail: '仅当前仓库已勾选文件的路径与 diff 会发送给 DSH 配置的默认模型；未选文件不会读取或发送，不发送草稿、工作区路径或绝对路径；不会自动暂存或提交。凭据型或疑似密钥内容会被保守跳过。',
      generateHintNoSelection: '先勾选要生成提交信息的文件',
      generateHintWorkflow: '工作流或冲突期间不可生成',
      generateHintBusy: '仓库正在执行写操作',
      generateDiagLabel: '诊断',
      generateDiagHasText: '已收到正文',
      generateDiagNoText: '未收到正文',
      generateSuccess: '已根据 {count} 个所选文件生成草稿，可继续编辑。',
      generateSkipped: '已生成草稿；另有 {count} 个所选文件因凭据、二进制、空文件或不支持而未发送。',
      generateDiscarded: '选择或草稿已变化，已丢弃这次的生成结果。',
      selectFileForDiff: '在左侧点击文件查看差异；勾选复选框不会打开差异。',
      diffSourceLabel: '差异来源',
      cleanRepo: '无改动',
      'error.SELECTION_REQUIRED': '请先勾选至少一个文件。',
      'error.SELECTION_TOO_LARGE': '一次选择的文件过多，请减少选择后重试。',
      'error.SELECTION_INVALID': '所选文件无效，请刷新后重试。',
      'error.SELECTION_CONFLICT': '同一路径不能同时选择两种来源，请只保留一种来源。',
      'error.SELECTION_NOT_ALLOWED': '此文件类型不可选择。',
      'error.STAGE_SELECTED_FIRST': '所选中有未暂存文件，请先点击「暂存所选」，再提交所选的暂存快照。',
      'error.LLM_UNAVAILABLE': '当前没有可用的 DSH 默认模型或模型配置不受支持，请检查模型设置或手动填写。',
      'error.LLM_TIMEOUT': '生成提交信息超时（请求已取消），请重试或手动填写。',
      'error.LLM_OUTPUT_TRUNCATED': '模型输出被长度限制截断，未得到完整提交信息。请重试；仍失败请降低推理强度或手动填写。',
      'error.LLM_RATE_LIMITED': '模型服务正在限流，请稍等片刻后重试或手动填写。',
      'error.LLM_QUOTA_EXCEEDED': '默认模型账户额度已用尽，请检查模型账户或额度，或手动填写。',
      'error.LLM_AUTH': '默认模型未登录或认证失败，请在 DSH 模型设置中重新登录或检查配置，或手动填写。',
      'error.LLM_FAILED': '模型服务返回错误（非超时、限流或截断）；请重试、检查默认模型配置，或手动填写。',
      'error.LLM_BAD_OUTPUT': '模型未返回可用的单行提交信息（为空、过长或尝试调用工具）；请重试或手动填写。',
      'error.LLM_INPUT_TOO_LARGE': '所选差异过大或超出模型上下文，未生成提交信息；请减少或改选较小文件，或手动填写。',
      'error.LLM_NO_USABLE_CHANGES': '所选文件无法安全概括（凭据、二进制、空文件或不支持的类型），未发送给模型。',
      'error.LLM_WORKFLOW_LOCKED': '存在未完成工作流或冲突，暂不能生成提交信息。',
      'error.INVALID_LANGUAGE': '当前界面语言不受支持，已取消生成。',
    }

    const en = {
      panel: 'Git workbench',
      title: 'Git Mosaic',
      caption: 'Local multi-repository Git workbench',
      workspaceLabel: 'DSH workspace',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      filterLabel: 'Filter repositories',
      filterPlaceholder: 'Filter repositories, branches or files…',
      clearFilter: 'Clear filter',
      expandAll: 'Expand all',
      collapseAll: 'Collapse all',
      repoSummary: '{repos} repositories · {changed} with changes',
      filteredSummary: 'Showing {shown} of {total} repositories',
      noWorkspaces: 'No registered DSH workspace yet. Add a workspace in DSH first.',
      loading: 'Reading repository status…',
      loadingFailed: 'Could not read the workspace status.',
      noRepos: 'No Git repositories were found in this workspace.',
      noReposHint: 'Only the workspace root (when it is itself a Git repository) and immediate child directories with .git are checked; there is no recursive scan.',
      noMatches: 'No repositories match the filter.',
      truncated: 'More than 100 repositories were found; only the first 100 are shown.',
      retry: 'Retry',
      readFailed: 'Read failed',
      branchUnborn: 'no commits yet',
      branchDetached: 'detached HEAD',
      ahead: 'ahead',
      behind: 'behind',
      countStaged: 'Staged',
      countUnstaged: 'Unstaged',
      countUntracked: 'Untracked',
      countConflict: 'Conflicts',
      countTotal: '{count} changed files',
      changesTab: 'Changes',
      logTab: 'History',
      branchesTab: 'Branches',
      stageAll: 'Stage all',
      unstageAll: 'Unstage all',
      stage: 'Stage',
      unstage: 'Unstage',
      resolve: 'Mark resolved',
      groupConflict: 'Conflicts',
      groupStaged: 'Staged snapshot',
      groupUnstaged: 'Unstaged (worktree)',
      groupUntracked: 'Untracked',
      'fileStatus.conflict': 'Conflict',
      'fileStatus.added': 'Added',
      'fileStatus.modified': 'Modified',
      'fileStatus.deleted': 'Deleted',
      'fileStatus.renamed': 'Renamed',
      'fileStatus.copied': 'Copied',
      'fileStatus.typeChanged': 'Type changed',
      'fileStatus.untracked': 'Untracked',
      'fileStatus.changed': 'Changed',
      noChanges: 'There are no uncommitted changes.',
      commitLabel: 'Commit message',
      commitPlaceholder: 'Write a commit message for this repository…',
      commitHint: 'Commits only the {count} staged files in {name}; other repositories and unstaged content are excluded.',
      commitHintNone: 'The staging area is empty. Stage files in this repository first.',
      commitHintConflicts: 'Resolve and stage the conflicted files before committing.',
      commitHintMessage: 'Enter a commit message.',
      commitHintWorkflow: 'Commit is locked while {operations} is in progress. Finish or abort it in local Git first.',
      commitHintBusy: 'A write operation is already running in this repository.',
      commit: 'Commit staged changes',
      committing: 'Committing…',
      commitSuccess: 'Created a commit in {name}: {subject}',
      commitRefreshWarning: 'The commit was created, but refreshing status failed. Click Refresh.',
      diffLoading: 'Reading diff…',
      diffError: 'Could not read the diff.',
      diffBinary: 'This is a binary file or Git treats it as binary; no text diff is shown.',
      diffTooLarge: 'The file or diff is too large to load here. View it in a local Git client.',
      diffSymlink: 'This is a symbolic link. Reading it was skipped to avoid files outside the repository.',
      diffEmpty: 'No text diff to show (the file is empty or only metadata changed).',
      diffUnsupported: 'This entry is not a regular file that can be read safely; no content is shown.',
      diffUntrackedLabel: 'Full untracked file content',
      diffSummaryRename: 'Renamed: {from} → {to}',
      diffSummaryCopy: 'Copied: {from} → {to}',
      diffSummaryMode: 'File mode changed: {from} → {to}',
      diffSummaryNew: 'New file (no text lines to display)',
      diffSummaryDeleted: 'Deleted file (no text lines to display)',
      diffLabel: 'Diff',
      diffDisplayTruncated: 'Only the first {count} lines are rendered; the rest is not loaded into the view.',
      logLoading: 'Reading commit history…',
      logError: 'Could not read commit history.',
      logEmpty: 'No commits yet.',
      logTruncated: 'Only the latest {limit} commits are shown.',
      logSelectHint: 'Select a commit to see its details.',
      logRefresh: 'Refresh history',
      logDetailTitle: 'Commit details',
      logParents: 'Parents',
      logMergeNote: 'Changed files and diffs for a merge commit are shown against its first parent.',
      logChangedFiles: 'Changed files',
      logNoFiles: 'This commit changed no files.',
      logAuthor: 'Author',
      logCommitted: 'Committed',
      logCommitId: 'Commit',
      logFileDiffLoading: 'Reading commit diff…',
      logFileDiffError: 'Could not read the commit diff.',
      logDetailLoading: 'Reading commit details…',
      logDetailError: 'Could not read commit details.',
      branchLoading: 'Reading branches…',
      branchError: 'Could not read branches.',
      branchRefresh: 'Refresh branches',
      branchesLocal: 'Local branches',
      branchesRemote: 'Remote branches',
      branchesTags: 'Tags',
      branchCurrent: 'current',
      branchGone: 'upstream gone',
      branchNoUpstream: 'no upstream',
      branchesEmptyLocal: 'No local branches.',
      branchesEmptyRemote: 'No remote branches.',
      branchesEmptyTags: 'No tags.',
      branchesReadOnly: 'This first version is read-only for branches; switching, creating and deleting branches will come in a later batch.',
      head: 'HEAD',
      dismiss: 'Dismiss',
      errorFallback: 'The operation failed. Try again.',
      'error.GIT_FAILED': 'Git failed: {message}',
      'error.STALE_HEAD': 'This repository’s HEAD changed and status was refreshed. Confirm the staged content again before committing.',
      'error.STALE_INDEX': 'The staging area changed after you loaded it, so status was refreshed. Confirm which files will be committed again.',
      'error.REPO_BUSY': 'Another write is already running in this repository. Wait for it to finish.',
      'error.NOTHING_STAGED': 'This repository has no staged changes.',
      'error.MESSAGE_REQUIRED': 'Enter a commit message first.',
      'error.MESSAGE_TOO_LONG': 'The commit message is too long.',
      'error.WORKFLOW_IN_PROGRESS': 'An unfinished Git workflow (such as a merge or rebase) locks commits.',
      'error.UNRESOLVED_CONFLICTS': 'Resolve the remaining conflicted files before committing.',
      'error.ENTRY_MISSING': 'That file changed state. Status was refreshed; confirm again.',
      'error.TARGET_CHANGED': 'The repository target changed while preparing the write. Refresh and try again.',
      'error.GIT_TIMEOUT': 'The Git operation timed out and its child process was terminated.',
      'error.OUTPUT_LIMIT': 'Git output exceeded its limit and the child process was terminated.',
      'error.UNTRUSTED_GITDIR': 'This directory’s .git link is not a verifiable linked worktree, so access was refused.',
      'error.INVALID_REPOSITORY': 'Git did not accept this directory as a repository root.',
      'error.WORKSPACE_NOT_FOUND': 'This DSH workspace is not registered or no longer exists.',
      'error.WORKSPACE_UNAVAILABLE': 'The registered workspace directory is unavailable.',
      'error.WORKSPACE_CHANGED': 'The workspace path no longer resolves to the registered directory, so access was refused.',
      'error.REPOSITORY_NOT_FOUND': 'That repository is not in the current DSH workspace discovery.',
      'error.COMMIT_NOT_FOUND': 'That commit was not found in this repository.',
      'error.INVALID_COMMIT': 'The commit id is invalid.',
      'error.GIT_UNAVAILABLE': 'No usable Git executable was found on this host.',
      'error.INTERNAL': 'An internal error occurred. Try again or check DSH logs.',
      'error.NETWORK': 'Could not reach the local DSH service. Try again.',
      'error.BAD_RESPONSE': 'The local DSH service returned an unrecognized response.',
      'workflow.merge': 'a merge',
      'workflow.rebase': 'a rebase',
      'workflow.am': 'git am',
      'workflow.cherry-pick': 'a cherry-pick',
      'workflow.revert': 'a revert',
      'workflow.bisect': 'a bisect',
      'workflow.sequencer': 'a multi-step sequencer',
      privacyNote: 'Git reads, diffs, staging and commits run locally through the DSH Host. Only when you click Generate commit message are the selected files’ paths and diffs sent to your configured DSH default model.',
      repoListLabel: 'Repositories and changes',
      detailsPaneLabel: 'Diff, commit and history',
      targetRepo: 'Target repository',
      selectedCount: '{count} files selected',
      selectedCountShort: '{count} selected',
      stageSelected: 'Stage selected',
      stagingSelected: 'Staging selected…',
      commitSelected: 'Commit selected',
      commitSelectedHint: 'Commits only the {count} selected files in {name}',
      commitHintNoSelection: 'Select files to commit first',
      commitHintNeedStage: 'Stage the {count} selected files first, then commit',
      toggleGroup: 'Select or deselect all files in {group}',
      toggleFile: 'Select {path}',
      conflictNotSelectable: 'Conflicted files cannot be selected. Resolve and stage them first.',
      groupSelected: '{selected} of {total} selected in this group',
      groupCount: '{count} files in this group',
      selectionSourceStaged: 'Source: staged snapshot in the index, without unstaged working-tree edits.',
      selectionSourceUnstaged: 'Source: complete working-tree file; selection migrates by path after Stage selected.',
      selectionSourceUntracked: 'Source: untracked new file.',
      sourceStaged: 'Staged snapshot',
      sourceUnstaged: 'Worktree changes',
      sourceUntracked: 'Untracked file',
      generateCommitMessage: 'Generate message',
      generatingCommitMessage: 'Generating…',
      generateModelLabel: 'Default model: {provider} / {model}',
      generateModelUnavailable: 'Default model unavailable',
      generatePrivacyNote: 'Generating sends the selected files’ paths and diffs to your DSH default model.',
      generatePrivacyDetail: 'Only the paths and diffs of checked files in this repository are sent to your configured DSH default model; unchecked files are never read or sent, drafts and workspace or absolute paths are not sent, and nothing is staged or committed automatically. Credential-like files or content that looks like a secret are conservatively skipped.',
      generateHintNoSelection: 'Select files before generating a message',
      generateHintWorkflow: 'Unavailable during a workflow or conflicts',
      generateHintBusy: 'A write operation is running for this repository',
      generateDiagLabel: 'Diagnostic',
      generateDiagHasText: 'text received',
      generateDiagNoText: 'no text received',
      generateSuccess: 'Generated a draft from {count} selected files. You can edit it freely.',
      generateSkipped: 'Draft generated; {count} selected files were skipped because they are credential-like, binary, empty or unsupported, and were not sent.',
      generateDiscarded: 'Selection or draft changed, so the generated result was discarded.',
      selectFileForDiff: 'Click a file on the left to inspect its diff; checking a checkbox never opens a diff.',
      diffSourceLabel: 'Diff source',
      cleanRepo: 'Clean',
      'error.SELECTION_REQUIRED': 'Select at least one file first.',
      'error.SELECTION_TOO_LARGE': 'Too many files are selected. Select fewer files and try again.',
      'error.SELECTION_INVALID': 'The selected file references are invalid. Refresh and try again.',
      'error.SELECTION_CONFLICT': 'The same path cannot be selected from two sources. Keep only one source.',
      'error.SELECTION_NOT_ALLOWED': 'This kind of file cannot be selected.',
      'error.STAGE_SELECTED_FIRST': 'Some selected files are not staged yet. Click Stage selected first, then commit the selected staged snapshots.',
      'error.LLM_UNAVAILABLE': 'No usable DSH default model is configured or the route is unsupported. Check the model settings or write the message manually.',
      'error.LLM_TIMEOUT': 'Generating the commit message timed out and the request was cancelled. Retry or write it manually.',
      'error.LLM_OUTPUT_TRUNCATED': 'The model output was cut off by its length limit before a complete message appeared. Retry; if it persists, lower reasoning effort or write the message manually.',
      'error.LLM_RATE_LIMITED': 'The configured model provider is rate limiting requests. Wait a moment and retry, or write the message manually.',
      'error.LLM_QUOTA_EXCEEDED': 'The configured model account has no remaining quota. Check the model account or write the message manually.',
      'error.LLM_AUTH': 'The configured default model rejected authentication or needs sign-in. Check DSH model settings and retry, or write the message manually.',
      'error.LLM_FAILED': 'The model provider returned an error (not a timeout, rate limit, or truncation). Retry, check the default model settings, or write the message manually.',
      'error.LLM_BAD_OUTPUT': 'The model did not return a usable single-line message (empty, too long, or attempted a tool call). Retry or write it manually.',
      'error.LLM_INPUT_TOO_LARGE': 'The selected diffs are too large or exceed the model context. Select fewer or smaller files, or write the message manually.',
      'error.LLM_NO_USABLE_CHANGES': 'The selected files cannot be safely summarized (credential-like, binary, empty or unsupported) and were not sent to the model.',
      'error.LLM_WORKFLOW_LOCKED': 'Finish the in-progress workflow or resolve conflicts before generating a message.',
      'error.INVALID_LANGUAGE': 'The current UI language is not supported, so generation was cancelled.',
    }

    class UiError extends Error {
      constructor(code, message, status = 0, details = undefined) {
        super(message || code)
        this.name = 'UiError'
        this.code = code
        this.status = status
        this.details = details
      }
    }

    async function request(body, signal) {
      let response
      try {
        response = await fetch(new URL(API_PATH, document.baseURI), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        })
      } catch (error) {
        if (error && error.name === 'AbortError') throw error
        throw new UiError('NETWORK', error && error.message)
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new UiError('BAD_RESPONSE', null, response.status)
      }
      if (!response.ok || !payload || payload.ok !== true) {
        const detail = payload && payload.error
        throw new UiError(
          (detail && detail.code) || 'HTTP_' + response.status,
          detail && detail.message,
          response.status,
          detail && detail.details,
        )
      }
      return payload.data
    }

    function errorText(t, error) {
      if (!error) return t('errorFallback')
      const message = error.message || ''
      if (error.code) {
        const key = 'error.' + error.code
        const translated = t(key, { message })
        if (translated !== key) return translated
      }
      return message || t('errorFallback')
    }

    function diagnosticText(t, diagnostic) {
      if (!diagnostic || typeof diagnostic !== 'object') return null
      const fields = []
      if (diagnostic.provider || diagnostic.model) {
        fields.push(String(diagnostic.provider || '?').slice(0, 80) + ' / ' + String(diagnostic.model || '?').slice(0, 80))
      }
      if (typeof diagnostic.category === 'string') fields.push('category=' + diagnostic.category.slice(0, 48))
      if (typeof diagnostic.finishKind === 'string') fields.push('finish=' + diagnostic.finishKind.slice(0, 32))
      if (typeof diagnostic.failureCode === 'string') fields.push('code=' + diagnostic.failureCode.slice(0, 64))
      if (Number.isInteger(diagnostic.httpStatus)) fields.push('HTTP ' + diagnostic.httpStatus)
      fields.push(t(diagnostic.hasText ? 'generateDiagHasText' : 'generateDiagNoText'))
      if (Number.isFinite(diagnostic.elapsedMs)) fields.push((Math.max(0, diagnostic.elapsedMs) / 1000).toFixed(1) + 's')
      if (typeof diagnostic.reasoningEffort === 'string') fields.push('reasoning=' + diagnostic.reasoningEffort.slice(0, 32))
      if (Number.isInteger(diagnostic.maxTokens)) fields.push('maxTokens=' + diagnostic.maxTokens)
      return t('generateDiagLabel') + ': ' + fields.join(' · ')
    }

    function omitKey(object, key) {
      if (!(key in object)) return object
      const next = { ...object }
      delete next[key]
      return next
    }

    function setRepoBusyState(setter, repoId, value) {
      setter((previous) => {
        if (value === null) return omitKey(previous, repoId)
        return { ...previous, [repoId]: value }
      })
    }

    function statusKey(entry) {
      if (entry.kind === 'conflict') return 'conflict'
      switch (entry.status) {
        case 'A':
          return 'added'
        case 'M':
          return 'modified'
        case 'D':
          return 'deleted'
        case 'R':
          return 'renamed'
        case 'C':
          return 'copied'
        case 'T':
          return 'typeChanged'
        case '?':
          return 'untracked'
        default:
          return 'changed'
      }
    }

    function statusLabel(t, entry) {
      return t('fileStatus.' + statusKey(entry))
    }

    function workflowText(t, operations) {
      return operations.map((operation) => {
        const key = 'workflow.' + operation
        const translated = t(key)
        return translated === key ? operation : translated
      }).join(' / ')
    }

    function formatDate(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      try {
        return new Intl.DateTimeFormat(undefined, {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(date)
      } catch {
        return value
      }
    }

    function repoSearchText(repo) {
      const parts = [repo.name, repo.relativePath || '']
      if (repo.status) {
        parts.push(repo.status.branch.name || '')
        parts.push(repo.status.branch.upstream || '')
        for (const entry of repo.status.entries) parts.push(entry.path, entry.oldPath || '')
      }
      if (repo.error) parts.push(repo.error.code || '', repo.error.message || '')
      return parts.join('\n').toLowerCase()
    }

    // ---- Change graph layout -------------------------------------------------

    function computeGraph(commits) {
      let lanes = []
      return commits.map((commit) => {
        let lane = lanes.indexOf(commit.oid)
        if (lane === -1) {
          lane = lanes.length
          lanes.push(commit.oid)
        }
        const before = lanes.slice()
        const after = lanes.slice()
        after.splice(lane, 1)
        const parentLanes = []
        commit.parents.forEach((parent, index) => {
          let target = after.indexOf(parent)
          if (target === -1) {
            target = Math.min(lane + index, after.length)
            after.splice(target, 0, parent)
          }
          parentLanes.push(target)
        })
        lanes = after
        return { lane, before, after, parentLanes: [...new Set(parentLanes)] }
      })
    }

    function GraphSvg({ row, head }) {
      const height = 24
      const mid = height / 2
      const x = (lane) => 8 + lane * 14
      const count = Math.max(row.before.length, row.after.length, row.lane + 1, 1)
      const width = 16 + (count - 1) * 14
      const children = []
      row.before.forEach((oid, lane) => {
        if (lane === row.lane) return
        const target = row.after.indexOf(oid)
        if (target < 0) return
        const x1 = x(lane)
        const x2 = x(target)
        children.push(h('path', {
          key: 'through-' + lane,
          d: target === lane ? 'M ' + x1 + ' 0 L ' + x1 + ' ' + height : 'M ' + x1 + ' 0 C ' + x1 + ' 9, ' + x2 + ' 15, ' + x2 + ' ' + height,
          fill: 'none',
          stroke: 'var(--dsw-alias-border-l2)',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        }))
      })
      row.parentLanes.forEach((target, index) => {
        const x1 = x(row.lane)
        const x2 = x(target)
        children.push(h('path', {
          key: 'parent-' + index,
          d: target === row.lane ? 'M ' + x1 + ' ' + mid + ' L ' + x2 + ' ' + height : 'M ' + x1 + ' ' + mid + ' C ' + x1 + ' 18, ' + x2 + ' 18, ' + x2 + ' ' + height,
          fill: 'none',
          stroke: 'var(--dsw-alias-brand-primary)',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
        }))
      })
      children.push(h('circle', {
        key: 'node',
        cx: x(row.lane),
        cy: mid,
        r: head ? 4 : 3.2,
        fill: head ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-brand-primary)',
        stroke: 'var(--dsw-alias-bg-layer-1)',
        strokeWidth: 1.5,
      }))
      return h('svg', {
        className: 'gm-graph',
        width,
        height,
        viewBox: '0 0 ' + width + ' ' + height,
        'aria-hidden': 'true',
        focusable: 'false',
      }, children)
    }

    // ---- Diff rendering ------------------------------------------------------

    function parsePatch(patch) {
      const rawLines = String(patch || '').split('\n')
      if (rawLines.at(-1) === '') rawLines.pop()
      const rows = []
      const meta = {
        isNew: false, isDeleted: false, oldMode: null, newMode: null,
        renameFrom: null, renameTo: null, copyFrom: null, copyTo: null,
      }
      let oldLine = 0
      let newLine = 0
      let inHunk = false
      let combinedColumns = 0
      let hunks = 0
      for (let index = 0; index < rawLines.length; index++) {
        const line = rawLines[index]
        const combinedHunk = /^(@{3,}) /.exec(line)
        if (combinedHunk) {
          // Combined diff (for example an unmerged file) has one prefix
          // column per parent. There is no single old line number to show.
          combinedColumns = combinedHunk[1].length - 1
          inHunk = true
          hunks += 1
          rows.push({ kind: 'hunk', old: '', next: '', sign: '', text: line })
          continue
        }
        const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
        if (hunk) {
          combinedColumns = 0
          oldLine = Number(hunk[1]) - 1
          newLine = Number(hunk[2]) - 1
          inHunk = true
          hunks += 1
          rows.push({ kind: 'hunk', old: '', next: '', sign: '', text: line })
          continue
        }
        if (combinedColumns > 0) {
          if (line.startsWith('diff --git ') || line.startsWith('diff --cc ')) {
            inHunk = false
            combinedColumns = 0
            continue
          }
          if (line === '') continue
          const prefix = line.slice(0, combinedColumns)
          if (prefix.length === combinedColumns && /^[ +\-]+$/.test(prefix)) {
            const kind = prefix.includes('+') ? (prefix.includes('-') ? 'combined' : 'add')
              : prefix.includes('-') ? 'del' : 'ctx'
            rows.push({ kind, old: '', next: '', sign: prefix, text: line.slice(combinedColumns) })
          } else {
            rows.push({ kind: 'meta', old: '', next: '', sign: '', text: line })
          }
          continue
        }
        if (!inHunk) {
          if (line.startsWith('new file mode ')) meta.isNew = true
          else if (line.startsWith('deleted file mode ')) meta.isDeleted = true
          else if (line.startsWith('old mode ')) meta.oldMode = line.slice('old mode '.length)
          else if (line.startsWith('new mode ')) meta.newMode = line.slice('new mode '.length)
          else if (line.startsWith('rename from ')) meta.renameFrom = line.slice('rename from '.length)
          else if (line.startsWith('rename to ')) meta.renameTo = line.slice('rename to '.length)
          else if (line.startsWith('copy from ')) meta.copyFrom = line.slice('copy from '.length)
          else if (line.startsWith('copy to ')) meta.copyTo = line.slice('copy to '.length)
          // Git's raw file headers are hidden by default; summaries below
          // preserve the meaning of combinations that contain no hunk.
          if (line.startsWith('diff --git ') || line.startsWith('diff --cc ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')
            || line.startsWith('new file mode ') || line.startsWith('deleted file mode ')
            || line.startsWith('old mode ') || line.startsWith('new mode ')
            || line.startsWith('similarity index ') || line.startsWith('dissimilarity index ')
            || line.startsWith('rename from ') || line.startsWith('rename to ')
            || line.startsWith('copy from ') || line.startsWith('copy to ')
            || line.startsWith('Binary files ') || line.startsWith('GIT binary patch')
            || line === '') continue
          rows.push({ kind: 'meta', old: '', next: '', sign: '', text: line })
          continue
        }
        if (line.startsWith('+')) {
          newLine += 1
          rows.push({ kind: 'add', old: '', next: String(newLine), sign: '+', text: line.slice(1) })
          continue
        }
        if (line.startsWith('-')) {
          oldLine += 1
          rows.push({ kind: 'del', old: String(oldLine), next: '', sign: '-', text: line.slice(1) })
          continue
        }
        if (line.startsWith(' ')) {
          oldLine += 1
          newLine += 1
          rows.push({ kind: 'ctx', old: String(oldLine), next: String(newLine), sign: ' ', text: line.slice(1) })
          continue
        }
        if (line.startsWith('\\')) {
          rows.push({ kind: 'note', old: '', next: '', sign: '', text: line.slice(1).trim() })
          continue
        }
        if (line.startsWith('diff --git ')) {
          inHunk = false
          continue
        }
        rows.push({ kind: 'meta', old: '', next: '', sign: '', text: line })
      }
      const notes = []
      if (hunks === 0) {
        if (meta.renameTo !== null) {
          notes.push({ key: 'diffSummaryRename', params: { from: meta.renameFrom || '?', to: meta.renameTo } })
        } else if (meta.copyTo !== null) {
          notes.push({ key: 'diffSummaryCopy', params: { from: meta.copyFrom || '?', to: meta.copyTo } })
        }
        if (meta.oldMode && meta.newMode && meta.oldMode !== meta.newMode) {
          notes.push({ key: 'diffSummaryMode', params: { from: meta.oldMode, to: meta.newMode } })
        }
        if (meta.isNew) notes.push({ key: 'diffSummaryNew' })
        if (meta.isDeleted) notes.push({ key: 'diffSummaryDeleted' })
      }
      return { rows, notes }
    }

    function buildPatchRows(patch) {
      return parsePatch(patch).rows
    }

    function DiffRows({ rows, notes = [], t, totalCount }) {
      const visible = rows.slice(0, MAX_RENDER_LINES)
      const notesEl = notes.length > 0
        ? h('div', { className: 'gm-diff-notes' },
          notes.map((note, index) => h('p', { key: index, className: 'gm-diff-note-line' }, t(note.key, note.params || {}))))
        : null
      const rowsEl = rows.length > 0
        ? h('div', { className: 'gm-diff-scroll', tabIndex: 0, role: 'region', 'aria-label': t('diffLabel') },
          h('div', { className: 'gm-diff' },
            visible.map((row, index) => h('div', { key: index, className: 'gm-diff-row gm-diff-' + row.kind },
              h('span', { className: 'gm-diff-ln gm-diff-old' }, row.old),
              h('span', { className: 'gm-diff-ln gm-diff-new' }, row.next),
              h('span', { className: 'gm-diff-sign' }, row.sign),
              h('span', { className: 'gm-diff-code' }, row.text || ' '),
            )),
          ),
        )
        : null
      return h(React.Fragment, null,
        notesEl,
        rowsEl,
        rows.length > MAX_RENDER_LINES || totalCount > MAX_RENDER_LINES
          ? h('p', { className: 'gm-diff-note' }, t('diffDisplayTruncated', { count: MAX_RENDER_LINES }))
          : null,
      )
    }

    function diffMessageKey(kind) {
      switch (kind) {
        case 'binary':
          return 'diffBinary'
        case 'too-large':
          return 'diffTooLarge'
        case 'symlink':
          return 'diffSymlink'
        case 'empty':
          return 'diffEmpty'
        default:
          return 'diffUnsupported'
      }
    }

    function DiffView({ state, t, loadingKey }) {
      if (!state || state.loading) {
        return h('div', { className: 'gm-diff-panel gm-diff-state', role: 'status' }, t(loadingKey || 'diffLoading'))
      }
      if (state.error) {
        return h('div', { className: 'gm-diff-panel gm-diff-state gm-error-text', role: 'alert' }, errorText(t, state.error))
      }
      const data = state.data
      if (!data) return null
      if (data.kind === 'text') {
        const parsed = parsePatch(data.patch)
        if (parsed.rows.length === 0 && parsed.notes.length === 0) {
          return h('div', { className: 'gm-diff-panel gm-diff-state' }, t('diffEmpty'))
        }
        return h('div', { className: 'gm-diff-panel' }, h(DiffRows, {
          rows: parsed.rows, notes: parsed.notes, t, totalCount: parsed.rows.length,
        }))
      }
      if (data.kind === 'untracked-text') {
        const lines = String(data.content).split('\n')
        if (lines.at(-1) === '') lines.pop()
        const rows = lines.map((line, index) => ({
          kind: 'add', old: '', next: String(index + 1), sign: '+', text: line,
        }))
        return h('div', { className: 'gm-diff-panel' },
          h('div', { className: 'gm-diff-caption' }, t('diffUntrackedLabel')),
          rows.length === 0
            ? h('div', { className: 'gm-diff-state' }, t('diffEmpty'))
            : h(DiffRows, { rows, t, totalCount: rows.length }),
        )
      }
      return h('div', { className: 'gm-diff-panel gm-diff-message' },
        h('span', { className: 'gm-info-dot', 'aria-hidden': 'true' }, 'i'),
        h('span', null, t(diffMessageKey(data.kind))),
      )
    }

    // ---- Icons ---------------------------------------------------------------

    function GitMosaicMark({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true', focusable: 'false',
      },
      h('rect', { x: 5.5, y: 5.5, width: 25, height: 8, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.8 }),
      h('rect', { x: 5.5, y: 14.8, width: 25, height: 8, rx: 2.5, stroke: 'var(--dsw-alias-brand-primary)', strokeWidth: 1.8 }),
      h('rect', { x: 5.5, y: 24.1, width: 25, height: 8, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.8 }),
      h('circle', { cx: 11.5, cy: 9.5, r: 1.4, fill: 'currentColor' }),
      h('circle', { cx: 11.5, cy: 18.8, r: 1.6, fill: 'var(--dsw-alias-brand-primary)' }),
      h('path', { d: 'M 17.5 18.8 H 25.5 M 21.5 18.8 V 24.1', stroke: 'var(--dsw-alias-brand-primary)', strokeWidth: 1.6, strokeLinecap: 'round' }),
      h('circle', { cx: 11.5, cy: 28.1, r: 1.4, fill: 'currentColor' }),
      h('path', { d: 'M 17 9.5 H 25.5 M 17 28.1 H 25.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
    }

    function Chevron({ open }) {
      return h('svg', {
        className: 'gm-chevron' + (open ? ' gm-chevron-open' : ''),
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'M 5 3 L 10 8 L 5 13', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function RefreshGlyph({ spinning }) {
      return h('svg', {
        className: 'gm-refresh-glyph' + (spinning ? ' gm-spin' : ''),
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', {
        d: 'M 13 8 A 5 5 0 1 1 11.4 4.4 M 11.8 1.8 V 4.8 H 8.8',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function LockGlyph() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('rect', { x: 3, y: 7, width: 10, height: 7, rx: 2, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('path', { d: 'M 5.2 7 V 5.2 A 2.8 2.8 0 0 1 10.8 5.2 V 7', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
      )
    }

    function BranchSummary({ branch, t }) {
      let name
      if (branch.detached) name = t('branchDetached') + (branch.shortOid ? ' @ ' + branch.shortOid : '')
      else {
        name = branch.name || t('head')
        if (branch.unborn) name = name + ' · ' + t('branchUnborn')
      }
      let title = name
      let gap = null
      if (branch.upstream) {
        const pieces = [branch.upstream]
        if (branch.ahead !== null || branch.behind !== null) {
          pieces.push('↑' + (branch.ahead ?? 0), '↓' + (branch.behind ?? 0))
        }
        gap = h('span', { className: 'gm-branch-upstream', title: pieces.join(' ') }, pieces.join(' '))
        title += ' · ' + pieces.join(' ')
      }
      return h(React.Fragment, null,
        h('span', { className: 'gm-branch', title },
          h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
            h('circle', { cx: 5, cy: 3.5, r: 1.8, stroke: 'currentColor', strokeWidth: 1.4 }),
            h('circle', { cx: 5, cy: 12.5, r: 1.8, stroke: 'currentColor', strokeWidth: 1.4 }),
            h('circle', { cx: 11.5, cy: 6.5, r: 1.8, stroke: 'currentColor', strokeWidth: 1.4 }),
            h('path', { d: 'M 5 5.3 V 10.7 M 5 10.7 C 5 8.5 11.5 9.7 11.5 8.3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
          ),
          h('span', { className: 'gm-branch-name' }, name),
        ),
        gap,
      )
    }

    function SelectionCheckbox({ checked, indeterminate = false, disabled = false, label, title, onChange }) {
      const ref = useRef(null)
      useEffect(() => {
        if (ref.current) ref.current.indeterminate = Boolean(indeterminate) && !checked
      }, [indeterminate, checked])
      return h('input', {
        ref,
        type: 'checkbox',
        className: 'gm-check',
        checked: Boolean(checked),
        disabled: Boolean(disabled),
        'aria-label': label,
        title: title || label,
        onClick: (event) => event.stopPropagation(),
        onChange: (event) => onChange(event.target.checked),
      })
    }

    function selectionId(group, key) {
      return group + '\0' + key
    }

    function selectionSignature(entries) {
      return (entries || []).map((entry) => selectionId(entry.group, entry.key)).sort().join('|')
    }

    function effectiveSelection(repo, entries) {
      if (!repo || !repo.status) return []
      const selected = entries || []
      return selected.filter((ref) => repo.status.entries.some((entry) => entry.kind === ref.group && entry.key === ref.key))
    }

    function entrySourceLabel(t, kind) {
      return kind === 'staged' ? t('sourceStaged') : kind === 'untracked' ? t('sourceUntracked') : t('sourceUnstaged')
    }

    function entrySourceNote(t, kind) {
      return kind === 'staged' ? t('selectionSourceStaged') : kind === 'untracked' ? t('selectionSourceUntracked') : t('selectionSourceUnstaged')
    }

    function splitDisplayPath(path) {
      const slash = String(path).lastIndexOf('/')
      if (slash < 0) return { name: String(path), dir: '' }
      return { name: String(path).slice(slash + 1), dir: String(path).slice(0, slash) }
    }

    function RepoNavigatorCard(props) {
      const {
        repo, expanded, active, t, busy, selected, diffSel,
        onActivate, onToggleExpand, onToggleEntry, onToggleGroup, onToggleDiff, onStageEntry, onUnstageEntry, onRetryRepo,
      } = props
      const status = repo.status
      const selectedList = effectiveSelection(repo, selected)
      const selectedSet = new Set(selectedList.map((ref) => selectionId(ref.group, ref.key)))
      const groups = status
        ? [
          ['conflict', t('groupConflict')],
          ['staged', t('groupStaged')],
          ['unstaged', t('groupUnstaged')],
          ['untracked', t('groupUntracked')],
        ].map(([kind, label]) => ({ kind, label, entries: status.entries.filter((entry) => entry.kind === kind) }))
          .filter((group) => group.entries.length > 0)
        : []

      let body = null
      if (expanded) {
        if (repo.error && !status) {
          body = h('div', { className: 'gm-nav-body' },
            h('div', { className: 'gm-repo-error', role: 'alert' },
              h('span', { className: 'gm-info-dot', 'aria-hidden': 'true' }, '!'),
              h('span', null, errorText(t, repo.error)),
              h('button', { type: 'button', className: 'gm-btn gm-btn-sm', onClick: onRetryRepo }, t('retry')),
            ),
          )
        } else if (status) {
          body = h('div', { className: 'gm-nav-body' },
            groups.length === 0
              ? h('p', { className: 'gm-empty-inline' }, t('noChanges'))
              : groups.map((group) => {
                const selectedInGroup = group.entries.filter((entry) => selectedSet.has(selectionId(group.kind, entry.key))).length
                const allSelected = group.entries.length > 0 && selectedInGroup === group.entries.length
                const conflictGroup = group.kind === 'conflict'
                return h('div', { key: group.kind, className: 'gm-file-group', 'data-group': group.kind },
                  h('div', { className: 'gm-group-head' },
                    h(SelectionCheckbox, {
                      checked: allSelected,
                      indeterminate: selectedInGroup > 0 && !allSelected,
                      disabled: conflictGroup || busy || group.entries.length === 0,
                      label: t('toggleGroup', { group: group.label }),
                      title: conflictGroup ? t('conflictNotSelectable') : t('toggleGroup', { group: group.label }),
                      onChange: () => onToggleGroup(group.kind),
                    }),
                    h('span', { className: 'gm-group-dot gm-group-dot-' + group.kind, 'aria-hidden': 'true' }),
                    h('span', { className: 'gm-group-title' }, group.label),
                    h('span', {
                      className: 'gm-group-count',
                      title: t('groupSelected', { selected: selectedInGroup, total: group.entries.length }),
                    }, selectedInGroup > 0 ? selectedInGroup + '/' + group.entries.length : String(group.entries.length)),
                  ),
                  group.entries.map((entry) => {
                    const checked = selectedSet.has(selectionId(group.kind, entry.key))
                    const rowSelected = Boolean(diffSel && diffSel.group === group.kind && diffSel.key === entry.key)
                    const actionLabel = group.kind === 'staged' ? t('unstage') : conflictGroup ? t('resolve') : t('stage')
                    const action = group.kind === 'staged'
                      ? () => onUnstageEntry(group.kind, entry.key)
                      : () => onStageEntry(group.kind, entry.key)
                    const sourceNote = entrySourceNote(t, group.kind)
                    const displayPath = splitDisplayPath(entry.path)
                    const fullTitle = entry.oldPath ? entry.path + ' ← ' + entry.oldPath : entry.path
                    return h('div', { key: entry.key, className: 'gm-file-wrap' },
                      h('div', { className: 'gm-file-row gm-nav-file' + (rowSelected ? ' gm-file-selected' : '') + (checked ? ' gm-file-checked' : '') },
                        h(SelectionCheckbox, {
                          checked,
                          disabled: conflictGroup || busy,
                          label: t('toggleFile', { path: entry.path }),
                          title: conflictGroup ? t('conflictNotSelectable') : sourceNote,
                          onChange: () => onToggleEntry(group.kind, entry),
                        }),
                        h('button', {
                          type: 'button',
                          className: 'gm-file-main',
                          'aria-current': rowSelected ? 'true' : undefined,
                          onClick: () => { onActivate(); onToggleDiff(group.kind, entry) },
                          title: fullTitle,
                        },
                        h('span', { className: 'gm-status gm-status-' + statusKey(entry), title: entry.status }, statusLabel(t, entry)),
                        h('span', { className: 'gm-file-name' }, displayPath.name),
                        displayPath.dir ? h('span', { className: 'gm-file-dir', title: displayPath.dir }, displayPath.dir) : null,
                        ),
                        h('button', {
                          type: 'button', className: 'gm-btn gm-btn-sm gm-file-action', disabled: busy,
                          onClick: action, title: actionLabel + ': ' + entry.path,
                        }, actionLabel),
                      ),
                    )
                  }),
                )
              }),
          )
        }
      }

      return h('section', {
        className: 'gm-repo-card gm-nav-repo' + (expanded ? ' gm-repo-expanded' : '') + (active ? ' gm-nav-active' : ''),
        'data-repo': repo.name,
        'data-active': active ? 'true' : 'false',
      },
      h('button', {
        type: 'button',
        className: 'gm-repo-head gm-nav-head',
        'aria-expanded': expanded,
        'aria-controls': 'gm-repo-body-' + repo.id,
        'aria-current': active ? 'true' : undefined,
        onClick: () => { onActivate(); onToggleExpand() },
      },
      h('span', { className: 'gm-nav-chevron-hit' }, h(Chevron, { open: expanded })),
      h('span', { className: 'gm-repo-name', title: repo.name }, repo.name),
      status ? h(BranchSummary, { branch: status.branch, t }) : h('span', { className: 'gm-chip gm-chip-error' }, t('readFailed')),
      h('span', { className: 'gm-nav-meta' },
        status
          ? h(React.Fragment, null,
            status.counts.conflicts > 0
              ? h('span', { className: 'gm-nav-chip gm-nav-chip-conflict' }, t('countConflict') + ' ' + status.counts.conflicts)
              : null,
            status.counts.total > 0
              ? h('span', { className: 'gm-nav-total' }, t('countTotal', { count: status.counts.total }))
              : h('span', { className: 'gm-nav-clean' }, t('cleanRepo')),
            selectedList.length > 0
              ? h('span', { className: 'gm-nav-chip gm-nav-chip-selected' }, t('selectedCountShort', { count: selectedList.length }))
              : null,
          )
          : null,
      ),
      ),
      h('div', { id: 'gm-repo-body-' + repo.id, hidden: !expanded }, body),
      )
    }

    function CommitComposer(props) {
      const {
        repo, status, t, busy, busyAction, draft, selected, generation,
        generationMeta, onDraftChange, onGenerate, onStageSelected, onStageAll, onUnstageAll, onCommit,
      } = props
      const selectedEntries = selected
        .map((ref) => status.entries.find((entry) => entry.kind === ref.group && entry.key === ref.key))
        .filter(Boolean)
      const selectedCount = selectedEntries.length
      const selectedUnstaged = selectedEntries.filter((entry) => entry.kind !== 'staged').length
      const selectedStaged = selectedEntries.filter((entry) => entry.kind === 'staged').length
      const workflowLocked = status.inProgress.length > 0
      const conflicts = status.counts.conflicts > 0
      const generating = Boolean(generation && generation.loading)
      const generationError = generation && generation.error
      const generationInfo = generation && generation.info
      const commitBlocked = busy || workflowLocked || conflicts || selectedCount === 0 || selectedUnstaged > 0 || draft.trim() === ''
      const stageSelectedDisabled = busy || selectedUnstaged === 0
      const generateBlocked = busy || generating || workflowLocked || conflicts || selectedCount === 0
      let commitHint
      if (workflowLocked) commitHint = t('commitHintWorkflow', { operations: workflowText(t, status.inProgress) })
      else if (conflicts) commitHint = t('commitHintConflicts')
      else if (busy) commitHint = t('commitHintBusy')
      else if (selectedCount === 0) commitHint = t('commitHintNoSelection')
      else if (selectedUnstaged > 0) commitHint = t('commitHintNeedStage', { count: selectedUnstaged })
      else if (draft.trim() === '') commitHint = t('commitHintMessage')
      else commitHint = t('commitSelectedHint', { name: repo.name, count: selectedStaged })

      let generationHint = null
      let generationErrorText = null
      let generationDiagnosticText = null
      if (generationError) generationErrorText = errorText(t, generationError)
      else if (generationInfo) generationHint = t(generationInfo.key, generationInfo.params || {})
      else if (workflowLocked || conflicts) generationHint = t('generateHintWorkflow')
      else if (selectedCount === 0) generationHint = t('generateHintNoSelection')
      else if (busy) generationHint = t('generateHintBusy')
      if (generationError && generationError.details && generationError.details.diagnostic) {
        generationDiagnosticText = diagnosticText(t, generationError.details.diagnostic)
      }
      const modelLabel = generationMeta
        ? generationMeta.available && generationMeta.provider && generationMeta.model
          ? t('generateModelLabel', { provider: generationMeta.provider, model: generationMeta.model })
          : t('generateModelUnavailable')
        : null

      const textareaId = 'gm-commit-' + repo.id
      const noteId = 'gm-generate-note-' + repo.id
      return h('div', { className: 'gm-commit gm-composer' },
        h('div', { className: 'gm-compose-head' },
          h('div', { className: 'gm-compose-title' },
            h('label', { className: 'gm-commit-label', htmlFor: textareaId }, t('commitLabel')),
            h('span', { className: 'gm-selected-pill' }, t('selectedCount', { count: selectedCount })),
          ),
          h('div', { className: 'gm-generate-cluster' },
            modelLabel
              ? h('span', {
                className: 'gm-generate-model' + (generationMeta && generationMeta.available ? '' : ' gm-generate-model-off'),
                title: modelLabel,
              }, modelLabel)
              : null,
            h('button', {
              type: 'button',
              className: 'gm-btn gm-btn-sm gm-generate-btn',
              disabled: generateBlocked,
              onClick: onGenerate,
              'aria-describedby': noteId,
              title: generateBlocked ? (generationHint || t('generateHintNoSelection')) : t('generatePrivacyDetail'),
            },
            generating ? h('span', { className: 'gm-loading-dot', 'aria-hidden': 'true' }) : null,
            generating ? t('generatingCommitMessage') : t('generateCommitMessage'),
            ),
          ),
        ),
        h('p', { id: noteId, className: 'gm-generate-note', title: t('generatePrivacyDetail') }, t('generatePrivacyNote')),
        h('textarea', {
          id: textareaId,
          className: 'gm-textarea gm-compose-textarea',
          rows: 2,
          value: draft,
          disabled: Boolean(busyAction === 'commit'),
          placeholder: t('commitPlaceholder'),
          'aria-describedby': noteId,
          onChange: (event) => onDraftChange(event.target.value),
        }),
        generationErrorText
          ? h('div', { className: 'gm-generate-feedback gm-generate-error', role: 'alert' },
            h('p', { className: 'gm-generate-status' }, generationErrorText),
            generationDiagnosticText
              ? h('p', { className: 'gm-generate-diagnostic' }, generationDiagnosticText)
              : null,
          )
          : generationHint
            ? h('p', { className: 'gm-generate-status', role: 'status' }, generationHint)
            : null,
        h('div', { className: 'gm-compose-actions' },
          h('div', { className: 'gm-compose-secondary' },
            h('button', {
              type: 'button', className: 'gm-btn gm-btn-sm gm-stage-selected',
              disabled: stageSelectedDisabled,
              onClick: onStageSelected,
              title: selectedUnstaged > 0 ? t('selectionSourceUnstaged') : t('generateHintNoSelection'),
            }, busyAction === 'stageSelected' ? t('stagingSelected') : t('stageSelected') + (selectedUnstaged > 0 ? ' (' + selectedUnstaged + ')' : '')),
            h('button', {
              type: 'button', className: 'gm-btn gm-btn-sm',
              disabled: busy || status.counts.unstaged + status.counts.untracked === 0,
              onClick: onStageAll,
            }, t('stageAll')),
            h('button', {
              type: 'button', className: 'gm-btn gm-btn-sm',
              disabled: busy || status.counts.staged === 0,
              onClick: onUnstageAll,
            }, t('unstageAll')),
          ),
          h('button', {
            type: 'button', className: 'gm-btn gm-btn-primary gm-commit-btn',
            disabled: commitBlocked, onClick: onCommit,
            title: commitBlocked ? commitHint : t('commitSelected'),
          }, busyAction === 'commit' ? t('committing') : t('commitSelected') + (selectedCount > 0 ? ' (' + selectedCount + ')' : '')),
        ),
        h('p', { className: 'gm-commit-hint' }, commitHint),
      )
    }

    function ChangeDetail(props) {
      const {
        repo, status, t, busy, busyAction, draft, diffSel, diffStates, selected, generation,
        generationMeta, onDraftChange, onGenerate, onStageSelected, onStageAll, onUnstageAll, onCommit,
      } = props
      const diffEntry = diffSel
        ? status.entries.find((entry) => entry.kind === diffSel.group && entry.key === diffSel.key)
        : null
      const diffKey = diffEntry ? repo.id + '\0' + diffEntry.kind + '\0' + diffEntry.key : null
      return h('div', { className: 'gm-change-detail' },
        h('div', { className: 'gm-diff-area' },
          diffEntry
            ? h(React.Fragment, null,
              h('div', { className: 'gm-diff-current-head' },
                h('span', { className: 'gm-detail-section-label' }, t('diffLabel')),
                h('span', { className: 'gm-status gm-status-' + statusKey(diffEntry), title: diffEntry.status }, statusLabel(t, diffEntry)),
                h('span', { className: 'gm-diff-current-path' }, diffEntry.path),
                diffEntry.oldPath ? h('span', { className: 'gm-file-old' }, '← ' + diffEntry.oldPath) : null,
                h('span', { className: 'gm-source-chip', title: t('diffSourceLabel') }, entrySourceLabel(t, diffEntry.kind)),
              ),
              h(DiffView, { state: diffStates[diffKey], t }),
            )
            : h('div', { className: 'gm-detail-placeholder' },
              h('p', null, t('selectFileForDiff')),
            ),
        ),
        h(CommitComposer, {
          repo, status, t, busy, busyAction, draft, selected, generation,
          generationMeta,
          onDraftChange, onGenerate, onStageSelected, onStageAll, onUnstageAll, onCommit,
        }),
      )
    }

    function WorkbenchDetail(props) {
      const {
        repo, activeTab, t, busy, busyAction, draft, diffSel, diffStates, selected, generation,
        generationMeta, logState, logSelected, branchState,
        detailRef, actionError,
        onTabChange, onDraftChange, onGenerate, onStageSelected, onStageAll, onUnstageAll, onCommit,
        onRefreshLog, onSelectCommit, onSelectCommitFile, onRefreshBranches, onRetryRepo,
      } = props
      const status = repo.status
      const tabs = status
        ? [['changes', t('changesTab'), status.counts.total], ['log', t('logTab'), null], ['branches', t('branchesTab'), null]]
        : []
      let body = null
      if (repo.error && !status) {
        body = h('div', { className: 'gm-repo-error gm-detail-error', role: 'alert' },
          h('span', { className: 'gm-info-dot', 'aria-hidden': 'true' }, '!'),
          h('span', null, errorText(t, repo.error)),
          h('button', { type: 'button', className: 'gm-btn gm-btn-sm', onClick: onRetryRepo }, t('retry')),
        )
      } else if (status) {
        if (activeTab === 'log') {
          body = h(LogTab, { repo, t, logState, selected: logSelected, onRefreshLog, onSelectCommit, onSelectCommitFile })
        } else if (activeTab === 'branches') {
          body = h(BranchesTab, { repo, t, branchState, onRefreshBranches })
        } else {
          body = h(ChangeDetail, {
            repo, status, t, busy, busyAction, draft, diffSel, diffStates, selected, generation,
            generationMeta,
            onDraftChange, onGenerate, onStageSelected, onStageAll, onUnstageAll, onCommit,
          })
        }
      }
      return h('section', { ref: detailRef, className: 'gm-detail-pane', 'data-active-repo': repo.name, 'aria-label': t('detailsPaneLabel') },
        h('div', { className: 'gm-detail-head' },
          h('div', { className: 'gm-detail-title' },
            h('span', { className: 'gm-detail-repo-name', title: repo.name }, repo.name),
            status ? h(BranchSummary, { branch: status.branch, t }) : null,
            status && status.inProgress.length > 0
              ? h('span', { className: 'gm-nav-chip gm-nav-chip-conflict', title: t('commitHintWorkflow', { operations: workflowText(t, status.inProgress) }) }, h(LockGlyph), workflowText(t, status.inProgress))
              : null,
          ),
          status
            ? h('div', { className: 'gm-tabs gm-detail-tabs', role: 'tablist', 'aria-label': repo.name },
              tabs.map(([key, label, count]) => h('button', {
                key,
                type: 'button',
                role: 'tab',
                id: 'gm-tab-' + repo.id + '-' + key,
                'aria-selected': activeTab === key,
                'aria-controls': 'gm-detail-panel-' + repo.id,
                className: 'gm-tab' + (activeTab === key ? ' gm-tab-active' : ''),
                onClick: () => onTabChange(key),
              }, label, count !== null ? h('span', { className: 'gm-tab-count' }, String(count)) : null)),
            )
            : null,
        ),
        h('div', { className: 'gm-detail-body', id: 'gm-detail-panel-' + repo.id, role: 'tabpanel', 'aria-labelledby': 'gm-tab-' + repo.id + '-' + (activeTab || 'changes') }, body),
        actionError
          ? h('div', { className: 'gm-repo-error gm-detail-error', role: 'alert' },
            h('span', { className: 'gm-info-dot', 'aria-hidden': 'true' }, '!'),
            h('span', null, errorText(t, actionError)),
          )
          : null,
      )
    }

    function EmptyLogHint({ t }) {
      return h('div', { className: 'gm-pane-hint' }, t('logSelectHint'))
    }

    function LogTab({ repo, t, logState, selected, onRefreshLog, onSelectCommit, onSelectCommitFile }) {
      const data = logState && logState.data
      const commits = data ? data.commits : []
      const graph = useMemo(() => computeGraph(commits), [commits])
      const refs = useMemo(() => {
        const map = {}
        if (!data || !data.refs) return map
        const add = (oid, text, kind) => {
          if (!map[oid]) map[oid] = []
          map[oid].push({ text, kind })
        }
        for (const branch of data.refs.locals || []) {
          add(branch.commit, branch.current ? t('head') + ' → ' + branch.name : branch.name, branch.current ? 'head' : 'local')
        }
        for (const branch of data.refs.remotes || []) add(branch.commit, branch.name, 'remote')
        for (const tag of data.refs.tags || []) add(tag.commit, 'tag: ' + tag.name, 'tag')
        return map
      }, [data, t])
      const selectedOid = selected ? selected.commit : null
      const headOid = data && data.refs && data.refs.locals
        ? (data.refs.locals.find((branch) => branch.current) || {}).commit || null
        : null

      let detail = null
      if (!selected) detail = h(EmptyLogHint, { t })
      else if (selected.loading) detail = h('div', { className: 'gm-pane-hint', role: 'status' }, t('logDetailLoading'))
      else if (selected.error) {
        detail = h('div', { className: 'gm-pane-error', role: 'alert' },
          errorText(t, selected.error),
          h('button', { type: 'button', className: 'gm-btn gm-btn-sm', onClick: () => onSelectCommit(repo.id, selected.commit) }, t('retry')),
        )
      } else if (selected.detail) {
        const commit = selected.detail.commit
        const files = selected.detail.files || []
        const body = commit.message.slice(commit.subject.length).trim()
        detail = h('div', { className: 'gm-commit-detail' },
          h('h4', { className: 'gm-detail-subject' }, commit.subject),
          commit.parents.length > 1 ? h('p', { className: 'gm-detail-note' }, t('logMergeNote')) : null,
          h('p', { className: 'gm-detail-meta' },
            h('span', null, t('logAuthor') + ': ' + commit.author.name),
            h('span', null, t('logCommitted') + ': ' + formatDate(commit.committer.date)),
            h('span', { className: 'gm-mono' }, commit.oid),
            h('span', null, t('logParents') + ': ' + (commit.parents.length ? commit.parents.map((oid) => oid.slice(0, 7)).join(' ') : '—')),
          ),
          body ? h('pre', { className: 'gm-commit-message' }, body) : null,
          h('h5', { className: 'gm-detail-heading' }, t('logChangedFiles') + ' · ' + files.length),
          files.length === 0 ? h('div', { className: 'gm-empty-inline' }, t('logNoFiles')) : h('div', { className: 'gm-commit-files' },
            files.map((file) => {
              const active = selected.selectedFile === file.key
              return h('button', {
                key: file.key, type: 'button',
                className: 'gm-commit-file' + (active ? ' gm-file-selected' : ''),
                onClick: () => onSelectCommitFile(repo.id, selected.commit, file.key),
                title: file.oldPath ? file.oldPath + ' → ' + file.path : file.path,
              },
              h('span', { className: 'gm-status gm-status-' + statusKey({ kind: 'commit', status: file.status }), title: file.status }, statusLabel(t, { kind: 'commit', status: file.status })),
              h('span', { className: 'gm-file-path' }, file.path),
              file.oldPath ? h('span', { className: 'gm-file-old' }, '← ' + file.oldPath) : null,
              )
            }),
          ),
          selected.selectedFile
            ? h(DiffView, {
              state: { loading: selected.fileLoading, error: selected.fileError, data: selected.fileDiff },
              t, loadingKey: 'logFileDiffLoading',
            })
            : null,
        )
      }

      return h('div', { className: 'gm-log' },
        h('div', { className: 'gm-subtoolbar' },
          h('span', { className: 'gm-subtoolbar-title' }, t('logTab')),
          h('button', { type: 'button', className: 'gm-btn gm-btn-sm', disabled: Boolean(logState && logState.loading), onClick: onRefreshLog },
            t('logRefresh')),
        ),
        !data && logState && logState.loading
          ? h('div', { className: 'gm-pane-hint', role: 'status' }, t('logLoading'))
          : !data && logState && logState.error
            ? h('div', { className: 'gm-pane-error', role: 'alert' },
              errorText(t, logState.error),
              h('button', { type: 'button', className: 'gm-btn gm-btn-sm', onClick: onRefreshLog }, t('retry')),
            )
            : data && commits.length === 0
              ? h('div', { className: 'gm-pane-hint' }, t('logEmpty'))
              : data
                ? h('div', { className: 'gm-log-layout' },
                  h('div', { className: 'gm-log-list-wrap' },
                    data.truncated ? h('p', { className: 'gm-log-note' }, t('logTruncated', { limit: data.limit })) : null,
                    h('div', { className: 'gm-log-list', role: 'list' },
                      commits.map((commit, index) => h('button', {
                        key: commit.oid,
                        type: 'button',
                        role: 'listitem',
                        className: 'gm-commit-row' + (selectedOid === commit.oid ? ' gm-commit-selected' : ''),
                        onClick: () => onSelectCommit(repo.id, commit.oid),
                        title: commit.subject,
                      },
                      h(GraphSvg, { row: graph[index], head: headOid === commit.oid }),
                      h('span', { className: 'gm-commit-main' },
                        h('span', { className: 'gm-commit-refs' },
                          (refs[commit.oid] || []).map((ref, refIndex) => h('span', {
                            key: ref.kind + refIndex, className: 'gm-ref gm-ref-' + ref.kind,
                          }, ref.text)),
                        ),
                        h('span', { className: 'gm-commit-subject' }, commit.subject || '(no subject)'),
                        h('span', { className: 'gm-commit-meta' },
                          h('span', { className: 'gm-mono' }, commit.shortOid),
                          h('span', null, commit.author),
                          h('span', null, formatDate(commit.date)),
                        ),
                      ),
                      )),
                    ),
                  ),
                  h('div', { className: 'gm-commit-detail-wrap' },
                    h('h4', { className: 'gm-detail-pane-title' }, t('logDetailTitle')),
                    detail,
                  ),
                )
                : h('div', { className: 'gm-pane-hint' }, t('logSelectHint')),
      )
    }

    function BranchRow({ name, commit, extra, t }) {
      void t
      return h('li', { className: 'gm-branch-row' },
        h('span', { className: 'gm-branch-row-name' }, name),
        extra || null,
        h('span', { className: 'gm-mono gm-branch-row-oid', title: commit }, commit.slice(0, 7)),
      )
    }

    function BranchesTab({ repo, t, branchState, onRefreshBranches }) {
      void repo
      const data = branchState && branchState.data
      const loading = Boolean(branchState && branchState.loading)
      let content
      if (!data && loading) content = h('div', { className: 'gm-pane-hint', role: 'status' }, t('branchLoading'))
      else if (!data && branchState && branchState.error) {
        content = h('div', { className: 'gm-pane-error', role: 'alert' },
          errorText(t, branchState.error),
          h('button', { type: 'button', className: 'gm-btn gm-btn-sm', onClick: onRefreshBranches }, t('retry')),
        )
      } else if (data) {
        const locals = data.locals || []
        const remotes = data.remotes || []
        const tags = data.tags || []
        const renderGap = (branch) => {
          const pieces = []
          if (branch.current) pieces.push(h('span', { key: 'current', className: 'gm-chip gm-chip-head' }, t('branchCurrent')))
          if (branch.upstream) {
            pieces.push(h('span', { key: 'upstream', className: 'gm-branch-row-upstream' }, branch.upstream))
            if (branch.gone) pieces.push(h('span', { key: 'gone', className: 'gm-chip gm-chip-warn' }, t('branchGone')))
            else if (branch.ahead !== null || branch.behind !== null) {
              pieces.push(h('span', { key: 'gap', className: 'gm-upstream-gap' }, '↑' + (branch.ahead ?? 0) + ' ↓' + (branch.behind ?? 0)))
            }
          } else {
            pieces.push(h('span', { key: 'none', className: 'gm-muted' }, t('branchNoUpstream')))
          }
          return pieces
        }
        content = h('div', { className: 'gm-branches' },
          h('p', { className: 'gm-branches-note' }, t('branchesReadOnly')),
          h('div', { className: 'gm-branch-section' },
            h('h5', { className: 'gm-detail-heading' }, t('branchesLocal') + ' · ' + locals.length),
            locals.length === 0
              ? h('div', { className: 'gm-empty-inline' }, t('branchesEmptyLocal'))
              : h('ul', { className: 'gm-branch-list' },
                locals.map((branch) => h(BranchRow, {
                  key: branch.fullName, name: branch.name, commit: branch.commit, extra: renderGap(branch), t,
                })),
              ),
          ),
          h('div', { className: 'gm-branch-section' },
            h('h5', { className: 'gm-detail-heading' }, t('branchesRemote') + ' · ' + remotes.length),
            remotes.length === 0
              ? h('div', { className: 'gm-empty-inline' }, t('branchesEmptyRemote'))
              : h('ul', { className: 'gm-branch-list' },
                remotes.map((branch) => h(BranchRow, { key: branch.fullName, name: branch.name, commit: branch.commit, t })),
              ),
          ),
          h('div', { className: 'gm-branch-section' },
            h('h5', { className: 'gm-detail-heading' }, t('branchesTags') + ' · ' + tags.length),
            tags.length === 0
              ? h('div', { className: 'gm-empty-inline' }, t('branchesEmptyTags'))
              : h('ul', { className: 'gm-branch-list' },
                tags.map((tag) => h(BranchRow, { key: tag.fullName, name: tag.name, commit: tag.commit, t })),
              ),
          ),
        )
      } else content = h('div', { className: 'gm-pane-hint' }, t('logSelectHint'))

      return h('div', { className: 'gm-branches-pane' },
        h('div', { className: 'gm-subtoolbar' },
          h('span', { className: 'gm-subtoolbar-title' }, t('branchesTab')),
          h('button', { type: 'button', className: 'gm-btn gm-btn-sm', disabled: loading, onClick: onRefreshBranches }, t('branchRefresh')),
        ),
        content,
      )
    }

    // ---- Main page -----------------------------------------------------------

    function MainPage(props) {
      const t = props.t
      const workspaceItems = props.useWorkspaces((state) => state.items) || []
      const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(null)
      const [scan, setScan] = useState(null)
      const [scanLoading, setScanLoading] = useState(false)
      const [scanError, setScanError] = useState(null)
      const [filter, setFilter] = useState('')
      const [expanded, setExpanded] = useState(() => new Set())
      const [tabByRepo, setTabByRepo] = useState({})
      const [drafts, setDrafts] = useState({})
      const [activeRepoId, setActiveRepoId] = useState(null)
      const [selectionByRepo, setSelectionByRepo] = useState({})
      const [generationByRepo, setGenerationByRepo] = useState({})
      const [busyRepo, setBusyRepo] = useState({})
      const [actionErrors, setActionErrors] = useState({})
      const [diffSel, setDiffSel] = useState({})
      const [diffStates, setDiffStates] = useState({})
      const [logByRepo, setLogByRepo] = useState({})
      const [logSelected, setLogSelected] = useState({})
      const [branchByRepo, setBranchByRepo] = useState({})
      const [notice, setNotice] = useState(null)

      const busyRef = useRef(new Set())
      const detailRef = useRef(null)
      const scanSeqRef = useRef(0)
      const scanAbortRef = useRef(null)
      const autoExpandedRef = useRef(false)
      const mutationSeqRef = useRef(0)
      const diffSeqRef = useRef({})
      const logSeqRef = useRef({})
      const detailSeqRef = useRef({})
      const fileSeqRef = useRef({})
      const branchSeqRef = useRef({})
      const genSeqRef = useRef({})
      const generatingRef = useRef(new Set())
      const draftsRef = useRef({})
      const selectionRef = useRef({})
      const selectedWorkspaceRef = useRef(selectedWorkspaceId)
      const tRef = useRef(t)
      selectedWorkspaceRef.current = selectedWorkspaceId
      tRef.current = t

      const updateDraft = useCallback((repoId, value) => {
        const next = { ...draftsRef.current, [repoId]: value }
        draftsRef.current = next
        setDrafts(next)
      }, [])

      const updateSelectionMap = useCallback((updater) => {
        const next = updater(selectionRef.current)
        selectionRef.current = next
        setSelectionByRepo(next)
      }, [])

      const setRepoSelection = useCallback((repoId, entries) => {
        updateSelectionMap((previous) => {
          const next = { ...previous }
          if (!entries || entries.length === 0) delete next[repoId]
          else next[repoId] = entries
          return next
        })
      }, [updateSelectionMap])

      const clearSelections = useCallback(() => {
        updateSelectionMap(() => ({}))
      }, [updateSelectionMap])

      const clearGeneration = useCallback(() => {
        for (const repoId of Object.keys(genSeqRef.current)) genSeqRef.current[repoId] += 1
        generatingRef.current.clear()
        setGenerationByRepo({})
      }, [])

      const reconcileSelections = useCallback((data) => {
        const previous = selectionRef.current
        const next = {}
        let changed = false
        for (const [repoId, refs] of Object.entries(previous)) {
          const repo = data.repositories.find((candidate) => candidate.id === repoId)
          if (!repo || !repo.status) {
            if (refs.length > 0) changed = true
            continue
          }
          const kept = refs.filter((ref) => repo.status.entries.some((entry) => entry.kind === ref.group && entry.key === ref.key))
          if (kept.length !== refs.length) changed = true
          if (kept.length > 0) next[repoId] = kept
        }
        if (changed || Object.keys(next).length !== Object.keys(previous).length) {
          updateSelectionMap(() => next)
        }
      }, [updateSelectionMap])

      const clearAllDerived = useCallback(() => {
        setActionErrors({})
        setDiffSel({})
        setDiffStates({})
        setLogByRepo({})
        setLogSelected({})
        setBranchByRepo({})
        for (const key of Object.keys(diffSeqRef.current)) diffSeqRef.current[key] += 1
        for (const key of Object.keys(logSeqRef.current)) logSeqRef.current[key] += 1
        for (const key of Object.keys(detailSeqRef.current)) detailSeqRef.current[key] += 1
        for (const key of Object.keys(fileSeqRef.current)) fileSeqRef.current[key] += 1
        for (const key of Object.keys(branchSeqRef.current)) branchSeqRef.current[key] += 1
      }, [])

      const clearRepoDerived = useCallback((repoId) => {
        setActionErrors((previous) => omitKey(previous, repoId))
        setDiffSel((previous) => omitKey(previous, repoId))
        setDiffStates((previous) => {
          const prefix = repoId + '\0'
          let changed = false
          const next = {}
          for (const key of Object.keys(previous)) {
            if (key.startsWith(prefix)) changed = true
            else next[key] = previous[key]
          }
          return changed ? next : previous
        })
        setLogByRepo((previous) => omitKey(previous, repoId))
        setLogSelected((previous) => omitKey(previous, repoId))
        setBranchByRepo((previous) => omitKey(previous, repoId))
        for (const key of Object.keys(diffSeqRef.current)) {
          if (key.startsWith(repoId + '\0')) diffSeqRef.current[key] += 1
        }
        logSeqRef.current[repoId] = (logSeqRef.current[repoId] ?? 0) + 1
        detailSeqRef.current[repoId] = (detailSeqRef.current[repoId] ?? 0) + 1
        fileSeqRef.current[repoId] = (fileSeqRef.current[repoId] ?? 0) + 1
        branchSeqRef.current[repoId] = (branchSeqRef.current[repoId] ?? 0) + 1
      }, [])

      useEffect(() => {
        if (selectedWorkspaceId && workspaceItems.some((workspace) => workspace.workspaceId === selectedWorkspaceId)) return
        if (workspaceItems.length === 0) {
          if (selectedWorkspaceId !== null) setSelectedWorkspaceId(null)
          return
        }
        let saved = null
        try {
          saved = window.localStorage.getItem('gitMosaic.workspaceId')
        } catch {
          saved = null
        }
        const next = workspaceItems.some((workspace) => workspace.workspaceId === saved)
          ? saved
          : workspaceItems[0].workspaceId
        setSelectedWorkspaceId(next)
      }, [workspaceItems, selectedWorkspaceId])

      const loadWorkspace = useCallback(async (workspaceId, fresh, autoExpand) => {
        const seq = ++scanSeqRef.current
        if (scanAbortRef.current) scanAbortRef.current.abort()
        const controller = new AbortController()
        scanAbortRef.current = controller
        setScanLoading(true)
        setScanError(null)
        const mutationAtStart = mutationSeqRef.current
        try {
          const data = await request({ action: 'scan', workspaceId, fresh: Boolean(fresh) }, controller.signal)
          if (seq !== scanSeqRef.current) return
          if (mutationAtStart !== mutationSeqRef.current) return
          reconcileSelections(data)
          setActiveRepoId((previous) => {
            if (previous && data.repositories.some((repo) => repo.id === previous)) return previous
            const preferred = data.repositories.find((repo) => repo.status && repo.status.counts.total > 0) || data.repositories[0]
            return preferred ? preferred.id : null
          })
          setScan(data)
          if (autoExpand && !autoExpandedRef.current) {
            autoExpandedRef.current = true
            setExpanded(new Set(data.repositories
              .filter((repo) => repo.error || (repo.status && repo.status.counts.total > 0))
              .map((repo) => repo.id)))
          }
        } catch (error) {
          if (seq !== scanSeqRef.current || (error && error.name === 'AbortError')) return
          setScanError(error instanceof UiError ? error : new UiError('INTERNAL', error && error.message))
        } finally {
          if (seq === scanSeqRef.current) setScanLoading(false)
        }
      }, [reconcileSelections])

      useEffect(() => {
        if (!selectedWorkspaceId) {
          scanSeqRef.current += 1
          if (scanAbortRef.current) scanAbortRef.current.abort()
          setScan(null)
          setScanLoading(false)
          setScanError(null)
          return undefined
        }
        autoExpandedRef.current = false
        setExpanded(new Set())
        setFilter('')
        setNotice(null)
        setScan(null)
        setScanError(null)
        setActiveRepoId(null)
        draftsRef.current = {}
        setDrafts({})
        clearSelections()
        clearGeneration()
        clearAllDerived()
        loadWorkspace(selectedWorkspaceId, false, true)
        return () => {
          if (scanAbortRef.current) scanAbortRef.current.abort()
        }
      }, [selectedWorkspaceId, loadWorkspace, clearAllDerived, clearSelections, clearGeneration])

      function handleWorkspaceChange(workspaceId) {
        if (!workspaceId || workspaceId === selectedWorkspaceId) return
        try {
          window.localStorage.setItem('gitMosaic.workspaceId', workspaceId)
        } catch {
          // Browser storage may be unavailable; the selection still works.
        }
        setSelectedWorkspaceId(workspaceId)
      }

      async function handleRefresh() {
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        clearAllDerived()
        setNotice(null)
        await loadWorkspace(workspaceId, true, false)
      }

      function handleOpenFile(repo, group, entry) {
        const previous = diffSel[repo.id]
        const closing = Boolean(previous && previous.group === group && previous.key === entry.key)
        setActiveRepoId(repo.id)
        setTabByRepo((current) => current[repo.id] === 'changes' ? current : { ...current, [repo.id]: 'changes' })
        toggleDiff(repo, group, entry)
        if (!closing && typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
            window.matchMedia('(max-width: 1039px)').matches) {
          window.requestAnimationFrame(() => {
            if (!detailRef.current || typeof detailRef.current.scrollIntoView !== 'function') return
            const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
            detailRef.current.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
          })
        }
      }

      const currentScan = scan && scan.workspace && scan.workspace.id === selectedWorkspaceId ? scan : null
      const repositories = currentScan ? currentScan.repositories : []
      const query = filter.trim().toLowerCase()
      const visibleRepos = useMemo(() => {
        if (!query) return repositories
        return repositories.filter((repo) => repoSearchText(repo).includes(query))
      }, [repositories, query])
      useEffect(() => {
        if (visibleRepos.length === 0) return
        if (!activeRepoId || !visibleRepos.some((repo) => repo.id === activeRepoId)) {
          setActiveRepoId(visibleRepos[0].id)
        }
      }, [visibleRepos, activeRepoId])
      const changedCount = repositories.filter((repo) => repo.error || (repo.status && repo.status.counts.total > 0)).length
      const activeRepo = visibleRepos.find((repo) => repo.id === activeRepoId) || visibleRepos[0] || null

      function handleToggle(repoId) {
        setExpanded((previous) => {
          const next = new Set(previous)
          if (next.has(repoId)) next.delete(repoId)
          else next.add(repoId)
          return next
        })
      }

      function handleTabChange(repo, tab) {
        setActiveRepoId(repo.id)
        setTabByRepo((previous) => ({ ...previous, [repo.id]: tab }))
        setExpanded((previous) => {
          if (previous.has(repo.id)) return previous
          const next = new Set(previous)
          next.add(repo.id)
          return next
        })
        if (tab === 'log' && !(logByRepo[repo.id] && (logByRepo[repo.id].data || logByRepo[repo.id].loading))) {
          loadLog(repo.id, false)
        } else if (tab === 'branches' && !(branchByRepo[repo.id] && (branchByRepo[repo.id].data || branchByRepo[repo.id].loading))) {
          loadBranches(repo.id, false)
        }
      }

      async function loadLog(repoId, refresh) {
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        if (!refresh && logByRepo[repoId] && (logByRepo[repoId].data || logByRepo[repoId].loading)) return
        const seq = (logSeqRef.current[repoId] ?? 0) + 1
        logSeqRef.current[repoId] = seq
        detailSeqRef.current[repoId] = (detailSeqRef.current[repoId] ?? 0) + 1
        fileSeqRef.current[repoId] = (fileSeqRef.current[repoId] ?? 0) + 1
        setLogSelected((previous) => omitKey(previous, repoId))
        setLogByRepo((previous) => ({ ...previous, [repoId]: { loading: true, error: null, data: null } }))
        try {
          const data = await request({ action: 'log', workspaceId, repoId })
          if (seq !== logSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId) return
          setLogByRepo((previous) => ({ ...previous, [repoId]: { loading: false, error: null, data } }))
          if (data.commits.length > 0) selectCommit(repoId, data.commits[0].oid)
        } catch (error) {
          if (seq !== logSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId || (error && error.name === 'AbortError')) return
          setLogByRepo((previous) => ({ ...previous, [repoId]: { loading: false, error: error instanceof UiError ? error : new UiError('INTERNAL', error && error.message), data: null } }))
        }
      }

      async function selectCommit(repoId, oid) {
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        const seq = (detailSeqRef.current[repoId] ?? 0) + 1
        detailSeqRef.current[repoId] = seq
        fileSeqRef.current[repoId] = (fileSeqRef.current[repoId] ?? 0) + 1
        setLogSelected((previous) => ({
          ...previous,
          [repoId]: { commit: oid, loading: true, error: null, detail: null, selectedFile: null, fileLoading: false, fileError: null, fileDiff: null },
        }))
        try {
          const data = await request({ action: 'commitDetail', workspaceId, repoId, commit: oid })
          if (seq !== detailSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId) return
          setLogSelected((previous) => {
            const current = previous[repoId]
            if (!current || current.commit !== oid) return previous
            return { ...previous, [repoId]: { ...current, loading: false, error: null, detail: data } }
          })
          if (data.files.length > 0 && seq === detailSeqRef.current[repoId]) selectCommitFile(repoId, oid, data.files[0].key)
        } catch (error) {
          if (seq !== detailSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId || (error && error.name === 'AbortError')) return
          setLogSelected((previous) => {
            const current = previous[repoId]
            if (!current || current.commit !== oid) return previous
            return { ...previous, [repoId]: { ...current, loading: false, error: error instanceof UiError ? error : new UiError('INTERNAL', error && error.message) } }
          })
        }
      }

      async function selectCommitFile(repoId, commit, key) {
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        const seq = (fileSeqRef.current[repoId] ?? 0) + 1
        fileSeqRef.current[repoId] = seq
        setLogSelected((previous) => {
          const current = previous[repoId]
          if (!current || current.commit !== commit) return previous
          return { ...previous, [repoId]: { ...current, selectedFile: key, fileLoading: true, fileError: null, fileDiff: null } }
        })
        try {
          const data = await request({ action: 'commitDiff', workspaceId, repoId, commit, key })
          if (seq !== fileSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId) return
          setLogSelected((previous) => {
            const current = previous[repoId]
            if (!current || current.commit !== commit || current.selectedFile !== key) return previous
            return { ...previous, [repoId]: { ...current, fileLoading: false, fileError: null, fileDiff: data } }
          })
        } catch (error) {
          if (seq !== fileSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId || (error && error.name === 'AbortError')) return
          setLogSelected((previous) => {
            const current = previous[repoId]
            if (!current || current.commit !== commit || current.selectedFile !== key) return previous
            return { ...previous, [repoId]: { ...current, fileLoading: false, fileError: error instanceof UiError ? error : new UiError('INTERNAL', error && error.message) } }
          })
        }
      }

      async function loadBranches(repoId, refresh) {
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        if (!refresh && branchByRepo[repoId] && (branchByRepo[repoId].data || branchByRepo[repoId].loading)) return
        const seq = (branchSeqRef.current[repoId] ?? 0) + 1
        branchSeqRef.current[repoId] = seq
        setBranchByRepo((previous) => ({ ...previous, [repoId]: { loading: true, error: null, data: null } }))
        try {
          const data = await request({ action: 'branches', workspaceId, repoId })
          if (seq !== branchSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId) return
          setBranchByRepo((previous) => ({ ...previous, [repoId]: { loading: false, error: null, data } }))
        } catch (error) {
          if (seq !== branchSeqRef.current[repoId] || selectedWorkspaceRef.current !== workspaceId || (error && error.name === 'AbortError')) return
          setBranchByRepo((previous) => ({ ...previous, [repoId]: { loading: false, error: error instanceof UiError ? error : new UiError('INTERNAL', error && error.message), data: null } }))
        }
      }

      async function toggleDiff(repo, group, entry) {
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        setActiveRepoId(repo.id)
        const currentSelection = diffSel[repo.id]
        if (currentSelection && currentSelection.group === group && currentSelection.key === entry.key) {
          setDiffSel((previous) => omitKey(previous, repo.id))
          return
        }
        setDiffSel((previous) => ({ ...previous, [repo.id]: { group, key: entry.key } }))
        const diffKey = repo.id + '\0' + group + '\0' + entry.key
        const seq = (diffSeqRef.current[diffKey] ?? 0) + 1
        diffSeqRef.current[diffKey] = seq
        setDiffStates((previous) => ({ ...previous, [diffKey]: { loading: true, error: null, data: null } }))
        try {
          const data = await request({ action: 'diff', workspaceId, repoId: repo.id, group, key: entry.key })
          if (seq !== diffSeqRef.current[diffKey] || selectedWorkspaceRef.current !== workspaceId) return
          setDiffStates((previous) => ({ ...previous, [diffKey]: { loading: false, error: null, data } }))
        } catch (error) {
          if (seq !== diffSeqRef.current[diffKey] || selectedWorkspaceRef.current !== workspaceId || (error && error.name === 'AbortError')) return
          setDiffStates((previous) => ({ ...previous, [diffKey]: { loading: false, error: error instanceof UiError ? error : new UiError('INTERNAL', error && error.message), data: null } }))
        }
      }

      async function applyWriteResult(repo, workspaceId, result, { clearDraft = false, selectionFor = null } = {}) {
        if (selectedWorkspaceRef.current !== workspaceId) return
        mutationSeqRef.current += 1
        if (clearDraft) {
          updateDraft(repo.id, '')
        }
        if (result.status) {
          const nextView = result.status
          const previousRefs = selectionRef.current[repo.id] || []
          const nextRefs = selectionFor
            ? selectionFor(previousRefs, nextView)
            : previousRefs.filter((ref) => nextView.status.entries.some((entry) => entry.kind === ref.group && entry.key === ref.key))
          if (selectionSignature(previousRefs) !== selectionSignature(nextRefs)) setRepoSelection(repo.id, nextRefs)
          setScan((previous) => {
            if (!previous || previous.workspace.id !== workspaceId) return previous
            return { ...previous, repositories: previous.repositories.map((item) => item.id === nextView.id ? nextView : item) }
          })
          clearRepoDerived(repo.id)
        } else {
          const refreshError = new UiError(
            (result.refreshError && result.refreshError.code) || 'INTERNAL',
            result.refreshError && result.refreshError.message,
          )
          setActionErrors((previous) => ({ ...previous, [repo.id]: refreshError }))
          setNotice({ kind: 'error', text: errorText(tRef.current, refreshError) })
          clearRepoDerived(repo.id)
          await loadWorkspace(workspaceId, true, false)
        }
      }

      async function runRepoAction(repo, actionKey, work) {
        if (busyRef.current.has(repo.id)) return
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        busyRef.current.add(repo.id)
        setRepoBusyState(setBusyRepo, repo.id, actionKey)
        setActionErrors((previous) => omitKey(previous, repo.id))
        try {
          await work(repo, workspaceId)
        } catch (error) {
          if (error && error.name === 'AbortError') return
          if (selectedWorkspaceRef.current !== workspaceId) return
          const failure = error instanceof UiError ? error : new UiError('INTERNAL', error && error.message)
          setActionErrors((previous) => ({ ...previous, [repo.id]: failure }))
          setNotice({ kind: 'error', text: errorText(tRef.current, failure) })
          if ([
            'STALE_HEAD', 'STALE_INDEX', 'ENTRY_MISSING', 'TARGET_CHANGED',
            'SELECTION_CONFLICT', 'SELECTION_INVALID', 'SELECTION_NOT_ALLOWED', 'STAGE_SELECTED_FIRST',
          ].includes(failure.code)) {
            clearRepoDerived(repo.id)
            await loadWorkspace(workspaceId, true, false)
          }
        } finally {
          busyRef.current.delete(repo.id)
          setRepoBusyState(setBusyRepo, repo.id, null)
        }
      }

      function handleStageEntry(repo, group, key) {
        return runRepoAction(repo, 'stage', async (target, workspaceId) => {
          const result = await request({ action: 'stageFile', workspaceId, repoId: target.id, group, key })
          await applyWriteResult(target, workspaceId, result)
        })
      }

      function handleUnstageEntry(repo, group, key) {
        return runRepoAction(repo, 'unstage', async (target, workspaceId) => {
          const result = await request({ action: 'unstageFile', workspaceId, repoId: target.id, group, key })
          await applyWriteResult(target, workspaceId, result)
        })
      }

      function handleStageAll(repo) {
        return runRepoAction(repo, 'stageAll', async (target, workspaceId) => {
          const result = await request({ action: 'stageAll', workspaceId, repoId: target.id })
          await applyWriteResult(target, workspaceId, result)
        })
      }

      function handleUnstageAll(repo) {
        return runRepoAction(repo, 'unstageAll', async (target, workspaceId) => {
          const result = await request({ action: 'unstageAll', workspaceId, repoId: target.id })
          await applyWriteResult(target, workspaceId, result)
        })
      }

      function handleToggleEntry(repo, group, entry) {
        if (!repo.status || group === 'conflict' || busyRef.current.has(repo.id)) return
        const current = effectiveSelection(repo, selectionRef.current[repo.id])
        const id = selectionId(group, entry.key)
        const already = current.some((ref) => selectionId(ref.group, ref.key) === id)
        if (already) {
          setRepoSelection(repo.id, current.filter((ref) => selectionId(ref.group, ref.key) !== id))
          return
        }
        // One source per path: selecting a staged snapshot, worktree row, or
        // untracked row removes every other selected variant of that path.
        const next = current.filter((ref) => {
          const candidate = repo.status.entries.find((item) => item.kind === ref.group && item.key === ref.key)
          return !candidate || candidate.path !== entry.path
        })
        next.push({ group, key: entry.key })
        setRepoSelection(repo.id, next)
      }

      function handleToggleGroup(repo, kind) {
        if (!repo.status || kind === 'conflict' || busyRef.current.has(repo.id)) return
        const groupEntries = repo.status.entries.filter((entry) => entry.kind === kind)
        if (groupEntries.length === 0) return
        const current = effectiveSelection(repo, selectionRef.current[repo.id])
        const currentIds = new Set(current.map((ref) => selectionId(ref.group, ref.key)))
        const allSelected = groupEntries.every((entry) => currentIds.has(selectionId(kind, entry.key)))
        if (allSelected) {
          const removing = new Set(groupEntries.map((entry) => selectionId(kind, entry.key)))
          setRepoSelection(repo.id, current.filter((ref) => !removing.has(selectionId(ref.group, ref.key))))
          return
        }
        const groupPaths = new Set(groupEntries.map((entry) => entry.path))
        const next = current.filter((ref) => {
          const candidate = repo.status.entries.find((item) => item.kind === ref.group && item.key === ref.key)
          return !candidate || !groupPaths.has(candidate.path)
        })
        for (const entry of groupEntries) next.push({ group: kind, key: entry.key })
        setRepoSelection(repo.id, next)
      }

      function handleStageSelected(repo) {
        if (!repo.status) return
        const statusBefore = repo.status
        const selected = effectiveSelection(repo, selectionRef.current[repo.id]).map((ref) => ({ group: ref.group, key: ref.key }))
        if (selected.length === 0) return
        return runRepoAction(repo, 'stageSelected', async (target, workspaceId) => {
          const result = await request({ action: 'stageSelected', workspaceId, repoId: target.id, selected })
          await applyWriteResult(target, workspaceId, result, {
            selectionFor: (currentRefs, nextView) => {
              const migrated = []
              const seen = new Set()
              for (const ref of currentRefs) {
                const entry = statusBefore.entries.find((candidate) => candidate.kind === ref.group && candidate.key === ref.key)
                if (!entry) continue
                const staged = nextView.status.entries.find((candidate) => candidate.kind === 'staged' && candidate.path === entry.path)
                if (!staged) continue
                const id = selectionId('staged', staged.key)
                if (seen.has(id)) continue
                seen.add(id)
                migrated.push({ group: 'staged', key: staged.key })
              }
              return migrated
            },
          })
        })
      }

      async function handleGenerate(repo) {
        if (!repo.status || busyRef.current.has(repo.id) || generatingRef.current.has(repo.id)) return
        const workspaceId = selectedWorkspaceRef.current
        if (!workspaceId) return
        const selected = effectiveSelection(repo, selectionRef.current[repo.id]).map((ref) => ({ group: ref.group, key: ref.key }))
        if (selected.length === 0) return
        const draftAtStart = draftsRef.current[repo.id] || ''
        const selectionAtStart = selectionSignature(selected)
        const seq = (genSeqRef.current[repo.id] ?? 0) + 1
        genSeqRef.current[repo.id] = seq
        generatingRef.current.add(repo.id)
        setGenerationByRepo((previous) => ({ ...previous, [repo.id]: { loading: true, error: null, info: null } }))
        const language = props.getLanguage ? (props.getLanguage() === 'zh' ? 'zh' : 'en') : 'en'
        try {
          const result = await request({ action: 'generateCommitMessage', workspaceId, repoId: repo.id, selected, language })
          if (seq !== genSeqRef.current[repo.id] || selectedWorkspaceRef.current !== workspaceId) return
          const draftChanged = (draftsRef.current[repo.id] || '') !== draftAtStart
          const selectionChanged = selectionSignature(selectionRef.current[repo.id]) !== selectionAtStart
          if (draftChanged || selectionChanged) {
            setGenerationByRepo((previous) => ({
              ...previous,
              [repo.id]: { loading: false, error: null, info: { key: 'generateDiscarded' } },
            }))
            return
          }
          updateDraft(repo.id, result.message)
          setGenerationByRepo((previous) => ({
            ...previous,
            [repo.id]: {
              loading: false,
              error: null,
              info: result.skippedCount > 0
                ? { key: 'generateSkipped', params: { count: result.skippedCount } }
                : { key: 'generateSuccess', params: { count: result.includedCount } },
            },
          }))
        } catch (error) {
          if (seq !== genSeqRef.current[repo.id] || selectedWorkspaceRef.current !== workspaceId || (error && error.name === 'AbortError')) return
          const failure = error instanceof UiError ? error : new UiError('INTERNAL', error && error.message)
          setGenerationByRepo((previous) => ({
            ...previous,
            [repo.id]: { loading: false, error: failure, info: null },
          }))
        } finally {
          if (seq === genSeqRef.current[repo.id]) generatingRef.current.delete(repo.id)
        }
      }

      function handleCommit(repo) {
        const draft = draftsRef.current[repo.id] || ''
        const status = repo.status
        const selected = effectiveSelection(repo, selectionRef.current[repo.id]).map((ref) => ({ group: ref.group, key: ref.key }))
        if (!status || selected.length === 0) return
        return runRepoAction(repo, 'commit', async (target, workspaceId) => {
          const result = await request({
            action: 'commit',
            workspaceId,
            repoId: target.id,
            message: draft,
            expectedHead: status.branch.oid,
            expectedSnapshot: status.stagedSnapshot,
            selected,
          })
          updateDraft(target.id, '')
          setRepoSelection(target.id, [])
          setGenerationByRepo((previous) => omitKey(previous, target.id))
          if (selectedWorkspaceRef.current !== workspaceId) return
          mutationSeqRef.current += 1
          if (result.status) {
            setScan((previous) => {
              if (!previous || previous.workspace.id !== workspaceId) return previous
              return { ...previous, repositories: previous.repositories.map((item) => item.id === result.status.id ? result.status : item) }
            })
            clearRepoDerived(target.id)
            setNotice({
              kind: 'success',
              text: tRef.current('commitSuccess', { name: target.name, subject: result.committed.subject || '' }),
            })
          } else {
            const refreshError = new UiError(
              (result.refreshError && result.refreshError.code) || 'INTERNAL',
              result.refreshError && result.refreshError.message,
            )
            setActionErrors((previous) => ({ ...previous, [target.id]: refreshError }))
            setNotice({ kind: 'warning', text: tRef.current('commitRefreshWarning') })
            clearRepoDerived(target.id)
            await loadWorkspace(workspaceId, true, false)
          }
        })
      }

      const activeWorkspace = workspaceItems.find((workspace) => workspace.workspaceId === selectedWorkspaceId)
      const busy = (repoId) => Boolean(busyRepo[repoId])
      void busy

      let mainContent
      if (workspaceItems.length === 0) {
        mainContent = h('div', { className: 'gm-empty-card gm-empty-solo' },
          h(GitMosaicMark, { size: 24 }),
          h('p', null, t('noWorkspaces')),
        )
      } else if (currentScan) {
        if (visibleRepos.length === 0) {
          mainContent = h('div', { className: 'gm-empty-card' },
            h('p', null, query ? t('noMatches') : t('noRepos')),
            query ? null : h('p', { className: 'gm-empty-hint' }, t('noReposHint')),
          )
        } else {
          mainContent = h('div', { className: 'gm-workbench' },
            h('aside', { className: 'gm-pane-left', 'aria-label': t('repoListLabel') },
              currentScan.truncated ? h('p', { className: 'gm-log-note' }, t('truncated')) : null,
              h('div', { className: 'gm-repo-list gm-nav-list' },
                visibleRepos.map((repo) => h(RepoNavigatorCard, {
                  key: repo.id,
                  repo,
                  expanded: expanded.has(repo.id),
                  active: activeRepoId === repo.id,
                  t,
                  busy: Boolean(busyRepo[repo.id]),
                  selected: selectionByRepo[repo.id] || [],
                  diffSel: diffSel[repo.id] || null,
                  onActivate: () => setActiveRepoId(repo.id),
                  onToggleExpand: () => handleToggle(repo.id),
                  onToggleEntry: (group, entry) => handleToggleEntry(repo, group, entry),
                  onToggleGroup: (kind) => handleToggleGroup(repo, kind),
                  onToggleDiff: (group, entry) => handleOpenFile(repo, group, entry),
                  onStageEntry: (group, key) => handleStageEntry(repo, group, key),
                  onUnstageEntry: (group, key) => handleUnstageEntry(repo, group, key),
                  onRetryRepo: handleRefresh,
                })),
              ),
            ),
            activeRepo
              ? h(WorkbenchDetail, {
                repo: activeRepo,
                activeTab: tabByRepo[activeRepo.id] || 'changes',
                t,
                busy: Boolean(busyRepo[activeRepo.id]),
                busyAction: busyRepo[activeRepo.id] || null,
                draft: drafts[activeRepo.id] || '',
                diffSel: diffSel[activeRepo.id] || null,
                diffStates,
                selected: selectionByRepo[activeRepo.id] || [],
                generation: generationByRepo[activeRepo.id],
                generationMeta: currentScan.generation,
                logState: logByRepo[activeRepo.id],
                logSelected: logSelected[activeRepo.id],
                branchState: branchByRepo[activeRepo.id],
                detailRef,
                actionError: actionErrors[activeRepo.id] || null,
                onTabChange: (tab) => handleTabChange(activeRepo, tab),
                onDraftChange: (value) => updateDraft(activeRepo.id, value),
                onGenerate: () => handleGenerate(activeRepo),
                onStageSelected: () => handleStageSelected(activeRepo),
                onStageAll: () => handleStageAll(activeRepo),
                onUnstageAll: () => handleUnstageAll(activeRepo),
                onCommit: () => handleCommit(activeRepo),
                onRefreshLog: () => loadLog(activeRepo.id, true),
                onSelectCommit: (repoId, oid) => selectCommit(repoId, oid),
                onSelectCommitFile: (repoId, commit, key) => selectCommitFile(repoId, commit, key),
                onRefreshBranches: () => loadBranches(activeRepo.id, true),
                onRetryRepo: handleRefresh,
              })
              : h('div', { className: 'gm-detail-pane gm-detail-placeholder' }, t('repoListLabel')),
          )
        }
      } else if (scanLoading) {
        mainContent = h('div', { className: 'gm-empty-card', role: 'status' },
          h('span', { className: 'gm-loading-dot', 'aria-hidden': 'true' }),
          h('p', null, t('loading')),
        )
      } else {
        mainContent = null
      }

      return h('div', { className: 'gm-page' },
        h('style', null, CSS),
        h('div', { className: 'gm-scroll' },
          h('div', { className: 'gm-content gm-content-workbench' },
            h('header', { className: 'gm-topbar' },
              h('div', { className: 'gm-brand' },
                h('span', { className: 'gm-logo gm-logo-sm' }, h(GitMosaicMark, { size: 20 })),
                h('h1', { className: 'gm-topbar-title' }, t('title')),
              ),
              h('div', { className: 'gm-topbar-controls' },
                h('label', { className: 'gm-select-wrap gm-topbar-select' },
                  h('span', { className: 'gm-field-label gm-sr-only' }, t('workspaceLabel')),
                  h('select', {
                    className: 'gm-select gm-topbar-select-input',
                    value: selectedWorkspaceId || '',
                    disabled: workspaceItems.length === 0,
                    'aria-label': t('workspaceLabel'),
                    onChange: (event) => handleWorkspaceChange(event.target.value),
                  }, workspaceItems.map((workspace) => h('option', {
                    key: workspace.workspaceId, value: workspace.workspaceId,
                  }, workspace.title))),
                ),
                h('div', { className: 'gm-filter-wrap gm-topbar-filter' },
                  h('svg', { className: 'gm-search-icon', width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
                    h('circle', { cx: 7, cy: 7, r: 4.4, stroke: 'currentColor', strokeWidth: 1.5 }),
                    h('path', { d: 'M 10.4 10.4 L 14 14', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
                  ),
                  h('input', {
                    className: 'gm-filter-input', type: 'search', value: filter,
                    disabled: !currentScan,
                    placeholder: t('filterPlaceholder'), 'aria-label': t('filterLabel'),
                    onChange: (event) => setFilter(event.target.value),
                  }),
                  filter !== ''
                    ? h('button', { type: 'button', className: 'gm-filter-clear', 'aria-label': t('clearFilter'), title: t('clearFilter'), onClick: () => setFilter('') }, '×')
                    : null,
                ),
                h('button', {
                  type: 'button', className: 'gm-btn gm-btn-sm gm-btn-refresh',
                  disabled: !selectedWorkspaceId || scanLoading,
                  onClick: handleRefresh,
                  title: activeWorkspace ? activeWorkspace.title : t('refresh'),
                }, h(RefreshGlyph, { spinning: scanLoading }), scanLoading ? t('refreshing') : t('refresh')),
                h('div', { className: 'gm-topbar-nav' },
                  h('span', { className: 'gm-summary' },
                    currentScan
                      ? query
                        ? t('filteredSummary', { shown: visibleRepos.length, total: repositories.length })
                        : t('repoSummary', { repos: repositories.length, changed: changedCount })
                      : '',
                  ),
                  h('button', {
                    type: 'button', className: 'gm-btn gm-btn-sm', disabled: visibleRepos.length === 0,
                    onClick: () => setExpanded(new Set(visibleRepos.map((repo) => repo.id))),
                  }, t('expandAll')),
                  h('button', {
                    type: 'button', className: 'gm-btn gm-btn-sm', disabled: visibleRepos.length === 0,
                    onClick: () => setExpanded(new Set()),
                  }, t('collapseAll')),
                ),
              ),
            ),
            notice
              ? h('div', { className: 'gm-banner gm-banner-' + notice.kind, role: notice.kind === 'error' ? 'alert' : 'status' },
                h('span', { className: 'gm-info-dot', 'aria-hidden': 'true' }, notice.kind === 'success' ? '✓' : notice.kind === 'error' ? '!' : 'i'),
                h('span', { className: 'gm-banner-text' }, notice.text),
                h('button', {
                  type: 'button', className: 'gm-banner-dismiss', 'aria-label': t('dismiss'), title: t('dismiss'),
                  onClick: () => setNotice(null),
                }, '×'),
              )
              : null,
            scanError
              ? h('div', { className: 'gm-banner gm-banner-error', role: 'alert' },
                h('span', { className: 'gm-info-dot', 'aria-hidden': 'true' }, '!'),
                h('span', { className: 'gm-banner-text' }, errorText(t, scanError)),
                h('button', { type: 'button', className: 'gm-btn gm-btn-sm', onClick: handleRefresh }, t('retry')),
              )
              : null,
            mainContent,
          ),
        ),
      )
    }

    const CSS = `
.gm-page {
  --gm-mono: var(--ds-font-family-code, 'SF Mono', Menlo, Consolas, monospace);
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 1.5;
}
.gm-page *, .gm-page *::before, .gm-page *::after { box-sizing: border-box; }
.gm-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
  --dsh-scrollbar-width: 9px;
  --dsh-scrollbar-thumb-border: 2px;
}
.gm-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: calc(1120px + 2 * clamp(20px, 4vw, 40px));
  min-height: 100%;
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 36px) 40px;
}
.gm-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
}
.gm-select-wrap { display: flex; flex-direction: column; gap: 3px; min-width: 0; max-width: min(440px, 72vw); }
.gm-field-label { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.25; }
.gm-select {
  width: 100%;
  min-width: 190px;
  max-width: 100%;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
  text-overflow: ellipsis;
  cursor: pointer;
}
.gm-select:focus-visible, .gm-btn:focus-visible, .gm-tab:focus-visible, .gm-repo-head:focus-visible, .gm-file-main:focus-visible, .gm-commit-row:focus-visible, .gm-commit-file:focus-visible, .gm-banner-dismiss:focus-visible, .gm-filter-clear:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.gm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
}
.gm-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-2));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, var(--dsw-alias-border-l2));
}
.gm-btn:disabled { opacity: 0.45; cursor: default; }
.gm-btn-sm { height: 26px; padding: 0 9px; border-radius: 7px; font-size: 11.5px; }
.gm-btn-primary {
  border-color: transparent;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
  font-weight: 500;
}
.gm-btn-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 88%, var(--dsw-alias-label-primary));
  border-color: transparent;
}
.gm-btn-refresh { flex: none; }
.gm-refresh-glyph { flex: none; }
.gm-spin { animation: gm-spin 0.9s linear infinite; }
.gm-loading-dot {
  display: block;
  width: 18px;
  height: 18px;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: gm-spin 0.9s linear infinite;
}
@keyframes gm-spin { to { transform: rotate(360deg); } }

.gm-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  font-size: 12.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.gm-banner-success {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-1));
}
.gm-banner-error {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.gm-banner-warning {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 35%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, var(--dsw-alias-bg-layer-1));
}
.gm-banner-text { flex: 1; min-width: 0; }
.gm-info-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 14%, transparent);
  color: inherit;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.gm-banner-error .gm-info-dot, .gm-repo-error .gm-info-dot { color: inherit; }
.gm-banner-error .gm-info-dot, .gm-repo-error .gm-info-dot { color: var(--dsw-alias-state-error-primary); }
.gm-banner-success .gm-info-dot { color: var(--dsw-alias-state-success-primary); }
.gm-banner-warning .gm-info-dot { color: var(--dsw-alias-state-warn-primary); }
.gm-banner-dismiss, .gm-filter-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}
.gm-banner-dismiss:hover, .gm-filter-clear:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }

.gm-filter-wrap { position: relative; display: flex; align-items: center; flex: 1 1 250px; min-width: 0; max-width: 460px; }
.gm-search-icon { position: absolute; left: 9px; color: var(--dsw-alias-label-secondary); pointer-events: none; }
.gm-filter-input {
  width: 100%;
  height: 32px;
  padding: 0 30px 0 30px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.gm-filter-input::placeholder, .gm-textarea::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.85; }
.gm-filter-input::-webkit-search-cancel-button { display: none; }
.gm-filter-input:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.gm-filter-clear { position: absolute; right: 4px; }
.gm-summary { margin-right: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }

.gm-repo-list { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.gm-repo-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
}
.gm-repo-expanded { border-color: var(--dsw-alias-border-l2); }
.gm-repo-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  width: 100%;
  min-height: 44px;
  padding: 9px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.gm-repo-head:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-layer-1)); }
.gm-repo-expanded .gm-repo-head {
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 2.5%, var(--dsw-alias-bg-layer-1));
}
.gm-chevron { flex: none; color: var(--dsw-alias-label-secondary); transition: transform 0.14s ease; }
.gm-chevron-open { transform: rotate(90deg); }
.gm-repo-name {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gm-branch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.4;
}
.gm-branch svg { flex: none; }
.gm-branch-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-branch-upstream { color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; line-height: 1.5; white-space: nowrap; }
.gm-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1.45;
  white-space: nowrap;
}
.gm-chip-warn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 34%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-state-warn-primary);
}
.gm-chip-error {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-state-error-primary);
}
.gm-chip-head {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-brand-primary);
}
.gm-repo-error {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 7px;
  margin: 10px 0 0;
  padding: 8px 9px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1));
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.gm-repo-error > span:nth-child(2) { flex: 1 1 200px; min-width: 0; }
.gm-tabs {
  display: flex;
  gap: 2px;
  margin: 0 -12px;
  padding: 0 8px;
  overflow-x: auto;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.gm-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  margin-bottom: -1px;
  padding: 8px 10px 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.45;
  cursor: pointer;
  white-space: nowrap;
}
.gm-tab:hover { color: var(--dsw-alias-label-primary); }
.gm-tab-active { border-bottom-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); font-weight: 500; }
.gm-tab-count {
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1.5;
  font-weight: 400;
}
.gm-tab-active .gm-tab-count { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-brand-primary); }
.gm-empty-inline { padding: 6px 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.gm-file-group { margin-bottom: 7px; }
.gm-group-head { display: flex; align-items: center; gap: 6px; padding: 4px 2px 3px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 500; line-height: 1.45; }
.gm-group-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-secondary); }
.gm-group-dot-conflict { background: var(--dsw-alias-state-error-primary); }
.gm-group-dot-staged { background: var(--dsw-alias-state-success-primary); }
.gm-group-dot-unstaged { background: var(--dsw-alias-state-warn-primary); }
.gm-group-dot-untracked { background: var(--dsw-alias-state-idle-primary); }
.gm-group-count { padding: 0 5px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 400; line-height: 1.5; }
.gm-file-wrap { border-bottom: 1px solid var(--dsw-alias-border-l1); }
.gm-file-group .gm-file-wrap:last-child { border-bottom-color: transparent; }
.gm-file-row { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 2px 0; }
.gm-file-main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 5px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.gm-file-main:hover { background: var(--dsw-alias-bg-layer-2); }
.gm-file-main .gm-chevron { flex: none; opacity: 0.72; }
.gm-file-action { align-self: center; flex: none; }
.gm-file-selected { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); border-radius: 6px; }
.gm-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  padding: 1px 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsw-font-family, sans-serif);
  font-size: 10.5px;
  line-height: 1.35;
  white-space: nowrap;
}
.gm-status-added { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 9%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-state-success-primary); }
.gm-status-modified { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-state-warn-primary); }
.gm-status-deleted, .gm-status-conflict { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-state-error-primary); }
.gm-status-renamed, .gm-status-copied { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-brand-primary); }
.gm-status-untracked { color: var(--dsw-alias-label-secondary); }
.gm-file-path {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-family: var(--gm-mono);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.gm-file-old {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 35%;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--gm-mono);
  font-size: 11px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gm-diff-panel {
  min-width: 0;
  margin: 4px 0 8px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
}
.gm-diff-state { padding: 10px 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.gm-diff-message { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.gm-diff-message .gm-info-dot { color: var(--dsw-alias-label-secondary); margin-top: 1px; }
.gm-diff-caption { padding: 6px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
.gm-diff-scroll { max-height: 420px; overflow: auto; outline: none; }
.gm-diff-scroll:focus-visible { box-shadow: inset 0 0 0 2px var(--dsw-alias-brand-primary); }
.gm-diff { display: inline-block; min-width: 100%; padding: 4px 0; color: var(--dsw-alias-label-primary); font-family: var(--gm-mono); font-size: 11.5px; line-height: 1.55; }
.gm-diff-row { display: flex; align-items: stretch; min-height: 18px; white-space: pre; }
.gm-diff-ln { flex: none; width: 36px; padding-right: 6px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; text-align: right; user-select: none; opacity: 0.78; }
.gm-diff-sign { flex: none; width: 17px; color: var(--dsw-alias-label-secondary); text-align: center; user-select: none; }
.gm-diff-code { flex: 1 1 auto; padding-right: 12px; white-space: pre; }
.gm-diff-add { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }
.gm-diff-add .gm-diff-sign { color: var(--dsw-alias-state-success-primary); }
.gm-diff-del { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.gm-diff-del .gm-diff-sign { color: var(--dsw-alias-state-error-primary); }
.gm-diff-hunk .gm-diff-code { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); color: var(--dsw-alias-brand-primary); }
.gm-diff-meta .gm-diff-code { color: var(--dsw-alias-label-secondary); }
.gm-diff-note { margin: 0; padding: 6px 10px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }

.gm-commit { display: flex; flex-direction: column; gap: 6px; margin-top: 9px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
.gm-commit-label { color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 500; line-height: 1.4; }
.gm-textarea {
  width: 100%;
  min-height: 58px;
  padding: 7px 9px;
  resize: vertical;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.5;
  outline: none;
}
.gm-textarea:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.gm-textarea:disabled { opacity: 0.6; }
.gm-commit-hint { flex: 1 1 220px; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; overflow-wrap: anywhere; }

.gm-log, .gm-branches-pane { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.gm-subtoolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.gm-subtoolbar-title { color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 500; line-height: 1.5; }
.gm-pane-hint { padding: 12px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; text-align: center; }
.gm-pane-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1));
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.gm-log-note { margin: 0; padding: 6px 8px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 25%, var(--dsw-alias-border-l1)); border-radius: 7px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.gm-log-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; align-items: start; min-width: 0; }
.gm-log-list-wrap { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.gm-log-list { max-height: 520px; overflow-y: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.gm-commit-row {
  display: flex;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  min-width: 0;
  padding: 6px 8px 6px 4px;
  border: 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.gm-commit-row:last-child { border-bottom: 0; }
.gm-commit-row:hover { background: var(--dsw-alias-bg-layer-2); }
.gm-commit-selected { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.gm-graph { flex: none; display: block; overflow: visible; }
.gm-commit-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.gm-commit-refs { display: flex; align-items: center; flex-wrap: wrap; gap: 3px; }
.gm-ref {
  max-width: 100%;
  padding: 0 5px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gm-ref-head { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 9%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-state-success-primary); }
.gm-ref-local { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-brand-primary); }
.gm-ref-tag { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-state-warn-primary); }
.gm-commit-subject { color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.45; white-space: normal; overflow-wrap: anywhere; }
.gm-commit-meta { display: flex; flex-wrap: wrap; gap: 2px 8px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.45; }
.gm-mono { font-family: var(--gm-mono); font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }
.gm-commit-detail-wrap { min-width: 0; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.gm-detail-pane-title { margin: 0 0 8px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 500; line-height: 1.5; }
.gm-commit-detail { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.gm-detail-subject { margin: 0; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.gm-detail-note { margin: 0; padding: 6px 8px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 25%, var(--dsw-alias-border-l1)); border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.gm-detail-meta { display: flex; flex-direction: column; gap: 2px; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.gm-commit-message {
  max-height: 180px;
  margin: 0;
  padding: 7px 8px;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-family: var(--gm-mono);
  font-size: 11.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.gm-detail-heading { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 500; line-height: 1.5; }
.gm-commit-files { display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow: auto; }
.gm-commit-file {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.gm-commit-file:hover { background: var(--dsw-alias-bg-layer-2); }
.gm-commit-file.gm-file-selected { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); }
.gm-commit-file .gm-file-path { font-size: 11.5px; }
.gm-branches { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.gm-branches-note { margin: 0; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.gm-branch-section { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.gm-branch-list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.gm-branch-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; min-width: 0; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.5; }
.gm-branch-row-name { min-width: 0; color: var(--dsw-alias-label-primary); font-family: var(--gm-mono); font-size: 11.5px; overflow-wrap: anywhere; }
.gm-branch-row-upstream { color: var(--dsw-alias-label-secondary); font-size: 11px; overflow-wrap: anywhere; }
.gm-branch-row-oid { flex: none; margin-left: auto; color: var(--dsw-alias-label-secondary); }
.gm-upstream-gap { color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.gm-muted { color: var(--dsw-alias-label-secondary); font-size: 11px; opacity: 0.85; }

.gm-empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px 20px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.6;
  text-align: center;
}
.gm-empty-card p { margin: 0; }
.gm-empty-hint { max-width: 560px; font-size: 11.5px; opacity: 0.9; }

@media (min-width: 1020px) {
  .gm-log-layout { grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr); }
}
@media (max-width: 720px) {
  .gm-content { gap: 10px; padding-inline: 14px; }
  .gm-select-wrap { flex: 1 1 210px; max-width: none; }
  .gm-select { min-width: 0; }
  .gm-filter-wrap { flex-basis: 100%; max-width: none; }
  .gm-summary { flex-basis: 100%; margin-right: 0; }
  .gm-repo-head { padding: 9px 10px; gap: 5px 7px; }
  .gm-tabs { margin-inline: -10px; }
  .gm-file-main { flex-wrap: wrap; }
  .gm-file-old { max-width: 100%; flex-basis: 100%; padding-left: 2px; white-space: normal; overflow-wrap: anywhere; }
  .gm-file-row { gap: 4px; }
  .gm-file-action { margin-right: 0; }
  .gm-log-list { max-height: 360px; }
  .gm-commit-detail-wrap { padding: 9px; }
  .gm-diff { font-size: 11px; }
  .gm-diff-ln { width: 30px; padding-right: 4px; }
  .gm-diff-code { padding-right: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .gm-spin, .gm-loading-dot { animation: none; }
  .gm-chevron, .gm-btn { transition: none; }
}

/* Flat dual-pane workbench */
.gm-content-workbench {
  --gm-top-clear: var(--dsh-frame-top-clearance, 0px);
  max-width: 1460px;
  gap: 0;
  padding: 0 clamp(12px, 2.2vw, 26px) 16px;
}
.gm-topbar {
  position: sticky;
  top: 0;
  z-index: 7;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 9px;
  min-height: 45px;
  padding: calc(8px + var(--gm-top-clear)) 1px 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.gm-brand { display: flex; align-items: center; gap: 6px; flex: none; }
.gm-logo-sm { width: 24px; height: 24px; border-radius: 6px; }
.gm-topbar-title { margin: 0; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 1.35; white-space: nowrap; }
.gm-topbar-controls { display: flex; align-items: center; flex: 1 1 520px; flex-wrap: wrap; gap: 5px 6px; min-width: 0; }
.gm-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.gm-topbar-select { position: relative; flex: 0 1 210px; min-width: 130px; max-width: 250px; }
.gm-topbar-select-input { width: 100%; height: 28px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font-size: 11.5px; }
.gm-topbar-filter { flex: 1 1 170px; max-width: 320px; min-width: 130px; }
.gm-topbar-filter .gm-filter-input { height: 28px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font-size: 11.5px; }
.gm-topbar .gm-btn-refresh { flex: none; height: 28px; padding: 0 9px; border-radius: 6px; font-size: 11px; }
.gm-topbar-nav { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; margin-left: auto; min-width: 0; }
.gm-topbar-nav .gm-btn { height: 26px; padding: 0 6px; border-color: transparent; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.gm-topbar-nav .gm-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.gm-topbar .gm-summary { margin: 0 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.4; white-space: nowrap; opacity: 0.85; }

.gm-workbench { display: flex; flex-direction: column; gap: 0; min-width: 0; }
.gm-pane-left { display: flex; flex-direction: column; gap: 0; min-width: 0; }
.gm-nav-list { gap: 0; }
.gm-nav-repo, .gm-repo-card {
  border: 0;
  border-radius: 0;
  background: transparent;
  overflow: visible;
}
.gm-nav-repo { border-bottom: 1px solid var(--dsw-alias-border-l1); }
.gm-nav-repo:last-child { border-bottom-color: transparent; }
.gm-nav-repo.gm-repo-expanded { border-color: var(--dsw-alias-border-l1); }
.gm-nav-repo .gm-repo-head, .gm-nav-head {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  width: 100%;
  min-height: 34px;
  padding: 4px 4px 4px 2px;
  gap: 5px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.gm-nav-repo .gm-repo-head:hover, .gm-nav-repo.gm-repo-expanded .gm-repo-head { background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.gm-nav-active .gm-nav-head { box-shadow: none; }
.gm-nav-active .gm-nav-head::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 8px;
  bottom: 8px;
  width: 2px;
  border-radius: 2px;
  background: var(--dsw-alias-brand-primary);
}
.gm-nav-chevron-hit { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 16px; height: 22px; }
.gm-nav-head .gm-chevron { width: 13px; height: 13px; opacity: 0.7; }
.gm-nav-head .gm-repo-name { flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 600; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.gm-nav-head .gm-branch { display: inline-flex; align-items: center; flex: 0 1 auto; min-width: 0; gap: 3px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.4; }
.gm-nav-head .gm-branch svg { width: 11px; height: 11px; opacity: 0.7; }
.gm-nav-head .gm-branch-name { max-width: 88px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-nav-head .gm-branch-upstream { display: none; }
.gm-nav-head .gm-chip { padding: 0 5px; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.gm-nav-meta { display: inline-flex; align-items: center; flex-wrap: nowrap; gap: 4px; margin-left: auto; min-width: 0; overflow: hidden; }
.gm-nav-total, .gm-nav-clean { min-width: 0; overflow: hidden; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.gm-nav-chip { display: inline-flex; align-items: center; flex: none; gap: 3px; padding: 0 4px; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 9.5px; line-height: 1.55; white-space: nowrap; }
.gm-nav-chip-conflict { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.gm-nav-chip-selected { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.gm-nav-chip svg { width: 11px; height: 11px; flex: none; }

.gm-nav-body { display: flex; flex-direction: column; gap: 0; min-width: 0; padding: 0 4px 7px 2px; }
.gm-nav-body .gm-repo-error { margin: 3px 0 5px; padding: 6px 7px; border-radius: 6px; font-size: 11px; }
.gm-nav-body .gm-empty-inline { padding: 5px 6px 3px; font-size: 11px; }
.gm-nav-body .gm-file-group { margin: 0 0 4px; }
.gm-nav-body .gm-file-group:last-child { margin-bottom: 0; }
.gm-nav-body .gm-group-head { display: flex; align-items: center; gap: 5px; padding: 5px 4px 2px; color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 500; line-height: 1.4; }
.gm-nav-body .gm-group-title { min-width: 0; overflow-wrap: anywhere; }
.gm-nav-body .gm-group-count { margin-left: auto; padding: 0 2px; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 400; line-height: 1.45; opacity: 0.78; }
.gm-nav-body .gm-group-dot { width: 5px; height: 5px; opacity: 0.75; }
.gm-check { width: 13px; height: 13px; margin: 0; flex: none; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; vertical-align: middle; }
.gm-check:disabled { cursor: not-allowed; opacity: 0.45; }
.gm-check:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.gm-nav-file {
  position: relative;
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  margin: 0 0 0 9px;
  padding: 0 2px 0 7px;
  border: 0;
  border-radius: 4px;
  background: transparent;
}
.gm-file-wrap { border-bottom: 0; }
.gm-nav-file:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.gm-nav-file.gm-file-checked { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); box-shadow: none; }
.gm-nav-file.gm-file-selected { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); box-shadow: none; }
.gm-nav-file.gm-file-selected::before {
  content: '';
  position: absolute;
  left: 1px;
  top: 5px;
  bottom: 5px;
  width: 2px;
  border-radius: 2px;
  background: var(--dsw-alias-brand-primary);
}
.gm-nav-file .gm-file-main { display: flex; align-items: center; flex: 1 1 auto; gap: 5px; min-width: 0; min-height: 26px; padding: 2px 2px; border: 0; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; }
.gm-nav-file .gm-file-main:hover { background: transparent; }
.gm-nav-file .gm-file-name { flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; color: var(--dsw-alias-label-primary); font-family: var(--gm-mono); font-size: 11.5px; font-weight: 400; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
.gm-nav-file .gm-file-dir { flex: 1 1 0; min-width: 0; overflow: hidden; color: var(--dsw-alias-label-secondary); font-family: var(--gm-mono); font-size: 10px; line-height: 1.45; opacity: 0.58; text-overflow: ellipsis; white-space: nowrap; }
.gm-nav-file .gm-file-old { display: none; }
.gm-nav-file .gm-status { flex: none; padding: 0; border: 0; border-radius: 0; background: transparent; font-size: 9px; line-height: 1.4; letter-spacing: 0.01em; opacity: 0.88; }
.gm-nav-file .gm-file-action { flex: none; height: 22px; padding: 0 5px; border: 1px solid transparent; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 9.5px; opacity: 0.72; }
.gm-nav-file .gm-file-action:hover { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); opacity: 1; }
.gm-nav-file.gm-file-checked .gm-file-name { color: var(--dsw-alias-label-primary); }

.gm-detail-pane {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
  padding: 0 0 0 18px;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.gm-detail-head {
  position: sticky;
  top: calc(45px + var(--gm-top-clear));
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  padding: 6px 2px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.gm-detail-title { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 6px; min-width: 0; }
.gm-detail-eyebrow { color: var(--dsw-alias-label-secondary); font-size: 9px; font-weight: 500; letter-spacing: 0.02em; line-height: 1.4; opacity: 0.8; }
.gm-detail-repo-name { min-width: 0; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.gm-detail-head .gm-branch { display: inline-flex; align-items: center; gap: 3px; min-width: 0; max-width: 100%; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.4; }
.gm-detail-head .gm-branch svg { width: 11px; height: 11px; opacity: 0.7; }
.gm-detail-head .gm-branch-upstream { color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.4; opacity: 0.78; }
.gm-detail-tabs { display: flex; align-items: center; gap: 12px; margin: 0 0 -1px auto; padding: 0; border: 0; overflow: visible; }
.gm-detail-tabs .gm-tab { display: inline-flex; align-items: center; gap: 4px; flex: none; margin: 0; padding: 6px 0 5px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; line-height: 1.4; cursor: pointer; white-space: nowrap; }
.gm-detail-tabs .gm-tab:hover { color: var(--dsw-alias-label-primary); }
.gm-detail-tabs .gm-tab-active { border-bottom-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); font-weight: 500; }
.gm-detail-tabs .gm-tab-count { padding: 0 3px; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 9.5px; line-height: 1.5; font-weight: 400; opacity: 0.8; }
.gm-detail-tabs .gm-tab-active .gm-tab-count { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color: var(--dsw-alias-brand-primary); opacity: 1; }
.gm-detail-body { display: flex; flex-direction: column; min-width: 0; padding-top: 6px; }
.gm-detail-error { margin: 4px 0; }
.gm-change-detail { display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: calc(100vh - 100px - var(--gm-top-clear)); }
.gm-diff-area { display: flex; flex-direction: column; flex: 1 1 auto; gap: 4px; min-width: 0; min-height: 170px; }
.gm-diff-current-head { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 6px; min-width: 0; padding: 4px 2px 3px; }
.gm-detail-section-label { color: var(--dsw-alias-label-secondary); font-size: 9px; font-weight: 600; letter-spacing: 0.02em; line-height: 1.45; opacity: 0.72; }
.gm-diff-current-path { min-width: 0; color: var(--dsw-alias-label-primary); font-family: var(--gm-mono); font-size: 11.5px; font-weight: 500; line-height: 1.5; overflow-wrap: anywhere; }
.gm-detail-head .gm-file-old { border: 0; padding: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.gm-source-chip { margin-left: auto; padding: 1px 6px; border: 0; border-radius: 4px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); color: var(--dsw-alias-label-secondary); font-size: 9.5px; line-height: 1.5; white-space: nowrap; }
.gm-detail-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1 1 auto; gap: 5px; min-height: 150px; padding: 16px; border: 0; border-radius: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.55; text-align: center; }
.gm-detail-placeholder p { margin: 0; }
.gm-diff-area .gm-diff-panel { overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); }
.gm-diff-area .gm-diff-scroll { max-height: min(52vh, 560px); overflow-x: hidden; overflow-y: auto; outline: none; }
.gm-diff-area .gm-diff-state, .gm-diff-area .gm-diff-message { border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); }
.gm-diff-caption { padding: 6px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.45; }
.gm-diff-notes { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.gm-diff-note-line { margin: 0; overflow-wrap: anywhere; }
.gm-diff { display: block; width: 100%; min-width: 0; padding: 5px 0; color: var(--dsw-alias-label-primary); font-family: var(--gm-mono); font-size: 11.5px; line-height: 1.6; tab-size: 2; }
.gm-diff-row { display: grid; grid-template-columns: 38px 38px 20px minmax(0, 1fr); align-items: stretch; min-height: 20px; white-space: normal; }
.gm-diff-ln { display: block; padding: 0 6px 0 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; line-height: 1.68; text-align: right; user-select: none; opacity: 0.64; }
.gm-diff-sign { display: block; padding: 0 4px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.68; text-align: center; user-select: none; white-space: pre; }
.gm-diff-code { display: block; min-width: 0; padding-right: 14px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.gm-diff-add { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent); }
.gm-diff-add .gm-diff-sign { color: var(--dsw-alias-state-success-primary); }
.gm-diff-del { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); }
.gm-diff-del .gm-diff-sign { color: var(--dsw-alias-state-error-primary); }
.gm-diff-combined { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent); }
.gm-diff-combined .gm-diff-sign { color: var(--dsw-alias-state-warn-primary); }
.gm-diff-hunk { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent); }
.gm-diff-hunk .gm-diff-ln, .gm-diff-hunk .gm-diff-sign, .gm-diff-note .gm-diff-ln, .gm-diff-note .gm-diff-sign { display: none; }
.gm-diff-hunk .gm-diff-code, .gm-diff-note .gm-diff-code { grid-column: 1 / -1; padding: 2px 10px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
.gm-diff-meta .gm-diff-code { color: var(--dsw-alias-label-secondary); }

.gm-composer {
  position: sticky;
  bottom: 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 0;
  padding: 9px 0 4px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.gm-compose-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 5px 10px; }
.gm-compose-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.gm-commit-label { color: var(--dsw-alias-label-primary); font-size: 11px; font-weight: 600; letter-spacing: 0.01em; line-height: 1.4; }
.gm-selected-pill { padding: 1px 6px; border-radius: 4px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-brand-primary); font-size: 10px; line-height: 1.45; white-space: nowrap; }
.gm-generate-cluster { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px 8px; min-width: 0; margin-left: auto; }
.gm-generate-model { max-width: 100%; overflow: hidden; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; opacity: 0.86; }
.gm-generate-model-off { color: var(--dsw-alias-state-warn-primary); }
.gm-generate-btn { display: inline-flex; align-items: center; gap: 4px; flex: none; height: 26px; padding: 0 8px; border-radius: 5px; font-size: 10.5px; }
.gm-generate-note { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.45; opacity: 0.8; overflow-wrap: anywhere; }
.gm-compose-textarea { min-height: 52px; max-height: 120px; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.5; }
.gm-generate-status { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.45; overflow-wrap: anywhere; }
.gm-generate-feedback { display: flex; flex-direction: column; gap: 2px; }
.gm-generate-error { color: var(--dsw-alias-state-error-primary); }
.gm-generate-error .gm-generate-status { color: inherit; }
.gm-generate-diagnostic { margin: 0; color: var(--dsw-alias-label-secondary); font-family: var(--gm-mono); font-size: 9.5px; line-height: 1.5; overflow-wrap: anywhere; opacity: 0.86; }
.gm-compose-actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 8px; }
.gm-compose-secondary { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-width: 0; }
.gm-compose-actions .gm-btn { height: 28px; padding: 0 9px; border-radius: 5px; font-size: 10.5px; }
.gm-compose-actions .gm-commit-btn { padding: 0 14px; }
.gm-commit-hint { flex: 1 1 100%; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.4; overflow-wrap: anywhere; opacity: 0.78; }
.gm-detail-pane .gm-log-list { max-height: 440px; }
.gm-detail-pane .gm-log, .gm-detail-pane .gm-branches-pane { padding-top: 4px; }
.gm-empty-solo { min-height: 180px; }

@media (min-width: 1040px) {
  .gm-workbench { display: grid; grid-template-columns: minmax(270px, 315px) minmax(0, 1fr); align-items: start; gap: 0; }
  .gm-pane-left { position: sticky; top: calc(45px + var(--gm-top-clear)); max-height: calc(100vh - 57px - var(--gm-top-clear)); overflow: auto; padding: 7px 12px 16px 0; border-right: 1px solid var(--dsw-alias-border-l1); scrollbar-gutter: stable; }
  .gm-detail-pane { min-height: calc(100vh - 60px - var(--gm-top-clear)); }
}
@media (max-width: 1039px) {
  .gm-topbar { position: static; }
  .gm-pane-left { position: static; max-height: none; overflow: visible; padding: 4px 0 6px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
  .gm-detail-pane { padding: 10px 0 0; min-height: 0; }
  .gm-detail-head { top: 0; }
  .gm-change-detail { min-height: 0; }
  .gm-diff-area .gm-diff-scroll { max-height: 420px; }
}
@media (max-width: 720px) {
  .gm-content-workbench { padding-inline: 12px; }
  .gm-topbar { padding-top: calc(10px + var(--dsh-frame-top-clearance, 0px)); }
  .gm-topbar-controls { flex-basis: 100%; }
  .gm-topbar-select { flex: 1 1 100%; max-width: none; }
  .gm-topbar-filter { flex: 1 1 150px; max-width: none; }
  .gm-topbar-nav { width: 100%; margin-left: 0; justify-content: flex-start; }
  .gm-topbar .gm-summary { flex-basis: 100%; margin: 0; }
  .gm-pane-left { padding: 0 0 6px; }
  .gm-nav-head { flex-wrap: nowrap; }
  .gm-nav-file .gm-file-main { flex-wrap: nowrap; }
  .gm-source-chip { margin-left: 0; white-space: normal; }
  .gm-detail-pane { padding: 8px 0 0; }
  .gm-diff-area .gm-diff-scroll { max-height: 360px; }
  .gm-diff-row { grid-template-columns: 32px 32px 18px minmax(0, 1fr); }
  .gm-diff { font-size: 11px; }
  .gm-diff-code { padding-right: 8px; }
  .gm-compose-actions { align-items: stretch; }
  .gm-compose-secondary { flex: 1 1 100%; }
  .gm-compose-actions .gm-commit-btn { flex: 1 1 100%; height: 30px; }
  .gm-generate-btn { height: 28px; }
  .gm-generate-cluster { justify-content: flex-start; margin-left: 0; }
}
`

    function GitMosaicIcon({ size = 18 }) {
      return h('span', { className: 'gm-sidebar-icon', 'aria-hidden': 'true' }, h(GitMosaicMark, { size }))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'git-mosaic: dictionaries')
        const t = ctx.locale.bind(NS)
        const getLanguage = () => {
          try {
            return ctx.locale.getSnapshot?.().active === 'zh' ? 'zh' : 'en'
          } catch {
            return 'en'
          }
        }
        const MainWithLanguage = (props) => h(MainPage, Object.assign({}, props, { getLanguage }))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, MainWithLanguage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          locale: NS,
          label: () => t('panel'),
        }, GitMosaicIcon))
      },
      meta: () => ({ stylesheets: {} }),
      __test: Object.freeze({ parsePatch, buildPatchRows }),
    }
  },
})
