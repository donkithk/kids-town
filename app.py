"""Vercel Flask entrypoint.

Local Preview still starts with `python backend_v2.py` and keeps using the
local kids_town.db file unless a remote database URL is configured.
"""
from backend_v2 import app

# Vercel looks for a top-level WSGI callable named `app`.
__all__ = ["app"]
