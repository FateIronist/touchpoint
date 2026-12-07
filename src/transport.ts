/**
 * Touchpoint 传输接口。
 * 协议作用域只在 Client ↔ Server；Agent ↔ Client、Server ↔ Endpoint 的通信由能力回调承载。
 * 只考虑带原生回程的传输（HTTP / event-center / 进程内）；配对由传输层负责，消息不带 id。
 */
import type { Message } from './protocol.ts'

export interface MessageTransport {
  /** 发出请求并等待对应回复；失败或超时 reject。 */
  send_request(msg: Message): Promise<Message>
  /** 发出通知，不等待回复。 */
  send_notification(msg: Message): void
  /** 收到请求：返回回复；由具体传输在收到入站请求时调用。 */
  on_request(msg: Message): Promise<Message>
  /** 收到通知：无回复；由具体传输在收到入站通知时调用。 */
  on_notification(msg: Message): void
}

/** 协议链路的两个端点：Client 侧的 ServerTransport、Server 侧的 ClientTransport。 */
export type ClientTransport = MessageTransport
export type ServerTransport = MessageTransport
