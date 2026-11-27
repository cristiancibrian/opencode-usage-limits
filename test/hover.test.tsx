import { expect, test } from "bun:test"
import { testRender, type JSX } from "@opentui/solid"
import type { Plugin } from "@opencode/plugin/tui"
import { createRoot, createSignal, For } from "solid-js"
import { createStore } from "solid-js/store"
import plugin from "../tui"

function fixture(options: { percent?: number } = {}) {
  const [provider] = createSignal("opencode-go")
  const slots: Array<() => JSX.Element> = []
  let cleanup: (() => void) | undefined
  let dispose: (() => void) | undefined
  const meter = {
    percent: options.percent ?? 3,
    limited: false,
    resetsAt: Date.now() + 3_600_000,
  }
  const context = {
    location: undefined,
    storage: {
      store: (_key: string, options: { initial: object }) => {
        const [state, setState] = createStore(options.initial)
        return [state, async (update: (draft: any) => void) => {
          const draft = { ...state }
          update(draft)
          setState(draft)
        }]
      },
    },
    theme: {
      text: {
        base: "#ffffff",
        muted: "#aaaaaa",
        faint: "#555555",
        feedback: {
          success: { base: "#00ff00" },
          warning: { base: "#ffff00" },
          error: { base: "#ff0000" },
        },
      },
      background: { raised: { max: "#222222" } },
      border: { base: "#555555" },
    },
    renderer: { width: 60 },
    client: {
      experimental: {
        usage: {
          limits: async () => ({ data: { go: { rolling: meter, weekly: meter, monthly: meter } } }),
        },
      },
    },
    data: {
      location: { default: () => ({ directory: "test" }) },
      on: () => () => {},
    },
    ui: {
      model: { current: () => ({ providerID: provider(), modelID: "same-model-name" }) },
      slot: (claim: { render: () => JSX.Element }) => {
        slots.push(claim.render)
        return () => {}
      },
      toast: { show: () => {} },
    },
    keymap: { layer: () => {} },
  }
  createRoot((stop) => {
    dispose = stop
    cleanup = plugin.setup(context as unknown as Plugin.Context) as () => void
  })
  return {
    slots,
    dispose() {
      cleanup?.()
      dispose?.()
    },
  }
}

function tooltipBox(renderer: any): any {
  const stack = [renderer.root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (typeof node.plainText === "string" && node.plainText.includes("Límite mensual")) {
      return node.parent
    }
    stack.push(...node.getChildren())
  }
  return undefined
}

test("Go tooltip stays open while the pointer rests on a row", async () => {
  const f = fixture({ percent: 97 })
  const screen = await testRender(() => <For each={f.slots}>{(render) => render()}</For>, {
    width: 60,
    height: 26,
    useMouse: true,
  })
  try {
    const frame = await screen.waitForFrame((text) => text.includes("Mensual: 3% disponible"))
    const row = frame.split("\n").findIndex((line) => line.includes("Mensual:"))
    expect(row).toBeGreaterThanOrEqual(0)

    await screen.mockMouse.moveTo(5, row)
    await screen.waitForFrame((text) => text.includes("Límite mensual"))

    const box = tooltipBox(screen.renderer)
    expect(box).toBeDefined()
    // El popup nunca debe quedar debajo del puntero: si lo cubre, OpenTUI
    // dispara mouseout y el tooltip entra en un ciclo de ocultar/mostrar.
    expect(box.y + box.height <= row || box.y > row).toBe(true)

    // El puntero ya no se mueve: el tooltip debe permanecer visible, sin parpadear.
    const visible: boolean[] = []
    const ids: number[] = []
    for (let index = 0; index < 8; index++) {
      await Bun.sleep(120)
      await screen.flush()
      const actual = tooltipBox(screen.renderer)
      visible.push(screen.captureCharFrame().includes("Límite mensual"))
      ids.push(actual?.num)
    }
    expect(visible.every(Boolean)).toBe(true)
    // Si el tooltip se re-monta en cada frame, también parpadea en la terminal real.
    expect(new Set(ids).size).toBe(1)
  } finally {
    await screen.dispose()
    f.dispose()
  }
})
