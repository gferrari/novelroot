# Actualizaciones

La app se actualiza sola: al abrir **Menú → Acerca de** consulta un manifiesto, y si hay una versión
más nueva descarga **solo `novelroot.exe`**, lo verifica y lo instala al reiniciar. Las voces, los
modelos, el sidecar MCP y tus proyectos no se tocan.

## Dónde se publica

La URL por defecto del manifiesto está en `app/src/lib/appInfo.ts`:

```
https://gferrari.dev/novelroot/updates/latest.json
```

Se puede cambiar sin recompilar con `localStorage["novelroot.update.url"]`, útil para probar.

## Formato de `latest.json`

```json
{
  "version": "0.1.0-alpha.3",
  "url": "https://gferrari.dev/novelroot/updates/novelroot-0.1.0-alpha.3.exe",
  "sha256": "…",
  "size": 12345678,
  "notes": "Notas cortas que se muestran en el diálogo."
}
```

- `version`: la versión de `app/package.json` / `tauri.conf.json` del build nuevo.
- `url`: HTTPS del exe. El servidor **tiene que mandar CORS** (`Access-Control-Allow-Origin`),
  porque el webview lo baja con `fetch`.
- `sha256`: hash del exe (se verifica antes de instalar; si no coincide, aborta).
- `size` y `notes` son opcionales.

## Preparar la carpeta de updates

1. Compilar: `npm --prefix app run tauri:build`.
2. El exe nuevo es `app/src-tauri/target/release/novelroot.exe`.
3. Calcular el hash:
   `Get-FileHash app/src-tauri/target/release/novelroot.exe -Algorithm SHA256`
4. Copiar el exe a la carpeta `updates/` del sitio como `novelroot-<version>.exe`.
5. Escribir `latest.json` con esos datos y subir la carpeta al sitio.

`updates/.htaccess` (para que el webview pueda descargarlo):

```apache
<IfModule mod_headers.c>
  Header set Access-Control-Allow-Origin "*"
</IfModule>
```

## Sobre GitHub

- `raw.githubusercontent.com` y GitHub Pages mandan `Access-Control-Allow-Origin: *`, así que
  pueden servir el manifiesto o el exe si el archivo está en el repositorio.
- Los **assets de un Release** no mandan CORS: bajar el exe directo de un Release falla desde el
  webview. Por eso el exe va en el sitio (o en Pages), no como asset.

## Qué NO actualiza

- Voces, modelos y `ptts.exe`: siguen del portable.
- `novelroot-mcp.exe`: se actualiza con el portable completo (está en uso mientras la app corre).
- Proyectos y configuración: no se tocan.

Si el exe nuevo cambia de formato de datos o trae modelos nuevos, conviene el portable completo.
