/**
 * 测试脚手架：进程内传输对 + fake Agent Role。
 * 只属于测试，不随 SDK 发布。
 */
import { addAgentCapabilities } from '../src/capacity.ts'
import type { JsonValue, Message, Meta } from '../src/protocol.ts'
import { Role, type RoleInfo } from '../src/role.ts'
import type { MessageTransport } from '../src/transport.ts'

type Inbound = Pick<MessageTransport, 'on_request' | 'on_notification'>

/** 模拟 JSON 序列化：Role 只留 info 字段；收到时重建为 Role 实例。 */
function cloneMessage(msg: Message): Message {
  const data = JSON.parse(JSON.stringify(msg)) as {
    target: RoleInfo
    source: RoleInfo
  } & Omit<Message, 'target' | 'source'>
  return {
    ...data,
    target: Role.fromInfo(data.target),
    source: Role.fromInfo(data.source),
  }
}

export class MemoryTransport implements MessageTransport {
  private peer?: MemoryTransport
  private inbound?: Inbound
  private nextId = 1
  private readonly pending = new Map<
    number,
    { resolve: (msg: Message) => void; reject: (error: Error) => void }
  >()

  attach(peer: MemoryTransport): void {
    this.peer = peer
  }

  /** 绑上角色侧的两个入站回调（角色本身实现了 on_request / on_notification）。 */
  bind(inbound: Inbound): void {
    this.inbound = inbound
  }

  on_request(msg: Message): Promise<Message> {
    const inbound = this.inbound
    if (inbound === undefined) {
      return Promise.reject(new Error('memory transport has no bound inbound'))
    }
    return inbound.on_request(msg)
  }

  on_notification(msg: Message): void {
    this.inbound?.on_notification(msg)
  }

  async send_request(msg: Message): Promise<Message> {
    const target = this.requirePeer()
    return await new Promise<Message>((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject })
      void target.receiveRequest(id, cloneMessage(msg)).catch((error: unknown) => {
        this.rejectPending(id, error instanceof Error ? error : new Error(String(error)))
      })
    })
  }

  send_notification(msg: Message): void {
    void this.requirePeer().receiveNotification(cloneMessage(msg))
  }

  private async receiveRequest(id: number, msg: Message): Promise<void> {
    const reply = await this.on_request(msg)
    this.requirePeer().resolvePending(id, cloneMessage(reply))
  }

  private receiveNotification(msg: Message): void {
    this.on_notification(msg)
  }

  private resolvePending(id: number, reply: Message): void {
    const pending = this.pending.get(id)
    if (pending === undefined) return
    this.pending.delete(id)
    pending.resolve(reply)
  }

  private rejectPending(id: number, error: Error): void {
    const pending = this.pending.get(id)
    if (pending === undefined) return
    this.pending.delete(id)
    pending.reject(error)
  }

  private requirePeer(): MemoryTransport {
    if (this.peer === undefined) throw new Error('memory transport has no peer')
    return this.peer
  }
}

export function createMemoryTransportPair(): [MemoryTransport, MemoryTransport] {
  const left = new MemoryTransport()
  const right = new MemoryTransport()
  left.attach(right)
  right.attach(left)
  return [left, right]
}

/** 投递给 Agent 的 Message JSON 形状（供断言）。 */
export interface DeliveredMessage {
  mode?: string
  target: RoleInfo
  source: RoleInfo
  capacity_name: string
  output?: JsonValue
  options?: { prompt?: string; extra?: Record<string, string> }
}

export interface FakeAgent {
  readonly role: Role
  readonly wakeCount: number
  readonly delivered: DeliveredMessage[]
}

/** 造一个 Agent Role：默认带 capacity.perceive.wake / notify 两个 ACTIVE 能力。 */
export function createFakeAgent(meta: Meta = { id: 'agent-1' }): FakeAgent {
  const role = new Role({ identity: 'Agent', meta: { ...meta } })
  let wakeCount = 0
  const delivered: DeliveredMessage[] = []
  addAgentCapabilities(role.capacityTree, {
    wake: async () => {
      wakeCount += 1
      return meta.id ?? null
    },
    notify: async (message) => {
      delivered.push(message as unknown as DeliveredMessage)
      return null
    },
  })
  return {
    role,
    get wakeCount() {
      return wakeCount
    },
    get delivered() {
      return delivered
    },
  }
}

/** 让进程内传输链上的微任务与定时器全部跑完。 */
export async function flush(): Promise<void> {
  for (let index = 0; index < 3; index += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}
