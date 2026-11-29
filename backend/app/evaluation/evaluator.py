from app.tools.agent_tools import calculator, get_current_datetime, unit_converter

SAMPLE_EVAL_CASES = [
    {
        "case_id": "eval_calc_01",
        "title": "Calculator percentage & arithmetic",
        "prompt": "Calculate 18% of 4250 + 350",
        "expected_tool": "calculator",
    },
    {
        "case_id": "eval_time_02",
        "title": "Live timezone lookup",
        "prompt": "What time is it in Tokyo?",
        "expected_tool": "get_current_datetime",
    },
    {
        "case_id": "eval_unit_03",
        "title": "Kilometers to miles conversion",
        "prompt": "Convert 42.195 km to miles",
        "expected_tool": "unit_converter",
    },
]


def run_deterministic_tool_checks() -> list[dict]:
    """Verify deterministic tool accuracy for local CI and evaluation baselines."""
    calc_res = calculator("18% of 4250 + 350")
    time_res = get_current_datetime("Tokyo")
    unit_res = unit_converter(42.195, "km", "miles")
    return [
        {"case": "calculator", "passed": calc_res.get("result") == 1115, "output": calc_res},
        {"case": "get_current_datetime", "passed": time_res.get("timezone") == "Asia/Tokyo", "output": time_res},
        {"case": "unit_converter", "passed": abs(unit_res.get("result", 0) - 26.218757) < 0.01, "output": unit_res},
    ]
