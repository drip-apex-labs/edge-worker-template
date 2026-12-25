// Apex Edge Worker v1.2.40 — generated from drip-apex-labs/Apex packages/edge-worker — do not edit here.
// src/limits.ts
var DEFAULT_ORIGIN_FETCH_TIMEOUT_MS = 5e3;
var DEFAULT_MAX_MUTATION_BYTES = 256 * 1024;
var DEFAULT_MAX_CONFIG_BYTES = 2 * 1024 * 1024;

// ../shared-runtime/src/ordered-rules.ts
function orderedGroupKey(metadata) {
  const rule = metadata?.orderedRule;
  const legacy = metadata?.personalization;
  return rule ? rule.flagId + "\0" + (rule.environmentKey ?? "") : legacy ? "personalization\0" + (legacy.id ?? legacy.key) : void 0;
}
function suppressOrderedAssignments(assignments, entry, attributionOnly = () => false, forces) {
  const stopped = /* @__PURE__ */ new Set();
  return assignments.filter((assignment) => {
    const metadata = entry(assignment);
    const rule = metadata?.orderedRule;
    const legacy = metadata?.personalization;
    const key = orderedGroupKey(metadata);
    if (key && stopped.has(key)) return false;
    const parentForced = rule && (forces?.[rule.flagId] || metadata?.featureFlag && forces?.[metadata.featureFlag.key]);
    if (key && !attributionOnly(assignment) && (parentForced || (rule ?? legacy)?.stopAfterMatch !== false)) stopped.add(key);
    return true;
  });
}
function deferredOrderedEntries(entries, entry, unknown, exclusionGroups = [], forces = {}) {
  const byId = /* @__PURE__ */ new Map();
  const ordered = /* @__PURE__ */ new Map();
  for (const item of entries) {
    const metadata = entry(item);
    if (metadata?.id) byId.set(metadata.id, item);
    const key = orderedGroupKey(metadata);
    if (key) ordered.set(key, [...ordered.get(key) ?? [], item]);
  }
  if (!ordered.size) return /* @__PURE__ */ new Set();
  const connected = /* @__PURE__ */ new Map();
  const dependents = /* @__PURE__ */ new Map();
  const link = (map, from, to) => map.set(from, [...map.get(from) ?? [], to]);
  const join = (a, b, exclusion) => {
    link(connected, a, b);
    link(connected, b, a);
    link(dependents, a, b);
    if (exclusion) link(dependents, b, a);
  };
  for (const members of ordered.values()) {
    for (let i = 1; i < members.length; i++) join(members[i - 1], members[i], false);
  }
  for (const group of exclusionGroups) {
    const members = group.members.map((member) => byId.get(member.experimentId)).filter((item) => item !== void 0);
    for (let i = 1; i < members.length; i++) join(members[0], members[i], true);
  }
  const component = new Set([...ordered.values()].flat());
  const componentQueue = [...component];
  for (let i = 0; i < componentQueue.length; i++) {
    for (const peer of connected.get(componentQueue[i]) ?? []) {
      if (!component.has(peer)) {
        component.add(peer);
        componentQueue.push(peer);
      }
    }
  }
  const deferred = new Set(entries.filter((item) => component.has(item) && unknown(item, forces)));
  const queue = [...deferred];
  for (let i = 0; i < queue.length; i++) {
    for (const peer of dependents.get(queue[i]) ?? []) {
      if (!deferred.has(peer)) {
        deferred.add(peer);
        queue.push(peer);
      }
    }
  }
  return deferred;
}

// ../shared-runtime/src/assign-targeting-context.ts
var MAX_ATTRIBUTE_STRING_LENGTH = 256;
var ATTRIBUTE_NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,63}$/;
var RESERVED_ATTRIBUTE = /^(?:apex\.internal\.|experiment\.)/;
var UNSAFE_ATTRIBUTE_NAMES = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function isAssignDevice(value) {
  return value === "desktop" || value === "mobile" || value === "tablet";
}
function isAttributeValue(value) {
  return value === null || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) || typeof value === "string" && value.length <= 2 * MAX_ATTRIBUTE_STRING_LENGTH && Array.from(value).length <= MAX_ATTRIBUTE_STRING_LENGTH && !/[\u0000-\u001f\u007f]/u.test(value);
}
function isAttributeName(value) {
  return typeof value === "string" && ATTRIBUTE_NAME.test(value) && !RESERVED_ATTRIBUTE.test(value) && !UNSAFE_ATTRIBUTE_NAMES.has(value);
}
function isAssignAttributeRule(rule) {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) return false;
  const { attribute, operator, value } = rule;
  if (!isAttributeName(attribute)) return false;
  if (operator === "exists") return true;
  if (operator === "equals") return isAttributeValue(value);
  if (operator === "contains") return typeof value === "string";
  return (operator === "in" || operator === "not_in") && Array.isArray(value) && value.every((item) => typeof item === "string");
}
function readAssignAttribute(attribute, context) {
  if (attribute === "device.type") return context.device;
  if (attribute === "geo.country") return context.country;
  if (attribute === "visitor.returning") return context.visitorReturning;
  return context.attributes && Object.prototype.hasOwnProperty.call(context.attributes, attribute) ? context.attributes[attribute] : void 0;
}
function matchesAssignAttributeRule(rule, context) {
  const { attribute, operator, value } = rule;
  const actual = readAssignAttribute(attribute, context);
  if (actual === void 0) return false;
  switch (operator) {
    case "exists":
      return actual !== null;
    case "equals":
      return actual === value;
    case "contains":
      return typeof actual === "string" && typeof value === "string" && actual.includes(value);
    case "in":
      return Array.isArray(value) && value.includes(String(actual));
    case "not_in":
      return Array.isArray(value) && !value.includes(String(actual));
    default:
      return false;
  }
}

// ../shared-runtime/src/force-map.ts
function parseForceString(value) {
  if (isHeldForce(value.trim())) return {};
  let map = null;
  for (const pair of value.split(",")) {
    const separator = pair.lastIndexOf(":");
    const rawExperimentId = separator < 0 ? void 0 : pair.slice(0, separator);
    const rawVariationId = separator < 0 ? void 0 : pair.slice(separator + 1);
    const experimentId = rawExperimentId?.trim();
    const variationId = rawVariationId?.trim();
    if (experimentId && variationId) (map ??= {})[experimentId] = variationId;
  }
  return map;
}
function resolveRuleVariation(variations, handle) {
  if (!handle) return void 0;
  return variations.find((candidate) => handle === "off" ? candidate.isControl : handle === "on" ? !candidate.isControl : candidate.id === handle || candidate.publicId === handle);
}
function resolveForceMap(map, experiments) {
  const resolved = {};
  for (const [experimentHandle, variationHandle] of Object.entries(map ?? {})) {
    const rules = experiments?.filter((candidate) => candidate?.orderedRule && Array.isArray(candidate.variations) && (candidate.featureFlag?.key === experimentHandle || candidate.orderedRule.flagId === experimentHandle));
    if (rules?.length) {
      const valid = isHeldForce(variationHandle) || rules.some((rule) => resolveRuleVariation(rule.variations, variationHandle));
      if (!valid) continue;
      resolved[experimentHandle] = variationHandle;
      for (const rule of rules) {
        const variation = resolveRuleVariation(rule.variations, variationHandle);
        resolved[rule.id] = isHeldForce(variationHandle) || !variation ? FORCE_HELD : variation.id;
      }
      continue;
    }
    const experiment = experiments?.find(
      (candidate) => Boolean(candidate?.id) && Array.isArray(candidate.variations) && (candidate.id === experimentHandle || candidate.publicId === experimentHandle)
    );
    resolved[experiment ? experiment.id : experimentHandle] = experiment && !isHeldForce(variationHandle) ? experiment.variations.find(
      (candidate) => candidate.id === variationHandle || candidate.publicId === variationHandle
    )?.id ?? variationHandle : variationHandle;
  }
  return Object.keys(resolved).length > 0 ? resolved : null;
}
var QA_URL_PARAMS = [
  "drip_qa",
  "drip_force",
  "drip_experiment",
  "drip_variation",
  "drip_harness",
  "drip_debug",
  "drip_devtools",
  "drip_screenshot",
  "apex_debug",
  "apex_force"
];
function isQaUrlParam(key) {
  return key === "drip_p" || QA_URL_PARAMS.some((prefix) => key.startsWith(prefix));
}
function stripQaParams(search) {
  const raw = search.replace(/^\?/, "");
  if (!raw) return "";
  const kept = raw.split("&").filter((segment) => !isQaUrlParam(segment.split("=")[0]));
  return kept.length ? "?" + kept.join("&") : "";
}
var FORCE_HELD = "~";
function isHeldForce(variation) {
  return variation === FORCE_HELD;
}
function pinnedForceIds(map) {
  return Object.keys(map ?? {}).filter((id) => !isHeldForce(map[id]));
}

// ../shared-runtime/src/targeting-core.ts
var MAX_PATTERN_LENGTH = 1024;
var MAX_CACHE_ENTRIES = 256;
var regexCache = /* @__PURE__ */ new Map();
function cacheRegex(pattern, compiled) {
  if (!regexCache.has(pattern) && regexCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = regexCache.keys().next().value;
    if (oldest !== void 0) regexCache.delete(oldest);
  }
  regexCache.set(pattern, compiled);
}
function safeRegexTestDetailed(pattern, input) {
  if (!pattern || pattern.length > MAX_PATTERN_LENGTH) return { matched: false };
  if (regexCache.has(pattern)) {
    const cached = regexCache.get(pattern);
    return { matched: cached ? cached.test(input) : false };
  }
  let compiled = null;
  try {
    compiled = new RegExp(pattern);
  } catch {
    compiled = null;
  }
  cacheRegex(pattern, compiled);
  return { matched: compiled ? compiled.test(input) : false };
}
function safeRegexTest(pattern, input) {
  return safeRegexTestDetailed(pattern, input).matched;
}
function foldCase(text) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i], upper = char.toUpperCase();
    out += upper.length !== 1 || char.charCodeAt(0) > 127 && upper.charCodeAt(0) < 128 ? char : upper;
  }
  return out;
}
var LINE_TERMINATOR = /[\n\r\u2028\u2029]/;
function globPieceMatches(text, pattern) {
  const pieces = pattern.split("_____");
  if (pieces.length === 1) return text === pattern;
  const first = pieces[0], last = pieces[pieces.length - 1];
  if (text.length < first.length + last.length || !text.startsWith(first) || !text.endsWith(last)) return false;
  const end = text.length - last.length;
  let position = first.length;
  for (let i = 1; i < pieces.length - 1; i += 1) {
    const found = text.indexOf(pieces[i], position);
    if (found < 0 || found + pieces[i].length > end) return false;
    position = found + pieces[i].length;
  }
  return true;
}
function globMatches(text, pattern) {
  if (!LINE_TERMINATOR.test(text) && !LINE_TERMINATOR.test(pattern)) return globPieceMatches(text, pattern);
  const textParts = text.split(/([\n\r\u2028\u2029])/), patternParts = pattern.split(/([\n\r\u2028\u2029])/);
  if (textParts.length !== patternParts.length) return false;
  return textParts.every((part, i) => i % 2 ? part === patternParts[i] : globPieceMatches(part, patternParts[i]));
}
function evalSimpleUrlPart(actual, pattern, isPath) {
  let core = pattern;
  if (isPath) {
    if (core.startsWith("/")) core = core.slice(1);
    if (core.endsWith("/")) core = core.slice(0, -1);
  }
  const text = foldCase(actual), folded = foldCase(core);
  if (!isPath) return globMatches(text, folded);
  const lead = text.startsWith("/") ? [0, 1] : [0];
  for (const start of lead) {
    const rest = text.slice(start);
    for (const end of rest.endsWith("/") ? [0, 1] : [0]) {
      if (globMatches(rest.slice(0, rest.length - end), folded)) return true;
    }
  }
  return false;
}
function evalSimpleUrlTarget(actual, pattern) {
  try {
    const expected = new URL(pattern.replace(/^([^:/?]*)\./i, "https://$1.").replace(/\*/g, "_____"), "https://_____");
    const components = [
      [actual.host, expected.host, false],
      [actual.pathname, expected.pathname, true]
    ];
    if (expected.hash) components.push([actual.hash, expected.hash, false]);
    expected.searchParams.forEach((value, key) => components.push([actual.searchParams.get(key) || "", value, false]));
    return !components.some(([value, expectedValue, path]) => !evalSimpleUrlPart(value, expectedValue, path));
  } catch {
    return false;
  }
}
function unescapeRegexLiteral(value) {
  return value.replace(/\\([.*+?^${}()|[\]\\\/])/g, "$1");
}
function evaluateUrlRuleDetailed(url, rule) {
  try {
    const parsed = new URL(url, "https://_");
    const matchType = rule.matchType ?? rule.match_type;
    if (matchType === "contains") {
      const actual = parsed.href.toLowerCase();
      const pattern = rule.pattern.toLowerCase();
      return { matched: actual.includes(pattern) || actual.includes(unescapeRegexLiteral(pattern)) };
    }
    if (rule.type === "regex") {
      const escaped = rule.pattern.replace(/([^\\])\//g, "$1\\/");
      const absolute = safeRegexTestDetailed(escaped, parsed.href);
      if (absolute.matched) return absolute;
      return safeRegexTestDetailed(escaped, parsed.href.substring(parsed.origin.length));
    }
    return { matched: evalSimpleUrlTarget(parsed, rule.pattern) };
  } catch {
    return { matched: false };
  }
}
var LEGACY_RAW_QUERY_OPERATORS = /* @__PURE__ */ new Set(["contains", "not_contains", "starts_with", "ends_with"]);
function resolveUrlQueryConditionOperands(condition, search) {
  const raw = String(condition.value ?? "");
  if (LEGACY_RAW_QUERY_OPERATORS.has(String(condition.operator)) && !raw.includes("=")) {
    return { actual: search, expected: condition.value };
  }
  const trimmed = raw.trim();
  const index = trimmed.indexOf("=");
  const name = (index < 0 ? trimmed : trimmed.slice(0, index)).trim();
  const actual = name ? new URLSearchParams(search).get(name) ?? void 0 : void 0;
  if (condition.operator === "is_set" || condition.operator === "is_empty") {
    return { actual, expected: condition.value };
  }
  return { actual, expected: index < 0 ? "" : trimmed.slice(index + 1) };
}
function stringValues(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (value == null) return [];
  return [String(value)];
}
function meaningful(value) {
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value !== "string" || value.trim().length > 0;
}
function compareNumber(actual, expected, predicate) {
  const a = Number(Array.isArray(actual) ? actual[0] : actual);
  const b = Number(Array.isArray(expected) ? expected[0] : expected);
  return Number.isFinite(a) && Number.isFinite(b) && predicate(a, b);
}
function wildcardRegexSource(pattern) {
  return "^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$";
}
function segmentConditionRegexSource(condition, expected = condition.value) {
  const first = stringValues(expected)[0] ?? "";
  if (condition.operator === "matches_regex") return first;
  if (condition.operator === "matches_wildcard") return wildcardRegexSource(first);
  return null;
}
function matchSegmentConditionValues(condition, actual, expected = condition.value) {
  const actualValues = stringValues(actual);
  const expectedValues = stringValues(expected);
  const first = expectedValues[0] ?? "";
  switch (condition.operator) {
    case "equals":
      return actualValues.some((value) => value === String(expected ?? ""));
    case "not_equals":
      return !actualValues.some((value) => value === String(expected ?? ""));
    case "contains":
      return actualValues.some((value) => expectedValues.length > 1 ? expectedValues.includes(value) : value.includes(first));
    case "not_contains":
      return !actualValues.some((value) => expectedValues.length > 1 ? expectedValues.includes(value) : value.includes(first));
    case "starts_with":
      return actualValues.some((value) => value.startsWith(first));
    case "ends_with":
      return actualValues.some((value) => value.endsWith(first));
    case "is_set":
      return meaningful(actual);
    case "is_empty":
      return !meaningful(actual);
    case "in":
      return actualValues.some((value) => expectedValues.includes(value));
    case "not_in":
      return !actualValues.some((value) => expectedValues.includes(value));
    case "matches_wildcard":
      return actualValues.some((value) => safeRegexTest(wildcardRegexSource(first), value));
    case "matches_regex":
      return actualValues.some((value) => safeRegexTest(first, value));
    case "greater_than":
      return compareNumber(actual, expected, (a, b) => a > b);
    case "greater_than_or_equal":
      return compareNumber(actual, expected, (a, b) => a >= b);
    case "less_than":
      return compareNumber(actual, expected, (a, b) => a < b);
    case "less_than_or_equal":
      return compareNumber(actual, expected, (a, b) => a <= b);
    default:
      return false;
  }
}

// ../shared-runtime/src/regex-safety.ts
function isRegexOuterQuantifierStart(pattern, index) {
  return pattern[index] !== "?" && isRegexQuantifierStart(pattern, index);
}
function isRegexQuantifierStart(pattern, index) {
  const char = pattern[index];
  if (char === "*" || char === "+" || char === "?") return true;
  if (char !== "{") return false;
  const end = pattern.indexOf("}", index + 1);
  if (end === -1) return false;
  return /^\{\d+(?:,\d*)?\}$/.test(pattern.slice(index, end + 1));
}
var MAX_BOUNDED_BITS = 12;
var INPUT_BITS = 14;
var MAX_WORK_BITS = 31;
function runTooCostly(run, unanchored) {
  const unbounded = run.unbounded + (unanchored ? 1 : 0);
  return unbounded > 2 || run.bits > MAX_BOUNDED_BITS || unbounded === 2 && run.bits > 1;
}
function atomsOverlap(separator, atoms) {
  if (atoms.length === 0) return false;
  if (separator === "." || /[^\x00-\x7f]|^\[\^|\\[DWSsuxcpPk0-9]/.test(separator)) return true;
  try {
    const sep = new RegExp(`^(?:${separator})$`);
    const repeats = atoms.map((atom) => new RegExp(`^(?:${atom})$`));
    for (let code = 0; code < 128; code += 1) {
      const char = String.fromCharCode(code);
      if (sep.test(char) && repeats.some((atom) => atom.test(char))) return true;
    }
    return false;
  } catch {
    return true;
  }
}
function escapeEnd(pattern, index) {
  const rest = pattern.slice(index + 1);
  const multi = rest.match(/^(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|c[A-Za-z]|0[0-7]{0,2})/)?.[0];
  return index + 1 + (multi?.length ?? 1);
}
var scanCache = /* @__PURE__ */ new Map();
function scanRegex(pattern) {
  const cached = scanCache.get(pattern);
  if (cached) return cached;
  const scan = scanRegexUncached(pattern);
  if (scanCache.size >= 256) scanCache.delete(scanCache.keys().next().value);
  scanCache.set(pattern, scan);
  return scan;
}
function isSafeRegexPattern(pattern) {
  if (!pattern || pattern.length > MAX_PATTERN_LENGTH) return false;
  const scan = scanRegex(pattern);
  const choiceBits = Math.log2(Math.max(scan.choiceWork, 1));
  return scan.ok && scan.adjacent < 2 && !scan.costs.some((cost) => runTooCostly(cost, scan.unanchored) || cost.bits > 0 && (cost.unbounded + (scan.unanchored ? 1 : 0)) * INPUT_BITS + cost.bits + choiceBits > MAX_WORK_BITS);
}
function literalAlternativesExclusive(content) {
  if (!/^(?:[^\\[\](){}|*+?.^$]|\\[^A-Za-z0-9|]|\|)*$/.test(content) || /[^\x00-\x7f]/.test(content)) return false;
  const alternatives = content.split("|").map((alternative) => alternative.replace(/\\(.)/g, "$1").toLowerCase());
  return alternatives.every((a, i) => a.length > 0 && alternatives.every((b, j) => i === j || !b.startsWith(a)));
}
function scanRegexUncached(pattern) {
  const unsafe = { ok: false, adjacent: 0, unanchored: true, costs: [], choiceWork: 0 };
  let adjacentMax = 0;
  const groups = [];
  let classStart = -1;
  let hasBackreference = false;
  let hasQuantifiedGroup = false;
  let hasQuantifierInGroup = false;
  let hasQuantifiedBackreference = false;
  let run = { adjacent: 0, unbounded: 0, bits: 0, atoms: [], own: 0 };
  const runCosts = [];
  const record = () => {
    runCosts.push({ unbounded: run.unbounded, bits: run.bits });
    for (const group of groups) {
      if (group.lookaround) group.inner = { unbounded: Math.max(group.inner.unbounded, run.unbounded), bits: Math.max(group.inner.bits, run.bits) };
    }
  };
  let topLevelAlternation = false;
  const merge = (runs) => ({
    adjacent: Math.max(...runs.map((r) => r.adjacent)),
    unbounded: Math.max(...runs.map((r) => r.unbounded)),
    bits: Math.max(...runs.map((r) => r.bits)),
    atoms: [...new Set(runs.flatMap((r) => r.atoms))],
    // A later separator closes the merged run only when every alternative is open; the largest
    // count would let an open branch erase what a closed one carries (#16795 round 74:
    // ^/(?:[a-z]*x[a-z]*1|[a-z]*x)2[a-z]*x[a-z]*3$).
    own: Math.min(...runs.map((r) => r.own))
  });
  let atom = "";
  let atomSize = 1, choiceWork = 0;
  const grow = (size) => {
    const innermost = groups[groups.length - 1];
    if (innermost) innermost.cur += size;
  };
  const noteAtom = (source) => {
    atom = source;
    atomSize = 1;
    grow(1);
    for (const group of groups) group.atoms.add(source);
  };
  let previousWasQuantifier = false;
  const separate = (source, literal, next) => {
    if (isRegexQuantifierStart(pattern, next)) return;
    const overlaps = atomsOverlap(source, run.atoms);
    if (literal || !overlaps) run = { ...run, adjacent: 0 };
    if (!overlaps) run = { adjacent: run.adjacent, unbounded: run.unbounded - (run.own > 0 ? 1 : 0), bits: run.bits, atoms: [], own: 0 };
  };
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    const quantifierFollows = previousWasQuantifier;
    previousWasQuantifier = false;
    if (classStart >= 0) {
      if (char === "\\") {
        index += 1;
      } else if (char === "]") {
        noteAtom(pattern.slice(classStart, index + 1));
        classStart = -1;
        separate(atom, false, index + 1);
      }
      continue;
    }
    if (char === "\\") {
      const numericBackreference = pattern.slice(index + 1).match(/^[1-9][0-9]*/)?.[0];
      const namedBackreference = pattern[index + 1] === "k" ? pattern.slice(index + 2).match(/^<[^>]+>/)?.[0] : void 0;
      if (numericBackreference || namedBackreference) {
        hasBackreference = true;
        const backreferenceEnd = numericBackreference ? index + 1 + numericBackreference.length : index + 2 + namedBackreference.length;
        if (isRegexQuantifierStart(pattern, backreferenceEnd)) {
          hasQuantifiedBackreference = true;
        }
        noteAtom("[\\s\\S]");
        index = backreferenceEnd - 1;
        continue;
      }
      if (index + 1 >= pattern.length) return unsafe;
      const start = index;
      const end = escapeEnd(pattern, start);
      const kind = pattern[start + 1];
      index = end - 1;
      if (kind === "b" || kind === "B") continue;
      noteAtom(pattern.slice(start, end));
      separate(atom, !/[dDwWsS]/.test(kind), end);
      continue;
    }
    if (char === "[") {
      classStart = index;
      continue;
    }
    if (char === "(") {
      const prefix = pattern.slice(index + 1).match(/^\?(?::|=|!|<=|<!|<[^>]*>)/)?.[0] ?? "";
      if (!prefix && pattern[index + 1] === "?") return unsafe;
      const lookaround = /^\?(?:=|!|<=|<!)$/.test(prefix);
      const fresh = { adjacent: 0, unbounded: 0, bits: 0, atoms: [], own: 0 };
      groups.push({ cur: 0, best: 0, content: index + 1 + prefix.length, hasAlternation: false, hasQuantifier: false, start: lookaround ? fresh : run, branches: [], atoms: /* @__PURE__ */ new Set(), lookaround, outer: run, inner: { unbounded: 0, bits: 0 } });
      if (lookaround) run = fresh;
      index += prefix.length;
      continue;
    }
    if (char === "|") {
      const current = groups[groups.length - 1];
      if (current) {
        current.hasAlternation = true;
        current.best = Math.max(current.best, current.cur);
        current.cur = 0;
        current.branches.push(run);
        run = current.start;
      } else {
        topLevelAlternation = true;
        run = { adjacent: 0, unbounded: 0, bits: 0, atoms: [], own: 0 };
      }
      continue;
    }
    if (isRegexQuantifierStart(pattern, index)) {
      const current = groups[groups.length - 1];
      if (current) {
        current.hasQuantifier = true;
        hasQuantifierInGroup = true;
      }
      let bits = 0;
      let unbounded = false;
      let adjacentRepeat = false;
      let times = 1;
      if (char === "{") {
        const close = pattern.indexOf("}", index + 1);
        const [min, max] = pattern.slice(index + 1, close).split(",");
        if (max === void 0) {
          bits = 0;
          times = Number(min);
        } else if (max.trim() === "") {
          unbounded = true;
          adjacentRepeat = true;
          times = Math.max(Number(min), 1);
        } else {
          bits = Number(max) > Number(min) ? Math.log2(Number(max) - Number(min) + 1) : 0;
          adjacentRepeat = Number(max) > 16;
          times = Number(max);
        }
        index = close;
      } else if (!quantifierFollows) {
        if (char === "?") bits = 1;
        else {
          unbounded = true;
          adjacentRepeat = true;
        }
      }
      if (times > 1) grow(atomSize * (times - 1));
      if (bits > 0) choiceWork += atomSize * Math.max(times, 1);
      if (unbounded || bits > 0) {
        run = { adjacent: run.adjacent + (adjacentRepeat ? 1 : 0), unbounded: run.unbounded + (unbounded ? 1 : 0), bits: run.bits + bits, atoms: [.../* @__PURE__ */ new Set([...run.atoms, atom])], own: run.own + (unbounded ? 1 : 0) };
        record();
      }
      adjacentMax = Math.max(adjacentMax, run.adjacent);
      previousWasQuantifier = true;
      continue;
    }
    if (char === ")") {
      const group = groups.pop();
      if (!group) return unsafe;
      const quantified = isRegexOuterQuantifierStart(pattern, index + 1);
      hasQuantifiedGroup = hasQuantifiedGroup || quantified;
      if (quantified && (group.hasQuantifier || group.hasAlternation))
        return unsafe;
      const next = pattern[index + 1];
      const optional = !group.lookaround && (next === "?" || next === "*" || next === "{" && /^\{0+(?:,\d*)?\}/.test(pattern.slice(index + 1)));
      let groupRun = merge([...group.branches, run, ...optional ? [group.start] : []]);
      const size = Math.max(group.best, group.cur);
      if (group.branches.length) {
        const choices = literalAlternativesExclusive(pattern.slice(group.content, index)) ? 0 : Math.log2(group.branches.length + 1);
        if (choices) choiceWork += size * (group.branches.length + 1);
        groupRun = { ...groupRun, bits: groupRun.bits + choices, atoms: [.../* @__PURE__ */ new Set([...groupRun.atoms, ...group.atoms])] };
      }
      if (group.lookaround) {
        const inner = { unbounded: Math.max(group.inner.unbounded, groupRun.unbounded), bits: Math.max(group.inner.bits, groupRun.bits) };
        run = { ...group.outer, unbounded: group.outer.unbounded + inner.unbounded, bits: group.outer.bits + inner.bits, own: group.outer.own + inner.unbounded };
      } else run = groupRun;
      record();
      adjacentMax = Math.max(adjacentMax, run.adjacent);
      atom = group.atoms.size ? `(?:${[...group.atoms].join("|")})` : "[\\s\\S]";
      atomSize = Math.max(size, 1);
      grow(size);
      const parent = groups[groups.length - 1];
      if (parent) {
        parent.hasQuantifier = parent.hasQuantifier || group.hasQuantifier || quantified;
        parent.hasAlternation = parent.hasAlternation || group.hasAlternation;
      }
      continue;
    }
    if (char === "^" || char === "$") continue;
    noteAtom(char === "." ? "." : char.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
    separate(atom, char !== ".", index + 1);
  }
  const ok = classStart < 0 && groups.length === 0 && !(hasBackreference && (hasQuantifiedGroup || hasQuantifierInGroup || hasQuantifiedBackreference));
  return { ok, adjacent: adjacentMax, unanchored: pattern[0] !== "^" || topLevelAlternation, costs: runCosts, choiceWork };
}
function regexRequiresClientEvaluation(pattern) {
  if (!pattern || pattern.length > MAX_PATTERN_LENGTH || isSafeRegexPattern(pattern)) return false;
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return SCOPED_MODIFIER_GROUP.test(pattern);
  }
}
var SCOPED_MODIFIER_GROUP = /\(\?(?:[a-z]+(?:-[a-z]*)?|-[a-z]+):/;
function urlRuleRequiresClientEvaluation(rule) {
  if (!rule || rule.type !== "regex" || typeof rule.pattern !== "string") return false;
  if ((rule.matchType ?? rule.match_type) === "contains") return false;
  return regexRequiresClientEvaluation(rule.pattern.replace(/([^\\])\//g, "$1\\/"));
}
function segmentConditionRequiresClientEvaluation(condition, expected = condition.value) {
  const source = segmentConditionRegexSource(condition, expected);
  return source !== null && regexRequiresClientEvaluation(source);
}
function evaluateUrlRuleOnServer(url, rule) {
  if (urlRuleRequiresClientEvaluation(rule)) return { matched: false, indeterminate: true };
  return evaluateUrlRuleDetailed(url, rule);
}

// ../shared-runtime/src/worker-targeting.ts
var EDGE_SEGMENT_CONDITION_OPERATORS = /* @__PURE__ */ new Set([
  "equals",
  "contains",
  "matches_wildcard",
  "matches_regex"
]);
function edgeSegmentConditionOperatorIsSupported(operator, device = false) {
  return typeof operator === "string" && (device ? operator === "equals" || operator === "not_equals" : EDGE_SEGMENT_CONDITION_OPERATORS.has(operator));
}
function isRuleObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function edgeSegmentRulesAreWellFormed(value) {
  if (value == null) return true;
  return Array.isArray(value) && value.every((rule) => {
    if (!isRuleObject(rule)) return false;
    if (rule.rules == null) return true;
    if (!isRuleObject(rule.rules)) return false;
    const { conditions, groups } = rule.rules;
    return (conditions == null || Array.isArray(conditions) && conditions.every(isRuleObject)) && (groups == null || Array.isArray(groups) && groups.every((group) => Array.isArray(group) && group.every(isRuleObject)));
  });
}
function edgeSegmentsAreWellFormed(value) {
  return value == null || Array.isArray(value) && value.every(isRuleObject);
}
function edgeDeviceAttributeRule(rule) {
  if (!rule || typeof rule !== "object") return false;
  const { attribute, operator, value } = rule;
  if (attribute !== "device.type") return false;
  const isDevice = (entry) => entry === "desktop" || entry === "mobile" || entry === "tablet";
  return operator === "equals" ? isDevice(value) : (operator === "in" || operator === "not_in") && Array.isArray(value) && value.length > 0 && value.every(isDevice);
}
function edgeUrlRuleRequiresClientEvaluation(rule) {
  return Boolean(
    rule && typeof rule === "object" && typeof rule.pattern === "string" && rule.pattern && urlRuleRequiresClientEvaluation(rule)
  );
}
function edgeUrlRulesRequireClientEvaluation(rules) {
  return Array.isArray(rules) && rules.some(edgeUrlRuleRequiresClientEvaluation);
}
function edgeSegmentConditionRequiresClientEvaluation(condition) {
  if (!condition || typeof condition !== "object") return false;
  const expected = condition.signal === "url.query" ? resolveUrlQueryConditionOperands(condition, "").expected : condition.value;
  return segmentConditionRequiresClientEvaluation(condition, expected);
}
function edgeSegmentRuleConditions(rule) {
  const groups = Array.isArray(rule?.rules?.groups) ? rule.rules.groups.filter((group) => Array.isArray(group) && group.length > 0) : [];
  if (groups.length) return groups.flat();
  return Array.isArray(rule?.rules?.conditions) ? rule.rules.conditions : [];
}
function edgeSegmentRulesAreUrlOnly(rules, options = {}) {
  if (!edgeSegmentRulesAreWellFormed(rules) || !Array.isArray(rules)) return false;
  return rules.every((rule) => {
    const groupedConditions = Array.isArray(rule.rules?.groups) ? rule.rules.groups.flat() : [];
    const conditions = groupedConditions.length ? groupedConditions : Array.isArray(rule.rules?.conditions) ? rule.rules.conditions : [];
    if (!conditions.length) return false;
    return conditions.every(
      (condition) => condition.js == null && edgeSegmentConditionOperatorIsSupported(condition.operator, (options.chargePlane || options.assignContext) && (condition.signal === "device.type" || condition.signal === "visitor.returning")) && !edgeSegmentConditionRequiresClientEvaluation(condition) && (condition.signal === "url.full" || condition.signal === "url.path" || condition.signal === "url.query" || condition.signal === "geo.country" || (options.chargePlane || options.assignContext) && (condition.signal === "device.type" || condition.signal === "visitor.returning" && typeof condition.value === "boolean"))
    );
  });
}
function edgeTargetingIsWorkerReproducible(targeting, options = {}) {
  if (!targeting) return true;
  return edgeAudienceTargetingIsWorkerReproducible(targeting, options) && edgeUrlTargetingIsWorkerReproducible(targeting);
}
function edgeAudienceTargetingIsWorkerReproducible(targeting, options = {}) {
  if (!edgeSegmentRulesAreWellFormed(targeting.segmentRules) || !edgeSegmentsAreWellFormed(targeting.segments)) return false;
  if (targeting.deviceType != null && targeting.deviceType !== "all" && !((options.chargePlane || options.assignContext) && isAssignDevice(targeting.deviceType))) return false;
  if (targeting.attributes != null && (!Array.isArray(targeting.attributes) || !targeting.attributes.every((rule) => options.chargePlane ? edgeDeviceAttributeRule(rule) : options.assignContext === true && isAssignAttributeRule(rule)))) return false;
  if (Array.isArray(targeting.segments) && targeting.segments.length > 0) {
    const expandedSegmentRules = Array.isArray(targeting.segmentRules) ? targeting.segmentRules : [];
    if (!targeting.segments.every(
      (segment) => typeof segment.id === "string" && expandedSegmentRules.some((rule) => rule.id === segment.id)
    )) return false;
  }
  if (Array.isArray(targeting.segmentRules) && !edgeSegmentRulesAreUrlOnly(targeting.segmentRules, options)) return false;
  return true;
}
function edgeUrlTargetingIsWorkerReproducible(targeting) {
  return !edgeUrlRulesRequireClientEvaluation(targeting.url) && (!Array.isArray(targeting.pageRules) || targeting.pageRules.every(edgePageRuleIsUrlDriven));
}
function edgePageRuleIsUrlDriven(rule) {
  if (!rule || typeof rule !== "object") return false;
  const mode = rule.trigger?.mode;
  return !rule.advancedCondition?.code?.trim() && !rule.trigger?.triggerJs?.trim() && mode !== "manual-callback" && mode !== "manual-api" && !edgeUrlRulesRequireClientEvaluation(rule.includeRules) && !edgeUrlRulesRequireClientEvaluation(rule.excludeRules);
}
function evalUrlRule(url, rule) {
  if (!rule || typeof rule.pattern !== "string" || !rule.pattern) return false;
  return evaluateUrlRuleOnServer(url, rule).matched;
}
function matchUrlRules(url, rules) {
  if (!rules.length) return true;
  let hasInclude = false;
  let included = false;
  for (const rule of rules) {
    const matched = evalUrlRule(url, rule);
    if (rule.include === false) {
      if (matched) return false;
    } else {
      hasInclude = true;
      if (matched) included = true;
    }
  }
  return included || !hasInclude;
}
function matchEdgePageRule(url, rule) {
  if (rule.disabled || rule.trigger?.disabled) return false;
  const includeRules = Array.isArray(rule.includeRules) ? rule.includeRules : [];
  const excludeRules = Array.isArray(rule.excludeRules) ? rule.excludeRules.map((item) => ({ ...item, include: false })) : [];
  return matchUrlRules(url, [...includeRules, ...excludeRules]);
}
function matchEdgePageRules(url, rules, mode) {
  if (!rules.length) return true;
  let hasInclude = false;
  let included = false;
  let allIncludedMatched = true;
  for (const rule of rules) {
    const matched = matchEdgePageRule(url, rule);
    if (rule.include === false) {
      if (matched) return false;
    } else {
      hasInclude = true;
      if (matched) included = true;
      else allIncludedMatched = false;
    }
  }
  return !hasInclude || (mode === "all" ? allIncludedMatched : included);
}
function matchesEdgeUrlTargeting(targeting, url) {
  if (!targeting) return true;
  if (!edgeUrlTargetingIsWorkerReproducible(targeting)) return false;
  if (Array.isArray(targeting.url) && !matchUrlRules(url, targeting.url)) {
    return false;
  }
  if (Array.isArray(targeting.pageRules) && !matchEdgePageRules(url, targeting.pageRules, targeting.pageMatchMode)) {
    return false;
  }
  return true;
}
function edgeSegmentConditionOperands(url, context, condition) {
  let parsed;
  try {
    parsed = new URL(url, "https://_");
  } catch {
    return null;
  }
  if (condition.signal === "url.full") return { actual: parsed.href, expected: condition.value };
  if (condition.signal === "url.path") return { actual: parsed.pathname, expected: condition.value };
  if (condition.signal === "url.query") {
    return resolveUrlQueryConditionOperands(condition, stripQaParams(parsed.search));
  }
  if (condition.signal === "geo.country") return { actual: context.country || void 0, expected: condition.value };
  if (condition.signal === "device.type" && context.device) return { actual: context.device, expected: condition.value };
  if (condition.signal === "visitor.returning" && typeof context.visitorReturning === "boolean" && typeof condition.value === "boolean") return { actual: context.visitorReturning, expected: condition.value };
  return null;
}
function matchEdgeSegmentCondition(url, context, condition) {
  if (!condition || typeof condition !== "object") return false;
  if (!edgeSegmentConditionOperatorIsSupported(condition.operator, condition.signal === "device.type" || condition.signal === "visitor.returning")) return false;
  if (edgeSegmentConditionRequiresClientEvaluation(condition)) return false;
  const operands = edgeSegmentConditionOperands(url, context, condition);
  if (!operands) return false;
  return matchSegmentConditionValues(
    condition,
    operands.actual,
    operands.expected
  );
}
function matchEdgeSegmentRule(url, context, rule) {
  const groups = Array.isArray(rule.rules?.groups) ? rule.rules.groups.filter((group) => Array.isArray(group) && group.length > 0) : [];
  if (groups.length) {
    return groups.every(
      (group) => group.some((condition) => matchEdgeSegmentCondition(url, context, condition))
    );
  }
  const conditions = Array.isArray(rule.rules?.conditions) ? rule.rules.conditions : [];
  if (!conditions.length) return false;
  const operator = rule.rules?.operator === "or" ? "or" : "and";
  return operator === "or" ? conditions.some((condition) => matchEdgeSegmentCondition(url, context, condition)) : conditions.every((condition) => matchEdgeSegmentCondition(url, context, condition));
}
function matchEdgeSegmentRules(url, visitor, rules, mode) {
  if (!edgeSegmentRulesAreWellFormed(rules) || !Array.isArray(rules)) return false;
  if (!rules.length) return true;
  const context = typeof visitor === "string" ? { country: visitor } : visitor ?? {};
  let hasInclude = false;
  let included = false;
  let allIncludedMatched = true;
  for (const rule of rules) {
    const matched = matchEdgeSegmentRule(url, context, rule);
    if (rule.include === false) {
      if (matched) return false;
    } else {
      hasInclude = true;
      if (matched) included = true;
      else allIncludedMatched = false;
    }
  }
  return !hasInclude || (mode === "all" ? allIncludedMatched : included);
}
function hasAssignAudienceSignals(targeting, context) {
  if (!targeting) return true;
  if (targeting.deviceType && targeting.deviceType !== "all" && !isAssignDevice(context.device)) return false;
  if (targeting.attributes?.some((rule) => !isAssignAttributeRule(rule) || readAssignAttribute(rule.attribute, context) === void 0)) return false;
  return !targeting.segmentRules?.some((rule) => edgeSegmentRuleConditions(rule).some(
    (condition) => condition.signal === "geo.country" && !context.country || condition.signal === "device.type" && !isAssignDevice(context.device) || condition.signal === "visitor.returning" && typeof context.visitorReturning !== "boolean"
  ));
}
function matchesEdgeAudienceTargeting(targeting, url, visitor, options = {}) {
  if (!targeting) return true;
  if (!edgeAudienceTargetingIsWorkerReproducible(targeting, options)) return false;
  const context = typeof visitor === "string" ? { country: visitor } : visitor ?? {};
  if (targeting.deviceType && targeting.deviceType !== "all" && context.device !== targeting.deviceType) return false;
  const deviceAttributes = options.chargePlane && Array.isArray(targeting.attributes) ? targeting.attributes.filter(edgeDeviceAttributeRule) : [];
  const hasDeviceRules = deviceAttributes.length > 0 || Array.isArray(targeting.segmentRules) && targeting.segmentRules.some(
    (rule) => edgeSegmentRuleConditions(rule).some((condition) => condition.signal === "device.type")
  );
  if (hasDeviceRules && !["desktop", "mobile", "tablet"].includes(context.device ?? "")) return false;
  const hasReturningRules = Array.isArray(targeting.segmentRules) && targeting.segmentRules.some((rule) => edgeSegmentRuleConditions(rule).some((condition) => condition.signal === "visitor.returning"));
  if (hasReturningRules && typeof context.visitorReturning !== "boolean") return false;
  if (!deviceAttributes.every((rule) => matchSegmentConditionValues(rule, context.device))) return false;
  if (options.assignContext && !options.chargePlane) {
    if (!hasAssignAudienceSignals(targeting, context)) return false;
    if (targeting.attributes?.some((rule) => !isAssignAttributeRule(rule) || !matchesAssignAttributeRule(rule, context))) return false;
  }
  if (Array.isArray(targeting.segmentRules)) {
    if (!matchEdgeSegmentRules(url, context, targeting.segmentRules, targeting.segmentMatchMode)) return false;
  }
  return true;
}
var LANDING_AD_CLICK_KEYS = ["fbclid", "gclid", "gbraid", "wbraid"];
var LANDING_AD_MATCH_KEYS = [
  "utm_campaign",
  "utm_content",
  "utm_term",
  "utm_id",
  "apex_campaign_id",
  "apex_adset_id",
  "apex_ad_id",
  "apex_account_id",
  "klar_cpid",
  "klar_agid",
  "klar_adid",
  "trc_gcmp_id",
  "trc_gag_id",
  "trc_gad_id",
  "trc_mcmp_id",
  "trc_mag_id",
  "trc_mad_id",
  "tw_adid",
  "gad_campaignid",
  ...LANDING_AD_CLICK_KEYS
];
var landingAdKeys = new Set(LANDING_AD_MATCH_KEYS);
var landingAdClickKeys = new Set(LANDING_AD_CLICK_KEYS);

// ../edge-engine/src/edge-guard-constants.ts
var DEFAULT_CAP = 24;
var LOOP_FRAME_LIMIT = 6;
var CONSECUTIVE_FRAME_MS = 34;
var GUARD_TIMEOUT_MS = 8e3;

// ../edge-engine/src/edge-guard.ts
var BLOCKED_TARGET = /^(?:script|object|embed|applet|frame|frameset|base|meta|link|portal|noscript)$/;
function buildEdgeGuard(preApplied) {
  if (preApplied.length === 0) {
    return `var edgeGuardInstalled=false;
var edgeDiagnostics={reasserts_count:0,revert_loops_detected:0,first_revert_ms:null};`;
  }
  return `var preApplied=${JSON.stringify(preApplied).replace(/</g, "\\u003c")};
var edgeGuardInstalled=false;
var edgeDiagnostics={reasserts_count:0,revert_loops_detected:0,first_revert_ms:null};
(function(){
var BLOCKED=/${BLOCKED_TARGET.source}/,seen=new Set(),handedOff=false,stopped=false,pending=false,last=-Infinity,consecutive=0,observer,timer,landing=location.href;
function stop(){if(stopped)return;stopped=true;if(observer)observer.disconnect();clearTimeout(timer);document.removeEventListener('DOMContentLoaded',ready);emitEdgePerf();}
window.__dripEdgeGuardHandoff=function(){handedOff=true;emitEdgePerf();if(!preApplied.some(function(m){return m.a==='remove';}))stop();return edgeDiagnostics;};
function remember(el){var keys=el.getAttribute('data-drip-edge-applied');if(keys)keys.split(/\\s+/).forEach(function(key){if(key)seen.add(key);});}
function scan(root){if(!root)return;if(root.nodeType!==1&&root.nodeType!==9)return;if(root.getAttribute)remember(root);Array.prototype.forEach.call(root.querySelectorAll('[data-drip-edge-applied]'),remember);}
function ready(){scan(document);schedule();}
function targets(m){try{return Array.prototype.slice.call(document.querySelectorAll(m.s));}catch(e){return [];}}
function relevant(records){return preApplied.some(function(m){var nodes=targets(m);try{return records.some(function(r){var n=r.target.nodeType===1?r.target:r.target.parentElement;return nodes.some(function(el){return n&&(n===el||n===el.parentElement||n.contains(el)||el.contains(n));})||Array.prototype.some.call(r.addedNodes,function(n){return n.nodeType===1&&(n.matches(m.s)||n.querySelector(m.s));});});}catch(e){return false;}});}
function repair(){pending=false;if(stopped||!document.body)return;var changed=false;
if(handedOff&&location.href!==landing){stop();return;}
preApplied.forEach(function(m){if(m.a!=='remove'&&(handedOff||!seen.has(m.e+':'+m.i)))return;targets(m).forEach(function(el){
var blocked=BLOCKED.test(el.localName);
if(m.a==='text'||m.a==='setText'){if(!blocked&&el.textContent!==m.t){el.textContent=m.t;changed=true;}}
else if(m.a==='html'){if(blocked)return;var template=document.createElement('template');template.innerHTML=m.h;if(el.innerHTML!==template.innerHTML){el.innerHTML=template.innerHTML;changed=true;}}
else if(m.a==='attribute'){Object.keys(m.at||{}).forEach(function(k){var v=m.at[k];if((v===null||!blocked)&&el.getAttribute(k)!==v){if(v===null)el.removeAttribute(k);else el.setAttribute(k,v);changed=true;}});}
else if(m.a==='style'||m.a==='setStyle'){Object.keys(m.st||{}).forEach(function(k){var probe=document.createElement('span');probe.setAttribute('style',k+':'+m.st[k]);var v=probe.style.getPropertyValue(k),priority=probe.style.getPropertyPriority(k);if(el.style.getPropertyValue(k)!==v||el.style.getPropertyPriority(k)!==priority){el.style.setProperty(k,v,priority);changed=true;}});}
else if(m.a==='remove'){el.remove();changed=true;}
else if(m.k&&el.parentElement){var exists=Array.prototype.some.call(el.parentElement.children,function(n){return n.getAttribute('data-drip-inserted')===m.k;});if(!exists){el.insertAdjacentHTML(m.a==='insertBefore'?'beforebegin':'afterend',m.h);changed=true;}}
});});
if(observer)observer.takeRecords();if(!changed)return;
var now=performance.now();if(edgeDiagnostics.first_revert_ms===null)edgeDiagnostics.first_revert_ms=now;
edgeDiagnostics.reasserts_count++;consecutive=now-last<${CONSECUTIVE_FRAME_MS}?consecutive+1:1;last=now;
if(edgeDiagnostics.reasserts_count>=${DEFAULT_CAP}||consecutive>=${LOOP_FRAME_LIMIT}){edgeDiagnostics.revert_loops_detected++;stop();}}
function schedule(){if(stopped||pending)return;pending=true;Promise.resolve().then(repair);}
if(typeof MutationObserver==='function'&&document.documentElement){edgeGuardInstalled=true;scan(document);observer=new MutationObserver(function(records){scan(document);records.forEach(function(r){Array.prototype.forEach.call(r.removedNodes,scan);});if(relevant(records))schedule();});observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true});timer=setTimeout(stop,${GUARD_TIMEOUT_MS});document.addEventListener('DOMContentLoaded',ready,{once:true});}
})();`;
}

// ../shared-runtime/src/experiment-servability.ts
function featureFlagDeadlineBlocksDelivery(experiment, now = Date.now()) {
  const flag = experiment.featureFlag;
  const end = flag?.endsAtMs ?? flag?.endsAt;
  return end != null && !(Number.isFinite(end) && end > now);
}
function isExperimentServable(experiment, context) {
  if (!experiment || experiment.runtime_disabled === true || featureFlagDeadlineBlocksDelivery(experiment, context.now)) return false;
  const environment = context.environment.trim().toLowerCase() || "production";
  const experimentEnvironment = experiment.environment_key?.trim().toLowerCase();
  if (experimentEnvironment && experimentEnvironment !== environment) return false;
  if (experiment.status === "running") return true;
  return context.qaMode === true && (experiment.status === "qa" || experiment.status === "draft" || experiment.status === "awaiting_client_approval" || experiment.status === "changes_requested" || experiment.status === "client_approved" || experiment.status === "ready_to_launch" || experiment.status === "paused" || experiment.status === "completed");
}

// ../shared-runtime/src/protected-commerce-path.ts
var PROTECTED_COMMERCE_PATH = /^(?:\/[a-z]{2,3}(?:-[a-z0-9]{2,4})?)?(?:\/(?:cart|checkouts?|wallets)|\/\d+\/(?:checkouts|orders))(?:[/.]|$)/;
function isProtectedCommercePath(pathname) {
  return PROTECTED_COMMERCE_PATH.test(pathname.toLowerCase());
}

// ../shared-runtime/src/currency.ts
var ISO_4217_CURRENCY_CODES = `AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG`.split(
  " "
);
var ISO_4217_CURRENCY_CODE_SET = new Set(ISO_4217_CURRENCY_CODES);

// ../shared-runtime/src/bucketing.ts
function murmurhash3_32_gc(key, seed = 0) {
  let remainder = key.length & 3;
  let bytes = key.length - remainder;
  let h1 = seed;
  let c1 = 3432918353;
  let c2 = 461845907;
  let i = 0;
  while (i < bytes) {
    let k12 = key.charCodeAt(i) & 255 | (key.charCodeAt(++i) & 255) << 8 | (key.charCodeAt(++i) & 255) << 16 | (key.charCodeAt(++i) & 255) << 24;
    ++i;
    k12 = Math.imul(k12, c1);
    k12 = k12 << 15 | k12 >>> 17;
    k12 = Math.imul(k12, c2);
    h1 ^= k12;
    h1 = h1 << 13 | h1 >>> 19;
    h1 = Math.imul(h1, 5) + 3864292196;
  }
  let k1 = 0;
  switch (remainder) {
    case 3:
      k1 ^= (key.charCodeAt(i + 2) & 255) << 16;
    case 2:
      k1 ^= (key.charCodeAt(i + 1) & 255) << 8;
    case 1:
      k1 ^= key.charCodeAt(i) & 255;
      k1 = Math.imul(k1, c1);
      k1 = k1 << 15 | k1 >>> 17;
      k1 = Math.imul(k1, c2);
      h1 ^= k1;
  }
  h1 ^= key.length;
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 2246822507);
  h1 ^= h1 >>> 13;
  h1 = Math.imul(h1, 3266489909);
  h1 ^= h1 >>> 16;
  return h1 >>> 0;
}
function hashToFloat(seed, value) {
  const hash = murmurhash3_32_gc(seed + value, 1);
  return hash % 1e4 / 1e4;
}
function variationHashToFloat(experimentId, value) {
  return hashToFloat(`${experimentId}:variation`, value);
}
function inTrafficAllocation(hashValue, allocation = 1) {
  if (allocation <= 0) return false;
  if (allocation >= 1) return true;
  return hashValue < allocation;
}
function chooseVariation(hashValue, weights) {
  if (!weights.length) return -1;
  const total = weights.reduce((sum, w) => sum + (w > 0 ? w : 0), 0);
  if (total <= 0) return 0;
  const n = hashValue * total;
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i] > 0 ? weights[i] : 0;
    if (n < acc) return i;
  }
  return weights.length - 1;
}
function isOffArm(variation) {
  return variation?.off === true;
}

// ../edge-engine/src/deps.ts
var DRIP_UID_COOKIE = "drip_uid";
var DRIP_QA_FORCE_COOKIE = "drip_qa_force";
var DRIP_EXCLUSION_GROUP_COOKIE = "drip_xgroups_v1";
var DRIP_ASSIGN_USER_HASH_KEY = "__assign_user_hash";
var DRIP_REDIRECT_LOOP_COOKIE = "drip_rt";
var DRIP_REDIRECT_ATTR_COOKIE = "drip_ra";
var EDGE_SOURCE_HEADER = "x-drip-edge";
function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}
function readFirstSearchParam(params, names) {
  for (const name of names) {
    const value = params.get(name)?.trim();
    if (value) return value;
  }
  return null;
}
function readForceSearchParam(params) {
  const canonical = params.get("drip_force");
  if (canonical !== null) {
    const raw = canonical.trim();
    return !raw || raw.toLowerCase() === "clear" ? null : raw;
  }
  const experimentId = readFirstSearchParam(params, [
    "drip_experiment_id",
    "drip_experiment",
    "experiment_id",
    "experimentId",
    "expId"
  ]);
  const variationId = readFirstSearchParam(params, [
    "drip_variation_id",
    "drip_variation",
    "variation_id",
    "variationId",
    "varId"
  ]);
  return experimentId && variationId ? `${experimentId}:${variationId}` : null;
}
function hasForceClearSearchParam(params) {
  return params.get("drip_force")?.trim().toLowerCase() === "clear";
}

// ../shared-runtime/src/weekday-schedule.ts
var WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
];
var warnedInvalidTimezones = /* @__PURE__ */ new Set();
function normalizeWeekdaySchedule(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value;
  if (Object.keys(record).some(
    (key) => key !== "excludedDays" && key !== "timezone"
  )) {
    return null;
  }
  if (!Array.isArray(record.excludedDays)) return null;
  if (!record.excludedDays.every(
    (day) => typeof day === "string" && WEEKDAYS.includes(day)
  )) {
    return null;
  }
  const excludedDays = Array.from(new Set(record.excludedDays));
  if (excludedDays.length < 1 || excludedDays.length > 6) return null;
  if (typeof record.timezone !== "string") return null;
  const timezone = record.timezone.trim();
  if (!timezone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
  } catch {
    return null;
  }
  return { excludedDays, timezone };
}
function warningTimezone(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? String(value.timezone ?? "unknown") : "unknown";
}
function isWeekdayExcluded(schedule, now) {
  if (!schedule) return false;
  try {
    const weekday = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      timeZone: schedule.timezone
    }).format(now).toLowerCase();
    return Array.isArray(schedule.excludedDays) && schedule.excludedDays.includes(weekday);
  } catch {
    return false;
  }
}
function weekdayScheduleBlocksDelivery(schedule, now, logPrefix) {
  if (schedule == null) return false;
  const normalized = normalizeWeekdaySchedule(schedule);
  if (!normalized) {
    const timezone = warningTimezone(schedule);
    const warnKey = `${logPrefix}:${timezone}`;
    if (!warnedInvalidTimezones.has(warnKey)) {
      warnedInvalidTimezones.add(warnKey);
      console.warn(
        `${logPrefix} Invalid weekday schedule (timezone "${timezone}" or malformed shape); delivery will fail open.`
      );
    }
    return false;
  }
  return isWeekdayExcluded(normalized, now);
}

// ../edge-engine/src/weekday-schedule.ts
function weekdayScheduleBlocksDelivery2(schedule, now) {
  return weekdayScheduleBlocksDelivery(schedule, now, "[drip-worker]");
}

// ../edge-engine/src/sdk-injection-rewriter.ts
function escapeHtmlAttribute(value) {
  return value.replace(/[&"'<>]/g, (character) => ({
    "&": "&amp;",
    '"': "&quot;",
    "'": "&#39;",
    "<": "&lt;",
    ">": "&gt;"
  })[character]);
}
function resolveSdkScriptUrl(shopId, advertised) {
  if (advertised) {
    try {
      const url = new URL(advertised);
      if (url.protocol === "https:" && url.username === "" && url.password === "") {
        return url.toString();
      }
    } catch {
    }
  }
  return `https://events.drip-apex.com/s/${encodeURIComponent(shopId)}.js`;
}
function appendSdkWhenMissing(rewriter, options) {
  const encodedShopId = encodeURIComponent(options.shopId);
  const scriptUrl = resolveSdkScriptUrl(options.shopId, options.scriptUrl);
  const state = { found: false, inserted: false };
  const markFound = (element) => {
    state.found = true;
    options.onFound?.(element);
  };
  rewriter.on('script[src^="https://events.drip-apex.com/s/"]', { element: markFound });
  rewriter.on('script[src^="https://sdk.drip-apex.com/"]', { element: markFound });
  rewriter.on(`script[src="${scriptUrl.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"]`, { element: markFound });
  rewriter.on(`script[src$="/s/${encodedShopId}.js"]`, { element: markFound });
  rewriter.on(`script[src*="/s/${encodedShopId}.js?"]`, { element: markFound });
  rewriter.on("script[data-apex-install-surface]", { element: markFound });
  const installAtEnd = (element) => {
    element.onEndTag((endTag) => {
      if (state.found || state.inserted) return;
      endTag.before(options.buildInjectedTag(encodedShopId), { html: true });
      state.inserted = true;
    });
  };
  rewriter.on("body", { element: installAtEnd });
  rewriter.on("html", { element: installAtEnd });
}

// ../edge-engine/src/edge-objection.ts
function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
function cookieName(pair) {
  return decode(pair.split("=", 1)[0].trim()).replace(/^__Host-/, "");
}
var identity = /^(?:drip_(?:uid|uid_scope|sid|ctx|assignment_sync_v1|assignments_v1|xgroups_v1|rt|ra)|apex_(?:visitor|session)_id)$/;
function edgeObjection(url, cookie, publicUrl) {
  let refused = false;
  for (const pair of cookie?.split(";") ?? []) {
    const key = cookieName(pair);
    if (key !== "drip_consent" && key !== "drip_lp_consent" && key !== "drip_optout") continue;
    const value = decode(pair.slice(pair.indexOf("=") + 1).trim());
    if (key === "drip_consent" && value === "v1.deny") return { legacyDeny: true };
    if (key === "drip_optout" ? value !== "0" && value !== "false" : value === "v1.deny") refused = true;
  }
  if (refused) return {};
  if (url.searchParams.getAll("drip_optout").includes("true")) return {};
  if (publicUrl) {
    try {
      if (new URL(publicUrl).searchParams.getAll("drip_optout").includes("true")) return {};
    } catch {
      return {};
    }
  }
}
function withoutEdgeCarry(url, objection) {
  const [base] = url.split("#", 1);
  const i = base.indexOf("?");
  if (i < 0) return url;
  const retained = base.slice(i + 1).split("&").filter((pair) => {
    const key = decode(pair.split("=", 1)[0].replace(/\+/g, " "));
    return key !== "drip_bucket" && key !== "_apex_assignment" && key !== objection.handover;
  });
  return base.slice(0, i) + (retained.length ? "?" + retained.join("&") : "") + url.slice(base.length);
}
function documentRequest(headers) {
  const dest = headers.get("sec-fetch-dest");
  return dest === "document" || dest === "iframe" || headers.get("accept")?.toLowerCase().includes("text/html");
}
function removeEdgeIdentity(headers, objection) {
  if (objection.legacyDeny && documentRequest(headers)) {
    headers.delete("If-None-Match");
    headers.delete("If-Modified-Since");
  }
  const cookies = headers.get("cookie")?.split(";").map((c) => c.trim()).filter((c) => c && !identity.test(cookieName(c)));
  if (cookies?.length) headers.set("cookie", cookies.join("; "));
  else headers.delete("cookie");
  const referrer = headers.get("referer");
  if (referrer) headers.set("referer", withoutEdgeCarry(referrer, objection));
}
function untrackedEdgeResponse(response, objection, request) {
  const headers = new Headers(response.headers);
  if (headers.has("set-cookie")) {
    const cookies = typeof headers.getAll === "function" ? headers.getAll("Set-Cookie") : headers.getSetCookie();
    headers.delete("set-cookie");
    for (const cookie of cookies) {
      if (!identity.test(cookieName(cookie)) || /^[^=]+=\s*(;|$)/.test(cookie)) headers.append("set-cookie", cookie);
    }
  }
  const location = headers.get("location");
  if (location) headers.set("location", withoutEdgeCarry(location, objection));
  if (!request || documentRequest(request.headers) || headers.get("content-type")?.toLowerCase().includes("text/html") || location !== headers.get("location")) {
    headers.set("Cache-Control", "private, no-store");
    for (const name of ["CDN-Cache-Control", "Cloudflare-CDN-Cache-Control", "Surrogate-Control"]) headers.delete(name);
  }
  const page = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  return objection.legacyDeny && page.body && /^text\/html(?:\s*;|$)/i.test(headers.get("content-type") ?? "") ? protectLegacyChoice(page) : page;
}
var oldHelper = `
  // GDPR mode: tracking starts only after consent.
  window.__dripRequireConsent = true;
  window.__dripHasConsent = window.__dripHasConsent === true;
  window.dripSetConsent = function (granted) {
    window.__dripHasConsent = granted === true;
    document.cookie = window.__dripHasConsent
      ? "drip_consent=1; Max-Age=31536000; Path=/; SameSite=Lax"
      : "drip_consent=; Max-Age=0; Path=/; SameSite=Lax";
    if (window.Drip && window.Drip.setConsent) {
      window.Drip.setConsent(window.__dripHasConsent);
    }
  };
`;
var refusedHelper = "window.__dripRequireConsent=true;window.__dripHasConsent=false;window.dripSetConsent=function(g){var d=window.Drip;if(typeof g==='boolean'&&d&&d.init&&d.setConsent)d.setConsent(g)};";
function protectLegacyChoice(page) {
  const oldWindowsHelper = oldHelper.replace(/\n/g, "\r\n");
  let templates = 0;
  let prefix = "", match = false;
  return new HTMLRewriter().on("template", {
    element(tag) {
      templates++;
      tag.onEndTag(() => {
        templates--;
      });
    }
  }).on("script:not([src])", {
    element(tag) {
      prefix = "";
      const type = tag.getAttribute("type")?.trim().toLowerCase();
      match = !templates && (!type || type === "text/javascript" || type === "application/javascript");
    },
    text(chunk) {
      if (!match) return;
      const candidate = prefix + chunk.text;
      if (!oldHelper.startsWith(candidate) && !oldWindowsHelper.startsWith(candidate)) {
        if (prefix) chunk.before(prefix, { html: true });
        match = false;
      } else if (chunk.lastInTextNode) {
        const exact = candidate === oldHelper || candidate === oldWindowsHelper;
        chunk.replace(exact ? refusedHelper : candidate, { html: true });
        match = false;
      } else {
        prefix = candidate;
        chunk.remove();
      }
    }
  }).transform(page);
}

// ../edge-engine/src/index.ts
function randomHexId(size = 16) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}
function parseCookieValue(cookieHeader, key) {
  if (!cookieHeader) return null;
  const pattern = new RegExp("(^|;\\s*)" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]+)");
  const match = cookieHeader.match(pattern);
  return match ? decodeURIComponent(match[2]) : null;
}
function makeVisitorCookie(value) {
  return DRIP_UID_COOKIE + "=" + encodeURIComponent(value) + "; Max-Age=31536000; Path=/; SameSite=Lax";
}
function edgeUrlRuleRequiresClientEvaluation2(rule) {
  return Boolean(
    rule && typeof rule === "object" && typeof rule.pattern === "string" && rule.pattern && urlRuleRequiresClientEvaluation(rule)
  );
}
function edgeUrlRulesRequireClientEvaluation2(rules) {
  return Array.isArray(rules) && rules.some(edgeUrlRuleRequiresClientEvaluation2);
}
function parseForceMapValue(raw) {
  return raw ? parseForceString(raw) ?? {} : {};
}
function parseForceMapFromUrl(url) {
  try {
    return parseForceMapValue(readForceSearchParam(new URL(url).searchParams));
  } catch {
    return {};
  }
}
function resolveEdgeForceMap(url, cookieHeader) {
  try {
    const params = new URL(url).searchParams;
    if (hasForceClearSearchParam(params)) return {};
    const rawUrlForce = readForceSearchParam(params);
    if (rawUrlForce) return parseForceMapValue(rawUrlForce);
    return parseForceMapValue(
      parseCookieValue(cookieHeader, DRIP_QA_FORCE_COOKIE)
    );
  } catch {
    return {};
  }
}
function isEdgeQaMode(url, cookieHeader) {
  if (isEdgeScreenshotMode(url, cookieHeader)) return true;
  try {
    const params = new URL(url).searchParams;
    if (hasForceClearSearchParam(params)) return false;
    if (params.get("drip_qa") === "1") return true;
    if ((params.get("drip_debug") === "1" || params.get("apex_debug") === "1" || params.get("drip_devtools") === "1") && readForceSearchParam(params)) {
      return true;
    }
  } catch {
  }
  try {
    return Boolean(parseCookieValue(cookieHeader, DRIP_QA_FORCE_COOKIE));
  } catch {
    return false;
  }
}
function isEdgeScreenshotMode(url, cookieHeader) {
  try {
    const params = new URL(url).searchParams;
    if (hasForceClearSearchParam(params)) return false;
    const requested = params.get("drip_screenshot");
    if (requested === "1" || requested === "true") return true;
    if ((params.get("drip_debug") === "1" || params.get("apex_debug") === "1" || params.get("drip_devtools") === "1") && Object.keys(parseForceMapFromUrl(url)).length > 0) return false;
    if (requested !== null || params.has("drip_force") || params.get("drip_qa") === "1" || params.get("qa") === "1") return false;
  } catch {
  }
  try {
    if (!parseCookieValue(cookieHeader, DRIP_QA_FORCE_COOKIE)) return false;
    const raw = parseCookieValue(cookieHeader, "drip_qa_screenshot");
    if (raw === "1") return true;
    const expiresAt = raw === null ? NaN : Number(raw);
    return Number.isFinite(expiresAt) && expiresAt > Math.floor(Date.now() / 1e3);
  } catch {
    return false;
  }
}
function isEdgeExposureHeld(experiment) {
  return experiment.exposureOwner === "checkout";
}
function parseEdgeExclusionStickySelections(cookieHeader, expectedAssignUserHash) {
  const selections = /* @__PURE__ */ new Map();
  let raw;
  try {
    raw = parseCookieValue(cookieHeader, DRIP_EXCLUSION_GROUP_COOKIE);
  } catch {
    return selections;
  }
  if (!raw) return selections;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return selections;
    }
    if (expectedAssignUserHash !== void 0 && parsed[DRIP_ASSIGN_USER_HASH_KEY] !== expectedAssignUserHash) {
      return selections;
    }
    for (const [groupId, value] of Object.entries(parsed)) {
      if (groupId && Array.isArray(value) && typeof value[0] === "string" && value[0] && Number.isSafeInteger(value[1]) && value[1] > 0) {
        selections.set(groupId, {
          experimentId: value[0],
          epoch: value[1]
        });
      }
    }
  } catch {
  }
  return selections;
}
function requiresBrowserConsentVerdict(consentMode) {
  return consentMode?.enabled === true && /^(consentmanager|jtl|cookieyes|didomi)$/.test(consentMode.provider ?? "");
}
function edgeCookieStorageAllowed(storageMode) {
  return storageMode !== "memory";
}
function edgeRuntimeInitialVisitorId(input) {
  return input.strictConsentPending || input.carriedVisitorAdopted === true ? input.visitorId : void 0;
}
function normalizeEdgeGoals(goals) {
  if (!Array.isArray(goals)) return [];
  const normalized = [];
  for (const goal of goals) {
    if (!goal || typeof goal !== "object") continue;
    const id = typeof goal.id === "string" ? goal.id : "";
    const type = typeof goal.type === "string" ? goal.type : void 0;
    if (!id || type !== "click" && type !== "pageview") continue;
    const selector = typeof goal.selector === "string" ? goal.selector : void 0;
    const textMatch = typeof goal.textMatch === "string" ? goal.textMatch : void 0;
    const urlPattern = typeof goal.urlPattern === "string" ? goal.urlPattern : void 0;
    const pageId = typeof goal.pageId === "string" ? goal.pageId : void 0;
    const countOnce = Boolean(goal.countOnce);
    const capture = Array.isArray(goal.capture) ? goal.capture.filter((rule) => rule && typeof rule === "object").map((rule) => ({
      property: typeof rule.property === "string" ? rule.property : void 0,
      source: typeof rule.source === "string" ? rule.source : void 0,
      attribute: typeof rule.attribute === "string" ? rule.attribute : void 0
    })).filter((rule) => rule.property && (rule.source === "attribute" || rule.source === "textContent" || rule.source === "dataset")) : void 0;
    normalized.push({ id, type, selector, textMatch, urlPattern, pageId, countOnce, capture });
  }
  return normalized;
}
function resolveEdgeExclusionGroups(assignments, groups, visitorId, forcedExperimentIds, stickySelections) {
  if (!groups || groups.length === 0) return assignments;
  const assignedIds = new Set(
    assignments.filter((assignment) => assignment.attributableOnly !== true).map((assignment) => assignment.experimentId)
  );
  const suppressed = /* @__PURE__ */ new Set();
  for (const group of groups) {
    if (!group?.id || !Array.isArray(group.members) || group.members.length === 0) continue;
    const epoch = Number.isFinite(group.epoch) ? Math.max(1, Math.floor(group.epoch)) : 1;
    const hasForcedAssignment = group.members.some(
      (member) => assignedIds.has(member.experimentId) && forcedExperimentIds.has(member.experimentId)
    );
    const conflicting = group.members.filter(
      (member) => assignedIds.has(member.experimentId) && !forcedExperimentIds.has(member.experimentId)
    );
    if (conflicting.length <= 1) {
      if (conflicting.length === 1 && conflicting[0].share > 0 && !hasForcedAssignment) {
        stickySelections?.set(group.id, {
          experimentId: conflicting[0].experimentId,
          epoch
        });
      }
      continue;
    }
    const configuredWeights = conflicting.map(
      (member) => Number.isFinite(member.share) && member.share > 0 ? member.share : 0
    );
    const weights = configuredWeights.some((weight) => weight > 0) ? configuredWeights : configuredWeights.map(() => 1);
    const prior = stickySelections?.get(group.id);
    const priorMember = prior ? conflicting.find((member) => member.experimentId === prior.experimentId) : void 0;
    const hasPositiveWeight = configuredWeights.some((weight) => weight > 0);
    let winnerId;
    if (prior && prior.epoch === epoch && priorMember && (priorMember.share > 0 || !hasPositiveWeight)) {
      winnerId = prior.experimentId;
    } else {
      const hashValue = hashToFloat(`${group.id}:exclusion`, visitorId);
      const index = chooseVariation(hashValue, weights);
      winnerId = conflicting[Math.max(0, Math.min(index, conflicting.length - 1))].experimentId;
    }
    if (!hasForcedAssignment) {
      stickySelections?.set(group.id, { experimentId: winnerId, epoch });
    }
    for (const member of conflicting) {
      if (member.experimentId !== winnerId) suppressed.add(member.experimentId);
    }
  }
  return suppressed.size === 0 ? assignments : assignments.filter(
    (assignment) => assignment.attributableOnly === true || !suppressed.has(assignment.experimentId)
  );
}
function evaluateEdgeAssignments(experiments, url, visitorId, exclusionGroups, stickyExclusionSelections, parsedForceMap, holdoutConfig, qaMode = false, country, now = /* @__PURE__ */ new Date(), options = {}) {
  const forceMap = resolveForceMap(
    parsedForceMap ?? parseForceMapFromUrl(url),
    experiments
  ) ?? {};
  if (!qaMode && isGlobalHoldoutVisitor(holdoutConfig, visitorId)) return [];
  const assignments = [];
  const chargeGroupMembers = /* @__PURE__ */ new Set();
  if (options.assignVisitor && options.chargePlaneExperimentIds?.size) {
    for (const group of exclusionGroups ?? []) {
      if (!group.members.some((member) => options.chargePlaneExperimentIds?.has(member.experimentId))) continue;
      for (const member of group.members) chargeGroupMembers.add(member.experimentId);
    }
  }
  const targetingOptions = (experiment) => {
    const chargePlane = options.chargePlaneExperimentIds?.has(experiment.id);
    return { chargePlane, assignContext: !chargePlane && options.assignVisitor !== void 0 && !chargeGroupMembers.has(experiment.id) };
  };
  const canEvaluateTargeting = (experiment) => {
    const evaluation = targetingOptions(experiment);
    return edgeTargetingIsWorkerReproducible(experiment.targeting, evaluation) && (!evaluation.assignContext || hasAssignAudienceSignals(experiment.targeting, options.assignVisitor ?? {}));
  };
  const deferred = deferredOrderedEntries(experiments, (experiment) => experiment, (experiment, effectiveForces) => experiment.runtime_disabled !== true && !featureFlagDeadlineBlocksDelivery(experiment, now.getTime()) && !isHeldForce(effectiveForces[experiment.id]) && (Boolean(effectiveForces[experiment.id]) || isExperimentServable(experiment, { qaMode, environment: "production", now: now.getTime() }) && !weekdayScheduleBlocksDelivery2(experiment.weekdaySchedule, now)) && !canEvaluateTargeting(experiment), exclusionGroups, forceMap);
  for (const experiment of experiments) {
    if (!experiment?.id || !Array.isArray(experiment.variations) || experiment.variations.length === 0) {
      continue;
    }
    if (experiment.runtime_disabled === true || featureFlagDeadlineBlocksDelivery(experiment, now.getTime()) || deferred.has(experiment)) continue;
    const forcedVariationId = forceMap[experiment.id];
    if (isHeldForce(forcedVariationId)) continue;
    if (!forcedVariationId) {
      if (!isExperimentServable(experiment, { qaMode, environment: "production", now: now.getTime() })) continue;
      if (weekdayScheduleBlocksDelivery2(experiment.weekdaySchedule, now)) continue;
    }
    const audienceOptions = targetingOptions(experiment);
    const visitor = audienceOptions.assignContext ? options.assignVisitor : options.visitor;
    const audienceTargetingMatches = matchesEdgeAudienceTargeting(
      experiment.targeting,
      url,
      { ...visitor, country: audienceOptions.assignContext ? visitor?.country : visitor?.country ?? country },
      audienceOptions
    );
    const urlTargetingReproducible = !experiment.targeting || edgeUrlTargetingIsWorkerReproducible(experiment.targeting);
    const treatmentUrlMatches = matchesEdgeUrlTargeting(experiment.targeting, url);
    const treatmentTargetingMatches = audienceTargetingMatches && treatmentUrlMatches;
    const goalScopeMatches = Array.isArray(experiment.goalPageRules) && experiment.goalPageRules.filter(edgePageRuleIsUrlDriven).some((rule) => matchEdgePageRule(url, rule));
    const attributableOnly = audienceTargetingMatches && urlTargetingReproducible && !treatmentUrlMatches && goalScopeMatches;
    if (!treatmentTargetingMatches && !attributableOnly) continue;
    let variation;
    let variationIndex = -1;
    if (forcedVariationId) {
      variationIndex = experiment.variations.findIndex((v) => v.id === forcedVariationId);
      variation = variationIndex >= 0 ? experiment.variations[variationIndex] : void 0;
    } else {
      const hashValue = hashToFloat(experiment.id, visitorId);
      const allocation = experiment.trafficAllocation ?? 1;
      if (!inTrafficAllocation(hashValue, allocation)) continue;
      const variationHashValue = allocation >= 1 ? hashValue : variationHashToFloat(experiment.id, visitorId);
      const weights = experiment.variations.map((v) => v.weight ?? 0);
      const idx = chooseVariation(variationHashValue, weights);
      variation = idx >= 0 && !isOffArm(experiment.variations[idx]) ? experiment.variations[idx] : void 0;
      variationIndex = idx;
    }
    if (!variation?.id) continue;
    const urlBlocks = !variation.isControl && Array.isArray(variation.urlBlocks) ? variation.urlBlocks : [];
    const urlBlocksRequireClient = urlBlocks.some(
      (block) => edgeUrlRulesRequireClientEvaluation2(block?.urlRules)
    );
    const activeUrlBlock = urlBlocksRequireClient ? void 0 : urlBlocks.find(
      (block) => Array.isArray(block?.urlRules) && matchUrlRules(url, block.urlRules)
    );
    const seenPageIds = /* @__PURE__ */ new Set();
    assignments.push({
      experimentId: experiment.id,
      ...experiment.orderedRule && experiment.featureFlag ? { featureFlag: experiment.featureFlag } : {},
      ...experiment.orderedRule ? { orderedRule: experiment.orderedRule } : {},
      variationId: variation.id,
      assignmentEpoch: Number.isSafeInteger(experiment.assignmentEpoch) && (experiment.assignmentEpoch ?? 0) > 0 ? experiment.assignmentEpoch : void 0,
      goalLedgerGeneration: Number.isSafeInteger(experiment.goalLedgerGeneration) && (experiment.goalLedgerGeneration ?? 0) > 0 ? experiment.goalLedgerGeneration : void 0,
      index: variationIndex >= 0 ? variationIndex : 0,
      activePageIds: [
        ...Array.isArray(experiment.targeting?.pageRules) ? experiment.targeting.pageRules : [],
        ...Array.isArray(experiment.goalPageRules) ? experiment.goalPageRules.filter(edgePageRuleIsUrlDriven) : []
      ].filter((rule) => {
        if (!rule.id || !matchEdgePageRule(url, rule) || seenPageIds.has(rule.id)) {
          return false;
        }
        seenPageIds.add(rule.id);
        return true;
      }).map((rule) => rule.id).filter((id) => typeof id === "string"),
      attributableOnly: attributableOnly || void 0,
      ...isEdgeExposureHeld(experiment) ? { exposureHeld: true } : {},
      experimentType: experiment.experimentType === "redirect" ? "redirect" : "mutation",
      serverSideRedirectEligible: attributableOnly ? void 0 : experiment.serverSideRedirectEligible,
      redirectUrl: !attributableOnly && typeof variation.redirectUrl === "string" ? variation.redirectUrl : void 0,
      mutations: attributableOnly || urlBlocksRequireClient ? [] : activeUrlBlock ? Array.isArray(activeUrlBlock.mutations) ? activeUrlBlock.mutations : [] : Array.isArray(variation.mutations) ? variation.mutations : [],
      goals: normalizeEdgeGoals(experiment.goals)
    });
  }
  const afterGroups = resolveEdgeExclusionGroups(
    assignments,
    exclusionGroups,
    visitorId,
    new Set(pinnedForceIds(forceMap)),
    stickyExclusionSelections
  );
  const byId = new Map(experiments.filter((experiment) => experiment?.id).map((experiment) => [experiment.id, experiment]));
  return suppressOrderedAssignments(
    afterGroups,
    (assignment) => byId.get(assignment.experimentId),
    (assignment) => assignment.attributableOnly === true,
    forceMap
  );
}
function hasValidEdgeForce(experiments, forceMap) {
  const resolvedForceMap = resolveForceMap(forceMap, experiments) ?? {};
  return Object.entries(resolvedForceMap).some(
    ([experimentId, variationId]) => experiments.some(
      (experiment) => experiment.id === experimentId && (isHeldForce(variationId) || experiment.variations.some((variation) => variation.id === variationId))
    )
  );
}
function parseHoldoutConfigEpoch(value) {
  if (typeof value !== "string") return void 0;
  const epoch = Date.parse(value);
  return Number.isSafeInteger(epoch) && epoch > 0 ? epoch : void 0;
}
function isGlobalHoldoutVisitor(config, visitorId) {
  const pct = config?.holdout_pct;
  return config?.holdout_v1_enabled === true && typeof pct === "number" && pct > 0 && pct <= 10 && hashToFloat("apex:global-holdout:v1", visitorId) < pct / 100;
}
function filterMutationAssignments(assignments) {
  return assignments.filter(
    (assignment) => assignment.experimentType !== "redirect" && assignment.attributableOnly !== true
  );
}
function mergeInlineStyle(existing, styles) {
  const normalizeCssProp = (name) => {
    if (!name) return name;
    if (name.startsWith("--")) return name;
    if (name.includes("-")) return name;
    let out = name.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
    if (out.startsWith("ms-")) out = "-" + out;
    return out;
  };
  const declarations = Object.entries(styles).filter(([key, value]) => key && typeof value === "string" && isSafeCssValue(value)).map(([key, value]) => normalizeCssProp(key) + ":" + value).join(";");
  if (!declarations) return existing ?? "";
  if (!existing || !existing.trim()) return declarations;
  return existing.trim().replace(/;?$/, ";") + declarations;
}
function decodeHtmlEntities(input) {
  const decodedNumeric = input.replace(
    /&#(?:x([0-9a-f]+)|(\d+));?/gi,
    (match, hexValue, decimalValue) => {
      const codePoint = Number.parseInt(hexValue ?? decimalValue ?? "", hexValue ? 16 : 10);
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }
  );
  const namedEntities = {
    colon: ":",
    tab: "	",
    newline: "\n",
    sol: "/",
    lpar: "(",
    rpar: ")"
  };
  const decodedNamed = decodedNumeric.replace(
    /&(colon|tab|newline|sol|lpar|rpar);/gi,
    (_match, name) => namedEntities[name.toLowerCase()]
  );
  return decodedNamed;
}
function hasDangerousScheme(rawValue) {
  const normalizedValue = decodeHtmlEntities(rawValue).replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  return normalizedValue.startsWith("javascript:") || normalizedValue.startsWith("vbscript:");
}
var URL_ATTRIBUTE = /^(?:href|src|action|formaction|xlink:href|data|codebase|background|poster|srcset|ping)$/;
var SCRIPT_ATTRIBUTE = /^(?:on|srcdoc$)/;
var UNSAFE_URL = /^(?:javascript:|vbscript:|data:(?!image\/(?:png|jpeg|gif|webp|avif)[;,]))/;
var EDGE_HTML_TAGS = /* @__PURE__ */ new Set([
  "a",
  "abbr",
  "article",
  "aside",
  "b",
  "bdi",
  "bdo",
  "blockquote",
  "br",
  "button",
  "caption",
  "cite",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "details",
  "dfn",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "i",
  "iframe",
  "img",
  "ins",
  "kbd",
  "label",
  "li",
  "main",
  "mark",
  "nav",
  "ol",
  "p",
  "picture",
  "pre",
  "q",
  "s",
  "samp",
  "section",
  "small",
  "source",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "u",
  "ul",
  "var",
  "video",
  "wbr",
  // Inline SVG icons.
  "svg",
  "g",
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "ellipse",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath"
]);
var EDGE_HTML_VOID_TAGS = /* @__PURE__ */ new Set(["br", "col", "hr", "img", "source", "wbr"]);
var EDGE_HTML_SVG_TAGS = /* @__PURE__ */ new Set(["svg", "g", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "defs", "lineargradient", "radialgradient", "stop", "clippath"]);
var EDGE_HTML_TEXT = /[^<]+/y;
var EDGE_HTML_OPEN = /<([a-zA-Z][a-zA-Z0-9]*)/y;
var EDGE_HTML_ATTRIBUTE = /[\t\n\f\r ]+([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"<>]*)"|'([^'<>]*)'))?/y;
var EDGE_HTML_OPEN_END = /[\t\n\f\r ]*(\/?)>/y;
var EDGE_HTML_CLOSE = /<\/([a-zA-Z][a-zA-Z0-9]*)[\t\n\f\r ]*>/y;
function edgeHtmlFragment(html) {
  const open = [];
  let i = 0;
  const at = (pattern) => {
    pattern.lastIndex = i;
    const match = pattern.exec(html);
    if (match) i = pattern.lastIndex;
    return match;
  };
  while (i < html.length) {
    if (at(EDGE_HTML_TEXT)) continue;
    const close = at(EDGE_HTML_CLOSE);
    if (close) {
      if (open.pop() !== close[1].toLowerCase()) return null;
      continue;
    }
    const tag = at(EDGE_HTML_OPEN);
    if (!tag) return null;
    const name = tag[1].toLowerCase();
    if (!EDGE_HTML_TAGS.has(name)) return null;
    for (let attribute = at(EDGE_HTML_ATTRIBUTE); attribute; attribute = at(EDGE_HTML_ATTRIBUTE)) {
      if (!isSafeMutationAttribute(attribute[1], attribute[2] ?? attribute[3] ?? "")) return null;
    }
    const end = at(EDGE_HTML_OPEN_END);
    if (!end) return null;
    if (EDGE_HTML_VOID_TAGS.has(name)) continue;
    if (end[1]) {
      if (!EDGE_HTML_SVG_TAGS.has(name)) return null;
      continue;
    }
    open.push(name);
  }
  return open.length === 0 ? html : null;
}
function isSafeCssValue(value) {
  const decodedValue = decodeHtmlEntities(value);
  const normalized = decodedValue.replace(/[\u0000-\u001f\s]+/g, "").toLowerCase();
  return !hasDangerousScheme(decodedValue) && !normalized.includes("javascript:") && !normalized.includes("vbscript:") && !normalized.includes("expression(");
}
function isSafeMutationAttribute(name, value) {
  const normalizedName = name.trim().toLowerCase();
  if (!normalizedName) return false;
  if (value == null) return true;
  if (SCRIPT_ATTRIBUTE.test(normalizedName)) return false;
  if (normalizedName === "style") return isSafeCssValue(value);
  const normalizedValue = decodeHtmlEntities(value).replace(/[\u0000- ]+/g, "").toLowerCase();
  if (normalizedName === "attributename") {
    const target = normalizedValue.replace(/^.*:/, "");
    return !URL_ATTRIBUTE.test(target) && !SCRIPT_ATTRIBUTE.test(target);
  }
  const pieces = normalizedName === "srcset" ? normalizedValue.split(",") : normalizedName === "ping" ? decodeHtmlEntities(value).split(/[\t\n\f\r ]+/).map((url) => url.replace(/[\u0000- ]+/g, "").toLowerCase()) : [normalizedValue];
  return !URL_ATTRIBUTE.test(normalizedName) || !pieces.some((url) => UNSAFE_URL.test(url));
}
function getEdgeMutationKey(mutation, index) {
  return `${mutation.action}:${index}:${mutation.selector}:${mutation.html || mutation.text || ""}`;
}
function stampedInsertHtml(mutation, stamp) {
  if (typeof mutation.html !== "string" || /data-drip-inserted/i.test(mutation.html)) return null;
  const gated = edgeHtmlFragment(mutation.html);
  if (gated === null) return null;
  const html = gated.trim();
  const tokens = html.match(/<(?:(?:"[^"]*"|'[^']*')|[^'">])*>|[^<]+/g) ?? [];
  const stack = [];
  let roots = 0;
  for (const token of tokens) {
    if (token.startsWith("<!--")) return null;
    if (!token.startsWith("<")) {
      if (!stack.length && token.trim()) return null;
      continue;
    }
    const match = token.match(/^<(\/)?([a-z][\w-]*)\b/i);
    if (!match) return null;
    const tag = match[2].toLowerCase();
    if (tag === "script") return null;
    if (match[1]) {
      if (stack.pop() !== tag) return null;
    } else {
      if (!stack.length) roots++;
      if (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag)) {
        if (/\/\s*>$/.test(token)) return null;
        stack.push(tag);
      }
    }
  }
  if (roots !== 1 || stack.length) return null;
  const escape = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return html.replace(/^(<[a-z][\w-]*)/i, '$1 data-drip-inserted="' + escape(getEdgeMutationKey(mutation, stamp.index)) + '" data-drip-edge-applied="' + escape(`${stamp.experimentId}:${stamp.index}`) + '"');
}
function edgePreAppliedMutation(mutation, stamp) {
  if (!mutation || typeof mutation !== "object") return null;
  if (!mutation.selector || !mutation.action) return null;
  const base = { e: stamp.experimentId, i: stamp.index, s: mutation.selector, a: mutation.action };
  switch (mutation.action) {
    case "text":
    case "setText":
      return typeof mutation.text === "string" ? { ...base, t: mutation.text } : null;
    case "html": {
      const h = typeof mutation.html === "string" ? edgeHtmlFragment(mutation.html) : null;
      return h === null ? null : { ...base, h };
    }
    case "remove":
      return base;
    case "insertBefore":
    case "insertAfter": {
      const h = stampedInsertHtml(mutation, stamp);
      return h ? { ...base, h, k: getEdgeMutationKey(mutation, stamp.index) } : null;
    }
    case "attribute": {
      const candidates = {};
      if (mutation.attribute?.name && (typeof mutation.attribute.value === "string" || mutation.attribute.value == null)) candidates[mutation.attribute.name] = mutation.attribute.value ?? null;
      Object.assign(candidates, mutation.attributes);
      const at = Object.fromEntries(Object.entries(candidates).filter(([k, v]) => isSafeMutationAttribute(k, v)));
      return Object.keys(at).length ? { ...base, at } : null;
    }
    case "style":
    case "setStyle": {
      const st = Object.fromEntries(Object.entries(mutation.styles ?? {}).filter(([, v]) => isSafeCssValue(v)).map(([k, v]) => [k.startsWith("--") ? k : k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()).replace(/^ms-/, "-ms-"), v]));
      return Object.keys(st).length ? { ...base, st } : null;
    }
    default:
      return null;
  }
}
function applyMutationToRewriter(rewriter, mutation, stamp) {
  const selector = typeof mutation.selector === "string" ? mutation.selector : "";
  if (!selector) return;
  const mark = (element) => {
    if (!stamp) return;
    const keys = (element.getAttribute("data-drip-edge-applied") || "").split(/\s+/).filter(Boolean);
    const key = `${stamp.experimentId}:${stamp.index}`;
    if (!keys.includes(key)) keys.push(key);
    element.setAttribute("data-drip-edge-applied", keys.join(" "));
  };
  switch (mutation.action) {
    case "html": {
      const html = typeof mutation.html === "string" ? edgeHtmlFragment(mutation.html) : null;
      if (html === null) return;
      rewriter.on(selector, {
        element(element) {
          if (BLOCKED_TARGET.test(String(element.tagName).toLowerCase())) return;
          mark(element);
          element.setInnerContent(html, { html: true });
        }
      });
      return;
    }
    case "text":
    case "setText":
      rewriter.on(selector, {
        element(element) {
          if (typeof mutation.text === "string" && !BLOCKED_TARGET.test(String(element.tagName).toLowerCase())) {
            mark(element);
            element.setInnerContent(mutation.text, { html: false });
          }
        }
      });
      return;
    case "attribute": {
      const applied = edgePreAppliedMutation(mutation, stamp ?? { experimentId: "", index: 0 });
      if (!applied?.at) return;
      rewriter.on(selector, {
        element(element) {
          const blocked = BLOCKED_TARGET.test(String(element.tagName).toLowerCase());
          for (const [name, value] of Object.entries(applied.at)) {
            if (value === null) element.removeAttribute(name);
            else if (!blocked) element.setAttribute(name, value);
          }
          if (!blocked) mark(element);
        }
      });
      return;
    }
    case "style":
    case "setStyle":
      rewriter.on(selector, {
        element(element) {
          if (!mutation.styles || typeof mutation.styles !== "object") return;
          const next = mergeInlineStyle(element.getAttribute("style"), mutation.styles);
          if (next) {
            mark(element);
            element.setAttribute("style", next);
          }
        }
      });
      return;
    case "remove":
      rewriter.on(selector, {
        element(element) {
          element.remove();
        }
      });
      return;
    case "insertBefore":
    case "insertAfter": {
      if (!stamp) return;
      const html = stampedInsertHtml(mutation, stamp);
      if (!html) return;
      rewriter.on(selector, { element(element) {
        mark(element);
        if (mutation.action === "insertBefore") element.before(html, { html: true });
        else element.after(html, { html: true });
      } });
      return;
    }
    default:
      return;
  }
}
function shouldRewriteHtmlRequest(request) {
  if (request.method !== "GET") return false;
  const edgeMode = request.headers.get("x-drip-edge-mode");
  if (edgeMode && edgeMode.toLowerCase() === "off") return false;
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (accept && !accept.includes("text/html")) return false;
  const pathname = new URL(request.url).pathname.toLowerCase();
  if (isProtectedCommercePath(pathname)) return false;
  if (pathname === "/") return true;
  if (!pathname.includes(".")) return true;
  return /\.(html?|php|asp|aspx)$/.test(pathname);
}
function mergeCookieHeaders(existing, override) {
  const normalizedOverride = override?.trim();
  if (!normalizedOverride) return existing;
  const overrideNames = new Set(parseCookieNames(normalizedOverride));
  const filteredExisting = (existing ?? "").split(";").map((part) => part.trim()).filter(Boolean).filter((part) => !overrideNames.has(part.split("=")[0]?.trim() || ""));
  return [...filteredExisting, normalizedOverride].join("; ");
}
function sanitizeUpstreamRequestHeaders(request, upstreamUrl, upstreamCookie) {
  const headers = new Headers(request.headers);
  headers.delete("x-drip-visitor-id");
  headers.delete("x-drip-assignments");
  headers.delete("x-drip-assignments-signature");
  headers.delete("x-drip-shop");
  headers.delete("x-drip-origin");
  headers.delete("x-drip-public-url");
  headers.delete("x-drip-precompile-secret");
  headers.delete("x-drip-edge-html-cache");
  headers.delete("x-drip-runtime-mode");
  headers.delete("x-drip-csp-nonce");
  headers.delete(EDGE_SOURCE_HEADER);
  headers.delete("content-length");
  if (upstreamUrl) {
    const upstreamHost = upstreamUrl.hostname;
    headers.set("host", upstreamHost);
    headers.set("x-forwarded-host", upstreamHost);
    const originHeader = headers.get("origin");
    if (originHeader) {
      headers.set("origin", upstreamUrl.origin);
    }
  }
  const mergedCookie = mergeCookieHeaders(headers.get("cookie"), upstreamCookie);
  if (mergedCookie) {
    headers.set("cookie", mergedCookie);
  } else {
    headers.delete("cookie");
  }
  return headers;
}
var UpstreamOriginMismatchError = class extends Error {
  constructor(reason = "origin_mismatch") {
    super(reason === "ambiguous_path" ? "Ambiguous upstream path" : "Upstream URL differs from the stored origin");
    this.reason = reason;
    this.name = "UpstreamOriginMismatchError";
  }
  reason;
};
function buildUpstreamUrl(requestUrl, storedOriginRaw) {
  const stored = new URL(storedOriginRaw);
  if (stored.protocol !== "http:" && stored.protocol !== "https:") {
    throw new Error("x-drip-origin must be http or https");
  }
  const upstream = new URL(stored.origin);
  upstream.pathname = requestUrl.pathname;
  upstream.search = requestUrl.search;
  if (upstream.origin !== stored.origin) throw new UpstreamOriginMismatchError();
  if (upstream.pathname.startsWith("//")) throw new UpstreamOriginMismatchError("ambiguous_path");
  return upstream;
}
async function refuseEdgeUpstream(error, shop, pathname, headers) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pathname));
  const path_sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  console.warn(JSON.stringify({ event: "edge_upstream_refused", shop, reason: error.reason, path_sha256 }));
  return new Response("Invalid upstream URL", {
    status: 400,
    headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" }
  });
}
function flattenMutations(assignments) {
  const out = [];
  for (const assignment of assignments) {
    for (const mutation of assignment.mutations) {
      if (!mutation || typeof mutation !== "object") continue;
      out.push(mutation);
    }
  }
  return out;
}
function buildAssignmentSignature(assignments) {
  if (!assignments.length) return "none";
  const parts = assignments.map((item) => item.experimentId + ":" + item.variationId).sort().join("|");
  return murmurhash3_32_gc(parts, 11).toString(16);
}
function parseCookieNames(cookieHeader) {
  if (!cookieHeader) return [];
  return cookieHeader.split(";").map((item) => item.split("=")[0]?.trim()).filter((name) => Boolean(name));
}
function hasOnlyDripCookies(cookieHeader) {
  const names = parseCookieNames(cookieHeader);
  if (!names.length) return true;
  return names.every(
    (name) => name === DRIP_UID_COOKIE || name === DRIP_EXCLUSION_GROUP_COOKIE || name === DRIP_REDIRECT_LOOP_COOKIE || name === DRIP_REDIRECT_ATTR_COOKIE
  );
}
function buildEdgeHtmlCacheKey(request, shopId, originOverride, assignmentSignature, runtimeEnabled, cohort, holdoutConfigEpoch, publicationRevision) {
  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.set("__drip_shop", shopId);
  cacheUrl.searchParams.set("__drip_assign", assignmentSignature);
  cacheUrl.searchParams.set("__drip_origin", murmurhash3_32_gc(originOverride, 13).toString(16));
  cacheUrl.searchParams.set("__drip_runtime", runtimeEnabled ? "1" : "0");
  if (cohort) {
    cacheUrl.searchParams.set("__drip_cohort", cohort);
    if (holdoutConfigEpoch !== void 0) {
      cacheUrl.searchParams.set("__drip_holdout_epoch", String(holdoutConfigEpoch));
    }
  }
  if (publicationRevision !== void 0) {
    cacheUrl.searchParams.set("__drip_publication_revision", String(publicationRevision));
  }
  return new Request(cacheUrl.toString(), { method: "GET" });
}
async function warmEdgeHtmlCache(cacheKey, response, ttlSeconds, ctx) {
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  headers.set("Cache-Control", "public, max-age=" + ttlSeconds + ", s-maxage=" + ttlSeconds);
  const cacheable = new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
  const cache = caches.default;
  if (ctx?.waitUntil) {
    ctx.waitUntil(cache.put(cacheKey, cacheable));
    return;
  }
  await cache.put(cacheKey, cacheable);
}
function escapeInlineScript(script) {
  return script.replace(/<\/script/gi, "<\\/script");
}
function appendEdgeRuntimeScript(rewriter, runtimeScript, cspNonce) {
  if (!runtimeScript) return;
  const open = cspNonce ? `<script nonce="${cspNonce}">` : "<script>";
  const tag = open + escapeInlineScript(runtimeScript) + "<\/script>";
  const state = { inserted: false };
  rewriter.on("head", {
    element(element) {
      element.onEndTag((end) => {
        if (!state.inserted) {
          end.before(tag, { html: true });
          state.inserted = true;
        }
      });
    }
  });
  for (const selector of ["head > script", "head > link", "head > style"]) {
    rewriter.on(selector, {
      element(element) {
        if (state.inserted) return;
        element.before(tag, { html: true });
        state.inserted = true;
      }
    });
  }
  rewriter.on("body", {
    element(element) {
      if (state.inserted) return;
      element.prepend(tag, { html: true });
      state.inserted = true;
    }
  });
}
var EDGE_BASELINE_QUERY_PARAM = "drip_b";
function resolveEdgeBaselineRequestUrl(input) {
  const url = new URL(input.toString());
  const baselineRequested = url.searchParams.getAll(EDGE_BASELINE_QUERY_PARAM).includes("1");
  if (baselineRequested) {
    const kept = url.search.replace(/^\?/, "").split("&").filter((pair) => {
      if (!pair) return false;
      const name = pair.split("=", 1)[0];
      return decodeURIComponent(name) !== EDGE_BASELINE_QUERY_PARAM;
    });
    url.search = kept.length ? `?${kept.join("&")}` : "";
  }
  return { baselineRequested, url };
}
function buildEdgeRuntimeScript(assignments, eventsEndpoint, ingestShopId, ingestSignature, storagePolicy, observability, strictConsentMode = false, cohort, initialVisitorId, qaMode = false, holdoutConfigEpoch, preApplied, screenshotMode = false) {
  const payload = assignments.map((assignment) => ({
    experimentId: assignment.experimentId,
    variationId: assignment.variationId,
    assignmentEpoch: assignment.assignmentEpoch,
    goalLedgerGeneration: assignment.goalLedgerGeneration,
    index: assignment.index,
    ...assignment.featureFlag ? { flagData: {
      feature_flag_id: assignment.featureFlag.id,
      feature_flag_key: assignment.featureFlag.key,
      ...assignment.orderedRule ? { feature_flag_rule_id: assignment.orderedRule.ruleId } : {}
    } } : {},
    activePageIds: assignment.activePageIds ?? [],
    attributableOnly: assignment.attributableOnly === true,
    ...assignment.exposureHeld ? { exposureHeld: true } : {},
    goals: assignment.goals.filter((goal) => goal.id && (goal.type === "click" || goal.type === "pageview")).map((goal) => ({
      id: goal.id,
      type: goal.type,
      selector: typeof goal.selector === "string" ? goal.selector : void 0,
      textMatch: typeof goal.textMatch === "string" ? goal.textMatch : void 0,
      urlPattern: typeof goal.urlPattern === "string" ? goal.urlPattern : void 0,
      pageId: typeof goal.pageId === "string" ? goal.pageId : void 0,
      countOnce: Boolean(goal.countOnce),
      capture: Array.isArray(goal.capture) ? goal.capture.filter((rule) => rule.property && (rule.source === "attribute" || rule.source === "textContent" || rule.source === "dataset")).map((rule) => ({
        property: rule.property,
        source: rule.source,
        attribute: rule.attribute
      })) : void 0
    }))
  }));
  const edgeSource = observability?.edgeSource ?? "unknown";
  const assignmentReadyMs = observability?.assignmentReadyMs ?? 0;
  const edgeAssignmentPayload = payload.filter((assignment) => assignment.attributableOnly !== true).map((assignment) => ({
    experimentId: assignment.experimentId,
    variationId: assignment.variationId,
    index: assignment.index
  }));
  return "(function(){if(window.__dripEdgeInit)return;window.__dripEdgeInit=true;" + buildEdgeGuard(preApplied ?? filterMutationAssignments(assignments).flatMap((a) => a.mutations.flatMap((m, i) => {
    if (!m || typeof m !== "object") return [];
    const p = edgePreAppliedMutation(m, { experimentId: a.experimentId, index: i });
    return p ? [p] : [];
  }))) + "window.__dripEdgeAssignments=" + JSON.stringify(edgeAssignmentPayload) + ";var A=" + JSON.stringify(payload) + ";var CO=" + JSON.stringify(cohort ?? "") + ";var HCE=" + JSON.stringify(holdoutConfigEpoch) + ";var E=" + JSON.stringify(eventsEndpoint) + ";var SH=" + JSON.stringify(ingestShopId) + ";var SG=" + JSON.stringify(ingestSignature) + ";var CM=" + JSON.stringify(strictConsentMode) + ";var QM=" + JSON.stringify(qaMode) + ";var SM=" + JSON.stringify(screenshotMode) + ";var CA=" + JSON.stringify(edgeCookieStorageAllowed(storagePolicy.storageMode)) + ";var _OBS={edge_source:" + JSON.stringify(edgeSource) + ",assignment_ready_ms:" + assignmentReadyMs + "};function sid(){try{var k='drip_sid';var v=sessionStorage.getItem(k);if(v)return v;v=Math.random().toString(36).slice(2)+Date.now().toString(36);sessionStorage.setItem(k,v);return v;}catch(e){return Math.random().toString(36).slice(2)+Date.now().toString(36);}}function uid(){if(CA){try{var m=document.cookie.match(/(?:^|;\\s*)drip_uid=([^;]+)/);if(m&&m[1])return decodeURIComponent(m[1]);}catch(e){}}return Math.random().toString(36).slice(2)+Date.now().toString(36);}function eid(){try{if(window.crypto&&typeof window.crypto.randomUUID==='function')return window.crypto.randomUUID();if(window.crypto&&window.crypto.getRandomValues){var b=new Uint8Array(16);window.crypto.getRandomValues(b);var h='';for(var i=0;i<b.length;i++)h+=b[i].toString(16).padStart(2,'0');return h;}}catch(e){}return Date.now().toString(36)+Math.random().toString(36).slice(2);}var linkRefused=false,legacyGrant=false,readable=false,locked=false,pending='drip_consent_pending';var tenant=/(^|\\.)apex-page\\.com\\.?$/i.test(location.hostname),legacy=(tenant?'__Host-':'')+'drip_consent=';function dec(s){try{return decodeURIComponent(s);}catch(e){return s;}}function preference(){try{if(!linkRefused&&location.search)linkRefused=new URLSearchParams(location.search).getAll('drip_optout').includes('true');}catch(e){linkRefused=true;}var c;try{c=document.cookie||'';readable=true;}catch(e){readable=false;}var refused=linkRefused;if(readable){legacyGrant=locked=false;var pairs=c.split(/;\\s*/);for(var n=0;c&&n<pairs.length;n++){var part=pairs[n],i=part.indexOf('=');if(i<0||tenant&&part.indexOf('__Host-')!==0)continue;var k=dec(part.slice(0,i).trim()).replace(/^__Host-/,'');if(k==='drip_optout'||k==='drip_consent'||k==='drip_lp_consent'){var v=dec(part.slice(i+1).trim());if(part===legacy+'1')legacyGrant=true;if(k==='drip_consent'&&v.indexOf('v1.')===0)locked=true;if(k==='drip_optout'?v!=='0'&&v!=='false':v==='v1.deny')refused=true;}}if(locked)legacyGrant=false;}if(refused)return -1;try{if(localStorage.getItem('drip_optout')==='1')return -1;}catch(e){}if(!readable)return -3;try{if(sessionStorage.getItem(pending)==='1')return -2;}catch(e){}return +(CA&&legacyGrant);}function hasConsent(){var p=preference();if(p<0){Q=[];edgePerfPending=null;return false;}if(typeof window.__dripHasConsent==='boolean')return window.__dripHasConsent;return p===1||(!CM&&window.__dripRequireConsent!==true);}var SID='';var UID=" + JSON.stringify(initialVisitorId ?? "") + ";var Q=[];var started=false;var clickBound=false;var timer=0;var shopifySynced=false;var shopifySyncDeadline=0;var shopifySyncAttempt=0;var shopifySyncTimer=0;function ensureIds(){if(!hasConsent())return false;if(!SID)SID=sid();if(!UID)UID=uid();return true;}function persistUid(){if(!CA||!UID||!hasConsent())return;try{document.cookie='drip_uid='+encodeURIComponent(UID)+'; Max-Age=31536000; Path=/; SameSite=Lax';}catch(e){}}function syncShopify(){if(shopifySynced||!hasConsent())return;if(SM)return;if(!shopifySyncDeadline)shopifySyncDeadline=Date.now()+10000;try{var publish=window.Shopify&&window.Shopify.analytics&&window.Shopify.analytics.publish;if(typeof publish==='function'){publish('drip_assignment_sync',{visitorId:UID,sessionId:SID,qaMode:QM,qaSessionId:'',cohort:CO||undefined,holdoutConfigEpoch:HCE,assignments:A.filter(function(a){return a.attributableOnly!==true;}).map(function(a){return{experimentId:a.experimentId,variationId:a.variationId,assignmentEpoch:a.assignmentEpoch};})});shopifySynced=true;return;}}catch(e){}var remaining=shopifySyncDeadline-Date.now();if(remaining<=0)return;var delay=Math.min(1000,100*Math.pow(2,shopifySyncAttempt++),remaining);shopifySyncTimer=window.setTimeout(syncShopify,delay);}function sys(s,d){var o={};for(var k in s)o[k]=s[k];if(d){for(var k2 in d)o[k2]=d[k2];}for(var k3 in s)o[k3]=s[k3];return o;}function push(t,d,experimentId,vid,eventId){if(SM||!ensureIds())return;d=sys(CO?{cohort:CO,holdout_config_epoch:HCE}:{},d);Q.push({type:t,data:d,experimentId:experimentId,variationId:vid,event_id:eventId,qa_mode:QM,shopId:SH,visitorId:UID,sessionId:SID,url:location.href,ts:Date.now()});if(Q.length>=20)flush();}function flush(){if(!Q.length||!ensureIds())return;var batch=Q.splice(0,Q.length);fetch(E,{method:'POST',headers:{'Content-Type':'application/json','X-Drip-Shop':SH,'X-Drip-Signature':SG},body:JSON.stringify({events:batch}),keepalive:true}).catch(function(){});}function lg(a){var g=a.goalLedgerGeneration||a.assignmentEpoch;return typeof g==='number'&&g>0?g:1;}function gk(gid,a){return 'drip_goal:'+gid+':'+a.experimentId+'|'+a.variationId+'@'+lg(a);}function fired(gid,a){try{if(localStorage.getItem(gk(gid,a))==='1')return true;return lg(a)===1&&localStorage.getItem('drip_goal:'+gid+':'+a.variationId)==='1';}catch(e){return false;}}function mark(gid,a){try{localStorage.setItem(gk(gid,a),'1');}catch(e){}}function cap(el,arr){var out={};if(!arr||!arr.length)return out;for(var i=0;i<arr.length;i++){var r=arr[i];if(!r||!r.property)continue;if(r.source==='attribute'&&r.attribute){out[r.property]=el.getAttribute(r.attribute);}else if(r.source==='textContent'){out[r.property]=(el.textContent||'').trim().slice(0,500);}else if(r.source==='dataset'&&r.attribute){var key=r.attribute.replace(/^data-/,'').replace(/-([a-z])/g,function(_,c){return c.toUpperCase();});out[r.property]=(el.dataset&&el.dataset[key])||null;}}return out;}function goalActive(g,a){if(g.pageId)return Array.isArray(a.activePageIds)&&a.activePageIds.indexOf(g.pageId)>=0;if(!g.urlPattern)return true;try{return new RegExp(g.urlPattern).test(location.href);}catch(e){return false;}}function fire(goal,a,data){if(SM||!ensureIds()||!goal||!goal.id||!goalActive(goal,a))return;if(goal.countOnce){if(fired(goal.id,a))return;mark(goal.id,a);}var payload=sys({goalId:goal.id},data);push('goal',payload,a.experimentId,a.variationId);}function runPageviewGoals(){for(var i=0;i<A.length;i++){var a=A[i];for(var j=0;j<a.goals.length;j++){var g=a.goals[j];if(g.type==='pageview')fire(g,a);}}}function txtM(el,txt){return(el.textContent||'').trim().toLowerCase().indexOf(txt.trim().toLowerCase())>=0;}function findTxt(el,txt){var n=txt.trim().toLowerCase();while(el&&el!==document.documentElement){if((el.textContent||'').trim().toLowerCase().indexOf(n)>=0)return el;el=el.parentElement;}return null;}function bindClickGoals(){if(clickBound)return;clickBound=true;document.addEventListener('click',function(ev){if(!hasConsent())return;var t=ev.target;if(!t||!t.closest)return;for(var i=0;i<A.length;i++){var a=A[i];for(var j=0;j<a.goals.length;j++){var g=a.goals[j];if(g.type!=='click')continue;var s=g.selector,tm=g.textMatch;if(!s&&!tm)continue;var m=null;if(s){m=t.closest(s);if(!m)continue;if(tm&&!txtM(m,tm))continue;}else if(tm){m=findTxt(t,tm);if(!m)continue;}if(m)fire(g,a,cap(m,g.capture));}}},true);}var edgePerfEmitted=false,edgePerfPending=null;function emitEdgePerf(){if(edgePerfEmitted||window.__dripHasConsent===false)return;edgePerfEmitted=true;var bsMs=0;if(window.performance&&performance.timing)bsMs=Math.max(0,performance.timing.domContentLoadedEventStart-performance.timing.navigationStart);var cacheEl=document.querySelector('[data-drip-cache]');edgePerfPending={edge_reassert_count:edgeDiagnostics.reasserts_count,edge_revert_loops_detected:edgeDiagnostics.revert_loops_detected,edge_first_revert_ms:edgeDiagnostics.first_revert_ms,blank_screen_ms:bsMs,assignment_ready_ms:_OBS.assignment_ready_ms,edge_source:_OBS.edge_source,cache_hit_source:cacheEl?cacheEl.getAttribute('data-drip-cache'):'none'};drainEdgePerf();}function drainEdgePerf(){if(edgePerfPending&&ensureIds()){var payload=edgePerfPending;edgePerfPending=null;push('edge_perf',payload);}}function start(){if(started||!ensureIds())return;started=true;drainEdgePerf();syncShopify();if(CO)push('pageview',{});for(var i=0;i<A.length;i++){var a=A[i];if(!a.attributableOnly&&!a.exposureHeld)push('experiment_viewed',Object.assign({index:a.index},a.flagData),a.experimentId,a.variationId);}runPageviewGoals();bindClickGoals();timer=window.setInterval(flush,5000);window.setTimeout(flush,120);try{var bsMs=0;if(window.performance&&performance.timing){bsMs=Math.max(0,performance.timing.domContentLoadedEventStart-performance.timing.navigationStart);}var cacheSrc=document.querySelector('[data-drip-cache]')?document.querySelector('[data-drip-cache]').getAttribute('data-drip-cache'):'none';var perfPayload={perf_event_kind:'init',blank_screen_ms:bsMs,assignment_ready_ms:_OBS.assignment_ready_ms,platform:'auto',config_source:_OBS.edge_source,activation_mode:'observer',cache_hit_source:cacheSrc};push('sdk_perf',perfPayload);if(!edgeGuardInstalled)emitEdgePerf();}catch(e){}}window.addEventListener('pagehide',function(){emitEdgePerf();flush();});window.addEventListener('beforeunload',flush);function withdraw(){if(!CA||!legacyGrant)return;try{var c=window.__dripInlineConfig,r=c&&c.runtime,d=r&&r.dataProtection;if(d&&d.storageMode==='memory')return;}catch(e){return;}if(readable)try{document.cookie=legacy+'; Max-Age=0; Path=/; SameSite=Lax'+(tenant?'; Secure':'');preference();if(readable&&!legacyGrant)return;}catch(e){}try{if(sessionStorage.getItem(pending)===null)sessionStorage.setItem(pending,'1');}catch(e){}}function applyConsent(granted,forget){if(granted&&preference()<0){granted=false;forget=true;}window.__dripHasConsent=granted;if(forget){UID=SID='';}if(granted){ensureIds();persistUid();start();}else{started=false;Q=[];edgePerfPending=null;if(timer){clearInterval(timer);timer=0;}if(shopifySyncTimer){clearTimeout(shopifySyncTimer);shopifySyncTimer=0;}shopifySyncDeadline=0;shopifySyncAttempt=0;}}window.__dripSyncEdgeConsent=applyConsent;var prevSet=window.dripSetConsent,manual=window.__dripRequireConsent===true&&typeof window.__dripHasConsent==='boolean',notifying=false;function setEdgeConsent(granted){if(notifying)return;notifying=true;try{var sdk=window.Drip,loaded=sdk&&typeof sdk.init==='function'&&typeof sdk.setConsent==='function'&&sdk.setConsent!==setEdgeConsent;var p=preference(),yes=granted===true&&(p>=0||p===-2&&loaded);if(typeof granted!=='boolean')granted=false;if(granted&&p===-3){applyConsent(false,true);return;}if(loaded){if(!yes)applyConsent(false,true);return sdk.setConsent(!!yes);}if(granted===false)withdraw();if(p<0){applyConsent(false,true);return;}window.__dripHasConsent=yes;if(!manual&&!locked&&typeof prevSet==='function'){try{prevSet(granted);}catch(e){}}applyConsent(yes&&window.__dripHasConsent===true,!yes);}finally{notifying=false;}}window.dripSetConsent=setEdgeConsent;window.Drip=window.Drip||{};if(typeof window.Drip.flush!=='function'){window.Drip.flush=flush;}if(typeof window.Drip.setConsent!=='function'){window.Drip.setConsent=setEdgeConsent;}if(typeof window.Drip.trackGoal!=='function'){window.Drip.trackGoal=function(goalId,data){for(var i=0;i<A.length;i++){var a=A[i];for(var j=0;j<a.goals.length;j++){var g=a.goals[j];if(g.id===goalId)fire(g,a,data||{});}}};}if(typeof window.Drip.trackRevenue!=='function'){window.Drip.trackRevenue=function(revenue,data){if(!hasConsent())return;var p=sys({goalId:'__revenue__',revenue:revenue},data);if(data&&'currency' in data){var currency=typeof data.currency==='string'?data.currency.trim().toUpperCase():'';if((' " + ISO_4217_CURRENCY_CODES.join(" ") + " ').indexOf(' '+currency+' ')!==-1){p.currency=currency;}else{delete p.currency;p.currency_raw=data.currency;p.money_error='invalid_currency';}}var eventId=eid();var revenueAssignments=A.filter(function(a){return a.attributableOnly!==true;});if(!revenueAssignments.length){push('goal',p,undefined,undefined,eventId);return;}for(var i=0;i<revenueAssignments.length;i++){var a=revenueAssignments[i];push('goal',p,a.experimentId,a.variationId,eventId);}};}start();})();";
}
function resolveEdgeVisitorContext(initialVisitorId, shouldSetVisitorCookie, config, edgeConsentGranted, createVisitorId = () => randomHexId(16), qaMode = false) {
  const strictConsentPending = config.runtime?.consentMode?.enabled === true && (!edgeConsentGranted || requiresBrowserConsentVerdict(config.runtime.consentMode));
  const visitorId = strictConsentPending ? createVisitorId() : initialVisitorId;
  const programCohort = !qaMode && config.holdout_v1_enabled === true ? isGlobalHoldoutVisitor(config, visitorId) ? "holdout" : "active" : void 0;
  return {
    visitorId,
    shouldSetVisitorCookie: !strictConsentPending && edgeCookieStorageAllowed(config.runtime?.dataProtection?.storageMode) && shouldSetVisitorCookie,
    strictConsentPending,
    programCohort
  };
}

// src/version.ts
var EDGE_WORKER_VERSION = "1.2.40";
var MINIMUM_COMPATIBLE_ENGINE_VERSION_FIELD = "minimumEdgeEngineVersion";
function parseVersion(value) {
  const match = value.trim().match(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/
  );
  if (!match) return null;
  const parts = match.slice(1, 4).map((part) => Number.parseInt(part, 10));
  if (parts.some((part) => !Number.isSafeInteger(part))) return null;
  const prerelease = match[4] ? match[4].split(".").map((part) => /^\d+$/.test(part) ? Number.parseInt(part, 10) : part) : null;
  if (prerelease?.some((part) => typeof part === "number" && !Number.isSafeInteger(part))) {
    return null;
  }
  return {
    core: parts,
    prerelease,
    buildMetadata: match[5]?.split(".") ?? null
  };
}
function compareEngineVersions(left, right) {
  const leftVersion = parseVersion(left);
  const rightVersion = parseVersion(right);
  if (!leftVersion || !rightVersion) return null;
  for (let index = 0; index < leftVersion.core.length; index += 1) {
    if (leftVersion.core[index] < rightVersion.core[index]) return -1;
    if (leftVersion.core[index] > rightVersion.core[index]) return 1;
  }
  if (!leftVersion.prerelease && !rightVersion.prerelease) return 0;
  if (!leftVersion.prerelease) return 1;
  if (!rightVersion.prerelease) return -1;
  const identifierCount = Math.max(
    leftVersion.prerelease.length,
    rightVersion.prerelease.length
  );
  for (let index = 0; index < identifierCount; index += 1) {
    const leftIdentifier = leftVersion.prerelease[index];
    const rightIdentifier = rightVersion.prerelease[index];
    if (leftIdentifier === void 0) return -1;
    if (rightIdentifier === void 0) return 1;
    if (leftIdentifier === rightIdentifier) continue;
    if (typeof leftIdentifier === "number" && typeof rightIdentifier === "number") {
      return leftIdentifier < rightIdentifier ? -1 : 1;
    }
    if (typeof leftIdentifier === "number") return -1;
    if (typeof rightIdentifier === "number") return 1;
    return leftIdentifier < rightIdentifier ? -1 : 1;
  }
  return 0;
}
function decideVersionGuard(payload, workerVersion = EDGE_WORKER_VERSION) {
  const required = payload[MINIMUM_COMPATIBLE_ENGINE_VERSION_FIELD];
  if (required == null) return "edge";
  if (typeof required !== "string" || !required.trim()) return "sdk-only";
  const comparison = compareEngineVersions(workerVersion, required);
  return comparison !== null && comparison >= 0 ? "edge" : "sdk-only";
}

// src/config.ts
var DEFAULT_CONFIG_API_URL = "https://app.drip-apex.com";
var CONFIG_FETCH_TIMEOUT_MS = 800;
var CONFIG_CACHE_URL = "https://edge-config-cache.drip-apex.invalid/v1";
var CONFIG_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
var CONFIG_SOFT_TTL_SECONDS = 30;
var CONFIG_HARD_TTL_SECONDS = 300;
var CONFIG_KV_STALE_GRACE_SECONDS = 24 * 60 * 60;
var configByteLengths = /* @__PURE__ */ new WeakMap();
var inFlightRevalidations = /* @__PURE__ */ new Map();
var ConfigResponseTooLargeError = class extends Error {
  constructor() {
    super("config_too_large");
  }
};
function buildConfigUrl(shopId, configuredUrl) {
  const configured = new URL(configuredUrl?.trim() || DEFAULT_CONFIG_API_URL);
  const url = configured.pathname === "/" ? new URL("/api/exp" + configured.search, configured.origin) : new URL(configured.toString());
  url.hash = "";
  url.searchParams.set("shopId", shopId);
  return url;
}
function buildConfigCacheKey(shopId, configuredUrl) {
  const url = new URL(CONFIG_CACHE_URL);
  url.searchParams.set("shopId", shopId);
  url.searchParams.set("api", buildConfigUrl(shopId, configuredUrl).toString());
  return new Request(url.toString(), { method: "GET" });
}
function parseConfig(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const config = parsed;
    if (!Array.isArray(config.experiments)) return null;
    configByteLengths.set(config, new TextEncoder().encode(raw).byteLength);
    return config;
  } catch {
    return null;
  }
}
async function readResponseTextWithLimit(response, maxBytes) {
  if (maxBytes === void 0) return response.text();
  const contentLength = response.headers.get("Content-Length");
  if (contentLength !== null) {
    const declaredBytes = Number(contentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      await response.body?.cancel().catch(() => void 0);
      throw new ConfigResponseTooLargeError();
    }
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("config_too_large").catch(() => void 0);
        throw new ConfigResponseTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}
function getConfigByteLength(config) {
  return configByteLengths.get(config) ?? new TextEncoder().encode(JSON.stringify(config)).byteLength;
}
function extractRevision(config) {
  const value = config.publicationRevision;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
async function readCachedConfig(cache, key) {
  try {
    const cached = await cache.match(key);
    if (!cached) return null;
    return parseConfig(await cached.text());
  } catch {
    return null;
  }
}
async function readKvEntry(kv, key) {
  try {
    const rawEntry = await kv.get(key);
    if (!rawEntry) return null;
    const parsed = JSON.parse(rawEntry);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const entry = parsed;
    if (typeof entry.raw !== "string" || typeof entry.storedAt !== "number") return null;
    return {
      raw: entry.raw,
      storedAt: entry.storedAt,
      revision: typeof entry.revision === "number" ? entry.revision : null
    };
  } catch {
    return null;
  }
}
async function fetchShopConfig(input) {
  const cache = input.cache ?? caches.default;
  const guarded = input.cacheMode === "guardian";
  const fetcher = input.fetcher ?? fetch;
  const now = input.now ?? Date.now;
  const kv = input.cacheMode === "off" ? null : input.kv ?? null;
  const softTtlMs = Math.max(0, input.softTtlSeconds ?? CONFIG_SOFT_TTL_SECONDS) * 1e3;
  const hardTtlSeconds = Math.max(1, input.hardTtlSeconds ?? CONFIG_HARD_TTL_SECONDS);
  const hardTtlMs = hardTtlSeconds * 1e3;
  const kvRetentionTtlSeconds = hardTtlSeconds + CONFIG_KV_STALE_GRACE_SECONDS;
  let configuredUrl = input.configuredUrl?.trim() || void 0;
  if (configuredUrl) {
    try {
      configuredUrl = new URL(configuredUrl).toString();
    } catch {
      configuredUrl = void 0;
    }
  }
  if (guarded && !configuredUrl) return { config: null, source: "none", error: "guardian_config_url_required" };
  const cacheKey = buildConfigCacheKey(input.shopId, configuredUrl);
  const kvKey = cacheKey.url;
  const configUrl = buildConfigUrl(input.shopId, configuredUrl);
  if (input.qaForce) {
    configUrl.searchParams.set("drip_qa", "1");
    configUrl.searchParams.set("drip_force", input.qaForce);
  }
  const runWaitUntil = (promise) => {
    if (input.waitUntil) input.waitUntil(promise);
    else void promise.catch(() => void 0);
  };
  const fetchFromNetwork = async () => {
    const controller = new AbortController();
    const timeoutMs = Math.min(CONFIG_FETCH_TIMEOUT_MS, Math.max(1, input.timeoutMs ?? CONFIG_FETCH_TIMEOUT_MS));
    const timer = setTimeout(() => controller.abort("config_timeout"), timeoutMs);
    try {
      const response = await fetcher(configUrl, {
        headers: { Accept: "application/json", "x-drip-edge-worker": EDGE_WORKER_VERSION },
        ...guarded ? { cache: "no-store", redirect: "manual" } : {},
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`config_http_${response.status}`);
      const raw = await readResponseTextWithLimit(response, input.maxResponseBytes);
      const config = parseConfig(raw);
      if (!config) throw new Error("config_invalid");
      if (guarded && (config.shopId !== input.shopId || !Number.isSafeInteger(config.publicationRevision) || Number(config.publicationRevision) < 0 || response.headers.get("X-Drip-Guardian-Revision") !== String(config.publicationRevision))) {
        throw new Error("guardian_revision_unavailable");
      }
      return { config, raw };
    } finally {
      clearTimeout(timer);
    }
  };
  if (input.qaForce || guarded) {
    try {
      const { config } = await fetchFromNetwork();
      return { config, source: input.qaForce ? "qa-network" : "network" };
    } catch (error) {
      return {
        config: null,
        source: error instanceof ConfigResponseTooLargeError ? "oversized" : "none",
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  const storeConfig = (raw, config, guardKvRevision = false) => {
    return (async () => {
      const entry = { raw, storedAt: now(), revision: extractRevision(config) };
      let isOlderRevision = false;
      if (guardKvRevision && kv) {
        const stored = await readKvEntry(kv, kvKey);
        const storedRevision = stored?.revision;
        isOlderRevision = entry.revision !== null && storedRevision !== null && storedRevision !== void 0 && entry.revision < storedRevision;
      }
      if (isOlderRevision) return;
      const writes = [];
      if (kv) {
        writes.push(
          kv.put(kvKey, JSON.stringify(entry), { expirationTtl: kvRetentionTtlSeconds }).catch(() => void 0)
        );
      }
      writes.push(
        cache.put(cacheKey, new Response(raw, {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${CONFIG_CACHE_TTL_SECONDS}`
          }
        })).catch(() => void 0)
      );
      return Promise.all(writes);
    })();
  };
  let kvEntry = null;
  if (kv) {
    kvEntry = await readKvEntry(kv, kvKey);
    if (kvEntry) {
      const cachedConfig = parseConfig(kvEntry.raw);
      if (cachedConfig) {
        const age = now() - kvEntry.storedAt;
        if (age <= softTtlMs) {
          return { config: cachedConfig, source: "kv-hit" };
        }
        if (age <= hardTtlMs) {
          let revalidation = inFlightRevalidations.get(kvKey);
          if (!revalidation) {
            revalidation = (async () => {
              try {
                const fresh = await fetchFromNetwork();
                await storeConfig(fresh.raw, fresh.config, true);
              } catch {
              } finally {
                inFlightRevalidations.delete(kvKey);
              }
            })();
            inFlightRevalidations.set(kvKey, revalidation);
          }
          runWaitUntil(revalidation);
          return { config: cachedConfig, source: "kv-stale-revalidate" };
        }
      } else {
        kvEntry = null;
      }
    }
  }
  try {
    const { config, raw } = await fetchFromNetwork();
    const write = storeConfig(raw, config);
    if (input.waitUntil) input.waitUntil(write);
    else await write;
    return { config, source: "network" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (kvEntry) {
      const staleConfig = parseConfig(kvEntry.raw);
      if (staleConfig) return { config: staleConfig, source: "stale", error: message };
    }
    const stale = await readCachedConfig(cache, cacheKey);
    if (stale) return { config: stale, source: "stale", error: message };
    return {
      config: null,
      source: error instanceof ConfigResponseTooLargeError ? "oversized" : "none",
      error: message
    };
  }
}

// src/gating.ts
var EVENTS_PATH = "/_drip/events";
var REPLAY_PATH = "/_drip/replay-blocks";
var STATUS_PATH = "/_drip/status";
function classifyRequest(request) {
  const pathname = new URL(request.url).pathname;
  if (pathname === EVENTS_PATH) {
    return request.method === "POST" ? "events" : "events-method-not-allowed";
  }
  if (pathname === REPLAY_PATH) {
    return request.method === "POST" ? "replay" : "events-method-not-allowed";
  }
  if (pathname === STATUS_PATH) {
    return request.method === "GET" ? "status" : "status-method-not-allowed";
  }
  return shouldRewriteHtmlRequest(request) ? "html" : "passthrough";
}

// src/rate-limit.ts
function consumeToken(buckets, key, capacity, windowMs, now) {
  const safeCapacity = Math.max(1, capacity);
  const safeWindowMs = Math.max(1, windowMs);
  const existing = buckets.get(key);
  if (!existing) {
    buckets.set(key, {
      tokens: safeCapacity - 1,
      lastRefillAt: now,
      lastSeenAt: now
    });
    return { allowed: true, retryAfterMs: 0 };
  }
  const elapsedMs = Math.max(0, now - existing.lastRefillAt);
  existing.tokens = Math.min(
    safeCapacity,
    Math.max(0, existing.tokens) + elapsedMs * safeCapacity / safeWindowMs
  );
  existing.lastRefillAt = Math.max(existing.lastRefillAt, now);
  existing.lastSeenAt = Math.max(existing.lastSeenAt, now);
  if (existing.tokens < 1) {
    return {
      allowed: false,
      retryAfterMs: Math.max(0, (1 - existing.tokens) * safeWindowMs / safeCapacity)
    };
  }
  existing.tokens -= 1;
  return { allowed: true, retryAfterMs: 0 };
}
function removeStaleBuckets(buckets, now, staleAfterMs) {
  for (const [key, bucket] of buckets) {
    if (now - bucket.lastSeenAt >= staleAfterMs) buckets.delete(key);
  }
}

// src/rate-limiter-do.ts
var RATE_LIMIT_LANES = /* @__PURE__ */ new Set(["events", "replay", "status", "qa-config"]);
function parseRateLimitRequest(raw) {
  if (typeof raw !== "object" || raw === null) return null;
  const input = raw;
  if (typeof input.lane !== "string" || !RATE_LIMIT_LANES.has(input.lane)) return null;
  if (typeof input.shopId !== "string" || !input.shopId.trim()) return null;
  if (typeof input.clientIp !== "string" || !input.clientIp.trim()) return null;
  for (const key of ["windowMs", "maxPerIp", "maxPerShop"]) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  }
  return raw;
}
var ApexRateLimiterDO = class {
  buckets = /* @__PURE__ */ new Map();
  requestCount = 0;
  constructor(_state) {
  }
  async fetch(request) {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
    }
    const input = parseRateLimitRequest(await request.json().catch(() => null));
    if (!input) return new Response("Bad Request", { status: 400 });
    const now = Date.now();
    const ipDecision = consumeToken(
      this.buckets,
      `${input.lane}:ip:${input.shopId}:${input.clientIp}`,
      input.maxPerIp,
      input.windowMs,
      now
    );
    const shopDecision = ipDecision.allowed ? consumeToken(
      this.buckets,
      `${input.lane}:shop:${input.shopId}`,
      input.maxPerShop,
      input.windowMs,
      now
    ) : null;
    this.requestCount += 1;
    if (this.requestCount % 100 === 0) {
      removeStaleBuckets(this.buckets, now, input.windowMs * 2);
    }
    const failingDecision = !ipDecision.allowed ? ipDecision : shopDecision;
    return Response.json(failingDecision?.allowed === false ? failingDecision : { allowed: true, retryAfterMs: 0 });
  }
};

// src/index.ts
var EVENTS_UPSTREAM_URL = "https://events.drip-apex.com/v1/events";
var REPLAY_UPSTREAM_URL = "https://events.drip-apex.com/replay-blocks";
var EDGE_HTML_CACHE_TTL_SECONDS = 15;
var DEFAULT_PROXY_RATE_LIMIT_WINDOW_MS = 6e4;
var DEFAULT_PROXY_RATE_LIMIT_MAX_PER_IP = 300;
var DEFAULT_PROXY_RATE_LIMIT_MAX_PER_SHOP = 1e4;
var DEFAULT_QA_CONFIG_FETCH_MAX_PER_IP = 30;
var DEFAULT_QA_CONFIG_FETCH_MAX_PER_SHOP = 300;
var proxyRateLimitBuckets = /* @__PURE__ */ new Map();
var proxyRateLimitRequestCount = 0;
var lastConfigSources = /* @__PURE__ */ new Map();
var lastConfigErrors = /* @__PURE__ */ new Map();
var qaConfigFetchesDropped = 0;
var PUBLIC_ID_HANDLE = /^[1-9][0-9]{9}$/;
function qaForceForPublicIdPins(forceMap) {
  const entries = Object.entries(forceMap);
  if (!entries.some(([e, v]) => PUBLIC_ID_HANDLE.test(e) || PUBLIC_ID_HANDLE.test(v))) return null;
  return entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([e, v]) => `${e}:${v}`).join(",");
}
function resolveCustomerAssignmentInputs(config, requestUrl, cookieHeader, strictConsentPending) {
  const forceMap = resolveEdgeForceMap(requestUrl, cookieHeader);
  return {
    forceMap,
    screenshotMode: isEdgeScreenshotMode(requestUrl, cookieHeader),
    qaMode: hasValidEdgeForce(config.experiments, forceMap) && isEdgeQaMode(requestUrl, cookieHeader),
    stickySelections: strictConsentPending ? void 0 : parseEdgeExclusionStickySelections(cookieHeader)
  };
}
function canUseCustomerHtmlCache(input) {
  return !input.shouldSetVisitorCookie && !input.strictConsentPending && (!input.programCohort || input.holdoutConfigEpoch !== void 0) && hasOnlyDripCookies(input.cookieHeader);
}
function withWorkerVersion(response, edgeSource, skippedCount = 0) {
  const headers = new Headers(response.headers);
  headers.set("x-drip-edge-worker", EDGE_WORKER_VERSION);
  if (edgeSource) headers.set("x-drip-edge", edgeSource);
  if (skippedCount > 0) headers.set("x-drip-edge-skipped", String(skippedCount));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
function mergeVaryCookie(headers) {
  const vary = (headers.get("Vary") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  if (!vary.some((part) => part.toLowerCase() === "cookie")) vary.push("Cookie");
  headers.set("Vary", vary.join(", "));
}
var originHandoffWarningLogged = false;
async function originHandoffHeaders(handoff, token) {
  const assignments = handoff.assignments.map((assignment) => ({
    experimentId: assignment.experimentId,
    variationId: assignment.variationId,
    assignmentEpoch: assignment.assignmentEpoch ?? null,
    ...assignment.attributableOnly === true ? { attributableOnly: true } : {}
  }));
  const payload = {
    v: 1,
    configRevision: handoff.configRevision,
    visitorId: handoff.visitorId,
    assignments
  };
  const encoder = new TextEncoder();
  let serialized = JSON.stringify(payload);
  if (encoder.encode(serialized).byteLength >= 4096) {
    const prefix = [];
    serialized = JSON.stringify({ ...payload, assignments: prefix, truncated: true });
    for (const assignment of assignments) {
      const candidate = JSON.stringify({ ...payload, assignments: [...prefix, assignment], truncated: true });
      if (encoder.encode(candidate).byteLength >= 4096) break;
      prefix.push(assignment);
      serialized = candidate;
    }
    if (encoder.encode(serialized).byteLength >= 4096) throw new Error("Origin handoff exceeds header budget");
  }
  const headers = new Headers({
    "x-drip-visitor-id": handoff.visitorId,
    "x-drip-assignments": serialized
  });
  if (token?.trim()) {
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(token),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(serialized));
    headers.set("x-drip-assignments-signature", Array.from(
      new Uint8Array(signature),
      (byte) => byte.toString(16).padStart(2, "0")
    ).join(""));
  }
  return headers;
}
async function upstreamRequest(request, env, upstreamUrl, handoff) {
  const headers = sanitizeUpstreamRequestHeaders(
    request,
    upstreamUrl,
    handoff?.shouldSetVisitorCookie ? `drip_uid=${handoff.visitorId}` : void 0
  );
  if (handoff) {
    try {
      const forwarded = await originHandoffHeaders(handoff, env.APEX_INGEST_TOKEN);
      forwarded.forEach((value, name) => headers.set(name, value));
    } catch {
      if (!originHandoffWarningLogged) {
        originHandoffWarningLogged = true;
        console.warn("[apex-edge] Origin assignment handoff failed; forwarding without assignment headers");
      }
    }
  }
  headers.set("Host", upstreamUrl.host);
  headers.set("X-Forwarded-Host", upstreamUrl.host);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init = {
    method: request.method,
    headers,
    redirect: "manual",
    body: hasBody ? request.body : void 0
  };
  if (hasBody) init.duplex = "half";
  return new Request(upstreamUrl.toString(), init);
}
async function fetchOrigin(request, env, upstreamUrl, options = {}) {
  const timeoutMs = parseRateLimitValue(
    env.ORIGIN_FETCH_TIMEOUT_MS,
    DEFAULT_ORIGIN_FETCH_TIMEOUT_MS,
    1,
    3e4
  );
  const controller = new AbortController();
  const bounded = (request.method === "GET" || request.method === "HEAD") && !isProtectedCommercePath(new URL(request.url).pathname);
  const timeout = bounded ? setTimeout(() => {
    controller.abort(new DOMException("Origin fetch timed out", "TimeoutError"));
  }, timeoutMs) : void 0;
  const timeoutSignal = options.timeoutSignal ? AbortSignal.any([controller.signal, options.timeoutSignal]) : controller.signal;
  let response;
  try {
    response = await (options.fetcher ?? fetch)(await upstreamRequest(request, env, upstreamUrl, options.originHandoff), {
      signal: timeoutSignal
    });
  } catch (error) {
    if (!timeoutSignal.aborted && error?.name !== "AbortError" && error?.name !== "TimeoutError") {
      throw error;
    }
    return new Response("Origin fetch timed out", {
      status: 504,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8"
      }
    });
  } finally {
    if (timeout !== void 0) clearTimeout(timeout);
  }
  if (options.originHandoff?.shouldSetVisitorCookie) {
    const headers = new Headers(response.headers);
    headers.append("Set-Cookie", makeVisitorCookie(options.originHandoff.visitorId));
    headers.set("Cache-Control", "private, no-store");
    mergeVaryCookie(headers);
    response = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
  const location = response.headers.get("Location");
  if (!location || response.status < 300 || response.status >= 400) return response;
  try {
    const redirectUrl = new URL(location);
    if (redirectUrl.host !== upstreamUrl.host) return response;
    const storefrontUrl = new URL(request.url);
    const headers = new Headers(response.headers);
    headers.set(
      "Location",
      storefrontUrl.origin + redirectUrl.pathname + redirectUrl.search + redirectUrl.hash
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  } catch {
    return response;
  }
}
function parseRateLimitValue(raw, fallback, minimum, maximum) {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}
async function decideProxyRateLimit(request, env, lane, maxPerIp, maxPerShop) {
  const windowMs = parseRateLimitValue(
    env.RATE_LIMIT_WINDOW_MS,
    DEFAULT_PROXY_RATE_LIMIT_WINDOW_MS,
    1e3,
    60 * 60 * 1e3
  );
  const now = Date.now();
  const clientIp = request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
  if (!env.RATE_LIMIT_DO) {
    return checkLocalProxyRateLimit(lane, env.SHOP_ID, clientIp, windowMs, maxPerIp, maxPerShop, now);
  }
  try {
    const stub = env.RATE_LIMIT_DO.get(env.RATE_LIMIT_DO.idFromName(env.SHOP_ID));
    const timeoutSignal = AbortSignal.timeout(1e3);
    let timeout;
    const timeoutPromise = new Promise((_resolve, reject) => {
      timeout = setTimeout(() => reject(timeoutSignal.reason ?? new Error("Rate limiter timed out")), 1e3);
    });
    const fetchPromise = stub.fetch("https://rate-limit.internal/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lane, shopId: env.SHOP_ID, clientIp, windowMs, maxPerIp, maxPerShop }),
      signal: timeoutSignal
    });
    fetchPromise.catch(() => void 0);
    const response = await Promise.race([
      fetchPromise,
      timeoutPromise
    ]).finally(() => {
      if (timeout !== void 0) clearTimeout(timeout);
    });
    if (!response.ok) throw new Error(`Rate limiter returned ${response.status}`);
    const payload = await response.json();
    if (typeof payload.allowed !== "boolean" || typeof payload.retryAfterMs !== "number" || !Number.isFinite(payload.retryAfterMs) || payload.retryAfterMs < 0) {
      throw new Error("Invalid rate limiter response");
    }
    return { allowed: payload.allowed, retryAfterMs: payload.retryAfterMs };
  } catch {
    return checkLocalProxyRateLimit(lane, env.SHOP_ID, clientIp, windowMs, maxPerIp, maxPerShop, Date.now());
  }
}
async function checkProxyRateLimit(request, env, lane) {
  const maxPerIp = parseRateLimitValue(
    env.RATE_LIMIT_MAX_PROXY_REQUESTS_PER_IP,
    DEFAULT_PROXY_RATE_LIMIT_MAX_PER_IP,
    1,
    1e5
  );
  const maxPerShop = parseRateLimitValue(
    env.RATE_LIMIT_MAX_PROXY_REQUESTS_PER_SHOP,
    DEFAULT_PROXY_RATE_LIMIT_MAX_PER_SHOP,
    1,
    1e6
  );
  const decision = await decideProxyRateLimit(request, env, lane, maxPerIp, maxPerShop);
  if (decision.allowed) return null;
  return withWorkerVersion(new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      "Retry-After": String(Math.max(1, Math.ceil(decision.retryAfterMs / 1e3)))
    }
  }), `${lane}-proxy-rate-limited`);
}
function checkLocalProxyRateLimit(lane, shopId, clientIp, windowMs, maxPerIp, maxPerShop, now) {
  const ipDecision = consumeToken(proxyRateLimitBuckets, `${lane}:ip:${shopId}:${clientIp}`, maxPerIp, windowMs, now);
  const shopDecision = ipDecision.allowed ? consumeToken(proxyRateLimitBuckets, `${lane}:shop:${shopId}`, maxPerShop, windowMs, now) : null;
  proxyRateLimitRequestCount += 1;
  if (proxyRateLimitRequestCount % 100 === 0) {
    removeStaleBuckets(proxyRateLimitBuckets, now, windowMs * 2);
  }
  return !ipDecision.allowed ? ipDecision : shopDecision ?? ipDecision;
}
async function allowQaConfigFetch(request, env) {
  const maxPerIp = parseRateLimitValue(
    env.RATE_LIMIT_MAX_QA_CONFIG_FETCHES_PER_IP,
    DEFAULT_QA_CONFIG_FETCH_MAX_PER_IP,
    1,
    1e5
  );
  const maxPerShop = parseRateLimitValue(
    env.RATE_LIMIT_MAX_QA_CONFIG_FETCHES_PER_SHOP,
    DEFAULT_QA_CONFIG_FETCH_MAX_PER_SHOP,
    1,
    1e6
  );
  const decision = await decideProxyRateLimit(request, env, "qa-config", maxPerIp, maxPerShop);
  if (!decision.allowed) qaConfigFetchesDropped += 1;
  return decision.allowed;
}
async function proxyEvents(request, env, upstreamUrl = EVENTS_UPSTREAM_URL) {
  const lane = upstreamUrl === REPLAY_UPSTREAM_URL ? "replay" : "events";
  const rateLimited = await checkProxyRateLimit(request, env, lane);
  if (rateLimited) return rateLimited;
  const headers = new Headers({
    "Content-Type": request.headers.get("Content-Type") ?? "application/json",
    "X-Drip-Shop": env.SHOP_ID,
    "X-Drip-Signature": env.APEX_INGEST_TOKEN
  });
  let response;
  try {
    response = await fetch(upstreamUrl, {
      method: "POST",
      headers,
      body: request.body,
      duplex: "half",
      redirect: "manual"
    });
  } catch {
    return withWorkerVersion(
      new Response("Bad Gateway", { status: 502 }),
      `${lane}-proxy`
    );
  }
  if (response.status >= 300 && response.status < 400) {
    return withWorkerVersion(new Response("Bad Gateway", { status: 502 }), "events-proxy");
  }
  return withWorkerVersion(response, "events-proxy");
}
function appendClientSdkWhenMissing(rewriter, shopId, useEventProxy, scriptUrl) {
  const proxyAttributes = useEventProxy ? ` data-apex-events-endpoint="${EVENTS_PATH}" data-apex-server-signed-events="1"` : "";
  appendSdkWhenMissing(rewriter, {
    shopId,
    scriptUrl,
    buildInjectedTag: (encodedShopId) => `<script src="${escapeHtmlAttribute(resolveSdkScriptUrl(shopId, scriptUrl))}" data-apex-install-surface="customer_edge_worker"${proxyAttributes}><\/script>`,
    onFound: useEventProxy ? (element) => {
      element.setAttribute("data-apex-events-endpoint", EVENTS_PATH);
      element.setAttribute("data-apex-server-signed-events", "1");
    } : void 0
  });
}
function isHtmlResponse(response) {
  return (response.headers.get("Content-Type") ?? "").toLowerCase().includes("text/html");
}
async function sdkOnlyResponse(request, env, upstreamUrl, skippedCount = 0, scriptUrl, originHandoff) {
  const origin = await fetchOrigin(request, env, upstreamUrl, { originHandoff });
  if (!isHtmlResponse(origin)) {
    return withWorkerVersion(origin, "sdk-only-passthrough", skippedCount);
  }
  const rewriter = new HTMLRewriter();
  appendClientSdkWhenMissing(rewriter, env.SHOP_ID, Boolean(env.APEX_INGEST_TOKEN?.trim()), scriptUrl);
  return withWorkerVersion(rewriter.transform(origin), "sdk-only", skippedCount);
}
function buildCustomerHtmlCacheKey(requestUrl, env, assignments, runtimeEnabled, cohort, holdoutConfigEpoch, publicationRevision) {
  const cacheUrl = requestUrl instanceof Request ? requestUrl.url : requestUrl;
  const key = buildEdgeHtmlCacheKey(
    new Request(resolveEdgeBaselineRequestUrl(cacheUrl).url.toString()),
    env.SHOP_ID,
    env.ORIGIN_URL,
    buildAssignmentSignature(assignments),
    runtimeEnabled,
    cohort,
    holdoutConfigEpoch,
    publicationRevision
  );
  if (publicationRevision === void 0) return key;
  const url = new URL(key.url);
  url.searchParams.set("__drip_publication_revision", String(publicationRevision));
  return new Request(url.toString(), { method: "GET" });
}
function getMutationByteLength(mutation) {
  try {
    return new TextEncoder().encode(JSON.stringify(mutation)).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
function resolveConfigApiUrl(env) {
  try {
    return buildConfigUrl(env.SHOP_ID, env.CONFIG_API_URL).toString();
  } catch {
    return buildConfigUrl(env.SHOP_ID).toString();
  }
}
function sanitizeStatusUrl(raw, keepShopId = false) {
  try {
    const url = new URL(raw);
    const shopId = keepShopId ? url.searchParams.get("shopId") : null;
    url.username = "";
    url.password = "";
    url.hash = "";
    url.search = "";
    if (shopId) url.searchParams.set("shopId", shopId);
    if (!keepShopId) return url.origin;
    return url.toString();
  } catch {
    return "invalid";
  }
}
function isValidHttpUrl(raw) {
  if (!raw?.trim()) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
async function handleStatusRequest(request, env) {
  const rateLimited = await checkProxyRateLimit(request, env, "status");
  if (rateLimited) return rateLimited;
  const ingestTokenSet = Boolean(env.APEX_INGEST_TOKEN?.trim());
  const problems = [];
  if (!env.SHOP_ID?.trim()) problems.push("SHOP_ID is required");
  if (!ingestTokenSet) problems.push("APEX_INGEST_TOKEN is required");
  const originUrlValid = isValidHttpUrl(env.ORIGIN_URL);
  if (!env.ORIGIN_URL?.trim()) {
    problems.push("ORIGIN_URL is required");
  } else if (!originUrlValid) {
    problems.push("ORIGIN_URL must be a valid HTTP(S) URL");
  }
  const configuredConfigApiUrl = env.CONFIG_API_URL?.trim();
  const configApiUrlValid = configuredConfigApiUrl ? isValidHttpUrl(configuredConfigApiUrl) : env.CONFIG_CACHE_MODE !== "guardian";
  if (!configApiUrlValid && !configuredConfigApiUrl) {
    problems.push("CONFIG_API_URL is required in guardian mode");
  } else if (!configApiUrlValid) {
    problems.push("CONFIG_API_URL must be a valid HTTP(S) URL");
  }
  const configured = problems.length === 0;
  const payload = {
    ...!configured ? { status: "misconfigured" } : {},
    configured,
    workerVersion: EDGE_WORKER_VERSION,
    originHandoff: "enabled",
    shopId: env.SHOP_ID ?? "",
    originUrl: originUrlValid ? sanitizeStatusUrl(env.ORIGIN_URL) : "invalid",
    configApiUrl: !configApiUrlValid ? "invalid" : sanitizeStatusUrl(resolveConfigApiUrl(env), true),
    ingestTokenSet,
    configCacheMode: env.CONFIG_CACHE_MODE === "guardian" ? "guardian" : env.APEX_EDGE_CACHE && env.CONFIG_CACHE_MODE !== "off" ? "kv" : "off",
    lastConfigSource: lastConfigSources.get(env.SHOP_ID) ?? "none",
    lastConfigError: lastConfigErrors.get(env.SHOP_ID) ?? null,
    rateLimitScope: env.RATE_LIMIT_DO ? "global-do" : "per-isolate",
    qaConfigFetchesDropped,
    edgeModeHint: configured && ingestTokenSet ? "edge" : "sdk-only",
    ...!configured ? { problems } : {}
  };
  return withWorkerVersion(Response.json(payload, {
    status: configured ? 200 : 503
  }), "status");
}
function resolveCustomerPublicationRevision(config) {
  for (const candidate of [config.publicationRevision, config.publication_revision]) {
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0) {
      return candidate;
    }
  }
  return void 0;
}
function withoutVisitor(request, upstreamUrl, objection) {
  const headers = new Headers(request.headers);
  removeEdgeIdentity(headers, objection);
  return { clean: new Request(request, { headers }), url: new URL(withoutEdgeCarry(upstreamUrl.href, objection)) };
}
async function handleHtmlRequest(request, env, ctx, edgeRequestUrl, upstreamUrl, objection) {
  const targetingUrl = edgeRequestUrl.url.toString();
  const cookieHeader = request.headers.get("Cookie");
  const maxConfigBytes = parseRateLimitValue(
    env.MAX_CONFIG_BYTES,
    DEFAULT_MAX_CONFIG_BYTES,
    1,
    64 * 1024 * 1024
  );
  const publicIdQaForce = !objection && qaForceForPublicIdPins(
    resolveEdgeForceMap(targetingUrl, cookieHeader)
  );
  const requestQaForce = publicIdQaForce && await allowQaConfigFetch(request, env) ? publicIdQaForce : null;
  const configResult = await fetchShopConfig({
    shopId: env.SHOP_ID,
    configuredUrl: env.CONFIG_API_URL,
    kv: env.APEX_EDGE_CACHE,
    cacheMode: env.CONFIG_CACHE_MODE === "guardian" ? "guardian" : env.CONFIG_CACHE_MODE === "off" ? "off" : "kv",
    maxResponseBytes: maxConfigBytes,
    waitUntil: (promise) => ctx.waitUntil(promise),
    ...requestQaForce ? { qaForce: requestQaForce } : {}
  });
  lastConfigSources.set(env.SHOP_ID, configResult.source);
  if (configResult.error) {
    lastConfigErrors.set(env.SHOP_ID, {
      message: configResult.error.slice(0, 200),
      at: (/* @__PURE__ */ new Date()).toISOString()
    });
  } else if (configResult.source === "network") {
    lastConfigErrors.delete(env.SHOP_ID);
  }
  if (objection) {
    objection.handover = configResult.config?.runtime?.externalTracking?.handoverQueryParam;
    const { clean, url } = withoutVisitor(request, upstreamUrl, objection);
    const oversized = configResult.source === "oversized";
    const response2 = configResult.config || oversized ? await sdkOnlyResponse(clean, env, url, oversized ? 1 : 0, configResult.config?.delivery?.scriptUrl) : withWorkerVersion(await fetchOrigin(clean, env, url), "config-unavailable");
    return untrackedEdgeResponse(response2, objection);
  }
  const storedVisitorId = parseCookieValue(cookieHeader, "drip_uid");
  const initialVisitorId = storedVisitorId ?? randomHexId(16);
  const shouldSetInitialVisitorCookie = storedVisitorId == null;
  const originHandoff = {
    visitorId: initialVisitorId,
    shouldSetVisitorCookie: false,
    configRevision: null,
    assignments: []
  };
  if (!configResult.config) {
    if (configResult.source === "oversized") {
      return sdkOnlyResponse(request, env, upstreamUrl, 1, void 0, originHandoff);
    }
    const origin2 = await fetchOrigin(request, env, upstreamUrl, { originHandoff });
    const headers2 = new Headers(origin2.headers);
    headers2.set("Cache-Control", "private, no-store");
    return withWorkerVersion(
      new Response(origin2.body, { status: origin2.status, statusText: origin2.statusText, headers: headers2 }),
      "config-unavailable"
    );
  }
  if (requiresBrowserConsentVerdict(configResult.config.runtime?.consentMode)) {
    return sdkOnlyResponse(request, env, upstreamUrl, 0, configResult.config.delivery?.scriptUrl);
  }
  originHandoff.configRevision = resolveCustomerPublicationRevision(configResult.config) ?? null;
  const edgeConsentGranted = parseCookieValue(cookieHeader, "drip_consent") === "1";
  const initialVisitor = resolveEdgeVisitorContext(
    initialVisitorId,
    shouldSetInitialVisitorCookie,
    configResult.config,
    edgeConsentGranted
  );
  originHandoff.visitorId = initialVisitor.visitorId;
  originHandoff.shouldSetVisitorCookie = initialVisitor.shouldSetVisitorCookie;
  if (getConfigByteLength(configResult.config) > maxConfigBytes) {
    return sdkOnlyResponse(request, env, upstreamUrl, 1, configResult.config.delivery?.scriptUrl, originHandoff);
  }
  if (decideVersionGuard(configResult.config) === "sdk-only") {
    return sdkOnlyResponse(request, env, upstreamUrl, 0, configResult.config.delivery?.scriptUrl, originHandoff);
  }
  if (!edgeCookieStorageAllowed(configResult.config.runtime?.dataProtection?.storageMode)) {
    return sdkOnlyResponse(request, env, upstreamUrl, 0, configResult.config.delivery?.scriptUrl, originHandoff);
  }
  const config = configResult.config;
  const assignmentInputs = resolveCustomerAssignmentInputs(
    config,
    targetingUrl,
    cookieHeader,
    false
  );
  const visitor = resolveEdgeVisitorContext(
    initialVisitorId,
    shouldSetInitialVisitorCookie,
    config,
    edgeConsentGranted,
    () => originHandoff.visitorId,
    assignmentInputs.qaMode
  );
  originHandoff.visitorId = visitor.visitorId;
  originHandoff.shouldSetVisitorCookie = visitor.shouldSetVisitorCookie;
  const { forceMap, qaMode, screenshotMode } = assignmentInputs;
  const stickySelections = visitor.strictConsentPending ? void 0 : assignmentInputs.stickySelections;
  const assignments = evaluateEdgeAssignments(
    config.experiments,
    targetingUrl,
    visitor.visitorId,
    config.exclusionGroups,
    stickySelections,
    forceMap,
    config,
    qaMode,
    request.cf?.country
  );
  originHandoff.assignments = edgeRequestUrl.baselineRequested ? [] : assignments;
  if (!env.APEX_INGEST_TOKEN?.trim()) {
    return sdkOnlyResponse(request, env, upstreamUrl, 0, config.delivery?.scriptUrl, originHandoff);
  }
  const mutationAssignments = edgeRequestUrl.baselineRequested ? [] : filterMutationAssignments(assignments);
  const runtimeAssignments = edgeRequestUrl.baselineRequested ? [] : assignments.map(
    (assignment) => assignment.attributableOnly === true ? { ...assignment, mutations: [] } : assignment
  );
  const mutations = flattenMutations(mutationAssignments);
  const holdoutConfigEpoch = parseHoldoutConfigEpoch(config.holdout_config_updated_at);
  const runtimeScriptRequired = request.headers.get("x-drip-runtime-mode")?.trim().toLowerCase() !== "off" && runtimeAssignments.some(
    (assignment) => assignment.attributableOnly === true || assignment.mutations.length > 0
  );
  const runtimeInitialVisitorId = edgeRuntimeInitialVisitorId({
    visitorId: visitor.visitorId,
    strictConsentPending: visitor.strictConsentPending
  });
  const canUseHtmlCache = env.CONFIG_CACHE_MODE !== "guardian" && canUseCustomerHtmlCache({
    shouldSetVisitorCookie: visitor.shouldSetVisitorCookie,
    strictConsentPending: visitor.strictConsentPending,
    programCohort: visitor.programCohort,
    holdoutConfigEpoch,
    cookieHeader
  }) && !originHandoff.shouldSetVisitorCookie && !edgeRequestUrl.baselineRequested && !(runtimeScriptRequired && runtimeInitialVisitorId !== void 0);
  const htmlCacheKey = buildCustomerHtmlCacheKey(
    edgeRequestUrl.url,
    env,
    runtimeAssignments,
    runtimeScriptRequired,
    visitor.programCohort,
    holdoutConfigEpoch,
    resolveCustomerPublicationRevision(config)
  );
  if (canUseHtmlCache) {
    const cached = await caches.default.match(htmlCacheKey);
    if (cached) {
      const headers2 = new Headers(cached.headers);
      headers2.set("Cache-Control", "private, no-store");
      return withWorkerVersion(new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers: headers2
      }), "html-cache");
    }
  }
  const origin = await fetchOrigin(request, env, upstreamUrl, { originHandoff });
  if (!isHtmlResponse(origin)) return withWorkerVersion(origin, "content-type-passthrough");
  const rewriter = new HTMLRewriter();
  const maxMutationBytes = parseRateLimitValue(
    env.MAX_MUTATION_BYTES,
    DEFAULT_MAX_MUTATION_BYTES,
    1,
    16 * 1024 * 1024
  );
  let skippedMutationCount = 0;
  const preApplied = [];
  for (const assignment of mutationAssignments) {
    for (const [index, mutation] of assignment.mutations.entries()) {
      if (!mutation || typeof mutation !== "object") continue;
      if (getMutationByteLength(mutation) > maxMutationBytes) {
        skippedMutationCount += 1;
        continue;
      }
      try {
        const stamp = { experimentId: assignment.experimentId, index };
        applyMutationToRewriter(rewriter, mutation, stamp);
        const applied = edgePreAppliedMutation(mutation, stamp);
        if (applied) preApplied.push(applied);
      } catch {
      }
    }
  }
  const runtimeScript = runtimeScriptRequired ? buildEdgeRuntimeScript(
    runtimeAssignments,
    new URL(request.url).origin + EVENTS_PATH,
    env.SHOP_ID,
    "",
    { storageMode: config.runtime?.dataProtection?.storageMode },
    void 0,
    visitor.strictConsentPending,
    visitor.programCohort,
    runtimeInitialVisitorId,
    qaMode,
    holdoutConfigEpoch,
    preApplied,
    screenshotMode
  ) : "";
  appendEdgeRuntimeScript(rewriter, runtimeScript, "");
  appendClientSdkWhenMissing(rewriter, env.SHOP_ID, true, config.delivery?.scriptUrl);
  const transformed = rewriter.transform(origin);
  const headers = new Headers(transformed.headers);
  headers.delete("Content-Length");
  headers.set("Cache-Control", "private, no-store");
  mergeVaryCookie(headers);
  const response = withWorkerVersion(new Response(transformed.body, {
    status: transformed.status,
    statusText: transformed.statusText,
    headers
  }), mutations.length > 0 ? "rewrite+preapply" : runtimeScript ? "preapply" : "sdk-proxy", skippedMutationCount);
  if (canUseHtmlCache && response.status === 200 && !response.headers.has("Set-Cookie")) {
    await warmEdgeHtmlCache(htmlCacheKey, response, EDGE_HTML_CACHE_TTL_SECONDS, ctx);
  }
  return response;
}
async function handleFetch(request, env, ctx) {
  const lane = classifyRequest(request);
  if (lane === "events-method-not-allowed") {
    return withWorkerVersion(new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "POST" }
    }), "events-method-not-allowed");
  }
  if (lane === "status-method-not-allowed") {
    return withWorkerVersion(new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET" }
    }), "status-method-not-allowed");
  }
  if (lane === "status") return handleStatusRequest(request, env);
  if (lane === "events") return proxyEvents(request, env);
  if (lane === "replay") return proxyEvents(request, env, REPLAY_UPSTREAM_URL);
  const edgeRequestUrl = lane === "html" ? resolveEdgeBaselineRequestUrl(request.url) : { url: new URL(request.url), baselineRequested: false };
  const objection = (request.method === "GET" || request.method === "HEAD") && !isProtectedCommercePath(edgeRequestUrl.url.pathname) ? edgeObjection(edgeRequestUrl.url, request.headers.get("cookie")) : void 0;
  if (!objection) ctx.passThroughOnException();
  let upstreamUrl;
  try {
    upstreamUrl = buildUpstreamUrl(edgeRequestUrl.url, env.ORIGIN_URL);
  } catch (error) {
    if (!(error instanceof UpstreamOriginMismatchError)) throw error;
    return withWorkerVersion(
      await refuseEdgeUpstream(error, env.SHOP_ID, edgeRequestUrl.url.pathname),
      "upstream-refused"
    );
  }
  if (lane === "passthrough") {
    if (objection) {
      const { clean, url } = withoutVisitor(request, upstreamUrl, objection);
      const origin = await fetchOrigin(clean, env, url);
      return withWorkerVersion(untrackedEdgeResponse(origin, objection, request), "request-passthrough");
    }
    return withWorkerVersion(await fetchOrigin(request, env, upstreamUrl), "request-passthrough");
  }
  return handleHtmlRequest(request, env, ctx, edgeRequestUrl, upstreamUrl, objection);
}
var index_default = {
  fetch: handleFetch
};
export {
  ApexRateLimiterDO,
  appendClientSdkWhenMissing,
  buildCustomerHtmlCacheKey,
  canUseCustomerHtmlCache,
  index_default as default,
  fetchOrigin,
  getMutationByteLength,
  handleFetch,
  qaForceForPublicIdPins,
  resolveCustomerAssignmentInputs,
  resolveCustomerPublicationRevision
};
