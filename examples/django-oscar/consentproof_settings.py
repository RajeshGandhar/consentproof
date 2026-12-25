"""Settings for the unmodified django-oscar sandbox. Uses only options that Oscar and Django already offer."""
import os

from settings import *  # noqa: F401,F403  (the sandbox's own settings.py)

_DATA = os.environ["APP_DATA"]
# Two people use the site at once. SQLite refuses a read that turns into a write while another write is open, unless each transaction starts as a write.
_SQLITE = {"transaction_mode": "IMMEDIATE", "timeout": 30}
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": os.path.join(_DATA, "db.sqlite"), "ATOMIC_REQUESTS": True, "OPTIONS": _SQLITE}}
HAYSTACK_CONNECTIONS = {"default": {"ENGINE": "haystack.backends.whoosh_backend.WhooshEngine", "PATH": os.path.join(_DATA, "whoosh_index")}}
MEDIA_ROOT = os.path.join(_DATA, "media")
OSCAR_GOOGLE_ANALYTICS_ID = "G-DEMO123"
EMAIL_BACKEND = "anymail.backends.resend.EmailBackend"
ANYMAIL = {"RESEND_API_KEY": "demo"}
