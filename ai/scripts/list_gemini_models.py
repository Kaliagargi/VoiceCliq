"""List Gemini model IDs available to GEMINI_API_KEY that support generateContent. Never prints the key.

Listing models is a metadata call and is not billed.
"""
from google import genai

from pipeline.adapters.credentials import require_secret

client = genai.Client(api_key=require_secret("GEMINI_API_KEY"))
for model in client.models.list():
    actions = getattr(model, "supported_actions", None) or []
    if "generateContent" in actions:
        print(model.name.removeprefix("models/"), "-", getattr(model, "display_name", ""))
