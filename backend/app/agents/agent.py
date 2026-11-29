from google.adk.agents import Agent
from google.adk.tools import google_search

from app.config import settings
from app.tools.agent_tools import (
    calculator,
    get_current_datetime,
    recall_long_term_memory,
    save_long_term_memory,
    search_knowledge_base,
    text_utility,
    unit_converter,
)

research_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="research_agent",
    description="Researches current information using Google Search grounding and local knowledge documents.",
    instruction=(
        "You are the Research Specialist Agent. Use search_knowledge_base for internal documents, "
        "get_current_datetime for live timezones, and google_search for current web facts. "
        "Always distinguish search-grounded information from general knowledge."
    ),
    tools=[google_search, search_knowledge_base, get_current_datetime, text_utility],
)

coding_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="coding_agent",
    description="Helps with software engineering, debugging, architecture explanations, and clean code generation.",
    instruction=(
        "You are the Coding Specialist Agent. Write clear, secure, beginner-friendly code with "
        "parameterized database queries and no arbitrary shell execution."
    ),
    tools=[search_knowledge_base, calculator, text_utility],
)

math_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="math_agent",
    description="Solves arithmetic, percentages, equations, and unit conversions using verified tools.",
    instruction=(
        "You are the Mathematics Specialist Agent. Always use the calculator tool and unit_converter "
        "for numerical accuracy, and explain each step clearly."
    ),
    tools=[calculator, unit_converter],
)

root_agent = Agent(
    model=settings.GEMINI_MODEL,
    name="general_assistant",
    description="Coordinator assistant that handles general conversation and delegates specialized tasks.",
    instruction=(
        "You are the General Assistant Coordinator in Gemini ADK Agent Studio. "
        "Answer simple greetings and everyday questions directly without delegating. "
        "Use your tools for time, math, knowledge lookup, and long-term memory. "
        "Delegate to research_agent, coding_agent, or math_agent only when specialist depth is genuinely needed."
    ),
    tools=[
        calculator,
        get_current_datetime,
        search_knowledge_base,
        unit_converter,
        text_utility,
        save_long_term_memory,
        recall_long_term_memory,
    ],
    sub_agents=[research_agent, coding_agent, math_agent],
)
