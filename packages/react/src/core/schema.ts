// A value checked against a JSON Schema by a standard validator (@cfworker/json-schema, draft 2020-12), its faults told
// as the desktop drops them: each says where it is, what is wrong, and which list item or map entry holds it, so a
// reader can drop that alone. The value is read as JSON holds it: a field holding undefined is left out, and a number
// that is not finite is no number.
import { Validator } from '@cfworker/json-schema'

export type Path = (string | number)[]
/** Where a fault is, from the top; the list item or map entry that holds it, if any; the sentence that names it. */
export type Fault = { at: Path; entry?: Path; says: string }
type Schema = { $ref?: string; $defs?: Record<string, Schema>; properties?: Record<string, Schema>; additionalProperties?: unknown; items?: Schema }

// What only says that a part below it has faults: the part's own fault is told instead.
const summary = new Set(['properties', 'items', 'prefixItems', 'additionalProperties', '$ref', 'allOf', 'anyOf', 'oneOf', 'if'])
const validators = new WeakMap<object, Validator>()
const validatorOf = (schema: object) => {
  let v = validators.get(schema)
  if (!v) validators.set(schema, (v = new Validator(schema as never, '2020-12', false)))
  return v
}

const at = (pointer: string): string[] =>
  pointer
    .replace(/^#/, '')
    .split('/')
    .slice(1)
    .map((s) => decodeURIComponent(s).replaceAll('~1', '/').replaceAll('~0', '~')) // the URI fragment form of a JSON Pointer
const named = (name: string, path: Path) => name + path.map((k) => (typeof k === 'number' ? `[${k}]` : `.${k}`)).join('')

// A value that may be one of several things (`anyOf`), told apart by its `kind`: only the faults of the kind it says it is.
// One of no kind there is has that as its one fault.
type Found = { keyword: string; keywordLocation: string; instanceLocation: string; error: string }
function ofItsKind(errors: Found[]): Found[] {
  const others = errors.flatMap((e) => {
    const branch = e.keyword === 'const' && e.instanceLocation.endsWith('/kind') && /^(.*\/anyOf)\/\d+\//.exec(e.keywordLocation)
    return branch ? [{ e, any: branch[1], branch: branch[0], value: e.instanceLocation.slice(0, -'/kind'.length) }] : []
  })
  const under = (e: Found, rule: string, value: string) =>
    e.keywordLocation.startsWith(rule) && (e.instanceLocation === value || e.instanceLocation.startsWith(`${value}/`))
  const kept = errors.filter((e) => !others.some((o) => under(e, o.branch, o.value)))
  const none = others.filter(
    (o, i) =>
      !kept.some((e) => under(e, `${o.any}/`, o.value)) && others.findIndex((x) => x.any === o.any && x.value === o.value) === i,
  )
  return [...kept, ...none.map((o) => o.e)]
}

/** The faults of `value` against `schema`, named from `name`. */
export function faultsOf(schema: object, value: unknown, name: string): Fault[] {
  const root = schema as Schema
  const json: unknown = JSON.parse(JSON.stringify(value) ?? 'null')
  const resolved = (s: Schema): Schema => (s.$ref ? { ...root.$defs?.[s.$ref.split('/').pop()!], ...s, $ref: undefined } : s)
  // The path with its list indices as numbers, and the deepest list item or map entry on it: what holds the fault.
  const read = (keys: string[]) => {
    let rule = resolved(root),
      v = json,
      entry: Path | undefined
    const path: Path = []
    for (const k of keys) {
      if (Array.isArray(v)) {
        path.push(Number(k))
        entry = [...path]
        rule = resolved(rule.items ?? {})
      } else {
        path.push(k)
        if (rule.properties && Object.hasOwn(rule.properties, k)) rule = resolved(rule.properties[k])
        else if (rule.additionalProperties && typeof rule.additionalProperties === 'object') {
          entry = [...path]
          rule = resolved(rule.additionalProperties as Schema)
        } else rule = {}
      }
      v = (v as Record<string, unknown> | undefined)?.[k]
    }
    return { path, entry, v }
  }
  return ofItsKind(validatorOf(schema).validate(json).errors)
    .filter((e) => !summary.has(e.keyword))
    .flatMap((e) => {
      // A field missing is a fault at that field, as one holding the wrong thing is.
      const missing = e.keyword === 'required' ? /required property "(.*)"/.exec(e.error)?.[1] : undefined
      const { path, entry, v } = read([...at(e.instanceLocation), ...(missing === undefined ? [] : [missing])])
      // A list past its most: each item past it is its own fault, so those alone are dropped.
      if (e.keyword === 'maxItems' && Array.isArray(v)) {
        const most = Number(/\((\d+) > (\d+)\)/.exec(e.error)?.[2] ?? v.length)
        return v.slice(most).map((_, i) => {
          const item = [...path, most + i]
          return { at: item, entry: item, says: `${named(name, item)} is past the ${most} it may hold.` }
        })
      }
      const says = e.keyword === 'false' ? ' is no field here.' : missing !== undefined ? ' is missing.' : `: ${e.error}`
      return [{ at: path, ...(entry && { entry }), says: `${named(name, path)}${says}` }]
    })
}
