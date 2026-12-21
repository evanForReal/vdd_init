"""Makes TTS.demos.xtts_ft_demo.utils.{formatter,gpt_train} importable.

These two modules are the official, maintained fine-tuning utilities for
XTTS-v2 (bundled in the coqui-tts repo as a Gradio demo's backing code, but
their actual functions -- format_audio_list() and train_gpt() -- are plain,
reusable, non-Gradio-dependent functions). Calling them directly, rather
than reimplementing dataset prep or the training loop, is the whole point:
it's the exact path real users have exercised, not a from-scratch
reimplementation that could silently drift from what the rest of the
library expects.

Whether `pip install coqui-tts==<PINNED_VERSION>` actually ships the
`TTS/demos/` tree inside the installed package (as opposed to only the git
checkout) wasn't fully verifiable from this project's dev sandbox -- it has
no network route to actually install the full dependency chain to check.
So: try the normal import first: if the pip-installed package already
carries it, nothing else happens. Only if that import fails does this
clone the exact matching tagged commit of the repo and import from there
instead, so the fallback path is guaranteed to be the same code version as
whatever's pinned in requirements.txt.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

PINNED_VERSION = "0.29.0"
REPO_URL = "https://github.com/idiap/coqui-ai-TTS.git"
CACHE_DIR = Path.home() / ".cache" / "voice-training" / "coqui-tts-src"


def ensure_xtts_ft_demo_importable() -> None:
    try:
        import TTS.demos.xtts_ft_demo.utils.gpt_train  # noqa: F401
        import TTS.demos.xtts_ft_demo.utils.formatter  # noqa: F401

        return
    except ModuleNotFoundError:
        # Only this -- raised specifically when a module genuinely isn't
        # found on sys.path -- means "the pip package doesn't ship this,
        # fall back to the clone." A bare `except ImportError` here once
        # also caught real failures *inside* an already-found TTS package
        # (e.g. a torch/transformers version mismatch deep in its own
        # import chain) and misreported them as "needs cloning," masking
        # the actual error behind a confusing, irrelevant detour -- found
        # the hard way on the actual rented GPU box.
        pass

    print(
        f"TTS.demos.xtts_ft_demo not importable from the installed coqui-tts package -- "
        f"cloning tag v{PINNED_VERSION} of {REPO_URL} to get it instead.",
        file=sys.stderr,
    )
    if not CACHE_DIR.exists():
        CACHE_DIR.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "git", "clone", "--depth", "1", "--branch", f"v{PINNED_VERSION}",
                REPO_URL, str(CACHE_DIR),
            ],
            check=True,
        )
    sys.path.insert(0, str(CACHE_DIR))

    # Re-check rather than assume -- if this also fails, the caller needs a
    # real traceback pointing at the actual problem, not a confusing one
    # from whatever imports gpt_train.py/formatter.py next.
    import TTS.demos.xtts_ft_demo.utils.gpt_train  # noqa: F401
    import TTS.demos.xtts_ft_demo.utils.formatter  # noqa: F401
