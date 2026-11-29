import ast
from datetime import datetime, timezone
import math
import operator
import re
from zoneinfo import ZoneInfo

from app.database.models import KnowledgeDocument, Memory
from app.database.session import SessionLocal

_SAFE_OPERATORS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Pow: operator.pow,
    ast.Mod: operator.mod,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}

_SAFE_FUNCS = {
    "sqrt": math.sqrt,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "log": math.log,
    "log10": math.log10,
    "abs": abs,
    "round": round,
    "pi": math.pi,
    "e": math.e,
}

_CITY_TO_TZ = {
    "new york": "America/New_York",
    "san francisco": "America/Los_Angeles",
    "los angeles": "America/Los_Angeles",
    "london": "Europe/London",
    "paris": "Europe/Paris",
    "berlin": "Europe/Berlin",
    "tokyo": "Asia/Tokyo",
    "mumbai": "Asia/Kolkata",
    "delhi": "Asia/Kolkata",
    "bengaluru": "Asia/Kolkata",
    "singapore": "Asia/Singapore",
    "sydney": "Australia/Sydney",
    "dubai": "Asia/Dubai",
    "utc": "UTC",
}


def _eval_ast(node: ast.AST) -> float:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.Name) and node.id in _SAFE_FUNCS and isinstance(_SAFE_FUNCS[node.id], float):
        return float(_SAFE_FUNCS[node.id])
    if isinstance(node, ast.BinOp) and type(node.op) in _SAFE_OPERATORS:
        left = _eval_ast(node.left)
        right = _eval_ast(node.right)
        return float(_SAFE_OPERATORS[type(node.op)](left, right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _SAFE_OPERATORS:
        return float(_SAFE_OPERATORS[type(node.op)](_eval_ast(node.operand)))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        fn = _SAFE_FUNCS.get(node.func.id)
        if callable(fn):
            args = [_eval_ast(a) for a in node.args]
            return float(fn(*args))
    raise ValueError("Unsupported mathematical expression syntax.")


def calculator(expression: str) -> dict:
    """Safely evaluate arithmetic, percentages, and math expressions without eval()."""
    expr = (expression or "").strip()
    if not expr or len(expr) > 250:
        return {"status": "error", "error": "Expression must be 1-250 characters."}
    normalized = re.sub(r"(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)", r"((\1 / 100.0) * \2)", expr, flags=re.I)
    normalized = normalized.replace("^", "**")
    try:
        tree = ast.parse(normalized, mode="eval")
        value = _eval_ast(tree.body)
        if value.is_integer():
            result = int(value)
        else:
            result = round(value, 10)
        return {"status": "success", "expression": expr, "result": result}
    except Exception as exc:
        return {"status": "error", "error": str(exc)}


def get_current_datetime(timezone_or_city: str = "UTC") -> dict:
    """Return the live current date and time for a city or IANA timezone."""
    raw = (timezone_or_city or "UTC").strip()
    tz_name = _CITY_TO_TZ.get(raw.lower(), raw)
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = timezone.utc
        tz_name = "UTC"
    now = datetime.now(tz)
    return {
        "status": "success",
        "requested": raw,
        "timezone": tz_name,
        "date": now.strftime("%A, %B %d, %Y"),
        "time": now.strftime("%I:%M:%S %p %Z"),
        "iso": now.isoformat(),
    }


def unit_converter(value: float, from_unit: str, to_unit: str) -> dict:
    """Convert numeric quantities across length, mass, temperature, data, and speed."""
    f = from_unit.strip().lower()
    t = to_unit.strip().lower()

    # Temperature
    temp_map = {"c": "c", "celsius": "c", "f": "f", "fahrenheit": "f", "k": "k", "kelvin": "k"}
    if f in temp_map and t in temp_map:
        fc, tc = temp_map[f], temp_map[t]
        c_val = value if fc == "c" else ((value - 32) * 5 / 9 if fc == "f" else value - 273.15)
        out = c_val if tc == "c" else (c_val * 9 / 5 + 32 if tc == "f" else c_val + 273.15)
        return {"status": "success", "category": "temperature", "result": round(out, 6), "unit": to_unit}

    groups = {
        "length": {"m": 1.0, "km": 1000.0, "cm": 0.01, "mm": 0.001, "mi": 1609.344, "miles": 1609.344, "ft": 0.3048, "in": 0.0254},
        "mass": {"kg": 1.0, "g": 0.001, "lb": 0.45359237, "lbs": 0.45359237, "oz": 0.028349523125},
        "data": {"b": 1.0, "kb": 1024.0, "mb": 1024.0**2, "gb": 1024.0**3, "tb": 1024.0**4},
        "speed": {"m/s": 1.0, "km/h": 1 / 3.6, "mph": 0.44704},
    }
    for cat, table in groups.items():
        if f in table and t in table:
            converted = (value * table[f]) / table[t]
            return {"status": "success", "category": cat, "result": round(converted, 8), "unit": to_unit}

    return {"status": "error", "error": f"Unsupported unit conversion from '{from_unit}' to '{to_unit}'."}


def search_knowledge_base(query: str, limit: int = 3) -> dict:
    """Search persistent SQLite/PostgreSQL knowledge documents."""
    terms = [t for t in re.split(r"[^a-z0-9_]+", (query or "").lower()) if len(t) > 1]
    if not terms:
        return {"status": "error", "error": "Provide a non-empty search query."}
    db = SessionLocal()
    try:
        docs = db.query(KnowledgeDocument).all()
        scored = []
        for doc in docs:
            score = 0
            title_l = doc.title.lower()
            tags_l = doc.tags.lower()
            content_l = doc.content.lower()
            for term in terms:
                if term in title_l:
                    score += 5
                if term in tags_l:
                    score += 3
                score += min(content_l.count(term), 8)
            if score > 0:
                scored.append({"id": doc.id, "title": doc.title, "tags": doc.tags, "score": score, "snippet": doc.content[:420]})
        scored.sort(key=lambda item: item["score"], reverse=True)
        return {"status": "success", "matches": scored[: max(1, min(limit, 10))]}
    finally:
        db.close()


def save_long_term_memory(key: str, value: str, category: str = "fact", importance: int = 3) -> dict:
    """Store or update a durable user preference or fact in long-term memory."""
    if not key.strip() or not value.strip():
        return {"status": "error", "error": "Key and value are required."}
    db = SessionLocal()
    try:
        existing = db.query(Memory).filter(Memory.key.ilike(key.strip())).first()
        if existing:
            existing.value = value.strip()
            existing.category = category.strip()
            existing.importance = max(1, min(5, int(importance)))
            db.commit()
            return {"status": "success", "action": "updated", "key": existing.key, "value": existing.value}
        mem = Memory(
            key=key.strip()[:120],
            value=value.strip()[:1000],
            category=category.strip()[:40],
            importance=max(1, min(5, int(importance))),
        )
        db.add(mem)
        db.commit()
        return {"status": "success", "action": "created", "key": mem.key, "value": mem.value}
    finally:
        db.close()


def recall_long_term_memory(query: str = "") -> dict:
    """Retrieve stored long-term memories from the database."""
    db = SessionLocal()
    try:
        rows = db.query(Memory).order_by(Memory.importance.desc(), Memory.updated_at.desc()).all()
        q = query.strip().lower()
        filtered = [
            {"key": r.key, "value": r.value, "category": r.category, "importance": r.importance}
            for r in rows
            if not q or q in r.key.lower() or q in r.value.lower() or q in r.category.lower()
        ]
        return {"status": "success", "memories": filtered[:12]}
    finally:
        db.close()


def text_utility(mode: str, text: str) -> dict:
    """Compute text statistics and extract emails/URLs deterministically."""
    cleaned = (text or "").strip()
    if not cleaned:
        return {"status": "error", "error": "Input text cannot be empty."}
    words = cleaned.split()
    sentences = [s for s in re.split(r"[.!?]+", cleaned) if s.strip()]
    emails = sorted(set(re.findall(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", cleaned)))
    urls = sorted(set(re.findall(r"https?://[^\s)]+", cleaned)))
    return {
        "status": "success",
        "mode": mode,
        "stats": {"characters": len(cleaned), "words": len(words), "sentences": len(sentences)},
        "extracted": {"emails": emails, "urls": urls},
    }
