import type { ReactNode } from "react";
import { useI18n } from "../../i18n/useI18n";
import type { EntitySchema, EntityValue, EntityValues, FieldSpec } from "../../lib/schema/types";
import { MarkdownText } from "../MarkdownText";

type EntityReadViewProps = {
  schema: EntitySchema;
  values: EntityValues;
  identity?: ReactNode;
  variant?: "default" | "longform";
};

function fieldText(field: FieldSpec, value: EntityValue | undefined): string {
  if (value === undefined || value === null || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  const text = String(value);
  if (field.type === "select") {
    return field.options?.find((option) => option.value === text)?.label ?? text;
  }
  return text;
}

function listItems(value: EntityValue | undefined): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}

export function EntityReadView({ schema, values, identity, variant = "default" }: EntityReadViewProps) {
  const { t } = useI18n();
  const fields = schema.fields.filter((field) => !field.derived && !field.hidden);

  return (
    <div className={`entity-read${variant === "longform" ? " entity-read--longform" : ""}`}>
      {identity && <div className="entity-read__identity">{identity}</div>}

      {fields.length > 0 && (
        <dl className="entity-read__fields">
          {fields.map((field) => (
            <div className="entity-read__field" key={field.key}>
              <dt>{field.label}</dt>
              <dd>{fieldText(field, values[field.key])}</dd>
            </div>
          ))}
        </dl>
      )}

      {schema.sections.map((section) => {
        const value = values[section.key];
        const items = section.type === "list" ? listItems(value) : [];
        const text = section.type === "text" ? String(value ?? "").trim() : "";
        return (
          <section
            className={`entity-read__section${
              section.custom ? " entity-read__section--custom" : ""
            }`}
            key={section.key}
          >
            <div className="entity-read__section-head">
              <h3>{section.label}</h3>
              {section.custom && (
                <span className="form-section__badge">{t.forms.customBadge}</span>
              )}
            </div>
            {section.type === "list" ? (
              items.length > 0 ? (
                section.listStyle === "ordered" ? (
                  <ol className="entity-read__list">
                    {items.map((item, index) => (
                      <li key={`${item}-${index}`}>{item}</li>
                    ))}
                  </ol>
                ) : (
                  <ul className="entity-read__list">
                    {items.map((item, index) => (
                      <li key={`${item}-${index}`}>{item}</li>
                    ))}
                  </ul>
                )
              ) : (
                <p className="entity-read__empty">—</p>
              )
            ) : text ? (
              <MarkdownText text={text} />
            ) : (
              <p className="entity-read__empty">—</p>
            )}
          </section>
        );
      })}
      <span className="entity-read__mode">{t.common.read}</span>
    </div>
  );
}
