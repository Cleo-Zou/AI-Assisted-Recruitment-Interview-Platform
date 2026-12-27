"""Run the formal audio-only interview with evaluation and follow-ups disabled."""
import os
import runpy
from pathlib import Path

os.environ["NNS_AUDIO_ONLY"] = "1"
runpy.run_path(str(Path(__file__).with_name("oral_test.py")))
