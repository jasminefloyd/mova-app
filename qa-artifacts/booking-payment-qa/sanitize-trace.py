"""Copy Playwright traces after redacting local access tokens and sandbox identifiers."""
from pathlib import Path
import os
import re
import zipfile

private_dir = Path(os.environ.get("QA_TOOLS_DIR", "/tmp/mova-booking-qa-tools"))
evidence = Path(__file__).resolve().parent
redactions = (
    (r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", "redacted-jwt"),
    (r"(?:sk|pk|rk)_(?:test|live)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+", "redacted-key"),
    (r"(?:cs_test|pi|evt|acct|seti|pm)_[A-Za-z0-9_]{12,}", "redacted-stripe-reference"),
    (r"(/(?:b|pay)/)[A-Za-z0-9_-]{20,}", r"\1redacted-link"),
    (r"mova-qa-(?:stylist|client)-[a-z0-9]+(?:@|%40)example\.com", "qa@example.com"),
    (r'("(?:refresh_token|access_token|manage_token|token|token_hash)"\s*:\s*")[^"]+(")', r"\1redacted\2"),
)
for name in ("stylist", "client-booking"):
    source = private_dir / f"{name}.raw.zip"
    if not source.is_file():
        continue
    with zipfile.ZipFile(source) as raw, zipfile.ZipFile(
        evidence / f"{name}-trace.zip", mode="w", compression=zipfile.ZIP_DEFLATED
    ) as clean:
        for entry in raw.infolist():
            data = raw.read(entry)
            try:
                text = data.decode("utf-8")
            except UnicodeError:
                clean.writestr(entry, data)
                continue
            for pattern, replacement in redactions:
                text = re.sub(pattern, replacement, text)
            clean.writestr(entry, text.encode("utf-8"))
