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
  "version": "0.1.0-alpha.6",
  "url": "https://gferrari.dev/novelroot/updates/novelroot-0.1.0-alpha.6.exe",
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

## Checklist de publicación (cada build que se entrega)

Se actualizan **dos lugares**: el Release de GitHub (zip portable completo) y la carpeta
`updates/` del sitio (solo el exe, es lo que baja el updater).

1. `npm --prefix app run tauri:build` (o el atajo con `--config` para no recompilar el MCP).
2. Copiar el exe al portable:
   `Copy-Item -Force app\src-tauri\target\release\novelroot.exe portable\NovelRoot\novelroot.exe`
   (si la app está abierta, antes renombrarla a `novelroot.exe.running-oldN`).
3. Regenerar el zip con los 8 ítems de `portable\NovelRoot` (exe, mcp, ptts, README, THIRD_PARTY,
   licenses, models, workspaces).
4. Release: borrar el asset viejo y subir el zip nuevo (mismo tag si es la misma versión).
5. `updates/`: subir el exe como `novelroot-<version>.exe` y reescribir `latest.json` con
   `version`, `url`, `sha256`, `size` y `notes`:
   `(Get-FileHash app\src-tauri\target\release\novelroot.exe -Algorithm SHA256).Hash.ToLower()`
6. Verificar por HTTPS que `latest.json` y el exe respondan con
   `Access-Control-Allow-Origin: *`.
7. **Subir el número de versión** si el build tiene cambios: el updater compara versiones,
   no fechas; con la misma versión no ofrece actualizar.

Subida por FTP de la carpeta `updates/` (usa el netrc del usuario, nunca imprime la clave):

```powershell
$netrc = "$env:USERPROFILE\.config\nuro\netrc.gferrari"
curl.exe --netrc-file $netrc --noproxy "*" -T "latest.json" "ftp://<host>/novelroot/updates/latest.json"
curl.exe --netrc-file $netrc --noproxy "*" -T "novelroot-<version>.exe" "ftp://<host>/novelroot/updates/novelroot-<version>.exe"
```

