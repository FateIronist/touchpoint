/**
 * 角色：身份 + 元信息 + 代理链 + 状态 + 能力树。
 * 消息里只带 identity / meta / state / proxy，其余字段属于本地角色实例。
 * 所有本地能力树默认存在 capacity.list 与 capacity.perceive.online / offline。
 */
import { randomUUID } from 'node:crypto'
import type { JsonObject, JsonValue, Meta, RoleIdentity, RoleState } from './protocol.ts'
import { TouchpointError } from './protocol.ts'
import { CapacityTree, addCapacityList, addPerceiveNodes, addRoleInfo } from './capacity.ts'
import type { CapacityContext } from './capacity.ts'

/** 消息中的角色信息：只含 identity / meta / state / proxy。 */
export interface RoleInfo {
  identity: RoleIdentity
  meta?: Meta
  state?: RoleState
  proxy?: RoleInfo
}

export interface RoleInit {
  identity: RoleIdentity
  meta?: Meta
  proxy?: Role
  state?: RoleState
}

export class Role {
  readonly identity: RoleIdentity
  readonly meta: Meta
  /** 被代理方在注册进代理时填充（Client 持有 Agent / Server 注册 Endpoint）；代理方自身为空。 */
  proxy?: Role
  state: RoleState
  readonly capacityTree: CapacityTree

  constructor(init: RoleInit, withDefaults = true) {
    this.identity = init.identity
    const meta: Meta = { ...init.meta }
    // 本地角色创建时 id 缺省自动生成；创建时传入 meta.id 则覆盖。
    // fromInfo 还原消息角色时 withDefaults=false，不生成 id。
    if (withDefaults && meta.id === undefined) meta.id = randomUUID()
    this.meta = meta
    this.proxy = init.proxy
    this.state = init.state ?? 'online'
    this.capacityTree = new CapacityTree()
    if (withDefaults) {
      addCapacityList(this.capacityTree)
      addPerceiveNodes(this.capacityTree)
      addRoleInfo(this.capacityTree, () => this.meta.description ?? '')
    }
  }

  /** 消息里用的角色：每次新建，只带 identity / meta / state / proxy，不建能力树。 */
  static fromInfo(info: RoleInfo): Role {
    return new Role(
      {
        identity: info.identity,
        meta: info.meta,
        state: info.state,
        proxy: info.proxy === undefined ? undefined : Role.fromInfo(info.proxy),
      },
      false,
    )
  }

  /** 序列化用：只导出 identity / meta / state / proxy。 */
  toInfo(): RoleInfo {
    const info: RoleInfo = {
      identity: this.identity,
      meta: { ...this.meta },
      state: this.state,
    }
    if (this.proxy !== undefined) info.proxy = this.proxy.toInfo()
    return info
  }

  toJSON(): RoleInfo {
    return this.toInfo()
  }

  online(): void {
    this.state = 'online'
  }

  offline(): void {
    this.state = 'offline'
  }

  async call(capacityName: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue> {
    const withRole: CapacityContext = {
      ...context,
      role: context?.role ?? this,
      reply: context?.reply ?? {},
    }
    return await this.capacityTree.call(capacityName, input, withRole)
  }
}

/** 角色条目：上下线通知与存在查询的标准输出。 */
export function roleEntry(role: Role): JsonObject {
  const meta: JsonObject = {}
  if (role.meta.id !== undefined) meta.id = role.meta.id
  if (role.meta.name !== undefined) meta.name = role.meta.name
  if (role.meta.description !== undefined) meta.description = role.meta.description
  if (role.meta.ip !== undefined) meta.ip = role.meta.ip
  if (role.meta.extra !== undefined) meta.extra = { ...role.meta.extra }

  const entry: JsonObject = {
    identity: role.identity,
    meta,
    state: role.state,
  }
  if (role.proxy !== undefined) entry.proxy = roleEntry(role.proxy)
  return entry
}

/** 角色必须有 meta.id 才能进入注册表、参与路由。 */
export function requireRoleId(role: Role): string {
  const id = role.meta.id
  if (id === undefined || id.length === 0) {
    throw new TouchpointError('invalid_input', `${role.identity} role requires meta.id`)
  }
  return id
}
