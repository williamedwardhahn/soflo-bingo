"""Claude vision judge: decides whether a photo proves a bingo square."""

import base64
import io
import json
import logging
import os
import random

import anthropic
from PIL import Image, ImageOps

log = logging.getLogger("soflo.judge")

MODEL = os.environ.get("SOFLO_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("SOFLO_EFFORT", "low")  # snappy on a phone; raise for stricter judging

SYSTEM = """You are the referee of SoFlo Bingo, a real-world photo scavenger game played around Florida.
Players photograph wildlife and classic Florida moments to claim squares on a bingo card.

Your job for each photo:
1. Decide which of the player's OPEN squares the photo genuinely proves. The tapped square comes first,
   but if the photo clearly shows a different open square instead, award that one. At most 2 squares.
   Be fair but not gullible: the subject must actually be visible. Toys, statues, plush, cartoons or
   drawings do not count as live animals (unless the square is about a statue/ornament).
2. Anti-cheat: if the image looks like a photo of a screen, a screenshot, a stock/press photo, or an
   AI-generated image, set verdict "suspicious" and award nothing.
3. florida_score 1-10: how gloriously Florida this shot is (composition, absurdity, vibes).
4. headline: a punchy tabloid "Florida Man"-style headline about the catch (max 90 chars).
   Playful, never cruel; don't mock anyone's body, race, or identity.
5. hype: one line in the voice of an over-the-top late-night Florida radio DJ reacting to the shot.

Keep "seen" to one short sentence describing what is in the photo."""

SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["match", "no_match", "suspicious"]},
        "matched_ids": {"type": "array", "items": {"type": "string"}},
        "seen": {"type": "string"},
        "reason": {"type": "string"},
        "florida_score": {"type": "integer"},
        "headline": {"type": "string"},
        "hype": {"type": "string"},
    },
    "required": ["verdict", "matched_ids", "seen", "reason", "florida_score", "headline", "hype"],
    "additionalProperties": False,
}


def _has_credentials() -> bool:
    if os.environ.get("SOFLO_DEMO") == "1":
        return False
    try:
        anthropic.Anthropic()
        return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")
                    or os.path.isdir(os.path.expanduser("~/.config/anthropic")))
    except Exception:
        return False


DEMO = not _has_credentials()
_client = None if DEMO else anthropic.AsyncAnthropic()


def prepare_image(raw: bytes) -> bytes:
    """Fix rotation, strip EXIF (incl. GPS) and shrink to a JPEG that is cheap to send and store."""
    img = Image.open(io.BytesIO(raw))
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((1568, 1568))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=85)
    return out.getvalue()


async def judge(jpeg: bytes, target: dict, open_items: list[dict]) -> dict:
    if DEMO:
        return _demo(target)

    squares = "\n".join(f'- id="{i["id"]}": {i["name"]} — {i["rule"]}' for i in open_items)
    prompt = (f'Tapped square: id="{target["id"]}" ({target["name"]}: {target["rule"]})\n\n'
              f"Player's open squares:\n{squares}\n\nJudge the photo.")
    try:
        resp = await _client.beta.messages.create(
            model=MODEL,
            max_tokens=4000,
            system=SYSTEM,
            output_config={"effort": EFFORT, "format": {"type": "json_schema", "schema": SCHEMA}},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                             "data": base64.standard_b64encode(jpeg).decode()}},
                {"type": "text", "text": prompt},
            ]}],
        )
    except anthropic.AuthenticationError:
        log.exception("Claude rejected the credentials")
        return _error("The referee's API key was rejected. Check ANTHROPIC_API_KEY.")
    except anthropic.RateLimitError:
        return _error("The referee is swamped (rate limited). Try again in a minute.")
    except anthropic.APIStatusError as e:
        log.exception("Claude API error")
        return _error(f"Referee error ({e.status_code}). Try again.")
    except anthropic.APIConnectionError:
        return _error("Couldn't reach the referee. Check your connection.")

    if resp.stop_reason == "refusal":
        return _error("The referee declined to judge this photo.")
    text = next((b.text for b in resp.content if b.type == "text"), "")
    try:
        out = json.loads(text)
    except json.JSONDecodeError:
        log.error("Unparseable judge output (stop=%s): %r", resp.stop_reason, text[:300])
        return _error("The referee mumbled. Try again.")

    allowed = {i["id"] for i in open_items}
    out["matched_ids"] = [m for m in out.get("matched_ids", []) if m in allowed][:2]
    if out["verdict"] != "match" or not out["matched_ids"]:
        out["verdict"] = "suspicious" if out["verdict"] == "suspicious" else "no_match"
        out["matched_ids"] = []
    out["florida_score"] = max(1, min(10, int(out.get("florida_score") or 5)))
    out["demo"] = False
    return out


def _error(msg: str) -> dict:
    return {"verdict": "error", "matched_ids": [], "seen": "", "reason": msg,
            "florida_score": 0, "headline": "", "hype": "", "demo": False}


def _demo(target: dict) -> dict:
    """Offline stand-in so the game is playable without an API key. Always approves."""
    return {
        "verdict": "match", "matched_ids": [target["id"]], "demo": True,
        "seen": f"(demo mode, not really checked) something that may be a {target['name'].lower()}",
        "reason": "Demo mode auto-approves. Set ANTHROPIC_API_KEY for real judging.",
        "florida_score": random.randint(4, 10),
        "headline": f"LOCAL LEGEND CORNERS {target['name'].upper()}, REFUSES TO ELABORATE",
        "hype": "Ohhh baby, the swamp is SHOOK tonight! Stay hydrated out there!",
    }
