import { describe, expect, it } from 'vitest'
import {
  CapacityNode,
  Role,
  RoleRegistry,
  TouchpointClient,
  TouchpointServer,
  type JsonValue,
  type Message,
  type Option,
} from '../src/index.ts'
import { createFakeAgent, createMemoryTransportPair, flush } from './helpers.ts'

function createRig() {
  const [clientSide, serverSide] = createMemoryTransportPair()
  const agent = createFakeAgent()

  const server = new TouchpointServer(serverSide, {
    id: 'server-1',
    name: 'Server 1',
    description: 'test server',
  })
  const client = new TouchpointClient(clientSide, agent.role, { name: 'Client' })
  serverSide.bind(server)
  clientSide.bind(client)
  return { server, client, agent }
}

async function connectEndpoint(server: TouchpointServer, id: string, name: string): Promise<void> {
  // Server 必须先显式上线；registerEndpoint 不再隐式允许 offline。
  await server.online()
  // 只给叶子，中间 FAMILY 节点由 add 自动创建
  await server.registerEndpoint({ id, name }, [
    { name: 'capacity.ep.ping', type: 'ACTIVE', call: async () => 'pong' },
  ])
}

/** 经 Client 的出站 helper 发请求：source / mode 由 helper 预填。 */
function sendRequest(
  client: TouchpointClient,
  init: { serverId?: string; endpointId?: string; capacity_name: string; input?: JsonValue; options?: Option },
): Promise<Message> {
  const target =
    init.endpointId === undefined
      ? Role.fromInfo({ identity: 'Server', meta: { id: init.serverId } })
      : Role.fromInfo({
          identity: 'Endpoint',
          meta: { id: init.endpointId },
          proxy: { identity: 'Server', meta: { id: init.serverId } },
        })
  return client.request({
    mode: 'req',
    target,
    source: client.role,
    capacity_name: init.capacity_name,
    input: init.input,
    options: init.options,
  })
}

describe('registry', () => {
  it('register and unregister are idempotent', async () => {
    const registry = new RoleRegistry()
    let registers = 0
    let disposes = 0
    registry.onRegister = async () => {
      registers += 1
    }
    registry.onDispose = async () => {
      disposes += 1
    }
    const role = new Role({ identity: 'Server', meta: { id: 's-1' } })

    await registry.register(role)
    await registry.register(role)
    expect(registers).toBe(2)

    await registry.unregister('s-1')
    await registry.unregister('s-1')
    expect(disposes).toBe(1)
  })

  it('awaits asynchronous hooks before returning', async () => {
    const registry = new RoleRegistry()
    let done = false
    registry.onRegister = async () => {
      await Promise.resolve()
      done = true
    }

    await registry.register(new Role({ identity: 'Server', meta: { id: 's-2' } }))

    expect(done).toBe(true)
  })
})

describe('role identity', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

  it('auto-generates id for local roles and honors overrides', () => {
    expect(new Role({ identity: 'Server' }).meta.id).toMatch(UUID)
    expect(new Role({ identity: 'Server', meta: { id: 's-1' } }).meta.id).toBe('s-1')
  })

  it('does not generate id when restoring wire roles', () => {
    const role = Role.fromInfo({ identity: 'Server', meta: { name: 'x' } })
    expect(role.meta.id).toBeUndefined()
  })
})

describe('client identity', () => {
  it('generates a UUID when meta.id is absent', () => {
    const { client } = createRig()
    expect(client.role.meta.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('keeps the provided meta.id', () => {
    const [clientSide] = createMemoryTransportPair()
    const agent = createFakeAgent()
    const client = new TouchpointClient(clientSide, agent.role, { id: 'client-1' })
    expect(client.role.meta.id).toBe('client-1')
  })
})

describe('client inbound', () => {
  it('serves its own capabilities on request', async () => {
    const { client } = createRig()
    const reply = await client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Client' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.list',
      input: { name: 'capacity', depth: 1 },
    })

    const output = reply.output as { capacities: Array<{ name: string }> }
    expect(output.capacities[0]?.name).toBe('capacity')
    expect(reply.error).toBeUndefined()
  })

  it('routes Agent-target requests to Agent Role capabilities', async () => {
    const { client, agent } = createRig()
    agent.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.agent.say', type: 'ACTIVE', call: async () => 'ok' }),
    )

    const reply = await client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.agent.say',
    })

    expect(reply.output).toBe('ok')
    expect(reply.source.identity).toBe('Agent')
    expect(reply.source.proxy?.identity).toBe('Client')
  })

  it('reports an error for unimplemented Agent capabilities', async () => {
    const { client } = createRig()
    const reply = await client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.agent.nope',
    })

    expect(reply.error?.code).toBe('capacity_not_found')
  })

  it('drops server-sourced requests targeting Server or Endpoint', async () => {
    const { client } = createRig()
    await expect(client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.list',
    })).rejects.toMatchObject({ code: 'dropped' })
  })

  it('forwards Server-target requests through ServerTransport', async () => {
    const { client } = createRig()
    const reply = await client.request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      source: client.role,
      capacity_name: 'capacity.list',
      input: { name: 'capacity', depth: 1 },
    })

    const output = reply.output as { capacities: Array<{ name: string }> }
    expect(output.capacities[0]?.name).toBe('capacity')
  })

  it('propagates transport errors from forwarding instead of wrapping them', async () => {
    const agent = createFakeAgent()
    const transport = {
      send_request: async (): Promise<Message> => {
        throw new Error('boom')
      },
      send_notification: (): void => {},
      on_request: async (): Promise<Message> => {
        throw new Error('unused')
      },
      on_notification: (): void => {},
    }
    const client = new TouchpointClient(transport, agent.role)

    await expect(
      client.request({
        mode: 'req',
        target: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
        source: client.role,
        capacity_name: 'capacity.list',
      }),
    ).rejects.toThrow('boom')
  })

  it('server forwards Client-target requests through ClientTransport', async () => {
    const { server } = createRig()
    await server.online()
    const endpoint = await server.registerEndpoint({ id: 'ep-1' }, [])
    const reply = await server.request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Client' }),
      source: endpoint,
      capacity_name: 'capacity.list',
      input: { name: 'capacity', depth: 1 },
    })

    const output = reply.output as { capacities: Array<{ name: string }> }
    expect(output.capacities[0]?.name).toBe('capacity')
    expect(reply.target.identity).toBe('Endpoint')
  })

  it('does not deliver notifications targeted at Client to Agent', async () => {
    const { client, agent } = createRig()
    client.on_notification({
      mode: 'notify',
      target: Role.fromInfo({ identity: 'Client' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 's-1' } }),
      capacity_name: 'capacity.demo.tick',
      output: 1,
    })
    await flush()

    expect(agent.delivered.length).toBe(0)
  })
})

describe('agent singleton', () => {
  it('fills agent proxy when the client holds it', () => {
    const { agent } = createRig()
    expect(agent.role.proxy?.identity).toBe('Client')
  })

  it('does not wake until the first Agent request', async () => {
    const { client, agent } = createRig()
    agent.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.agent.say', type: 'ACTIVE', call: async () => 'ok' }),
    )
    expect(agent.wakeCount).toBe(0)

    const reply = await client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.agent.say',
    })

    expect(reply.output).toBe('ok')
    expect(agent.wakeCount).toBe(1)
  })

  it('routes to the single agent regardless of the provided session id', async () => {
    const { client, agent } = createRig()
    agent.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.agent.whoami', type: 'ACTIVE', call: async () => 'agent-1' }),
    )

    const reply = await client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Agent', meta: { id: 'whatever-session' } }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.agent.whoami',
    })

    expect(reply.output).toBe('agent-1')
    expect(reply.source.meta.id).toBe('agent-1')
  })

  it('wakes only once under concurrent Agent requests', async () => {
    const { client, agent } = createRig()
    agent.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.agent.say', type: 'ACTIVE', call: async () => 'ok' }),
    )
    const request = () =>
      client.on_request({
        mode: 'req',
        target: Role.fromInfo({ identity: 'Agent' }),
        source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
        capacity_name: 'capacity.agent.say',
      })

    const replies = await Promise.all([request(), request(), request()])

    expect(replies.every((reply) => reply.output === 'ok')).toBe(true)
    expect(agent.wakeCount).toBe(1)
  })

  it('wakes the agent before delivering a notification', async () => {
    const { server, agent } = createRig()
    await server.online()
    await flush()

    expect(agent.wakeCount).toBe(1)
  })
})

describe('notification routing by target', () => {
  it('server forwards Agent-target notifications through ClientTransport', async () => {
    const { server, agent } = createRig()
    await server.online()
    const endpoint = await server.registerEndpoint({ id: 'ep-9' }, [])
    server.notify({
      mode: 'notify',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: endpoint,
      capacity_name: 'capacity.ep.tick',
      output: 1,
    })
    await flush()

    const got = agent.delivered.find((msg) => msg.capacity_name === 'capacity.ep.tick')
    expect(got).toBeDefined()
    expect(got?.source.proxy?.identity).toBe('Server')
  })

  it('drops local notifications targeted at Server', async () => {
    const { server, agent } = createRig()
    server.notify({
      mode: 'notify',
      target: Role.fromInfo({ identity: 'Server' }),
      source: server.role,
      capacity_name: 'capacity.ep.tick',
      output: 1,
    })
    await flush()

    // 本地通知口子当前丢弃，不进入 Agent 投递
    expect(agent.delivered.length).toBe(0)
  })
})

describe('server source validation', () => {
  it('rejects out-of-domain inbound sources', async () => {
    const { server } = createRig()
    const reply = await server.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Server' }),
      source: Role.fromInfo({ identity: 'Endpoint', meta: { id: 'ep-x' } }),
      capacity_name: 'capacity.list',
    })
    expect(reply.error?.code).toBe('denied')
  })

  it('rejects Agent sources without Client proxy', async () => {
    const { server } = createRig()
    const reply = await server.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Server' }),
      source: Role.fromInfo({ identity: 'Agent', meta: { id: 'a1' } }),
      capacity_name: 'capacity.list',
    })
    expect(reply.error?.code).toBe('invalid_input')
  })

  it('rejects unregistered endpoint sources on outbound', () => {
    const { server } = createRig()
    expect(() => server.notify({
      mode: 'notify',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Endpoint', meta: { id: 'missing' } }),
      capacity_name: 'capacity.ep.tick',
    })).toThrow(/endpoint missing not found/)
  })

  it('rejects mismatched server sources on outbound', () => {
    const { server } = createRig()
    expect(() => server.notify({
      mode: 'notify',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'other' } }),
      capacity_name: 'capacity.ep.tick',
    })).toThrow(/server source id does not match/)
  })

  it('dispatches local requests to Server', async () => {
    const { server } = createRig()
    server.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.local.echo', type: 'ACTIVE', call: async (input) => input ?? null }),
    )
    const reply = await server.request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Server' }),
      source: server.role,
      capacity_name: 'capacity.local.echo',
      input: { a: 1 },
    })
    expect(reply.output).toEqual({ a: 1 })
    expect(reply.source.identity).toBe('Server')
  })
})

describe('server inbound guard', () => {
  it('drops client-sourced requests targeting Client or Agent', async () => {
    const { server } = createRig()
    await expect(server.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Client' }),
      source: Role.fromInfo({ identity: 'Client', meta: { id: 'c1' } }),
      capacity_name: 'capacity.list',
    })).rejects.toMatchObject({ code: 'dropped' })

    await expect(server.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Client', meta: { id: 'c1' } }),
      capacity_name: 'capacity.agent.say',
    })).rejects.toMatchObject({ code: 'dropped' })
  })

  it('drops client-sourced notifications targeting Agent', async () => {
    const { server, agent } = createRig()
    server.on_notification({
      mode: 'notify',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Client', meta: { id: 'c1' } }),
      capacity_name: 'notify.demo',
      output: 1,
    })
    await flush()

    expect(agent.delivered.length).toBe(0)
  })
})

describe('endpoint registration', () => {
  it('registers in one call with the synced capability tree', async () => {
    const { server, agent } = createRig()
    await server.online()

    const role = await server.registerEndpoint({ id: 'ep-2', name: 'Lamp' }, [
      { name: 'capacity.lamp', type: 'FAMILY' },
    ])

    expect(role.identity).toBe('Endpoint')
    expect(role.proxy?.identity).toBe('Server')
    expect(server.endpoints.get('ep-2')?.proxy?.identity).toBe('Server')
    expect(server.endpoints.get('ep-2')).toBeDefined()
    expect(server.endpoints.get('ep-2')?.capacityTree.resolve('capacity.lamp')).toBeDefined()

    await flush()
    const online = agent.delivered.find(
      (msg) => msg.capacity_name === 'capacity.perceive.online' && msg.source.meta?.id === 'ep-2',
    )
    expect(online).toBeDefined()
  })

  it('does not register when the capability tree build fails', async () => {
    const { server } = createRig()
    await server.online()
    // capacity.list 默认是 ACTIVE；同名不同类型被拒绝，注册整体失败。
    await expect(
      server.registerEndpoint({ id: 'ep-3' }, [{ name: 'capacity.list', type: 'FAMILY' }]),
    ).rejects.toThrow(/already exists with type ACTIVE/)
    expect(server.endpoints.get('ep-3')).toBeUndefined()
  })

  it('auto-creates missing family nodes when adding a capacity', async () => {
    const { server } = createRig()
    await server.online()
    await server.registerEndpoint({ id: 'ep-4' }, [
      { name: 'capacity.deep.branch.echo', type: 'ACTIVE', call: async () => 'ok' },
    ])
    const role = server.endpoints.get('ep-4')
    expect(role?.capacityTree.resolve('capacity.deep')?.type).toBe('FAMILY')
    expect(role?.capacityTree.resolve('capacity.deep.branch')?.type).toBe('FAMILY')
    expect(role?.capacityTree.resolve('capacity.deep.branch.echo')?.type).toBe('ACTIVE')
  })
})

describe('presence', () => {
  it('server online registers on client and notifies agent', async () => {
    const { server, client, agent } = createRig()
    await server.online()
    await flush()

    expect(client.servers.get('server-1')).toBeDefined()
    expect(agent.wakeCount).toBeGreaterThan(0)
    const online = agent.delivered.find(
      (msg) => msg.capacity_name === 'capacity.perceive.online' && msg.source.identity === 'Server',
    )
    expect(online?.source.meta?.id).toBe('server-1')
    expect(online?.target.identity).toBe('Agent')
    expect(online?.target.proxy?.identity).toBe('Client')
  })

  it('server offline unregisters on client and notifies agent', async () => {
    const { server, client, agent } = createRig()
    await server.online()
    await flush()

    await server.offline()
    await flush()

    expect(client.servers.get('server-1')).toBeUndefined()
    const offline = agent.delivered.find(
      (msg) => msg.capacity_name === 'capacity.perceive.offline' && msg.source.identity === 'Server',
    )
    expect(offline).toBeDefined()
    expect(offline?.source.state).toBe('offline')
    expect((offline?.output as { state?: string }).state).toBe('offline')
  })

  it('endpoint online is forwarded to agent without entering client server registry', async () => {
    const { server, client, agent } = createRig()
    await server.online()
    await connectEndpoint(server, 'ep-1', 'Camera')
    await flush()

    const online = agent.delivered.find(
      (msg) => msg.capacity_name === 'capacity.perceive.online' && msg.source.identity === 'Endpoint',
    )
    expect(online?.source.meta?.id).toBe('ep-1')
    expect(online?.source.proxy?.identity).toBe('Server')
    expect(client.servers.get('ep-1')).toBeUndefined()
  })

  it('endpoint offline notifies agent', async () => {
    const { server, agent } = createRig()
    await server.online()
    await connectEndpoint(server, 'ep-1', 'Camera')
    await flush()

    await server.unregisterEndpoint('ep-1')
    await flush()

    const offline = agent.delivered.find(
      (msg) => msg.capacity_name === 'capacity.perceive.offline' && msg.source.meta?.id === 'ep-1',
    )
    expect(offline).toBeDefined()
    expect(offline?.source.state).toBe('offline')
    expect((offline?.output as { state?: string }).state).toBe('offline')
  })
})

describe('invocation', () => {
  it('calls a server capability and answers with swapped roles', async () => {
    const { server, client } = createRig()
    server.role.capacityTree.add(new CapacityNode({ name: 'capacity.demo', type: 'FAMILY' }))
    server.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.demo.echo', type: 'ACTIVE', call: async (input) => input ?? null }),
    )
    await server.online()

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      capacity_name: 'capacity.demo.echo',
      input: { hello: 'world' },
    })

    expect(reply.error).toBeUndefined()
    expect(reply.output).toEqual({ hello: 'world' })
    expect(reply.target.identity).toBe('Client')
    expect(reply.source.identity).toBe('Server')
  })

  it('routes Agent-sourced client requests through Server with proxy Client', async () => {
    const { server, client, agent } = createRig()
    server.role.capacityTree.add(
      new CapacityNode({ name: 'capacity.demo.echo', type: 'ACTIVE', call: async (input) => input ?? null }),
    )
    const reply = await client.request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      source: agent.role,
      capacity_name: 'capacity.demo.echo',
      input: { a: 1 },
    })
    expect(reply.output).toEqual({ a: 1 })
    expect(reply.source.identity).toBe('Server')
  })

  it('calls an endpoint capability through the server proxy', async () => {
    const { server, client } = createRig()
    await server.online()
    await connectEndpoint(server, 'ep-1', 'Camera')

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      endpointId: 'ep-1',
      capacity_name: 'capacity.ep.ping',
    })

    expect(reply.error).toBeUndefined()
    expect(reply.output).toBe('pong')
    expect(reply.source.identity).toBe('Endpoint')
    expect(reply.source.meta?.id).toBe('ep-1')
    expect(reply.source.proxy?.identity).toBe('Server')
    expect(reply.target.identity).toBe('Client')
  })

  it('gives capabilities the node and inbound message, and merges reply options', async () => {
    const { server, client } = createRig()
    await server.online()
    await server.registerEndpoint({ id: 'ep-ctx', name: 'Ctx' }, [
      {
        name: 'capacity.ep.ctx',
        type: 'ACTIVE',
        call: async (_input, context) => {
          context.reply.prompt = 'endpoint says hi'
          return {
            capacity: context.capacity!.name,
            source: context.message?.source.identity ?? null,
            role: context.role?.identity ?? null,
          }
        },
      },
    ])
    await flush()

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      endpointId: 'ep-ctx',
      capacity_name: 'capacity.ep.ctx',
      options: { prompt: 'caller prompt' },
    })

    expect(reply.output).toEqual({ capacity: 'capacity.ep.ctx', source: 'Client', role: 'Endpoint' })
    expect(reply.options?.prompt).toBe('endpoint says hi')
  })

  it('gives Agent capabilities their own role in context', async () => {
    const { client, agent } = createRig()
    agent.role.capacityTree.add(
      new CapacityNode({
        name: 'capacity.agent.self',
        type: 'ACTIVE',
        call: async (_input, context) => context.role?.identity ?? null,
      }),
    )
    const reply = await client.on_request({
      mode: 'req',
      target: Role.fromInfo({ identity: 'Agent' }),
      source: Role.fromInfo({ identity: 'Server', meta: { id: 'server-1' } }),
      capacity_name: 'capacity.agent.self',
    })
    expect(reply.output).toBe('Agent')
  })

  it('rejects PASSIVE capacities from outside requests', async () => {
    const { server, client } = createRig()
    await server.online()

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      capacity_name: 'capacity.perceive.online',
      input: { hacked: true },
    })

    expect(reply.error?.code).toBe('unsupported')
    expect(reply.output).toBeUndefined()
  })

  it('reports unknown capacities as an in-band error', async () => {
    const { server, client } = createRig()
    await server.online()

    const reply = await sendRequest(client, { serverId: 'server-1', capacity_name: 'capacity.nope' })

    expect(reply.error?.code).toBe('capacity_not_found')
    expect(reply.output).toBeUndefined()
  })

  it('reports unknown endpoints as an in-band error', async () => {
    const { server, client } = createRig()
    await server.online()

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      endpointId: 'missing',
      capacity_name: 'capacity.ep.ping',
    })

    expect(reply.error?.code).toBe('capacity_not_found')
  })
})

describe('role info', () => {
  it('defaults to meta.description on every local role', async () => {
    const role = new Role({ identity: 'Server', meta: { id: 's', description: '简要描述' } })
    expect(await role.call('capacity.perceive.role.info')).toEqual({ detail: '简要描述' })
  })

  it('returns empty detail when description is absent', async () => {
    const role = new Role({ identity: 'Client', meta: { id: 'c' } })
    expect(await role.call('capacity.perceive.role.info')).toEqual({ detail: '' })
  })

  it('overrides the default with a same-type capability', async () => {
    const { server } = createRig()
    await server.online()
    const role = await server.registerEndpoint({ id: 'ep-info', name: 'Lamp' }, [
      {
        name: 'capacity.perceive.role.info',
        type: 'ACTIVE',
        call: async () => ({ detail: 'Lamp 的详细描述' }),
      },
    ])
    expect(await role.call('capacity.perceive.role.info')).toEqual({ detail: 'Lamp 的详细描述' })
  })

  it('rejects a same-name override with a different type', () => {
    const role = new Role({ identity: 'Server', meta: { id: 's' } })
    expect(() => role.capacityTree.add(new CapacityNode({
      name: 'capacity.perceive.role.info',
      type: 'FAMILY',
    }))).toThrow(/already exists with type ACTIVE/)
  })

  it('migrates children when overriding a family node', () => {
    const tree = new Role({ identity: 'Server', meta: { id: 's' } }).capacityTree
    tree.add(new CapacityNode({ name: 'capacity.perceive', type: 'FAMILY', description: '新分组' }))

    const perceive = tree.resolve('capacity.perceive')
    expect(perceive?.description).toBe('新分组')
    expect(tree.resolve('capacity.perceive.online')?.parent).toBe(perceive)
    expect(tree.resolve('capacity.perceive.role')?.parent).toBe(perceive)
    expect(tree.resolve('capacity.perceive.role.info')?.parent?.name).toBe('capacity.perceive.role')

    const names = tree.list('capacity', 4).map((node) => node.name)
    expect(names).toContain('capacity.perceive.online')
    expect(names).toContain('capacity.perceive.role.info')
  })

  it('serves info through client requests', async () => {
    const { server, client } = createRig()
    await server.online()
    const reply = await sendRequest(client, {
      serverId: 'server-1',
      capacity_name: 'capacity.perceive.role.info',
    })
    expect(reply.output).toEqual({ detail: 'test server' })
  })
})

describe('perception', () => {
  it('lists capacities with name and depth', async () => {
    const { server, client } = createRig()
    await server.online()

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      capacity_name: 'capacity.list',
      input: { name: 'capacity', depth: 2 },
    })
    const output = reply.output as { capacities: Array<{ name: string; type: string }> }
    const names = output.capacities.map((item) => item.name)
    expect(names).toContain('capacity')
    expect(names).toContain('capacity.list')
    expect(names).toContain('capacity.perceive')
  })

  it('caps depth=1 to the starting node', async () => {
    const { server, client } = createRig()
    await server.online()

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      capacity_name: 'capacity.list',
      input: { name: 'capacity.perceive', depth: 1 },
    })
    const output = reply.output as { capacities: Array<{ name: string }> }
    expect(output.capacities.map((item) => item.name)).toEqual(['capacity.perceive'])
  })

  it('lists the endpoint registry via capacity.perceive.endpoints.list', async () => {
    const { server, client } = createRig()
    await server.online()
    await connectEndpoint(server, 'ep-1', 'Camera')

    const reply = await sendRequest(client, {
      serverId: 'server-1',
      capacity_name: 'capacity.perceive.endpoints.list',
      input: {},
    })
    const output = reply.output as { roles: Array<{ meta?: { id?: string } }> }
    expect(output.roles.some((entry) => entry.meta?.id === 'ep-1')).toBe(true)
  })
})
