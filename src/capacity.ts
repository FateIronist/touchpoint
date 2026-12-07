/**
 * 能力树：名字按点分路径组织，每个前缀都是一个节点，根为 capacity。
 * ACTIVE 对外可调用；PASSIVE 对外不可调用、由发送方本地生成；FAMILY 只做分组。
 */
import type { JsonObject, JsonValue, Message, Option } from './protocol.ts'
import { TouchpointError, isJsonObject } from './protocol.ts'
import type { Role } from './role.ts'

export type CapabilityType = 'FAMILY' | 'ACTIVE' | 'PASSIVE'

/** 能力调用上下文：调用方提供 message / reply / role，节点 call 时补 capacity。 */
export interface CapacityContext {
  capacity?: CapacityNode
  message?: Readonly<Message>
  reply: Option
  /** 被调用能力所属的 Role；Role.call / dispatchTo 填入，供回调识别自身。 */
  role?: Role
}

/** 能力回调：实现方必须返回 Promise。 */
export type CapacityFn = (input: JsonValue | undefined, context: CapacityContext) => Promise<JsonValue>

export interface CapacityNodeInit {
  name: string
  type: CapabilityType
  description?: string
  input?: JsonObject
  output?: JsonObject
  call?: CapacityFn
}

export class CapacityNode {
  readonly name: string
  readonly type: CapabilityType
  readonly description: string
  readonly input?: JsonObject
  readonly output?: JsonObject
  parent?: CapacityNode
  readonly children: CapacityNode[] = []
  private readonly handler?: CapacityFn

  constructor(init: CapacityNodeInit) {
    this.name = init.name
    this.type = init.type
    this.description = init.description ?? ''
    this.input = init.input
    this.output = init.output
    this.handler = init.call
  }

  async call(input?: JsonValue, context?: CapacityContext): Promise<JsonValue> {
    if (this.type === 'FAMILY') {
      throw new TouchpointError('unsupported', `capacity ${this.name} is a family, not callable`)
    }
    if (this.handler === undefined) {
      throw new TouchpointError('unsupported', `capacity ${this.name} has no callable handler`)
    }
    const final: CapacityContext = {
      ...context,
      capacity: this,
      reply: context?.reply ?? {},
    }
    return await this.handler(input, final)
  }

  toJson(): JsonObject {
    const json: JsonObject = {
      name: this.name,
      description: this.description,
      type: this.type,
    }
    if (this.input !== undefined) json.input = this.input
    if (this.output !== undefined) json.output = this.output
    return json
  }
}

export class CapacityTree {
  readonly root: CapacityNode
  private readonly index = new Map<string, CapacityNode>()

  constructor() {
    this.root = new CapacityNode({ name: 'capacity', type: 'FAMILY', description: '能力树根节点' })
    this.index.set(this.root.name, this.root)
  }

  /**
   * 加节点：按 name 自动构建沿路缺失的 FAMILY 中间节点，直到叶子。
   * 同名节点：同类型则静默覆盖（子节点迁移到新节点），不同类型拒绝。
   */
  add(node: CapacityNode): void {
    const existing = this.index.get(node.name)
    if (existing !== undefined) {
      if (existing.type !== node.type) {
        throw new TouchpointError(
          'denied',
          `capacity ${node.name} already exists with type ${existing.type}`,
        )
      }
      const parent = existing.parent
      if (parent !== undefined) {
        const slot = parent.children.indexOf(existing)
        if (slot >= 0) parent.children[slot] = node
        node.parent = parent
      }
      for (const child of existing.children) child.parent = node
      node.children.push(...existing.children)
      existing.children.length = 0
      this.index.set(node.name, node)
      return
    }
    const parent = this.ensureParent(node.name)
    node.parent = parent
    parent.children.push(node)
    this.index.set(node.name, node)
  }

  /** 沿点分路径补建缺失的 FAMILY 节点（不存在则创建），返回直接父节点。 */
  private ensureParent(name: string): CapacityNode {
    const lastDot = name.lastIndexOf('.')
    const parentName = lastDot > 0 ? name.slice(0, lastDot) : 'capacity'
    const existing = this.index.get(parentName)
    if (existing !== undefined) return existing
    const parent = new CapacityNode({ name: parentName, type: 'FAMILY' })
    const grandParent = this.ensureParent(parentName)
    parent.parent = grandParent
    grandParent.children.push(parent)
    this.index.set(parentName, parent)
    return parent
  }

  resolve(name: string): CapacityNode | undefined {
    return this.index.get(name)
  }

  async call(name: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue> {
    const node = this.resolve(name)
    if (node === undefined) {
      throw new TouchpointError('capacity_not_found', `capacity ${name} not found`)
    }
    return await node.call(input, context)
  }

  /** name 为起始节点全路径（默认根），depth=1 只返回起始节点本身。 */
  list(name = 'capacity', depth = 1): CapacityNode[] {
    const start = this.resolve(name)
    if (start === undefined) return []
    const result: CapacityNode[] = []
    const walk = (node: CapacityNode, remaining: number): void => {
      result.push(node)
      if (remaining <= 1) return
      for (const child of node.children) walk(child, remaining - 1)
    }
    walk(start, Math.max(1, Math.floor(depth)))
    return result
  }
}

export const CAPACITY_LIST_INPUT: JsonObject = {
  type: 'object',
  properties: {
    name: { type: 'string', default: 'capacity', description: '起始节点全路径，如 capacity.l1' },
    depth: { type: 'integer', minimum: 1, default: 1 },
  },
  required: [],
  additionalProperties: false,
}

export const CAPACITY_LIST_OUTPUT: JsonObject = {
  type: 'object',
  properties: {
    capacities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          type: { type: 'string', enum: ['FAMILY', 'ACTIVE', 'PASSIVE'] },
          input: { type: 'object' },
          output: { type: 'object' },
        },
        required: ['name', 'type'],
        additionalProperties: false,
      },
    },
  },
  required: ['capacities'],
  additionalProperties: false,
}

export const PERCEIVE_LIST_OUTPUT: JsonObject = {
  type: 'object',
  properties: {
    roles: { type: 'array', items: { type: 'object' } },
  },
  required: ['roles'],
  additionalProperties: false,
}

export const ROLE_ENTRY_SCHEMA: JsonObject = { type: 'object' }

export const CAPACITY_LIST_DESCRIPTION =
  '根据 name 和 depth 列出能力。需要看能力目录或能力详情时调用。可以先用 name=capacity、depth=2 拿到第一层，再按需查看细节。'

function parseListInput(input?: JsonValue): { name: string; depth: number } {
  if (!isJsonObject(input)) return { name: 'capacity', depth: 1 }
  const name = typeof input.name === 'string' && input.name.length > 0 ? input.name : 'capacity'
  const depth =
    typeof input.depth === 'number' && Number.isInteger(input.depth) && input.depth > 0 ? input.depth : 1
  return { name, depth }
}

/** 所有能力树默认存在 capacity.list：列能力目录与详情。 */
export function addCapacityList(tree: CapacityTree): CapacityNode {
  const node = new CapacityNode({
    name: 'capacity.list',
    type: 'ACTIVE',
    description: CAPACITY_LIST_DESCRIPTION,
    input: CAPACITY_LIST_INPUT,
    output: CAPACITY_LIST_OUTPUT,
    call: async (input) => {
      const { name, depth } = parseListInput(input)
      return { capacities: tree.list(name, depth).map((item) => item.toJson()) }
    },
  })
  tree.add(node)
  return node
}

/** 所有能力树默认存在 capacity.perceive.online / offline：上下线通知，被动能力。 */
export function addPerceiveNodes(tree: CapacityTree): { online: CapacityNode; offline: CapacityNode } {
  tree.add(new CapacityNode({ name: 'capacity.perceive', type: 'FAMILY', description: '存在感知能力' }))
  const online = new CapacityNode({
    name: 'capacity.perceive.online',
    type: 'PASSIVE',
    description: '角色上线通知，由角色自身生成',
    output: ROLE_ENTRY_SCHEMA,
    call: async (input) => input ?? {},
  })
  const offline = new CapacityNode({
    name: 'capacity.perceive.offline',
    type: 'PASSIVE',
    description: '角色下线通知，由角色自身生成',
    output: ROLE_ENTRY_SCHEMA,
    call: async (input) => input ?? {},
  })
  tree.add(online)
  tree.add(offline)
  return { online, offline }
}

export const ROLE_INFO_CAPACITY = 'capacity.perceive.role.info'

export const ROLE_INFO_DESCRIPTION = '返回该角色的详细信息。'

export const ROLE_INFO_OUTPUT: JsonObject = {
  type: 'object',
  properties: {
    detail: { type: 'string', description: '该角色的详细描述' },
  },
  required: ['detail'],
  additionalProperties: false,
}

/**
 * 所有能力树默认存在 capacity.perceive.role.info：返回角色详细信息，ACTIVE。
 * 默认内容是 meta.description；实现方注册同名同类型能力即可覆盖。
 */
export function addRoleInfo(tree: CapacityTree, getDetail: () => string): CapacityNode {
  const node = new CapacityNode({
    name: ROLE_INFO_CAPACITY,
    type: 'ACTIVE',
    description: ROLE_INFO_DESCRIPTION,
    output: ROLE_INFO_OUTPUT,
    call: async () => ({ detail: getDetail() }),
  })
  tree.add(node)
  return node
}

/** Server / Client 额外存在的角色注册表列表能力：能力名由调用方指定（endpoints.list / servers.list）。 */
export function addPerceiveList(tree: CapacityTree, name: string, listRoles: () => JsonValue): CapacityNode {
  const node = new CapacityNode({
    name,
    type: 'ACTIVE',
    description: '列出当前 RoleRegistry',
    output: PERCEIVE_LIST_OUTPUT,
    call: async () => listRoles(),
  })
  tree.add(node)
  return node
}

/** Agent Role 的通信能力实现：怎么唤醒、怎么投递由适配器决定；实现方必须返回 Promise。 */
export interface AgentCapabilityHandlers {
  wake(): Promise<JsonValue>
  notify(message: JsonValue): Promise<JsonValue>
}

/** Agent Role 默认存在 capacity.perceive.wake / capacity.perceive.notify（ACTIVE）。 */
export function addAgentCapabilities(tree: CapacityTree, handlers: AgentCapabilityHandlers): void {
  tree.add(
    new CapacityNode({
      name: 'capacity.perceive.wake',
      type: 'ACTIVE',
      description: '唤醒 Agent：无入参，返回执行结果（成功唤醒或已经唤醒时返回 session id）。',
      call: async () => await handlers.wake(),
    }),
  )
  tree.add(
    new CapacityNode({
      name: 'capacity.perceive.notify',
      type: 'ACTIVE',
      description: '向 Agent 投递整条 Message，无返回值。',
      call: async (input) => await handlers.notify(input ?? null),
    }),
  )
}
