import { useEffect, useState } from "react";
import { parseMediaIndex } from "../../../core/src/media.ts";
import { listEntities } from "../lib/schema/entity";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { readText } from "../lib/tauri";

export type ScriptCatalogOption = {
  value: string;
  label: string;
};

export type ScriptCatalogs = {
  characters: ScriptCatalogOption[];
  backgrounds: ScriptCatalogOption[];
  sounds: ScriptCatalogOption[];
  scenes: ScriptCatalogOption[];
  loading: boolean;
};

const EMPTY: ScriptCatalogs = {
  characters: [],
  backgrounds: [],
  sounds: [],
  scenes: [],
  loading: false,
};

function pushUnique(
  items: ScriptCatalogOption[],
  used: Set<string>,
  option: ScriptCatalogOption,
): void {
  const value = option.value.trim();
  if (!value || used.has(value)) return;
  used.add(value);
  items.push({ value, label: option.label.trim() || value });
}

export function useScriptCatalogs(workspace: string, enabled = true): ScriptCatalogs {
  const { character: characterSchema, scene: sceneSchema, location: locationSchema } =
    useWorkspaceSchemas();
  const [catalogs, setCatalogs] = useState<ScriptCatalogs>(EMPTY);

  useEffect(() => {
    if (!enabled) {
      setCatalogs(EMPTY);
      return;
    }
    let cancelled = false;
    setCatalogs((current) => ({ ...current, loading: true }));

    void Promise.all([
      listEntities(`${workspace}/cast`, characterSchema).catch(() => []),
      listEntities(`${workspace}/structure`, sceneSchema).catch(() => []),
      listEntities(`${workspace}/locations`, locationSchema).catch(() => []),
      readText(`${workspace}/media/index.json`).catch(() => null),
    ])
      .then(async ([characters, scenes, locations, mediaDoc]) => {
        const characterOptions: ScriptCatalogOption[] = [];
        const characterIds = new Set<string>();
        for (const character of characters) {
          pushUnique(characterOptions, characterIds, {
            value: character.title,
            label:
              character.title === character.id
                ? character.id
                : `${character.title} · ${character.id}`,
          });
        }

        const sceneOptions: ScriptCatalogOption[] = [];
        const sceneIds = new Set<string>();
        for (const scene of scenes) {
          pushUnique(sceneOptions, sceneIds, {
            value: scene.id,
            label: `${scene.id} · ${scene.title}`,
          });
        }

        const backgroundOptions: ScriptCatalogOption[] = [];
        const backgroundIds = new Set<string>();
        const soundOptions: ScriptCatalogOption[] = [];
        const soundIds = new Set<string>();
        if (mediaDoc) {
          try {
            const mediaIndex = parseMediaIndex(mediaDoc.content);
            for (const asset of mediaIndex.assets) {
              if (asset.kind === "background" || asset.kind === "cg") {
                pushUnique(backgroundOptions, backgroundIds, {
                  value: asset.id,
                  label: asset.title === asset.id ? asset.id : `${asset.id} · ${asset.title}`,
                });
              } else if (asset.kind === "audio") {
                pushUnique(soundOptions, soundIds, {
                  value: asset.id,
                  label: asset.title === asset.id ? asset.id : `${asset.id} · ${asset.title}`,
                });
              }
            }
          } catch {
            // Scene and location values remain visible when they reference an id
            // that is not in the current Media index.
          }
        }
        for (const scene of scenes) {
          const id = String(scene.values.background || "").trim();
          if (id) pushUnique(backgroundOptions, backgroundIds, { value: id, label: `${id} · ${scene.title}` });
        }
        for (const location of locations) {
          const id = String(location.values.background || "").trim();
          if (id) pushUnique(backgroundOptions, backgroundIds, { value: id, label: `${id} · ${location.title}` });
        }

        if (cancelled) return;
        setCatalogs({
          characters: characterOptions,
          backgrounds: backgroundOptions,
          sounds: soundOptions,
          scenes: sceneOptions,
          loading: false,
        });
      })
      .catch(() => {
        if (!cancelled) setCatalogs({ ...EMPTY, loading: false });
      });

    return () => {
      cancelled = true;
    };
  }, [characterSchema, enabled, locationSchema, sceneSchema, workspace]);

  return catalogs;
}
