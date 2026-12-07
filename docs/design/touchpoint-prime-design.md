# touchpoint-prime-refactor.md

---

> **设计（用户专属）**

> **红线规则**：本节仅且只能由用户维护，AI 不得做任何修改——包括改错别字、补条目、调措辞。AI 发现本节有误或需变更，只能向用户报告、由用户亲手修改。违反此规则，本文档失效。

## 架构

touchpoint 给予 Agent 感知、行动的能力。

- touchpoint 是一类交互渠道，endpoint 是具体交互端点。事件驱动、一切皆能力。将周围一切接入 Agent，让 Agent 无处不在。
- 能力是一种公共服务，可以对任何人提供，与请求者无关，只与被请求者有关。
- Client 是 Agent 的代理，Server 是 Endpoint 的代理。框架、协议作用域在 Client 和 Server，由 Client 和 Server 分别代理处理 Agent 和 Endpoint 的请求。
- Client - Agent、Server - Endpoint 之间如何通信，框架不在乎。向 Agent 和 Endpoint 的数据流由能力调用承载，能力调用内部实现通信逻辑。

---

## 顶层抽象

四个角色，全部经代理链串联：

```
Agent <——> Client | 1 : 1
Client <——> Server | 1 : n
Server <——> Endpoint | 1 : n
```

| 角色 | 定位 |
|---|---|
| Agent | 被接入方；Client 内部持有单例。 |
| Client | Agent 的代理；对 Agent 有侵入性，不是完全独立的角色。 |
| Server | Endpoint 的代理；启动时绑定唯一 Client，不感知其他 Client。 |
| Endpoint | 具体交互端点；WS、硬件、服务等都以该角色接入。 |

对于每一角色：

```
感知：
    存在感知
    能力感知
行动：
    能力调用
```

---

## 能力

### 三类能力

| 类型 | 对外可调 | 本地 call | 语义 |
|---|---|---|---|
| FAMILY | 否 | 否 | 仅分组。 |
| ACTIVE | 是 | 是 | 公共服务，对外可调用。 |
| PASSIVE | 否 | 是 | 不作为公共服务给外界调用，仅感知；可以有入参；但其 Node 可以 call，由发送方或代理方在本地生成结果。 |

- 能力名按 `capacity.l1.l2` 组织，其中每个被 `.` 分割的前缀都是一个 CapacityNode，比如 capacity 下有 capacity.l1，capacity.l1 下有 capacity.l1.l2。
- 增加 Node 时会根据 name 同时构建沿路的 FAMILY Node（不存在则创建），直到叶子节点。
- 同名 Node 再添加：类型相同静默覆盖（旧 Node 的子节点迁移到新 Node），类型不同拒绝。
- 能力随角色上下线重建；能力变化不单独通知，随存在变化表达。

### 默认能力

| 能力 | 类型 | 出现位置 | 语义 |
|---|---|---|---|
| `capacity.list` | ACTIVE | 所有能力树 | 根据 name 和 depth 列出能力。 |
| `capacity.perceive.role.info` | ACTIVE | 所有能力树 | 返回 `{ detail }`，默认取 `meta.description`；可由同名同类型能力覆盖，写角色详细描述。 |
| `capacity.perceive.online` / `offline` | PASSIVE | 所有能力树 | 上下线通知，由角色自身生成。 |
| `capacity.perceive.endpoints.list` | ACTIVE | Server | 返回 Server 的端点 RoleRegistry。 |
| `capacity.perceive.servers.list` | ACTIVE | Client | 返回 Client 的服务端 RoleRegistry。 |
| `capacity.perceive.wake` / `notify` | ACTIVE | Agent Role | 通信能力：wake 入参为空，成功或已唤醒返回 session id；notify 入参为整条 Message，无返回；具体实现由适配器负责。 |
| `capacity.notify.agent` | PASSIVE | Endpoint | 构造发向 Agent 的消息载荷：入参为端点原始事件，回调返回投递载荷并写 reply.prompt；端点本地调用后再向 Agent 发通知。 |

`capacity.list` 的语义：name 是起始节点全路径，省略即根；depth=1 只返回起始节点本身。输出为 capacities，每项含 name / description / type / input / output。

### 调用契约

- 能力回调统一 `(input, context) => Promise<Json>`。
- context 是调用上下文：
  - `capacity`：正在被调用的能力节点，由节点 call 填入；
  - `message`：触发本次调用的入站消息，可为空（本地调用时无）；
  - `reply`：本次回复的 options，能力在这里写 prompt / extra；
  - `role`：被调用能力所属的 Role，由 Role.call / dispatchTo 填入。
- reply 里写的 prompt / extra 会进对应消息的 options；prompt 没有归属方，组装请求、回复、通知的任一方都能写。
- 外部 dispatch 只允许 ACTIVE；FAMILY 不可调用；本地调用走 Node.call，ACTIVE / PASSIVE 都可以。

---

## 消息

| 字段 | 类型 | 含义 |
|---|---|---|
| `mode` | req / notify | 信息是否需要回复。 |
| `target` | Role | 接收方。 |
| `source` | Role | 发送方。 |
| `capacity_name` | string | 动作；按点分路径在目标角色的树里定位节点。 |
| `input` | Json | 请求入参。 |
| `output` | Json | 回复结果。 |
| `error` | MessageError | 非空表示失败；output 可同时带部分结果。 |
| `options` | Option | 可扩展；框架关注 prompt。 |

- `mode=req`：请求-响应模式，回复内容仍为协议格式；请求与回复的区分不在消息本身，由传输层上下文决定。
- `mode=notify`：信息无需回复；同样带双端角色。
- 消息中的 Role 只填 `identity / meta / state / proxy`，其余忽略。
- id 规则：target 为 Agent / Client 时仅作参考、可省略；target 为 Server / Endpoint 时必填；所有 source 的 id 必填。
- error 结构 `{"code":"xxx","message":"xxx","details":{}}`：code 为字符串，message 必填、写给 Agent 读，details 可选。基础 code：`invalid_input` / `capacity_not_found` / `unsupported` / `denied` / `failed`，能力可扩展更具体的 code。error 非空即失败，以 error 为准。
- meta、options 都是可扩展字段，框架仅关注 id、description 和最终目的是 Agent 的 prompt。
- 文件仅 base64 / url：文本、非流式、非原始二进制。

基础格式与示例见附录 B。

---

## 传输

MessageTransport 四方法：

| 方法 | 签名 | 含义 |
|---|---|---|
| `send_request` | `Promise<Message>` | 向对端发请求，返回回复。 |
| `send_notification` | `void` | 向对端发通知，无返回。 |
| `on_request` | `Promise<Message>` | 入站请求，返回回复。 |
| `on_notification` | `void` | 入站通知。 |

- 只考虑带原生回程的传输；配对由传输层负责，消息不带 id。
- Server 侧传输按启动配置绑定唯一 Client；SDK 不维护 Client 注册表，Server 不感知其他 Client。
- 协议链路只有 Client ↔ Server 的 MessageTransport；Server ↔ Endpoint 的数据流由端点能力调用承载，Client ↔ Agent 由 Agent Role 的 `capacity.perceive.wake` / `capacity.perceive.notify` 承载。
- 传输错误（网络、超时、HTTP 失败）不进协议，由底层 reject；业务失败进 error。

---

## 角色实现

### Role、Meta 与注册表

- Role = identity + meta + proxy + state + capacityTree；对外 `online()` / `offline()` / `call(name, input, context?)`，context 可空，节点会补全 capacity / reply。
- id：本地角色创建时生成一次 UUID，创建时可指定 id 覆盖；`fromInfo` 不生成 id，只复制，同一角色跨消息稳定。
- proxy：被代理方注册进代理时填充（Client 持有 Agent → proxy=Client；Server 注册 Endpoint → proxy=Server），消息携带，入站不再补。
- RoleRegistry：id → Role；register 写入后触发注册钩子并 await；unregister 移除后触发注销钩子并 await。

### Server

- 自身：持有 Server Role，构造时 state=offline，不产生 presence；`online()` / `offline()` 只由实现方显式调用且幂等，分别向客户端注册/注销；额外存在 `capacity.perceive.endpoints.list`，返回当前 RoleRegistry。
- 端点注册前置条件：Server 必须已显式 `online()`；offline 时 `registerEndpoint()` 直接拒绝。
- 端点代理：端点上线后，端点向 Server 同步能力、构建端点 Role 的 capacityTree，完成后才算正式注册完成，然后调用注册表 register；register 内写入注册表并调用注册成功钩子，钩子调用 ClientTransport 发送目标为 Agent 的该端点上线信息。端点掉线后调用注册表 unregister，先从 RoleRegistry 移除，然后发送目标为 Agent 的下线信息。
- 端点能力：按 endpoint id 路由到对应端点 Role，再调用其 `capacity.list` / `call(capacityName, input, context)`。
- 端点默认能力：Endpoint 必须实现 PASSIVE `capacity.notify.agent`，把端点事件构造为发向 Agent 的消息载荷；由端点实现方在本地调用，Server 只承载能力树。
- 下层通信：ClientTransport 实现 MessageTransport。

| 收发规则 | Server |
|---|---|
| 入站 | `on_request` / `on_notification` 只接受 Client / Agent 来源（Agent 为 Client 代理的会话，必须带 proxy=Client）；校验 source identity / id 非空。 |
| 传输入站错误 | 经传输入站收到 source 与 target 同属 Client/Agent 域的消息，属传输错误（消息不该跨端），直接丢弃。 |
| 本地域 | source 与 target 同属 Server/Endpoint 域时，双向合法，都在本地处理：req 走本地 ACTIVE 分发；notify 当前丢弃（本地通知接收口子未建）。 |
| 出站 source | `request(msg)` / `notify(msg)` 的 source 取消息里的 Role：Server 源必须本 Server，Endpoint 源必须已注册；校验后写权威 Role。 |
| target 分流 | target=Server / Endpoint 本地处理：req 走 ACTIVE 分发；notify 进本地通知口子，当前丢弃。target=Client / Agent 经 ClientTransport send_request / send_notification。 |

### Client

- 自身：持有 Client Role；维护服务端 RoleRegistry，服务端注册写入后调用注册成功钩子，钩子向 Agent 发送该服务端上线信息；注销后移除并发送下线信息。额外存在 `capacity.perceive.servers.list`，返回当前 RoleRegistry。
- Agent 代理：Client 内部持有单例 Agent Role；target=Agent 的 req 与 notify 共用同一唤醒入口 `ensureAgent`（加锁、双层判重），唤醒后填充单例。
- Agent 能力感知：根据持有的 Agent Role 实例调用 `capacity.perceive.role.info` 看详情，再调用 `capacity.list`。
- Agent 能力调用：根据 Agent Role 实例调用 `call(capacityName, input, context)`。
- Agent Role 默认存在 `capacity.perceive.wake` 与 `capacity.perceive.notify`，均为主动能力；具体实现框架不关心。
- 下层通信：ServerTransport = MessageTransport。

| 收发规则 | Client |
|---|---|
| 入站 | `on_request` / `on_notification` 只接受 Server / Endpoint 来源（Endpoint 为 Server 转发的端点消息，必须带 proxy=Server）；校验 source identity / id 非空。 |
| 传输入站错误 | 经传输入站收到 source 与 target 同属 Server/Endpoint 域的消息，属传输错误（消息不该跨端），直接丢弃。 |
| 本地域 | source 与 target 同属 Client/Agent 域时，双向合法，都在本地处理：req 先 `ensureAgent` 再调用；notify 中 Agent 走 wake / notify 投递，Client 目标进本地通知口子（当前丢弃）。 |
| 出站 source | `request(msg)` / `notify(msg)` 的 source 取消息里的 Role：Client 源必须本 Client，Agent 源必须是 Client 持有的 Agent；校验后写权威 Role。 |
| target 分流 | target=Client / Agent 本地处理：两条路径都先 `ensureAgent` 唤醒；req 随后在 Agent Role 上调用消息指定的 ACTIVE 能力；notify 随后调用 `capacity.perceive.notify` 投递整条 Message；Client 目标进本地通知口子。target=Server / Endpoint 经 ServerTransport send_request / send_notification。 |

---

## 三条链路

### 端点 → Agent 的通知

1. 端点收到事件，先本地调用 `capacity.notify.agent`（PASSIVE）：入参为原始事件，返回投递给 Agent 的载荷，reply.prompt 进入通知 options。
2. 端点以自身 Role 为 source、Agent 为 target、capacity_name=`capacity.notify.agent` 构造 notify 消息，交给 Server。
3. Server 校验 source 后经 ClientTransport 发往 Client；Client 按 target=Agent 调 `capacity.perceive.wake` / `capacity.perceive.notify` 投递。

### 上线与下线

1. 端点向 Server 注册：Server 用端点信息创建 Role，并按能力描述构建能力树（建完才算注册）。
2. 写入 RoleRegistry，触发注册钩子。
3. 钩子经 ClientTransport 发出通知：source=Endpoint（proxy=Server）、target=Agent、capacity_name=`capacity.perceive.online`。
4. Client 收到后调 Agent Role 的 `capacity.perceive.wake` 唤醒，再调 `capacity.perceive.notify` 投递整条 Message。

Server 自身上下线同理，但必须由实现方显式调用 `online()` / `offline()`；构造与传输订阅不产生 presence。通知的 target=Client：Client 注册 / 注销服务端表后，由注册表钩子再发 target=Agent 的通知给 Agent。

下线对称：注销、移出 RoleRegistry、发 `capacity.perceive.offline`，Client 再投递。

### 调用

1. 上层（Agent 适配器）组装 req 消息（target=被请求方、source=Client 或 Agent、capacity_name、input），经 Client 的 ServerTransport 发出；Client 入站按 target 路由。
2. 沿代理链逐跳送达，目标角色按 capacity_name 在自己的树里执行。
3. 应答方构造回复（target / source 互换、output、mode 仍 req），沿传输回程送回。
4. 失败时回复带 error，Agent 据此决定重试、换能力或告知用户。

### 感知

- 能力感知：先对角色调用 `capacity.perceive.role.info` 看角色详情，再调用 `capacity.list`，用 name + depth 逐层展开。
- 存在感知：对 Server 调用 `capacity.perceive.endpoints.list`、对 Client 调用 `capacity.perceive.servers.list`，或接收 `capacity.perceive.online` / `capacity.perceive.offline` 通知。

---

## 实现建议与边界

1. 实现时，Client 可以有多个 Server，但是 Server 只有一个 Client，Server 无需感知有哪些 Client，而是 Server 启动时指定连接哪个 Client。
2. Client 内部仅持有唯一 Agent 实例，因此发给该 Client 的目标为 Agent 的消息都会被路由到这个 Agent。
3. 基于上述语义，target 为 Agent 和 Client 时 id 仅作为参考拓展字段，被忽略，发送方不用填写；但 target 为 Server 和 Endpoint 时必填，所有 source 也必填，用于标识。
4. Server 本地目标（Server / Endpoint）的 notify 当前只保留路由口子，直接丢弃；本地 req 走 ACTIVE 分发。
5. Client、Server 的本地域分别是 Client/Agent、Server/Endpoint；本地域内双向通信合法：req 保留（本地分发），notify 当前丢弃（本地通知接收口子未建）。传输入站若 Server 收到 source 与 target 同属 Client/Agent 域、Client 收到同属 Server/Endpoint 域的消息，属传输错误（消息不该跨端），直接丢弃。
6. 协议对文件传输只有最低限度的支持：仅支持 base64 和 url 传递，即文本、非流式、非二进制。
7. 请求-回复模型的请求回复由底层根据实际协议实现 `send_request` 返回回复。

---

## 当前未能实现和未来拓展

### 当前未能实现

- 本地 notify：Server 的 Server/Endpoint 目标、Client 的 Client 目标 notify 当前直接丢弃（本地通知接收者模型未建）；对应 req 已支持本地 ACTIVE 分发。
- 文件：仅 base64 / url，文本、非流式、非原始二进制。
- 单例假设：当前以单例 Agent 为前提；消息示例口径为单例 Agent、单例 Client。

---

## 留给实现方实现的部分

框架提供协议、Role / CapacityTree / RoleRegistry、消息路由、存在感知、MessageTransport 接口与 Server / Client 模板。以下为实现方职责：

| 实现方 | 实现内容 | 预期实现方式 |
|---|---|---|
| Agent 适配器 | Agent Role 的 `capacity.perceive.wake` / `notify`；Agent 业务能力 | wake：唤醒或复用会话，加锁、幂等，返回 session id；notify：把整条 Message 投递到 Agent；业务能力按 capacity_name 注册到 Agent Role，框架只负责分发 |
| Endpoint 实现方 | 端点能力清单与回调；PASSIVE `capacity.notify.agent`；端点事件接收 | 注册时提供能力描述与 call，回调统一返回 Promise<Json>；`capacity.notify.agent` 把端点原始事件构造为发向 Agent 的载荷并写 reply.prompt；事件到达后先本地 call，再以端点 Role 为 source、Agent 为 target 发 notify |
| 传输实现方 | MessageTransport | 实现 send_request / send_notification / on_request / on_notification；配对、超时与回程由传输层负责；传输错误 reject，不进协议 |
| 装配方 | Server / Client 创建与绑定 | Server 构造时绑定唯一 Client 并保持 offline；物理连接建立后显式 `online()`，再随连接状态 registerEndpoint；断开时先 unregisterEndpoint 再 `offline()`。Client 持有单例 Agent，按 session 绑定 clientId |

---

## 附录 A：接口定义

```
enum MessageMode { REQ, NOTIFY }
enum RoleIdentity { AGENT, CLIENT, SERVER, ENDPOINT }
enum RoleState { ONLINE, OFFLINE, UNKNOWN }

class Role {
    RoleIdentity identity;
    Meta meta;
    Role proxy;                 // 被代理方在注册进代理时填充
    RoleState state;            // 上下线状态
    CapacityTree capacityTree;  // 该角色的能力树

    void online();
    void offline();
    Promise<Json> call(String capacityName, Json input, CapacityContext context);  // context 可空：本地调用不传，节点补全
}

class Meta {
    String id;  // 默认 UUID 自生成，但创建时可指定 id 覆盖
    String name;
    String description;
    String ip;
    Map<String, String> extra;
}

class Option {
    String prompt;
    Map<String, String> extra;
}

class MessageError {
    String code;      // 字符串枚举
    String message;   // 必填，给 Agent 读
    Json details;     // 可选
}

class Message {
    MessageMode mode;
    Role target;      // 接收方
    Role source;      // 发送方
    String capacity_name;
    Json input;       // 请求
    Json output;      // 回复
    MessageError error;   // 非空表示失败
    Option options;
}

interface MessageTransport {
    Promise<Message> send_request(Message msg);
    void send_notification(Message msg);
    Promise<Message> on_request(msg: Message);
    void on_notification(msg: Message);
}

class RoleRegistry {
    Map<String, Role> roles;                    // id -> Role
    Function<Role, Promise<void>> onRegister;   // 注册钩子，register 内写入后 await 完成再返回
    Function<Role, Promise<void>> onDispose;    // 销毁钩子，unregister 内移除后 await 完成再返回

    Promise<void> register(Role role);
    Promise<void> unregister(String id);
    Role get(String id);
    List<Role> list();
}

enum CapabilityType { FAMILY, ACTIVE, PASSIVE }
// PASSIVE 类型能力，不作为公共服务给外界调用，仅感知。但是其 Node 可以进行 call 调用，用于本地调用其生成结果。
// 能力名按 capacity.l1.l2 组织，其中每个被 "." 分割的前缀都是一个 CapacityNode。

class CapacityNode {
    String name;
    String description;
    CapabilityType type;
    Json input;                 // 输入 schema，AI Tool 格式
    Json output;                // 输出 schema，AI Tool 格式
    CapacityNode parent;
    List<CapacityNode> children;

    Promise<Json> call(Json input, CapacityContext context);      // ACTIVE / PASSIVE 才有；FAMILY 不可调用
}

// 能力调用上下文：调用方传 message / reply / role；节点 call 时补 capacity，handler 里一定拿得到
class CapacityContext {
    CapacityNode capacity;      // 正在被调用的能力节点，由节点 call 填入
    Message message;            // 触发本次调用的入站消息，可为空（本地调用时无）
    Option reply;               // 本次回复的 options，能力在这里写 prompt / extra
    Role role;                  // 被调用能力所属的 Role，由 Role.call / dispatchTo 填入
}

// 所有能力树默认存在 capacity.list Node，主动能力
// 所有能力树默认存在 capacity.perceive.role.info Node，主动能力，默认返回 meta.description
// 所有能力树默认存在 capacity.perceive.online、capacity.perceive.offline Node，被动能力
// Endpoint 默认存在 capacity.notify.agent Node，被动能力，端点必须实现

// 以下为实例（实现），非独立类声明
class CapacityNode {
    String name = "capacity.list";
    String description = "根据 name 和 depth 列出能力。需要看能力目录或能力详情时调用。可以先用 name=capacity、depth=2 拿到第一层，再按需查看细节。";
    CapabilityType type = ACTIVE;
    Json input;
    Json output;
    CapacityNode parent;
    List<CapacityNode> children;

    Promise<Json> call(Json input, CapacityContext context);      // 先根据 parent 回到根 Node，然后根据 name 和 depth 查找。
}

// input：name 是起始节点全路径，省略即根；depth=1 只返回起始节点本身
{
  "type": "object",
  "properties": {
    "name":  { "type": "string", "default": "capacity", "description": "起始节点全路径，如 capacity.l1" },
    "depth": { "type": "integer", "minimum": 1, "default": 1 }
  },
  "required": [],
  "additionalProperties": false
}

// output：
{
  "type": "object",
  "properties": {
    "capacities": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name":        { "type": "string" },
          "description": { "type": "string" },
          "type":        { "type": "string", "enum": ["FAMILY", "ACTIVE", "PASSIVE"] },
          "input":       { "type": "object" },
          "output":      { "type": "object" }
        },
        "required": ["name", "type"],
        "additionalProperties": false
      }
    }
  },
  "required": ["capacities"],
  "additionalProperties": false
}

// 增加 Node 时会根据 name 同时构建沿路的 FAMLIY Node （不存在则创建）直到叶子节点
class CapacityTree {
    CapacityNode root;          // root.name 以 "capacity" 开头，type = FAMILY
    Map<String, CapacityNode> index;

    CapacityNode resolve(String capacityName);
    Promise<Json> call(String capacityName, Json input, CapacityContext context);

    void add(CapacityNode);
}
```

---

## 附录 B：消息格式与示例

```
基础格式
{"mode":"req/notify","target":{"identity":"Agent/Client/Server/Endpoint","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"source":{"identity":"Agent/Client/Server/Endpoint","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"capacity_name":"xxx","input":"JSON","error":"可选","options":{"prompt":"给 Agent 的提示词"}}

{"mode":"req","target":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"source":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"capacity_name":"xxx","input":"JSON","options":{"prompt":"给 Agent 的提示词"}}
{"mode":"req/notify","target":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"source":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"capacity_name":"xxx","output":"JSON","options":{"prompt":"给 Agent 的提示词"}}

示例
// 当前仅支持单例 Agent
{"mode":"req","target":{"identity":"Agent","meta":{},"proxy":{"identity":"Client","meta":{}}},"source":{"identity":"Client","meta":{},"proxy":{}},"capacity_name":"xxx","input":"JSON","options":{"prompt":"给 Agent 的提示词"}}
{"mode":"req/notify","target":{"identity":"Client","meta":{},"proxy":{}},"source":{"identity":"Agent","meta":{"id":"sessionid"},"proxy":{"identity":"Client","meta":{}}},"capacity_name":"xxx","output":"JSON","options":{}}

// 当前仅支持单例 Client
{"mode":"req","target":{"identity":"Client","meta":{},"proxy":{}},"source":{"identity":"Server","meta":{"id":"必填"},"proxy":{}},"capacity_name":"xxx","input":"JSON","options":{}}
{"mode":"req/notify","target":{"identity":"Server","meta":{"id":"必填"},"proxy":{}},"source":{"identity":"Client","meta":{},"proxy":{}},"capacity_name":"xxx","output":"JSON","options":{"prompt":"给 Agent 的提示词"}}


{"mode":"req","target":{"identity":"Server","meta":{"id":"必填"},"proxy":{}},"source":{"identity":"Client","meta":{},"proxy":{}},"capacity_name":"xxx","input":"JSON","options":{}}
{"mode":"req/notify","target":{"identity":"Client","meta":{},"proxy":{}},"source":{"identity":"Server","meta":{"id":"必填","name":"可选","description":"必填","ip":"可选"},"proxy":{}},"capacity_name":"xxx","output":"JSON","options":{"prompt":"给 Agent 的提示词"}}


{"mode":"req","target":{"identity":"Endpoint","meta":{"id":"必填"},"proxy":{"identity":"Server","meta":{"id":"必填"}}},"source":{"identity":"Server","meta":{"id":"必填"},"proxy":{}},"capacity_name":"xxx","input":"JSON","options":{}}
{"mode":"req/notify","target":{"identity":"Server","meta":{"id":"必填","name":"可选","description":"必填","ip":"可选"},"proxy":{}},"source":{"identity":"Endpoint","meta":{"id":"必填","name":"可选","description":"必填","ip":"可选"},"proxy":{"identity":"Server","meta":{"id":"必填","name":"可选","description":"必填","ip":"可选"}}},"capacity_name":"xxx","output":"JSON","options":{"prompt":"给 Agent 的提示词"}}
```
