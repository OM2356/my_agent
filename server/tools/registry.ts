import { GoogleGenAI, Type, type FunctionDeclaration } from '@google/genai';
import { create, all } from 'mathjs';
import crypto from 'node:crypto';
import { db } from '../database/db.ts';

const math = create(all, {});

export interface ToolMetadata {
  name: string;
  label: string;
  category: 'math' | 'search' | 'time' | 'knowledge' | 'utility' | 'memory';
  description: string;
  declaration: FunctionDeclaration;
}

export interface ToolExecutionContext {
  conversationId: string;
  sessionId: string;
  agentName: string;
  aiClient: GoogleGenAI | null;
}

export interface ToolResult {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;
  groundingSources?: Array<{ title: string; url: string }>;
}

const CITY_TIMEZONES: Record<string, string> = {
  'new york': 'America/New_York',
  nyc: 'America/New_York',
  'san francisco': 'America/Los_Angeles',
  sf: 'America/Los_Angeles',
  'los angeles': 'America/Los_Angeles',
  chicago: 'America/Chicago',
  london: 'Europe/London',
  paris: 'Europe/Paris',
  berlin: 'Europe/Berlin',
  tokyo: 'Asia/Tokyo',
  mumbai: 'Asia/Kolkata',
  delhi: 'Asia/Kolkata',
  bengaluru: 'Asia/Kolkata',
  bangalore: 'Asia/Kolkata',
  india: 'Asia/Kolkata',
  singapore: 'Asia/Singapore',
  sydney: 'Australia/Sydney',
  dubai: 'Asia/Dubai',
  toronto: 'America/Toronto',
  seoul: 'Asia/Seoul',
  utc: 'UTC',
  gmt: 'UTC',
};

function resolveTimezone(input?: string): { timezone: string; matchedFrom: string } {
  if (!input || !input.trim()) {
    return { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', matchedFrom: 'system_default' };
  }
  const raw = input.trim();
  const lowered = raw.toLowerCase();
  if (CITY_TIMEZONES[lowered]) {
    return { timezone: CITY_TIMEZONES[lowered], matchedFrom: raw };
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: raw });
    return { timezone: raw, matchedFrom: raw };
  } catch {
    return { timezone: 'UTC', matchedFrom: `${raw} (fallback to UTC)` };
  }
}

const UNIT_GROUPS: Record<string, Record<string, number>> = {
  length: {
    m: 1,
    meter: 1,
    meters: 1,
    km: 1000,
    kilometer: 1000,
    kilometers: 1000,
    cm: 0.01,
    mm: 0.001,
    mi: 1609.344,
    mile: 1609.344,
    miles: 1609.344,
    yd: 0.9144,
    ft: 0.3048,
    foot: 0.3048,
    feet: 0.3048,
    in: 0.0254,
    inch: 0.0254,
    inches: 0.0254,
  },
  mass: {
    kg: 1,
    kilogram: 1,
    kilograms: 1,
    g: 0.001,
    gram: 0.001,
    grams: 0.001,
    mg: 0.000001,
    lb: 0.45359237,
    lbs: 0.45359237,
    pound: 0.45359237,
    pounds: 0.45359237,
    oz: 0.028349523125,
    ounce: 0.028349523125,
    ounces: 0.028349523125,
  },
  data: {
    b: 1,
    byte: 1,
    bytes: 1,
    kb: 1024,
    mb: 1024 ** 2,
    gb: 1024 ** 3,
    tb: 1024 ** 4,
  },
  time: {
    s: 1,
    sec: 1,
    second: 1,
    seconds: 1,
    min: 60,
    minute: 60,
    minutes: 60,
    h: 3600,
    hr: 3600,
    hour: 3600,
    hours: 3600,
    d: 86400,
    day: 86400,
    days: 86400,
  },
  speed: {
    'm/s': 1,
    'km/h': 1 / 3.6,
    kmh: 1 / 3.6,
    kph: 1 / 3.6,
    mph: 0.44704,
    knots: 0.514444,
    knot: 0.514444,
  },
  volume: {
    l: 1,
    liter: 1,
    liters: 1,
    ml: 0.001,
    gal: 3.785411784,
    gallon: 3.785411784,
    gallons: 3.785411784,
    cup: 0.2365882365,
    cups: 0.2365882365,
  },
};

function convertTemperature(value: number, fromUnit: string, toUnit: string): number | null {
  const norm = (u: string) => {
    const l = u.trim().toLowerCase().replace('°', '');
    if (l === 'c' || l === 'celsius') return 'c';
    if (l === 'f' || l === 'fahrenheit') return 'f';
    if (l === 'k' || l === 'kelvin') return 'k';
    return null;
  };
  const f = norm(fromUnit);
  const t = norm(toUnit);
  if (!f || !t) return null;
  let celsius = value;
  if (f === 'f') celsius = (value - 32) * (5 / 9);
  if (f === 'k') celsius = value - 273.15;
  if (t === 'c') return celsius;
  if (t === 'f') return celsius * (9 / 5) + 32;
  return celsius + 273.15;
}

export const TOOL_CATALOG: ToolMetadata[] = [
  {
    name: 'calculator',
    label: 'Calculator',
    category: 'math',
    description: 'Safely evaluate arithmetic, percentages, trigonometry, and mathematical expressions.',
    declaration: {
      name: 'calculator',
      description:
        'Evaluate a mathematical expression safely (supports +, -, *, /, ^, %, sqrt, sin, cos, log, parentheses, and percentages like "15% of 240" or "250 * 0.18").',
      parameters: {
        type: Type.OBJECT,
        properties: {
          expression: {
            type: Type.STRING,
            description: 'Mathematical expression to evaluate, e.g. "(45 * 12) / 5" or "18% of 320".',
          },
        },
        required: ['expression'],
      },
    },
  },
  {
    name: 'get_current_datetime',
    label: 'Date & Time',
    category: 'time',
    description: 'Retrieve live current date, time, weekday, and timezone-adjusted timestamps.',
    declaration: {
      name: 'get_current_datetime',
      description:
        'Get the current live date and time for a given city or IANA timezone (e.g., "Tokyo", "America/New_York", "Asia/Kolkata", "UTC").',
      parameters: {
        type: Type.OBJECT,
        properties: {
          timezone_or_city: {
            type: Type.STRING,
            description: 'City name or IANA timezone identifier. Leave empty for UTC/local default.',
          },
        },
      },
    },
  },
  {
    name: 'web_search',
    label: 'Web Search (Google Grounding)',
    category: 'search',
    description: 'Search live web information via Google Search grounding with source URL citations.',
    declaration: {
      name: 'web_search',
      description:
        'Search the live web using Google Search grounding for current events, recent documentation, news, or up-to-date facts. Returns grounded summary and source links.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Focused search query string.',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    name: 'search_knowledge_base',
    label: 'Knowledge Base Search',
    category: 'knowledge',
    description: 'Search uploaded documents and local persistent knowledge sources.',
    declaration: {
      name: 'search_knowledge_base',
      description:
        'Search the persistent SQLite knowledge base for relevant passages across uploaded documents, ADK references, and project notes.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Keywords or question to match against stored knowledge documents.',
          },
          limit: {
            type: Type.INTEGER,
            description: 'Maximum number of matching documents to return (default 3).',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    name: 'add_knowledge_document',
    label: 'Add Knowledge Document',
    category: 'knowledge',
    description: 'Save a new text document or note into the persistent knowledge base.',
    declaration: {
      name: 'add_knowledge_document',
      description: 'Store a new text document in the persistent knowledge base for future retrieval.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Document title.' },
          content: { type: Type.STRING, description: 'Text content of the document.' },
          tags: { type: Type.STRING, description: 'Comma-separated topic tags.' },
        },
        required: ['title', 'content'],
      },
    },
  },
  {
    name: 'unit_converter',
    label: 'Unit Converter',
    category: 'utility',
    description: 'Convert values across length, mass, temperature, data size, time, speed, and volume.',
    declaration: {
      name: 'unit_converter',
      description: 'Convert a numeric quantity from one unit to another (length, mass, temperature, data, time, speed, volume).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          value: { type: Type.NUMBER, description: 'Numeric value to convert.' },
          from_unit: { type: Type.STRING, description: 'Source unit, e.g. km, lb, C, GB, mph, gal.' },
          to_unit: { type: Type.STRING, description: 'Target unit, e.g. mi, kg, F, MB, km/h, L.' },
        },
        required: ['value', 'from_unit', 'to_unit'],
      },
    },
  },
  {
    name: 'text_utility',
    label: 'Text Analyzer & Extractor',
    category: 'utility',
    description: 'Compute text metrics, summarize passages, or extract structured key-value points.',
    declaration: {
      name: 'text_utility',
      description: 'Analyze text statistics, produce a concise summary, or extract structured key entities/bullets.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: {
            type: Type.STRING,
            description: 'Operation mode: "stats", "summarize", or "extract".',
          },
          text: {
            type: Type.STRING,
            description: 'Input text to process.',
          },
        },
        required: ['mode', 'text'],
      },
    },
  },
  {
    name: 'save_long_term_memory',
    label: 'Save Long-Term Memory',
    category: 'memory',
    description: 'Persist an important user preference or fact across future sessions.',
    declaration: {
      name: 'save_long_term_memory',
      description:
        'Persist a durable user preference, project detail, or personal fact into long-term SQLite memory for future conversations.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description: 'Memory category: preference, fact, project, or constraint.',
          },
          key: {
            type: Type.STRING,
            description: 'Short identifier for the memory (e.g., "preferred_language", "role").',
          },
          value: {
            type: Type.STRING,
            description: 'The fact or preference to remember.',
          },
          importance: {
            type: Type.INTEGER,
            description: 'Importance from 1 (low) to 5 (high).',
          },
        },
        required: ['key', 'value'],
      },
    },
  },
  {
    name: 'recall_long_term_memory',
    label: 'Recall Long-Term Memory',
    category: 'memory',
    description: 'Query stored long-term user preferences and facts from the database.',
    declaration: {
      name: 'recall_long_term_memory',
      description: 'Search stored long-term memories relevant to a topic or keyword.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Optional keyword filter. Leave empty to list top memories.',
          },
        },
      },
    },
  },
];

export async function executeTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<ToolResult> {
  const startTime = Date.now();
  let result: ToolResult;

  try {
    switch (toolName) {
      case 'calculator': {
        const rawExpr = typeof args.expression === 'string' ? args.expression.trim() : '';
        if (!rawExpr || rawExpr.length > 250) {
          result = { ok: false, error: 'Expression must be a non-empty string under 250 characters.' };
          break;
        }
        // Block unsafe symbols or assignments
        if (/[;={}\[\]$`\\]|import|createUnit|evaluate|parse/i.test(rawExpr)) {
          result = { ok: false, error: 'Expression contains unsupported or disallowed syntax.' };
          break;
        }
        // Support natural phrasing like "15% of 240"
        const normalized = rawExpr.replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/gi, '($1 / 100) * $2');
        const evaluated = math.evaluate(normalized);
        const formatted =
          typeof evaluated === 'number'
            ? Number.isInteger(evaluated)
              ? evaluated
              : Number(evaluated.toPrecision(12))
            : String(evaluated);
        result = {
          ok: true,
          data: {
            expression: rawExpr,
            normalizedExpression: normalized,
            result: formatted,
          },
        };
        break;
      }

      case 'get_current_datetime': {
        const tzInput = typeof args.timezone_or_city === 'string' ? args.timezone_or_city : '';
        const { timezone, matchedFrom } = resolveTimezone(tzInput);
        const now = new Date();
        const formattedDate = new Intl.DateTimeFormat('en-US', {
          timeZone: timezone,
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        }).format(now);
        const formattedTime = new Intl.DateTimeFormat('en-US', {
          timeZone: timezone,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
          timeZoneName: 'short',
        }).format(now);
        const time24 = new Intl.DateTimeFormat('en-GB', {
          timeZone: timezone,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now);

        result = {
          ok: true,
          data: {
            requested: matchedFrom,
            timezone,
            date: formattedDate,
            time: formattedTime,
            time24h: time24,
            isoUtc: now.toISOString(),
          },
        };
        break;
      }

      case 'web_search': {
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        if (!query || query.length > 400) {
          result = { ok: false, error: 'Search query must be between 1 and 400 characters.' };
          break;
        }
        if (!ctx.aiClient) {
          result = {
            ok: false,
            error: 'GEMINI_API_KEY is not configured on the server; live Google Search grounding is unavailable.',
          };
          break;
        }
        const searchResp = await ctx.aiClient.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Search the web and provide a concise, factual summary with key dates and figures for: ${query}`,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });
        const chunks = searchResp.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const sources: Array<{ title: string; url: string }> = [];
        for (const c of chunks) {
          if (c.web?.uri) {
            sources.push({
              title: c.web.title || c.web.uri,
              url: c.web.uri,
            });
          }
        }
        result = {
          ok: true,
          data: {
            sourceType: 'google_search_grounding',
            query,
            summary: searchResp.text || 'No search summary returned.',
            sourcesCount: sources.length,
            sources: sources.slice(0, 6),
          },
          groundingSources: sources.slice(0, 6),
        };
        break;
      }

      case 'search_knowledge_base': {
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        const limit = typeof args.limit === 'number' ? Math.min(Math.max(1, Math.floor(args.limit)), 10) : 3;
        if (!query) {
          result = { ok: false, error: 'Search query is required.' };
          break;
        }
        const docs = db
          .prepare('SELECT id, title, source_type, tags, content, updated_at FROM knowledge_docs')
          .all() as Array<{
          id: string;
          title: string;
          source_type: string;
          tags: string;
          content: string;
          updated_at: string;
        }>;

        const terms = query
          .toLowerCase()
          .split(/[^a-z0-9_]+/)
          .filter((t) => t.length > 1);

        const scored = docs
          .map((doc) => {
            const titleLower = doc.title.toLowerCase();
            const tagsLower = doc.tags.toLowerCase();
            const contentLower = doc.content.toLowerCase();
            let score = 0;
            for (const term of terms) {
              if (titleLower.includes(term)) score += 5;
              if (tagsLower.includes(term)) score += 3;
              const matches = contentLower.split(term).length - 1;
              score += Math.min(matches, 8);
            }
            // Extract best snippet
            let snippet = doc.content.slice(0, 420);
            for (const term of terms) {
              const idx = contentLower.indexOf(term);
              if (idx > 60) {
                snippet = '...' + doc.content.slice(Math.max(0, idx - 80), idx + 340) + '...';
                break;
              }
            }
            return { id: doc.id, title: doc.title, tags: doc.tags, score, snippet };
          })
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, limit);

        result = {
          ok: true,
          data: {
            query,
            matchCount: scored.length,
            matches: scored,
          },
        };
        break;
      }

      case 'add_knowledge_document': {
        const title = typeof args.title === 'string' ? args.title.trim().slice(0, 180) : '';
        const content = typeof args.content === 'string' ? args.content.trim().slice(0, 20000) : '';
        const tags = typeof args.tags === 'string' ? args.tags.trim().slice(0, 200) : 'agent-added';
        if (!title || !content) {
          result = { ok: false, error: 'Both title and content are required.' };
          break;
        }
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        db.prepare(
          'INSERT INTO knowledge_docs (id, title, source_type, tags, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(id, title, 'agent', tags, content, now, now);
        result = {
          ok: true,
          data: { id, title, tags, charactersStored: content.length },
        };
        break;
      }

      case 'unit_converter': {
        const value = Number(args.value);
        const fromUnit = typeof args.from_unit === 'string' ? args.from_unit.trim() : '';
        const toUnit = typeof args.to_unit === 'string' ? args.to_unit.trim() : '';
        if (!Number.isFinite(value) || !fromUnit || !toUnit) {
          result = { ok: false, error: 'Provide a finite numeric value, from_unit, and to_unit.' };
          break;
        }
        const tempResult = convertTemperature(value, fromUnit, toUnit);
        if (tempResult !== null) {
          result = {
            ok: true,
            data: {
              category: 'temperature',
              input: `${value} ${fromUnit}`,
              output: `${Number(tempResult.toFixed(4))} ${toUnit}`,
              numericResult: Number(tempResult.toFixed(6)),
            },
          };
          break;
        }
        const fLower = fromUnit.toLowerCase();
        const tLower = toUnit.toLowerCase();
        let converted: number | null = null;
        let matchedCat = '';
        for (const [cat, table] of Object.entries(UNIT_GROUPS)) {
          if (table[fLower] !== undefined && table[tLower] !== undefined) {
            const baseVal = value * table[fLower];
            converted = baseVal / table[tLower];
            matchedCat = cat;
            break;
          }
        }
        if (converted === null) {
          result = {
            ok: false,
            error: `Cannot convert between "${fromUnit}" and "${toUnit}". Supported categories: length, mass, temperature, data, time, speed, volume.`,
          };
          break;
        }
        result = {
          ok: true,
          data: {
            category: matchedCat,
            input: `${value} ${fromUnit}`,
            output: `${Number(converted.toPrecision(8))} ${toUnit}`,
            numericResult: Number(converted.toPrecision(10)),
          },
        };
        break;
      }

      case 'text_utility': {
        const mode = typeof args.mode === 'string' ? args.mode.toLowerCase().trim() : 'stats';
        const text = typeof args.text === 'string' ? args.text.trim() : '';
        if (!text) {
          result = { ok: false, error: 'Input text cannot be empty.' };
          break;
        }
        const words = text.split(/\s+/).filter(Boolean);
        const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0);
        const stats = {
          characters: text.length,
          words: words.length,
          sentences: sentences.length,
          estimatedReadSeconds: Math.max(1, Math.round((words.length / 200) * 60)),
        };

        if (mode === 'stats' || !ctx.aiClient) {
          const emails = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
          const urls = text.match(/https?:\/\/[^\s)]+/g) || [];
          const numbers = text.match(/\b\d+(?:\.\d+)?\b/g) || [];
          result = {
            ok: true,
            data: {
              mode,
              stats,
              extracted: {
                emails: [...new Set(emails)],
                urls: [...new Set(urls)],
                numbers: numbers.slice(0, 20),
              },
              previewSummary: sentences.slice(0, 2).join('. ') + (sentences.length > 2 ? '...' : ''),
            },
          };
          break;
        }

        const prompt =
          mode === 'extract'
            ? `Extract structured key entities, dates, action items, and facts as concise JSON from this text:\n\n${text.slice(0, 6000)}`
            : `Summarize this text in 3 concise bullet points:\n\n${text.slice(0, 6000)}`;
        const aiResp = await ctx.aiClient.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
        });
        result = {
          ok: true,
          data: {
            mode,
            stats,
            output: aiResp.text || '',
          },
        };
        break;
      }

      case 'save_long_term_memory': {
        const key = typeof args.key === 'string' ? args.key.trim().slice(0, 120) : '';
        const value = typeof args.value === 'string' ? args.value.trim().slice(0, 1000) : '';
        const category = typeof args.category === 'string' ? args.category.trim().slice(0, 40) : 'fact';
        const importance = typeof args.importance === 'number' ? Math.min(5, Math.max(1, Math.round(args.importance))) : 3;
        if (!key || !value) {
          result = { ok: false, error: 'Both key and value are required to store a memory.' };
          break;
        }
        const now = new Date().toISOString();
        const existing = db.prepare('SELECT id FROM memories WHERE lower(key) = lower(?)').get(key) as
          | { id: string }
          | undefined;
        if (existing) {
          db.prepare(
            'UPDATE memories SET category = ?, value = ?, importance = ?, source_conversation_id = ?, updated_at = ? WHERE id = ?'
          ).run(category, value, importance, ctx.conversationId, now, existing.id);
          result = { ok: true, data: { id: existing.id, action: 'updated', key, value, category, importance } };
        } else {
          const id = crypto.randomUUID();
          db.prepare(
            'INSERT INTO memories (id, category, key, value, importance, source_conversation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(id, category, key, value, importance, ctx.conversationId, now, now);
          result = { ok: true, data: { id, action: 'created', key, value, category, importance } };
        }
        break;
      }

      case 'recall_long_term_memory': {
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const rows = db
          .prepare('SELECT id, category, key, value, importance, updated_at FROM memories ORDER BY importance DESC, updated_at DESC')
          .all() as Array<{
          id: string;
          category: string;
          key: string;
          value: string;
          importance: number;
          updated_at: string;
        }>;
        const filtered = query
          ? rows.filter(
              (r) =>
                r.key.toLowerCase().includes(query) ||
                r.value.toLowerCase().includes(query) ||
                r.category.toLowerCase().includes(query)
            )
          : rows.slice(0, 10);
        result = {
          ok: true,
          data: {
            count: filtered.length,
            memories: filtered,
          },
        };
        break;
      }

      default:
        result = { ok: false, error: `Unknown tool: ${toolName}` };
    }
  } catch (err) {
    result = {
      ok: false,
      error: err instanceof Error ? err.message : 'Tool execution failed.',
    };
  }

  const latencyMs = Date.now() - startTime;
  db.prepare(
    'INSERT INTO tool_logs (id, conversation_id, session_id, agent_name, tool_name, args_json, result_json, status, latency_ms, error_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    ctx.conversationId,
    ctx.sessionId,
    ctx.agentName,
    toolName,
    JSON.stringify(args),
    JSON.stringify(result.data ?? {}),
    result.ok ? 'success' : 'error',
    latencyMs,
    result.error ?? null,
    new Date().toISOString()
  );

  return result;
}
