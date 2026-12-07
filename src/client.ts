/**
 * Touchpoint Client：Agent 代理。
 * 协议作用域只在 Client ↔ Server：与服务端一条 MessageTransport。
 * 与 Agent 的数据流由 Agent Role 的能力承载：capacity.perceive.wake / notify（默认，ACTIVE），回调内部完成通信。
 */
import { addPerceiveList } from './capacity.ts'
import type { CapacityContext } from './capacity.ts'
import type { JsonValue, Message, Meta, Option } from './protocol.ts'
import { TouchpointError, toMessageError } from './protocol.ts'
import { buildReply, buildPresence } from './message.ts'
import { Role, roleEntry } from './role.ts'
import { RoleRegistry } from './registry.ts'
import type { MessageTransport } from './transport.ts'

const ONLINE_CAPACITY = 'capacity.perceive.online'
const OFFLINE_CAPACITY = 'capacity.perceive.offline'

export class TouchpointClient {
  readonly role: Role
  readonly servers = new RoleRegistry()
  readonly serverTransport: MessageTransport
  private readonly agentRole: Role
  private agent?: Role
  private agentLock: Promise<void> = Promise.resolve()

  constructor(serverTransport: MessageTransport, agentRole: Role, meta: Meta = {}) {
    this.serverTransport = serverTransport
    this.agentRole = agentRole
    this.role = new Role({ identity: 'Client', meta: { ...meta }, state: 'online' })
    // Agent 注册进 Client 代理：此时填充 proxy=Client。
    this.agentRole.proxy = this.agentRole.proxy ?? this.role
    addPerceiveList(this.role.capacityTree, 'capacity.perceive.servers.list', () => ({
      roles: this.servers.list().map(roleEntry),
    }))

    this.servers.onRegister = async (role) => {
      await this.announce(role, ONLINE_CAPACITY)
    }
    this.servers.onDispose = async (role) => {
      await this.announce(role, OFFLINE_CAPACITY)
    }
  }

  /** 入站请求：只接受 Server / Endpoint 来源；source 校验后按 target 路由。 */
  async on_request(msg: Message): Promise<Message> {
    const inbound = this.sourced(msg, msg.source, 'req')
    const invalid = this.inboundSourceError(inbound)
    if (invalid !== undefined) return this.buildErrorReply(inbound, invalid)
    if (isPeerLoopback(inbound)) {
      throw new TouchpointError('dropped', 'inbound message belongs to the Server/Endpoint domain')
    }
    return await this.routeRequest(inbound)
  }

  /** Agent 存在感知：未持有则加锁唤醒，成功后填充单例（双层判重）。 */
  private async ensureAgent(): Promise<Role> {
    const held = this.agent
    if (held !== undefined) return held
    let result: Role | undefined
    const task = this.agentLock.then(async () => {
      if (this.agent !== undefined) {
        result = this.agent
        return
      }
      await this.agentRole.call('capacity.perceive.wake')
      this.agent = this.agentRole
      result = this.agentRole
    })
    this.agentLock = task.catch(() => undefined)
    await task
    if (result === undefined) throw new TouchpointError('failed', 'agent wake failed')
    return result
  }

  /** 执行交给角色的请求：只允许 ACTIVE；能力回调可异步，回复可带能力写下的 options。 */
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

  /** 入站通知：只接受 Server / Endpoint 来源；source 校验后按 target 本地处理。 */
  on_notification(msg: Message): void {
    const inbound = this.sourced(msg, msg.source, 'notify')
    if (this.inboundSourceError(inbound) !== undefined) return
    if (isPeerLoopback(inbound)) return
    if (inbound.target.identity === 'Client') {
      void this.handleClientNotification(inbound)
      return
    }
    if (inbound.target.identity === 'Agent') {
      void this.deliverToAgent(inbound)
    }
  }

  /** Client 目标的入站通知：上下线写入/移出 servers 表；其余进本地通知口子。 */
  private async handleClientNotification(msg: Message): Promise<void> {
    if (!isPresence(msg.capacity_name)) {
      this.deliverLocalNotification(msg)
      return
    }
    const id = msg.source.meta?.id
    if (id === undefined) return
    if (msg.capacity_name === ONLINE_CAPACITY) {
      await this.servers.register(Role.fromInfo(msg.source.toInfo()))
      return
    }
    const role = this.servers.get(id)
    if (role === undefined) return
    role.offline()
    await this.servers.unregister(id)
  }

  /** 四个入口统一在这一层写 source：入站用消息 source，出站用权威 Role。 */
  private sourced(msg: Message, source: Role, mode: 'req' | 'notify'): Message {
    return {
      ...msg,
      mode,
      source: Role.fromInfo(source.toInfo()),
    }
  }

  /** 入站只接受 Server / Endpoint 来源；Endpoint 必须带 proxy=Server；本地域自环非法。 */
  private inboundSourceError(msg: Message): TouchpointError | undefined {
    const identity = msg.source.identity
    if (identity !== 'Server' && identity !== 'Endpoint') {
      return new TouchpointError('denied', 'client transport accepts Server or Endpoint sources only')
    }
    const id = msg.source.meta.id
    if (id === undefined || id === '') {
      return new TouchpointError('invalid_input', `${identity} source id is required`)
    }
    if (identity === 'Endpoint' && msg.source.proxy?.identity !== 'Server') {
      return new TouchpointError('invalid_input', 'Endpoint source must carry Server proxy')
    }
    return undefined
  }

  /** 出站 source 必须是本 Client 或持有的 Agent；声明只当指针，写回权威 Role。 */
  private authoritativeSource(declared: Role): Role {
    if (declared.identity === 'Client') {
      if (declared.meta.id === this.role.meta.id) return this.role
      throw new TouchpointError('denied', 'client source id does not match this client')
    }
    if (declared.identity === 'Agent') {
      if (declared.meta.id === this.agentRole.meta.id) return this.agentRole
      throw new TouchpointError('denied', 'agent source id does not match the held agent')
    }
    throw new TouchpointError('denied', `invalid message source ${declared.identity}`)
  }

  /** target 路由：Client / Agent 本地；Server / Endpoint 经传输。 */
  private async routeRequest(msg: Message): Promise<Message> {
    if (msg.target.identity === 'Client') {
      return await this.dispatchTo(this.role, msg)
    }
    if (msg.target.identity === 'Agent') {
      try {
        const agent = await this.ensureAgent()
        return await this.dispatchTo(agent, msg)
      } catch (error) {
        return this.buildErrorReply(msg, error)
      }
    }
    return await this.serverTransport.send_request(msg)
  }

  /** 通知路由：Agent 投递；Client 本地口子；Server / Endpoint 经传输。 */
  private routeNotification(msg: Message): void {
    if (msg.target.identity === 'Agent') {
      void this.deliverToAgent(msg)
      return
    }
    if (msg.target.identity === 'Client') {
      this.deliverLocalNotification(msg)
      return
    }
    this.serverTransport.send_notification(msg)
  }

  /** 本地通知投递口：当前没有本地接收者模型，丢弃；未来在这里接。 */
  private deliverLocalNotification(_msg: Message): void {
    // TODO: Client 本地通知接收者模型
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

  /** 客户端自身能力调用。 */
  async call(capacityName: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue> {
    return await this.role.call(capacityName, input, context)
  }

  /** Client 侧发起请求：source 由消息里的 Role 声明，校验后写权威 Role。 */
  async request(msg: Message): Promise<Message> {
    const source = this.authoritativeSource(msg.source)
    return await this.routeRequest(this.sourced(msg, source, 'req'))
  }

  /** Client 侧发起通知：source 由消息里的 Role 声明，校验后写权威 Role。 */
  notify(msg: Message): void {
    const source = this.authoritativeSource(msg.source)
    this.routeNotification(this.sourced(msg, source, 'notify'))
  }

  private async announce(role: Role, capacityName: string): Promise<void> {
    const reply: Option = {}
    const node = this.role.capacityTree.resolve(capacityName)
    const output = node === undefined
      ? roleEntry(role)
      : await this.role.call(capacityName, roleEntry(role), { reply })
    await this.deliverToAgent(buildPresence(role, 'Agent', capacityName, output, reply))
  }

  private deliveryChain: Promise<void> = Promise.resolve()

  /** 投递：确保 Agent 已唤醒持有，再调 notify（notify 入参整条 Message）；串行保证顺序。 */
  private deliverToAgent(msg: Message): Promise<void> {
    const next = this.deliveryChain.then(async () => {
      const agent = await this.ensureAgent()
      // Agent 注册进 Client 时已带 proxy=Client；投递用注册表里的 Agent Role 作为 target。
      const delivered: Message = { ...msg, target: Role.fromInfo(agent.toInfo()) }
      await agent.call('capacity.perceive.notify', messageToJson(delivered), { message: delivered, reply: {} })
    })
    this.deliveryChain = next.catch(() => undefined)
    return next
  }
}

function isPresence(capacityName: string): boolean {
  return capacityName === ONLINE_CAPACITY || capacityName === OFFLINE_CAPACITY
}

/** Client 的远端域是 Server/Endpoint：source 与 target 同域即自环。 */
function isPeerLoopback(msg: Message): boolean {
  const sourceRemote = msg.source.identity === 'Server' || msg.source.identity === 'Endpoint'
  const targetRemote = msg.target.identity === 'Server' || msg.target.identity === 'Endpoint'
  return sourceRemote && targetRemote
}

/** 投递给 Agent 的 Message 序列化为纯 JSON（Role 用 toInfo）。 */
function messageToJson(msg: Message): JsonValue {
  const json: { [key: string]: JsonValue } = {
    mode: msg.mode,
    target: msg.target.toInfo() as unknown as JsonValue,
    source: msg.source.toInfo() as unknown as JsonValue,
    capacity_name: msg.capacity_name,
  }
  if (msg.input !== undefined) json.input = msg.input
  if (msg.output !== undefined) json.output = msg.output
  if (msg.error !== undefined) json.error = msg.error as unknown as JsonValue
  if (msg.options !== undefined) json.options = msg.options as unknown as JsonValue
  return json
}
