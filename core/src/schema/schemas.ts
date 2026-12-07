import type { EntitySchema, SelectOption } from "./types.ts";

/**
 * Persistence contract plus Spanish presentation fallback. The app localizes
 * label/help/placeholder/singular/options by kind, key and option value; never
 * translate key, heading, folder, value, tone or titleKey here.
 */

export const MOVEMENT_OPTIONS: readonly SelectOption[] = [
  {
    value: "ki",
    label: "Ki",
    tone: "ki",
    description: "presenta el mundo y lo que está en juego",
  },
  {
    value: "sho",
    label: "Sho",
    tone: "sho",
    description: "desarrolla: se investiga, se complica",
  },
  {
    value: "ten",
    label: "Ten",
    tone: "ten",
    description: "giro: lo que se creía deja de valer",
  },
  {
    value: "ketsu",
    label: "Ketsu",
    tone: "ketsu",
    description: "desenlace: se resuelve y se paga lo planteado",
  },
  { value: "sin", label: "Sin movimiento", tone: "sin" },
];

export const FLOW_OPTIONS: readonly SelectOption[] = [
  { value: "story", label: "Historia", description: "Escena narrativa visible por defecto." },
  { value: "branch", label: "Rama", description: "Rama corta o convergencia." },
  { value: "system", label: "Sistema", description: "Nodo técnico oculto en la vista narrativa." },
];

export const CHECKPOINT_OPTIONS: readonly SelectOption[] = [
  { value: "true", label: "Sí" },
  { value: "false", label: "No" },
];

export const CHARACTER_STATUS_OPTIONS: readonly SelectOption[] = [
  { value: "principal", label: "Principal" },
  { value: "secundario", label: "Secundario" },
  { value: "mencionado", label: "Mencionado" },
];

export const LOCATION_KIND_OPTIONS: readonly SelectOption[] = [
  { value: "exterior", label: "Exterior" },
  { value: "interior", label: "Interior" },
  { value: "ruta", label: "Ruta" },
  { value: "otro", label: "Otro" },
];

export const NOTE_STATUS_OPTIONS: readonly SelectOption[] = [
  { value: "open", label: "Abierta" },
  { value: "done", label: "Resuelta" },
];

export const SCENE_SCHEMA: EntitySchema = {
  kind: "scene",
  folder: "structure",
  label: "Escenas",
  singular: "Escena",
  titleKey: "title",
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    { key: "title", label: "Título", type: "text", required: true, placeholder: "1.1 Nueva escena" },
    {
      key: "route",
      label: "Ruta",
      type: "text",
      placeholder: "Principal",
      help: "Carril del Mapa. Si queda vacío, la escena va a la ruta principal.",
    },
    {
      key: "flow",
      label: "Tipo de flujo",
      type: "select",
      options: FLOW_OPTIONS,
      help: "Historia, rama o sistema. Si queda vacío, se trata como Historia.",
    },
    {
      key: "checkpoint",
      label: "Checkpoint",
      type: "select",
      options: CHECKPOINT_OPTIONS,
      help: "Marca esta escena como destino de retorno de un loop.",
    },
    {
      key: "terminal",
      label: "Terminal",
      type: "select",
      options: CHECKPOINT_OPTIONS,
      help: "Marca esta escena como final: no recibe ni genera transiciones implícitas.",
    },
    {
      key: "cluster",
      label: "Grupo del Mapa",
      type: "text",
      help: "Agrupa escenas relacionadas para colapsarlas en la vista estructural.",
    },
    { key: "chapter", label: "Capítulo", type: "number" },
    { key: "movement", label: "Movimiento", type: "select", options: MOVEMENT_OPTIONS },
    { key: "location", label: "Lugar", type: "ref", ref: "locations" },
    {
      key: "locationDetail",
      label: "Detalle del lugar",
      type: "text",
      help: "Cuarto o zona dentro del lugar.",
      placeholder: "la puerta, el pasillo, el sótano",
    },
    { key: "time", label: "Hora", type: "text", placeholder: "Noche" },
    { key: "deaths", label: "Muertes", type: "number" },
    {
      key: "background",
      label: "Fondo",
      type: "ref",
      ref: "media",
      help: "Id del fondo, por ejemplo bg_test_room.",
    },
    { key: "source", label: "Origen", type: "readonly", derived: true },
  ],
  sections: [
    { key: "summary", heading: "Summary", label: "Resumen", type: "text", rows: 3 },
    { key: "wants", heading: "Wants", label: "Qué quiere", type: "text" },
    { key: "obstacle", heading: "Obstacle", label: "Qué se le cruza", type: "text" },
    { key: "changes", heading: "Changes", label: "Qué cambia", type: "text" },
    { key: "worse", heading: "Worse", label: "Qué empeora", type: "text" },
    { key: "promise", heading: "Promise", label: "Promesa", type: "text" },
    { key: "learns", heading: "Learns", label: "Qué aprende", type: "text" },
    { key: "stillOpen", heading: "Still open", label: "Qué queda abierto", type: "text" },
    { key: "authorNotes", heading: "Author notes", label: "Notas de autor", type: "text" },
    {
      key: "beats",
      heading: "Beats",
      label: "Pasos",
      type: "list",
      listStyle: "ordered",
      help: "Un paso por línea.",
    },
    {
      key: "draftPointer",
      heading: "Draft pointer",
      label: "Puntero al borrador",
      type: "text",
      placeholder: "script/e1_4.md",
    },
  ],
  layout: [
    { type: "field", key: "title" },
    { type: "section", key: "summary" },
    { type: "row", keys: ["chapter", "movement"], variant: "scene-meta" },
    { type: "field", key: "route" },
    { type: "row", keys: ["flow", "checkpoint", "terminal"], variant: "scene-meta" },
    { type: "field", key: "cluster" },
    { type: "field", key: "location" },
    { type: "field", key: "locationDetail" },
    { type: "row", keys: ["time", "deaths"], variant: "scene-time" },
    { type: "field", key: "background" },
    { type: "section", key: "wants" },
    { type: "section", key: "obstacle" },
    { type: "section", key: "changes" },
    { type: "section", key: "worse" },
    { type: "section", key: "promise" },
    { type: "section", key: "learns" },
    { type: "section", key: "stillOpen" },
    { type: "section", key: "authorNotes" },
    { type: "section", key: "beats" },
    { type: "section", key: "draftPointer" },
  ],
};

export const CHARACTER_SCHEMA: EntitySchema = {
  kind: "character",
  folder: "cast",
  label: "Personajes",
  singular: "Personaje",
  titleKey: "name",
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    { key: "name", label: "Nombre", type: "text", required: true, hidden: true },
    { key: "portrait", label: "Retrato", type: "text", hidden: true, removeWhenEmpty: true },
    {
      key: "role",
      label: "Función",
      type: "textarea",
      wide: true,
      rows: 2,
      placeholder: "qué lugar ocupa en la trama",
    },
    { key: "age", label: "Edad", type: "text", placeholder: "los años, o lo que diga la obra", hidden: true },
    { key: "status", label: "Estado", type: "select", options: CHARACTER_STATUS_OPTIONS, hidden: true },
    {
      key: "design",
      label: "Diseño / assets",
      type: "textarea",
      wide: true,
      rows: 2,
      placeholder: "arte/personajes/ejemplo/retrato.png",
    },
  ],
  sections: [
    { key: "appearance", heading: "Appearance", label: "Apariencia", type: "text", rows: 4 },
    { key: "personality", heading: "Personality", label: "Personalidad", type: "text", rows: 3 },
    { key: "history", heading: "History", label: "Historia", type: "text", rows: 4 },
    { key: "wants", heading: "Wants", label: "Quiere", type: "text" },
    { key: "needs", heading: "Needs", label: "Necesita", type: "text" },
    { key: "fears", heading: "Fears", label: "Teme", type: "text" },
    { key: "believes", heading: "Believes", label: "Cree", type: "text" },
    { key: "secret", heading: "Secret", label: "Secreto", type: "text" },
    { key: "conflict", heading: "Conflict", label: "Conflicto", type: "text" },
    { key: "arc", heading: "Arc", label: "Arco", type: "text", rows: 3 },
    { key: "relationships", heading: "Relationships", label: "Relaciones", type: "text" },
    { key: "chapterArc", heading: "Chapter arc", label: "Arco por capítulo", type: "text", rows: 4 },
    { key: "quickSheet", heading: "Quick sheet", label: "Ficha rápida", type: "text", rows: 2 },
    { key: "notes", heading: "Notes", label: "Notas", type: "text", rows: 4 },
  ],
  layout: [
    { type: "field", key: "role" },
    { type: "field", key: "design" },
    { type: "section", key: "appearance" },
    { type: "section", key: "personality" },
    { type: "section", key: "history" },
    { type: "section", key: "wants" },
    { type: "section", key: "needs" },
    { type: "section", key: "fears" },
    { type: "section", key: "believes" },
    { type: "section", key: "secret" },
    { type: "section", key: "conflict" },
    { type: "section", key: "arc" },
    { type: "section", key: "relationships" },
    { type: "section", key: "chapterArc" },
    { type: "section", key: "quickSheet" },
    { type: "section", key: "notes" },
  ],
};

export const VOICE_SCHEMA: EntitySchema = {
  kind: "voice",
  folder: "style",
  label: "Voces",
  singular: "Voz",
  titleKey: "character",
  syncTitle: false,
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    // The owner is the selected character; the key is written on create and preserved,
    // but it is never a second place to reassign the voice.
    { key: "character", label: "Personaje", type: "ref", ref: "cast", required: true, hidden: true },
  ],
  sections: [
    { key: "tone", heading: "Tone", label: "Tono", type: "text", rows: 2 },
    { key: "rhythm", heading: "Rhythm", label: "Ritmo", type: "text", rows: 2 },
    { key: "marker", heading: "Marker", label: "Marcador", type: "text", rows: 2 },
    { key: "defense", heading: "Defense", label: "Defensa", type: "text", rows: 2 },
    { key: "emotionalEngine", heading: "Emotional engine", label: "Motor emocional", type: "text", rows: 2 },
    {
      key: "never",
      heading: "Never",
      label: "Nunca",
      type: "list",
      listStyle: "unordered",
      help: "Una prohibición por línea.",
    },
    { key: "arc", heading: "Arc", label: "Arco", type: "text" },
    {
      key: "samples",
      heading: "Samples",
      label: "Líneas de ejemplo",
      type: "list",
      listStyle: "unordered",
      help: "Una línea por ítem.",
    },
    { key: "notes", heading: "Notes", label: "Notas", type: "text", rows: 3 },
  ],
};

export const LOCATION_SCHEMA: EntitySchema = {
  kind: "location",
  folder: "locations",
  label: "Lugares",
  singular: "Lugar",
  titleKey: "name",
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    { key: "name", label: "Nombre", type: "text", required: true, hidden: true },
    { key: "kind", label: "Tipo", type: "select", options: LOCATION_KIND_OPTIONS },
    { key: "background", label: "Fondo", type: "text", hidden: true, removeWhenEmpty: true },
  ],
  sections: [
    { key: "description", heading: "Description", label: "Qué se ve", type: "text", rows: 4 },
    { key: "atmosphere", heading: "Atmosphere", label: "Clima", type: "text", rows: 2 },
    { key: "notes", heading: "Notes", label: "Notas", type: "text", rows: 3 },
  ],
  layout: [
    { type: "field", key: "kind" },
    { type: "section", key: "description" },
    { type: "section", key: "atmosphere" },
    { type: "section", key: "notes" },
  ],
};

export const NOTE_SCHEMA: EntitySchema = {
  kind: "note",
  folder: "notes",
  label: "Notas",
  singular: "Nota",
  titleKey: "title",
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    { key: "title", label: "Título", type: "text", required: true },
    { key: "target", label: "Destino", type: "text", placeholder: "structure/e1_4.md" },
    { key: "status", label: "Estado", type: "select", options: NOTE_STATUS_OPTIONS },
    { key: "created", label: "Creada", type: "text", hidden: true },
    // Reading-mode anchors: an author note pinned to a script excerpt. Hidden
    // from forms, but first-class for readers and MCP agents (target + line +
    // exact text locate the passage the note refers to).
    { key: "anchorLine", label: "Línea anclada", type: "number", hidden: true },
    { key: "anchorText", label: "Texto anclado", type: "text", hidden: true },
  ],
  sections: [{ key: "body", heading: "Note", label: "Nota", type: "text", rows: 5 }],
  layout: [
    { type: "field", key: "title" },
    { type: "field", key: "target" },
    { type: "field", key: "status" },
    { type: "section", key: "body" },
  ],
};

export const BIBLE_SCHEMA: EntitySchema = {
  kind: "bible",
  folder: "bible",
  label: "Biblia",
  singular: "Biblia",
  titleKey: "title",
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    { key: "title", label: "Título", type: "text", required: true, placeholder: "Biblia de la novela" },
  ],
  sections: [
    { key: "synopsis", heading: "Synopsis", label: "Sinopsis", type: "text", rows: 6, help: "Texto breve que se muestra en Inicio." },
    { key: "summary", heading: "Summary", label: "Resumen", type: "text", rows: 12, help: "Resumen completo de la historia." },
    { key: "premise", heading: "Premise", label: "Premisa", type: "text", rows: 4 },
    { key: "worldRules", heading: "World rules", label: "Reglas del mundo", type: "text", rows: 8 },
    { key: "canonRules", heading: "Canon rules", label: "Reglas de canon", type: "text", rows: 8 },
    { key: "timeline", heading: "Timeline", label: "Cronología", type: "text", rows: 6 },
    { key: "knowledgeRules", heading: "Knowledge rules", label: "Qué sabe cada quién", type: "text", rows: 6 },
    { key: "styleRules", heading: "Style rules", label: "Reglas de estilo", type: "text", rows: 6 },
    { key: "openDecisions", heading: "Open decisions", label: "Decisiones abiertas", type: "text", rows: 5 },
    { key: "sources", heading: "Sources", label: "Referencias", type: "text", rows: 4, help: "Documentos o entidades que amplían esta base." },
  ],
  layout: [
    { type: "field", key: "title" },
    { type: "section", key: "synopsis" },
    { type: "section", key: "summary" },
    { type: "section", key: "premise" },
    { type: "section", key: "worldRules" },
    { type: "section", key: "canonRules" },
    { type: "section", key: "timeline" },
    { type: "section", key: "knowledgeRules" },
    { type: "section", key: "styleRules" },
    { type: "section", key: "openDecisions" },
    { type: "section", key: "sources" },
  ],
};

export const DOCUMENT_SCHEMA: EntitySchema = {
  kind: "document",
  folder: "documents",
  label: "Documentos",
  singular: "Documento",
  titleKey: "title",
  fields: [
    { key: "id", label: "Id", type: "readonly", derived: true },
    { key: "title", label: "Título", type: "text", required: true },
  ],
  sections: [{ key: "body", heading: "Document", label: "Texto", type: "text", rows: 16 }],
};
