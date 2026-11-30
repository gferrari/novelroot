# @novelroot/core

Core TypeScript puro compartido por la app Tauri y el servidor MCP. No importa React, Tauri,
CodeMirror, DOM ni `@tauri-apps/*`.

## Contenido

- Tipos de filesystem, entidades, schemas y valores.
- Parser plano de front-matter y secciones.
- `buildValues`, `valuesSignature` y serializer section-preserving.
- Schemas del sistema, custom fields y validación de entidades/targets.
- Derivación de títulos y protección del H1 de guiones.
- `scriptReader` para la proyección de Lectura.
- Búsqueda y validación pura de proyecto.
- Normalización/comparación de paths y write queue por ruta normalizada.
- Puerto `FileSystemPort`: `read`, `list`, `save` y `archive`.

El core no conoce Tauri ni `node:fs`. La app inyecta su adapter Rust; el MCP inyecta su adapter
Node seguro. El serializer y el parser nunca se duplican en los adaptadores.

## Verificación

Desde la raíz:

```powershell
npm --prefix core run typecheck
npm --prefix core test
```

El typecheck reutiliza el TypeScript ya instalado en `app/`. Los tests usan el runner nativo de Node
26 y no agregan un framework de testing.
