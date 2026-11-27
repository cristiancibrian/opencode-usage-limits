# opencode-usage-limits

Plugin TUI para [OpenCode](https://opencode.ai) que muestra en el sidebar los
límites de uso de **OpenCode Go**:

- **5 h** — ventana móvil de 5 horas.
- **Semanal**.
- **Mensual**.

El diseño sigue a los plugins de OpenAI y Claude: título en negritas y cada
período en un bloque con porcentaje **disponible**, barra sólida de 14 segmentos
y reinicio debajo. El color cambia a ámbar al quedar 40% o menos y a rojo al
quedar 15% o menos, o cuando el límite ya está bloqueado.

```text
OpenCode Go · Suscripción

5 h: 100% disponible
██████████████
Reinicio en 1 h 47 min

Semanal: 92% disponible
█████████████░
Reinicio en 3 h 54 min

Mensual: 74% disponible
██████████░░░░
Reinicio en 12 d 19 h
Actualizado 16:30
```

## Instalación

Instala el plugin desde GitHub:

```sh
opencode plugin add github:cristiancibrian/opencode-usage-limits
```

También puedes instalar una versión específica:

```sh
opencode plugin add github:cristiancibrian/opencode-usage-limits@v0.2.0
```

El plugin queda en la configuración global de OpenCode. Para que el sidebar se
muestre, activa `session.sidebar` en `~/.config/opencode/cli.json`:

```json
{
  "session": {
    "sidebar": "auto"
  }
}
```

Después de instalarlo, ejecuta `/reload` si aún no aparece.

## Uso

El bloque aparece en `sidebar.content` **solo si el proveedor seleccionado es
OpenCode Go** (`opencode-go`). Se oculta con OpenAI, OpenCode Zen y cualquier
otro proveedor, aunque el nombre del modelo sea igual. Los tooltips y el
comando `/limites` siguen la misma condición. Las consultas automáticas a
Console se omiten mientras está seleccionado otro proveedor.

- Se actualiza al seleccionar OpenCode Go.
- Se refresca cada 60 segundos.
- Se refresca 10 segundos después de terminar una ejecución de sesión.
- Guarda el último resultado en el storage del plugin para mostrarlo aunque la
  red falle.
- Al pasar el mouse por un medidor muestra la fecha exacta de reinicio.
- Los textos de reinicio se recalculan cada 30 segundos, sin consultas extra.
- Si falla la consulta, conserva la cuota anterior y avisa que está desactualizada.

Comandos:

- **Actualizar límites de uso** — comando de paleta.
- `/limites` — atajo de barra.

## Requisitos

- OpenCode 2.2.x.
- Sesión iniciada en OpenCode Console con un plan Go, Go Plus o Go Teams.
- La ruta `/api/experimental/usage/limits` es experimental. El plugin usa
  `client.experimental.usage.limits` y, si no existe, intenta el alias
  `client.usage.limits`.

Si no hay plan Go o no hay sesión de Console, el bloque muestra
`Sin datos de OpenCode Go` sin afectar al resto de la TUI.

## Cómo funciona

El plugin no guarda credenciales. Usa el cliente autenticado de la TUI para
llamar al servidor de OpenCode:

```ts
const respuesta = await context.client.experimental.usage.limits({
  location: context.location ?? context.data.location.default(),
})
```

El servidor consulta la sesión de OpenCode Console y devuelve:

```json
{
  "go": {
    "rolling": { "percent": 0, "limited": false, "resetsAt": 1794174767000 },
    "weekly": { "percent": 8, "limited": false, "resetsAt": 1794182400000 },
    "monthly": { "percent": 26, "limited": false, "resetsAt": 1795276389000 }
  }
}
```

`rolling` es el límite de 5 horas. `percent` es el porcentaje usado y
`resetsAt` es la fecha de reinicio en milisegundos.

## Desarrollo local

Para cargarlo como plugin local, copia el contenido del repositorio a:

```text
~/.config/opencode/plugins/usage-limits/
```

OpenCode descubre automáticamente los directorios de plugins en esa ruta.

## Licencia

MIT. Consulta [LICENSE](./LICENSE).
