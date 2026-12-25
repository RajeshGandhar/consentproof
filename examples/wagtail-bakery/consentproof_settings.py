"""Settings for the unmodified Wagtail bakery demo. Uses only options that Wagtail and Django already offer."""
import os

from bakerydemo.settings.dev import *  # noqa: F401,F403

_DATA = os.environ["APP_DATA"]
# Two people use the site at once. SQLite refuses a read that turns into a write while another write is open, unless each transaction starts as a write.
_SQLITE = {"transaction_mode": "IMMEDIATE", "timeout": 30}
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": os.path.join(_DATA, "db.sqlite"), "OPTIONS": _SQLITE}}
MEDIA_ROOT = os.path.join(_DATA, "media")
EMAIL_BACKEND = "anymail.backends.resend.EmailBackend"
ANYMAIL = {"RESEND_API_KEY": "demo"}
