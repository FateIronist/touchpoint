# touchpoint-prime.md

---

> **设计（用户专属）**

> **红线规则**：本节仅且只能由用户维护，AI 不得做任何修改——包括改错别字、补条目、调措辞。AI 发现本节有误或需变更，只能向用户报告、由用户亲手修改。违反此规则，本文档失效。

## 架构
    touchpoint 给予 Agent 感知、行动的能力。
    touchpoint 是一类交互渠道，endpoint 是具体交互端点。事件驱动、一切皆能力。
    将周围一切接入 Agent，让 Agent 无处不在。

    能力是一种公共服务，可以对任何人提供，与请求者无关，只与被请求者有关。
    
    Client 是 Agent 的代理，Server 是 Endpoint 的代理，框架、协议作用域在 Client 和 Server，由 Client 和 Server 分别代理处理 Agent 和 Endpoint 的请求，至于 Client - Agent，Server - Endpoint 之间是如何通信的，框架不在乎。
    向 Agent 和 Endpoint 的数据流由能力调用承载，能力调用内部实现通信逻辑。
## 顶层抽象
一共四个角色：
```
Agent：
A < —— > C | 1 : 1
Client：Agent 代理
C < —— > S | 1 : n 
Server：Endpoint 代理
S < —— > E  | 1 : n
Endpoint：
```

对于每一角色：
```
感知：
    存在感知
    能力感知     
行动：
    能力调用
```

## 框架协议
### 框架
- Touchpoint Server 提供以下服务：
    - 上层
      - 服务端自身
        - 服务端的存在感知
        - 服务端的能力感知
        - 服务端的能力调用
      - 端点代理
        - 端点的存在感知
        - 端点的能力感知
        - 端点的能力调用
    - 下层
      - 通信
        - 与客户端
          - 向客户端发送消息
          - 接收客户端发来的消息
- Touchpoint Client 提供以下下服务：
  - Client 对 Agent 具有侵入性，不是完全独立的角色
  - 上层
    - 客户端自身
        - 客户端的存在感知
        - 客户端的能力感知
        - 客户端的能力调用
    - Agent 代理
        - Agent 的存在感知
        - Agent 的能力感知
        - Agent 的能力调用
  - 下层
    - 通信
      - 与服务端
        - 向服务端发送消息
        - 接收服务端发来的消息

### 协议
JSON 数据

mode 决定信息是否需要回复
mode 为 req 时，信息是请求-响应模式，回复内容仍为协议格式
mode 为 notify 时，信息无需回复

error 表示回复失败
error 非空即失败，output 可同时带部分结果
error 结构 {"code":"xxx","message":"xxx","details":{}}，code 为字符串，message 必填，details 可选
基础 code：invalid_input / capacity_not_found / unsupported / denied / failed，能力可扩展更具体的 code

消息中的 Role 只填 identity / meta / state / proxy，其余忽略

基础格式
meta、options 都是可拓展字段，框架仅关注 id、description 和 最终目的是 Agent 的 prompt

{"mode":"req/notify","target":{"identity":"Agent/Client/Server/Endpoint","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"source":{"identity":"Agent/Client/Server/Endpoint","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"capacity_name":"xxx","input":"JSON","error":"可选","options":{"prompt":"给 Agent 的提示词"}}

{"mode":"req","target":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"source":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"capacity_name":"xxx","input":"JSON","options":{"prompt":"给 Agent 的提示词"}}
{"mode":"req/notify","target":{"identity":"Agent/Client/Server/Endpoint","meta":{},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"source":{"identity":"Agent/Client/Server/Endpoint","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"},"proxy":{"identity":"Client/Server","meta":{"id":"可选","name":"可选","description":"可选","ip":"可选"}}},"capacity_name":"xxx","output":"JSON","options":{"prompt":"给 Agent 的提示词"}}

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

## 框架实现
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
    String id;  // 默认UUID自生成，但创建时可指定 id 覆盖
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
// 能力名按 capacity.l1.l2 组织，其中每个被 "." 分割的前缀都是一个 CapacityNode，比如 capacity 下有 capacity.l1，capacity.l1 下有 capacity.l1.l2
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
// 所有能力树默认存在 capacity.perceive.online、capacity.perceive.offline Node，被动能力
// 以下为实例（实现），非独立类声明
  class CapacityNode {
      String name = "capacity.list";
      String description = "根据 name 和 depth 列出能力。需要看能力目录或能力详情时调用。可以先用 name=capacity、depth=2 拿到第一层，再按需查看细节。";
      CapabilityType type = ACTIVE;
      Json input;                 // 输入 schema，AI Tool 格式
      Json output;                // 输出 schema，AI Tool 格式
      CapacityNode parent;
      List<CapacityNode> children;

      Promise<Json> call(Json input, CapacityContext context);      // 先根据 parent 回到根 Node，然后根据 name 和 depth 查找。
  }

  ```
  // input：name 是起始节点全路径，省略即根；depth=1 只返回起始节点本身
  {
    "type": "object",
    "properties": {
      "name":  { "type": "string", "default": "capacity", "description": "起始节点全路径，如 
  capacity.l1" },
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

  ```

// 增加 Node 时会根据 name 同时构建沿路的 FAMLIY Node （不存在则创建）直到叶子节点
  class CapacityTree {
      CapacityNode root;          // root.name 以 "capacity" 开头，type = FAMILY
      Map<String, CapacityNode> index;

      CapacityNode resolve(String capacityName);
      Promise<Json> call(String capacityName, Json input, CapacityContext context);

      void add(CapacityNode);
  }

#### 边界
协议对文件传输只有最低限度的支持
仅支持 base64 和 url 传递，即文本、非流式、非二进制
请求-回复模型的请求回复由底层根据实际协议实现 send_request 返回回复

### Touchpoint Server：
#### 
    - 上层
    - Server 全局变量 Role server_role:{identity:SERVER,meta:{"id":"","name":"xxx","description":"xxx","ip":"xxx",extra:{}},proxy:{},state:,capacityTree:{}}
      - 服务端自身
        - 服务端的存在感知
            Promise<void> online(); 向客户端注册
            Promise<void> offline(); 向客户端注销
            服务端的 RoleRegistry
                端点上线后调用端点 online：端点向服务端同步能力构建端点 Role 的 capacityTree，完成后才算正式注册完成然后调用注册表 register，register 内会写入注册表并调用注册成功钩子，注册成功钩子调用 ClientTransport 向其发送目标为 Agent 的该端点上线信息。
                端点掉线后调用端点 offline：调用注册表 unregister 注销，unregister 注销时先从 RoleRegistry 移除，然后调用 ClientTransport 向其发送目标为 Agent 的该端点的下线信息。
            服务端额外存在 capacity.perceive.endpoints.list 能力，用于返回当前 RoleRegistry
        - 服务端的能力感知
            call("capacity.list", { name: <起始节点全路径，省略即根>, depth: <层数，默认 1> })
        - 服务端的能力调用
            Promise<Json> call(String capacityName, Json input, CapacityContext context);
      - 端点代理
        - 端点的存在感知
            void online(); 向服务端注册
            void offline(); 向服务端注销
        - 端点的能力感知
            服务端的 端点RoleRegistry
                根据端点 id 路由到对应端点 Role 实例，然后调用其 call("capacity.list", {name:"",depth:});
        - 端点的能力调用
            服务端的 端点RoleRegistry
                根据端点 id 路由到对应端点 Role 实例，然后调用其 call(String capacityName, Json input, CapacityContext context);
    - 下层
      - 通信
        - 与客户端
            ClientTransport impl MessageTransport
    - 收发规则
      - 入站：on_request / on_notification 只接受 Client / Agent 来源（Agent 为 Client 代理的会话，必须带 proxy=Client）；校验 source identity/id 非空；source 与 target 同属 Client/Agent 域属自环——请求回 unsupported，通知丢弃
      - 发起：request(msg) / notify(msg) 的 source 取消息里的 Role；Server 源必须本 Server，Endpoint 源必须已注册；校验后写权威 Role
      - target=Server / Endpoint：本地处理；req 走 ACTIVE 分发；notify 进本地通知口子，当前丢弃
      - target=Client / Agent：经 ClientTransport send_request / send_notification

  ### Touchpoint Client：
  ####
      - 上层
      - Client 全局变量 Role client_role:{identity:CLIENT,meta:{"id":"","name":"xxx","descriptio
  n":"xxx","ip":"xxx",extra:{}}}
        - 客户端自身
          - 客户端的存在感知
                客户端的 服务端RoleRegistry
                    服务端注册写入注册表后调用注册成功钩子，钩子内会发送目标为 Agent 的该服务端上线信息
                    服务端注销后，从注册表移除后，调用注销钩子，钩子内会发送目标为 Agent 的该服务端的下线信息
                客户端额外存在 capacity.perceive.servers.list 能力，用于返回当前 RoleRegistry
          - 客户端的能力感知
                call("capacity.list", { name: <起始节点全路径，省略即根>, depth: <层数，默认 1> })
          - 客户端的能力调用
                Promise<Json> call(String capacityName, Json input, CapacityContext context);
        - Agent 代理
          客户端持有的单例 Agent Role
          - Agent 的存在感知
            Agent 的 capacity.perceive.wake 能力，唤醒后被client持有实例（加锁，双层判重）
          - Agent 的能力感知
            客户端持有的单例 Agent Role
              根据 Agent Role 实例，然后调用其 call("capacity.list", {name:"",depth:});
              Agent Role 默认存在 capacity.perceive.wake 和 capacity.perceive.notify 能力，均为主动能力
                capacity.perceive.wake 入参为空，返回执行结果，若成功唤醒或已经唤醒则返回 sessionid
                capacity.perceive.notify 入参为整个 Message，发送给 Agent，无返回值
                具体实现框架不关心
          - Agent 的能力调用
            客户端持有的单例 Agent Role
              根据 Agent Role 实例，然后调用其 call(String capacityName, Json input, CapacityContext context);
      - 收发规则
        - 入站：on_request / on_notification 只接受 Server / Endpoint 来源（Endpoint 为 Server 转发的端点消息，必须带 proxy=Server）；校验 source identity/id 非空；source 与 target 同属 Server/Endpoint 域属自环——请求回 unsupported，通知丢弃
        - 发起：request(msg) / notify(msg) 的 source 取消息里的 Role；Client 源必须本 Client，Agent 源必须是 Client 持有的 Agent；校验后写权威 Role
        - target=Client / Agent：本地处理；req 走 ACTIVE（Agent 先 ensureAgent）；notify 中 Agent 走 wake/notify 投递，Client 走本地通知口子
        - target=Server / Endpoint：经 ServerTransport send_request / send_notification
      - 下层
        - 通信
          - 与服务端
                ServerTransport = MessageTransport

### 实现建议和边界
1. 实现时，Client 可以有多个 Server，但是 Server 只有一个 Client，Server 无需感知有哪些 Client，而是 Server 启动时指定连接那个 Client。
2. Client 内部仅持有唯一 Agent 实例，因此发给该 Client 的目标为 Agent 的消息都会被路由到这个 Agent。
3. 基于上述语义，target：Role 为 Agent 和 Client 时 id 仅作为参考拓展字段，被忽略，发送方不用填写。但target：Server 和 Endpoint 的必填，所有的 source 中也必填，用于标识。
4. Server 本地目标（Server / Endpoint）的 notify 当前只保留路由口子，直接丢弃；本地 req 走 ACTIVE 分发。
5. Server 入站接受 Client / Agent 来源；Client 入站接受 Server / Endpoint 来源；两侧出站 request / notify 的 source 都由消息里的 Role 声明，校验后重写为权威 Role。
6. Client、Server 的本地域分别是 Client/Agent、Server/Endpoint；入站 source 与 target 同域即自环，请求回 unsupported、通知丢弃。
---

> **AI 理解（参考）**

本节是 AI 从整体上对框架的理解：先讲它是什么、为什么这样设计，再讲角色、能力、消息、传输，最后把上线、调用、感知三条链路串起来。供实现参考；与设计节冲突时，以设计节为准。

**整体图景**

touchpoint 是一个面向 Agent 的接入框架：周围的一切——QQ、硬件、手机、服务——都以「角色」的形式接入，每个角色对外暴露一棵「能力树」，并把它上下线的状态告知 Agent。Agent 不需要知道任何底层协议，它只做两件事：读能力树、发消息。框架负责把消息沿代理链传递、把请求变成动作、把结果变成回复、把状态变化变成通知。

一句话：**一切皆角色，角色有身份；一切皆能力，能力是公共服务；一切交互都是消息，消息由传输层承载。**

**一、角色与拓扑**

- 四方：Agent、Client（Agent 代理）、Server（Endpoint 代理）、Endpoint。
- 拓扑：Agent—Client 1:1；Client—Server 1:n；Server—Endpoint 1:n。当前全部经代理链串联，Endpoint 直连 Agent 等特殊路径是展望。
- Server 侧是 n:1：每个 Server 实例启动时绑定一个 Client，不感知其他 Client；一个 Client 仍可连接多个 Server。
- 每个角色都有三件事：存在感知、能力感知、能力调用。
- Client 对 Agent 有侵入性，不是完全独立的角色；Agent 的感知与调用都经由 Client。
- 每个 Client 内部只持有唯一 Agent（Agent—Client 1:1）；Client 可以有多个实例，Agent 的 meta.id 标识会话。
- 能力属于被请求方、与请求者无关；调用谁的能力由目标角色决定。
- 本地角色只创建一次，`meta.id` 创建时生成一次 UUID（或显式指定覆盖）；消息里的角色（`fromInfo`）只复制 id，不重新生成，同一角色的 id 跨消息稳定。

**二、能力：感知与行动的统一单位**

- 每个角色携带一棵能力树，能力名按点分路径组织（capacity / capacity.l1 / capacity.l1.l2），每个前缀都是一个节点，根为 capacity；加节点时沿路缺失的 FAMILY 节点会自动创建。
- 三种能力：ACTIVE 对外可调用；PASSIVE 对外不可调用、可以有入参，由发送方或代理方在本地调用 Node 的 call 生成（不一定非发送方），树中作感知展示；FAMILY 仅分组。
- 内置能力：capacity.list（列能力，name + depth）；capacity.perceive.endpoints.list（Server 列端点注册表）/ capacity.perceive.servers.list（Client 列服务端注册表）；capacity.perceive.online / offline（上下线通知，PASSIVE）；Agent Role 默认另有 capacity.perceive.wake / capacity.perceive.notify（ACTIVE，通信能力：wake 入参为空，成功或已唤醒返回 session id；notify 入参为整条 Message，无返回；具体通信由适配器实现）。
- 能力随角色上下线重建；能力变化不单独通知，随存在变化表达。
- 能力树是能力感知的唯一真相，本地生成也走 Node.call，保证声明 schema 与产出一致。
- 消息里的 capacity_name 就是动作：按点分路径在目标角色的树里定位节点——ACTIVE 由 req 调用，PASSIVE 由本地调用方（发送方或代理方）生成。
- 能力回调统一 `(input, context) => Promise<Json>`：context 给出被调用的 capacity、触发调用的入站 message，以及本条的 reply；reply 里写的 prompt / extra 会进对应消息的 options（请求、回复、通知、被动生成本地消息都适用）。

**三、消息：唯一的交互形态**

- 字段：mode、target（接收方角色）、source（发送方角色）、capacity_name、input（请求）、output（回复）、error、options。
- target、source 双端都标；消息中的 Role 只填 identity / meta / state / proxy，其余忽略。身份、方向、目的全部显式、可感知。
- id 规则：target 为 Agent / Client 时 `meta.id` 仅作参考，单 Client / Server 绑定单 Client 下路由不依赖它，可不填；target 为 Server / Endpoint 时 id 必填；所有 source 的 id 必填，用于标识。
- mode=req：请求-响应交互。请求方发 target=对方、source=自己、input；应答方回 target=请求方、source=自己、output，mode 仍为 req。
- mode=notify：单向，无回复；同样带双端角色。
- 请求与回复的区分不在消息本身，由传输层上下文决定（如 HTTP 的原生回程）。
- error：业务失败放在回复里，非空即失败；code 字符串（基础 invalid_input / capacity_not_found / unsupported / denied / failed，能力可扩展），message 必填、写给 Agent 读，details 可选；output 可带部分结果，以 error 为准。
- meta、options 可扩展；框架关注身份、描述和最终给 Agent 的 prompt。
- prompt 没有归属方：组装请求、回复、通知的任一方都能写；能力执行时通过 context.reply 写。
- 文件仅 base64 / url，文本、非流式、非原始二进制。
- 传输错误（网络、超时、HTTP 失败）不进协议，由底层 reject。

**四、传输：把消息送到，并把回复带回来**

- MessageTransport 四方法：send_request(msg) 返回 Promise<Message>；send_notification(msg) 无返回；on_request(msg) 返回 Promise<Message>（入站请求的回复）；on_notification(msg) 无返回（入站通知）。
- 传输实现屏蔽底层通信：HTTP 下自持 server + client，send 用 client 发送，收到入站请求调 on_request 并把返回值写回响应，收到通知调 on_notification 后回空响应。
- 只考虑带原生回程的传输；配对由传输层负责，消息不带 id。
- Server 侧传输实现按启动配置绑定唯一 Client（Client 可连多个 Server）；SDK 不维护 Client 注册表，Server 不感知其他 Client。
- 协议链路只有 Client ↔ Server 的 MessageTransport；Server ↔ Endpoint 的数据流由端点能力调用承载（call 回调内部通信），Client ↔ Agent 由 Agent Role 的 `capacity.perceive.wake` / `capacity.perceive.notify` 能力承载。

**五、三条链路**

上线：

1. 端点向 Server 注册：Server 用端点信息创建 Role，并按能力描述构建能力树（建完才算注册）；
2. 写入 RoleRegistry，触发注册钩子；
3. 钩子经 ClientTransport 发出通知：source=Endpoint（proxy Server）、target=Agent、capacity_name=capacity.perceive.online；
4. Client 收到后调 Agent Role 的 `capacity.perceive.wake` 唤醒，再调 `capacity.perceive.notify` 投递（notify 入参整条 Message）。

Server 自身上下线同理，但通知的 target=Client：Client 注册/注销 servers 表后，由注册表钩子再发 target=Agent 的通知给 Agent。

下线对称：注销、移出 RoleRegistry、发 capacity.perceive.offline，Client 再投递。

调用：

1. 上层（Agent 适配器）组装 req 消息（target=被请求方、source=Client 或 Agent、capacity_name、input），经 Client 的 ServerTransport 发出；Client 入站按 target 路由：Client / Agent → 本地（Agent 先 `ensureAgent` 懒唤醒、填充持有）；Server / Endpoint 目标只出现在 Client 发起口，入站同域视为自环。
2. 沿代理链逐跳送达，目标角色按 capacity_name 在自己的树里执行；
3. 应答方构造回复（target/source 互换、output、mode 仍 req），沿传输回程送回；
4. 失败时回复带 error，Agent 据此决定重试、换能力或告知用户。

感知：

- 能力感知：对角色调用 capacity.list，用 name + depth 逐层展开；
- 存在感知：对 Server 调用 capacity.perceive.endpoints.list、对 Client 调用 capacity.perceive.servers.list，或接收 capacity.perceive.online / offline 通知。

**六、边界与未定**

- 无原生回程的传输（WS / MQ / 轮询）不在框架范围；
- 文件不做流式，只有 base64 与 url；
- Agent 侧目前只有框架默认的 wake / notify 通信能力；Agent Role 上其余业务能力由适配器实现，框架按 capacity_name 分发；
- Endpoint 直连 Agent 等特殊路径是展望；
- 未定项不影响当前实现。

**七、注意点**

- 消息中的 Role 只填 identity / meta / state / proxy；capacityTree 等只属于本地角色实例。
- target / source 双端必填；方向只通过两端体现，不再有 direction 字段。target 的 Agent / Client id 可省（路由不依赖），Server / Endpoint 与所有 source 的 id 必填。
- mode=req 的请求与回复都是 req；区分靠传输上下文，不要靠消息字段猜。
- 回复 = 两端互换 + output；应答方补自己的角色详情。
- error 非空即失败；output 可与 error 共存，Agent 以 error 为准。
- PASSIVE 外部不可调用，可以有入参；由发送方或代理方在本地生成，本地生成走 Node.call。
- 上下线通知的 source 是发生上下线的角色本身；proxy 在被代理方注册进代理时填充（Client 持有 Agent → proxy=Client；Server 注册 Endpoint → proxy=Server），消息携带，入站不再补。
- 能力树随上下线重建；能力变化不单独通知。
- 文件只有 base64 / url 两种方式，不做流式。
- 传输错误（网络、超时）与业务错误分开；传输错误不进协议。
- 能力回调必须返回 Promise（如端点能力回调内部 WS 通信）；框架在分发处 await；传输始终异步。注册钩子同样返回 `Promise<void>`，注册表 await 完成后才返回。
- 能力回调收到 context：capacity（被调用的节点）、message（触发调用的入站消息，本地调用没有）、reply（写本条消息的 prompt / extra）、role（能力所属的 Role，可用来标识自身发起消息）；主动、被动能力都能用。
- Client 直接持有单例 Agent Role；target=Agent 先 `ensureAgent`（加锁双层判重，唤醒后填充单例）再在 Agent Role 树上按 capacity_name 调用（wake / notify 为框架默认通信能力，其余由适配器实现）；不区分消息里的 session id。
- 转发不吞传输错误：转发分支直接透传 reject，传输错误不进协议；只有本地分发的业务失败才进回复 error。
- Server 四个入口：`on_request/on_notification` 入站只接受 Client / Agent 来源（id 非空；Agent 必须带 proxy=Client），source 与 target 同属 Client/Agent 域属自环（请求回 `unsupported`、通知丢弃）；`request/notify(msg)` 出站用消息里的 source Role 声明发起方，校验后重写权威 Role（Server 必须本 Server，Endpoint 必须已注册）。
- Client 四个入口：`on_request/on_notification` 入站只接受 Server / Endpoint 来源（id 非空；Endpoint 必须带 proxy=Server），source 与 target 同属 Server/Endpoint 域属自环；`request/notify(msg)` 出站 source 声明为 Client 或 Agent（Client 必须本 Client，Agent 必须是持有的 Agent），校验后重写权威 Role。
- Server 发起分流：target=Server/Endpoint 本地处理（req 走 ACTIVE；notify 进 `deliverLocalNotification` 口子，当前丢弃）；target=Client/Agent 经 `clientTransport`。
- Client 发起分流：target=Client/Agent 本地处理（req 走 ACTIVE，Agent 先 `ensureAgent`；notify 中 Agent 走 wake/notify 投递，Client 进 `deliverLocalNotification` 口子，当前丢弃）；target=Server/Endpoint 经 `serverTransport`。

---

> **实现同步（AI 可维护）**

本节是「设计」编译成代码的结果。写本节前先读「设计」，只同步、不扩 scope。

### 角色与能力

#### Role（role.ts）

属性：`identity`、`meta`、`proxy?`、`state`、`capacityTree`

`proxy` 在被代理方注册进代理时填充：Client 持有 Agent → Agent.proxy=Client；Server `registerEndpoint` → Endpoint.proxy=Server。之后消息里的角色副本都带 proxy，入站不再补。

| 方法 | 逻辑 / 调用 |
|---|---|
| `constructor(init, withDefaults)` | 建角色与空树；`meta.id` 缺省时 `randomUUID` 自生成（创建时传 id 覆盖）；默认 `addCapacityList` + `addPerceiveNodes` |
| `static fromInfo(info)` | 递归 `new Role`，不挂默认能力（消息用） |
| `toInfo` / `toJSON` | 导出 identity / meta / state / proxy |
| `online` / `offline` | 改 `state` |
| `call(name, input, context?)` | `await capacityTree.call(name, input, context)` |

#### CapacityNode（capacity.ts）

属性：`name`、`type`、`description`、`input?`、`output?`、`parent?`、`children`、私有 `fn`

| 方法 | 逻辑 |
|---|---|
| `constructor` | 存字段与 `fn` |
| `call(input?, context?)` | FAMILY / 无 handler → 抛错；补 `capacity` 与空 `reply` 后执行 handler（handler 必须返回 Promise，call await） |
| `toJson` | 组装 name / description / type / input / output |

#### 能力上下文（capacity.ts）

- `CapacityContext`：`capacity?`（节点 call 时填入）、`message?`（触发本次调用的入站消息）、`reply: Option`（行为在这里写 prompt / extra）、`role?`（被调用能力所属 Role；`Role.call` / `dispatchTo` 填入）。
- `CapacityFn = (input, context) => Promise<Json>`：实现方回调，必须返回 Promise。
- 回复 options 合并：请求 options 打底、reply 覆盖；合并见 `message.ts` 的 `mergeOptions` / `buildReply`。

#### CapacityTree（capacity.ts）

属性：`root`、私有 `index`（name → node）

| 方法 | 逻辑 / 调用 |
|---|---|
| `constructor` | 建根节点 capacity（FAMILY） |
| `add(node)` | 按 name 自动创建沿路缺失的 FAMILY 中间节点（不存在则创建），直到叶子；写 children + index |
| `resolve(name)` | `index.get` |
| `call(name, input, context?)` | `resolve` → `await node.call(input, context)`；缺失抛错 |
| `list(name, depth)` | 从起始节点按 `children` 收集，depth=1 只返回自身 |

#### Agent 默认能力（capacity.ts）

`addAgentCapabilities(tree, { wake, notify })` 向能力树挂两个 ACTIVE 节点：

| 节点 | 入参 / 返回 | 实现 |
|---|---|---|
| `capacity.perceive.wake` | 无入参；返回 handler 结果（成功或已唤醒返回 session id） | `await handlers.wake()` |
| `capacity.perceive.notify` | 入参整条 Message；无返回 | `await handlers.notify(message)` |

具体唤醒与投递方式由适配器传入的 handler 决定，框架只负责调用；handler 必须返回 Promise。

### 注册表

#### RoleRegistry（registry.ts）

属性：私有 `roles`（Map）、`onRegister?`、`onDispose?`（钩子返回 `Promise<void>`）

| 方法 | 逻辑 / 调用 |
|---|---|
| `register(role)` | `requireRoleId` → `roles.set`（重复覆盖）→ `await onRegister` → 返回 `Promise<void>` |
| `unregister(id)` | 存在则 `roles.delete` → `await onDispose`；不存在静默返回；返回 `Promise<void>` |
| `get` / `list` | 查询 |

### 角色服务

#### TouchpointServer（server.ts）

属性：`role`、`endpoints`、`clientTransport`（宿主传输：实现按设计绑定唯一 Client；SDK 不维护 Client 注册表）

| 方法 | 逻辑 / 调用 |
|---|---|
| `constructor(clientTransport, meta)` | 建 Server 角色 → `addPerceiveList('capacity.perceive.endpoints.list')`（端点条目带 proxy=Server）→ `endpoints` 钩子 → `announce`；Server↔Endpoint 无框架传输 |
| `online` / `offline` | `role.online/offline` → `await announce`；返回 `Promise<void>` |
| `call(name, input, context?)` | `await role.call(name, input, context)` |
| `registerEndpoint(meta, capacities)` | `meta.id` 校验 → 创建端点 Role（离线，proxy=Server，注册进代理时填充）→ 按描述 `capacityTree.add` 构建能力树 → `role.online()` + `await endpoints.register`（钩子发上线通知）→ 返回 `Promise<Role>`；树构建失败则不注册 |
| `unregisterEndpoint(id)` | `role.offline()` → `await endpoints.unregister`（钩子发下线通知）；返回 `Promise<void>` |
| `on_request(msg)` | `sourced` 后 `inboundSourceError`：source 非 Client / Agent → `denied`；id 空 → `invalid_input`；Agent 必须带 proxy=Client；source 与 target 同属 Client/Agent 域 → `unsupported`。合法走 `routeRequest` |
| `on_notification(msg)` | 同上校验；不合法直接丢弃；合法走 `routeNotification` |
| `request(msg)` | `authoritativeSource(msg.source)`：Server 必须本 Server id；Endpoint 必须已注册；校验后重写权威 Role → `sourced` → `routeRequest` |
| `notify(msg)` | 同上 → `routeNotification` |
| 私有 `sourced(msg, source, mode)` | 复制 source 为纯 Role，强制 mode；四个入口共用 |
| 私有 `inboundSourceError(msg)` | 入站 source 校验：Client / Agent 来源、id 非空、Agent proxy=Client、同域自环检查；返回 `TouchpointError` 或 undefined |
| 私有 `authoritativeSource(declared)` | 出站 source 校验并返回权威 Role：Server → `this.role`；Endpoint → 注册表 Role；其他 `denied` |
| 私有 `routeRequest(msg)` | 自环守卫 → target Server → `dispatchTo(自身)`；Endpoint → `dispatchTo(端点)`；Client / Agent → `clientTransport.send_request`（传输错误 reject，不进协议） |
| 私有 `routeNotification(msg)` | 自环丢弃 → target Server/Endpoint → `deliverLocalNotification`（当前丢弃）；Client/Agent → `clientTransport.send_notification` |
| 私有 `deliverLocalNotification(msg)` | 本地通知投递口；当前无本地接收者模型，直接丢弃（TODO） |
| 私有 `dispatchTo(role, msg)` | `capacityTree.resolve` → 只允许 ACTIVE → `await node.call(msg.input, { message, reply })`（回调可内部通信）→ `buildReply`（应答方 Role 自带 proxy，合并 reply 的 options）；异常 `buildErrorReply` |
| 私有 `buildReply` / `buildErrorReply` | 用 `message.ts` 的 `buildReply`：两端互换、错误走 `toMessageError`、合并 reply options |
| 私有 `announce(role, capacityName)` | passive 节点 `await node.call(roleEntry, { reply })` → `buildPresence` → `clientTransport.send_notification`（target：Server 自身 → Client，端点 → Agent；source 自带 proxy） |

#### TouchpointClient（client.ts）

属性：`role`、`servers`（`RoleRegistry`）、`serverTransport`、私有 `agentRole`、私有 `agent?`（单例持有）、私有 `agentLock`

| 方法 | 逻辑 / 调用 |
|---|---|
| `constructor(serverTransport, agentRole, meta)` | 建 Client 角色 → `addPerceiveList('capacity.perceive.servers.list')` → `servers` 钩子 → 暂存 `agentRole`，并填 `agentRole.proxy = Client`（注册进代理时）；首次访问时懒唤醒并填充单例 `agent`；Agent↔Client 无框架传输 |
| `on_request(msg)` | `sourced` 后 `inboundSourceError`：source 非 Server / Endpoint → `denied`；id 空 → `invalid_input`；Endpoint 必须带 proxy=Server；source 与 target 同属 Server/Endpoint 域 → `unsupported`。合法走 `routeRequest` |
| `on_notification(msg)` | 同上校验；不合法直接丢弃；target=Client → `void handleClientNotification`（上下线注册/注销，其余进 `deliverLocalNotification` 当前丢弃）；target=Agent → `void deliverToAgent`；其余本地域自环已丢弃 |
| `request(msg)` | `authoritativeSource(msg.source)`：Client 必须本 Client id；Agent 必须是持有的 Agent id；校验后重写权威 Role → `sourced` → `routeRequest` |
| `notify(msg)` | 同上 → `routeNotification` |
| 私有 `sourced(msg, source, mode)` | 复制 source 为纯 Role，强制 mode；四个入口共用 |
| 私有 `inboundSourceError(msg)` | 入站 source 校验：Server / Endpoint 来源、id 非空、Endpoint proxy=Server、同域自环检查 |
| 私有 `authoritativeSource(declared)` | 出站 source 校验：Client → `this.role`；Agent → 持有的 `agentRole`（proxy=Client）；其他 `denied` |
| 私有 `ensureAgent()` | 双层判重 + 加锁：已持有直接返回；否则链到 `agentLock` 串行，锁内复查 → `agentRole.call("capacity.perceive.wake")` → 填充 `agent` |
| 私有 `routeRequest(msg)` | target Client → `dispatchTo(自身)`；Agent → `ensureAgent` → `dispatchTo(Agent Role)`（失败 → `buildErrorReply`）；Server / Endpoint → `serverTransport.send_request`（传输错误 reject） |
| 私有 `routeNotification(msg)` | target Agent → `deliverToAgent`；Client → `deliverLocalNotification`（当前丢弃）；Server / Endpoint → `serverTransport.send_notification` |
| 私有 `deliverLocalNotification(msg)` | 本地通知投递口；当前直接丢弃（TODO） |
| 私有 `dispatchTo(role, msg)` | 同 Server：resolve → ACTIVE 守卫 → `await node.call(msg.input, { message, reply, role })` → `buildReply`（Agent Role 自带 proxy=Client，合并 reply 的 options）；异常 `buildErrorReply` |
| 私有 `buildReply` / `buildErrorReply` | 用 `message.ts` 的 `buildReply`：两端互换、错误走 `toMessageError`、合并 reply options |
| `call(name, input, context?)` | `await role.call(name, input, context)` |
| 私有 `announce(role, capacityName)` | passive 节点 `await this.role.call(capacityName, roleEntry(role), { reply })` → `buildPresence` → `deliverToAgent` |
| 私有 `deliverToAgent(msg)` | `ensureAgent` → target 换成注册表里的 Agent Role（自带 proxy=Client）→ `call("capacity.perceive.notify", 整条 Message, { message, reply })`（串行） |

### 错误与公共件

#### TouchpointError（protocol.ts）

属性：`code`、`details?`；`constructor(code, message, details?)`

#### 接口与工具

- 接口：`MessageTransport`（`send_request` / `send_notification` / `on_request` / `on_notification`）、`EndpointCapacity`、`AgentCapabilityHandlers`（wake / notify，返回 Promise）、`CapacityContext`（capacity / message / reply / role）、`Meta`、`Option`、`MessageError`、`Message`、`RoleInfo`、`RoleInit`、`CapacityNodeInit`
- 类型：`MessageMode`、`RoleIdentity`、`RoleState`、`CapabilityType`、`ClientTransport` / `ServerTransport`、`RoleHook`（返回 `Promise<void>`）、`CapacityFn`（必须返回 Promise）、Json 系列、错误码
- 工具：`roleEntry`、`requireRoleId`、`addCapacityList`、`addPerceiveNodes`、`addPerceiveList`、`addAgentCapabilities`、`mergeOptions`、`buildReply`、`buildPresence`、`toMessageError`、`isJsonObject`

- 协议链路只有 Client ↔ Server 的 `MessageTransport`；到 Agent 的数据流 = 调 Agent Role 的 `capacity.perceive.wake` / `notify`（notify 入参整条 Message）；到 Endpoint 的数据流 = 调其 ACTIVE 能力，call 回调内部完成通信。
- 能力回调统一 `(input, context) => Promise<Json>`；`context` 提供 `capacity` / `message` / `reply`，回复 options = 请求 options 打底、reply 覆盖；通知与被动能力的本地生成同样带 reply 槽。
- Client 直接持有单例 Agent Role；Agent 目标的请求/通知先 `ensureAgent`（加锁、双层判重，唤醒后填充单例）再分发。
- 转发不吞传输错误：转发分支直接透传 reject；只有本地分发的业务失败才进回复的 `error`。
- 入站请求与通知都按 target 路由：target=自己 → 本地处理；target=别人 → 经框架传输或目标角色能力调用转发（不看 source）。
- 端点注册一步完成：`registerEndpoint(meta, capacities)` 创建 Role、构建能力树后才注册并发上线通知；树构建失败则不注册。
- id 规则：target=Agent / Client 时 `meta.id` 可省略（单 Client / Server 绑定单 Client 路由不依赖）；target=Server / Endpoint 必填；source 必填——本地角色只创建一次，id 在创建时生成一次（或显式指定），消息里的角色用 `fromInfo` 复制，不重新生成。
- Server 不维护 Client 注册表；传输实现按启动配置绑定唯一 Client，Client 可连多个 Server。
- 入站来源对称：Server 接受 Client / Agent（Agent 带 proxy=Client），Client 接受 Server / Endpoint（Endpoint 带 proxy=Server）；两侧出站 `request/notify` 的 source 取消息里的 Role，校验后重写权威 Role；本地 notify 当前进 `deliverLocalNotification` 丢弃。

链路调用逻辑见 [`reference/html/touchpoint-chain.html`](./reference/html/touchpoint-chain.html)。

### 实现方职责

框架已提供、实现方**不要重写**：协议模型（`Message` / `Role` / `CapacityTree`）、`RoleRegistry`、`TouchpointClient` / `TouchpointServer` 的入站路由、分发与 buildReply 骨架。

实现方**必须实现 / 重写**的部分：

| 项 | 入口 | 说明 |
|---|---|---|
| Agent Role 的 wake / notify 回调 | `addAgentCapabilities(tree, handlers)` | 怎么唤醒 Agent、怎么把整条 Message 交给 Agent，由适配器决定（框架只负责调用）；handler 必须返回 Promise |
| 端点能力回调 | `registerEndpoint(meta, capacities[].call)` | call 内部完成与端点的真实通信（如 WS 请求/回复）；必须返回 Promise，可读 context 的 capacity / message，并写 reply |
| Client ↔ Server 传输 | 实现 `MessageTransport` 四方法 | 具体协议自选（HTTP / WS / event-center / 进程内），配对由该传输层负责 |
| 业务能力 | 各角色 `capacityTree.add` | 默认只有 `capacity.list` 与 `capacity.perceive.*`；业务能力由实现方挂载，回调返回 Promise |
| 生命周期入口 | `server.online / offline`、`registerEndpoint / unregisterEndpoint` | 上线、下线、端点注册与注销的调用时机由宿主适配器触发 |
| Agent 消费侧 | 上层适配器 | 读能力树、组装并发送 `Message` |
| TouchpointClient / TouchpointServer | 可继承或重写 | 二者是模板：部署形态不同（接入多个传输、多 Client 实例等）时按需重写，协议语义保持不变 |

---

> **依赖**

---

> **配置**

---

> **修订记录**

谁、何时、改了哪个部分、一句概括。设计部分的修改只有用户能记。

1. 2026-12-02 AI：实现同步——`Message` 增加 `type` 字段（req / notify）。
2. 2026-12-02 AI：实现同步——`Message` 字段 `type` 改名 `mode`，枚举 `MessageType` 改名 `MessageMode`。
3. 2026-12-02 AI：实现同步——通信层接口更新为 `MessageTransport`（send_request / send_notification / receive，参数 `msg`）。
4. 2026-12-02 AI：实现同步——`receive` 改名 `onMessage`，req 的回复在 onMessage 内实现。
5. 2026-12-02 AI：实现同步——`Message` 对齐设计：去掉 `direction` / `role`，改为 `target` / `source` 双角色。
6. 2026-12-02 AI：实现同步——`Message` 增加可选 `error` 字段（`MessageError`：code / message / details）。
7. 2026-12-02 AI：实现同步——感知对齐设计（`capacity.perceive.list` / `capacity.perceive.online` / `capacity.perceive.offline`）；`endpointId` 改为 `target.meta.id` / `source.meta.id`；事件模型补 `error`。
8. 2026-12-02 AI：新增「AI 理解（参考）」节；实现同步移除能力变化行（能力随上下线重建）。
9. 2026-12-02 AI：重写「AI 理解」节为整体框架理解（角色、能力、消息、传输、三条链路、边界）。
10. 2026-12-03 AI：实现同步——注册表规划对齐设计（RoleRegistry + CapacityTree），感知查询输出形状统一。
11. 2026-12-03 AI：实现同步——角色 call 同步化；入站统一 handleMessage；Client Agent 代理按 TODO 不实现；新增 Endpoint 侧上线/下线入口。
12. 2026-12-03 AI：实现同步——MessageTransport 改为四方法（send_request / send_notification / on_request / on_notification），角色实现两个入站回调。
13. 2026-12-03 AI：实现同步——入站分发补全（Server 管自身/端点，Client 管自身/Agent）；通知按 target 分流。
14. 2026-12-03 AI：实现同步——Client 入站 target=Agent 改为返回未实现错误（不转发 AgentTransport）。
15. 2026-12-03 AI：实现同步——Client 入站分发与 Server 对称（handleRequest → dispatchTo(role) → buildReply / buildErrorReply）。
16. 2026-12-03 AI：实现同步——改为类与方法调用关系清单（按当前代码逐类同步）。
17. 2026-12-03 AI：实现同步——新增链路调用逻辑 HTML（reference/html/touchpoint-chain.html）并在节末引用。
18. 2026-12-03 AI：实现同步——入站转发改为按 target 路由（不再看 source）；上下线通知 target 按角色区分（Server→Client、Endpoint→Agent）。
19. 2026-12-03 AI：实现同步——入站请求按 target 转发（Client：Agent→AgentTransport、Server/Endpoint→ServerTransport；Server：Client/Agent→ClientTransport）；转发≠能力实现，Agent 能力仍在外。
20. 2026-12-03 AI：实现同步——端点注册改为 Server 代理：registerEndpoint 创建 Role、syncEndpointCapabilities 构建能力树后才正式注册；移除 TouchpointEndpoint / EndpointHost。
21. 2026-12-03 AI：实现同步——`registerEndpoint` 去掉 descriptor 包装，直接收 `meta`；注册不走 Message 协议（Server↔Endpoint 通信不在框架内）。
22. 2026-12-03 AI：实现同步——端点注册合并为一步：`registerEndpoint(meta, capacities)` 建 Role + 能力树后直接注册；移除 `syncEndpointCapabilities` 与 pending 暂存。
23. 2026-12-03 AI：实现同步——协议作用域收口 Client↔Server；Client 增 Agent 注册表与 Agent Role 默认 `wake` / `notify`；Server 去 `endpointTransport`；`call` 改 `Promise<Json>`，dispatch / announce await。
24. 2026-12-03 AI：实现同步——`CapacityTree.add` 按 name 自动创建沿路缺失的 FAMILY 节点（不存在则创建）直到叶子；AI 理解与测试同步。
25. 2026-12-03 AI：实现同步——角色注册表列表能力拆名：Server 用 `capacity.perceive.endpoints.list`、Client 用 `capacity.perceive.servers.list`；`addPerceiveList` 改为按名参数化。
26. 2026-12-03 AI：实现同步——Client Agent 单例懒注册：`agents` 注册表容量 1；构造时不注册，首次 Agent 请求/投递经 `ensureAgent` 加锁双层判重、唤醒（`capacity.perceive.wake`）后入表；`RoleRegistry` 增加 `maxSize`。
27. 2026-12-03 AI：实现同步——节末新增「实现方职责」，标注框架已提供（勿重写）与实现方必须实现 / 重写的部分。
28. 2026-12-03 AI：按最新设计复审——AI 理解补 wake / notify 入参与返回值、调用链补 `ensureAgent`、边界改为「Agent 业务能力由适配器实现」；实现同步新增「Agent 默认能力」小节、补 `addAgentCapabilities` / `AgentCapabilityHandlers`、Client 入站标注单例忽略 session id。
29. 2026-12-03 AI：实现同步——能力调用统一 `(input, context) => Promise<Json>`：新增 `CapacityContext`（capacity / message / reply），call 全线双参数；回复 options 合并 reply（请求打底、reply 覆盖）；`message.ts` 提供 `mergeOptions` / `buildReply` / `buildPresence`。
30. 2026-12-03 AI：实现同步——Client 去 Agent 注册表、改单例字段持有；注册表钩子 `Promise<void>` 且 await；Server 生命周期与注册改 async；转发分支透传传输错误；Client / Server 增出站 `request` / `notify` helper。
31. 2026-12-04 AI：实现同步——Client 角色 `meta.id` 缺省时 `randomUUID` 自动生成（与 Server 一致）。
32. 2026-12-04 AI：实现同步——id 生成统一收敛到 Role 构造：本地角色 `meta.id` 缺省 `randomUUID`、传入覆盖，`fromInfo` 不生成；Client / Server 去掉各自的 id 生成逻辑。
33. 2026-12-04 AI：实现同步——proxy 改为代理方动态补：端点 Role 注册不预置 proxy；Server 在入站 `decorate`、回复、announce、endpoints.list 时补 proxy=Server；Client 在 Agent 回复与投递时补 proxy=Client；新增 `withProxy`。
34. 2026-12-04 AI：按设计「实现建议和边界」同步——Client 可多 Server、Server 绑定单 Client 且不感知其他 Client；target=Agent / Client 的 id 可省，Server / Endpoint 与所有 source 的 id 必填；AI 理解 / 实现同步 / HTML 同步。
35. 2026-12-04 AI：复审实现同步与 HTML——补 Server 属性「传输绑定单 Client」、Server 入站 Client / Agent 目标忽略 id、HTML 不变量「Server 绑定单 Client」。
36. 2026-12-04 AI：澄清 id 生成时机——本地角色只创建一次，id 生成或指定一次；消息里的角色 `fromInfo` 只复制不重新生成，同一 source 的 id 跨消息稳定。
37. 2026-12-04 AI：AI 理解纠正 PASSIVE 口径——可以有入参，由发送方或代理方在本地生成（不一定非发送方）；同步三处措辞。
37. 2026-12-04 AI：Server 入站自环防护——source=Client 且 target=Client/Agent 的请求回 `unsupported`、通知丢弃；实现同步 / AI 理解 / HTML 同步，新增 2 个测试。
38. 2026-12-04 AI：proxy 改为注册时填充——Client 持有 Agent 时填 `Agent.proxy=Client`；Server `registerEndpoint` 填 `Endpoint.proxy=Server`；移除动态 `withProxy` / `decorate`，入站不补；实现同步、AI 理解、HTML、测试同步。
39. 2026-12-04 AI：Server source/路由收敛——入站只接受 Client 来源；出站 `request/notify` 用消息 source Role 校验并重写权威 Role；routeRequest/routeNotification 统一本地/对端分流；本地 notify 进 `deliverLocalNotification` 当前丢弃；实现同步 / AI 理解 / HTML / 测试同步（42 个用例）。
40. 2026-12-04 AI：`CapacityContext` 增加 `role`（被调用能力所属 Role，由 `Role.call` / `dispatchTo` 填入）；设计、实现同步、AI 理解、HTML、测试同步（43 个用例）；设计补充 Client 侧收发规则（代码待实现）。
41. 2026-12-04 AI：Client / Server 收发对称——Server 入站接受 Client / Agent（Agent proxy=Client）；Client 入站接受 Server / Endpoint（Endpoint proxy=Server）；Client request/notify 的 source 由消息声明 Client/Agent 并重写权威 Role；Client 实现 routeRequest / routeNotification 与本地 notify 口子；设计、实现同步、AI 理解、HTML v2、测试同步（45 个用例）。
42. 2026-12-04 AI：Client 本地通知对齐 Server——`handleClientNotification` 的非上下线通知进 `deliverLocalNotification` 后丢弃；AI 理解 / 实现同步 / HTML v2 同步。
