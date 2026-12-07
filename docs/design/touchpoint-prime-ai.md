# touchpoint-prime-ai.md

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
- 内置能力：capacity.list（列能力，name + depth）；capacity.perceive.role.info（ACTIVE，返回 { detail }，默认取 meta.description，可由同名同类型能力覆盖）；capacity.perceive.endpoints.list（Server 列端点注册表）/ capacity.perceive.servers.list（Client 列服务端注册表）；capacity.perceive.online / offline（上下线通知，PASSIVE）；Agent Role 默认另有 capacity.perceive.wake / capacity.perceive.notify（ACTIVE，通信能力：wake 入参为空，成功或已唤醒返回 session id；notify 入参为整条 Message，无返回；具体通信由适配器实现）；Endpoint 默认另有 capacity.notify.agent（PASSIVE，把端点原始事件构造为发向 Agent 的载荷）。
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

端点 → Agent 的通知：

1. 端点收到事件，先本地调用 `capacity.notify.agent`（PASSIVE）：入参为原始事件，返回投递给 Agent 的载荷，reply.prompt 进入通知 options；
2. 端点以自身 Role 为 source、Agent 为 target、capacity_name=`capacity.notify.agent` 构造 notify 消息，交给 Server；
3. Server 校验 source 后经 ClientTransport 发往 Client；Client 按 target=Agent 调 `capacity.perceive.wake` / `capacity.perceive.notify` 投递。

上线：

1. 端点向 Server 注册：Server 必须已被实现方显式 `online()`；然后 Server 用端点信息创建 Role，并按能力描述构建能力树（建完才算注册）；
2. 写入 RoleRegistry，触发注册钩子；
3. 钩子经 ClientTransport 发出通知：source=Endpoint（proxy Server）、target=Agent、capacity_name=capacity.perceive.online；
4. Client 收到后调 Agent Role 的 `capacity.perceive.wake` 唤醒，再调 `capacity.perceive.notify` 投递（notify 入参整条 Message）。

Server 自身上下线同理，但构造与传输订阅都不产生 presence，必须由实现方显式调用 `online()` / `offline()`；通知的 target=Client：Client 注册/注销 servers 表后，由注册表钩子再发 target=Agent 的通知给 Agent。

下线对称：注销、移出 RoleRegistry、发 capacity.perceive.offline，Client 再投递。

调用：

1. 上层（Agent 适配器）组装 req 消息（target=被请求方、source=Client 或 Agent、capacity_name、input），经 Client 的 ServerTransport 发出；Client 入站按 target 路由：Client / Agent → 本地（Agent 先 `ensureAgent` 懒唤醒、填充持有）；Server / Endpoint 目标经传输发出。
2. 沿代理链逐跳送达，目标角色按 capacity_name 在自己的树里执行；
3. 应答方构造回复（target/source 互换、output、mode 仍 req），沿传输回程送回；
4. 失败时回复带 error，Agent 据此决定重试、换能力或告知用户。

感知：

- 能力感知：先对角色调用 capacity.perceive.role.info 看角色详情，再调用 capacity.list 用 name + depth 逐层展开；
- 存在感知：对 Server 调用 capacity.perceive.endpoints.list、对 Client 调用 capacity.perceive.servers.list，或接收 capacity.perceive.online / offline 通知。

**六、边界与未定**

- 无原生回程的传输（WS / MQ / 轮询）不在框架范围；
- 文件不做流式，只有 base64 与 url；
- 本地 notify 接收者模型未建：Server 的 Server/Endpoint 目标、Client 的 Client 目标 notify 当前丢弃；对应 req 已支持本地分发；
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
- CapacityTree.add 同名同类型时静默覆盖，旧节点子节点迁移到新节点；同名不同类型拒绝。实现方用同名 ACTIVE 能力覆盖 capacity.perceive.role.info 写角色详细描述。
- 文件只有 base64 / url 两种方式，不做流式。
- 传输错误（网络、超时）与业务错误分开；传输错误不进协议。
- 能力回调必须返回 Promise（如端点能力回调内部 WS 通信）；框架在分发处 await；传输始终异步。注册钩子同样返回 `Promise<void>`，注册表 await 完成后才返回。
- 能力回调收到 context：capacity（被调用的节点）、message（触发调用的入站消息，本地调用没有）、reply（写本条消息的 prompt / extra）、role（能力所属的 Role，可用来标识自身发起消息）；主动、被动能力都能用。
- Client 直接持有单例 Agent Role；target=Agent 先 `ensureAgent`（加锁双层判重，唤醒后填充单例）再在 Agent Role 树上按 capacity_name 调用（wake / notify 为框架默认通信能力，其余由适配器实现）；不区分消息里的 session id。
- 转发不吞传输错误：转发分支直接透传 reject，传输错误不进协议；只有本地分发的业务失败才进回复 error。
- 本地域内双向通信合法：Server 的 Server/Endpoint、Client 的 Client/Agent；req 保留（本地分发），notify 当前丢弃（本地通知接收口子未建）。
- 传输入站若 Server 收到 source 与 target 同属 Client/Agent 域、Client 收到同属 Server/Endpoint 域的消息，属传输错误（消息不该跨端），直接丢弃；不按自环处理。
- Server 四个入口：`on_request/on_notification` 入站只接受 Client / Agent 来源（id 非空；Agent 必须带 proxy=Client）；`request/notify(msg)` 出站用消息里的 source Role 声明发起方，校验后重写权威 Role（Server 必须本 Server，Endpoint 必须已注册）。
- Client 四个入口：`on_request/on_notification` 入站只接受 Server / Endpoint 来源（id 非空；Endpoint 必须带 proxy=Server）；`request/notify(msg)` 出站 source 声明为 Client 或 Agent（Client 必须本 Client，Agent 必须是持有的 Agent），校验后重写权威 Role。
- Server 发起分流：target=Server/Endpoint 本地处理（req 走 ACTIVE；notify 进 `deliverLocalNotification` 口子，当前丢弃）；target=Client/Agent 经 `clientTransport`。
- Client 发起分流：target=Client/Agent 本地处理（req 与 notify 共用 `ensureAgent`；req 调指定 ACTIVE 能力，notify 走 `capacity.perceive.notify` 投递；Client 进 `deliverLocalNotification` 口子，当前丢弃）；target=Server/Endpoint 经 `serverTransport`。
