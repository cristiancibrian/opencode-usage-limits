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
import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"

/** Cadencia normal de consulta. */
const INTERVALO_MS = 60_000
/** Espera tras terminar una ejecución antes de refrescar, para agrupar eventos. */
const REFRESCO_EVENTO_MS = 10_000
/** Si el último dato es más reciente que esto, no se vuelve a pedir. */
const VIGENCIA_MS = 30_000
/** Segmentos de la barra. */
const ANCHO_BARRA = 14
/** Recalcular los textos de reinicio sin consultar de nuevo la API. */
const TICK_MS = 30_000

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

/** Texto de reinicio, con el mismo formato que OpenAI y Claude. */
function etiquetaReinicio(momento: number, ahora: number): string {
  if (!Number.isFinite(momento) || momento <= 0) return "Reinicio no informado"
  const diferencia = momento - ahora
  if (diferencia <= 0) return "Reinicio pendiente de confirmar"

  const minutos = Math.ceil(diferencia / 60_000)
  if (minutos < 60) return `Reinicio en ${minutos} min`

  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `Reinicio en ${horas} h ${minutos % 60} min`

  return `Reinicio en ${Math.floor(horas / 24)} d ${horas % 24} h`
}

function actualizado(momento: number, ahora: number): string {
  const fecha = new Date(momento)
  const hora = fecha.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })
  if (fecha.toDateString() === new Date(ahora).toDateString()) return `Actualizado ${hora}`
  return `Actualizado ${fecha.toLocaleDateString("es-MX", { day: "numeric", month: "short" })} ${hora}`
}

function disponible(medidor: Medidor): number {
  return 100 - porcentaje(medidor.percent)
}

/** Color semántico del tema activo según el consumo. */
function colorMedidor(contexto: any, medidor: Medidor) {
  const tema = contexto.theme
  const feedback = tema?.text?.feedback ?? {}
  const restante = disponible(medidor)

  if (medidor.limited || restante <= 15) return feedback.error?.base ?? tema.text.base
  if (restante <= 40) return feedback.warning?.base ?? tema.text.base
  return feedback.success?.base ?? tema.text.base
}

/** Barra de cuota disponible, igual que OpenAI y Claude. */
function barra(restante: number): string {
  const llenos = Math.round((porcentaje(restante) / 100) * ANCHO_BARRA)
  return "█".repeat(llenos) + "░".repeat(ANCHO_BARRA - llenos)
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

  return (
    <box flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1} flexShrink={0}>
      <text fg={tema.text.base}><b>OpenCode Go · Suscripción</b></text>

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
            const alPasar = (evento: any) => props.alPasar(fila, evento, indice())
            const alSalir = () => props.alSalir(indice())

            return (
              <box flexDirection="column" paddingTop={1} flexShrink={0}>
                <text fg={tema.text.base} onMouseOver={alPasar} onMouseOut={alSalir}>
                  {`${fila.etiqueta}: ${disponible(fila.medidor)}% disponible`}
                </text>
                <text fg={color()} selectable={false} onMouseOver={alPasar} onMouseOut={alSalir}>
                  {barra(disponible(fila.medidor))}
                </text>
                <text fg={tema.text.muted} onMouseOver={alPasar} onMouseOut={alSalir}>
                  {etiquetaReinicio(fila.medidor.resetsAt, props.ahora())}
                </text>
              </box>
            )
          }}
        </For>

        <Show when={filas().some((fila) => fila.medidor.limited)}>
          <text fg={tema.text.feedback?.error?.base ?? tema.text.base}>Límite alcanzado</text>
        </Show>
        <Show when={props.estado.failed}>
          <text fg={tema.text.feedback?.warning?.base ?? tema.text.base}>Sin conexión · Datos desactualizados</text>
        </Show>
        <Show when={props.estado.fetchedAt}>
          <text fg={tema.text.muted}>{actualizado(props.estado.fetchedAt, props.ahora())}</text>
        </Show>
      </Show>
    </box>
  )
}

function Tooltip(props: any) {
  const tema = props.contexto.theme
  const actual = props.actual
  const color = colorMedidor(props.contexto, actual.fila.medidor)

  // 4 líneas de texto + 2 del borde = 6 filas. La altura debe ser exacta:
  // si el popup queda encima del puntero, OpenTUI dispara mouseout y el
  // tooltip se oculta y reaparece sin fin.
  const ancho = 40
  const alto = 6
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
      <text fg={tema.text.base} wrapMode="none">
        <b>{actual.fila.titulo}</b>
      </text>
      <text fg={color} wrapMode="none">{`Usado: ${porcentaje(actual.fila.medidor.percent)}%`}</text>
      <text fg={tema.text.muted} wrapMode="none">
        {`Se reinicia: ${formatoReinicio.format(new Date(actual.fila.medidor.resetsAt))}`}
      </text>
      <text fg={color} wrapMode="none">
        {actual.fila.medidor.limited ? "Límite alcanzado" : "Dentro del límite"}
      </text>
    </box>
  )
}

export default Plugin.define({
  id: "usage-limits.tui",
  setup(contexto: any) {
    // Seguir el proveedor seleccionado, no el nombre del modelo ni el último mensaje.
    const usandoGo = () => contexto.ui.model.current()?.providerID === "opencode-go"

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
    const [ahora, setAhora] = createSignal(Date.now())

    const [hover, setHover] = createSignal<
      { fila: Fila; x: number; y: number } | undefined
    >(undefined)

    /** Pide los límites al servidor; conserva el último dato si algo falla. */
    const consultar = async (forzar: boolean) => {
      if (!activo || !usandoGo() || consultando) return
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
        if (!activo || !usandoGo()) return

        await actualizarEstado((borrador: any) => {
          borrador.go = datos?.go ?? null
          borrador.workspace = datos?.workspace ?? null
          borrador.fetchedAt = Date.now()
          borrador.failed = false
        })
      } catch {
        if (!activo || !usandoGo()) return
        await actualizarEstado((borrador: any) => {
          borrador.failed = true
        })
      } finally {
        consultando = false
      }
    }

    /** Refresco diferido tras terminar una ejecución. */
    const alTerminarEjecucion = () => {
      if (!activo || !usandoGo()) return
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
        <Show when={usandoGo()}>
          <Panel
            contexto={contexto}
            estado={estado}
            ahora={ahora}
            alPasar={alPasar}
            alSalir={alSalir}
          />
        </Show>
      ),
    })

    const quitarTooltip = contexto.ui.slot({
      append: "app",
      render: () => (
        <Show when={usandoGo()}>
          <Show keyed when={hover()}>
            {(actual) => <Tooltip contexto={contexto} actual={actual} />}
          </Show>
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
          enabled: usandoGo,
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

    createEffect(on(usandoGo, (seleccionado) => {
      if (seleccionado) {
        void consultar(false)
        return
      }
      // Evitar tooltips rezagados y refrescos pendientes al cambiar de proveedor.
      hoverSeq++
      hoverIndice = -1
      setHover(undefined)
      if (salirTimer) clearTimeout(salirTimer)
      if (temporizadorEvento) {
        clearTimeout(temporizadorEvento)
        temporizadorEvento = undefined
      }
    }))
    const temporizador = setInterval(() => void consultar(false), INTERVALO_MS)
    const reloj = setInterval(() => setAhora(Date.now()), TICK_MS)

    return () => {
      activo = false
      clearInterval(temporizador)
      clearInterval(reloj)
      if (temporizadorEvento) clearTimeout(temporizadorEvento)
      if (salirTimer) clearTimeout(salirTimer)
      quitarEvento()
      if (typeof quitarPanel === "function") quitarPanel()
      if (typeof quitarTooltip === "function") quitarTooltip()
    }
  },
})
