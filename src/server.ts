/**
 * Touchpoint Server：Endpoint 代理。
 * 协议作用域只在 Client ↔ Server：与客户端一条 MessageTransport。
 * 与端点的数据流由端点能力调用承载：注册时提供 call 回调，回调内部完成通信（可异步）。
 */
import { CapacityNode, addPerceiveList } from './capacity.ts'
import type { CapacityContext, CapabilityType, CapacityFn } from './capacity.ts'
import type { JsonObject, JsonValue, Message, Meta, Option } from './protocol.ts'
import { TouchpointError, toMessageError } from './protocol.ts'
import { buildReply, buildPresence } from './message.ts'
import { Role, roleEntry } from './role.ts'
import { RoleRegistry } from './registry.ts'
import type { MessageTransport } from './transport.ts'

const ONLINE_CAPACITY = 'capacity.perceive.online'
const OFFLINE_CAPACITY = 'capacity.perceive.offline'

/** 端点同步的能力描述：Server 据此构建能力树；call 回调内部完成与端点的通信。 */
export interface EndpointCapacity {
  name: string
  type: CapabilityType
  description?: string
  input?: JsonObject
  output?: JsonObject
  call?: CapacityFn
}

export class TouchpointServer {
  readonly role: Role
  readonly endpoints = new RoleRegistry()
  readonly clientTransport: MessageTransport

  constructor(clientTransport: MessageTransport, meta: Meta) {
    this.clientTransport = clientTransport
    this.role = new Role({ identity: 'Server', meta: { ...meta }, state: 'offline' })
    addPerceiveList(this.role.capacityTree, 'capacity.perceive.endpoints.list', () => ({
      roles: this.endpoints.list().map(roleEntry),
    }))

    this.endpoints.onRegister = async (role) => {
      await this.announce(role, ONLINE_CAPACITY)
    }
    this.endpoints.onDispose = async (role) => {
      await this.announce(role, OFFLINE_CAPACITY)
    }
  }

  /** 服务端自身向客户端注册；只有显式调用才产生上线 presence。 */
  async online(): Promise<void> {
    if (this.role.state === 'online') return
    this.role.online()
    await this.announce(this.role, ONLINE_CAPACITY)
  }

  /** 服务端向客户端注销；只有显式调用才产生下线 presence。 */
  async offline(): Promise<void> {
    if (this.role.state === 'offline') return
    this.role.offline()
    await this.announce(this.role, OFFLINE_CAPACITY)
  }

  /** 服务端自身能力调用。 */
  async call(capacityName: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue> {
    return await this.role.call(capacityName, input, context)
  }

  /** 端点注册：Server 必须已显式 online；用端点信息创建 Role、构建能力树并注册。 */
  async registerEndpoint(meta: Meta, capacities: EndpointCapacity[]): Promise<Role> {
    if (this.role.state !== 'online') {
      throw new TouchpointError('denied', 'server is offline')
    }
    const id = meta.id
    if (id === undefined || id.length === 0) {
      throw new TouchpointError('invalid_input', 'endpoint meta.id is required')
    }
    const role = new Role({
      identity: 'Endpoint',
      meta: { ...meta },
      proxy: this.role,
      state: 'offline',
    })
    for (const capacity of capacities) {
      role.capacityTree.add(
        new CapacityNode({
          name: capacity.name,
          type: capacity.type,
          description: capacity.description,
          input: capacity.input,
          output: capacity.output,
          call: capacity.call,
        }),
      )
    }
    role.online()
    await this.endpoints.register(role)
    return role
  }

  /** 端点下线：先置离线，再注销；注销钩子发下线通知。 */
  async unregisterEndpoint(id: string): Promise<void> {
    this.endpoints.get(id)?.offline()
    await this.endpoints.unregister(id)
  }

  /** 入站请求：只接受 Client 来源；source 来自消息本身，校验后路由。 */
  async on_request(msg: Message): Promise<Message> {
    const inbound = this.sourced(msg, msg.source, 'req')
    const invalid = this.inboundSourceError(inbound)
    if (invalid !== undefined) return this.buildErrorReply(inbound, invalid)
    if (isInboundLoopback(inbound)) {
      throw new TouchpointError('dropped', 'inbound message belongs to the Client/Agent domain')
    }
    return await this.routeRequest(inbound)
  }

  /** 入站通知：只接受 Client 来源；source 来自消息本身，校验后路由。 */
  on_notification(msg: Message): void {
    const inbound = this.sourced(msg, msg.source, 'notify')
    if (this.inboundSourceError(inbound) !== undefined) return
    if (isInboundLoopback(inbound)) return
    this.routeNotification(inbound)
  }

  /** Server 侧发起请求：source 由消息里的 Role 声明，校验后写权威 Role。 */
  async request(msg: Message): Promise<Message> {
    const source = this.authoritativeSource(msg.source)
    return await this.routeRequest(this.sourced(msg, source, 'req'))
  }

  /** Server 侧发起通知：source 由消息里的 Role 声明，校验后写权威 Role。 */
  notify(msg: Message): void {
    const source = this.authoritativeSource(msg.source)
    this.routeNotification(this.sourced(msg, source, 'notify'))
  }

  /** 四个入口统一在这一层写 source：入站用消息 source，出站用权威 Role。 */
  private sourced(msg: Message, source: Role, mode: 'req' | 'notify'): Message {
    return {
      ...msg,
      mode,
      source: Role.fromInfo(source.toInfo()),
    }
  }

  /** 入站只接受 Client / Agent 来源（Agent 为 Client 代理的会话）；id 必填；本地域自环非法。 */
  private inboundSourceError(msg: Message): TouchpointError | undefined {
    const identity = msg.source.identity
    if (identity !== 'Client' && identity !== 'Agent') {
      return new TouchpointError('denied', 'server transport accepts Client or Agent sources only')
    }
    const id = msg.source.meta.id
    if (id === undefined || id === '') {
      return new TouchpointError('invalid_input', `${identity} source id is required`)
    }
    if (identity === 'Agent' && msg.source.proxy?.identity !== 'Client') {
      return new TouchpointError('invalid_input', 'Agent source must carry Client proxy')
    }
    return undefined
  }

  /** 出站 source 必须是本 Server 或已注册端点；声明只当指针，写回权威 Role。 */
  private authoritativeSource(declared: Role): Role {
    if (declared.identity === 'Server') {
      if (declared.meta.id === this.role.meta.id) return this.role
      throw new TouchpointError('denied', 'server source id does not match this server')
    }
    if (declared.identity === 'Endpoint') {
      const id = declared.meta.id
      if (id === undefined || id === '') {
        throw new TouchpointError('invalid_input', 'endpoint source id is required')
      }
      const endpoint = this.endpoints.get(id)
      if (endpoint === undefined) {
        throw new TouchpointError('capacity_not_found', `endpoint ${id} not found`)
      }
      return endpoint
    }
    throw new TouchpointError('denied', `invalid message source ${declared.identity}`)
  }

  /** target 路由：Server / Endpoint 本地分发；Client / Agent 经传输发出。 */
  private async routeRequest(msg: Message): Promise<Message> {
    if (msg.target.identity === 'Server') {
      return await this.dispatchTo(this.role, msg)
    }
    if (msg.target.identity === 'Endpoint') {
      const endpointId = msg.target.meta?.id
      const endpoint = endpointId === undefined ? undefined : this.endpoints.get(endpointId)
      if (endpoint === undefined) {
        return this.buildErrorReply(
          msg,
          new TouchpointError('capacity_not_found', `endpoint ${endpointId ?? '?'} not found`),
        )
      }
      return await this.dispatchTo(endpoint, msg)
    }
    // 转发：传输错误由传输层 reject，不进协议
    return await this.clientTransport.send_request(msg)
  }

  /** 通知路由：本地目标进 deliverLocalNotification 口子；Client / Agent 经传输发出。 */
  private routeNotification(msg: Message): void {
    if (msg.target.identity === 'Server' || msg.target.identity === 'Endpoint') {
      this.deliverLocalNotification(msg)
      return
    }
    this.clientTransport.send_notification(msg)
  }

  /** 本地通知投递口：当前没有本地接收者模型，丢弃；未来在这里接。 */
  private deliverLocalNotification(_msg: Message): void {
    // TODO: Server / Endpoint 的本地通知接收者模型
  }

  /** 外部请求只允许调用 ACTIVE；回复可带能力写下的 options。 */
  private async dispatchTo(role: Role, msg: Message): Promise<Message> {
    const reply: Option = {}
    try {
      const node = role.capacityTree.resolve(msg.capacity_name)
      if (node === undefined) {
        throw new TouchpointError('capacity_not_found', `capacity ${msg.capacity_name} not found`)
      }
      if (node.type !== 'ACTIVE') {
        throw new TouchpointError('unsupported', `capacity ${msg.capacity_name} is not externally callable`)
      }
      const output = await node.call(msg.input, { message: msg, reply, role })
      return this.buildReply(msg, role, output, reply)
    } catch (error) {
      return this.buildErrorReply(msg, error, role, reply)
    }
  }

  private buildReply(request: Message, role: Role, output: JsonValue, reply: Option): Message {
    return buildReply(request, role, output, undefined, reply)
  }

  private buildErrorReply(
    request: Message,
    error: unknown,
    role: Role = this.role,
    reply: Option = {},
  ): Message {
    return buildReply(request, role, undefined, toMessageError(error), reply)
  }

  private async announce(role: Role, capacityName: string): Promise<void> {
    const reply: Option = {}
    const node = this.role.capacityTree.resolve(capacityName)
    const output = node === undefined
      ? roleEntry(role)
      : await this.role.call(capacityName, roleEntry(role), { reply })
    // 服务端自身上下线通知 Client（由 Client 注册/注销）；端点上下线通知 Agent。
    const targetIdentity = role.identity === 'Server' ? 'Client' : 'Agent'
    this.clientTransport.send_notification(buildPresence(role, targetIdentity, capacityName, output, reply))
  }
}

/** Server 的本地域是 Client/Agent：source 与 target 同域即自环，Server 不应转回对端。 */
function isInboundLoopback(msg: Message): boolean {
  const sourceLocal = msg.source.identity === 'Client' || msg.source.identity === 'Agent'
  const targetLocal = msg.target.identity === 'Client' || msg.target.identity === 'Agent'
  return sourceLocal && targetLocal
}
