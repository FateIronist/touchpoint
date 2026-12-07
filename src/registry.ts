/**
 * 存在感知：id -> Role。
 * register / unregister 是本地调用，返回 Promise<void>；重复注册视为注册成功（覆盖），
 * 注销不存在的 id 静默返回。注册钩子在写入后 await 完成再返回；
 * 销毁钩子在移除后 await 完成再返回。注册表本身不订阅、不推送。
 */
import { requireRoleId, type Role } from './role.ts'

export type RoleHook = (role: Role) => Promise<void>

export class RoleRegistry {
  private readonly roles = new Map<string, Role>()
  onRegister?: RoleHook
  onDispose?: RoleHook

  async register(role: Role): Promise<void> {
    const id = requireRoleId(role)
    this.roles.set(id, role)
    await this.onRegister?.(role)
  }

  async unregister(id: string): Promise<void> {
    const role = this.roles.get(id)
    if (role === undefined) return
    this.roles.delete(id)
    await this.onDispose?.(role)
  }

  get(id: string): Role | undefined {
    return this.roles.get(id)
  }

  list(): Role[] {
    return [...this.roles.values()]
  }
}
