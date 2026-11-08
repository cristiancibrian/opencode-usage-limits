import { Plugin } from "@opencode/plugin"

/**
 * Entrada de servidor.
 *
 * El plugin vive en la TUI (`./tui`); esta entrada existe para que el paquete
 * se pueda listar en `opencode.json` y publicar como plugin de OpenCode.
 */
export default Plugin.define({
  id: "usage-limits.server",
  setup() {},
})
