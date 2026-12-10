/**
 * Host half of dsh-workspace-hide.
 *
 * 隐藏发生在浏览器侧：官方 UI 从客户端 `workspaces.list` 这一条快照源取工作区。
 * Host 端不注册任何服务、工具、提示词，也不改写工作区注册表或会话日志，所以这里
 * 是一个显式的空实现——它存在只是为了让 bundle 有合法的 Host 入口。
 */
export function apply() {}
