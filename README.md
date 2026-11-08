# opencode-usage-limits

Plugin TUI para [OpenCode](https://opencode.ai) que muestra en el sidebar los
límites de uso de **OpenCode Go**:

- **5 h** — ventana móvil de 5 horas.
- **Semanal**.
- **Mensual**.

Cada medidor muestra una barra, el porcentaje usado y el tiempo restante para
que se reinicie. El color cambia a ámbar al 70% y a rojo al 90% o cuando el
límite ya está bloqueado.

```text
Límites de uso
5 h      ▱▱▱▱▱▱▱▱▱▱   0% ↻1h47m
Semanal  ▰▱▱▱▱▱▱▱▱▱   8% ↻3h54m
Mensual  ▰▰▰▱▱▱▱▱▱▱  26% ↻12d19h
Actualizado hace unos segundos
```

## Instalación

Instala el plugin desde GitHub:

```sh
opencode plugin add github:cristiancibrian/opencode-usage-limits
```

También puedes instalar una versión específica:

```sh
opencode plugin add github:cristiancibrian/opencode-usage-limits@main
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

Después de instalarlo, reinicia OpenCode o ejecuta `/reload`.

## Uso

El bloque aparece en `sidebar.content`, junto a otros plugins del sidebar.

- Se actualiza al arrancar.
- Se refresca cada 60 segundos.
- Se refresca 10 segundos después de terminar una ejecución de sesión.
- Guarda el último resultado en el storage del plugin para mostrarlo aunque la
  red falle.
- Al pasar el mouse por un medidor muestra la fecha exacta de reinicio.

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
