import { db, getConfigDefinition, type ConfigDefinition } from "./db.js";

export interface EffectiveConfigItem extends ConfigDefinition {
  effective_value: string;
  source: "global" | "override";
}

export function parseValue(definition: ConfigDefinition, raw: string): unknown {
  if (definition.type === "int") {
    const value = Number(raw);
    if (!Number.isInteger(value)) throw new Error(`${definition.label} 必须是整数`);
    return value;
  }
  if (definition.type === "bool") {
    if (raw !== "true" && raw !== "false") {
      throw new Error(`${definition.label} 必须是 true 或 false`);
    }
    return raw === "true";
  }
  if (definition.type === "json") {
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error(`${definition.label} 不是合法 JSON`);
    }
  }
  return raw;
}

export function validateValue(definition: ConfigDefinition, raw: string): void {
  const value = parseValue(definition, raw);
  const validation = JSON.parse(definition.validation || "{}") as {
    min?: number;
    max?: number;
    pattern?: string;
    enum?: string[];
  };

  if (typeof value === "number") {
    if (validation.min !== undefined && value < validation.min) {
      throw new Error(`${definition.label} 不能小于 ${validation.min}`);
    }
    if (validation.max !== undefined && value > validation.max) {
      throw new Error(`${definition.label} 不能大于 ${validation.max}`);
    }
  }

  if (definition.type === "string") {
    const text = String(value);
    if (validation.pattern && !new RegExp(validation.pattern).test(text)) {
      throw new Error(`${definition.label} 格式不正确`);
    }
    if (validation.enum && !validation.enum.includes(text)) {
      throw new Error(`${definition.label} 必须是 ${validation.enum.join(" / ")}`);
    }
  }
}

export function getEffectiveConfig(
  scopeType: "global" | "screen" | "device",
  scopeId = "",
): EffectiveConfigItem[] {
  const definitions = db
    .prepare("SELECT * FROM config_defs ORDER BY group_name, sort_order, key")
    .all() as ConfigDefinition[];

  const overrides = new Map<string, string>();
  if (scopeType !== "global" && scopeId) {
    const rows = db
      .prepare(
        "SELECT config_key, value FROM config_overrides WHERE scope_type = ? AND scope_id = ?",
      )
      .all(scopeType, scopeId) as Array<{ config_key: string; value: string }>;
    for (const row of rows) overrides.set(row.config_key, row.value);
  }

  return definitions.map((definition) => {
    const override = overrides.get(definition.key);
    return {
      ...definition,
      effective_value: override ?? definition.current_value,
      source: override !== undefined ? "override" : "global",
    };
  });
}

export function setGlobalValue(key: string, value: string): void {
  const definition = getConfigDefinition(key);
  if (!definition) throw new Error(`未知配置项: ${key}`);
  validateValue(definition, value);
  db.prepare("UPDATE config_defs SET current_value = ?, updated_at = ? WHERE key = ?")
    .run(value, new Date().toISOString(), key);
}

export function setOverride(
  scopeType: "screen" | "device",
  scopeId: string,
  key: string,
  value: string,
): void {
  const definition = getConfigDefinition(key);
  if (!definition) throw new Error(`未知配置项: ${key}`);
  validateValue(definition, value);
  db.prepare(`
    INSERT INTO config_overrides (scope_type, scope_id, config_key, value, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(scope_type, scope_id, config_key)
    DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(scopeType, scopeId, key, value, new Date().toISOString());
}

export function deleteOverride(
  scopeType: "screen" | "device",
  scopeId: string,
  key: string,
): void {
  db.prepare(
    "DELETE FROM config_overrides WHERE scope_type = ? AND scope_id = ? AND config_key = ?",
  ).run(scopeType, scopeId, key);
}
