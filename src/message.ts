/**
 * 消息构造：回复与上下线通知的唯一出口。
 * 消息里的角色只带 identity / meta / state / proxy。
 */
import type { JsonValue, Message, MessageError, Option, RoleIdentity } from './protocol.ts'
import { Role } from './role.ts'

/** 合并 options：请求 options 打底，本次 reply 覆盖。 */
export function mergeOptions(base?: Option, reply?: Option): Option | undefined {
  if (reply === undefined || isEmpty(reply)) return base
  if (base === undefined) return reply
  return { ...base, ...reply }
}

/** 回复：两端互换，source 为应答角色，mode 仍为 req。 */
export function buildReply(
  request: Message,
  source: Role,
  output?: JsonValue,
  error?: MessageError,
  options?: Option,
): Message {
  const message: Message = {
    mode: 'req',
    target: Role.fromInfo(request.source.toInfo()),
    source: Role.fromInfo(source.toInfo()),
    capacity_name: request.capacity_name,
  }
  if (output !== undefined) message.output = output
  if (error !== undefined) message.error = error
  const merged = mergeOptions(request.options, options)
  if (merged !== undefined) message.options = merged
  return message
}

/** 上下线等通知：source 为发生方，target 只填身份。 */
export function buildPresence(
  source: Role,
  target: RoleIdentity,
  capacityName: string,
  output?: JsonValue,
  options?: Option,
): Message {
  const message: Message = {
    mode: 'notify',
    target: Role.fromInfo({ identity: target }),
    source: Role.fromInfo(source.toInfo()),
    capacity_name: capacityName,
  }
  if (output !== undefined) message.output = output
  if (options !== undefined && !isEmpty(options)) message.options = options
  return message
}

function isEmpty(options: Option): boolean {
  return options.prompt === undefined && options.extra === undefined
}
