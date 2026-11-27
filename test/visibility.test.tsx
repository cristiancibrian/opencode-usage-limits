import { expect, test } from "bun:test"
import { testRender, type JSX } from "@opentui/solid"
import type { Plugin } from "@opencode/plugin/tui"
import { createRoot, createSignal, For } from "solid-js"
import { createStore } from "solid-js/store"
import plugin from "../tui"

function fixture(initialProvider: string | undefined, options: {
  percent?: number
  limited?: boolean
  resetsAt?: number
  noData?: boolean
} = {}) {
  const [provider, select] = createSignal(initialProvider)
  const slots: Array<() => JSX.Element> = []
  let calls = 0
  let command: { enabled(): boolean; run(): Promise<void> } | undefined
  let failed = false
  let cleanup: (() => void) | undefined
  let dispose: (() => void) | undefined
  const listeners = new Map<string, () => void>()
  const meter = {
    percent: options.percent ?? 28,
    limited: options.limited ?? false,
    resetsAt: options.resetsAt ?? Date.now() + 3_600_000,
  }
  const context = {
    location: undefined,
    storage: { store: (_key: string, options: { initial: object }) => {
      const [state, setState] = createStore(options.initial)
      return [state, async (update: (draft: any) => void) => {
        const draft = { ...state }
        update(draft)
        setState(draft)
      }]
    } },
    theme: {
      text: { base: "#ffffff", muted: "#aaaaaa", faint: "#555555", feedback: {
        success: { base: "#00ff00" }, warning: { base: "#ffff00" }, error: { base: "#ff0000" },
      } },
      background: { raised: { max: "#222222" } }, border: { base: "#555555" },
    },
    renderer: { width: 80 },
    client: { experimental: { usage: { limits: async () => {
      calls++
      if (failed) throw new Error("Offline")
      return { data: { go: options.noData ? null : { rolling: meter, weekly: meter, monthly: meter } } }
    } } } },
    data: {
      location: { default: () => ({ directory: "test" }) },
      on: (event: string, fn: () => void) => {
        listeners.set(event, fn)
        return () => { listeners.delete(event) }
      },
    },
    ui: {
      model: { current: () => provider() ? { providerID: provider(), modelID: "same-model-name" } : undefined },
      slot: (claim: { render: () => JSX.Element }) => { slots.push(claim.render); return () => {} },
      toast: { show: () => {} },
    },
    keymap: { layer: (factory: () => { commands: Array<{ enabled(): boolean; run(): Promise<void> }> }) => {
      command = factory().commands[0]
    } },
  }
  createRoot(stop => {
    dispose = stop
    cleanup = plugin.setup(context as unknown as Plugin.Context) as () => void
  })
  return {
    select, slots,
    get calls() { return calls },
    get command() { return command! },
    fail() { failed = true },
    dispose() { cleanup?.(); dispose?.() },
  }
}

test("Go limits react to provider changes without depending on model name", async () => {
  const f = fixture("openai")
  const screen = await testRender(() => <For each={f.slots}>{render => render()}</For>, { width: 50, height: 20 })
  try {
    await screen.flush()
    expect(screen.captureCharFrame()).not.toContain("OpenCode Go · Suscripción")
    expect(f.calls).toBe(0)
    expect(f.command.enabled()).toBe(false)

    f.select("opencode-go")
    await screen.waitForFrame(frame => frame.includes("Mensual: 72% disponible"))
    expect(screen.captureCharFrame()).toContain("OpenCode Go · Suscripción")
    expect(f.calls).toBe(1)
    expect(f.command.enabled()).toBe(true)

    for (const provider of ["openai", "opencode", "openrouter", undefined]) {
      f.select(provider)
      await screen.flush()
      expect(screen.captureCharFrame()).not.toContain("OpenCode Go · Suscripción")
      expect(f.command.enabled()).toBe(false)
      expect(f.calls).toBe(1)
    }

    f.select("opencode-go")
    await screen.waitForFrame(frame => frame.includes("OpenCode Go · Suscripción"))
    expect(f.calls).toBe(1) // Reuses the existing fresh Go cache.
  } finally {
    await screen.dispose()
    f.dispose()
  }
})

test("Go matches the OpenAI/Claude stacked card at sidebar width", async () => {
  const f = fixture("opencode-go")
  const screen = await testRender(() => <For each={f.slots}>{render => render()}</For>, { width: 36, height: 20 })
  try {
    await screen.waitForFrame(frame => frame.includes("Actualizado"))
    const frame = screen.captureCharFrame()
    expect(frame).toContain("OpenCode Go · Suscripción")
    for (const label of ["5 h", "Semanal", "Mensual"]) {
      expect(frame).toContain(`${label}: 72% disponible`)
    }
    expect(frame.match(/██████████░░░░/g)).toHaveLength(3)
    expect(frame.match(/Reinicio en 1 h 0 min/g)).toHaveLength(3)
    expect(frame).not.toMatch(/[▰▱↻]/)
    expect(f.calls).toBe(1)
  } finally {
    await screen.dispose()
    f.dispose()
  }
})

for (const [used, remaining, bar] of [
  [0, 100, "██████████████"],
  [100, 0, "░░░░░░░░░░░░░░"],
  [-5, 100, "██████████████"],
  [120, 0, "░░░░░░░░░░░░░░"],
] as const) {
  test(`Go converts ${used}% used to ${remaining}% available`, async () => {
    const f = fixture("opencode-go", { percent: used })
    const screen = await testRender(() => <For each={f.slots}>{render => render()}</For>, { width: 36, height: 20 })
    try {
      await screen.waitForFrame(frame => frame.includes("Actualizado"))
      const frame = screen.captureCharFrame()
      expect(frame).toContain(`5 h: ${remaining}% disponible`)
      expect(frame).toContain(bar)
    } finally {
      await screen.dispose()
      f.dispose()
    }
  })
}

test("Go preserves blocked limits and does not assume an expired window has reset", async () => {
  const f = fixture("opencode-go", { percent: 100, limited: true, resetsAt: Date.now() - 60_000 })
  const screen = await testRender(() => <For each={f.slots}>{render => render()}</For>, { width: 40, height: 22 })
  try {
    await screen.waitForFrame(frame => frame.includes("Actualizado"))
    const frame = screen.captureCharFrame()
    expect(frame).toContain("5 h: 0% disponible")
    expect(frame).toContain("Reinicio pendiente de confirmar")
    expect(frame).toContain("Límite alcanzado")
  } finally {
    await screen.dispose()
    f.dispose()
  }
})

test("Go keeps cached percentages visible with a warning when refresh fails", async () => {
  const f = fixture("opencode-go")
  const screen = await testRender(() => <For each={f.slots}>{render => render()}</For>, { width: 48, height: 22 })
  try {
    await screen.waitForFrame(frame => frame.includes("Actualizado"))
    f.fail()
    await f.command.run()
    await screen.waitForFrame(frame => frame.includes("Datos desactualizados"))
    expect(screen.captureCharFrame()).toContain("5 h: 72% disponible")
    expect(screen.captureCharFrame()).toContain("Sin conexión")
    expect(f.calls).toBe(2)
  } finally {
    await screen.dispose()
    f.dispose()
  }
})

test("Go keeps the empty state under the new heading", async () => {
  const f = fixture("opencode-go", { noData: true })
  const screen = await testRender(() => <For each={f.slots}>{render => render()}</For>, { width: 48, height: 20 })
  try {
    await screen.waitForFrame(frame => frame.includes("Sin plan Go"))
    const frame = screen.captureCharFrame()
    expect(frame).toContain("OpenCode Go · Suscripción")
    expect(frame).toContain("Sin datos de OpenCode Go")
    expect(frame).not.toContain("% disponible")
  } finally {
    await screen.dispose()
    f.dispose()
  }
})
