# touchpoint-prime-impl.md

---

> **实现同步（AI 可维护）**

本节是「设计」编译成代码的结果。写本节前先读「设计」，只同步、不扩 scope。按三块组织：代码地图与类接口（文件/方法级）、核心链路流程图、框架已实现 / 实现方待实现的代码边界。

## 一、代码地图与类接口

### 代码地图

| 文件 | 内容 |
|---|---|
| `src/protocol.ts` | JSON 类型、MessageMode / RoleIdentity / RoleState、Meta / Option / MessageError / Message、BASE_ERROR_CODES、TouchpointError、toMessageError、isJsonObject。 |
| `src/role.ts` | RoleInfo / RoleInit / Role；roleEntry、requireRoleId。 |
| `src/capacity.ts` | CapabilityType、CapacityContext、CapacityFn、CapacityNode、CapacityTree；capacity.list / perceive 的 schema 与 add* 函数；AgentCapabilityHandlers。 |
| `src/registry.ts` | RoleHook、RoleRegistry。 |
| `src/message.ts` | mergeOptions、buildReply、buildPresence。 |
| `src/transport.ts` | MessageTransport 与 ClientTransport / ServerTransport 别名。 |
| `src/server.ts` | EndpointCapacity、TouchpointServer。 |
| `src/client.ts` | TouchpointClient。 |
| `src/index.ts` | `export *` 再导出以上模块。 |

### protocol.ts

- 类型：`JsonPrimitive` / `JsonValue` / `JsonObject`；`MessageMode = 'req' | 'notify'`；`RoleIdentity = 'Agent' | 'Client' | 'Server' | 'Endpoint'`；`RoleState = 'online' | 'offline' | 'unknown'`。
- `Meta { id?, name?, description?, ip?, extra? }`；`Option { prompt?, extra? }`；`MessageError { code, message, details? }`。
- `Message { mode, target: Role, source: Role, capacity_name, input?, output?, error?, options? }`。
- `BASE_ERROR_CODES = ['invalid_input','capacity_not_found','unsupported','denied','failed']`。
- `TouchpointError`：`constructor(code, message, details?)`，字段 `code` / `message` / `details`；`toMessageError(error)`：TouchpointError 转 `{ code, message, details? }`，其他异常转 `{ code: 'failed', message }`。
- `isJsonObject(value)`：非 null、非数组的 object 判定。

### role.ts

```ts
interface RoleInfo { identity: RoleIdentity; meta?: Meta; state?: RoleState; proxy?: RoleInfo }
interface RoleInit { identity: RoleIdentity; meta?: Meta; proxy?: Role; state?: RoleState }

class Role {
  readonly identity: RoleIdentity
  readonly meta: Meta
  proxy?: Role
  state: RoleState
  readonly capacityTree: CapacityTree

  constructor(init: RoleInit, withDefaults = true)
  static fromInfo(info: RoleInfo): Role
  toInfo(): RoleInfo
  toJSON(): RoleInfo
  online(): void
  offline(): void
  call(capacityName: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue>
}

roleEntry(role: Role): JsonObject
requireRoleId(role: Role): string
```

- `constructor`：复制 identity / meta；`withDefaults=true` 时 meta.id 缺省 `randomUUID()`，并 `addCapacityList` + `addPerceiveNodes` + `addRoleInfo(tree, () => this.meta.description ?? '')`；无论是否 withDefaults 都新建 `capacityTree`。
- `fromInfo`：`withDefaults=false`，不生成 id、不挂默认能力；消息里的角色由此还原。
- `toInfo` / `toJSON`：只导出 identity / meta / state / proxy（proxy 递归）。
- `online` / `offline`：只改 state。
- `call`：`{ ...context, role: context?.role ?? this, reply: context?.reply ?? {} }` → `capacityTree.call`。
- `roleEntry`：输出 `{ identity, meta: {id,name,description,ip,extra}, state, proxy? }`。
- `requireRoleId`：meta.id 为空抛 `invalid_input`；注册表与路由使用。

### capacity.ts

```ts
type CapabilityType = 'FAMILY' | 'ACTIVE' | 'PASSIVE'
type CapacityFn = (input: JsonValue | undefined, context: CapacityContext) => Promise<JsonValue>

interface CapacityContext {
  capacity?: CapacityNode
  message?: Readonly<Message>
  reply: Option
  role?: Role
}

interface CapacityNodeInit { name; type; description?; input?; output?; call? }

class CapacityNode {
  readonly name; readonly type; readonly description; readonly input?; readonly output?
  parent?: CapacityNode
  readonly children: CapacityNode[]
  constructor(init: CapacityNodeInit)
  call(input?: JsonValue, context?: CapacityContext): Promise<JsonValue>
  toJson(): JsonObject
}

class CapacityTree {
  readonly root: CapacityNode
  add(node: CapacityNode): void
  resolve(name: string): CapacityNode | undefined
  call(name: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue>
  list(name = 'capacity', depth = 1): CapacityNode[]
}
```

- `CapacityNode.call`：FAMILY 直接抛 `unsupported`；无 handler 抛 `unsupported`；否则补 `capacity: this`、`reply: context?.reply ?? {}` 后 `await handler(input, context)`。
- `CapacityTree.add`：name 首次出现时 `ensureParent` 按最后一个 `.` 逐级补建 FAMILY 节点（节点名是全路径，如 `capacity.chat`），挂 children 并写 index；name 已存在且类型相同则静默覆盖（父节点的 children 原位替换，旧节点 children 迁移到新节点，index 指向新节点）；类型不同抛 `denied`。
- `CapacityTree.list`：从 name 起始节点按 depth 遍历；depth=1 只返回起始节点本身。
- `capacity.list`：`parseListInput` 取 name（缺省 `capacity`）/ depth（缺省 1，正整数），输出 `{ capacities: list(...).map(toJson) }`；schema 为 `CAPACITY_LIST_INPUT` / `CAPACITY_LIST_OUTPUT`，描述为 `CAPACITY_LIST_DESCRIPTION`。
- `addPerceiveNodes`：挂 `capacity.perceive` FAMILY + `capacity.perceive.online/offline` PASSIVE；output 为 `ROLE_ENTRY_SCHEMA`，call 返回 `input ?? {}`。
- `addRoleInfo(tree, getDetail)`：挂 `capacity.perceive.role.info` ACTIVE，描述 `ROLE_INFO_DESCRIPTION`，output `ROLE_INFO_OUTPUT`（只有 `detail`），call 返回 `{ detail: getDetail() }`；默认由 Role 构造传入 `() => meta.description ?? ''`，实现方注册同名同类型能力即可覆盖。
- `addPerceiveList(tree, name, listRoles)`：挂 ACTIVE 节点，输出 `PERCEIVE_LIST_OUTPUT`，call 返回 `listRoles()`。
- `addAgentCapabilities(tree, handlers)`：挂 `capacity.perceive.wake` ACTIVE（call `handlers.wake()`）与 `capacity.perceive.notify` ACTIVE（call `handlers.notify(input ?? null)`）；`AgentCapabilityHandlers = { wake(): Promise<JsonValue>; notify(message: JsonValue): Promise<JsonValue> }`。

### registry.ts

```ts
type RoleHook = (role: Role) => Promise<void>

class RoleRegistry {
  onRegister?: RoleHook
  onDispose?: RoleHook
  register(role: Role): Promise<void>
  unregister(id: string): Promise<void>
  get(id: string): Role | undefined
  list(): Role[]
}
```

- `register`：`requireRoleId` → `roles.set(id, role)` → `await onRegister(role)`；重复 id 直接覆盖。
- `unregister`：get 不到静默返回；否则 `roles.delete(id)` → `await onDispose(role)`。
- 注册表不订阅、不推送；上下线通知由钩子里的 Server / Client 发出。

### message.ts

- `mergeOptions(base?, reply?)`：reply 为空返回 base；base 为空返回 reply；否则 `{ ...base, ...reply }`。
- `buildReply(request, source, output?, error?, options?)`：mode 固定 req；target 取 `request.source`，source 取应答角色；capacity_name 沿用；output / error 有才写；options 用 `mergeOptions(request.options, options)`。
- `buildPresence(source, targetIdentity, capacityName, output?, options?)`：mode notify；target 只填 identity（来自字符串）；source 为发生上下线的角色；options 非空才写。

### transport.ts

```ts
interface MessageTransport {
  send_request(msg: Message): Promise<Message>
  send_notification(msg: Message): void
  on_request(msg: Message): Promise<Message>
  on_notification(msg: Message): void
}
type ClientTransport = MessageTransport
type ServerTransport = MessageTransport
```

- 只有接口，无实现；配对、超时、回程、错误处理全在实现方。

### server.ts

```ts
interface EndpointCapacity {
  name: string
  type: CapabilityType
  description?: string
  input?: JsonObject
  output?: JsonObject
  call?: CapacityFn
}

class TouchpointServer {
  readonly role: Role
  readonly endpoints: RoleRegistry
  readonly clientTransport: MessageTransport

  constructor(clientTransport: MessageTransport, meta: Meta)
  online(): Promise<void>
  offline(): Promise<void>
  call(capacityName: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue>
  registerEndpoint(meta: Meta, capacities: EndpointCapacity[]): Promise<Role>
  unregisterEndpoint(id: string): Promise<void>
  on_request(msg: Message): Promise<Message>
  on_notification(msg: Message): void
  request(msg: Message): Promise<Message>
  notify(msg: Message): void

  // private
  private sourced(msg, source, mode): Message
  private inboundSourceError(msg): TouchpointError | undefined
  private authoritativeSource(declared: Role): Role
  private routeRequest(msg): Promise<Message>
  private routeNotification(msg): void
  private deliverLocalNotification(msg): void
  private dispatchTo(role, msg): Promise<Message>
  private buildReply(request, role, output, reply): Message
  private buildErrorReply(request, error, role?, reply?): Message
  private announce(role, capacityName): Promise<void>
}
const ONLINE_CAPACITY = 'capacity.perceive.online'
const OFFLINE_CAPACITY = 'capacity.perceive.offline'
```

- `constructor`：建 Server Role（state=offline，不产生 presence）；挂 `capacity.perceive.endpoints.list`（返回 endpoints.list 的 roleEntry）；`endpoints.onRegister` → `announce(role, online)`，`onDispose` → `announce(role, offline)`。
- `online` / `offline`：幂等；仅在状态变化时改 role.state 并 `announce(this.role, ONLINE/OFFLINE)`。构造与传输订阅都不触发。
- `call`：直接 `role.call`。
- `registerEndpoint`：先校验 `role.state === online`，offline 直接抛 `denied`；再校验 meta.id → 建 Endpoint Role（`proxy: this.role`，state=offline）→ 逐项 `CapacityNode` 入树 → `role.online()` → `await endpoints.register(role)`（触发上线通知）→ 返回 Role。
- `unregisterEndpoint`：`endpoints.get(id)?.offline()` → `await endpoints.unregister(id)`（触发下线通知）。
- `on_request`：`sourced(msg, msg.source, 'req')` → `inboundSourceError`，非法则 `buildErrorReply`；合法但 source/target 同属 Client/Agent 域（传输错误）→ 抛 `TouchpointError('dropped')`，交给传输层丢弃、不回包；其余 `routeRequest`。
- `on_notification`：`sourced(msg, msg.source, 'notify')` → 非法直接丢弃；source/target 同属 Client/Agent 域也直接丢弃；其余 `routeNotification`。
- `request` / `notify`：`authoritativeSource(msg.source)` 校验并写回权威 Role → 路由。
- `inboundSourceError`：只收 Client / Agent；source id 非空；Agent 必须 `proxy.identity === 'Client'`；同域判定不在这里。
- `authoritativeSource`：Server 必须 id 匹配本 Server；Endpoint 必须已注册；否则 `denied` / `capacity_not_found`。
- `routeRequest`：target=Server → `dispatchTo(this.role)`；target=Endpoint → `endpoints.get(id)`，缺失回 `capacity_not_found`，存在 `dispatchTo(endpoint)`；其他 → `clientTransport.send_request`（传输错误直接透传 reject）。
- `routeNotification`：target=Server/Endpoint → `deliverLocalNotification`（空实现）；其他 → `clientTransport.send_notification`。
- `dispatchTo`：resolve 能力名；不存在 `capacity_not_found`；非 ACTIVE `unsupported`；`node.call(input, { message, reply, role })`；成功 `buildReply`，异常 `buildErrorReply`。
- `announce`：resolve 自身同名能力；有则 `this.role.call(name, roleEntry(role), { reply })`，无则用 `roleEntry(role)`；target 按发生方身份 Server→Client、Endpoint→Agent；`clientTransport.send_notification(buildPresence(...))`。
- 错误码：入站来源 `denied`；source id / Agent proxy `invalid_input`；传输入站同域抛 `dropped`（不进入协议，由传输层丢弃）；端点未注册 `capacity_not_found`。

### client.ts

```ts
class TouchpointClient {
  readonly role: Role
  readonly servers: RoleRegistry
  readonly serverTransport: MessageTransport

  constructor(serverTransport: MessageTransport, agentRole: Role, meta?: Meta)
  on_request(msg: Message): Promise<Message>
  on_notification(msg: Message): void
  call(capacityName: string, input?: JsonValue, context?: CapacityContext): Promise<JsonValue>
  request(msg: Message): Promise<Message>
  notify(msg: Message): void

  // private
  private readonly agentRole: Role
  private agent?: Role
  private agentLock: Promise<void>
  private deliveryChain: Promise<void>
  private ensureAgent(): Promise<Role>
  private dispatchTo(role, msg): Promise<Message>
  private handleClientNotification(msg): Promise<void>
  private sourced(msg, source, mode): Message
  private inboundSourceError(msg): TouchpointError | undefined
  private authoritativeSource(declared: Role): Role
  private routeRequest(msg): Promise<Message>
  private routeNotification(msg): void
  private deliverLocalNotification(msg): void
  private buildReply(request, role, output, reply): Message
  private buildErrorReply(request, error, role?, reply?): Message
  private announce(role, capacityName): Promise<void>
  private deliverToAgent(msg): Promise<void>
}
const ONLINE_CAPACITY = 'capacity.perceive.online'
const OFFLINE_CAPACITY = 'capacity.perceive.offline'
```

- `constructor`：建 Client Role（state=online）；保存 agentRole 并补 `agentRole.proxy ??= this.role`；挂 `capacity.perceive.servers.list`；`servers.onRegister` / `onDispose` → `announce(role, online/offline)`（向 Agent 投递）。
- `ensureAgent`：已持有直接返回；否则串到 `agentLock`，双层判重后 `await agentRole.call('capacity.perceive.wake')`，成功把 `agentRole` 记为单例；唤醒失败抛 `failed`。
- `on_request`：`sourced` → `inboundSourceError`（只收 Server / Endpoint；id 非空；Endpoint 必须 `proxy=Server`）；合法但同属 Server/Endpoint 域（传输错误）→ 抛 `TouchpointError('dropped')`；其余 `routeRequest`。
- `on_notification`：`sourced` → 非法或 Server/Endpoint 同域 → 丢弃；target=Client → `handleClientNotification`；target=Agent → `deliverToAgent`。
- `handleClientNotification`：非 presence → `deliverLocalNotification`（空实现）；presence 取 source.meta.id：online → `servers.register(Role.fromInfo(source))`；offline → 查表、`role.offline()`、`servers.unregister(id)`。
- `request` / `notify`：`authoritativeSource`（Client 必须本 Client；Agent 必须是持有的 Agent）→ 路由。
- `routeRequest`：target=Client → `dispatchTo(this.role)`；target=Agent → `ensureAgent` → `dispatchTo(agent)`（异常回 `buildErrorReply`）；其他 → `serverTransport.send_request`。
- `routeNotification`：target=Agent → `deliverToAgent`；target=Client → `deliverLocalNotification`；其他 → `serverTransport.send_notification`。
- `dispatchTo`：与 Server 相同；`node.call(input, { message, reply, role })`；成功 `buildReply`，异常 `buildErrorReply`。
- `deliverToAgent`：串行 `deliveryChain`；`ensureAgent`；`delivered = { ...msg, target: Role.fromInfo(agent.toInfo()) }`；`agent.call('capacity.perceive.notify', messageToJson(delivered), { message: delivered, reply: {} })`。
- `announce`：调用自身同名能力（有则 call，无则用 roleEntry）→ `buildPresence(role, 'Agent', ...)` → `deliverToAgent`。
- `messageToJson`：mode / target.toInfo / source.toInfo / capacity_name，可选 input / output / error / options。

### index.ts

`export * from './protocol.ts'`、`role.ts`、`message.ts`、`registry.ts`、`capacity.ts`、`transport.ts`、`server.ts`、`client.ts`。

## 二、核心链路流程图

### 1. 请求：Client 发起 → Server → Endpoint

```
Client.request(msg)
  authoritativeSource(msg.source)              校验声明，写权威 Role
  routeRequest
    target=Client  → dispatchTo(this.role)
    target=Agent   → ensureAgent → dispatchTo(agent)
    其他           → serverTransport.send_request(msg)
        ↓
Server.on_request(msg)
  sourced(msg.source) → inboundSourceError     只收 Client/Agent，id、proxy 校验
  同域 → 抛 dropped（传输层不回包）

  routeRequest
    target=Server    → dispatchTo(this.role)
    target=Endpoint  → endpoints.get(id) → dispatchTo(endpoint)
    其他             → clientTransport.send_request(msg)
        ↓
dispatchTo(role, msg)
  capacityTree.resolve(name) → 必须 ACTIVE
  node.call(input, { message, reply, role })
  buildReply / buildErrorReply
        ↑
回复沿 send_request 的原生回程返回
```

### 2. 请求：Server 发起 → Client / Agent

```
Server.request(msg)
  authoritativeSource(msg.source)               Server 或已注册 Endpoint
  routeRequest
    target=Server/Endpoint → 本地 dispatchTo
    target=Client/Agent    → clientTransport.send_request(msg)
        ↓
Client.on_request(msg)
  inboundSourceError（只收 Server/Endpoint）；同域 → 抛 dropped
  routeRequest
    target=Client → dispatchTo(this.role)
    target=Agent  → ensureAgent → dispatchTo(agent)
        ↓
回复沿回程返回
```

### 3. 通知：端点 → Agent

```
Endpoint 实现方
  role.call('capacity.notify.agent', event, { reply })     PASSIVE 本地构造
  handle.notify({ target: Agent, source: 端点 Role,
                  capacity_name: 'capacity.notify.agent',
                  output: 构造结果, options: reply })
        ↓
Server.notify(msg)
  authoritativeSource(msg.source) → routeNotification
    target=Agent → clientTransport.send_notification
        ↓
Client.on_notification(msg)
  inboundSourceError → target=Agent → deliverToAgent
    ensureAgent → agent.call('capacity.perceive.notify', 整条 Message JSON)
```

### 4. 上下线：Server / Endpoint → Agent

```
registerEndpoint / unregisterEndpoint
  endpoints.register/unregister → 注册表钩子
    → Server.announce(role, capacity.perceive.online/offline)
    → clientTransport.send_notification(buildPresence)
        ↓
Client.on_notification
  target=Endpoint → deliverToAgent（唤醒后 notify）
  target=Client   → handleClientNotification：写/移 servers 表，再由钩子 announce 给 Agent
```

### 5. 能力执行与回复

```
dispatchTo(role, msg)
  node = role.capacityTree.resolve(msg.capacity_name)
  node 不存在           → capacity_not_found
  node.type !== ACTIVE  → unsupported
  output = await node.call(msg.input, { message: msg, reply, role })
  buildReply(msg, role, output, undefined, reply)
  异常 → buildErrorReply(msg, error, role, reply)
```

### 6. Agent 唤醒与投递

```
deliverToAgent(msg)                      Client 内部串行链
  ensureAgent()
    已持有 → 直接返回
    未持有 → agentLock 串行 → 双层判重
           → agentRole.call('capacity.perceive.wake') → 填单例
  delivered = { ...msg, target: Agent Role }
  agent.call('capacity.perceive.notify', messageToJson(delivered), { message: delivered, reply: {} })
```

## 三、框架已实现 / 实现方待实现

### 框架已实现

- `protocol.ts`：类型、基础错误码、TouchpointError 与 toMessageError。
- `role.ts`：Role 构造 / fromInfo / toInfo、id 生成、proxy 字段、state、call；roleEntry、requireRoleId。
- `capacity.ts`：能力树与节点、默认能力、capacity.list 的 schema 与解析、Agent wake/notify 默认能力。
- `registry.ts`：RoleRegistry 与注册 / 注销钩子的 await。
- `message.ts`：reply / presence 构造、options 合并。
- `server.ts`：Server Role、端点注册表、来源校验、权威 source、target 路由、ACTIVE 分发、回复与错误、上下线通知。
- `client.ts`：Client Role、服务端注册表、Agent 单例 ensureAgent、target 路由、串行投递、上下线通知。
- `index.ts`：对外再导出。

### 实现方待实现

- **通信实现**：实现 `MessageTransport` 四方法；配对、超时、回程、传输错误 reject 都在传输层；入站请求抛出的 `dropped` 要吞掉、不回包。参考 `plugins/dsh-touchpoint/src/transport/client-transport.ts` 与 `server-transport.ts`。

```ts
class MyTransport implements MessageTransport {
  async send_request(msg: Message): Promise<Message> { /* 发送并等待回程 */ }
  send_notification(msg: Message): void { /* 单向发送 */ }
  async on_request(msg: Message): Promise<Message> { /* 底层入站请求时调用 */ }
  on_notification(msg: Message): void { /* 底层入站通知时调用 */ }
}
```

- **Agent 适配器**：用 `new Role({ identity: 'Agent', meta: { id: sessionId } })` 建 Agent Role，再用 `addAgentCapabilities` 注入 wake / notify；业务能力按 capacity_name 注册到该 Role。参考 `plugins/dsh-touchpoint/src/agent-role.ts`。

```ts
const agentRole = new Role({ identity: 'Agent', meta: { id: sessionId, name: 'Agent' } })
addAgentCapabilities(agentRole.capacityTree, {
  wake: async () => { /* 唤醒或复用会话，返回 sessionId */ },
  notify: async (message) => { /* 把整条 Message 投递给 Agent */ return null },
})
```

- **Endpoint 实现**：`registerEndpoint(meta, capacities)` 提供能力描述与 call；ACTIVE 写业务，PASSIVE `capacity.notify.agent` 写「端点事件 → Agent 载荷」的构造；事件到达后本地 call 再发 notify。参考 `plugins/dsh-qq-bot/src/touchpoint/server.ts`、`plugins/dsh-qq-napcat/src/touchpoint/server.ts`。

```ts
const endpointRole = await server.registerEndpoint({ id: 'ep' }, [
  { name: 'capacity.demo.echo', type: 'ACTIVE', call: async (input) => input ?? null },
  {
    name: 'capacity.notify.agent',
    type: 'PASSIVE',
    call: async (event, context) => {
      context.reply.prompt = '收到一条事件'
      return buildAgentPayload(event)
    },
  },
])

const reply: Option = {}
const output = await endpointRole.call('capacity.notify.agent', event, { reply })
server.notify({
  mode: 'notify',
  target: Role.fromInfo({ identity: 'Agent' }),
  source: endpointRole,
  capacity_name: 'capacity.notify.agent',
  output,
  options: reply,
})
```

- **装配**：`new TouchpointServer(transport, meta)` 构造为 offline，不产生 presence；物理连接建立时显式 `await server.online()`，再随连接 `registerEndpoint` / `unregisterEndpoint`；断开时先注销端点再 `offline()`。`new TouchpointClient(transport, agentRole, { id: sessionId })` 后按 session 绑定 clientId；工具暴露参考 `plugins/dsh-touchpoint/src/tool.ts`。

```ts
const server = new TouchpointServer(serverTransport, { id: 'srv', name: 'Server' })
// 物理连接建立后显式上线
await server.online()
const endpointRole = await server.registerEndpoint({ id: 'ep', name: 'Endpoint' }, capacities)
// 下线
await server.unregisterEndpoint('ep')
await server.offline()

const client = new TouchpointClient(clientTransport, agentRole, { id: sessionId, name: 'Client' })
```

- **本地通知接收者**：`deliverLocalNotification` 在 Server / Client 都是空实现（私有方法，当前不可从外部覆盖）；需要本地 notify 时由框架补接收者，或改框架，不改路由规则。

### 传输层丢弃约定

- 角色 `on_request` 对传输入站同域消息抛 `TouchpointError('dropped')`；`on_notification` 直接返回。
- 传输层必须识别 `dropped`：记日志后不回包（直接丢弃），不能让该错误进入协议。
- 事件中心传输已在 `handleRequest` 的 catch 里处理；其他传输实现需照做（参考 `plugins/dsh-touchpoint/src/transport/common.ts`）。

实现方**不需要重写**路由、校验、回复构造这些框架类；它们通过构造 Server / Client、实现回调与接口接入。
