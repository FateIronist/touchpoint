# Touchpoint Family Versioning

本文件规定 touchpoint 家族所有包的版本号与兼容规则。

## 1. 适用范围

家族成员：

- `@fate-ironist/touchpoint`（协议 SDK，提供能力）
- `@fateironist/dsh-touchpoint`（DSH 接入层，Client / Server / 传输）
- 触点插件：`dsh-qq-bot`、`dsh-qq-napcat`、`dsh-folotoy-passport`、未来的 `dsh-mobile-use`
- `dsh-companion-bot`（touchpoint Client 的宿主，属于客户端成员）

## 2. 版本号格式

版本号为三个非负整数：

```text
A.B.C
```

每一位都可以是任意整数，例如 `0.1.0`、`0.23.108`、`1.108.23`。不要把它当成普通 semver 的“只能 0/1”限制；按数字比较。

| 位 | 名称 | 含义 |
|---|---|---|
| A | 大版本 | 范围大的更新；不同 A 属于不同的大版本线 |
| B | 小版本 | 兼容颗粒度；**同一大版本线下，必须 A.B 相同才能共存** |
| C | patch | bugfix；不新增能力、不改协议；可以各自不同 |

## 3. 兼容规则

1. **共存必须同 A + 同 B**。
2. 同 A、不同 B：默认不兼容，不能假设可以混用。
3. 不同 A：不同的大版本线，默认不共存。
4. 同 A、同 B 下，C 可以不同；patch 之间互相兼容。
5. 依赖范围必须按兼容带收紧：

```text
使用 A.B 的包：
peer: >=A.B.0 <A.Bnext.0
```

`Bnext` 是下一个**已声明**的小版本号；允许跳号。例如：

- `0.1.x` → `>=0.1.0 <0.2.0`
- `0.23.x` → `>=0.23.0 <0.24.0`
- `1.108.x` → `>=1.108.0 <1.109.0`

不要把上限写成下一个大版本（例如 0.1 的包不要写 `<1.0.0`）。

## 4. 机制账本

每个小版本新增的机制必须记录在本节，并标注 **mandatory / optional**。

| 代际 | 机制 | 类型 | 说明 |
|---|---|---|---|
| 0.0 | 基线协议 | — | Server / Endpoint / capacity / presence |
| 0.1 | `capacity.perceive.role.info` | optional | 需要展示角色详情的端点插件适配；不需要该信息的客户端可以不改代码，但需要版本同步到 0.1 |
| 0.2 | 待声明 | — | — |

新增机制时：

- **mandatory**：家族内所有共存包都必须适配代码，然后升到同一 A.B；
- **optional**：需要的包适配代码并升版本；确实不需要对接的包不改代码，但为了部署一致，做**版本-only 同步**到同一 A.B。

## 5. 不使用新机制的包

采用版本-only 同步策略（便于管理）：

1. 不修改功能代码；
2. 只更新 `package.json` 版本号、tarball 版本和 peer 范围；
3. 与家族其他包一起发布到同一 A.B；
4. 如果该机制是 mandatory，则不允许版本-only，必须完成代码适配。

## 6. 当前版本矩阵（0.1 线）

| 包 | 目标版本 | role.info | 说明 |
|---|---|---|---|
| `@fate-ironist/touchpoint` | 0.1.1 | 提供 | SDK；构造 offline，registerEndpoint 要求 online |
| `@fateironist/dsh-touchpoint` | 0.1.1 | re-export | 显式 startTransport/online/offline，不再自动上线 |
| `@fateironist/dsh-folotoy-passport` | 0.1.5 | 使用 | WS listening 后显式 online |
| `@fateironist/dsh-qq-bot` | 0.1.3 | 使用 | bot 连接后显式 online |
| `@fateironist/dsh-qq-napcat` | 0.1.3 | 使用 | NapCat 连接后显式 online |
| `@fateironist/dsh-companion-bot` | 0.1.0 | 不使用 | 客户端；版本-only 保持 0.1.0 |
| `@fateironist/dsh-mobile-use` | 0.1.x | 预计使用 | 首版按 0.1 线；本地桥连接后显式 online |

peer 统一：

```text
@fateironist/dsh-touchpoint → @fate-ironist/touchpoint: >=0.1.1 <0.2.0
触点插件 → @fateironist/dsh-touchpoint: >=0.1.1 <0.2.0
companion-bot → 按实际使用声明；当前无 touchpoint peer
```

## 7. 发布与部署检查清单

1. 在机制账本声明新机制，并标注 mandatory / optional。
2. 提供方（SDK / dsh-touchpoint）实现机制并升 A.B。
3. mandatory：所有共存包完成代码适配并升 A.B。
4. optional：需要的包适配；不需要的包做版本-only 同步。
5. 校验所有共存包 A.B 一致。
6. 校验所有 peer 范围都是 `>=A.B.0 <A.Bnext.0`，不锁死 patch。
7. 打包 tarball，按依赖顺序通过 `dsh plugin --profile <name> add file:<tgz>` 安装。
8. 禁止直接覆盖 `node_modules/.../lib/index.js`；`lib/index.js` 是 tarball 内的构建产物。
9. 重启后检查插件是否 `plugin.mounted`、端口是否监听、关键能力是否可用。
10. 部署记录写入 handover / 手稿，保留旧 tarball 以便回滚。
