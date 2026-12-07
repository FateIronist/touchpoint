# Touchpoint

Touchpoint 是一个面向 Agent 的接入框架：把周围的一切以「角色」的形式接入 Agent，让 Agent 获得感知与行动的能力。本包是它的 SDK 实现——与插件、传输方式无关，只包含协议模型与 Server / Client 模板。

## 它解决什么

Agent 能接触的东西越来越多——QQ、硬件、手机、各种服务——但每样东西的协议、鉴权、寻址方式都不同。Touchpoint 的做法是：

- 把每个接入方抽象成**角色**，角色有稳定的身份（identity / id / proxy 链）；
- 让每个角色对外暴露一棵**能力树**，能力是唯一的行动单位；
- 用**消息**作为唯一的交互形态，请求、回复、通知都是同一种数据结构；
- 上下线、调用结果、状态变化都变成消息，Agent 只需要读能力树、发消息。

一句话：**一切皆角色，角色有身份；一切皆能力，能力是公共服务；一切交互都是消息，消息由传输层承载。**

## 角色

四方，通过代理链串联：

```text
Agent ── Client ── Server ── Endpoint
       1:1      1:n       1:n
```

| 角色 | 职责 |
|---|---|
| Agent | 消费方：读能力树、发请求 |
| Client | Agent 代理：维护 Server 注册表、直接持有单例 Agent；请求按 target 转发；通知经 Agent Role 的 wake / notify 能力投递；首次访问时唤醒并填充单例 |
| Server | Endpoint 代理：维护端点注册表与自身能力树，路由请求 |
| Endpoint | 具体设备 / 服务：向 Server 注册并同步能力；Server 负责创建端点 Role 与能力树 |

每个角色都有三件事：存在感知、能力感知、能力调用。当前四方以代理链为主，Endpoint 直连 Agent 等特殊路径是展望。

## 消息

消息是唯一的交互形态：`mode`（req / notify）、`target`（接收方角色）、`source`（发送方角色）、`capacity_name`、`input`、`output`、`error`、`options`。

- `mode=req`：请求-响应。请求与回复都是 req，两端角色互换、`input` → `output`；区分由传输层上下文决定，消息不带 id。
- `mode=notify`：单向通知，无需回复。
- 业务失败放在回复的 `error` 里（code / message / details）；传输错误由底层 reject。

## 能力

能力是公共服务：与请求者无关，只与被请求者有关。能力树按点分路径组织（capacity / capacity.l1 / capacity.l1.l2），每个前缀都是一个节点：

| 类型 | 含义 |
|---|---|
| ACTIVE | 对外可调用 |
| PASSIVE | 对外不可调用，由发送方本地生成，树中仅作感知展示 |
| FAMILY | 只作分组 |

内置能力：`capacity.list`（列能力）、`capacity.perceive.endpoints.list`（Server 列端点注册表）、`capacity.perceive.servers.list`（Client 列服务端注册表）、`capacity.perceive.online` / `offline`（上下线通知）；Agent Role 默认另有 `capacity.perceive.wake` / `notify`（ACTIVE，通信能力：wake 唤醒 Agent，notify 投递整条 Message）。

能力回调统一为 `(input, context) => Promise<Json>`：`context` 提供被调用的 `capacity`、触发的入站 `message`（本地调用没有）和 `reply`；`reply` 里写的 prompt / extra 会合并进对应消息的 options（请求、回复、通知都适用）。

## 传输

传输只负责把消息送到、把回复带回来：

- `send_request(msg)`：发出请求并等待对应回复；
- `send_notification(msg)`：发出通知，不等回复；
- `on_request(msg)`：入站请求，返回回复；
- `on_notification(msg)`：入站通知，无回复。

只考虑带原生回程的传输（HTTP / event-center / 进程内），配对由传输层负责；协议链路只有 Client ↔ Server 一条 `MessageTransport`。

Server ↔ Endpoint 的数据流由端点能力调用承载（call 回调内部通信），Client ↔ Agent 由 Agent Role 的 `capacity.perceive.wake` / `notify` 能力承载。测试用的进程内传输在 `tests/` 内，不随包导出。

## 链路

- **上线**：Server 由实现方显式 `online()`（构造与传输订阅不产生 presence）→ Endpoint 向 Server 注册并同步能力树（要求 Server 已 online）→ Server 经 ClientTransport 通知 → Client 调 Agent Role 的 wake / notify 投递（首次投递先唤醒并填充单例 Agent）。
- **调用**：上层组装 req 消息经 Client 的 ServerTransport 发出 → Server 路由到本地能力或端点（端点能力回调内部通信）→ 回复沿传输回程返回；Client 入站按 target 路由（Server / Endpoint → ServerTransport，Agent → 唤醒后经 Agent Role 的能力调用）。
- **感知**：读能力树（capacity.list）、查端点 / 服务端注册表（capacity.perceive.endpoints.list / capacity.perceive.servers.list）、接收上下线通知。

## 边界

- 不做文件流式传输：文件只有 base64 与 URL 引用两种形态；
- 不依赖 Cordis / DSH 插件，是纯 SDK；
- 未定项：Agent 的反向能力（供其他角色调用）、Endpoint 直连路径仍是 TODO / 展望。

## 快速开始

```bash
pnpm install
pnpm test
pnpm build
```

最小用法见 `tests/touchpoint.test.ts`；协议与设计见 `docs/design/touchpoint-prime.md`。
