/** @jsxImportSource @opentui/solid */

// Plugin TUI de OpenCode: muestra en el sidebar los límites de uso de
// OpenCode Go (5 horas, semanal y mensual).
//
// Los datos salen del servidor de OpenCode, que a su vez consulta la sesión de
// OpenCode Console. No se guardan credenciales en el plugin: usa el cliente
// autenticado que ya tiene la TUI.
//
// Se instala como plugin local en:
//   ~/.config/opencode/plugins/usage-limits/
//
// El sidebar se configura con `session.sidebar` en cli.json. El bloque se
// actualiza cada minuto y también después de cada ejecución de sesión.

import "@opentui/solid"
import { Plugin } from "@opencode/plugin/tui"
import { createMemo, createSignal, For, Show } from "solid-js"

/** Cadencia normal de consulta. */
const INTERVALO_MS = 60_000
/** Espera tras terminar una ejecución antes de refrescar, para agrupar eventos. */
const REFRESCO_EVENTO_MS = 10_000
/** Si el último dato es más reciente que esto, no se vuelve a pedir. */
const VIGENCIA_MS = 30_000
/** Segmentos de la barra. */
const ANCHO_BARRA = 10

type Medidor = {
  /** Porcentaje usado, de 0 a 100. */
  percent: number
  /** true cuando OpenCode Go ya bloqueó el límite. */
  limited: boolean
  /** Epoch en milisegundos. */
  resetsAt: number
}

type LimitesGo = {
  rolling: Medidor
  weekly: Medidor
  monthly: Medidor
}

type Espacio = {
  id: string
  name?: string
  usageURL: string
}

type Fila = {
  id: string
  etiqueta: string
  titulo: string
  medidor: Medidor
}

const formatoReinicio = new Intl.DateTimeFormat("es-MX", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

/** Normaliza el porcentaje que llega de la API. */
function porcentaje(valor: unknown): number {
  const numero = Number(valor)
  if (!Number.isFinite(numero)) return 0
  return Math.max(0, Math.min(100, Math.round(numero)))
}

/** "1h53m", "4h", "12d20h". */
function falta(momento: number): string {
  const diferencia = momento - Date.now()
  if (!Number.isFinite(diferencia) || diferencia <= 0) return "ahora"

  const minutos = Math.ceil(diferencia / 60_000)
  if (minutos < 60) return `${minutos}m`

  const horas = Math.floor(minutos / 60)
  const restoMinutos = minutos % 60
  if (horas < 24) return restoMinutos ? `${horas}h${restoMinutos}m` : `${horas}h`

  const dias = Math.floor(horas / 24)
  const restoHoras = horas % 24
  return restoHoras ? `${dias}d${restoHoras}h` : `${dias}d`
}

/** "hace 5 min", "hace 3 h", "hace 2 d". */
function hace(momento: number): string {
  const minutos = Math.max(0, Math.round((Date.now() - momento) / 60_000))
  if (minutos < 1) return "hace unos segundos"
  if (minutos < 60) return `hace ${minutos} min`
  const horas = Math.round(minutos / 60)
  if (horas < 24) return `hace ${horas} h`
  const dias = Math.round(horas / 24)
  return `hace ${dias} d`
}

/** Color semántico del tema activo según el consumo. */
function colorMedidor(contexto: any, medidor: Medidor) {
  const tema = contexto.theme
  const feedback = tema?.text?.feedback ?? {}
  const valor = porcentaje(medidor.percent)

  if (medidor.limited || valor >= 90) return feedback.error?.base ?? tema.text.base
  if (valor >= 70) return feedback.warning?.base ?? tema.text.base
  return feedback.success?.base ?? tema.text.base
}

/** Parte llena y vacía de la barra. */
function barra(valor: number) {
  const llenos = Math.round((porcentaje(valor) / 100) * ANCHO_BARRA)
  return {
    llenos: "▰".repeat(llenos),
    vacios: "▱".repeat(ANCHO_BARRA - llenos),
  }
}

function Panel(props: any) {
  const tema = props.contexto.theme

  const filas = createMemo<Fila[]>(() => {
    const go = props.estado.go as LimitesGo | null
    if (!go) return []
    return [
      { id: "rolling", etiqueta: "5 h", titulo: "Límite de 5 horas", medidor: go.rolling },
      { id: "weekly", etiqueta: "Semanal", titulo: "Límite semanal", medidor: go.weekly },
      { id: "monthly", etiqueta: "Mensual", titulo: "Límite mensual", medidor: go.monthly },
    ]
  })

  const actualizado = createMemo(() => {
    if (props.estado.failed) {
      return props.estado.fetchedAt
        ? `Sin conexión · ${hace(props.estado.fetchedAt)}`
        : "No se pudo consultar Console"
    }
    return props.estado.fetchedAt ? `Actualizado ${hace(props.estado.fetchedAt)}` : "Consultando…"
  })

  return (
    <box flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1} flexShrink={0}>
      <text fg={tema.text.muted}>Límites de uso</text>

      <Show
        when={filas().length > 0}
        fallback={
          <box flexDirection="column" flexShrink={0}>
            <text fg={tema.text.base}>Sin datos de OpenCode Go</text>
            <text fg={tema.text.faint}>
              {props.estado.failed
                ? "No se pudo consultar Console"
                : props.estado.fetchedAt
                  ? "Sin plan Go o sin sesión en Console"
                  : "Consultando…"}
            </text>
          </box>
        }
      >
        <For each={filas()}>
          {(fila, indice) => {
            const color = () => colorMedidor(props.contexto, fila.medidor)
            const segmentos = () => barra(fila.medidor.percent)
            const alPasar = (evento: any) => props.alPasar(fila, evento, indice())
            const alSalir = () => props.alSalir(indice())

            return (
              <box flexDirection="row" flexShrink={0}>
                <text fg={tema.text.muted} onMouseOver={alPasar} onMouseOut={alSalir}>
                  {fila.etiqueta.padEnd(8)}
                </text>
                <Show when={segmentos().llenos}>
                  <text fg={color()} onMouseOver={alPasar} onMouseOut={alSalir}>
                    {segmentos().llenos}
                  </text>
                </Show>
                <Show when={segmentos().vacios}>
                  <text fg={tema.text.faint} onMouseOver={alPasar} onMouseOut={alSalir}>
                    {segmentos().vacios}
                  </text>
                </Show>
                <text fg={color()} onMouseOver={alPasar} onMouseOut={alSalir}>
                  {` ${String(porcentaje(fila.medidor.percent)).padStart(3)}%`}
                </text>
                <text fg={tema.text.faint} onMouseOver={alPasar} onMouseOut={alSalir}>
                  {` ↻${falta(fila.medidor.resetsAt)}`}
                </text>
              </box>
            )
          }}
        </For>

        <text fg={props.estado.failed ? tema.text.feedback?.warning?.base : tema.text.faint}>
          {actualizado()}
        </text>
      </Show>
    </box>
  )
}

function Tooltip(props: any) {
  const tema = props.contexto.theme
  const actual = props.actual
  const color = colorMedidor(props.contexto, actual.fila.medidor)

  const ancho = 34
  const alto = 5
  const pantalla = Number((props.contexto.renderer as any)?.width) || 80
  const left = Math.max(0, Math.min(actual.x - 4, pantalla - ancho))
  const top = actual.y >= alto + 1 ? actual.y - alto - 1 : actual.y + 1

  return (
    <box
      position="absolute"
      left={left}
      top={top}
      width={ancho}
      flexDirection="column"
      backgroundColor={tema.background.raised.max}
      border
      borderColor={tema.border.base}
      paddingLeft={1}
      paddingRight={1}
      zIndex={1000}
    >
      <text fg={tema.text.base}>
        <b>{actual.fila.titulo}</b>
      </text>
      <text fg={color}>{`Usado: ${porcentaje(actual.fila.medidor.percent)}%`}</text>
      <text fg={tema.text.muted}>
        {`Se reinicia: ${formatoReinicio.format(new Date(actual.fila.medidor.resetsAt))}`}
      </text>
      <text fg={color}>
        {actual.fila.medidor.limited ? "Límite alcanzado" : "Dentro del límite"}
      </text>
    </box>
  )
}

export default Plugin.define({
  id: "usage-limits.tui",
  setup(contexto: any) {
    const [estado, actualizarEstado] = contexto.storage.store("usage-limits-v1", {
      initial: {
        go: null as LimitesGo | null,
        workspace: null as Espacio | null,
        fetchedAt: 0,
        failed: false,
      },
    })

    let activo = true
    let consultando = false
    let temporizadorEvento: ReturnType<typeof setTimeout> | undefined
    let salirTimer: ReturnType<typeof setTimeout> | undefined
    let hoverSeq = 0
    let hoverIndice = -1

    const [hover, setHover] = createSignal<
      { fila: Fila; x: number; y: number } | undefined
    >(undefined)

    /** Pide los límites al servidor; conserva el último dato si algo falla. */
    const consultar = async (forzar: boolean) => {
      if (!activo || consultando) return
      if (
        !forzar &&
        estado.fetchedAt > 0 &&
        Date.now() - estado.fetchedAt < VIGENCIA_MS
      ) {
        return
      }

      consultando = true
      try {
        const ubicacion = contexto.location ?? contexto.data.location.default()
        const cliente = contexto.client as any
        const limites = cliente?.experimental?.usage?.limits ?? cliente?.usage?.limits
        if (typeof limites !== "function") {
          throw new Error("La API de límites no está disponible")
        }

        const respuesta = await limites({ location: ubicacion })
        const datos =
          respuesta && typeof respuesta === "object" && "data" in respuesta
            ? respuesta.data
            : respuesta
        if (!activo) return

        await actualizarEstado((borrador: any) => {
          borrador.go = datos?.go ?? null
          borrador.workspace = datos?.workspace ?? null
          borrador.fetchedAt = Date.now()
          borrador.failed = false
        })
      } catch {
        if (!activo) return
        await actualizarEstado((borrador: any) => {
          borrador.failed = true
        })
      } finally {
        consultando = false
      }
    }

    /** Refresco diferido tras terminar una ejecución. */
    const alTerminarEjecucion = () => {
      if (!activo) return
      if (temporizadorEvento) clearTimeout(temporizadorEvento)
      temporizadorEvento = setTimeout(() => {
        temporizadorEvento = undefined
        void consultar(true)
      }, REFRESCO_EVENTO_MS)
    }

    /** Muestra el tooltip del medidor; el retraso evita parpadeos. */
    const alPasar = (fila: Fila, evento: any, indice: number) => {
      hoverSeq++
      hoverIndice = indice
      if (salirTimer) {
        clearTimeout(salirTimer)
        salirTimer = undefined
      }
      setHover({ fila, x: Number(evento?.x) || 0, y: Number(evento?.y) || 0 })
    }

    const alSalir = (indice: number) => {
      // Si ya estamos en otro medidor, este "out" es del anterior.
      if (indice !== hoverIndice) return
      const secuencia = hoverSeq
      if (salirTimer) clearTimeout(salirTimer)
      salirTimer = setTimeout(() => {
        salirTimer = undefined
        if (secuencia === hoverSeq && indice === hoverIndice) setHover(undefined)
      }, 100)
    }

    const quitarPanel = contexto.ui.slot({
      append: "sidebar.content",
      render: () => (
        <Panel
          contexto={contexto}
          estado={estado}
          alPasar={alPasar}
          alSalir={alSalir}
        />
      ),
    })

    const quitarTooltip = contexto.ui.slot({
      append: "app",
      render: () => (
        <Show keyed when={hover()}>
          {(actual) => <Tooltip contexto={contexto} actual={actual} />}
        </Show>
      ),
    })

    const quitarEvento = contexto.data.on("session.execution.succeeded", alTerminarEjecucion)

    contexto.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "usage-limits.refresh",
          title: "Actualizar límites de uso",
          group: "Límites",
          palette: true,
          slash: { name: "limites" },
          run: async () => {
            await consultar(true)

            if (estado.failed) {
              contexto.ui.toast.show({
                message: "No se pudieron consultar los límites de OpenCode Go",
                variant: "warning",
              })
              return
            }

            const go = estado.go as LimitesGo | null
            if (!go) {
              contexto.ui.toast.show({
                message: "Sin datos de OpenCode Go en esta sesión",
                variant: "warning",
              })
              return
            }

            const valores = [
              porcentaje(go.rolling.percent),
              porcentaje(go.weekly.percent),
              porcentaje(go.monthly.percent),
            ]
            const maximo = Math.max(...valores)
            const limitado = go.rolling.limited || go.weekly.limited || go.monthly.limited

            contexto.ui.toast.show({
              message: `5 h ${valores[0]}% · Semanal ${valores[1]}% · Mensual ${valores[2]}%`,
              variant: limitado || maximo >= 90 ? "error" : maximo >= 70 ? "warning" : "success",
            })
          },
        },
      ],
    }))

    void consultar(false)
    const temporizador = setInterval(() => void consultar(false), INTERVALO_MS)

    return () => {
      activo = false
      clearInterval(temporizador)
      if (temporizadorEvento) clearTimeout(temporizadorEvento)
      if (salirTimer) clearTimeout(salirTimer)
      quitarEvento()
      if (typeof quitarPanel === "function") quitarPanel()
      if (typeof quitarTooltip === "function") quitarTooltip()
    }
  },
})
