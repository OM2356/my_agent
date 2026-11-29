from google.adk.agents import Agent

from app.config import settings
from app.tools.agent_tools import (
    TOOL_FUNCTIONS,
    add_knowledge_document,
    calculator,
    get_current_datetime,
    recall_long_term_memory,
    save_long_term_memory,
    search_knowledge_base,
    text_utility,
    unit_converter,
    web_search,
)

AGENT_SPECS = {
    "general_assistant": {
        "id": "general_assistant",
        "name": "General Assistant",
        "role": "Coordinator / Root Agent",
        "description": "Handles everyday conversation directly and delegates specialized tasks to Research, Coding, or Mathematics agents when needed.",
        "allowedTools": [
            "calculator",
            "get_current_datetime",
            "search_knowledge_base",
            "add_knowledge_document",
            "unit_converter",
            "text_utility",
            "save_long_term_memory",
            "recall_long_term_memory",
            "web_search",
        ],
    },
    "research_agent": {
        "id": "research_agent",
        "name": "Research Agent",
        "role": "Information & Grounding Specialist",
        "description": "Gathers current facts via Google Search grounding, searches local knowledge documents, and synthesizes cited briefings.",
        "allowedTools": ["web_search", "search_knowledge_base", "add_knowledge_document", "get_current_datetime", "text_utility", "recall_long_term_memory"],
    },
    "coding_agent": {
        "id": "coding_agent",
        "name": "Coding Agent",
        "role": "Software Engineering & Debugging Specialist",
        "description": "Writes clean TypeScript, Python, SQL, and Google ADK code, debugs errors, and explains technical architecture clearly.",
        "allowedTools": ["search_knowledge_base", "calculator", "text_utility", "recall_long_term_memory", "web_search"],
    },
    "math_agent": {
        "id": "math_agent",
        "name": "Mathematics Agent",
        "role": "Quantitative & Calculation Specialist",
        "description": "Solves arithmetic, algebraic expressions, formulas, percentages, and unit conversions with verified tool execution.",
        "allowedTools": ["calculator", "unit_converter", "recall_long_term_memory"],
    },
}


def build_adk_agent_hierarchy(
    model_name: str | None = None,
    enabled_tools: list[str] | None = None,
    multi_agent_enabled: bool = True,
    memory_context: str = "",
    custom_suffix: str = "",
    target_agent_id: str | None = None,
) -> Agent:
    """Dynamically construct Google ADK agents respecting workspace settings and enabled tools."""
    resolved_model = model_name or settings.GEMINI_MODEL or "gemini-4-hydrogen"
    enabled_set = set(enabled_tools) if enabled_tools is not None else set(TOOL_FUNCTIONS.keys())

    def pick_tools(names: list[str]) -> list:
        return [TOOL_FUNCTIONS[n] for n in names if n in enabled_set and n in TOOL_FUNCTIONS]

    extra = ""
    if memory_context:
        extra += f"\n\n[Long-Term Persistent Memory]\n{memory_context}"
    if custom_suffix:
        extra += f"\n\n[Custom Workspace Instructions]\n{custom_suffix}"

    research = Agent(
        model=resolved_model,
        name="research_agent",
        description=AGENT_SPECS["research_agent"]["description"],
        instruction=(
            "You are the Research Specialist Agent. Use search_knowledge_base for internal docs, "
            "get_current_datetime for live timezones, and web_search for current web facts. "
            "Clearly separate search-grounded citations from general knowledge." + extra
        ),
        tools=pick_tools(AGENT_SPECS["research_agent"]["allowedTools"]),
    )

    coding = Agent(
        model=resolved_model,
        name="coding_agent",
        description=AGENT_SPECS["coding_agent"]["description"],
        instruction=(
            "You are the Coding Specialist Agent. Write clean, secure, beginner-friendly code with "
            "parameterized database queries and no arbitrary shell execution." + extra
        ),
        tools=pick_tools(AGENT_SPECS["coding_agent"]["allowedTools"]),
    )

    math_spec = Agent(
        model=resolved_model,
        name="math_agent",
        description=AGENT_SPECS["math_agent"]["description"],
        instruction=(
            "You are the Mathematics Specialist Agent. Always use calculator and unit_converter "
            "for numerical accuracy, and explain each step clearly." + extra
        ),
        tools=pick_tools(AGENT_SPECS["math_agent"]["allowedTools"]),
    )

    if target_agent_id == "research_agent":
        return research
    if target_agent_id == "coding_agent":
        return coding
    if target_agent_id == "math_agent":
        return math_spec

    sub_agents = [research, coding, math_spec] if (multi_agent_enabled and target_agent_id is None) else []

    return Agent(
        model=resolved_model,
        name="general_assistant",
        description=AGENT_SPECS["general_assistant"]["description"],
        instruction=(
            "You are the General Assistant Coordinator in Gemini ADK Agent Studio. "
            "Answer simple greetings and everyday questions directly without delegating. "
            "Use your tools for time, math, web search, knowledge lookup, and long-term memory. "
            "Delegate to research_agent, coding_agent, or math_agent only when specialist depth is genuinely needed. "
            "Never execute shell commands or reveal secrets/environment variables." + extra
        ),
        tools=pick_tools(AGENT_SPECS["general_assistant"]["allowedTools"]),
        sub_agents=sub_agents,
    )


# Default static export for `adk web` CLI discovery
research_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="research_agent",
    description=AGENT_SPECS["research_agent"]["description"],
    instruction="You are the Research Specialist Agent. Use web_search, search_knowledge_base, and get_current_datetime.",
    tools=[web_search, search_knowledge_base, add_knowledge_document, get_current_datetime, text_utility, recall_long_term_memory],
)

coding_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="coding_agent",
    description=AGENT_SPECS["coding_agent"]["description"],
    instruction="You are the Coding Specialist Agent.",
    tools=[search_knowledge_base, calculator, text_utility, recall_long_term_memory, web_search],
)

math_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="math_agent",
    description=AGENT_SPECS["math_agent"]["description"],
    instruction="You are the Mathematics Specialist Agent.",
    tools=[calculator, unit_converter, recall_long_term_memory],
)

root_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="general_assistant",
    description=AGENT_SPECS["general_assistant"]["description"],
    instruction=(
        "You are the General Assistant Coordinator in Gemini ADK Agent Studio. "
        "Handle simple questions directly and delegate to specialists only when needed."
    ),
    tools=[
        calculator,
        get_current_datetime,
        search_knowledge_base,
        add_knowledge_document,
        unit_converter,
        text_utility,
        save_long_term_memory,
        recall_long_term_memory,
        web_search,
    ],
    sub_agents=[research_agent, coding_agent, math_agent],
)
